# @lunarhue/table-react

Headless tables for React, from [table](https://github.com/LunarHUE/table). React Compiler native (zero `"use no memo"`), RSC-safe via the `react-server` export condition, React 18+ by default (React 16.8/17 via the `@lunarhue/react-legacy` condition).

```sh
npm install @lunarhue/table-react
```

```tsx
import {
  Cell,
  Header,
  useHeaderGroups,
  usePagination,
  useTable,
  useTableRows,
  useVisibleColumns,
} from "@lunarhue/table-react";
import { usersTable, type User } from "./users-table";

export function Users({ users }: { readonly users: readonly User[] }) {
  const table = useTable(usersTable);
  const view = useTableRows(table, users);
  const headerGroups = useHeaderGroups(table);
  const columns = useVisibleColumns(table);
  const pager = usePagination(table, view);

  return (
    <>
      <table>
        <thead>
          {headerGroups.map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => (
                <th key={header.id}>
                  <Header table={table} header={header} rows={view.rows} />
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {view.rows.map((row) => (
            <tr key={row.id}>
              {columns.map((column) => (
                <td key={column.id}>
                  <Cell table={table} row={row} column={column} />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <button disabled={!pager.canPrev} onClick={pager.prev}>Prev</button>
      <button disabled={!pager.canNext} onClick={pager.next}>Next</button>
    </>
  );
}
```

Additional entries:
- `@lunarhue/table-react/a11y` — accessible props and helpers (`ariaSort`, `selectInputProps`, `selectAllInputProps`, `useRowLink`, `useRovingTabIndex`, `isInteractiveEvent`).
- `@lunarhue/table-react/mini` — `useSimpleTable`, a ~1.2 kB single-hook client table with zero core imports.
- `@lunarhue/table-react/legacy` — React 16.8/17 fallbacks for `useSyncExternalStore`, `useId`, and `useTransition`.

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
const view = useTableRows(table, users);
const total = view.orderedRows?.reduce((sum, row) => (row.kind === "data" ? sum + row.original.balance : sum), 0);
```

It includes detail rows, and is `undefined` with `remoteFiltering()` or
`remotePagination()`, where the browser may have only some of the matching rows.

## Pin columns

`pinStyle` gives a cell of a column pinned with `columnLayout()` its CSS:
`position: sticky` and an offset. It takes the shown columns, and a column or a
header cell. With grouped headers, pass `splitZones: true` so a group's cell
ends at the edge of a pinned zone.

```tsx
const headerGroups = useHeaderGroups(table, { splitZones: true });
const columns = useVisibleColumns(table);

{group.headers.map((header) => (
  <th key={header.id} colSpan={header.colSpan} style={pinStyle(columns, header)}>
    <Header table={table} header={header} rows={view.rows} />
  </th>
))}
```

The offsets add up the variables `columnSizeVars` puts on the container, so a
resize moves pinned cells by changing one variable. Give every cell the same
width as the offsets count on, `var(--col-<id>-size, 120px)`, and column ids
that are valid in a CSS variable's name. `{ defaultWidth: 160 }` as the third
argument changes the 120. The offsets are for left-to-right tables.

A split group shows its label once per zone, and a screen reader reads it each
time. Leave `splitZones` out if your pinned columns aren't in groups.

## Page with cursors

For an API that returns cursors, install `remotePagination({ mode: "cursor" })`
and pass the loaded page's cursors to `useCursorPagination`:

```tsx
const pager = useCursorPagination(
  table,
  page && { prev: page.prevCursor, next: page.nextCursor, requestKey: page.requestKey },
);

<button disabled={!pager.canPrev} onClick={pager.prev}>Prev</button>
<button disabled={!pager.canNext} onClick={pager.next}>Next</button>
```

`next` and `prev` write the page index and cursor together, so each click makes
one request and one URL change.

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

## Read one row's, column's or cell's state

Pass the feature's factory, not its name, and the value has the feature's type:

```tsx
const dir = useColumnState(table, column.id, sorting); // SortDir | undefined
const selected = useRowState(table, row.id, selection, (part) => part ?? false); // boolean
```

The value is `undefined` when the table lacks the feature. Your own features work
the same way, typed by what `keyedRead` in `defineFeature` returns. Pass a name
such as `"sorting"` and you get `unknown`.

## Several commands in one URL change

`table.batch` holds the table's listeners, but each command in it still calls
`onWrite`. `table.transaction` calls `onWrite` once for all of them:

```tsx
const { bind } = useTableBinding(usersTable, usersUrl, {
  input: search,
  onWrite(next, options) {
    if (options?.replace) router.replace(next);
    else router.push(next);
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
- State from `useTableBinding` reads as its old value inside the callback. Pass
  an updater, such as `setPage((page) => page + 1)`, to build on an earlier command.

## Call feature commands from slot components

The `table` a cell, header or footer gets doesn't know which features the
table has. `featureOf` returns a feature's typed API, and throws
`feature:missing` when the table lacks the feature:

```tsx
interface SortHeaderProps {
  readonly header: HeaderApi
}

function SortHeader({ header }: SortHeaderProps) {
  const sorter = featureOf(header.table, sorting)
  return <button onClick={() => sorter.toggle(header.header.id)}>{header.header.label}</button>
}
```

It takes built-in features and the ones you make with `defineFeature`. When a
feature is optional, check for it with `hasFeature(table, sorting)`, which
narrows `table` to have `table.sorting`, and leave the control out when it
returns false.

## Expand rows

Install `expansion()` and draw rows of kind `"detail"` across all the columns:

```tsx
interface ExpandCellProps {
  readonly cell: CellApi<unknown, Order>
}

function ExpandCell({ cell }: ExpandCellProps) {
  const { toggle } = featureOf(cell.table, expansion)
  if (!cell.row.canExpand) return null
  return (
    <button aria-expanded={cell.row.isExpanded} onClick={() => toggle(cell.row.id)}>
      Details
    </button>
  )
}

const ordersTable = defineTable<Order>()({
  getRowId: (order) => order.id,
  columns: (col) => [col.custom("expand", { cell: ExpandCell }), col.key("number")],
  features: [expansion({ canExpand: (order: Order) => order.timeline.length > 0 })],
})

// In the table body, with `view` from `useTableRows` and `columns` from `useVisibleColumns`:
{view.rows.map((row) =>
  row.kind === "detail" ? (
    <tr key={row.id}>
      <td colSpan={columns.length}><Timeline order={row.original} /></td>
    </tr>
  ) : (
    <OrderRow key={row.id} table={table} row={row} />
  ),
)}
```

A toggle changes the toggled row's object and no other, so a memoized `OrderRow`
renders again only for that row. Outside the row list,
`useRowState(table, id, expansion)` says whether an id is expanded and wakes
only when that changes. The options and commands are in the
[`@lunarhue/table-core` README](https://github.com/LunarHUE/table/tree/main/packages/core#expand-rows).

## Rows that can't be selected

Give `selection` a `canSelect` predicate to keep locked or archived rows out
of the selection:

```tsx
selection<Asset>({ canSelect: (asset) => !asset.locked });

interface SelectCellProps {
  readonly cell: CellApi<unknown, Asset, SelectionCellApi>;
}

function SelectCell({ cell }: SelectCellProps) {
  return <input type="checkbox" disabled={!cell.canSelect} checked={cell.selected} onChange={cell.toggleSelected} />;
}

const selectColumn = defineColumn("select", { parts: [selectable()], cell: SelectCell });
```

`parts` on the column covers its cell and its header. A footer gets nothing
from it. `defineCell(SelectCell, selectable())` is deprecated. It still works,
but move the part to the column.

A blocked cell has `canSelect` and `selected` false, and its `toggleSelected`
does nothing. `useSelectAll` and `useSelection` leave blocked rows out of their
state, counts and `target`. For `"matching"` scope, pass the view's own `rows`
list, not a filtered copy, so blocked rows on other pages are known.

On a client table, "all matching" skips blocked rows on every page. On a
remote table the browser can check only the rows it has loaded, so `target`
stays `{ kind: "all", except }` and can cover blocked rows on other pages. The
server must apply the same rule to every bulk action. `canSelect` is not a
security check.

The table state holds ids, not rows, so `table.selection.toggle(id)`,
`table.selection.set(ids, selected)` and `useRowState` don't apply the
predicate. Check `table.selection.canSelect(row.original)` first, and send
`target` from `useSelection` with a bulk action, not the raw state.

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
    edit: { cell: ({ cell }) => <button onClick={() => cell.meta.onEdit(cell.row.id)}>Edit</button> },
  }),
})

const table = useTable(servers, { meta: { onEdit } }) // `meta` is required
```

`defineTable` rejects the columns when the table's `meta` type lacks something
their components read. For a component written on its own, the last type
parameter of `CellApi`, `HeaderApi` and `FooterApi` is the `meta` type.

A column's `parts` also apply to a component from `withProps`, as in
`{ parts: [selectable()], cell: withProps(SelectCell, { label: "Pick" }) }`.

## Starting state

Pass `initialState` to start one table from saved state, without a new
definition. Give each slice whole.

```tsx
const table = useTable(usersTable, { initialState: { columnLayout: saved } })
```

For each slice the table uses the first of these it has:

1. `bind`
2. `initialState` from `useTable`
3. `initialState` from `defineTable`
4. the feature's own default

The table reads the option once, when it is made, and ignores later changes.
`reset()` goes back to the definition's `initialState` or the feature's
default, not to the state you passed here. Server renders use the state too, so
pass the same value on the server and in the browser.

## Omitted columns

With `remoteSorting()`, `useTableRequest` leaves out sorts by columns in
`omitColumns` and updates when `omitColumns` changes. The sort state keeps
them, so the sort comes back with the column. The server must still check which
columns the user may read and sort by.
