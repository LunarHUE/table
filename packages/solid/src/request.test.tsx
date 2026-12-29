import { createEffect, createRoot, createSignal, flush } from "solid-js";
import { describe, expect, it, vi } from "vitest";
import {
  createTable,
  createTableBinding,
  createTableRequest,
  createTableRequestKey,
  createTableRows,
  defineStateAdapter,
  defineTable,
  remoteFiltering,
  remotePagination,
  selection,
  stableStringify,
} from "./index.js";
import { counted, get, land, mount, texts } from "./test/dom.js";
import { Runs, runsTable, type Run, type RunsPage, type RunsRequest } from "./test/remote.js";

const filteredTable = defineTable<Run>()({
  getRowId: (run) => run.id,
  columns: (col) => [col.key("id")],
  features: [remoteFiltering<{ readonly from: Date }>({ initial: { from: new Date("2026-01-01T00:00:00Z") } }), remotePagination(), selection()],
});

describe("createTableRequestKey", () => {
  it("matches the store's key and wakes readers only when the key changes", () => {
    const table = createTable(filteredTable);
    const seen: string[] = [];
    const { dispose, key } = createRoot((disposeRoot) => {
      const requestKey = createTableRequestKey(table);
      createEffect(requestKey, (next) => void seen.push(next));
      return { dispose: disposeRoot, key: requestKey };
    });
    flush();
    expect(key()).toBe(table.getRequestKey());

    table.selection.toggle("r1");
    flush();
    table.filtering.set("from", new Date("2026-01-01T00:00:00Z"));
    flush();
    table.pagination.setPage(0);
    flush();
    expect(seen).toHaveLength(1);

    table.filtering.set("from", new Date("2026-02-01T00:00:00Z"));
    flush();
    expect(key()).toBe(table.getRequestKey());
    expect(key()).toContain("2026-02-01");
    table.pagination.setPage(1);
    flush();
    expect(key()).toBe(table.getRequestKey());
    expect(seen).toHaveLength(3);
    dispose();
  });

  it("reads the current key with no owner", () => {
    const table = createTable(runsTable);
    const key = createTableRequestKey(table);
    const before = key();
    table.pagination.setPage(1);
    expect(key()).not.toBe(before);
    expect(key()).toBe(table.getRequestKey());
  });

  it("drops its subscription with its owner", () => {
    const { table, live } = counted(createTable(runsTable));
    const dispose = createRoot((disposeRoot) => {
      createTableRequestKey(table);
      return disposeRoot;
    });
    expect(live()).toBe(1);
    dispose();
    expect(live()).toBe(0);
  });

  it("agrees with the request and the rows in the update that changes a bound slice", () => {
    const pageUrl = defineStateAdapter({
      features: ["pagination"] as const,
      parse: (page: number) => ({ pagination: { pageIndex: page } }),
      serialize: (state) => state.pagination?.pageIndex ?? 0,
    });
    const seen: { readonly key: string; readonly request: string; readonly isStale: boolean | undefined }[] = [];
    const { dispose, setPage } = createRoot((disposeRoot) => {
      const [page, set] = createSignal(0);
      const { bind } = createTableBinding(runsTable, pageUrl, { input: page, onWrite: (next) => set(next) });
      const table = createTable(runsTable, () => ({ bind: bind() }));
      const request = createTableRequest(table);
      const key = createTableRequestKey(table);
      const view = createTableRows(table, () => [], () => ({ requestKey: key() }));
      createEffect(
        () => ({ key: key(), request: stableStringify(request()), isStale: view().isStale }),
        (next) => void seen.push(next),
      );
      return { dispose: disposeRoot, setPage: set };
    });
    flush();
    setPage(2);
    flush();
    expect(seen[seen.length - 1]?.key).toContain('"pageIndex":2');
    expect(seen.every(({ key, request, isStale }) => key === request && isStale === false)).toBe(true);
    dispose();
  });
});

const page = (total: number, ...ids: readonly string[]): RunsPage => ({ rows: ids.map((id) => ({ id })), total });

interface Call {
  readonly request: RunsRequest;
  readonly signal: AbortSignal;
  readonly resolve: (page: RunsPage) => void;
  readonly reject: (error: Error) => void;
}

/** Mounts the recipe over a server that answers when the test says so. */
async function mountRuns() {
  const table = createTable(runsTable);
  const calls: Call[] = [];
  const reloads: (() => void)[] = [];
  const { host } = mount(() => (
    <Runs
      table={table}
      onReload={(next) => void reloads.push(next)}
      fetchRuns={(request, signal) => new Promise((resolve, reject) => void calls.push({ request, signal, resolve, reject }))}
    />
  ));
  await land();
  const call = (index: number): Call => {
    const found = calls[index];
    if (!found) throw new Error(`No fetch at ${index}.`);
    return found;
  };
  return { call, calls, host, reload: () => reloads.forEach((run) => run()), table };
}

describe("the async memo recipe", () => {
  it("shows the fallback first, then fetches once per request change", async () => {
    const { call, calls, host, table } = await mountRuns();
    expect(host.textContent).toBe("Loading");
    call(0).resolve(page(5, "a", "b"));
    await land();
    expect(texts(host, "li")).toEqual(["a", "b"]);
    expect(calls).toHaveLength(1);

    get(host, ".next", HTMLButtonElement).click();
    await land();
    expect(calls.map(({ request }) => request.pagination.pageIndex)).toEqual([0, 1]);
    // The old rows stay up, marked busy, until the new ones land.
    expect(texts(host, "li")).toEqual(["a", "b"]);
    expect(get(host, "section", HTMLElement).getAttribute("aria-busy")).toBe("true");
    call(1).resolve(page(5, "c", "d"));
    await land();
    expect(texts(host, "li")).toEqual(["c", "d"]);
    expect(texts(host, ".page")).toEqual(["2/3"]);
    expect(get(host, "section", HTMLElement).getAttribute("aria-busy")).toBe("false");

    table.pagination.setPage(1);
    await land();
    expect(calls).toHaveLength(2);
  });

  it("aborts a superseded fetch and ignores its answer", async () => {
    const { call, calls, host, table } = await mountRuns();
    call(0).resolve(page(5, "a", "b"));
    await land();
    table.pagination.setPage(1);
    await land();
    expect(call(1).signal.aborted).toBe(false);
    table.pagination.setPage(2);
    await land();
    expect(call(1).signal.aborted).toBe(true);
    expect(call(2).signal.aborted).toBe(false);
    call(1).resolve(page(5, "stale"));
    await land();
    expect(texts(host, "li")).toEqual(["a", "b"]);
    call(2).resolve(page(5, "e"));
    await land();
    expect(texts(host, "li")).toEqual(["e"]);
    expect(calls).toHaveLength(3);
  });

  it("shows a failed fetch and retries it once per click", async () => {
    // Solid logs an error an <Errored> boundary catches.
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { call, calls, host } = await mountRuns();
    call(0).reject(new Error("down"));
    await land();
    expect(get(host, "[role=alert]", HTMLElement).textContent).toContain("down");
    get(host, "[role=alert] button", HTMLButtonElement).click();
    await land();
    expect(calls).toHaveLength(2);
    call(1).resolve(page(1, "a"));
    await land();
    expect(host.querySelector("[role=alert]")).toBeNull();
    expect(texts(host, "li")).toEqual(["a"]);
    expect(calls).toHaveLength(2);
  });

  it("steps back from a last page that deletions emptied", async () => {
    const { call, calls, host, reload, table } = await mountRuns();
    call(0).resolve(page(5, "a", "b"));
    await land();
    table.pagination.setPage(2);
    await land();
    call(1).resolve(page(5, "e"));
    await land();
    expect(texts(host, "li")).toEqual(["e"]);

    reload();
    await land();
    call(2).resolve(page(4));
    await land();
    expect(call(3).request.pagination.pageIndex).toBe(1);
    call(3).resolve(page(4, "c", "d"));
    await land();
    expect(texts(host, "li")).toEqual(["c", "d"]);
    expect(texts(host, ".page")).toEqual(["2/2"]);
    expect(calls).toHaveLength(4);
  });

  it("stays on the first page when nothing is left", async () => {
    const { call, calls, host } = await mountRuns();
    call(0).resolve(page(0));
    await land();
    expect(texts(host, "li")).toEqual([]);
    expect(calls).toHaveLength(1);
  });
});
