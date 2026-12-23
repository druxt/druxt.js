---
'@druxt/core': major
---

feat(#980)!: the cache clear route moved from `/_druxt/cache/clear` to `/api/_druxt/cache/clear`.

A Drupal Purge purger, or anything else that sends the clear, needs the new path.
