---
"@lunarhue/table-core": patch
---

Calling `sorting.clear()` with no sort, or `sorting.set()` with the sort a column already has, now keeps the current page and an "all matching" selection. Any write that leaves its feature's state unchanged does the same.
