---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

The view from `computeRows`, `useTableRows` and `createTableRows` now has `orderedRows`, every filtered and sorted row before `pagination()` cuts the page, for totals, exports and bulk actions. It includes detail rows, and is `undefined` with `remoteFiltering()` or `remotePagination()`, where the browser may have only some of the matching rows.
