---
"@lunarhue/table-core": patch
---

The `ExternalBinding` docs no longer suggest a Solid signal. A Solid 2 signal keeps its old value until Solid flushes, so use a `ControlledBinding` for one.
