import { hydrate } from "@solidjs/web";
import { afterEach, describe, expect, it, vi } from "vitest";
import { get, land, settle, texts } from "./test/dom.js";
import { HydratedTable } from "./test/hydration.js";
import { runsMarkup, runsScript } from "./test/remote-html.js";
import { Runs, type FetchRuns, type RunsPage } from "./test/remote.js";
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

const fetchRuns: FetchRuns = async ({ pagination }) => {
  const response = await fetch(String(pagination.pageIndex));
  return response.json();
};

describe("hydration of the async memo recipe", () => {
  it("keeps the server's rows without fetching, then fetches once per request change", async () => {
    vi.stubGlobal("_$HY", { events: [], completed: new WeakSet(), r: {}, fe: () => {} });
    vi.stubGlobal("$R", undefined);
    const host = document.createElement("div");
    host.innerHTML = runsMarkup;
    document.body.append(host);
    // Setting `innerHTML` doesn't run scripts, so run the server's data script by hand.
    // oxlint-disable-next-line typescript/no-implied-eval
    new Function(runsScript)();
    const nodes = () => [...host.querySelectorAll("*")];
    const before = nodes();
    // Solid runs the memo once while hydrating, to track what it reads, with
    // `fetch` replaced. So count real `fetch` calls, not `fetchRuns` calls.
    const fetched = vi.fn<(url: string) => Promise<Response>>(async (url) =>
      Response.json({ rows: [{ id: `page ${url}` }], total: 5 } satisfies RunsPage),
    );
    vi.stubGlobal("fetch", fetched);

    dispose = hydrate(() => <Runs fetchRuns={fetchRuns} />, host);
    await land();
    const after = nodes();
    expect(after).toHaveLength(before.length);
    expect(after.every((node, i) => node === before[i])).toBe(true);
    expect(fetched).not.toHaveBeenCalled();

    get(host, ".next", HTMLButtonElement).click();
    await land();
    expect(fetched.mock.calls).toEqual([["1"]]);
    expect(texts(host, "li")).toEqual(["page 1"]);
    get(host, ".next", HTMLButtonElement).click();
    await land();
    expect(fetched.mock.calls).toEqual([["1"], ["2"]]);
    expect(texts(host, "li")).toEqual(["page 2"]);
  });
});
