---
"@lunarhue/table-core": patch
---

The docs for `createFilterDraft` and `FilterDraft.commit` now say that the first edit copies every filter and `commit()` replaces them all. A filter changed outside the draft after its first edit goes back to the draft's value on `commit()`.
