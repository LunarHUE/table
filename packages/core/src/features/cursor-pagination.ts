import type { AnyTableDef } from "../define-table.js";
import { stableStringify } from "../store.js";
import type { PagePosition, PaginationApi, PaginationState } from "./pagination.js";

// The work behind `createCursorPagination` and `useCursorPagination`. The
// state holds only the current page's cursor, so stepping back through an API
// that gives next cursors alone needs the earlier ones. They are kept here,
// outside the state, because no server request or URL should carry them.

/** The cursors a loaded page came with. */
export interface PageCursors {
  /**
   * The cursor of the page before. Leave it out for an API that only gives
   * next cursors: the pager then goes back through the pages it visited.
   */
  readonly prev?: string | null | undefined;
  /** The cursor of the next page. Null, empty or left out on the last page. */
  readonly next?: string | null | undefined;
  /**
   * The table's `getRequestKey()` when this page was requested. While it
   * differs from the current one, the cursors belong to another page and the
   * pager doesn't use them.
   */
  readonly requestKey?: string | undefined;
}

/** What a cursor pager shows. It has no page count, since cursor APIs rarely give one. */
export interface CursorPaginationMeta {
  readonly pageIndex: number;
  readonly pageSize: number;
  /** The current page's cursor, null on the first page. */
  readonly cursor: string | null;
  /** Whether the pager has a cursor for the page before, or that page is the first. */
  readonly canPrev: boolean;
  /** Whether the loaded page came with a next cursor. */
  readonly canNext: boolean;
  readonly sizes: readonly number[];
}

/** The parts of a table store that `stepCursor` reads. */
export interface CursorStore {
  readonly def: AnyTableDef;
  getFeatureState(this: void, name: string): unknown;
  getRequestKey(this: void): string;
}

/** The cursor of each page visited, by page index, for one set of filters, sorting and page size. */
interface History {
  readonly key: string;
  readonly cursors: ReadonlyMap<number, string | null>;
}

// Kept per table, so two pagers on one table share it and a remounted pager still has it.
const histories = new WeakMap<object, History>();

const noCursors: ReadonlyMap<number, string | null> = new Map();

const positionOf = (state: PaginationState): PagePosition => ({ pageIndex: state.pageIndex, cursor: state.cursor ?? null });

/**
 * The history, when it was made under `key` and leads to `at`. Checking it on
 * read, and not clearing it on write, also covers changes the table never
 * made, such as the back button on a table bound to the URL.
 */
const historyAt = (history: History | undefined, key: string, at: PagePosition): ReadonlyMap<number, string | null> =>
  history?.key === key && history.cursors.get(at.pageIndex) === at.cursor ? history.cursors : noCursors;

/** `cursor` when it can lead to another page. Some APIs send an empty string for no page. */
const usable = (cursor: string | null | undefined, at: PagePosition): string | undefined =>
  // Until new rows load, the cursors are the last page's, and the one just followed is now the current page's own.
  typeof cursor === "string" && cursor !== "" && cursor !== at.cursor ? cursor : undefined;

function target(at: PagePosition, cursors: PageCursors | undefined, visited: ReadonlyMap<number, string | null>, step: 1 | -1): PagePosition | undefined {
  const { pageIndex } = at;
  if (step === 1) {
    const next = usable(cursors?.next, at);
    return next === undefined ? undefined : { pageIndex: pageIndex + 1, cursor: next };
  }
  // The first page needs no cursor, so page 1 can always go back.
  if (pageIndex === 1) return { pageIndex: 0, cursor: null };
  // Nothing comes before the first page. A cursor at index 0 is a link that left the index out.
  if (pageIndex === 0 && at.cursor === null) return undefined;
  const prev = usable(cursors?.prev, at) ?? visited.get(pageIndex - 1);
  return prev === undefined ? undefined : { pageIndex: Math.max(0, pageIndex - 1), cursor: prev };
}

const fresh = (cursors: PageCursors | undefined, requestKey: string): PageCursors | undefined =>
  cursors?.requestKey === undefined || cursors.requestKey === requestKey ? cursors : undefined;

/**
 * Names the list of pages the cursors belong to: the page size and the state
 * of each feature that changes which rows match or their order, such as
 * filtering and sorting. A new key means every earlier cursor is void.
 */
export function cursorHistoryKey(def: AnyTableDef, pageSize: number, read: (name: string) => unknown): string {
  return stableStringify([pageSize, ...matchingFeatures(def).map(read)]);
}

/** The names of the features whose state `cursorHistoryKey` reads. */
export function matchingFeatures(def: AnyTableDef): readonly string[] {
  return def.resolvedFeatures.ordered
    .filter((feature) => feature.def.state?.rowsEffect === "matching" || feature.def.state?.rowsEffect === "order")
    .map((feature) => feature.name);
}

/**
 * Works out what a cursor pager shows for `state`. `historyKey` comes from
 * `cursorHistoryKey` and `requestKey` from the table, both for that state.
 */
export function computeCursorMeta(
  store: CursorStore,
  sizes: readonly number[],
  state: PaginationState,
  historyKey: string,
  requestKey: string,
  cursors: PageCursors | undefined,
): CursorPaginationMeta {
  const at = positionOf(state);
  const visited = historyAt(histories.get(store), historyKey, at);
  const loaded = fresh(cursors, requestKey);
  return {
    ...at,
    pageSize: state.pageSize,
    canPrev: target(at, loaded, visited, -1) !== undefined,
    canNext: target(at, loaded, visited, 1) !== undefined,
    sizes,
  };
}

/**
 * Goes to the next (`step` 1) or previous (`step` -1) page, writing the page
 * index and its cursor together. Does nothing when no cursor leads there.
 */
export function stepCursor(store: CursorStore, api: PaginationApi, cursors: PageCursors | undefined, step: 1 | -1): void {
  // The caller's table has pagination, whose state is `PaginationState`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const state = store.getFeatureState("pagination") as PaginationState;
  const key = cursorHistoryKey(store.def, state.pageSize, store.getFeatureState);
  const from = positionOf(state);
  const loaded = fresh(cursors, store.getRequestKey());
  const visited = historyAt(histories.get(store), key, from);
  const to = target(from, loaded, visited, step);
  if (!to) return;
  // Going forward drops the later pages, whose cursors followed from another next cursor.
  const kept = [...visited].filter(([index]) => step === -1 || index < from.pageIndex);
  const recorded: ReadonlyMap<number, string | null> = new Map([...kept, [from.pageIndex, from.cursor], [to.pageIndex, to.cursor]]);
  histories.set(store, { key, cursors: recorded });
  // A controlled owner may hold a write this handler already made, which `state` doesn't show, so step from what it holds.
  api.setPosition((prev) => target(prev, loaded, historyAt({ key, cursors: recorded }, key, prev), step) ?? prev);
}
