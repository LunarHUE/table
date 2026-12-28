---
"@lunarhue/table-solid": patch
---

`createTable` now follows in-place changes to a Solid store passed as `omitColumns` or `meta`. Pushing a column id onto the store's array hides that column, and setting a `meta` key updates `createTableMeta`.
