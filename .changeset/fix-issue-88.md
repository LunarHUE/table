---
"@lunarhue/table-core": patch
---

`selection({ mode: "single" })` now keeps at most one row when `initialState`, `resolveTableState` or a binding supplies more. The last of several ids stays selected, and "all matching" becomes an empty selection.
