import { describe, expect, it, vi } from "vitest";
import type { ControlledBinding } from "../bindings.js";
import { defineTable } from "../define-table.js";
import { defineFeature } from "../feature.js";
import { users, type User } from "../fixtures/table.js";
import { createTableStore } from "../store.js";
import { expansion, isRowExpanded, type ExpansionOptions, type ExpansionState } from "./expansion.js";
import { filtering } from "./filtering.js";
import { pagination } from "./pagination.js";
import { selection } from "./selection.js";
import { sorting } from "./sorting.js";

const at = (...expanded: string[]): ExpansionState => ({ expanded });

const makeTable = (options?: ExpansionOptions<User>, initial: ExpansionState = at(), pageSize = 10) =>
  defineTable<User>()({
    getRowId: (row) => row.id,
    columns: (col) => [col.key("name", { sortable: true })],
    // Installed first, to show the row stage runs by its phase and not by install order.
    features: [
      expansion(options),
      sorting(),
      filtering({ initial: { q: "" }, rows: (user: User, filters) => user.name.toLowerCase().includes(filters.q) }),
      pagination({ sizes: [pageSize] }),
      selection(),
    ],
    initialState: { expansion: initial },
  });

const make = (options?: ExpansionOptions<User>, initial?: ExpansionState, pageSize?: number) =>
  createTableStore(makeTable(options, initial, pageSize));

const ids = (view: { readonly rows: readonly { readonly id: string }[] }) => view.rows.map((row) => row.id);

/** Every user but Bob. */
const notBob = (user: User) => user.id !== "b";

describe("commands", () => {
  it("starts with nothing expanded, frozen, and multi", () => {
    const store = createTableStore(defineTable<User>()({ getRowId: (row) => row.id, columns: [], features: [expansion()] }));
    expect(store.expansion.mode).toBe("multi");
    expect(store.getFeatureState("expansion")).toEqual(at());
    expect(Object.isFrozen(store.getFeatureState("expansion"))).toBe(true);
  });

  it("toggles, expands and collapses rows in multi mode", () => {
    const store = make();
    store.expansion.toggle("a");
    store.expansion.expand("b");
    expect(store.getFeatureState("expansion")).toEqual(at("a", "b"));
    store.expansion.toggle("a");
    expect(store.getFeatureState("expansion")).toEqual(at("b"));
    store.expansion.collapse("b");
    expect(store.getFeatureState("expansion")).toEqual(at());
  });

  it("keeps one row expanded in single mode", () => {
    const store = make({ mode: "single" });
    expect(store.expansion.mode).toBe("single");
    store.expansion.toggle("a");
    store.expansion.toggle("b");
    expect(store.getFeatureState("expansion")).toEqual(at("b"));
    store.expansion.expand("c");
    expect(store.getFeatureState("expansion")).toEqual(at("c"));
    store.expansion.toggle("c");
    expect(store.getFeatureState("expansion")).toEqual(at());
  });

  it("expands every given row that can expand, and collapses all", () => {
    const store = make({ canExpand: notBob }, at("z"));
    store.expansion.expandAll(store.computeRows(users).rows);
    expect(store.getFeatureState("expansion")).toEqual(at("z", "a", "c", "d"));
    // The detail rows shown now are skipped, so a second call changes nothing.
    const before = store.getFeatureState("expansion");
    store.expansion.expandAll(store.computeRows(users).rows);
    expect(store.getFeatureState("expansion")).toBe(before);
    store.expansion.collapseAll();
    expect(store.getFeatureState("expansion")).toEqual(at());
  });

  it("does nothing on expandAll in single mode", () => {
    const store = make({ mode: "single" }, at("a"));
    store.expansion.expandAll(store.computeRows(users).rows);
    expect(store.getFeatureState("expansion")).toEqual(at("a"));
  });

  it("writes nothing when nothing changes", () => {
    const store = make(undefined, at("a"));
    const listener = vi.fn<() => void>();
    store.subscribeFeature("expansion", listener);
    store.expansion.expand("a");
    store.expansion.collapse("b");
    store.expansion.expandAll([{ id: "b", canExpand: false }, { id: "c" }]);
    expect(listener).not.toHaveBeenCalled();
    store.expansion.collapseAll();
    store.expansion.collapseAll();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("state", () => {
  it("keeps the last of several starting or bound ids in single mode, as one object", () => {
    expect(make({ mode: "single" }, at("a", "b")).getFeatureState("expansion")).toEqual(at("b"));
    const bound: ControlledBinding<ExpansionState> = { kind: "controlled", state: at("a", "c"), onStateChange: () => {} };
    const store = createTableStore(makeTable({ mode: "single" }), { bind: { expansion: bound } });
    expect(store.getFeatureState("expansion")).toEqual(at("c"));
    expect(store.getFeatureState("expansion")).toBe(store.getFeatureState("expansion"));
  });

  it("wakes only the subscribers of the rows that changed", () => {
    const store = make({ mode: "single" }, at("a"));
    const listeners = { a: vi.fn<() => void>(), b: vi.fn<() => void>(), c: vi.fn<() => void>() };
    store.subscribeRow("expansion", "a", listeners.a);
    store.subscribeRow("expansion", "b", listeners.b);
    store.subscribeRow("expansion", "c", listeners.c);
    store.expansion.toggle("b");
    expect(store.getKeyedState("expansion", "a")).toBe(false);
    expect(store.getKeyedState("expansion", "b")).toBe(true);
    expect(listeners.a).toHaveBeenCalledTimes(1);
    expect(listeners.b).toHaveBeenCalledTimes(1);
    expect(listeners.c).not.toHaveBeenCalled();
  });

  it("reads one row's state", () => {
    expect(isRowExpanded(at("a"), "a")).toBe(true);
    expect(isRowExpanded(at("a"), "b")).toBe(false);
  });

  it("leaves the page, the selection and the request alone", () => {
    const store = make(undefined, at(), 2);
    store.pagination.setPage(1);
    store.selection.selectAllMatching();
    const key = store.getRequestKey();
    store.expansion.toggle("c");
    expect(store.getFeatureState("pagination").pageIndex).toBe(1);
    expect(store.getFeatureState("selection").mode).toBe("all");
    expect(store.getRequestKey()).toBe(key);
  });
});

describe("rows", () => {
  it("puts one detail row under each expanded row", () => {
    const view = make(undefined, at("b")).computeRows(users);
    expect(ids(view)).toEqual(["a", "b", "b:detail", "c", "d"]);
    expect(view.rows[1]).toMatchObject({ kind: "data", canExpand: true, isExpanded: true });
    expect(view.rows[2]).toEqual({
      kind: "detail",
      id: "b:detail",
      index: 1,
      depth: 1,
      parentId: "b",
      canExpand: false,
      isExpanded: false,
      original: users[1],
    });
    expect(view.rows[3]).toMatchObject({ kind: "data", canExpand: true, isExpanded: false });
  });

  it("shows no details for a row that can't expand, listed or not", () => {
    const view = make({ canExpand: notBob }, at("a", "b")).computeRows(users);
    expect(ids(view)).toEqual(["a", "a:detail", "b", "c", "d"]);
    expect(view.rows[2]).toMatchObject({ id: "b", canExpand: false, isExpanded: false });
  });

  it("changes only the toggled row's object", () => {
    const store = make();
    const before = store.computeRows(users).rows;
    store.expansion.toggle("b");
    const open = store.computeRows(users).rows;
    expect([open[0], open[3], open[4]]).toEqual([before[0], before[2], before[3]]);
    expect(open[0]).toBe(before[0]);
    expect(open[3]).toBe(before[2]);
    expect(open[4]).toBe(before[3]);
    expect(open[1]).not.toBe(before[1]);
    // Opening another row keeps the first one's row and detail.
    store.expansion.toggle("d");
    const both = store.computeRows(users).rows;
    expect(both[1]).toBe(open[1]);
    expect(both[2]).toBe(open[2]);
  });

  it("keeps details on their row's page and out of the counts", () => {
    const store = make(undefined, at("b", "c"), 2);
    const view = store.computeRows(users, { pageSize: 2 });
    expect(ids(view)).toEqual(["a", "b", "b:detail"]);
    expect(view).toMatchObject({ matchingCount: 4, totalCount: 4, pageCount: 2, matchingRowIds: ["a", "b", "c", "d"] });
    store.pagination.setPage(1);
    expect(ids(store.computeRows(users))).toEqual(["c", "c:detail", "d"]);
  });

  it("asks canExpand only about the rows on the page", () => {
    const canExpand = vi.fn<(user: User) => boolean>(() => true);
    make({ canExpand }, at(), 2).computeRows(users);
    expect(canExpand.mock.calls).toEqual([[users[0]], [users[1]]]);
  });

  it("keeps rows expanded through sorting and filtering", () => {
    const store = make(undefined, at("b"));
    store.sorting.set("name", "desc");
    expect(ids(store.computeRows(users))).toEqual(["d", "c", "b", "b:detail", "a"]);
    store.filtering.set("q", "ada");
    expect(ids(store.computeRows(users))).toEqual(["a"]);
    store.filtering.clear();
    expect(ids(store.computeRows(users))).toEqual(["d", "c", "b", "b:detail", "a"]);
  });

  it("passes over detail rows another feature added", () => {
    const notes = defineFeature({
      name: "notes",
      rowStage: {
        phase: "flatten",
        run: (rows) => rows.flatMap((row) => [row, { ...row, kind: "detail" as const, id: `${row.id}:note`, parentId: row.id }]),
      },
    });
    const store = createTableStore(
      defineTable<User>()({
        getRowId: (row) => row.id,
        columns: [],
        features: [notes(), expansion()],
        initialState: { expansion: at("a", "a:note") },
      }),
    );
    expect(ids(store.computeRows(users.slice(0, 1)))).toEqual(["a", "a:detail", "a:note"]);
  });
});
