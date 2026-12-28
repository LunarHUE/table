---
"@lunarhue/table-core": patch
---

Every `HeaderCell.id` is now unique, whatever your column and group ids are, so headers keyed by `id` keep their DOM state on the right column after a reorder. Group cells and placeholders have new ids; read `group` or `columnId` if you matched on the old text.
