import { describe, expect, it } from "vitest";
import { defineColumns } from "./column.js";
import { computeColumns, computeHeaderGroups, type ColumnStep, type HeaderGroup } from "./column-pipeline.js";
import type { ColumnViewInfo } from "./contract.js";

interface User {
  readonly id: string;
  readonly name: string;
  readonly email: string;
  readonly city: string;
  readonly zip: string;
}

const columns = defineColumns<User>()((col) => [
  col.custom("select"),
  col.key("name", { label: "Name" }),
  col.key("email"),
  col.key("city", { group: "address" }),
  col.key("zip", { group: "address" }),
  col.custom("actions"),
]);
const none: ReadonlySet<string> = new Set();
const ids = (views: readonly ColumnViewInfo[]) => views.map((view) => view.id);
const hide =
  (...hidden: string[]): ColumnStep =>
  (views) =>
    views.map((view) => (hidden.includes(view.id) ? { ...view, visible: false } : view));
const pin =
  (zone: "start" | "end", ...pinned: string[]): ColumnStep =>
  (views) =>
    views.map((view) => (pinned.includes(view.id) ? { ...view, zone } : view));
const showAll: ColumnStep = (views) => views.map((view) => ({ ...view, visible: true }));
const extra: ColumnStep = (views) => [...views, { id: "ghost", visible: true, zone: "center", order: 9 }, ...views.slice(0, 1)];
const reverse: ColumnStep = (views) => views.map((_, i) => views[views.length - 1 - i]).filter((view) => view !== undefined);
/** Each header row as `name:colSpan:rowSpan`, with `~` before placeholders and `#` before groups. */
const shape = <TRow>(groups: readonly HeaderGroup<TRow>[]) =>
  groups.map((group) => group.headers.map((cell) => `${cell.isPlaceholder ? "~" : ""}${cell.columnId ?? `#${cell.group}`}:${cell.colSpan}:${cell.rowSpan}`));
const headerIds = <TRow>(groups: readonly HeaderGroup<TRow>[]) => groups.flatMap((group) => group.headers.map((cell) => cell.id));

describe("computeColumns", () => {
  it("shows every column in the center without stages", () => {
    const result = computeColumns(columns, none, []);
    expect(ids(result.visibleColumns)).toEqual(["select", "name", "email", "city", "zip", "actions"]);
    expect(result.visibleColumns.map((view) => view.order)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(result.zones.start).toEqual([]);
    expect(result.zones.center).toEqual(result.visibleColumns);
    expect(result.allColumns).toEqual(result.visibleColumns);
    expect(result.visibleColumns[1]?.column).toBe(columns[1]);
    expect(result.visibleColumns[1]?.label).toBe("Name");
    expect(Object.isFrozen(result.visibleColumns[1])).toBe(true);
  });

  it("omits columns before any stage, so no stage can show them", () => {
    const result = computeColumns(columns, new Set(["email"]), [hide("email"), showAll]);
    expect(ids(result.allColumns)).not.toContain("email");
    expect(ids(result.visibleColumns)).not.toContain("email");
  });

  it("drops ids a stage invents or repeats", () => {
    expect(ids(computeColumns(columns, none, [extra]).allColumns)).toEqual(["select", "name", "email", "city", "zip", "actions"]);
  });

  it("keeps hidden columns in allColumns only", () => {
    const result = computeColumns(columns, none, [hide("email")]);
    expect(ids(result.allColumns)).toEqual(["select", "name", "email", "city", "zip", "actions"]);
    expect(ids(result.visibleColumns)).toEqual(["select", "name", "city", "zip", "actions"]);
    expect(result.allColumns[2]).toMatchObject({ id: "email", visible: false, order: -1 });
    // Shown columns are the same objects in both lists.
    expect(result.allColumns[1]).toBe(result.visibleColumns[1]);
  });

  it("runs stages in order and splits the shown columns into zones", () => {
    const result = computeColumns(columns, none, [reverse, pin("start", "select", "name"), pin("end", "email")]);
    expect(ids(result.zones.start)).toEqual(["name", "select"]);
    expect(ids(result.zones.center)).toEqual(["actions", "zip", "city"]);
    expect(ids(result.zones.end)).toEqual(["email"]);
    expect(ids(result.visibleColumns)).toEqual(["name", "select", "actions", "zip", "city", "email"]);
    expect(result.visibleColumns.map((view) => view.order)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("makes one header row when no shown column has a group", () => {
    const result = computeColumns(columns, new Set(["city", "zip"]), []);
    expect(shape(result.headerGroups)).toEqual([["select:1:1", "name:1:1", "email:1:1", "actions:1:1"]]);
    expect(result.headerGroups[0]?.headers[1]).toMatchObject({ columnId: "name", label: "Name", depth: 0, group: undefined });
  });

  it("makes two header rows when a shown column has a group", () => {
    const result = computeColumns(columns, none, [hide("email")]);
    expect(result.headerGroups.map((group) => group.id)).toEqual(["header-0", "header-1"]);
    expect(shape(result.headerGroups)).toEqual([
      ["select:1:2", "name:1:2", "#address:2:1", "actions:1:2"],
      ["~select:1:1", "~name:1:1", "city:1:1", "zip:1:1", "~actions:1:1"],
    ]);
    const [top, leaves] = result.headerGroups;
    expect(top?.headers[2]).toMatchObject({ group: "address", label: "address", columnId: undefined, column: undefined, depth: 0 });
    expect(leaves?.headers[2]).toMatchObject({ group: "address", columnId: "city", depth: 1, isPlaceholder: false });
    expect(leaves?.headers[0]).toMatchObject({ columnId: "select", isPlaceholder: true });
  });

  it("splits a group whose columns aren't neighbours", () => {
    const result = computeColumns(columns, none, [pin("end", "zip")]);
    expect(shape(result.headerGroups)[0]).toEqual(["select:1:2", "name:1:2", "email:1:2", "#address:1:1", "actions:1:2", "#address:1:1"]);
  });

  it("gives each header cell the ids and the zone of its columns", () => {
    const { headerGroups } = computeColumns(columns, none, [hide("email"), pin("start", "select"), pin("end", "actions")]);
    expect(headerGroups.map((group) => group.headers.map(({ columnIds, zone }) => [zone, ...columnIds]))).toEqual([
      [["start", "select"], ["center", "name"], ["center", "city", "zip"], ["end", "actions"]],
      [["start", "select"], ["center", "name"], ["center", "city"], ["center", "zip"], ["end", "actions"]],
    ]);
    const plain = computeColumns(columns, new Set(["city", "zip"]), [pin("start", "name")]);
    expect(plain.headerGroups[0]?.headers[0]).toMatchObject({ columnId: "name", columnIds: ["name"], zone: "start" });
  });

  it("keeps a group in one cell across a zone's edge, with no zone, by default", () => {
    const { headerGroups } = computeColumns(columns, new Set(["select", "name", "email", "actions"]), [pin("start", "city")]);
    expect(headerGroups[0]?.headers).toMatchObject([{ group: "address", colSpan: 2, columnIds: ["city", "zip"], zone: undefined }]);
  });

  describe("splitZones", () => {
    const grouped = defineColumns<User>()((col) => ["a", "b", "c", "d"].map((id) => col.custom(id, { group: "g" })));
    const split = (steps: readonly ColumnStep[]) => {
      const { visibleColumns } = computeColumns(grouped, none, steps);
      return computeHeaderGroups(visibleColumns, undefined, { splitZones: true });
    };

    it("cuts a group at the start, center and end edges, with unique ids", () => {
      const groups = split([pin("start", "a"), pin("end", "d")]);
      expect(groups[0]?.headers.map(({ zone, columnIds, colSpan, label }) => ({ zone, columnIds, colSpan, label }))).toEqual([
        { zone: "start", columnIds: ["a"], colSpan: 1, label: "g" },
        { zone: "center", columnIds: ["b", "c"], colSpan: 2, label: "g" },
        { zone: "end", columnIds: ["d"], colSpan: 1, label: "g" },
      ]);
      expect(groups[1]?.headers.map((cell) => cell.columnId)).toEqual(["a", "b", "c", "d"]);
      const found = headerIds(groups);
      expect(new Set(found).size).toBe(found.length);
    });

    it("cuts between the start and end zones when the center shows nothing", () => {
      const groups = split([hide("b", "c"), pin("start", "a"), pin("end", "d")]);
      expect(groups[0]?.headers.map((cell) => cell.zone)).toEqual(["start", "end"]);
    });

    it("changes nothing without pinned columns", () => {
      expect(split([])).toEqual(computeColumns(grouped, none, []).headerGroups);
    });
  });

  describe("header cell ids", () => {
    it.each([
      {
        name: "a column named like a group cell",
        defs: defineColumns<User>()((col) => [col.custom("metrics:cpu"), col.custom("cpu", { group: "metrics" })]),
      },
      {
        name: "an ungrouped column named like a placeholder",
        defs: defineColumns<User>()((col) => [col.custom("a"), col.custom("a:placeholder"), col.custom("b", { group: "g" })]),
      },
      {
        name: "a grouped column named like a placeholder",
        defs: defineColumns<User>()((col) => [col.custom("a"), col.custom("a:placeholder", { group: "g" })]),
      },
      {
        name: "two groups whose ids join with their columns' ids to the same text",
        defs: defineColumns<User>()((col) => [col.custom("c", { group: "a:b" }), col.custom("b:c", { group: "a" })]),
      },
      {
        name: "an empty group id",
        defs: defineColumns<User>()((col) => [col.custom("first", { group: "" }), col.custom(":first")]),
      },
      {
        name: "columns named like generated ids",
        defs: defineColumns<User>()((col) => [
          col.custom("a"),
          col.custom("b", { group: "g" }),
          col.custom(':["a"]'),
          col.custom('::["g","b"]'),
        ]),
      },
    ])("stay unique with $name", ({ defs }) => {
      for (const steps of [[], [reverse]]) {
        const found = headerIds(computeColumns(defs, none, steps).headerGroups);
        expect(new Set(found).size).toBe(found.length);
      }
    });

    it("are the column's id for the cell that shows the column", () => {
      const cells = computeColumns(columns, none, []).headerGroups.flatMap((group) => group.headers);
      const labels = cells.filter((cell) => cell.column && !cell.isPlaceholder);
      expect(new Set(labels.map((cell) => cell.id))).toEqual(new Set(columns.map((column) => column.id)));
    });

    it("never pass from a group cell to a column that was hidden", () => {
      const defs = defineColumns<User>()((col) => [col.custom("a", { group: "g" }), col.custom(':["g","a"]')]);
      const before = computeColumns(defs, none, [hide(':["g","a"]')]);
      expect(headerIds(before.headerGroups)).not.toContain(':["g","a"]');
    });
  });
});
