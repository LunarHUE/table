---
"@lunarhue/table-core": minor
---

Sorting now keeps the selection, "all matching" included, under every `resetOnRowsChange` policy, and still goes back to the first page. `sorting()` and `remoteSorting()` declare the new `"order"` rows effect, so a custom `onRowsEffect` that checks `effect === "matching"` must also check for `"order"` to keep reacting to a new sort.
