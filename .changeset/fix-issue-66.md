---
"@lunarhue/table-core": patch
---

Changing only a `Date` in a filter now updates `getRequest()` and `getRequestKey()`, resets the page when the filter's owner makes the change, and reaches tables bound with `createTableBinding` or `useTableBinding`. Request keys now hold the date's ISO string where they used to hold `{}`.
