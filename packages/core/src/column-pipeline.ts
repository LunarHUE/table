import type { AnyColumn } from "./column.js";
import type { ColumnViewInfo, ColumnZone } from "./contract.js";

// The column pipeline: drop the columns the app omits, run every feature's
// column stage, then split the shown columns into zones and work out the
// header rows. It reads no state itself; the store hands it the stages with
// their state bound.

/**
 * A column as the table shows it, with the column it came from. Its column
 * takes rows of `TRow`, so a `ColumnView<User>` doesn't fit
 * `ColumnView<unknown>`: `getValue` would get rows it can't read. Code shared
 * by tables of different rows takes `AnyColumnView`.
 */
export interface ColumnView<TRow = unknown> extends ColumnViewInfo {
  readonly column: AnyColumn<TRow>;
}

/**
 * A shown column of any rows. Every `ColumnView` fits it, so a helper such as
 * a sort button or a column menu can take the columns of any table. TypeScript
 * rejects calls to its `column.getValue`, since the row type isn't known.
 */
export type AnyColumnView = ColumnView<never>;

/**
 * One cell in a header row. A cell over a column has `columnId` and
 * `column`; a group cell has neither, and `group` names its group.
 */
export interface HeaderCell<TRow = unknown> {
  /**
   * Unique among the table's header cells. The cell with a column's label
   * has the column's id. Treat the id of a group cell or a placeholder as
   * opaque, and read `group` or `columnId` instead.
   */
  readonly id: string;
  readonly columnId: string | undefined;
  readonly group: string | undefined;
  /** The column's label or id, or the group's id. */
  readonly label: string;
  /** The shown columns under the cell, in order. A cell over one column, or its placeholder, has that column's id. */
  readonly columnIds: readonly string[];
  /**
   * The zone of the columns under the cell. Undefined for a group cell whose
   * columns sit in more than one zone, which `splitZones` prevents.
   */
  readonly zone: ColumnZone | undefined;
  readonly colSpan: number;
  readonly rowSpan: number;
  /** The header row the cell sits in, from 0. */
  readonly depth: number;
  /**
   * True for a slot that a cell above covers with its `rowSpan`. An HTML
   * table skips it; a grid that lays out every slot draws it empty.
   */
  readonly isPlaceholder: boolean;
  readonly column: ColumnView<TRow> | undefined;
}

/** One header row. The `colSpan`s of its cells add up to the number of shown columns. */
export interface HeaderGroup<TRow = unknown> {
  readonly id: string;
  readonly depth: number;
  readonly headers: readonly HeaderCell<TRow>[];
}

/** What `computeHeaderGroups` takes besides the columns. */
export interface HeaderGroupsOptions {
  /**
   * Ends a group cell where the zone changes, so each cell can be pinned with
   * its columns. A group with columns in two zones then shows its label twice,
   * and screen readers read both. Off by default.
   */
  readonly splitZones?: boolean | undefined;
}

/** What the column pipeline returns. */
export interface ColumnPipelineResult<TRow> {
  /** Every column the app didn't omit, shown or hidden, in stage order, as a view menu lists them. Hidden ones have `order: -1`. */
  readonly allColumns: readonly ColumnView<TRow>[];
  /** The shown columns: start zone, then center, then end, with `order` counting from 0. */
  readonly visibleColumns: readonly ColumnView<TRow>[];
  readonly zones: {
    readonly start: readonly ColumnView<TRow>[];
    readonly center: readonly ColumnView<TRow>[];
    readonly end: readonly ColumnView<TRow>[];
  };
  readonly headerGroups: readonly HeaderGroup<TRow>[];
}

/** A feature's column stage with its state and options bound. */
export type ColumnStep = (columns: readonly ColumnViewInfo[]) => readonly ColumnViewInfo[];

const ZONES: readonly ColumnZone[] = ["start", "center", "end"];

const cell = <TRow>(
  id: string,
  depth: number,
  view: ColumnView<TRow>,
  group: string | undefined,
  rowSpan: number,
  isPlaceholder = false,
): HeaderCell<TRow> =>
  Object.freeze({
    id,
    columnId: view.id,
    group,
    label: view.label ?? view.id,
    columnIds: Object.freeze([view.id]),
    zone: view.zone,
    colSpan: 1,
    rowSpan,
    depth,
    isPlaceholder,
    column: view,
  });

const groupCell = <TRow>(id: string, group: string, covered: readonly ColumnView<TRow>[]): HeaderCell<TRow> => {
  const zone = covered[0]?.zone;
  return Object.freeze({
    id,
    columnId: undefined,
    group,
    label: group,
    columnIds: Object.freeze(covered.map((view) => view.id)),
    zone: covered.every((view) => view.zone === zone) ? zone : undefined,
    colSpan: covered.length,
    rowSpan: 1,
    depth: 0,
    isPlaceholder: false,
    column: undefined,
  });
};

/**
 * Makes the ids of cells that can't use a column's own id. Column and group
 * ids can be any string, so JSON keeps the parts apart whatever they hold,
 * and the prefix is one that no column id starts with.
 */
const cellIdMaker = (columnIds: readonly string[]) => {
  let prefix = ":";
  while (columnIds.some((id) => id.startsWith(prefix))) prefix += ":";
  return (...parts: readonly string[]) => prefix + JSON.stringify(parts);
};

/**
 * Works out the header rows from the shown columns' `group`.
 *
 * With no group, there is one row with a cell per column.
 *
 * With any group, there are two rows. Row 0 has one cell per run of
 * neighbouring columns in the same group, spanning the run, and the cell of
 * each ungrouped column with `rowSpan: 2`. Row 1 has the cells of the
 * grouped columns, and a placeholder under each ungrouped column, so both
 * rows cover every column. A run goes on across a zone's edge, unless
 * `splitZones` is set.
 *
 * Pass the id of every column the table has as `columnIds`, shown or not.
 * Otherwise a column that appears later could take the id a group cell had,
 * and a keyed list would hand it that cell's DOM.
 */
export function computeHeaderGroups<TRow>(
  columns: readonly ColumnView<TRow>[],
  columnIds: readonly string[] = columns.map((view) => view.id),
  options?: HeaderGroupsOptions,
): readonly HeaderGroup<TRow>[] {
  const row = (depth: number, headers: HeaderCell<TRow>[]): HeaderGroup<TRow> =>
    Object.freeze({ id: `header-${depth}`, depth, headers: Object.freeze(headers) });
  if (!columns.some((view) => view.group !== undefined)) {
    return Object.freeze([row(0, columns.map((view) => cell(view.id, 0, view, undefined, 1)))]);
  }
  const makeId = cellIdMaker(columnIds);
  const top: HeaderCell<TRow>[] = [];
  const leaves: HeaderCell<TRow>[] = [];
  for (let i = 0; i < columns.length; ) {
    const first = columns[i];
    if (!first) break;
    const { group } = first;
    if (group === undefined) {
      top.push(cell(first.id, 0, first, undefined, 2));
      leaves.push(cell(makeId(first.id), 1, first, undefined, 1, true));
      i++;
      continue;
    }
    const start = i;
    for (let view = columns[i]; view?.group === group; view = columns[++i]) {
      if (options?.splitZones && view.zone !== first.zone) break;
      leaves.push(cell(view.id, 1, view, group, 1));
    }
    // A group has several cells when another column sits between its columns,
    // or when `splitZones` cuts it at a zone's edge, so the first column names the cell.
    top.push(groupCell(makeId(group, first.id), group, columns.slice(start, i)));
  }
  return Object.freeze([row(0, top), row(1, leaves)]);
}

/**
 * Runs the column pipeline. `omitColumns` takes columns out before any
 * stage sees them, so no feature can show them again. Stages run in the
 * order given, which is the table's resolved feature order. A stage that
 * returns a column id the table doesn't have, or one twice, loses the extra.
 */
export function computeColumns<TRow>(
  columns: readonly AnyColumn<TRow>[],
  omitColumns: ReadonlySet<string>,
  stages: readonly ColumnStep[],
): ColumnPipelineResult<TRow> {
  const byId = new Map<string, AnyColumn<TRow>>();
  let infos: readonly ColumnViewInfo[] = columns
    .filter((column) => !omitColumns.has(column.id))
    .map((column, order): ColumnViewInfo => {
      byId.set(column.id, column);
      return { ...column, visible: true, zone: "center", order };
    });
  for (const stage of stages) infos = stage(infos);

  const kept: (readonly [ColumnViewInfo, AnyColumn<TRow>])[] = [];
  for (const info of infos) {
    const column = byId.get(info.id);
    if (!column) continue;
    byId.delete(info.id);
    kept.push([info, column]);
  }

  const views = new Map<string, ColumnView<TRow>>();
  const zone = (name: ColumnZone) => kept.filter(([info]) => info.visible && info.zone === name);
  const visibleColumns = Object.freeze(
    ZONES.flatMap(zone).map(([info, column], order) => {
      const view: ColumnView<TRow> = Object.freeze({ ...info, order, column });
      views.set(info.id, view);
      return view;
    }),
  );
  const allColumns = Object.freeze(
    kept.map(([info, column]) => views.get(info.id) ?? Object.freeze({ ...info, order: -1, column })),
  );
  const inZone = (name: ColumnZone) => Object.freeze(visibleColumns.filter((view) => view.zone === name));
  return Object.freeze({
    allColumns,
    visibleColumns,
    zones: Object.freeze({ start: inZone("start"), center: inZone("center"), end: inZone("end") }),
    headerGroups: computeHeaderGroups(
      visibleColumns,
      columns.map((column) => column.id),
    ),
  });
}
