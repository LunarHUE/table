---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

`remoteSorting()` now leaves columns in `omitColumns` out of the request and its key, and keeps them in the sort state so the sort comes back with the column. A custom feature's `request` also gets the table's columns, without the omitted ones, as its third argument, and code that calls `def.request` directly must pass them.
