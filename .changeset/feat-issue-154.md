---
"@lunarhue/table-solid": minor
---

`createSelectAll` and `createSelection` now return objects of getters, as `createPagination` does, so you write `checked={all.checked}`, `onChange={all.toggle}` and `summary.count`.

The call form, `all().checked` and `summary().count`, still works in this release but is deprecated, and a later minor release removes it. To migrate, drop the `()`. Don't destructure the values, since that reads them once.
