---
'druxt-schema': patch
---

fix(#1128): a build that doesn't get any entity displays from Drupal names access as the likely cause, and the permission to grant, **access druxt resources**.

Drupal's [SA-CORE-2026-020](https://www.drupal.org/sa-core-2026-020) security releases (12.0.1, 11.5.1, 11.4.15 and 10.6.24) stop JSON:API listing what it withheld. An updated site no longer sends the "Required permissions" error by default.

To see what Drupal withheld, set `jsonapi.debug: true` under `parameters` in the services file of a development site, then rebuild its cache.
