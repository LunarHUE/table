---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

Deprecate `defineCell` and core's `attachParts`. Put feature parts on the column instead: `col.custom("select", { parts: [selectable()], cell: SelectCell, header: SelectHeader })`. One `selectable()` covers the cell and the header, and still applies when `withProps` wraps them. Existing `defineCell` calls keep working. `FooterApi` no longer takes a part API as its third type argument, since footers never received one at runtime. Its type arguments are now the value, the row and the table's `meta`.
