---
'@druxt/client': patch
---

fix(#979): a write that Drupal redirects is sent once, whatever answers at the end of the redirect.

A 401 at the end of a redirect refreshed the session and sent the write again, though Drupal may have made it already. The write now keeps its 401. A 401 from another host that a redirect led to no longer refreshes or ends the session, for a read or a write.
