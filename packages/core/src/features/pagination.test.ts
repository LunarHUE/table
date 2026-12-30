import { describe, expect, it, vi } from "vitest";
import type { ExternalBinding, ExternalGroupBinding } from "../bindings.js";
import type { RowLike } from "../contract.js";
import { defineTable } from "../define-table.js";
import { defineFeature } from "../feature.js";
import { filtering, sorting, users, type User } from "../fixtures/table.js";
import { resolveTableState } from "../state-adapter.js";
import { createTableStore } from "../store.js";
import {
  clampPageIndex,
  computePaginationMeta,
  pagination,
  remotePagination,
  stepPage,
  type PaginationOptions,
  type PaginationState,
} from "./pagination.js";
import { remoteSorting } from "./sorting.js";

const columns = defineTable<User>()({ getRowId: (row) => row.id, columns: (col) => [col.key("name", { sortable: true })] }).columns;

const clientTable = (options?: PaginationOptions, initial?: PaginationState) =>
  defineTable<User>()({
    getRowId: (row) => row.id,
    columns,
    features: [sorting(), filtering(), pagination(options)],
    ...(initial ? { initialState: { pagination: initial } } : {}),
  });

const serverTable = (options?: PaginationOptions) =>
  defineTable<User>()({ getRowId: (row) => row.id, columns, features: [sorting(), filtering(), remotePagination(options)] });

const ids = (view: { readonly rows: readonly { readonly id: string }[] }) => view.rows.map((row) => row.id);

const detail = (row: RowLike, n: number): RowLike => ({
  kind: "detail",
  id: `${row.id}:detail${n}`,
  index: row.index,
  depth: row.depth + 1,
  parentId: row.id,
  original: row.original,
});

const noneExpanded: Readonly<Record<string, number>> = {};

/** A flatten stage that puts as many detail rows under a row as its state says. */
const expanding = defineFeature({
  name: "expanding",
  state: { initial: noneExpanded },
  rowStage: {
    phase: "flatten",
    run: (rows, ctx) =>
      rows.flatMap((row) => [row, ...Array.from({ length: ctx.state[row.id] ?? 0 }, (_, n) => detail(row, n + 1))]),
  },
});

/** A flatten stage that puts two child data rows, the first with a detail row, under "a", and a detail row above every row. */
const tree = defineFeature({
  name: "tree",
  state: { initial: null },
  rowStage: {
    phase: "flatten",
    run: (rows) => {
      const first = rows[0];
      if (!first) return rows;
      const child = (n: number): RowLike => ({ kind: "data", id: `a.${n}`, index: n - 1, depth: 1, parentId: "a", original: first.original });
      const orphan: RowLike = { ...detail(first, 0), id: "orphan", parentId: null };
      return rows.flatMap((row) => (row.id === "a" ? [orphan, row, child(1), detail(child(1), 1), child(2)] : [row]));
    },
  },
});

const detailTable = (pageSize: number, expanded: Readonly<Record<string, number>>, pageIndex = 0) =>
  defineTable<User>()({
    getRowId: (row) => row.id,
    columns,
    features: [sorting(), filtering(), expanding(), pagination({ sizes: [pageSize] })],
    initialState: { expanding: expanded, pagination: { pageIndex, pageSize } },
  });

describe("pagination", () => {
  it("starts on page 0 with the first allowed size, or 10", () => {
    expect(createTableStore(clientTable()).getFeatureState("pagination")).toEqual({ pageIndex: 0, pageSize: 10 });
    expect(createTableStore(clientTable({ sizes: [2, 4] })).getFeatureState("pagination")).toEqual({ pageIndex: 0, pageSize: 2 });
    const given = createTableStore(clientTable({ sizes: [2, 4] }, { pageIndex: 1, pageSize: 3 }));
    expect(given.getFeatureState("pagination")).toEqual({ pageIndex: 1, pageSize: 3 });
  });

  it("cuts the page out of the rows and keeps the count from before the window", () => {
    const store = createTableStore(clientTable({ sizes: [2] }));
    const first = store.computeRows(users);
    expect(ids(first)).toEqual(["a", "b"]);
    expect(first.matchingCount).toBe(4);
    expect(first.totalCount).toBe(4);
    expect(first.isTotalKnown).toBe(true);
    store.pagination.setPage(1);
    expect(ids(store.computeRows(users))).toEqual(["c", "d"]);
  });

  it("doesn't count the matching rows again when only the page changes", () => {
    let reads = 0;
    const counted = defineFeature({
      name: "counted",
      rowStage: {
        phase: "flatten",
        run: (rows) =>
          rows.map((row): RowLike => ({
            ...row,
            get kind() {
              reads += 1;
              return row.kind;
            },
          })),
      },
    })();
    const many = Array.from({ length: 1000 }, (_, i): User => ({ id: `u${i}`, name: `User ${i}`, email: `u${i}@example.com`, age: i }));
    const store = createTableStore(
      defineTable<User>()({ getRowId: (row) => row.id, columns, features: [counted, pagination({ sizes: [10] })] }),
    );
    expect(store.computeRows(many).matchingCount).toBe(1000);

    reads = 0;
    store.pagination.setPage(1);
    const second = store.computeRows(many);
    expect(second.rows[0]?.id).toBe("u10");
    expect(second.matchingCount).toBe(1000);
    // The page's own rows are read, not all 1000.
    expect(reads).toBeLessThan(200);

    // Fewer rows are a new list, so the last page moves with the new count.
    store.pagination.setPage(99);
    const shrunk = store.computeRows(many.slice(0, 15));
    expect(shrunk.matchingCount).toBe(15);
    expect(ids(shrunk)).toEqual(["u10", "u11", "u12", "u13", "u14"]);
  });

  it("gives no rows for empty data, and the last page for a page past the end", () => {
    const store = createTableStore(clientTable({ sizes: [2] }));
    expect(store.computeRows([]).rows).toEqual([]);
    store.pagination.setPage(9);
    const view = store.computeRows(users);
    expect(ids(view)).toEqual(["c", "d"]);
    expect(view.matchingCount).toBe(4);
  });

  it("clamps and truncates page indexes", () => {
    const store = createTableStore(clientTable());
    store.pagination.setPage(-3);
    expect(store.getFeatureState("pagination").pageIndex).toBe(0);
    store.pagination.setPage(Number.NaN);
    expect(store.getFeatureState("pagination").pageIndex).toBe(0);
    store.pagination.setPage(2.7);
    expect(store.getFeatureState("pagination").pageIndex).toBe(2);
    store.pagination.setPage((prev) => prev + 1);
    expect(store.getFeatureState("pagination").pageIndex).toBe(3);
  });

  it("keeps the state object when a write changes nothing", () => {
    const store = createTableStore(clientTable());
    const before = store.getFeatureState("pagination");
    store.pagination.setPage(0);
    store.pagination.setPageSize(10);
    expect(store.getFeatureState("pagination")).toBe(before);
  });

  it("sets the page size and goes back to page 0 in one write", () => {
    const store = createTableStore(clientTable({ sizes: [2, 4] }));
    store.pagination.setPage(1);
    const listener = vi.fn<() => void>();
    store.subscribeFeature("pagination", listener);
    store.pagination.setPageSize((prev) => prev * 2);
    expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 0, pageSize: 4 });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("keeps page sizes at 1 or more", () => {
    const store = createTableStore(clientTable());
    store.pagination.setPageSize(0);
    expect(store.getFeatureState("pagination").pageSize).toBe(1);
    store.pagination.setPageSize(5.9);
    expect(store.getFeatureState("pagination").pageSize).toBe(5);
    store.pagination.setPageSize(Number.NaN);
    expect(store.getFeatureState("pagination").pageSize).toBe(5);
  });

  it("fixes an invalid starting state", () => {
    const store = createTableStore(clientTable(undefined, { pageIndex: -1.5, pageSize: 0 }));
    expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 0, pageSize: 1 });
  });

  it("exposes the sizes and mode", () => {
    const store = createTableStore(clientTable());
    expect(store.pagination.sizes).toEqual([10, 25, 50, 100]);
    expect(store.pagination.mode).toBe("offset");
    const custom = createTableStore(clientTable({ sizes: [5, 15], mode: "cursor" }));
    expect(custom.pagination.sizes).toEqual([5, 15]);
    expect(custom.pagination.mode).toBe("cursor");
  });

  it("resets to the starting state", () => {
    const store = createTableStore(clientTable({ sizes: [2] }, { pageIndex: 1, pageSize: 3 }));
    store.pagination.setPageSize(7);
    store.pagination.setPage(4);
    store.pagination.reset();
    expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 1, pageSize: 3 });
  });

  it("adds nothing to the server request", () => {
    const store = createTableStore(clientTable());
    expect(store.getRequest()).not.toHaveProperty("pagination");
    expect(store.getRequestKey()).not.toContain("pagination");
  });
});

/** An external owner that starts with its own state object. */
const ownerOf = (start: PaginationState) => {
  let value = start;
  const set = vi.fn<(next: PaginationState) => void>((next) => {
    value = next;
  });
  const binding: ExternalBinding<PaginationState> = { get: () => value, set, subscribe: () => () => {} };
  return { binding, set };
};

describe("reset with a bound owner", () => {
  it.each([
    { name: "pagination", def: clientTable() },
    { name: "remotePagination", def: serverTable() },
  ])("$name writes only when the owner's state differs from the starting state", ({ def }) => {
    const { binding, set } = ownerOf({ pageIndex: 0, pageSize: 10 });
    const store = createTableStore(def, { bind: { pagination: binding } });
    store.pagination.reset();
    expect(set).not.toHaveBeenCalled();

    store.pagination.setPage(1);
    store.pagination.setPage(0);
    set.mockClear();
    store.pagination.reset();
    expect(set).not.toHaveBeenCalled();

    store.pagination.setPageSize(25);
    set.mockClear();
    store.pagination.reset();
    expect(set.mock.calls).toEqual([[{ pageIndex: 0, pageSize: 10 }]]);
  });

  it("writes when only the cursor differs", () => {
    const { binding, set } = ownerOf({ pageIndex: 0, pageSize: 10, cursor: "abc" });
    const store = createTableStore(serverTable({ mode: "cursor" }), { bind: { pagination: binding } });
    store.pagination.reset();
    expect(set.mock.calls).toEqual([[{ pageIndex: 0, pageSize: 10 }]]);
  });
});

describe.each([
  ["pagination", pagination],
  ["remotePagination", remotePagination],
])("%s with a page size that isn't finite", (_name, paginate) => {
  const tableWith = (sizes: readonly number[], pageSize?: number) =>
    defineTable<User>()({
      getRowId: (row) => row.id,
      columns,
      features: [paginate({ sizes })],
      ...(pageSize === undefined ? {} : { initialState: { pagination: { pageIndex: 1, pageSize } } }),
    });

  describe.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])("%s", (pageSize) => {
    it("falls back to the first size from initialState", () => {
      const store = createTableStore(tableWith([25, 50], pageSize));
      expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 1, pageSize: 25 });
    });

    it("falls back to the first size from an external owner", () => {
      const value: PaginationState = { pageIndex: 1, pageSize };
      const store = createTableStore(tableWith([25, 50]), {
        bind: { pagination: { kind: "external", get: () => value, set: () => {}, subscribe: () => () => {} } },
      });
      expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 1, pageSize: 25 });
    });

    it("falls back to the first size in resolveTableState", () => {
      const { state } = resolveTableState(tableWith([25, 50]), { pagination: { pageSize } });
      expect(state.pagination).toEqual({ pageIndex: 0, pageSize: 25 });
    });
  });

  it("falls back to 10 when there is no usable first size", () => {
    for (const sizes of [[], [Number.NaN, 50]]) {
      expect(createTableStore(tableWith(sizes, Number.NaN)).getFeatureState("pagination").pageSize).toBe(10);
    }
  });
});

describe("pagination with detail rows", () => {
  it("keeps a row's detail rows on its page without taking slots", () => {
    const first = createTableStore(detailTable(2, { b: 2 })).computeRows(users, { pageSize: 2 });
    expect(ids(first)).toEqual(["a", "b", "b:detail1", "b:detail2"]);
    expect(first).toMatchObject({ matchingCount: 4, totalCount: 4, pageCount: 2 });
    const second = createTableStore(detailTable(2, { b: 2 }, 1)).computeRows(users, { pageSize: 2 });
    expect(ids(second)).toEqual(["c", "d"]);
  });

  it("keeps detail rows with the row at the end of a page and the last row", () => {
    const store = createTableStore(detailTable(3, { c: 1, d: 1 }));
    expect(ids(store.computeRows(users))).toEqual(["a", "b", "c", "c:detail1"]);
    store.pagination.setPage(1);
    expect(ids(store.computeRows(users))).toEqual(["d", "d:detail1"]);
    // Past the end, the last page again.
    store.pagination.setPage(2);
    expect(ids(store.computeRows(users))).toEqual(["d", "d:detail1"]);
  });

  it("counts the same matching rows and pages whether rows are expanded or not", () => {
    const collapsed = createTableStore(detailTable(3, {}));
    const expanded = createTableStore(detailTable(3, { a: 1, b: 2, c: 3, d: 4 }));
    const view = expanded.computeRows(users, { pageSize: 3 });
    expect(ids(view)).toEqual(["a", "a:detail1", "b", "b:detail1", "b:detail2", "c", "c:detail1", "c:detail2", "c:detail3"]);
    expect(view).toMatchObject({ matchingCount: 4, totalCount: 4, pageCount: 2 });
    expect(collapsed.computeRows(users, { pageSize: 3 })).toMatchObject({ matchingCount: 4, totalCount: 4, pageCount: 2 });
    expect(computePaginationMeta(expanded.getFeatureState("pagination"), view.totalCount).pageCount).toBe(2);
  });

  it("counts child data rows as rows and keeps detail rows above the first row on the first page", () => {
    const def = defineTable<User>()({
      getRowId: (row) => row.id,
      columns,
      features: [tree(), pagination({ sizes: [2] })],
    });
    const store = createTableStore(def);
    const first = store.computeRows(users, { pageSize: 2 });
    expect(ids(first)).toEqual(["orphan", "a", "a.1", "a.1:detail1"]);
    expect(first).toMatchObject({ matchingCount: 6, totalCount: 6, pageCount: 3 });
    store.pagination.setPage(1);
    expect(ids(store.computeRows(users))).toEqual(["a.2", "b"]);
    store.pagination.setPage(2);
    expect(ids(store.computeRows(users))).toEqual(["c", "d"]);
  });
});

/** `n` users with ids "u0", "u1" and on. */
const many = (n: number): User[] => Array.from({ length: n }, (_, i) => ({ id: `u${i}`, name: `User ${i}`, email: `u${i}@example.com`, age: i }));

describe("pagination when the rows shrink", () => {
  it("shows the last page when the data shrinks past the current page, and keeps the state", () => {
    const store = createTableStore(clientTable({ sizes: [10] }));
    expect(ids(store.computeRows(many(100)))).toHaveLength(10);
    store.pagination.setPage(9);
    expect(ids(store.computeRows(many(100)))[0]).toBe("u90");
    const shrunk = store.computeRows(many(15));
    expect(ids(shrunk)).toEqual(["u10", "u11", "u12", "u13", "u14"]);
    expect(shrunk).toMatchObject({ matchingCount: 15, totalCount: 15 });
    expect(store.getFeatureState("pagination").pageIndex).toBe(9);
    const meta = computePaginationMeta(store.getFeatureState("pagination"), shrunk.totalCount, [10], true);
    expect(meta).toMatchObject({ pageIndex: 1, pageCount: 2, canPrev: true, canNext: false });
  });

  it("shows the last page when a filter written without a page reset leaves fewer pages", () => {
    const store = createTableStore(clientTable({ sizes: [2] }));
    store.pagination.setPage(1);
    store.filtering.setQuietly("a");
    // "a" matches Ada, Cara and Dan, two pages of two.
    expect(ids(store.computeRows(users))).toEqual(["d"]);
    store.filtering.setQuietly("ad");
    expect(ids(store.computeRows(users))).toEqual(["a"]);
  });

  it("shows page 0 with no rows when the data empties", () => {
    const store = createTableStore(clientTable({ sizes: [10] }, { pageIndex: 4, pageSize: 10 }));
    const view = store.computeRows([]);
    expect(view.rows).toEqual([]);
    expect(view.totalCount).toBe(0);
    expect(computePaginationMeta(store.getFeatureState("pagination"), 0, [10], true)).toMatchObject({
      pageIndex: 0,
      pageCount: 0,
      canPrev: false,
      canNext: false,
    });
  });

  it("goes back to the page the state asks for when the data grows again", () => {
    const store = createTableStore(clientTable({ sizes: [10] }, { pageIndex: 3, pageSize: 10 }));
    expect(ids(store.computeRows(many(15)))[0]).toBe("u10");
    expect(ids(store.computeRows(many(40)))[0]).toBe("u30");
  });

  it("keeps detail rows with their row on the last page", () => {
    const store = createTableStore(detailTable(3, { c: 1, d: 2 }, 5));
    const view = store.computeRows(users, { pageSize: 3 });
    expect(ids(view)).toEqual(["d", "d:detail1", "d:detail2"]);
    expect(view).toMatchObject({ matchingCount: 4, totalCount: 4, pageCount: 2 });
    expect(ids(store.computeRows(users.slice(0, 3)))).toEqual(["a", "b", "c", "c:detail1"]);
  });

  it("counts only data rows when it picks the last page", () => {
    // Four data rows and five detail rows make two pages of three, not five.
    const store = createTableStore(detailTable(3, { a: 1, b: 2, c: 2 }, 4));
    expect(ids(store.computeRows(users))).toEqual(["d"]);
  });

  it("leaves remotePagination's page alone while the count is unknown or 0", () => {
    const store = createTableStore(serverTable());
    store.pagination.setPage(5);
    const loading = store.computeRows([]);
    expect(loading.totalCount).toBe(0);
    expect(store.getRequest().pagination).toEqual({ pageIndex: 5, pageSize: 10 });
    const meta = computePaginationMeta(store.getFeatureState("pagination"), loading.totalCount);
    expect(meta).toMatchObject({ pageIndex: 5, pageCount: 0, canPrev: true, canNext: false });
    const known = computePaginationMeta(store.getFeatureState("pagination"), 15);
    expect(known).toMatchObject({ pageIndex: 5, pageCount: 2, canPrev: true, canNext: false });
    expect(ids(store.computeRows(users, { totalCount: 15 }))).toEqual(["a", "b", "c", "d"]);
  });
});

describe("rows effect", () => {
  it("goes back to page 0 in the same patch as a write that changes the matching rows", () => {
    let value = { filtering: { query: "" }, pagination: { pageIndex: 0, pageSize: 2 } as PaginationState };
    const listeners = new Set<() => void>();
    const group = {
      kind: "group",
      get: () => value,
      set: vi.fn<(next: typeof value) => void>((next) => {
        value = next;
        listeners.forEach((listener) => listener());
      }),
      subscribe: (listener: () => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } satisfies ExternalGroupBinding<typeof value>;
    const store = createTableStore(clientTable({ sizes: [2] }), { bind: { filtering: group, pagination: group } });
    store.pagination.setPage(1);
    group.set.mockClear();

    store.filtering.setQuery("a");
    expect(group.set).toHaveBeenCalledTimes(1);
    expect(group.set).toHaveBeenCalledWith({ filtering: { query: "a" }, pagination: { pageIndex: 0, pageSize: 2 } });
  });

  it("stays on the page for view and none writes", () => {
    const store = createTableStore(clientTable());
    store.pagination.setPage(2);
    store.sorting.sortBy("name");
    expect(store.getFeatureState("pagination").pageIndex).toBe(2);
    store.filtering.setQuietly("b");
    expect(store.getFeatureState("pagination").pageIndex).toBe(2);
  });

  it("keeps the state object when already on page 0", () => {
    const store = createTableStore(clientTable());
    const before = store.getFeatureState("pagination");
    store.filtering.setQuery("a");
    expect(store.getFeatureState("pagination")).toBe(before);
  });
});

describe("cursor mode", () => {
  it("sets the cursor and clears it when the matching rows change", () => {
    const store = createTableStore(serverTable({ mode: "cursor" }));
    store.pagination.setCursor("abc");
    store.pagination.setPage(1);
    expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 1, pageSize: 10, cursor: "abc" });
    store.filtering.setQuery("a");
    expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 0, pageSize: 10, cursor: null });
  });

  it("clears the cursor when the order changes", () => {
    const store = createTableStore(
      defineTable<User>()({
        getRowId: (row) => row.id,
        columns: (col) => [col.key("name", { sortable: true })],
        features: [remoteSorting(), remotePagination({ mode: "cursor" })],
      }),
    );
    store.pagination.setCursor("abc");
    store.pagination.setPage(1);
    store.sorting.toggle("name");
    expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 0, pageSize: 10, cursor: null });
  });

  it("clears the cursor when the page size changes", () => {
    const store = createTableStore(serverTable({ mode: "cursor" }));
    store.pagination.setCursor("abc");
    store.pagination.setPageSize(25);
    expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 0, pageSize: 25, cursor: null });
  });

  it.each([
    ["remote", serverTable({ mode: "cursor" })],
    ["client", clientTable({ mode: "cursor" })],
  ])("clears the cursor in the same write when a %s table goes back to the first page", (_, def) => {
    const store = createTableStore(def);
    store.pagination.setPage(1);
    store.pagination.setCursor("c10");
    const seen: unknown[] = [];
    store.subscribeFeature("pagination", () => seen.push(store.getFeatureState("pagination")));
    store.pagination.setPage(0);
    expect(seen).toEqual([{ pageIndex: 0, pageSize: 10, cursor: null }]);
  });

  it("omits the cursor from the request after going back to the first page", () => {
    const store = createTableStore(serverTable({ mode: "cursor" }));
    store.pagination.setPage(1);
    store.pagination.setCursor("c10");
    store.pagination.setPage((index) => index - 1);
    expect(store.getRequest().pagination).toEqual({ pageIndex: 0, pageSize: 10 });
  });

  it("keeps the cursor when it goes to a later page", () => {
    const store = createTableStore(serverTable({ mode: "cursor" }));
    store.pagination.setPage(2);
    store.pagination.setCursor("c20");
    store.pagination.setPage(1);
    expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 1, pageSize: 10, cursor: "c20" });
  });

  it("sets the page and cursor in one write", () => {
    const store = createTableStore(serverTable({ mode: "cursor" }));
    const listener = vi.fn<() => void>();
    store.subscribeRequest(listener);
    store.pagination.setPosition({ pageIndex: 2, cursor: "c20" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 2, pageSize: 10, cursor: "c20" });
    store.pagination.setPosition(({ pageIndex, cursor }) => ({ pageIndex: pageIndex + 1, cursor: `${cursor}+` }));
    expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 3, pageSize: 10, cursor: "c20+" });
    store.pagination.setPosition({ pageIndex: -1, cursor: null });
    expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 0, pageSize: 10, cursor: null });
  });

  it("keeps the state object when setPosition changes nothing", () => {
    const store = createTableStore(serverTable({ mode: "cursor" }));
    const before = store.getFeatureState("pagination");
    store.pagination.setPosition({ pageIndex: 0, cursor: null });
    expect(store.getFeatureState("pagination")).toBe(before);
  });

  it("gets the starting request key back when no cursor was set", () => {
    const store = createTableStore(serverTable({ mode: "cursor" }));
    const requestKey = store.getRequestKey();
    store.pagination.setPage(1);
    store.pagination.setPage(0);
    expect(store.getRequestKey()).toBe(requestKey);
  });

  it("puts the cursor in the request once the state has one", () => {
    const store = createTableStore(serverTable({ mode: "cursor" }));
    expect(store.getRequest().pagination).toEqual({ pageIndex: 0, pageSize: 10 });
    store.pagination.setCursor("abc");
    expect(store.getRequest().pagination).toEqual({ pageIndex: 0, pageSize: 10, cursor: "abc" });
  });

  it("keeps the state object and request key when a write on the untouched first page changes nothing", () => {
    const store = createTableStore(serverTable({ mode: "cursor", sizes: [2, 5] }));
    const state = store.getFeatureState("pagination");
    const requestKey = store.getRequestKey();
    store.pagination.setPageSize(2);
    expect(store.getFeatureState("pagination")).toBe(state);
    store.pagination.setCursor(null);
    expect(store.getFeatureState("pagination")).toBe(state);
    expect(store.getRequestKey()).toBe(requestKey);
    expect(store.computeRows(users, { requestKey }).isStale).toBe(false);
  });

  it("goes back to the first page's request key when the cursor goes back to null", () => {
    const store = createTableStore(serverTable({ mode: "cursor", sizes: [2, 5] }));
    const requestKey = store.getRequestKey();
    store.pagination.setCursor("c1");
    expect(store.computeRows(users, { requestKey }).isStale).toBe(true);
    store.pagination.setCursor(null);
    expect(store.getRequest().pagination).toEqual({ pageIndex: 0, pageSize: 2 });
    expect(store.getRequestKey()).toBe(requestKey);
    expect(store.computeRows(users, { requestKey }).isStale).toBe(false);
  });
});

describe("remotePagination", () => {
  it("puts the page in the request and the request key", () => {
    const store = createTableStore(serverTable({ sizes: [25, 50] }));
    expect(store.getRequest().pagination).toEqual({ pageIndex: 0, pageSize: 25 });
    const key = store.getRequestKey();
    expect(key).toContain('"pagination":{"pageIndex":0,"pageSize":25}');
    store.pagination.setPage(2);
    expect(store.getRequest().pagination).toEqual({ pageIndex: 2, pageSize: 25 });
    expect(store.getRequestKey()).not.toBe(key);
  });

  it("requests the first size when the page size isn't finite", () => {
    const { request } = resolveTableState(serverTable({ sizes: [25, 50] }), { pagination: { pageSize: Number.NaN } });
    expect(request.pagination).toEqual({ pageIndex: 0, pageSize: 25 });
  });

  it("leaves the rows as the server sent them", () => {
    const store = createTableStore(serverTable({ sizes: [2] }));
    store.pagination.setPage(1);
    const view = store.computeRows(users, { totalCount: 40 });
    expect(ids(view)).toEqual(["a", "b", "c", "d"]);
    expect(view.totalCount).toBe(40);
  });

  it("says the total is unknown until the app gives one", () => {
    const store = createTableStore(serverTable());
    const loading = store.computeRows(users);
    expect(loading).toMatchObject({ totalCount: 4, isTotalKnown: false });
    // The same number from the server still makes a new view, so readers hear of it.
    const loaded = store.computeRows(users, { totalCount: 4 });
    expect(loaded).not.toBe(loading);
    expect(loaded).toMatchObject({ totalCount: 4, isTotalKnown: true });
  });

  it("goes back to page 0 when the matching rows change", () => {
    const store = createTableStore(serverTable());
    store.pagination.setPage(3);
    store.filtering.setQuery("x");
    expect(store.getRequest().pagination).toEqual({ pageIndex: 0, pageSize: 10 });
  });
});

const page = (pageIndex: number, pageSize = 10): PaginationState => ({ pageIndex, pageSize });

describe("computePaginationMeta", () => {
  it("has no pages when nothing matches", () => {
    expect(computePaginationMeta(page(0), 0)).toEqual({
      pageIndex: 0,
      pageNumber: 0,
      pageSize: 10,
      pageCount: 0,
      totalCount: 0,
      canPrev: false,
      canNext: false,
      sizes: [10, 25, 50, 100],
      cursor: undefined,
    });
    const stranded = computePaginationMeta(page(2), 0);
    expect(stranded.canPrev).toBe(true);
    expect(stranded.canNext).toBe(false);
  });

  it("counts an exact multiple without an extra page", () => {
    const meta = computePaginationMeta(page(0), 30);
    expect(meta.pageCount).toBe(3);
    expect(meta.canPrev).toBe(false);
    expect(meta.canNext).toBe(true);
    expect(computePaginationMeta(page(2), 30).canNext).toBe(false);
  });

  it("counts a partial last page", () => {
    const meta = computePaginationMeta(page(1), 31);
    expect(meta.pageCount).toBe(4);
    expect(meta.canPrev).toBe(true);
    expect(meta.canNext).toBe(true);
    expect(computePaginationMeta(page(3), 31).canNext).toBe(false);
  });

  it("leaves a page past the end alone without clamp", () => {
    expect(computePaginationMeta(page(9), 15)).toMatchObject({ pageIndex: 9, pageCount: 2, canPrev: true, canNext: false });
  });

  it("reads a page past the end as the last page with clamp", () => {
    expect(computePaginationMeta(page(9), 15, undefined, true)).toMatchObject({ pageIndex: 1, pageCount: 2, canPrev: true, canNext: false });
    expect(computePaginationMeta(page(9), 5, undefined, true)).toMatchObject({ pageIndex: 0, pageCount: 1, canPrev: false, canNext: false });
    expect(computePaginationMeta(page(9), 0, undefined, true)).toMatchObject({ pageIndex: 0, pageCount: 0, canPrev: false, canNext: false });
    expect(computePaginationMeta(page(1), 31, undefined, true)).toMatchObject({ pageIndex: 1, canPrev: true, canNext: true });
  });

  it.each([
    { name: "the first page", index: 0, total: 31, pageNumber: 1 },
    { name: "a middle page", index: 1, total: 31, pageNumber: 2 },
    { name: "the last page", index: 3, total: 31, pageNumber: 4 },
    { name: "a page past the end", index: 9, total: 15, pageNumber: 2 },
    { name: "no pages", index: 0, total: 0, pageNumber: 0 },
    { name: "a later page with no pages", index: 4, total: 0, pageNumber: 0 },
  ])("numbers $name as $pageNumber, with and without clamp", ({ index, total, pageNumber }) => {
    expect(computePaginationMeta(page(index), total).pageNumber).toBe(pageNumber);
    expect(computePaginationMeta(page(index), total, undefined, true).pageNumber).toBe(pageNumber);
  });

  it("passes the sizes and cursor through", () => {
    const meta = computePaginationMeta({ pageIndex: 0, pageSize: 5, cursor: "abc" }, 12, [5, 15]);
    expect(meta.sizes).toEqual([5, 15]);
    expect(meta.cursor).toBe("abc");
  });
});

describe("clampPageIndex", () => {
  it("keeps a page in range and moves one past the end to the last page, or 0", () => {
    expect(clampPageIndex(1, 3)).toBe(1);
    expect(clampPageIndex(9, 2)).toBe(1);
    expect(clampPageIndex(9, 0)).toBe(0);
    expect(clampPageIndex(0, 0)).toBe(0);
  });
});

describe("stepPage", () => {
  it("steps within the pages and stays put at either end", () => {
    expect(stepPage(1, 3, 1)).toBe(2);
    expect(stepPage(2, 3, 1)).toBe(2);
    expect(stepPage(1, 3, -1)).toBe(0);
    expect(stepPage(0, 3, -1)).toBe(0);
    expect(stepPage(0, 0, 1)).toBe(0);
  });

  it("steps from the page shown with clamp", () => {
    expect(stepPage(9, 2, -1, true)).toBe(0);
    expect(stepPage(9, 2, 1, true)).toBe(9);
    expect(stepPage(9, 1, -1, true)).toBe(9);
    expect(stepPage(9, 0, -1, true)).toBe(9);
  });

  it("steps from the state's page without clamp, as remotePagination does while the count is unknown", () => {
    expect(stepPage(5, 0, -1)).toBe(4);
    expect(stepPage(9, 2, -1)).toBe(8);
    expect(stepPage(5, 0, 1)).toBe(5);
  });
});
