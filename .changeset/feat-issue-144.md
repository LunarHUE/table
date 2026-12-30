---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

`table.filtering.patch({ status: "error", minDurationMs: 250 })` sets several filters in one write and keeps the rest, and filter drafts have `patch` too. `filtering.set` and `draft.set` now take a generic key `K extends keyof Filters` with a `Filters[K]` value, without a cast.
