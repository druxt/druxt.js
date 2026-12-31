---
'@druxt/client': minor
---

feat(#979): druxt-auth's OAuth flows are in the client now: PKCE, the password and client credentials grants, token refresh, and a retry after a 401.

`auth.refresh.share` shares a refresh between clients holding one session, as a server's renders of one browser do. `authorize()` takes an `authorizeUrl` for one sign-in.

A token request follows no redirect, so a sign-in's form is never sent on to where a redirect points. The sign-in now fails when the token URL redirects, and the client logs the option to change, `auth.tokenUrl` or `auth.passwordTokenUrl`. An answer without an access token fails too. `request()` takes fetch's `redirect` option for any other request.
