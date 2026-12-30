---
"@lunarhue/table-solid": minor
---

`createColumnSort(table, columnId)` gives a sortable header its direction, sort priority, `aria-sort` value and click handler. Only the first sorted column gets `aria-sort`, as ARIA recommends, and a Shift-click adds the column to the sort.
