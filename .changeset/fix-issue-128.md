---
"@lunarhue/table-core": patch
---

A custom feature without `state`, `api` or `request` no longer adds an `undefined` key to the table's types when `exactOptionalPropertyTypes` is off. `table.getFeatureState()` with the name of a feature that has no state is now a type error, where before it compiled and threw.
