# druxt-router

## 1.0.0-rc.0 - 2026-12-23

### Major Changes

- The first stable release, and the last line for Nuxt 2 and Vue 2. ([#1120](https://github.com/druxt/druxt.js/issues/1120), [`0ef3059`](https://github.com/druxt/druxt.js/commit/0ef3059cd59b6d39303d1592c1ab38d7980968b3))

  It is the code of the 0.26 releases under a stable version, with no breaking change from them.

  Every package is now at the same version, and they are released together from here. A breaking change is a major release from now on, where it was a minor before 1.0.0.

  A module with a 0.x range of `druxt` as a peer dependency needs a release that accepts 1.x.

### Patch Changes

- Updated dependencies: druxt@1.0.0-rc.0.

## 0.33.0 - 2026-12-22

### Minor Changes

- The built files include source maps, and a debugger attached to a Nuxt build or server steps through the original source. ([#1070](https://github.com/druxt/druxt.js/issues/1070), [`113ecdd`](https://github.com/druxt/druxt.js/commit/113ecdd324a9f4432089b6e9f7e164b158eecc7e))

  By default, VS Code doesn't read source maps inside `node_modules`. To use them in a site, add `"resolveSourceMapLocations": ["${workspaceFolder}/**"]` to the launch configuration. The maps add about 0.8 MB to the installed packages and nothing to what a browser downloads.

- **Breaking:** Each language is requested from Drupal under the URL prefix Drupal serves it at, such as `/jsonapi` for a default language without a prefix. ([#1054](https://github.com/druxt/druxt.js/issues/1054), [`d11d801`](https://github.com/druxt/druxt.js/commit/d11d801a35a73dca4ec5ae67626ef61902826149))

  Druxt reads the prefixes at build. A prefix that is neither the langcode nor the default language's is read from `/jsonapi/decoupled/settings`. If Drupal doesn't publish `language.negotiation` there, set the prefix yourself:

  ```js
  export default {
    druxt: {
      prefixes: { es: 'spanish' },
    },
  }
  ```

  A request without a langcode goes under the default language's prefix. Set `defaultLangcode` to choose that language.

- **Breaking:** A page under a language prefix loads in that language, and `/es/recipes` no longer loads in English and redirects to `/recipes`. ([#1065](https://github.com/druxt/druxt.js/issues/1065), [`992c897`](https://github.com/druxt/druxt.js/commit/992c897083724ab0917f558d0059900026eb1562))

  A path resolves only in the language of its prefix. A Spanish prefix with an English alias, such as `/es/recipes/borscht-with-pork-ribs`, is not found. A language switcher must link to the translated alias, not swap the prefix alone.

  A site with more than one language needs Decoupled Router 2.1.0 or later. If a language's prefix isn't its langcode, such as `spanish` for `es`, upgrade Druxt before Decoupled Router. Earlier Druxt releases render those pages empty with Decoupled Router 2.1.0.

- **Breaking:** A language without a URL prefix has no `druxt-router__<langcode>` route, and the `druxt-router` route serves it. ([#1054](https://github.com/druxt/druxt.js/issues/1054), [`3eca1b6`](https://github.com/druxt/druxt.js/commit/3eca1b6268e64a8bccc7218819bc978cba468f7b))

  A link to that route by name breaks, because 0.25.2 gave every language one. Each prefixed language has two routes. With `prefixes: { es: 'spanish' }`, Spanish has `druxt-router__es__home` at `/spanish` and `druxt-router__es` at `/spanish/*`. The router adds them in a `modules:done` hook. A site module that edits them must use that hook, and be listed after Druxt's.

### Patch Changes

- Each deprecated `DruxtRouter` pass-through method and `druxtRouter` store member warns once, with a working link to its entry on the deprecations page. ([#1101](https://github.com/druxt/druxt.js/issues/1101), [`4caf0fd`](https://github.com/druxt/druxt.js/commit/4caf0fd669da97140f8b10fad36cffb155d6a661))
- A mounted menu, block region, block, breadcrumb or router fetches again after `druxt/clearCache`, and shows what it has until the answer arrives. ([#1115](https://github.com/druxt/druxt.js/issues/1115), [`ac8f19e`](https://github.com/druxt/druxt.js/commit/ac8f19e315e3dbdf1495d808b948de1422dbbe67))

  After a sign-out, an editor's menu links, blocks and breadcrumbs no longer stay on the page until a full page load. A menu, breadcrumb or router given its data by `v-model` still never fetches.

- A redirect saved in Drupal, such as one from the Redirect module, is sent with its saved status, such as 301, and not always 302. ([#1105](https://github.com/druxt/druxt.js/issues/1105), [`108113d`](https://github.com/druxt/druxt.js/commit/108113de8869793a7fb8ec5e7f1dce2bae5ad977))

  The router's redirects from an alias spelling to its canonical path, and from the front page's path to `/`, still send a 302. With `target: 'static'`, a generated redirect is a client-side page that answers 200.

- `this.$druxtRouter().getResourceByRoute(route)` returns the resource in the route's language, and no longer in the default language. ([#1118](https://github.com/druxt/druxt.js/issues/1118), [`23411b0`](https://github.com/druxt/druxt.js/commit/23411b02dd673bd9e66fe2a2df5bc164fe2533b7))

  A route that `getRoute()` returns for a path under a language prefix has that language's langcode as `route.prefix`. Pass the route straight to `getResourceByRoute()`.

- A page opened with a query string, such as `/recipes?page=2`, resolves and no longer shows a 404. ([#1055](https://github.com/druxt/druxt.js/issues/1055), [`d3ff0d7`](https://github.com/druxt/druxt.js/commit/d3ff0d74e0d79abe29c19467c644c60a5825d7f1))

  A redirect to the page's clean URL, or to the home path, keeps the query string and the hash. `/node/1?page=2` goes to `/recipes?page=2`.

- Reword the source comments and API reference text written for this release. ([#1145](https://github.com/druxt/druxt.js/issues/1145), [`fa66385`](https://github.com/druxt/druxt.js/commit/fa663857d07174a03f20f36dd8408c06cc6e54bc))

  The packages behave as before.

- Updated dependencies: druxt@0.26.0.

## 0.32.1 - 2026-11-01

### Patch Changes

- `DruxtRouter` no longer throws `Cannot read properties of undefined (reading 'error')` when it renders before its route arrives. ([#963](https://github.com/druxt/druxt.js/issues/963), [`3835edb`](https://github.com/druxt/druxt.js/commit/3835edbd89488ba46772b6f6952f3ee7e34ae0d3))

  Until the route arrives, it renders without the default error slot.

- Updated dependencies: druxt@0.25.1.

## 0.32.0 - 2026-10-23

### Minor Changes

- The new `druxtRouter/flushRoutes` mutation removes one stored route, or all of them. `druxt/clearCache` uses it. ([#885](https://github.com/druxt/druxt.js/issues/885), [`75b3768`](https://github.com/druxt/druxt.js/commit/75b37680976671879b03eaf2eb046d799456f5ef))
- `vue` and `vuex` are now peer dependencies, so the packages use the site's own copy. A second copy stopped Nuxt at startup with a version mismatch. ([#875](https://github.com/druxt/druxt.js/issues/875), [`46e77f7`](https://github.com/druxt/druxt.js/commit/46e77f7adc61e35d5a4c43595ca2ba8b647f17cb))

### Patch Changes

- Components no longer flicker or fetch their data again on the first load of a production build. Remove any `components:extend` hook added to work around it. ([#854](https://github.com/druxt/druxt.js/issues/854), [`8b47d6f`](https://github.com/druxt/druxt.js/commit/8b47d6f9a446405a5aa9dd619cbd2cdc8b7f05f8))
- A route fetched across a flush is no longer stored, but the page still renders it, so the title, breadcrumb and block regions follow the page shown. `druxtRouter/setRoute` also takes `{ path, route }`. ([#885](https://github.com/druxt/druxt.js/issues/885), [`75b3768`](https://github.com/druxt/druxt.js/commit/75b37680976671879b03eaf2eb046d799456f5ef))
  ```js
  this.$store.commit('druxtRouter/setRoute', { path, route })
  ```
- `druxt-router` depends on `drupal-jsonapi-params` ^2.3.2, where it declared a `*` peer. ([#877](https://github.com/druxt/druxt.js/issues/877), [`1f55b29`](https://github.com/druxt/druxt.js/commit/1f55b29959749d1f44db45b964747b82c3a60738))
- Each package exports its `package.json`, so `require('druxt/package.json')` works. ([#835](https://github.com/druxt/druxt.js/issues/835), [`14dca08`](https://github.com/druxt/druxt.js/commit/14dca0820203f9b1e7bec186f47f379cc245375f))
- Package READMEs show their banner on npm. ([#863](https://github.com/druxt/druxt.js/issues/863), [`d963bcb`](https://github.com/druxt/druxt.js/commit/d963bcb01735d539fb29deb436ab65ef875f2b1e))
- Route errors such as 403 and 404 render through Nuxt's `error()`, and the plugin reuses the site's `$druxt` client, when it has one, instead of creating another. ([#846](https://github.com/druxt/druxt.js/issues/846), [`4be5c92`](https://github.com/druxt/druxt.js/commit/4be5c921a5b9cc01e1fd9a9e6d73751b5b38e79a))
- The home path `/` no longer redirects to `/<langcode>`. ([#825](https://github.com/druxt/druxt.js/issues/825), [`27e7c50`](https://github.com/druxt/druxt.js/commit/27e7c50321f52fba55997589c39b71411b28e839))
- A route lookup that fails without a 4xx, such as a network error, is no longer stored, so the next visit tries again. ([#881](https://github.com/druxt/druxt.js/issues/881), [`e485374`](https://github.com/druxt/druxt.js/commit/e485374a23630c314fc03a0abb0f04edb1c5f2fe))
- Updated dependencies: druxt@0.25.0.

## 0.31.0 - 2023-11-02

### Patch Changes

- Updated dependencies: druxt@0.24.0.

## 0.30.0 - 2023-07-25

### Minor Changes

- Added @nuxtjs/axios support to the Router plugin, so requests to the Decoupled Router carry the app Axios configuration, including authentication headers. ([#660](https://github.com/druxt/druxt.js/issues/660), [`8609410`](https://github.com/druxt/druxt.js/commit/86094105))

### Patch Changes

- Updated dependencies: druxt@0.23.0.

## 0.29.1 - 2023-07-05

### Patch Changes

- Updated dependencies: druxt@0.22.0.

## 0.29.0 - 2022-11-03

### Minor Changes

- Updated component to support the DruxtDevelTemplate tool. ([#578](https://github.com/druxt/druxt.js/issues/578), [`f6b4a66`](https://github.com/druxt/druxt.js/commit/f6b4a664))

### Patch Changes

- Updated dependencies: druxt@0.21.0.

## 0.28.0 - 2022-08-12

### Minor Changes

- Enabled dependencies when only using Nuxt druxt-router module. ([`54c8ece`](https://github.com/druxt/druxt.js/commit/54c8ece3))

### Patch Changes

- Added DruxtModule props to component module stories. ([`fc811db`](https://github.com/druxt/druxt.js/commit/fc811db3))
- Updated dependencies: druxt@0.20.0.

## 0.27.4 - 2022-07-08

### Patch Changes

- Fixed support for nuxt/storybook. ([`45e14b8`](https://github.com/druxt/druxt.js/commit/45e14b84))
- Updated dependencies: druxt@0.19.3.

## 0.27.3 - 2022-05-30

### Patch Changes

- Fixed issue with single-lingual sites using JSON:API Extras. ([`9819eee`](https://github.com/druxt/druxt.js/commit/9819eeed))
- Updated dependencies: druxt@0.19.2.

## 0.27.2 - 2022-05-27

### Patch Changes

- Fixed issues on single-lingual sites. ([`f86b372`](https://github.com/druxt/druxt.js/commit/f86b372f))

## 0.27.1 - 2022-05-24

### Patch Changes

- Fixed issues on single-lingual sites. ([`4150e25`](https://github.com/druxt/druxt.js/commit/4150e25))
- Updated dependencies: druxt@0.19.1.

## 0.27.0 - 2022-05-23

### Minor Changes

- Added langcode support to the DruxtRouter. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))
- Added langcode to component mixins. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))

### Patch Changes

- Updated dependencies: druxt@0.19.0.

## 0.26.1 - 2022-02-23

### Patch Changes

- Added support for the @nuxtjs/axios module. ([#63](https://github.com/druxt/druxt.js/issues/63), [`e3d5238`](https://github.com/druxt/druxt.js/commit/e3d5238c))
- Updated dependencies: druxt@0.18.0.

## 0.26.0 - 2022-02-07

### Minor Changes

- Added debug and default slots to the DruxtRouter component. ([`b79701c`](https://github.com/druxt/druxt.js/commit/b79701c))
- Improved DruxtRouter storybook stories and documentation. ([#249](https://github.com/druxt/druxt.js/issues/249), [`b79701c`](https://github.com/druxt/druxt.js/commit/b79701c))

### Patch Changes

- Updated dependencies: druxt@0.17.0.

## 0.25.0 - 2021-12-30

### Minor Changes

- Added improved error handling. ([`7b749bd`](https://github.com/druxt/druxt.js/commit/7b749bd))

### Patch Changes

- Updated dependencies: druxt@0.16.0.

## 0.24.2 - 2021-12-11

### Patch Changes

- Updated dependencies: druxt@0.15.0.

## 0.24.1 - 2021-12-04

### Patch Changes

- Updated dependencies: druxt@0.14.0.

## 0.24.0 - 2021-11-24

### Minor Changes

- Added Storybook integration for the DruxtRouter component. ([`9161b38`](https://github.com/druxt/druxt.js/commit/9161b38))
- Added ability to render a specific route using the Path property. ([`9161b38`](https://github.com/druxt/druxt.js/commit/9161b38))

  ```jsx
  <DruxtRouter path="/node/1" />
  ```

- Added fetch hook to DruxtRouter component. ([`9161b38`](https://github.com/druxt/druxt.js/commit/9161b38))
- Added option to disable the DruxtRouter page middleware. ([`9161b38`](https://github.com/druxt/druxt.js/commit/9161b38))

  ```js
  export default {
    druxt: {
      router: {
        middleware: false,
      },
    },
  }
  ```

  Note: This is experimental and your results may vary.

## 0.23.0 - 2021-11-10

### Minor Changes

- Added support for API Proxy. ([`77ab204`](https://github.com/druxt/druxt.js/commit/77ab204))

### Patch Changes

- Updated dependencies: druxt@0.13.0.

## 0.22.0 - 2021-10-10

### Minor Changes

- Throw Error on router errors. ([`c7b267a`](https://github.com/druxt/druxt.js/commit/c7b267a))

### Patch Changes

- Updated dependencies: druxt@0.12.0.

## 0.21.0 - 2021-09-29

### Minor Changes

- Set router `pages` option default based on presence of `pages/` directory. ([`9d905e8`](https://github.com/druxt/druxt.js/commit/9d905e8))
- Moved Nuxt module to `druxt-router/nuxt`. ([`9d905e8`](https://github.com/druxt/druxt.js/commit/9d905e8))

  ⚠ Potential breaking change

  ```diff
  -modules: ['druxt-router']
  +modules: ['druxt-router/nuxt']
  ```

- Added module-level options. ([`dae345e`](https://github.com/druxt/druxt.js/commit/dae345e))

### Patch Changes

- Updated dependencies: druxt@0.11.0.

## 0.20.0 - 2021-09-19

### Minor Changes

- Enabled Nuxt Vuex store by default. ([`1ab762c`](https://github.com/druxt/druxt.js/commit/1ab762c))
- Added option to disable wildcard route. ([`ecefef5`](https://github.com/druxt/druxt.js/commit/ecefef5))
- Updated component registration method to use the Nuxt `components:dirs` hook. ([`715e5ef`](https://github.com/druxt/druxt.js/commit/715e5ef))
- Added option to disable `pages/` routes. ([`cbc66cd`](https://github.com/druxt/druxt.js/commit/cbc66cd))

### Patch Changes

- Updated dependencies: druxt@0.10.0.

## 0.19.1 - 2021-09-14

### Patch Changes

- Fixed dependencies. ([`c4616df`](https://github.com/druxt/druxt.js/commit/c4616df))

## 0.19.0 - 2021-09-13

### Minor Changes

- Moved Vue components out of bundle. ([`21170fb`](https://github.com/druxt/druxt.js/commit/21170fb))

  ⚠ Potential breaking change

  _**Note:** This only effects custom Druxt modules and implementations._

  ```diff
  -import { DruxtRouter } from 'druxt-router'
  +import DruxtRouter from 'druxt-router/dist/components/DruxtRouter.vue'
  ```

### Patch Changes

- Updated dependencies: druxt@0.9.0.

## 0.18.1 - 2021-04-28

### Patch Changes

- Added `hid` to canonical meta tag.
- Fixed issue with metatags.

## 0.18.0 - 2021-02-09

### Minor Changes

- Deprecated client methods in favour of DruxtClient.

## 0.17.3 - 2021-02-02

### Patch Changes

- Fixed issue with querystring and getRedirect().

## 0.17.2 - 2021-01-08

### Patch Changes

- Updated dependencies.

## 0.17.1 - 2020-12-17

### Patch Changes

- Fixed issue with permission check.

## 0.17.0 - 2020-12-04

### Minor Changes

- Added support for DruxtComponentMixin.

## 0.16.1 - 2020-11-14

### Patch Changes

- Updated Nuxt module.
- Updated dependencies.

## 0.16.0 - 2020-08-27

### Minor Changes

- Added documentation.
- Updated dependencies.

## 0.15.0 - 2020-07-12

### Minor Changes

- Added resolved path to router information.
- Added `all` option to getResources.

## 0.14.0 - 2020-07-07

### Minor Changes

- Added support for Drupal JSON:API Params.
- Added addHeaders() method.

## 0.13.0 - 2020-06-30

### Minor Changes

- Added resource index.
- Added support for remapped resources.
- Added getResources method.

## 0.12.0 - 2020-06-13

### Minor Changes

- Added support for customisable endpoint.
- Added type and uuid data.
- Fixed hydration issue.

## 0.11.1 - 2020-06-05

### Patch Changes

- Fixed hydration issue.

## 0.11.0 - 2020-06-05

### Minor Changes

- Added support for additional router types.
- Added support for JSON:API Views routes.

## 0.10.1 - 2020-06-01

### Patch Changes

- Fixed router WSOD error.

## 0.10.0 - 2020-05-17

### Minor Changes

- Added configurable Router component.
- Refactored DruxtRouterEntityMixin.
- Removed support for JSON API Deserializer.

## 0.9.0 - 2020-04-28

### Minor Changes

- Updated module to use shared Druxt configuration.

## 0.8.0 - 2020-03-31

### Minor Changes

- Improved error handling for missing routes.

## 0.7.0 - 2020-03-26

### Minor Changes

- Added getRoute action to Vuex store.
- Refactored Nuxt plugin.

## 0.6.0 - 2020-03-19

### Minor Changes

- Added Axios settings support.

## 0.5.0 - 2020-03-18

### Minor Changes

- Added support for redirects.
- Added support for JSON API resourceName.

## 0.4.2 - 2020-03-13

### Patch Changes

- Fixed various issues.

## 0.4.1 - 2020-03-13

### Patch Changes

- Fixed various issues.

## 0.4.0 - 2020-03-13

### Minor Changes

## 0.3.0 - 2020-03-04

### Minor Changes

## 0.2.2 - 2020-03-03

### Patch Changes

## 0.2.1 - 2020-03-02

### Patch Changes

## 0.2.0 - 2020-02-27

### Minor Changes

## 0.1.0 - 2019-12-04

### Initial release
