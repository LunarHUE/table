import { describe, expect, it, vi } from "vitest";
import type { ColumnInfo, RowLike, RowStagePhase } from "./contract.js";
import { defineTable } from "./define-table.js";
import { defineFeature, type AnyFeature, type RowStage } from "./feature.js";
import { filtering, remoteFiltering } from "./features/filtering.js";
import { pagination, remotePagination } from "./features/pagination.js";
import { remoteSorting, sorting } from "./features/sorting.js";
import { problem } from "./problem.js";
import { createRow, createRowPipeline, type Row } from "./row-pipeline.js";
import { createTableStore } from "./store.js";

interface User {
  readonly id: string;
  readonly name: string;
}

const users: readonly User[] = [
  { id: "a", name: "Ada" },
  { id: "b", name: "Bob" },
  { id: "c", name: "Cy" },
  { id: "d", name: "Dee" },
];
const columns: readonly ColumnInfo[] = [{ id: "name" }];
const empty: readonly string[] = [];
const key = () => "k2";
const ids = (rows: readonly RowLike[]) => rows.map((row) => row.id);

/** A pipeline over `features`, reading state from a map the test changes. */
function setup(features: readonly AnyFeature[]) {
  const def = defineTable<User>()({ getRowId: (row) => row.id, columns: (col) => [col.key("name")], features });
  const state = new Map<string, unknown>();
  // A slice nobody set reads as an empty list, the stages' starting state.
  const compute = createRowPipeline(def, (name) => state.get(name) ?? empty);
  return { state, compute };
}

/** A stage that logs its phase and keeps the rows whose id isn't in its state. */
function stage(name: string, phase: RowStagePhase, log: string[], reads?: readonly string[]) {
  return defineFeature({
    name,
    state: { initial: [] as readonly string[] },
    rowStage: {
      phase,
      ...(reads ? { reads } : {}),
      run: (rows, ctx) => {
        log.push(name);
        return rows.filter((row) => !ctx.state.includes(row.id));
      },
    },
  })();
}

/** A custom pagination feature with these stages. */
const pager = (rowStage: readonly RowStage<unknown, void>[]) => defineFeature({ name: "pagination", rowStage })();

describe("createRowPipeline", () => {
  it("makes frozen data rows with the ids getRowId returns", () => {
    const getRowId = vi.fn<(row: User) => string>((row) => row.id);
    const def = defineTable<User>()({ getRowId, columns: (col) => [col.key("name")] });
    const view = createRowPipeline(def, () => undefined)(users, columns);
    expect(getRowId).toHaveBeenNthCalledWith(2, users[1], { index: 1, parentId: null });
    expect(view.rows[1]).toEqual({
      kind: "data",
      id: "b",
      index: 1,
      depth: 0,
      parentId: null,
      canExpand: false,
      isExpanded: false,
      original: users[1],
    });
    expect(Object.isFrozen(view.rows[1])).toBe(true);
    expect(Object.isFrozen(view.rows)).toBe(true);
  });

  it("throws row:duplicate-id for two rows with one id", () => {
    const { compute } = setup([]);
    expect(() => compute([...users, { id: "b", name: "Other" }], columns)).toThrow(problem("row:duplicate-id", "b"));
  });

  it("keeps row objects whose fields didn't change", () => {
    const { compute } = setup([]);
    const first = compute(users, columns);
    expect(compute(users, columns)).toBe(first);
    // A new array of the same items keeps the rows array too.
    expect(compute([...users], columns).rows).toBe(first.rows);
    const renamed = [users[0], { id: "b", name: "Bea" }, users[2], users[3]].filter((user) => user !== undefined);
    const next = compute(renamed, columns).rows;
    expect(next).not.toBe(first.rows);
    expect(next[0]).toBe(first.rows[0]);
    expect(next[1]).not.toBe(first.rows[1]);
    expect(next[2]).toBe(first.rows[2]);
    // A row that moves gets a new index, and so a new object.
    const moved = compute([users[1], users[0]].filter((user) => user !== undefined), columns).rows;
    expect(moved[0]?.index).toBe(0);
    expect(moved[0]).not.toBe(next[1]);
  });

  it("runs stages phase by phase, in feature order within a phase", () => {
    const log: string[] = [];
    const { compute } = setup([
      stage("dec", "decorate", log),
      stage("win", "window", log),
      stage("flat", "flatten", log),
      stage("sort2", "sort", log),
      stage("filt", "filter", log),
      stage("sort1", "sort", log),
    ]);
    compute(users, columns);
    expect(log).toEqual(["filt", "sort2", "sort1", "flat", "win", "dec"]);
  });

  it("runs a feature's stages by phase, and in list order within one", () => {
    const log: string[] = [];
    const step = (name: string, phase: RowStagePhase) => ({
      phase,
      run: (rows: readonly RowLike[]) => {
        log.push(name);
        return rows;
      },
    });
    const grouping = defineFeature({
      name: "grouping",
      rowStage: [step("subtotals", "flatten"), step("group1", "sort"), step("group2", "sort"), step("dec", "decorate")],
    })();
    const { compute } = setup([grouping, stage("flat", "flatten", log), stage("filt", "filter", log)]);
    compute(users, columns);
    expect(log).toEqual(["filt", "group1", "group2", "subtotals", "flat", "dec"]);
  });

  it("caches each of a feature's stages on its own", () => {
    const log: string[] = [];
    const grouping = defineFeature({
      name: "grouping",
      state: { initial: empty },
      rowStage: [
        {
          phase: "sort",
          run: (rows) => {
            log.push("sort");
            return rows;
          },
        },
        {
          phase: "decorate",
          reads: ["marks"],
          run: (rows) => {
            log.push("decorate");
            return rows;
          },
        },
      ],
    })();
    const { state, compute } = setup([grouping]);
    compute(users, columns);
    state.set("marks", ["a"]);
    compute(users, columns);
    expect(log).toEqual(["sort", "decorate", "decorate"]);
    state.set("grouping", ["name"]);
    compute(users, columns);
    expect(log).toEqual(["sort", "decorate", "decorate", "sort", "decorate"]);
  });

  it("groups and adds subtotals in one feature, before the page is cut", () => {
    const totals = defineFeature.forRow<User>()({
      name: "totals",
      rowStage: [
        {
          phase: "flatten",
          run: (rows) => rows.flatMap((row) => [row, { ...row, kind: "detail", id: `${row.id}:total`, parentId: row.id }]),
        },
        // `toSorted` is newer than the ES2020 lib, and the spread made a copy to sort.
        // oxlint-disable-next-line unicorn/no-array-sort
        { phase: "sort", run: (rows) => [...rows].sort((a, b) => b.original.name.localeCompare(a.original.name)) },
      ],
    })();
    const page = defineFeature({ name: "page", rowStage: { phase: "window", run: (rows) => rows.slice(0, 3) } })();
    const view = setup([page, totals]).compute(users, columns);
    expect(ids(view.rows)).toEqual(["d", "d:total", "c"]);
    expect(view.matchingCount).toBe(4);
  });

  it("knows the total when pagination's list of stages isn't empty", () => {
    expect(setup([pager([{ phase: "window", run: (rows) => rows }])]).compute(users, columns).isTotalKnown).toBe(true);
    expect(setup([pager([])]).compute(users, columns).isTotalKnown).toBe(false);
  });

  it("runs a stage again only when its input, its state or a slice it reads changes", () => {
    const log: string[] = [];
    const { state, compute } = setup([stage("filt", "filter", log), stage("sorter", "sort", log, ["filters"])]);
    const first = compute(users, columns);
    expect(log).toEqual(["filt", "sorter"]);

    // A slice no stage reads, such as column visibility, runs nothing.
    state.set("visibility", ["name"]);
    expect(compute(users, columns)).toBe(first);
    expect(log).toEqual(["filt", "sorter"]);

    state.set("filters", { name: "x" });
    compute(users, columns);
    expect(log).toEqual(["filt", "sorter", "sorter"]);

    state.set("filt", ["a"]);
    expect(ids(compute(users, columns).rows)).toEqual(["b", "c", "d"]);
    expect(log).toEqual(["filt", "sorter", "sorter", "filt", "sorter"]);

    // Equal data in a new array doesn't run anything.
    compute([...users], columns);
    expect(log).toHaveLength(5);
  });

  it("counts matching rows before the window phase", () => {
    const log: string[] = [];
    const page = defineFeature({
      name: "page",
      state: { initial: 2 },
      rowStage: { phase: "window", run: (rows, ctx) => rows.slice(0, ctx.state) },
    })();
    const { state, compute } = setup([stage("filt", "filter", log), page]);
    state.set("page", 2);
    state.set("filt", ["d"]);
    const view = compute(users, columns);
    expect(ids(view.rows)).toEqual(["a", "b"]);
    expect(view.matchingCount).toBe(3);
    expect(view.totalCount).toBe(3);
    expect(view.pageCount).toBeUndefined();
    expect(compute(users, columns, { pageSize: 2 }).pageCount).toBe(2);
    const remote = compute(users, columns, { totalCount: 41, pageSize: 10, error: "boom", isPlaceholder: true });
    expect(remote).toMatchObject({ totalCount: 41, pageCount: 5, error: "boom", isPlaceholder: true, isStale: false });
    expect(compute(users, columns, { pageSize: 0 }).pageCount).toBeUndefined();
  });

  it("counts data rows only as matching, not detail rows", () => {
    const details = defineFeature({
      name: "details",
      state: { initial: null },
      rowStage: {
        phase: "flatten",
        run: (rows) => rows.flatMap((row): RowLike[] => [row, { ...row, kind: "detail", id: `${row.id}:detail`, parentId: row.id }]),
      },
    })();
    const page = defineFeature({ name: "page", state: { initial: null }, rowStage: { phase: "window", run: (rows) => rows.slice(0, 3) } })();
    const { compute } = setup([details, page]);
    const view = compute(users, columns, { pageSize: 2 });
    expect(ids(view.rows)).toEqual(["a", "a:detail", "b"]);
    expect(view).toMatchObject({ matchingCount: 4, totalCount: 4, pageCount: 2 });
  });

  it("keeps the matching count across page turns and updates it with the filter, detail rows and data", () => {
    let reads = 0;
    const details = defineFeature({
      name: "details",
      state: { initial: empty },
      rowStage: {
        phase: "flatten",
        run: (rows, ctx) =>
          rows.flatMap((row): RowLike[] => {
            const counted: RowLike = {
              ...row,
              get kind() {
                reads += 1;
                return row.kind;
              },
            };
            return ctx.state.includes(row.id) ? [counted, { ...row, kind: "detail", id: `${row.id}:detail`, parentId: row.id }] : [counted];
          }),
      },
    })();
    const page = defineFeature({
      name: "page",
      state: { initial: empty },
      rowStage: { phase: "window", run: (rows, ctx) => rows.filter((row) => ctx.state.includes(row.id)) },
    })();
    const { state, compute } = setup([stage("filt", "filter", []), details, page]);
    const first = compute(users, columns);
    expect(first.matchingCount).toBe(4);

    // An empty page reads no row itself, so any read would be a recount.
    reads = 0;
    state.set("page", ["nobody"]);
    const turned = compute(users, columns);
    expect(turned.matchingCount).toBe(4);
    expect(turned.matchingRowIds).toBe(first.matchingRowIds);
    expect(reads).toBe(0);

    state.set("filt", ["d"]);
    expect(compute(users, columns).matchingCount).toBe(3);
    state.set("details", ["a"]);
    expect(compute(users, columns).matchingCount).toBe(3);
    expect(compute([...users, { id: "e", name: "Eve" }], columns).matchingCount).toBe(4);
  });

  it("counts every row as matching without a window stage", () => {
    const { compute } = setup([]);
    expect(compute(users, columns)).toMatchObject({ matchingCount: 4, isTotalKnown: true });
  });

  it("marks the view stale when its request key differs from the table's", () => {
    const { compute } = setup([]);
    expect(compute(users, columns, { requestKey: "k1" }, key).isStale).toBe(true);
    expect(compute(users, columns, { requestKey: "k2" }, key).isStale).toBe(false);
    expect(compute(users, columns, {}, key).isStale).toBe(false);
  });

  it("makes detail rows from a flatten stage and keeps them across runs", () => {
    const expand = defineFeature({
      name: "expand",
      state: { initial: [] as readonly string[] },
      rowStage: {
        phase: "flatten",
        run: (rows, ctx) =>
          rows.flatMap((row): RowLike[] => {
            if (!ctx.state.includes(row.id)) return [row];
            const open: RowLike = { ...row, canExpand: true, isExpanded: true };
            return [open, { kind: "detail", id: `${row.id}:detail`, index: row.index, depth: 1, parentId: row.id, original: row.original }];
          }),
      },
    })();
    const { state, compute } = setup([expand]);
    state.set("expand", ["b"]);
    const rows = compute(users, columns).rows;
    expect(rows.map((row) => `${row.kind}:${row.id}`)).toEqual(["data:a", "data:b", "detail:b:detail", "data:c", "data:d"]);
    const detail: Row<User> | undefined = rows[2];
    if (detail?.kind !== "detail") throw new Error("expected a detail row");
    expect(detail.parentId).toBe("b");
    expect(detail.original).toBe(users[1]);
    expect(rows[1]).toMatchObject({ canExpand: true, isExpanded: true });
    // Without a window stage, the detail row still isn't a match.
    expect(compute(users, columns).matchingCount).toBe(4);

    // The stage runs again with equal state and makes new objects; the rows stay the same objects.
    state.set("expand", ["b"]);
    const again = compute(users, columns).rows;
    expect(again).toBe(rows);
  });
});

/** A stage that copies every row and puts a detail row under the ones in its state. */
const expand = (log: string[] = []) =>
  defineFeature({
    name: "expand",
    state: { initial: empty },
    rowStage: {
      phase: "flatten",
      run: (rows, ctx) => {
        log.push("expand");
        return rows.flatMap((row): RowLike[] => {
          if (!ctx.state.includes(row.id)) return [{ ...row }];
          return [{ ...row, canExpand: true, isExpanded: true }, { ...row, kind: "detail", id: `${row.id}:detail`, parentId: row.id }];
        });
      },
    },
  })();

describe("orderedRows", () => {
  it("has the filtered, sorted and detail rows of every page", () => {
    const def = defineTable<User>()({
      getRowId: (row) => row.id,
      columns: (col) => [col.key("name", { sortable: true })],
      features: [
        filtering<{ hide: string }, User>({ initial: { hide: "b" }, rows: (user, filters) => user.id !== filters.hide }),
        sorting(),
        expand(),
        pagination({ sizes: [2] }),
      ],
      initialState: { sorting: [{ id: "name", desc: true }], expand: ["c"] },
    });
    const store = createTableStore(def);
    const first = store.computeRows(users);
    expect(ids(first.rows)).toEqual(["d", "c", "c:detail"]);
    expect(ids(first.orderedRows ?? [])).toEqual(["d", "c", "c:detail", "a"]);

    // A new page keeps the array, and both lists hold the same row objects.
    store.pagination.setPage(1);
    const second = store.computeRows(users);
    expect(ids(second.rows)).toEqual(["a"]);
    expect(second.orderedRows).toBe(first.orderedRows);
    expect(second.rows[0]).toBe(second.orderedRows?.[3]);
    expect(first.rows[2]).toBe(first.orderedRows?.[2]);
  });

  it("is the array the last stage before the window made, with no stage run again", () => {
    const log: string[] = [];
    const outputs: (readonly RowLike[])[] = [];
    const sorter = defineFeature({
      name: "sorter",
      rowStage: {
        phase: "sort",
        run: (rows) => {
          log.push("sorter");
          const output = rows.flatMap((_, index) => rows[rows.length - 1 - index] ?? []);
          outputs.push(output);
          return output;
        },
      },
    })();
    const { state, compute } = setup([stage("filt", "filter", log), sorter, stage("win", "window", log)]);
    const first = compute(users, columns);
    expect(first.orderedRows).toBe(outputs[0]);
    expect(log).toEqual(["filt", "sorter", "win"]);
    state.set("win", ["a"]);
    const second = compute(users, columns);
    expect(second.orderedRows).toBe(outputs[0]);
    expect(log).toEqual(["filt", "sorter", "win", "win"]);
  });

  it("makes a new view when only rows on another page change", () => {
    const { compute } = setup([defineFeature({ name: "page", rowStage: { phase: "window", run: (rows) => rows.slice(0, 1) } })()]);
    const first = compute(users, columns);
    const next = compute(users.map((user) => (user.id === "d" ? { id: "d", name: "Dot" } : user)), columns);
    expect(next.rows).toBe(first.rows);
    expect(next).not.toBe(first);
    expect(next.orderedRows?.[3]?.original.name).toBe("Dot");
  });

  it("keeps the array and its rows when a stage makes equal rows again", () => {
    const log: string[] = [];
    const { state, compute } = setup([expand(log), stage("win", "window", log)]);
    state.set("expand", ["b"]);
    const first = compute(users, columns);
    state.set("expand", ["b"]);
    expect(compute(users, columns)).toBe(first);
    expect(log).toEqual(["expand", "win", "expand", "win"]);
    state.set("expand", ["b", "c"]);
    const next = compute(users, columns);
    expect(next.orderedRows?.[2]).toBe(first.orderedRows?.[2]);
    expect(next.orderedRows?.[3]).not.toBe(first.orderedRows?.[3]);
  });

  it("leaves out rows a decorate stage adds, with or without pagination", () => {
    const total = defineFeature({
      name: "total",
      rowStage: { phase: "decorate", run: (rows) => rows.flatMap((row) => (row.id === "a" ? [row, { ...row, id: "total" }] : [row])) },
    })();
    const view = setup([total]).compute(users, columns);
    expect(ids(view.rows)).toEqual(["a", "total", "b", "c", "d"]);
    expect(ids(view.orderedRows ?? [])).toEqual(["a", "b", "c", "d"]);
    const { state, compute } = setup([pagination(), total]);
    state.set("pagination", { pageIndex: 0, pageSize: 1 });
    const paged = compute(users, columns);
    expect(ids(paged.rows)).toEqual(["a", "total"]);
    expect(ids(paged.orderedRows ?? [])).toEqual(["a", "b", "c", "d"]);
  });

  it("is undefined when the server filters or pages, even with a total", () => {
    for (const feature of [remoteFiltering({ initial: { q: "" } }), remotePagination()]) {
      const view = setup([feature]).compute(users, columns, { totalCount: 4 });
      expect(view.rows).toHaveLength(4);
      expect(view.orderedRows).toBeUndefined();
    }
  });

  it("is set when the server only sorts, since every row is here", () => {
    expect(ids(setup([remoteSorting()]).compute(users, columns).orderedRows ?? [])).toEqual(["a", "b", "c", "d"]);
  });
});

describe("createRow", () => {
  const user: User = { id: "z", name: "Zed" };

  it("makes a frozen top-level data row, like the pipeline's own", () => {
    const row = createRow({ id: "z", original: user });
    expect(row).toEqual(setup([]).compute([user], columns).rows[0]);
    expect(Object.isFrozen(row)).toBe(true);
    expect(row.original).toBe(user);
    expect(Object.isFrozen(user)).toBe(false);
  });

  it("takes the fields that differ", () => {
    const fields = { id: "total", index: 3, depth: 1, parentId: "a", canExpand: true, isExpanded: true };
    expect(createRow({ ...fields, original: user })).toEqual({ kind: "data", ...fields, original: user });
  });
});
