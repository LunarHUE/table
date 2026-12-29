# @lunarhue/table-core

## 0.1.3

### Patch Changes

- [#200](https://github.com/LunarHUE/table/pull/200) [`dcbd083`](https://github.com/LunarHUE/table/commit/dcbd083bc5c7b9a0c9cf6e1e64bcbac94a6f0d90) Thanks [@tristendillon](https://github.com/tristendillon)! - Table writes now drop duplicate, unknown and unsortable column ids before they reach a state adapter's `serialize` or a bound state owner. URLs and saved state no longer pick up entries the table ignores.

- [#197](https://github.com/LunarHUE/table/pull/197) [`1c7b89e`](https://github.com/LunarHUE/table/commit/1c7b89e8935445be1e9e0562ca2cfad0a4110a8e) Thanks [@tristendillon](https://github.com/tristendillon)! - `defineTable` now throws `feature:missing` when a cell, header or footer component has a part from `defineCell`, such as `selectable()`, and the table lacks its feature. Before, the component rendered without the part's members, and clicks could do nothing.

- [#206](https://github.com/LunarHUE/table/pull/206) [`242d18b`](https://github.com/LunarHUE/table/commit/242d18bfba492b616a1035baae4b9822a382870b) Thanks [@tristendillon](https://github.com/tristendillon)! - A `createFilterDraft` draft on a controlled or bound table now keeps filter changes made earlier in the same event handler. Before, committing the draft put the old values back.

- [#190](https://github.com/LunarHUE/table/pull/190) [`fb81bf1`](https://github.com/LunarHUE/table/commit/fb81bf18665e799e03fbf3906cce916745d7e841) Thanks [@tristendillon](https://github.com/tristendillon)! - The table now keeps the page and the all-matching selection when a state owner passes a sort list that differs only by entries the table drops, such as a duplicate or unknown column id. Before, that went back to the first page and cleared the selection, though the sort was the same.

- [#218](https://github.com/LunarHUE/table/pull/218) [`a566f2f`](https://github.com/LunarHUE/table/commit/a566f2fad8cd58ef2e0f412620224228e68781a7) Thanks [@tristendillon](https://github.com/tristendillon)! - The `ExternalBinding` docs no longer suggest a Solid signal. A Solid 2 signal keeps its old value until Solid flushes, so use a `ControlledBinding` for one.

- [#204](https://github.com/LunarHUE/table/pull/204) [`a5bf44e`](https://github.com/LunarHUE/table/commit/a5bf44e53726c8a45f8fa9a6d4c29924438b4a48) Thanks [@tristendillon](https://github.com/tristendillon)! - Adding or removing a slice's external binding in `bind` after the table is made now throws `bind:owner`. The table used to ignore the change without an error, so a new store was never connected and a removed one kept receiving writes.

- [#216](https://github.com/LunarHUE/table/pull/216) [`b8f1f9b`](https://github.com/LunarHUE/table/commit/b8f1f9b50db111573380f0d522cb19fa7a4d770a) Thanks [@tristendillon](https://github.com/tristendillon)! - The docs for `part()`, `FeaturePart` and `defineCell` now say that only `selectable()` adds members to `cell` and `header`. To show a custom feature's state in a cell, use `useRowState` or `useCellState` in React, and `createRowState` or `createCellState` in Solid.

- [#202](https://github.com/LunarHUE/table/pull/202) [`484b3b1`](https://github.com/LunarHUE/table/commit/484b3b198ef34bf6535dfa0c0ca674575967c182) Thanks [@tristendillon](https://github.com/tristendillon)! - `resolveTableState` and `adapter.resolve` now merge objects without a prototype, such as the output of `querystring.parse`, with a feature's defaults. Before, they dropped the default filters and page size, and threw a `TypeError` on a partial `columnLayout`.

- [#192](https://github.com/LunarHUE/table/pull/192) [`498bb21`](https://github.com/LunarHUE/table/commit/498bb216fc0c95d30e5c202a1f0822d44df89d60) Thanks [@tristendillon](https://github.com/tristendillon)! - Creating a table with a custom feature whose API would be hidden by a table member of the same name, such as `batch`, `flush` or `meta`, now throws `feature:reserved` and names the feature. Before, the table was created and calls to the feature's API failed with a `TypeError`.

- [#195](https://github.com/LunarHUE/table/pull/195) [`85096c9`](https://github.com/LunarHUE/table/commit/85096c9a01e87ca96eddbb7c63cf1370bfd26334) Thanks [@tristendillon](https://github.com/tristendillon)! - A custom feature without `state`, `api` or `request` no longer adds an `undefined` key to the table's types when `exactOptionalPropertyTypes` is off. `table.getFeatureState()` with the name of a feature that has no state is now a type error, where before it compiled and threw.

- [#189](https://github.com/LunarHUE/table/pull/189) [`eb763e8`](https://github.com/LunarHUE/table/commit/eb763e87ec064818cd706bb63810f72653161545) Thanks [@tristendillon](https://github.com/tristendillon)! - `resolveTableState` and a state adapter's `resolve` now ignore a `__proto__` key inside a feature's state, such as one from `JSON.parse`. Before, its values could act as filters that didn't show up in the state's own keys or the request key.

- [#203](https://github.com/LunarHUE/table/pull/203) [`390ed8c`](https://github.com/LunarHUE/table/commit/390ed8c2a05bdaf46d05c45a6ec94ab1c1465507) Thanks [@tristendillon](https://github.com/tristendillon)! - Changing only a `Date` in a filter now updates `getRequest()` and `getRequestKey()`, resets the page when the filter's owner makes the change, and reaches tables bound with `createTableBinding` or `useTableBinding`. Request keys now hold the date's ISO string where they used to hold `{}`.

- [#205](https://github.com/LunarHUE/table/pull/205) [`4cd1425`](https://github.com/LunarHUE/table/commit/4cd14255605c254f2ec38f672c92da4615f97b08) Thanks [@tristendillon](https://github.com/tristendillon)! - Setting a controlled filter and then the page or an all-matching selection in one handler now keeps all of them. The table used to go back to the first page and clear the selection when the new filter value came back through `bind`.

- [#201](https://github.com/LunarHUE/table/pull/201) [`c998798`](https://github.com/LunarHUE/table/commit/c9987981c47d01cad9b7ed80026a92dece6165f9) Thanks [@tristendillon](https://github.com/tristendillon)! - A row, column or cell that starts listening to keyed state inside `table.batch()` now updates when the batch puts that state back to where it started. Before, a row selected and deselected in one batch could keep showing as selected in React and Solid until the next selection change.

- [#194](https://github.com/LunarHUE/table/pull/194) [`1a4ae12`](https://github.com/LunarHUE/table/commit/1a4ae126ef833e3789c770ad87d5656cdc92cf17) Thanks [@tristendillon](https://github.com/tristendillon)! - `createFilterDraft(table).isDirty()` is now `false` when the draft matches the table's filters, such as after the user reverts an edit. It compares with the filtering feature's `isEqual`, so an Apply button bound to it turns off when there is nothing to commit.

- [#207](https://github.com/LunarHUE/table/pull/207) [`1f28a2d`](https://github.com/LunarHUE/table/commit/1f28a2df915766a3fa0efc20b61712e1aa454a4e) Thanks [@tristendillon](https://github.com/tristendillon)! - `useTableRows` and `createTableRows` now render rows from a binding's `getServerSnapshot` on the server and while hydrating, so a `get` that reads `localStorage` no longer crashes a server render and rows no longer end up in the wrong order after hydration. A store used without an adapter gets the same rows from the new `computeServerRows`.

- [#220](https://github.com/LunarHUE/table/pull/220) [`b14d639`](https://github.com/LunarHUE/table/commit/b14d639e6a35a80d7bb46a8a12d7c11d9aca2abc) Thanks [@tristendillon](https://github.com/tristendillon)! - Hydrating a Solid table whose server and client state match no longer runs `createTableRequest` effects twice or replaces the header and body cells of default `<For>` loops. In core, each `getServer*` getter for the state, columns and request now returns the same object as its client getter while both read the same values.

- [#212](https://github.com/LunarHUE/table/pull/212) [`23d6518`](https://github.com/LunarHUE/table/commit/23d65183fbb1fca86a775597363ebfba9920d02c) Thanks [@tristendillon](https://github.com/tristendillon)! - The docs for the `isEqual` option of `filtering` and `remoteFiltering` now say that only arrays and plain objects compare by value. A new `Date`, `Map`, `Set` or class instance counts as a change even when it holds the same value, unless you pass your own `isEqual`.

- [#213](https://github.com/LunarHUE/table/pull/213) [`77ea536`](https://github.com/LunarHUE/table/commit/77ea536e2bfa9b343e6713f9bedbb56c166bc48d) Thanks [@tristendillon](https://github.com/tristendillon)! - The docs for `defineCell` in Solid and `attachParts` in core now say that a second call on the same component replaces its parts in every column that uses it. They also show how to give columns different parts.

- [#211](https://github.com/LunarHUE/table/pull/211) [`a44ff6c`](https://github.com/LunarHUE/table/commit/a44ff6cb89e33113e83e767744cb71e134bdd0a7) Thanks [@tristendillon](https://github.com/tristendillon)! - The docs for `withProps` and `defineCell` now say that `withProps` returns a component without the original's attached parts. Call `defineCell` last, or put `parts` on the column.

- [#198](https://github.com/LunarHUE/table/pull/198) [`52356c3`](https://github.com/LunarHUE/table/commit/52356c3e5a46e4e536c447e9f9bd8221cb4ef9e5) Thanks [@tristendillon](https://github.com/tristendillon)! - `filtering.unset()` on a table bound through `defineStateAdapter` now removes a filter that has a default, when the adapter's `parse` returns that filter as `undefined`. Leave the filter out of what `parse` returns to keep the default.

- [#191](https://github.com/LunarHUE/table/pull/191) [`699c2d6`](https://github.com/LunarHUE/table/commit/699c2d604b38580d6eebef134ce4487328720b62) Thanks [@tristendillon](https://github.com/tristendillon)! - `getKeyedState` now returns the current state of a subscribed row, column or cell inside `batch()` and inside `subscribeFeature` listeners. Before, it could return the value from before the write.

- [#214](https://github.com/LunarHUE/table/pull/214) [`50acc9c`](https://github.com/LunarHUE/table/commit/50acc9c2d0aa095f436c6635bcccd587a0e47703) Thanks [@tristendillon](https://github.com/tristendillon)! - The docs for the `isEqual` option of `filtering` and `remoteFiltering` now say that only the table's own filter writes use it. When a bound owner changes the filters itself, the table compares them by their JSON content.

- [#199](https://github.com/LunarHUE/table/pull/199) [`cc66dc4`](https://github.com/LunarHUE/table/commit/cc66dc47b807f8975035a5ee1b3758ea1a05bc80) Thanks [@tristendillon](https://github.com/tristendillon)! - `RowLike` now declares optional `canExpand` and `isExpanded` flags, so a typed row stage helper can read and set them without a type error.

- [#217](https://github.com/LunarHUE/table/pull/217) [`5230d1c`](https://github.com/LunarHUE/table/commit/5230d1cc5bfd360409d8e94200ebb7d2129a3268) Thanks [@tristendillon](https://github.com/tristendillon)! - The docs for `createFilterDraft` and `FilterDraft.commit` now say that the first edit copies every filter and `commit()` replaces them all. A filter changed outside the draft after its first edit goes back to the draft's value on `commit()`.

- [#215](https://github.com/LunarHUE/table/pull/215) [`bca3b43`](https://github.com/LunarHUE/table/commit/bca3b43ef9504afb6f743a09882275f71f344b94) Thanks [@tristendillon](https://github.com/tristendillon)! - The docs for `sizes` in `pagination()` and `remotePagination()` no longer promise URL validation. The list fills page-size pickers and its first entry is the starting size, so a URL adapter should check `sizes.includes(...)` itself.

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
