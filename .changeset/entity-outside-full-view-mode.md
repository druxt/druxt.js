---
'@druxt/entity': minor
---

feat(#982): outside the `full` view mode, a node's or a term's label renders as `<h2 class="druxt-entity__label">` holding a link to the entity's path, and `druxt.entity.label: false` turns it off too.

Every `DruxtEntity` root has `druxt-entity`, `druxt-entity--<mode>` and `druxt-entity--<type>`, such as `druxt-entity--node--recipe`, on its wrapper's root element or a `<div>`. A wrapper with several roots sets `inheritAttrs: false` and binds `$attrs.class` where it wants them.
