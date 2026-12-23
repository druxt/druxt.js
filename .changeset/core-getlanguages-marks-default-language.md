---
'@druxt/core': minor
---

feat(#980): `getLanguages()` marks the default language, the one Drupal answers in at the unprefixed endpoint, with `default: true`.

It reads each language's configured prefix from `language.negotiation` when the decoupled_settings module publishes it, and the client on both sides gets the map. A module's langcode is then sent to Drupal under the prefix it is served at. `druxt.endpoint` is read with one leading slash and no trailing one wherever it is used, so `api`, `/api` and `/api/` name one endpoint for the proxy, the language read and the client alike.
