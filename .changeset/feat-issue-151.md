---
"@lunarhue/table-core": minor
---

Add `table.selection.retain(validIds)`, which drops the ids of deleted rows from the selection, or from its exceptions when all matching rows are selected. Pass every id that still exists, not only the loaded page's, since the table can't tell a deleted row from one on another page.
