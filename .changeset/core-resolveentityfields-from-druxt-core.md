---
'@druxt/core': minor
---

feat(#980): `resolveEntityFields()`, from `@druxt/core/fields`, decides the fields an entity request fetches, from the display's fields, what each wrapper reads and `query.schema`.

It does not use a framework, which lets a React adapter resolve them as the Vue one does. `getModuleComponents()` is exported from `@druxt/core/runtime`, for a module that needs its wrapper candidates' names before it renders.
