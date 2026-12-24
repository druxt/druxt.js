---
'@druxt/entity': minor
---

feat(#982): the text of each date and language, including "time ago" text, is computed before the render and sent in the payload.

The browser renders the server's text whatever its `Intl` data.
