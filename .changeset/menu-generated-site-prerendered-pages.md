---
'@druxt/menu': minor
---

feat(#982): a generated site's prerendered pages contain the menu's links.

A client navigation renders the menu from those links, with no backend. Once the page has hydrated, the menus are read again for a visitor who arrives signed in, with their own access. A static build whose token only a server has, as with `druxt.proxy.api` on and `druxt.auth.exposeToken` off, keeps the prerendered menus.
