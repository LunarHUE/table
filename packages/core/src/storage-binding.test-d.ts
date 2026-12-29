import { expectTypeOf, it } from "vitest";
import type { ExternalBinding } from "./bindings.js";
import { defineTable, type StateOf } from "./define-table.js";
import { sorting } from "./features/sorting.js";
import { createStorageBinding, type StorageLike } from "./storage-binding.js";
import { createTableStore } from "./store.js";

const def = defineTable<{ readonly id: string; readonly name: string }>()({
  getRowId: (row) => row.id,
  columns: (col) => [col.key("name", { sortable: true })],
  features: [sorting()],
});
type Sorting = StateOf<typeof def>["sorting"];
declare const parseSorting: (saved: unknown) => Sorting;

it("takes its state type from parse, and fits the feature it is bound to", () => {
  const binding = createStorageBinding("k", { fallback: [], parse: parseSorting });
  expectTypeOf(binding).toEqualTypeOf<ExternalBinding<Sorting>>();
  createTableStore(def, { bind: { sorting: binding } });
  createTableStore(def, { bind: { sorting: createStorageBinding("k", { fallback: [], parse: parseSorting }) } });
});

it("gives parse unknown JSON", () => {
  createStorageBinding("k", {
    fallback: 0,
    parse: (saved) => {
      expectTypeOf(saved).toBeUnknown();
      return Number(saved);
    },
  });
});

it("checks the fallback, the binding's feature and the storage", () => {
  // @ts-expect-error: the fallback isn't what parse returns
  createStorageBinding("k", { fallback: "none", parse: parseSorting });
  // @ts-expect-error: parse is required
  createStorageBinding<Sorting>("k", { fallback: [] });
  // @ts-expect-error: a number isn't sorting state
  createTableStore(def, { bind: { sorting: createStorageBinding("k", { fallback: 0, parse: Number }) } });
  const later = { getItem: async () => null, setItem: async () => {} };
  // @ts-expect-error: reads must be synchronous
  createStorageBinding("k", { fallback: [], parse: parseSorting, storage: later });
  expectTypeOf<undefined>().toExtend<Parameters<typeof createStorageBinding<Sorting>>[1]["storage"]>();
  expectTypeOf<{ getItem(key: string): string | null; setItem(key: string, value: string): void }>().toExtend<StorageLike>();
});
