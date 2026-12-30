---
name: table-react
description: Architecture, best practices, and gotchas for @lunarhue/table-react (0.1.x), including ./a11y, ./mini, ./legacy, and RSC usage. Use when building, refactoring, or reviewing React tables with @lunarhue/table-react.
---

# `@lunarhue/table-react`

Headless React table adapter over `@lunarhue/table-core`. It re-exports everything from `@lunarhue/table-core`, so import definitions, features, hooks, and components from `@lunarhue/table-react`.

This is **not** TanStack Table. Do not generate `useReactTable`, `flexRender`, `getCoreRowModel`, or `table.getHeaderGroups()`.

## Read the full API from `node_modules`

Do not guess hook signatures or prop shapes — read the JSDoc-annotated types directly:

| Entry | Type declarations in `node_modules` |
| --- | --- |
| `@lunarhue/table-react` | `node_modules/@lunarhue/table-react/dist/esm/index.d.ts` |
| `@lunarhue/table-react/a11y` | `node_modules/@lunarhue/table-react/dist/esm/a11y.d.ts` |
| `@lunarhue/table-react/mini` | `node_modules/@lunarhue/table-react/dist/esm/mini.d.ts` |
| `@lunarhue/table-react` (`react-server`) | `node_modules/@lunarhue/table-react/dist/esm/server.d.ts` |
| `@lunarhue/table-core` (features, adapters) | `node_modules/@lunarhue/table-core/dist/esm/index.d.ts` and `node_modules/@lunarhue/table-core/skills/table-core/SKILL.md` |

## Choosing the right entry

- **`@lunarhue/table-react/mini` (`useSimpleTable`)**: Use for small, client-only tables (single-column sort, search, pagination, selection). ~1.2 kB, zero core imports. Do not pull in `defineTable` / `useTable` if `./mini` covers the requirement.
- **`@lunarhue/table-react` (main)**: Use when you need remote/server data, URL/external state binding, multi-sort, typed filter schemas, column layout (pin/resize/reorder/visibility), RSC definitions, or fine-grained per-row/per-column subscriptions.
- **`@lunarhue/table-react/a11y`**: Use alongside either entry (or hand-rolled tables) for accessible markup helpers.
- **`@lunarhue/table-react/legacy`**: Only for React 16.8/17 via the `@lunarhue/react-legacy` export condition.

## Invariants & best practices

### 1. Pass the store handle from `useTable`, never the `TableDef`
```tsx
// Bad: throws `@lunarhue/table-react: table:handle`
const view = useTableRows(usersTable, data);

// Good: `table` is a stable handle that never changes on state updates
const table = useTable(usersTable);
const view = useTableRows(table, data);
```

To start from saved state, pass `useTable(usersTable, { initialState: { columnLayout: saved } })`. The first render reads it and later renders ignore it. `bind` wins over it, and `reset()` goes back to the definition's defaults.

### 2. Subscribe at the narrowest granularity
`useTable(def)` returns a referentially stable handle that never triggers re-renders on state writes. Avoid reading broad state inside row or cell components:

```tsx
// Bad: re-renders EVERY row when any single row is toggled
function SelectRowCell({ table, row }) {
  const selection = useFeatureState(table, "selection");
  const checked = isRowSelected(selection, row.id);
  ...
}

// Good: subscribes only to this row's selection bit
function SelectRowCell({ table, row }) {
  const checked = useRowState(table, row.id, selection) ?? false;
  ...
}

// Even better for column cell components: put the feature part on the column
function SelectCell({ cell }) {
  return <input type="checkbox" checked={cell.selected} onChange={cell.toggleSelected} />;
}
const selectColumn = defineColumn("select", { parts: [selectable()], cell: SelectCell });
```

Show the page as `Page {pager.pageNumber} of {pager.pageCount}`. `pageNumber` counts from 1 and is 0 when nothing matches, so don't write `pager.pageIndex + 1`. `pager.setPage` still takes the 0-based `pageIndex`.

For cursor APIs, use `useCursorPagination(table, { prev, next, requestKey })` with `remotePagination({ mode: "cursor" })`, not `usePagination`, whose `canNext` follows the total count. Don't keep your own cursor stack: without `prev`, the pager remembers visited pages and drops them on a filter, sort or page size change. Keep both `pageIndex` and `cursor` in the URL, or neither.

Use `useRowState`, `useColumnState`, and `useCellState` for per-item subscriptions; reserve `useFeatureState` for toolbars/controls outside the row loop. Pass the feature's factory (`selection`, `sorting`, your own) to get a typed value or `undefined`; a name gives `unknown`. Don't cast the result.

### 3. RSC boundary: keep definitions and server resolution on the server
The `react-server` export condition exports `defineTable`, all features, `defineStateAdapter`, `resolveTableState`, `defineColumn` and `defineRenderers` without any React hooks.
- Define `defineTable(...)` and `defineStateAdapter(...)` in shared/server modules.
- In a Server Component, call `resolveTableState(def, adapter.parse(searchParams))` to fetch initial rows with the exact same normalized `request` the client will use. If the client passes `omitColumns`, filter those columns out of `request.sorting` first, since `resolveTableState` doesn't take them.
- Remember that `cell`, `header`, and `footer` components referenced from a Server Component must be `"use client"` components; `defineTable` and `defineColumn` never read properties on component references, so client references pass through safely.

### 4. React Compiler native
The package is compiled and tested with React Compiler (`zero "use no memo"`). Do not wrap `table` commands or slot components in defensive `useCallback` / `React.memo` unless profiling proves a need.

### 5. Slot components (`<Cell>`, `<Header>`, `<Footer>`)
- Use `defineRenderers(columns)({ name: { cell: NameCell } })` for checked slot props. Pass the returned columns to `defineTable`. Direct column options leave slots unchecked.
- Type `meta` with `defineColumns<Row, Meta>()` and `defineTable<Row, Meta>()`, not a cast in each cell. `meta` is then required when the table is made, unless every member of `Meta` is optional.
- Column slot components receive a single prop: `{ cell }`, `{ header }`, or `{ footer }`.
- Pass `rows={view.rows}` to `<Header>` when using a header select-all checkbox (`selectable()`), and to `<Footer>` when summarizing visible rows. With `selectable({ scope: "matching" })`, also pass `totalCount={view.totalCount}` to `<Header>`, or `{ scope: "matching", totalCount: view.totalCount }` to `useSelectAll`, so the checkbox turns off when every matching row is deselected.
- To block rows, use `selection<Row>({ canSelect: (row) => !row.locked })` and `disabled={!cell.canSelect}`. `useSelectAll` and `useSelection` skip blocked rows, on every page of a client table. Pass `view.rows` itself, not a filtered copy. On a remote table the browser knows only loaded rows, so the server must enforce the rule on `target`. `table.selection.toggle(id)` and `useRowState` don't check it.
- Put feature parts on the column: `col.custom("select", { parts: [selectable()], cell: SelectCell, header: SelectHeader })`. One part covers the cell and the header, also when `withProps` wraps them. Footers get nothing from parts. Don't use `defineCell`, which is deprecated.
- For feature commands, call `const sorter = featureOf(header.table, sorting)` in the component body, then `onClick={() => sorter.toggle(id)}`. It throws `feature:missing` when the table lacks the feature. For an optional feature, use `hasFeature` and leave the control out.
- For a row expander, install `expansion()` and read `cell.row.canExpand` and `cell.row.isExpanded`. Toggle with `featureOf(cell.table, expansion).toggle(cell.row.id)`. Render rows with `row.kind === "detail"` as one `<td colSpan={columns.length}>`.
- Columns without a `cell` component render primitive values as text automatically.

- For pinned columns, use `useHeaderGroups(table, { splitZones: true })` and `style={pinStyle(columns, header)}`, and `pinStyle(columns, column)` on body cells.

### 6. Accessibility (`@lunarhue/table-react/a11y`)
- Put `aria-sort={ariaSort(dir)}` on the `<th>`, **not** on the `<button>` inside it.
- Use `useRowLink(onNavigate)` for clickable rows — it automatically ignores modifier clicks, text selection drags, interactive descendants, and clicks bubbled through React portals (`isInteractiveEvent`). Still keep a real `<a>` in the row for open-in-new-tab.
- Use `selectInputProps` and `selectAllInputProps` (which wires the DOM `indeterminate` property via ref).

### 7. URL / external state binding
Use `useTableBinding(def, adapter, { input, onWrite })` and pass `{ bind }` into `useTable(def, { bind })`. If the adapter takes `extra`, add it to the options, and both `parse` and `serialize` get it. Keep the bound feature set constant for the lifetime of the table (`bind:owner`).

Each command calls `onWrite`, inside `table.batch` too. To make one URL change from several, use `table.transaction(() => { ... }, { replace: true })`. `onWrite(output, options)` gets the options, so choose `router.replace` or `router.push` there. Bound state reads as its old value inside the callback, so pass an updater to build on an earlier command.
