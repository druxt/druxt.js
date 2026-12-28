---
'@druxt/core': minor
---

feat(#980): a callback page of the site's own finishes the sign-in, as with druxt-auth 0.x. The core plugin exchanges the code as the app starts on that page.

Such a page calls `useDruxtAuth().handleCallback()` itself, as it mounts, to show a failure. Its call joins the plugin's while that one is running. A call made after it ended sends a signed-in visitor on, and is refused as a callback already taken when the visitor is still signed out. `@druxt/core/runtime` exports `useDruxtAuth()`. On a page with no server render for the visitor, such as a static build's, the browser reads the signed-in user as the app starts.
