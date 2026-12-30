---
'@druxt/core': patch
---

fix(#980): a server render that refreshes the session leaves a sign-out or a newer sign-in alone.

A page asked for with an expired access token waits on Drupal's refresh. The visitor can sign out in another tab meanwhile, or sign in as someone else. The page then set the older session's cookies, and the browser was signed in as before. It now leaves the browser's `druxt.auth.*` cookies as they are. Before, only a refresh through the token route did this. As with that route, it covers one Nuxt process.
