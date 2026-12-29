---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

`col.key` and `col.accessor` now take `compare: (a, b) => number`, typed by the column's value without null and undefined. `sorting()` uses it before the column's entry in `sorting({ comparators })`, and still places missing values by its `nulls` option.
