// tsconfig.inexact.json checks this file without `exactOptionalPropertyTypes`,
// where an optional `never` reads as `undefined`.
import { expectTypeOf, it } from "vitest";
import { defineTable, type StateOf } from "./define-table.js";
import {
  defineFeature,
  hasFeature,
  type AnyFeature,
  type FeatureApiMap,
  type FeatureApiOf,
  type FeatureKeyedOf,
  type FeatureRequestOf,
  type FeatureStateMap,
  type FeatureStateOf,
} from "./feature.js";
import { selection } from "./features/selection.js";
import { remoteSorting, sorting, type SortDir } from "./features/sorting.js";
import { columnLayout, visibility } from "./features/visibility.js";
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

it("types keyed state by what keyedRead returns, and leaves it unknown without one", () => {
  const plain: Readonly<Record<string, number>> = {};
  const widths = defineFeature({
    name: "widths",
    state: { initial: plain, keyed: "column", keyedRead: (state, key) => state[key] },
  });
  const rowed = defineFeature.forRow<{ readonly id: string }>()({
    name: "rowed",
    state: { initial: (options: { readonly on: boolean }) => options.on, keyed: "row", keyedRead: (state, key) => ({ on: state, key }) },
  });
  const listed = defineFeature<"listed", void, readonly string[]>({
    name: "listed",
    state: { initial: [], keyed: "row", keyedRead: (state, key) => state.includes(key) },
  });
  expectTypeOf<FeatureKeyedOf<ReturnType<typeof widths>>>().toEqualTypeOf<number | undefined>();
  expectTypeOf<FeatureKeyedOf<ReturnType<typeof rowed>>>().toEqualTypeOf<{ on: boolean; key: string }>();
  expectTypeOf<FeatureKeyedOf<ReturnType<typeof listed>>>().toBeUnknown();
  expectTypeOf<FeatureKeyedOf<Bare>>().toBeUnknown();
  expectTypeOf<FeatureKeyedOf<Full>>().toBeUnknown();
  expectTypeOf(widths()).toExtend<AnyFeature>();
});

it("types the built-in features' keyed state", () => {
  expectTypeOf<FeatureKeyedOf<ReturnType<typeof sorting>>>().toEqualTypeOf<SortDir>();
  expectTypeOf<FeatureKeyedOf<ReturnType<typeof remoteSorting>>>().toEqualTypeOf<SortDir>();
  expectTypeOf<FeatureKeyedOf<ReturnType<typeof selection>>>().toEqualTypeOf<boolean>();
  expectTypeOf<FeatureKeyedOf<ReturnType<typeof visibility>>>().toEqualTypeOf<boolean>();
  expectTypeOf<FeatureKeyedOf<ReturnType<typeof columnLayout>>>().toEqualTypeOf<string>();
});

it("types getKeyedState by a factory, and leaves it unknown by name", () => {
  expectTypeOf(store.getKeyedState(sorting, "name")).toEqualTypeOf<SortDir>();
  expectTypeOf(store.getServerKeyedState(selection, "a")).toEqualTypeOf<boolean>();
  expectTypeOf(store.getKeyedState("sorting", "name")).toBeUnknown();
  expectTypeOf(store.getServerKeyedState("selection", "a")).toBeUnknown();
});
