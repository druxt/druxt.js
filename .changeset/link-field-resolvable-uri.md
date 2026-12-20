---
'druxt-entity': patch
---

fix(#1165): a link field links to the path Drupal gives in `resolvable_uri`, so a link on a translated page keeps its language prefix and alias.

An absolute URL on the Drupal or frontend host now opens with the frontend router, as a menu link does. A link to a Drupal file goes to Drupal, unless `druxt.proxy.files` serves it from the frontend. A `<nolink>` item renders its title as text. The deprecated `DruxtFieldLink` reads `resolvable_uri` too.

A link field to a Drupal-only page, such as an admin page, now 404s in the frontend. Give the frontend a route for it, or proxy that path to Drupal.
