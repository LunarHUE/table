import type { AnyTableDef, FeaturesOf, RequestOf, StateOf } from "./define-table.js";
import type { FeatureStateOf, InitialState } from "./feature.js";
import type { ExpansionState } from "./features/expansion.js";
import type { OptionalFilterKeys } from "./features/filtering.js";
import type { PaginationState } from "./features/pagination.js";
import type { SelectionState } from "./features/selection.js";
import type { SortEntry } from "./features/sorting.js";
import type { ColumnLayoutState, VisibilityState } from "./features/visibility.js";
import { stableStringify } from "./store.js";

// Unopinionated state resolution and adapter factories. Core knows nothing
// about URL query formats, routers or validation libraries: an app writes
// one shared adapter for its own conventions (Next.js + Zod, native nuqs,
// TanStack Router, etc.), and core handles defaults, feature normalization,
// request derivation and TypeScript inference.

/** Replaces branded `ColumnId` / `SortableColumnId` leaves with plain `string` so shared adapters need no casts. */
export type LooseColumnIds<T> = T extends string
  ? "~columnId" extends keyof T
    ? string
    : T
  : T extends (...args: never) => unknown
    ? T
    : T extends readonly (infer U)[]
      ? readonly LooseColumnIds<U>[]
      : T extends object
        ? { readonly [K in keyof T]: LooseColumnIds<T[K]> }
        : T;

/**
 * Input shape accepted for one feature's state before normalization:
 * unbranded column ids, and partial plain objects (such as `{ pageIndex: 1 }`
 * without `pageSize`, which inherits the table's default). A field given as
 * `undefined` counts as left out.
 */
export type LooseFeatureInput<T> = T extends readonly unknown[]
  ? LooseColumnIds<T>
  : T extends { readonly mode: string }
    ? LooseColumnIds<T>
    : T extends object
      ? { readonly [K in keyof T]?: LooseColumnIds<T[K]> | undefined }
      : T;

/**
 * `LooseFeatureInput` for the feature named `TName`. An `undefined` filter is
 * removed instead of going back to its default, so only optional filters take it.
 */
type LooseInputFor<TName, T> = TName extends "filtering"
  ? T extends readonly unknown[] | { readonly mode: string }
    ? LooseFeatureInput<T>
    : T extends object
      ? { readonly [K in keyof T]?: K extends OptionalFilterKeys<T> ? LooseColumnIds<T[K]> | undefined : LooseColumnIds<T[K]> }
      : T
  : LooseFeatureInput<T>;

/** Partial feature state accepted by `resolveTableState` for a table definition. `undefined` keeps the table's default. */
export type PartialTableState<TDef extends AnyTableDef> = {
  readonly [F in FeaturesOf<TDef>[number] as [FeatureStateOf<F>] extends [never] ? never : F["name"]]?:
    | LooseInputFor<F["name"], FeatureStateOf<F>>
    | undefined;
};

/** Built-in feature state shapes (with unbranded column ids) used to auto-type shared adapters. */
export interface KnownFeatureStates {
  readonly sorting: readonly LooseColumnIds<SortEntry>[];
  readonly pagination: PaginationState;
  readonly filtering: Readonly<Record<string, unknown>>;
  readonly selection: SelectionState;
  readonly expansion: ExpansionState;
  readonly visibility: LooseColumnIds<VisibilityState>;
  readonly columnLayout: LooseColumnIds<ColumnLayoutState>;
}

/** Empty custom feature map default for `defineStateAdapter`. */
// oxlint-disable-next-line typescript/no-generated-empty-object-type
export type NoCustomFeatures = Readonly<Record<never, never>>;

type StateForName<TName extends string, TCustom extends Readonly<Record<string, unknown>>> = TName extends keyof TCustom
  ? TCustom[TName]
  : TName extends keyof KnownFeatureStates
    ? KnownFeatureStates[TName]
    : unknown;

/** The state map a shared adapter's `serialize` receives, typed from its `features` list. */
export type AdapterFeatureState<
  TFeatures extends readonly string[],
  TCustom extends Readonly<Record<string, unknown>> = NoCustomFeatures,
> = {
  readonly [K in TFeatures[number]]?: StateForName<K, TCustom>;
};

/** The partial feature state a shared adapter's `parse` returns. */
export type AdapterParseResult<
  TFeatures extends readonly string[],
  TCustom extends Readonly<Record<string, unknown>> = NoCustomFeatures,
> = {
  readonly [K in TFeatures[number]]?: LooseInputFor<K, StateForName<K, TCustom>> | undefined;
};

/** Extra argument tuple for `adapter.parse`, `adapter.serialize` and `adapter.resolve`, optional when `TExtra` allows `undefined` or is unused. */
export type AdapterExtraArgs<TExtra> = [TExtra] extends [void]
  ? []
  : [unknown] extends [TExtra]
    ? [extra?: TExtra]
    : undefined extends TExtra
      ? [extra?: TExtra]
      : [extra: TExtra];

/** What `resolveTableState` and `adapter.resolve` return. */
export interface ResolvedTableState<TDef extends AnyTableDef> {
  /** Every stateful feature's normalized state, with table defaults for anything omitted. */
  readonly state: StateOf<TDef>;
  /** What `store.getRequest()` returns for this state, in a store with no `omitColumns`. */
  readonly request: RequestOf<TDef>;
  /** What `store.getRequestKey()` returns for this state, in a store with no `omitColumns`. */
  readonly requestKey: string;
}

/** Configuration for `defineStateAdapter`. */
export interface StateAdapterConfig<
  TFeatures extends readonly string[],
  TInput,
  TOutput,
  TExtra = undefined,
  TCustom extends Readonly<Record<string, unknown>> = NoCustomFeatures,
> {
  /** The feature names this adapter reads and writes, such as `["sorting", "pagination", "filtering"] as const`. */
  readonly features: TFeatures;
  /**
   * Reads external input (such as raw `searchParams`) into partial feature state. Leave a filter out to keep the
   * table's default, or return it as `undefined` to remove it.
   */
  parse(this: void, input: TInput, extra: TExtra): AdapterParseResult<TFeatures, TCustom>;
  /**
   * Turns normalized feature state back into the app's target format (such as `URLSearchParams` or a router search
   * object). `extra` is the same context `parse` takes, so a conversion made there can be undone here.
   */
  serialize(
    this: void,
    state: AdapterFeatureState<TFeatures, TCustom>,
    defaults: AdapterFeatureState<TFeatures, TCustom>,
    extra: TExtra,
  ): TOutput;
}

/** A reusable state adapter returned by `defineStateAdapter`. */
export interface StateAdapter<
  TFeatures extends readonly string[] = readonly string[],
  TInput = unknown,
  TOutput = unknown,
  TExtra = undefined,
  TCustom extends Readonly<Record<string, unknown>> = NoCustomFeatures,
> {
  readonly features: TFeatures;
  parse(this: void, input: TInput, ...extra: AdapterExtraArgs<TExtra>): AdapterParseResult<TFeatures, TCustom>;
  serialize(
    this: void,
    state: AdapterFeatureState<TFeatures, TCustom>,
    defaults: AdapterFeatureState<TFeatures, TCustom>,
    ...extra: AdapterExtraArgs<TExtra>
  ): TOutput;
  /** Parses `input` and normalizes it against `def`, returning `{ state, request, requestKey }`. */
  resolve<TDef extends AnyTableDef>(
    this: void,
    def: TDef,
    input: TInput,
    ...extra: AdapterExtraArgs<TExtra>
  ): ResolvedTableState<TDef>;
}

type Values = Readonly<Record<string, unknown>>;

const isPlainObject = (value: unknown): value is Values => {
  if (typeof value !== "object" || value === null) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  // Parsers such as `querystring.parse` return null-prototype objects, and those need the defaults too.
  return proto === null || proto === Object.prototype;
};

/**
 * Merges a partial plain-object override onto its default, leaving arrays and discriminated unions intact.
 * An `undefined` value keeps the default, or drops the key when `undefinedRemoves` is set.
 */
const mergeFeature = (base: unknown, override: unknown, undefinedRemoves: boolean): unknown => {
  if (override === undefined) return base;
  if (!isPlainObject(base) || !isPlainObject(override)) return override;
  if ("mode" in base && "mode" in override && base.mode !== override.mode) return override;
  const merged: Record<string, unknown> = { ...base };
  for (const key of Object.keys(override)) {
    // JSON.parse can produce an own "__proto__" key, and assigning it would replace the merged object's prototype.
    if (key === "__proto__") continue;
    const val = override[key];
    if (val === undefined && undefinedRemoves) Reflect.deleteProperty(merged, key);
    else if (val !== undefined || !(key in base)) merged[key] = val;
  }
  return merged;
};

/**
 * Resolves partial external state against `def`: applies `def.initialState`
 * and feature defaults, merges partial plain-object feature values, runs
 * every feature's `normalize`, and computes the matching `request` and
 * `requestKey`. A filter given as `undefined` is removed, and one left out
 * keeps its default. `null` or malformed state never throws: a malformed
 * field, or a whole malformed slice, counts as empty, and malformed filters
 * go back to the table's starting ones. Development warns with the slice and
 * the field. It doesn't know a store's `omitColumns`, so its request
 * keeps sorts by those columns. Pure and RSC-safe — creates no store.
 */
export function resolveTableState<TDef extends AnyTableDef>(
  def: TDef,
  partial?: PartialTableState<TDef>,
): ResolvedTableState<TDef> {
  const ordered = def.resolvedFeatures.ordered;
  // The definition's initialState and partial input are indexed by feature name.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const given = def.initialState as Values;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const overrides = partial as Values | undefined;

  const state: Record<string, unknown> = {};
  for (const feature of ordered) {
    const seam = feature.def.state;
    if (!seam) continue;
    let base = given[feature.name];
    if (base === undefined) {
      // A state that is itself a function must come from the function form, so a function is always the maker.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      base = typeof seam.initial === "function" ? (seam.initial as InitialState<unknown, unknown>)(feature.options) : seam.initial;
    }
    const fix = seam.normalize;
    const normalizedBase = fix ? fix(base, def.columns, feature.options, given[feature.name]) : base;
    const override = overrides?.[feature.name];
    if (override === undefined) {
      state[feature.name] = normalizedBase;
    } else {
      // `filtering.unset` promises to remove a filter, so an owner that reads one back as `undefined` must not get the
      // default again. Other states, such as pagination, have required fields that need their default.
      const merged = mergeFeature(normalizedBase, override, feature.name === "filtering");
      state[feature.name] = fix ? fix(merged, def.columns, feature.options, given[feature.name]) : merged;
    }
  }

  const request: Record<string, unknown> = {};
  for (const feature of ordered) {
    const make = feature.def.request;
    if (!make) continue;
    request[feature.name] = make(state[feature.name], feature.options, def.columns);
  }
  const frozenRequest = Object.freeze(request);
  const requestKey = stableStringify(frozenRequest);

  return Object.freeze({
    // Every stateful feature has been populated and normalized for `def`.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    state: Object.freeze(state) as StateOf<TDef>,
    // Every request feature has been computed for `def`.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    request: frozenRequest as RequestOf<TDef>,
    requestKey,
  });
}

const createStateAdapter = <
  const TFeatures extends readonly string[],
  TInput,
  TOutput,
  TExtra = undefined,
  TCustom extends Readonly<Record<string, unknown>> = NoCustomFeatures,
>(
  config: StateAdapterConfig<TFeatures, TInput, TOutput, TExtra, TCustom>,
): StateAdapter<TFeatures, TInput, TOutput, TExtra, TCustom> => {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const features = Object.freeze([...config.features]) as unknown as TFeatures;
  const parse = (input: TInput, ...extra: AdapterExtraArgs<TExtra>) =>
    // `extra[0]` is `TExtra` when supplied and `undefined` otherwise.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    config.parse(input, extra[0] as TExtra);

  const serialize = (
    state: AdapterFeatureState<TFeatures, TCustom>,
    defaults: AdapterFeatureState<TFeatures, TCustom>,
    ...extra: AdapterExtraArgs<TExtra>
  ) =>
    // `extra[0]` is `TExtra` when supplied and `undefined` otherwise.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    config.serialize(state, defaults, extra[0] as TExtra);

  const resolve = <TDef extends AnyTableDef>(
    def: TDef,
    input: TInput,
    ...extra: AdapterExtraArgs<TExtra>
  ): ResolvedTableState<TDef> => {
    const parsed = parse(input, ...extra);
    // Keep only features the adapter declared so stray keys from `parse` can't override unrelated features.
    const filtered: Record<string, unknown> = {};
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const raw = parsed as Values;
    for (const name of features) {
      if (raw[name] !== undefined) filtered[name] = raw[name];
    }
    // `filtered` holds partial values for the adapter's declared features; `resolveTableState` ignores any `def` lacks.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    return resolveTableState(def, filtered as PartialTableState<TDef>);
  };

  return Object.freeze({
    features,
    parse,
    serialize,
    resolve,
  });
};

/** What `defineStateAdapter<TCustom>()` returns: takes the config and infers every type but `TCustom` from it. */
export type DefineStateAdapterWith<TCustom extends Readonly<Record<string, unknown>>> = <
  const TFeatures extends readonly string[],
  TInput,
  TOutput,
  TExtra = undefined,
>(
  config: StateAdapterConfig<TFeatures, TInput, TOutput, TExtra, TCustom>,
) => StateAdapter<TFeatures, TInput, TOutput, TExtra, TCustom>;

/**
 * Defines a reusable, framework-free state adapter for your app's own URL or
 * persistence conventions. Core types `state` and `defaults` from `features`
 * and leaves parsing and serialization to your app. `parse` and `serialize`
 * both take `extra` last, for context such as a currency or a unit that the
 * conversion depends on.
 *
 * Built-in features are typed for you, except that `filtering` is a
 * `Record<string, unknown>`. To type your filters, or a custom feature's
 * state, name only those slices and call twice:
 *
 * ```ts
 * const usersUrl = defineStateAdapter<{ readonly filtering: UsersFilters }>()({
 *   features: ["sorting", "filtering"],
 *   parse: (raw: URLSearchParams) => ({ filtering: { q: raw.get("q") ?? "" } }),
 *   serialize: (state) => `?q=${state.filtering?.q ?? ""}`,
 * });
 * ```
 *
 * The types describe what `parse` must return. Nothing validates the values
 * at runtime.
 */
export function defineStateAdapter<
  TCustom extends Readonly<Record<string, unknown>> = NoCustomFeatures,
>(): DefineStateAdapterWith<TCustom>;
/**
 * Defines a state adapter in one call, with every type inferred from `config`.
 * To type custom slices in this form, spell out all five type parameters:
 * `defineStateAdapter<TFeatures, TInput, TOutput, TExtra, TCustom>(config)`,
 * where `TExtra` is `undefined` if `parse` takes no second argument.
 * `defineStateAdapter<TCustom>()(config)` needs only the last one.
 */
export function defineStateAdapter<
  const TFeatures extends readonly string[],
  TInput,
  TOutput,
  TExtra = undefined,
  TCustom extends Readonly<Record<string, unknown>> = NoCustomFeatures,
>(
  config: StateAdapterConfig<TFeatures, TInput, TOutput, TExtra, TCustom>,
): StateAdapter<TFeatures, TInput, TOutput, TExtra, TCustom>;
export function defineStateAdapter<
  const TFeatures extends readonly string[],
  TInput,
  TOutput,
  TExtra,
  TCustom extends Readonly<Record<string, unknown>>,
>(
  config?: StateAdapterConfig<TFeatures, TInput, TOutput, TExtra, TCustom>,
): DefineStateAdapterWith<TCustom> | StateAdapter<TFeatures, TInput, TOutput, TExtra, TCustom> {
  return config === undefined ? createStateAdapter : createStateAdapter(config);
}
