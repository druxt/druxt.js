---
'druxt-entity': patch
---

fix(#1165): a link field links to the path Drupal gives in `resolvable_uri`, so a link on a translated page keeps its language prefix and alias.

An absolute URL on the Drupal or frontend host now opens with the frontend router, as a menu link does. A `<nolink>` item renders its title as text. The deprecated `DruxtFieldLink` reads `resolvable_uri` too.
