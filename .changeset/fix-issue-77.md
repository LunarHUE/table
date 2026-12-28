---
"@lunarhue/table-core": patch
"@lunarhue/table-react": patch
"@lunarhue/table-solid": patch
---

A select-all checkbox with `"matching"` scope can now turn off, instead of staying indeterminate, when every matching row is deselected one by one. Pass the new `totalCount` to `computeSelectAllState`, `useSelectAll`, `createSelectAll` or `<Header>` to get this.
