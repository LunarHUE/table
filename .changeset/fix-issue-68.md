---
"@lunarhue/table-core": patch
---

Setting a controlled filter and then the page or an all-matching selection in one handler now keeps all of them. The table used to go back to the first page and clear the selection when the new filter value came back through `bind`.
