---
"@lunarhue/table-react": patch
"@lunarhue/table-solid": patch
---

The select-all `toggle` from `useSelectAll`, `createSelectAll` and `<Header>` now sees selection changes made earlier in the same event handler. Calling `table.selection.clear()` and then `toggle()` selects the rows again instead of leaving the selection empty.
