# @lunarhue/table-core

The framework-free core of [table](https://github.com/LunarHUE/table): RSC-safe table definitions, composable features, row and column pipelines, and unopinionated state-adapter primitives.

```sh
npm install @lunarhue/table-core
```

```ts
import {
  defineTable,
  filtering,
  pagination,
  selection,
  sorting,
  visibility,
} from "@lunarhue/table-core";

export interface User {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

export const usersTable = defineTable<User>()({
  getRowId: (user) => user.id,
  columns: (col) => [
    col.key("name", { label: "Name", sortable: true }),
    col.key("email", { label: "Email", sortable: true }),
  ],
  features: [
    sorting(),
    filtering({ initial: { q: "" }, rows: (u: User, f) => !f.q || u.name.toLowerCase().includes(f.q.toLowerCase()) }),
    pagination({ sizes: [10, 25, 50] }),
    selection(),
    visibility(),
  ],
});
```

Server-driven tables swap in `remoteSorting()`, `remoteFiltering()`, and `remotePagination()` to omit client row stages and expose a typed request via `store.getRequest()` or `resolveTableState(def, partial)`. Use `defineStateAdapter({ features, parse, serialize })` to build one shared URL or persistence adapter for your app's own schema and router conventions. To type its filters, name them first: `defineStateAdapter<{ readonly filtering: UsersFilters }>()({ features, parse, serialize })`.

## Expand rows

`expansion()` puts a detail row under each expanded row:

```ts
const ordersTable = defineTable<Order>()({
  getRowId: (order) => order.id,
  columns: (col) => [col.key("number"), col.key("total")],
  features: [expansion({ canExpand: (order: Order) => order.timeline.length > 0 })],
});
```

- Annotate the parameter of `canExpand`, as above. TypeScript can't infer it from
  the table. Without `canExpand`, every row expands.
- `mode: "single"` keeps at most one row expanded. The default is `"multi"`.
- Data rows get `row.canExpand` and `row.isExpanded`. A detail row has
  `kind: "detail"`, its data row's id as `parentId`, and the same `original`.
- `table.expansion` has `toggle(id)`, `expand(id)`, `collapse(id)`,
  `expandAll(rows)` and `collapseAll()`. `expandAll(view.rows)` expands the
  page shown and skips rows that can't expand. It does nothing in single mode.
- Detail rows stay on their row's page. Pagination, counts and select-all skip
  them.
- The state is `{ expanded: ["order-1"] }`, a list of row ids. Rows stay expanded
  through sorting, filtering and paging.

There is no tree data or lazy loading here. To fetch details when a row opens,
fetch in the component that draws the detail row.

## Read every matching row

`view.rows` is the current page. `view.orderedRows` has every filtered and
sorted row before `pagination()` cuts the page, for footer totals, exports or
bulk actions:

```ts
const view = store.computeRows(users);
const emails = view.orderedRows?.filter((row) => row.kind === "data").map((row) => row.original.email);
```

It includes detail rows, so check `kind` when you count or export. Rows added
in the `decorate` phase, such as page subtotals, are left out.

With `remoteFiltering()` or `remotePagination()` it is `undefined`, because the
browser may have only some of the matching rows. Ask the server for the full
set instead. Falling back to `view.rows` there would act on one page only.

## Changing filters

```ts
table.filtering.set("status", "error");
// One write. Filters you leave out keep their value.
table.filtering.patch({ status: "error", minDurationMs: 250 });
```

In both, `undefined` removes an optional filter. `set` also takes a generic key
with its value, so a reusable field editor needs no cast:

```ts
function setField<K extends keyof Filters>(key: K, value: Filters[K]) {
  table.filtering.set(key, value);
}
```

A draft from `createFilterDraft(table)` has the same methods, and changes the
table only on `commit()`.

## Starting state

Pass `initialState` to start one table from saved state, without a new
definition. Give each slice whole.

```ts
const table = createTableStore(usersTable, { initialState: { columnLayout: saved } });
```

For each slice the table uses the first of these it has:

1. `bind`
2. `initialState` from `createTableStore`
3. `initialState` from `defineTable`
4. the feature's own default

The table reads the option once, when it is made, and ignores later changes.
`reset()` goes back to the definition's `initialState` or the feature's
default, not to the state you passed here. To start from partial
state, pass the `state` that `resolveTableState(def, partial)` returns.

`store.transaction(fn, { replace: true })` runs several commands and gives each owner of bound state one write for all of them, with the options as the second argument. `store.batch(fn)` only holds listeners, so each command in it still writes to its owner. Neither undoes earlier writes when `fn` throws.

## Omitted columns

`omitColumns` takes columns off the table, as for a user's role. `sorting()`
stops sorting by an omitted column, and `remoteSorting()` leaves it out of
`getRequest().sorting` and `getRequestKey()`. The sort state keeps the entry,
so the sort comes back when you stop omitting the column.

This only changes what the table shows and asks for. A user can send the server
any request, so the server must still check which columns that user may read,
sort by and filter by.

`resolveTableState` doesn't take `omitColumns`, so its request keeps sorts by
omitted columns. Filter `request.sorting` yourself before you fetch with it.

## Pin columns

`columnLayout()` pins columns to the start or end, and `pinStyle` gives a
pinned cell its CSS: `position: sticky` and the summed widths of the pinned
columns between it and the table's edge. The sums read the variables that
`columnSizeVars` sets, so a resize moves every pinned cell by changing one
variable on the container.

```ts
const { visibleColumns } = store.getColumns();

columnSizeVars(visibleColumns); // { "--col-name-size": "200px" }, for the container
pinStyle(visibleColumns, column);
// { position: "sticky", left: "calc(var(--col-name-size, 120px))" }
```

- Give each cell the width the offsets count on,
  `width: var(--col-<id>-size, 120px)`. Pass `{ defaultWidth: 160 }` to change
  the 120, and change it in your cells too.
- Column ids become part of a CSS variable's name, so stick to letters, digits,
  `-` and `_`.
- `left` is the start edge, so the offsets are for left-to-right tables.
- Background and `z-index` are up to your CSS.

Each header cell has the `columnIds` it covers and their `zone`. A header group
can cover pinned and unpinned columns at once. Its `zone` is then `undefined`
and it can't stick. To end group cells at the edge of a zone, pass `splitZones`:

```ts
computeHeaderGroups(visibleColumns, store.def.columns.map((column) => column.id), { splitZones: true });
```

The adapters take the same option in `createHeaderGroups` and `useHeaderGroups`.
A split group shows its label once per zone, and a screen reader reads it each
time, so it's off by default.

## Test for leaked subscriptions

`getSubscriptionCounts(table)` returns how many listeners a table has now, so a
test can check that a component removed all of its own:

```ts
unmount();
expect(getSubscriptionCounts(table).total).toBe(0);
```

It also returns `feature`, `keyed` (row, column and cell state) and `column`
(`subscribeColumns`). `total` adds `subscribeState` and `subscribeRequest` to
those three.

Use it in tests and debugging only. A table made with `NODE_ENV` set to
`production` counts nothing, and the helper throws `store:uncounted` for it.
