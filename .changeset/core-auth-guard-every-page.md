---
'@druxt/core': minor
'@druxt/compat': patch
---

feat(#980): `druxt.auth.guard` keeps every page behind sign-in, as nuxt/auth's `router: { middleware: ['auth'] }` did for druxt-auth 0.x.

A page says who else may see it in its page meta. `auth: false` opens it to everyone. `auth: 'guest'` is for signed-out visitors, and a signed-in one goes to the page in the `redirect` query, or to `auth.home`. Without the option, both work on a page with the `druxt-auth` middleware in its own page meta:

```ts
definePageMeta({ auth: 'guest', middleware: 'druxt-auth' })
```

Nuxt 4 does not read `router.middleware`, so a build whose `nuxt.config` still has `auth` in it warns, and names `druxt.auth.guard`. It does not warn once the guard is on.
