---
'@druxt/router': minor
---

feat(#982): a Drupal redirect is sent with the status Drupal gave it (302 when it gives none).

The router's own redirects to the home and clean paths are 301. `getRedirect()` and the store's `get()` return `{ to, status }`. A redirect to another host is followed as an external navigation. A prerender writes a redirect's target page when it is on this site. Route errors keep the backend's address out of a production response. A site page that would replace the wildcard route warns at build.
