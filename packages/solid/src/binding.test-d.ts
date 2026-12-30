import { expectTypeOf, it } from "vitest";
import { createTableBinding, defineStateAdapter, defineTable, sorting, type SolidTableBindingResult, type TransactionOptions } from "./index.js";

const usersTable = defineTable<{ readonly id: string; readonly name: string }>()({
  getRowId: (u) => u.id,
  columns: (col) => [col.key("name", { sortable: true })],
  features: [sorting()],
});

const isKnown = (id: string): boolean => id === "name";
const defaultSort = (): string => "name";

const options = { input: "name", onWrite: () => {} };

it("takes a function with parameters as a plain or accessor extra", () => {
  const adapter = defineStateAdapter({
    features: ["sorting"] as const,
    parse: (raw: string, known: (id: string) => boolean) => (known(raw) ? { sorting: [{ id: raw, desc: false }] } : {}),
    serialize: () => "",
  });

  expectTypeOf(createTableBinding(usersTable, adapter, { ...options, extra: isKnown })).toEqualTypeOf<SolidTableBindingResult<typeof usersTable>>();
  expectTypeOf(createTableBinding(usersTable, adapter, { ...options, extra: () => isKnown })).toEqualTypeOf<SolidTableBindingResult<typeof usersTable>>();
  // @ts-expect-error: `extra` is required by the adapter
  createTableBinding(usersTable, adapter, options);
});

it("requires an accessor around a function callable with no arguments", () => {
  const adapter = defineStateAdapter({
    features: ["sorting"] as const,
    parse: (raw: string, fallback: () => string) => ({ sorting: [{ id: raw || fallback(), desc: false }] }),
    serialize: () => "",
  });

  expectTypeOf(createTableBinding(usersTable, adapter, { ...options, extra: () => defaultSort })).toEqualTypeOf<SolidTableBindingResult<typeof usersTable>>();
  // @ts-expect-error: would be called as an accessor at runtime
  createTableBinding(usersTable, adapter, { ...options, extra: defaultSort });
});

it("types the extra that serialize receives as the adapter's own", () => {
  const adapter = defineStateAdapter({
    features: ["sorting"] as const,
    parse: (_raw: string, _prefix: string) => ({}),
    serialize(_state, _defaults, prefix) {
      expectTypeOf(prefix).toEqualTypeOf<string>();
      return prefix.length;
    },
  });

  const result = createTableBinding(usersTable, adapter, {
    input: "",
    extra: "u_",
    onWrite(output) {
      expectTypeOf(output).toEqualTypeOf<number>();
    },
  });
  expectTypeOf(result).toEqualTypeOf<SolidTableBindingResult<typeof usersTable>>();
  // @ts-expect-error: `extra` has the type the adapter declares
  createTableBinding(usersTable, adapter, { input: "", extra: 1, onWrite: () => {} });
});

it("gives onWrite the transaction's options", () => {
  const adapter = defineStateAdapter({ features: ["sorting"] as const, parse: (_raw: string) => ({}), serialize: () => "" });
  const result = createTableBinding(usersTable, adapter, {
    input: "",
    onWrite(output, writeOptions) {
      expectTypeOf(output).toEqualTypeOf<string>();
      expectTypeOf(writeOptions).toEqualTypeOf<TransactionOptions | undefined>();
    },
  });
  expectTypeOf(result).toEqualTypeOf<SolidTableBindingResult<typeof usersTable>>();
});
