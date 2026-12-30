import { describe, expect, it, vi } from "vitest";
import {
  bindGroup,
  createStateCoordinator,
  createTableStore,
  defineTable,
  remoteFiltering,
  remotePagination,
  remoteSorting,
  selection,
  type PaginationState,
  type StateOf,
  type TransactionOptions,
} from "./index.js";

const def = defineTable<{ readonly id: string; readonly name: string }>()({
  getRowId: (row) => row.id,
  columns: (col) => [col.key("name", { sortable: true })],
  features: [remoteSorting(), remoteFiltering({ initial: { q: "" } }), remotePagination({ mode: "cursor", sizes: [10, 25] }), selection()],
});

type Url = Pick<StateOf<typeof def>, "sorting" | "filtering" | "pagination">;

const page = (pageIndex: number, cursor: string | null = null): PaginationState => ({ pageIndex, pageSize: 10, cursor });
const start: Url = { sorting: [], filtering: { q: "" }, pagination: page(0) };

/** A value outside the table that tells its listeners of each change, with a spy on `set`. */
function external<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  const push = (next: T) => {
    value = next;
    listeners.forEach((listener) => listener());
  };
  const set = vi.fn<(next: T, options?: TransactionOptions) => void>(push);
  const subscribe = (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  };
  return { push, set, binding: { get: () => value, set, subscribe } };
}

const urlTable = () => {
  const url = external<Url>(start);
  const store = createTableStore(def, { bind: bindGroup(["sorting", "filtering", "pagination"], url.binding) });
  return { url, store };
};

// Unwatched, the store reads its owners on demand. Watched, it hears from them.
describe.each([
  ["watched", true],
  ["unwatched", false],
])("transaction on external state, %s", (_name, watched) => {
  const setup = () => {
    const made = urlTable();
    const listener = vi.fn<() => void>();
    if (watched) made.store.subscribeState(listener);
    return { ...made, listener };
  };

  it("sets a cursor and a page in one write, where batch takes two", () => {
    const { url, store, listener } = setup();
    const move = () => {
      store.pagination.setCursor("c2");
      store.pagination.setPage(2);
    };
    store.batch(move);
    expect(url.set.mock.calls).toEqual([
      [{ ...start, pagination: page(0, "c2") }],
      [{ ...start, pagination: page(2, "c2") }],
    ]);
    url.push(start);
    url.set.mockClear();
    listener.mockClear();

    store.transaction(move);
    expect(url.set.mock.calls).toEqual([[{ ...start, pagination: page(2, "c2") }]]);
    expect(listener).toHaveBeenCalledTimes(watched ? 1 : 0);
    expect(store.getState().pagination).toEqual(page(2, "c2"));
  });

  it("writes several slices of a group once, resets included, and passes the options on", () => {
    const { url, store } = setup();
    store.selection.toggle("a");
    const result = store.transaction(
      () => {
        store.filtering.set("q", "ada");
        store.sorting.set("name", "desc");
        store.pagination.setPage(3);
        expect(url.set).not.toHaveBeenCalled();
        // Reads see the writes so far, though the owner hasn't.
        expect(store.getState()).toMatchObject({ filtering: { q: "ada" }, pagination: { pageIndex: 3 } });
        return "done";
      },
      { replace: true },
    );
    expect(result).toBe("done");
    expect(url.set.mock.calls).toEqual([
      [{ sorting: [{ id: "name", desc: true }], filtering: { q: "ada" }, pagination: page(3) }, { replace: true }],
    ]);
  });

  it("keeps a change the owner makes meanwhile", () => {
    const { url, store } = setup();
    store.transaction(() => {
      store.pagination.setPage(2);
      url.push({ ...start, sorting: [{ id: "name", desc: false }] });
      expect(store.getState().pagination.pageIndex).toBe(2);
      store.pagination.setCursor("c2");
    });
    expect(url.set.mock.calls).toEqual([[{ sorting: [{ id: "name", desc: false }], filtering: { q: "" }, pagination: page(2, "c2") }]]);
  });

  it("hands over earlier writes when the callback throws", () => {
    const { url, store } = setup();
    expect(() =>
      store.transaction(() => {
        store.pagination.setCursor("c2");
        store.pagination.setPage(2);
        throw new Error("late");
      }),
    ).toThrow("late");
    expect(url.set).toHaveBeenCalledTimes(1);
    expect(store.getState().pagination).toEqual(page(2, "c2"));
    // The failed transaction is closed, so the next command writes at once.
    store.pagination.setPage(3);
    expect(url.set).toHaveBeenCalledTimes(2);
  });

  it("shows the owner's value again when the owner refuses the write or throws", () => {
    const { url, store } = setup();
    url.set.mockImplementationOnce(() => {});
    store.transaction(() => store.pagination.setPage(2));
    expect(store.getState().pagination.pageIndex).toBe(0);
    url.set.mockImplementationOnce(() => {
      throw new Error("full");
    });
    expect(() => store.transaction(() => store.pagination.setPage(2))).toThrow("full");
    expect(store.getState().pagination.pageIndex).toBe(0);
  });

  it("joins an outer transaction and keeps its options", () => {
    const { url, store } = setup();
    store.transaction(() => {
      store.transaction(() => store.pagination.setCursor("c2"), { replace: true });
      store.batch(() => store.pagination.setPage(2));
      expect(url.set).not.toHaveBeenCalled();
    }, { replace: false });
    expect(url.set.mock.calls).toEqual([[{ ...start, pagination: page(2, "c2") }, { replace: false }]]);
    // The options end with the transaction.
    store.pagination.setPage(3);
    expect(url.set.mock.lastCall).toEqual([{ ...start, pagination: page(3, "c2") }]);
  });
});

describe("transaction with several owners", () => {
  it("writes nothing to an owner whose value ends as it started", () => {
    const filter = external("");
    const url = external({ sort: "name", page: 0 });
    const table = createStateCoordinator({
      initial: { filter: "", sort: "", page: 0 },
      bindings: { filter: filter.binding, ...bindGroup(["sort", "page"], url.binding) },
    });
    const listener = vi.fn<() => void>();
    table.subscribe("filter", listener);
    table.subscribe("page", listener);
    table.transaction(() => {
      table.applyPatch({ filter: "a", page: 2 });
      table.applyPatch({ filter: "", page: 0 });
    });
    expect(filter.set).not.toHaveBeenCalled();
    expect(url.set).not.toHaveBeenCalled();
    expect(listener).not.toHaveBeenCalled();
  });

  it("writes each owner once, and the rest when one throws", () => {
    const filtering = external({ q: "" });
    const pagination = external(page(0));
    const store = createTableStore(def, { bind: { filtering: filtering.binding, pagination: pagination.binding } });
    store.subscribeState(() => {});
    filtering.set.mockImplementationOnce(() => {
      throw new Error("full");
    });
    expect(() =>
      store.transaction(() => {
        store.filtering.set("q", "ada");
        store.pagination.setPage(2);
        store.pagination.setPage(3);
      }),
    ).toThrow("full");
    expect(pagination.set.mock.calls).toEqual([[page(3)]]);
    expect(store.getState()).toMatchObject({ filtering: { q: "" }, pagination: { pageIndex: 3 } });
  });

  it("keeps command order when an owner's set runs another command", () => {
    const filtering = external({ q: "" });
    const pagination = external(page(0));
    const store = createTableStore(def, { bind: { filtering: filtering.binding, pagination: pagination.binding } });
    filtering.set.mockImplementationOnce((next) => {
      filtering.push(next);
      store.transaction(() => store.pagination.setPage(5));
    });
    store.transaction(
      () => {
        store.filtering.set("q", "ada");
        store.pagination.setPage(2);
      },
      { replace: true },
    );
    expect(pagination.set.mock.calls).toEqual([[page(5), { replace: true }]]);
  });

  it("changes state the table owns and wakes its listeners once", () => {
    const store = createTableStore(def);
    const listener = vi.fn<() => void>();
    store.subscribeState(listener);
    store.transaction(() => {
      store.pagination.setCursor("c2");
      store.pagination.setPage(2);
      expect(store.getState().pagination).toEqual(page(2, "c2"));
    });
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe("transaction on controlled state", () => {
  it("gives a group owner one updater for every command, and the options", () => {
    const onStateChange = vi.fn<(updater: (prev: Url) => Url, options?: TransactionOptions) => void>();
    const bind = (state: Url) => bindGroup(["sorting", "filtering", "pagination"], { state, onStateChange });
    const store = createTableStore(def, { bind: bind(start) });
    store.subscribeState(() => {});
    store.selection.toggle("a");
    store.transaction(
      () => {
        store.filtering.set("q", "ada");
        store.pagination.setCursor("c2");
        store.pagination.setPage(2);
      },
      { replace: true },
    );
    expect(onStateChange).toHaveBeenCalledTimes(1);
    const [updater, options] = onStateChange.mock.calls[0] ?? [];
    expect(options).toEqual({ replace: true });
    const next = updater?.(start) ?? start;
    expect(next).toEqual({ sorting: [], filtering: { q: "ada" }, pagination: page(2, "c2") });

    // The table wrote this value, so handing it back resets nothing chosen since.
    store.selection.toggle("b");
    const selected = store.getState().selection;
    store.updateOptions({ bind: bind(next) });
    store.flush();
    expect(store.getState().selection).toEqual(selected);
    expect(store.getState().pagination).toEqual(page(2, "c2"));
  });

  it("gives a single owner one updater, and no second argument without options", () => {
    const onStateChange = vi.fn<(updater: (prev: PaginationState) => PaginationState) => void>();
    const store = createTableStore(def, { bind: { pagination: { kind: "controlled", state: page(0), onStateChange } } });
    store.transaction(() => {
      store.pagination.setCursor("c2");
      store.pagination.setPage((prev) => prev + 2);
    });
    expect(onStateChange.mock.calls).toEqual([[expect.any(Function)]]);
    expect(onStateChange.mock.calls[0]?.[0](page(1))).toEqual(page(3, "c2"));
  });
});
