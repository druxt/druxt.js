---
'@druxt/views': patch
---

fix(#982): a view's own route keeps the query keys that are not the view's when its page, sort or filters change, as 1.x did.

A flag such as `?preview`, a key with an empty value and each value of a repeated key stay in the URL and in the pager's links. Before, a change dropped the flag and the empty key, and kept the first value of the repeated one.
