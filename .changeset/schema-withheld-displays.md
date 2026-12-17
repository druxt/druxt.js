---
'druxt-schema': patch
---

fix(#1128): a build that gets an empty list of entity displays from Drupal now names access as a likely cause. It used to ask "Have you created any content types yet?", which was misleading when the build's credentials were the problem.

Drupal's [SA-CORE-2026-020](https://www.drupal.org/sa-core-2026-020) releases (12.0.1, 11.5.1, 11.4.15 and 10.6.24) no longer list what JSON:API withheld, so an updated site doesn't send the "Required permissions" error by default. The message now points to the **access druxt resources** permission and the Druxt settings page. To see what Drupal withheld, set `jsonapi.debug: true` under `parameters` in the services file of a development site, then rebuild its cache.
