import {
  bindGroup,
  resolveTableState,
  stableStringify,
  type AnyTableDef,
  type FeatureBindings,
  type NoCustomFeatures,
  type StateAdapter,
  type StateOf,
  type TransactionOptions,
} from "@lunarhue/table-core";
import { deep, runWithOwner, untrack, type Accessor } from "solid-js";
import { derived } from "./store.js";

// Connects a reusable `StateAdapter` (from `@lunarhue/table-core`) to Solid:
// derives normalized, reference-stable feature state from a reactive input
// accessor and returns `{ bind, state }` for `createTable(def, () => ({ bind: bind() }))`.

// A function callable with no arguments looks the same as an accessor at
// runtime, so the types only take one wrapped as `() => fn`.
type PlainExtra<TExtra> = TExtra extends () => unknown ? never : TExtra;

type ExtraOption<TExtra> = [TExtra] extends [void]
  ? { readonly extra?: never }
  : [unknown] extends [TExtra]
    ? { readonly extra?: TExtra | Accessor<TExtra> }
    : undefined extends TExtra
      ? { readonly extra?: PlainExtra<TExtra> | Accessor<TExtra> }
      : { readonly extra: PlainExtra<TExtra> | Accessor<TExtra> };

/** What `createTableBinding` takes besides the table definition and state adapter. */
export type CreateTableBindingOptions<TInput, TExtra, TOutput> = {
  /** Reactive accessor (or static value) of the external source to parse. */
  readonly input: TInput | Accessor<TInput>;
  /**
   * Receives each serialized update. Update `input` before this returns.
   * Otherwise the update stays pending for one microtask, and later writes
   * start from the old `input` and can drop it. See `createTableBinding` for
   * async routers.
   *
   * `options` is what `table.transaction` was given, such as
   * `{ replace: true }`. A write with none gets no second argument.
   */
  onWrite(this: void, output: TOutput, options?: TransactionOptions): void;
} & ExtraOption<TExtra>;

/** What `createTableBinding` returns. */
export interface SolidTableBindingResult<TDef extends AnyTableDef> {
  /** Reactive bindings accessor for `createTable(def, () => ({ bind: bind() }))`. */
  readonly bind: Accessor<FeatureBindings<StateOf<TDef> & object>>;
  /** Resolved normalized table state accessor. */
  readonly state: Accessor<StateOf<TDef>>;
}

type Values = Readonly<Record<string, unknown>>;

// Accessors take no arguments, so a function that declares some is itself the
// value `parse` and `serialize` want.
const isAccessor = (value: unknown): value is Accessor<unknown> => typeof value === "function" && value.length === 0;

const pick = (source: Values, keys: readonly string[]): Values => {
  const out: Record<string, unknown> = {};
  for (const key of keys) out[key] = detach(source[key]);
  return Object.freeze(out);
};

const isPlainObject = (value: unknown): value is Values => {
  if (value === null || typeof value !== "object") return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
};

/**
 * Replaces every Solid store inside `value` with a tracked snapshot. A store
 * proxy keeps its identity when a nested value changes, so a slice holding one
 * would always compare equal to itself, here and in core. A value with no
 * store in it comes back as the same object.
 */
const detach = (value: unknown): unknown => {
  if (Array.isArray(value)) {
    const plain: readonly unknown[] = deep(value);
    if (plain !== value) return plain;
    const items = plain.map(detach);
    return items.every((item, i) => Object.is(item, plain[i])) ? value : items;
  }
  if (value === null || typeof value !== "object") return value;
  const plain: unknown = deep(value);
  if (plain !== value || !isPlainObject(value)) return plain;
  const out: Record<string, unknown> = {};
  let changed = false;
  for (const key of Object.keys(value)) {
    out[key] = detach(value[key]);
    if (!Object.is(out[key], value[key])) changed = true;
  }
  return changed ? out : value;
};

const stabilize = (prev: Values | undefined, next: Values, keys: readonly string[]): Values => {
  if (!prev) return next;
  let changed = false;
  const out: Record<string, unknown> = {};
  for (const key of keys) {
    if (Object.is(prev[key], next[key]) || stableStringify(prev[key]) === stableStringify(next[key])) {
      out[key] = prev[key];
    } else {
      out[key] = next[key];
      changed = true;
    }
  }
  return changed ? Object.freeze(out) : prev;
};

/**
 * Binds the features an adapter manages (intersected with the stateful
 * features installed on `def`) to a reactive Solid source such as router
 * search params. On the server it subscribes to nothing and resolves once.
 *
 * Writes in one synchronous handler build on each other, and each calls
 * `onWrite`. Put them in `table.transaction` to get one call. A microtask then
 * clears the pending state, so a later write starts from `input` again. If an
 * async router still exposes the old search params, a sort drops the filter
 * set before it. Reads show the old values until `input` changes.
 *
 * For async navigation, pass a local signal as `input` and set it in `onWrite`
 * before navigating. Set it back to the router's search params when the latest
 * navigation fails or is cancelled, and on Back or Forward. Ignore the results
 * of superseded navigations.
 *
 * `extra` is a value or an accessor. `adapter.parse` and `adapter.serialize`
 * both get its current value. A function that declares parameters goes to them
 * as is. Wrap any other function as `extra: () => fn`, or it is called as an
 * accessor.
 */
export function createTableBinding<
  TDef extends AnyTableDef,
  const TFeatures extends readonly string[],
  TInput,
  TOutput,
  TExtra = undefined,
  TCustom extends Readonly<Record<string, unknown>> = NoCustomFeatures,
>(
  def: TDef,
  adapter: StateAdapter<TFeatures, TInput, TOutput, TExtra, TCustom>,
  options: CreateTableBindingOptions<TInput, TExtra, TOutput>,
): SolidTableBindingResult<TDef> {
  const activeFeatures = adapter.features.filter((name) => def.resolvedFeatures.byName.get(name)?.def.state !== undefined);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const defaults = pick(resolveTableState(def).state as Values, activeFeatures);

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const readInput: Accessor<TInput> = typeof options.input === "function" ? (options.input as Accessor<TInput>) : () => options.input as TInput;
  const rawExtra = "extra" in options ? options.extra : undefined;
  const readExtra: Accessor<unknown> = isAccessor(rawExtra) ? rawExtra : () => rawExtra;

  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const resolveErased = adapter.resolve as unknown as (d: TDef, i: TInput, e: unknown) => { readonly state: StateOf<TDef> };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const serializeErased = adapter.serialize as (s: Values, d: Values, e: unknown) => TOutput;
  const fullState = derived(() => resolveErased(def, readInput(), readExtra()).state);

  let prevGroup: Values | undefined;
  let inBatch: Values | undefined;
  const groupState = derived(() => {
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    const next = stabilize(prevGroup, pick(fullState() as Values, activeFeatures), activeFeatures);
    prevGroup = next;
    inBatch = undefined;
    return next;
  });

  const onStateChange = (updater: (prev: Values) => Values, ...writeOptions: readonly [TransactionOptions?]) => {
    const base = inBatch ?? untrack(groupState);
    const next = updater(base);
    if (next === base) return;
    inBatch = next;
    const output = serializeErased(next, defaults, untrack(readExtra));
    // Table writes can come from inside a component or computation where Solid forbids owned writes.
    runWithOwner(null, () => options.onWrite(output, ...writeOptions));
    // Drop `inBatch` after the current tick so a rejected write never sticks.
    queueMicrotask(() => {
      if (inBatch === next) inBatch = undefined;
    });
  };

  const bind = derived(
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion
    () => bindGroup(activeFeatures, { state: groupState(), onStateChange }) as FeatureBindings<StateOf<TDef> & object>,
  );

  return { bind, state: fullState };
}
