# druxt-site

## 1.0.0-rc.0 - 2026-12-23

### Major Changes

- The first stable release, and the last line for Nuxt 2 and Vue 2. ([#1120](https://github.com/druxt/druxt.js/issues/1120), [`0ef3059`](https://github.com/druxt/druxt.js/commit/0ef3059cd59b6d39303d1592c1ab38d7980968b3))

  It is the code of the 0.26 releases under a stable version, with no breaking change from them.

  Every package is now at the same version, and they are released together from here. A breaking change is a major release from now on, where it was a minor before 1.0.0.

  A module with a 0.x range of `druxt` as a peer dependency needs a release that accepts 1.x.

### Patch Changes

- Updated dependencies: druxt@1.0.0-rc.0, druxt-blocks@1.0.0-rc.0, druxt-breadcrumb@1.0.0-rc.0, druxt-entity@1.0.0-rc.0, druxt-menu@1.0.0-rc.0, druxt-router@1.0.0-rc.0, druxt-schema@1.0.0-rc.0, druxt-views@1.0.0-rc.0.

## 0.16.0 - 2026-12-22

### Minor Changes

- The built files include source maps, and a debugger attached to a Nuxt build or server steps through the original source. ([#1070](https://github.com/druxt/druxt.js/issues/1070), [`113ecdd`](https://github.com/druxt/druxt.js/commit/113ecdd324a9f4432089b6e9f7e164b158eecc7e))

  By default, VS Code doesn't read source maps inside `node_modules`. To use them in a site, add `"resolveSourceMapLocations": ["${workspaceFolder}/**"]` to the launch configuration. The maps add about 0.8 MB to the installed packages and nothing to what a browser downloads.

- **Breaking:** The modules DruxtSite loads have breaking changes in this release, in language routing, entity wrappers and forms, views, field fetch keys and `DruxtClient.processCache()`. ([#1151](https://github.com/druxt/druxt.js/issues/1151), [`cebe8ce`](https://github.com/druxt/druxt.js/commit/cebe8ce7fd9c860ea4f4589b25fdfcfc36609371))

  Read the [upgrade guide](https://druxtjs.org/how-to/upgrade) before you upgrade a site. The changelogs of `druxt`, `druxt-router`, `druxt-entity` and `druxt-views` list each change.

### Patch Changes

- Updated dependencies: druxt-blocks@0.19.0, druxt@0.26.0, druxt-breadcrumb@0.19.0, druxt-entity@0.30.0, druxt-menu@0.23.0, druxt-router@0.33.0, druxt-schema@0.13.0, druxt-views@0.24.0.

## 0.15.2 - 2026-11-22

### Patch Changes

- `DruxtSiteMixin` can be imported in client-side code. Importing anything from `druxt-site` no longer pulls Node's `fs` into the client bundle, which made webpack fail with "This dependency was not found: fs". ([#545](https://github.com/druxt/druxt.js/issues/545), [`74e046c`](https://github.com/druxt/druxt.js/commit/74e046c6df4039d0f25441f56733776761ee2fcc))
- Updated dependencies: druxt@0.25.2, druxt-blocks@0.18.2, druxt-views@0.23.2, druxt-entity@0.29.2, druxt-menu@0.22.2, druxt-schema@0.12.2.

## 0.15.1 - 2026-11-01

### Patch Changes

- Generated Storybook stories compile when a Drupal label, title or description contains a quote mark or a backslash. ([#905](https://github.com/druxt/druxt.js/issues/905), [`2c3ccf0`](https://github.com/druxt/druxt.js/commit/2c3ccf01bd31df7b01a678c884f75e3fd161ae06))

  Text such as "The documentation's sections" stopped Storybook compiling the story. Text reworded in Drupal to avoid the error can be changed back.

- Updated dependencies: druxt@0.25.1, druxt-router@0.32.1, druxt-schema@0.12.1, druxt-blocks@0.18.1, druxt-entity@0.29.1, druxt-menu@0.22.1, druxt-views@0.23.1.

## 0.15.0 - 2026-10-23

### Minor Changes

- `vue` and `vuex` are now peer dependencies, so the packages use the site's own copy. A second copy stopped Nuxt at startup with a version mismatch. ([#875](https://github.com/druxt/druxt.js/issues/875), [`46e77f7`](https://github.com/druxt/druxt.js/commit/46e77f7adc61e35d5a4c43595ca2ba8b647f17cb))

### Patch Changes

- Components no longer flicker or fetch their data again on the first load of a production build. Remove any `components:extend` hook added to work around it. ([#854](https://github.com/druxt/druxt.js/issues/854), [`8b47d6f`](https://github.com/druxt/druxt.js/commit/8b47d6f9a446405a5aa9dd619cbd2cdc8b7f05f8))
- Each package exports its `package.json`, so `require('druxt/package.json')` works. ([#835](https://github.com/druxt/druxt.js/issues/835), [`14dca08`](https://github.com/druxt/druxt.js/commit/14dca0820203f9b1e7bec186f47f379cc245375f))
- Modules require the current `druxt` and `druxt-router`, where some still required versions from 2023, so a site no longer installs an older copy of either beside its own. ([#698](https://github.com/druxt/druxt.js/issues/698), [`a1d6708`](https://github.com/druxt/druxt.js/commit/a1d6708030851bfbde74a1986e4f4cd918793917))
- Package READMEs show their banner on npm. ([#863](https://github.com/druxt/druxt.js/issues/863), [`d963bcb`](https://github.com/druxt/druxt.js/commit/d963bcb01735d539fb29deb436ab65ef875f2b1e))
- Updated dependencies: druxt-blocks@0.18.0, druxt-views@0.23.0, druxt@0.25.0, druxt-breadcrumb@0.18.0, druxt-entity@0.29.0, druxt-menu@0.22.0, druxt-router@0.32.0, druxt-schema@0.12.0.

## 0.14.3 - 2024-01-08

### Patch Changes

- Updated dependencies: druxt-menu@0.21.0.

## 0.14.2 - 2023-07-25

### Patch Changes

- Updated dependencies: druxt-menu@0.20.0.

## 0.14.1 - 2023-07-05

### Patch Changes

- Updated dependencies: druxt-views@0.22.0, druxt@0.22.0, druxt-entity@0.28.0, druxt-blocks@0.17.1, druxt-breadcrumb@0.17.1, druxt-menu@0.19.1, druxt-router@0.29.1, druxt-schema@0.11.2.

## 0.14.0 - 2022-11-03

### Minor Changes

- Updated component to support the DruxtDevelTemplate tool. ([#578](https://github.com/druxt/druxt.js/issues/578), [`f6b4a66`](https://github.com/druxt/druxt.js/commit/f6b4a664))

### Patch Changes

- Updated dependencies: druxt-entity@0.27.0, druxt-views@0.21.0, druxt@0.21.0, druxt-menu@0.19.0, druxt-router@0.29.0, druxt-breadcrumb@0.17.0, druxt-blocks@0.17.0, druxt-schema@0.11.1.

## 0.13.0 - 2022-08-12

### Minor Changes

- Changed the default menu data source to the JSON:API Menu Items module. ([#539](https://github.com/druxt/druxt.js/issues/539), [`3330187`](https://github.com/druxt/druxt.js/commit/33301873))
- Added watch for 'theme' prop. ([`2f2a7cc`](https://github.com/druxt/druxt.js/commit/2f2a7cce))

### Patch Changes

- Added DruxtModule props to component module stories. ([`fc811db`](https://github.com/druxt/druxt.js/commit/fc811db3))
- Updated dependencies: druxt-menu@0.18.0, druxt-router@0.28.0, druxt-blocks@0.16.3, druxt-breadcrumb@0.16.0, druxt-entity@0.26.0, druxt-views@0.20.0, druxt@0.20.0, druxt-schema@0.11.0.

## 0.12.1 - 2022-07-08

### Patch Changes

- Fixed support for nuxt/storybook. ([`45e14b8`](https://github.com/druxt/druxt.js/commit/45e14b84))
- Updated dependencies: druxt@0.19.3, druxt-entity@0.25.1, druxt-views@0.19.1, druxt-blocks@0.16.2, druxt-breadcrumb@0.15.1, druxt-menu@0.17.1, druxt-router@0.27.4.

## 0.12.0 - 2022-05-23

### Minor Changes

- Added out-of-the-box multilingual support. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))
- Added langcode to component mixins. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))

### Patch Changes

- Updated dependencies: druxt@0.19.0, druxt-router@0.27.0, druxt-blocks@0.16.0, druxt-menu@0.17.0, druxt-entity@0.25.0, druxt-breadcrumb@0.15.0, druxt-views@0.19.0, druxt-schema@0.10.4.

## 0.11.2 - 2022-04-14

### Patch Changes

- Updated drupal-jsonapi-params to 2.0.0. ([`540afca`](https://github.com/druxt/druxt.js/commit/540afca))
- Updated dependencies: druxt-views@0.18.2, druxt-blocks@0.15.2, druxt@0.18.2, druxt-entity@0.24.3, druxt-menu@0.16.3, druxt-schema@0.10.3.

## 0.11.1 - 2022-02-23

### Patch Changes

- Updated dependencies: druxt-schema@0.10.2, druxt@0.18.0, druxt-blocks@0.15.1, druxt-breadcrumb@0.14.1, druxt-entity@0.24.2, druxt-menu@0.16.1, druxt-router@0.26.1, druxt-views@0.18.1.

## 0.11.0 - 2022-02-07

### Minor Changes

- Improved DruxtSite storybook stories and documentation. ([#249](https://github.com/druxt/druxt.js/issues/249), [`b79701c`](https://github.com/druxt/druxt.js/commit/b79701c))

### Patch Changes

- Updated dependencies: druxt-router@0.26.0, druxt-blocks@0.15.0, druxt@0.17.0, druxt-views@0.18.0, druxt-menu@0.16.0, druxt-entity@0.24.0, druxt-breadcrumb@0.14.0, druxt-schema@0.10.1.

## 0.10.5 - 2022-01-12

### Patch Changes

- Updated dependencies: druxt-schema@0.10.0, druxt-entity@0.23.0, druxt-blocks@0.14.5, druxt-views@0.17.2.

## 0.10.4 - 2021-12-30

### Patch Changes

- Updated dependencies: druxt@0.16.0, druxt-entity@0.22.0, druxt-router@0.25.0, druxt-blocks@0.14.4, druxt-breadcrumb@0.13.4, druxt-menu@0.15.3, druxt-schema@0.9.3, druxt-views@0.17.1.

## 0.10.3 - 2021-12-11

### Patch Changes

- Updated dependencies: druxt@0.15.0, druxt-views@0.17.0, druxt-blocks@0.14.3, druxt-breadcrumb@0.13.3, druxt-entity@0.21.4, druxt-menu@0.15.2, druxt-router@0.24.2, druxt-schema@0.9.2.

## 0.10.2 - 2021-12-04

### Patch Changes

- Updated dependencies: druxt@0.14.0, druxt-blocks@0.14.2, druxt-breadcrumb@0.13.2, druxt-entity@0.21.3, druxt-menu@0.15.1, druxt-router@0.24.1, druxt-schema@0.9.1, druxt-views@0.16.2.

## 0.10.1 - 2021-11-24

### Patch Changes

- Updated dependencies: druxt-router@0.24.0, druxt-blocks@0.14.1, druxt-breadcrumb@0.13.1, druxt-entity@0.21.2, druxt-views@0.16.1.

## 0.10.0 - 2021-11-10

### Minor Changes

- Replaced File Proxy with Druxt proxy. ([`77ab204`](https://github.com/druxt/druxt.js/commit/77ab204))
- Refactored DruxtModule fetch hooks. ([`e7b1533`](https://github.com/druxt/druxt.js/commit/e7b1533))

### Patch Changes

- Updated dependencies: druxt-entity@0.21.0, druxt-views@0.16.0, druxt-schema@0.9.0, druxt-blocks@0.14.0, druxt-breadcrumb@0.13.0, druxt@0.13.0, druxt-menu@0.15.0, druxt-router@0.23.0.

## 0.9.1 - 2021-10-10

### Patch Changes

- Enabled Nuxt components auto-discovery by default. ([#310](https://github.com/druxt/druxt.js/issues/310), [`e3e634c`](https://github.com/druxt/druxt.js/commit/e3e634cf))
- Updated dependencies: druxt@0.12.0, druxt-router@0.22.0, druxt-menu@0.14.1, druxt-entity@0.20.0, druxt-views@0.15.0, druxt-blocks@0.13.1, druxt-breadcrumb@0.12.1, druxt-schema@0.8.1.

## 0.9.0 - 2021-09-29

### Minor Changes

- Defaulted the router pages option on the presence of a pages/ directory. ([#292](https://github.com/druxt/druxt.js/issues/292), [`9d905e8`](https://github.com/druxt/druxt.js/commit/9d905e86))
- Updated storybook integration. ([`8d28c18`](https://github.com/druxt/druxt.js/commit/8d28c18))
- Added default theme option and fallback to DruxtSite component. ([`97d24d5`](https://github.com/druxt/druxt.js/commit/97d24d5))
- Added default layout. ([`97d24d5`](https://github.com/druxt/druxt.js/commit/97d24d5))

### Patch Changes

- Fixed default @nuxtjs/proxy settings. ([`dae345e`](https://github.com/druxt/druxt.js/commit/dae345e))
- Updated dependencies: druxt-router@0.21.0, druxt-views@0.14.0, druxt-breadcrumb@0.12.0, druxt-blocks@0.13.0, druxt-entity@0.19.0, druxt-menu@0.14.0, druxt-schema@0.8.0, druxt@0.11.0.

## 0.8.0 - 2021-09-19

### Minor Changes

- Updated component registration method to use the Nuxt `components:dirs` hook. ([`715e5ef`](https://github.com/druxt/druxt.js/commit/715e5ef))

### Patch Changes

- Updated dependencies: druxt-router@0.20.0, druxt-blocks@0.12.0, druxt-breadcrumb@0.11.0, druxt@0.10.0, druxt-entity@0.18.0, druxt-menu@0.13.0, druxt-views@0.13.0, druxt-schema@0.7.10.

## 0.7.1 - 2021-09-14

### Patch Changes

- Fixed dependencies. ([`c4616df`](https://github.com/druxt/druxt.js/commit/c4616df))
- Updated dependencies: druxt-blocks@0.11.1, druxt-breadcrumb@0.10.1, druxt-entity@0.17.1, druxt-menu@0.12.1, druxt-router@0.19.1, druxt-schema@0.7.9, druxt-views@0.12.1.

## 0.7.0 - 2021-09-13

### Minor Changes

- Moved Vue components out of bundle. ([`21170fb`](https://github.com/druxt/druxt.js/commit/21170fb))

  ⚠ Potential breaking change

  _**Note:** This only effects custom Druxt modules and implementations._

  ```diff
  -import { DruxtSite } from 'druxt-site'
  +import DruxtSite from 'druxt-site/dist/components/DruxtSite.vue'
  ```

- Added BlockRegion \$refs to DruxtSite component. ([`da19102`](https://github.com/druxt/druxt.js/commit/da19102))

### Patch Changes

- Added fallback to Nuxt component if no Blocks are set. ([`a6a6592`](https://github.com/druxt/druxt.js/commit/a6a6592))
- Updated dependencies: druxt-blocks@0.11.0, druxt-breadcrumb@0.10.0, druxt@0.9.0, druxt-entity@0.17.0, druxt-menu@0.12.0, druxt-router@0.19.0, druxt-views@0.12.0, druxt-schema@0.7.8.

## 0.6.0 - 2021-07-07

### Minor Changes

## 0.5.2 - 2021-06-02

### Patch Changes

## 0.5.1 - 2021-06-02

### Patch Changes

## 0.5.0 - 2021-06-02

### Minor Changes

## 0.4.0 - 2021-02-27

### Minor Changes

## 0.3.0 - 2020-12-18

### Minor Changes

## 0.2.2 - 2020-10-25

### Patch Changes

## 0.2.1 - 2020-10-24

### Patch Changes

## 0.2.0 - 2020-10-16

### Minor Changes

## 0.1.1 - 2020-10-09

### Patch Changes

## 0.1.0 - 2020-10-01

### Minor Changes
