---
"@lunarhue/table-core": patch
---

Hydrating a Solid table whose server and client state match no longer runs `createTableRequest` effects twice or replaces the header and body cells of default `<For>` loops. In core, each `getServer*` getter for the state, columns and request now returns the same object as its client getter while both read the same values.
