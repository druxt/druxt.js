---
'@druxt/router': minor
---

feat(#982): a stored route holds pathnames only.

Its `resolvedPath` is the pathname of its type's canonical URL. It also keeps `isHomePath`, `label`, `props`, the `redirect` data and `entity`, which has `type`, `id`, `uuid`, `bundle` and `langcode`. Decoupled Router's `jsonapi` and `jsonapi_views` links, the route's `canonical` and the entity's `canonical` name the backend, so `getRoute()` and the store's `addRoute()` drop them, and no page's payload contains them.

Read the resource type from `route.props.type`, which Druxt's own route types set. For a custom route type without one, read `entity.resourceName`, or else join the entity's `type` and `bundle`, as in `node--page`.

A redirect to the clean path compares the request with `resolvedPath`. A custom route type with no `canonical` has Decoupled Router's resolved path there. Its route redirects to that path, where 1.x's did not redirect.
