import {
  cellKey,
  computeHeaderGroups,
  createTableStore,
  rowStagesOf,
  type AnyFeatureFactory,
  type AnyTableDef,
  type ColumnPipelineResult,
  type ColumnView,
  type FeatureFactoryLike,
  type FeatureKeyedOf,
  type HeaderGroup,
  type HeaderGroupsOptions,
  type KeyedScope,
  type RowOf,
  type RequestOf,
  type StateOf,
  type Table,
  type TableOptionsArgs,
  type TableRowsOptions,
  type TableRowsView,
  type TableStore,
  type TableStoreOptions,
} from "@lunarhue/table-core";
import { isServer } from "@solidjs/web";
import { createEffect, createMemo, createSignal, getOwner, isHydrating, onCleanup, untrack, type Accessor } from "solid-js";
import {
  followOptions,
  isStateful,
  keyedReader,
  keyedScope,
  nameOf,
  nothing,
  optionsOf,
  reader,
  selected,
  storeOf,
  type AnyTable,
  type FeatureKey,
  type Key,
  type Store,
} from "./store.js";

type Meta = Readonly<Record<string, unknown>>;

/** Each table's `meta` as `createTable` reads it from its options. The store doesn't announce meta. */
const metas = new WeakMap<Store, Accessor<Meta>>();

/** True when two meta objects have the same keys with the same values. */
const sameMeta = (a: Meta, b: Meta): boolean => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && Object.is(a[key], b[key]));
};

const noBindings = Object.freeze({});
/** What `createTable` takes: options, or an accessor of them, which the table follows. */
export type CreateTableOptions<TDef extends AnyTableDef> =
  | TableStoreOptions<TDef>
  // An accessor may give nothing only where the options themselves may be left out.
  | Accessor<TableStoreOptions<TDef> | TableOptionsArgs<TDef, never>[0]>;

/**
 * Makes the table for a definition, once. It holds no Solid state: read
 * state with the other primitives.
 *
 * `options` may be an accessor, or an object with getters such as a
 * component's props. Each time it changes, the table takes the new `bind`
 * (controlled slices only: each slice keeps its owner for the table's life,
 * and binding or unbinding one later throws `bind:owner`),
 * `omitColumns` (leaving it out shows every column again) and `meta`. A Solid
 * store given as `omitColumns` or `meta` may also change in place. When
 * one write changes both the options and the data, readers see both changes
 * at once. `initialState` is read when the table is made and never again.
 * On the server, and with no owner, the table takes the first
 * options only.
 */
export function createTable<TDef extends AnyTableDef>(
  def: TDef,
  ...args: TableOptionsArgs<TDef, CreateTableOptions<TDef>>
): TableStore<TDef> {
  const options = args[0];
  const resolve = typeof options === "function" ? options : () => options;
  // The store reads the options' getters as it's made, so making it is
  // untracked too: the memo below follows them, and Solid's dev build would
  // warn that they never update.
  const table = untrack(() =>
    // `args` was checked against `def`, and resolving an accessor keeps that, which TypeScript can't follow through the conditional type.
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    createTableStore(def, ...([resolve()] as unknown as TableOptionsArgs<TDef>)),
  );
  if (isServer || getOwner() === null || options === undefined) return table;
  const store = storeOf(table);
  let first = true;
  // One write can change these options and the app's data. An effect would
  // apply them after the rows had already been computed, so a memo does, and
  // every reader reads it before the store. `equals` is off because the memo's
  // value says nothing about what changed in the store.
  const applied = createMemo(
    () => {
      const next = resolve();
      // Each read tracks, so a getter in `options` is followed as an accessor is.
      // `updateOptions` skips a missing `bind`, which would leave a controlled
      // slice frozen on its last state. Empty bindings make it throw instead.
      const bind = next?.bind ?? noBindings;
      // The copies read every entry here, where reads track, so a change made
      // in place to a Solid store is followed too.
      const omitColumns = [...(next?.omitColumns ?? [])];
      const meta = { ...next?.meta };
      if (first) {
        // The store was made with these.
        first = false;
        return;
      }
      untrack(() =>
        table.updateOptions({
          omitColumns,
          bind,
          ...(sameMeta(store.meta, meta) ? {} : { meta }),
        }),
      );
    },
    { equals: false, transparent: true },
  );
  followOptions(store, applied);
  metas.set(store, createMemo(() => (applied(), store.meta), { transparent: true }));
  // Listeners may write to the app's signals, which a memo must not do.
  createEffect(applied, () => table.flush(), { defer: true, transparent: true });
  return table;
}

/** The table's `meta`, following the options `createTable` reads. */
export function createTableMeta<TTable extends AnyTable>(table: TTable): Accessor<TTable["meta"]>;
export function createTableMeta(table: AnyTable): Accessor<Meta> {
  const store = storeOf(table);
  return metas.get(store) ?? (() => store.meta);
}

/**
 * `options` with the page size from pagination's state, when the table has
 * pagination and `options` gives none. `read` is the store's client or server
 * read, whichever the rows are computed from.
 */
const withPageSize = (
  store: Store,
  options: TableRowsOptions | undefined,
  read: (name: string) => unknown,
): TableRowsOptions | undefined => {
  if (options?.pageSize !== undefined || !isStateful(store, "pagination")) return options;
  const state = read("pagination");
  const pageSize = typeof state === "object" && state !== null && "pageSize" in state ? state.pageSize : undefined;
  return typeof pageSize === "number" ? { ...options, pageSize } : options;
};

/** The ids of the columns the app didn't omit, which is all the row stages see of the columns. */
const columnIds = (store: Store): ReadonlySet<string> => new Set(store.getColumns().allColumns.map((column) => column.id));

const sameIds = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((id) => b.has(id));

/**
 * Subscribes to what the rows depend on: the slices the row stages read,
 * pagination's slice for the page size, the omitted columns, and, with
 * `withRequest`, the request. Writes to anything else, such as selection or
 * column visibility, call nothing.
 */
function subscribeRows(store: Store, withRequest: boolean, listener: () => void): () => void {
  const names = new Set<string>(["pagination"]);
  for (const feature of store.def.resolvedFeatures.ordered) {
    for (const stage of rowStagesOf(feature)) {
      names.add(feature.name);
      for (const name of stage.reads ?? []) names.add(name);
    }
  }
  const offs = [...names].filter((name) => isStateful(store, name)).map((name) => store.subscribeFeature(name, listener));
  let ids = columnIds(store);
  offs.push(
    store.subscribeColumns(() => {
      const next = columnIds(store);
      if (sameIds(next, ids)) return;
      ids = next;
      listener();
    }),
  );
  if (withRequest) offs.push(store.subscribeRequest(listener));
  return () => offs.forEach((off) => off());
}

/** What `createTableRows` takes besides the data: options, or an accessor of them. */
export type RowsOptions = TableRowsOptions | Accessor<TableRowsOptions | undefined>;

/**
 * The rows to show for `data`, with their counts, as a memo. The data stays
 * with the app, outside the table. The memo runs again only when the data,
 * the options or a slice a row stage reads changes: a write the row stages
 * don't read, such as a selection or column visibility change, doesn't run
 * it. With pagination installed, the page size comes from the table's state
 * unless the options give one, so `pageCount` is set. While hydrating it
 * starts from the server's rows, so the markup matches, and catches up a
 * microtask later.
 *
 * Rows are cached by reference: a change needs a new array, and a changed row
 * needs a new object. A `createStore` array keeps its identity when it
 * mutates, so pass `() => deep(data)`, with `deep` from `solid-js`, not
 * `() => data`.
 */
export function createTableRows<TRow>(
  table: Table<TRow>,
  data: Accessor<readonly NoInfer<TRow>[]>,
  options?: RowsOptions,
): Accessor<TableRowsView<TRow>>;
/** As above, for a component generic over the definition, `<TDef extends AnyTableDef>`. */
export function createTableRows<TDef extends AnyTableDef>(
  table: Table<RowOf<TDef>, readonly [], TDef>,
  data: Accessor<readonly NoInfer<RowOf<TDef>>[]>,
  options?: RowsOptions,
): Accessor<TableRowsView<RowOf<TDef>>>;
export function createTableRows(
  table: AnyTable,
  data: Accessor<readonly unknown[]>,
  options?: RowsOptions,
): Accessor<TableRowsView<unknown>> {
  const store = storeOf(table);
  const resolve = typeof options === "function" ? options : () => options;
  const compute = () => store.computeRows(data(), withPageSize(store, resolve(), store.getFeatureState));
  const computeServer = () => store.computeServerRows(data(), withPageSize(store, resolve(), store.getServerFeatureState));
  if (isServer) return computeServer;
  if (getOwner() === null) return compute;
  const [version, setVersion] = createSignal(0, { ownedWrite: true });
  const bump = () => setVersion((n) => n + 1);
  const withRequest = createMemo(() => resolve()?.requestKey !== undefined, { transparent: true });
  const subscribed = createMemo(() => {
    onCleanup(subscribeRows(store, withRequest(), bump));
    return true;
  }, { transparent: true });
  const applied = optionsOf(store);
  let live = !isHydrating();
  if (!live) {
    queueMicrotask(() => {
      live = true;
      bump();
    });
  }
  return createMemo(() => {
    applied();
    subscribed();
    version();
    return live ? compute() : computeServer();
  }, { transparent: true });
}

/**
 * What to send the server: the request of each installed feature with a
 * `request` seam, by name. It is the same object until a value in it
 * changes, so it can key a fetch.
 */
export function createTableRequest<TDef extends AnyTableDef>(table: Table<RowOf<TDef>, readonly [], TDef>): Accessor<RequestOf<TDef>> {
  const store = storeOf(table);
  // The store makes the request from the definition's features.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return reader(store, store.getRequest, store.getServerRequest, store.subscribeRequest) as Accessor<RequestOf<TDef>>;
}

/**
 * `createTableRequest`'s value as a string, for keying a fetch: what
 * `table.getRequestKey()` returns. It changes only when a value in the
 * request does. Return it with the rows and pass it to `createTableRows` as
 * `requestKey`, and `isStale` tells when the rows answer an older request.
 */
export function createTableRequestKey(table: AnyTable): Accessor<string> {
  const store = storeOf(table);
  return reader(store, store.getRequestKey, store.getServerRequestKey, store.subscribeRequest);
}

const columnsOf = (table: AnyTable): Accessor<ColumnPipelineResult<unknown>> => {
  const store = storeOf(table);
  return reader(store, store.getColumns, store.getServerColumns, store.subscribeColumns);
};

const pickVisible = (columns: ColumnPipelineResult<unknown>) => columns.visibleColumns;
const pickAll = (columns: ColumnPipelineResult<unknown>) => columns.allColumns;

/**
 * The header rows over the shown columns. Changes when columns are hidden, moved, pinned, resized or omitted.
 * Each change makes new objects, so key `<For>` by `id` for the groups and for their headers.
 *
 * `{ splitZones: true }` ends a group's cell at the edge of a pinned zone, for `pinStyle`. The option may
 * be a getter, which the accessor follows.
 */
export function createHeaderGroups<TRow>(table: Table<TRow>, options?: HeaderGroupsOptions): Accessor<readonly HeaderGroup<TRow>[]> {
  const ids = storeOf(table).def.columns.map((column) => column.id);
  const pick = (columns: ColumnPipelineResult<unknown>) =>
    options?.splitZones ? computeHeaderGroups(columns.visibleColumns, ids, options) : columns.headerGroups;
  // The columns are the definition's, of rows `TRow`.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return selected(columnsOf(table), pick) as Accessor<readonly HeaderGroup<TRow>[]>;
}

/** The shown columns, start zone first. */
export function createVisibleColumns<TRow>(table: Table<TRow>): Accessor<readonly ColumnView<TRow>[]> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return selected(columnsOf(table), pickVisible) as Accessor<readonly ColumnView<TRow>[]>;
}

/** Every column the app didn't omit, shown or hidden, as a column menu lists them. */
export function createAllColumns<TRow>(table: Table<TRow>): Accessor<readonly ColumnView<TRow>[]> {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return selected(columnsOf(table), pickAll) as Accessor<readonly ColumnView<TRow>[]>;
}

/**
 * One feature's state. Typed when the table's definition is known and has
 * the feature. A table without it, as a generic component may get, gives an
 * accessor of `undefined` that never changes.
 */
export function createFeatureState<TDef extends AnyTableDef, K extends keyof StateOf<TDef> & string>(
  table: Table<RowOf<TDef>, readonly [], TDef>,
  name: K | FeatureFactoryLike<K>,
): Accessor<StateOf<TDef>[K]>;
export function createFeatureState(table: AnyTable, name: FeatureKey): Accessor<unknown>;
export function createFeatureState(table: AnyTable, feature: FeatureKey): Accessor<unknown> {
  const store = storeOf(table);
  const name = nameOf(feature);
  if (!isStateful(store, name)) return nothing;
  return reader(
    store,
    () => store.getFeatureState(name),
    () => store.getServerFeatureState(name),
    (listener) => store.subscribeFeature(name, listener),
  );
}

const same = (part: unknown): unknown => part;

/** The part of a keyed feature's state for one key, picked by `select`. */
function keyedState(table: AnyTable, scope: KeyedScope, feature: FeatureKey, key: Key, select: (part: unknown) => unknown): Accessor<unknown> {
  const store = storeOf(table);
  const name = nameOf(feature);
  if (keyedScope(store, name) !== scope) return selected<undefined, unknown>(nothing, select);
  const pick = store.def.resolvedFeatures.byName.get(name)?.def.state?.keyedRead;
  const part = keyedReader(key, (k) =>
    reader(
      store,
      // The store's keyed parts wait for its flush, but its slices don't.
      () => (pick ? pick(store.getFeatureState(name), k) : store.getKeyedState(name, k)),
      () => store.getServerKeyedState(name, k),
      (listener) => store.subscribeKeyed(name, k, listener),
    ),
  );
  return select === same ? part : selected(part, select);
}

/**
 * The part of a row-keyed feature's state for one row, such as whether
 * selection has it. Only a write that changes this row's part wakes the
 * accessor's readers. `rowId` may be an accessor; the subscription follows
 * it. A feature the table lacks, or one not keyed by row, gives `undefined`.
 *
 * Pass the feature's factory to type the part: `createRowState(table, id, selection)`
 * is `boolean | undefined`. Given a name, the part is `unknown`.
 */
export function createRowState<F extends AnyFeatureFactory>(
  table: AnyTable,
  rowId: Key,
  feature: F,
): Accessor<FeatureKeyedOf<ReturnType<F>> | undefined>;
export function createRowState<F extends AnyFeatureFactory, T>(
  table: AnyTable,
  rowId: Key,
  feature: F,
  select: (part: FeatureKeyedOf<ReturnType<F>> | undefined) => T,
): Accessor<T>;
export function createRowState(table: AnyTable, rowId: Key, feature: FeatureKey): Accessor<unknown>;
export function createRowState<T>(table: AnyTable, rowId: Key, feature: FeatureKey, select: (part: unknown) => T): Accessor<T>;
export function createRowState(table: AnyTable, rowId: Key, feature: FeatureKey, select: (part: unknown) => unknown = same): Accessor<unknown> {
  return keyedState(table, "row", feature, rowId, select);
}

/** As `createRowState`, for a column-keyed feature such as sorting: `createColumnState(table, "name", sorting)` gives the column's direction. */
export function createColumnState<F extends AnyFeatureFactory>(
  table: AnyTable,
  columnId: Key,
  feature: F,
): Accessor<FeatureKeyedOf<ReturnType<F>> | undefined>;
export function createColumnState<F extends AnyFeatureFactory, T>(
  table: AnyTable,
  columnId: Key,
  feature: F,
  select: (part: FeatureKeyedOf<ReturnType<F>> | undefined) => T,
): Accessor<T>;
export function createColumnState(table: AnyTable, columnId: Key, feature: FeatureKey): Accessor<unknown>;
export function createColumnState<T>(table: AnyTable, columnId: Key, feature: FeatureKey, select: (part: unknown) => T): Accessor<T>;
export function createColumnState(
  table: AnyTable,
  columnId: Key,
  feature: FeatureKey,
  select: (part: unknown) => unknown = same,
): Accessor<unknown> {
  return keyedState(table, "column", feature, columnId, select);
}

const valueOf = (key: Key): string => (typeof key === "string" ? key : key());

/** As `createRowState`, for a cell-keyed feature. */
export function createCellState<F extends AnyFeatureFactory>(
  table: AnyTable,
  rowId: Key,
  columnId: Key,
  feature: F,
): Accessor<FeatureKeyedOf<ReturnType<F>> | undefined>;
export function createCellState<F extends AnyFeatureFactory, T>(
  table: AnyTable,
  rowId: Key,
  columnId: Key,
  feature: F,
  select: (part: FeatureKeyedOf<ReturnType<F>> | undefined) => T,
): Accessor<T>;
export function createCellState(table: AnyTable, rowId: Key, columnId: Key, feature: FeatureKey): Accessor<unknown>;
export function createCellState<T>(
  table: AnyTable,
  rowId: Key,
  columnId: Key,
  feature: FeatureKey,
  select: (part: unknown) => T,
): Accessor<T>;
export function createCellState(
  table: AnyTable,
  rowId: Key,
  columnId: Key,
  feature: FeatureKey,
  select: (part: unknown) => unknown = same,
): Accessor<unknown> {
  const key = typeof rowId === "string" && typeof columnId === "string" ? cellKey(rowId, columnId) : () => cellKey(valueOf(rowId), valueOf(columnId));
  return keyedState(table, "cell", feature, key, select);
}
