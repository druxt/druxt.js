---
'@druxt/views': patch
---

fix(#982): a view whose `view-id` changes opens at the new view's filters, sort and page in the URL.

It kept the state of the view before it, so a link to the new view's filter was ignored when the page reused the component. A parent that binds `filters`, `sort` or `page` keeps that state itself.
