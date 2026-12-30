# @lunarhue/table-solid

Headless tables for Solid 2, from [table](https://github.com/LunarHUE/table).

```sh
npm install @lunarhue/table-solid solid-js @solidjs/web
```

Each primitive mirrors one part of the table's state in a signal, for the
life of the component that made it. Toggling one row's selection wakes that
row's cell and nothing else: not the other rows, not the row list.

```tsx
import { For, Show } from "solid-js";
import { Cell, createHeaderGroups, createPagination, createTable, createTableRows, createVisibleColumns, Header } from "@lunarhue/table-solid";
import { usersTable } from "./users-table";

function Users(props: { users: readonly User[] }) {
  const table = createTable(usersTable);
  const view = createTableRows(table, () => props.users);
  const headerGroups = createHeaderGroups(table);
  const columns = createVisibleColumns(table);
  const pager = createPagination(table, view);
  return (
    <>
      <table>
        <thead>
          <For each={headerGroups()} keyed={(group) => group.id}>
            {(group) => (
              <tr>
                <For each={group().headers} keyed={(header) => header.id}>
                  {(header) => (
                    <Show when={!header().isPlaceholder}>
                      <th colspan={header().colSpan} rowspan={header().rowSpan}>
                        <Header table={table} header={header()} rows={view().rows} />
                      </th>
                    </Show>
                  )}
                </For>
              </tr>
            )}
          </For>
        </thead>
        <tbody>
          <For each={view().rows} keyed={(row) => row.id}>
            {(row) => (
              <tr>
                <For each={columns()} keyed={(column) => column.id}>
                  {(column) => <td><Cell table={table} row={row()} column={column()} /></td>}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <button disabled={!pager.canNext} onClick={pager.next}>Next</button>
    </>
  );
}
```

The [recipes guide](https://github.com/LunarHUE/table/blob/main/packages/solid/docs/recipes.md)
has complete components for accessible headers, URL state with server
rendering, saved layouts, bulk actions, sticky columns, custom features and
large tables.

Key the row, column and header loops by `id`, as above, and call `row()`,
`column()` and `header()` to read the item. A plain `<For>` keys by object
identity. Hiding or resizing a column makes new column and header objects, so
it would remount every cell and drop focus from a resize handle. An edit to a
row makes a new row object, so it would remount that row and drop focus from an
input in it.

Row ids are unique in the built-in features. If your own row stage gives a
detail row its parent's id, key by both:
``keyed={(row) => `${row.kind}:${row.id}`}``.

Cell components take one prop, `cell`, and read it without destructuring:
`props.cell.value`. Put feature parts on the column, once for its cell and
header:

```tsx
col.custom("select", { parts: [selectable()], cell: SelectCell, header: SelectAllHeader })
```

`selectable()` gives the cell `selected`, `canSelect` and `toggleSelected`, and
the header `checked`, `indeterminate` and `toggle`. No other part adds members,
and a footer gets none. For a custom feature, read its state in the cell with
`createRowState` or `createCellState`. To share a select column between tables,
make it with `defineColumn("select", { ... })`.

Commands that take no arguments, such as `pager.next`, `all.toggle`,
`table.selection.clear` and `props.cell.toggleSelected`, can go straight into
`onClick` or `onChange`. `pager.setPage`,
`pager.setPageSize` and `pager.setCursor` take an argument, so wrap them in a
function, as in `onClick={() => pager.setPage(0)}`.

`createSelectAll` and `createSelection` return objects of getters, as
`createPagination` does:

```tsx
const all = createSelectAll(table, () => view().rows);
const summary = createSelection(table, view);

<input type="checkbox" checked={all.checked} onChange={all.toggle} />
<span>{summary.count} selected</span>
```

Read the values without destructuring them, which would read them once.

Before 0.2.0 both returned accessors. `all().checked` and `summary().count`
still work, but the call is deprecated and a later minor release removes it. To
migrate, drop the `()` and pass `all.toggle` to `onChange` directly. An
accessor of your own that wraps one, such as `() => summary().count`, becomes
`() => summary.count`.

`defineCell(SelectCell, selectable())` is deprecated. It still works, but
its parts stay with that exact component. A second call replaces them in every
column, and the component `withProps` returns doesn't have them. Move the part
to the column. Two columns can then use one component with different parts:

```tsx
col.custom("page", { parts: [selectable({ scope: "page" })], header: SelectAllHeader }),
col.custom("matching", { parts: [selectable({ scope: "matching" })], header: SelectAllHeader }),
```

`createTable` takes its options, or an accessor of them, and passes changes
to `omitColumns`, `meta` and controlled feature bindings to the table. On the
server every primitive reads the table's server snapshot and subscribes to
nothing.

With `remoteSorting()`, `createTableRequest` leaves out sorts by columns in
`omitColumns` and updates when `omitColumns` changes. The sort state keeps
them, so the sort comes back with the column. The server must still check which
columns the user may read and sort by.

## Draw grouped headers

When some columns have a `group`, the table has two header rows. A column
outside every group spans both, and the second row holds a placeholder where
the `rowspan` already covers it. Skip cells with `isPlaceholder`, as in the
first example, or the label shows twice and pushes the other cells over.

A cell over a group has no column, so `header().column` and `header().columnId`
can be `undefined`. Use `<Show>` to narrow the column instead of writing
`header().columnId!`:

```tsx
<Show when={header().column} fallback={header().label}>
  {(column) => <SortButton columnId={column().id} label={header().label} />}
</Show>
```

`SortButton` stands for your own component.

## Pin columns

`pinStyle` gives a cell of a column pinned with `columnLayout()` its CSS:
`position: sticky` and an offset. It takes the shown columns, and a column or a
header cell. With grouped headers, pass `splitZones: true` so a group's cell
ends at the edge of a pinned zone.

```tsx
const headerGroups = createHeaderGroups(table, { splitZones: true });
const columns = createVisibleColumns(table);

<For each={group().headers} keyed={(header) => header.id}>
  {(header) => (
    <Show when={!header().isPlaceholder}>
      <th colspan={header().colSpan} rowspan={header().rowSpan} style={pinStyle(columns(), header())}>
        <Header table={table} header={header()} rows={view().rows} />
      </th>
    </Show>
  )}
</For>
```

The offsets add up the variables `columnSizeVars` puts on the container, so a
resize moves pinned cells by changing one variable. Give every cell the same
width as the offsets count on, `var(--col-<id>-size, 120px)`, and column ids
that are valid in a CSS variable's name. `{ defaultWidth: 160 }` as the third
argument changes the 120. The offsets are for left-to-right tables.

A split group shows its label once per zone, and a screen reader reads it each
time. Leave `splitZones` out if your pinned columns aren't in groups.

## Starting state

Pass `initialState` to start one table from saved state, without a new
definition. Give each slice whole.

```tsx
const table = createTable(usersTable, { initialState: { columnLayout: saved } });
```

For each slice the table uses the first of these it has:

1. `bind`
2. `initialState` from `createTable`
3. `initialState` from `defineTable`
4. the feature's own default

The table reads the option once, when it is made, and ignores later changes.
`reset()` goes back to the definition's `initialState` or the feature's
default, not to the state you passed here. Server renders use the state too, so
pass the same value on the server and in the browser.

## Pass new references when data changes

`createTableRows` caches rows by reference. When data changes, give it a new
array, with a new object for each changed row. Mutating either in place leaves
the row count, sorting and filtering stale.

A `createStore` array keeps the same reference when you mutate it, so wrap it
in Solid's `deep`:

```tsx
import { createStore, deep } from "solid-js";

const [users, setUsers] = createStore<User[]>([]);
const view = createTableRows(table, () => deep(users));
```

`() => users` misses every mutation. `() => [...users]` picks up added and
removed rows but misses edits to a row's fields.

## Sort from the headers

`createColumnSort(table, columnId)` gives a sortable header its direction,
`aria-sort` value and click handler:

```tsx
import { Show, untrack } from "solid-js";
import { createColumnSort, type SortingTable } from "@lunarhue/table-solid";

function SortableHeader(props: { readonly table: SortingTable; readonly columnId: string; readonly label: string }) {
  // The table never changes, so one untracked read is enough.
  const sort = createColumnSort(untrack(() => props.table), () => props.columnId);
  return (
    <th aria-sort={sort.ariaSort}>
      <button onClick={sort.toggle}>
        {props.label}
        <Show when={sort.priority}>
          <span class="sr-only">, sort priority {sort.priority}</span>
        </Show>
      </button>
    </th>
  );
}
```

- A click sorts by the column alone. A Shift-click keeps the other sorted
  columns. To sort by several columns another way, call
  `table.sorting.toggle(id, { multi: true })` yourself.
- `sort.dir` is `"asc"`, `"desc"` or `false`, for an icon.
- `sort.ariaSort` is set only on the first column in the sort, because ARIA
  allows `aria-sort` on one header at a time. `sort.priority` counts from 1
  when more than one column is sorted, so put it in the button's text for
  screen readers, as above.
- Read these values without destructuring them.

`aria-sort` can't describe a sort by several columns. Announce the whole sort
in a live region outside the table, which stays mounted while its text changes:

```tsx
const sorts = createFeatureState(table, sorting);

<p class="sr-only" role="status">
  {sorts().length === 0
    ? "Not sorted"
    : `Sorted by ${sorts().map((sort) => `${sort.id} ${sort.desc ? "descending" : "ascending"}`).join(", then ")}`}
</p>
```

## Show the page number

```tsx
<span>Page {pager.pageNumber} of {pager.pageCount}</span>
```

`pager.pageNumber` is for display. It counts from 1, stops at `pageCount`, and
is 0 when nothing matches or a remote total hasn't loaded. `pager.pageIndex`
counts from 0 and is what commands take, so `pager.setPage(0)` goes to the first
page. Cursor pagers have no page count, so they have no `pageNumber`.

## Read every matching row

`orderedRows` on the view has every filtered and sorted row of a client table,
before `pagination()` cuts the page:

```tsx
const view = createTableRows(table, () => props.users);
const total = () => view().orderedRows?.reduce((sum, row) => (row.kind === "data" ? sum + row.original.balance : sum), 0);
```

It includes detail rows, and is `undefined` with `remoteFiltering()` or
`remotePagination()`, where the browser may have only some of the matching rows.

## Page with cursors

For an API that returns cursors, install `remotePagination({ mode: "cursor" })`
and pass the loaded page's cursors to `createCursorPagination`:

```tsx
const pager = createCursorPagination(table, () => {
  const page = loaded();
  return page && { prev: page.prevCursor, next: page.nextCursor, requestKey: page.requestKey };
});

<button disabled={!pager.canPrev} onClick={pager.prev}>Prev</button>
<button disabled={!pager.canNext} onClick={pager.next}>Next</button>
```

`next` and `prev` write the page index and cursor together, so each click makes
one request and one URL change. Read `pager.canNext` and the other values without
destructuring them.

- Leave `prev` out when the API only gives next cursors. The pager then goes back
  through the pages it visited, and forgets them when the filters, sorting or page
  size change.
- `requestKey` is `table.getRequestKey()` from when you requested the page. It
  turns `next` off while the page on screen is an old one. Without it, return
  `undefined` for the cursors while a page loads.
- To make a page linkable, keep both `pageIndex` and `cursor` in the URL. Visited
  pages stay in memory, so with a next-only API a link past the second page opens
  with `canPrev` false. `pager.first` still works. If you leave cursors out of the
  URL, leave the page index out too, so every link starts at the first page.

## Resize columns

`createColumnResize`, from `@lunarhue/table-solid/a11y`, makes resize handles
for a table with `columnLayout()`:

```tsx
import { columnSizeVars, createVisibleColumns } from "@lunarhue/table-solid";
import { createColumnResize } from "@lunarhue/table-solid/a11y";

const columns = createVisibleColumns(table);
const resize = createColumnResize(table, { min: 60, max: 400, step: 10, defaultSize: 150 });

<div style={{ ...columnSizeVars(columns()), ...resize.previewVars() }}>
  <For each={columns()} keyed={(column) => column.id}>
    {(column) => (
      <div style={{ width: `var(--col-${column().id}-size, 150px)` }}>
        {column().label}
        <span {...resize.handleProps(column())} class="resize" />
      </div>
    )}
  </For>
</div>
```

Dragging changes only the CSS variable in `previewVars()`. Releasing the
pointer calls `columnLayout.setSize` once, and a cancelled drag goes back to
the width before it. On a focused handle, the left and right arrow keys change
the width by `step`, and Home sets it to `min`.

- Spread `previewVars()` after `columnSizeVars(columns())`, on the same element.
  Sticky offsets that add up `var(--col-<id>-size, 150px)` then follow the drag.
- Set `defaultSize` to the fallback width in your CSS. A column nobody has
  resized has no size in the table, so the first drag starts from `defaultSize`.
  The default is 150. `min` defaults to 40, `max` to 1000 and `step` to 10.
- The handle's `aria-label` is "Resize" and the column's label. Set
  `aria-label` after the spread to translate it.
- The handle has no size or cursor of its own, so give it both in CSS. Put it
  beside the sort button, not inside it.
- In right-to-left text, dragging or pressing left widens the column.

## Hold filter edits until Apply

`createFilterDraftState(table)` holds a filter dialog's edits until the user
applies them:

```tsx
const draft = createFilterDraftState(table, { commit: "edited" });

<input value={draft.value().q} onInput={(event) => draft.set("q", event.currentTarget.value)} />
<button disabled={!draft.dirty()} onClick={draft.commit}>Apply</button>
<button onClick={draft.discard}>Cancel</button>
```

`value` and `dirty` are accessors. Until the first edit, `value()` is the table's
filters and follows changes made elsewhere, such as a chip that removes one.
After `commit` or `discard` it follows the table again. `set`, `unset`, `toggle`,
`patch` and `replace` edit the draft as `table.filtering` edits the table.

`commit` decides what happens to a filter changed elsewhere while the draft has
edits:

- `"all"`, the default, replaces every filter with the draft's. The outside
  change is lost. Use it when filters depend on each other, such as a country and
  its city.
- `"edited"` writes only the keys the user changed. The other keys keep following
  the table, in `value()` too, so the dialog shows what Apply will write.

`createFilterDraft` takes the same option.

## Read one row's, column's or cell's state

Pass the feature's factory, not its name, and the value has the feature's type:

```tsx
const dir = createColumnState(props.table, () => props.column.id, sorting); // Accessor<SortDir | undefined>
const selected = createRowState(props.table, () => props.row.id, selection, (part) => part ?? false); // Accessor<boolean>
```

The value is `undefined` when the table lacks the feature. Your own features work
the same way, typed by what `keyedRead` in `defineFeature` returns. Pass a name
such as `"sorting"` and you get `unknown`.

Don't pass `sortDir(id)`, `columnVisible(id)` or `isSelected(id)` as the
selector. They take the feature's whole state, not one row's or column's part,
and this package deprecates them. To read a whole state, such as
`table.getFeatureState("sorting")`, use `getSortDir(state, id)`,
`isColumnVisible(state, id)` or `isRowSelected(state, id)`.

## Several commands in one URL change

`table.batch` holds the table's listeners, but each command in it still calls
`onWrite`. `table.transaction` calls `onWrite` once for all of them:

```tsx
const { bind } = createTableBinding(usersTable, usersUrl, {
  input: search,
  onWrite(next, options) {
    setSearch(next);
    navigate(next, { replace: options?.replace ?? false });
  },
});

table.transaction(
  () => {
    table.pagination.setCursor(cursor);
    table.pagination.setPage(page);
  },
  { replace: true },
);
```

- The options reach `onWrite` as they are. Your code decides what `replace`
  does. A write without options passes no second argument.
- Call `setPage` last. Filters and sorts go back to the first page, and
  `setPage(0)` clears the cursor.
- Neither `batch` nor `transaction` rolls back. If the callback throws, `onWrite`
  still gets the writes made before the error.
- The callback must be synchronous. Writes after an `await` go out one by one.
- State from `createTableBinding` reads as its old value inside the callback. Pass
  an updater, such as `setPage((page) => page + 1)`, to build on an earlier command.

## Call feature commands from slot components

The `table` a cell, header or footer gets doesn't know which features the
table has. `featureOf` returns a feature's typed API, and throws
`feature:missing` when the table lacks the feature:

```tsx
function SortHeader(props: { readonly header: HeaderApi }) {
  return (
    <Show when={featureOf(props.header.table, sorting)}>
      {(sorter) => <button onClick={() => sorter().toggle(props.header.header.id)}>{props.header.header.label}</button>}
    </Show>
  );
}
```

Call it in JSX, as above, and a missing feature throws on the first render.
Called in the event handler, or in a memo only the handler reads, it throws on
the first click.

It takes built-in features and the ones you make with `defineFeature`. When a
feature is optional, check for it with `hasFeature(table, sorting)`, which
narrows `table` to have `table.sorting`, and leave the control out when it
returns false.

## Expand rows

Install `expansion()` and draw rows of kind `"detail"` across all the columns:

```tsx
function ExpandCell(props: { readonly cell: CellApi<unknown, Order> }) {
  return (
    <Show when={props.cell.row.canExpand}>
      <button
        aria-expanded={props.cell.row.isExpanded ? "true" : "false"}
        onClick={() => featureOf(props.cell.table, expansion).toggle(props.cell.row.id)}
      >
        Details
      </button>
    </Show>
  );
}

const ordersTable = defineTable<Order>()({
  getRowId: (order) => order.id,
  columns: (col) => [col.custom("expand", { cell: ExpandCell }), col.key("number")],
  features: [expansion({ canExpand: (order: Order) => order.timeline.length > 0 })],
});

// In the table body, with `view` from `createTableRows` and `columns` from `createVisibleColumns`:
<For each={view().rows} keyed={(row) => row.id}>
  {(row) => (
    <Show when={row().kind === "detail"} fallback={<OrderRow table={table} row={row()} />}>
      <tr>
        <td colspan={columns().length}><Timeline order={row().original} /></td>
      </tr>
    </Show>
  )}
</For>
```

Key the row loop by `id`, as above. A toggle makes a new object for the toggled
row, and a plain `<For>` would remount that row and drop focus from its button.
Other rows keep their objects and don't wake.

Outside the row list, `createRowState(table, id, expansion)` says whether an id
is expanded and wakes only when that changes. The options and commands are in the
[`@lunarhue/table-core` README](https://github.com/LunarHUE/table/tree/main/packages/core#expand-rows).

## Fetch remote rows in an async memo

`createTableRequest(table)` gives what to send the server.
`createTableRequestKey(table)` gives the same request as a string, equal to
`table.getRequestKey()`, and changes only when a value in the request does.
Read the key in an async `createMemo` and Solid fetches once per change and
drops answers that arrive late.

```tsx
import { createEffect, createMemo, Errored, For, isPending, Loading, onCleanup, untrack, type Accessor } from "solid-js";
import {
  createPagination,
  createTable,
  createTableRequest,
  createTableRequestKey,
  createTableRows,
  defineTable,
  remotePagination,
  remoteSorting,
  type RequestOf,
  type TableRowsView,
  type TableStore,
} from "@lunarhue/table-solid";

const runsTable = defineTable<Run>()({
  getRowId: (run) => run.id,
  columns: (col) => [col.key("id", { sortable: true })],
  features: [remoteSorting(), remotePagination()],
});

async function fetchRuns(request: RequestOf<typeof runsTable>, signal: AbortSignal): Promise<{ rows: Run[]; total: number }> {
  const response = await fetch("/api/runs", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(request),
    signal,
  });
  if (!response.ok) throw new Error(`The server answered ${response.status}.`);
  return response.json();
}

function Runs() {
  const table = createTable(runsTable);
  const request = createTableRequest(table);
  const requestKey = createTableRequestKey(table);
  const remote = createMemo(async () => {
    const key = requestKey();
    const controller = new AbortController();
    onCleanup(() => controller.abort());
    const page = await fetchRuns(untrack(request), controller.signal);
    return { ...page, key };
  });
  const view = createTableRows(
    table,
    () => remote().rows,
    () => ({ totalCount: remote().total, requestKey: remote().key }),
  );
  return (
    <Errored
      fallback={(error, reset) => (
        <p role="alert">
          {String(error())} <button onClick={reset}>Retry</button>
        </p>
      )}
    >
      <Loading fallback={<p>Loading</p>}>
        <RunsPage table={table} view={view} />
      </Loading>
    </Errored>
  );
}

function RunsPage(props: { table: TableStore<typeof runsTable>; view: Accessor<TableRowsView<Run>> }) {
  // The table and the accessor never change, so one untracked read is enough.
  const view = untrack(() => props.view);
  const pager = createPagination(untrack(() => props.table), view);
  createEffect(
    () => ({ page: pager.pageIndex, last: Math.max(0, pager.pageCount - 1) }),
    ({ page, last }) => {
      if (page > last) pager.setPage(last);
    },
  );
  return (
    <section aria-busy={isPending(view) ? "true" : "false"}>
      <ul>
        <For each={view().rows}>{(row) => <li>{row.id}</li>}</For>
      </ul>
      <button disabled={!pager.canNext} onClick={pager.next}>Next</button>
    </section>
  );
}
```

- **Loading.** `<Loading>` shows its fallback until the first page lands. After
  that the old rows stay up while the next page loads, and `isPending(view)` is
  true. Read `view` and `pager` only below `<Loading>`, which is why
  `RunsPage` is its own component.
- **Aborting.** Create the `AbortController` and call `onCleanup` before the
  first `await`. Solid runs the cleanup when a newer request replaces an
  unfinished one.
- **Errors and retry.** A rejected fetch reaches `<Errored>`. Its `reset` runs
  the fetch again.
- **Emptied last page.** Deleting the last page's rows leaves the table on a
  page that no longer exists. After a delete, call `refresh(remote)`, with
  `refresh` from `solid-js`. The effect in `RunsPage` then moves to the new last
  page, and the changed key fetches it.
- **Server rendering.** With `renderToStream` the server fetches the page and
  sends it along with the markup. The client hydrates from it without a second
  request. Solid still runs the memo once while hydrating, to track what it
  reads, with the global `fetch` replaced by one that sends nothing. So call
  `fetch` in `fetchRuns` before its first `await`. An XHR client, or a `fetch`
  after an `await`, does send a second request. Give `fetchRuns` an absolute URL
  on the server.

Read `request` with `untrack`, as above. The key already tracks every change to
it.

## Rows that can't be selected

Give `selection` a `canSelect` predicate to keep locked or archived rows out
of the selection:

```tsx
selection<Asset>({ canSelect: (asset) => !asset.locked });

const SelectCell = (props: { readonly cell: CellApi<unknown, Asset, SelectionCellApi> }) => (
  <input
    type="checkbox"
    disabled={!props.cell.canSelect}
    checked={props.cell.selected}
    onChange={props.cell.toggleSelected}
  />
);

const selectColumn = defineColumn("select", { parts: [selectable()], cell: SelectCell });
```

A blocked cell has `canSelect` and `selected` false, and its `toggleSelected`
does nothing. `createSelectAll` and `createSelection` leave blocked rows out of
their state, counts and `target`. For `"matching"` scope, pass the view's own `rows`
list, not a filtered copy, so blocked rows on other pages are known.

On a client table, "all matching" skips blocked rows on every page. On a
remote table the browser can check only the rows it has loaded, so `target`
stays `{ kind: "all", except }` and can cover blocked rows on other pages. The
server must apply the same rule to every bulk action. `canSelect` is not a
security check.

The table state holds ids, not rows, so `table.selection.toggle(id)`,
`table.selection.set(ids, selected)` and `createRowState` don't apply the
predicate. Check `table.selection.canSelect(row.original)` first, and send
`target` from `createSelection` with a bulk action, not the raw state.

## Solid 2 markup and warnings

- **Spans.** Write `colspan` and `rowspan` in lowercase. The header cell's own
  fields are `colSpan` and `rowSpan`.
- **ARIA states.** Pass strings, as in
  `aria-pressed={active() ? "true" : "false"}`. Solid writes `true` as an empty
  attribute and drops the attribute for `false`.
- **Indeterminate checkboxes.** Write
  `prop:indeterminate={all().indeterminate}`. HTML has no attribute for it, so
  server markup shows the box as unchecked until Solid hydrates it.
- **`[STRICT_READ_UNTRACKED]` on a handler.** `onChange={all().toggle}` reads an
  accessor outside the handler. Write `onChange={() => all().toggle()}`.
- **`[EFFECT_RELAY_TEAR]`.** If an effect copies table state into a URL signal,
  another effect that reads both runs twice for each change, first with the old
  URL. Read only the table state there. `createTableBinding` updates both
  together and needs no such effect. Solid logs this warning when you turn on
  `attribution.enable()` from `solid-js/attribution`.
- **Options that never update.** `createTable(def, () => options)` follows its
  options only when a component or `createRoot` owns the call. At module level,
  or after an `await`, it keeps the first options and doesn't warn.

## Test against Solid's production build

`NODE_ENV=production` and `--mode production` don't reliably give Vitest Solid's
production build. With `solid({ refresh: false })`, the plugin still asks for the
development one. Set `dev` as well, and name the build in the resolve conditions:

```ts
// vitest.config.ts
import solid from "@solidjs/vite-plugin";
import { defaultClientConditions, defaultServerConditions } from "vite";
import { defineConfig } from "vitest/config";

const prod = process.env.NODE_ENV === "production";
const build = ["browser", prod ? "production" : "development"];
const only = (defaults: readonly string[]) => [...build, ...defaults.filter((name) => name !== "development|production")];

export default defineConfig({
  plugins: [solid({ refresh: false, dev: !prod })],
  resolve: { conditions: only(defaultClientConditions) },
  ssr: { resolve: { conditions: only(defaultServerConditions), externalConditions: build } },
  test: { environment: "jsdom" },
});
```

Run it with `NODE_ENV=production vitest run`. Nothing fails when the wrong build
loads, so check it in a test. Solid exports `DEV` as `undefined` in production:

```ts
import { DEV } from "solid-js";
import { expect, it } from "vitest";

it("loads the Solid build under test", () => {
  expect(DEV === undefined).toBe(process.env.NODE_ENV === "production");
});
```

This config is for tests that render in the browser build. Server rendering
tests need a config without the `browser` condition.

## Share columns across views

Keep accessors and sorting in a plain TypeScript module with `defineColumns`.
In the view, call `defineRenderers` once and reuse it for each presentation.

```tsx
const columns = defineColumns<Server>()((col) => [
  col.key("hostname", { sortable: true }),
  col.key("status"),
])

const render = defineRenderers(columns)
const inventory = render({
  hostname: { cell: HostnameCell },
  status: { cell: StatusBadge, header: StatusHeader },
})
const picker = render({
  hostname: { cell: (props) => <strong>{props.cell.value}</strong> },
})

const table = defineTable<Server>()({
  getRowId: (server) => server.id,
  columns: inventory,
  features: [sorting()],
})
```

Each call returns frozen columns. Omitted slots keep their original components.
The map checks column IDs and the props for `cell`, `header` and `footer`.
Put `parts: [selectable()]` on a column to infer its selection controls.
Direct slot assignments in core column options remain unchecked.

To type the table's `meta`, name its type in both `defineColumns` and
`defineTable`.

```tsx
interface ServerActions {
  readonly onEdit: (id: string) => void
}

const columns = defineColumns<Server, ServerActions>()((col) => [col.custom("edit")])
const servers = defineTable<Server, ServerActions>()({
  getRowId: (server) => server.id,
  columns: defineRenderers(columns)({
    edit: { cell: (props) => <button onClick={() => props.cell.meta.onEdit(props.cell.row.id)}>Edit</button> },
  }),
})

const table = createTable(servers, { meta: { onEdit } }) // `meta` is required
```

`defineTable` rejects the columns when the table's `meta` type lacks something
their components read. For a component written on its own, the last type
parameter of `CellApi`, `HeaderApi` and `FooterApi` is the `meta` type.

A column's `parts` also apply to a component from `withProps`, as in
`{ parts: [selectable()], cell: withProps(SelectCell, { label: "Pick" }) }`.
