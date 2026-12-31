---
'@druxt/core': minor
---

feat(#980): `getLanguages()` marks the default language, the one Drupal answers in at the unprefixed endpoint, with `default: true`. It can only mark one when that answer gives its language and its own path.

It reads each language's configured prefix from `language.negotiation` when the decoupled_settings module publishes it, the default language's too, and the client on both sides gets the map. For a prefix the build can't read, it uses the langcode and warns. A site sets the real prefix in `druxt.prefixes`.

`druxt.endpoint` is read with one leading slash and no trailing one, so `api`, `/api` and `/api/` are the same endpoint.
