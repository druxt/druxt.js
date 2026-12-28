---
'@druxt/schema': patch
---

fix(#982): a display mode whose schema fails to load renders with the `default` mode's schema, as in 1.x.

A chunk that a deploy replaced is one such failure. When the `default` mode has no schema either, the error is still the one of the load that failed.
