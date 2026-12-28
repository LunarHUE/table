---
"@lunarhue/table-core": patch
---

`pagination.reset()` no longer writes to a bound owner that already holds the starting page state. With `createTableBinding`, a reset that changes nothing no longer calls `onWrite`, so it adds no duplicate history entry.
