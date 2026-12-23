---
'@druxt/client': minor
---

feat(#979): druxt-auth's OAuth flows are in the client now: PKCE, the password and client credentials grants, token refresh, and a retry after a 401.

`auth.refresh.share` shares a refresh between clients holding one session, as a server's renders of one browser do.
