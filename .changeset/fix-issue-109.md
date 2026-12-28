---
"@lunarhue/table-core": patch
---

In cursor mode, going back to the first page with `setPage(0)` or a pager's `prev()` now sets the cursor to null in the same write. Before, the request kept the old cursor, so the server could return a later page's rows for page 1.
