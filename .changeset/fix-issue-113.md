---
"@lunarhue/table-core": patch
---

The table now keeps the page and the all-matching selection when a state owner passes a sort list that differs only by entries the table drops, such as a duplicate or unknown column id. Before, that went back to the first page and cleared the selection, though the sort was the same.
