---
"@lunarhue/table-core": patch
---

`defineTable` now throws `feature:missing` when a cell, header or footer component has a part from `defineCell`, such as `selectable()`, and the table lacks its feature. Before, the component rendered without the part's members, and clicks could do nothing.
