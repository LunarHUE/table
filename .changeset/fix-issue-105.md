---
"@lunarhue/table-solid": patch
---

`createTableBinding` now passes an `extra` function that declares parameters to `adapter.parse` instead of calling it as an accessor. Wrap a function callable with no arguments as `extra: () => fn`; passing it bare is now a type error, since it is still called as an accessor.
