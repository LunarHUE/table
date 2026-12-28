---
"@lunarhue/table-core": patch
---

`resolveTableState` and `adapter.resolve` now merge objects without a prototype, such as the output of `querystring.parse`, with a feature's defaults. Before, they dropped the default filters and page size, and threw a `TypeError` on a partial `columnLayout`.
