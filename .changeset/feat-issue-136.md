---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

`createTable`, `useTable` and `createTableStore` now take `initialState`, which starts one table from saved state such as a column layout, on the server and the client. The table reads it once. `bind` wins over it, it wins over the definition's `initialState`, and `reset()` still goes back to the definition's defaults.
