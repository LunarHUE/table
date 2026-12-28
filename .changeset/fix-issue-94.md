---
"@lunarhue/table-core": patch
---

The docs for the `isEqual` option of `filtering` and `remoteFiltering` now say that only the table's own filter writes use it. When a bound owner changes the filters itself, the table compares them by their JSON content.
