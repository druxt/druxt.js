---
'@druxt/router': minor
---

feat(#982): the catch-all page, the language prefixes, the route middleware and resolution through Decoupled Router carry over, with the `DruxtRouterComponent` export.

`getResourceByRoute` passes the language prefix as the prefix. A translated route then fetches its own language. `useDruxtRouterEntity()` takes a reactive input whose `langcode` is the JSON:API language prefix, and a `DruxtRouter` wrapper passes its `langcode` prop, the language of the URL, never the entity's own langcode.

The lookup percent-encodes the path it sends to Decoupled Router. An alias with an `&` or a `+` resolves, where 1.x sent the path raw.
