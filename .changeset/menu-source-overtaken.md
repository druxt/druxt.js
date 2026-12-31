---
'@druxt/menu': patch
---

fix(#982): a menu is read again when its store is flushed, or its source is reset, while `auto` still looks for the source. A visitor who signed out in that moment kept the menu of their session, and the source it was read from.

A reset of the source while the links are read makes the menu find its source again too. Before, it was empty until its name or language changed. The document `auto` reads to find the source is never used for a read after a flush.
