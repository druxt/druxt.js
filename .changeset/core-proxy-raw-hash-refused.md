---
'@druxt/core': patch
---

fix(#980): the proxy answers 400 to a request whose path contains a raw `#` or a line break.

A raw tab, and a space at the end of the path, are answered the same way. `fetch` reads such a path as another one, so it is not one of the proxied paths. A browser percent-encodes those characters, and a path with `%23` goes to Drupal as before.
