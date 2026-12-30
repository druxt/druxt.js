---
'@druxt/blocks': patch
'@druxt/breadcrumb': patch
'@druxt/menu': patch
---

fix(#982): a taxonomy term's page matches Drupal's own path for the term, `/taxonomy/term/<id>`, as well as its alias.

- A block limited to `/taxonomy/term/5`, or to `/taxonomy/term/*`, shows on the term's page.
- A menu link to `/taxonomy/term/5` is the active one there, and a breadcrumb that follows a menu ends at it.
