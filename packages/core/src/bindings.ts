import { createCell, createCells, type Cell, type Cells } from "./cells.js";
import { problem } from "./problem.js";

/** A new value, or a function from the current value to the new one. */
export type StateUpdater<T> = T | ((prev: T) => T);

/** What `transaction` takes besides the callback. */
export interface TransactionOptions {
  /**
   * Whether an owner that keeps history, such as the URL, should replace the
   * current entry instead of adding one. The table only passes it on.
   */
  readonly replace?: boolean | undefined;
}

/**
 * Feature state kept in a store the app owns: Zustand, local storage, anything
 * with get, set and subscribe. `get` must return the new value as soon as `set`
 * returns.
 *
 * A Solid 2 signal doesn't do that by itself, because it keeps its old value
 * until Solid flushes. Use a `ControlledBinding` for one. Calling `flush()` in
 * `set` works from an event handler, but in an effect callback it does nothing,
 * and in an action or `onSettled` it throws in development.
 *
 * Write `kind: "external"` in a binding you pass inline to `bind`. Without it,
 * TypeScript types the parameter of `set` only under
 * `exactOptionalPropertyTypes`, which `strict` doesn't turn on. Otherwise
 * `set: (next) => ...` is an implicit `any` (TS7006).
 *
 * `TNext` is what the table writes back, when that is narrower than what it
 * reads.
 */
export interface ExternalBinding<T, TNext = T> {
  /** Optional, and an external binding without it works the same. Set it so TypeScript infers the parameter of `set`. */
  readonly kind?: "external";
  /** Returns the value now. */
  readonly get: () => T;
  /** Returns the value a server render shows. Defaults to `get`. */
  readonly getServerSnapshot?: () => T;
  /**
   * Takes the next value. The table calls it only when the value changes, and
   * passes `options` only for a transaction that was given some.
   */
  readonly set: (next: TNext, options?: TransactionOptions) => void;
  /** Calls `listener` when the value may have changed. Returns the function that unsubscribes. */
  readonly subscribe: (listener: () => void) => () => void;
}

/**
 * Feature state a framework component owns, as React's `value` and `onChange`
 * props do. `onStateChange` always gets a function of the previous value, so
 * two commands in one event handler both land, as two `setState(prev => ...)`
 * calls do. `options` comes only from a transaction that was given some.
 *
 * `TNext` is what the updater returns, when that is narrower than what it
 * takes.
 */
export interface ControlledBinding<T, TNext = T> {
  readonly kind: "controlled";
  readonly state: T;
  readonly onStateChange: (updater: (prev: T) => TNext, options?: TransactionOptions) => void;
}

/** How one feature's state is owned outside the table. A feature with no binding lives in the table. */
export type FeatureBinding<T, TNext = T> = ExternalBinding<T, TNext> | ControlledBinding<T, TNext>;

/**
 * Several features in one external store, such as the URL. Pass the same
 * object for each feature it owns (or build it with `bindGroup`). A patch
 * that changes several of them calls `set` once, with all of them.
 */
export interface ExternalGroupBinding<TState extends object> {
  readonly kind: "group";
  get(this: void): TState;
  getServerSnapshot?(this: void): TState;
  /** Takes every feature in the group, changed or not. `options` comes only from a transaction that was given some. */
  set(this: void, next: TState, options?: TransactionOptions): void;
  subscribe(this: void, listener: () => void): () => void;
}

/** Several features one component owns, changed together through one `onStateChange` call. */
export interface ControlledGroupBinding<TState extends object> {
  readonly kind: "controlled-group";
  readonly state: TState;
  onStateChange(this: void, updater: (prev: TState) => TState, options?: TransactionOptions): void;
}

/** One owner for several features. */
export type GroupBinding<TState extends object> = ExternalGroupBinding<TState> | ControlledGroupBinding<TState>;

/** Input to `bindGroup` for a controlled group binding. */
export interface ControlledGroupInput<TState extends object> {
  readonly state: TState;
  onStateChange(this: void, updater: (prev: TState) => TState, options?: TransactionOptions): void;
}

/** Input to `bindGroup` for an external group binding. */
export interface ExternalGroupInput<TState extends object> {
  get(this: void): TState;
  getServerSnapshot?(this: void): TState;
  set(this: void, next: TState, options?: TransactionOptions): void;
  subscribe(this: void, listener: () => void): () => void;
}

/**
 * Binds several features to one shared owner (controlled or external),
 * returning a `FeatureBindings` map you can pass directly to `bind` or
 * spread alongside other owners.
 */
export function bindGroup<const TKeys extends readonly (keyof TState & string)[], TState extends object>(
  features: TKeys,
  binding: ControlledGroupInput<TState>,
): { readonly [K in TKeys[number]]: ControlledGroupBinding<TState> };
export function bindGroup<const TKeys extends readonly (keyof TState & string)[], TState extends object>(
  features: TKeys,
  binding: ExternalGroupInput<TState>,
): { readonly [K in TKeys[number]]: ExternalGroupBinding<TState> };
export function bindGroup<const TKeys extends readonly string[], TState extends object>(
  features: TKeys,
  binding: ControlledGroupInput<TState> | ExternalGroupInput<TState>,
): Readonly<Record<string, GroupBinding<TState>>> {
  const group: GroupBinding<TState> =
    "onStateChange" in binding
      ? { kind: "controlled-group", state: binding.state, onStateChange: binding.onStateChange }
      : {
          kind: "group",
          get: binding.get,
          ...(binding.getServerSnapshot ? { getServerSnapshot: binding.getServerSnapshot } : {}),
          set: binding.set,
          subscribe: binding.subscribe,
        };
  const out: Record<string, GroupBinding<TState>> = {};
  for (const name of features) out[name] = group;
  return out;
}

/**
 * The owner of each feature's state that the table doesn't keep. A group
 * binding appears under each feature it owns, and its value has at least
 * those features.
 */
export type FeatureBindings<TState extends object> = {
  readonly [K in keyof TState]?: FeatureBinding<TState[K]> | GroupBinding<{ readonly [P in K]: TState[P] }>;
};

/** Changes to some features' state, applied together. */
export type StatePatch<TState extends object> = { readonly [K in keyof TState]?: StateUpdater<TState[K]> };

/** One slice an owner changed on its own, with its value before and after. */
export interface OwnerChange<TState extends object> {
  readonly feature: keyof TState & string;
  readonly prev: unknown;
  readonly next: unknown;
}

/** What `createStateCoordinator` takes. */
export interface CoordinatorOptions<TState extends object> {
  /** Every feature's starting value. Features with a binding read their owner instead. */
  readonly initial: TState;
  readonly bindings?: FeatureBindings<TState>;
  /** The cells to keep feature snapshots in, so the coordinator shares batches with the rest of a table. */
  readonly cells?: Cells;
  /**
   * Called when an owner changes some of its slices itself, as when the URL
   * changes on a link or the back button, and not because of `applyPatch`.
   * Returns the patch to apply in answer, or nothing. The coordinator drops
   * the patch's slices that the same owner holds: the owner set those along
   * with the rest, so its values stand.
   */
  readonly onOwnerChange?: (changes: readonly OwnerChange<TState>[]) => StatePatch<TState> | undefined;
  /**
   * Whether a controlled owner's new value is the one the table wrote.
   * Defaults to `Object.is`. Pass a deeper comparison when an owner may
   * rebuild the value, as one that keeps it in the URL does.
   */
  readonly isSameValue?: (written: unknown, value: unknown) => boolean;
}

/** A table's state, feature by feature, whoever owns each one. */
export interface StateCoordinator<TState extends object> {
  readonly getSnapshot: <K extends keyof TState>(feature: K) => TState[K];
  readonly getServerSnapshot: <K extends keyof TState>(feature: K) => TState[K];
  /**
   * Calls `listener` when the feature changes. The first listener subscribes
   * to the external owners and the last one to leave unsubscribes from them.
   * With `always`, a batch that changes the feature and changes it back still
   * calls `listener`.
   */
  readonly subscribe: (feature: keyof TState, listener: () => void, always?: boolean) => () => void;
  /**
   * Applies changes to several features at once. Table features change in one
   * batch, and each owner hears once, however many of its features changed.
   */
  readonly applyPatch: (patch: StatePatch<TState>) => void;
  /**
   * Takes the bindings from a new render, for the controlled features.
   * `bindings` lists every bound feature: it throws `bind:owner` when one
   * moves between the table, an external owner and a controlled one. It
   * wakes no listeners and calls no owner, so it is safe to call during
   * render. Call `flush` once the render commits: that applies the patch
   * `onOwnerChange` gave for the new values, then wakes the listeners.
   */
  readonly updateControlled: (bindings: FeatureBindings<TState>) => void;
  readonly flush: () => void;
  /** Runs `fn` and holds listeners until it returns. Each patch still reaches its owners right away. */
  readonly batch: <T>(fn: () => T) => T;
  /** `batch`, with each owner's writes held too and handed over in one call when `fn` ends. */
  readonly transaction: <T>(fn: () => T, options?: TransactionOptions) => T;
}

type Values = Readonly<Record<PropertyKey, unknown>>;
type Binding = FeatureBinding<unknown> | GroupBinding<Values>;
type Bindings = Readonly<Record<string, Binding | undefined>>;
type Entries = readonly (readonly [string, unknown])[];

/** The coordinator with slices named by string and values left unknown. */
interface Erased {
  readonly getSnapshot: (slice: string) => unknown;
  readonly getServerSnapshot: (slice: string) => unknown;
  readonly subscribe: (slice: string, listener: () => void, always?: boolean) => () => void;
  readonly applyPatch: (patch: Patch) => void;
  readonly updateControlled: (bindings: Bindings) => void;
  readonly flush: () => void;
  readonly batch: <T>(fn: () => T) => T;
  readonly transaction: <T>(fn: () => T, options?: TransactionOptions) => T;
}

type Patch = Readonly<Record<string, unknown>>;
type OnOwnerChange = (changes: readonly OwnerChange<Values>[]) => Patch | undefined;

/** The writes a transaction holds back from one owner. */
interface Held {
  readonly entries: (readonly [string, unknown])[];
  readonly options: TransactionOptions | undefined;
  /** The external owner's value the entries were last applied to, and the result. */
  base: Values;
  next: Values;
}

interface Owner {
  binding: Binding;
  readonly keys: string[];
  /** Unsubscribes from an external owner while the coordinator has listeners. */
  off: (() => void) | undefined;
  /** The slice values, in `keys` order, the table last answered. Unset until the first read. */
  seen: unknown[] | undefined;
  /** True while `set` runs, so the owner's own echo of a table write isn't taken for its own change. */
  writing: boolean;
  held: Held | undefined;
  /**
   * What the table's updaters gave a controlled owner for each slice, oldest
   * first, until the owner hands the value back. An owner may commit several
   * writes one at a time, so the latest alone isn't enough.
   */
  readonly written: Map<string, unknown[]>;
}

/** The most writes to remember for one slice, so an owner that turns every write down doesn't grow the list for good. */
const maxWritten = 32;

const controlled = (binding: Binding) => binding.kind === "controlled" || binding.kind === "controlled-group";
/** Who holds a slice's state. Updates compare this and not the bindings, since an app may make a new binding object each render. */
const ownership = (binding: Binding | undefined) => (binding ? (controlled(binding) ? "controlled" : "external") : "table");
const grouped = (binding: Binding) => binding.kind === "group" || binding.kind === "controlled-group";

const resolve = (updater: unknown, prev: unknown): unknown =>
  // A slice whose value is itself a function can't be set with a plain value, as with React's setState.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  typeof updater === "function" ? (updater as (prev: unknown) => unknown)(prev) : updater;

/** Applies `entries` in order to an owner's values. Returns `prev` itself when they end where they started. */
const merge = (prev: Values, entries: Entries): Values => {
  const next: Record<PropertyKey, unknown> = { ...prev };
  for (const [key, updater] of entries) next[key] = resolve(updater, next[key]);
  return entries.some(([key]) => !Object.is(next[key], prev[key])) ? next : prev;
};

const sameValues = (a: Values, b: Values): boolean => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => key in b && Object.is(a[key], b[key]));
};

/** An owner's values by slice name, without the writes held for it. */
const valuesOf = ({ binding, keys: [key = ""] }: Owner): Values => {
  if (binding.kind === "group") return binding.get();
  if (binding.kind === "controlled-group") return binding.state;
  return { [key]: binding.kind === "controlled" ? binding.state : binding.get() };
};

/** The held writes applied to `base`. They run again only when the owner's values changed meanwhile. */
const project = (held: Held, base: Values): Values => {
  if (!sameValues(base, held.base)) {
    held.next = merge(base, held.entries);
    held.base = base;
  }
  return held.next;
};

/**
 * Makes the coordinator for a table's state. It does nothing to the owners
 * until something subscribes or a patch arrives.
 */
export function createStateCoordinator<TState extends object>(
  options: CoordinatorOptions<TState>,
): StateCoordinator<TState> {
  // The work is the same for every slice, so it runs on erased types. The
  // public types keep each slice's value tied to its name.
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const onOwnerChange = options.onOwnerChange as OnOwnerChange | undefined;
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  const erased = coordinate(options.initial as Values, (options.bindings ?? {}) as Bindings, options.cells, onOwnerChange, options.isSameValue);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return erased as unknown as StateCoordinator<TState>;
}

function coordinate(
  initial: Values,
  bindings: Bindings,
  shared: Cells | undefined,
  onOwnerChange: OnOwnerChange | undefined,
  isSameValue: (written: unknown, value: unknown) => boolean = Object.is,
): Erased {
  const [replace, listen, flush, batch] = shared ?? createCells();
  const slices = new Map<string, Cell<unknown>>();
  const owners = new Map<string, Owner>();
  const all: Owner[] = [];
  let listeners = 0;
  /** Answers to controlled owners' changes, held from `updateControlled` until `flush`. */
  let queued: Patch[] = [];
  /** How many transactions are open, one inside another, and the outermost one's options. */
  let depth = 0;
  let writeOptions: TransactionOptions | undefined;

  const groups = new Map<Binding, Owner>();
  for (const key of Object.keys(bindings)) {
    const binding = bindings[key];
    if (!binding) continue;
    let owner = grouped(binding) ? groups.get(binding) : undefined;
    if (!owner) {
      owner = { binding, keys: [], off: undefined, seen: undefined, writing: false, held: undefined, written: new Map() };
      all.push(owner);
      if (grouped(binding)) groups.set(binding, owner);
    }
    owner.keys.push(key);
    owners.set(key, owner);
  }

  const cellOf = (key: string) => {
    let cell = slices.get(key);
    if (!cell) slices.set(key, (cell = createCell(initial[key])));
    return cell;
  };

  /**
   * Copies the owner's current value into its slices' cells. An external
   * owner's includes the writes held for it. A controlled owner's changes
   * only when the owner hands it over, in a transaction or not.
   */
  const pull = (owner: Owner) => {
    const base = valuesOf(owner);
    const values = owner.held && !controlled(owner.binding) ? project(owner.held, base) : base;
    for (const key of owner.keys) replace(cellOf(key), values[key]);
    owner.seen ??= current(owner);
  };

  const current = (owner: Owner) => owner.keys.map((key) => cellOf(key).snapshot);

  /** Notes a value the table gave a controlled owner. An unchanged one may hold the app's own queued change, so it isn't the table's. */
  const note = (owner: Owner, key: string, prev: unknown, next: unknown) => {
    if (!onOwnerChange || Object.is(prev, next)) return;
    const values = owner.written.get(key) ?? [];
    owner.written.set(key, values);
    if (values.push(next) > maxWritten) values.shift();
  };

  /** Whether the slice's value is one the table wrote. Forgets that write and those before it. */
  const isEcho = (owner: Owner, key: string, value: unknown, changed: boolean): boolean => {
    const values = owner.written.get(key);
    if (!values) return false;
    let at = values.length - 1;
    while (at >= 0 && !isSameValue(values[at], value)) at--;
    // An unchanged value may come from a render before the owner commits the
    // write, so the write still waits. Any other value replaced it.
    if (at < 0 && !changed) return false;
    if (at < 0 || at === values.length - 1) owner.written.delete(key);
    else values.splice(0, at + 1);
    return at >= 0;
  };

  /**
   * Marks the owner's slices as answered. With `answer`, returns the patch
   * `onOwnerChange` gives for what the owner itself changed since the last
   * time, less the slices this owner holds.
   */
  const settle = (owner: Owner, answer: boolean): Patch | undefined => {
    const before = owner.seen;
    const now = current(owner);
    owner.seen = now;
    if (!answer || !before || !onOwnerChange) return undefined;
    const changes: OwnerChange<Values>[] = [];
    owner.keys.forEach((feature, i) => {
      const changed = !Object.is(before[i], now[i]);
      // Asked for unchanged slices too, since a write can end on the value the slice had.
      const echo = isEcho(owner, feature, now[i], changed);
      if (changed && !echo) changes.push({ feature, prev: before[i], next: now[i] });
    });
    if (changes.length === 0) return undefined;
    const patch = onOwnerChange(changes);
    if (!patch) return undefined;
    const rest: Record<string, unknown> = {};
    let any = false;
    for (const key of Object.keys(patch)) {
      if (owners.get(key) === owner) continue;
      rest[key] = patch[key];
      any = true;
    }
    return any ? rest : undefined;
  };

  /** Hands writes to their owner in one call: those held for it, or else `entries`. */
  const dispatch = (owner: Owner, entries: Entries) => {
    const { binding, held } = owner;
    const [name = ""] = owner.keys;
    // Left out when there are none, since an owner's setter may give a second argument its own meaning.
    const options: readonly [TransactionOptions?] = held?.options ? [held.options] : [];
    owner.held = undefined;
    // The table answered these writes in the same patch. The owner may run
    // the updaters later, so each notes its result when it runs.
    const update = (prev: Values): Values => {
      const next = merge(prev, entries);
      for (const key of new Set(entries.map(([entry]) => entry))) note(owner, key, prev[key], next[key]);
      return next;
    };
    if (binding.kind === "controlled") {
      binding.onStateChange((prev) => update({ [name]: prev })[name], ...options);
      return;
    }
    if (binding.kind === "controlled-group") {
      binding.onStateChange(update, ...options);
      return;
    }
    owner.writing = true;
    try {
      const prev = valuesOf(owner);
      const next = held ? project(held, prev) : merge(prev, entries);
      if (!sameValues(next, prev)) {
        if (binding.kind === "group") binding.set(next, ...options);
        else binding.set(next[name], ...options);
      }
    } finally {
      owner.writing = false;
      // Even when `set` throws, the cells must drop the held writes they show.
      pull(owner);
      // The table made this change and answered it in the same patch.
      settle(owner, false);
    }
  };

  /** Sends writes to their owner, or holds them while a transaction is open. */
  const send = (owner: Owner, entries: Entries) => {
    // Writes made while a transaction hands over its own must not overtake those still held.
    if (depth === 0 && !owner.held) {
      dispatch(owner, entries);
      return;
    }
    if (controlled(owner.binding)) {
      owner.held ??= { entries: [], options: writeOptions, base: {}, next: {} };
      owner.held.entries.push(...entries);
      return;
    }
    const base = valuesOf(owner);
    const held = owner.held ?? { entries: [], options: writeOptions, base, next: base };
    held.next = merge(project(held, base), entries);
    held.entries.push(...entries);
    owner.held = held;
    pull(owner);
    settle(owner, false);
  };

  /** Hands every owner the writes held for it. One that throws doesn't keep the others from theirs. */
  const release = () => {
    let failed = false;
    let error: unknown;
    for (const owner of all) {
      if (!owner.held) continue;
      try {
        dispatch(owner, owner.held.entries);
      } catch (caught) {
        if (!failed) error = caught;
        failed = true;
      }
    }
    if (failed) throw error;
  };

  const transaction = <T>(fn: () => T, options?: TransactionOptions): T =>
    batch(() => {
      if (depth++ === 0) writeOptions = options;
      try {
        return fn();
      } finally {
        if (--depth === 0) release();
      }
    });

  const applyPatch = (patch: Patch) =>
    batch(() => {
      const work = new Map<Owner, (readonly [string, unknown])[]>();
      for (const key of Object.keys(patch)) {
        const updater = patch[key];
        const owner = owners.get(key);
        if (owner) {
          const entries = work.get(owner);
          if (entries) entries.push([key, updater]);
          else work.set(owner, [[key, updater]]);
        } else {
          const cell = cellOf(key);
          replace(cell, resolve(updater, cell.snapshot));
        }
      }
      for (const [owner, entries] of work) send(owner, entries);
    });

  /** Reads an external owner, and answers what changed unless the table is writing to it. */
  const hear = (owner: Owner) => {
    pull(owner);
    const answer = settle(owner, !owner.writing);
    if (answer) applyPatch(answer);
  };

  const attach = () => {
    for (const owner of all) {
      const { binding } = owner;
      if (controlled(binding)) pull(owner);
      else {
        // An owner that changed while nobody listened is answered now.
        hear(owner);
        owner.off = binding.subscribe(() => batch(() => hear(owner)));
      }
    }
  };

  const detach = () => {
    for (const owner of all) {
      const off = owner.off;
      owner.off = undefined;
      off?.();
    }
  };

  return {
    getSnapshot: (slice) => {
      const owner = owners.get(slice);
      // An external owner nobody subscribes to may have changed unseen, and
      // a controlled one is only a reference, so both are read again.
      if (owner && !owner.off) pull(owner);
      return cellOf(slice).snapshot;
    },
    getServerSnapshot: (slice) => {
      const binding = owners.get(slice)?.binding;
      if (!binding) return initial[slice];
      if (binding.kind === "controlled") return binding.state;
      if (binding.kind === "controlled-group") return binding.state[slice];
      if (binding.kind === "group") return (binding.getServerSnapshot ?? binding.get)()[slice];
      return (binding.getServerSnapshot ?? binding.get)();
    },
    subscribe: (slice, listener, always) => {
      if (listeners++ === 0) attach();
      const unlisten = listen(cellOf(slice), listener, always);
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        unlisten();
        if (--listeners === 0) detach();
      };
    },
    applyPatch,
    updateControlled: (next) => {
      // This runs before any slice changes, so refusing one leaves the others' state as it was.
      for (const key of new Set([...owners.keys(), ...Object.keys(next)])) {
        if (ownership(next[key]) !== ownership(owners.get(key)?.binding)) throw new Error(problem("bind:owner", key));
      }
      for (const owner of all) {
        const { binding, keys } = owner;
        if (!controlled(binding)) continue;
        const replacement = next[keys[0] ?? ""];
        const moved = keys.find((key) => next[key] !== replacement);
        if (!replacement || replacement.kind !== binding.kind || moved !== undefined) {
          throw new Error(problem("bind:owner", moved ?? keys[0]));
        }
        owner.binding = replacement;
        pull(owner);
        const answer = settle(owner, true);
        if (answer) queued.push(answer);
      }
    },
    flush: () => {
      const answers = queued;
      queued = [];
      // `batch` wakes the listeners once, after every answer has landed.
      if (answers.length > 0) batch(() => answers.forEach(applyPatch));
      else flush();
    },
    batch,
    transaction,
  };
}
