---
"@lunarhue/table-core": minor
---

Two mistakes now get their own error. `getKeyedState`, `subscribeKeyed` and the other keyed reads throw `feature:unkeyed`, not `feature:unknown`, for an installed feature with no per-row or per-column state. A factory passed without calling it, as in `features: [sorting]`, throws `feature:uncalled`, not `store:copies`.
