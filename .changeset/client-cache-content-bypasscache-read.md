---
'@druxt/client': minor
---

feat(#979): with `cache.content`, a `bypassCache` read's answer replaces the stored entry when it may be stored.

Any other answer, such as a 404, removes the entry, so the next read never gets the older document. A request that Drupal never receives leaves the entry. An answer to a read that started before the one whose answer was stored, or removed the entry, isn't kept.
