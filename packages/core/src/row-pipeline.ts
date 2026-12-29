import type { RowIdContext } from "./column.js";
import { ROW_STAGE_PHASES, type ColumnInfo, type RowLike } from "./contract.js";
import { rowStagesOf, type AnyFeature, type ResolvedFeatures } from "./feature.js";
import type { SelectionOptions } from "./features/selection.js";
import { problem } from "./problem.js";

// The row pipeline turns the app's data into the rows a table shows. Data
// stays outside the store: each call gets the data and reads the feature
// state the stages need. Stages run phase by phase, and each one keeps its
// last output, so a write that no stage reads runs no stage at all.

/** A row made from one item of the app's data. */
export interface DataRow<TRow> extends RowLike<TRow> {
  readonly kind: "data";
  readonly parentId: string | null;
  /** Whether the row has something to expand, such as child rows or a detail row. */
  readonly canExpand: boolean;
  readonly isExpanded: boolean;
}

/** The detail row shown under an expanded data row. Its `original` is the parent's. */
export interface DetailRow<TRow> extends RowLike<TRow> {
  readonly kind: "detail";
  readonly parentId: string;
  readonly canExpand: false;
  readonly isExpanded: false;
}

/** A row as the table shows it. Check `kind` to tell the two apart. */
export type Row<TRow> = DataRow<TRow> | DetailRow<TRow>;

/** What `createRow` takes: the row's id and data, and any field that differs from a plain top-level row. */
export interface CreateRowOptions<TRow> {
  /** Must differ from the ids of the table's own rows, since row state such as selection is kept by id. */
  readonly id: string;
  readonly original: TRow;
  /** Defaults to 0. */
  readonly index?: number;
  /** Defaults to 0. */
  readonly depth?: number;
  /** Defaults to null. */
  readonly parentId?: string | null;
  /** Defaults to false. */
  readonly canExpand?: boolean;
  /** Defaults to false. */
  readonly isExpanded?: boolean;
}

/**
 * Makes a row for data outside the table's rows, such as a pinned summary or
 * a record on another page, to render with `<Cell>`:
 * `createRow({ id: "total", original: totals })`.
 *
 * The table doesn't know the row: it isn't counted, sorted or paged. Each
 * call makes a new object, so keep the result while its data is the same if
 * a memoized component takes it.
 */
export function createRow<TRow>(options: CreateRowOptions<TRow>): DataRow<TRow> {
  const { id, original, index = 0, depth = 0, parentId = null, canExpand = false, isExpanded = false } = options;
  return Object.freeze({ kind: "data", id, index, depth, parentId, canExpand, isExpanded, original });
}

/** What the app knows about its data besides the rows, as when a server pages them. */
export interface TableRowsOptions {
  /** How many rows match on the server. Defaults to the rows that matched here. */
  readonly totalCount?: number;
  /** The request key the data was fetched for. The view is stale when it differs from the table's. */
  readonly requestKey?: string;
  readonly error?: unknown;
  /** Set while the rows are a stand-in, such as the previous page during a fetch. */
  readonly isPlaceholder?: boolean;
  /** The page size, to work out `pageCount`. */
  readonly pageSize?: number;
}

/** The rows a table shows, with counts. */
export interface TableRowsView<TRow> {
  readonly rows: readonly Row<TRow>[];
  /**
   * Every row left after filtering and sorting, detail rows included, before
   * a window phase cut out a page. Rows a `decorate` stage adds, such as page
   * subtotals, aren't in it. It keeps the same array until those rows change,
   * so a new page doesn't change it.
   *
   * Undefined with `remoteFiltering()` or `remotePagination()`, where the
   * browser may have only some of the matching rows. Optional, so a view made
   * by hand can leave it out.
   */
  readonly orderedRows?: readonly Row<TRow>[] | undefined;
  /**
   * The data rows left after filtering and sorting, before a window phase cut
   * out a page. Detail rows don't count.
   */
  readonly matchingCount: number;
  /**
   * The ids of the rows `matchingCount` counts. `computeSelectionSummary`
   * checks exceptions on other pages against them. The pipeline always sets
   * it; it's optional so that a view built by hand can leave it out.
   */
  readonly matchingRowIds?: readonly string[];
  /** `options.totalCount`, or `matchingCount` when the app gave none. */
  readonly totalCount: number;
  /**
   * False when a server pages the rows and the app gave no `totalCount`, so
   * `totalCount` covers only the loaded rows. Optional, so a view made by hand
   * can leave it out, which means the total is known.
   */
  readonly isTotalKnown?: boolean;
  /** `totalCount` over `options.pageSize`, rounded up. Undefined without a page size. */
  readonly pageCount: number | undefined;
  /** True when the data was fetched for another request than the table's current one. */
  readonly isStale: boolean;
  readonly error: unknown;
  readonly isPlaceholder: boolean;
}

/** What the row pipeline needs from a table definition. */
export interface RowPipelineDef<TRow> {
  readonly getRowId: (row: TRow, ctx: RowIdContext) => string;
  readonly resolvedFeatures: ResolvedFeatures;
}

/**
 * Computes the rows for `data`. `columns` is what stages see as the
 * table's columns, and `requestKey` returns the table's current request
 * key, read only when `options.requestKey` is set. `readSlice` reads this
 * call's feature state in place of the pipeline's own reader.
 */
export type RowPipeline<TRow> = (
  data: readonly TRow[],
  columns: readonly ColumnInfo[],
  options?: TableRowsOptions,
  requestKey?: () => string,
  readSlice?: (name: string) => unknown,
) => TableRowsView<TRow>;

/** Whether two lists hold the same values, by `Object.is`. */
export const sameList = (a: readonly unknown[], b: readonly unknown[] | undefined): boolean =>
  b !== undefined && a.length === b.length && a.every((value, i) => Object.is(value, b[i]));

/** The matching rows that `selection({ canSelect })` turns down. */
export interface UnselectableMatches {
  readonly ids: readonly string[];
  /** How many rows match, or undefined when a server pages them and only some are here. */
  readonly totalCount: number | undefined;
}

/**
 * The matching rows a table's `canSelect` turns down, by the `rows` list of
 * its view. A select-all checkbox gets only the rows shown, and needs those
 * on other pages too. Tables without `canSelect` add nothing here.
 */
export const unselectableMatches = /* @__PURE__ */ new WeakMap<readonly Row<unknown>[], UnselectableMatches>();

interface Stage {
  readonly name: string;
  readonly phase: number;
  readonly stage: ReturnType<typeof rowStagesOf>[number];
  readonly feature: AnyFeature;
  /** The stage's last inputs and output. */
  memo: { readonly deps: readonly unknown[]; readonly output: readonly RowLike[] } | undefined;
}

const viewKeys = [
  "rows",
  "orderedRows",
  "matchingCount",
  "matchingRowIds",
  "totalCount",
  "isTotalKnown",
  "pageCount",
  "isStale",
  "error",
  "isPlaceholder",
] as const;

const keyOf = (row: RowLike) => `${row.kind}\0${row.id}`;

/** The ids of the data rows. Detail rows hang off a data row, so they aren't matches of their own. */
const dataIds = (rows: readonly RowLike[]): readonly string[] => rows.filter((row) => row.kind === "data").map((row) => row.id);

/**
 * Makes the row pipeline for a table. `defaultRead` reads a feature's state
 * by name. The pipeline keeps rows from one call to the next: a row whose
 * fields didn't change is the same object, so a memoized row component
 * skips it.
 */
export function createRowPipeline<TRow>(def: RowPipelineDef<TRow>, defaultRead: (name: string) => unknown): RowPipeline<TRow> {
  const windowPhase = ROW_STAGE_PHASES.indexOf("window");
  // A pager or filter without row stages leaves its work to the server, so the rows here may be only some of the matches.
  const isRemote = (name: string): boolean => {
    const feature = def.resolvedFeatures.byName.get(name);
    return feature !== undefined && rowStagesOf(feature).length === 0;
  };
  const pagesRemotely = isRemote("pagination");
  const hasAllRows = !pagesRemotely && !isRemote("filtering");
  // The built-in feature of this name takes `SelectionOptions`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const canSelect = (def.resolvedFeatures.byName.get("selection")?.options as SelectionOptions | undefined)?.canSelect;
  // Phase by phase, in resolved feature order within a phase, then in the order a feature lists its stages.
  const stages: Stage[] = [];
  ROW_STAGE_PHASES.forEach((phase, index) => {
    for (const feature of def.resolvedFeatures.ordered) {
      for (const stage of rowStagesOf(feature)) {
        if (stage.phase === phase) stages.push({ name: feature.name, phase: index, stage, feature, memo: undefined });
      }
    }
  });

  /** Rows this pipeline made. A stage that passes one through hands back the same object. */
  const made = new WeakSet<RowLike>();
  // Only this pipeline adds to `made`, and only `Row` objects.
  const isMade = (row: RowLike): row is Row<TRow> => made.has(row);
  /** The `Row` made for a stage's own row object, so `rows` and `orderedRows` hold the same one. */
  const settled = new WeakMap<RowLike, Row<TRow>>();
  let lastData: readonly TRow[] | undefined;
  let base: readonly DataRow<TRow>[] = [];
  let baseById = new Map<string, DataRow<TRow>>();
  let lastMatching: readonly RowLike[] | undefined;
  let matchingRowIds: readonly string[] = Object.freeze([]);
  let orderedRows: readonly Row<TRow>[] | undefined;
  let unselectable: readonly string[] = Object.freeze([]);
  let lastOutput: readonly RowLike[] | undefined;
  let rows: readonly Row<TRow>[] = [];
  let rowsByKey = new Map<string, Row<TRow>>();
  let lastView: TableRowsView<TRow> | undefined;

  const freeze = <T extends Row<TRow>>(row: T): T => {
    made.add(Object.freeze(row));
    return row;
  };

  const build = (data: readonly TRow[]) => {
    const byId = new Map<string, DataRow<TRow>>();
    const next: DataRow<TRow>[] = [];
    let same = data.length === base.length;
    data.forEach((original, index) => {
      const id = def.getRowId(original, { index, parentId: null });
      if (byId.has(id)) throw new Error(problem("row:duplicate-id", id));
      const prev = baseById.get(id);
      const row =
        prev && Object.is(prev.original, original) && prev.index === index
          ? prev
          : freeze<DataRow<TRow>>({ kind: "data", id, index, depth: 0, parentId: null, canExpand: false, isExpanded: false, original });
      byId.set(id, row);
      next.push(row);
      if (row !== base[index]) same = false;
    });
    baseById = byId;
    // A new array of the same items keeps the old one, so the stages skip their work.
    if (!same) base = Object.freeze(next);
  };

  /** Makes a stage's output row into a `Row`, reusing the object `prevByKey` has when its fields match. */
  const settle = (row: RowLike, prevByKey: ReadonlyMap<string, Row<TRow>>): Row<TRow> => {
    if (isMade(row)) return row;
    const known = settled.get(row);
    if (known) return known;
    const canExpand = row.canExpand === true;
    const isExpanded = row.isExpanded === true;
    // Stages pass originals through, so an original is still a `TRow`.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const original = row.original as TRow;
    const prev = prevByKey.get(keyOf(row));
    let result: Row<TRow>;
    if (
      prev &&
      prev.kind === row.kind &&
      Object.is(prev.original, original) &&
      prev.index === row.index &&
      prev.depth === row.depth &&
      prev.parentId === row.parentId &&
      prev.canExpand === canExpand &&
      prev.isExpanded === isExpanded
    ) {
      result = prev;
    } else {
      const { id, index, depth, parentId } = row;
      result =
        row.kind === "detail"
          ? freeze<DetailRow<TRow>>({ kind: "detail", id, index, depth, parentId: parentId ?? "", canExpand: false, isExpanded: false, original })
          : freeze<DataRow<TRow>>({ kind: "data", id, index, depth, parentId, canExpand, isExpanded, original });
    }
    settled.set(row, result);
    return result;
  };

  /** The matching rows as `Row`s: the stages' own array, unless a stage made row objects of its own. */
  const toOrdered = (matching: readonly RowLike[]): readonly Row<TRow>[] => {
    if (matching.every(isMade)) return matching;
    const prevByKey = new Map(orderedRows?.map((row) => [keyOf(row), row]));
    return Object.freeze(matching.map((row) => settle(row, prevByKey)));
  };

  return (data, columns, options, requestKey, readSlice = defaultRead) => {
    if (data !== lastData) {
      build(data);
      lastData = data;
    }
    let output: readonly RowLike[] = base;
    let matching: readonly RowLike[] | undefined;
    for (const entry of stages) {
      if (entry.phase >= windowPhase) matching ??= output;
      const state = readSlice(entry.name);
      const reads = entry.stage.reads ?? [];
      const deps = [output, columns, state, ...reads.map(readSlice)];
      if (!entry.memo || !sameList(deps, entry.memo.deps)) {
        const ctx = { state, options: entry.feature.options, columns, getFeatureState: readSlice };
        entry.memo = { deps, output: entry.stage.run(output, ctx) };
      }
      output = entry.memo.output;
    }
    matching ??= output;

    let selectableChanged = false;
    if (matching !== lastMatching) {
      if (canSelect) {
        const turnedDown = dataIds(matching.filter((row) => row.kind === "data" && !canSelect(row.original)));
        selectableChanged = !sameList(turnedDown, unselectable);
        if (selectableChanged) unselectable = Object.freeze(turnedDown);
      }
      const next = dataIds(matching);
      // Refetched rows with the same ids keep the old list, so the view can stay the same object.
      if (!sameList(next, matchingRowIds)) {
        // The count goes with the turned-down ids, so a change to it needs a new list too.
        selectableChanged ||= canSelect !== undefined && next.length !== matchingRowIds.length;
        matchingRowIds = Object.freeze(next);
      }
      if (hasAllRows) {
        const ordered = toOrdered(matching);
        if (!sameList(ordered, orderedRows)) orderedRows = ordered;
      }
      // Set last, so that a `canSelect` that throws runs again on the next call.
      lastMatching = matching;
    }
    const matchingCount = matchingRowIds.length;

    if (output !== lastOutput) {
      const next = output.map((row) => settle(row, rowsByKey));
      rowsByKey = new Map(next.map((row) => [keyOf(row), row]));
      lastOutput = output;
      if (!sameList(next, rows)) rows = Object.freeze(next);
    }
    if (canSelect) {
      // A row on another page was locked or unlocked. A new list tells a
      // select-all memoized on `rows`.
      if (selectableChanged && unselectableMatches.has(rows)) rows = Object.freeze([...rows]);
      if (!unselectableMatches.has(rows)) {
        unselectableMatches.set(rows, { ids: unselectable, totalCount: pagesRemotely ? undefined : matchingCount });
      }
    }

    const totalCount = options?.totalCount ?? matchingCount;
    const pageSize = options?.pageSize;
    const view: TableRowsView<TRow> = {
      rows,
      orderedRows,
      matchingCount,
      matchingRowIds,
      totalCount,
      isTotalKnown: !pagesRemotely || options?.totalCount !== undefined,
      pageCount: pageSize !== undefined && pageSize > 0 ? Math.ceil(totalCount / pageSize) : undefined,
      isStale: options?.requestKey !== undefined && options.requestKey !== requestKey?.(),
      error: options?.error,
      isPlaceholder: options?.isPlaceholder ?? false,
    };
    const prev = lastView;
    if (prev && viewKeys.every((key) => Object.is(view[key], prev[key]))) return prev;
    return (lastView = Object.freeze(view));
  };
}
