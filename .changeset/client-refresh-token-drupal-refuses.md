---
'@druxt/client': minor
---

feat(#979): a refresh token Drupal refuses, with a 400 or a 401, ends the session.

A read refused with it is repeated as the anonymous visitor, and asks the proxy for no credentials under `auth.session`. A write refused with it is not repeated. A write whose token had already expired, refused before it is sent, isn't sent at all. It rejects with the refusal, which is the token request's error with a 400 or a 401.
