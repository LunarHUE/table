---
"@lunarhue/table-core": minor
"@lunarhue/table-react": minor
"@lunarhue/table-solid": minor
---

Add `getSubscriptionCounts(table)`, which returns the live `{ feature, keyed, column, total }` subscription counts, so a test can check that an unmounted table leaves no listeners behind. It is for tests and debugging only: a table made in production counts nothing, and the helper throws `store:uncounted` for it.
