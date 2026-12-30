import {
  computeCursorMeta,
  computePaginationMeta,
  computeSelectionSummary,
  cursorHistoryKey,
  isFiltered,
  rowStagesOf,
  selectAllStateOf,
  stepCursor,
  stepPage,
  toggleSelectAll,
  unselectableRowIds,
  type CursorPaginationMeta,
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
} from "@lunarhue/table-core";
import { useMemo } from "react";
import { cached, useSelected, useSource, type Source } from "./select.js";
import { featureSource, noSource, requestKeySource, stateSource, storeOf, type AnyTable, type Store } from "./sources.js";

// Hooks that read state and something the app holds, such as the rows on
// screen or the total count, and return what a pager, a select-all checkbox
// or a selection bar shows. Every command they return takes no arguments, so
// it can go straight on `onClick` or `onChange`.

/** What `usePagination` returns: the pager's numbers and its commands. */
export interface PaginationControls extends PaginationMeta {
  /** Goes to the next page, unless this is the last. Ignores its arguments. */
  readonly next: () => void;
  /** Goes to the page before, unless this is the first. Ignores its arguments. */
  readonly prev: () => void;
  readonly setPage: PaginationApi["setPage"];
  readonly setPageSize: PaginationApi["setPageSize"];
  readonly setCursor: PaginationApi["setCursor"];
  readonly reset: PaginationApi["reset"];
}

/** Counts from a rows view that the pager and selection hooks read. */
export interface CountsView {
  readonly totalCount: number;
  /** False when `totalCount` covers only the loaded rows. Left out, the total is known. */
  readonly isTotalKnown?: boolean;
}

const firstPage: PaginationState = Object.freeze({ pageIndex: 0, pageSize: 10 });

/** A table with pagination. */
export type PaginatedTable = AnyTable & { readonly pagination: PaginationApi };

/** The pagination slice, as a table without one reads. */
const paginationOf = (state: unknown): PaginationState =>
  // A pagination table's slice is a `PaginationState`; the store hands it over untyped.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  state === undefined ? firstPage : (state as PaginationState);

/** Whether the table pages its rows itself, as client `pagination()` does, so the page shown is clamped to the rows. */
const pagesLocally = (store: Store): boolean => rowStagesOf(store.def.resolvedFeatures.byName.get("pagination")).length > 0;

/**
 * The pager for a paginated table: page, size, page count and whether there
 * is a page before or after, worked out from the state and `view.totalCount`.
 * `next` stops at the last page and `prev` at the first, and both work when
 * nothing matches. With client `pagination()`, a page past the last one reads
 * as the last page, which is what the rows show, and `prev` and `next` step
 * from there. Display `pageNumber`, which counts from 1 and is 0 when nothing
 * matches. `setPage` takes the 0-based `pageIndex`.
 */
export function usePagination(table: PaginatedTable, view: CountsView): PaginationControls {
  const store = storeOf(table);
  const state = paginationOf(useSource(featureSource(store, "pagination")));
  const api = table.pagination;
  const clamp = pagesLocally(store);
  const { totalCount } = view;
  return useMemo(() => {
    const meta = computePaginationMeta(state, totalCount, api.sizes, clamp);
    const { pageCount } = meta;
    return {
      ...meta,
      next: () => api.setPage((index) => stepPage(index, pageCount, 1, clamp)),
      prev: () => api.setPage((index) => stepPage(index, pageCount, -1, clamp)),
      setPage: api.setPage,
      setPageSize: api.setPageSize,
      setCursor: api.setCursor,
      reset: api.reset,
    };
  }, [state, totalCount, api, clamp]);
}

/** What `useCursorPagination` returns: the pager's values and its commands. */
export interface CursorPaginationControls extends CursorPaginationMeta {
  /** Goes to the next page, when the loaded page came with a cursor for it. Ignores its arguments. */
  readonly next: () => void;
  /** Goes to the page before, when a cursor leads there. Ignores its arguments. */
  readonly prev: () => void;
  /** Goes to the first page, which needs no cursor. Ignores its arguments. */
  readonly first: () => void;
  readonly setPageSize: PaginationApi["setPageSize"];
  readonly reset: PaginationApi["reset"];
}

/**
 * A pager for `remotePagination({ mode: "cursor" })`. `cursors` is the loaded
 * page's `next` cursor and, when the API has one, its `prev` cursor. Without
 * `prev`, the pager goes back through the pages it visited, and forgets them
 * when the filters, sorting or page size change.
 *
 * `next` and `prev` write the page index and cursor together. While the next
 * page loads, an app that keeps the last page on screen still has its
 * cursors, so pass `undefined` until the new page arrives, or the
 * `requestKey` the page was fetched with.
 *
 * Visited pages live in memory. To make a page linkable, keep both its index
 * and its cursor in the URL. After a reload past the second page, `canPrev`
 * is false unless the API gives `prev`, and `first` still works.
 */
export function useCursorPagination(table: PaginatedTable, cursors: PageCursors | undefined): CursorPaginationControls {
  const store = storeOf(table);
  const api = table.pagination;
  const state = paginationOf(useSource(featureSource(store, "pagination")));
  const { pageSize } = state;
  const historyKey = useSelected(stateSource(store), (all) => cursorHistoryKey(store.def, pageSize, (name) => all[name]));
  const requestKey = useSource(requestKeySource(store));
  const prev = cursors?.prev;
  const next = cursors?.next;
  const loadedKey = cursors?.requestKey;
  return useMemo(() => {
    const loaded = { prev, next, requestKey: loadedKey };
    return {
      ...computeCursorMeta(store, api.sizes, state, historyKey, requestKey, loaded),
      next: () => stepCursor(store, api, loaded, 1),
      prev: () => stepCursor(store, api, loaded, -1),
      first: () => api.setPosition({ pageIndex: 0, cursor: null }),
      setPageSize: api.setPageSize,
      reset: api.reset,
    };
  }, [store, api, state, historyKey, requestKey, prev, next, loadedKey]);
}

const noSelection: SelectionState = Object.freeze({ mode: "ids", ids: Object.freeze([]) });

/** The selection slice, as a table without one reads. */
const selectionOf = (state: unknown): SelectionState =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  state === undefined ? noSelection : (state as SelectionState);

const dataIds = (rows: readonly Row<unknown>[]): readonly string[] => rows.filter((row) => row.kind === "data").map((row) => row.id);

/** The selection source when `enabled`, and `noSource` otherwise. */
const selectionSource = (store: Store, enabled: boolean): Source<unknown> => (enabled ? featureSource(store, "selection") : noSource);

/** The checkbox of a table without selection. */
const off: SelectAllState = Object.freeze({ checked: false, indeterminate: false });

/** What `useSelectAll` returns. */
export interface SelectAllControls extends SelectAllState {
  /**
   * In `"page"` scope, selects every data row in `rows`, or deselects them
   * when all are selected. Rows `canSelect` turns down are skipped. In
   * `"matching"` scope, selects every matching row, or clears the selection
   * when all are selected. In single mode, does
   * nothing unless `"page"` scope has exactly one row that can be selected.
   * Ignores its arguments.
   */
  readonly toggle: () => void;
}

/** What `useSelectAll` takes besides the table and rows. */
export interface SelectAllOptions {
  /** Which rows the checkbox covers. Defaults to `"page"`, the rows given. */
  readonly scope?: SelectionScope;
  /**
   * How many rows match in all, `view.totalCount`. In `"matching"` scope the
   * checkbox needs it to read as off once every matching row is deselected.
   */
  readonly totalCount?: number | undefined;
}

/** A table with selection. */
export type SelectableTable = AnyTable & { readonly selection: SelectionApi };

/**
 * The select-all checkbox for a store. `enabled` false reads no state and
 * gives an unchecked box whose toggle does nothing, for a header whose column
 * has no selection part. It is a hook either way, so the header calls it on
 * every render.
 */
export function useSelectAllOf(
  store: Store,
  api: SelectionApi | undefined,
  rows: readonly Row<unknown>[],
  scope: SelectionScope,
  totalCount: number | undefined,
): SelectAllControls {
  const state = selectionOf(useSource(selectionSource(store, api !== undefined)));
  return useMemo(() => {
    const { checked, indeterminate } = api ? selectAllStateOf(api, state, rows, scope, totalCount) : off;
    const toggle = () => {
      if (!api) return;
      // `state` is from the last render, so ask the store, which has the writes made earlier in the same handler.
      toggleSelectAll(api, selectionOf(store.getFeatureState("selection")), rows, scope, totalCount);
    };
    return { checked, indeterminate, toggle };
  }, [store, state, rows, scope, totalCount, api]);
}

/**
 * The select-all checkbox over `rows`, the rows a view shows. Rows that
 * `selection({ canSelect })` turns down count for nothing here. In
 * `"matching"` scope, pass `view.rows` itself, not a copy, so that the
 * checkbox knows about those on other pages. A remote table knows only the
 * rows it has loaded, so the server must check the rest.
 */
export function useSelectAll(table: SelectableTable, rows: readonly Row<unknown>[], options?: SelectAllOptions): SelectAllControls {
  return useSelectAllOf(storeOf(table), table.selection, rows, options?.scope ?? "page", options?.totalCount);
}

/** What `useSelection` reads from a rows view. */
export interface SelectionView extends CountsView {
  readonly rows: readonly Row<unknown>[];
  /** The matching rows on every page the browser has. Defaults to `rows`. */
  readonly matchingRowIds?: readonly string[];
}

/**
 * What a selection bar shows and a bulk action sends: how many rows are
 * selected in all and on screen, and the target to send. In "all matching"
 * mode the count comes from `view.totalCount`, and is undefined while a
 * `remotePagination()` table has no `totalCount` from the app. Rows that
 * `selection({ canSelect })` turns down are left out, as far as the browser
 * has them. The server must check the rows on pages not loaded.
 */
export function useSelection(table: SelectableTable, view: SelectionView): SelectionSummary {
  const state = selectionOf(useSource(featureSource(storeOf(table), "selection")));
  const { rows, matchingRowIds } = view;
  // The fallback total is the loaded page, and the target covers rows past it.
  const totalCount = view.isTotalKnown === false ? undefined : view.totalCount;
  const api = table.selection;
  return useMemo(
    () => computeSelectionSummary(state, dataIds(rows), totalCount, matchingRowIds, unselectableRowIds(api, rows)),
    [state, rows, totalCount, matchingRowIds, api],
  );
}

const startingFilters = new WeakMap<Store, unknown>();

/** The definition's starting filters, which `filtering.reset()` goes back to. */
const startOf = (store: Store): unknown =>
  cached(startingFilters, store, () => {
    const given: Readonly<Record<string, unknown>> = store.def.initialState;
    if (given["filtering"] !== undefined) return given["filtering"];
    const feature = store.def.resolvedFeatures.byName.get("filtering");
    const initial = feature?.def.state?.initial;
    return typeof initial === "function" ? Reflect.apply(initial, undefined, [feature?.options]) : initial;
  });

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;

/**
 * Whether the filters differ from the definition's starting filters, which
 * `filtering.reset()` goes back to, as `isFiltered` judges. `false` for a table without filtering, so a generic
 * toolbar can call it on any table.
 */
export function useIsFiltered(table: AnyTable): boolean {
  const store = storeOf(table);
  const start = startOf(store);
  return useSelected(featureSource(store, "filtering"), (filters) => isObject(filters) && isObject(start) && isFiltered(filters, start));
}
