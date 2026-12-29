---
"@lunarhue/table-core": patch
---

Turning a page with `pagination()` no longer counts every matching row again. The count is kept until the data, the filters or another stage before the page cut changes the rows.
