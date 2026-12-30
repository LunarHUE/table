// The Solid 2 adapter. Each primitive mirrors one store snapshot in a
// signal for the life of its owner, so a write wakes only the readers of
// what it changed. Core's definitions, features and helpers are re-exported,
// so an app imports everything from this package. The exceptions replace
// core's: `withProps`, and the selectors in `deprecated.ts`.

export * from "@lunarhue/table-core";
export {
  createTableBinding,
  type CreateTableBindingOptions,
  type SolidTableBindingResult,
} from "./binding.js";
export { columnVisible, isSelected, sortDir } from "./deprecated.js";
export type { AnyTable, FeatureKey, Key } from "./store.js";
export {
  createAllColumns,
  createCellState,
  createColumnState,
  createFeatureState,
  createHeaderGroups,
  createRowState,
  createTable,
  createTableMeta,
  createTableRequest,
  createTableRequestKey,
  createTableRows,
  createVisibleColumns,
  type CreateTableOptions,
  type RowsOptions,
} from "./table.js";
export {
  createColumnSort,
  createCursorPagination,
  createFilterDraftState,
  createIsFiltered,
  createPagination,
  createSelectAll,
  createSelection,
  type ColumnSortControls,
  type CursorPaginationControls,
  type FilterDraftControls,
  type FilteringTable,
  type PaginationControls,
  type PaginationTable,
  type SelectAllControls,
  type SelectAllOptions,
  type SelectionTable,
  type SortingTable,
  type WithDeprecatedCall,
} from "./controls.js";
export {
  Cell,
  defineCell,
  Footer,
  Header,
  withProps,
  type CellApi,
  type CellProps,
  type FooterApi,
  type FooterProps,
  type HeaderApi,
  type HeaderProps,
} from "./cell.js";
export { defineRenderers } from "./renderers.js";
