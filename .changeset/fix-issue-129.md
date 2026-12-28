---
"@lunarhue/table-core": patch
---

`resolveTableState` and a state adapter's `resolve` now ignore a `__proto__` key inside a feature's state, such as one from `JSON.parse`. Before, its values could act as filters that didn't show up in the state's own keys or the request key.
