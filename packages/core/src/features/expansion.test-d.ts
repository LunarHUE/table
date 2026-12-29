import { expectTypeOf, it } from "vitest";
import { defineTable, type RequestOf, type StateOf } from "../define-table.js";
import { defineFeature, featureOf, hasFeature, type FeatureHost } from "../feature.js";
import type { User } from "../fixtures/table.js";
import { defineStateAdapter } from "../state-adapter.js";
import { createTableStore } from "../store.js";
import { expansion, type ExpandableRow, type ExpansionApi, type ExpansionFeature, type ExpansionState } from "./expansion.js";
import { remoteSorting } from "./sorting.js";

const table = defineTable<User>()({
  getRowId: (row) => row.id,
  columns: (col) => [col.key("name")],
  features: [remoteSorting(), expansion({ mode: "single", canExpand: (user: User) => user.age > 30 })],
  initialState: { expansion: { expanded: ["a"] } },
});

it("takes optional options and the row type from canExpand", () => {
  expectTypeOf(expansion.featureName).toEqualTypeOf<"expansion">();
  expectTypeOf(expansion()).toEqualTypeOf<ExpansionFeature>();
  expectTypeOf(expansion({ canExpand: (user: User) => user.age > 30 })).toEqualTypeOf<ExpansionFeature<User>>();
  expectTypeOf(expansion<User>({ canExpand: (user) => user.age > 30 })).toEqualTypeOf<ExpansionFeature<User>>();
  // @ts-expect-error: no such mode
  expansion({ mode: "range" });
  // @ts-expect-error: canExpand answers with a boolean
  expansion({ canExpand: (user: User) => user.name });
});

it("types the state and leaves expansion out of the request", () => {
  expectTypeOf<StateOf<typeof table>["expansion"]>().toEqualTypeOf<ExpansionState>();
  expectTypeOf<keyof RequestOf<typeof table>>().toEqualTypeOf<"sorting">();
  defineTable<User>()({
    getRowId: (row) => row.id,
    columns: [],
    features: [expansion()],
    // @ts-expect-error: row ids are strings
    initialState: { expansion: { expanded: [1] } },
  });
});

const fromHost = (host: FeatureHost) => (hasFeature(host, expansion) ? host.expansion : undefined);

it("gives the API on the table and through hasFeature, featureOf and requires", () => {
  const store = createTableStore(table);
  expectTypeOf(store.expansion).toEqualTypeOf<ExpansionApi>();
  expectTypeOf(fromHost).returns.toEqualTypeOf<ExpansionApi | undefined>();
  expectTypeOf(featureOf(store, expansion)).toEqualTypeOf<ExpansionApi>();
  defineFeature({
    name: "openCount",
    requires: () => [expansion],
    api: (ctx) => {
      expectTypeOf(ctx.getFeatureState("expansion")).toEqualTypeOf<ExpansionState>();
      return {};
    },
  });
});

it("takes a view's rows, or an id and canExpand, in expandAll", () => {
  const store = createTableStore(table);
  expectTypeOf(store.expansion.expandAll).parameter(0).toEqualTypeOf<readonly ExpandableRow[]>();
  store.expansion.expandAll(store.computeRows([]).rows);
  store.expansion.expandAll([{ id: "a", canExpand: true }]);
  // @ts-expect-error: an id alone doesn't say whether the row can expand
  store.expansion.expandAll(["a"]);
});

it("types the slice in a shared state adapter", () => {
  defineStateAdapter({
    features: ["expansion"],
    parse: (input: { readonly open?: string }) => ({ expansion: { expanded: input.open === undefined ? [] : [input.open] } }),
    serialize: (state) => {
      expectTypeOf(state.expansion).toEqualTypeOf<ExpansionState | undefined>();
      return {};
    },
  });
});
