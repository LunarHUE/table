---
"@lunarhue/table-core": patch
---

`getKeyedState` now returns the current state of a subscribed row, column or cell inside `batch()` and inside `subscribeFeature` listeners. Before, it could return the value from before the write.
