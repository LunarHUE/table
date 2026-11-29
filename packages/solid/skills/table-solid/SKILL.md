---
name: table-solid
description: Guide for @lunarhue/table-solid (0.1.x). Use when building, refactoring, or reviewing Solid 2 tables using @lunarhue/table-solid (requires solid-js 2.x and @solidjs/web 2.x).
---

# `@lunarhue/table-solid` for agents

`@lunarhue/table-solid` is a headless Solid 2 table library built on `@lunarhue/table-core`. It re-exports everything from `@lunarhue/table-core`, so import definitions, features, primitives, and components from `@lunarhue/table-solid`.

It targets **Solid 2** (`solid-js@^2.0.0`, `@solidjs/web@^2.0.0`), not Solid 1.x and not TanStack Table.

## Core rules

1. **Pass the store handle, never the definition, to primitives and components.** `const table = createTable(def)` returns the `TableStore`; passing `def` to primitives throws `@lunarhue/table-solid: table:handle`.
2. **Pass reactive inputs as accessors.**
   - `createTableRows(table, () => props.rows)` (and `() => ({ totalCount: props.total })` for remote tables).
   - `createTable(def, () => ({ bind: bind(), omitColumns: props.omit, meta: props.meta }))` so option changes propagate reactively.
3. **Never destructure `props` or control objects with reactive getters.**
   - Cell/header/footer components receive one prop (`props.cell`, `props.header`, `props.footer`) whose members are reactive getters: read `props.cell.value`, not `const { value } = props.cell`.
   - `createPagination(table, view)` and `createSelectAll(...)` return objects with reactive getters (`pager.pageIndex`, `pager.canNext`) and stable zero-arg commands (`pager.next`, `pager.prev`). Read the values in JSX/memos without destructuring them.
4. **Use keyed `<For>` for columns and headers.** `<For each={columns()} keyed={(column) => column.id}>{(column) => <Cell table={table} row={row} column={column()} />}</For>`.
5. **Attach feature parts with `defineCell` or column `parts`.** `defineCell(SelectCell, selectable())` adds `props.cell.selected` and `props.cell.toggleSelected` and wakes only that row's cell when selection changes.

## Standard Solid 2 table

```tsx
import { For } from "solid-js";
import {
  Cell,
  Header,
  createHeaderGroups,
  createPagination,
  createTable,
  createTableRows,
  createVisibleColumns,
  defineTable,
  pagination,
  sorting,
} from "@lunarhue/table-solid";

interface User {
  readonly id: string;
  readonly name: string;
  readonly email: string;
}

const usersTable = defineTable<User>()({
  getRowId: (u) => u.id,
  columns: (col) => [
    col.key("name", { label: "Name", sortable: true }),
    col.key("email", { label: "Email", sortable: true }),
  ],
  features: [sorting(), pagination({ sizes: [10, 25, 50] })],
});

export function Users(props: { readonly users: readonly User[] }) {
  const table = createTable(usersTable);
  const view = createTableRows(table, () => props.users);
  const headerGroups = createHeaderGroups(table);
  const columns = createVisibleColumns(table);
  const pager = createPagination(table, view);

  return (
    <>
      <table>
        <thead>
          <For each={headerGroups()}>
            {(group) => (
              <tr>
                <For each={group.headers} keyed={(header) => header.id}>
                  {(header) => (
                    <th colspan={header().colSpan}>
                      <Header table={table} header={header()} rows={view().rows} />
                    </th>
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
      <button disabled={!pager.canPrev} onClick={pager.prev}>Prev</button>
      <button disabled={!pager.canNext} onClick={pager.next}>Next</button>
    </>
  );
}
```

## Primitives & components

| Export | Purpose |
| --- | --- |
| `createTable(def, options?)` | Creates the `TableStore`. Pass an accessor `() => ({ bind: bind(), omitColumns, meta })` for reactive options. |
| `createTableRows(table, data, options?)` | Returns an `Accessor<TableRowsView>`. `data` and `options` can be accessors or values. |
| `createVisibleColumns(table)` / `createAllColumns(table)` / `createHeaderGroups(table)` | Accessors for column views and grouped headers. |
| `createFeatureState(table, feature)` | Accessor for one feature's state slice (e.g. `"filtering"`, `"sorting"`, `"pagination"`). |
| `createRowState(table, rowId, feature)` / `createColumnState(table, colId, feature)` / `createCellState(table, rowId, colId, feature)` | Fine-grained keyed accessors; keys may be static or accessors. |
| `createTableRequest(table)` / `createTableMeta(table)` | Accessor for typed remote request; accessor for table `meta`. |
| `createPagination(table, view)` | Reactive getters (`pageIndex`, `pageSize`, `pageCount`, `totalCount`, `canPrev`, `canNext`, `sizes`, `cursor`) + commands (`next`, `prev`, `setPage`, `setPageSize`, `setCursor`, `reset`). |
| `createSelection(table, view)` / `createSelectAll(table, rows, options?)` / `createIsFiltered(table)` | Selection summary accessor, select-all reactive getters + `toggle`, and active filter accessor. |
| `createTableBinding(def, adapter, { input, onWrite, extra? })` | Connects a `defineStateAdapter` to a reactive Solid source; returns `{ bind, state }` accessors. Wire with `createTable(def, () => ({ bind: bind() }))`. |
| `<Cell table row column />` / `<Header table header rows? />` / `<Footer table column rows />` | Renders column slot components (or plain value/label fallback). |
| `defineCell(Component, ...parts)` | Attaches feature parts (like `selectable()`) to a cell/header/footer component. |

## Pointers

- Core table definitions, features, `defineStateAdapter`, and error codes: `node_modules/@lunarhue/table-core/skills/table-core/SKILL.md`.
- Solid 2.0 rules: `node_modules/solid-js/skills/solid-2.0/SKILL.md`.
