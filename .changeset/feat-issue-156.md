---
"@lunarhue/table-core": minor
"@lunarhue/table-solid": minor
---

`@lunarhue/table-solid` deprecates `sortDir`, `columnVisible` and `isSelected`. They take a feature's whole state, so they never worked as selectors for `createColumnState` or `createRowState`. Use `createColumnState(table, id, sorting)`, `createRowState(table, id, selection)` or `createColumnSort(table, id)` instead, and `getSortDir`, `isColumnVisible` or `isRowSelected` to read a whole state. The old names still work, and core's docs now say what they take.
