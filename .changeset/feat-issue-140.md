---
"@lunarhue/table-solid": minor
---

Solid gets column resize handles: `createColumnResize(table, { min, max, step })` from the new `@lunarhue/table-solid/a11y` entry. Spread `handleProps(column())` on the handle for pointer, keyboard and ARIA support, and `previewVars()` on the table's container after `columnSizeVars`. A drag changes only that CSS variable and calls `columnLayout.setSize` once, on release.
