---
"@lunarhue/table-solid": patch
---

`createTableBinding` now updates rows and column state when you change a nested value in place in a Solid store passed as `extra`. Before, the table kept showing the old sort or filter until something else changed.
