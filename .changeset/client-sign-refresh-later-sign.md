---
'@druxt/client': minor
---

feat(#979): a sign-in or refresh that a later sign-in or a sign-out replaced while it ran does not store anything.

When it succeeded, it rejects with an error whose `superseded` is true, which `isSuperseded()` tells from a failure, and when it failed, it rejects with its own error. A session signed in while the last one's refresh ran refreshes on its own, and never waits on that one's answer, with `auth.refresh.share` too.
