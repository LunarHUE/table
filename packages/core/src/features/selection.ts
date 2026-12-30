import { defineFeature, defineGenericFeature, part, type FeatureApiContext, type FeaturePart, type FeatureStateSeam } from "../feature.js";
import { fieldsOf, warnMalformed } from "../malformed.js";
import { unselectableMatches, type Row } from "../row-pipeline.js";

// Selection is client state only: it never runs the row pipeline and never
// goes in the server request. It is keyed by row, so toggling a row wakes the
// subscribers of that row and no others. Besides a list of ids it can hold
// "every matching row except these", so a bulk action can cover rows the
// browser never loaded.

/**
 * `"single"` keeps at most one row selected; `"multi"` keeps any number.
 * Starting or bound state that breaks `"single"` is fixed when read: the last
 * of several ids stays, and "all matching" becomes no selection.
 */
export type SelectionMode = "single" | "multi";

/**
 * What happens to the selection when a change to the table's state changes
 * which rows match, as a new filter does. `"all-only"` clears only "all
 * matching", which would now mean other rows. `"always"` clears any
 * selection. `"never"` keeps it. A new sort or page leaves the same rows
 * matching, so it keeps the selection under every policy.
 */
export type SelectionResetPolicy = "all-only" | "always" | "never";

/** The selection slice of table state: listed row ids, or every matching row except listed ones. */
export type SelectionState =
  | { readonly mode: "ids"; readonly ids: readonly string[] }
  | { readonly mode: "all"; readonly except: readonly string[] };

/** What a bulk action sends a server: the rows by id, or every matching row except some. */
export type SelectionTarget =
  | { readonly kind: "ids"; readonly ids: readonly string[] }
  | { readonly kind: "all"; readonly except: readonly string[] };

/** What `selection` takes. `TRow` is the table's row type, for `canSelect`. */
export interface SelectionOptions<TRow = unknown> {
  /** Defaults to `"multi"`. */
  readonly mode?: SelectionMode;
  /**
   * When a change to which rows match clears the selection. Sorting never
   * clears it. Defaults to `"all-only"`.
   */
  readonly resetOnRowsChange?: SelectionResetPolicy;
  /**
   * Whether a row can be selected: `(asset) => !asset.locked`. Defaults to
   * every row. A row it turns down has `cell.canSelect` false and never
   * reads as selected there, and select-all checkboxes and the selection
   * summary leave it out. It must depend on the row alone, since the table
   * keeps its answers until the row changes.
   *
   * It runs only on rows the browser has. On a remote table, "all matching"
   * still covers rows on pages not loaded, so the server must apply the same
   * rule to a bulk action. It is not a security check.
   */
  // A method, so its parameter compares both ways and options for any row fit the feature.
  canSelect?(this: void, row: TRow): boolean;
}

/** The selection commands, under `table.selection`. */
export interface SelectionApi {
  readonly mode: SelectionMode;
  /**
   * Whether the `canSelect` option allows a row, given its data:
   * `table.selection.canSelect(row.original)`. True without the option. The
   * commands below take ids, not rows, so they don't check it.
   */
  canSelect(this: void, row: unknown): boolean;
  /** Selects the row, or deselects it when it's selected. In single mode, selecting a row deselects the one before. */
  toggle(this: void, rowId: string): void;
  /** Selects or deselects the rows. In single mode, selecting keeps only the last id. */
  set(this: void, ids: readonly string[], selected: boolean): void;
  /** Selects every row that matches, loaded or not. Does nothing in single mode. */
  selectAllMatching(this: void): void;
  /**
   * Forgets every id not in `validIds`: selected ids, or the exceptions when
   * all matching rows are selected. Call it after rows are deleted, with the
   * ids that still exist. The table never does this itself, because an id
   * missing from a remote table's page may be on another page. For the same
   * reason, don't pass only the loaded page's ids.
   */
  retain(this: void, validIds: readonly string[]): void;
  /** Deselects every row. */
  clear(this: void): void;
}

/** What a selectable column's cell gets from its adapter. */
export interface SelectionCellApi {
  /** False when `selection({ canSelect })` turns the row down. Disable the checkbox then. */
  readonly canSelect: boolean;
  /** Whether the row is selected. Always false when `canSelect` is. */
  readonly selected: boolean;
  /** Selects or deselects the row. Does nothing when `canSelect` is false. */
  readonly toggleSelected: () => void;
}

/** What a selectable column's header gets from its adapter. */
export interface SelectionHeaderApi {
  readonly checked: boolean;
  /** Some rows in scope are selected but not all. Never true with `checked`. */
  readonly indeterminate: boolean;
  readonly toggle: () => void;
}

/** Which rows a select-all checkbox covers: the rows shown, or every matching row. */
export type SelectionScope = "page" | "matching";

/** The config `selectable()` puts on a column. */
export interface SelectableConfig {
  readonly scope: SelectionScope;
}

type Options = SelectionOptions | undefined;

const none: readonly string[] = Object.freeze([]);
const empty: SelectionState = Object.freeze({ mode: "ids", ids: none });

const ofIds = (ids: readonly string[]): SelectionState =>
  ids.length === 0 ? empty : Object.freeze({ mode: "ids", ids: Object.freeze(ids) });
const ofAll = (except: readonly string[]): SelectionState => Object.freeze({ mode: "all", except: Object.freeze(except) });

// Sets of each state's ids, so per-row reads cost O(1) after the first.
const sets = new WeakMap<SelectionState, ReadonlySet<string>>();
const listed = (state: SelectionState): ReadonlySet<string> => {
  let set = sets.get(state);
  if (!set) {
    set = new Set(state.mode === "ids" ? state.ids : state.except);
    sets.set(state, set);
  }
  return set;
};

/** Whether a row is selected. */
export function isRowSelected(state: SelectionState, rowId: string): boolean {
  return listed(state).has(rowId) === (state.mode === "ids");
}

/**
 * A selector of whether one row is selected: `isSelected("r1")(state)`. It
 * takes the whole selection state. A row subscription passes only whether that
 * row is selected, so don't use this as its selector.
 */
export const isSelected =
  (rowId: string) =>
  (state: SelectionState): boolean =>
    isRowSelected(state, rowId);

/** `list` plus `ids`, or `list` itself when it already has them all. */
const added = (list: readonly string[], ids: readonly string[]): readonly string[] => {
  const have = new Set(list);
  const extra: string[] = [];
  for (const id of ids) {
    if (have.has(id)) continue;
    have.add(id);
    extra.push(id);
  }
  return extra.length === 0 ? list : [...list, ...extra];
};

/** `list` without `ids`, or `list` itself when it has none of them. */
const removed = (list: readonly string[], ids: readonly string[]): readonly string[] => {
  const drop = new Set(ids);
  const kept = list.filter((id) => !drop.has(id));
  return kept.length === list.length ? list : kept;
};

/** `list` without the ids missing from `ids`, or `list` itself when it's missing none. */
const retained = (list: readonly string[], ids: readonly string[]): readonly string[] => {
  const keep = new Set(ids);
  const kept = list.filter((id) => keep.has(id));
  return kept.length === list.length ? list : kept;
};

/** Selects or deselects `ids` in multi mode, keeping `state` when nothing changes. */
const setMany = (state: SelectionState, ids: readonly string[], selected: boolean): SelectionState => {
  if (state.mode === "ids") {
    const next = selected ? added(state.ids, ids) : removed(state.ids, ids);
    return next === state.ids ? state : ofIds(next);
  }
  const next = selected ? removed(state.except, ids) : added(state.except, ids);
  return next === state.except ? state : ofAll(next);
};

/** The field that keeps a state from being a selection, if any. The ids stay unchecked, since only the app knows its rows. */
const malformedField = (state: unknown): "mode" | "ids" | "except" | undefined => {
  const saved = fieldsOf(state);
  const mode = saved["mode"];
  if (mode !== "ids" && mode !== "all") return "mode";
  const list = mode === "ids" ? "ids" : "except";
  return Array.isArray(saved[list]) ? undefined : list;
};

const stateSeam: FeatureStateSeam<SelectionState, Options, boolean> = {
  initial: empty,
  keyed: "row",
  keyedRead: isRowSelected,
  rowsEffect: "none",
  normalize: (state, _columns, options) => {
    const malformed = malformedField(state);
    if (malformed !== undefined) {
      warnMalformed("selection", [malformed]);
      // "All matching" with its exceptions lost would put rows the user left out in a bulk action, so nothing stays selected.
      return empty;
    }
    if (options?.mode !== "single") return state;
    // "All matching" names no one row to keep, and a bulk action would send every row.
    if (state.mode === "all") return empty;
    // The last id wins, as it does when `set` selects several.
    return state.ids.length > 1 ? ofIds(state.ids.slice(-1)) : state;
  },
  onRowsEffect: (effect, state, ctx) => {
    if (effect !== "matching") return state;
    const policy = ctx.options?.resetOnRowsChange ?? "all-only";
    if (policy === "never" || state === empty) return state;
    if (policy === "all-only" && state.mode === "ids") return state;
    return empty;
  },
};

const makeApi = (ctx: FeatureApiContext<"selection", SelectionState, Options>): SelectionApi => {
  const mode = ctx.options?.mode ?? "multi";
  const single = mode === "single";
  return {
    mode,
    canSelect: (row) => ctx.options?.canSelect?.(row) ?? true,
    toggle: (rowId) =>
      ctx.setState((prev) => {
        const on = isRowSelected(prev, rowId);
        if (single) return on ? empty : ofIds([rowId]);
        return setMany(prev, [rowId], !on);
      }),
    set: (ids, selected) =>
      ctx.setState((prev) => {
        if (!single) return setMany(prev, ids, selected);
        if (selected) {
          const last = ids[ids.length - 1];
          if (last === undefined) return prev;
          return prev.mode === "ids" && prev.ids.length === 1 && prev.ids[0] === last ? prev : ofIds([last]);
        }
        return ids.some((id) => isRowSelected(prev, id)) ? empty : prev;
      }),
    selectAllMatching: () => {
      if (single) return;
      ctx.setState((prev) => (prev.mode === "all" && prev.except.length === 0 ? prev : ofAll(none)));
    },
    retain: (validIds) =>
      ctx.setState((prev) => {
        if (prev.mode === "ids") {
          const next = retained(prev.ids, validIds);
          return next === prev.ids ? prev : ofIds(next);
        }
        const next = retained(prev.except, validIds);
        return next === prev.except ? prev : ofAll(next);
      }),
    clear: () => ctx.setState(empty),
  };
};

const feature = /* @__PURE__ */ defineFeature({ name: "selection", state: stateSeam, api: makeApi });

/**
 * Row selection, by id or as every matching row except some. Writes don't
 * run the row pipeline, and the feature adds nothing to the server request;
 * send `computeSelectionSummary(...).target` with a bulk action instead. A
 * write that changes which rows match clears the selection as
 * `resetOnRowsChange` says. A write that only sorts them keeps it.
 *
 * Taking a row out of `data` doesn't deselect it. Its id stays in the state,
 * and in the summary's `count` and `target`, and the row is selected again if
 * it comes back. After deleting rows, call `table.selection.retain` with the
 * ids that still exist, or `clear`.
 *
 * To keep some rows from being selected, name the row type and give
 * `canSelect`: `selection<Asset>({ canSelect: (asset) => !asset.locked })`.
 * Nothing checks that the table's rows are of that type.
 */
export const selection = /* @__PURE__ */ defineGenericFeature("selection", <TRow = unknown>(options?: SelectionOptions<TRow>) =>
  feature(options),
);

/**
 * A selection checkbox for a column: `defineColumn("select", { parts:
 * [selectable()] })`. A table with the column must install `selection`.
 * `scope` says what the header checkbox covers, the rows shown by default.
 */
export function selectable(options?: { readonly scope?: SelectionScope }): FeaturePart<"selection", SelectableConfig, SelectionCellApi> {
  return part<"selection", SelectableConfig, SelectionCellApi>(selection, Object.freeze({ scope: options?.scope ?? "page" }));
}

/** What a select-all checkbox shows. */
export interface SelectAllState {
  readonly checked: boolean;
  readonly indeterminate: boolean;
}

/**
 * Works out a select-all checkbox. For `"page"`, the default, it is checked
 * when there are rows in `visibleRowIds` and all are selected, and
 * indeterminate when some are. For `"matching"`, it is checked when every
 * matching row is selected with no exceptions, and indeterminate when any
 * other selection exists, whatever is in `visibleRowIds`. Pass `totalCount`,
 * how many rows match in all, so that deselecting every one of them reads as
 * off. Without it, "all matching" with exceptions is always indeterminate.
 *
 * `blockedRowIds` are the rows `canSelect` turns down, from
 * `unselectableRowIds()`. They count as not selected, and as no exception to
 * "all matching". For `"page"`, leave them out of `visibleRowIds`.
 */
export function computeSelectAllState(
  state: SelectionState,
  visibleRowIds: readonly string[],
  scope: SelectionScope = "page",
  totalCount?: number,
  blockedRowIds: readonly string[] = none,
): SelectAllState {
  const current = setMany(state, blockedRowIds, false);
  if (scope === "matching") {
    if (current.mode === "ids") return { checked: false, indeterminate: current.ids.length > 0 };
    // Ignores `visibleRowIds` for `checked`: it is empty while a page loads, and a
    // checkbox that then read as unchecked could not clear the selection.
    // Exceptions can outlive their rows, so enough of them to cover the total
    // proves nothing while a shown row is selected.
    const noneLeft = totalCount !== undefined && current.except.length >= totalCount && countSelected(current, visibleRowIds) === 0;
    const blocked = new Set(blockedRowIds);
    const hasExceptions = current.except.some((id) => !blocked.has(id));
    // With every matching row turned down, nothing is selected.
    const nothingSelectable = noneLeft && blocked.size > 0;
    return { checked: !hasExceptions && !nothingSelectable, indeterminate: hasExceptions && !noneLeft };
  }
  const count = countSelected(current, visibleRowIds);
  const checked = count > 0 && count === visibleRowIds.length;
  return { checked, indeterminate: count > 0 && !checked };
}

/** What a selection bar shows and a bulk action sends, from `computeSelectionSummary`. */
export interface SelectionSummary {
  /** How many rows are selected in all. Undefined in "all" mode without a total. */
  readonly count: number | undefined;
  /** How many of the shown rows are selected. */
  readonly visibleCount: number;
  /** The selected ids in "ids" mode; empty in "all" mode. */
  readonly ids: readonly string[];
  /** The deselected ids in "all" mode; empty in "ids" mode. */
  readonly except: readonly string[];
  readonly target: SelectionTarget;
}

const countSelected = (state: SelectionState, rowIds: readonly string[]) =>
  rowIds.reduce((n, id) => (isRowSelected(state, id) ? n + 1 : n), 0);

/**
 * Counts an "all" selection. An exception outlives its row when the row is
 * deleted or filtered out, so an exception not in `rowIds` may only take from
 * the rows not in `rowIds`.
 */
const countAllExcept = (state: SelectionState, rowIds: readonly string[], totalCount: number): number => {
  const selected = countSelected(state, rowIds);
  const unloaded = totalCount - rowIds.length;
  const unseenExceptions = listed(state).size - (rowIds.length - selected);
  return selected + Math.max(0, unloaded - unseenExceptions);
};

/**
 * Sums up a selection. In "all" mode, `count` is undefined when `totalCount`
 * is. Otherwise it is `totalCount` less the exceptions that still match.
 * `matchingRowIds` are the matching rows the browser has, on any page, and
 * default to `visibleRowIds`. When they are fewer than `totalCount`, an
 * exception missing from them counts as a match on a page not loaded, so
 * `count` can be low until the app drops exceptions the server deleted, with
 * `table.selection.retain`.
 *
 * `blockedRowIds` are the rows `canSelect` turns down, from
 * `unselectableRowIds()`. They come off the selection, so they are out of
 * the counts and `ids`, and in `except`. `target` still can't name rows on
 * pages a remote table hasn't loaded, so the server must check those.
 */
export function computeSelectionSummary(
  state: SelectionState,
  visibleRowIds: readonly string[],
  totalCount?: number,
  matchingRowIds: readonly string[] = visibleRowIds,
  blockedRowIds: readonly string[] = none,
): SelectionSummary {
  const current = setMany(state, blockedRowIds, false);
  const visibleCount = countSelected(current, visibleRowIds);
  if (current.mode === "ids") {
    return { count: current.ids.length, visibleCount, ids: current.ids, except: none, target: { kind: "ids", ids: current.ids } };
  }
  return {
    count: totalCount === undefined ? undefined : countAllExcept(current, matchingRowIds, totalCount),
    visibleCount,
    ids: none,
    except: current.except,
    target: { kind: "all", except: current.except },
  };
}

/** The ids of the data rows in `rows` that `canSelect` allows, or those it turns down. */
const idsWhere = (api: SelectionApi, rows: readonly Row<unknown>[], allowed: boolean): readonly string[] =>
  rows.filter((row) => row.kind === "data" && api.canSelect(row.original) === allowed).map((row) => row.id);

/**
 * The ids of the rows `canSelect` turns down. For `view.rows` as the table
 * made it, they cover every matching row the browser has, on any page. For
 * any other list, such as a filtered copy, they cover the rows in it.
 */
export function unselectableRowIds(api: SelectionApi, rows: readonly Row<unknown>[]): readonly string[] {
  return unselectableMatches.get(rows)?.ids ?? idsWhere(api, rows, false);
}

/** How many rows match: `totalCount`, or the table's own count when it has `canSelect` and every matching row. */
const totalOf = (rows: readonly Row<unknown>[], totalCount: number | undefined) => totalCount ?? unselectableMatches.get(rows)?.totalCount;

/**
 * A select-all checkbox over `rows`, a view's rows, as the adapters show it:
 * `computeSelectAllState` without the rows `canSelect` turns down.
 */
export function selectAllStateOf(
  api: SelectionApi,
  state: SelectionState,
  rows: readonly Row<unknown>[],
  scope: SelectionScope,
  totalCount?: number,
): SelectAllState {
  return computeSelectAllState(state, idsWhere(api, rows, true), scope, totalOf(rows, totalCount), unselectableRowIds(api, rows));
}

/**
 * Flips the select-all checkbox `selectAllStateOf` describes. Pass the
 * store's current state, which has the writes made earlier in the same
 * handler. Does nothing when `canSelect` turns down every row in scope.
 */
export function toggleSelectAll(
  api: SelectionApi,
  state: SelectionState,
  rows: readonly Row<unknown>[],
  scope: SelectionScope,
  totalCount?: number,
): void {
  const { checked } = selectAllStateOf(api, state, rows, scope, totalCount);
  if (scope === "page") {
    const ids = idsWhere(api, rows, true);
    // Single mode would keep only the last id, replacing the user's row and never reaching `checked`.
    if (!checked && api.mode === "single" && ids.length > 1) return;
    api.set(ids, !checked);
    return;
  }
  if (checked) {
    api.clear();
    return;
  }
  const blocked = unselectableRowIds(api, rows).length;
  if (blocked > 0 && blocked >= (totalOf(rows, totalCount) ?? Infinity)) return;
  // The state keeps "all matching" as it is. Writing the turned-down rows as
  // exceptions would read as deselected rows once another page loads.
  api.selectAllMatching();
}
