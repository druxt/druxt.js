---
'druxt': minor
---

feat(#1019): the `druxt/storeResource` action stores a resource that is newer than any request for it, such as Drupal's answer to a save.

A request that started before the action no longer replaces the resource when its answer arrives.

```js
const response = await this.$druxt.updateResource(resource, prefix);
this.$store.dispatch('druxt/storeResource', { resource: response.data, prefix });
```

`druxt/addResource` is unchanged.
