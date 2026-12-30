import type { AnyTableDef } from "./define-table.js";
import { problem } from "./problem.js";

/** How many subscriptions a table has now, as `getSubscriptionCounts` gives them. */
export interface SubscriptionCounts {
  /** Listeners on one feature's state, from `subscribeFeature`. */
  readonly feature: number;
  /** Listeners on one row, column or cell of a feature's state, from `subscribeKeyed`, `subscribeRow`, `subscribeColumn` and `subscribeCell`. */
  readonly keyed: number;
  /** Listeners on the table's columns, from `subscribeColumns`. */
  readonly column: number;
  /** Every listener: the three above, and those from `subscribeState` and `subscribeRequest`. */
  readonly total: number;
}

type Subscribe<TArgs extends unknown[]> = (...args: TArgs) => () => void;
type SubscribeKey = Subscribe<[feature: string, key: string, listener: () => void]>;

/** The store's subscribe methods, writable until the store is frozen. */
interface SubscribeMethods {
  subscribeFeature: Subscribe<[name: string, listener: () => void]>;
  subscribeState: Subscribe<[listener: () => void]>;
  subscribeKeyed: SubscribeKey;
  subscribeRow: SubscribeKey;
  subscribeColumn: SubscribeKey;
  subscribeCell: Subscribe<[feature: string, rowId: string, columnId: string, listener: () => void]>;
  subscribeColumns: Subscribe<[listener: () => void]>;
  subscribeRequest: Subscribe<[listener: () => void]>;
}

const countsOf = new WeakMap<object, SubscriptionCounts>();

/**
 * Wraps the store's subscribe methods to count their live subscriptions. The
 * store calls it in development only, so a production build drops it.
 */
export function countSubscriptions(store: SubscribeMethods): void {
  const counts = { feature: 0, keyed: 0, column: 0, total: 0 };
  countsOf.set(store, counts);

  const counted =
    <TArgs extends unknown[]>(subscribe: Subscribe<TArgs>, kind?: "feature" | "keyed" | "column"): Subscribe<TArgs> =>
    (...args) => {
      // First, since it throws for an unknown feature, which adds no listener.
      const off = subscribe(...args);
      if (kind) counts[kind]++;
      counts.total++;
      let active = true;
      return () => {
        if (!active) return;
        active = false;
        if (kind) counts[kind]--;
        counts.total--;
        off();
      };
    };

  store.subscribeFeature = counted(store.subscribeFeature, "feature");
  store.subscribeKeyed = counted(store.subscribeKeyed, "keyed");
  store.subscribeRow = counted(store.subscribeRow, "keyed");
  store.subscribeColumn = counted(store.subscribeColumn, "keyed");
  store.subscribeCell = counted(store.subscribeCell, "keyed");
  store.subscribeColumns = counted(store.subscribeColumns, "column");
  store.subscribeState = counted(store.subscribeState);
  store.subscribeRequest = counted(store.subscribeRequest);
}

/**
 * Counts the live subscriptions on a table, for tests that check a component
 * leaves none behind. Each call to a subscribe method counts once until its
 * unsubscribe function runs. The result is a copy, so later changes don't
 * update it.
 *
 * For tests and debugging only. Tables made in production count nothing, so
 * there it throws `store:uncounted` instead of reporting zero. It throws the
 * same for a copy of a table.
 *
 * @example
 * unmount();
 * expect(getSubscriptionCounts(table).total).toBe(0);
 */
export function getSubscriptionCounts(table: { readonly def: AnyTableDef }): SubscriptionCounts {
  const counts = countsOf.get(table);
  if (!counts) throw new Error(problem("store:uncounted"));
  return { ...counts };
}
