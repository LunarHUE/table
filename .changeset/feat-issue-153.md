---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

`defineTable<Row, Meta>()` and `defineColumns<Row, Meta>()` type the table's `meta`, so cells, headers and footers from `defineRenderers` read it without a cast. Making a table with a typed `meta` requires you to pass it, unless every member is optional.
