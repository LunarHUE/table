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
    filtering({ initial: { q: "" }, rows: (u, f) => !f.q || u.name.toLowerCase().includes(f.q.toLowerCase()) }),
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
