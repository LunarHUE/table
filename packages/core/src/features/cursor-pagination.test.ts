import { describe, expect, it, vi } from "vitest";
import { bindGroup } from "../bindings.js";
import { defineTable } from "../define-table.js";
import { defineFeature } from "../feature.js";
import { createTableStore } from "../store.js";
import { computeCursorMeta, cursorHistoryKey, stepCursor, type PageCursors } from "./cursor-pagination.js";
import { remoteFiltering } from "./filtering.js";
import { remotePagination, type PaginationState } from "./pagination.js";
import { remoteSorting } from "./sorting.js";
import { visibility } from "./visibility.js";

interface User {
  readonly id: string;
  readonly name: string;
}

const makeDef = (pagination?: PaginationState) =>
  defineTable<User>()({
    getRowId: (user) => user.id,
    columns: (col) => [col.key("name", { sortable: true })],
    features: [
      remoteSorting(),
      remoteFiltering({ initial: { q: "" } }),
      remotePagination({ mode: "cursor", sizes: [10, 25] }),
      visibility(),
    ],
    ...(pagination ? { initialState: { pagination } } : {}),
  });

type Store = ReturnType<typeof makeStore>;
const makeStore = (pagination?: PaginationState) => createTableStore(makeDef(pagination));

const meta = (store: Store, cursors: PageCursors | undefined) => {
  const state = store.getFeatureState("pagination");
  const read = (name: string): unknown => Reflect.get(store.getState(), name);
  return computeCursorMeta(store, store.pagination.sizes, state, cursorHistoryKey(store.def, state.pageSize, read), store.getRequestKey(), cursors);
};
const next = (store: Store, cursors?: PageCursors) => stepCursor(store, store.pagination, cursors, 1);
const prev = (store: Store, cursors?: PageCursors) => stepCursor(store, store.pagination, cursors, -1);
const at = (store: Store) => {
  const { pageIndex, cursor } = store.getFeatureState("pagination");
  return [pageIndex, cursor ?? null];
};

/** A store on page 2 of a next-only API, reached from page 0. */
const onPageTwo = () => {
  const store = makeStore();
  next(store, { next: "c1" });
  next(store, { next: "c2" });
  expect(at(store)).toEqual([2, "c2"]);
  return store;
};

describe("a next-only API", () => {
  it("goes back through the pages it visited", () => {
    const store = onPageTwo();
    expect(meta(store, { next: "c3" })).toEqual({ pageIndex: 2, pageSize: 10, cursor: "c2", canPrev: true, canNext: true, sizes: [10, 25] });
    prev(store, { next: "c3" });
    expect(at(store)).toEqual([1, "c1"]);
    prev(store, { next: "c2" });
    expect(at(store)).toEqual([0, null]);
    expect(meta(store, { next: "c1" })).toMatchObject({ canPrev: false, canNext: true });
    prev(store, { next: "c1" });
    expect(at(store)).toEqual([0, null]);
  });

  it.each([{ next: null }, { next: "" }, {}, undefined])("has no next page for %j", (cursors) => {
    const store = makeStore();
    expect(meta(store, cursors)).toMatchObject({ canPrev: false, canNext: false });
    next(store, cursors);
    expect(at(store)).toEqual([0, null]);
  });

  it("replaces the later cursors when it goes forward another way", () => {
    const store = onPageTwo();
    prev(store);
    prev(store);
    next(store, { next: "d1" });
    next(store, { next: "d2" });
    prev(store);
    expect(at(store)).toEqual([1, "d1"]);
  });

  it("doesn't follow the same next cursor twice while the page loads", () => {
    const store = makeStore();
    next(store, { next: "c1" });
    expect(meta(store, { next: "c1" }).canNext).toBe(false);
    next(store, { next: "c1" });
    expect(at(store)).toEqual([1, "c1"]);
  });
});

describe("an API with cursors both ways", () => {
  it("uses the server's prev cursor over the visited one", () => {
    const store = onPageTwo();
    prev(store, { prev: "before-c2", next: "c3" });
    expect(at(store)).toEqual([1, "before-c2"]);
    next(store, { prev: "x", next: "c2" });
    prev(store);
    expect(at(store)).toEqual([1, "before-c2"]);
  });

  it("sends no cursor for the first page, whatever the server's prev is", () => {
    const store = makeStore();
    next(store, { prev: null, next: "c1" });
    prev(store, { prev: "before-c1", next: "c2" });
    expect(store.getRequest().pagination).toEqual({ pageIndex: 0, pageSize: 10 });
    expect(meta(store, { prev: "stray", next: "c1" }).canPrev).toBe(false);
  });

  it("goes back from a deep link", () => {
    const store = makeStore({ pageIndex: 3, pageSize: 10, cursor: "c3" });
    expect(meta(store, { prev: "c2", next: null })).toMatchObject({ canPrev: true, canNext: false });
    prev(store, { prev: "c2" });
    expect(at(store)).toEqual([2, "c2"]);
  });

  it("goes back from a link that has a cursor and no page index", () => {
    const store = makeStore({ pageIndex: 0, pageSize: 10, cursor: "c3" });
    expect(meta(store, { next: "c4" }).canPrev).toBe(false);
    prev(store, { prev: "c2" });
    expect(at(store)).toEqual([0, "c2"]);
  });
});

describe("a deep link to a next-only API", () => {
  it("can't go back past the page it opened on", () => {
    const store = makeStore({ pageIndex: 3, pageSize: 10, cursor: "c3" });
    expect(meta(store, { next: "c4" })).toMatchObject({ canPrev: false, canNext: true });
    next(store, { next: "c4" });
    expect(meta(store, undefined).canPrev).toBe(true);
    prev(store);
    expect(at(store)).toEqual([3, "c3"]);
    expect(meta(store, undefined).canPrev).toBe(false);
  });

  it("can go back from page 1, since the first page needs no cursor", () => {
    const store = makeStore({ pageIndex: 1, pageSize: 10, cursor: "c1" });
    expect(meta(store, undefined).canPrev).toBe(true);
    prev(store);
    expect(at(store)).toEqual([0, null]);
  });
});

describe("the visited pages", () => {
  const changes: readonly (readonly [string, (store: Store) => void])[] = [
    ["a filter", (store) => store.filtering.set("q", "a")],
    ["a sort", (store) => store.sorting.toggle("name")],
    ["the page size", (store) => store.pagination.setPageSize(25)],
  ];

  it.each(changes)("are forgotten when %s changes", (_name, change) => {
    const store = onPageTwo();
    change(store);
    expect(at(store)).toEqual([0, null]);
    // An owner such as the URL may put the old page back beside the new filter.
    store.pagination.setPosition({ pageIndex: 2, cursor: "c2" });
    expect(meta(store, undefined).canPrev).toBe(false);
    prev(store);
    expect(at(store)).toEqual([2, "c2"]);
  });

  it("stay when a write leaves the matching rows alone", () => {
    const store = onPageTwo();
    store.visibility.toggle("name");
    expect(meta(store, undefined).canPrev).toBe(true);
  });

  it("don't apply to a cursor the pager never visited", () => {
    const store = onPageTwo();
    store.pagination.setCursor("elsewhere");
    expect(meta(store, undefined).canPrev).toBe(false);
  });

  it("include a custom feature that changes the matching rows", () => {
    const scope = defineFeature({ name: "scope", state: { initial: "mine", rowsEffect: "matching" } });
    const def = defineTable<User>()({ getRowId: (user) => user.id, columns: (col) => [col.key("name")], features: [scope(), remotePagination()] });
    expect(cursorHistoryKey(def, 10, () => "mine")).not.toBe(cursorHistoryKey(def, 10, () => "all"));
  });
});

describe("requestKey", () => {
  it("turns off cursors fetched for another request", () => {
    const store = makeStore();
    const requestKey = store.getRequestKey();
    const loaded = { next: "c1", requestKey };
    expect(meta(store, loaded).canNext).toBe(true);
    store.filtering.set("q", "a");
    expect(meta(store, loaded).canNext).toBe(false);
    next(store, loaded);
    expect(at(store)).toEqual([0, null]);
  });

  it("still goes back through visited pages while the next one loads", () => {
    const store = makeStore();
    const first = { next: "c1", requestKey: store.getRequestKey() };
    next(store, first);
    const second = { next: "c2", requestKey: store.getRequestKey() };
    next(store, second);
    expect(meta(store, second)).toMatchObject({ canPrev: true, canNext: false });
    prev(store, second);
    expect(at(store)).toEqual([1, "c1"]);
  });
});

describe("writes", () => {
  it("change the page and cursor in one request", () => {
    const store = makeStore();
    const listener = vi.fn<() => void>();
    store.subscribeRequest(listener);
    next(store, { next: "c1" });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getRequest().pagination).toEqual({ pageIndex: 1, pageSize: 10, cursor: "c1" });
  });

  it("step from a controlled owner's queued state", () => {
    let queued: { readonly pagination: PaginationState } = { pagination: { pageIndex: 0, pageSize: 10 } };
    const store = createTableStore(makeDef(), {
      // The table keeps showing `state`, as React and Solid do until they flush.
      bind: bindGroup(["pagination"], { state: queued, onStateChange: (updater: (prev: typeof queued) => typeof queued) => void (queued = updater(queued)) }),
    });
    next(store, { next: "c1" });
    next(store, { next: "c1" });
    expect(queued.pagination).toEqual({ pageIndex: 1, pageSize: 10, cursor: "c1" });
  });
});
