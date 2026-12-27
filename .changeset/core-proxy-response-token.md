---
'@druxt/core': patch
---

fix(#980): the proxy leaves out a response header whose value contains the access token it added.

A cookie that contains it is left out too, and other cookies stay. The rest of the headers, and the body, come back as Drupal sent them.
