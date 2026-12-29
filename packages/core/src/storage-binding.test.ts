import { afterEach, describe, expect, it, vi } from "vitest";
import { defineTable } from "./define-table.js";
import { columnLayout, type ColumnLayoutState } from "./features/visibility.js";
import { createStorageBinding, type StorageLike } from "./storage-binding.js";
import { createTableStore } from "./store.js";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const memory = (saved: Readonly<Record<string, string>> = {}) => {
  const items = new Map(Object.entries(saved));
  const setItem = vi.fn<StorageLike["setItem"]>((key, value) => void items.set(key, value));
  return { items, getItem: (key: string) => items.get(key) ?? null, setItem };
};

const parseList = (saved: unknown): readonly string[] => {
  if (!Array.isArray(saved)) throw new TypeError("not a list");
  return saved.map(String);
};

const fallback: readonly string[] = ["fallback"];
const bindList = (storage?: StorageLike) => createStorageBinding("k", { fallback, parse: parseList, storage });

/** Stands in for the window's `storage` events. */
const stubEvents = () => {
  const handlers = new Set<(event: { readonly key: string | null }) => void>();
  vi.stubGlobal("addEventListener", (_: string, handler: () => void) => handlers.add(handler));
  vi.stubGlobal("removeEventListener", (_: string, handler: () => void) => handlers.delete(handler));
  return { handlers, fire: (key: string | null) => handlers.forEach((handler) => handler({ key })) };
};

type Id = "name" | "email";
interface Layout extends ColumnLayoutState {
  readonly hidden: readonly Id[];
  readonly order: readonly Id[];
  readonly pinned: { readonly start: readonly Id[]; readonly end: readonly Id[] };
}
const empty: Layout = { hidden: [], order: [], pinned: { start: [], end: [] }, sizes: {} };
// The table drops ids it doesn't know, so the guard only checks that the JSON is an object.
const isLayout = (saved: unknown): saved is Layout => typeof saved === "object" && saved !== null;

describe.each(["development", "production"])("createStorageBinding in %s", (env) => {
  it("reads the saved value once and keeps the object until the text changes", () => {
    vi.stubEnv("NODE_ENV", env);
    const storage = memory({ k: '["a"]' });
    const parse = vi.fn<typeof parseList>(parseList);
    const binding = createStorageBinding("k", { fallback, parse, storage });
    const first = binding.get();
    expect(first).toEqual(["a"]);
    expect(binding.get()).toBe(first);
    expect(parse).toHaveBeenCalledTimes(1);
    storage.items.set("k", '["b"]');
    expect(binding.get()).toEqual(["b"]);
  });

  it.each([
    ["nothing", undefined],
    ["invalid JSON", "{oops"],
    ["JSON that parse turns down", '{"a":1}'],
  ])("falls back for %s", (_, text) => {
    vi.stubEnv("NODE_ENV", env);
    expect(bindList(memory(text === undefined ? {} : { k: text })).get()).toBe(fallback);
  });
});

describe("createStorageBinding", () => {
  it("doesn't call parse when nothing is saved", () => {
    const parse = vi.fn<typeof parseList>(parseList);
    createStorageBinding("k", { fallback, parse, storage: memory() }).get();
    expect(parse).not.toHaveBeenCalled();
  });

  it("saves JSON, returns the new value at once and tells its listeners", () => {
    const storage = memory();
    const binding = bindList(storage);
    const next = ["x"];
    const seen: unknown[] = [];
    const off = binding.subscribe(() => seen.push(binding.get()));
    binding.set(next);
    expect(storage.items.get("k")).toBe('["x"]');
    expect(seen).toEqual([next]);
    expect(binding.get()).toBe(next);
    off();
    binding.set(["y"]);
    expect(seen).toHaveLength(1);
  });

  it("keeps a listener added twice until both are removed", () => {
    const binding = bindList(memory());
    const listener = vi.fn<() => void>();
    const offs = [binding.subscribe(listener), binding.subscribe(listener)];
    offs[0]?.();
    offs[0]?.();
    binding.set(["x"]);
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it("gives the fallback as the server snapshot without reading storage", () => {
    const getItem = vi.fn<StorageLike["getItem"]>(() => '["client"]');
    const binding = bindList({ getItem, setItem: () => {} });
    expect(binding.getServerSnapshot?.()).toBe(fallback);
    expect(getItem).not.toHaveBeenCalled();
  });

  it("uses localStorage by default, looked up on each use", () => {
    vi.stubGlobal("localStorage", undefined);
    const binding = bindList();
    expect(binding.get()).toBe(fallback);
    const storage = memory({ k: '["saved"]' });
    vi.stubGlobal("localStorage", storage);
    expect(binding.get()).toEqual(["saved"]);
    binding.set(["next"]);
    expect(storage.items.get("k")).toBe('["next"]');
  });

  it("keeps state in memory when the storage is full, until another tab saves", () => {
    const storage = memory({ k: '["old"]' });
    storage.setItem.mockImplementation(() => {
      throw new Error("QuotaExceededError");
    });
    const binding = bindList(storage);
    binding.set(["new"]);
    expect(binding.get()).toEqual(["new"]);
    storage.items.set("k", '["other tab"]');
    expect(binding.get()).toEqual(["other tab"]);
  });

  it("keeps state in memory when reading localStorage throws", () => {
    const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      get: () => {
        throw new Error("SecurityError");
      },
    });
    try {
      const binding = bindList();
      expect(binding.get()).toBe(fallback);
      binding.set(["new"]);
      expect(binding.get()).toEqual(["new"]);
    } finally {
      if (original) Object.defineProperty(globalThis, "localStorage", original);
      else Reflect.deleteProperty(globalThis, "localStorage");
    }
  });

  it("hears other tabs change or clear its key, while it has listeners", () => {
    const { handlers, fire } = stubEvents();
    const binding = bindList(memory());
    const listener = vi.fn<() => void>();
    expect(handlers.size).toBe(0);
    const off = binding.subscribe(listener);
    const offOther = binding.subscribe(() => {});
    expect(handlers.size).toBe(1);
    fire("other");
    expect(listener).not.toHaveBeenCalled();
    fire("k");
    fire(null);
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    expect(handlers.size).toBe(1);
    offOther();
    expect(handlers.size).toBe(0);
  });

  it("loads, saves and follows a table's column layout", () => {
    const { fire } = stubEvents();
    const storage = memory({ k: JSON.stringify({ ...empty, hidden: ["email", "gone"] }) });
    const binding = createStorageBinding("k", {
      fallback: empty,
      parse: (saved) => {
        if (!isLayout(saved)) throw new TypeError("not a layout");
        return saved;
      },
      storage,
    });
    const table = createTableStore(
      defineTable<{ readonly id: string; readonly name: string; readonly email: string }>()({
        getRowId: (row) => row.id,
        columns: (col) => [col.key("name"), col.key("email")],
        features: [columnLayout()],
      }),
      { bind: { columnLayout: binding } },
    );
    const listener = vi.fn<() => void>();
    const off = table.subscribeColumns(listener);
    expect(table.getState().columnLayout.hidden).toEqual(["email"]);
    expect(table.getServerState().columnLayout.hidden).toEqual([]);

    const next: Layout = { ...empty, order: ["email", "name"], sizes: { name: 90 } };
    table.columnLayout.replace(next);
    expect(storage.setItem).toHaveBeenCalledTimes(1);
    expect(JSON.parse(storage.items.get("k") ?? "")).toEqual(next);
    expect(listener).toHaveBeenCalledTimes(1);

    storage.items.set("k", JSON.stringify({ ...empty, hidden: ["name"] }));
    fire("k");
    expect(listener).toHaveBeenCalledTimes(2);
    expect(table.getColumns().visibleColumns.map((column) => column.id)).toEqual(["email"]);
    off();
  });
});
