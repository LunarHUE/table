---
"@lunarhue/table-core": patch
"@lunarhue/table-react": patch
"@lunarhue/table-solid": patch
---

The docs for `withProps` and `defineCell` now say that `withProps` returns a component without the original's attached parts. Call `defineCell` last, or put `parts` on the column.
