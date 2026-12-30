---
name: table-solid
description: Architecture, Solid 2 reactivity rules, and gotchas for @lunarhue/table-solid (0.1.x). Use when building, refactoring, or reviewing Solid 2 tables with @lunarhue/table-solid.
---

# `@lunarhue/table-solid`

Headless Solid 2 table adapter over `@lunarhue/table-core` (requires `solid-js@^2.0.0` and `@solidjs/web@^2.0.0`). It re-exports everything from `@lunarhue/table-core`, so import definitions, features, primitives, and components from `@lunarhue/table-solid`.

This is **not** TanStack Table and **not** Solid 1.x. Also check `node_modules/solid-js/skills/solid-2.0/SKILL.md` for Solid 2 reactivity rules.

## Read the full API from `node_modules`

Do not guess primitive signatures or return shapes — read the JSDoc-annotated types directly:

| Topic | Type declarations in `node_modules` |
| --- | --- |
| All Solid primitives, `<Cell>`, `<Header>`, `<Footer>`, `createTableBinding` | `node_modules/@lunarhue/table-solid/dist/esm/index.d.ts` |
| `createColumnResize` (`@lunarhue/table-solid/a11y`) | `node_modules/@lunarhue/table-solid/dist/esm/a11y.d.ts` |
| Core definitions, features, `defineStateAdapter`, error codes | `node_modules/@lunarhue/table-core/dist/esm/index.d.ts` and `node_modules/@lunarhue/table-core/skills/table-core/SKILL.md` |

For a whole feature, start from the type-checked components in `node_modules/@lunarhue/table-solid/docs/recipes.md` ([on GitHub](https://github.com/LunarHUE/table/blob/main/packages/solid/docs/recipes.md)): accessible sorting and resizing, URL state with SSR, saved layouts, role-based columns and bulk deletes, sticky columns, filter dialogs, detail rows, custom features, windowing and live values.

## Invariants & best practices

### 1. Pass the store handle from `createTable`, never the `TableDef`
```tsx
// Bad: throws `@lunarhue/table-solid: table:handle`
const view = createTableRows(usersTable, () => props.users);

// Good
const table = createTable(usersTable);
const view = createTableRows(table, () => props.users);
```

### 2. Pass reactive data and options as accessors
`createTable` and `createTableRows` run once per component owner. Passing a plain value snapshots it once and will not react to prop or signal changes:

```tsx
// Bad: never updates when props.users, props.total, or bind() change
const table = createTable(def, { bind: bind(), omitColumns: props.omit });
const view = createTableRows(table, props.users, { totalCount: props.total });

// Good: wrap reactive inputs in accessors
const table = createTable(def, () => ({ bind: bind(), omitColumns: props.omit, meta: props.meta }));
const view = createTableRows(table, () => props.users, () => ({ totalCount: props.total }));
```

`initialState` is the exception: `createTable(def, { initialState: { columnLayout: saved } })` reads it once, on the server and the client, and ignores later changes. `bind` wins over it, and `reset()` goes back to the definition's defaults.

An accessor alone is not enough for data that mutates in place. `createTableRows` caches rows by reference, so a change needs a new array, and a changed row needs a new object. A `createStore` array keeps its reference when mutated. Pass a snapshot from `deep`:

```tsx
import { createStore, deep } from "solid-js";

const [users, setUsers] = createStore<User[]>([]);

// Bad: row count, sorting and filtering go stale after setUsers((draft) => { ... })
const view = createTableRows(table, () => users);

// Bad: sees added and removed rows, misses edits to a row's fields
const view = createTableRows(table, () => [...users]);

// Good
const view = createTableRows(table, () => deep(users));
```

Signals work as they are when each write makes new references: `setUsers((rows) => rows.map((row) => (row.id === id ? { ...row, name } : row)))`.

### 3. Never destructure `props` or reactive control objects
- Use `defineRenderers(columns)({ name: { cell: NameCell } })` for checked slot props. Pass the returned columns to `defineTable`. Direct column options leave slots unchecked.
- Type `meta` with `defineColumns<Row, Meta>()` and `defineTable<Row, Meta>()`, not a cast in each cell. `meta` is then required when the table is made, unless every member of `Meta` is optional.
- Slot components (`cell`, `header`, `footer`) receive one prop (`props.cell`, `props.header`, `props.footer`) whose members are reactive getters. Read `props.cell.value` inside JSX/memos — never `const { value } = props.cell`.
- For feature commands, use `<Show when={featureOf(props.header.table, sorting)}>{(sorter) => <button onClick={() => sorter().toggle(id)} />}</Show>`. It throws `feature:missing` on the first render when the table lacks the feature. Called in the handler, or in a memo only the handler reads, it throws on the first click. For an optional feature, use `hasFeature` and leave the control out.
- `createPagination(table, view)` returns an object with **reactive getters** (`pager.pageIndex`, `pager.canNext`) and **stable commands**. `pager.next`, `pager.prev` and `pager.reset` take no arguments and can go straight into `onClick`. `pager.setPage`, `pager.setPageSize` and `pager.setCursor` take one, so wrap them: `onClick={() => pager.setPage(0)}`. Reading `pager.canNext` in JSX tracks reactively; destructuring `const { canNext } = pager` reads it once and breaks updates.
- For a sortable header, use `createColumnSort(table, columnId)`: `<th aria-sort={sort.ariaSort}><button onClick={sort.toggle}>`. Don't derive `aria-sort` from each column's direction. ARIA allows it on one header at a time, so `sort.ariaSort` is set only on the first sorted column. Put `sort.priority` (from 1, `undefined` unless several columns are sorted) in the button's text, and announce the whole sort in a `role="status"` element outside the table. `toggle` reads `event.shiftKey` for multi-sort. `dir`, `priority` and `ariaSort` are getters, so don't destructure them.
- Show the page as `Page {pager.pageNumber} of {pager.pageCount}`. `pageNumber` counts from 1 and is 0 when nothing matches, so don't write `pager.pageIndex + 1`. `pager.setPage` still takes the 0-based `pageIndex`.
- For cursor APIs, use `createCursorPagination(table, () => ({ prev, next, requestKey }))` with `remotePagination({ mode: "cursor" })`, not `createPagination`, whose `canNext` follows the total count. Don't keep your own cursor stack: without `prev`, the pager remembers visited pages and drops them on a filter, sort or page size change. Keep both `pageIndex` and `cursor` in the URL, or neither.
- For a filter dialog with an Apply button, use `createFilterDraftState(table)`, not `createFilterDraft` with your own signal and `subscribe`. `draft.value()` and `draft.dirty()` are accessors, and `draft.commit` and `draft.discard` can go straight into `onClick`. `commit` replaces every filter by default. Pass `{ commit: "edited" }` to keep filters changed elsewhere while the dialog was open, unless the filters depend on each other.
- `createSelectAll(table, () => view().rows)` and `createSelection(table, view)` return objects with **reactive getters**, like `createPagination`: `all.checked`, `all.indeterminate`, `summary.count`, `summary.target`. `all.toggle` is stable and goes straight into `onChange={all.toggle}`. Don't destructure the getters. The call form `all().checked` or `summary().count` is deprecated since 0.2.0, so drop the `()` where you find it.
- For a select-all over every matching row, pass the total too: `createSelectAll(table, () => view().rows, { scope: "matching", totalCount: () => view().totalCount })`, or `totalCount={view().totalCount}` on `<Header>` with `selectable({ scope: "matching" })`. Without it the checkbox stays indeterminate when every matching row is deselected.
- To block rows, use `selection<Row>({ canSelect: (row) => !row.locked })` and `disabled={!props.cell.canSelect}`. `createSelectAll` and `createSelection` skip blocked rows, on every page of a client table. Pass `view().rows` itself, not a filtered copy. On a remote table the browser knows only loaded rows, so the server must enforce the rule on `target`. `table.selection.toggle(id)` and `createRowState` don't check it.

```tsx
// Bad: breaks reactivity in Solid 2
function AmountCell({ cell }: { readonly cell: CellApi<number, Invoice> }) {
  return <span>{cell.value}</span>;
}

// Good
function AmountCell(props: { readonly cell: CellApi<number, Invoice> }) {
  return <span>{props.cell.value}</span>;
}
```

### 4. Use keyed `<For>` for rows, columns and headers
In Solid 2, `<For each={xs} keyed={(item) => item.id}>` passes an accessor for the item (`row()`, `column()`, `group()`, `header()`). Keying by `id` preserves cell instances when columns are shown, hidden, reordered, pinned, or resized.

Key `view().rows` too. A plain `<For>` keys by object identity, and an edited row is a new object, so the row remounts and an input in it loses focus. `expansion()` gives detail rows their own ids, so `row.id` is enough. If a custom row stage reuses the parent's id for a detail row, use ``keyed={(row) => `${row.kind}:${row.id}`}``.

Key both header loops, `headerGroups()` and `group().headers`. If either one is unkeyed, each resize step rebuilds the header cells, so the resize handle loses focus and a drag stops early:

```tsx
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

<For each={view().rows} keyed={(row) => row.id}>
  {(row) => (
    <tr>
      <For each={columns()} keyed={(column) => column.id}>
        {(column) => (
          <td>
            <Cell table={table} row={row()} column={column()} />
          </td>
        )}
      </For>
    </tr>
  )}
</For>
```

Skip `isPlaceholder` cells in an HTML table. The `rowspan` of the cell above covers them, so drawing them repeats the label and shifts the row.

`header().column` and `header().columnId` are `undefined` over a group. Narrow with `<Show>`, not a non-null assertion:

```tsx
// Bad: undefined over a group
<SortButton columnId={header().columnId!} />

// Good
<Show when={header().column} fallback={header().label}>
  {(column) => <SortButton columnId={column().id} />}
</Show>
```

For the handles, use `createColumnResize` from `@lunarhue/table-solid/a11y`. Don't write pointer handlers that call `setSize` on every move:

```tsx
const resize = createColumnResize(table, { min: 60, max: 400, step: 10, defaultSize: 150 });

<div style={{ ...columnSizeVars(columns()), ...resize.previewVars() }}>
  {/* in each header cell, beside the sort button */}
  <span {...resize.handleProps(column())} class="resize" />
</div>
```

- Call it once per table, not once per header, and spread `previewVars()` after `columnSizeVars()` on the same element.
- `defaultSize` must match the CSS fallback in `var(--col-<id>-size, 150px)`, or an unsized column jumps when its first drag starts.
- `handleProps` sets the role, ARIA values, `tabindex`, `touch-action` and the pointer and keyboard handlers. Call it in JSX, so `aria-valuenow` follows the drag. To translate `aria-label`, set it after the spread.

For pinned columns, use `createHeaderGroups(table, { splitZones: true })` and `style={pinStyle(columns(), header())}`, and `pinStyle(columns(), column())` on body cells. Call it in JSX so the offsets follow the layout.

### 5. Subscribe per-row / per-column, not to whole feature slices inside rows
Each primitive mirrors one store snapshot in a signal for the life of its owner.
- Use `createRowState(table, row.id, selection)`, `createColumnState(table, col.id, sorting)`, or `createCellState(...)` inside rows/headers — toggling one row wakes only that row's signal, not other rows or the row list.
- Or, for selection, put `parts: [selectable()]` on the column so `<Cell>` wires `props.cell.selected`, `props.cell.canSelect` and `props.cell.toggleSelected` with per-row reactivity automatically. No other part adds members, so read a custom feature's state with `createRowState` or `createCellState`.
- Put feature parts on the column: `col.custom("select", { parts: [selectable()], cell: SelectCell, header: SelectHeader })`. One part covers the cell and the header, also when `withProps` wraps them. Footers get nothing from parts. Don't use `defineCell`, which is deprecated.
- With `expansion()`, the keyed row loop from rule 4 also keeps focus on the toggle button, since a toggle makes a new object for the toggled row. Render rows with `row().kind === "detail"` as one `<td colspan={columns().length}>`.
- Key arguments to `createRowState` / `createColumnState` / `createCellState` accept either static strings or accessors.
- Pass the feature's factory (`selection`, `sorting`, your own) to get a typed accessor, such as `Accessor<SortDir | undefined>`; a name gives `Accessor<unknown>`. Don't cast the result.
- Don't use `sortDir`, `columnVisible` or `isSelected`. They are deprecated here, and they take a feature's whole state, so `createColumnState(table, id, sorting, sortDir(id))` is a type error. Write `createColumnState(table, id, sorting)`, or `getSortDir(state, id)`, `isColumnVisible(state, id)` or `isRowSelected(state, id)` on a whole state.

### 6. SSR behavior
On the server (`isServer`), every primitive reads the table's initial snapshot and subscribes to nothing; `createTable` applies only its initial options. For URL-driven SSR, pass the server search string into `createTableBinding(def, adapter, { input: () => search(), onWrite })` or pre-resolve on the server with `resolveTableState`. `resolveTableState` takes no `omitColumns`, so filter those columns out of `request.sorting` before fetching.

### 7. Update `input` synchronously in `onWrite`
Writes in one synchronous handler build on each other. A microtask then clears the pending state, so a later write starts from `input` again. If an async router still exposes the old search params, a sort drops the filter set before it. Reads such as `table.filtering.get()` also return the old values until `input` changes.

For async navigation, pass a local signal as `input` and set it before navigating:

```tsx
// Bad: router.search() stays old until the navigation commits
createTableBinding(def, adapter, { input: () => router.search(), onWrite: (sp) => router.navigate(sp) });

// Good: the next write sees this one
const [search, setSearch] = createSignal(router.search());
createTableBinding(def, adapter, {
  input: search,
  onWrite(sp) {
    setSearch(Object.fromEntries(sp)); // the shape adapter.parse reads
    router.navigate(sp);
  },
});
```

`router` stands for your router's API. The local signal also has to follow the router:
- Set it back to the router's search params when the latest navigation fails or is cancelled, and on Back, Forward or a link.
- Ignore the results of superseded navigations, so an older one can't overwrite a newer write.

With a URL-bound table and the async memo from section 8, don't read `requestKey()` in the memo. Solid holds the URL signal's change until the fetch ends, so a second command during the fetch starts from the old URL and drops the first. Copy the key to a signal in an effect, fetch from that signal, and pass `latest(remote)` to `createTableRows`. Recipe 2 in `docs/recipes.md` has the full code.

Each command calls `onWrite`, inside `table.batch` too. To make one URL change from several, use `table.transaction(() => { ... }, { replace: true })`. `onWrite(output, options)` gets the options to pass to your router. Bound state reads as its old value inside the callback, so pass an updater to build on an earlier command.

### 8. Fetch remote rows in an async memo, not an effect
Key the fetch on `createTableRequestKey(table)`, which changes only when a value in the request does. Solid drops superseded answers, so don't add stale guards, revision counters or loading flags.

```tsx
const request = createTableRequest(table);
const requestKey = createTableRequestKey(table);
const remote = createMemo(async () => {
  const key = requestKey();
  const controller = new AbortController();
  onCleanup(() => controller.abort()); // before the first await
  const page = await fetchRuns(untrack(request), controller.signal);
  return { ...page, key };
});
const view = createTableRows(table, () => remote().rows, () => ({ totalCount: remote().total, requestKey: remote().key }));
```

- Read `view()` and the pager in a component below `<Loading>`, with `<Errored>` around it. The old rows stay up during a refetch, and `isPending(view)` is true.
- Retry with the `reset` that `<Errored>` passes its fallback. After a mutation, call `refresh(remote)`.
- Deletions can empty the last page, and remote pagination doesn't clamp. Step back with an effect below `<Loading>`:

```tsx
createEffect(
  () => ({ page: pager.pageIndex, last: Math.max(0, pager.pageCount - 1) }),
  ({ page, last }) => {
    if (page > last) pager.setPage(last);
  },
);
```

- On the server, `renderToStream` sends the fetched page with the markup, and hydration sends no second request as long as `fetchRuns` calls the global `fetch` before its first `await`. Solid runs the memo once while hydrating with `fetch` replaced, so XHR clients, and a `fetch` after an `await`, do send one.

### 9. Solid 2 markup and warnings
- Write `colspan` and `rowspan` in lowercase. The header cell's fields are `colSpan` and `rowSpan`.
- Pass ARIA states as strings: `aria-pressed={active() ? "true" : "false"}`. Solid writes `true` as an empty attribute and drops `false`.
- Set `prop:indeterminate={all().indeterminate}` on a checkbox. HTML has no attribute for it, so it takes effect in the browser, at hydration, and server markup can't show it.
- `[STRICT_READ_UNTRACKED]` on a handler means an accessor was read outside it. Write `onChange={() => all().toggle()}`, as in rule 3.
- `[EFFECT_RELAY_TEAR]`: when an effect copies table state into a URL signal, an effect that reads both runs twice per change, first with the old URL. Read table state only, or use `createTableBinding`, which updates both together. The warning needs `attribution.enable()` from `solid-js/attribution`; the double run happens without it.
- Call `createTable(def, () => options)` inside a component or `createRoot`. With no owner, as at module level or after an `await`, it keeps the first options and doesn't warn.

### 10. Check which Solid build Vitest loads
`NODE_ENV=production` or `--mode production` with `solid({ refresh: false })` can still load Solid's development build, and `--mode production` without the `browser` condition loads its server build. Set `dev` and the conditions together, and run `NODE_ENV=production vitest run`:

```ts
const prod = process.env.NODE_ENV === "production";
const build = ["browser", prod ? "production" : "development"];
// `defaultClientConditions` and `defaultServerConditions` come from "vite".
const only = (defaults: readonly string[]) => [...build, ...defaults.filter((name) => name !== "development|production")];

export default defineConfig({
  plugins: [solid({ refresh: false, dev: !prod })],
  resolve: { conditions: only(defaultClientConditions) },
  ssr: { resolve: { conditions: only(defaultServerConditions), externalConditions: build } },
  test: { environment: "jsdom" },
});
```

Assert the build in a test, since a wrong one fails nothing. `DEV` from `solid-js` is `undefined` in production: `expect(DEV === undefined).toBe(process.env.NODE_ENV === "production")`. Leave `browser` out for SSR tests.
