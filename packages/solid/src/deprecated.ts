// Core's curried selectors take a feature's whole state, but the keyed
// primitives here pass a selector only the row's or column's part. Redeclaring
// them lets this package deprecate them while core keeps them.

import { columnVisible as coreColumnVisible, isSelected as coreIsSelected, sortDir as coreSortDir } from "@lunarhue/table-core";

/**
 * A selector of how one column is sorted, over the whole sorting state.
 *
 * @deprecated It can't be the selector of `createColumnState`, which passes
 * only the column's direction. Use `createColumnState(table, id, sorting)`, or
 * `createColumnSort(table, id)` for a sortable header. To read a whole state,
 * use `getSortDir(state, id)`.
 */
export const sortDir: typeof coreSortDir = coreSortDir;

/**
 * A selector of whether one column is shown, over the whole state of
 * `visibility` or `columnLayout`.
 *
 * @deprecated It can't be the selector of `createColumnState`, which passes
 * only the column's part. Use `createColumnState(table, id, visibility)`. To
 * read a whole state, use `isColumnVisible(state, id)`.
 */
export const columnVisible: typeof coreColumnVisible = coreColumnVisible;

/**
 * A selector of whether one row is selected, over the whole selection state.
 *
 * @deprecated It can't be the selector of `createRowState`, which passes only
 * whether the row is selected. Use `createRowState(table, id, selection)`. To
 * read a whole state, use `isRowSelected(state, id)`.
 */
export const isSelected: typeof coreIsSelected = coreIsSelected;
