---
"@lunarhue/table-core": patch
"@lunarhue/table-react": patch
"@lunarhue/table-solid": patch
---

Adding or removing a slice's external binding in `bind` after the table is made now throws `bind:owner`. The table used to ignore the change without an error, so a new store was never connected and a removed one kept receiving writes.
