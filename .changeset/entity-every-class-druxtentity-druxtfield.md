---
'@druxt/entity': minor
---

feat(#982): every class `DruxtEntity` and `DruxtField` output follows `druxt.classes`, from core, so a site can drop all of them, or keep some by part and modifier.

A plugin rewrites them with `defineDruxtClasses()`. A standalone `DruxtField` renders one root around its label and items, `druxt-field druxt-field--standalone druxt-field--<type> druxt-field--<field>`, the origin an entity's root gives the fields inside it.
