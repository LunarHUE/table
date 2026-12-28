---
"@lunarhue/table-core": patch
---

`sorting({ multi: false })` and `remoteSorting({ multi: false })` now keep only the first sortable column when `replace`, `initialState`, a binding or `resolveTableState` gives them more than one. A feature's `state.normalize` also receives the feature's options as its third argument.
