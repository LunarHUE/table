import { createStateCoordinator, type FeatureBinding, type GroupBinding, type OwnerChange, type TransactionOptions } from "./bindings.js";
import { cellKey, createCell, createCells, createKeyedCells, type KeyedStore } from "./cells.js";
import { computeColumns, type ColumnPipelineResult, type ColumnStep } from "./column-pipeline.js";
import type { ColumnInfo, RowsEffect } from "./contract.js";
import type {
  AnyTableDef,
  ColumnIdOf,
  FeaturesOf,
  MetaOf,
  RequestOf,
  RowOf,
  SortableColumnIdOf,
  StateOf,
  Table,
  WithColumnIds,
} from "./define-table.js";
import type { AnyFeature, AnyFeatureFactory, FeatureFactoryLike, FeatureKeyedOf, FeatureStateOf, WriteOptions } from "./feature.js";
import { startingState } from "./starting-state.js";
import { problem } from "./problem.js";
import { createRowPipeline, sameList, type RowPipelineDef, type TableRowsOptions, type TableRowsView } from "./row-pipeline.js";
import { countSubscriptions } from "./subscription-counts.js";

// Core has no node types, so this declares the global the development check uses.
declare const process: { readonly env: { readonly NODE_ENV?: string } };

// The store runs a table definition: it keeps or binds each feature's state,
// makes the feature APIs, and derives columns, rows and the server request
// from the state. It subscribes to nothing until something subscribes to
// it, and lets go of every owner when the last listener leaves.

const nameOf = (feature: string | FeatureFactoryLike): string => (typeof feature === "string" ? feature : feature.featureName);

const hasToJSON = (value: unknown): value is { toJSON(key: string): unknown } =>
  typeof value === "object" && value !== null && "toJSON" in value && typeof value.toJSON === "function";

const encode = (input: unknown, at: string): string | undefined => {
  // A `Date` has no keys of its own, so without `toJSON` every date would read as `{}`.
  const value = hasToJSON(input) ? input.toJSON(at) : input;
  if (Array.isArray(value)) return `[${value.map((item, i) => encode(item, String(i)) ?? "null").join(",")}]`;
  if (value !== null && typeof value === "object") {
    const parts: string[] = [];
    // `toSorted` is newer than the ES2020 target, and `Object.keys` returns a fresh array.
    // oxlint-disable-next-line unicorn/no-array-sort
    for (const key of Object.keys(value).sort()) {
      // Only arrays and objects reach here, and an object's keys index it.
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      const item = encode((value as Readonly<Record<string, unknown>>)[key], key);
      if (item !== undefined) parts.push(`${JSON.stringify(key)}:${item}`);
    }
    return `{${parts.join(",")}}`;
  }
  if (value === undefined || typeof value === "function" || typeof value === "symbol") return undefined;
  return JSON.stringify(value);
};

/**
 * `JSON.stringify` with object keys sorted, so equal values give equal
 * strings whatever order their keys were set in. A top-level value JSON
 * can't write, such as `undefined`, gives `"null"`. As in JSON, a `Date`
 * gives its ISO string, and every `Map` and `Set` gives `{}`, so two of them
 * always read as equal. Keep arrays or plain objects in state instead.
 */
export const stableStringify = (value: unknown): string => encode(value, "") ?? "null";

const isSameValue = (a: unknown, b: unknown): boolean => Object.is(a, b) || stableStringify(a) === stableStringify(b);

/** Each effect asks features to reset at least as much as the ones below it, so the highest covers a change of several slices. */
const effectRank: Readonly<Record<RowsEffect, number>> = { none: 0, view: 1, order: 2, matching: 3 };

/**
 * What `bind` takes: the owner of each feature's state the app keeps, by
 * feature name. The state an owner holds may name any column, as saved state
 * or an exported type such as `ColumnLayoutState` does, since the table drops
 * the ids it doesn't know. What the table writes back names only its own
 * columns, so an owner typed by `StateOf` fits too.
 */
export type TableBindings<TDef extends AnyTableDef> = {
  readonly [F in FeaturesOf<TDef>[number] as [FeatureStateOf<F>] extends [never] ? never : F["name"]]?:
    | FeatureBinding<FeatureStateOf<F>, WithColumnIds<FeatureStateOf<F>, ColumnIdOf<TDef>, SortableColumnIdOf<TDef>>>
    | GroupBinding<{ readonly [K in F["name"]]: FeatureStateOf<F> }>;
};

/** What `updateOptions` takes. Meta left out keeps its last value. */
export interface TableStoreUpdate<TDef extends AnyTableDef> {
  /** The owners of the feature state the app keeps, by feature name. */
  readonly bind?: TableBindings<TDef>;
  /**
   * Columns this user may not see, as for permissions. No feature can show
   * them, and neither `sorting()` nor a `remoteSorting()` request sorts by
   * them. Saved state keeps their entries for when they come back. This only
   * changes what the table shows and asks for: the server must still check
   * what the user may read, sort by and filter by.
   */
  readonly omitColumns?: ReadonlySet<string> | readonly string[];
  readonly meta?: MetaOf<TDef>;
}

/** Whether a table may be made without `meta`: true unless its type has a required member. */
type MetaOptional<TDef extends AnyTableDef> = {} extends MetaOf<TDef> ? true : false;

/** The options read only when a table is made. */
export interface TableStoreInit<TDef extends AnyTableDef> {
  /**
   * The state this table starts with, by feature name, such as a saved
   * layout. Give each slice whole. For each slice the table uses the first it
   * has: `bind`, this, the definition's `initialState`, the feature's own
   * default. A feature's `reset()` goes back to the definition's state, not
   * to this. The table reads it once and ignores later changes.
   */
  readonly initialState?: Partial<StateOf<TDef>>;
}

/** What `createTableStore` takes. `meta` is required when the definition gives it a type with a required member. */
export type TableStoreOptions<TDef extends AnyTableDef> = TableStoreUpdate<TDef> &
  TableStoreInit<TDef> &
  (MetaOptional<TDef> extends true ? unknown : { readonly meta: MetaOf<TDef> });

/** The `options` parameter of a function that makes a table, where they have type `TOptions`: required when `meta` is. */
export type TableOptionsArgs<TDef extends AnyTableDef, TOptions = TableStoreOptions<TDef>> =
  MetaOptional<TDef> extends true ? [options?: TOptions | undefined] : [options: TOptions];

/**
 * What a store adds to the table type. Each `getServer*` reads what a server
 * render shows. For the state, columns and request, it gives the same object
 * as the client getter while both read the same values.
 */
export interface TableStoreMethods<TDef extends AnyTableDef> {
  /** Every feature's state, by name. The same object until a slice changes. */
  getState(this: void): StateOf<TDef>;
  getServerState(this: void): StateOf<TDef>;
  /** One feature's state. Throws `feature:unknown` for a name with no state. */
  getFeatureState<K extends keyof StateOf<TDef> & string>(this: void, name: K): StateOf<TDef>[K];
  getServerFeatureState<K extends keyof StateOf<TDef> & string>(this: void, name: K): StateOf<TDef>[K];
  subscribeFeature(this: void, name: keyof StateOf<TDef> & string, listener: () => void): () => void;
  subscribeState(this: void, listener: () => void): () => void;
  /**
   * The part of a keyed feature's state for one key: a row id, a column id
   * or a `cellKey`. Throws `feature:unkeyed` for a feature that isn't keyed,
   * and `feature:unknown` for a name the table has no feature for. The other
   * keyed reads and subscriptions throw the same. Given the feature's factory,
   * it has the type `keyedRead` returns. Given a name, it is `unknown`.
   */
  getKeyedState<F extends AnyFeatureFactory>(this: void, feature: F, key: string): FeatureKeyedOf<ReturnType<F>>;
  getKeyedState(this: void, feature: string, key: string): unknown;
  getServerKeyedState<F extends AnyFeatureFactory>(this: void, feature: F, key: string): FeatureKeyedOf<ReturnType<F>>;
  getServerKeyedState(this: void, feature: string, key: string): unknown;
  /** Calls `listener` when the part for `key` changes, and not for other keys. */
  subscribeKeyed(this: void, feature: string, key: string, listener: () => void): () => void;
  subscribeRow(this: void, feature: string, rowId: string, listener: () => void): () => void;
  subscribeColumn(this: void, feature: string, columnId: string, listener: () => void): () => void;
  subscribeCell(this: void, feature: string, rowId: string, columnId: string, listener: () => void): () => void;
  /** The columns after the column pipeline. The same object until a column stage's state or `omitColumns` changes. */
  getColumns(this: void): ColumnPipelineResult<RowOf<TDef>>;
  getServerColumns(this: void): ColumnPipelineResult<RowOf<TDef>>;
  subscribeColumns(this: void, listener: () => void): () => void;
  /**
   * What to send the server. The same object until `getRequestKey()` changes,
   * as it does when `omitColumns` adds or drops a column `remoteSorting()` sorts by.
   */
  getRequest(this: void): RequestOf<TDef>;
  getServerRequest(this: void): RequestOf<TDef>;
  /** The request as a string, with keys sorted, for a fetch cache key. */
  getRequestKey(this: void): string;
  getServerRequestKey(this: void): string;
  subscribeRequest(this: void, listener: () => void): () => void;
  /** The rows to show for `data`. Memoized: the same data and state give the same view. */
  computeRows(this: void, data: readonly RowOf<TDef>[], options?: TableRowsOptions): TableRowsView<RowOf<TDef>>;
  /**
   * The rows a server render shows for `data`. It reads each owner's server
   * snapshot, and calls `get` only on an owner that has none. Rows that match
   * those from `computeRows` are the same objects.
   */
  computeServerRows(this: void, data: readonly RowOf<TDef>[], options?: TableRowsOptions): TableRowsView<RowOf<TDef>>;
  /**
   * Takes new options from a render. It wakes no listeners, so it is safe to
   * call during render; call `flush` once the render commits. `bind` only
   * updates controlled slices, but must list every bound slice: each keeps its
   * owner for the table's life, and one that gains, loses or changes the kind
   * of its owner throws `bind:owner`. Leaving `bind` out changes no binding.
   */
  updateOptions(this: void, next: TableStoreUpdate<TDef>): void;
  /** Runs the listeners that changes queued. */
  flush(this: void): void;
  /**
   * Runs `fn` and holds listeners until it returns. Every command in it still
   * calls the owner of the state it writes, so two commands can add two
   * history entries. Use `transaction` to give each owner one call. Commands
   * run in order, so call `setPage` after a filter or sort, which go back to
   * the first page. An error in `fn`, or in an updater passed to a command,
   * undoes no earlier write.
   */
  batch<T>(this: void, fn: () => T): T;
  /**
   * Runs `fn` as `batch` does, and also holds the writes to state the app
   * owns. When `fn` ends, each owner gets its writes in at most one call, and
   * features bound as one group share it:
   *
   * ```ts
   * table.transaction(() => {
   *   table.pagination.setCursor(cursor);
   *   table.pagination.setPage(page);
   * }, { replace: true });
   * ```
   *
   * The owner gets `options` as the second argument of `set`,
   * `onStateChange` or `onWrite`. Without `options` it gets no second argument.
   *
   * - Commands run in order, so call `setPage` after a filter or sort, which
   *   go back to the first page.
   * - In `fn`, the table reads table-owned and external state with the writes
   *   made so far. Controlled state keeps its old value until its owner
   *   changes it, as in `batch`. An external store you read directly has
   *   nothing new yet.
   * - An error in `fn` undoes nothing. The owners get the writes made before it.
   * - A transaction inside another joins it, and the outer one's `options` count.
   * - `fn` must be synchronous. Writes after an `await` go out one by one.
   */
  transaction<T>(this: void, fn: () => T, options?: TransactionOptions): T;
}

/** A running table: the table type, with state, subscriptions and derived views. */
export type TableStore<TDef extends AnyTableDef> = Table<RowOf<TDef>, FeaturesOf<TDef>, TDef> & TableStoreMethods<TDef>;

type Values = Readonly<Record<string, unknown>>;
/** `TableStoreOptions` with the bindings untyped. The coordinator takes any object, since every binding is optional. */
interface Options {
  readonly bind?: object;
  readonly initialState?: object;
  readonly omitColumns?: ReadonlySet<string> | readonly string[];
  readonly meta?: Readonly<Record<string, unknown>>;
}
type Read = (name: string) => unknown;

const resolve = (updater: unknown, prev: unknown): unknown =>
  // A slice whose value is itself a function can't be set with a plain value, as with React's setState.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  typeof updater === "function" ? (updater as (prev: unknown) => unknown)(prev) : updater;

/** Which snapshot a getter reads: what the client shows now, or what a server render shows. */
type Side = "client" | "server";

/**
 * Caches `compute` for each side until that side's `deps` change. A side
 * whose deps match the other side's takes its value, so hydration doesn't see
 * a change where there is none. It only looks at what the other side has
 * cached, since an owner's client `get` may not work on a server.
 */
const memo = <T>(compute: (deps: readonly unknown[]) => T): ((side: Side, deps: readonly unknown[]) => T) => {
  const cached: { [S in Side]?: { readonly deps: readonly unknown[]; readonly value: T } } = {};
  return (side, deps) => {
    const own = cached[side];
    if (own && sameList(deps, own.deps)) return own.value;
    const other = cached[side === "client" ? "server" : "client"];
    const value = other && sameList(deps, other.deps) ? other.value : compute(deps);
    cached[side] = { deps, value };
    return value;
  };
};

/**
 * Makes the store for a table definition. Creating it calls each feature's
 * `api` and `normalize`, and nothing that reaches an owner of bound state.
 * Throws `feature:reserved` when a feature with an API has the name of a
 * store member, such as `batch` or `transaction`, and `feature:unknown` for an
 * `initialState` key that names no feature.
 */
export function createTableStore<TDef extends AnyTableDef>(def: TDef, ...[options]: TableOptionsArgs<TDef>): TableStore<TDef> {
  // The store works on state by feature name with values left unknown. The
  // public types tie each name to its feature's state.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return run(def, options ?? {}) as unknown as TableStore<TDef>;
}

interface Keyed {
  readonly store: KeyedStore<string, unknown>;
  readonly read: (state: unknown, key: string) => unknown;
  count: number;
  off: (() => void) | undefined;
}

function run(def: AnyTableDef, options: Options) {
  const features = def.resolvedFeatures.ordered;
  const statefulNames = features.filter((feature) => feature.def.state).map((feature) => feature.name);
  const stateful = new Set(statefulNames);
  const columnFeatures = features.filter((feature) => feature.def.columnStage);
  const requestFeatures = features.filter((feature) => feature.def.request);

  // The app's `initialState`, by feature name. It wins over the feature's own `initial`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const given = def.initialState as Values;

  /** Runs the feature's `normalize`, if it has one, on `raw`. */
  const fix = (name: string, raw: unknown): unknown => {
    const feature = def.resolvedFeatures.byName.get(name);
    const seam = feature?.def.state;
    return seam?.normalize ? seam.normalize(raw, def.columns, feature?.options, given[name]) : raw;
  };

  /** Each slice's `normalize`, keeping the last result so a value fixed once stays the same object across server and client. */
  const fixers = new Map<string, (side: Side, deps: readonly unknown[]) => unknown>();
  for (const { name, options: featureOptions, def: seams } of features) {
    const runFix = seams.state?.normalize;
    if (runFix) fixers.set(name, memo(([raw]) => runFix(raw, def.columns, featureOptions, given[name])));
  }
  const normalize = (name: string, raw: unknown, side: Side = "client"): unknown => {
    const runFix = fixers.get(name);
    return runFix ? runFix(side, [raw]) : raw;
  };

  // Comparing an owner's old and new values in the cache `read` uses would push out the value it holds, and `read` would then return a new object for the same state.
  const ownedCache = new Map<string, readonly [raw: unknown, value: unknown]>();
  const normalizeOwned = (name: string, raw: unknown): unknown => {
    const hit = ownedCache.get(name);
    if (hit && Object.is(hit[0], raw)) return hit[1];
    const value = fix(name, raw);
    ownedCache.set(name, [raw, value]);
    return value;
  };

  /**
   * The value to write after `prev`, normalized so an owner never stores ids
   * the table would drop on read. It skips the read cache: a controlled owner
   * may reject the write, and the next read must still return the same object.
   */
  const outgoing = (name: string, next: unknown, prev: unknown): unknown => (Object.is(next, prev) ? prev : fix(name, next));

  // An `initialState` key is a feature name.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const seeds = (options.initialState ?? {}) as Values;
  for (const name of Object.keys(seeds)) {
    if (!def.resolvedFeatures.byName.has(name)) throw new Error(problem("feature:unknown", name));
  }
  /** What each slice's `reset()` goes back to. */
  const defaults: Record<string, unknown> = {};
  /** What each slice starts from: this table's `initialState`, or the default. */
  const initial: Record<string, unknown> = {};
  for (const feature of features) {
    const seam = feature.def.state;
    if (!seam) continue;
    const seed = seeds[feature.name];
    defaults[feature.name] = normalize(feature.name, startingState(feature, seam, given[feature.name]));
    initial[feature.name] = seed === undefined ? defaults[feature.name] : normalize(feature.name, startingState(feature, seam, seed));
  }

  /**
   * Adds to `patch` each other feature's answer to a rows effect, as its
   * `onRowsEffect` gives it. When the patch already updates that feature,
   * the answer starts from the update.
   */
  const answer = (effect: RowsEffect, source: string, patch: Record<string, unknown>) => {
    for (const other of features) {
      const react = other.def.state?.onRowsEffect;
      if (!react || other.name === source) continue;
      const own = patch[other.name];
      const ctx = { options: other.options, columns: baseColumns(), source };
      patch[other.name] = (prev: unknown) => {
        const base = own === undefined ? normalize(other.name, prev) : resolve(own, prev);
        return outgoing(other.name, react(effect, base, ctx), base);
      };
    }
  };

  /**
   * Answers an owner that changed its slices itself, such as the URL on a
   * back button, as the table answers its own write of them: a new filter
   * clears "all matching" and goes back to the first page, and a new sort
   * only goes back to the first page. When several slices change at once, the
   * strongest effect wins. A slice counts as
   * changed only when its normalized value reads differently, so an owner
   * that hands over a fresh but equal object, or adds only entries that
   * `normalize` drops, changes nothing.
   */
  const onOwnerChange = (changes: readonly OwnerChange<Values>[]): Record<string, unknown> | undefined => {
    let effect: RowsEffect = "none";
    let source = "";
    for (const { feature, prev, next } of changes) {
      const own = def.resolvedFeatures.byName.get(feature)?.def.state?.rowsEffect ?? "view";
      if (effectRank[own] <= effectRank[effect]) continue;
      if (isSameValue(normalizeOwned(feature, prev), normalizeOwned(feature, next))) continue;
      effect = own;
      source = feature;
    }
    if (effect === "none") return undefined;
    const patch: Record<string, unknown> = {};
    answer(effect, source, patch);
    return patch;
  };

  const cells = createCells();
  const [replace, listen] = cells;
  const coordinator = createStateCoordinator<Values>({
    initial,
    bindings: options.bind ?? {},
    cells,
    onOwnerChange,
    isSameValue,
  });
  const read: Read = (name) => normalize(name, coordinator.getSnapshot(name));
  const readServer: Read = (name) => normalize(name, coordinator.getServerSnapshot(name), "server");

  let meta = Object.freeze({ ...options.meta });
  // The cell holds the omitted ids, so a change wakes column listeners on the next flush.
  const omitCell = createCell<ReadonlySet<string>>(new Set(options.omitColumns));
  const allowedColumns = memo((): readonly ColumnInfo[] => Object.freeze(def.columns.filter((column) => !omitCell.snapshot.has(column.id))));
  const baseColumns = () => allowedColumns("client", [omitCell.snapshot]);

  const columnSteps = (readSlice: Read): readonly ColumnStep[] =>
    columnFeatures.flatMap(({ name, options: featureOptions, def: { columnStage } }) =>
      columnStage ? [(columns) => columnStage(columns, readSlice(name), featureOptions)] : [],
    );

  const stateOf = memo((values) => {
    const result: Record<string, unknown> = {};
    statefulNames.forEach((name, i) => (result[name] = values[i]));
    return Object.freeze(result);
  });
  // The deps are the omitted ids, then each column feature's slice in order.
  const columnsOf = memo(([, ...slices]) =>
    computeColumns(
      def.columns,
      omitCell.snapshot,
      columnSteps((name) => slices[columnFeatures.findIndex((feature) => feature.name === name)]),
    ),
  );
  const requests: { [S in Side]?: { readonly value: Values; readonly key: string } } = {};
  // The deps are the allowed columns, then each request feature's slice in order.
  const requestOf = memo(([, ...slices]) => {
    const value: Record<string, unknown> = {};
    requestFeatures.forEach((feature, i) => {
      const make = feature.def.request;
      if (make) value[feature.name] = make(slices[i], feature.options, baseColumns());
    });
    return { value: Object.freeze(value), key: stableStringify(value) };
  });

  /** The state, columns and request, derived from one side's way of reading slices. */
  const derive = (side: Side, readSlice: Read) => ({
    state: () => stateOf(side, statefulNames.map(readSlice)),
    columns: () => columnsOf(side, [omitCell.snapshot, ...columnFeatures.map((feature) => readSlice(feature.name))]),
    request: () => {
      const next = requestOf(side, [baseColumns(), ...requestFeatures.map((feature) => readSlice(feature.name))]);
      // Slices that differ can still make the same request, so the key decides, on this side first and then across.
      const same = [requests[side], requests.client, requests.server].find((last) => last?.key === next.key);
      return (requests[side] = same ?? next);
    },
  });
  const client = derive("client", read);
  const server = derive("server", readServer);

  /**
   * Writes `updates` for `source` in one patch. Unless the write's rows
   * effect is `"none"` or no updated state changes, every other feature with
   * `onRowsEffect` adds its update to the same patch, so each owner hears once.
   */
  const write = (source: AnyFeature, updates: Values, writeOptions: WriteOptions | undefined) => {
    const effect = writeOptions?.rowsEffect ?? source.def.state?.rowsEffect ?? "view";
    const patch: Record<string, unknown> = {};
    let changed = false;
    for (const name of Object.keys(updates)) {
      const updater = updates[name];
      const apply = (prev: unknown) => outgoing(name, resolve(updater, prev), prev);
      patch[name] = (prev: unknown) => apply(normalize(name, prev));
      if (effect === "none" || changed) continue;
      const now = read(name);
      changed = !Object.is(apply(now), now);
    }
    // Only the answer is skipped. A controlled owner may hold queued updates
    // `read` can't see, so the write itself must still reach it.
    if (changed) answer(effect, source.name, patch);
    coordinator.applyPatch(patch);
  };

  const apis: Record<string, unknown> = {};
  for (const feature of features) {
    const { name, def: seams } = feature;
    if (!seams.api) continue;
    apis[name] = seams.api({
      name,
      options: feature.options,
      initial: defaults[name],
      getState: () => read(name),
      setState: (updater, writeOptions) => write(feature, { [name]: updater }, writeOptions),
      patch: (updates, writeOptions) => write(feature, updates, writeOptions),
      columns: baseColumns,
      definedColumns: () => def.columns,
      visibleColumns: (state) =>
        computeColumns(
          def.columns,
          omitCell.snapshot,
          columnSteps((other) => (other === name ? state : read(other))),
        ).visibleColumns,
      getFeatureState: read,
    });
  }

  const keyed = new Map<string, Keyed>();
  for (const feature of features) {
    const seam = feature.def.state;
    const keyedRead = seam?.keyedRead;
    if (!seam?.keyed || !keyedRead) continue;
    const name = feature.name;
    keyed.set(name, {
      store: createKeyedCells(cells, (key) => keyedRead(read(name), key)),
      read: keyedRead,
      count: 0,
      off: undefined,
    });
  }
  const keyedOf = (name: string) => {
    const entry = keyed.get(name);
    if (!entry) throw new Error(problem(def.resolvedFeatures.featureNames.has(name) ? "feature:unkeyed" : "feature:unknown", name));
    return entry;
  };
  const subscribeKeyed = (name: string, key: string, listener: () => void) => {
    const entry = keyedOf(name);
    // One slice listener per keyed feature re-reads the keys that have listeners.
    // It always wakes: a key added mid-batch holds the slice as it was then, so
    // it needs the re-read even when the batch puts the slice back.
    if (entry.count++ === 0) entry.off = coordinator.subscribe(name, entry.store.notifyAll, true);
    const unlisten = entry.store.subscribe(key, listener);
    let active = true;
    return () => {
      if (!active) return;
      active = false;
      unlisten();
      if (--entry.count === 0) {
        entry.off?.();
        entry.off = undefined;
      }
    };
  };

  /**
   * Calls `listener` when `value()` changes. It listens to the slices named
   * and, with `omit`, to the omitted ids, and checks the value each time one
   * of them changes, so a listener wakes once however many changed.
   */
  const watch = (names: readonly string[], value: () => unknown, listener: () => void, omit = false) => {
    let seen: unknown;
    const check = () => {
      const next = value();
      if (Object.is(next, seen)) return;
      seen = next;
      listener();
    };
    const offs = names.map((name) => coordinator.subscribe(name, check));
    if (omit) offs.push(listen(omitCell, check));
    // Read after subscribing: the first subscription pulls the owners' current values.
    seen = value();
    return () => offs.forEach((off) => off());
  };

  const known = (name: string) => {
    if (!stateful.has(name)) throw new Error(problem("feature:unknown", name));
    return name;
  };

  const rows = createRowPipeline(
    // `getRowId` takes the definition's row type, which the store's public types carry.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    def as unknown as RowPipelineDef<unknown>,
    read,
  );
  const requestKey = () => client.request().key;
  const serverRequestKey = () => server.request().key;

  const members = {
    def,
    featureNames: def.resolvedFeatures.featureNames,
    get meta() {
      return meta;
    },
    getState: client.state,
    getServerState: server.state,
    getFeatureState: (name: string) => read(known(name)),
    getServerFeatureState: (name: string) => readServer(known(name)),
    subscribeFeature: (name: string, listener: () => void) => coordinator.subscribe(known(name), listener),
    subscribeState: (listener: () => void) => watch(statefulNames, client.state, listener),
    getKeyedState: (feature: string | FeatureFactoryLike, key: string) => keyedOf(nameOf(feature)).store.get(key),
    getServerKeyedState: (feature: string | FeatureFactoryLike, key: string) => {
      const name = nameOf(feature);
      return keyedOf(name).read(readServer(name), key);
    },
    subscribeKeyed,
    subscribeRow: (name: string, rowId: string, listener: () => void) => subscribeKeyed(name, rowId, listener),
    subscribeColumn: (name: string, columnId: string, listener: () => void) => subscribeKeyed(name, columnId, listener),
    subscribeCell: (name: string, rowId: string, columnId: string, listener: () => void) =>
      subscribeKeyed(name, cellKey(rowId, columnId), listener),
    getColumns: client.columns,
    getServerColumns: server.columns,
    subscribeColumns: (listener: () => void) =>
      watch(
        columnFeatures.map((feature) => feature.name),
        client.columns,
        listener,
        true,
      ),
    getRequest: () => client.request().value,
    getServerRequest: () => server.request().value,
    getRequestKey: requestKey,
    getServerRequestKey: serverRequestKey,
    subscribeRequest: (listener: () => void) =>
      watch(
        requestFeatures.map((feature) => feature.name),
        () => client.request().value,
        listener,
        true,
      ),
    computeRows: (data: readonly unknown[], rowsOptions?: TableRowsOptions) => rows(data, baseColumns(), rowsOptions, requestKey),
    // One pipeline serves both, so rows keep their identity when a page moves
    // from the server's state to the client's after hydration.
    computeServerRows: (data: readonly unknown[], rowsOptions?: TableRowsOptions) =>
      rows(data, baseColumns(), rowsOptions, serverRequestKey, readServer),
    updateOptions: (next: Options) => {
      if (next.bind) coordinator.updateControlled(next.bind);
      if (next.meta) meta = Object.freeze({ ...next.meta });
      if (next.omitColumns) {
        const omit = new Set(next.omitColumns);
        const prev = omitCell.snapshot;
        if (omit.size !== prev.size || [...omit].some((id) => !prev.has(id))) replace(omitCell, omit);
      }
    },
    flush: coordinator.flush,
    batch: coordinator.batch,
    transaction: coordinator.transaction,
  };
  const reserved = new Set(Object.keys(members));
  for (const name of Object.keys(apis)) {
    if (reserved.has(name)) throw new Error(problem("feature:reserved", name));
  }
  // The check is here and not in `countSubscriptions`, so a production build drops the call and its module.
  if (typeof process !== "undefined" && process.env.NODE_ENV !== "production") countSubscriptions(members);
  // The APIs go onto the members, since spreading the members would read `meta` once and freeze that value.
  return Object.freeze(Object.assign(members, apis));
}
