---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

`bind` now takes `SortingState`, `VisibilityState` and `ColumnLayoutState` without a cast, and the table drops ids of columns it doesn't have. A misspelled column id in bound state is no longer a type error, but one in `initialState` still is. `initialState.columnLayout` may leave fields out, as `resolveTableState` allows, and the new `TableBindings` type names what `bind` takes.
