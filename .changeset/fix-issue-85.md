---
"@lunarhue/table-core": patch
---

The docs for the `isEqual` option of `filtering` and `remoteFiltering` now say that only arrays and plain objects compare by value. A new `Date`, `Map`, `Set` or class instance counts as a change even when it holds the same value, unless you pass your own `isEqual`.
