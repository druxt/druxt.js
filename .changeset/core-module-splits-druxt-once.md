---
'@druxt/core': minor
---

feat(#980): the module splits `druxt` once.

The secrets, `auth.clientSecret` and `cache.secret`, move to the private `runtimeConfig.druxt`, with `proxy.trustForwarded`. The build's credentials stay in the build. The rest is public at `runtimeConfig.public.druxt`, `druxt.headers` included. Read settings with `useDruxtSettings()`, and on the server with `useDruxtServerSettings(event)`.

Core reads Drupal's decoupled settings into them when the `decoupled_settings` module publishes any: the site's name, slogan, logo, favicon, theme and regions. It reads them at server start and on a cache clear, and never on a request. The server serves the logo and the favicon from the site's own origin, each under a `sandbox` policy. The Drupal module is optional, and `druxt.decoupledSettings: false` turns the read off.
