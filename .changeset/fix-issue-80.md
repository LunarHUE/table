---
"@lunarhue/table-core": patch
---

`columnLayout.moveColumn` no longer counts columns hidden by `visibility()` or by a custom feature, so a moved column shows at the index you pass. Custom features can call `visibleColumns(state)` on their `api` context to get the columns the table shows for a given state of theirs.
