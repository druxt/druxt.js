---
'@druxt/core': minor
---

feat(#980): a request with credentials, the site's own token cookie among them, skips it.

A store read with `bypassCache` skips it too and fetches afresh. Its answer replaces the stored entry when it may be kept. A 404 or any other answer removes it. An older request resolving later never replaces the fresher one.
