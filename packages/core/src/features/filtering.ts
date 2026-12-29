import type { StateUpdater } from "../bindings.js";
import type { RowLike } from "../contract.js";
import type { NeedsInitialState } from "../define-table.js";
import { defineFeature, type Feature, type FeatureStateSeam } from "../feature.js";
import { isFields } from "../malformed.js";
import { warnOnce } from "../problem.js";

// Filters typed by the app, in two factories that share one state and API.
// `filtering` filters rows on the client with the app's predicate.
// `remoteFiltering` sends the filters to the server and adds no row stage.
// Both are named "filtering", so `requires` and `hasFeature` take either.
//
// `TFilters` extends `object`, not a record type, so an interface without an
// index signature fits it. Edits that leave the filters equal to what they
// were write nothing, so they don't wake pagination or selection either.

/** The keys of `T` that `T` may leave out. */
export type OptionalFilterKeys<T> = { [K in keyof T]-?: {} extends Pick<T, K> ? K : never }[keyof T];

/** The keys of `T` whose value is an array, as a multi-select filter's is. */
export type ArrayFilterKeys<T> = { [K in keyof T]-?: NonNullable<T[K]> extends readonly unknown[] ? K : never }[keyof T];

/** The item type of an array filter value. */
export type ArrayElement<T> = NonNullable<T> extends readonly (infer E)[] ? E : never;

/**
 * What `set` takes for key `K`: a value or a function of the last value.
 * `T[K]` of an optional key includes `undefined`, which removes the key. It is
 * plain `T[K]`, not a conditional type, so code generic over `K` can pass one.
 */
export type FilterValue<T, K extends keyof T> = StateUpdater<T[K]>;

/**
 * What `patch` takes: any of the filters, each with a value of its own type.
 * An optional key also takes `undefined`, which removes the key, under
 * `exactOptionalPropertyTypes` too.
 */
export type FilterPatch<T> = { readonly [K in keyof T]?: K extends OptionalFilterKeys<T> ? T[K] | undefined : T[K] };

/** The edits a filter API and a filter draft share. */
export interface FilterEdits<TFilters extends object> {
  /** Sets one filter. `undefined`, or an updater that returns it, removes an optional key. */
  set<K extends keyof TFilters>(this: void, key: K, value: FilterValue<TFilters, K>): void;
  /**
   * Sets several filters in one write and keeps the rest. `undefined` removes
   * an optional key. Values are set as they are, so use `replace` to work from
   * the last filters.
   */
  patch(this: void, values: FilterPatch<TFilters>): void;
  /** Removes an optional filter. */
  unset(this: void, key: OptionalFilterKeys<TFilters>): void;
  /**
   * Adds `item` to an array filter, or removes it when the array has it. A
   * missing key starts as `[item]`. Removing the last item leaves `[]`, which
   * `isFiltered` reads as no filter. Call `unset` to drop the key.
   */
  toggle<K extends ArrayFilterKeys<TFilters>>(this: void, key: K, item: ArrayElement<TFilters[K]>): void;
  /** Replaces all the filters. */
  replace(this: void, next: StateUpdater<TFilters>): void;
}

/** The `filtering` API on a table, from either factory. */
export interface FilteringApi<TFilters extends object> extends FilterEdits<TFilters> {
  /** The filters now. */
  get(this: void): TFilters;
  /**
   * Clears every filter to the cleared filters: `options.empty` when given.
   * Without it, strings in the starting filters become `""`, arrays become
   * `[]`, other values keep their starting value, and keys the starting
   * filters lack are removed. Pass `empty` when `""` or `[]` doesn't fit a
   * filter's type, as for a union of string literals.
   */
  clear(this: void): void;
  /** Sets the filters back to where they started: `initialState.filtering`, or the factory's `initial`. */
  reset(this: void): void;
}

/** What both factories take. */
export interface FilteringBaseOptions<TFilters extends object> {
  /** The starting filters. Leave it out for filters a table sets in `initialState`. */
  readonly initial?: TFilters;
  /** The filters `clear` sets. */
  readonly empty?: TFilters;
  /**
   * Whether two whole filter states are equal, to skip writes that change
   * nothing. By default, arrays compare item by item and plain objects key by
   * key, at any depth. Everything else compares by `Object.is`, including
   * `Date`, `Map`, `Set`, class instances and objects with a null prototype,
   * so a new `Date` for the same time counts as a change. Pass `isEqual` to
   * compare those by value.
   *
   * Only the table's own filter writes use this. When a bound owner changes
   * the filters itself, the table compares the old and new values by their
   * JSON content, so a value `isEqual` calls equal can still reset the page
   * and an all-matching selection.
   */
  isEqual?(this: void, a: TFilters, b: TFilters): boolean;
}

/** What `filtering` takes. */
export interface FilteringOptions<TFilters extends object, TRow = unknown> extends FilteringBaseOptions<TFilters> {
  /** Whether a row matches the filters. Only data rows are tested. */
  rows(this: void, row: TRow, filters: TFilters): boolean;
}

/** What `remoteFiltering` takes. */
export type RemoteFilteringOptions<TFilters extends object> = FilteringBaseOptions<TFilters>;

/** The feature `filtering` makes. It has no `request` seam. */
export type FilteringFeature<TFilters extends object, TRow = unknown> = Feature<
  "filtering",
  FilteringOptions<TFilters, TRow>,
  TFilters,
  FilteringApi<TFilters>,
  never,
  false,
  readonly []
>;

/** The feature `remoteFiltering` makes. Its request is the filters. */
export type RemoteFilteringFeature<TFilters extends object> = Feature<
  "filtering",
  RemoteFilteringOptions<TFilters> | undefined,
  TFilters,
  FilteringApi<TFilters>,
  TFilters,
  true,
  readonly []
>;

/** `TFeature`, marked `NeedsInitialState` when `TFilters` has a required key. */
export type FiltersNeedInitial<TFilters extends object, TFeature extends Feature> = {} extends TFilters
  ? TFeature
  : NeedsInitialState<TFeature>;

type Values = Record<PropertyKey, unknown>;

const isPlainObject = (value: unknown): value is Values =>
  value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype;

/** Compares arrays item by item and plain objects key by key, and everything else by `Object.is`. */
const sameValue = (a: unknown, b: unknown): boolean => {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((item, i) => sameValue(item, b[i]));
  if (!isPlainObject(a) || !isPlainObject(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && sameValue(a[key], b[key]));
};

/** True for the values a filter has when it filters nothing: `undefined`, `""` and `[]`. */
const isBlank = (value: unknown): boolean => value === undefined || value === "" || (Array.isArray(value) && value.length === 0);

/**
 * Whether `state` differs from `baseline`, key by key. `undefined`, a
 * missing key, `""` and `[]` all count as blank and equal each other.
 * Arrays compare item by item, in order, and plain objects key by key.
 */
export function isFiltered<TFilters extends object>(state: TFilters, baseline: TFilters): boolean {
  // The filters are objects; their keys index them.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const a = state as Values;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const b = baseline as Values;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    const x = a[key];
    const y = b[key];
    if (!(isBlank(x) && isBlank(y)) && !sameValue(x, y)) return true;
  }
  return false;
}

const resolve = <T>(updater: StateUpdater<T>, prev: T): T =>
  // Filter values aren't functions, so a function is always an updater.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  typeof updater === "function" ? (updater as (prev: T) => T)(prev) : updater;

const withKey = (state: Values, key: PropertyKey, value: unknown): Values => {
  const next = { ...state };
  if (value === undefined) Reflect.deleteProperty(next, key);
  else next[key] = value;
  return next;
};

const toggled = (value: unknown, item: unknown): readonly unknown[] => {
  const list: readonly unknown[] = Array.isArray(value) ? value : [];
  const kept = list.filter((entry) => !Object.is(entry, item));
  return kept.length === list.length ? [...list, item] : kept;
};

/** The cleared filters `clear` falls back to without `options.empty`. */
const cleared = (initial: Values): Values => {
  const next: Values = {};
  for (const key of Object.keys(initial)) {
    const value = initial[key];
    next[key] = typeof value === "string" ? "" : Array.isArray(value) ? [] : value;
  }
  return next;
};

/** Makes the edits on top of a functional updater over whole filters. */
function edits<TFilters extends object>(apply: (fn: (prev: TFilters) => TFilters) => void): FilterEdits<TFilters> {
  // Edits build new filters key by key; the result has the keys `TFilters` allows.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const update = (fn: (state: Values) => Values) => apply((prev) => fn(prev as Values) as TFilters);
  return {
    set: (key, value) => update((state) => withKey(state, key, resolve<unknown>(value, state[key]))),
    patch: (values) =>
      update((state) => Object.entries<unknown>(values).reduce((next, [key, value]) => withKey(next, key, value), state)),
    unset: (key) => update((state) => withKey(state, key, undefined)),
    toggle: (key, item) => update((state) => withKey(state, key, toggled(state[key], item))),
    replace: (next) => apply((prev) => resolve(next, prev)),
  };
}

// A draft gets only the table's API, and `isEqual` is an option rather than
// something apps call, so it is kept here instead of on the public type.
const equality = new WeakMap<object, (a: never, b: never) => boolean>();

function filteringApi<TFilters extends object>(
  ctx: { readonly initial: TFilters; getState(this: void): TFilters; setState(this: void, next: StateUpdater<TFilters>): void },
  options: FilteringBaseOptions<TFilters> | undefined,
): FilteringApi<TFilters> {
  const isEqual = options?.isEqual ?? sameValue;
  // The filters this tick's last write leads to, and the state it read. A
  // controlled slice keeps reading the last render until React applies the
  // updaters, so while the state is still that object, the next edit in the
  // same handler checks against the last write's result instead.
  let pending: { readonly base: TFilters; readonly value: TFilters } | undefined;
  const apply = (fn: (prev: TFilters) => TFilters) => {
    const base = ctx.getState();
    const current = pending?.base === base ? pending.value : base;
    const wanted = fn(current);
    // The same object is never a write, whatever a custom `isEqual` says, so an updater can read `prev` and return it.
    if (Object.is(current, wanted) || isEqual(current, wanted)) return;
    if (!pending) {
      void Promise.resolve().then(() => {
        pending = undefined;
      });
    }
    pending = { base, value: wanted };
    ctx.setState((prev) => {
      const next = fn(prev);
      return isEqual(prev, next) ? prev : next;
    });
  };
  // `cleared` keeps the starting filters' keys and value types.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const empty = () => options?.empty ?? (cleared(ctx.initial as Values) as TFilters);
  const api: FilteringApi<TFilters> = {
    ...edits(apply),
    get: ctx.getState,
    clear: () => apply(empty),
    reset: () => apply(() => ctx.initial),
  };
  equality.set(api, isEqual);
  return api;
}

const startOf = <TFilters extends object>(options: FilteringBaseOptions<TFilters> | undefined): TFilters =>
  // Without `initial` or `empty`, the filters either allow `{}` or are marked `NeedsInitialState`, so the table's `initialState` replaces this.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  options?.initial ?? options?.empty ?? ({} as TFilters);

/** The state seam both factories share. */
const stateOf = <TFilters extends object, TOptions>(
  options: FilteringBaseOptions<TFilters> | undefined,
): FeatureStateSeam<TFilters, TOptions> => {
  const initial = startOf(options);
  return {
    initial,
    rowsEffect: "matching",
    // Only the app knows its filters' keys, so this checks the whole state and no single filter.
    // `{}` could lack a key the app's predicate reads, so malformed filters go back to the starting ones.
    normalize: (state, _columns, _options, given) => {
      if (isFields(state)) return state;
      warnOnce("state:malformed", "filtering");
      return isFields(given) ? given : initial;
    },
  };
};

/**
 * Filters rows on the client: a row stays when `options.rows` returns true
 * for its data and the filters. A filter change writes with rows effect
 * `"matching"`, so pagination and selection reset in the same change.
 *
 * Give `initial` or set `initialState.filtering` in the table. When the
 * filters have a required key and no `initial`, the table must set them.
 */
export function filtering<TFilters extends object, TRow = unknown>(
  options: FilteringOptions<TFilters, TRow> & { readonly initial: TFilters },
): FilteringFeature<TFilters, TRow>;
export function filtering<TFilters extends object, TRow = unknown>(
  options: FilteringOptions<TFilters, TRow>,
): FiltersNeedInitial<TFilters, FilteringFeature<TFilters, TRow>>;
export function filtering<TFilters extends object, TRow = unknown>(
  options: FilteringOptions<TFilters, TRow>,
): FilteringFeature<TFilters, TRow> {
  return defineFeature<"filtering", FilteringOptions<TFilters, TRow>, TFilters, FilteringApi<TFilters>>({
    name: "filtering",
    state: stateOf(options),
    api: (ctx) => filteringApi<TFilters>(ctx, ctx.options),
    rowStage: {
      phase: "filter",
      reads: ["filtering"],
      run: (rows, ctx) => {
        const kept = rows.filter(
          // Data rows hold the app's rows, which `rows` takes.
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          (row: RowLike) => row.kind !== "data" || ctx.options.rows(row.original as TRow, ctx.state),
        );
        return kept.length === rows.length ? rows : kept;
      },
    },
  })(options);
}
filtering.featureName = "filtering" as const;

/**
 * Filters rows on the server: the filters go into `getRequest()` under
 * `filtering`, and no row stage runs. A filter change writes with rows
 * effect `"matching"`, as with `filtering`.
 */
export function remoteFiltering<TFilters extends object>(
  options: RemoteFilteringOptions<TFilters> & { readonly initial: TFilters },
): RemoteFilteringFeature<TFilters>;
export function remoteFiltering<TFilters extends object>(
  options?: RemoteFilteringOptions<TFilters>,
): FiltersNeedInitial<TFilters, RemoteFilteringFeature<TFilters>>;
export function remoteFiltering<TFilters extends object>(options?: RemoteFilteringOptions<TFilters>): RemoteFilteringFeature<TFilters> {
  const factory = defineFeature<"filtering", RemoteFilteringOptions<TFilters> | undefined, TFilters, FilteringApi<TFilters>, TFilters>({
    name: "filtering",
    state: stateOf(options),
    api: (ctx) => filteringApi<TFilters>(ctx, ctx.options),
    request: (state) => state,
  });
  // `HasRequest<TFilters>` stays unresolved for a generic `TFilters`; it is `true` for every object type.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return factory(options) as RemoteFilteringFeature<TFilters>;
}
remoteFiltering.featureName = "filtering" as const;

/** What `createFilterDraft` takes besides the table. */
export interface FilterDraftOptions {
  /**
   * Which filters `commit` writes. `"all"`, the default, replaces every filter
   * with the draft's, so filters that depend on each other, such as a country
   * and its city, land as the user saw them. `"edited"` writes only the keys
   * the draft's edits changed. The other keys follow the table in `get` too,
   * so the draft always shows what `commit` would write.
   */
  readonly commit?: "all" | "edited";
}

/** Filter edits held back from the table until `commit`, for a filter UI the user hasn't finished. */
export interface FilterDraft<TFilters extends object> extends FilterEdits<TFilters> {
  /**
   * The draft from its first edit until `commit` or `discard`, and the table's
   * filters otherwise. With `commit: "edited"`, the table's filters with the
   * edited keys on top.
   */
  get(this: void): TFilters;
  /** Whether the draft differs from the table's filters now, by the feature's `isEqual`. */
  isDirty(this: void): boolean;
  /** Calls `listener` after each draft edit, commit and discard. Returns the unsubscribe. */
  subscribe(this: void, listener: () => void): () => void;
  /**
   * Writes the draft to the table in one change, then follows the table again.
   * Does nothing to the table if the draft has no edits.
   *
   * By default it replaces all of the table's filters. That includes keys you
   * never edited: one changed outside the draft since its first edit goes back
   * to the draft's value. With `commit: "edited"` it keeps those changes.
   */
  commit(this: void): void;
  /** Drops the draft's edits. */
  discard(this: void): void;
}

/** A draft's edits so far: its filters, and the keys whose value an edit changed. */
interface DraftEdits {
  readonly value: Values;
  readonly keys: ReadonlySet<string>;
}

/** `keys`, plus each key whose value differs between `prev` and `next`. */
const editedKeys = (keys: ReadonlySet<string>, prev: Values, next: Values): ReadonlySet<string> => {
  const all = new Set([...Object.keys(prev), ...Object.keys(next)]);
  return new Set([...keys, ...[...all].filter((key) => key in prev !== key in next || !sameValue(prev[key], next[key]))]);
};

/** `base` with the edited keys set to the draft's values, or removed where the draft removed them. */
const withEdits = (base: Values, { value, keys }: DraftEdits): Values => {
  if (keys.size === 0) return base;
  const next = { ...base };
  for (const key of keys) {
    if (key in value) next[key] = value[key];
    else Reflect.deleteProperty(next, key);
  }
  return next;
};

/**
 * Makes a draft of a table's filters. Edits change the draft only: no row
 * stage runs and no rows effect fires until `commit`. A draft without edits
 * reads the table's filters, so read the table to follow them.
 *
 * By default the first edit copies every filter, not just the key you set,
 * and `commit` replaces them all. A filter changed outside the draft after
 * that edit is lost on `commit`; `discard` keeps it. Pass
 * `{ commit: "edited" }` to write only the keys the draft changed.
 */
export function createFilterDraft<TFilters extends object>(
  table: { readonly filtering: FilteringApi<TFilters> },
  options?: FilterDraftOptions,
): FilterDraft<TFilters> {
  const api = table.filtering;
  const merges = options?.commit === "edited";
  // `filteringApi` stored this API's own `isEqual`, which takes its filters.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const isEqual = (equality.get(api) ?? sameValue) as (a: TFilters, b: TFilters) => boolean;
  const listeners = new Set<() => void>();
  let draft: DraftEdits | undefined;
  let merged: { readonly base: TFilters; readonly draft: DraftEdits; readonly value: TFilters } | undefined;
  const notify = () => listeners.forEach((listener) => listener());
  /** The filters `edited` leads to over the table's filters `base`. */
  const over = (base: TFilters, edited: DraftEdits): TFilters =>
    // Both hold filters, and edits keep the keys and values `TFilters` allows.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    (merges ? withEdits(base as Values, edited) : edited.value) as TFilters;
  const get = () => {
    const base = api.get();
    if (!draft) return base;
    // The same object until something changes, so a reader can compare by reference.
    if (merged?.base !== base || merged.draft !== draft) merged = { base, draft, value: over(base, draft) };
    return merged.value;
  };
  // A controlled table's `get` lags behind writes made earlier in the same
  // handler, but an updater's `prev` includes them. Without them, `commit`
  // would write the old values back. Returning `prev` itself writes nothing.
  const latest = () => {
    let value = api.get();
    api.replace((prev) => (value = prev));
    return value;
  };
  const settle = (fn: (had: DraftEdits) => void) => {
    const had = draft;
    if (!had) return;
    fn(had);
    draft = undefined;
    merged = undefined;
    notify();
  };
  return {
    ...edits<TFilters>((fn) => {
      const base = latest();
      const prev = draft ? over(base, draft) : base;
      // The filters are objects; their keys index them.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const value = fn(prev) as Values;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      draft = { value, keys: merges ? editedKeys(draft?.keys ?? new Set(), prev as Values, value) : new Set() };
      notify();
    }),
    get,
    // An edit equal to the table's filters stays in the draft, since a loose
    // `isEqual` can hide text the user is still typing.
    isDirty: () => draft !== undefined && !isEqual(api.get(), get()),
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    commit: () => settle((had) => api.replace((prev) => over(prev, had))),
    discard: () => settle(() => {}),
  };
}
