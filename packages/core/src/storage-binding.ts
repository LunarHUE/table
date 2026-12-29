import type { ExternalBinding } from "./bindings.js";

/** The two methods of the web `Storage` interface that `createStorageBinding` calls. */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** What `createStorageBinding` takes besides the storage key. */
export interface StorageBindingOptions<T> {
  /**
   * The state when nothing valid is saved. A server render and hydration
   * always use it, since the server can't read the browser's storage.
   */
  readonly fallback: NoInfer<T>;
  /** Turns the saved value, already through `JSON.parse`, into state. Throw to use `fallback`. */
  parse(this: void, saved: unknown): T;
  /** Where to save. Defaults to `localStorage`. Must be synchronous. */
  readonly storage?: StorageLike | undefined;
}

// Core has no DOM types, so these declare the browser globals it reads. A server or a worker may lack them.
type StorageListener = (event: { readonly key: string | null }) => void;
declare const localStorage: StorageLike | undefined;
declare const addEventListener: ((type: "storage", listener: StorageListener) => void) | undefined;
declare const removeEventListener: ((type: "storage", listener: StorageListener) => void) | undefined;

/**
 * Keeps one feature's state in `localStorage` as JSON, for `bind`:
 *
 * ```ts
 * const sorting = createStorageBinding("users:sorting", { fallback: [], parse: parseSorting });
 * useTable(def, { bind: { sorting } }); // or createTable(def, { bind: { sorting } })
 * ```
 *
 * Make one per key, outside the component, and share it between tables: two
 * bindings on one key in the same tab don't hear each other. Changes made in
 * other tabs reach the table through the browser's `storage` event.
 *
 * Invalid JSON, and a value `parse` throws on, count as nothing saved. When
 * storage is blocked or full, state still changes but isn't saved.
 */
export function createStorageBinding<T>(key: string, options: StorageBindingOptions<T>): ExternalBinding<T> {
  const { fallback, parse, storage } = options;
  const listeners = new Set<() => void>();
  // `get` must return the same object until the saved text changes, or each read would look like a new state.
  let cached: { readonly raw: string | null; readonly value: T } | undefined;

  // Looked up on each use, since a module that makes a binding also loads on the server.
  // Browsers throw from the `localStorage` getter itself when the user blocks storage.
  const area = () => storage ?? (typeof localStorage === "undefined" ? undefined : localStorage);

  const read = (): string | null => {
    try {
      return area()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  };

  const decode = (raw: string | null): T => {
    if (raw === null) return fallback;
    try {
      return parse(JSON.parse(raw));
    } catch {
      return fallback;
    }
  };

  const notify = () => {
    for (const listener of listeners) listener();
  };

  // `key` is null when another tab clears the whole storage.
  const onStorage: StorageListener = (event) => {
    if (event.key === key || event.key === null) notify();
  };

  return {
    get: () => {
      const raw = read();
      if (!cached || cached.raw !== raw) cached = { raw, value: decode(raw) };
      return cached.value;
    },
    getServerSnapshot: () => fallback,
    set: (next) => {
      const text = JSON.stringify(next);
      try {
        area()?.setItem(key, text);
      } catch {
        // Blocked or full. The cache below still holds the new state for this page.
      }
      // Reads back what storage holds, so `next` stands after a failed write too, until the saved text changes.
      cached = { raw: read(), value: next };
      notify();
    },
    subscribe: (listener) => {
      // A new function each time, so subscribing one listener twice takes two unsubscribes.
      const entry = () => listener();
      if (listeners.size === 0 && typeof addEventListener === "function") addEventListener("storage", onStorage);
      listeners.add(entry);
      return () => {
        if (!listeners.delete(entry) || listeners.size > 0) return;
        if (typeof removeEventListener === "function") removeEventListener("storage", onStorage);
      };
    },
  };
}
