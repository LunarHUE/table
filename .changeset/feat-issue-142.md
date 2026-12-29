---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

`createRowState`, `createColumnState` and `createCellState`, their React `use*` counterparts, and `store.getKeyedState` now type the value from the feature factory you pass, so `createColumnState(table, id, sorting)` is an `Accessor<SortDir | undefined>` with no cast. Custom features are typed by what their `keyedRead` returns, and a feature name still gives `unknown`.
