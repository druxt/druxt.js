---
'@druxt/core': minor
---

feat(#980): a callback page of the site's own finishes the sign-in, as with druxt-auth 0.x. The core plugin exchanges the code as the app starts on that page.

Such a page calls `useDruxtAuth().handleCallback()` itself to show a failure, and its call joins the plugin's. `@druxt/core/runtime` exports `useDruxtAuth()`. On a page with no server render for the visitor, such as a static build's, the browser reads the signed-in user as the app starts.
