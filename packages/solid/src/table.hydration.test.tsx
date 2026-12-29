import { hydrate } from "@solidjs/web";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { settle, texts } from "./test/dom.js";
import { serverMarkup, SortedNames, sortedTable, type Sorting } from "./test/hydration.js";

const cleanups: (() => void)[] = [];

beforeEach(() => {
  // What the script from `generateHydrationScript` leaves on the page.
  Object.assign(globalThis, { _$HY: { events: [], completed: new WeakSet(), r: {}, fe() {} } });
});

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});

/** Hydrates the server's markup over a client sort of `sort`. */
function start(sort: Sorting) {
  const { table, listeners } = sortedTable(() => sort);
  const host = document.createElement("div");
  host.innerHTML = serverMarkup;
  document.body.append(host);
  const items = [...host.querySelectorAll("li")];
  const dispose = hydrate(() => <SortedNames table={table} />, host);
  cleanups.push(() => {
    dispose();
    host.remove();
  });
  return { table, listeners, host, items, dispose };
}

describe("hydration", () => {
  it("moves the server's rows into the client's order, and keeps later sorts right", async () => {
    const { table, host, items } = start([{ id: "name", desc: true }]);
    expect(texts(host, "li")).toEqual(["Ada", "Bea", "Cal"]);
    await settle();
    expect(texts(host, "p")).toEqual(["descending"]);
    expect(texts(host, "li")).toEqual(["Cal", "Bea", "Ada"]);
    // The rows moved. Solid didn't build them again.
    expect([...host.querySelectorAll("li")].every((item, i) => item === items[items.length - 1 - i])).toBe(true);

    table.sorting.set("name", "asc");
    await settle();
    expect(texts(host, "li")).toEqual(["Ada", "Bea", "Cal"]);
    table.sorting.set("name", "desc");
    await settle();
    expect(texts(host, "li")).toEqual(["Cal", "Bea", "Ada"]);
  });

  it("keeps the server's elements when the client's state matches", async () => {
    const { host, items, listeners, dispose } = start([{ id: "name", desc: false }]);
    await settle();
    const after = [...host.querySelectorAll("li")];
    expect(after.every((item, i) => item === items[i])).toBe(true);
    expect(texts(host, "li")).toEqual(["Ada", "Bea", "Cal"]);
    dispose();
    expect(listeners.size).toBe(0);
  });
});
