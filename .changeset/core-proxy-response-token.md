---
'@druxt/core': patch
---

fix(#980): the proxy leaves out a response header whose value contains the access token it added.

A cookie that contains it is left out too, and other cookies stay. The body and the other headers come back as before: the proxy still moves `Location` and cookies to the site, and drops the headers for one connection.
