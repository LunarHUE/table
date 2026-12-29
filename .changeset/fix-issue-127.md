---
"@lunarhue/table-core": patch
---

Creating a table with a custom feature whose API would be hidden by a table member of the same name, such as `batch`, `flush` or `meta`, now throws `feature:reserved` and names the feature. Before, the table was created and calls to the feature's API failed with a `TypeError`.
