---
'@druxt/entity': minor
---

feat(#982): the route's entity gives each heading in its text fields' rendered HTML a stable `id` from its text, unless `druxt.entity.headingIds` is `false`.

So does every entity rendered inside it in a view mode, such as a page's paragraphs. The ids it adds are unique across that subtree, with one counter. The route's entity lists every heading of the entities in its response or in the store when it renders, each naming its entity. Another entity adds ids only with its `headingIds` prop, for the subtree it roots, each prefixed from its uuid.
