---
'druxt': patch
'druxt-blocks': patch
'druxt-breadcrumb': patch
'druxt-menu': patch
'druxt-router': patch
---

fix(#1115): a mounted menu, block region, block, breadcrumb or router fetches again after `druxt/clearCache`, and shows what it has until the answer arrives.

After a sign-out, an editor's menu links, blocks and breadcrumbs no longer stay on the page until a full page load. A menu, breadcrumb or router given its data by `v-model` still never fetches.
