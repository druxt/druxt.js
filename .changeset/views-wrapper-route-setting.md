---
'@druxt/views': patch
---

fix(#982): a view whose wrapper sets `druxt: { route: false }` leaves the URL alone after a server render too, as on 1.x.

The setting was lost when the browser hydrated the page. The first filter change then wrote the URL.
