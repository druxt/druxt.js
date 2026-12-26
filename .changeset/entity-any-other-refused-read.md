---
'@druxt/entity': minor
---

feat(#982): any other read Drupal refuses with a 4xx status, the retry included, logs `DRUXT_E04004` with the status and the request's shape on the server.

With that log line, a page that does not render anything for an entity leaves a trace.
