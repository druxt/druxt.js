---
'@druxt/core': patch
---

fix(#980): a site that turns `druxt.decoupledSettings` off drops the settings an earlier run stored. Its settings then come from `nuxt.config` alone.

This is for a site with a `druxt` storage of its own, where they are kept over a restart. Its pages kept the stored site name, and a logo at an address the new build doesn't serve. Settings that a site's own fetcher stored stay. `NUXT_PUBLIC_DRUXT_DECOUPLED_SETTINGS=false` turns the read off as the server starts, for a build that sets the option.
