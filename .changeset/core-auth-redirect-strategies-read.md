---
'@druxt/core': minor
---

feat(#980): the build reads a site's nuxt/auth options, under the top-level `auth` key of `nuxt.config`, where `druxt.auth` has an option for them, as druxt-auth 0.x passed them on.

`auth.redirect` gives `druxt.auth.callback`, `login`, `home` and `logout`. A sign-in with no return address goes to `druxt.auth.home`, and a sign-out with no path goes to `druxt.auth.logout`. An endpoint of a built-in strategy in `auth.strategies` gives the option of its name, such as `sessionLogout`. The build warns for each other key, and a `druxt.auth` option wins. The `druxt-auth` module entry and its options are now `druxt.auth` in `@druxt/core`, where `login: true` and a `scope` list work as in 0.x.
