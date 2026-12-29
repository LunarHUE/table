---
"@lunarhue/table-core": patch
---

`filtering.unset()` on a table bound through `defineStateAdapter` now removes a filter that has a default, when the adapter's `parse` returns that filter as `undefined`. Leave the filter out of what `parse` returns to keep the default.
