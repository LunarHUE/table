---
"@lunarhue/table-solid": patch
---

The README and the bundled skill now key both header loops by `id`: `headerGroups()` and each group's `headers`. Without the keys, every column resize step rebuilt the header row, so the resize handle lost focus and a drag stopped early. If you copied the old README example, add `keyed={(group) => group.id}` and `keyed={(header) => header.id}`.
