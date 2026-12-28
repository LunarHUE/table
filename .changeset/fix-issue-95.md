---
"@lunarhue/table-react": patch
"@lunarhue/table-solid": patch
---

With `selection({ mode: "single" })`, a page-scoped select-all checkbox over two or more rows now does nothing. It used to replace the selected row with the last row on the page and could not clear it.
