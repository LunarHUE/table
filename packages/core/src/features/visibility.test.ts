import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { computeHeaderGroups } from "../column-pipeline.js";
import type { ColumnViewInfo, ColumnZone } from "../contract.js";
import { defineTable } from "../define-table.js";
import { filtering, pagination, seen, stageRuns, users, type User } from "../fixtures/table.js";
import { defineFeature } from "../feature.js";
import { resolveTableState } from "../state-adapter.js";
import { createTableStore } from "../store.js";
import { remoteSorting } from "./sorting.js";
import {
  columnLayout,
  columnSizeVars,
  columnVisible,
  isColumnVisible,
  pinStyle,
  visibility,
  type ColumnLayoutState,
  type VisibilityState,
} from "./visibility.js";

const columns = [
  { id: "name", sortable: true, getValue: (row: User) => row.name },
  { id: "email", getValue: (row: User) => row.email },
  { id: "age", sortable: true, getValue: (row: User) => row.age },
] as const;

type Id = (typeof columns)[number]["id"];

const makeVisibility = (initial?: { readonly hidden: readonly Id[] }, omitColumns?: readonly string[]) =>
  createTableStore(
    defineTable<User>()({
      getRowId: (row) => row.id,
      columns,
      features: [filtering(), pagination(), remoteSorting(), visibility()],
      ...(initial ? { initialState: { visibility: initial } } : {}),
    }),
    omitColumns ? { omitColumns } : {},
  );

interface Layout {
  readonly hidden: readonly Id[];
  readonly order: readonly Id[];
  readonly pinned: { readonly start: readonly Id[]; readonly end: readonly Id[] };
  readonly sizes: Readonly<Record<string, number>>;
}

const makeLayout = (initial?: Layout) =>
  createTableStore(
    defineTable<User>()({
      getRowId: (row) => row.id,
      columns,
      features: [filtering(), pagination(), remoteSorting(), columnLayout()],
      ...(initial ? { initialState: { columnLayout: initial } } : {}),
    }),
  );

// Saved states, as an app loading `localStorage` would read them: the guards trust the JSON's ids.
const savedVisibility = (saved: unknown): saved is { readonly hidden: readonly Id[] } => typeof saved === "object" && saved !== null;
const savedLayout = (saved: unknown): saved is Layout => typeof saved === "object" && saved !== null;

const view = (id: string, size?: number): ColumnViewInfo => ({
  id,
  visible: true,
  zone: "center",
  order: 0,
  ...(size === undefined ? {} : { size }),
});

type Store = ReturnType<typeof makeVisibility> | ReturnType<typeof makeLayout>;

const shown = (table: Store) => table.getColumns().visibleColumns.map((column) => column.id);
const all = (table: Store) => table.getColumns().allColumns.map((column) => column.id);

beforeEach(() => {
  stageRuns.filter = 0;
  stageRuns.sort = 0;
  stageRuns.window = 0;
  seen.sources = [];
});

describe("selectors", () => {
  it("read whether a column shows", () => {
    const state: VisibilityState = { hidden: ["email"] };
    expect(isColumnVisible(state, "email")).toBe(false);
    expect(isColumnVisible(state, "name")).toBe(true);
    expect(columnVisible("email")(state)).toBe(false);
  });

  it("make CSS variables for the columns with a size", () => {
    expect(columnSizeVars([view("name", 120), view("email"), view("age", 64.5)])).toEqual({
      "--col-name-size": "120px",
      "--col-age-size": "64.5px",
    });
  });
});

describe("pinStyle", () => {
  const zones: readonly ColumnZone[] = ["start", "start", "start", "center", "end", "end", "end"];
  const shownColumns = zones.map((zone, order): ColumnViewInfo => ({ id: "abcdefg".charAt(order), zone, order, visible: true }));
  const cell = (zone: ColumnZone | undefined, ...columnIds: string[]) => pinStyle(shownColumns, { zone, columnIds });
  const styles = (options?: { readonly defaultWidth?: number }) => shownColumns.map((column) => pinStyle(shownColumns, column, options));

  it("sums the widths between a pinned column and its edge", () => {
    expect(styles()).toEqual([
      { position: "sticky", left: "0px" },
      { position: "sticky", left: "calc(var(--col-a-size, 120px))" },
      { position: "sticky", left: "calc(var(--col-a-size, 120px) + var(--col-b-size, 120px))" },
      {},
      { position: "sticky", right: "calc(var(--col-f-size, 120px) + var(--col-g-size, 120px))" },
      { position: "sticky", right: "calc(var(--col-g-size, 120px))" },
      { position: "sticky", right: "0px" },
    ]);
  });

  it("falls back to defaultWidth for a column without a width", () => {
    expect(styles({ defaultWidth: 80 })[1]?.left).toBe("calc(var(--col-a-size, 80px))");
  });

  it("gives a column that isn't among the shown ones no style", () => {
    expect(pinStyle(shownColumns, { id: "gone", zone: "start", order: 0, visible: true })).toEqual({});
  });

  it("places a header cell by the columns it covers", () => {
    expect(cell("start", "a", "b")).toEqual({ position: "sticky", left: "0px" });
    expect(cell("start", "b", "c")).toEqual({ position: "sticky", left: "calc(var(--col-a-size, 120px))" });
    expect(cell("end", "e", "f")).toEqual({ position: "sticky", right: "calc(var(--col-g-size, 120px))" });
    expect(cell("center", "d")).toEqual({});
    expect(cell(undefined, "c", "d")).toEqual({});
  });

  it("lines up split group cells with their columns, and moves with the width variables", () => {
    const table = createTableStore(
      defineTable<User>()({
        getRowId: (row) => row.id,
        columns: (col) => [col.key("name", { group: "who" }), col.key("email", { group: "who" }), col.key("age", { group: "who" })],
        features: [columnLayout()],
        initialState: { columnLayout: { hidden: [], order: [], pinned: { start: ["name", "email"], end: [] }, sizes: {} } },
      }),
    );
    const read = () => {
      const { visibleColumns } = table.getColumns();
      const headers = computeHeaderGroups(visibleColumns, undefined, { splitZones: true }).flatMap((group) => group.headers);
      return headers.map((header) => pinStyle(visibleColumns, header));
    };
    const before = read();
    expect(before.map((style) => style.left)).toEqual(["0px", undefined, "0px", "calc(var(--col-name-size, 120px))", undefined]);
    // A resize changes the variable the offset reads, and not the offset.
    table.columnLayout.setSize("name", 200);
    expect(columnSizeVars(table.getColumns().visibleColumns)).toEqual({ "--col-name-size": "200px" });
    expect(read()).toEqual(before);
  });
});

describe("visibility", () => {
  it("toggles, sets, replaces, shows all and resets", () => {
    const table = makeVisibility({ hidden: ["age"] });
    expect(shown(table)).toEqual(["name", "email"]);
    table.visibility.toggle("email");
    expect(table.getFeatureState("visibility").hidden).toEqual(["age", "email"]);
    expect(shown(table)).toEqual(["name"]);
    table.visibility.toggle("age");
    expect(shown(table)).toEqual(["name", "age"]);
    table.visibility.set("name", false);
    table.visibility.set("age", true);
    expect(table.getFeatureState("visibility").hidden).toEqual(["email", "name"]);
    table.visibility.setHidden(["age"]);
    expect(shown(table)).toEqual(["name", "email"]);
    table.visibility.showAll();
    expect(shown(table)).toEqual(["name", "email", "age"]);
    table.visibility.reset();
    expect(table.getFeatureState("visibility")).toEqual({ hidden: ["age"] });
  });

  it("keeps hidden columns in allColumns with order -1", () => {
    const table = makeVisibility({ hidden: ["email"] });
    expect(all(table)).toEqual(["name", "email", "age"]);
    expect(table.getColumns().allColumns.map((column) => column.order)).toEqual([0, -1, 1]);
  });

  it("keeps the state when a write changes nothing", () => {
    const table = makeVisibility({ hidden: ["age"] });
    const before = table.getFeatureState("visibility");
    table.visibility.set("age", false);
    table.visibility.set("name", true);
    expect(table.getFeatureState("visibility")).toBe(before);
    const columnsBefore = table.getColumns();
    table.visibility.set("age", false);
    expect(table.getColumns()).toBe(columnsBefore);
  });

  it("drops stale and duplicate ids from a saved state, and keeps a valid one", () => {
    const saved: unknown = JSON.parse('{"hidden":["email","gone","email"]}');
    if (!savedVisibility(saved)) throw new Error("not a saved state");
    const table = makeVisibility(saved);
    expect(table.getFeatureState("visibility")).toEqual({ hidden: ["email"] });
    expect(shown(table)).toEqual(["name", "age"]);

    const valid = { hidden: ["age"] } as const;
    expect(makeVisibility(valid).getFeatureState("visibility")).toBe(valid);
  });

  it("wakes only the column whose visibility changed", () => {
    const table = makeVisibility();
    const name = vi.fn<() => void>();
    const email = vi.fn<() => void>();
    table.subscribeColumn("visibility", "name", name);
    table.subscribeColumn("visibility", "email", email);
    table.visibility.toggle("email");
    expect([name.mock.calls.length, email.mock.calls.length]).toEqual([0, 1]);
    expect(table.getKeyedState("visibility", "email")).toBe(false);
    expect(table.getKeyedState("visibility", "name")).toBe(true);
  });

  it("never re-runs the row pipeline or resets the page", () => {
    const table = makeVisibility();
    table.pagination.setPage(1);
    const rows = table.computeRows(users);
    const runs = { ...stageRuns };
    seen.sources = [];
    table.visibility.toggle("email");
    table.visibility.setHidden(["name", "age"]);
    table.visibility.showAll();
    expect(table.computeRows(users)).toBe(rows);
    expect(stageRuns).toEqual(runs);
    expect(seen.sources).toEqual([]);
    expect(table.getFeatureState("pagination").pageIndex).toBe(1);
  });

  it("can't show a column the app omits", () => {
    const table = makeVisibility(undefined, ["email"]);
    table.visibility.set("email", true);
    table.visibility.showAll();
    expect(all(table)).toEqual(["name", "age"]);
  });

  it("stays out of the request", () => {
    const table = makeVisibility({ hidden: ["age"] });
    expect(Object.keys(table.getRequest())).toEqual(["filtering", "sorting"]);
  });
});

describe("columnLayout", () => {
  const empty: Layout = { hidden: [], order: [], pinned: { start: [], end: [] }, sizes: {} };

  it("shows and hides columns", () => {
    const table = makeLayout();
    table.columnLayout.setVisible("email", false);
    table.columnLayout.toggleVisible("age");
    expect(shown(table)).toEqual(["name"]);
    table.columnLayout.toggleVisible("age");
    expect(shown(table)).toEqual(["name", "age"]);
    table.columnLayout.showAll();
    expect(shown(table)).toEqual(["name", "email", "age"]);
  });

  it("orders columns, with unlisted ones after in definition order", () => {
    const table = makeLayout();
    table.columnLayout.setOrder(["age"]);
    expect(shown(table)).toEqual(["age", "name", "email"]);
    table.columnLayout.moveColumn("name", 2);
    expect(shown(table)).toEqual(["age", "email", "name"]);
    expect(table.getFeatureState("columnLayout").order).toEqual(["age", "email", "name"]);
    table.columnLayout.moveColumn("name", -5);
    expect(shown(table)).toEqual(["name", "age", "email"]);
    table.columnLayout.moveColumn("email", 99);
    expect(shown(table)).toEqual(["name", "age", "email"]);
    const before = table.getFeatureState("columnLayout");
    table.columnLayout.moveColumn("email", 2);
    table.columnLayout.moveColumn("nope", 0);
    expect(table.getFeatureState("columnLayout")).toBe(before);
  });

  it("pins columns to the start or end and unpins them", () => {
    const table = makeLayout();
    table.columnLayout.pin("age", "start");
    table.columnLayout.pin("name", "end");
    let zones = table.getColumns().zones;
    expect(zones.start.map((column) => column.id)).toEqual(["age"]);
    expect(zones.center.map((column) => column.id)).toEqual(["email"]);
    expect(zones.end.map((column) => column.id)).toEqual(["name"]);
    expect(shown(table)).toEqual(["age", "email", "name"]);

    table.columnLayout.pin("name", "start");
    expect(table.getFeatureState("columnLayout").pinned).toEqual({ start: ["age", "name"], end: [] });
    zones = table.getColumns().zones;
    expect(zones.start.map((column) => column.id)).toEqual(["age", "name"]);

    table.columnLayout.pin("age", "center");
    table.columnLayout.pin("name", "center");
    expect(table.getFeatureState("columnLayout").pinned).toEqual({ start: [], end: [] });
    expect(shown(table)).toEqual(["name", "email", "age"]);
  });

  it("sizes columns and turns sizes into CSS variables", () => {
    const table = makeLayout();
    table.columnLayout.setSize("name", 180);
    table.columnLayout.setSize("age", 0);
    table.columnLayout.setSize("email", Number.NaN);
    expect(table.getFeatureState("columnLayout").sizes).toEqual({ name: 180 });
    expect(table.getColumns().visibleColumns[0]?.size).toBe(180);
    expect(columnSizeVars(table.getColumns().visibleColumns)).toEqual({ "--col-name-size": "180px" });
    table.columnLayout.setSize("name", undefined);
    expect(table.getFeatureState("columnLayout").sizes).toEqual({});
    expect(columnSizeVars(table.getColumns().visibleColumns)).toEqual({});
  });

  it("resets to the starting layout", () => {
    const start: Layout = { ...empty, hidden: ["email"], sizes: { age: 50 } };
    const table = makeLayout(start);
    table.columnLayout.showAll();
    table.columnLayout.setSize("age", 90);
    table.columnLayout.pin("name", "end");
    table.columnLayout.reset();
    expect(table.getFeatureState("columnLayout")).toBe(start);
  });

  it("drops stale, duplicate and bad entries from a saved layout, and keeps a valid one", () => {
    const saved: unknown = JSON.parse(
      JSON.stringify({
        hidden: ["gone", "email", "email"],
        order: ["age", "gone", "age", "name"],
        pinned: { start: ["name", "gone"], end: ["name", "age", "age"] },
        sizes: { name: 100, gone: 50, email: -4, age: "wide" },
      }),
    );
    if (!savedLayout(saved)) throw new Error("not a saved state");
    const table = makeLayout(saved);
    expect(table.getFeatureState("columnLayout")).toEqual({
      hidden: ["email"],
      order: ["age", "name"],
      pinned: { start: ["name"], end: ["age"] },
      sizes: { name: 100 },
    });

    const valid: Layout = { hidden: ["age"], order: ["email"], pinned: { start: ["name"], end: [] }, sizes: { email: 70 } };
    expect(makeLayout(valid).getFeatureState("columnLayout")).toBe(valid);
  });

  it("wakes only the column whose layout changed", () => {
    const table = makeLayout();
    const name = vi.fn<() => void>();
    const email = vi.fn<() => void>();
    table.subscribeColumn("columnLayout", "name", name);
    table.subscribeColumn("columnLayout", "email", email);
    table.columnLayout.setSize("email", 200);
    table.columnLayout.pin("email", "end");
    table.columnLayout.setVisible("email", false);
    table.columnLayout.setOrder(["email", "age"]);
    expect([name.mock.calls.length, email.mock.calls.length]).toEqual([0, 3]);
    expect(table.getKeyedState("columnLayout", "email")).toBe("0:end:200");
    expect(table.getKeyedState("columnLayout", "name")).toBe("1:center:");
  });

  it("never re-runs the row pipeline or resets the page", () => {
    const table = makeLayout();
    table.pagination.setPage(1);
    const rows = table.computeRows(users);
    const runs = { ...stageRuns };
    seen.sources = [];
    table.columnLayout.setVisible("email", false);
    table.columnLayout.moveColumn("age", 0);
    table.columnLayout.pin("name", "start");
    table.columnLayout.setSize("name", 120);
    expect(table.computeRows(users)).toBe(rows);
    expect(stageRuns).toEqual(runs);
    expect(seen.sources).toEqual([]);
    expect(table.getFeatureState("pagination").pageIndex).toBe(1);
  });

  it("stays out of the request", () => {
    const table = makeLayout({ ...empty, hidden: ["age"] });
    expect(Object.keys(table.getRequest())).toEqual(["filtering", "sorting"]);
  });
});

describe("columnLayout.moveColumn", () => {
  const wide = ["a", "b", "c", "d", "e", "f"].map((id) => ({ id, getValue: (row: User) => row.name }));
  interface WideLayout {
    readonly hidden: readonly string[];
    readonly order: readonly string[];
    readonly pinned: { readonly start: readonly string[]; readonly end: readonly string[] };
    readonly sizes: Readonly<Record<string, number>>;
  }
  const blank: WideLayout = { hidden: [], order: [], pinned: { start: [], end: [] }, sizes: {} };
  const makeWide = (initial: Partial<WideLayout> = {}, omitColumns?: readonly string[]) =>
    createTableStore(
      defineTable<User>()({
        getRowId: (row) => row.id,
        columns: wide,
        features: [columnLayout()],
        initialState: { columnLayout: { ...blank, ...initial } },
      }),
      omitColumns ? { omitColumns } : {},
    );
  const ids = (table: ReturnType<typeof makeWide>) => table.getColumns().visibleColumns.map((column) => column.id);
  const layout = (table: ReturnType<typeof makeWide>) => table.getFeatureState("columnLayout");

  it("lands a center column at the shown index when columns are pinned to the start", () => {
    const table = makeWide({ pinned: { start: ["e"], end: [] } });
    expect(ids(table)).toEqual(["e", "a", "b", "c", "d", "f"]);
    table.columnLayout.moveColumn("c", 1);
    expect(ids(table)).toEqual(["e", "c", "a", "b", "d", "f"]);
    table.columnLayout.moveColumn("c", 4);
    expect(ids(table)).toEqual(["e", "a", "b", "d", "c", "f"]);
  });

  it("lands a center column at the shown index when both sides are pinned", () => {
    const table = makeWide({ pinned: { start: ["e"], end: ["b"] } });
    expect(ids(table)).toEqual(["e", "a", "c", "d", "f", "b"]);
    table.columnLayout.moveColumn("f", 1);
    expect(ids(table)).toEqual(["e", "f", "a", "c", "d", "b"]);
    table.columnLayout.moveColumn("f", 3);
    expect(ids(table)).toEqual(["e", "a", "c", "f", "d", "b"]);
    expect(layout(table).pinned).toEqual({ start: ["e"], end: ["b"] });
  });

  it("clamps a center column to the center when the index is in a pinned zone", () => {
    const table = makeWide({ pinned: { start: ["e"], end: ["b"] } });
    table.columnLayout.moveColumn("c", 0);
    expect(ids(table)).toEqual(["e", "c", "a", "d", "f", "b"]);
    table.columnLayout.moveColumn("c", 5);
    expect(ids(table)).toEqual(["e", "a", "d", "f", "c", "b"]);
    table.columnLayout.moveColumn("c", 99);
    table.columnLayout.moveColumn("a", -3);
    expect(ids(table)).toEqual(["e", "a", "d", "f", "c", "b"]);
    expect(layout(table).pinned).toEqual({ start: ["e"], end: ["b"] });
  });

  it("keeps pinned columns' slots in order, so unpinning puts them back", () => {
    const table = makeWide({ pinned: { start: ["e"], end: ["b"] } });
    table.columnLayout.moveColumn("c", 1);
    expect(layout(table).order).toEqual(["c", "b", "a", "d", "e", "f"]);
    table.columnLayout.pin("b", "center");
    table.columnLayout.pin("e", "center");
    expect(ids(table)).toEqual(["c", "b", "a", "d", "e", "f"]);
  });

  it("reorders the start zone", () => {
    const table = makeWide({ pinned: { start: ["a", "b", "c"], end: [] } });
    table.columnLayout.moveColumn("c", 0);
    expect(layout(table).pinned.start).toEqual(["c", "a", "b"]);
    table.columnLayout.moveColumn("c", 2);
    expect(layout(table).pinned.start).toEqual(["a", "b", "c"]);
    table.columnLayout.moveColumn("a", 4);
    expect(layout(table).pinned.start).toEqual(["b", "c", "a"]);
    expect(ids(table)).toEqual(["b", "c", "a", "d", "e", "f"]);
    expect(layout(table).order).toEqual([]);
  });

  it("reorders the end zone, counting from the shown columns before it", () => {
    const table = makeWide({ pinned: { start: [], end: ["d", "e", "f"] } });
    table.columnLayout.moveColumn("f", 3);
    expect(layout(table).pinned.end).toEqual(["f", "d", "e"]);
    expect(ids(table)).toEqual(["a", "b", "c", "f", "d", "e"]);
    table.columnLayout.moveColumn("f", 1);
    expect(layout(table).pinned.end).toEqual(["f", "d", "e"]);
    table.columnLayout.moveColumn("d", 5);
    expect(ids(table)).toEqual(["a", "b", "c", "f", "e", "d"]);
  });

  it("leaves the layout alone when the column is already there or its zone has no room", () => {
    const table = makeWide({ pinned: { start: ["a"], end: ["f"] } });
    const before = layout(table);
    table.columnLayout.moveColumn("a", 3);
    table.columnLayout.moveColumn("f", 0);
    table.columnLayout.moveColumn("b", 1);
    table.columnLayout.moveColumn("b", 0);
    table.columnLayout.moveColumn("e", 4);
    table.columnLayout.moveColumn("e", 5);
    table.columnLayout.moveColumn("gone", 2);
    expect(layout(table)).toBe(before);
  });

  it("skips hidden columns when counting, and keeps their order", () => {
    const table = makeWide({ hidden: ["b"] });
    expect(ids(table)).toEqual(["a", "c", "d", "e", "f"]);
    table.columnLayout.moveColumn("a", 1);
    expect(ids(table)).toEqual(["c", "a", "d", "e", "f"]);
    expect(layout(table).order).toEqual(["b", "c", "a", "d", "e", "f"]);
    table.columnLayout.moveColumn("f", 0);
    expect(ids(table)).toEqual(["f", "c", "a", "d", "e"]);
  });

  it("doesn't touch the state when a hidden neighbour is all that would move", () => {
    const table = makeWide({ hidden: ["a"] });
    const before = layout(table);
    table.columnLayout.moveColumn("b", 0);
    expect(layout(table)).toBe(before);
  });

  it("counts only the shown columns of the zones before", () => {
    const table = makeWide({ hidden: ["a"], pinned: { start: ["a", "b"], end: [] } });
    expect(ids(table)).toEqual(["b", "c", "d", "e", "f"]);
    table.columnLayout.moveColumn("e", 1);
    expect(ids(table)).toEqual(["b", "e", "c", "d", "f"]);
  });

  it("moves a hidden column so it shows at the index once shown again", () => {
    const table = makeWide({ hidden: ["b"], pinned: { start: ["e"], end: [] } });
    expect(ids(table)).toEqual(["e", "a", "c", "d", "f"]);
    table.columnLayout.moveColumn("b", 3);
    table.columnLayout.setVisible("b", true);
    expect(ids(table)).toEqual(["e", "a", "c", "b", "d", "f"]);
  });

  it("does nothing to a hidden column in a zone that shows no columns", () => {
    const table = makeWide({ hidden: ["f"], pinned: { start: [], end: ["f"] } });
    const before = layout(table);
    table.columnLayout.moveColumn("f", 0);
    expect(layout(table)).toBe(before);
  });

  it("ignores stale and duplicate ids in the order", () => {
    const table = makeWide();
    table.columnLayout.setOrder(["gone", "f", "f"]);
    expect(ids(table)).toEqual(["f", "a", "b", "c", "d", "e"]);
    table.columnLayout.moveColumn("a", 0);
    expect(ids(table)).toEqual(["a", "f", "b", "c", "d", "e"]);
    expect(layout(table).order).toEqual(["a", "f", "b", "c", "d", "e"]);
  });

  it("ignores columns the app omits", () => {
    const table = makeWide({ pinned: { start: ["b"], end: [] } }, ["a"]);
    expect(ids(table)).toEqual(["b", "c", "d", "e", "f"]);
    table.columnLayout.moveColumn("f", 1);
    expect(ids(table)).toEqual(["b", "f", "c", "d", "e"]);
  });

  it("keeps an omitted column's slot in the moved column's pinned zone", () => {
    const start = makeWide({ pinned: { start: ["a", "b", "c"], end: [] } }, ["a"]);
    start.columnLayout.moveColumn("b", 1);
    expect(ids(start)).toEqual(["c", "b", "d", "e", "f"]);
    expect(layout(start).pinned).toEqual({ start: ["a", "c", "b"], end: [] });
    start.updateOptions({ omitColumns: [] });
    expect(ids(start)).toEqual(["a", "c", "b", "d", "e", "f"]);

    const end = makeWide({ pinned: { start: [], end: ["d", "e", "f"] } }, ["e"]);
    end.columnLayout.moveColumn("f", 3);
    expect(ids(end)).toEqual(["a", "b", "c", "f", "d"]);
    expect(layout(end).pinned).toEqual({ start: [], end: ["f", "d", "e"] });
  });

  it("keeps an omitted column's place in the order across a center move", () => {
    const listed = makeWide({ order: ["d", "a", "b", "c"] }, ["d"]);
    listed.columnLayout.moveColumn("b", 2);
    expect(ids(listed)).toEqual(["a", "c", "b", "e", "f"]);
    listed.updateOptions({ omitColumns: [] });
    expect(ids(listed)).toEqual(["d", "a", "c", "b", "e", "f"]);

    // An omitted column the order never listed keeps its place from the definition.
    const unlisted = makeWide({}, ["a"]);
    unlisted.columnLayout.moveColumn("f", 0);
    unlisted.columnLayout.moveColumn("b", 2);
    unlisted.updateOptions({ omitColumns: [] });
    expect(ids(unlisted)).toEqual(["a", "f", "c", "b", "d", "e"]);
  });

  it("doesn't move an omitted column, or write when only an omitted neighbour would move", () => {
    const table = makeWide({}, ["a"]);
    const before = layout(table);
    table.columnLayout.moveColumn("a", 3);
    table.columnLayout.moveColumn("b", 0);
    expect(layout(table)).toBe(before);
  });

  it("treats a fractional or non-number index as the nearest whole index toward zero", () => {
    const table = makeWide();
    table.columnLayout.moveColumn("c", 1.9);
    expect(ids(table)).toEqual(["a", "c", "b", "d", "e", "f"]);
    table.columnLayout.moveColumn("d", Number.NaN);
    expect(ids(table)).toEqual(["d", "a", "c", "b", "e", "f"]);
  });

  it("composes two moves queued on a controlled slice", () => {
    let state: WideLayout = { ...blank, pinned: { start: ["e"], end: [] } };
    const queued: ((prev: WideLayout) => WideLayout)[] = [];
    const table = createTableStore(
      defineTable<User>()({ getRowId: (row) => row.id, columns: wide, features: [columnLayout()] }),
      { bind: { columnLayout: { kind: "controlled", state, onStateChange: (updater) => queued.push(updater) } } },
    );
    table.columnLayout.moveColumn("f", 1);
    table.columnLayout.moveColumn("a", 5);
    for (const fn of queued) state = fn(state);
    expect(state.order).toEqual(["f", "b", "c", "d", "e", "a"]);
  });

  describe.each([
    { order: "visibility first", features: () => [visibility(), columnLayout()] as const },
    { order: "columnLayout first", features: () => [columnLayout(), visibility()] as const },
  ])("with columns hidden by visibility, $order", ({ features }) => {
    const makeBoth = (hidden: readonly string[], initial: Partial<WideLayout> = {}) =>
      createTableStore(
        defineTable<User>()({
          getRowId: (row) => row.id,
          columns: wide,
          features: features(),
          initialState: { visibility: { hidden }, columnLayout: { ...blank, ...initial } },
        }),
      );
    const bothIds = (table: ReturnType<typeof makeBoth>) => table.getColumns().visibleColumns.map((column) => column.id);

    it("skips them when counting", () => {
      const table = makeBoth([]);
      table.visibility.set("b", false);
      table.columnLayout.moveColumn("a", 1);
      expect(bothIds(table)).toEqual(["c", "a", "d", "e", "f"]);
      expect(table.getFeatureState("columnLayout").order).toEqual(["b", "c", "a", "d", "e", "f"]);
    });

    it("skips them in the zones before", () => {
      const table = makeBoth(["a"], { pinned: { start: ["a"], end: [] } });
      table.columnLayout.moveColumn("b", 1);
      expect(bothIds(table)).toEqual(["c", "b", "d", "e", "f"]);
    });

    it("skips them together with the columns the layout hides", () => {
      const table = makeBoth(["b"], { hidden: ["c"] });
      table.columnLayout.moveColumn("a", 1);
      expect(bothIds(table)).toEqual(["d", "a", "e", "f"]);
    });

    it("moves one so it shows at the index once shown again", () => {
      const table = makeBoth(["b"]);
      table.columnLayout.moveColumn("b", 2);
      table.visibility.set("b", true);
      expect(bothIds(table)).toEqual(["a", "c", "b", "d", "e", "f"]);
    });
  });

  it("skips columns a custom feature hides or drops", () => {
    const custom = defineFeature({
      name: "custom",
      columnStage: (views) =>
        views.filter(({ id }) => id !== "b").map((column) => (column.id === "c" ? { ...column, visible: false } : column)),
    });
    const table = createTableStore(
      defineTable<User>()({ getRowId: (row) => row.id, columns: wide, features: [columnLayout(), custom()] }),
    );
    table.columnLayout.moveColumn("a", 1);
    expect(table.getColumns().visibleColumns.map((column) => column.id)).toEqual(["d", "a", "e", "f"]);
  });

  it("counts from the queued layout, not the last render's, on a controlled slice", () => {
    let state: WideLayout = blank;
    const queued: ((prev: WideLayout) => WideLayout)[] = [];
    const table = createTableStore(
      defineTable<User>()({
        getRowId: (row) => row.id,
        columns: wide,
        features: [visibility(), columnLayout()],
        initialState: { visibility: { hidden: ["b"] } },
      }),
      { bind: { columnLayout: { kind: "controlled", state, onStateChange: (updater) => queued.push(updater) } } },
    );
    table.columnLayout.setVisible("c", false);
    table.columnLayout.moveColumn("a", 1);
    for (const fn of queued) state = fn(state);
    expect(state.order).toEqual(["b", "c", "d", "a", "e", "f"]);
  });
});

describe("toggles on a controlled slice", () => {
  it("decide from the previous state, so two toggles in one handler cancel out", () => {
    type Shown = { readonly hidden: readonly Id[] };
    let state: Shown = { hidden: [] };
    const queued: ((prev: Shown) => Shown)[] = [];
    const table = createTableStore(
      defineTable<User>()({ getRowId: (row) => row.id, columns, features: [visibility()] }),
      { bind: { visibility: { kind: "controlled", state, onStateChange: (updater) => queued.push(updater) } } },
    );
    // The controlled state stays as the last render left it until the queue runs, as in a React event handler.
    table.visibility.toggle("email");
    table.visibility.toggle("email");
    table.visibility.toggle("age");
    for (const fn of queued) state = fn(state);
    expect(state.hidden).toEqual(["age"]);
  });

  it("does the same for columnLayout.toggleVisible", () => {
    let state: Layout = { hidden: [], order: [], pinned: { start: [], end: [] }, sizes: {} };
    const queued: ((prev: Layout) => Layout)[] = [];
    const table = createTableStore(
      defineTable<User>()({ getRowId: (row) => row.id, columns, features: [columnLayout()] }),
      { bind: { columnLayout: { kind: "controlled", state, onStateChange: (updater) => queued.push(updater) } } },
    );
    table.columnLayout.toggleVisible("age");
    table.columnLayout.toggleVisible("age");
    for (const fn of queued) state = fn(state);
    expect(state.hidden).toEqual([]);
  });
});

const sentence = (feature: string, fields: string) =>
  expect.stringContaining(`The "${feature}" state has missing or wrong-typed fields, which count as empty: ${fields}.`);

describe.each(["development", "production"])("malformed saved state in %s", (env) => {
  const empty: Layout = { hidden: [], order: [], pinned: { start: [], end: [] }, sizes: {} };

  const warn = vi.fn<(message: string) => void>();

  beforeEach(() => {
    vi.stubEnv("NODE_ENV", env);
    vi.stubGlobal("console", { warn });
  });
  afterEach(() => {
    warn.mockClear();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    ["{}", empty],
    ["null", empty],
    ["[]", empty],
    ['"text"', empty],
    ['{"pinned":{}}', empty],
    ['{"pinned":null,"order":["age"]}', { ...empty, order: ["age"] }],
    ['{"pinned":{"start":["name"],"end":"age"}}', { ...empty, pinned: { start: ["name"], end: [] } }],
    ['{"hidden":"email","order":{"0":"age"},"pinned":["name"],"sizes":[10]}', empty],
    ['{"hidden":["email",5,null],"sizes":{"name":80,"age":"90"}}', { ...empty, hidden: ["email"], sizes: { name: 80 } }],
    ['{"hidden":[],"order":[],"pinned":{"start":[],"end":[]},"sizes":"wide"}', empty],
  ])("loads the layout %s", (text, expected) => {
    const initial = makeLayout(JSON.parse(text));
    expect(initial.getState().columnLayout).toEqual(expected);
    expect(initial.getServerState().columnLayout).toEqual(expected);
    expect(all(initial)).toHaveLength(3);
    const replaced = makeLayout({ ...empty, hidden: ["name"], sizes: { email: 10 } });
    replaced.columnLayout.replace(JSON.parse(text));
    expect(replaced.getState().columnLayout).toEqual(expected);
  });

  it.each([
    ["{}", []],
    ["null", []],
    ['{"hidden":"email"}', []],
    ['{"hidden":{"0":"email"}}', []],
    ['{"hidden":["email",7]}', ["email"]],
  ])("loads the visibility %s", (text, hidden) => {
    expect(makeVisibility(JSON.parse(text)).getState().visibility).toEqual({ hidden });
  });

  it("warns once per set of fields in development only", async () => {
    // A fresh copy of the modules, since the warnings already given are kept per copy.
    vi.resetModules();
    const fresh = await import("./visibility.js");
    const { defineTable: define } = await import("../define-table.js");
    const { createTableStore: create } = await import("../store.js");
    const table = create(define<User>()({ getRowId: (row) => row.id, columns, features: [fresh.columnLayout(), fresh.visibility()] }));
    table.columnLayout.replace(empty);
    expect(warn).not.toHaveBeenCalled();
    const load = (text: string) => table.columnLayout.replace(JSON.parse(text));
    load('{"hidden":[],"order":[],"sizes":{}}');
    load('{"hidden":["age"],"order":[],"sizes":{}}');
    load('{"hidden":[],"order":[],"pinned":{"start":[],"end":[]}}');
    table.visibility.setHidden(JSON.parse("null"));
    const messages = warn.mock.calls.map(([message]) => message);
    const expected = [
      sentence("columnLayout", "pinned.start, pinned.end"),
      sentence("columnLayout", "sizes"),
      sentence("visibility", "hidden"),
    ];
    expect(messages).toEqual(env === "production" ? [] : expected);
  });
});

describe("a partial columnLayout in initialState", () => {
  const warn = vi.fn<(message: string) => void>();

  beforeEach(() => vi.stubGlobal("console", { warn }));
  afterEach(() => {
    warn.mockClear();
    vi.unstubAllGlobals();
  });

  const partial = { order: ["age"], hidden: undefined } as const;
  const def = defineTable<User>()({
    getRowId: (row) => row.id,
    columns,
    features: [columnLayout()],
    initialState: { columnLayout: partial },
  });
  const full = { hidden: [], order: ["age"], pinned: { start: [], end: [] }, sizes: {} };

  it("starts the fields left out empty, without a warning", () => {
    const table = createTableStore(def);
    expect(table.getState().columnLayout).toEqual(full);
    table.columnLayout.setOrder(["email"]);
    table.columnLayout.reset();
    expect(table.getState().columnLayout).toEqual(full);
    expect(warn).not.toHaveBeenCalled();
  });

  it("gives resolveTableState the same defaults", () => {
    expect(resolveTableState(def).state.columnLayout).toEqual(full);
    expect(resolveTableState(def, { columnLayout: { hidden: ["name"] } }).state.columnLayout).toEqual({ ...full, hidden: ["name"] });
    expect(warn).not.toHaveBeenCalled();
  });
});

describe("a bound ColumnLayoutState with ids the table lacks", () => {
  it("drops them on read and on write", () => {
    let saved: ColumnLayoutState = { hidden: ["gone"], order: ["gone", "age"], pinned: { start: [], end: [] }, sizes: {} };
    const table = createTableStore(
      defineTable<User>()({ getRowId: (row) => row.id, columns, features: [columnLayout()] }),
      { bind: { columnLayout: { kind: "external", get: () => saved, set: (next) => (saved = next), subscribe: () => () => {} } } },
    );
    expect(table.getState().columnLayout).toMatchObject({ hidden: [], order: ["age"] });
    table.columnLayout.pin("nope", "start");
    table.columnLayout.pin("name", "start");
    expect(saved).toEqual({ hidden: [], order: ["age"], pinned: { start: ["name"], end: [] }, sizes: {} });
  });
});

describe("columnLayout.replace", () => {
  const next: Layout = { hidden: ["email"], order: ["age", "name"], pinned: { start: ["age"], end: [] }, sizes: { name: 120 } };

  it("replaces every field in one update, and resets back", () => {
    const table = makeLayout({ hidden: ["name"], order: [], pinned: { start: [], end: ["age"] }, sizes: { email: 50 } });
    const listener = vi.fn<() => void>();
    table.subscribeColumns(listener);
    table.columnLayout.replace(next);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(table.getState().columnLayout).toBe(next);
    expect(shown(table)).toEqual(["age", "name"]);
    table.columnLayout.reset();
    expect(shown(table)).toEqual(["email", "age"]);
  });

  it("gives a controlled owner one normalized write", () => {
    let state: Layout = { hidden: [], order: [], pinned: { start: [], end: [] }, sizes: {} };
    const onStateChange = vi.fn<(updater: (prev: Layout) => Layout) => void>((updater) => {
      state = updater(state);
    });
    const table = createTableStore(
      defineTable<User>()({ getRowId: (row) => row.id, columns, features: [columnLayout()] }),
      { bind: { columnLayout: { kind: "controlled", state, onStateChange } } },
    );
    table.columnLayout.replace({ ...next, hidden: ["email", "gone"], sizes: { name: 120, gone: 5 } });
    expect(onStateChange).toHaveBeenCalledTimes(1);
    expect(state).toEqual(next);
  });

  it("gives an external owner one write", () => {
    let state: Layout = { hidden: [], order: [], pinned: { start: [], end: [] }, sizes: {} };
    const set = vi.fn<(next: Layout) => void>((value) => {
      state = value;
    });
    const table = createTableStore(
      defineTable<User>()({ getRowId: (row) => row.id, columns, features: [columnLayout()] }),
      { bind: { columnLayout: { get: () => state, set, subscribe: () => () => {} } } },
    );
    table.columnLayout.replace(next);
    expect(set.mock.calls).toEqual([[next]]);
  });
});
