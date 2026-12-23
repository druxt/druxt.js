# druxt-blocks

## 1.0.0-rc.0 - 2026-12-23

### Major Changes

- The first stable release, and the last line for Nuxt 2 and Vue 2. ([#1120](https://github.com/druxt/druxt.js/issues/1120), [`0ef3059`](https://github.com/druxt/druxt.js/commit/0ef3059cd59b6d39303d1592c1ab38d7980968b3))

  It is the code of the 0.26 releases under a stable version, with no breaking change from them.

  Every package is now at the same version, and they are released together from here. A breaking change is a major release from now on, where it was a minor before 1.0.0.

  A module with a 0.x range of `druxt` as a peer dependency needs a release that accepts 1.x.

### Patch Changes

- Updated dependencies: druxt@1.0.0-rc.0.

## 0.19.0 - 2026-12-22

### Minor Changes

- The built files include source maps, and a debugger attached to a Nuxt build or server steps through the original source. ([#1070](https://github.com/druxt/druxt.js/issues/1070), [`113ecdd`](https://github.com/druxt/druxt.js/commit/113ecdd324a9f4432089b6e9f7e164b158eecc7e))

  By default, VS Code doesn't read source maps inside `node_modules`. To use them in a site, add `"resolveSourceMapLocations": ["${workspaceFolder}/**"]` to the launch configuration. The maps add about 0.8 MB to the installed packages and nothing to what a browser downloads.

### Patch Changes

- After the page changes language in the browser, `DruxtBlockBlockContent` renders its block in the new language. ([#1152](https://github.com/druxt/druxt.js/issues/1152), [`d2fcadd`](https://github.com/druxt/druxt.js/commit/d2fcadd8307c768dda3005cba285396c5ffdbc16))

  Before, the block didn't render after a switch such as `/en/recipes` to `/es/recipes`, on a site that runs Nuxt as a server or in `nuxt dev`, until the page was reloaded.

- Blocks set to "Hide for the listed pages" no longer appear on those pages, including `<front>`. ([#1162](https://github.com/druxt/druxt.js/issues/1162), [`2ea39dc`](https://github.com/druxt/druxt.js/commit/2ea39dc4aa9576d10994a8730e2139217092a34c)) Thanks [@estmdll](https://github.com/estmdll).

  Paths match regardless of case, so `/recipes/*` matches `/Recipes/soup`.

- A block limited to some pages shows on those pages under a language prefix that isn't the langcode. ([#1154](https://github.com/druxt/druxt.js/issues/1154), [`79afa1b`](https://github.com/druxt/druxt.js/commit/79afa1b4dee6377f794fb6934762c038a4bd6cdf))

  With `prefixes: { es: 'spanish' }`, a block limited to `/recipes` now shows on `/spanish/recipes`. The prefix is matched as a whole path segment.

- A content block shows again after `druxt/clearCache` on a site that sets `druxt.blocks.query.fields`. ([#1160](https://github.com/druxt/druxt.js/issues/1160), [`10893e2`](https://github.com/druxt/druxt.js/commit/10893e253e73aa5bcfde3c048d0466f6ed01d7a5))

  A request for a block now includes the `dependencies` field, and a site can remove it from that option. With a field list, a content block now loads with one request, not two.

- A view, entity, block or menu shows the new language after a client-side language switch that comes while the previous fetch is still running. ([#940](https://github.com/druxt/druxt.js/issues/940), [`2651ff7`](https://github.com/druxt/druxt.js/commit/2651ff765ebc324cc868e4f7bb4db495e9fa8959))

  A site with a patch that adds a `lang` watcher to `DruxtView` (druxt-views) or `DruxtEntity` (druxt-entity) can drop it.

- A mounted menu, block region, block, breadcrumb or router fetches again after `druxt/clearCache`, and shows what it has until the answer arrives. ([#1115](https://github.com/druxt/druxt.js/issues/1115), [`ac8f19e`](https://github.com/druxt/druxt.js/commit/ac8f19e315e3dbdf1495d808b948de1422dbbe67))

  After a sign-out, an editor's menu links, blocks and breadcrumbs no longer stay on the page until a full page load. A menu, breadcrumb or router given its data by `v-model` still never fetches.

- Reword the source comments and API reference text written for this release. ([#1145](https://github.com/druxt/druxt.js/issues/1145), [`fa66385`](https://github.com/druxt/druxt.js/commit/fa663857d07174a03f20f36dd8408c06cc6e54bc))

  The packages behave as before.

- Updated dependencies: druxt@0.26.0.

## 0.18.2 - 2026-11-22

### Patch Changes

- `druxt` needs axios 0.35.0 or later, the version `druxt-blocks` and `druxt-views` now install. ([#1029](https://github.com/druxt/druxt.js/issues/1029), [`ce4f9d4`](https://github.com/druxt/druxt.js/commit/ce4f9d4fa45f9bd19f1ce79be809b7dc4c72e331))

  A site that pins axios 0.34.0 should move to 0.35.0, so its bundle holds one copy.

- Updated dependencies: druxt@0.25.2.

## 0.18.1 - 2026-11-01

### Patch Changes

- Generated Storybook stories compile when a Drupal label, title or description contains a quote mark or a backslash. ([#905](https://github.com/druxt/druxt.js/issues/905), [`2c3ccf0`](https://github.com/druxt/druxt.js/commit/2c3ccf01bd31df7b01a678c884f75e3fd161ae06))

  Text such as "The documentation's sections" stopped Storybook compiling the story. Text reworded in Drupal to avoid the error can be changed back.

- Updated dependencies: druxt@0.25.1.

## 0.18.0 - 2026-10-23

### Minor Changes

- `vue` and `vuex` are now peer dependencies, so the packages use the site's own copy. A second copy stopped Nuxt at startup with a version mismatch. ([#875](https://github.com/druxt/druxt.js/issues/875), [`46e77f7`](https://github.com/druxt/druxt.js/commit/46e77f7adc61e35d5a4c43595ca2ba8b647f17cb))

### Patch Changes

- Uses axios 0.34.0, the current 0.x release. ([#923](https://github.com/druxt/druxt.js/issues/923), [`6998f56`](https://github.com/druxt/druxt.js/commit/6998f56d9d18abf0ea7d9d308366d79b7b938b80))
- A `DruxtBlockBlockContent` block renders nothing while the store has no resource for it, where it threw. A store flush with the block on the page no longer breaks the page. ([#893](https://github.com/druxt/druxt.js/issues/893), [`ad82c1f`](https://github.com/druxt/druxt.js/commit/ad82c1f231765d22148ba2df08bc7ee2ccdbf52c))
- Components no longer flicker or fetch their data again on the first load of a production build. Remove any `components:extend` hook added to work around it. ([#854](https://github.com/druxt/druxt.js/issues/854), [`8b47d6f`](https://github.com/druxt/druxt.js/commit/8b47d6f9a446405a5aa9dd619cbd2cdc8b7f05f8))
- Each package exports its `package.json`, so `require('druxt/package.json')` works. ([#835](https://github.com/druxt/druxt.js/issues/835), [`14dca08`](https://github.com/druxt/druxt.js/commit/14dca0820203f9b1e7bec186f47f379cc245375f))
- Modules require the current `druxt` and `druxt-router`, where some still required versions from 2023, so a site no longer installs an older copy of either beside its own. ([#698](https://github.com/druxt/druxt.js/issues/698), [`a1d6708`](https://github.com/druxt/druxt.js/commit/a1d6708030851bfbde74a1986e4f4cd918793917))
- Package READMEs show their banner on npm. ([#863](https://github.com/druxt/druxt.js/issues/863), [`d963bcb`](https://github.com/druxt/druxt.js/commit/d963bcb01735d539fb29deb436ab65ef875f2b1e))
- Updated dependencies: druxt@0.25.0.

## 0.17.3 - 2023-07-25

### Patch Changes

- Updated dependencies: druxt@0.23.0, druxt-entity@0.28.1, druxt-router@0.30.0.

## 0.17.2 - 2023-07-05

### Patch Changes

- Fixed issue with axios dependency. ([`400e4f8`](https://github.com/druxt/druxt.js/commit/400e4f8f))

## 0.17.1 - 2023-07-05

### Patch Changes

- Updated dependencies: druxt@0.22.0, druxt-entity@0.28.0, druxt-router@0.29.1.

## 0.17.0 - 2022-11-03

### Minor Changes

- Added Vue devtools integration. ([#583](https://github.com/druxt/druxt.js/issues/583), [`29905ff`](https://github.com/druxt/druxt.js/commit/29905ff6))
- Updated missing vue component message with DruxtDevelTemplate tool. ([#578](https://github.com/druxt/druxt.js/issues/578), [`f6b4a66`](https://github.com/druxt/druxt.js/commit/f6b4a664))

### Patch Changes

- Updated dependencies: druxt-entity@0.27.0, druxt@0.21.0, druxt-router@0.29.0.

## 0.16.3 - 2022-08-12

### Patch Changes

- Added DruxtModule props to component module stories. ([`fc811db`](https://github.com/druxt/druxt.js/commit/fc811db3))
- Updated dependencies: druxt-router@0.28.0, druxt-entity@0.26.0, druxt@0.20.0.

## 0.16.2 - 2022-07-08

### Patch Changes

- Fixed support for nuxt/storybook. ([`45e14b8`](https://github.com/druxt/druxt.js/commit/45e14b84))
- Updated dependencies: druxt@0.19.3, druxt-entity@0.25.1, druxt-router@0.27.4.

## 0.16.1 - 2022-05-24

### Patch Changes

- Version bump.

## 0.16.0 - 2022-05-23

### Minor Changes

- Added multilingual support to the DruxtBlock and DruxtBlockRegion component. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))

  example:

  ```jsx
  <DruxtBlockRegion name="header" theme="umami" langcode="es" />
  ```

- Added support for multilingual paths in DruxtBlockRegion. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))
- Added langcode to component mixins. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))

### Patch Changes

- Updated dependencies: druxt@0.19.0, druxt-router@0.27.0, druxt-entity@0.25.0.

## 0.15.2 - 2022-04-14

### Patch Changes

- Updated drupal-jsonapi-params to 2.0.0. ([`540afca`](https://github.com/druxt/druxt.js/commit/540afca))
- Updated dependencies: druxt@0.18.2, druxt-entity@0.24.3.

## 0.15.1 - 2022-02-23

### Patch Changes

- Updated dependencies: druxt@0.18.0, druxt-entity@0.24.2, druxt-router@0.26.1.

## 0.15.0 - 2022-02-07

### Minor Changes

- Added detailed debug information for the DruxtBlock component. ([`b79701c`](https://github.com/druxt/druxt.js/commit/b79701c))
- Added watch for `id` and `uuid` to the DruxtBlock component. ([#429](https://github.com/druxt/druxt.js/issues/429), [`1db9584`](https://github.com/druxt/druxt.js/commit/1db9584))
- Improved DruxtBlock and DruxtBlockRegion storybook stories and documentation. ([#249](https://github.com/druxt/druxt.js/issues/249), [`b79701c`](https://github.com/druxt/druxt.js/commit/b79701c))
- Added DruxtBlocksRegionMixin. ([#112](https://github.com/druxt/druxt.js/issues/112), [`6d763ce`](https://github.com/druxt/druxt.js/commit/6d763ce))

  ```js
  import { DruxtBlocksRegionMixin } from 'druxt-blocks'
  export default {
    mixins: [DruxtBlocksRegionMixin],
  }
  ```

- Added watch for `name` and `theme` to the DruxtBlockRegion component. ([#429](https://github.com/druxt/druxt.js/issues/429), [`34d8397`](https://github.com/druxt/druxt.js/commit/34d8397))

### Patch Changes

- Fixed errors in storybook. ([#249](https://github.com/druxt/druxt.js/issues/249), [`d7e92b2`](https://github.com/druxt/druxt.js/commit/d7e92b2))
- Updated dependencies: druxt-router@0.26.0, druxt@0.17.0, druxt-entity@0.24.0.

## 0.14.5 - 2022-01-12

### Patch Changes

- Updated dependencies: druxt-entity@0.23.0.

## 0.14.4 - 2021-12-30

### Patch Changes

- Updated dependencies: druxt@0.16.0, druxt-entity@0.22.0, druxt-router@0.25.0.

## 0.14.3 - 2021-12-11

### Patch Changes

- Updated dependencies: druxt@0.15.0, druxt-entity@0.21.4, druxt-router@0.24.2.

## 0.14.2 - 2021-12-04

### Patch Changes

- Updated dependencies: druxt@0.14.0, druxt-entity@0.21.3, druxt-router@0.24.1.

## 0.14.1 - 2021-11-24

### Patch Changes

- Updated dependencies: druxt-router@0.24.0, druxt-entity@0.21.2.

## 0.14.0 - 2021-11-10

### Minor Changes

- Added API Proxy support. ([#362](https://github.com/druxt/druxt.js/issues/362), [`77ab204`](https://github.com/druxt/druxt.js/commit/77ab204c))
- Refactored DruxtModule fetch hooks. ([`e7b1533`](https://github.com/druxt/druxt.js/commit/e7b1533))

### Patch Changes

- Updated dependencies: druxt-entity@0.21.0, druxt@0.13.0, druxt-router@0.23.0.

## 0.13.1 - 2021-10-10

### Patch Changes

- Updated dependencies: druxt@0.12.0, druxt-router@0.22.0, druxt-entity@0.20.0.

## 0.13.0 - 2021-09-29

### Minor Changes

- Moved `$druxtBlocks` plugin settings to `$druxt.settings.blocks`. ([`dae345e`](https://github.com/druxt/druxt.js/commit/dae345e))
- Added module-level options. ([`dae345e`](https://github.com/druxt/druxt.js/commit/dae345e))
- Updated storybook integration. ([`8d28c18`](https://github.com/druxt/druxt.js/commit/8d28c18))

### Patch Changes

- Updated dependencies: druxt-router@0.21.0, druxt-entity@0.19.0, druxt@0.11.0.

## 0.12.0 - 2021-09-19

### Minor Changes

- Updated component registration method to use the Nuxt `components:dirs` hook. ([`715e5ef`](https://github.com/druxt/druxt.js/commit/715e5ef))
- Updated to use DruxtDebug component. ([`2b8c3f3`](https://github.com/druxt/druxt.js/commit/2b8c3f3))

### Patch Changes

- Fixed path to components in Storybook. ([`49454cb`](https://github.com/druxt/druxt.js/commit/49454cb))
- Updated dependencies: druxt-router@0.20.0, druxt@0.10.0, druxt-entity@0.18.0.

## 0.11.1 - 2021-09-14

### Patch Changes

- Fixed dependencies. ([`c4616df`](https://github.com/druxt/druxt.js/commit/c4616df))
- Updated dependencies: druxt-entity@0.17.1, druxt-router@0.19.1.

## 0.11.0 - 2021-09-13

### Minor Changes

- Moved Vue components out of bundle. ([`21170fb`](https://github.com/druxt/druxt.js/commit/21170fb))

  ⚠ Potential breaking change

  _**Note:** This only effects custom Druxt modules and implementations._

  ```diff
  -import { DruxtBlock } from 'druxt-blocks'
  +import DruxtBlock from 'druxt-blocks/dist/components/DruxtBlock.vue'
  ```

### Patch Changes

- Updated dependencies: druxt@0.9.0, druxt-entity@0.17.0, druxt-router@0.19.0.

## 0.10.0 - 2021-07-06

### Minor Changes

- Added support for default template injection.
  - For details, see the [Druxt 0.8.0 release notes](/api/packages/druxt/CHANGELOG#080---2021-06-20)

## 0.9.2 - 2021-06-16

### Patch Changes

- Additional hydration fixes.

## 0.9.1 - 2021-06-12

### Patch Changes

- Added fetchKey to fix hydration issues.

## 0.9.0 - 2021-06-06

### Minor Changes

- Added ability to load block by Drupal internal ID.
- Added ability to filter block query fields.
- Added Storybook integration.
- Updated DruxtBlock and DruxtBlockRegion to use DruxtModule.
- Updated documentation.

## 0.8.1 - 2021-05-02

### Patch Changes

- Fixed issue with incorrect sorting of blocks in DruxtBlockRegion component.

## 0.8.0 - 2021-02-10

### Minor Changes

- Added support for DruxtClient and DruxtStore.

## 0.7.5 - 2021-01-07

### Patch Changes

- Updated dependencies.

## 0.7.4 - 2020-11-14

### Patch Changes

- Updated dependencies.

## 0.7.3 - 2020-10-25

### Patch Changes

- Fixed class and style binding.

## 0.7.2 - 2020-10-23

### Patch Changes

- Added class and style binding.

## 0.7.1 - 2020-10-17

### Patch Changes

- Fixed issue with Block wrapper.

## 0.7.0 - 2020-10-16

### Minor Changes

- Added DruxtWrapper support to Block and BlockRegion components.
- Removed support for DruxtCommonWrapper (deprecated).

## 0.6.1 - 2020-10-09

### Patch Changes

- Updated dependencies.

## 0.6.0 - 2020-09-08

### Minor Changes

- Added scoped slots per block to BlockRegion component.

  _**Example:** DruxtBlockRegion wrapper component with scoped slots_

  ```vue
  <template>
    <div>
      <slot :name="block_id" />
    </div>
  </template>
  ```

- Added support for DruxtCommonWrapper.

## 0.5.0 - 2020-08-30

### Minor Changes

- Refactored to use Nuxt fetch hook.
- Updated dependencies.

## 0.4.1 - 2020-08-20

### Patch Changes

- Updated dependencies.

## 0.4.0 - 2020-07-09

### Minor Changes

- Added default Page Title block.

## 0.3.0 - 2020-07-07

### Minor Changes

- Added watch to update DruxtBlockRegion data on route change.

## 0.2.0 - 2020-07-02

### Minor Changes

- Added default Block Content entity block.

## 0.1.0 - 2020-07-02

### Initial release
