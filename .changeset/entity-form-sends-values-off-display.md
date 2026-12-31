---
'@druxt/entity': patch
---

fix(#982): `DruxtEntityForm` saves a value set through `v-model`, or by a wrapper, for a field the form display doesn't show, as 1.x did.

A new entity can start with one, such as a parent reference or `status: false`:

```vue
<DruxtEntityForm v-model="page" type="node--page" />
```

A saved entity sends such a field once the site changes it. When a parent gives the form a new copy of its entity with a value changed, that counts as an edit too. The status then reads `Unsaved changes`, and the save sends the value. Setting the value back after another editor of the entity saved a change to it is an edit too.
