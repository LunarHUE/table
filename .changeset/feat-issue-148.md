---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

`computePaginationMeta`, `createPagination` and `usePagination` now give `pageNumber`, the page to display. It counts from 1 and is 0 when nothing matches, so `Page {pager.pageNumber} of {pager.pageCount}` needs no special case for an empty table. `setPage` still takes the 0-based `pageIndex`.
