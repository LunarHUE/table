---
"@lunarhue/table-core": patch
---

A `createFilterDraft` draft on a controlled or bound table now keeps filter changes made earlier in the same event handler. Before, committing the draft put the old values back.
