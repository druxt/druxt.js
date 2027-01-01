---
'@druxt/core': patch
---

fix(#980): a page load and a save that refresh one sign-in together both stay signed in.

Drupal takes a refresh token once. A server render and the token route each asked Drupal, and the refused one could sign every tab out. They now share one answer, in one Nuxt process.

Tabs that load one address together stay signed in too. The browser can send those loads one after another, each with the cookies from before the refresh. A server render now gives the new session to a load that arrives up to 30 seconds after the refresh. For a minute, a refused spent token leaves the newer session's cookies in the browser.
