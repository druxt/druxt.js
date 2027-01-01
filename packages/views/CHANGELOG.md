# druxt-views

## 1.0.0-rc.0 - 2027-01-01

### Major Changes

- The first stable release, and the last line for Nuxt 2 and Vue 2. ([#1120](https://github.com/druxt/druxt.js/issues/1120), [`0ef3059`](https://github.com/druxt/druxt.js/commit/0ef3059cd59b6d39303d1592c1ab38d7980968b3))

  It is the code of the 0.26 releases under a stable version, with no breaking change from them.

  Every package is now at the same version, and they are released together from here. A breaking change is a major release from now on, where it was a minor before 1.0.0.

  A module with a 0.x range of `druxt` as a peer dependency needs a release that accepts 1.x.

### Patch Changes

- A server-rendered view asks Drupal again after `druxt/clearCache` when the store has different results from the ones on the page. ([#1226](https://github.com/druxt/druxt.js/issues/1226), [`52bd17b`](https://github.com/druxt/druxt.js/commit/52bd17bdd68f44f7e19f6aee6a5f0be512c515a4))

  The old rows were still on the page after a clear, such as on a sign-out.

- A views block keeps its content on a full static site when a visitor leaves a page and comes back. ([#1210](https://github.com/druxt/druxt.js/issues/1210), [`1d8dd5e`](https://github.com/druxt/druxt.js/commit/1d8dd5e6b8f01dc7f422bff33355a48c2d78975a))

  The block could take the data of another views block on the page. It then disappeared, with a "Cannot convert undefined or null to object" error.

- Updated dependencies: druxt@1.0.0-rc.0, druxt-blocks@1.0.0-rc.0, druxt-entity@1.0.0-rc.0, druxt-router@1.0.0-rc.0.

## 0.24.0 - 2026-12-22

### Minor Changes

- The built files include source maps, and a debugger attached to a Nuxt build or server steps through the original source. ([#1070](https://github.com/druxt/druxt.js/issues/1070), [`113ecdd`](https://github.com/druxt/druxt.js/commit/113ecdd324a9f4432089b6e9f7e164b158eecc7e))

  By default, VS Code doesn't read source maps inside `node_modules`. To use them in a site, add `"resolveSourceMapLocations": ["${workspaceFolder}/**"]` to the launch configuration. The maps add about 0.8 MB to the installed packages and nothing to what a browser downloads.

- A view fetches its results again after `druxt/clearCache` or a flush of the results it shows, and keeps its rows on the page while it fetches. ([#1019](https://github.com/druxt/druxt.js/issues/1019), [`ea59309`](https://github.com/druxt/druxt.js/commit/ea5930941df1aa2c823c82ca950f92f6498befbc))

  Signing out shows the results an anonymous visitor gets.

  Flushing one language or one query with `druxt/views/flushResults` removes those results from the store. Earlier releases answered a flushed query from the store with empty results.

- **Breaking:** A view writes its exposed filters, page and sort to the URL query as they change, and a reload or a shared link shows the same results. ([#1043](https://github.com/druxt/druxt.js/issues/1043), [`44dbf81`](https://github.com/druxt/druxt.js/commit/44dbf81c11c9755be50730465a4985c948dbe32b))

  A filter change doesn't add a browser history entry. The pager's and the sorts' links add one. On a page with several views, give each view's pager its own ID in Drupal. Views with the same exposed filter identifier still share its value.

  To keep a view out of the URL, pass it `:settings="{ route: false }"`, or set `druxt.views.route: false` in `nuxt.config.js` for every view. A view with the setting off still reads the URL when it opens. The module sets `router.stringifyQuery`, unless the site sets its own, so filters read as `?filter[difficulty]=easy`.

### Patch Changes

- A view, entity, block or menu shows the new language after a client-side language switch that comes while the previous fetch is still running. ([#940](https://github.com/druxt/druxt.js/issues/940), [`2651ff7`](https://github.com/druxt/druxt.js/commit/2651ff765ebc324cc868e4f7bb4db495e9fa8959))

  A site with a patch that adds a `lang` watcher to `DruxtView` (druxt-views) or `DruxtEntity` (druxt-entity) can drop it.

- Reword the source comments and API reference text written for this release. ([#1145](https://github.com/druxt/druxt.js/issues/1145), [`fa66385`](https://github.com/druxt/druxt.js/commit/fa663857d07174a03f20f36dd8408c06cc6e54bc))

  The packages behave as before.

- A view shows the results for its latest filter, page or sort when two changes come within Nuxt's `fetchDelay`, 200ms by default. ([#1135](https://github.com/druxt/druxt.js/issues/1135), [`4e01da1`](https://github.com/druxt/druxt.js/commit/4e01da1580ce90551d24f49c907c3357664a1a68))

  The second change was never requested, and the view showed the new filter or page over the old results.

- An empty exposed filter value, such as `?filter[difficulty]=` in the URL or `''` from a filter component, no longer filters the view. ([#1187](https://github.com/druxt/druxt.js/issues/1187), [`0ad1ede`](https://github.com/druxt/druxt.js/commit/0ad1ede889adbbaf2f203a2d139817e0a29e54b3)) Thanks [@zzoraemon043](https://github.com/zzoraemon043).

  `DruxtView` leaves it out of the request to Drupal, as "- Any -" does on a view Drupal renders, so filter components no longer need to change an empty value to `undefined`.

- A view whose results request fails no longer logs a Vue warning about the pager's `resource` prop on every render. ([#1085](https://github.com/druxt/druxt.js/issues/1085), [`e610a97`](https://github.com/druxt/druxt.js/commit/e610a97437803f0b9c94c888ed776d67ba866d76))
- A view pages when its pager ID in Drupal isn't 0. ([#1049](https://github.com/druxt/druxt.js/issues/1049), [`44dbf81`](https://github.com/druxt/druxt.js/commit/44dbf81c11c9755be50730465a4985c948dbe32b))

  The view and its pager read and write the page at the pager's place in `page`, such as `page=0,2` for page 2 of pager 1.

- A pager or sorts wrapper component gets the `route` setting as a prop. ([#1154](https://github.com/druxt/druxt.js/issues/1154), [`79afa1b`](https://github.com/druxt/druxt.js/commit/79afa1b4dee6377f794fb6934762c038a4bd6cdf))

  A wrapper renders links when `route` is `true`, and sets the value itself when it is `false`:

  ```vue
  <NuxtLink
    v-if="route"
    :to="{ query: { ...$route.query, sort: sort.id } }"
  >{{ sort.expose.label }}</NuxtLink>
  <button v-else type="button" @click="model = sort.id">{{ sort.expose.label }}</button>
  ```

  `DruxtViewsPager` and `DruxtViewsSorts` used without a `DruxtView` also take their value from the URL a link opens, and emit `input`.

- Updated dependencies: druxt-blocks@0.19.0, druxt@0.26.0, druxt-entity@0.30.0, druxt-router@0.33.0.

## 0.23.2 - 2026-11-22

### Patch Changes

- `druxt` needs axios 0.35.0 or later, the version `druxt-blocks` and `druxt-views` now install. ([#1029](https://github.com/druxt/druxt.js/issues/1029), [`ce4f9d4`](https://github.com/druxt/druxt.js/commit/ce4f9d4fa45f9bd19f1ce79be809b7dc4c72e331))

  A site that pins axios 0.34.0 should move to 0.35.0, so its bundle holds one copy.

- An empty string passed as the `value` of a module, a field or an exposed Views filter stays an empty string. Before, Vue read it as `true`. ([#1037](https://github.com/druxt/druxt.js/issues/1037), [`37a7d7e`](https://github.com/druxt/druxt.js/commit/37a7d7e85927749c943e3dd0849b86354d4570f8))

  A custom field component that emits `''` now passes `''` to its parent, where it used to arrive as `undefined`. Code that checks for `undefined` to spot a cleared field should check for `''` too. Druxt's built-in text input still sends `undefined`.

- Changing an exposed filter on a later page of a view goes back to the first page, as a Drupal-rendered view does. Before, it asked for the same page of the filtered results, which was often empty. ([#1032](https://github.com/druxt/druxt.js/issues/1032), [`0dbf7f6`](https://github.com/druxt/druxt.js/commit/0dbf7f60dcbe24d3a24c7f211995f855d3b6766c))

  A view opened with `page`, `filter` or `sort` in the URL keeps those keys up to date without adding to the browser history, and drops `page` when a filter changes. A key that wasn't in the URL when the view opened isn't added, so that choice is lost on reload. Views on one page share these keys, and a second view keeps its own values until the page reloads.

- Updated dependencies: druxt@0.25.2, druxt-blocks@0.18.2, druxt-entity@0.29.2.

## 0.23.1 - 2026-11-01

### Patch Changes

- Generated Storybook stories compile when a Drupal label, title or description contains a quote mark or a backslash. ([#905](https://github.com/druxt/druxt.js/issues/905), [`2c3ccf0`](https://github.com/druxt/druxt.js/commit/2c3ccf01bd31df7b01a678c884f75e3fd161ae06))

  Text such as "The documentation's sections" stopped Storybook compiling the story. Text reworded in Drupal to avoid the error can be changed back.

- Updated dependencies: druxt@0.25.1, druxt-router@0.32.1, druxt-blocks@0.18.1, druxt-entity@0.29.1.

## 0.23.0 - 2026-10-23

### Minor Changes

- `vue` and `vuex` are now peer dependencies, so the packages use the site's own copy. A second copy stopped Nuxt at startup with a version mismatch. ([#875](https://github.com/druxt/druxt.js/issues/875), [`46e77f7`](https://github.com/druxt/druxt.js/commit/46e77f7adc61e35d5a4c43595ca2ba8b647f17cb))

### Patch Changes

- Uses axios 0.34.0, the current 0.x release. ([#923](https://github.com/druxt/druxt.js/issues/923), [`6998f56`](https://github.com/druxt/druxt.js/commit/6998f56d9d18abf0ea7d9d308366d79b7b938b80))
- Components no longer flicker or fetch their data again on the first load of a production build. Remove any `components:extend` hook added to work around it. ([#854](https://github.com/druxt/druxt.js/issues/854), [`8b47d6f`](https://github.com/druxt/druxt.js/commit/8b47d6f9a446405a5aa9dd619cbd2cdc8b7f05f8))
- View results fetched across a flush are no longer stored. ([#885](https://github.com/druxt/druxt.js/issues/885), [`75b3768`](https://github.com/druxt/druxt.js/commit/75b37680976671879b03eaf2eb046d799456f5ef))
- Each package exports its `package.json`, so `require('druxt/package.json')` works. ([#835](https://github.com/druxt/druxt.js/issues/835), [`14dca08`](https://github.com/druxt/druxt.js/commit/14dca0820203f9b1e7bec186f47f379cc245375f))
- Modules require the current `druxt` and `druxt-router`, where some still required versions from 2023, so a site no longer installs an older copy of either beside its own. ([#698](https://github.com/druxt/druxt.js/issues/698), [`a1d6708`](https://github.com/druxt/druxt.js/commit/a1d6708030851bfbde74a1986e4f4cd918793917))
- Themes built on the menu, breadcrumb and views mixins no longer render module data as HTML attributes, such as `value="[object Object]"` or `langcode="en"`. A theme that read `value` or `langcode` from `$attrs` reads it from the prop. ([#945](https://github.com/druxt/druxt.js/issues/945), [`15ed58f`](https://github.com/druxt/druxt.js/commit/15ed58fff66205e0216b988e636b1c4904ef3de6))
- Package READMEs show their banner on npm. ([#863](https://github.com/druxt/druxt.js/issues/863), [`d963bcb`](https://github.com/druxt/druxt.js/commit/d963bcb01735d539fb29deb436ab65ef875f2b1e))
- A `bypassCache` view query goes past druxt 0.25.0's server cache as well as the store, so a refreshed view comes from Drupal. ([#639](https://github.com/druxt/druxt.js/issues/639), [`80a84d9`](https://github.com/druxt/druxt.js/commit/80a84d9ece6177035eba0e0e6a9a4c1ff2fa8807))
- View attachments use their intended `ref` name. Only code reading `this.$refs` on a `DruxtView` is affected. ([#758](https://github.com/druxt/druxt.js/issues/758), [`7d560a6`](https://github.com/druxt/druxt.js/commit/7d560a67116d333dca9329557364e518e9e602cc))
- Updated dependencies: druxt-blocks@0.18.0, druxt@0.25.0, druxt-entity@0.29.0, druxt-router@0.32.0.

## 0.22.2 - 2023-07-25

### Patch Changes

- Updated dependencies: druxt@0.23.0, druxt-blocks@0.17.3, druxt-entity@0.28.1, druxt-router@0.30.0.

## 0.22.1 - 2023-07-05

### Patch Changes

- Fixed issue with axios dependency. ([`400e4f8`](https://github.com/druxt/druxt.js/commit/400e4f8f))
- Updated dependencies: druxt-blocks@0.17.2.

## 0.22.0 - 2023-07-05

### Minor Changes

- Added druxt/views/flushResults mutation. ([#639](https://github.com/druxt/druxt.js/issues/639), [`41cab3a`](https://github.com/druxt/druxt.js/commit/41cab3a0))
- Added bypassCache option to druxt/views/getResults action. ([#639](https://github.com/druxt/druxt.js/issues/639), [`41cab3a`](https://github.com/druxt/druxt.js/commit/41cab3a0))
- Added bypassCache druxt setting to DruxtView component. ([#639](https://github.com/druxt/druxt.js/issues/639), [`41cab3a`](https://github.com/druxt/druxt.js/commit/41cab3a0))

### Patch Changes

- Updated dependencies: druxt@0.22.0, druxt-entity@0.28.0, druxt-blocks@0.17.1, druxt-router@0.29.1.

## 0.21.0 - 2022-11-03

### Minor Changes

- Updated components to support the DruxtDevelTemplate tool. ([#578](https://github.com/druxt/druxt.js/issues/578), [`f6b4a66`](https://github.com/druxt/druxt.js/commit/f6b4a664))

### Patch Changes

- Updated dependencies: druxt-entity@0.27.0, druxt@0.21.0, druxt-router@0.29.0, druxt-blocks@0.17.0.

## 0.20.0 - 2022-08-12

### Minor Changes

- Added watch for 'arguments' prop. ([`2f2a7cc`](https://github.com/druxt/druxt.js/commit/2f2a7cce))

### Patch Changes

- Added DruxtModule props to component module stories. ([`fc811db`](https://github.com/druxt/druxt.js/commit/fc811db3))
- Updated dependencies: druxt-router@0.28.0, druxt-blocks@0.16.3, druxt-entity@0.26.0, druxt@0.20.0.

## 0.19.1 - 2022-07-08

### Patch Changes

- Fixed undefined errors in DruxtView watch methods. ([`ffd9d54`](https://github.com/druxt/druxt.js/commit/ffd9d542))
- Fixed support for nuxt/storybook. ([`45e14b8`](https://github.com/druxt/druxt.js/commit/45e14b84))
- Updated dependencies: druxt@0.19.3, druxt-entity@0.25.1, druxt-blocks@0.16.2, druxt-router@0.27.4.

## 0.19.0 - 2022-05-23

### Minor Changes

- Added langcode and prefix support to DruxtView component and Vuex store. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))

  ⚠ Potential breaking change

  ```diff
  - $store.state['druxt/views'].results.frontpage.page_1
  + $store.state['druxt/views'].results.frontpage.page_1[undefined]
  + $store.state['druxt/views'].results.frontpage.page_1.en
  + $store.state['druxt/views'].results.frontpage.page_1.es
  ```

- Added langcode to component mixins. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))
- Added multilingual support to Views block components. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))

### Patch Changes

- Updated dependencies: druxt@0.19.0, druxt-router@0.27.0, druxt-blocks@0.16.0, druxt-entity@0.25.0.

## 0.18.2 - 2022-04-14

### Patch Changes

- Fixed available component options. ([`c6d7c83`](https://github.com/druxt/druxt.js/commit/c6d7c83))
- Updated drupal-jsonapi-params to 2.0.0. ([`540afca`](https://github.com/druxt/druxt.js/commit/540afca))
- Updated dependencies: druxt-blocks@0.15.2, druxt@0.18.2, druxt-entity@0.24.3.

## 0.18.1 - 2022-02-23

### Patch Changes

- Added support for the @nuxtjs/axios module. ([#63](https://github.com/druxt/druxt.js/issues/63), [`e3d5238`](https://github.com/druxt/druxt.js/commit/e3d5238c))
- Updated dependencies: druxt@0.18.0, druxt-blocks@0.15.1, druxt-entity@0.24.2, druxt-router@0.26.1.

## 0.18.0 - 2022-02-07

### Minor Changes

- Improved DruxtView storybook stories and documentation. ([#249](https://github.com/druxt/druxt.js/issues/249), [`b79701c`](https://github.com/druxt/druxt.js/commit/b79701c))

### Patch Changes

- Fixed errors in storybook. ([#249](https://github.com/druxt/druxt.js/issues/249), [`d7e92b2`](https://github.com/druxt/druxt.js/commit/d7e92b2))
- Updated dependencies: druxt-router@0.26.0, druxt-blocks@0.15.0, druxt@0.17.0, druxt-entity@0.24.0.

## 0.17.2 - 2022-01-12

### Patch Changes

- Updated dependencies: druxt-entity@0.23.0, druxt-blocks@0.14.5.

## 0.17.1 - 2021-12-30

### Patch Changes

- Updated dependencies: druxt@0.16.0, druxt-entity@0.22.0, druxt-router@0.25.0, druxt-blocks@0.14.4.

## 0.17.0 - 2021-12-11

### Minor Changes

- Fixed DruxtViewsFilter render method. ([`7709ece`](https://github.com/druxt/druxt.js/commit/7709ece))

  ⚠ Potential breaking change

  _**Note:** This may change the markup of a Druxt View filter component._

### Patch Changes

- Updated dependencies: druxt@0.15.0, druxt-blocks@0.14.3, druxt-entity@0.21.4, druxt-router@0.24.2.

## 0.16.2 - 2021-12-04

### Patch Changes

- Updated dependencies: druxt@0.14.0, druxt-blocks@0.14.2, druxt-entity@0.21.3, druxt-router@0.24.1.

## 0.16.1 - 2021-11-24

### Patch Changes

- Updated dependencies: druxt-router@0.24.0, druxt-blocks@0.14.1, druxt-entity@0.21.2.

## 0.16.0 - 2021-11-10

### Minor Changes

- Added API Proxy support. ([#362](https://github.com/druxt/druxt.js/issues/362), [`77ab204`](https://github.com/druxt/druxt.js/commit/77ab204c))
- Refactored DruxtModule fetch hooks. ([`e7b1533`](https://github.com/druxt/druxt.js/commit/e7b1533))

### Patch Changes

- Fixed issue with undefined wrapper in DruxtViewsFilter. ([`d80f5d4`](https://github.com/druxt/druxt.js/commit/d80f5d4))
- Updated dependencies: druxt-entity@0.21.0, druxt-blocks@0.14.0, druxt@0.13.0, druxt-router@0.23.0.

## 0.15.0 - 2021-10-10

### Minor Changes

- Added support for Contextual filters (arguments). ([`c769243`](https://github.com/druxt/druxt.js/commit/c769243))

  ```vue
  <DruxtView :arguments="[1, 2, 3]" displayid="block_1" view-id="articles_aside" />
  ```

### Patch Changes

- Updated dependencies: druxt@0.12.0, druxt-router@0.22.0, druxt-entity@0.20.0, druxt-blocks@0.13.1.

## 0.14.1 - 2021-09-29

### Patch Changes

- Fixed missing templates in package. ([`b9e5839`](https://github.com/druxt/druxt.js/commit/b9e5839))

## 0.14.0 - 2021-09-29

### Minor Changes

- Moved `$druxtViews` plugin settings to `$druxt.settings.views`. ([`dae345e`](https://github.com/druxt/druxt.js/commit/dae345e))
- Added module-level options. ([`dae345e`](https://github.com/druxt/druxt.js/commit/dae345e))
- Updated storybook integration. ([`8d28c18`](https://github.com/druxt/druxt.js/commit/8d28c18))

### Patch Changes

- Fixed errors when no props provided to component. ([`4da7fd3`](https://github.com/druxt/druxt.js/commit/4da7fd3))
- Updated dependencies: druxt-router@0.21.0, druxt-blocks@0.13.0, druxt-entity@0.19.0, druxt@0.11.0.

## 0.13.0 - 2021-09-19

### Minor Changes

- Updated component registration method to use the Nuxt `components:dirs` hook. ([`715e5ef`](https://github.com/druxt/druxt.js/commit/715e5ef))

### Patch Changes

- Fixed path to components in Storybook. ([`49454cb`](https://github.com/druxt/druxt.js/commit/49454cb))
- Updated dependencies: druxt-router@0.20.0, druxt-blocks@0.12.0, druxt@0.10.0, druxt-entity@0.18.0.

## 0.12.1 - 2021-09-14

### Patch Changes

- Fixed dependencies. ([`c4616df`](https://github.com/druxt/druxt.js/commit/c4616df))
- Updated dependencies: druxt-blocks@0.11.1, druxt-entity@0.17.1, druxt-router@0.19.1.

## 0.12.0 - 2021-09-13

### Minor Changes

- Moved Vue components out of bundle. ([`21170fb`](https://github.com/druxt/druxt.js/commit/21170fb))

  ⚠ Potential breaking change

  _**Note:** This only effects custom Druxt modules and implementations._

  ```diff
  -import { DruxtView } from 'druxt-views'
  +import DruxtView from 'druxt-views/dist/components/DruxtView.vue'
  ```

### Patch Changes

- Updated dependencies: druxt-blocks@0.11.0, druxt@0.9.0, druxt-entity@0.17.0, druxt-router@0.19.0.

## 0.11.0 - 2021-06-24

### Minor Changes

- Added support for default template injection.

  - For details, see the [Druxt 0.8.0 release notes](/api/packages/druxt/CHANGELOG#080---2021-06-20)

- Added ability to load by UUID or View ID.

## 0.10.0 - 2021-06-17

### Minor Changes

- Added empty content to results slot if no results.

## 0.9.3 - 2021-06-14

### Patch Changes

- Fixed issue with model filter forcing a refresh.

## 0.9.2 - 2021-06-12

### Patch Changes

- Added fetchKey to fix hydration issues.

## 0.9.1 - 2021-04-26

### Patch Changes

- Fixed issue with default view mode value.

## 0.9.0 - 2021-03-22

### Minor Changes

- Added ability to filter JSON:API fields.
- Refactored components to use DruxtModule.
- Fixed issues with Storybook integration.

## 0.8.3 - 2021-03-09

### Patch Changes

- Fixed missing attachment Views.

## 0.8.2 - 2021-03-08

### Patch Changes

- Fixed issues with Storybook integration.

## 0.8.1 - 2021-03-08

### Patch Changes

- Fixed issues with Storybook integration.
- Fixed missing attachments Views.

## 0.8.0 - 2021-03-06

### Minor Changes

- Added Storybook integration.
- Fixed broken View results.

## 0.7.2 - 2021-03-01

### Patch Changes

- Fixed broken View results.

## 0.7.1 - 2021-02-27

### Patch Changes

- Fixed deprecation notice.

## 0.7.0 - 2021-02-22

### Minor Changes

- Refactored module to use DruxtClient/DruxtStore.
- Added pagination.
- Added exposed sorts.
- Added exposed filters.
- Added Views Vuex store.

## 0.6.2 - 2021-01-29

### Patch Changes

- Fixed issue with View display data.

## 0.6.1 - 2021-01-08

### Patch Changes

- Updated dependencies.

## 0.6.0 - 2020-12-04

### Minor Changes

- Added DruxtRouter View component.
- Updated dependencies.

## 0.5.1 - 2020-11-14

### Patch Changes

- Updated dependencies.

## 0.5.0 - 2020-10-19

### Minor Changes

- Added support for DruxtComponentMixin.
- Updated dependencies.

## 0.4.2 - 2020-10-09

### Patch Changes

- Updated attachment_before/after slots.
- Updated dependencies.

## 0.4.1 - 2020-09-28

### Patch Changes

- Added attachment_before/after slots.

## 0.4.0 - 2020-09-01

### Minor Changes

## 0.3.0 - 2020-07-07

### Minor Changes

## 0.2.1 - 2020-06-16

### Patch Changes

## 0.2.0 - 2020-06-13

### Minor Changes

## 0.1.0 - 2020-06-05

### Initial release
