---
'druxt': minor
---

feat(#1165): `getLinkUrl`, `resolveLink` and `getFrontendUrl` resolve a Drupal link the way menus and link fields do, for custom wrappers.

```js
import { getFrontendUrl, getLinkUrl, resolveLink } from 'druxt';

const { to, href } = resolveLink(getLinkUrl(link), {
  baseUrl: this.$druxt.settings.baseUrl,
  filesProxy: (this.$druxt.settings.proxy || {}).files,
  frontendUrl: getFrontendUrl(this.$ssrContext),
});
```

`to` is a route for `<NuxtLink>`, `href` a URL for `<a>`, and with neither the link has no URL.
