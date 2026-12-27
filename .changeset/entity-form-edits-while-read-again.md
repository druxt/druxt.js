---
'@druxt/entity': patch
---

fix(#982): a `DruxtEntityForm` keeps what the user types while it reads its entity again after a cache clear.

Before, the answer replaced the text typed while the request was out, and the draft kept the earlier edits alone.
