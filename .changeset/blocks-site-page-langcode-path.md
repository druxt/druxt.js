---
'@druxt/blocks': patch
---

fix(#982): `DruxtBlockRegion` checks a site's own page that has a `langcode` and no language prefix against its whole path, as in 1.x.

A page such as `/contact`, with `langcode: 'es'` in its meta, was read as the front page. Blocks limited to `/contact` were hidden, and blocks limited to `<front>` showed.

On a site whose default language has a prefix, a language served with none now gets its own placements, and its own link in the language switcher. The switcher marks the default language as the current one on its pages.
