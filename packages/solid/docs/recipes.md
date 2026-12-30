# Solid recipes

Whole features built with `@lunarhue/table-solid`, for when the
[README](https://github.com/LunarHUE/table/tree/main/packages/solid#readme)
has shown you the parts. The code targets Solid 2 and TypeScript in strict
mode. A comment on a block's first line names the file, and later blocks
import from earlier ones.

1. [Accessible sorting and resizing](#1-accessible-sorting-and-resizing)
2. [Table state in the URL, with server rendering](#2-table-state-in-the-url-with-server-rendering)
3. [Saved column layouts](#3-saved-column-layouts)
4. [Permissions and bulk actions](#4-permissions-and-bulk-actions)
5. [Sticky columns, filter drafts, detail rows and custom features](#5-sticky-columns-filter-drafts-detail-rows-and-custom-features)
6. [Large tables and live updates](#6-large-tables-and-live-updates)

All of them follow these rules:

- Read `props`, `props.cell`, `pager` and `sort` where you use them. Don't
  destructure them.
- Key header groups, headers and columns by `id`, and call the item in the
  loop: `header()`, `column()`.
- Skip header cells with `isPlaceholder`. The cell above covers them with its
  `rowspan`.
- Call `createTable` once per component. The table never changes after that, so
  read a `table` prop once with `untrack`.

The recipes share this row type:

```ts
// invoice.ts
export const statuses = ["draft", "sent", "overdue", "paid"] as const;
export type Status = (typeof statuses)[number];

export interface Invoice {
  readonly id: string;
  readonly customer: string;
  readonly status: Status;
  readonly amount: number;
}

export const isStatus = (value: unknown): value is Status => statuses.some((status) => status === value);
```

## 1. Accessible sorting and resizing

```tsx
// accessible-invoices.tsx
import { For, Show, untrack } from "solid-js";
import {
  Cell,
  columnLayout,
  columnSizeVars,
  createAllColumns,
  createColumnSort,
  createFeatureState,
  createTable,
  createTableRows,
  createVisibleColumns,
  defineTable,
  sorting,
  type TableStore,
} from "@lunarhue/table-solid";
import { createColumnResize } from "@lunarhue/table-solid/a11y";
import type { Invoice } from "./invoice";

const invoicesTable = defineTable<Invoice>()({
  getRowId: (invoice) => invoice.id,
  columns: (col) => [
    col.key("customer", { label: "Customer", sortable: true }),
    col.key("status", { label: "Status", sortable: true }),
    col.key("amount", { label: "Amount", sortable: true }),
  ],
  features: [sorting(), columnLayout()],
});

function SortButton(props: { readonly sort: ReturnType<typeof createColumnSort>; readonly label: string }) {
  return (
    <button type="button" onClick={(event) => props.sort.toggle(event)}>
      {props.label}
      <span aria-hidden="true">{props.sort.dir === "asc" ? " ▲" : props.sort.dir === "desc" ? " ▼" : ""}</span>
      <Show when={props.sort.priority}>
        {(priority) => (
          <span class="sr-only">
            , {props.sort.dir === "desc" ? "descending" : "ascending"}, sort priority {priority()}
          </span>
        )}
      </Show>
    </button>
  );
}

export function AccessibleInvoices(props: { readonly invoices: readonly Invoice[] }) {
  const table = createTable(invoicesTable);
  const view = createTableRows(table, () => props.invoices);
  const columns = createVisibleColumns(table);
  const resize = createColumnResize(table, { min: 80, max: 480, step: 16, defaultSize: 160 });
  return (
    <>
      <SortStatus table={table} />
      <div class="scroll" style={{ ...columnSizeVars(columns()), ...resize.previewVars() }}>
        <table style={{ "table-layout": "fixed", width: "max-content" }}>
          <caption>Invoices</caption>
          <thead>
            <tr>
              <For each={columns()} keyed={(column) => column.id}>
                {(column) => {
                  const sort = createColumnSort(table, () => column().id);
                  return (
                    <th scope="col" aria-sort={sort.ariaSort} style={{ width: `var(--col-${column().id}-size, 160px)` }}>
                      <SortButton sort={sort} label={column().label ?? column().id} />
                      <span {...resize.handleProps(column())} class="resize-handle" />
                    </th>
                  );
                }}
              </For>
            </tr>
          </thead>
          <tbody>
            <For each={view().rows}>
              {(row) => (
                <tr>
                  <For each={columns()} keyed={(column) => column.id}>
                    {(column) => (
                      <td>
                        <Cell table={table} row={row} column={column()} />
                      </td>
                    )}
                  </For>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
    </>
  );
}

function SortStatus(props: { readonly table: TableStore<typeof invoicesTable> }) {
  const table = untrack(() => props.table);
  const sorts = createFeatureState(table, sorting);
  // A hidden column can still sort, so look its label up in every column.
  const columns = createAllColumns(table);
  const labelOf = (id: string) => columns().find((column) => column.id === id)?.label ?? id;
  const text = () => {
    const parts = sorts().map((sort) => `${labelOf(sort.id)} ${sort.desc ? "descending" : "ascending"}`);
    return parts.length === 0 ? "Not sorted" : `Sorted by ${parts.join(", then ")}`;
  };
  return (
    <p class="sr-only" role="status">
      {text()}
    </p>
  );
}
```

ARIA allows `aria-sort` on one header at a time. `sort.ariaSort` is therefore
set on the first sorted column only, and the other sorted columns say their
direction and priority in the button's text. The `role="status"` element
announces the whole sort. Keep it mounted and outside the table, because a live
region added together with its text may not be read.

`createColumnResize` changes one CSS variable on the scroll container during a
drag and writes the table's state once, on release. Left and Right resize a
focused handle, and Home sets the minimum width. The 160 appears twice, in
`defaultSize` and in the CSS fallback. If they differ, the first drag of a
column jumps.

The handle needs a size and a cursor from your CSS, and a visible focus ring:

```css
th { position: relative; }
.resize-handle { position: absolute; inset-block: 0; inset-inline-end: 0; width: 8px; cursor: col-resize; }
.resize-handle:focus-visible { outline: 2px solid currentColor; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
```

## 2. Table state in the URL, with server rendering

The URL owns sorting, filters and the page. The page, the API route and the
browser all read it through one adapter.

### The table and its adapter

```ts
// invoices-table.ts
import { defineStateAdapter, defineTable, remoteFiltering, remotePagination, remoteSorting } from "@lunarhue/table-solid";
import { isStatus, type Invoice, type Status } from "./invoice";

export interface InvoiceFilters {
  readonly q: string;
  readonly status: "all" | Status;
}

const sizes = [10, 25, 50];
/** The API refuses to page further than this. */
const lastPageIndex = 199;

export const invoicesTable = defineTable<Invoice>()({
  getRowId: (invoice) => invoice.id,
  columns: (col) => [
    col.key("customer", { label: "Customer", sortable: true }),
    col.key("status", { label: "Status", sortable: true }),
    col.key("amount", { label: "Amount", sortable: true }),
  ],
  features: [
    remoteSorting(),
    remoteFiltering<InvoiceFilters>({ initial: { q: "", status: "all" } }),
    remotePagination({ sizes }),
  ],
});

/** Query parameters to change. `null` removes one. */
export type UrlPatch = Readonly<Record<string, string | null>>;

const toPageIndex = (page: string | null): number => {
  const index = Number(page ?? "1") - 1;
  return Number.isInteger(index) && index > 0 ? Math.min(index, lastPageIndex) : 0;
};

/** `prefix` keeps two tables on one page apart: `?paid.page=2&overdue.page=5`. */
export const createInvoicesUrl = (prefix = "") =>
  defineStateAdapter<{ readonly filtering: InvoiceFilters }>()({
    features: ["sorting", "filtering", "pagination"],
    parse(search: string) {
      const params = new URLSearchParams(search);
      const read = (name: string) => params.get(prefix + name);
      const status = read("status");
      const size = Number(read("size"));
      return {
        sorting: (read("sort") ?? "")
          .split(",")
          .filter((part) => part !== "")
          .map((part) => (part.startsWith("-") ? { id: part.slice(1), desc: true } : { id: part, desc: false })),
        filtering: { q: read("q") ?? "", status: isStatus(status) ? status : "all" },
        pagination: { pageIndex: toPageIndex(read("page")), pageSize: sizes.includes(size) ? size : undefined },
      };
    },
    serialize(state, defaults): UrlPatch {
      const { sorting = [], filtering, pagination } = state;
      const pageIndex = Math.min(pagination?.pageIndex ?? 0, lastPageIndex);
      const size = pagination?.pageSize;
      return {
        [`${prefix}sort`]: sorting.map((sort) => (sort.desc ? `-${sort.id}` : sort.id)).join(",") || null,
        [`${prefix}q`]: filtering?.q || null,
        [`${prefix}status`]: filtering === undefined || filtering.status === "all" ? null : filtering.status,
        [`${prefix}page`]: pageIndex === 0 ? null : String(pageIndex + 1),
        [`${prefix}size`]: size === undefined || size === defaults.pagination?.pageSize ? null : String(size),
      };
    },
  });

export const invoicesUrl = createInvoicesUrl();

export function applyPatch(search: string, patch: UrlPatch): string {
  const params = new URLSearchParams(search);
  for (const [name, value] of Object.entries(patch)) {
    if (value === null) params.delete(name);
    else params.set(name, value);
  }
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}
```

- `defineStateAdapter<{ filtering: InvoiceFilters }>()` types the filters and
  infers the rest. Called once, the function takes the filters as its fifth type
  parameter, after four you must also write out:
  `defineStateAdapter<TFeatures, TInput, TOutput, TExtra, TCustom>(config)`.
- `serialize` returns a patch and not a whole query string. Each table then
  changes only its own parameters, and leaves another table's, or a campaign
  tag, alone.
- The table drops sorts by unknown and unsortable columns. It checks neither
  filter values nor the page size, so `parse` does.

### The server

```tsx
// server.tsx
import { renderToStream } from "@solidjs/web";
import { resolveTableState, type RequestOf } from "@lunarhue/table-solid";
import type { Invoice } from "./invoice";
import { InvoicesPage } from "./invoices-page";
import { invoicesTable, invoicesUrl } from "./invoices-table";

export interface InvoiceDb {
  find(query: RequestOf<typeof invoicesTable>): Promise<{ readonly rows: readonly Invoice[]; readonly total: number }>;
}

/** GET /api/invoices?sort=-amount&status=overdue&page=2 */
export async function listInvoices(request: Request, db: InvoiceDb): Promise<Response> {
  const { search } = new URL(request.url);
  const { request: query } = resolveTableState(invoicesTable, invoicesUrl.parse(search));
  return Response.json(await db.find(query));
}

/** GET /invoices */
export const renderInvoices = (request: Request) =>
  renderToStream(() => <InvoicesPage search={new URL(request.url).search} />);
```

`resolveTableState` fills in the table's defaults and returns the request the
browser would send for that URL, without making a table. `renderToStream` waits
for the rows and sends them with the markup, so hydration needs no second
request.

### The browser

```ts
// url-search.ts
import { createSignal, flush, onSettled, type Accessor } from "solid-js";
import type { TransactionOptions } from "@lunarhue/table-solid";
import { applyPatch, type UrlPatch } from "./invoices-table";

export interface UrlSearch {
  readonly search: Accessor<string>;
  readonly write: (patch: UrlPatch, options?: TransactionOptions) => void;
}

/** The address bar's query string. Call it once per page and share it between tables. */
export function createUrlSearch(initial: string): UrlSearch {
  const [search, setSearch] = createSignal(initial);
  onSettled(() => {
    const sync = () => void setSearch(window.location.search);
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  });
  return {
    search,
    write(patch, options) {
      const { pathname, search: current, hash } = window.location;
      const next = applyPatch(current, patch);
      const url = `${pathname}${next}${hash}`;
      if (options?.replace) window.history.replaceState(null, "", url);
      else if (next !== current) window.history.pushState(null, "", url);
      setSearch(next);
      flush();
    },
  };
}
```

Two details in `write` matter:

- **`flush()`.** The URL can differ from what a command asked for, since
  `serialize` caps the page. Until Solid applies the write, the next command in
  the same handler builds on the uncapped page. After `flush()` it starts from
  the URL.
- **`window.location.search`.** It includes what another table wrote a moment
  ago.

```tsx
// invoices-page.tsx
import { createEffect, createMemo, createSignal, Errored, For, latest, Loading, onCleanup, untrack, type Accessor } from "solid-js";
import { isServer } from "@solidjs/web";
import {
  Cell,
  createColumnSort,
  createPagination,
  createTable,
  createTableBinding,
  createTableRequest,
  createTableRequestKey,
  createTableRows,
  createVisibleColumns,
  type RequestOf,
  type TableRowsView,
  type TableStore,
} from "@lunarhue/table-solid";
import { isStatus, statuses, type Invoice } from "./invoice";
import { applyPatch, createInvoicesUrl, invoicesTable, invoicesUrl } from "./invoices-table";
import { createUrlSearch, type UrlSearch } from "./url-search";

// The server needs a full address. Configure it, and don't build it from the request's Host header.
const api = isServer ? "http://localhost:3000" : "";

async function fetchInvoices(
  request: RequestOf<typeof invoicesTable>,
  signal: AbortSignal,
): Promise<{ rows: Invoice[]; total: number }> {
  // The API's own parameters have no prefix. With no defaults given, the page size is always sent.
  const query = applyPatch("", invoicesUrl.serialize(request, {}));
  const response = await fetch(`${api}/api/invoices${query}`, { signal });
  if (!response.ok) throw new Error(`The server answered ${response.status}.`);
  return response.json();
}

export function InvoicesPage(props: { readonly search: string }) {
  const url = createUrlSearch(untrack(() => props.search));
  return <Invoices url={url} />;
}

/** Give each table on the page its own `prefix`, and the same `url`. */
export function Invoices(props: { readonly url: UrlSearch; readonly prefix?: string }) {
  const { url, prefix } = untrack(() => ({ url: props.url, prefix: props.prefix }));
  const binding = createTableBinding(invoicesTable, createInvoicesUrl(prefix), { input: url.search, onWrite: url.write });
  const table = createTable(invoicesTable, () => ({ bind: binding.bind() }));
  const requestKey = createTableRequestKey(table);
  const request = createTableRequest(table);
  // The URL changes first, and the fetch follows. See "A key for the fetch" below.
  const [fetchKey, setFetchKey] = createSignal(untrack(requestKey));
  createEffect(requestKey, (key) => void setFetchKey(key), { defer: true });
  const remote = createMemo(async () => {
    const key = fetchKey();
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    const page = await fetchInvoices(untrack(request), controller.signal);
    return { ...page, key };
  });
  const view = createTableRows(
    table,
    () => latest(remote).rows,
    () => ({ totalCount: latest(remote).total, requestKey: latest(remote).key }),
  );
  const filters = () => binding.state().filtering;
  return (
    <section>
      <SearchBox applied={filters().q} read={() => table.filtering.get().q} write={(q) => table.filtering.set("q", q)} />
      <select
        aria-label="Status"
        value={filters().status}
        onChange={(event) => {
          const status = event.currentTarget.value;
          table.filtering.set("status", isStatus(status) ? status : "all");
        }}
      >
        <option value="all">All</option>
        <For each={statuses}>{(status) => <option value={status}>{status}</option>}</For>
      </select>
      <Errored
        fallback={(error, reset) => (
          <p role="alert">
            {String(error())} <button onClick={reset}>Retry</button>
          </p>
        )}
      >
        <Loading fallback={<p>Loading</p>}>
          <InvoiceRows table={table} view={view} />
        </Loading>
      </Errored>
    </section>
  );
}

function SearchBox(props: { readonly applied: string; readonly read: () => string; readonly write: (q: string) => void }) {
  const applied = createMemo(() => props.applied);
  // Holds what the user types, and goes back to the URL's value when that changes.
  const [text, setText] = createSignal(() => applied());
  let timer: ReturnType<typeof setTimeout> | undefined;
  onCleanup(() => clearTimeout(timer));
  return (
    <input
      type="search"
      aria-label="Search customers"
      value={text()}
      onInput={(event) => {
        const q = event.currentTarget.value;
        const before = props.read();
        setText(q);
        clearTimeout(timer);
        timer = setTimeout(() => {
          // Back or a link changed the filter while the timer ran. The newer URL wins.
          if (props.read() === before) props.write(q);
        }, 300);
      }}
    />
  );
}

function InvoiceRows(props: { readonly table: TableStore<typeof invoicesTable>; readonly view: Accessor<TableRowsView<Invoice>> }) {
  const { table, view } = untrack(() => ({ table: props.table, view: props.view }));
  const columns = createVisibleColumns(table);
  const pager = createPagination(table, view);
  createEffect(
    () => ({ page: pager.pageIndex, last: Math.max(0, pager.pageCount - 1), stale: view().isStale }),
    ({ page, last, stale }) => {
      if (stale || page <= last) return;
      // Solid ignores the `flush()` in `write` inside an effect, so step out of it first.
      // `replace`, or Back would return to the empty page.
      const timer = setTimeout(() => table.transaction(() => pager.setPage(last), { replace: true }));
      return () => clearTimeout(timer);
    },
  );
  return (
    <>
      <table aria-busy={view().isStale ? "true" : "false"}>
        <thead>
          <tr>
            <For each={columns()} keyed={(column) => column.id}>
              {(column) => {
                const sort = createColumnSort(table, () => column().id);
                return (
                  <th scope="col" aria-sort={sort.ariaSort}>
                    <button onClick={sort.toggle}>{column().label}</button>
                  </th>
                );
              }}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={view().rows}>
            {(row) => (
              <tr>
                <For each={columns()} keyed={(column) => column.id}>
                  {(column) => (
                    <td>
                      <Cell table={table} row={row} column={column()} />
                    </td>
                  )}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <button disabled={!pager.canPrev} onClick={pager.prev}>Previous</button>
      <span>Page {pager.pageNumber} of {pager.pageCount}</span>
      <button disabled={!pager.canNext} onClick={pager.next}>Next</button>
    </>
  );
}
```

- **One binding per set of parameters.** Two bindings that write the same names
  overwrite each other. For two tables, call `createUrlSearch` once and render
  `<Invoices url={url} prefix="paid." />` and
  `<Invoices url={url} prefix="overdue." />`.
- **A key for the fetch.** When a change starts a fetch in a memo, Solid holds
  that change back until the fetch ends. Here it would hold back the URL's
  signal, and a sort clicked during a slow filter would start from the old URL
  and drop the filter. So an effect copies the key into `fetchKey` once the URL
  has changed, and the rows read `latest(remote)`, which gives the page it has
  instead of waiting for the next. The README's simpler version, with
  `requestKey()` in the memo, is fine for a table that owns its state.
- **Busy.** The old rows stay up during a fetch. `view().isStale` is true then,
  because their `requestKey` isn't the table's. `isPending(view)` stays false.
- **Filter inputs.** They read `binding.state()`, so they show the URL's filters
  while the rows load.
- **Late commands.** A disposed component's table still calls `onWrite`. Without
  the `onCleanup` in `SearchBox`, a timer that outlives the page writes its old
  search to the next page's URL. Clear timers and abort requests that end in a
  table command.
- **Other routers.** With a router's own search params, keep the signal and call
  the router in `write`. See "Update `input` synchronously in `onWrite`" in the
  package's
  [agent skill](https://github.com/LunarHUE/table/blob/main/packages/solid/skills/table-solid/SKILL.md).

### Switch between the URL and the table

Whoever owns a slice of state keeps it for the table's life. Adding or removing
`bind` later throws `bind:owner`. To change owners, key the component that makes
the table, so Solid builds a new one:

```tsx
// embedded-invoices.tsx
import { createMemo, createSignal, Show, untrack } from "solid-js";
import { createFeatureState, createTable, createTableBinding, remoteFiltering } from "@lunarhue/table-solid";
import { invoicesTable, invoicesUrl } from "./invoices-table";
import { createUrlSearch, type UrlSearch } from "./url-search";

type Source = { readonly kind: "url"; readonly url: UrlSearch } | { readonly kind: "table" };

function InvoiceFilterText(props: { readonly source: Source }) {
  const source = untrack(() => props.source);
  const binding =
    source.kind === "url"
      ? createTableBinding(invoicesTable, invoicesUrl, { input: source.url.search, onWrite: source.url.write })
      : undefined;
  const table = createTable(invoicesTable, () => (binding ? { bind: binding.bind() } : {}));
  const filters = createFeatureState(table, remoteFiltering);
  return <input aria-label="Search" value={filters().q} onInput={(event) => table.filtering.set("q", event.currentTarget.value)} />;
}

export function EmbeddedInvoices(props: { readonly search: string }) {
  const url = createUrlSearch(untrack(() => props.search));
  const [linked, setLinked] = createSignal(true);
  // A memo, so the object changes only when the owner does.
  const source = createMemo((): Source => (linked() ? { kind: "url", url } : { kind: "table" }));
  return (
    <>
      <label>
        <input type="checkbox" checked={linked()} onChange={(event) => setLinked(event.currentTarget.checked)} />
        Keep filters in the URL
      </label>
      <Show when={source()} keyed>
        {(current) => <InvoiceFilterText source={current} />}
      </Show>
    </>
  );
}
```

`keyed` compares by identity. An object made in the JSX would remount the table
on every change.

## 3. Saved column layouts

```tsx
// saved-layout.tsx
import { For } from "solid-js";
import {
  columnLayout,
  createAllColumns,
  createStorageBinding,
  createTable,
  defineTable,
  type ColumnLayoutState,
} from "@lunarhue/table-solid";
import type { Invoice } from "./invoice";

const defaultLayout: ColumnLayoutState = {
  hidden: [],
  order: [],
  pinned: { start: ["customer"], end: [] },
  sizes: {},
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const idsOf = (value: unknown): readonly string[] =>
  Array.isArray(value) ? value.filter((id) => typeof id === "string") : [];

/** Reads what `JSON.parse` gave. Throwing means "nothing saved". */
export function parseLayout(saved: unknown): ColumnLayoutState {
  if (!isRecord(saved)) throw new Error("Not a saved layout.");
  const pinned = isRecord(saved["pinned"]) ? saved["pinned"] : {};
  const sizes = isRecord(saved["sizes"]) ? saved["sizes"] : {};
  return {
    hidden: idsOf(saved["hidden"]),
    order: idsOf(saved["order"]),
    pinned: { start: idsOf(pinned["start"]), end: idsOf(pinned["end"]) },
    sizes: Object.fromEntries(Object.entries(sizes).filter((entry): entry is [string, number] => typeof entry[1] === "number")),
  };
}

// Made once, outside the component. Two bindings on one key don't hear each other in the same tab.
const layoutBinding = createStorageBinding("invoices:layout:v1", { fallback: defaultLayout, parse: parseLayout });

const invoicesTable = defineTable<Invoice>()({
  getRowId: (invoice) => invoice.id,
  columns: (col) => [col.key("customer", { label: "Customer" }), col.key("status", { label: "Status" }), col.key("amount", { label: "Amount" })],
  features: [columnLayout()],
  initialState: { columnLayout: { pinned: { start: ["customer"], end: [] } } },
});

export function ColumnMenu() {
  const table = createTable(invoicesTable, { bind: { columnLayout: layoutBinding } });
  const columns = createAllColumns(table);
  return (
    <fieldset>
      <legend>Columns</legend>
      <For each={columns()} keyed={(column) => column.id}>
        {(column) => (
          <label>
            <input
              type="checkbox"
              checked={column().visible}
              onChange={() => table.columnLayout.toggleVisible(column().id)}
            />
            {column().label}
          </label>
        )}
      </For>
      <button type="button" onClick={table.columnLayout.reset}>Reset columns</button>
    </fieldset>
  );
}
```

- **Bad data.** `createStorageBinding` uses `fallback` for text that isn't JSON
  and when `parse` throws. The table then drops ids of columns it no longer has.
- **Reset.** `reset()` writes the definition's `initialState`, not `fallback` and
  not the layout the page loaded with. Keep `fallback` and `initialState` the
  same, as above, or Reset gives a layout new users never see.
- **Server rendering.** The server can't read `localStorage`. The binding's
  `getServerSnapshot` returns `fallback` for the server and for hydration, so the
  markup matches, and the saved layout follows right after. Your own
  `ExternalBinding` needs a `getServerSnapshot` too.

Users with a saved layout see the default for a moment. To avoid that, keep the
layout in a cookie, read it on the server, and start the table from it:

```tsx
// cookie-layout.tsx
import { createEffect, untrack } from "solid-js";
import { columnLayout, createFeatureState, createTable, defineTable, resolveTableState } from "@lunarhue/table-solid";
import type { Invoice } from "./invoice";
import { parseLayout } from "./saved-layout";

const invoicesTable = defineTable<Invoice>()({
  getRowId: (invoice) => invoice.id,
  columns: (col) => [col.key("customer"), col.key("amount")],
  features: [columnLayout()],
});

/** For the server: the layout in the cookie's value, or undefined. */
export function readLayout(cookie: string | undefined) {
  try {
    return parseLayout(JSON.parse(decodeURIComponent(cookie ?? "")));
  } catch {
    return undefined;
  }
}

/** `layout` must be the same value on the server and in the browser. */
export function createInvoicesTable(props: { readonly layout: ReturnType<typeof readLayout> }) {
  const saved = untrack(() => props.layout);
  // Checks the saved ids against the columns and gives the state its exact type.
  const { columnLayout: layout } = resolveTableState(invoicesTable, { columnLayout: saved }).state;
  const table = createTable(invoicesTable, { initialState: { columnLayout: layout } });
  createEffect(
    createFeatureState(table, columnLayout),
    (next) => {
      document.cookie = `invoices-layout=${encodeURIComponent(JSON.stringify(next))}; path=/; max-age=31536000; samesite=lax`;
    },
    { defer: true },
  );
  return table;
}
```

The table reads `initialState` once. A browser drops a cookie over about 4 kB,
so store the layout on the server if your table has many columns.

## 4. Permissions and bulk actions

### Restrict columns by role

`omitColumns` hides columns. It protects nothing, because anyone can call your
API. The server has to leave the fields out of the rows and turn down sorts and
filters on them:

```ts
// invoice-access.ts
import type { Invoice } from "./invoice";

export type Role = "admin" | "viewer";

/** `margin` is missing for roles that may not read it. */
export interface InvoiceWithMargin extends Invoice {
  readonly margin?: number;
}

export const omittedColumns = (role: Role): readonly "margin"[] => (role === "admin" ? [] : ["margin"]);

/** Server: what this role may receive. Lists the fields, so a new one stays private until you add it. */
export const redact = (role: Role, row: InvoiceWithMargin): InvoiceWithMargin => ({
  id: row.id,
  customer: row.customer,
  status: row.status,
  amount: row.amount,
  ...(role === "admin" && row.margin !== undefined ? { margin: row.margin } : {}),
});

/** Server: the sorts this role may use. Sorting by a hidden column gives away its order. */
export const allowedSorts = <T extends { readonly id: string }>(role: Role, sorts: readonly T[]): readonly T[] => {
  const omitted = new Set<string>(omittedColumns(role));
  return sorts.filter((sort) => !omitted.has(sort.id));
};
```

```tsx
// role-invoices.tsx
import { For, Show } from "solid-js";
import { Cell, createTable, createTableRows, createVisibleColumns, defineTable, sorting } from "@lunarhue/table-solid";
import { omittedColumns, type InvoiceWithMargin, type Role } from "./invoice-access";

export interface Session {
  readonly role: Role;
  /** Rows the server made for `role`. */
  readonly invoices: readonly InvoiceWithMargin[];
}

const invoicesTable = defineTable<InvoiceWithMargin>()({
  getRowId: (invoice) => invoice.id,
  columns: (col) => [
    col.key("customer", { label: "Customer", sortable: true }),
    col.key("margin", { label: "Margin", sortable: true }),
  ],
  features: [sorting()],
});

function RoleRows(props: { readonly session: Session }) {
  const table = createTable(invoicesTable, () => ({ omitColumns: omittedColumns(props.session.role) }));
  const view = createTableRows(table, () => props.session.invoices);
  const columns = createVisibleColumns(table);
  return (
    <table>
      <tbody>
        <For each={view().rows}>
          {(row) => (
            <tr>
              <For each={columns()} keyed={(column) => column.id}>
                {(column) => (
                  <td>
                    <Cell table={table} row={row} column={column()} />
                  </td>
                )}
              </For>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}

export function RoleInvoices(props: { readonly session: Session }) {
  return (
    <Show when={props.session.role} keyed>
      <RoleRows session={props.session} />
    </Show>
  );
}
```

Keep the role and its rows in one signal, and set them in one write. The table
then changes its columns and its rows together, and no cell reads a field the
new rows lack. If two requests bring them, fetch the rows first and write both
when they arrive.

Keying by role builds a new table on a switch. That drops the old role's rows,
selection and sort at once, and also covers a table that fetches its own rows,
which would otherwise show the old ones until the fetch ends. Leave `keyed` out
if the selection should survive the switch.

### Confirm a destructive bulk action

"Delete all matching" is about rows the browser never loaded, and they can
change while the dialog is open. So ask twice:

1. The browser sends the selection's `target` and the filters. The server
   answers with the matching ids and a version of them.
2. The dialog shows how many rows that is. Confirming sends the ids and the
   version back.
3. If the version no longer matches, the server answers 409 and deletes nothing.
   The browser asks for a new preview, and the user confirms again.

```ts
// bulk-delete-server.ts
import { resolveTableState, type RequestOf, type SelectionTarget } from "@lunarhue/table-solid";
import { invoicesTable, invoicesUrl, type InvoiceFilters } from "./invoices-table";

export interface DeletePlan {
  readonly ids: readonly string[];
  readonly version: string;
}

export interface BulkDb {
  /** The ids this user may delete, with locked rows left out, and a hash of the ids and their revisions. */
  planDelete(filters: InvoiceFilters, target: SelectionTarget): Promise<DeletePlan>;
  /** Checks access and the version and deletes, in one transaction. False when the version changed. */
  deleteIfUnchanged(plan: DeletePlan): Promise<boolean>;
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null;
const isIds = (value: unknown): value is readonly string[] => Array.isArray(value) && value.every((id) => typeof id === "string");

function parseTarget(body: unknown): SelectionTarget | undefined {
  if (!isRecord(body)) return undefined;
  if (body["kind"] === "ids" && isIds(body["ids"])) return { kind: "ids", ids: body["ids"] };
  if (body["kind"] === "all" && isIds(body["except"])) return { kind: "all", except: body["except"] };
  return undefined;
}

/** POST /api/invoices/delete-preview?status=overdue */
export async function previewDelete(request: Request, db: BulkDb): Promise<Response> {
  const target = parseTarget(await request.json());
  if (!target) return new Response("Bad target", { status: 400 });
  const query: RequestOf<typeof invoicesTable> = resolveTableState(
    invoicesTable,
    invoicesUrl.parse(new URL(request.url).search),
  ).request;
  return Response.json(await db.planDelete(query.filtering, target));
}

/** POST /api/invoices/delete */
export async function confirmDelete(request: Request, db: BulkDb): Promise<Response> {
  const body: unknown = await request.json();
  if (!isRecord(body) || !isIds(body["ids"]) || typeof body["version"] !== "string") return new Response("Bad plan", { status: 400 });
  const done = await db.deleteIfUnchanged({ ids: body["ids"], version: body["version"] });
  return new Response(null, { status: done ? 204 : 409 });
}
```

In the browser, the plan belongs to one selection and one set of filters:

```tsx
// bulk-delete.tsx
import { createEffect, createMemo, createSignal, isPending, Show, untrack, type Accessor } from "solid-js";
import {
  createSelection,
  stableStringify,
  type SelectionTable,
  type SelectionTarget,
  type TableRowsView,
} from "@lunarhue/table-solid";
import type { DeletePlan } from "./bulk-delete-server";

const post = (url: string, body: unknown, signal?: AbortSignal) =>
  fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });

export function BulkDelete(props: {
  readonly table: SelectionTable;
  readonly view: Accessor<TableRowsView<unknown>>;
  /** The filters as a query string, such as `?status=overdue`. */
  readonly filters: string;
  /** Loads the rows again after a delete. */
  readonly onDeleted: () => void;
}) {
  const { table, view } = untrack(() => ({ table: props.table, view: props.view }));
  const summary = createSelection(table, view);
  // Recipe 2's rows are stale during a fetch. The README's, which fetch from the request key itself, are pending.
  const busy = () => view().isStale || isPending(view);
  const [plan, setPlan] = createSignal<DeletePlan>();
  const [deleting, setDeleting] = createSignal(false);
  const [message, setMessage] = createSignal("");
  let preview: AbortController | undefined;

  const cancel = () => {
    preview?.abort();
    preview = undefined;
    setPlan(undefined);
  };

  // A new selection or filter, and an unmount, make the plan invalid.
  const scope = createMemo(() => stableStringify([summary().target, props.filters]));
  createEffect(scope, () => cancel);

  const requestPlan = async (target: SelectionTarget, filters: string) => {
    cancel();
    const controller = new AbortController();
    preview = controller;
    try {
      const response = await post(`/api/invoices/delete-preview${filters}`, target, controller.signal);
      if (!response.ok) throw new Error(`The server answered ${response.status}.`);
      const next: DeletePlan = await response.json();
      // The body can finish after `cancel`.
      if (!controller.signal.aborted) setPlan(next);
    } catch (error) {
      if (!controller.signal.aborted) setMessage(String(error));
    }
  };

  const confirm = async (confirmed: DeletePlan) => {
    const { target } = summary();
    const { filters, onDeleted } = props;
    setDeleting(true);
    try {
      const response = await post("/api/invoices/delete", confirmed);
      if (response.status === 409) {
        setMessage("These invoices changed. Check the new count and confirm again.");
        await requestPlan(target, filters);
        return;
      }
      if (!response.ok) throw new Error(`The server answered ${response.status}.`);
      setMessage(`Deleted ${confirmed.ids.length} invoices.`);
      table.selection.clear();
      onDeleted();
    } catch (error) {
      setMessage(String(error));
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div>
      <button
        disabled={busy() || deleting() || summary().count === 0}
        onClick={() => {
          setMessage("");
          void requestPlan(summary().target, props.filters);
        }}
      >
        Delete selected
      </button>
      <Show when={plan()}>
        {(current) => (
          <div role="group" aria-label="Confirm delete">
            <p>Delete {current().ids.length} invoices?</p>
            <button disabled={busy() || deleting()} onClick={() => void confirm(current())}>Delete</button>
            <button disabled={deleting()} onClick={cancel}>Cancel</button>
          </div>
        )}
      </Show>
      <p role="status">{message()}</p>
    </div>
  );
}
```

- **Count.** `summary().count` is `undefined` when all matching rows are selected
  and the total isn't known. The dialog shows the server's count, which is the
  one that matters.
- **Stale rows.** While `busy()` is true the rows belong to the previous
  request. Disable the row and header checkboxes too, with
  `disabled={busy() || !props.cell.canSelect}`, or a user can select rows that
  are about to disappear.
- **Filters.** A filter change clears an "all matching" selection by itself and
  keeps ids picked one by one. `scope` drops the plan in both cases.
- **`canSelect`.** The browser can't check it on pages it hasn't loaded, so
  `planDelete` must apply the same rule.

Pass `filters` from the applied state. With the binding from recipe 2:

```ts
// bulk-filters.ts
import type { StateOf } from "@lunarhue/table-solid";
import { applyPatch, invoicesUrl, type invoicesTable } from "./invoices-table";

/** `filters={filtersQuery(binding.state())}` */
export const filtersQuery = (state: StateOf<typeof invoicesTable>): string =>
  applyPatch("", invoicesUrl.serialize({ filtering: state.filtering }, {}));
```

## 5. Sticky columns, filter drafts, detail rows and custom features

### Sticky columns under grouped headers

```tsx
// pinned-invoices.tsx
import { For, Show } from "solid-js";
import {
  Cell,
  columnLayout,
  columnSizeVars,
  createHeaderGroups,
  createTable,
  createTableRows,
  createVisibleColumns,
  defineTable,
  Header,
  pinStyle,
} from "@lunarhue/table-solid";
import { createColumnResize } from "@lunarhue/table-solid/a11y";
import type { Invoice } from "./invoice";

const defaultWidth = 160;

const invoicesTable = defineTable<Invoice>()({
  getRowId: (invoice) => invoice.id,
  columns: (col) => [
    col.key("id", { label: "Number", group: "Invoice" }),
    col.key("customer", { label: "Customer", group: "Invoice" }),
    col.key("status", { label: "Status" }),
    col.key("amount", { label: "Amount" }),
  ],
  features: [columnLayout()],
  initialState: { columnLayout: { pinned: { start: ["id"], end: ["amount"] } } },
});

const widthOf = (id: string) => `var(--col-${id}-size, ${defaultWidth}px)`;

export function PinnedInvoices(props: { readonly invoices: readonly Invoice[] }) {
  const table = createTable(invoicesTable);
  const view = createTableRows(table, () => props.invoices);
  const headerGroups = createHeaderGroups(table, { splitZones: true });
  const columns = createVisibleColumns(table);
  const resize = createColumnResize(table, { defaultSize: defaultWidth });
  return (
    <div class="scroll" style={{ ...columnSizeVars(columns()), ...resize.previewVars() }}>
      <table class="pinned">
        <colgroup>
          <For each={columns()} keyed={(column) => column.id}>
            {(column) => <col style={{ width: widthOf(column().id) }} />}
          </For>
        </colgroup>
        <thead>
          <For each={headerGroups()} keyed={(group) => group.id}>
            {(group) => (
              <tr>
                <For each={group().headers} keyed={(header) => header.id}>
                  {(header) => (
                    <Show when={!header().isPlaceholder}>
                      <th
                        scope={header().column ? "col" : "colgroup"}
                        colspan={header().colSpan}
                        rowspan={header().rowSpan}
                        style={pinStyle(columns(), header(), { defaultWidth })}
                      >
                        <Header table={table} header={header()} rows={view().rows} />
                        <Show when={header().column}>
                          {(column) => <span {...resize.handleProps(column())} class="resize-handle" />}
                        </Show>
                      </th>
                    </Show>
                  )}
                </For>
              </tr>
            )}
          </For>
        </thead>
        <tbody>
          <For each={view().rows}>
            {(row) => (
              <tr>
                <For each={columns()} keyed={(column) => column.id}>
                  {(column) => (
                    <td style={pinStyle(columns(), column(), { defaultWidth })}>
                      <Cell table={table} row={row} column={column()} />
                    </td>
                  )}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
}
```

```css
.scroll { overflow-x: auto; }
/* Collapsed borders scroll away from sticky cells. */
.pinned { table-layout: fixed; width: max-content; border-collapse: separate; border-spacing: 0; }
.pinned :is(th, td) { box-sizing: border-box; background: Canvas; }
.pinned :is(th, td)[style*="sticky"] { z-index: 1; }
```

A second pinned column gets `left: calc(var(--col-id-size, 160px))`, and a third
adds the next variable to the sum. The sums live in CSS, so a drag changes one
variable on `.scroll` and every pinned cell moves without rendering again.

"Invoice" covers a pinned and an unpinned column. `splitZones` ends the group at
the edge of the pinned zone, which gives each half its own cell and its own
offset. The label then shows twice, and a screen reader reads it twice. The
offsets are for left-to-right tables.

### Filters with an Apply button

`createFilterDraft` from core reports only its own edits, so a Solid component
that used it had to copy the draft into a signal and follow the table as well.
`createFilterDraftState` does both:

```tsx
// filter-dialog.tsx
import { For, untrack } from "solid-js";
import { createFilterDraftState, type FilteringTable } from "@lunarhue/table-solid";
import { isStatus, statuses } from "./invoice";
import type { InvoiceFilters } from "./invoices-table";

export function FilterDialog(props: { readonly table: FilteringTable<InvoiceFilters>; readonly onClose: () => void }) {
  const draft = createFilterDraftState(untrack(() => props.table), { commit: "edited" });
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        draft.commit();
        props.onClose();
      }}
    >
      <label>
        Customer <input value={draft.value().q} onInput={(event) => draft.set("q", event.currentTarget.value)} />
      </label>
      <label>
        Status{" "}
        <select
          value={draft.value().status}
          onChange={(event) => {
            const status = event.currentTarget.value;
            draft.set("status", isStatus(status) ? status : "all");
          }}
        >
          <option value="all">All</option>
          <For each={statuses}>{(status) => <option value={status}>{status}</option>}</For>
        </select>
      </label>
      <button disabled={!draft.dirty()}>Apply</button>
      <button
        type="button"
        onClick={() => {
          draft.discard();
          props.onClose();
        }}
      >
        Cancel
      </button>
    </form>
  );
}
```

Apply makes one table write, so a URL-bound table gets one history entry.
`commit: "edited"` keeps a filter that changed elsewhere while the dialog was
open. Leave it out when filters depend on each other, such as a country and its
city.

### Detail rows

For one detail row per row, use `expansion()`, as in
[Expand rows](https://github.com/LunarHUE/table/tree/main/packages/solid#expand-rows)
in the README. For several, such as an order's lines, write a feature with a
`"flatten"` stage:

```tsx
// order-lines.tsx
import { For, Show } from "solid-js";
import {
  Cell,
  createTable,
  createTableRows,
  createVisibleColumns,
  defineFeature,
  defineTable,
  featureOf,
  pagination,
  type CellApi,
  type RowLike,
} from "@lunarhue/table-solid";

export interface Order {
  readonly id: string;
  readonly customer: string;
  readonly lines: readonly { readonly sku: string; readonly quantity: number }[];
}

const orderLines = defineFeature.forRow<Order>()({
  name: "orderLines",
  state: {
    initial: (): readonly string[] => [],
    keyed: "row",
    keyedRead: (open, rowId) => open.includes(rowId),
    // Lines don't change which orders match, so paging and selection stay put.
    rowsEffect: "view",
  },
  api: (ctx) => ({
    toggle: (rowId: string) =>
      ctx.setState((open) => (open.includes(rowId) ? open.filter((id) => id !== rowId) : [...open, rowId])),
  }),
  rowStage: {
    phase: "flatten",
    run: (rows, { state: open }) =>
      rows.flatMap((row): readonly RowLike<Order>[] => {
        const canExpand = row.original.lines.length > 0;
        const isExpanded = canExpand && open.includes(row.id);
        const order = { ...row, canExpand, isExpanded };
        if (!isExpanded) return [order];
        const lines = row.original.lines.map(
          (line, index): RowLike<Order> => ({
            kind: "detail",
            id: `${row.id}/${line.sku}`,
            index,
            depth: row.depth + 1,
            parentId: row.id,
            original: row.original,
          }),
        );
        return [order, ...lines];
      }),
  },
});

function ExpandCell(props: { readonly cell: CellApi<unknown, Order> }) {
  return (
    <Show when={props.cell.row.canExpand}>
      <button
        aria-expanded={props.cell.row.isExpanded ? "true" : "false"}
        aria-label={`Lines of order ${props.cell.row.id}`}
        onClick={() => featureOf(props.cell.table, orderLines).toggle(props.cell.row.id)}
      >
        {props.cell.row.isExpanded ? "−" : "+"}
      </button>
    </Show>
  );
}

const ordersTable = defineTable<Order>()({
  getRowId: (order) => order.id,
  columns: (col) => [col.custom("expand", { label: "Lines", cell: ExpandCell }), col.key("customer", { label: "Customer" })],
  features: [orderLines(), pagination({ sizes: [25] })],
});

export function Orders(props: { readonly orders: readonly Order[] }) {
  const table = createTable(ordersTable);
  const view = createTableRows(table, () => props.orders);
  const columns = createVisibleColumns(table);
  return (
    <table>
      <tbody>
        <For each={view().rows} keyed={(row) => `${row.kind}:${row.id}`}>
          {(row) => (
            <Show
              when={row().kind === "detail"}
              fallback={
                <tr>
                  <For each={columns()} keyed={(column) => column.id}>
                    {(column) => (
                      <td>
                        <Cell table={table} row={row()} column={column()} />
                      </td>
                    )}
                  </For>
                </tr>
              }
            >
              <tr>
                <td colspan={columns().length}>
                  {row().original.lines[row().index]?.sku} × {row().original.lines[row().index]?.quantity}
                </td>
              </tr>
            </Show>
          )}
        </For>
      </tbody>
    </table>
  );
}
```

- A detail row's `original` is its order. This feature puts the line's position
  in `index`, so the row can find its line.
- Key the loop, and by `kind:id`. A toggle makes a new object for the toggled
  order, and an unkeyed loop would remount it and drop focus from its button.
  `kind` keeps a detail row apart from a data row with the same id.
- Set `canExpand` and `isExpanded` on the data rows, so cells read them from
  `props.cell.row`.

### A feature with row state, cell state and a column part

This table stars rows and lets some columns be edited:

```tsx
// editable-invoices.tsx
import { For, Show } from "solid-js";
import {
  Cell,
  cellKey,
  createCellState,
  createRowState,
  createTable,
  createTableRows,
  createVisibleColumns,
  defineFeature,
  defineTable,
  featureOf,
  findFeaturePart,
  part,
  type CellApi,
} from "@lunarhue/table-solid";
import type { Invoice } from "./invoice";

const stars = defineFeature({
  name: "stars",
  state: {
    initial: (): readonly string[] => [],
    keyed: "row",
    keyedRead: (ids, rowId) => ids.includes(rowId),
    rowsEffect: "none",
  },
  api: (ctx) => ({
    toggle: (rowId: string) =>
      ctx.setState((ids) => (ids.includes(rowId) ? ids.filter((id) => id !== rowId) : [...ids, rowId])),
  }),
});

const edits = defineFeature({
  name: "edits",
  state: {
    initial: (): Readonly<Record<string, string>> => ({}),
    keyed: "cell",
    keyedRead: (drafts, key): string | undefined => drafts[key],
    rowsEffect: "none",
  },
  api: (ctx) => ({
    set: (rowId: string, columnId: string, text: string) =>
      ctx.setState((drafts) => ({ ...drafts, [cellKey(rowId, columnId)]: text })),
  }),
});

interface EditableConfig {
  readonly maxLength: number;
}

/** Marks a column as editable: `parts: [editable({ maxLength: 80 })]`. */
const editable = (config: EditableConfig) => part(edits, config);

const isEditableConfig = (config: unknown): config is EditableConfig =>
  typeof config === "object" && config !== null && "maxLength" in config && typeof config.maxLength === "number";

function StarCell(props: { readonly cell: CellApi<unknown, Invoice> }) {
  const starred = createRowState(props.cell.table, () => props.cell.row.id, stars, (value) => value ?? false);
  return (
    <button
      aria-pressed={starred() ? "true" : "false"}
      aria-label={`Star ${props.cell.row.id}`}
      onClick={() => featureOf(props.cell.table, stars).toggle(props.cell.row.id)}
    >
      {starred() ? "★" : "☆"}
    </button>
  );
}

function TextCell(props: { readonly cell: CellApi<string, Invoice> }) {
  const draft = createCellState(props.cell.table, () => props.cell.row.id, () => props.cell.column.id, edits);
  const config = () => {
    const { column } = props.cell.column;
    const found = findFeaturePart("edits", column.parts, column.cell)?.config;
    return isEditableConfig(found) ? found : undefined;
  };
  return (
    <Show when={config()} fallback={props.cell.value}>
      {(options) => (
        <input
          aria-label={`${props.cell.column.label ?? props.cell.column.id} of ${props.cell.row.id}`}
          maxlength={options().maxLength}
          value={draft() ?? props.cell.value}
          onInput={(event) =>
            featureOf(props.cell.table, edits).set(props.cell.row.id, props.cell.column.id, event.currentTarget.value)
          }
        />
      )}
    </Show>
  );
}

const invoicesTable = defineTable<Invoice>()({
  getRowId: (invoice) => invoice.id,
  columns: (col) => [
    col.custom("star", { label: "Star", cell: StarCell }),
    col.key("id", { label: "Number", cell: TextCell }),
    col.key("customer", { label: "Customer", cell: TextCell, parts: [editable({ maxLength: 80 })] }),
  ],
  features: [stars(), edits()],
});

export function EditableInvoices(props: { readonly invoices: readonly Invoice[] }) {
  const table = createTable(invoicesTable);
  const view = createTableRows(table, () => props.invoices);
  const columns = createVisibleColumns(table);
  return (
    <table>
      <tbody>
        <For each={view().rows}>
          {(row) => (
            <tr>
              <For each={columns()} keyed={(column) => column.id}>
                {(column) => (
                  <td>
                    <Cell table={table} row={row} column={column()} />
                  </td>
                )}
              </For>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}
```

- `keyed` and `keyedRead` split the state by row or cell. A keystroke wakes the
  edited cell only.
- Pass the factory, `stars`, to `createRowState`. The value then has the type
  `keyedRead` returns. With the name `"stars"` it is `unknown`.
- Only `selectable()` adds members to `props.cell`. For your own part, read the
  config with `findFeaturePart`. It looks in the column's `parts` first and then
  at parts attached with `defineCell`.
- `part(edits, …)` makes `defineTable` require the `edits` feature.
- `rowsEffect: "none"` says that stars and drafts don't change the rows, so the
  row stages don't run.

## 6. Large tables and live updates

### Mount fewer cells

The time to show a page grows with the cells you mount, not with the rows in the
array. Above a few hundred rows, use `pagination()` or mount only the rows on
screen. With rows of one fixed height, a window takes a few lines:

```tsx
// windowed-invoices.tsx
import { createMemo, createSignal, For } from "solid-js";
import { Cell, createTable, createTableRows, createVisibleColumns, defineTable, sorting } from "@lunarhue/table-solid";
import type { Invoice } from "./invoice";

const rowHeight = 32;
const height = 640;
const overscan = 5;

const invoicesTable = defineTable<Invoice>()({
  getRowId: (invoice) => invoice.id,
  columns: (col) => [col.key("customer", { label: "Customer", sortable: true }), col.key("amount", { label: "Amount", sortable: true })],
  features: [sorting()],
});

export function WindowedInvoices(props: { readonly invoices: readonly Invoice[] }) {
  const table = createTable(invoicesTable);
  const view = createTableRows(table, () => props.invoices);
  const columns = createVisibleColumns(table);
  const [scrollTop, setScrollTop] = createSignal(0);
  const count = Math.ceil(height / rowHeight) + 2 * overscan;
  // A memo of a number, so scrolling within one row changes nothing below.
  const first = createMemo(() => {
    const top = Math.floor(scrollTop() / rowHeight) - overscan;
    return Math.max(0, Math.min(top, view().rows.length - count));
  });
  const rows = createMemo(() => view().rows.slice(first(), first() + count));
  return (
    <div style={{ height: `${height}px`, "overflow-y": "auto" }} onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}>
      <table aria-rowcount={view().rows.length}>
        <tbody>
          <tr aria-hidden="true" style={{ height: `${first() * rowHeight}px` }} />
          <For each={rows()}>
            {(row, index) => (
              <tr aria-rowindex={first() + index() + 1} style={{ height: `${rowHeight}px` }}>
                <For each={columns()} keyed={(column) => column.id}>
                  {(column) => (
                    <td>
                      <Cell table={table} row={row} column={column()} />
                    </td>
                  )}
                </For>
              </tr>
            )}
          </For>
          <tr aria-hidden="true" style={{ height: `${Math.max(0, view().rows.length - first() - count) * rowHeight}px` }} />
        </tbody>
      </table>
    </div>
  );
}
```

The row loop has no `keyed` function, so rows that stay on screen keep their
elements while you scroll. A row that scrolls away loses its focus and any text
typed in it, so keep edits in table state, as in recipe 5.

Neither paging nor a window makes sorting cheaper, since the browser still sorts
every row. Sorting 100,000 rows takes a few hundred milliseconds, and so does
every new rows array while a sort is on. If that is too slow, use `remoteSorting()`,
`remoteFiltering()` and `remotePagination()`.

### Keep live values out of the rows

A changed row needs a new array and a new object, and each new array runs the
row stages again. At several ticks a second over 100,000 rows, the table does
nothing else. Keep values that change that often in a store keyed by row id, and
read them in the cell:

```tsx
// live-prices.tsx
import { createStore, For, onSettled } from "solid-js";
import { Cell, createTable, createTableRows, createVisibleColumns, defineTable, pagination, sorting, type CellApi } from "@lunarhue/table-solid";

export interface Asset {
  readonly id: string;
  readonly name: string;
}

export interface Tick {
  readonly id: string;
  readonly price: number;
}

interface LiveMeta {
  readonly priceOf: (id: string) => number | undefined;
}

function PriceCell(props: { readonly cell: CellApi<unknown, Asset, object, LiveMeta> }) {
  return <span>{props.cell.meta.priceOf(props.cell.row.id)?.toFixed(2) ?? "–"}</span>;
}

const assetsTable = defineTable<Asset, LiveMeta>()({
  getRowId: (asset) => asset.id,
  columns: (col) => [col.key("name", { label: "Name", sortable: true }), col.custom("price", { label: "Price", cell: PriceCell })],
  features: [sorting(), pagination({ sizes: [50] })],
});

export function LiveAssets(props: {
  readonly assets: readonly Asset[];
  /** Calls the listener with each batch of ticks, and returns its unsubscribe. */
  readonly subscribe: (listener: (ticks: readonly Tick[]) => void) => () => void;
}) {
  const [prices, setPrices] = createStore<Record<string, number>>({});
  onSettled(() =>
    props.subscribe((ticks) =>
      setPrices((draft) => {
        for (const tick of ticks) draft[tick.id] = tick.price;
      }),
    ),
  );
  const table = createTable(assetsTable, { meta: { priceOf: (id) => prices[id] } });
  const view = createTableRows(table, () => props.assets);
  const columns = createVisibleColumns(table);
  return (
    <table>
      <tbody>
        <For each={view().rows}>
          {(row) => (
            <tr>
              <For each={columns()} keyed={(column) => column.id}>
                {(column) => (
                  <td>
                    <Cell table={table} row={row} column={column()} />
                  </td>
                )}
              </For>
            </tr>
          )}
        </For>
      </tbody>
    </table>
  );
}
```

A store tracks each id apart, so a tick wakes one cell. The rows array stays the
same and no row stage runs.

The table can't sort or filter by a value it doesn't have, so the price column
above isn't sortable. To sort by price, copy the prices into the rows every few
seconds or when the user asks, and keep the live cell for what happens between.
Don't put live values in a `role="status"` element. A screen reader would read
every tick.
