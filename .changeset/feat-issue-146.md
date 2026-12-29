---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

A custom feature can give `rowStage` a list of stages, `defineFeature.forRow<Row>()` types `row.original` in them, and `defineGenericFeature` names a generic feature factory. `createRow` makes a row for data outside the table, such as a pinned total, to render with `<Cell>`. Code that reads `feature.def.rowStage` should call the new `rowStagesOf(feature)`, since it can now be a list.
