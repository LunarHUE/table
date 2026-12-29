import type { RowLike } from "../contract.js";
import { defineFeature, defineGenericFeature, type Feature } from "../feature.js";

// Expansion puts one detail row under each expanded row. The state is a flat
// list of row ids. The row stage runs after pagination, so a detail row stays
// on its row's page, counts toward nothing, and `canExpand` runs only for the
// rows on the page. A toggle makes one new data row and its detail row. The
// row pipeline hands back every other row as the same object.

/**
 * `"single"` keeps at most one row expanded; `"multi"` keeps any number.
 * Starting or bound state that breaks `"single"` is fixed when read: the last
 * of several ids stays.
 */
export type ExpansionMode = "single" | "multi";

/** The expansion slice of table state. */
export interface ExpansionState {
  /** The ids of the expanded rows. An id whose row is gone or can't expand shows nothing. */
  readonly expanded: readonly string[];
}

/** What `expansion` takes. */
export interface ExpansionOptions<TRow = unknown> {
  /** Defaults to `"multi"`. */
  readonly mode?: ExpansionMode;
  /**
   * Whether a row has details to show. Every row does by default. It must
   * depend on the row alone, since it runs again only when the table's rows,
   * columns or expansion change.
   */
  canExpand?(this: void, row: TRow): boolean;
}

/** A row as `expandAll` takes it. The rows of a table view fit. */
export type ExpandableRow = Pick<RowLike, "id" | "canExpand">;

/**
 * The expansion commands, under `table.expansion`. The ones that take an id
 * don't check `canExpand`, since the table doesn't hold the rows. Show their
 * control only when `row.canExpand` is true.
 */
export interface ExpansionApi {
  readonly mode: ExpansionMode;
  /** Expands the row, or collapses it when it's expanded. In single mode, expanding a row collapses the one before. */
  toggle(this: void, rowId: string): void;
  /** Expands the row. In single mode, it collapses the one before. */
  expand(this: void, rowId: string): void;
  collapse(this: void, rowId: string): void;
  /**
   * Expands each of `rows` whose `canExpand` is true, and leaves other rows
   * as they are. Pass `view.rows` for the page shown. Does nothing in single
   * mode.
   */
  expandAll(this: void, rows: readonly ExpandableRow[]): void;
  /** Collapses every row, on every page. */
  collapseAll(this: void): void;
}

/** The feature `expansion` makes. It has no `request` seam. */
export type ExpansionFeature<TRow = unknown> = Feature<
  "expansion",
  ExpansionOptions<TRow> | undefined,
  ExpansionState,
  ExpansionApi,
  never,
  false,
  readonly []
>;

const empty: ExpansionState = Object.freeze({ expanded: Object.freeze([]) });

const ofIds = (ids: readonly string[]): ExpansionState => (ids.length === 0 ? empty : Object.freeze({ expanded: Object.freeze(ids) }));

// Sets of each state's ids, so per-row reads cost O(1) after the first.
const sets = new WeakMap<ExpansionState, ReadonlySet<string>>();
const idsOf = (state: ExpansionState): ReadonlySet<string> => {
  let set = sets.get(state);
  if (!set) {
    set = new Set(state.expanded);
    sets.set(state, set);
  }
  return set;
};

/**
 * Whether a row's id is in the expanded list. A row that can't expand may be
 * listed too, so `row.isExpanded` is what says whether its detail row shows.
 */
export function isRowExpanded(state: ExpansionState, rowId: string): boolean {
  return idsOf(state).has(rowId);
}

const withRow = (state: ExpansionState, rowId: string, single: boolean): ExpansionState => {
  if (isRowExpanded(state, rowId)) return state;
  return ofIds(single ? [rowId] : [...state.expanded, rowId]);
};

const withoutRow = (state: ExpansionState, rowId: string): ExpansionState =>
  isRowExpanded(state, rowId) ? ofIds(state.expanded.filter((id) => id !== rowId)) : state;

/**
 * Expandable rows, each with one detail row under it while expanded:
 * `expansion({ canExpand: (order: Order) => order.lines.length > 0 })`.
 *
 * It sets `canExpand` and `isExpanded` on data rows and adds a row of kind
 * `"detail"` under each expanded one, with the same `original`, the data
 * row's id as `parentId`, and the id `<parentId>:detail`. Check `row.kind`
 * and draw detail rows across all the columns. They don't count as rows:
 * pagination, counts and select-all skip them.
 *
 * Expanding a row leaves the page and the selection alone, and adds nothing
 * to the server request. Rows stay expanded through sorting, filtering and
 * paging.
 */
export const expansion = /* @__PURE__ */ defineGenericFeature(
  "expansion",
  <TRow = unknown>(options?: ExpansionOptions<TRow>): ExpansionFeature<TRow> =>
    defineFeature.forRow<TRow>()<"expansion", ExpansionOptions<TRow> | undefined, ExpansionState, ExpansionApi>({
      name: "expansion",
      state: {
        initial: empty,
        keyed: "row",
        keyedRead: isRowExpanded,
        rowsEffect: "view",
        normalize: (state, _columns, { mode } = {}) =>
          // The last id wins, as it does when rows are expanded one after another.
          mode === "single" && state.expanded.length > 1 ? ofIds(state.expanded.slice(-1)) : state,
      },
      api: (ctx) => {
        const mode = ctx.options?.mode ?? "multi";
        const single = mode === "single";
        return {
          mode,
          toggle: (rowId) =>
            ctx.setState((prev) => (isRowExpanded(prev, rowId) ? withoutRow(prev, rowId) : withRow(prev, rowId, single))),
          expand: (rowId) => ctx.setState((prev) => withRow(prev, rowId, single)),
          collapse: (rowId) => ctx.setState((prev) => withoutRow(prev, rowId)),
          expandAll: (rows) => {
            if (single) return;
            ctx.setState((prev) => {
              const ids = new Set(prev.expanded);
              for (const row of rows) {
                if (row.canExpand === true) ids.add(row.id);
              }
              return ids.size === idsOf(prev).size ? prev : ofIds([...ids]);
            });
          },
          collapseAll: () => ctx.setState((prev) => (prev.expanded.length === 0 ? prev : empty)),
        };
      },
      rowStage: {
        phase: "decorate",
        run: (rows, { state, options: { canExpand } = {} }) =>
          rows.flatMap((row): readonly RowLike<TRow>[] => {
            if (row.kind === "detail" || canExpand?.(row.original) === false) return [row];
            const isExpanded = isRowExpanded(state, row.id);
            const parent: RowLike<TRow> = { ...row, canExpand: true, isExpanded };
            if (!isExpanded) return [parent];
            const { id, index, depth, original } = row;
            return [parent, { kind: "detail", id: `${id}:detail`, index, depth: depth + 1, parentId: id, original }];
          }),
      },
    })(options),
);
