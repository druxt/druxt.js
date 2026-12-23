# druxt-breadcrumb

## 1.0.0-rc.0 - 2026-12-23

### Major Changes

- The first stable release, and the last line for Nuxt 2 and Vue 2. ([#1120](https://github.com/druxt/druxt.js/issues/1120), [`0ef3059`](https://github.com/druxt/druxt.js/commit/0ef3059cd59b6d39303d1592c1ab38d7980968b3))

  It is the code of the 0.26 releases under a stable version, with no breaking change from them.

  Every package is now at the same version, and they are released together from here. A breaking change is a major release from now on, where it was a minor before 1.0.0.

  A module with a 0.x range of `druxt` as a peer dependency needs a release that accepts 1.x.

### Patch Changes

- Updated dependencies: druxt@1.0.0-rc.0, druxt-blocks@1.0.0-rc.0, druxt-router@1.0.0-rc.0.

## 0.19.0 - 2026-12-22

### Minor Changes

- The built files include source maps, and a debugger attached to a Nuxt build or server steps through the original source. ([#1070](https://github.com/druxt/druxt.js/issues/1070), [`113ecdd`](https://github.com/druxt/druxt.js/commit/113ecdd324a9f4432089b6e9f7e164b158eecc7e))

  By default, VS Code doesn't read source maps inside `node_modules`. To use them in a site, add `"resolveSourceMapLocations": ["${workspaceFolder}/**"]` to the launch configuration. The maps add about 0.8 MB to the installed packages and nothing to what a browser downloads.

### Patch Changes

- A mounted menu, block region, block, breadcrumb or router fetches again after `druxt/clearCache`, and shows what it has until the answer arrives. ([#1115](https://github.com/druxt/druxt.js/issues/1115), [`ac8f19e`](https://github.com/druxt/druxt.js/commit/ac8f19e315e3dbdf1495d808b948de1422dbbe67))

  After a sign-out, an editor's menu links, blocks and breadcrumbs no longer stay on the page until a full page load. A menu, breadcrumb or router given its data by `v-model` still never fetches.

- Reword the source comments and API reference text written for this release. ([#1145](https://github.com/druxt/druxt.js/issues/1145), [`fa66385`](https://github.com/druxt/druxt.js/commit/fa663857d07174a03f20f36dd8408c06cc6e54bc))

  The packages behave as before.

- Updated dependencies: druxt-blocks@0.19.0, druxt@0.26.0, druxt-router@0.33.0.

## 0.18.0 - 2026-10-23

### Minor Changes

- `vue` and `vuex` are now peer dependencies, so the packages use the site's own copy. A second copy stopped Nuxt at startup with a version mismatch. ([#875](https://github.com/druxt/druxt.js/issues/875), [`46e77f7`](https://github.com/druxt/druxt.js/commit/46e77f7adc61e35d5a4c43595ca2ba8b647f17cb))

### Patch Changes

- Components no longer flicker or fetch their data again on the first load of a production build. Remove any `components:extend` hook added to work around it. ([#854](https://github.com/druxt/druxt.js/issues/854), [`8b47d6f`](https://github.com/druxt/druxt.js/commit/8b47d6f9a446405a5aa9dd619cbd2cdc8b7f05f8))
- Each package exports its `package.json`, so `require('druxt/package.json')` works. ([#835](https://github.com/druxt/druxt.js/issues/835), [`14dca08`](https://github.com/druxt/druxt.js/commit/14dca0820203f9b1e7bec186f47f379cc245375f))
- Modules require the current `druxt` and `druxt-router`, where some still required versions from 2023, so a site no longer installs an older copy of either beside its own. ([#698](https://github.com/druxt/druxt.js/issues/698), [`a1d6708`](https://github.com/druxt/druxt.js/commit/a1d6708030851bfbde74a1986e4f4cd918793917))
- Themes built on the menu, breadcrumb and views mixins no longer render module data as HTML attributes, such as `value="[object Object]"` or `langcode="en"`. A theme that read `value` or `langcode` from `$attrs` reads it from the prop. ([#945](https://github.com/druxt/druxt.js/issues/945), [`15ed58f`](https://github.com/druxt/druxt.js/commit/15ed58fff66205e0216b988e636b1c4904ef3de6))
- Package READMEs show their banner on npm. ([#863](https://github.com/druxt/druxt.js/issues/863), [`d963bcb`](https://github.com/druxt/druxt.js/commit/d963bcb01735d539fb29deb436ab65ef875f2b1e))
- Updated dependencies: druxt-blocks@0.18.0, druxt@0.25.0, druxt-router@0.32.0.

## 0.17.2 - 2023-07-25

### Patch Changes

- Updated dependencies: druxt@0.23.0, druxt-blocks@0.17.3, druxt-router@0.30.0.

## 0.17.1 - 2023-07-05

### Patch Changes

- Updated dependencies: druxt@0.22.0, druxt-blocks@0.17.1, druxt-router@0.29.1.

## 0.17.0 - 2022-11-03

### Minor Changes

- Updated component to support the DruxtDevelTemplate tool. ([#578](https://github.com/druxt/druxt.js/issues/578), [`f6b4a66`](https://github.com/druxt/druxt.js/commit/f6b4a664))

### Patch Changes

- Updated dependencies: druxt@0.21.0, druxt-router@0.29.0, druxt-blocks@0.17.0.

## 0.16.0 - 2022-08-12

### Minor Changes

- Enabled dependencies when only using Nuxt druxt-breadcrumb module. ([`54c8ece`](https://github.com/druxt/druxt.js/commit/54c8ece3))
- Fixed issue with multiple Home crumbs on multilingual sites. ([#538](https://github.com/druxt/druxt.js/issues/538), [`fa5164d`](https://github.com/druxt/druxt.js/commit/fa5164d4))

### Patch Changes

- Added DruxtModule props to component module stories. ([`fc811db`](https://github.com/druxt/druxt.js/commit/fc811db3))
- Updated dependencies: druxt-router@0.28.0, druxt-blocks@0.16.3, druxt@0.20.0.

## 0.15.1 - 2022-07-08

### Patch Changes

- Fixed support for nuxt/storybook. ([`45e14b8`](https://github.com/druxt/druxt.js/commit/45e14b84))
- Updated dependencies: druxt@0.19.3, druxt-blocks@0.16.2, druxt-router@0.27.4.

## 0.15.0 - 2022-05-23

### Minor Changes

- Added langcode to component mixins. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))
- Added multilingual support to Breadcrumb Block component. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))
- Removed duplicate Home crumb when using a multilingual backend. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))

### Patch Changes

- Updated dependencies: druxt@0.19.0, druxt-router@0.27.0, druxt-blocks@0.16.0.

## 0.14.1 - 2022-02-23

### Patch Changes

- Updated dependencies: druxt@0.18.0, druxt-blocks@0.15.1, druxt-router@0.26.1.

## 0.14.0 - 2022-02-07

### Minor Changes

- Improved DruxtBreadcrumb storybook stories and documentation. ([#249](https://github.com/druxt/druxt.js/issues/249), [`b79701c`](https://github.com/druxt/druxt.js/commit/b79701c))
- Added path prop to DruxtBreadcrumb component. ([#433](https://github.com/druxt/druxt.js/issues/433), [`0436de4`](https://github.com/druxt/druxt.js/commit/0436de4))

  ```vue
  <DruxtBreadcrumb path="/node/1" />
  ```

- Added watch for `home` and `path` to the DruxtBreadcrumb component. ([#429](https://github.com/druxt/druxt.js/issues/429), [`e2b8500`](https://github.com/druxt/druxt.js/commit/e2b8500))

### Patch Changes

- Updated dependencies: druxt-router@0.26.0, druxt-blocks@0.15.0, druxt@0.17.0.

## 0.13.4 - 2021-12-30

### Patch Changes

- Updated dependencies: druxt@0.16.0, druxt-router@0.25.0, druxt-blocks@0.14.4.

## 0.13.3 - 2021-12-11

### Patch Changes

- Updated dependencies: druxt@0.15.0, druxt-blocks@0.14.3, druxt-router@0.24.2.

## 0.13.2 - 2021-12-04

### Patch Changes

- Updated dependencies: druxt@0.14.0, druxt-blocks@0.14.2, druxt-router@0.24.1.

## 0.13.1 - 2021-11-24

### Patch Changes

- Updated dependencies: druxt-router@0.24.0, druxt-blocks@0.14.1.

## 0.13.0 - 2021-11-10

### Minor Changes

- Refactored DruxtModule fetch hooks. ([`e7b1533`](https://github.com/druxt/druxt.js/commit/e7b1533))

### Patch Changes

- Updated dependencies: druxt-blocks@0.14.0, druxt@0.13.0, druxt-router@0.23.0.

## 0.12.1 - 2021-10-10

### Patch Changes

- Updated dependencies: druxt@0.12.0, druxt-router@0.22.0, druxt-blocks@0.13.1.

## 0.12.0 - 2021-09-29

### Minor Changes

- Updated storybook integration. ([`8d28c18`](https://github.com/druxt/druxt.js/commit/8d28c18))

### Patch Changes

- Fixed error when no crumbs are present. ([`9a1d720`](https://github.com/druxt/druxt.js/commit/9a1d720))
- Removed unused `$druxtBreadcrumb` plugin. ([`dae345e`](https://github.com/druxt/druxt.js/commit/dae345e))
- Updated dependencies: druxt-router@0.21.0, druxt-blocks@0.13.0, druxt@0.11.0.

## 0.11.0 - 2021-09-19

### Minor Changes

- Updated component registration method to use the Nuxt `components:dirs` hook. ([`715e5ef`](https://github.com/druxt/druxt.js/commit/715e5ef))

### Patch Changes

- Updated dependencies: druxt-router@0.20.0, druxt-blocks@0.12.0, druxt@0.10.0.

## 0.10.1 - 2021-09-14

### Patch Changes

- Fixed dependencies. ([`c4616df`](https://github.com/druxt/druxt.js/commit/c4616df))
- Updated dependencies: druxt-blocks@0.11.1, druxt-router@0.19.1.

## 0.10.0 - 2021-09-13

### Minor Changes

- Moved Vue components out of bundle. ([`21170fb`](https://github.com/druxt/druxt.js/commit/21170fb))

  ⚠ Potential breaking change

  _**Note:** This only effects custom Druxt modules and implementations._

  ```diff
  -import { DruxtBreadcrumb } from 'druxt-breadcrumb'
  +import DruxtBreadcrumb from 'druxt-breadcrumb/dist/components/DruxtBreadcrumb.vue'
  ```

### Patch Changes

- Updated dependencies: druxt-blocks@0.11.0, druxt@0.9.0, druxt-router@0.19.0.

## 0.9.0 - 2021-07-06

### Minor Changes

- Added support for default template injection.
  - For details, see the [Druxt 0.8.0 release notes](/api/packages/druxt/CHANGELOG#080---2021-06-20)

## 0.8.0 - 2021-06-07

### Minor Changes

- Updated component to use DruxtModule.

## 0.7.2 - 2021-02-27

### Patch Changes

- Updated dependencies.

## 0.7.1 - 2021-01-07

### Patch Changes

- Updated dependencies.

## 0.7.0 - 2020-11-15

### Minor Changes

- Added support for the Druxt component.

## 0.6.1 - 2020-11-15

### Patch Changes

- Updated dependencies.

## 0.6.0 - 2020-09-03

### Minor Changes

- Refactored module.

## 0.5.0 - 2020-07-09

### Minor Changes

## 0.4.0 - 2020-06-05

### Minor Changes

## 0.3.2 - 2020-05-31

### Patch Changes

## 0.3.1 - 2020-04-01

### Patch Changes

## 0.3.0 - 2020-04-01

### Minor Changes

## 0.2.0 - 2020-03-26

### Minor Changes

## 0.1.1 - 2020-03-26

### Patch Changes

## 0.1.0 - 2020-03-26

### Minor Changes
