---
'@druxt/core': minor
---

feat(#980): the proxy reads `druxt.baseUrl` from the runtime config for each request.

A build pointed at another Drupal with `NUXT_PUBLIC_DRUXT_BASE_URL` then sends the browser's JSON:API, file, token and userinfo requests to the same Drupal as the server. They went to the build's Drupal before.

The proxy still serves the language prefixes the build read. Point a build only at a Drupal that serves its languages under the same prefixes, or rebuild.
