---
'druxt-router': minor
---

feat(#1054)!: a language without a URL prefix has no `druxt-router__<langcode>` route, and the `druxt-router` route serves it.

A link to that route by name breaks, because 0.25.2 gave every language one. Each prefixed language has two routes. With `prefixes: { es: 'spanish' }`, Spanish has `druxt-router__es__home` at `/spanish` and `druxt-router__es` at `/spanish/*`. The router adds them in a `modules:done` hook. A site module that edits them must use that hook, and be listed after Druxt's.
