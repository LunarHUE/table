---
"@lunarhue/table-core": minor
"@lunarhue/table-solid": minor
---

`createFilterDraftState(table)` gives a Solid filter dialog `value()` and `dirty()` accessors that follow both the draft's edits and the table's filters. `createFilterDraft` and `createFilterDraftState` also take `{ commit: "edited" }`, which writes only the filters the draft changed and keeps those changed elsewhere. The default, `commit: "all"`, still replaces every filter.
