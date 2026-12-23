---
'@druxt/core': minor
---

feat(#980): a module's hooks run outside the Nuxt context after an await, so they get the client and the store as `ctx.client` and `ctx.store`.

In production, `<Druxt>` logs a misspelled module once on the server, and renders nothing for it. `DruxtDebug` renders nothing in a production build, whatever its `visible` prop says, and a module that fails in production renders no markup for the failure.
