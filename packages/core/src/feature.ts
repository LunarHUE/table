import type { StatePatch, StateUpdater } from "./bindings.js";
import type { KeyedScope } from "./cells.js";
import type { ColumnInfo, ColumnViewInfo, RowLike, RowsEffect, RowStagePhase } from "./contract.js";
import type { FilteringApi, filtering, remoteFiltering } from "./features/filtering.js";
import { problem } from "./problem.js";

// Every feature, built in or not, is made by `defineFeature` and plugs into
// the table through the same five seams. Callable members of the seam
// types are written as methods. Method parameters compare both ways, so a
// feature of any state, options and API fits `AnyFeature`, and the store
// can hold a list of them without `any`.

/**
 * This copy of core. Each feature carries it, so `resolveFeatures` can tell
 * features made by another copy, whose store wouldn't run them correctly.
 */
const brand: object = {};

/** The arguments a feature factory takes for options `O`: none for `void`, an optional one when `O` takes `undefined`. */
export type OptionArgs<O> = [O] extends [void] ? [] : undefined extends O ? [options?: O] : [options: O];

/** Anything that names a feature without making one: a factory, or a hand-written generic factory with `featureName` set. */
export interface FeatureFactoryLike<TName extends string = string> {
  readonly featureName: TName;
}

/** A feature factory of any name, options and feature. */
export interface AnyFeatureFactory extends FeatureFactoryLike {
  (...options: never): AnyFeature;
}

/** What `requires` returns: the factories of the features a feature needs. */
export type Requirements = readonly AnyFeatureFactory[];

/** The features a `requires` list names, as the factories make them. */
export type RequiredFeatures<TRequires extends Requirements> = {
  readonly [K in keyof TRequires]: TRequires[K] extends (...options: never) => infer F ? F : never;
};

/** The states of the features a `requires` list names, by name. */
export type RequiredStateMap<TRequires extends Requirements> = FeatureStateMap<RequiredFeatures<TRequires>>;

/** Options for a state write. */
export interface WriteOptions {
  /** What the write does to the rows. Defaults to the writing feature's `state.rowsEffect`. */
  readonly rowsEffect?: RowsEffect;
}

/** Reads the state of a feature this one `requires`. */
export interface FeatureStateReader<TRequires extends Requirements> {
  getFeatureState<K extends keyof RequiredStateMap<TRequires> & string>(this: void, name: K): RequiredStateMap<TRequires>[K];
}

/** What a feature's `api` seam gets from the table. */
export interface FeatureApiContext<TName extends string, TState, TOptions, TRequires extends Requirements = readonly []>
  extends FeatureStateReader<TRequires> {
  readonly name: TName;
  readonly options: TOptions;
  /** The feature's default state in this table, from the definition. A table made with its own `initialState` starts elsewhere. */
  readonly initial: TState;
  getState(this: void): TState;
  /** Writes the feature's state. */
  setState(this: void, updater: StateUpdater<TState>, options?: WriteOptions): void;
  /** Writes this feature's state and the states of the features it requires, in one change. */
  patch(
    this: void,
    updates: StatePatch<{ readonly [K in TName as [TState] extends [never] ? never : K]: TState } & RequiredStateMap<TRequires>>,
    options?: WriteOptions,
  ): void;
  /** The table's columns now, without those in `omitColumns`. */
  columns(this: void): readonly ColumnInfo[];
  /**
   * Every column in the table definition, those in `omitColumns` included.
   * Use it to rewrite saved state, so an omitted column keeps its place for
   * when it comes back. The table always passes it. It is optional so that a
   * context built by hand, as in a feature's test, still type-checks.
   */
  definedColumns?(this: void): readonly ColumnInfo[];
  /**
   * The columns the table shows when this feature's state is `state`, after
   * every feature's `columnStage`. Pass the updater's `prev`, since on a
   * controlled slice it can be newer than `getState()`. The table always
   * passes it.
   */
  visibleColumns?(this: void, state: TState): readonly ColumnViewInfo[];
}

/** What `state.onRowsEffect` gets besides the effect and the state. */
export interface RowsEffectContext<TOptions> {
  readonly options: TOptions;
  readonly columns: readonly ColumnInfo[];
  /** The name of the feature whose write had the effect. */
  readonly source: string;
}

/** Makes a feature's starting state from its options. A method type, so it compares both ways. */
export type InitialState<TOptions, TState> = { make(this: void, options: TOptions): TState }["make"];

/** The state seam: a slice of table state the feature owns. `TKeyed` is what `keyedRead` returns. */
export interface FeatureStateSeam<TState, TOptions, TKeyed = unknown> {
  /** The starting state, or a function of the options that makes it. A state that is itself a function must come from the function form. */
  readonly initial: TState | InitialState<TOptions, TState>;
  /** Set when the state is read one row, column or cell at a time, as selection is. A feature has one scope. */
  readonly keyed?: KeyedScope;
  /**
   * Reads the part of the state that belongs to one key. Return an equal value, by `Object.is`, when that part didn't change.
   * Its return type is what the adapters' row, column and cell state functions give for the feature's factory.
   */
  keyedRead?(this: void, state: TState, key: string): TKeyed;
  /** What a write of this state does to the rows, unless the write says otherwise. Defaults to `"view"`. */
  readonly rowsEffect?: RowsEffect;
  /**
   * Fixes state that the columns or the feature's options don't allow, such
   * as ids of columns that are gone. It runs on the starting state, on state
   * from an owner and on what a command writes.
   *
   * Return `state` itself when nothing needs fixing. The table compares
   * states by `Object.is`, so with a fresh copy a command that changes nothing
   * still wakes listeners and calls the owner.
   *
   * `columns` are all the columns in the definition, those in `omitColumns`
   * included. Use it for saved ids the definition no longer has. An omitted
   * column keeps its state, so leave it out in `request` or `rowStage`, whose
   * columns don't have it.
   *
   * State from a URL or storage can have any shape at runtime, `null`
   * included. The built-in features treat what is malformed as left out, with
   * a development warning, instead of throwing.
   *
   * `given` is the table's `initialState` for the feature, as the app wrote
   * it, and `undefined` when it has none.
   */
  normalize?(this: void, state: TState, columns: readonly ColumnInfo[], options: TOptions, given?: TState): TState;
  /**
   * Runs in every write by another feature that changes state and whose rows
   * effect isn't `"none"`, with the effect, and returns this feature's state
   * after it. It doesn't run for this feature's own writes, so a command that
   * must also reset part of its own state does so in its updater.
   * The new state lands in the same change as the write. Pagination uses it
   * to go back to the first page when the matching rows or their order
   * change. A feature that holds a place in the rows should answer both
   * `"matching"` and `"order"`.
   */
  onRowsEffect?(this: void, effect: RowsEffect, state: TState, ctx: RowsEffectContext<TOptions>): TState;
}

/** What a row stage gets besides the rows. */
export interface RowStageContext<TState, TOptions, TRequires extends Requirements = readonly []>
  extends FeatureStateReader<TRequires> {
  readonly state: TState;
  readonly options: TOptions;
  readonly columns: readonly ColumnInfo[];
}

/**
 * The row stage seam: a step in the row pipeline. `TRow` is what the rows'
 * `original` holds, `unknown` unless the feature is made with
 * `defineFeature.forRow`.
 */
export interface RowStage<TState, TOptions, TRequires extends Requirements = readonly [], TRow = unknown> {
  readonly phase: RowStagePhase;
  /** The names of other features whose state the stage reads. The stage runs again when any of them changes. */
  readonly reads?: readonly string[];
  run(
    this: void,
    rows: readonly RowLike<TRow>[],
    ctx: RowStageContext<TState, TOptions, TRequires>,
  ): readonly RowLike<TRow>[];
}

/**
 * A feature's definition, as `defineFeature` takes it. Every seam is
 * optional. `TRequest` is what `request` returns for the server; a client
 * feature leaves `request` out and does its work in `rowStage`.
 */
export interface FeatureDef<
  TName extends string,
  TOptions,
  TState,
  TApi,
  TRequest,
  TRequires extends Requirements = readonly [],
  TRow = unknown,
  TKeyed = unknown,
> {
  /**
   * Unique among a table's features. It keys the feature's state, API and
   * request. The API sits on the table beside the store's own members, so a
   * feature with an API can't take the name of one, such as `batch`,
   * `transaction` or `meta`. `createTableStore` throws `feature:reserved` if it does.
   */
  readonly name: TName;
  /**
   * The features this one needs, as their factories: `() => [sorting]`. The
   * table must install them too, and runs their seams first. It's a
   * function so modules that import each other's factories still load.
   */
  readonly requires?: () => TRequires;
  readonly state?: FeatureStateSeam<TState, TOptions, TKeyed>;
  /** Makes the feature's commands, once per table. */
  api?(this: void, ctx: FeatureApiContext<TName, TState, TOptions, TRequires>): TApi;
  /**
   * The feature's step in the row pipeline, or a list of them, such as a
   * `"sort"` stage that groups rows and a `"flatten"` stage that adds
   * subtotals. Stages run by phase, whatever their order in the list. Two in
   * the same phase run in list order.
   */
  readonly rowStage?: RowStage<TState, TOptions, TRequires, TRow> | readonly RowStage<TState, TOptions, TRequires, TRow>[];
  /** Changes how the columns show: hides, orders, pins or sizes them. A feature has one, not a list as with `rowStage`. */
  columnStage?(this: void, columns: readonly ColumnViewInfo[], state: TState, options: TOptions): readonly ColumnViewInfo[];
  /**
   * The part of a server request this feature owns. `columns` are the table's
   * columns now, without those in `omitColumns`. Leave omitted columns out
   * here, not in the state, so they come back when the app allows them again.
   */
  request?(this: void, state: TState, options: TOptions, columns: readonly ColumnInfo[]): TRequest;
}

/**
 * Holds a type for a `~` member. Without `exactOptionalPropertyTypes`,
 * TypeScript reads an optional `never` as `undefined`. Wrapped, `never` stays
 * `never`, and a state or API type that includes `undefined` keeps it.
 */
interface TypeBox<T> {
  readonly type: T;
}

/**
 * A feature, as its factory makes it, ready for a table's feature list. The
 * `~` members hold types only and are never set.
 */
export interface Feature<
  TName extends string = string,
  TOptions = unknown,
  TState = unknown,
  TApi = unknown,
  TRequest = unknown,
  THasRequest extends boolean = boolean,
  TRequires extends Requirements = Requirements,
  TKeyed = unknown,
> {
  readonly "~core": object;
  readonly name: TName;
  readonly options: TOptions;
  readonly def: FeatureDef<TName, TOptions, TState, TApi, TRequest, TRequires, unknown, TKeyed>;
  readonly "~state"?: TypeBox<TState>;
  readonly "~api"?: TypeBox<TApi>;
  readonly "~request"?: TypeBox<TRequest>;
  readonly "~hasRequest"?: THasRequest;
  readonly "~keyed"?: TypeBox<TKeyed>;
}

/** A feature of any name, options, state and API. */
export type AnyFeature = Feature;

/** True when a feature has a `request` seam. */
export type HasRequest<TRequest> = [TRequest] extends [never] ? false : true;

/** A feature factory, as `defineFeature` returns it. Call it, with options when the feature takes them, for the feature. */
export type FeatureFactory<
  TName extends string,
  TOptions,
  TState,
  TApi,
  TRequest,
  THasRequest extends boolean,
  TRequires extends Requirements = readonly [],
  TKeyed = unknown,
> = FeatureFactoryLike<TName> &
  ((...options: OptionArgs<TOptions>) => Feature<TName, TOptions, TState, TApi, TRequest, THasRequest, TRequires, TKeyed>);

/**
 * Makes a feature factory from its definition. `TOptions` comes from the
 * type of the options parameter in any seam, and is `void`, for a factory
 * that takes none, when no seam names it. `TKeyed` is what
 * `state.keyedRead` returns. If you write the type arguments out, include it,
 * or it is `unknown`.
 *
 * Row stages see `row.original` as `unknown`. Use `defineFeature.forRow` to
 * type it. For a feature with a type parameter of its own, such as filters
 * typed by the app, use `defineGenericFeature`.
 */
export function defineFeature<
  TName extends string,
  TOptions = void,
  TState = never,
  TApi = never,
  TRequest = never,
  const TRequires extends Requirements = readonly [],
  TKeyed = unknown,
>(
  def: FeatureDef<TName, TOptions, TState, TApi, TRequest, TRequires, unknown, TKeyed>,
): FeatureFactory<TName, TOptions, TState, TApi, TRequest, HasRequest<TRequest>, TRequires, TKeyed> {
  const name = def.name;
  // The factory takes `options` as its parameters' type allows: none for `void`, optional or required otherwise.
  const create = (options?: TOptions) => Object.freeze({ "~core": brand, name, options, def });
  // `OptionArgs` stays unresolved inside this function, so the factory's type is asserted. The cases are spelled out in `OptionArgs`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return Object.assign(create, { featureName: name }) as unknown as FeatureFactory<
    TName,
    TOptions,
    TState,
    TApi,
    TRequest,
    HasRequest<TRequest>,
    TRequires,
    TKeyed
  >;
}

/** `defineFeature` for rows `TRow`, as `defineFeature.forRow` returns it. */
export type DefineFeatureForRow<TRow> = <
  TName extends string,
  TOptions = void,
  TState = never,
  TApi = never,
  TRequest = never,
  const TRequires extends Requirements = readonly [],
  TKeyed = unknown,
>(
  def: FeatureDef<TName, TOptions, TState, TApi, TRequest, TRequires, TRow, TKeyed>,
) => FeatureFactory<TName, TOptions, TState, TApi, TRequest, HasRequest<TRequest>, TRequires, TKeyed>;

/**
 * `defineFeature` with the row type fixed, so row stages see `row.original`
 * as `TRow`. Call it twice, like `defineTable`, so the rest is still
 * inferred: `defineFeature.forRow<User>()({ name, rowStage })`.
 *
 * Nothing checks that the table installing the feature has rows `TRow`.
 */
defineFeature.forRow = <TRow>(): DefineFeatureForRow<TRow> => defineFeature;

/**
 * Names a generic feature factory, so `requires`, `part` and `hasFeature`
 * take it like one from `defineFeature`. The factory keeps its type
 * parameters, and must make a feature called `name`:
 *
 * ```ts
 * export const threshold = defineGenericFeature("threshold", <T>(options: { value: (row: T) => number }) =>
 *   defineFeature.forRow<T>()({
 *     name: "threshold",
 *     state: { initial: 0 },
 *     rowStage: { phase: "filter", run: (rows, { state }) => rows.filter((row) => options.value(row.original) > state) },
 *   })(),
 * );
 * ```
 *
 * It sets `featureName` on `create` itself and returns it. The name is given
 * here too because it's needed before the factory has options to run with.
 */
export function defineGenericFeature<
  TName extends string,
  TFactory extends (...options: never) => AnyFeature & { readonly name: TName },
>(name: TName, create: TFactory): TFactory & FeatureFactoryLike<TName> {
  return Object.assign(create, { featureName: name });
}

/** A feature's row stages as a list, in the order given. Empty when it has none. */
export function rowStagesOf(feature: AnyFeature | undefined): readonly RowStage<unknown, unknown, Requirements>[] {
  const stage = feature?.def.rowStage;
  if (!stage) return [];
  return "phase" in stage ? [stage] : stage;
}

/** The name of a feature or feature factory. */
export type FeatureNameOf<T> = T extends FeatureFactoryLike<infer N> ? N : T extends { readonly name: infer N extends string } ? N : never;
/** The state type of a feature, or `never` for a feature without state. */
export type FeatureStateOf<T> = T extends { readonly "~state"?: TypeBox<infer S> } ? S : never;
/** The API type of a feature, or `never` for a feature without an API. */
export type FeatureApiOf<T> = T extends { readonly "~api"?: TypeBox<infer A> } ? A : never;
/** The request type of a feature, or `never` for a feature without a `request` seam. */
export type FeatureRequestOf<T> = T extends { readonly "~request"?: TypeBox<infer R> } ? R : never;
/** What a feature's `keyedRead` returns, or `unknown` for a feature without one. */
export type FeatureKeyedOf<T> = T extends { readonly "~keyed"?: TypeBox<infer K> } ? K : unknown;

/** The APIs of a feature list, by feature name. Features without an API have no key. */
export type FeatureApiMap<TFeatures extends readonly AnyFeature[]> = {
  readonly [F in TFeatures[number] as [FeatureApiOf<F>] extends [never] ? never : F["name"]]: FeatureApiOf<F>;
};

/** The states of a feature list, by feature name. Features without state have no key. */
export type FeatureStateMap<TFeatures extends readonly AnyFeature[]> = {
  readonly [F in TFeatures[number] as [FeatureStateOf<F>] extends [never] ? never : F["name"]]: FeatureStateOf<F>;
};

/** The server request of a feature list, by feature name. Only features with a `request` seam have a key. */
export type ServerRequestMap<TFeatures extends readonly AnyFeature[]> = {
  readonly [F in TFeatures[number] as F extends { readonly "~hasRequest"?: true } ? F["name"] : never]: FeatureRequestOf<F>;
};

/** The names of the features that the features of a list require. */
export type RequiredByFeatures<TFeatures extends readonly AnyFeature[]> =
  TFeatures[number]["def"] extends infer D
    ? D extends { readonly requires?: () => infer R extends Requirements }
      ? R[number]["featureName"]
      : never
    : never;

/** The names required by features of a list and missing from it. `never` when the list is complete. */
export type MissingRequirements<TFeatures extends readonly AnyFeature[]> = Exclude<
  RequiredByFeatures<TFeatures>,
  TFeatures[number]["name"]
>;

/**
 * A feature's part, for a column or cell: `selectable()` on a column puts a
 * checkbox there for the selection feature. It holds the feature's name,
 * which the table checks is installed when the part is on a column, and a
 * config. The adapters read only `selectable()` parts, so a custom feature's
 * part adds no members to `cell`, `header` or `footer`. `TPartApi` is type
 * information only, and nothing checks it against the slot component's props.
 */
export interface FeaturePart<TFeatureName extends string = string, TConfig = unknown, TPartApi = unknown> {
  readonly feature: TFeatureName;
  readonly config: TConfig;
  readonly "~api"?: TPartApi;
}

/** A part of any feature. */
export type AnyFeaturePart = FeaturePart;

/**
 * Makes a part of `feature` with `config`. `TPartApi` only types the part: it
 * adds no members to `cell`, `header` or `footer`. The adapters do that for
 * `selectable()` alone. To show a custom feature's state in a cell, read it
 * with the adapter's row or cell state function: `useRowState` or
 * `useCellState` in React, `createRowState` or `createCellState` in Solid.
 */
export function part<TFeatureName extends string, TConfig, TPartApi = unknown>(
  feature: FeatureFactoryLike<TFeatureName>,
  config: TConfig,
): FeaturePart<TFeatureName, TConfig, TPartApi> {
  return Object.freeze({ feature: feature.featureName, config });
}

/** The names of the features a list of parts belongs to. */
export type RequiredFeatureNames<TParts extends readonly AnyFeaturePart[]> = TParts[number]["feature"];

/** A feature list, checked and put in the order its seams run. */
export interface ResolvedFeatures {
  /** Install order, except that each feature comes after the features it requires. */
  readonly ordered: readonly AnyFeature[];
  readonly byName: ReadonlyMap<string, AnyFeature>;
  readonly featureNames: ReadonlySet<string>;
}

/**
 * Checks a table's features and orders them. Throws `feature:uncalled` for a
 * factory passed without calling it, `store:copies` for a feature from
 * another copy of core, `feature:duplicate` for a second feature with a name,
 * `feature:missing` for a required feature that isn't installed, and
 * `feature:cycle` for features that require each other.
 */
export function resolveFeatures(features: readonly AnyFeature[]): ResolvedFeatures {
  const byName = new Map<string, AnyFeature>();
  for (const feature of features) {
    // The types rule a factory out, but plain JavaScript can still pass one.
    const given: unknown = feature;
    if (typeof given === "function") {
      throw new Error(problem("feature:uncalled", "featureName" in given ? String(given.featureName) : given.name));
    }
    if (feature["~core"] !== brand) throw new Error(problem("store:copies"));
    if (byName.has(feature.name)) throw new Error(problem("feature:duplicate", feature.name));
    byName.set(feature.name, feature);
  }
  const ordered: AnyFeature[] = [];
  // False while a feature's requirements are being visited, true once the feature is placed.
  const placed = new Map<AnyFeature, boolean>();
  const visit = (feature: AnyFeature) => {
    const state = placed.get(feature);
    if (state) return;
    if (state === false) throw new Error(problem("feature:cycle", feature.name));
    placed.set(feature, false);
    for (const need of feature.def.requires?.() ?? []) {
      const required = byName.get(need.featureName);
      if (!required) throw new Error(problem("feature:missing", `${need.featureName} ${feature.name}`));
      visit(required);
    }
    placed.set(feature, true);
    ordered.push(feature);
  };
  features.forEach(visit);
  return { ordered, byName, featureNames: new Set(byName.keys()) };
}

/** Anything that knows which features it has, as a table does. */
export interface FeatureHost {
  readonly featureNames: ReadonlySet<string>;
}

/** The API key `hasFeature` adds for a feature: none when the feature has no API. */
type ApiEntry<TName extends string, TApi> = { readonly [K in TName as [TApi] extends [never] ? never : K]: TApi };

/** The factories of the feature named "filtering". They are generic, so their return type has only `object` for the filters. */
type FilteringFactory = typeof filtering | typeof remoteFiltering;

/**
 * Whether `table` has filtering. A table that types its filters keeps them.
 * Otherwise they are `Record<string, unknown>`.
 */
// Adding the loose API to a table with typed filters would let `set` take any key.
export function hasFeature<T extends FeatureHost & { readonly filtering: object }>(table: T, feature: FilteringFactory): table is T;
export function hasFeature<T extends FeatureHost>(
  table: T,
  feature: FilteringFactory,
): table is T & { readonly filtering: FilteringApi<Record<string, unknown>> };
/**
 * Whether `table` has a feature. Given the factory, it narrows the table to
 * have the feature's API under its name. Given a name, the API is `unknown`.
 * When the component can't work without the feature, use `featureOf`.
 */
export function hasFeature<T extends FeatureHost, F extends AnyFeatureFactory>(
  table: T,
  feature: F,
): table is T & ApiEntry<F["featureName"], FeatureApiOf<ReturnType<F>>>;
export function hasFeature<T extends FeatureHost, N extends string>(table: T, name: N): table is T & { readonly [K in N]: unknown };
export function hasFeature(table: FeatureHost, feature: FeatureFactoryLike | string): boolean {
  return table.featureNames.has(typeof feature === "string" ? feature : feature.featureName);
}

/** Unmet by any factory, so passing one whose feature has no API is a type error that says why. */
interface NoFeatureApi {
  readonly "~noApi": "This feature has no API.";
}

/**
 * The API of a feature the component can't work without:
 * `featureOf(props.header.table, sorting).toggle(id)`. Throws
 * `feature:missing` when the table lacks the feature. When the feature is
 * optional, check for it with `hasFeature` instead.
 */
export function featureOf<F extends AnyFeatureFactory>(
  table: FeatureHost,
  feature: F & ([FeatureApiOf<ReturnType<F>>] extends [never] ? NoFeatureApi : unknown),
): FeatureApiOf<ReturnType<F>> {
  const name = feature.featureName;
  if (!hasFeature(table, name)) throw new Error(problem("feature:missing", name));
  // The store puts each feature's API under its name.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return table[name] as FeatureApiOf<ReturnType<F>>;
}
