---
'druxt': patch
---

fix(#1064): a signed-in request whose token comes from an `async` request interceptor, or one that returns a promise, no longer gets a response cached for anonymous visitors. Druxt couldn't see such a token before the cache lookup.
