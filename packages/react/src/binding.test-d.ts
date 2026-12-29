import { defineStateAdapter, defineTable, remoteFiltering, remotePagination, remoteSorting, type TransactionOptions } from "@lunarhue/table-core";
import { expectTypeOf, it } from "vitest";
import { useTableBinding, type TableBindingResult } from "./binding.js";
import { useTable } from "./hooks.js";

interface User {
  readonly id: string;
  readonly name: string;
}

const usersTable = defineTable<User>()({
  getRowId: (u) => u.id,
  columns: (col) => [col.key("name", { sortable: true })],
  features: [remoteSorting(), remoteFiltering({ initial: { q: "" } }), remotePagination({ sizes: [20] })],
});

it("types useTableBinding result and infers onWrite output from adapter.serialize", () => {
  const adapter = defineStateAdapter({
    features: ["sorting", "pagination", "filtering"] as const,
    parse(_raw: Record<string, string | undefined>, filters?: { parse(x: unknown): Record<string, unknown> }) {
      return filters ? { filtering: filters.parse({}) } : {};
    },
    serialize: () => new URLSearchParams(),
  });

  const result = useTableBinding(usersTable, adapter, {
    input: {},
    onWrite(output, options) {
      expectTypeOf(output).toEqualTypeOf<URLSearchParams>();
      expectTypeOf(options).toEqualTypeOf<TransactionOptions | undefined>();
    },
  });

  expectTypeOf(result).toEqualTypeOf<TableBindingResult<typeof usersTable>>();
  expectTypeOf(result.isPending).toEqualTypeOf<boolean>();
  const table = useTable(usersTable, { bind: result.bind });
  expectTypeOf(table.transaction(() => "done", { replace: true })).toEqualTypeOf<string>();
});

it("enforces required extra option when adapter.parse requires a second parameter", () => {
  const strict = defineStateAdapter({
    features: ["sorting"] as const,
    parse(_raw: string, prefix: string) {
      return { sorting: [{ id: prefix, desc: false }] };
    },
    serialize: () => "ok",
  });

  const res = useTableBinding(usersTable, strict, {
    input: "",
    extra: "u_",
    onWrite(out) {
      expectTypeOf(out).toEqualTypeOf<string>();
    },
  });
  expectTypeOf(res).toEqualTypeOf<TableBindingResult<typeof usersTable>>();

  // @ts-expect-error: `extra` is required by `strict`
  useTableBinding(usersTable, strict, { input: "", onWrite: () => {} });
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

  const result = useTableBinding(usersTable, adapter, {
    input: "",
    extra: "u_",
    onWrite(output) {
      expectTypeOf(output).toEqualTypeOf<number>();
    },
  });
  expectTypeOf(result).toEqualTypeOf<TableBindingResult<typeof usersTable>>();
  // @ts-expect-error: `extra` has the type the adapter declares
  useTableBinding(usersTable, adapter, { input: "", extra: 1, onWrite: () => {} });
});
