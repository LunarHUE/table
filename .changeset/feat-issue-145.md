---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

`defineStateAdapter<{ readonly filtering: UsersFilters }>()({ features, parse, serialize })` types your filters and custom feature state in a shared adapter. You name only those slices and the rest is inferred, so `state.filtering` needs no casts. The one-call form still works.
