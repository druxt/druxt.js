---
'@druxt/client': minor
---

feat(#979): a sign-in, whatever its grant, ends the session held before it as it starts.

With a client that stores its own tokens, a visitor who tries to sign in as someone else is never left signed in as the user before. A request made meanwhile is sent without a token, and its 401 is returned as it is.

With `auth.session`, the client forgets only its marker. The site's cookies hold the last session until the `tokenUrl` route answers. A failed sign-in ends that session only when the route clears them.

Tokens a site hands to `auth.setTokens()` start a new session too. A request made for the session before is not sent or retried with them.
