# @lunarhue/table-core

## 0.1.2

### Patch Changes

- [#185](https://github.com/LunarHUE/table/pull/185) [`3dd07a7`](https://github.com/LunarHUE/table/commit/3dd07a7b2efaf6bda2d325125fbbc49dae4610d5) Thanks [@tristendillon](https://github.com/tristendillon)! - A `pageSize` of `NaN` or `Infinity` from `initialState`, a state owner or a URL now falls back to the first entry in `sizes`, not always to 10. A custom feature's `state.normalize` now gets the feature's options as a third argument.

- [#187](https://github.com/LunarHUE/table/pull/187) [`626db2b`](https://github.com/LunarHUE/table/commit/626db2b9f19a6588a1c81f076433d2d675b77bdb) Thanks [@tristendillon](https://github.com/tristendillon)! - `sorting({ multi: false })` and `remoteSorting({ multi: false })` now keep only the first sortable column when `replace`, `initialState`, a binding or `resolveTableState` gives them more than one. A feature's `state.normalize` also receives the feature's options as its third argument.

- [#179](https://github.com/LunarHUE/table/pull/179) [`63ea476`](https://github.com/LunarHUE/table/commit/63ea47645f0bddacaf59ee262ca9274e09ed7498) Thanks [@tristendillon](https://github.com/tristendillon)! - In cursor mode, going back to the first page with `setPage(0)` or a pager's `prev()` now sets the cursor to null in the same write. Before, the request kept the old cursor, so the server could return a later page's rows for page 1.

- [#171](https://github.com/LunarHUE/table/pull/171) [`6a5e657`](https://github.com/LunarHUE/table/commit/6a5e6572710d6a108912d06a5666edeb66232815) Thanks [@tristendillon](https://github.com/tristendillon)! - `pagination.reset()` no longer writes to a bound owner that already holds the starting page state. With `createTableBinding`, a reset that changes nothing no longer calls `onWrite`, so it adds no duplicate history entry.

- [#186](https://github.com/LunarHUE/table/pull/186) [`a437833`](https://github.com/LunarHUE/table/commit/a4378339aa0c6110011b8400f1614119e1983eef) Thanks [@tristendillon](https://github.com/tristendillon)! - Every `HeaderCell.id` is now unique, whatever your column and group ids are, so headers keyed by `id` keep their DOM state on the right column after a reorder. Group cells and placeholders have new ids; read `group` or `columnId` if you matched on the old text.

- [#180](https://github.com/LunarHUE/table/pull/180) [`c3e1712`](https://github.com/LunarHUE/table/commit/c3e171279eaf34a7a0da5fb98c7a9dd591aa7e1d) Thanks [@tristendillon](https://github.com/tristendillon)! - A select-all checkbox with `scope: "matching"` stays checked when every matching row is selected and no rows show, such as while a page loads or when `Header` gets no `rows`. Toggling it then clears the selection in React and Solid.

- [#175](https://github.com/LunarHUE/table/pull/175) [`2723d69`](https://github.com/LunarHUE/table/commit/2723d69753363728782a9e9b77d9850d5c31016c) Thanks [@tristendillon](https://github.com/tristendillon)! - `useSelection` and `createSelection` now return `count: undefined` when every matching row is selected on a `remotePagination()` table and you haven't passed `totalCount`. They used to count only the loaded page. The rows view has a new `isTotalKnown` field that is `false` in that case.

- [#170](https://github.com/LunarHUE/table/pull/170) [`0dd3804`](https://github.com/LunarHUE/table/commit/0dd3804c38c38fa7fb8b5b8a79564ef537bb6435) Thanks [@tristendillon](https://github.com/tristendillon)! - Calling `sorting.clear()` with no sort, or `sorting.set()` with the sort a column already has, now keeps the current page and an "all matching" selection. Any write that leaves its feature's state unchanged does the same.

- [#168](https://github.com/LunarHUE/table/pull/168) [`1e7d52c`](https://github.com/LunarHUE/table/commit/1e7d52cdba4551df49d560bacf3ce1a62c268cf8) Thanks [@tristendillon](https://github.com/tristendillon)! - `sorting({ comparators })` now sorts columns whose id matches a built-in object property, such as `constructor` or `toString`. Before, those rows kept their original order, and a column with the id `__proto__` threw an error.

- [#182](https://github.com/LunarHUE/table/pull/182) [`4d57dca`](https://github.com/LunarHUE/table/commit/4d57dca2df108472db5aad6ea2a40b1845a7ebaf) Thanks [@tristendillon](https://github.com/tristendillon)! - The selection summary's `count` no longer drops too low in "all" mode after an excluded row is deleted or filtered out. It is exact when the browser has every matching row, and it is never below `visibleCount`.

- [#172](https://github.com/LunarHUE/table/pull/172) [`be2c7e3`](https://github.com/LunarHUE/table/commit/be2c7e386736823631d894a3ea977a0b4c52ee7b) Thanks [@tristendillon](https://github.com/tristendillon)! - `sorting.set(id, null)` now takes only that column out of the sort. Before, a call without `{ multi: true }` cleared every sorted column, even when `id` wasn't sorted.

- [#169](https://github.com/LunarHUE/table/pull/169) [`afad2cb`](https://github.com/LunarHUE/table/commit/afad2cb9f3c24282a157d3c9facfd1d82e222e1d) Thanks [@tristendillon](https://github.com/tristendillon)! - A select-all checkbox with `"matching"` scope can now turn off, instead of staying indeterminate, when every matching row is deselected one by one. Pass the new `totalCount` to `computeSelectAllState`, `useSelectAll`, `createSelectAll` or `<Header>` to get this.

- [#176](https://github.com/LunarHUE/table/pull/176) [`8114143`](https://github.com/LunarHUE/table/commit/81141431d52898b6f80965f9a35a48e9bf11f656) Thanks [@tristendillon](https://github.com/tristendillon)! - `columnLayout.moveColumn` now keeps the order and pins of columns in `omitColumns`, so they come back where they were once you stop omitting them.

- [#177](https://github.com/LunarHUE/table/pull/177) [`6fda2e0`](https://github.com/LunarHUE/table/commit/6fda2e0bec159ffc69d90117ee63e4e8e4a19d2c) Thanks [@tristendillon](https://github.com/tristendillon)! - `columnLayout.moveColumn` no longer counts columns hidden by `visibility()` or by a custom feature, so a moved column shows at the index you pass. Custom features can call `visibleColumns(state)` on their `api` context to get the columns the table shows for a given state of theirs.

- [#174](https://github.com/LunarHUE/table/pull/174) [`4e50006`](https://github.com/LunarHUE/table/commit/4e500065daa53d4af6f32229ab263caf257b322f) Thanks [@tristendillon](https://github.com/tristendillon)! - In cursor mode, setting the page size to its current value on the first page no longer changes the state or the request key. Going back to the first page with `setCursor(null)` now gives the same request key as the initial page, because the request leaves out a null `cursor`.

- [#181](https://github.com/LunarHUE/table/pull/181) [`0683d54`](https://github.com/LunarHUE/table/commit/0683d5481b5a4a70e8b71053415c6f9eb68f1185) Thanks [@tristendillon](https://github.com/tristendillon)! - `selection({ mode: "single" })` now keeps at most one row when `initialState`, `resolveTableState` or a binding supplies more. The last of several ids stays selected, and "all matching" becomes an empty selection.

## 0.1.1

### Patch Changes

- [#101](https://github.com/LunarHUE/table/pull/101) [`6389656`](https://github.com/LunarHUE/table/commit/638965607b8f6d1d4d43c5dc647e2bab12acf3ea) Thanks [@tristendillon](https://github.com/tristendillon)! - Correct the `Column` and `ColumnOptions` docs, which said adapters type the `cell`, `header` and `footer` slots. The slots are `unknown`, so TypeScript doesn't check the components you assign to them.

- [#101](https://github.com/LunarHUE/table/pull/101) [`6389656`](https://github.com/LunarHUE/table/commit/638965607b8f6d1d4d43c5dc647e2bab12acf3ea) Thanks [@tristendillon](https://github.com/tristendillon)! - Add `defineRenderers(columns)` to React and Solid. Assign typed cell, header and footer components by column ID and reuse the same columns across views.
