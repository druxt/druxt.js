---
'@druxt/entity': patch
---

fix(#982): a date before the year 1 is formatted as Drupal formats it, and a number that is no date renders as it is.

The year 0 was written as `0001`, with the wrong weekday and leap year. A timestamp field with a number out of the range of dates failed to render.
