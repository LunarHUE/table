import { hydrate } from "@solidjs/web";
import { afterEach, describe, expect, it, vi } from "vitest";
import { settle } from "./test/dom.js";
import { HydratedTable } from "./test/hydration.js";
import { serverHtml } from "./test/server-html.js";

let dispose: (() => void) | undefined;

afterEach(() => {
  dispose?.();
  dispose = undefined;
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

/** Hydrates the server's markup and lets the store's readers catch up, which they do a microtask later. */
async function hydrated(onRequest?: (request: object) => void) {
  // What Solid's hydration script leaves on the page.
  vi.stubGlobal("_$HY", { events: [], completed: new WeakSet(), r: {}, fe: () => {} });
  const host = document.createElement("div");
  host.innerHTML = serverHtml;
  document.body.append(host);
  const nodes = () => [...host.querySelectorAll("tr, th, td")];
  const before = nodes();
  dispose = hydrate(() => <HydratedTable onRequest={onRequest} />, host);
  await settle();
  await settle();
  return { before, after: nodes() };
}

describe("hydration with the server's state", () => {
  it("runs a request effect once", async () => {
    const onRequest = vi.fn<(request: object) => void>();
    await hydrated(onRequest);
    expect(onRequest).toHaveBeenCalledTimes(1);
  });

  it("keeps the server's rows and cells in plain <For> loops", async () => {
    const { before, after } = await hydrated();
    expect(before).toHaveLength(15);
    expect(after).toHaveLength(before.length);
    expect(after.map((node, i) => node === before[i])).toEqual(before.map(() => true));
  });
});
