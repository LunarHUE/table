---
"@lunarhue/table-core": patch
---

`createFilterDraft(table).isDirty()` is now `false` when the draft matches the table's filters, such as after the user reverts an edit. It compares with the filtering feature's `isEqual`, so an Apply button bound to it turns off when there is nothing to commit.
