---
"@lunarhue/table-react": patch
"@lunarhue/table-solid": patch
---

`useTable` and `createTable` now throw `bind:owner` when later options leave out `bind`, or set it to `undefined`, while a slice is controlled. The slice used to freeze on its last state with no error.
