---
"@lunarhue/table-solid": patch
---

`<Cell>`, `<Header>` and `<Footer>` now follow a new `table` prop. Their `meta`, selection state and toggle commands used to stay on the first table, so a click could change the selection of a table no longer shown.
