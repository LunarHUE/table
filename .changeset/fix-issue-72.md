---
"@lunarhue/table-core": patch
"@lunarhue/table-react": patch
"@lunarhue/table-solid": patch
---

The selection summary's `count` no longer drops too low in "all" mode after an excluded row is deleted or filtered out. It is exact when the browser has every matching row, and it is never below `visibleCount`.
