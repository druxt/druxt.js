---
'druxt-menu': patch
---

fix(#860): a menu item links by its URL, not its Drupal route name.

A path only the frontend serves, such as `/api`, opens with the frontend router instead of a full reload. `<nolink>`, `<none>` and `<button>` items render their title as text. With `menu.jsonApiMenuItems: false`, links use `link.resolvable_uri` from Drupal 11.4, so they keep their alias and language prefix. Older cores link to the system path. Absolute URLs on the Drupal or frontend host use the frontend router, and links to Drupal files go to Drupal, unless `druxt.proxy.files` serves them.

A menu link to a Drupal path the frontend doesn't serve, such as an admin page, now 404s in the frontend. Give the frontend a route for it, or move it out of the menu.
