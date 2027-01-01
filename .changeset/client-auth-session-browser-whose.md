---
'@druxt/client': minor
---

feat(#979): `auth.session` is for a browser whose site's server holds the tokens, in httpOnly cookies, behind a proxy that adds the `Authorization` header.

The client then has the `druxt.auth.session` marker and no token, and does not send an `Authorization` header. It refreshes through the route of the Consumer that issued its session, `tokenUrl` or `passwordTokenUrl`, with no refresh token of its own. When one Consumer has both sign-ins, that is `passwordTokenUrl`, if set. `logout()` clears the server's cookies through `logoutUrl`. Without a `logoutUrl`, it clears the marker alone. A request made with `auth: false` asks the proxy for no credentials with `X-Druxt-Auth: none`. A signed-in session-mode client never reads or writes the process cache, on a server too.
