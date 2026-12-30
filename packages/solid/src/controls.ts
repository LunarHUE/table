import {
  computeCursorMeta,
  computePaginationMeta,
  computeSelectionSummary,
  createFilterDraft,
  cursorHistoryKey,
  getSortDir,
  getSortIndex,
  isFiltered,
  matchingFeatures,
  rowStagesOf,
  selectAllStateOf,
  stepCursor,
  stepPage,
  toggleSelectAll,
  unselectableRowIds,
  type CursorPaginationMeta,
  type FilterDraftOptions,
  type FilterEdits,
  type FilteringApi,
  type InitialState,
  type PageCursors,
  type PaginationApi,
  type PaginationMeta,
  type PaginationState,
  type Row,
  type SelectAllState,
  type SelectionApi,
  type SelectionScope,
  type SelectionState,
  type SelectionSummary,
  type SortDir,
  type SortingApi,
  type SortingState,
  type TableRowsView,
} from "@lunarhue/table-core";
import { createSignal, getOwner, onCleanup, untrack, type Accessor } from "solid-js";
import { createFeatureState } from "./table.js";
import { derived, isStateful, reader, storeOf, type AnyTable, type Key } from "./store.js";

// The primitives behind a table's controls. Some need the rows as well as the
// table: a pager needs the row count, and a select-all checkbox needs the ids
// shown. `next`, `prev` and `toggle` can go straight into `onClick`.

/** A table with pagination. */
export type PaginationTable = AnyTable & { readonly pagination: PaginationApi };

/** A table with selection. */
export type SelectionTable = AnyTable & { readonly selection: SelectionApi };

/** A table with sorting, from `sorting()` or `remoteSorting()`. */
export type SortingTable = AnyTable & { readonly sorting: SortingApi };

/** What `createPagination` returns: the pager's numbers as getters, and its commands. */
export interface PaginationControls extends PaginationMeta {
  /** Goes to the next page, when there is one. */
  readonly next: () => void;
  /** Goes to the previous page, when there is one. */
  readonly prev: () => void;
  readonly setPage: PaginationApi["setPage"];
  readonly setPageSize: PaginationApi["setPageSize"];
  readonly setCursor: PaginationApi["setCursor"];
  readonly reset: PaginationApi["reset"];
}

const metaKeys = ["pageIndex", "pageNumber", "pageSize", "pageCount", "totalCount", "canPrev", "canNext", "sizes", "cursor"] as const;

/**
 * A pager for `view`. Each number is a getter over one memo, so reading
 * `pager.pageIndex` in JSX follows it. The commands never change, so
 * destructuring them is fine; destructuring a number reads it once. With
 * client `pagination()`, a page past the last one reads as the last page,
 * which is what the rows show, and `prev` and `next` step from there.
 * Display `pager.pageNumber`, which counts from 1 and is 0 when nothing
 * matches. `setPage` takes the 0-based `pageIndex`.
 */
export function createPagination(table: PaginationTable, view: Accessor<TableRowsView<unknown>>): PaginationControls {
  const api = table.pagination;
  // The table has pagination, whose state is `PaginationState`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const state = createFeatureState(table, "pagination") as Accessor<PaginationState>;
  // Client `pagination()` cuts the page out of the rows itself, clamped to the last page.
  const clamp = rowStagesOf(storeOf(table).def.resolvedFeatures.byName.get("pagination")).length > 0;
  const meta = derived(() => computePaginationMeta(state(), view().totalCount, api.sizes, clamp));
  const step = (by: 1 | -1) => {
    const { pageCount } = untrack(meta);
    api.setPage((index) => stepPage(index, pageCount, by, clamp));
  };
  const controls = {
    next: () => step(1),
    prev: () => step(-1),
    setPage: api.setPage,
    setPageSize: api.setPageSize,
    setCursor: api.setCursor,
    reset: api.reset,
  };
  for (const key of metaKeys) Object.defineProperty(controls, key, { enumerable: true, get: () => meta()[key] });
  // The loop above adds a getter for every member of `PaginationMeta`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return controls as PaginationControls;
}

/** What `createCursorPagination` returns: the pager's values as getters, and its commands. */
export interface CursorPaginationControls extends CursorPaginationMeta {
  /** Goes to the next page, when the loaded page came with a cursor for it. */
  readonly next: () => void;
  /** Goes to the previous page, when a cursor leads there. */
  readonly prev: () => void;
  /** Goes to the first page, which needs no cursor. */
  readonly first: () => void;
  readonly setPageSize: PaginationApi["setPageSize"];
  readonly reset: PaginationApi["reset"];
}

const cursorMetaKeys = ["pageIndex", "pageSize", "cursor", "canPrev", "canNext", "sizes"] as const;

/**
 * A pager for `remotePagination({ mode: "cursor" })`. `cursors` gives the
 * loaded page's `next` cursor and, when the API has one, its `prev` cursor.
 * Without `prev`, the pager goes back through the pages it visited, and
 * forgets them when the filters, sorting or page size change.
 *
 * `next` and `prev` write the page index and cursor together. While the next
 * page loads, `cursors` still gives the last page's, so return `undefined`
 * until it arrives, or pass the `requestKey` the page was fetched with.
 *
 * Visited pages live in memory. To make a page linkable, keep both its index
 * and its cursor in the URL. After a reload past the second page, `canPrev`
 * is false unless the API gives `prev`, and `first` still works.
 */
export function createCursorPagination(table: PaginationTable, cursors: Accessor<PageCursors | undefined>): CursorPaginationControls {
  const store = storeOf(table);
  const api = table.pagination;
  // The table has pagination, whose state is `PaginationState`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const state = createFeatureState(table, "pagination") as Accessor<PaginationState>;
  const matching = new Map(matchingFeatures(store.def).map((name) => [name, createFeatureState(table, name)]));
  const requestKey = reader(store, store.getRequestKey, store.getServerRequestKey, store.subscribeRequest);
  const meta = derived(() => {
    const current = state();
    const historyKey = cursorHistoryKey(store.def, current.pageSize, (name) => matching.get(name)?.());
    return computeCursorMeta(store, api.sizes, current, historyKey, requestKey(), cursors());
  });
  const controls = {
    next: () => stepCursor(store, api, untrack(cursors), 1),
    prev: () => stepCursor(store, api, untrack(cursors), -1),
    first: () => api.setPosition({ pageIndex: 0, cursor: null }),
    setPageSize: api.setPageSize,
    reset: api.reset,
  };
  for (const key of cursorMetaKeys) Object.defineProperty(controls, key, { enumerable: true, get: () => meta()[key] });
  // The loop above adds a getter for every member of `CursorPaginationMeta`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return controls as CursorPaginationControls;
}

/**
 * `T`'s members, plus the call form that `createSelectAll` and
 * `createSelection` had before 0.2.0.
 */
export type WithDeprecatedCall<T> = T & {
  /**
   * Reads every member at once.
   *
   * @deprecated Read the members directly, as in `all.checked`, not
   * `all().checked`. A later minor release removes the call.
   */
  (): T;
};

/** An object whose `keys` are getters over `read`, and which still answers the deprecated call. */
function gettersWithCall<T extends object>(read: Accessor<T>, keys: readonly (keyof T)[]): WithDeprecatedCall<T> {
  const controls = () => read();
  for (const key of keys) Object.defineProperty(controls, key, { enumerable: true, get: () => read()[key] });
  // The callers list every member of `T` that they don't add themselves.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return controls as WithDeprecatedCall<T>;
}

/** What `createSelectAll` returns: the checkbox's state as getters, and the command that flips it. */
export interface SelectAllControls extends SelectAllState {
  /**
   * Selects every row in scope, or deselects them when all are selected. In
   * single mode, does nothing unless `"page"` scope has exactly one row that
   * can be selected.
   */
  readonly toggle: () => void;
}

/** What `createSelectAll` takes besides the rows. */
export interface SelectAllOptions {
  /** The rows shown (`"page"`, the default), or every matching row. */
  readonly scope?: SelectionScope;
  /**
   * How many rows match in all, as in `() => view().totalCount`. In
   * `"matching"` scope the checkbox needs it to read as off once every
   * matching row is deselected.
   */
  readonly totalCount?: Accessor<number | undefined>;
}

const selectAllKeys = ["checked", "indeterminate"] as const;

const idsOf = (rows: readonly Row<unknown>[]): readonly string[] => rows.filter((row) => row.kind === "data").map((row) => row.id);

/**
 * A select-all checkbox over `rows`. `checked` and `indeterminate` are
 * getters over one memo, so reading `all.checked` in JSX follows it, and
 * destructuring it reads it once. `toggle` never changes and reads the
 * selection when it's called, so `onChange={all.toggle}` works. In
 * `"matching"` scope it selects every matching row, loaded or not, and
 * clears the selection when that is what's selected.
 *
 * The call form from before 0.2.0, `all().checked`, still works but is
 * deprecated.
 *
 * Rows that `selection({ canSelect })` turns down count for nothing here. In
 * `"matching"` scope, pass `view().rows` itself, not a copy, so that the
 * checkbox knows about those on other pages. A remote table knows only the
 * rows it has loaded, so the server must check the rest.
 */
export function createSelectAll(
  table: SelectionTable,
  rows: Accessor<readonly Row<unknown>[]>,
  options?: SelectAllOptions,
): WithDeprecatedCall<SelectAllControls> {
  const api = table.selection;
  // The table has selection, whose state is `SelectionState`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const selection = createFeatureState(table, "selection") as Accessor<SelectionState>;
  const scope = () => options?.scope ?? "page";
  const state = derived(() => selectAllStateOf(api, selection(), rows(), scope(), options?.totalCount?.()));
  const toggle = () => {
    // `state` lags until Solid flushes, so ask the store, which has the writes made earlier in the same handler.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const current = storeOf(table).getFeatureState("selection") as SelectionState;
    untrack(() => toggleSelectAll(api, current, rows(), scope(), options?.totalCount?.()));
  };
  const controls = gettersWithCall<SelectAllControls>(
    derived(() => ({ ...state(), toggle })),
    selectAllKeys,
  );
  // A plain member, not a getter: `onChange={all.toggle}` reads it in the component body, where reading a memo warns.
  return Object.defineProperty(controls, "toggle", { enumerable: true, value: toggle });
}

const summaryKeys = ["count", "visibleCount", "ids", "except", "target"] as const;

/**
 * What a selection bar shows for `view`: counts, ids, and the target to send
 * a bulk action. Each is a getter over one memo, so reading `summary.count`
 * in JSX follows it, and destructuring it reads it once. In "all matching" mode `count` is undefined
 * while a `remotePagination()` table has no `totalCount` from the app. Rows
 * that `selection({ canSelect })` turns down are left out, as far as the
 * browser has them. The server must check the rows on pages not loaded.
 *
 * The call form from before 0.2.0, `summary().count`, still works but is
 * deprecated.
 */
export function createSelection(table: SelectionTable, view: Accessor<TableRowsView<unknown>>): WithDeprecatedCall<SelectionSummary> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const selection = createFeatureState(table, "selection") as Accessor<SelectionState>;
  const summary = derived(() => {
    const current = view();
    // The fallback total is the loaded page, and the target covers rows past it.
    const totalCount = current.isTotalKnown === false ? undefined : current.totalCount;
    const unselectable = unselectableRowIds(table.selection, current.rows);
    return computeSelectionSummary(selection(), idsOf(current.rows), totalCount, current.matchingRowIds, unselectable);
  });
  return gettersWithCall(summary, summaryKeys);
}

/** What `createColumnSort` returns: how the column is sorted, as getters, and the command that sorts by it. */
export interface ColumnSortControls {
  /** The column's direction, or `false` when it isn't sorted. */
  readonly dir: SortDir;
  /** The column's place in the sort, from 1, when more than one column is sorted. Otherwise `undefined`. */
  readonly priority: number | undefined;
  /**
   * The `aria-sort` value for the column's `<th>`. ARIA allows it on one
   * header at a time, so only the first column in the sort list has one.
   */
  readonly ariaSort: "ascending" | "descending" | undefined;
  /**
   * Moves the column to its next direction. Given an event with Shift held,
   * it keeps the other sorted columns. For another way to sort by several
   * columns, call `table.sorting.toggle` instead.
   */
  readonly toggle: (event?: { readonly shiftKey: boolean }) => void;
}

/**
 * A sortable header for one column. Put `sort.ariaSort` on the `<th>` and
 * `sort.toggle` on the `<button>` inside it. `aria-sort` leaves out every
 * column but the first, so give `sort.priority` in the button's text.
 *
 * Each value is a getter over a memo, so reading `sort.dir` in JSX follows
 * it, and destructuring it reads it once. `toggle` never changes. `columnId`
 * may be an accessor.
 */
export function createColumnSort(table: SortingTable, columnId: Key): ColumnSortControls {
  // The table has sorting, whose state is `SortingState`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const state = createFeatureState(table, "sorting") as Accessor<SortingState>;
  const id = () => (typeof columnId === "string" ? columnId : columnId());
  const dir = derived(() => getSortDir(state(), id()));
  const index = derived(() => getSortIndex(state(), id()));
  const priority = derived(() => (state().length > 1 && index() >= 0 ? index() + 1 : undefined));
  return {
    get dir() {
      return dir();
    },
    get priority() {
      return priority();
    },
    get ariaSort() {
      if (index() !== 0) return undefined;
      return dir() === "desc" ? "descending" : "ascending";
    },
    toggle: (event) => table.sorting.toggle(untrack(id), { multi: event?.shiftKey ?? false }),
  };
}

const no = (): boolean => false;

/** The definition's starting filters: `initialState.filtering`, or the feature's own `initial`. */
function startingFilters(table: AnyTable): object {
  const def = storeOf(table).def;
  // `initialState` is keyed by feature name.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const given = (def.initialState as Readonly<Record<string, unknown>>)["filtering"];
  if (typeof given === "object" && given !== null) return given;
  const feature = def.resolvedFeatures.byName.get("filtering");
  const initial = feature?.def.state?.initial;
  // A function `initial` makes the state from the options, as the store calls it.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const start = typeof initial === "function" ? (initial as InitialState<unknown, unknown>)(feature?.options) : initial;
  return typeof start === "object" && start !== null ? start : {};
}

/**
 * Whether the table's filters differ from the definition's starting filters,
 * which `filtering.reset()` goes back to, as `isFiltered` compares them. A table without filtering gives `false`.
 */
export function createIsFiltered(table: AnyTable): Accessor<boolean> {
  if (!isStateful(storeOf(table), "filtering")) return no;
  const baseline = startingFilters(table);
  // The filtering state is an object of filters.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const filters = createFeatureState(table, "filtering") as Accessor<object>;
  return derived(() => isFiltered(filters(), baseline));
}

/** A table with filtering, from `filtering` or `remoteFiltering`. */
export type FilteringTable<TFilters extends object> = AnyTable & { readonly filtering: FilteringApi<TFilters> };

/** What `createFilterDraftState` returns: the draft as accessors, its edits, and its commands. */
export interface FilterDraftControls<TFilters extends object> extends FilterEdits<TFilters> {
  /** The filters to show: the table's until the first edit, then the draft's until `commit` or `discard`. */
  readonly value: Accessor<TFilters>;
  /** Whether the draft differs from the table's filters, by the feature's `isEqual`. */
  readonly dirty: Accessor<boolean>;
  /** Writes the draft to the table in one change, then follows the table again. */
  readonly commit: () => void;
  /** Drops the draft's edits and follows the table again. */
  readonly discard: () => void;
}

/**
 * A draft of the table's filters for a filter dialog, as `createFilterDraft`
 * makes it, with accessors that follow both the draft's edits and the table's
 * filters. The edits and commands never change, so destructuring is fine.
 *
 * By default `commit` replaces every filter, so a filter changed elsewhere
 * after the draft's first edit goes back to the draft's value. Pass
 * `{ commit: "edited" }` to write only the keys the user changed.
 */
export function createFilterDraftState<TFilters extends object>(
  table: FilteringTable<TFilters>,
  options?: FilterDraftOptions,
): FilterDraftControls<TFilters> {
  // The table's filtering state is the `TFilters` its API reads.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const applied = createFeatureState(table, "filtering") as Accessor<TFilters>;
  const draft = createFilterDraft(table, options);
  // An edit can come from a component body or a computation, so the signal allows owned writes.
  const [version, setVersion] = createSignal(0, { ownedWrite: true });
  let touched = false;
  const off = draft.subscribe(() => {
    touched = true;
    setVersion((count) => count + 1);
  });
  if (getOwner()) onCleanup(off);
  const value = derived(() => {
    const filters = applied();
    version();
    // Until an edit, `applied` alone answers: on the server and while
    // hydrating it gives the server snapshot, which `draft.get` doesn't know.
    return touched ? draft.get() : filters;
  });
  const dirty = derived(() => {
    applied();
    version();
    return draft.isDirty();
  });
  const { set, unset, toggle, patch, replace, commit, discard } = draft;
  return { value, dirty, set, unset, toggle, patch, replace, commit, discard };
}
