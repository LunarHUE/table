// tsconfig.inexact.json checks this file without `exactOptionalPropertyTypes`,
// where an optional `never` reads as `undefined`.
import { expectTypeOf, it } from "vitest";
import { defineTable, type StateOf } from "./define-table.js";
import {
  defineFeature,
  hasFeature,
  type FeatureApiMap,
  type FeatureApiOf,
  type FeatureRequestOf,
  type FeatureStateMap,
  type FeatureStateOf,
} from "./feature.js";
import { createTableStore } from "./store.js";

const bare = defineFeature({ name: "bare", rowStage: { phase: "decorate", run: (rows) => rows } });
const noInitial: string | undefined = undefined;
const full = defineFeature({
  name: "full",
  state: { initial: (): string | undefined => noInitial },
  api: (): { readonly ping: () => void } | undefined => undefined,
  request: (state): string | undefined => state,
});

type Bare = ReturnType<typeof bare>;
type Full = ReturnType<typeof full>;

const def = defineTable<{ readonly id: string }>()({
  getRowId: (row) => row.id,
  columns: [],
  features: [bare(), full()],
});
const store = createTableStore(def);

it("gives never for a seam the feature leaves out", () => {
  expectTypeOf<FeatureStateOf<Bare>>().toBeNever();
  expectTypeOf<FeatureApiOf<Bare>>().toBeNever();
  expectTypeOf<FeatureRequestOf<Bare>>().toBeNever();
});

it("keeps undefined in a seam's own type", () => {
  expectTypeOf<FeatureStateOf<Full>>().toEqualTypeOf<string | undefined>();
  expectTypeOf<FeatureApiOf<Full>>().toEqualTypeOf<{ readonly ping: () => void } | undefined>();
  expectTypeOf<FeatureRequestOf<Full>>().toEqualTypeOf<string | undefined>();
});

it("has no key for a feature without the seam", () => {
  expectTypeOf<keyof FeatureApiMap<[Bare, Full]>>().toEqualTypeOf<"full">();
  expectTypeOf<keyof FeatureStateMap<[Bare, Full]>>().toEqualTypeOf<"full">();
  expectTypeOf<keyof StateOf<typeof def>>().toEqualTypeOf<"full">();
});

it("rejects reads of a missing seam on the table", () => {
  expectTypeOf(store.getFeatureState).parameter(0).toEqualTypeOf<"full">();
  // @ts-expect-error bare has no API
  void store.bare;
  // @ts-expect-error bare has no state
  void store.getState().bare;
  // @ts-expect-error bare has no state, so this throws at runtime
  store.getFeatureState("bare");
  if (hasFeature(store, bare)) {
    // @ts-expect-error bare has no API
    void store.bare;
  }
});
