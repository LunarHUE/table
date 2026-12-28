---
"@lunarhue/table-core": patch
---

A `pageSize` of `NaN` or `Infinity` from `initialState`, a state owner or a URL now falls back to the first entry in `sizes`, not always to 10. A custom feature's `state.normalize` now gets the feature's options as a third argument.
