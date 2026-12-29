---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

Every built-in feature now loads `null` or malformed state, from a URL or storage, without throwing. A malformed field counts as empty, `filtering` that isn't an object goes back to the table's starting filters, and one development warning names the feature and the fields. A custom feature's `normalize` gets the table's `initialState` for the feature as a fourth argument.
