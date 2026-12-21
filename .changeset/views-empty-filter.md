---
'druxt-views': patch
---

fix(#1187): an empty exposed filter value, such as `?filter[difficulty]=` in the URL or `''` from a filter component, no longer filters the view.

`DruxtView` leaves it out of the request to Drupal, as "- Any -" does on a view Drupal renders, so filter components no longer need to change an empty value to `undefined`.
