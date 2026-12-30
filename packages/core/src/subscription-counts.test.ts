import { afterEach, describe, expect, it, vi } from "vitest";
import { makeDef } from "./fixtures/table.js";
import { problem } from "./problem.js";
import { createTableStore } from "./store.js";
import { getSubscriptionCounts } from "./subscription-counts.js";

const none = { feature: 0, keyed: 0, column: 0, total: 0 };
const listener = () => {};

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("getSubscriptionCounts", () => {
  it("counts each kind of listener once, and returns to zero", () => {
    const store = createTableStore(makeDef());
    expect(getSubscriptionCounts(store)).toEqual(none);
    const offs = [
      store.subscribeFeature("sorting", listener),
      store.subscribeFeature("sorting", listener),
      store.subscribeKeyed("selection", "a", listener),
      store.subscribeRow("selection", "a", listener),
      store.subscribeColumn("widths", "name", listener),
      store.subscribeCell("edits", "a", "name", listener),
      store.subscribeColumns(listener),
    ];
    expect(getSubscriptionCounts(store)).toEqual({ feature: 2, keyed: 4, column: 1, total: 7 });
    offs.push(store.subscribeState(listener), store.subscribeRequest(listener));
    expect(getSubscriptionCounts(store)).toEqual({ feature: 2, keyed: 4, column: 1, total: 9 });
    for (const off of offs) off();
    expect(getSubscriptionCounts(store)).toEqual(none);
  });

  it("counts an unsubscribe that runs twice once", () => {
    const store = createTableStore(makeDef());
    const off = store.subscribeFeature("sorting", listener);
    store.subscribeFeature("sorting", listener);
    off();
    off();
    expect(getSubscriptionCounts(store)).toEqual({ ...none, feature: 1, total: 1 });
  });

  it("doesn't count a subscription that throws", () => {
    const store = createTableStore(makeDef());
    expect(() => store.subscribeKeyed("nope", "a", listener)).toThrow(problem("feature:unknown", "nope"));
    expect(getSubscriptionCounts(store)).toEqual(none);
  });

  it("counts each table apart, in a copy that stays as it was", () => {
    const a = createTableStore(makeDef());
    const b = createTableStore(makeDef());
    const before = getSubscriptionCounts(a);
    a.subscribeColumns(listener);
    expect(before).toEqual(none);
    expect(getSubscriptionCounts(a)).toEqual({ ...none, column: 1, total: 1 });
    expect(getSubscriptionCounts(b)).toEqual(none);
  });

  it("throws for a copy of a table", () => {
    expect(() => getSubscriptionCounts({ ...createTableStore(makeDef()) })).toThrow(problem("store:uncounted"));
  });

  it("throws for a table made in production, which still wakes its listeners", () => {
    vi.stubEnv("NODE_ENV", "production");
    const store = createTableStore(makeDef());
    const woken = vi.fn<() => void>();
    store.subscribeFeature("sorting", woken);
    store.sorting.sortBy("name");
    expect(woken).toHaveBeenCalledTimes(1);
    expect(() => getSubscriptionCounts(store)).toThrow("store:uncounted");
  });
});
