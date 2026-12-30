---
name: table-core
description: Architecture, invariants, and gotchas for @lunarhue/table-core (0.1.x). Use when defining tables, columns, built-in client or remote features, custom features, or URL/persistence state adapters with @lunarhue/table-core, @lunarhue/table-react, or @lunarhue/table-solid.
---

# `@lunarhue/table-core`

Framework-free core for `@lunarhue/table-react` and `@lunarhue/table-solid`. If your app uses React or Solid, import everything from the adapter package — both re-export all of `@lunarhue/table-core`.

This is **not** TanStack Table. Do not generate `createColumnHelper`, `getCoreRowModel`, `flexRender`, or `table.getRowModel()`.

## Read the full API from `node_modules`

Do not guess option names or signatures — every export has JSDoc in the shipped declaration files under `node_modules/@lunarhue/table-core/dist/esm/`:

| Topic | File |
| --- | --- |
| Full export list | `index.d.ts` |
| `defineTable`, `TableStore`, columns | `define-table.d.ts`, `column.d.ts`, `store.d.ts` |
| Built-in features | `features/sorting.d.ts`, `features/filtering.d.ts`, `features/pagination.d.ts`, `features/selection.d.ts`, `features/expansion.d.ts`, `features/visibility.d.ts` |
| URL / external state adapters & bindings | `state-adapter.d.ts`, `bindings.d.ts`, `storage-binding.d.ts` |
| Subscription counts for leak tests | `subscription-counts.d.ts` |
| Custom features (`defineFeature`) & pipelines | `feature.d.ts`, `row-pipeline.d.ts`, `column-pipeline.d.ts`, `slots.d.ts` |

## Invariants & best practices

### 1. `defineTable` is curried and module-scoped
Fix `TRow` in the first call so column ids and feature state are inferred in the second:

```ts
// Bad: uncurried or created inside render
const table = defineTable({ getRowId: (r) => r.id, ... });

// Good: curried at module scope (RSC-safe, static definition)
export const usersTable = defineTable<User>()({
  getRowId: (u) => u.id,
  columns: (col) => [
    col.key("name", { label: "Name", sortable: true }),
    col.accessor("total", (u) => u.cents / 100, { label: "Total" }),
    col.custom("actions", { label: "Actions" }),
  ],
  features: [sorting(), pagination({ sizes: [10, 25, 50] })],
});
```

Never pass a `TableDef` where a `TableStore` handle is expected (`useTable` / `createTable` / `createTableStore` creates the store).

### 2. Client vs. remote features are mutually exclusive pairs
`sorting()` / `remoteSorting()`, `filtering()` / `remoteFiltering()`, and `pagination()` / `remotePagination()` share the same feature names (`"sorting"`, `"filtering"`, `"pagination"`).
- **Never install both** client and remote variants on the same table (`feature:duplicate`).
- Remote variants strip client row stages from the bundle and populate `store.getRequest()`.
- `omitColumns` drops a sorted column from `remoteSorting()` requests and from client `sorting()`, and changes `getRequestKey()`. The sort state keeps the entry, so the sort returns with the column. Don't strip it from the state yourself. A column hidden with `visibility()` or `columnLayout()` still sorts.
- Changing `omitColumns` keeps the current page and cursor. With `remotePagination({ mode: "cursor" })`, call `table.pagination.reset()` when a sorted column is omitted or restored.
- `omitColumns` is not authorization. The server must still reject columns the user may not read, sort by or filter by.
- For remote pagination, always pass `{ totalCount }` from the server response into `useTableRows` / `createTableRows` so pagination metadata (`pageCount`, `pageNumber`, `canNext`) is accurate.
- Display `pageNumber` from `computePaginationMeta`: it counts from 1 and is 0 when nothing matches. `setPage` takes the 0-based `pageIndex`.
- For totals, exports or bulk actions over every page of a client table, read `view.orderedRows`: the filtered and sorted rows before the page is cut. Don't filter and sort the data again, or raise `pageSize` to the row count. It includes detail rows (check `row.kind === "data"`) and leaves out rows a `decorate` stage adds.
- `view.orderedRows` is `undefined` with `remoteFiltering()` or `remotePagination()`. Don't fall back to `view.rows` for a bulk action or export, since that is one page. Ask the server.
- To sort a column your own way, put `compare` on `col.key` or `col.accessor`: `col.key("title", { sortable: true, compare: (a, b) => a.localeCompare(b) })`. `a` and `b` have the column's value type without null and undefined, so don't cast them or check for missing values. `sorting({ nulls })` places those rows.
- A column's `compare` wins over its entry in `sorting({ comparators })`, whose values are `unknown` and whose misspelled ids go unnoticed. `remoteSorting()` ignores `compare`.

### 3. One owner per state slice; group external slices atomically
Every stateful feature slice is either **table-owned** (default) or **externally bound** (e.g. URL search params).
- Never switch a slice between table-owned and bound after the store is created (`bind:owner`).
- To start one table from saved state, pass `initialState: { columnLayout: saved }` to `createTableStore` / `createTable` / `useTable`. Don't clone the definition or replay commands after mount. Each slice uses the first of `bind`, this option, the definition's `initialState`, and the feature's default. The table reads it once, and an unknown feature name throws `feature:unknown`.
- `reset()` goes back to the definition's state, not to the `initialState` option.
- Give each slice whole. To fill in partial state, pass the `state` from `resolveTableState(def, partial)`.
- `bind` takes the exported state types (`SortingState`, `VisibilityState`, `ColumnLayoutState`) and any `string` column id, and so do commands such as `columnLayout.pin(column.id, "start")`. Don't cast to `StateOf<typeof def>[...]`. The table drops ids it has no column for, without a warning. Only `initialState` checks ids against the columns at compile time.
- When binding multiple slices to one external store (like URL query params), use `defineStateAdapter` + `useTableBinding` / `createTableBinding` (or `bindGroup`) rather than separate per-slice bindings. A grouped binding gets one command's changes to several slices (e.g. changing a filter resets `pageIndex` to `0`) in **one** write / history entry. Two commands are two writes, inside `batch` too.
- In an inline external binding, write `kind: "external"`: `bind: { sorting: { kind: "external", get, set: (next) => save(next), subscribe } }`. Without it, `next` is an implicit `any` (TS7006) under `strict`, unless `exactOptionalPropertyTypes` is on too. `get` must return the new value as soon as `set` returns, so use a `kind: "controlled"` binding for a Solid 2 signal.
- Type your filters, or a custom feature's state, with `defineStateAdapter<{ readonly filtering: UsersFilters }>()({ features, parse, serialize })`. Name only those slices; the call infers the rest. Without it, `state.filtering` is `Record<string, unknown>`. Don't cast it on each read. The types don't validate input, so `parse` still has to.
- The one-call form takes custom slices only as its fifth type parameter: `defineStateAdapter<readonly ["filtering"], string, string, undefined, { readonly filtering: UsersFilters }>(config)`. The order is `TFeatures`, `TInput`, `TOutput`, `TExtra`, `TCustom`. Prefer the curried form.
- To send several commands to an owner in one write, wrap them in `table.transaction(fn, { replace })`. `batch(fn)` only holds listeners, so each command in it still calls the owner. The options arrive as the second argument of `set`, `onStateChange` or `onWrite`. Call `setPage` last, since filters and sorts reset the page. The order matters in `batch` too. Neither method rolls back when `fn` or an updater in it throws, so earlier writes stay. `fn` must be synchronous.
- On the server (RSC / route loader), reuse the same adapter with `resolveTableState(def, adapter.parse(input))` to get normalized `{ state, request }`. It takes no `omitColumns`, so filter omitted columns out of `request.sorting` before fetching, and build the key from the result with `stableStringify`.
- When `parse(input, extra)` converts with outside context (currency, units, tenant defaults), convert back with the same value in `serialize(state, defaults, extra)`. `useTableBinding` and `createTableBinding` pass their `extra` option to both. If you call `adapter.serialize` yourself, pass `extra` as the third argument.
- `sizes` in `pagination()` and `remotePagination()` only fills page-size pickers and sets the starting size (`sizes[0]`). Nothing checks `pageSize` against it, `resolveTableState` included, so call `sizes.includes(size)` in the adapter's `parse` before you accept a size from a URL.

### 4. `filtering`: set `empty` whenever `""` or `[]` isn't a valid filter value
- `table.filtering.reset()` restores the definition's `initialState.filtering` (or `filtering({ initial })`).
- `table.filtering.clear()` clears to `options.empty` if provided; otherwise it turns strings into `""` and arrays into `[]`. If a filter field is a union like `"all" | "paid" | "overdue"`, pass `empty: { q: "", status: "all" }` so `clear()` doesn't write an invalid `""`.
- Change several filters with `table.filtering.patch({ status: "paid", q: "" })`, one write that keeps the other filters. `undefined` removes an optional key. A `createFilterDraft` draft has `patch` too.
- In a generic field editor, call `set(key, value)` with `K extends keyof Filters` and `value: Filters[K]`. It needs no cast.
- `createFilterDraft(table)` holds edits until `commit()`, which replaces every filter, including ones changed elsewhere since the draft's first edit. Pass `{ commit: "edited" }` to write only the keys the draft changed. Keep the default for filters that depend on each other, such as country and city. `subscribe` reports draft edits only, so in Solid use `createFilterDraftState` instead.

### 5. `visibility()` vs. `columnLayout()` and CSS-var column sizing
- Use `visibility()` if you only need show/hide. Use `columnLayout()` for show/hide + reorder + pin (`"start" | "center" | "end"`) + resize. Install one, never both: each keeps its own `hidden` list, and a column shows only when neither list has it, so `columnLayout.showAll()` can't show a column `visibility()` hides.
- For column resizing, put `style={columnSizeVars(visibleColumns)}` on the table container and size cells with `var(--col-<id>-size)` in CSS. Resizing then updates one DOM style attribute without re-rendering cells.
- `columnSizeVars` puts the column id in the variable name without CSS escaping. Use ids made of letters, digits, `-` and `_`. With a dot, colon or space you must escape the id in your own CSS (`var(--col-user\.name-size)`), and `pinStyle` and server-rendered `style` attributes still break.
- `columnLayout.setSize(id, width)` with `undefined`, `0`, a negative or a non-finite width removes the custom width. It doesn't collapse the column, so clamp to a minimum while dragging.
- For pinned columns, spread `pinStyle(visibleColumns, columnOrHeader)` into the cell's `style`. Don't sum widths, measure the DOM or parse `header.id`: header cells have `columnIds` and `zone`. Cells must be as wide as `var(--col-<id>-size, 120px)`, or pass `{ defaultWidth }`. Offsets are left-to-right only.
- With grouped headers, pass `{ splitZones: true }` to `createHeaderGroups` / `useHeaderGroups`. Without it a group over pinned and unpinned columns is one cell with `zone: undefined`, and `pinStyle` returns `{}`. Splitting repeats the group's label on screen and for screen readers.
- `columnLayout.moveColumn(id, toIndex)` moves within the column's current pin zone (`toIndex` is the index in `visibleColumns`, so hidden columns don't count); call `pin(id, zone)` first to move across zones.
- Load a saved layout with `columnLayout.replace(layout)`, one write for every field. Missing or wrong-typed fields count as empty and warn once in development, so don't validate each field first.
- `initialState.columnLayout` and `resolveTableState` both take a partial layout, such as `{ order: ["age"] }`. The fields left out start empty. Give `pinned` both `start` and `end`.
- To keep a slice in `localStorage`, pass `bind: { columnLayout: createStorageBinding("users:layout", { fallback, parse }) }`. Make the binding once at module scope. `parse` gets the value after `JSON.parse`; throw from it to use `fallback`. Server renders and hydration use `fallback`.
- Removing rows from `data` leaves their ids in the `selection()` state, and in the summary's `count` and `target`. After a delete, call `table.selection.retain(idsThatStillExist)` or `clear()`. Don't pass `retain` only the loaded page's ids on a remote table.
- `selection<Row>({ canSelect: (row) => !row.locked })` blocks rows. The predicate must depend on the row alone. The state holds ids, so `toggle(id)`, `set(ids)` and `selectAllMatching()` don't check it: call `table.selection.canSelect(row.original)`, use `selectAllStateOf` and `toggleSelectAll` for a select-all, and pass `unselectableRowIds(table.selection, view.rows)` as the last argument of `computeSelectionSummary`. Rows a remote table hasn't loaded can't be checked, so the server must enforce the rule.

### 6. Custom features (`defineFeature`)
- Declare `rowsEffect` accurately (`"matching"` when the set of matching rows changes, `"order"` when the same rows change order, `"view"` for slicing only, `"none"` for UI-only state). `pagination()` goes back to page 0 on `"matching"` and `"order"`. `selection()` applies `resetOnRowsChange` on `"matching"` only, so sorting keeps an all-matching selection.
- In `onRowsEffect`, check for both `"matching"` and `"order"` if the state holds a place in the rows, such as a page or scroll index. Check for `"matching"` alone if only the set of rows matters. `sorting()` and `remoteSorting()` declare `"order"`.
- `onRowsEffect` doesn't run for the feature's own writes. Reset the feature's own fields in the command's updater.
- `normalize` must return the `state` it got when nothing needs fixing. A fresh copy makes a command that changes nothing wake listeners and call the owner. Its `columns` are the definition's, omitted ones included, so use it for ids the definition dropped, not for `omitColumns`.
- To write the feature's own state and that of features it `requires` in one owner write, use `ctx.patch`.
- Don't name a feature with an `api` after a `TableStore` member such as `batch`, `transaction`, `flush` or `meta`; `createTableStore` throws `feature:reserved`.
- Declare dependencies with `requires` so missing features fail fast with `feature:missing`.
- `rowStage` takes one stage or a list. Stages run by phase (`filter`, `sort`, `flatten`, `window`, `decorate`), so keep coupled steps such as grouping and subtotals in one feature. `columnStage` takes one function, and `state.keyed` one scope (`"row"`, `"column"` or `"cell"`).
- Use `defineFeature.forRow<User>()({ ... })` to type `row.original` in row stages instead of casting it.
- Wrap a generic factory in `defineGenericFeature("name", <T>(options: Options<T>) => defineFeature.forRow<T>()({ name: "name", ... })(options))` so `requires`, `part` and `hasFeature` accept it.
- `keyedRead`'s return type is what `store.getKeyedState(factory, key)` and the adapters' row, column and cell state functions give for the feature. If you write `defineFeature`'s type arguments out, pass it as the last one, `TKeyed`, or it is `unknown`.
- To render data outside the table's rows with `<Cell>`, such as a pinned total, make a row with `createRow({ id, original })`. Its `id` must differ from the table's row ids.

### 7. Call feature commands from a slot component
`props.header.table`, `props.cell.table` and `props.footer.table` don't know the table's features. Never cast them.
- If the component can't work without the feature, use `featureOf(table, sorting).toggle(id)`. It returns the typed API and throws `feature:missing` when the table lacks the feature. Call it while rendering, not in the event handler, so a missing feature fails on the first render.
- If the feature is optional, use `if (hasFeature(table, sorting)) table.sorting.toggle(id)` and leave the control out when it returns false.
- Both take built-in factories and your own `defineFeature` factories.

### 8. `expansion()` for expandable and detail rows
- Don't write a custom feature for master-detail rows. `expansion({ canExpand: (row: Order) => row.lines.length > 0, mode: "single" })` keeps the expanded ids and adds one `kind: "detail"` row under each expanded row. Annotate the `canExpand` parameter, or it is `unknown`.
- In the row loop, branch on `row.kind === "detail"` and draw one cell across all columns from `row.original`.
- Show the toggle only when `row.canExpand`, and read `row.isExpanded` for `aria-expanded`. `toggle(id)` and `expand(id)` don't check `canExpand`.
- `expandAll` takes rows, not ids: `table.expansion.expandAll(view.rows)`. It skips rows that can't expand and does nothing in single mode.
- It covers flat rows only. For tree rows or several details per row, write a `flatten` row stage.

### 9. Test for leaked subscriptions with `getSubscriptionCounts`
- After an unmount, assert `getSubscriptionCounts(table).total` is `0`. Don't wrap or copy the table to count its listeners.
- It returns `{ feature, keyed, column, total }`. `keyed` counts row, column and cell state, and `column` counts `subscribeColumns` only. `total` also includes `subscribeState` and `subscribeRequest`, so it can be more than the other three added up.
- Use it in tests and debugging only. Tables made with `NODE_ENV` set to `production` count nothing, and it throws `store:uncounted` for them.

## Error codes (`@lunarhue/table-core: <code>`)

- `feature:duplicate`: Two features with the same name (often installing both client and remote variants).
- `feature:reserved`: A custom feature with an `api` has the name of a table store member (`batch`, `transaction`, `flush`, `meta`, `getState`, ...). Rename the feature.
- `feature:missing`: A feature, a column part (`selectable()`) or a part attached with the deprecated `defineCell` requires a feature not in `features`, or `featureOf` asked for one.
- `feature:cycle`: Circular `requires` between custom features.
- `feature:unknown`: Referenced a feature name not in `def`. An unknown column id throws nothing.
- `feature:unkeyed`: Called `getKeyedState`, `subscribeKeyed`, `subscribeRow`, `subscribeColumn` or `subscribeCell` for an installed feature with no per-row or per-column state, such as `pagination`. Use `getFeatureState` or `subscribeFeature`.
- `feature:uncalled`: `features` holds a factory, not a feature. Write `features: [sorting()]`, not `features: [sorting]`. For a remote factory, call the one you passed: the message gives the feature's name, so it says `sorting()` for `remoteSorting`.
- `column:duplicate`: Two columns share an `id`.
- `row:duplicate-id`: `getRowId` returned a duplicate id.
- `bind:owner`: A slice changed between table-owned and bound after store creation.
- `state:malformed` (warning): A built-in feature's state, usually from a URL or storage, is `null`, lacks a field or has one of the wrong type. The message names the feature and the fields, such as `pinned.start` or `0.desc`. A malformed field counts as empty: page 0, the starting page size, an ascending sort. A malformed `selection` selects nothing, and `filtering` that isn't an object goes back to the starting filters. The values inside `filtering` aren't checked, so validate those in `parse`.
- `store:uncounted`: `getSubscriptionCounts` got a table made in production, or a copy of a table.
- `store:copies`: Duplicate `@lunarhue/table-core` installations in the dependency graph.
