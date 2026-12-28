---
'@druxt/menu': patch
---

fix(#982): a signed-in visitor gets their menus when an anonymous visitor can't read any menu source. The server kept "no source" for everyone until a cache clear.
