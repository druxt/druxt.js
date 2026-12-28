---
'@druxt/client': patch
---

fix(#979): a 401 at the end of a redirect no longer makes the client send a write again.

It refreshed the session and sent the write again, though Drupal may have made it already. The write now keeps its 401. A `307` or a `308` still sends the write on to the address it names, as `fetch` does. A 401 from another host that a redirect led to no longer refreshes or ends the session, for a read or a write.
