---
"@lunarhue/table-core": patch
---

In cursor mode, setting the page size to its current value on the first page no longer changes the state or the request key. Going back to the first page with `setCursor(null)` now gives the same request key as the initial page, because the request leaves out a null `cursor`.
