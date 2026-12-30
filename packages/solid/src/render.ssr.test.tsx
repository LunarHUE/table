import { renderToStream, renderToString } from "@solidjs/web";
import { describe, expect, it, vi } from "vitest";
import { createFeatureState, createRowState, createTable, createTableRequestKey, type StateOf } from "./index.js";
import { counted } from "./test/counted.js";
import { DataTable, makeDef, people } from "./test/fixture.js";
import { HydratedTable, serverMarkup, SortedNames, sortedTable, storedTable } from "./test/hydration.js";
import { runsMarkup, runsScript } from "./test/remote-html.js";
import { Runs, runsTable, type FetchRuns } from "./test/remote.js";
import { serverHtml } from "./test/server-html.js";

describe("server rendering", () => {
  it("renders the table from server snapshots and subscribes to nothing", () => {
    const { table, live } = counted(createTable(makeDef()));
    const html = renderToString(() => <DataTable table={table} data={people} />);
    expect(html).toContain("Ada");
    expect(html).toContain("2021-03-04");
    expect(html).not.toContain("Cal");
    expect(live()).toBe(0);
  });

  it("reads each slice's server snapshot", () => {
    let sort: StateOf<ReturnType<typeof makeDef>>["sorting"] = [{ id: "name", desc: true }];
    const table = createTable(makeDef(), {
      bind: { sorting: { get: () => sort, getServerSnapshot: () => [], set: (next: typeof sort) => (sort = next), subscribe: () => () => {} } },
    });
    const html = renderToString(() => {
      const sorting = createFeatureState(table, "sorting");
      const selected = createRowState(table, "u1", "selection");
      return <p>{`${sorting().length}:${String(selected())}`}</p>;
    });
    expect(html).toContain("0:false");
  });

  it("renders from the initialState option", () => {
    const table = createTable(makeDef(), { initialState: { sorting: [{ id: "name", desc: true }] } });
    const html = renderToString(() => <DataTable table={table} data={people} />);
    expect(html).toContain("Eve");
    expect(html).toContain("Dot");
    expect(html).not.toContain("Ada");
  });

  it("renders the server snapshot's rows without reading the client's value", () => {
    const { table } = sortedTable(() => {
      throw new ReferenceError("localStorage is not defined");
    });
    expect(renderToString(() => <SortedNames table={table} />)).toBe(serverMarkup);
  });

  it("renders a storage binding's fallback", () => {
    expect(renderToString(() => <SortedNames table={storedTable("test:sorting")} />)).toBe(serverMarkup);
  });

  it("renders the markup the hydration tests start from", () => {
    expect(renderToString(() => <HydratedTable />)).toBe(serverHtml);
  });

  it("reads the request key from the server snapshot", () => {
    const { table, live } = counted(
      createTable(runsTable, {
        bind: {
          pagination: {
            get: () => ({ pageIndex: 4, pageSize: 2 }),
            getServerSnapshot: () => ({ pageIndex: 1, pageSize: 2 }),
            set: () => {},
            subscribe: () => () => {},
          },
        },
      }),
    );
    let key = "";
    renderToString(() => <p>{(key = createTableRequestKey(table)())}</p>);
    expect(key).toBe(table.getServerRequestKey());
    expect(key).toContain('"pageIndex":1');
    expect(live()).toBe(0);
  });

  it("fetches the async memo recipe once and sends its page to the client", async () => {
    const fetchRuns = vi.fn<FetchRuns>(async () => ({ rows: [{ id: "a" }, { id: "b" }], total: 5 }));
    const html = await renderToStream(() => <Runs fetchRuns={fetchRuns} />);
    expect(html).toBe(`${runsMarkup}<script>${runsScript}</script>`);
    expect(fetchRuns).toHaveBeenCalledTimes(1);
  });
});
