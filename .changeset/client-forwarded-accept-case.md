---
'@druxt/client': patch
---

fix(#979): the server cache compares an `Accept` header sent with `forwardHeaders()` as it was given.

A media type's parameter, such as a profile's URL, can depend on its case. Values that differ only in case now get an answer each. `Accept-Language` is still compared in lower case.
