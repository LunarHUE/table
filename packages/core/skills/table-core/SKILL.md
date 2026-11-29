---
name: table-core
description: Guide for @lunarhue/table-core (0.1.x). Use when defining tables, columns, built-in client or remote features, custom features, or URL/persistence state adapters with @lunarhue/table-core, @lunarhue/table-react, or @lunarhue/table-solid.
---

# `@lunarhue/table-core` for agents

`@lunarhue/table-core` is the framework-free core behind `@lunarhue/table-react` and `@lunarhue/table-solid`. It is **not** TanStack Table: do not invent `createColumnHelper`, `getCoreRowModel`, `flexRender`, or `columnHelper.accessor(...)`.

If your app uses React or Solid, import everything from `@lunarhue/table-react` or `@lunarhue/table-solid` — both re-export all of `@lunarhue/table-core`.

## Core rules

1. **`defineTable` is curried:** `defineTable<Row>()({ getRowId, columns, features, initialState })`. The empty first call fixes the row type while inferring column ids and feature state.
2. **Table definitions are static and RSC-safe:** define them at module scope. Never pass a `TableDef` where a `TableStore` handle is expected (`useTable` / `createTable` / `createTableStore` creates the store).
3. **One owner per state slice:** each feature slice is either table-owned (default) or externally bound (`bind`). Never switch a slice's owner after the table store is created (`bind:owner`).
4. **Client vs remote features share the same feature name:** install either `sorting()` or `remoteSorting()`, `filtering(...)` or `remoteFiltering(...)`, `pagination(...)` or `remotePagination(...)` — never both (`feature:duplicate`). Remote variants omit client row stages and populate `store.getRequest()`.

## Minimal table definition

```ts
import {
  defineTable,
  sorting,
  filtering,
  pagination,
  selection,
  columnLayout,
} from "@lunarhue/table-core";

export interface Invoice {
  readonly id: string;
  readonly customer: string;
  readonly amount: number;
}

export const invoicesTable = defineTable<Invoice>()({
  getRowId: (row) => row.id,
  columns: (col) => [
    col.key("id", { label: "Invoice", sortable: true }),
    col.key("customer", { label: "Customer", sortable: true }),
    col.accessor("total", (row) => row.amount / 100, { label: "Total", sortable: true }),
    col.custom("actions", { label: "Actions" }),
  ],
  features: [
    sorting(),
    filtering({
      initial: { q: "" },
      rows: (row, f) => !f.q || row.customer.toLowerCase().includes(f.q.toLowerCase()),
    }),
    pagination({ sizes: [10, 25, 50] }),
    selection(),
    columnLayout(),
  ],
  initialState: {
    pagination: { pageIndex: 0, pageSize: 10 },
  },
});
```

## Columns

`columns: (col) => [...]` provides three helpers (all return frozen objects; optional `label`, `group`, `sortable`, `parts`, `meta`, `cell`, `header`, `footer`):

| Helper | Use |
| --- | --- |
| `col.key("field", opts?)` | Reads `row.field`; column id is `"field"` |
| `col.accessor("id", (row) => value, opts?)` | Computed value; column id is `"id"` |
| `col.custom("id", opts?)` | No row value (`value` is `undefined`), e.g. actions or checkbox column |
| `defineColumn(...)` / `defineColumns<Row>()(...)` | Reusable columns outside `defineTable` |

## Built-in features

| Feature | Slice / API (`table.<name>`) | Notes |
| --- | --- | --- |
| `sorting(opts?)` / `remoteSorting(opts?)` | `table.sorting`: `toggle(id, { multi? })`, `set(id, "asc" \| "desc" \| null, { multi? })`, `replace(state)`, `clear()` | State: `readonly { id, desc }[]`. Helpers: `getSortDir`, `getSortIndex`, `sortDir`. |
| `filtering({ initial?, empty?, rows, isEqual? })` / `remoteFiltering({ initial?, empty?, isEqual? })` | `table.filtering`: `get()`, `set(k, v)`, `unset(k)`, `toggle(k, item)`, `replace(next)`, `clear()`, `reset()` | Pass `empty` if `clear()` shouldn't default strings to `""` / arrays to `[]`. Helper: `isFiltered`, `createFilterDraft`. |
| `pagination({ sizes?, mode? })` / `remotePagination({ sizes?, mode? })` | `table.pagination`: `sizes`, `mode`, `setPage(i)`, `setPageSize(n)`, `setCursor(c)`, `reset()` | `pageIndex` is 0-based. Changing filters resets `pageIndex` to `0`. Helpers: `computePaginationMeta`, `clampPageIndex`, `stepPage`. |
| `selection({ mode?, resetOnRowsChange? })` | `table.selection`: `mode`, `toggle(rowId)`, `set(ids, selected)`, `selectAllMatching()`, `clear()` | Client-only, row-keyed. State is `{ mode: "ids", ids }` or `{ mode: "all", except }`. Column part: `selectable({ scope?: "page" \| "matching" })`. Helpers: `isRowSelected`, `isSelected`, `computeSelectionSummary`, `computeSelectAllState`. |
| `visibility()` | `table.visibility`: `toggle(id)`, `set(id, visible)`, `setHidden(ids)`, `showAll()`, `reset()` | Client-only column hiding (`{ hidden }`). Helpers: `isColumnVisible`, `columnVisible`. |
| `columnLayout()` | `table.columnLayout`: `setVisible`, `toggleVisible`, `showAll`, `setOrder`, `moveColumn(id, toIndex)`, `pin(id, "start" \| "center" \| "end")`, `setSize(id, width)`, `reset()` | Client-only hide/order/pin/size (`{ hidden, order, pinned, sizes }`). Helper: `columnSizeVars(visibleColumns)` returns `--col-<id>-size` CSS vars. |

## State adapters (URL / router / persistence)

Use `defineStateAdapter` once to share parsing and serialization across server (`resolveTableState`) and client (`useTableBinding` / `createTableBinding` or `bindGroup`):

```ts
import { defineStateAdapter, resolveTableState } from "@lunarhue/table-core";

export const urlAdapter = defineStateAdapter({
  features: ["sorting", "filtering", "pagination"] as const,
  parse(search: string) {
    const p = new URLSearchParams(search);
    return {
      pagination: { pageIndex: Math.max(0, Number(p.get("page") ?? 1) - 1) },
    };
  },
  serialize(state, defaults): string {
    const p = new URLSearchParams();
    if (state.pagination && state.pagination.pageIndex > 0) {
      p.set("page", String(state.pagination.pageIndex + 1));
    }
    const text = p.toString();
    return text ? `?${text}` : "";
  },
});

// Server-side (e.g. RSC / loader) to get normalized state + request:
const { state, request } = resolveTableState(invoicesTable, urlAdapter.parse(search));
```

## Error codes (`@lunarhue/table-core: <code>`)

- `feature:duplicate`: Two features with the same name (e.g. both `sorting()` and `remoteSorting()`).
- `feature:missing`: A feature or column part requires another feature that isn't in `features`.
- `feature:unknown` / `column:unknown`: Referenced a feature name or column id not in the definition.
- `column:duplicate`: Two columns share the same `id`.
- `row:duplicate-id`: `getRowId` returned the same id for two rows.
- `bind:owner`: A state slice switched between table-owned and externally bound after store creation.
- `store:copies`: Features came from two installed copies of `@lunarhue/table-core`.
