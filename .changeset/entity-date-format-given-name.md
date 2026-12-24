---
'@druxt/entity': minor
---

feat(#982): a date format given by name uses Drupal's pattern when Drupal serves `date_format--date_format` with patterns.

The server reads them through its build credentials and holds them for the process until a Druxt cache clear. The browser gets them in the payload, and on client navigation through the site's `/api/_druxt/date-formats/<prefix>` route. The browser never requests them from Drupal.
