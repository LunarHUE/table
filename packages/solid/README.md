# @lunarhue/table-solid

Headless tables for Solid 2, from [table](https://github.com/LunarHUE/table).

```sh
npm install @lunarhue/table-solid solid-js @solidjs/web
```

Each primitive mirrors one part of the table's state in a signal, for the
life of the component that made it. Toggling one row's selection wakes that
row's cell and nothing else: not the other rows, not the row list.

```tsx
import { For } from "solid-js";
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
                  {(header) => <th><Header table={table} header={header()} rows={view().rows} /></th>}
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
                  {(column) => <td><Cell table={table} row={row} column={column()} /></td>}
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

Key the column and header loops by `id`, as above. Layout changes such as
hiding or resizing a column produce new column and header objects, and a plain
`<For>` keys by object identity, so it would remount every cell, drop focus
from a resize handle, and lose DOM state.

Cell components take one prop, `cell`, and read it without destructuring:
`props.cell.value`. `defineCell(SelectCell, selectable())` adds `cell.selected`
and `cell.toggleSelected`. Only `selectable()` adds members, and only to cells
and headers. For a custom feature, read its state in the cell with
`createRowState` or `createCellState`.

Commands that take no arguments, such as `pager.next`,
`table.selection.clear` and `props.cell.toggleSelected`, can go straight into
`onClick` or `onChange`. Wrap the others in a function:

- `createSelectAll` returns an accessor, so call it inside the handler. With
  `const all = createSelectAll(table, () => view().rows)`, write
  `onChange={() => all().toggle()}`. Solid warns in development about
  `onChange={all().toggle}`, which reads the accessor outside the handler.
- `pager.setPage`, `pager.setPageSize` and `pager.setCursor` take an argument,
  as in `onClick={() => pager.setPage(0)}`.

`defineCell` returns the same component, and its parts apply in every column
that uses it. A second call on that component replaces the parts everywhere.
To give columns different parts, wrap the component in a new function for each
call, or set `parts` on the column:

```tsx
type Props = ComponentProps<typeof SelectAllHeader>;

const PageHeader = defineCell((props: Props) => <SelectAllHeader {...props} />, selectable({ scope: "page" }));
const MatchingHeader = defineCell((props: Props) => <SelectAllHeader {...props} />, selectable({ scope: "matching" }));
```

`createTable` takes its options, or an accessor of them, and passes changes
to `omitColumns`, `meta` and controlled feature bindings to the table. On the
server every primitive reads the table's server snapshot and subscribes to
nothing.

With `remoteSorting()`, `createTableRequest` leaves out sorts by columns in
`omitColumns` and updates when `omitColumns` changes. The sort state keeps
them, so the sort comes back with the column. The server must still check which
columns the user may read and sort by.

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

`withProps` returns a new component without the parts `defineCell` attached to
the original. Call `defineCell` last, as in
`defineCell(withProps(SelectCell, { label: "Pick" }), selectable())`, or put
`parts` on the column.
