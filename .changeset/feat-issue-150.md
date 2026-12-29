---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

`selection<Row>({ canSelect: (row) => !row.locked })` keeps rows from being selected. Cells with `selectable()` get `cell.canSelect`, and select-all checkboxes and the selection summary skip blocked rows, on every page of a client table. A remote table can check only the rows it has loaded, so the server must enforce the rule on bulk actions.
