---
'@druxt/client': minor
---

feat(#979): other refresh failures, such as a timeout, keep the session.

If Drupal refuses an access token with a 401 and there is no refresh token to try, a read sent to Drupal ends the session and is repeated anonymously. A write, or another host's 401, does neither. The session of a sign-in made while a refused refresh or read was pending is kept.
