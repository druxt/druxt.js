---
'@druxt/client': minor
---

feat(#979): a sign-in, whatever its grant, ends the session held before it as it starts.

A visitor who tries to sign in as someone else is never left signed in as the user before. That is true whether the sign-in fails, as druxt-auth 0.x had it, or succeeds. A client that stores its own tokens sends a request made while it runs without a token, and its 401 is returned as it is. With `auth.session`, the site's cookies hold the last session until `tokenUrl` answers.

Tokens a site hands to `auth.setTokens()` start a new session too. A request made for the session before is not sent or retried with them.
