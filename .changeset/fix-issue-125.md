---
"@lunarhue/table-solid": patch
---

Solid no longer logs a false `[STRICT_READ_UNTRACKED]` warning in development when a primitive such as `createFeatureState` first subscribes to a table whose external binding reads a signal in `get`.
