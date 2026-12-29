---
"@lunarhue/table-core": patch
---

`RowLike` now declares optional `canExpand` and `isExpanded` flags, so a typed row stage helper can read and set them without a type error.
