# druxt-menu

## 1.0.0-rc.0 - 2026-12-23

### Major Changes

- The first stable release, and the last line for Nuxt 2 and Vue 2. ([#1120](https://github.com/druxt/druxt.js/issues/1120), [`0ef3059`](https://github.com/druxt/druxt.js/commit/0ef3059cd59b6d39303d1592c1ab38d7980968b3))

  It is the code of the 0.26 releases under a stable version, with no breaking change from them.

  Every package is now at the same version, and they are released together from here. A breaking change is a major release from now on, where it was a minor before 1.0.0.

  A module with a 0.x range of `druxt` as a peer dependency needs a release that accepts 1.x.

### Patch Changes

- Updated dependencies: druxt@1.0.0-rc.0, druxt-blocks@1.0.0-rc.0.

## 0.23.0 - 2026-12-22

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

- **Breaking:** The server cache keeps a response once for each value of the request headers Drupal's `Vary` header names. ([#1017](https://github.com/druxt/druxt.js/issues/1017), [`8065520`](https://github.com/druxt/druxt.js/commit/806552006a594b6bfcfede1aad649afee9b014fa))

  The `cache.vary` option lists request headers that change Drupal's answer when its `Vary` header doesn't name them. A site that picks the language from the browser can set it to `['Accept-Language']`:

  ```js
  export default {
    druxt: {
      cache: { content: true, vary: ['Accept-Language'] },
    },
  }
  ```

  `DruxtClient.processCache()` is deprecated and returns `null`. Fetch with `DruxtClient.get()` and its `cacheArea` option instead, which keeps the responses without `cache.content`.

### Patch Changes

- Reading the deprecated `items` computed property of `DruxtMenu` prints a warning that links to its entry on the deprecations page. ([#1101](https://github.com/druxt/druxt.js/issues/1101), [`4caf0fd`](https://github.com/druxt/druxt.js/commit/4caf0fd669da97140f8b10fad36cffb155d6a661))

  Use `model` instead. Wrapper components and scoped slots still receive `items` and aren't affected.

- A menu item links by its URL, not its Drupal route name. ([#860](https://github.com/druxt/druxt.js/issues/860), [`237a5ce`](https://github.com/druxt/druxt.js/commit/237a5ce90c0dc1848e0a4acdf01e56a2f56a307c))

  A path only the frontend serves, such as `/api`, opens with the frontend router instead of a full reload. `<nolink>`, `<none>` and `<button>` items render their title as text. With `menu.jsonApiMenuItems: false`, links use `link.resolvable_uri` from Drupal 11.4, so they keep their alias and language prefix. Older cores link to the system path. Absolute URLs on the Drupal or frontend host use the frontend router, and links to Drupal files go to Drupal, unless `druxt.proxy.files` serves them.

  A menu link to a Drupal path the frontend doesn't serve, such as an admin page, now 404s in the frontend. Give the frontend a route for it, or move it out of the menu.

- A view, entity, block or menu shows the new language after a client-side language switch that comes while the previous fetch is still running. ([#940](https://github.com/druxt/druxt.js/issues/940), [`2651ff7`](https://github.com/druxt/druxt.js/commit/2651ff765ebc324cc868e4f7bb4db495e9fa8959))

  A site with a patch that adds a `lang` watcher to `DruxtView` (druxt-views) or `DruxtEntity` (druxt-entity) can drop it.

- A mounted menu, block region, block, breadcrumb or router fetches again after `druxt/clearCache`, and shows what it has until the answer arrives. ([#1115](https://github.com/druxt/druxt.js/issues/1115), [`ac8f19e`](https://github.com/druxt/druxt.js/commit/ac8f19e315e3dbdf1495d808b948de1422dbbe67))

  After a sign-out, an editor's menu links, blocks and breadcrumbs no longer stay on the page until a full page load. A menu, breadcrumb or router given its data by `v-model` still never fetches.

- Reword the source comments and API reference text written for this release. ([#1145](https://github.com/druxt/druxt.js/issues/1145), [`fa66385`](https://github.com/druxt/druxt.js/commit/fa663857d07174a03f20f36dd8408c06cc6e54bc))

  The packages behave as before.

- Updated dependencies: druxt-blocks@0.19.0, druxt@0.26.0.

## 0.22.2 - 2026-11-22

### Patch Changes

- Menus get the same credentials check against their own URL, so an interceptor that adds credentials only to menu requests also turns the server cache off. ([#1018](https://github.com/druxt/druxt.js/issues/1018), [`8127f5c`](https://github.com/druxt/druxt.js/commit/8127f5c97ecc600f1bd41420b0dece6d30067e98))
- Updated dependencies: druxt@0.25.2, druxt-blocks@0.18.2.

## 0.22.1 - 2026-11-01

### Patch Changes

- Generated Storybook stories compile when a Drupal label, title or description contains a quote mark or a backslash. ([#905](https://github.com/druxt/druxt.js/issues/905), [`2c3ccf0`](https://github.com/druxt/druxt.js/commit/2c3ccf01bd31df7b01a678c884f75e3fd161ae06))

  Text such as "The documentation's sections" stopped Storybook compiling the story. Text reworded in Drupal to avoid the error can be changed back.

- Updated dependencies: druxt@0.25.1, druxt-blocks@0.18.1.

## 0.22.0 - 2026-10-23

### Minor Changes

- `vue` and `vuex` are now peer dependencies, so the packages use the site's own copy. A second copy stopped Nuxt at startup with a version mismatch. ([#875](https://github.com/druxt/druxt.js/issues/875), [`46e77f7`](https://github.com/druxt/druxt.js/commit/46e77f7adc61e35d5a4c43595ca2ba8b647f17cb))

### Patch Changes

- Components no longer flicker or fetch their data again on the first load of a production build. Remove any `components:extend` hook added to work around it. ([#854](https://github.com/druxt/druxt.js/issues/854), [`8b47d6f`](https://github.com/druxt/druxt.js/commit/8b47d6f9a446405a5aa9dd619cbd2cdc8b7f05f8))
- Each package exports its `package.json`, so `require('druxt/package.json')` works. ([#835](https://github.com/druxt/druxt.js/issues/835), [`14dca08`](https://github.com/druxt/druxt.js/commit/14dca0820203f9b1e7bec186f47f379cc245375f))
- Modules require the current `druxt` and `druxt-router`, where some still required versions from 2023, so a site no longer installs an older copy of either beside its own. ([#698](https://github.com/druxt/druxt.js/issues/698), [`a1d6708`](https://github.com/druxt/druxt.js/commit/a1d6708030851bfbde74a1986e4f4cd918793917))
- A menu no longer renders empty when the store is flushed while it loads. `druxtMenu/get` fetches it again, and returns the menu items it stored. ([#899](https://github.com/druxt/druxt.js/issues/899), [`599c870`](https://github.com/druxt/druxt.js/commit/599c8707d4f86d8b736c7db8237afdfc57409671))
- A menu now renders empty instead of throwing `collection.data is not iterable` when the backend's JSON:API index has no `menu_link_content--menu_link_content` resource. ([#878](https://github.com/druxt/druxt.js/issues/878), [`0a7f430`](https://github.com/druxt/druxt.js/commit/0a7f430df0692656032fb658d5e04e9668578cc2))
- With `proxy.api`, browser menu requests go through the Nuxt proxy, as other Druxt requests do. ([#892](https://github.com/druxt/druxt.js/issues/892), [`c4867af`](https://github.com/druxt/druxt.js/commit/c4867af5f6cbf67e969b3b6270ffef6e4105e6f2))
- Themes built on the menu, breadcrumb and views mixins no longer render module data as HTML attributes, such as `value="[object Object]"` or `langcode="en"`. A theme that read `value` or `langcode` from `$attrs` reads it from the prop. ([#945](https://github.com/druxt/druxt.js/issues/945), [`15ed58f`](https://github.com/druxt/druxt.js/commit/15ed58fff66205e0216b988e636b1c4904ef3de6))
- Package READMEs show their banner on npm. ([#863](https://github.com/druxt/druxt.js/issues/863), [`d963bcb`](https://github.com/druxt/druxt.js/commit/d963bcb01735d539fb29deb436ab65ef875f2b1e))
- Menus are kept between server requests by druxt 0.25.0's process cache. ([#848](https://github.com/druxt/druxt.js/issues/848), [`a47115e`](https://github.com/druxt/druxt.js/commit/a47115e1e22283073fe9fe2ecadba7f132a764dc))
- Requests for one menu that build the same query share a fetch, and the plugin reuses the site's `$druxt` client when it has one. ([#843](https://github.com/druxt/druxt.js/issues/843), [`43ddd7b`](https://github.com/druxt/druxt.js/commit/43ddd7b7b59be0a76fd98a715857fd64f60be9b4))
- A menu the store already holds is no longer fetched again, so a menu mounted in the browser renders without a request. Clearing the cache, or a login or logout in the browser, makes the next call fetch. ([#838](https://github.com/druxt/druxt.js/issues/838), [`7367b77`](https://github.com/druxt/druxt.js/commit/7367b77d2ec3d894b0fc5f63d6f637bfb708cb70))
- Updated dependencies: druxt-blocks@0.18.0, druxt@0.25.0.

## 0.21.0 - 2024-01-08

### Minor Changes

- Added the druxtMenu/flushEntities Vuex mutation, so cached menus can be flushed, for example on logout. ([#684](https://github.com/druxt/druxt.js/issues/684), [`26b1bc6`](https://github.com/druxt/druxt.js/commit/26b1bc6f))

## 0.20.0 - 2023-11-08

### Minor Changes

- Fixed menus not updating with authenticated links when logged in on a statically generated site. ([#679](https://github.com/druxt/druxt.js/issues/679), [`6298025`](https://github.com/druxt/druxt.js/commit/62980259))

## 0.19.3 - 2023-11-02

### Patch Changes

- Added Nuxt Auth Axios instance to the DruxtMenu plugin to ensure correct results are provided when authenticated. ([#679](https://github.com/druxt/druxt.js/issues/679))

## 0.19.2 - 2023-07-25

### Patch Changes

- Updated dependencies: druxt@0.24.0.

## 0.19.1 - 2023-07-05

### Patch Changes

- Updated dependencies: druxt@0.22.0, druxt-blocks@0.17.1.

## 0.19.0 - 2022-11-03

### Minor Changes

- Updated components to support the DruxtDevelTemplate tool. ([#578](https://github.com/druxt/druxt.js/issues/578), [`f6b4a66`](https://github.com/druxt/druxt.js/commit/f6b4a664))

### Patch Changes

- Updated dependencies: druxt@0.21.0, druxt-blocks@0.17.0.

## 0.18.0 - 2022-08-12

### Minor Changes

- Changed the default menu data source to the JSON:API Menu Items module, which covers the system and plugin menus that core JSON:API menu items cannot provide; set `menu.jsonApiMenuItems: false` for the old behaviour. ([#539](https://github.com/druxt/druxt.js/issues/539), [`3330187`](https://github.com/druxt/druxt.js/commit/33301873))
- Enabled dependencies when only using Nuxt druxt-menu module. ([`54c8ece`](https://github.com/druxt/druxt.js/commit/54c8ece3))

### Patch Changes

- Added DruxtModule props to component module stories. ([`fc811db`](https://github.com/druxt/druxt.js/commit/fc811db3))
- Updated dependencies: druxt-blocks@0.16.3, druxt@0.20.0.

## 0.17.1 - 2022-07-08

### Patch Changes

- Fixed support for nuxt/storybook. ([`45e14b8`](https://github.com/druxt/druxt.js/commit/45e14b84))
- Updated dependencies: druxt@0.19.3, druxt-blocks@0.16.2.

## 0.17.0 - 2022-05-23

### Minor Changes

- Added multilingual support to the DruxtMenu component. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))

  example:

  ```jsx
  <DruxtMenu name="main" langcode="es" />
  ```

- Added langcode to component mixins. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))
- Added multilingual support to Block components. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))

### Patch Changes

- Updated dependencies: druxt@0.19.0, druxt-blocks@0.16.0.

## 0.16.3 - 2022-04-14

### Patch Changes

- Updated drupal-jsonapi-params to 2.0.0. ([`540afca`](https://github.com/druxt/druxt.js/commit/540afca))
- Updated dependencies: druxt-blocks@0.15.2, druxt@0.18.2.

## 0.16.2 - 2022-03-17

### Patch Changes

- Fixed external menu links. ([`35f439e`](https://github.com/druxt/druxt.js/commit/35f439e))
- Updated dependencies: druxt@0.18.1.

## 0.16.1 - 2022-02-23

### Patch Changes

- Updated dependencies: druxt@0.18.0, druxt-blocks@0.15.1.

## 0.16.0 - 2022-02-07

### Minor Changes

- Improved DruxtMenu storybook stories and documentation. ([#249](https://github.com/druxt/druxt.js/issues/249), [`b79701c`](https://github.com/druxt/druxt.js/commit/b79701c))

### Patch Changes

- Updated dependencies: druxt-blocks@0.15.0, druxt@0.17.0.

## 0.15.3 - 2021-12-30

### Patch Changes

- Updated dependencies: druxt@0.16.0, druxt-blocks@0.14.4.

## 0.15.2 - 2021-12-11

### Patch Changes

- Updated dependencies: druxt@0.15.0, druxt-blocks@0.14.3.

## 0.15.1 - 2021-12-04

### Patch Changes

- Updated dependencies: druxt@0.14.0, druxt-blocks@0.14.2.

## 0.15.0 - 2021-11-10

### Minor Changes

- Added API Proxy support. ([#362](https://github.com/druxt/druxt.js/issues/362), [`77ab204`](https://github.com/druxt/druxt.js/commit/77ab204c))
- Refactored DruxtModule fetch hooks. ([`e7b1533`](https://github.com/druxt/druxt.js/commit/e7b1533))

### Patch Changes

- Updated dependencies: druxt-blocks@0.14.0, druxt@0.13.0.

## 0.14.3 - 2021-10-13

- Republish of 0.14.2; no package changes.

## 0.14.2 - 2021-10-13

### Patch Changes

- Removed debug code. ([`631598d`](https://github.com/druxt/druxt.js/commit/631598d))

## 0.14.1 - 2021-10-10

### Patch Changes

- Fixed bug when menu endpoint fails. ([`ee15810`](https://github.com/druxt/druxt.js/commit/ee15810))
- Updated dependencies: druxt@0.12.0, druxt-blocks@0.13.1.

## 0.14.0 - 2021-09-29

### Minor Changes

- Added module-level options. ([`dae345e`](https://github.com/druxt/druxt.js/commit/dae345e))
- Updated storybook integration. ([`8d28c18`](https://github.com/druxt/druxt.js/commit/8d28c18))

### Patch Changes

- Updated dependencies: druxt-blocks@0.13.0, druxt@0.11.0.

## 0.13.0 - 2021-09-19

### Minor Changes

- Updated component registration method to use the Nuxt `components:dirs` hook. ([`715e5ef`](https://github.com/druxt/druxt.js/commit/715e5ef))

### Patch Changes

- Fixed path to components in Storybook. ([`49454cb`](https://github.com/druxt/druxt.js/commit/49454cb))
- Updated dependencies: druxt-blocks@0.12.0, druxt@0.10.0.

## 0.12.1 - 2021-09-14

### Patch Changes

- Fixed dependencies. ([`c4616df`](https://github.com/druxt/druxt.js/commit/c4616df))
- Updated dependencies: druxt-blocks@0.11.1.

## 0.12.0 - 2021-09-13

### Minor Changes

- Moved Vue components out of bundle. ([`21170fb`](https://github.com/druxt/druxt.js/commit/21170fb))

  ⚠ Potential breaking change

  _**Note:** This only effects custom Druxt modules and implementations._

  ```diff
  -import { DruxtMenu } from 'druxt-menu'
  +import DruxtMenu from 'druxt-menu/dist/components/DruxtMenu.vue'
  ```

### Patch Changes

- Updated dependencies: druxt-blocks@0.11.0, druxt@0.9.0.

## 0.11.0 - 2021-07-07

### Minor Changes

- Added support for default template injection.

  - For details, see the [Druxt 0.8.0 release notes](/api/packages/druxt/CHANGELOG#080---2021-06-20)

- Added support for v-model.
- Updated dependencies.

## 0.10.3 - 2021-06-12

### Patch Changes

- Added fetchKey to fix hydration issue.

## 0.10.2 - 2021-06-03

### Patch Changes

- Fixed hydration issue.

## 0.10.1 - 2021-05-11

### Patch Changes

- Added parentId prop.
- Fixed issue with missing \$attrs / propsData.

## 0.10.0 - 2021-05-09

### Minor Changes

- Refactored DruxtMenu component for DruxtModule.
- Added ability to filter JSON:API fields.

## 0.9.0 - 2021-03-07

### Minor Changes

- Added Storybook integration.
- Fixed bug with parent template.

## 0.8.0 - 2021-02-27

### Minor Changes

- Added support for DruxtClient and DruxtStore.

## 0.7.0 - 2021-01-14

### Minor Changes

- Added [DruxtMenuMixin](/api/packages/menu/mixins/menu).

## 0.6.2 - 2021-01-07

### Patch Changes

- Updated dependencies.

## 0.6.1 - 2020-11-15

### Patch Changes

- Updated dependencies.

## 0.6.0 - 2020-11-14

### Minor Changes

- Updated DruxtMenu for Druxt component system.
- Added \$attrs passthrough.

## 0.5.0 - 2020-09-17

### Minor Changes

- Improved support for JSON:API Menu Item subtrees.
- Updated dependencies.

## 0.4.0 - 2020-09-07

### Minor Changes

## 0.3.0 - 2020-07-12

### Minor Changes

## 0.2.0 - 2020-06-14

### Minor Changes

## 0.1.1 - 2020-04-28

### Patch Changes

## 0.1.0 - 2020-04-28

### Initial release
