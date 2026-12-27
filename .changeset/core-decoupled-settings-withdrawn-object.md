---
'@druxt/core': patch
---

fix(#980): a config object taken out of `druxt.decoupledSettings.public` is gone from the pages as soon as the server starts, whether or not Drupal answers then.

With a `druxt` storage kept over a restart, each page had the object until the next answer from Drupal. The site's name, logo and other settings stay while Drupal is away.
