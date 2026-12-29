import { describe, expect, it, vi } from "vitest";
import {
  createStateCoordinator,
  type ControlledGroupBinding,
  type ControlledBinding,
  type ExternalGroupBinding,
  type ExternalBinding,
  type OwnerChange,
  type StatePatch,
} from "./bindings.js";
import { createCells } from "./cells.js";
import { problem } from "./problem.js";

interface Sort {
  readonly id: string;
  readonly desc: boolean;
}

interface Pagination {
  readonly pageIndex: number;
  readonly pageSize: number;
}

interface State {
  sorting: readonly Sort[];
  filter: string;
  pagination: Pagination;
  visibility: Readonly<Record<string, boolean>>;
  selection: readonly string[];
}

const initial: State = {
  sorting: [],
  filter: "",
  pagination: { pageIndex: 0, pageSize: 10 },
  visibility: {},
  selection: [],
};

/** A store with get, set and subscribe, counting what the table does to it. */
function externalStore<T>(start: T) {
  let value = start;
  const listeners = new Set<() => void>();
  const binding = {
    get: vi.fn<() => T>(() => value),
    set: vi.fn<(next: T) => void>((next) => {
      value = next;
      for (const listener of listeners) listener();
    }),
    subscribe: vi.fn<(listener: () => void) => () => void>((listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }),
  } satisfies ExternalBinding<T>;
  return {
    binding,
    listeners,
    /** Changes the value from outside the table. */
    write(next: T) {
      value = next;
      for (const listener of listeners) listener();
    },
  };
}

/** A React-like owner: updaters queue during a handler and apply on commit. */
function controlledOwner<T>(start: T) {
  let state = start;
  const queue: ((prev: T) => T)[] = [];
  const onStateChange = vi.fn<(updater: (prev: T) => T) => void>((updater) => {
    queue.push(updater);
  });
  return {
    onStateChange,
    binding: (): ControlledBinding<T> => ({ kind: "controlled", state, onStateChange }),
    commit: () => {
      for (const updater of queue.splice(0)) state = updater(state);
      return state;
    },
    get state() {
      return state;
    },
  };
}

/** `controlledOwner` for a group of slices. */
function controlledGroupOwner<T extends object>(start: T) {
  const owner = controlledOwner(start);
  return {
    onStateChange: owner.onStateChange,
    commit: owner.commit,
    group: (): ControlledGroupBinding<T> => ({
      kind: "controlled-group",
      state: owner.state,
      onStateChange: owner.onStateChange,
    }),
  };
}

describe("internal slices", () => {
  it("starts from `initial` and applies values and updaters", () => {
    const table = createStateCoordinator({ initial });
    expect(table.getSnapshot("filter")).toBe("");
    table.applyPatch({ filter: "abc" });
    table.applyPatch({ selection: (prev) => [...prev, "r1"] });
    expect(table.getSnapshot("filter")).toBe("abc");
    expect(table.getSnapshot("selection")).toEqual(["r1"]);
  });

  it("wakes each slice's listeners once per patch, after the whole patch", () => {
    const table = createStateCoordinator({ initial });
    const seen: string[] = [];
    table.subscribe("filter", () => seen.push(`filter:${table.getSnapshot("pagination").pageIndex}`));
    const sorting = vi.fn<() => void>();
    table.subscribe("sorting", sorting);
    table.applyPatch({ filter: "a", pagination: (prev) => ({ ...prev, pageIndex: 3 }) });
    expect(seen).toEqual(["filter:3"]);
    expect(sorting).not.toHaveBeenCalled();
  });

  it("keeps the snapshot when an updater returns the same value", () => {
    const table = createStateCoordinator({ initial });
    const listener = vi.fn<() => void>();
    table.subscribe("pagination", listener);
    table.applyPatch({ pagination: (prev) => prev });
    expect(table.getSnapshot("pagination")).toBe(initial.pagination);
    expect(listener).not.toHaveBeenCalled();
  });

  it("returns `initial` as the server snapshot", () => {
    const table = createStateCoordinator({ initial });
    table.applyPatch({ filter: "changed" });
    expect(table.getServerSnapshot("filter")).toBe("");
  });

  it("shares batches with cells passed in", () => {
    const cells = createCells();
    const [, , , batch] = cells;
    const table = createStateCoordinator({ initial, cells });
    const listener = vi.fn<() => void>();
    table.subscribe("filter", listener);
    batch(() => {
      table.applyPatch({ filter: "a" });
      table.applyPatch({ filter: "b" });
      expect(listener).not.toHaveBeenCalled();
    });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("external slices", () => {
  it("does nothing to the store when created", () => {
    const store = externalStore<string>("outside");
    createStateCoordinator({ initial, bindings: { filter: store.binding } });
    expect(store.binding.get).not.toHaveBeenCalled();
    expect(store.binding.subscribe).not.toHaveBeenCalled();
  });

  it("reads the store, and writes to it on a patch", () => {
    const store = externalStore<string>("outside");
    const table = createStateCoordinator({ initial, bindings: { filter: store.binding } });
    expect(table.getSnapshot("filter")).toBe("outside");
    table.applyPatch({ filter: (prev) => `${prev}!` });
    expect(store.binding.set).toHaveBeenCalledWith("outside!");
    expect(table.getSnapshot("filter")).toBe("outside!");
  });

  it("skips `set` when the value doesn't change", () => {
    const store = externalStore<string>("same");
    const table = createStateCoordinator({ initial, bindings: { filter: store.binding } });
    table.applyPatch({ filter: "same" });
    expect(store.binding.set).not.toHaveBeenCalled();
  });

  it("subscribes with the first listener and unsubscribes with the last", () => {
    const store = externalStore<string>("a");
    const table = createStateCoordinator({ initial, bindings: { filter: store.binding } });
    const first = vi.fn<() => void>();
    const offFirst = table.subscribe("filter", first);
    const offOther = table.subscribe("selection", () => {});
    expect(store.binding.subscribe).toHaveBeenCalledTimes(1);
    expect(store.listeners.size).toBe(1);

    store.write("b");
    expect(first).toHaveBeenCalledTimes(1);
    expect(table.getSnapshot("filter")).toBe("b");

    offFirst();
    offFirst();
    expect(store.listeners.size).toBe(1);
    offOther();
    expect(store.listeners.size).toBe(0);

    // Unsubscribed, a read still sees the store's current value.
    store.write("c");
    expect(table.getSnapshot("filter")).toBe("c");

    const again = vi.fn<() => void>();
    table.subscribe("filter", again);
    expect(store.binding.subscribe).toHaveBeenCalledTimes(2);
    store.write("d");
    expect(again).toHaveBeenCalledTimes(1);
    expect(table.getSnapshot("filter")).toBe("d");
  });

  it("catches up with changes made while nobody listened", () => {
    const store = externalStore<string>("a");
    const table = createStateCoordinator({ initial, bindings: { filter: store.binding } });
    expect(table.getSnapshot("filter")).toBe("a");
    store.write("b");
    const listener = vi.fn<() => void>();
    table.subscribe("filter", listener);
    expect(table.getSnapshot("filter")).toBe("b");
    expect(listener).not.toHaveBeenCalled();
  });

  it("uses getServerSnapshot, then get, for the server snapshot", () => {
    const store = externalStore<string>("client");
    const table = createStateCoordinator({
      initial,
      bindings: {
        filter: { ...store.binding, getServerSnapshot: () => "server" },
        selection: externalStore<readonly string[]>(["r1"]).binding,
      },
    });
    expect(table.getServerSnapshot("filter")).toBe("server");
    expect(table.getServerSnapshot("selection")).toEqual(["r1"]);
  });
});

describe("controlled slices", () => {
  it("lands two commands from one handler", () => {
    const owner = controlledOwner<readonly string[]>([]);
    const table = createStateCoordinator({ initial, bindings: { selection: owner.binding() } });

    table.applyPatch({ selection: (prev) => [...prev, "r1"] });
    table.applyPatch({ selection: (prev) => [...prev, "r2"] });
    // The table doesn't change a controlled slice by itself.
    expect(table.getSnapshot("selection")).toEqual([]);

    expect(owner.commit()).toEqual(["r1", "r2"]);
    table.updateControlled({ selection: owner.binding() });
    expect(table.getSnapshot("selection")).toEqual(["r1", "r2"]);
  });

  it("turns a plain value into an updater", () => {
    const owner = controlledOwner("x");
    const table = createStateCoordinator({ initial, bindings: { filter: owner.binding() } });
    table.applyPatch({ filter: "y" });
    const [updater] = owner.onStateChange.mock.calls[0] ?? [];
    expect(updater?.("ignored")).toBe("y");
  });

  it("wakes no listeners in updateControlled until flush", () => {
    const owner = controlledOwner("a");
    const table = createStateCoordinator({ initial, bindings: { filter: owner.binding() } });
    const listener = vi.fn<() => void>();
    table.subscribe("filter", listener);
    const before = owner.binding();

    table.applyPatch({ filter: "b" });
    owner.commit();
    table.updateControlled({ filter: owner.binding() });
    expect(listener).not.toHaveBeenCalled();
    expect(table.getSnapshot("filter")).toBe("b");
    expect(before.state).toBe("a");

    table.flush();
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("uses the controlled state as the server snapshot", () => {
    const owner = controlledOwner("server");
    const table = createStateCoordinator({ initial, bindings: { filter: owner.binding() } });
    expect(table.getServerSnapshot("filter")).toBe("server");
  });

  it("refuses a slice that changes owner", () => {
    const owner = controlledOwner("a");
    const table = createStateCoordinator({ initial, bindings: { filter: owner.binding() } });
    expect(() => table.updateControlled({})).toThrow(/bind:owner|Slice "filter"/);
    expect(() => table.updateControlled({ filter: owner.binding(), selection: controlledOwner<readonly string[]>([]).binding() })).toThrow(
      /selection/,
    );
    expect(() => table.updateControlled({ filter: externalStore("a").binding })).toThrow(/filter/);
  });

  it("refuses to bind a table slice to an external owner", () => {
    const store = externalStore("a");
    const table = createStateCoordinator({ initial });
    expect(() => table.updateControlled({ filter: store.binding })).toThrow(problem("bind:owner", "filter"));
    expect(store.binding.subscribe).not.toHaveBeenCalled();
  });

  it("refuses to unbind an external owner, alone or in a group", () => {
    const store = externalStore("a");
    const single = createStateCoordinator({ initial, bindings: { filter: store.binding } });
    expect(() => single.updateControlled({})).toThrow(problem("bind:owner", "filter"));

    const group = { kind: "group" as const, ...externalStore(initial).binding };
    const table = createStateCoordinator({ initial, bindings: { filter: group, pagination: group } });
    expect(() => table.updateControlled({ filter: group })).toThrow(problem("bind:owner", "pagination"));
  });

  it("takes a new binding object for a slice that stays external", () => {
    const store = externalStore("a");
    const table = createStateCoordinator({ initial, bindings: { filter: store.binding } });
    expect(() => table.updateControlled({ filter: { kind: "external", ...store.binding } })).not.toThrow();
    table.applyPatch({ filter: "b" });
    expect(store.binding.set).toHaveBeenCalledWith("b");
  });

  it("changes no controlled slice when it refuses another", () => {
    const owner = controlledOwner("a");
    const table = createStateCoordinator({
      initial,
      bindings: { filter: owner.binding(), selection: externalStore<readonly string[]>([]).binding },
    });
    table.applyPatch({ filter: "b" });
    owner.commit();
    expect(() => table.updateControlled({ filter: owner.binding() })).toThrow(problem("bind:owner", "selection"));
    expect(table.getSnapshot("filter")).toBe("a");
  });
});

describe("group owners", () => {
  type UrlState = Pick<State, "sorting" | "filter" | "pagination">;

  function urlStore(start: UrlState) {
    let value = start;
    const listeners = new Set<() => void>();
    const binding = {
      kind: "group",
      get: vi.fn<() => UrlState>(() => value),
      getServerSnapshot: () => start,
      set: vi.fn<(next: UrlState) => void>((next) => {
        value = next;
        for (const listener of listeners) listener();
      }),
      subscribe: vi.fn<(listener: () => void) => () => void>((listener) => {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      }),
    } satisfies ExternalGroupBinding<UrlState>;
    return {
      binding,
      listeners,
      write(next: UrlState) {
        value = next;
        for (const listener of listeners) listener();
      },
    };
  }

  const startUrl: UrlState = { sorting: [], filter: "", pagination: { pageIndex: 4, pageSize: 10 } };

  it("sends a filter change and a page reset to the URL in one call", () => {
    const url = urlStore(startUrl);
    const table = createStateCoordinator({
      initial,
      bindings: { sorting: url.binding, filter: url.binding, pagination: url.binding },
    });
    table.applyPatch({ filter: "abc", pagination: (prev) => ({ ...prev, pageIndex: 0 }) });
    expect(url.binding.set).toHaveBeenCalledTimes(1);
    expect(url.binding.set).toHaveBeenCalledWith({
      sorting: startUrl.sorting,
      filter: "abc",
      pagination: { pageIndex: 0, pageSize: 10 },
    });
    expect(table.getSnapshot("pagination").pageIndex).toBe(0);
    expect(table.getSnapshot("sorting")).toBe(startUrl.sorting);
  });

  it("skips `set` when no slice in the group changes", () => {
    const url = urlStore(startUrl);
    const table = createStateCoordinator({ initial, bindings: { filter: url.binding, sorting: url.binding } });
    table.applyPatch({ filter: "", sorting: (prev) => prev });
    expect(url.binding.set).not.toHaveBeenCalled();
  });

  it("subscribes to the group once and wakes only the slices that changed", () => {
    const url = urlStore(startUrl);
    const table = createStateCoordinator({
      initial,
      bindings: { sorting: url.binding, filter: url.binding, pagination: url.binding },
    });
    const filter = vi.fn<() => void>();
    const sorting = vi.fn<() => void>();
    table.subscribe("filter", filter);
    table.subscribe("sorting", sorting);
    expect(url.binding.subscribe).toHaveBeenCalledTimes(1);
    url.write({ ...startUrl, filter: "typed" });
    expect(filter).toHaveBeenCalledTimes(1);
    expect(sorting).not.toHaveBeenCalled();
  });

  it("reads each slice's server snapshot from the group", () => {
    const url = urlStore(startUrl);
    const table = createStateCoordinator({ initial, bindings: { pagination: url.binding } });
    expect(table.getServerSnapshot("pagination")).toBe(startUrl.pagination);
  });

  it("composes controlled group updates in one handler", () => {
    const owner = controlledGroupOwner<Pick<State, "filter" | "pagination">>({
      filter: "",
      pagination: { pageIndex: 2, pageSize: 10 },
    });
    const group = owner.group();
    const table = createStateCoordinator({ initial, bindings: { filter: group, pagination: group } });
    table.applyPatch({ filter: "a", pagination: (prev) => ({ ...prev, pageIndex: 0 }) });
    table.applyPatch({ pagination: (prev) => ({ ...prev, pageSize: 50 }) });
    expect(owner.onStateChange).toHaveBeenCalledTimes(2);
    expect(owner.commit()).toEqual({ filter: "a", pagination: { pageIndex: 0, pageSize: 50 } });

    const next = owner.group();
    table.updateControlled({ filter: next, pagination: next });
    expect(table.getSnapshot("pagination")).toEqual({ pageIndex: 0, pageSize: 50 });
  });

  it("refuses a controlled group split across two objects in a later render", () => {
    const owner = controlledGroupOwner<Pick<State, "filter" | "pagination">>({ filter: "", pagination: initial.pagination });
    const group = owner.group();
    const table = createStateCoordinator({ initial, bindings: { filter: group, pagination: group } });
    expect(() => table.updateControlled({ filter: owner.group(), pagination: owner.group() })).toThrow(/pagination/);
  });
});

describe("mixed owners", () => {
  it("sends one call to each owner and keeps the rest inside", () => {
    let url: Pick<State, "filter" | "pagination"> = { filter: "", pagination: { pageIndex: 3, pageSize: 10 } };
    const urlSet = vi.fn<(next: typeof url) => void>((next) => {
      url = next;
    });
    const urlBinding: ExternalGroupBinding<typeof url> = {
      kind: "group",
      get: () => url,
      set: urlSet,
      subscribe: () => () => {},
    };
    const storage = externalStore<State["visibility"]>({ price: true });
    const table = createStateCoordinator({
      initial,
      bindings: { filter: urlBinding, pagination: urlBinding, visibility: storage.binding },
    });
    const selection = vi.fn<() => void>();
    table.subscribe("selection", selection);

    table.applyPatch({
      filter: "x",
      pagination: (prev) => ({ ...prev, pageIndex: 0 }),
      visibility: (prev) => ({ ...prev, price: false }),
      selection: ["r1"],
    });

    expect(urlSet).toHaveBeenCalledTimes(1);
    expect(storage.binding.set).toHaveBeenCalledTimes(1);
    expect(storage.binding.set).toHaveBeenCalledWith({ price: false });
    expect(selection).toHaveBeenCalledTimes(1);
    expect(table.getSnapshot("selection")).toEqual(["r1"]);
    expect(table.getSnapshot("filter")).toBe("x");
    expect(table.getSnapshot("visibility")).toEqual({ price: false });
  });
});

/** Answers a filter change by clearing the selection and going to the first page, as the store does. */
const clearOnFilter = (changes: readonly OwnerChange<State>[]): StatePatch<State> | undefined =>
  changes.some((change) => change.feature === "filter")
    ? { selection: [], pagination: (prev) => ({ ...prev, pageIndex: 0 }) }
    : undefined;

/** A table whose filter a controlled owner holds, with `render` handing the owner's value back. */
const filterOwner = () => {
  const owner = controlledOwner("");
  const onOwnerChange = vi.fn<typeof clearOnFilter>(clearOnFilter);
  const table = createStateCoordinator({ initial, bindings: { filter: owner.binding() }, onOwnerChange });
  table.subscribe("filter", () => {});
  const render = () => {
    table.updateControlled({ filter: owner.binding() });
    table.flush();
  };
  return { owner, onOwnerChange, table, render };
};

describe("owner changes", () => {
  type Url = Pick<State, "filter" | "pagination">;
  const startUrl: Url = { filter: "", pagination: { pageIndex: 2, pageSize: 10 } };

  it("answers an external owner's own change, less the slices that owner holds", () => {
    const url = externalStore<Url>(startUrl);
    const group: ExternalGroupBinding<Url> = { kind: "group", ...url.binding };
    const onOwnerChange = vi.fn<typeof clearOnFilter>(clearOnFilter);
    const table = createStateCoordinator({
      initial: { ...initial, selection: ["r1"] },
      bindings: { filter: group, pagination: group },
      onOwnerChange,
    });
    const selection = vi.fn<() => void>();
    table.subscribe("selection", selection);

    url.write({ ...startUrl, filter: "x" });
    expect(onOwnerChange).toHaveBeenCalledWith([{ feature: "filter", prev: "", next: "x" }]);
    expect(table.getSnapshot("selection")).toEqual([]);
    expect(selection).toHaveBeenCalledTimes(1);
    // The URL holds the page, so the answer leaves it and writes nothing back.
    expect(table.getSnapshot("pagination").pageIndex).toBe(2);
    expect(url.binding.set).not.toHaveBeenCalled();
  });

  it("doesn't call onOwnerChange for the table's own patches", () => {
    const url = externalStore<Url>(startUrl);
    const group: ExternalGroupBinding<Url> = { kind: "group", ...url.binding };
    const onOwnerChange = vi.fn<typeof clearOnFilter>(clearOnFilter);
    const table = createStateCoordinator({ initial, bindings: { filter: group, pagination: group }, onOwnerChange });
    table.subscribe("filter", () => {});

    table.applyPatch({ filter: "x" });
    expect(url.binding.set).toHaveBeenCalledTimes(1);
    expect(onOwnerChange).not.toHaveBeenCalled();
  });

  it("holds a controlled owner's answer until flush", () => {
    const owner = controlledGroupOwner<Url>(startUrl);
    const first = owner.group();
    const onOwnerChange = vi.fn<typeof clearOnFilter>(clearOnFilter);
    const table = createStateCoordinator({
      initial: { ...initial, selection: ["r1"] },
      bindings: { filter: first, pagination: first },
      onOwnerChange,
    });
    table.subscribe("selection", () => {});

    owner.onStateChange((prev) => ({ ...prev, filter: "x" }));
    owner.commit();
    owner.onStateChange.mockClear();
    const next = owner.group();
    table.updateControlled({ filter: next, pagination: next });
    expect(table.getSnapshot("selection")).toEqual(["r1"]);

    table.flush();
    expect(table.getSnapshot("selection")).toEqual([]);
    expect(owner.onStateChange).not.toHaveBeenCalled();
  });

  describe("a controlled owner's echo of the table's write", () => {
    it("isn't an owner change, also when a render comes before it", () => {
      const { owner, onOwnerChange, table, render } = filterOwner();
      table.applyPatch({ filter: "x" });
      render();
      owner.commit();
      render();
      expect(table.getSnapshot("filter")).toBe("x");
      expect(onOwnerChange).not.toHaveBeenCalled();
    });

    it("isn't an owner change when writes come back one at a time", () => {
      const { owner, onOwnerChange, table, render } = filterOwner();
      table.applyPatch({ filter: "x" });
      table.applyPatch({ filter: "xy" });
      const updaters = owner.onStateChange.mock.calls.map(([updater]) => updater);
      const states = [updaters[0]?.("") ?? "", updaters[1]?.("x") ?? ""];
      for (const state of states) {
        table.updateControlled({ filter: { ...owner.binding(), state } });
        table.flush();
      }
      expect(table.getSnapshot("filter")).toBe("xy");
      expect(onOwnerChange).not.toHaveBeenCalled();
      render();
      expect(onOwnerChange).toHaveBeenCalledWith([{ feature: "filter", prev: "xy", next: "" }]);
    });

    it("is an owner change when the owner alters the written value", () => {
      const { owner, onOwnerChange, table, render } = filterOwner();
      table.applyPatch({ filter: "x" });
      owner.onStateChange((prev) => prev.toUpperCase());
      owner.commit();
      render();
      expect(onOwnerChange).toHaveBeenCalledWith([{ feature: "filter", prev: "", next: "X" }]);
    });

    it("is an owner change when the table's updater kept the app's queued value", () => {
      const { owner, onOwnerChange, table, render } = filterOwner();
      owner.onStateChange(() => "x");
      table.applyPatch({ filter: (prev) => prev });
      owner.commit();
      render();
      expect(onOwnerChange).toHaveBeenCalledWith([{ feature: "filter", prev: "", next: "x" }]);
    });

    it("answers a later owner change to a value the table wrote and undid", () => {
      const { owner, onOwnerChange, table, render } = filterOwner();
      table.applyPatch({ filter: "x" });
      table.applyPatch({ filter: "" });
      owner.commit();
      render();
      expect(onOwnerChange).not.toHaveBeenCalled();

      owner.onStateChange(() => "x");
      owner.commit();
      render();
      expect(onOwnerChange).toHaveBeenCalledTimes(1);
    });

    it("answers the app's change to one slice of a group when the table wrote another", () => {
      const owner = controlledGroupOwner<Url>(startUrl);
      const first = owner.group();
      const onOwnerChange = vi.fn<typeof clearOnFilter>(clearOnFilter);
      const table = createStateCoordinator({ initial, bindings: { filter: first, pagination: first }, onOwnerChange });
      table.subscribe("filter", () => {});

      owner.onStateChange((prev) => ({ ...prev, filter: "x" }));
      table.applyPatch({ pagination: (prev) => ({ ...prev, pageIndex: 1 }) });
      owner.commit();
      const next = owner.group();
      table.updateControlled({ filter: next, pagination: next });
      expect(onOwnerChange).toHaveBeenCalledWith([{ feature: "filter", prev: "", next: "x" }]);
    });
  });
});
