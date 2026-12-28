---
"@lunarhue/table-core": patch
"@lunarhue/table-react": patch
"@lunarhue/table-solid": patch
---

`useSelection` and `createSelection` now return `count: undefined` when every matching row is selected on a `remotePagination()` table and you haven't passed `totalCount`. They used to count only the loaded page. The rows view has a new `isTotalKnown` field that is `false` in that case.
