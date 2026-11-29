---
name: table-react
description: Guide for @lunarhue/table-react (0.1.x). Use when building, refactoring, or reviewing React tables using @lunarhue/table-react, @lunarhue/table-react/a11y, @lunarhue/table-react/mini, or @lunarhue/table-react/legacy.
---

# `@lunarhue/table-react` for agents

`@lunarhue/table-react` is a headless React table library built on `@lunarhue/table-core`. It re-exports everything from `@lunarhue/table-core`, so import definitions, features, hooks, and components from `@lunarhue/table-react`.

It is **not** TanStack Table: do not use `useReactTable`, `flexRender`, `getCoreRowModel`, or `createColumnHelper`.

## Core rules

1. **Pass the store handle, never the definition, to hooks and components.** `const table = useTable(def)` returns the stable `TableStore`; pass `table` to `useTableRows`, `useHeaderGroups`, `<Cell>`, `<Header>`, etc. Passing `def` throws `@lunarhue/table-react: table:handle`.
2. **Subscribe finely to avoid re-renders.** `useTable` returns a stable handle that never changes on state updates. Read only what a component needs: `useRowState(table, row.id, "selection")`, `useColumnState(table, col.id, "sorting")`, `useCellState`, or `useFeatureState(table, "filtering")`.
3. **RSC-safe by default.** The `react-server` export condition exposes `defineTable`, all features, `defineStateAdapter`, `resolveTableState`, and `defineCell` with zero client hooks. Define tables in shared or server files; pass them to client components.
4. **React Compiler native.** No `"use no memo"` needed. Cell/header/footer components take a single prop (`{ cell }`, `{ header }`, or `{ footer }`).
5. **Attach feature parts with `defineCell` or column `parts`.** `defineCell(SelectCell, selectable())` gives `cell.selected` and `cell.toggleSelected` and subscribes only to that row's selection.

## Standard React table

```tsx
import {
  Cell,
  Header,
  defineTable,
  filtering,
  pagination,
  sorting,
  useHeaderGroups,
  usePagination,
  useTable,
  useTableRows,
  useVisibleColumns,
} from "@lunarhue/table-react";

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
  features: [
    sorting(),
    filtering({ initial: { q: "" }, rows: (u, f) => !f.q || u.name.toLowerCase().includes(f.q.toLowerCase()) }),
    pagination({ sizes: [10, 25, 50] }),
  ],
});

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
                <th key={header.id} colSpan={header.colSpan}>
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

## Hooks & components

| Export | Purpose |
| --- | --- |
| `useTable(def, options?)` | Creates/syncs the `TableStore`. `options`: `{ bind?, omitColumns?, meta? }`. |
| `useTableRows(table, data, options?)` | Runs client row stages and returns `{ rows, totalCount, ... }`. For remote tables, pass `{ totalCount }`. |
| `useVisibleColumns(table)` / `useAllColumns(table)` / `useHeaderGroups(table)` | Column views and grouped headers. |
| `useFeatureState(table, feature)` | Subscribes to one feature's state slice (e.g. `"filtering"`, `"sorting"`, `"pagination"`). |
| `useRowState(table, rowId, feature)` / `useColumnState(table, colId, feature)` / `useCellState(table, rowId, colId, feature)` | Fine-grained keyed subscriptions (e.g. selection per row, sort direction per column). |
| `useTableRequest(table)` / `useTableMeta(table)` | Typed server request for remote features; table `meta`. |
| `usePagination(table, view)` | `{ pageIndex, pageSize, pageCount, totalCount, canPrev, canNext, sizes, next, prev, setPage, setPageSize, setCursor, reset }`. |
| `useSelection(table, view)` / `useSelectAll(table, rows, options?)` / `useIsFiltered(table)` | Selection summary, select-all checkbox state + `toggle`, and active filter indicator. |
| `useTableBinding(def, adapter, { input, onWrite, extra? })` | Connects a `defineStateAdapter` (e.g. URL query params) and returns `{ bind, state, isPending }`. Pass `{ bind }` to `useTable`. |
| `<Cell table row column />` / `<Header table header rows? />` / `<Footer table column rows />` | Renders column slot components (or plain value/label fallback). |
| `defineCell(Component, ...parts)` | Attaches feature parts (like `selectable()`) to a cell/header/footer component. |

## Subpath entries

- **`@lunarhue/table-react/a11y`**: `ariaSort(dir)` (put on `<th>`, not the button), `selectInputProps({ checked, toggle, label, disabled? })`, `selectAllInputProps({ ... , indeterminate })`, `useRowLink(onNavigate, { disabled? })`, `useRovingTabIndex`, `isInteractiveEvent`.
- **`@lunarhue/table-react/mini`**: `useSimpleTable({ data, columns, getRowId?, initialSort?, filter?, initialSearch?, pageSize?, selectable? })` — ~1.2 kB single-hook client table with zero core imports. Use for small client-only tables that don't need URL state, remote features, or column layout.
- **`@lunarhue/table-react/legacy`**: React 16.8/17 support via the `@lunarhue/react-legacy` export condition.

## Pointers

- Core table definitions, features, `defineStateAdapter`, and error codes: `node_modules/@lunarhue/table-core/skills/table-core/SKILL.md`.
