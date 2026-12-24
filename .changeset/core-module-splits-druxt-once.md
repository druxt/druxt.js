---
'@druxt/core': minor
---

feat(#980): the module splits `druxt` once.

The secrets, `auth.clientSecret` and `cache.secret`, move to the private `runtimeConfig.druxt`, with `proxy.trustForwarded`. The build's credentials stay in the build. The rest is public at `runtimeConfig.public.druxt`, `druxt.headers` included. Read settings with `useDruxtSettings()`, or `useDruxtServerSettings(event)` on the server.

At server start and on a cache clear, core reads the site's name, slogan, logo, favicon, theme and regions from Drupal's optional `decoupled_settings` module. `druxt.decoupledSettings: false` turns the read off.

The server serves the logo and the favicon from the site's own origin, under a `sandbox` policy. That policy covers neither a redirect, which the browser follows, nor the copies of a static build with `druxt.static.files` on. With `druxt.decoupledSettings.assets: false`, their URLs point at the host Drupal gives instead.
