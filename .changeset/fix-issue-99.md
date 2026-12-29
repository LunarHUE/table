---
"@lunarhue/table-core": patch
---

The docs for `sizes` in `pagination()` and `remotePagination()` no longer promise URL validation. The list fills page-size pickers and its first entry is the starting size, so a URL adapter should check `sizes.includes(...)` itself.
