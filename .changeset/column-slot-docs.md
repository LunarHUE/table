---
"@lunarhue/table-core": patch
---

Correct the `Column` and `ColumnOptions` docs, which said adapters type the `cell`, `header` and `footer` slots. The slots are `unknown`, so TypeScript doesn't check the components you assign to them.
