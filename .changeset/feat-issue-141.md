---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

Slot components can call `featureOf(props.header.table, sorting)` to get a feature's typed API without a cast. It works with built-in and custom features, and throws `feature:missing` when the table lacks the feature.
