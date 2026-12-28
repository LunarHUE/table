---
"@lunarhue/table-core": patch
---

`sorting.set(id, null)` now takes only that column out of the sort. Before, a call without `{ multi: true }` cleared every sorted column, even when `id` wasn't sorted.
