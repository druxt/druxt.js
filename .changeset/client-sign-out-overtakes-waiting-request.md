---
'@druxt/client': patch
---

fix(#979): a request that waits on a refresh while the visitor signs out is sent with `X-Druxt-Auth: none`.

It went without the header before, so a proxy could still answer it as the visitor who made it. A request that waits while another sign-in starts has the header too.
