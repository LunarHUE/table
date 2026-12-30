import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ControlledBinding, ExternalGroupBinding, ExternalBinding } from "./bindings.js";
import type { RowsEffect } from "./contract.js";
import { defineTable, type StateOf } from "./define-table.js";
import { defineFeature } from "./feature.js";
import { makeDef, seen, selection, sorting, stageRuns, users, widths, type PageState, type User } from "./fixtures/table.js";
import { problem } from "./problem.js";
import { remoteFiltering, remotePagination, visibility } from "./index.js";
import { resolveTableState } from "./state-adapter.js";
import { createTableStore, stableStringify } from "./store.js";

/** A state seam whose writes have the given effect. */
const seam = (rowsEffect: RowsEffect) => ({ initial: 0, rowsEffect });

/** A value in an external store, with spies on the binding. */
function external<T>(value: T, server?: T) {
  let current = value;
  const listeners = new Set<() => void>();
  const binding = {
    get: vi.fn<() => T>(() => current),
    set: vi.fn<(next: T) => void>((next) => {
      current = next;
      listeners.forEach((listener) => listener());
    }),
    subscribe: vi.fn<(listener: () => void) => () => void>((listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }),
    ...(server === undefined ? {} : { getServerSnapshot: () => server }),
  } satisfies ExternalBinding<T>;
  const push = (next: T) => {
    current = next;
    listeners.forEach((listener) => listener());
  };
  return { binding, listeners, push };
}

/** An owner whose value only a browser can read, as with `localStorage`. */
const clientOnly = <T>(server: T): ExternalBinding<T> => ({
  get: () => {
    throw new ReferenceError("localStorage is not defined");
  },
  getServerSnapshot: () => server,
  set: () => {},
  subscribe: () => () => {},
});

const def = makeDef();
type SortEntry = StateOf<typeof def>["sorting"][number];

beforeEach(() => {
  stageRuns.filter = 0;
  stageRuns.sort = 0;
  stageRuns.window = 0;
});

describe("stableStringify", () => {
  it("sorts object keys at every depth", () => {
    expect(stableStringify({ b: 2, a: { d: [1, { z: 1, y: 2 }], c: null } })).toBe('{"a":{"c":null,"d":[1,{"y":2,"z":1}]},"b":2}');
    expect(stableStringify({ a: 1, b: 2 })).toBe(stableStringify({ b: 2, a: 1 }));
  });

  it("writes what JSON writes for undefined", () => {
    expect(stableStringify({ a: undefined, b: [undefined] })).toBe('{"b":[null]}');
    expect(stableStringify(undefined)).toBe("null");
    expect(stableStringify("x")).toBe('"x"');
  });

  it("writes what JSON writes for values with toJSON", () => {
    const at = new Date("2026-01-01T00:00:00.000Z");
    const keyed = { toJSON: (key: string) => ({ z: key, a: at }) };
    const value = { at, bad: new Date(Number.NaN), gone: { toJSON: () => undefined }, list: [at, keyed] };
    expect(stableStringify(at)).toBe(JSON.stringify(at));
    expect(stableStringify(value)).toBe(
      '{"at":"2026-01-01T00:00:00.000Z","bad":null,"list":["2026-01-01T00:00:00.000Z",{"a":"2026-01-01T00:00:00.000Z","z":"1"}]}',
    );
    expect(JSON.parse(stableStringify(value))).toEqual(JSON.parse(JSON.stringify(value)));
    expect(stableStringify(keyed)).toBe('{"a":"2026-01-01T00:00:00.000Z","z":""}');
  });
});

describe("Date filters", () => {
  const jan = new Date("2026-01-01T00:00:00.000Z");
  const feb = new Date("2026-02-01T00:00:00.000Z");
  const dated = defineTable<User>()({
    getRowId: (row) => row.id,
    columns: def.columns,
    features: [remoteFiltering<{ q: string; from: Date }>({ initial: { q: "", from: jan } }), remotePagination({ sizes: [10] })],
  });

  it("updates the request and its key when only a Date changes", () => {
    const store = createTableStore(dated);
    const before = store.getRequestKey();
    expect(before).toContain('"from":"2026-01-01T00:00:00.000Z"');
    expect(resolveTableState(dated).requestKey).toBe(before);
    store.filtering.set("from", feb);
    expect(store.getRequest().filtering.from).toEqual(feb);
    expect(store.getRequestKey()).toContain('"from":"2026-02-01T00:00:00.000Z"');
  });

  it("goes back to the first page when an owner changes a Date, not when it hands over an equal one", () => {
    const filtering = external({ q: "", from: jan });
    const store = createTableStore(dated, { bind: { filtering: filtering.binding } });
    store.subscribeState(() => {});
    store.pagination.setPage(3);
    filtering.push({ q: "", from: new Date(jan) });
    expect(store.getFeatureState("pagination").pageIndex).toBe(3);
    filtering.push({ q: "", from: feb });
    expect(store.getFeatureState("pagination").pageIndex).toBe(0);
  });
});

describe("createTableStore", () => {
  it("is the table: definition, feature names, meta and feature APIs", () => {
    const store = createTableStore(def, { meta: { owner: "admin" } });
    expect(store.def).toBe(def);
    expect([...store.featureNames]).toEqual(["sorting", "filtering", "pagination", "selection", "visibility", "widths", "edits"]);
    expect(store.meta).toEqual({ owner: "admin" });
    store.sorting.sortBy("name", true);
    expect(store.getFeatureState("sorting")).toEqual([{ id: "name", desc: true }]);
  });

  describe("a feature named after a store member", () => {
    const bare = defineTable<User>()({ getRowId: (row) => row.id, columns: (col) => [col.key("name")], features: [] });
    const members = Object.keys(createTableStore(bare));

    it.each(members)("throws for an API named %s", (name) => {
      const feature = defineFeature({ name, api: () => ({ archive: () => "archived" }) });
      const custom = defineTable<User>()({ getRowId: (row) => row.id, columns: (col) => [col.key("name")], features: [feature()] });
      expect(() => createTableStore(custom)).toThrow(problem("feature:reserved", name));
    });

    it("allows the name when the feature has no API to lose", () => {
      const batch = defineFeature({ name: "batch", state: { initial: 1 } });
      const custom = defineTable<User>()({ getRowId: (row) => row.id, columns: (col) => [col.key("name")], features: [batch()] });
      const store = createTableStore(custom);
      expect(store.getFeatureState("batch")).toBe(1);
      expect(store.batch(() => "ran")).toBe("ran");
    });

    it("keeps meta live beside a feature's API", () => {
      const bulk = defineFeature({ name: "bulk", api: () => ({ archive: () => "archived" }) });
      const custom = defineTable<User>()({ getRowId: (row) => row.id, columns: (col) => [col.key("name")], features: [bulk()] });
      const store = createTableStore(custom, { meta: { owner: "admin" } });
      store.updateOptions({ meta: { owner: "guest" } });
      expect(store.meta).toEqual({ owner: "guest" });
      expect(store.bulk.archive()).toBe("archived");
    });
  });

  it("starts each slice from initialState, then the feature's initial", () => {
    const withState = defineTable<User>()({
      getRowId: (row) => row.id,
      columns: def.columns,
      features: def.features,
      initialState: { pagination: { pageIndex: 3, pageSize: 10 } },
    });
    const store = createTableStore(withState);
    expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 3, pageSize: 10 });
    expect(store.getFeatureState("filtering")).toEqual({ query: "" });
    expect(() =>
      // @ts-expect-error: no feature is named "nope"
      store.getFeatureState("nope"),
    ).toThrow(problem("feature:unknown", "nope"));
  });

  describe("initialState option", () => {
    const paged = defineTable<User>()({
      getRowId: (row) => row.id,
      columns: (col) => [col.key("name", { sortable: true }), col.key("email")],
      features: [remoteFiltering({ initial: { q: "" } }), remotePagination(), visibility()],
      initialState: { pagination: { pageIndex: 1, pageSize: 20 } },
    });

    it("wins over the definition's initialState, which wins over the feature's initial", () => {
      const store = createTableStore(paged, { initialState: { pagination: { pageIndex: 3, pageSize: 50 } } });
      expect(store.getFeatureState("pagination")).toEqual({ pageIndex: 3, pageSize: 50 });
      expect(store.getServerFeatureState("pagination")).toEqual({ pageIndex: 3, pageSize: 50 });
      expect(store.getRequest().pagination).toEqual({ pageIndex: 3, pageSize: 50 });
      expect(store.getServerRequestKey()).toBe(store.getRequestKey());

      const other = createTableStore(paged, { initialState: { filtering: { q: "ada" } } });
      expect(other.getFeatureState("filtering")).toEqual({ q: "ada" });
      expect(other.getFeatureState("pagination")).toEqual({ pageIndex: 1, pageSize: 20 });
    });

    it("loses to bind", () => {
      const page = external({ pageIndex: 7, pageSize: 10 });
      const store = createTableStore(paged, {
        bind: { pagination: page.binding },
        initialState: { pagination: { pageIndex: 3, pageSize: 50 }, filtering: { q: "ada" } },
      });
      expect(store.getState()).toMatchObject({ pagination: { pageIndex: 7, pageSize: 10 }, filtering: { q: "ada" } });
      expect(store.getServerFeatureState("pagination")).toEqual({ pageIndex: 7, pageSize: 10 });
      expect(page.binding.set).not.toHaveBeenCalled();
    });

    it("leaves reset() going back to the definition's defaults", () => {
      const store = createTableStore(paged, {
        initialState: { pagination: { pageIndex: 3, pageSize: 50 }, filtering: { q: "ada" }, visibility: { hidden: ["email"] } },
      });
      store.pagination.reset();
      store.visibility.reset();
      expect(store.getState()).toEqual({
        pagination: { pageIndex: 1, pageSize: 20 },
        filtering: { q: "ada" },
        visibility: { hidden: [] },
      });
      store.filtering.reset();
      expect(store.getFeatureState("filtering")).toEqual({ q: "" });
    });

    it("normalizes the state, and leaves the definition and other stores alone", () => {
      const hidden: readonly string[] = ["email", "gone"];
      // Saved state may name columns the table no longer has.
      const saved: object = { visibility: { hidden } };
      const store = createTableStore(paged, { initialState: saved });
      expect(store.getFeatureState("visibility")).toEqual({ hidden: ["email"] });
      expect(store.getColumns().visibleColumns.map((column) => column.id)).toEqual(["name"]);
      expect(createTableStore(paged).getFeatureState("visibility")).toEqual({ hidden: [] });
    });

    it("takes what resolveTableState returns", () => {
      const resolved = resolveTableState(paged, { pagination: { pageIndex: 4 } });
      const store = createTableStore(paged, { initialState: resolved.state });
      expect(store.getState()).toEqual(resolved.state);
      expect(store.getRequestKey()).toBe(resolved.requestKey);
    });

    it("rejects a key that names no feature", () => {
      const saved: object = { pagintion: { pageIndex: 3, pageSize: 50 } };
      expect(() => createTableStore(paged, { initialState: saved })).toThrow(problem("feature:unknown", "pagintion"));
    });
  });

  describe("subscriptions", () => {
    it("subscribes to owners only while something listens", () => {
      const sort = external<readonly SortEntry[]>([]);
      const store = createTableStore(def, { bind: { sorting: sort.binding } });
      expect(sort.binding.subscribe).not.toHaveBeenCalled();

      const listener = vi.fn<() => void>();
      const off = store.subscribeFeature("sorting", listener);
      expect(sort.binding.subscribe).toHaveBeenCalledTimes(1);
      sort.push([{ id: "age", desc: false }]);
      expect(listener).toHaveBeenCalledTimes(1);
      expect(store.getFeatureState("sorting")).toEqual([{ id: "age", desc: false }]);

      off();
      expect(sort.listeners.size).toBe(0);
      sort.push([]);
      expect(listener).toHaveBeenCalledTimes(1);
      // Unsubscribed, a read still sees the owner's value.
      expect(store.getFeatureState("sorting")).toEqual([]);

      const again = vi.fn<() => void>();
      store.subscribeState(again);
      expect(sort.binding.subscribe).toHaveBeenCalledTimes(2);
      sort.push([{ id: "name", desc: true }]);
      expect(again).toHaveBeenCalledTimes(1);
    });

    it("keeps getState the same object until a slice changes, and wakes a state listener once per change", () => {
      const store = createTableStore(def);
      const state = store.getState();
      expect(store.getState()).toBe(state);
      expect(state.filtering).toEqual({ query: "" });
      const listener = vi.fn<() => void>();
      store.subscribeState(listener);
      store.pagination.setPage(1);
      store.selection.toggle("a");
      expect(listener).toHaveBeenCalledTimes(2);
      // A filter write changes three slices in one patch.
      store.filtering.setQuery("a");
      expect(listener).toHaveBeenCalledTimes(3);
      expect(store.getState()).not.toBe(state);
      expect(store.getState().pagination.pageIndex).toBe(0);
    });

    it("wakes only the row, column or cell that changed", () => {
      const store = createTableStore(def);
      const rowA = vi.fn<() => void>();
      const rowB = vi.fn<() => void>();
      store.subscribeRow("selection", "a", rowA);
      store.subscribeKeyed("selection", "b", rowB);
      store.selection.toggle("a");
      expect(rowA).toHaveBeenCalledTimes(1);
      expect(rowB).not.toHaveBeenCalled();
      expect(store.getKeyedState("selection", "a")).toBe(true);
      expect(store.getKeyedState("selection", "b")).toBe(false);

      const name = vi.fn<() => void>();
      const age = vi.fn<() => void>();
      store.subscribeColumn("widths", "name", name);
      store.subscribeColumn("widths", "age", age);
      store.widths.setWidth("age", 120);
      expect([name.mock.calls.length, age.mock.calls.length]).toEqual([0, 1]);

      const cellA = vi.fn<() => void>();
      const cellB = vi.fn<() => void>();
      store.subscribeCell("edits", "a", "name", cellA);
      store.subscribeCell("edits", "b", "name", cellB);
      store.edits.edit("b", "name", "Bea");
      expect([cellA.mock.calls.length, cellB.mock.calls.length]).toEqual([0, 1]);

    });

    it("tells an installed feature without keyed state from one the table lacks", () => {
      const store = createTableStore(def);
      const listener = vi.fn<() => void>();
      const calls = (name: string) => [
        () => store.getKeyedState(name, "a"),
        () => store.getServerKeyedState(name, "a"),
        () => store.subscribeKeyed(name, "a", listener),
        () => store.subscribeRow(name, "a", listener),
        () => store.subscribeColumn(name, "name", listener),
        () => store.subscribeCell(name, "a", "name", listener),
      ];
      for (const call of calls("pagination")) expect(call).toThrow(problem("feature:unkeyed", "pagination"));
      for (const call of calls("nope")) expect(call).toThrow(problem("feature:unknown", "nope"));
    });

    it("reads keyed state by the feature's factory as by its name", () => {
      const store = createTableStore(def);
      store.selection.toggle("a");
      store.widths.setWidth("age", 120);
      expect(store.getKeyedState(selection, "a")).toBe(true);
      expect(store.getKeyedState(selection, "b")).toBe(false);
      expect(store.getKeyedState(widths, "age")).toBe(120);
      expect(store.getServerKeyedState(selection, "a")).toBe(store.getServerKeyedState("selection", "a"));
      expect(() => store.getKeyedState(sorting, "age")).toThrow(problem("feature:unknown", "sorting"));
    });

    it("reads a subscribed key's current state inside a batch", () => {
      const store = createTableStore(def);
      const listener = vi.fn<() => void>();
      store.subscribeRow("selection", "a", listener);
      store.batch(() => {
        store.selection.toggle("a");
        expect(store.getKeyedState("selection", "a")).toBe(true);
        store.selection.toggle("b");
        expect(store.getKeyedState("selection", "a")).toBe(true);
        expect(listener).not.toHaveBeenCalled();
      });
      expect(listener).toHaveBeenCalledTimes(1);
      expect(store.getKeyedState("selection", "a")).toBe(true);
    });

    it("reads a subscribed key's current state in a feature listener added before the key's", () => {
      const store = createTableStore(def);
      const reads: unknown[] = [];
      const listener = vi.fn<() => void>();
      store.subscribeFeature("selection", () => reads.push(store.getKeyedState("selection", "a")));
      store.subscribeRow("selection", "a", listener);
      store.selection.toggle("a");
      expect(reads).toEqual([true]);
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("lets go of a keyed feature's owner when its last key listener leaves", () => {
      const selected = external<Readonly<Record<string, boolean>>>({});
      const store = createTableStore(def, { bind: { selection: selected.binding } });
      const offA = store.subscribeRow("selection", "a", vi.fn<() => void>());
      const offB = store.subscribeRow("selection", "b", vi.fn<() => void>());
      expect(selected.binding.subscribe).toHaveBeenCalledTimes(1);
      offA();
      expect(selected.listeners.size).toBe(1);
      offB();
      expect(selected.listeners.size).toBe(0);
      const listener = vi.fn<() => void>();
      store.subscribeRow("selection", "a", listener);
      selected.push({ a: true });
      expect(listener).toHaveBeenCalledTimes(1);
      expect(store.getKeyedState("selection", "a")).toBe(true);
    });
  });

  describe("rows effect", () => {
    it("resets other features in the same patch, with one call to a group owner", () => {
      let value = { filtering: { query: "" }, pagination: { pageIndex: 0, pageSize: 2 } as PageState };
      const listeners = new Set<() => void>();
      const group = {
        kind: "group",
        get: () => value,
        set: vi.fn<(next: typeof value) => void>((next) => {
          value = next;
          listeners.forEach((listener) => listener());
        }),
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      } satisfies ExternalGroupBinding<typeof value>;
      const store = createTableStore(def, { bind: { filtering: group, pagination: group } });
      store.pagination.setPage(3);
      store.selection.toggle("a");
      group.set.mockClear();
      const state = vi.fn<() => void>();
      store.subscribeState(state);

      store.filtering.setQuery("a");
      expect(group.set).toHaveBeenCalledTimes(1);
      expect(group.set).toHaveBeenCalledWith({ filtering: { query: "a" }, pagination: { pageIndex: 0, pageSize: 2 } });
      expect(store.getFeatureState("selection")).toEqual({});
      expect(state).toHaveBeenCalledTimes(1);
    });

    it("keeps a page and selection set after a filter write when the controlled filter comes back", () => {
      let value = { query: "" };
      const bind = () => ({
        filtering: {
          kind: "controlled" as const,
          state: value,
          onStateChange: (updater: (prev: typeof value) => typeof value) => {
            // A URL owner parses its value back, so the table gets an equal copy.
            value = { ...updater(value) };
          },
        },
      });
      const store = createTableStore(def, { bind: bind() });
      const commit = () => {
        store.updateOptions({ bind: bind() });
        store.flush();
      };
      store.filtering.setQuery("a");
      store.pagination.setPage(1);
      store.selection.toggle("a");
      commit();
      expect(store.getFeatureState("filtering")).toEqual({ query: "a" });
      expect(store.getFeatureState("pagination").pageIndex).toBe(1);
      expect(store.getFeatureState("selection")).toEqual({ a: true });

      value = { query: "b" };
      commit();
      expect(store.getFeatureState("pagination").pageIndex).toBe(0);
      expect(store.getFeatureState("selection")).toEqual({});
    });

    it("leaves other features alone for a view or none effect", () => {
      const store = createTableStore(def);
      store.pagination.setPage(2);
      store.selection.toggle("a");
      store.sorting.sortBy("name");
      store.visibility.hide("email");
      store.filtering.setQuietly("b");
      expect(store.getFeatureState("pagination").pageIndex).toBe(2);
      expect(store.getFeatureState("selection")).toEqual({ a: true });
    });

    it("hands onRowsEffect the effect and the writing feature's name", () => {
      const store = createTableStore(def);
      seen.sources = [];
      store.filtering.setQuery("x");
      store.sorting.sortBy("name");
      store.visibility.hide("email");
      expect(seen.sources).toEqual(["matching:filtering", "view:sorting"]);
    });

    it.each([
      [["a", "b", "c"], "matching:c"],
      [["c", "b", "a"], "matching:c"],
      [["a", "b"], "order:b"],
      [["b", "a"], "order:b"],
      [["a"], "view:a"],
    ] as const)("answers an owner that changes slices %j at once with the strongest effect", (changed, expected) => {
      const effects: string[] = [];
      const a = defineFeature({ name: "a", state: seam("view") });
      const b = defineFeature({ name: "b", state: seam("order") });
      const c = defineFeature({ name: "c", state: seam("matching") });
      const watcher = defineFeature({
        name: "watcher",
        state: {
          initial: 0,
          onRowsEffect: (effect, state, ctx) => {
            effects.push(`${effect}:${ctx.source}`);
            return state;
          },
        },
      });
      let value: Readonly<Record<string, number>> = Object.fromEntries(changed.map((name) => [name, 0]));
      const listeners = new Set<() => void>();
      const group = {
        kind: "group" as const,
        get: () => value,
        set: () => {},
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      };
      const store = createTableStore(
        defineTable<User>()({ getRowId: (row) => row.id, columns: (col) => [col.key("name")], features: [a(), b(), c(), watcher()] }),
        { bind: Object.fromEntries(changed.map((name) => [name, group])) },
      );
      store.subscribeState(() => {});
      value = Object.fromEntries(changed.map((name) => [name, 1]));
      listeners.forEach((listener) => listener());
      expect(new Set(effects)).toEqual(new Set([expected]));
    });

    it("sends a controlled owner a write that looks like a no-op beside its queued updates", () => {
      let value: readonly string[] = [];
      const queue: ((prev: readonly string[]) => readonly string[])[] = [];
      const clearable = defineFeature({
        name: "tags",
        state: { initial: value, rowsEffect: "matching" },
        api: (ctx) => ({
          add: (tag: string) => ctx.setState((prev) => [...prev, tag]),
          clear: () => ctx.setState((prev) => (prev.length === 0 ? prev : [])),
        }),
      });
      const store = createTableStore(
        defineTable<User>()({ getRowId: (row) => row.id, columns: (col) => [col.key("name")], features: [clearable()] }),
        { bind: { tags: { kind: "controlled", state: value, onStateChange: (updater) => queue.push(updater) } } },
      );
      store.tags.add("a");
      store.tags.clear();
      for (const updater of queue) value = updater(value);
      expect(value).toEqual([]);
    });
  });

  describe("request", () => {
    it("holds only features with a request seam, and keeps its object while the key holds", () => {
      const store = createTableStore(def);
      const request = store.getRequest();
      expect(request).toEqual({ sorting: { sort: [] }, filtering: { query: "" } });
      expect(store.getRequestKey()).toBe('{"filtering":{"query":""},"sorting":{"sort":[]}}');
      const listener = vi.fn<() => void>();
      store.subscribeRequest(listener);

      store.visibility.hide("email");
      store.pagination.setPage(1);
      expect(store.getRequest()).toBe(request);
      store.sorting.sortBy("name");
      const sorted = store.getRequest();
      expect(sorted).toEqual({ sorting: { sort: ["name"] }, filtering: { query: "" } });
      // An equal sort in a new array keeps the request.
      store.sorting.sortBy("name");
      expect(store.getRequest()).toBe(sorted);
      expect(listener).toHaveBeenCalledTimes(1);
    });

    it("reads the server snapshot for the server request", () => {
      const sort = external<readonly SortEntry[]>([{ id: "age", desc: true }], []);
      const store = createTableStore(def, { bind: { sorting: sort.binding } });
      expect(store.getRequest().sorting.sort).toEqual(["-age"]);
      expect(store.getServerRequest().sorting.sort).toEqual([]);
      expect(store.getServerRequestKey()).toBe('{"filtering":{"query":""},"sorting":{"sort":[]}}');
      expect(store.getServerState().sorting).toEqual([]);
      expect(store.getServerFeatureState("sorting")).toEqual([]);
    });
  });

  describe("columns", () => {
    it("keeps the columns object until a column stage's state changes", () => {
      const store = createTableStore(def);
      const columns = store.getColumns();
      const listener = vi.fn<() => void>();
      store.subscribeColumns(listener);
      store.sorting.sortBy("name");
      expect(store.getColumns()).toBe(columns);
      store.visibility.hide("email");
      expect(listener).toHaveBeenCalledTimes(1);
      expect(store.getColumns().visibleColumns.map((column) => column.id)).toEqual(["name", "age"]);
      expect(store.getColumns().allColumns.map((column) => column.id)).toEqual(["name", "email", "age"]);
    });

    it("reads the server snapshot for the server columns", () => {
      const hidden = external<readonly string[]>([], ["age"]);
      const store = createTableStore(def, { bind: { visibility: hidden.binding } });
      expect(store.getColumns().visibleColumns).toHaveLength(3);
      expect(store.getServerColumns().visibleColumns.map((column) => column.id)).toEqual(["name", "email"]);
    });
  });

  describe("server getters with the client's state", () => {
    const stale = defineTable<User>()({
      getRowId: (row) => row.id,
      columns: def.columns,
      features: def.features,
      initialState: { visibility: ["email", "gone"] },
    });

    it.each(["client", "server"])("give the client getters' objects when the %s reads first", (first) => {
      // Each read of the bound slice heals the same stale array.
      const bound: readonly string[] = ["email", "gone"];
      for (const options of [{}, { bind: { visibility: external(bound).binding } }]) {
        const store = createTableStore(stale, options);
        const readClient = () => [store.getState(), store.getColumns(), store.getRequest()];
        const readServer = () => [store.getServerState(), store.getServerColumns(), store.getServerRequest()];
        const [a, b] = first === "client" ? [readClient, readServer] : [readServer, readClient];
        const before = a();
        b().forEach((value, i) => expect(value).toBe(before[i]));
        a().forEach((value, i) => expect(value).toBe(before[i]));
      }
    });

    it("give the client's request when equal slices are different objects", () => {
      const sort = external<readonly SortEntry[]>([{ id: "age", desc: true }], [{ id: "age", desc: true }]);
      const store = createTableStore(def, { bind: { sorting: sort.binding } });
      expect(store.getRequest()).toBe(store.getServerRequest());
    });

    it("keep the server's objects after the client's state changes", () => {
      const store = createTableStore(def);
      const columns = store.getServerColumns();
      const request = store.getServerRequest();
      expect(store.getColumns()).toBe(columns);
      expect(store.getRequest()).toBe(request);
      store.visibility.hide("email");
      store.sorting.sortBy("name");
      expect(store.getColumns()).not.toBe(columns);
      expect(store.getRequest()).not.toBe(request);
      expect(store.getServerColumns()).toBe(columns);
      expect(store.getServerRequest()).toBe(request);
    });

    it("don't read the client's side of an owner", () => {
      const sort = external<readonly SortEntry[]>([], []);
      const store = createTableStore(def, { bind: { sorting: sort.binding } });
      store.getServerState();
      store.getServerColumns();
      store.getServerRequest();
      expect(sort.binding.get).not.toHaveBeenCalled();
    });
  });

  describe("normalize", () => {
    it("heals stale initial state", () => {
      const stale = defineTable<User>()({
        getRowId: (row) => row.id,
        columns: def.columns,
        features: def.features,
        initialState: { visibility: ["email", "gone"] },
      });
      const store = createTableStore(stale);
      expect(store.getFeatureState("visibility")).toEqual(["email"]);
    });

    it("heals state from an owner and keeps the healed value while the owner's holds", () => {
      const hidden = external<readonly string[]>(["ghost", "age"]);
      const store = createTableStore(def, { bind: { visibility: hidden.binding } });
      const healed = store.getFeatureState("visibility");
      expect(healed).toEqual(["age"]);
      expect(store.getFeatureState("visibility")).toBe(healed);
      expect(store.getColumns().visibleColumns.map((column) => column.id)).toEqual(["name", "email"]);
      // Writes start from the healed value.
      store.visibility.hide("email");
      expect(hidden.binding.set).toHaveBeenCalledWith(["age", "email"]);
    });

    it("sends normalized values to every kind of owner", () => {
      const single = external<readonly string[]>([]);
      createTableStore(def, { bind: { visibility: single.binding } }).visibility.hide("ghost");
      expect(single.binding.set).toHaveBeenLastCalledWith([]);

      const shared = external({ visibility: ["age"] as readonly string[] });
      const group = { kind: "group" as const, ...shared.binding };
      createTableStore(def, { bind: { visibility: group } }).visibility.hide("ghost");
      expect(shared.binding.set).toHaveBeenLastCalledWith({ visibility: ["age"] });

      const onStateChange = vi.fn<(updater: (prev: readonly string[]) => readonly string[]) => void>();
      createTableStore(def, { bind: { visibility: { kind: "controlled", state: [], onStateChange } } }).visibility.hide("ghost");
      // A queued update the store can't see goes through the same check.
      expect(onStateChange.mock.calls[0]?.[0](["age"])).toEqual(["age"]);

      const onGroupChange = vi.fn<(updater: (prev: { readonly visibility: readonly string[] }) => { readonly visibility: readonly string[] }) => void>();
      const controlledGroup = { kind: "controlled-group" as const, state: { visibility: [] }, onStateChange: onGroupChange };
      createTableStore(def, { bind: { visibility: controlledGroup } }).visibility.hide("ghost");
      expect(onGroupChange.mock.calls[0]?.[0]({ visibility: ["age"] })).toEqual({ visibility: ["age"] });
    });

    it("keeps the healed value's identity when a controlled owner ignores a write", () => {
      const state = ["ghost", "age"];
      const store = createTableStore(def, {
        bind: { visibility: { kind: "controlled", state, onStateChange: (updater) => void updater(state) } },
      });
      const healed = store.getFeatureState("visibility");
      store.visibility.hide("email");
      expect(store.getFeatureState("visibility")).toBe(healed);
    });

    it("normalizes what onRowsEffect returns before an owner gets it", () => {
      const clamped = defineFeature({
        name: "clamped",
        state: {
          initial: 1,
          normalize: (value) => Math.max(0, value),
          onRowsEffect: () => -1,
        },
      });
      const withClamped = defineTable<User>()({
        getRowId: (row) => row.id,
        columns: def.columns,
        features: [sorting(), clamped()],
      });
      const owner = external(1);
      createTableStore(withClamped, { bind: { clamped: owner.binding } }).sorting.sortBy("name");
      expect(owner.binding.set.mock.calls).toEqual([[0]]);
    });
  });

  describe("updateOptions", () => {
    it("keeps the store while omitColumns, meta and controlled slices change, and wakes listeners on flush", () => {
      const onStateChange = vi.fn<(updater: (prev: readonly SortEntry[]) => readonly SortEntry[]) => void>();
      const controlled = (state: readonly SortEntry[]): ControlledBinding<readonly SortEntry[]> => ({
        kind: "controlled",
        state,
        onStateChange,
      });
      const store = createTableStore(def, { bind: { sorting: controlled([]) }, omitColumns: ["email"] });
      expect(store.getColumns().allColumns.map((column) => column.id)).toEqual(["name", "age"]);
      const columns = vi.fn<() => void>();
      const sort = vi.fn<() => void>();
      store.subscribeColumns(columns);
      store.subscribeFeature("sorting", sort);

      store.sorting.sortBy("age");
      expect(onStateChange).toHaveBeenCalledTimes(1);
      const next = onStateChange.mock.calls[0]?.[0]([]) ?? [];
      expect(next).toEqual([{ id: "age", desc: false }]);

      store.updateOptions({ bind: { sorting: controlled(next) }, omitColumns: new Set(["age"]), meta: { page: "users" } });
      expect(sort).not.toHaveBeenCalled();
      expect(columns).not.toHaveBeenCalled();
      expect(store.getFeatureState("sorting")).toBe(next);
      expect(store.meta).toEqual({ page: "users" });
      store.flush();
      expect(sort).toHaveBeenCalledTimes(1);
      expect(columns).toHaveBeenCalledTimes(1);
      expect(store.getColumns().allColumns.map((column) => column.id)).toEqual(["name", "email"]);

      // The same ids in a new set change nothing.
      store.updateOptions({ omitColumns: ["age"] });
      store.flush();
      expect(columns).toHaveBeenCalledTimes(1);
    });

    it("throws when a slice moves between the table and an external owner", () => {
      const sort = external<readonly SortEntry[]>([]);
      const unbound = createTableStore(def);
      expect(() => unbound.updateOptions({ bind: { sorting: sort.binding } })).toThrow(problem("bind:owner", "sorting"));

      const bound = createTableStore(def, { bind: { sorting: sort.binding } });
      expect(() => bound.updateOptions({ bind: {} })).toThrow(problem("bind:owner", "sorting"));
      // Options without `bind` say nothing about owners.
      expect(() => bound.updateOptions({ omitColumns: ["age"] })).not.toThrow();
    });
  });

  describe("computeRows", () => {
    it("runs the row stages over the data and counts matching rows", () => {
      const store = createTableStore(def);
      store.filtering.setQuery("a");
      const view = store.computeRows(users);
      expect(view.rows.map((row) => row.id)).toEqual(["a", "c"]);
      expect(view.matchingCount).toBe(3);
      store.pagination.setPage(1);
      expect(store.computeRows(users).rows.map((row) => row.id)).toEqual(["d"]);
    });

    it("runs no row stage for writes that don't touch the rows", () => {
      const store = createTableStore(def);
      const view = store.computeRows(users);
      expect(stageRuns).toEqual({ filter: 1, sort: 1, window: 1 });
      store.visibility.hide("email");
      store.selection.toggle("a");
      store.widths.setWidth("name", 200);
      expect(store.computeRows(users)).toBe(view);
      expect(stageRuns).toEqual({ filter: 1, sort: 1, window: 1 });
      store.sorting.sortBy("name", true);
      expect(store.computeRows(users).rows.map((row) => row.id)).toEqual(["d", "c"]);
      expect(stageRuns).toEqual({ filter: 1, sort: 2, window: 2 });
    });

    it("leaves omitted columns out of what stages see", () => {
      const store = createTableStore(def, { omitColumns: ["email"] });
      store.computeRows(users);
      expect(seen.columns).toEqual(["name", "age"]);
    });

    it("compares the data's request key with the table's", () => {
      const store = createTableStore(def);
      const key = store.getRequestKey();
      expect(store.computeRows(users, { requestKey: key }).isStale).toBe(false);
      store.filtering.setQuery("z");
      expect(store.computeRows(users, { requestKey: key }).isStale).toBe(true);
    });
  });

  describe("computeServerRows", () => {
    it("reads every slice's server snapshot and never the client's value", () => {
      const store = createTableStore(def, {
        bind: {
          sorting: clientOnly<readonly SortEntry[]>([{ id: "name", desc: true }]),
          filtering: clientOnly({ query: "a" }),
          pagination: clientOnly<PageState>({ pageIndex: 1, pageSize: 2 }),
        },
      });
      const view = store.computeServerRows(users, { requestKey: store.getServerRequestKey() });
      expect(view.rows.map((row) => row.id)).toEqual(["a"]);
      expect(view.matchingCount).toBe(3);
      expect(view.isStale).toBe(false);
      expect(() => store.computeRows(users)).toThrow(ReferenceError);
    });

    it("keeps the server's order apart from the client's", () => {
      const sort = external<readonly SortEntry[]>([{ id: "name", desc: true }], [{ id: "name", desc: false }]);
      const store = createTableStore(def, { bind: { sorting: sort.binding } });
      expect(store.computeServerRows(users).rows.map((row) => row.id)).toEqual(["a", "b"]);
      expect(store.computeRows(users).rows.map((row) => row.id)).toEqual(["d", "c"]);
      expect(store.computeServerRows(users).rows.map((row) => row.id)).toEqual(["a", "b"]);
    });

    it("gives the same view as computeRows when the states match", () => {
      const sort = external<readonly SortEntry[]>([{ id: "name", desc: true }], [{ id: "name", desc: true }]);
      const store = createTableStore(def, { bind: { sorting: sort.binding } });
      expect(store.computeRows(users)).toBe(store.computeServerRows(users));
    });
  });
});
