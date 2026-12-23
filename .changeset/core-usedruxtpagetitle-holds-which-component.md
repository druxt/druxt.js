---
'@druxt/core': minor
---

feat(#980): `useDruxtPageTitle()` holds which component owns the page's title.

A page then renders one `h1`. The first to `claim()` it on a page renders the title, and a full-mode `DruxtEntity` claims it too. The claim is sent in the payload and starts again on a client navigation to another path.
