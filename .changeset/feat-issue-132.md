---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

`columnLayout()` and `visibility()` now load saved state with missing or wrong-typed fields, treating those fields as empty with one development warning, and `table.columnLayout.replace(layout)` loads a whole layout in one write. The new `createStorageBinding(key, { fallback, parse })` keeps a feature's state in `localStorage`, follows changes from other tabs, and renders `fallback` on the server.
