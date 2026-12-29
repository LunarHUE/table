---
"@lunarhue/table-core": minor
"@lunarhue/table-solid": minor
"@lunarhue/table-react": minor
---

Cursor-paginated tables get a pager: `createCursorPagination(table, () => ({ prev, next }))` in Solid and `useCursorPagination(table, { prev, next })` in React. It works out `canPrev` and `canNext` from the cursors, remembers visited pages for APIs that only give a next cursor, and `table.pagination.setPosition({ pageIndex, cursor })` now sets a page and its cursor in one write.
