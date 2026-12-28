---
"@lunarhue/table-core": patch
---

A select-all checkbox with `scope: "matching"` stays checked when every matching row is selected and no rows show, such as while a page loads or when `Header` gets no `rows`. Toggling it then clears the selection in React and Solid.
