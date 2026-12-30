---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

A state adapter's `serialize` now gets `extra` as its third argument, the same value `parse` takes, so it can undo a conversion that depends on a currency or a unit. `useTableBinding` and `createTableBinding` pass it for you. If your adapter requires `extra` and you call `adapter.serialize` yourself, TypeScript now asks for it there too.
