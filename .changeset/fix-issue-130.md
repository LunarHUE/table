---
"@lunarhue/table-solid": patch
---

When one signal write changes both the row data and the options passed to `createTable`, the new `omitColumns`, `meta` and controlled `bind` state now arrive together with the new rows. Cells no longer render new rows with columns you just omitted, which could throw in a formatter and stop Solid from updating the page.
