---
"@lunarhue/table-core": patch
---

Table writes now drop duplicate, unknown and unsortable column ids before they reach a state adapter's `serialize` or a bound state owner. URLs and saved state no longer pick up entries the table ignores.
