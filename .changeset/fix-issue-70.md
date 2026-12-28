---
"@lunarhue/table-core": patch
---

`sorting({ comparators })` now sorts columns whose id matches a built-in object property, such as `constructor` or `toString`. Before, those rows kept their original order, and a column with the id `__proto__` threw an error.
