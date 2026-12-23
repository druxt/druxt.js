---
'@druxt/core': minor
---

feat(#980): the module splits `druxt` once.

Secrets move to the private `runtimeConfig.druxt`, and the rest is public at `runtimeConfig.public.druxt`. Read settings with `useDruxtSettings()`, and on the server with `useDruxtServerSettings(event)`. Core reads Drupal's decoupled settings into them when the `decoupled_settings` module publishes any: the site's name, slogan, logo, favicon, theme and regions. It reads them at server start and on a cache clear, and never on a request. The Drupal module is optional, and `druxt.decoupledSettings: false` turns the read off.
