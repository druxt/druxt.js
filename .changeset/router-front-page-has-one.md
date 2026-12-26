---
'@druxt/router': minor
---

feat(#982): the front page's URL is its home path, and `/` also serves it with no redirect.

It is its language's prefixed root, `/en` on a site serving English under `/en`, and `/` where the language has no prefix. `getRedirect()` sends the front page's alias there, Decoupled Router's `/en/node` among them, with a server redirect on a direct load and a prerendered redirect page on a static build. The canonical link names it. A language Drupal gained since the build has its home path under its langcode, as on druxt-router 0.33.0.
