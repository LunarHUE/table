---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

Header cells now have `columnIds` and `zone`, and `createHeaderGroups`, `useHeaderGroups` and `computeHeaderGroups` take `splitZones: true` to end a group's cell at the edge of a pinned zone. The new `pinStyle(columns, columnOrHeader)` returns the sticky offset of a pinned cell as a sum of the `columnSizeVars` variables, so pinned cells stay aligned while a column resizes.
