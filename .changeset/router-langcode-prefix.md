---
'druxt-router': patch
---

fix(#1098): pages no longer render empty with Decoupled Router 2.1.0 on a site that serves a language without a URL prefix, such as a site with one language.

Decoupled Router 2.1.0 reports a langcode for every translatable entity, and Druxt requested JSON:API under it, at `/en/jsonapi`. The router now reads the language prefix from Decoupled Router's answer, so a route served without a prefix is requested at `/jsonapi`, and its home path redirects to `/`. Sites that serve every language under its langcode see no change.
