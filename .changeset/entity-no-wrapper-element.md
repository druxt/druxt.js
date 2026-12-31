---
'@druxt/entity': major
---

feat(#982)!: a module renders no wrapper element of its own unless the site gives it a wrapper or attributes. The default output still renders its root element, such as `DruxtEntity`'s `<div>` and `DruxtEntityForm`'s `<form>`.

An attribute the site sets on `DruxtField` is on the field's element once, and its items no longer repeat it.
