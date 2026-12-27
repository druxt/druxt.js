---
'@druxt/core': patch
---

fix(#980): a site whose own login page is under a required language prefix, such as `pages/[langcode]/user/login.vue`, gets the login page at `/user/login` as well.

The router doesn't answer `/user/login` with the site's page there, and the `druxt-auth` middleware sends a signed-out visitor to that path. A login page under an optional prefix, such as `pages/[[langcode]]/user/login.vue`, still replaces the one the build adds.
