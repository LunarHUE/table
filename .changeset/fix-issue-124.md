---
"@lunarhue/table-core": patch
"@lunarhue/table-react": patch
"@lunarhue/table-solid": patch
---

The docs for `part()`, `FeaturePart` and `defineCell` now say that only `selectable()` adds members to `cell` and `header`. To show a custom feature's state in a cell, use `useRowState` or `useCellState` in React, and `createRowState` or `createCellState` in Solid.
