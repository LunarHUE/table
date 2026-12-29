---
"@lunarhue/table-core": patch
"@lunarhue/table-react": patch
"@lunarhue/table-solid": patch
---

`useTableRows` and `createTableRows` now render rows from a binding's `getServerSnapshot` on the server and while hydrating, so a `get` that reads `localStorage` no longer crashes a server render and rows no longer end up in the wrong order after hydration. A store used without an adapter gets the same rows from the new `computeServerRows`.
