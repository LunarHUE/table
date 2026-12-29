# @lunarhue/table-solid

## 0.1.2

### Patch Changes

- [#183](https://github.com/LunarHUE/table/pull/183) [`d1f33d1`](https://github.com/LunarHUE/table/commit/d1f33d17a3efa07320454e848c0a4ecfbfb0be00) Thanks [@tristendillon](https://github.com/tristendillon)! - `<Cell>`, `<Header>` and `<Footer>` now follow a new `table` prop. Their `meta`, selection state and toggle commands used to stay on the first table, so a click could change the selection of a table no longer shown.

- [#178](https://github.com/LunarHUE/table/pull/178) [`22b1e1f`](https://github.com/LunarHUE/table/commit/22b1e1f7301883ac00073b55f5e792f04796b169) Thanks [@tristendillon](https://github.com/tristendillon)! - When one signal write changes both the row data and the options passed to `createTable`, the new `omitColumns`, `meta` and controlled `bind` state now arrive together with the new rows. Cells no longer render new rows with columns you just omitted, which could throw in a formatter and stop Solid from updating the page.

- [#175](https://github.com/LunarHUE/table/pull/175) [`2723d69`](https://github.com/LunarHUE/table/commit/2723d69753363728782a9e9b77d9850d5c31016c) Thanks [@tristendillon](https://github.com/tristendillon)! - `useSelection` and `createSelection` now return `count: undefined` when every matching row is selected on a `remotePagination()` table and you haven't passed `totalCount`. They used to count only the loaded page. The rows view has a new `isTotalKnown` field that is `false` in that case.

- [#182](https://github.com/LunarHUE/table/pull/182) [`4d57dca`](https://github.com/LunarHUE/table/commit/4d57dca2df108472db5aad6ea2a40b1845a7ebaf) Thanks [@tristendillon](https://github.com/tristendillon)! - The selection summary's `count` no longer drops too low in "all" mode after an excluded row is deleted or filtered out. It is exact when the browser has every matching row, and it is never below `visibleCount`.

- [#169](https://github.com/LunarHUE/table/pull/169) [`afad2cb`](https://github.com/LunarHUE/table/commit/afad2cb9f3c24282a157d3c9facfd1d82e222e1d) Thanks [@tristendillon](https://github.com/tristendillon)! - A select-all checkbox with `"matching"` scope can now turn off, instead of staying indeterminate, when every matching row is deselected one by one. Pass the new `totalCount` to `computeSelectAllState`, `useSelectAll`, `createSelectAll` or `<Header>` to get this.

- [#173](https://github.com/LunarHUE/table/pull/173) [`2a9e891`](https://github.com/LunarHUE/table/commit/2a9e8915dc9fef08f455b5dab1812c61af74ce68) Thanks [@tristendillon](https://github.com/tristendillon)! - The select-all `toggle` from `useSelectAll`, `createSelectAll` and `<Header>` now sees selection changes made earlier in the same event handler. Calling `table.selection.clear()` and then `toggle()` selects the rows again instead of leaving the selection empty.

- [#184](https://github.com/LunarHUE/table/pull/184) [`93b6a25`](https://github.com/LunarHUE/table/commit/93b6a25cdf58375a9283c7cbb6f6990eab8075e5) Thanks [@tristendillon](https://github.com/tristendillon)! - With `selection({ mode: "single" })`, a page-scoped select-all checkbox over two or more rows now does nothing. It used to replace the selected row with the last row on the page and could not clear it.
- Updated dependencies [[`3dd07a7`](https://github.com/LunarHUE/table/commit/3dd07a7b2efaf6bda2d325125fbbc49dae4610d5), [`626db2b`](https://github.com/LunarHUE/table/commit/626db2b9f19a6588a1c81f076433d2d675b77bdb), [`63ea476`](https://github.com/LunarHUE/table/commit/63ea47645f0bddacaf59ee262ca9274e09ed7498), [`6a5e657`](https://github.com/LunarHUE/table/commit/6a5e6572710d6a108912d06a5666edeb66232815), [`a437833`](https://github.com/LunarHUE/table/commit/a4378339aa0c6110011b8400f1614119e1983eef), [`c3e1712`](https://github.com/LunarHUE/table/commit/c3e171279eaf34a7a0da5fb98c7a9dd591aa7e1d), [`2723d69`](https://github.com/LunarHUE/table/commit/2723d69753363728782a9e9b77d9850d5c31016c), [`0dd3804`](https://github.com/LunarHUE/table/commit/0dd3804c38c38fa7fb8b5b8a79564ef537bb6435), [`1e7d52c`](https://github.com/LunarHUE/table/commit/1e7d52cdba4551df49d560bacf3ce1a62c268cf8), [`4d57dca`](https://github.com/LunarHUE/table/commit/4d57dca2df108472db5aad6ea2a40b1845a7ebaf), [`be2c7e3`](https://github.com/LunarHUE/table/commit/be2c7e386736823631d894a3ea977a0b4c52ee7b), [`afad2cb`](https://github.com/LunarHUE/table/commit/afad2cb9f3c24282a157d3c9facfd1d82e222e1d), [`8114143`](https://github.com/LunarHUE/table/commit/81141431d52898b6f80965f9a35a48e9bf11f656), [`6fda2e0`](https://github.com/LunarHUE/table/commit/6fda2e0bec159ffc69d90117ee63e4e8e4a19d2c), [`4e50006`](https://github.com/LunarHUE/table/commit/4e500065daa53d4af6f32229ab263caf257b322f), [`0683d54`](https://github.com/LunarHUE/table/commit/0683d5481b5a4a70e8b71053415c6f9eb68f1185)]:
  - @lunarhue/table-core@0.1.2

## 0.1.1

### Patch Changes

- [#101](https://github.com/LunarHUE/table/pull/101) [`6389656`](https://github.com/LunarHUE/table/commit/638965607b8f6d1d4d43c5dc647e2bab12acf3ea) Thanks [@tristendillon](https://github.com/tristendillon)! - Document that `createTableBinding` clears pending writes after a microtask, and how to keep a filter and a later sort together when a router navigates asynchronously.

- [#101](https://github.com/LunarHUE/table/pull/101) [`6389656`](https://github.com/LunarHUE/table/commit/638965607b8f6d1d4d43c5dc647e2bab12acf3ea) Thanks [@tristendillon](https://github.com/tristendillon)! - Add `defineRenderers(columns)` to React and Solid. Assign typed cell, header and footer components by column ID and reuse the same columns across views.
- Updated dependencies [[`6389656`](https://github.com/LunarHUE/table/commit/638965607b8f6d1d4d43c5dc647e2bab12acf3ea), [`6389656`](https://github.com/LunarHUE/table/commit/638965607b8f6d1d4d43c5dc647e2bab12acf3ea)]:
  - @lunarhue/table-core@0.1.1
