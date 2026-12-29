import { defineFeature, part, type FeatureApiContext, type FeaturePart, type FeatureStateSeam } from "../feature.js";
import { fieldsOf, warnMalformed } from "../malformed.js";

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

/** What `selection` takes. */
export interface SelectionOptions {
  /** Defaults to `"multi"`. */
  readonly mode?: SelectionMode;
  /**
   * When a change to which rows match clears the selection. Sorting never
   * clears it. Defaults to `"all-only"`.
   */
  readonly resetOnRowsChange?: SelectionResetPolicy;
}

/** The selection commands, under `table.selection`. */
export interface SelectionApi {
  readonly mode: SelectionMode;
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
  readonly selected: boolean;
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

/** A selector for one row, for adapters that select from state: `isSelected("r1")(state)`. */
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

const api = (ctx: FeatureApiContext<"selection", SelectionState, Options>): SelectionApi => {
  const mode = ctx.options?.mode ?? "multi";
  const single = mode === "single";
  return {
    mode,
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

/**
 * Row selection, by id or as every matching row except some. Writes don't
 * run the row pipeline, and the feature adds nothing to the server request;
 * send `computeSelectionSummary(...).target` with a bulk action instead. A
 * write that changes which rows match clears the selection as
 * `resetOnRowsChange` says. A write that only sorts them keeps it.
 */
export const selection = /* @__PURE__ */ defineFeature({ name: "selection", state: stateSeam, api });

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
 */
export function computeSelectAllState(
  state: SelectionState,
  visibleRowIds: readonly string[],
  scope: SelectionScope = "page",
  totalCount?: number,
): SelectAllState {
  if (scope === "matching") {
    if (state.mode === "ids") return { checked: false, indeterminate: state.ids.length > 0 };
    // Ignores `visibleRowIds` for `checked`: it is empty while a page loads, and a
    // checkbox that then read as unchecked could not clear the selection.
    // Exceptions can outlive their rows, so enough of them to cover the total
    // proves nothing while a shown row is selected.
    const noneLeft = totalCount !== undefined && state.except.length >= totalCount && countSelected(state, visibleRowIds) === 0;
    return { checked: state.except.length === 0, indeterminate: state.except.length > 0 && !noneLeft };
  }
  const count = countSelected(state, visibleRowIds);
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
 */
export function computeSelectionSummary(
  state: SelectionState,
  visibleRowIds: readonly string[],
  totalCount?: number,
  matchingRowIds: readonly string[] = visibleRowIds,
): SelectionSummary {
  const visibleCount = countSelected(state, visibleRowIds);
  if (state.mode === "ids") {
    return { count: state.ids.length, visibleCount, ids: state.ids, except: none, target: { kind: "ids", ids: state.ids } };
  }
  return {
    count: totalCount === undefined ? undefined : countAllExcept(state, matchingRowIds, totalCount),
    visibleCount,
    ids: none,
    except: state.except,
    target: { kind: "all", except: state.except },
  };
}
