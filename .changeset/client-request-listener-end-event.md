---
'@druxt/client': minor
---

feat(#979): a request listener's `end` event has `omitted`, Drupal's reason, when Drupal omitted resources from the response.

With `warnOmitted`, the client warns once per omitted resource type for each site until `clearCache()`, with `DRUXT_E01001`, naming each type the omitted items' links name and quoting the reason. `omittedResources()` reads what a document omitted, its reason and each omitted type and id, without the links.
