---
"@lunarhue/table-core": patch
---

A row, column or cell that starts listening to keyed state inside `table.batch()` now updates when the batch puts that state back to where it started. Before, a row selected and deselected in one batch could keep showing as selected in React and Solid until the next selection change.
