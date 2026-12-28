---
'@druxt/client': patch
---

fix(#979): a read reports Drupal's 401 when its repeat as the anonymous visitor fails too, as in druxt-auth 0.x.

The caller had the second answer, such as a 403, a 404 or a network error, which did not say that the session was refused. A request whose `validateStatus` accepts the second answer's status still gets that answer.
