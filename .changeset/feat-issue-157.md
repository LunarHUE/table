---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

`createTableRows` and `useTableRows` now type-check in components generic over `TDef extends AnyTableDef`, and the new `AnyColumnView` type takes columns from tables of any rows. `hasFeature(table, filtering)` gives untyped filters as `Record<string, unknown>`, and under `exactOptionalPropertyTypes`, `resolveTableState` and an adapter's `parse` accept `undefined` for anything but a required filter.
