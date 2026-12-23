---
'@druxt/core': minor
---

feat(#980): `druxt.auth.password` turns the password sign-in on or off.

Unset, a build secret or a Consumer of its own turns it on. Off, the token route refuses the password grant, and stays only for a session the server holds, for its code grant and refresh. The route sends a secret only when one is set, so a site whose secret arrives at runtime, or whose Consumer is public, sets `password: true`.
