import type { StateUpdater } from "../bindings.js";
import type { RowLike } from "../contract.js";
import { defineFeature, type FeatureApiContext, type FeatureStateSeam, type RowStage } from "../feature.js";
import { fieldsOf, warnMalformed } from "../malformed.js";

// Pagination comes in two features with one name, so a table installs one or
// the other. `pagination` cuts the page out of the rows in the browser.
// `remotePagination` cuts nothing and puts the page in the server request
// instead. Both keep the same state and API, so a pager component works with
// either.

/** How pages are addressed: by index, or by an opaque cursor the server hands out. */
export type PaginationMode = "offset" | "cursor";

/** The pagination slice of table state. */
export interface PaginationState {
  /** The page shown, from 0. */
  readonly pageIndex: number;
  /** Rows per page, at least 1. */
  readonly pageSize: number;
  /** The server's cursor for the page, in cursor mode. Null on the first page. */
  readonly cursor?: string | null;
}

/** A page and the cursor that loads it, null for the first page. */
export interface PagePosition {
  readonly pageIndex: number;
  readonly cursor: string | null;
}

/** What `pagination` and `remotePagination` take. */
export interface PaginationOptions {
  /**
   * The page sizes to offer in a picker. The first is the starting page size.
   * Nothing checks `pageSize` against this list, so a URL adapter should call
   * `sizes.includes(...)` in its `parse`. Defaults to `[10, 25, 50, 100]`.
   */
  readonly sizes?: readonly number[];
  /** Offset paging by default; `"cursor"` adds a cursor to the state and the request. */
  readonly mode?: PaginationMode;
}

/** The pagination commands, under `table.pagination`. */
export interface PaginationApi {
  /** The page sizes to offer, from the options. */
  readonly sizes: readonly number[];
  readonly mode: PaginationMode;
  /**
   * Goes to a page. A negative or NaN index goes to 0, and a fraction is
   * truncated. In cursor mode, going back to the first page sets the cursor
   * to null in the same write.
   */
  setPage(this: void, index: StateUpdater<number>): void;
  /**
   * Sets the page size and goes back to the first page in the same write.
   * Sizes under 1 become 1, fractions are truncated, and NaN keeps the
   * current size. In cursor mode the cursor goes back to null too.
   */
  setPageSize(this: void, size: StateUpdater<number>): void;
  setCursor(this: void, cursor: string | null): void;
  /**
   * Goes to a page and sets its cursor in the same write, so the table makes
   * one request and an owner such as the URL hears once.
   */
  setPosition(this: void, position: StateUpdater<PagePosition>): void;
  /** Goes back to the definition's default state, not to an `initialState` given when making the table. */
  reset(this: void): void;
}

/** The part of a server request `remotePagination` owns. */
export type PaginationRequest = {
  readonly pageIndex: number;
  readonly pageSize: number;
  /** Set only when the state has a cursor. Absent on the first page, where the state's cursor is null or unset. */
  readonly cursor?: string | null;
};

type Options = PaginationOptions | undefined;

const defaultSizes: readonly number[] = Object.freeze([10, 25, 50, 100]);
const defaultSize = 10;

const toIndex = (n: number) => (Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0);
const toSize = (n: number, fallback: number) => (Number.isFinite(n) ? Math.max(1, Math.trunc(n)) : fallback);

// The app's first size can itself be NaN or 0, and a fallback has to be a size that works.
const startSize = (options: Options) => toSize(options?.sizes?.[0] ?? defaultSize, defaultSize);

const resolveNumber = (updater: StateUpdater<number>, prev: number): number =>
  typeof updater === "function" ? updater(prev) : updater;

// State starts without a cursor and goes back to a null one. Both mean the
// first page, so they must never count as a change or as different requests.
const hasCursor = (s: PaginationState): s is PaginationState & { readonly cursor: string } => s.cursor !== undefined && s.cursor !== null;

const samePage = (a: PaginationState, b: PaginationState): boolean =>
  a.pageIndex === b.pageIndex && a.pageSize === b.pageSize && (a.cursor ?? null) === (b.cursor ?? null);

/** Fixes a page the table can't show. Returns `state` itself when nothing needs fixing. */
const normalizePage = (state: PaginationState, options: Options): PaginationState => {
  const saved = fieldsOf(state);
  const pageIndex = saved["pageIndex"];
  const pageSize = saved["pageSize"];
  const cursor = saved["cursor"];
  const malformed: string[] = [];
  if (typeof pageIndex !== "number") malformed.push("pageIndex");
  if (typeof pageSize !== "number") malformed.push("pageSize");
  const keepsCursor = typeof cursor === "string" || cursor === null;
  if (!keepsCursor && cursor !== undefined) malformed.push("cursor");
  warnMalformed("pagination", malformed);

  const index = typeof pageIndex === "number" ? toIndex(pageIndex) : 0;
  const start = startSize(options);
  const size = typeof pageSize === "number" ? toSize(pageSize, start) : start;
  if (malformed.length === 0 && index === pageIndex && size === pageSize) return state;
  const page = { pageIndex: index, pageSize: size };
  return keepsCursor ? { ...page, cursor } : page;
};

const stateSeam: FeatureStateSeam<PaginationState, Options> = {
  initial: (options) => ({ pageIndex: 0, pageSize: startSize(options) }),
  rowsEffect: "view",
  normalize: (state, _columns, options) => normalizePage(state, options),
  onRowsEffect: (effect, s) => {
    if (effect !== "matching" && effect !== "order") return s;
    const resetCursor = hasCursor(s);
    if (s.pageIndex === 0 && !resetCursor) return s;
    return resetCursor ? { ...s, pageIndex: 0, cursor: null } : { ...s, pageIndex: 0 };
  },
};

const api = (ctx: FeatureApiContext<"pagination", PaginationState, Options>): PaginationApi => {
  const mode = ctx.options?.mode ?? "offset";
  return {
    sizes: ctx.options?.sizes ?? defaultSizes,
    mode,
    setPage: (index) =>
      ctx.setState((prev) => {
        const pageIndex = toIndex(resolveNumber(index, prev.pageIndex));
        if (pageIndex === prev.pageIndex) return prev;
        // Only the server knows a later page's cursor, but the first page's is
        // always null. An absent cursor stays absent, so the request key
        // matches the one the table started with.
        const resetCursor = mode === "cursor" && pageIndex === 0 && typeof prev.cursor === "string";
        return resetCursor ? { ...prev, pageIndex, cursor: null } : { ...prev, pageIndex };
      }),
    setPageSize: (size) =>
      ctx.setState((prev) => {
        const pageSize = toSize(resolveNumber(size, prev.pageSize), prev.pageSize);
        const resetCursor = mode === "cursor" && hasCursor(prev);
        if (pageSize === prev.pageSize && prev.pageIndex === 0 && !resetCursor) return prev;
        return resetCursor ? { ...prev, pageIndex: 0, pageSize, cursor: null } : { ...prev, pageIndex: 0, pageSize };
      }),
    setCursor: (cursor) => ctx.setState((prev) => ((prev.cursor ?? null) === cursor ? prev : { ...prev, cursor })),
    setPosition: (position) =>
      ctx.setState((prev) => {
        const from = { pageIndex: prev.pageIndex, cursor: prev.cursor ?? null };
        const to = typeof position === "function" ? position(from) : position;
        const pageIndex = toIndex(to.pageIndex);
        return pageIndex === from.pageIndex && to.cursor === from.cursor ? prev : { ...prev, pageIndex, cursor: to.cursor };
      }),
    // An owner such as the URL can hold an equal object of its own. Returning
    // it keeps the reset from reaching the owner as a write.
    reset: () => ctx.setState((prev) => (samePage(prev, ctx.initial) ? prev : ctx.initial)),
  };
};

// The pipeline passes the same array until the matching rows change, so a page
// turn finds its count here instead of going over every row again.
const dataCounts = /* @__PURE__ */ new WeakMap<readonly RowLike[], number>();

const countData = (rows: readonly RowLike[]): number => {
  const known = dataCounts.get(rows);
  if (known !== undefined) return known;
  const count = rows.reduce((sum, row) => (row.kind === "data" ? sum + 1 : sum), 0);
  dataCounts.set(rows, count);
  return count;
};

const windowStage: RowStage<PaginationState, Options> = {
  phase: "window",
  reads: ["pagination"],
  // A page holds `pageSize` data rows. Detail rows ride along with the data
  // row above them and take no slot, so a row and its details never split
  // across pages. Detail rows above the first data row go on the first page.
  // A page past the last one shows the last page, so rows going away never
  // leave an empty page on screen. The state keeps its index.
  run: (rows, ctx) => {
    const { pageSize } = ctx.state;
    const pageIndex = clampPageIndex(ctx.state.pageIndex, Math.ceil(countData(rows) / pageSize));
    const start = pageIndex * pageSize;
    const end = start + pageSize;
    const page: RowLike[] = [];
    let seen = 0;
    let keep = start === 0;
    for (const row of rows) {
      if (row.kind === "data") {
        if (seen === end) break;
        keep = seen >= start;
        seen += 1;
      }
      if (keep) page.push(row);
    }
    return page;
  },
};

/**
 * Client pagination: the window phase cuts the current page out of the rows
 * the table has. Pages count data rows only, and each data row keeps its
 * detail rows on its page. When the rows shrink past the current page, it
 * shows the last page. It adds nothing to the server request. A write that
 * changes the matching rows, such as a new filter, goes back to the first page.
 */
export const pagination = /* @__PURE__ */ defineFeature({ name: "pagination", state: stateSeam, api, rowStage: windowStage });

/**
 * Server pagination: puts `{ pageIndex, pageSize }`, and `cursor` when the
 * state has one, in the server request, and leaves the rows as the server
 * sent them. A write that changes the matching rows goes back to the first
 * page, and to a null cursor.
 */
export const remotePagination = /* @__PURE__ */ defineFeature({
  name: "pagination",
  state: stateSeam,
  api,
  request: (s: PaginationState): PaginationRequest =>
    hasCursor(s) ? { pageIndex: s.pageIndex, pageSize: s.pageSize, cursor: s.cursor } : { pageIndex: s.pageIndex, pageSize: s.pageSize },
});

/** What a pager shows, from `computePaginationMeta`. */
export interface PaginationMeta {
  /** The page, from 0. `setPage` takes this index, not `pageNumber`. */
  readonly pageIndex: number;
  /**
   * The page to display, from 1, as in "Page 1 of 3". 0 when nothing matches,
   * and never more than `pageCount`. Commands such as `setPage` take the
   * 0-based `pageIndex` instead.
   */
  readonly pageNumber: number;
  readonly pageSize: number;
  /** 0 when nothing matches. */
  readonly pageCount: number;
  readonly totalCount: number;
  readonly canPrev: boolean;
  readonly canNext: boolean;
  readonly sizes: readonly number[];
  readonly cursor: string | null | undefined;
}

/**
 * The page shown for `pageIndex` when there are `pageCount` pages: the last
 * page when `pageIndex` is past it, and the first when there are none.
 */
export function clampPageIndex(pageIndex: number, pageCount: number): number {
  return Math.min(pageIndex, Math.max(0, pageCount - 1));
}

/**
 * Works out what a pager shows from the pagination state and how many rows
 * match in all. `pageCount` is `totalCount / pageSize` rounded up, and 0 when
 * `totalCount` is 0 or less. `canNext` is true while a later page exists, so
 * it is false when nothing matches. `sizes` defaults to `[10, 25, 50, 100]`.
 *
 * With `clamp`, as for client `pagination()`, `pageIndex` is the page the
 * rows show: the last page when the state is past it, and 0 when nothing
 * matches. Without it, as for `remotePagination()`, `pageIndex` is the
 * state's, since the server sent the rows for that page and the count may
 * not have arrived yet. `canPrev` is true past the first page, even when
 * nothing matches, so a pager left on a page that emptied can go back.
 *
 * `pageNumber` is for display: `pageIndex + 1`, limited to `pageCount` with or
 * without `clamp`, so it is 0 when there are no pages.
 */
export function computePaginationMeta(
  state: PaginationState,
  totalCount: number,
  sizes: readonly number[] = defaultSizes,
  clamp = false,
): PaginationMeta {
  const pageCount = totalCount <= 0 ? 0 : Math.ceil(totalCount / state.pageSize);
  const pageIndex = clamp ? clampPageIndex(state.pageIndex, pageCount) : state.pageIndex;
  return {
    pageIndex,
    pageNumber: Math.min(pageIndex + 1, pageCount),
    pageSize: state.pageSize,
    pageCount,
    totalCount,
    canPrev: pageIndex > 0,
    canNext: pageIndex + 1 < pageCount,
    sizes,
    cursor: state.cursor,
  };
}

/**
 * The page a pager's next (`step` 1) or previous (`step` -1) button goes to
 * from `pageIndex`, or `pageIndex` itself when there is no such page. With
 * `clamp`, it steps from the page shown, as `computePaginationMeta` works it
 * out, so previous from a page past the end goes to the page before the last.
 */
export function stepPage(pageIndex: number, pageCount: number, step: 1 | -1, clamp = false): number {
  const from = clamp ? clampPageIndex(pageIndex, pageCount) : pageIndex;
  const to = from + step;
  return to < 0 || (step === 1 && to >= pageCount) ? pageIndex : to;
}
