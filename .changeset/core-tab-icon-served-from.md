---
'@druxt/core': minor
---

feat(#980): the tab's icon is served from a dev server route, as Nuxt DevTools shows an image only from a path.

The Requests section labels the server render's requests with the page they were made for, and lists them on that page alone. A kiosk, or any page with no visitor input, never lists them on a later path. A navigation to a hash in the same page keeps them under any `app.baseURL`.
