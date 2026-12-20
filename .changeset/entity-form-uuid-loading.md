---
'druxt-entity': patch
---

fix(#1157): input typed while another entity loads is dropped when `uuid` changes back.

Before, edits made after `uuid` changed stayed on the first entity if `uuid` changed back before the next entity arrived. A save then wrote them to the first entity. The form now shows the first entity as stored.

An entity whose `uuid` changes while it loads no longer shows the answer for the previous `uuid`. If the language changes too, a form saves only once that language has loaded.
