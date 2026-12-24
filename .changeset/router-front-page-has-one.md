---
'@druxt/router': minor
---

feat(#982): the front page has one URL, its home path.

It is its language's prefixed root, `/en` on a site serving English under `/en`, and `/` where the language has no prefix. `getRedirect()` sends the front page's alias there, Decoupled Router's `/en/node` among them, with a server redirect on a direct load and a prerendered redirect page on a static build. The canonical link names it.
