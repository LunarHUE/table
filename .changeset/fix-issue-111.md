---
"@lunarhue/table-solid": patch
---

`<Cell>` no longer throws and stops Solid from updating the page when a column without a `cell` component holds an invalid date, a circular object or an object with a bigint inside. Invalid dates and circular objects render empty, and nested bigints render as strings, such as `{"cents":"6"}`.
