---
'@druxt/menu': minor
---

feat(#982): without a wrapper, a menu renders a `nav.druxt-menu.druxt-menu--<name>` holding a `ul.druxt-menu__items`, every level, with the active trail marked by classes and `aria-current`. 1.x's `active-trail` class is now `druxt-menu__item--active-trail`.

`collapsible` adds a disclosure button to each link with children, and `v-model:open` holds the open items. A menu with no links renders no element. `useDruxtMenu()` gives a wrapper the items, the trail, a link's siblings and a search over every link. Each link is a `DruxtMenuLink`, where 1.x's item was `{ entity, children }`. A link read from a linkset has no `entity`. A wrapper reads `title`, `url` and `parent` from the link.

The `label` prop is the `aria-label` of the `nav`. Without it, the `nav` has none, because no menu source gives a label for the menu. `:wrapper="false"` renders the list with no `nav`.
