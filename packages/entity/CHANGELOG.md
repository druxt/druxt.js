# druxt-entity

## 0.30.0 - 2026-12-12

### Minor Changes

- The built files now come with source maps, so a debugger attached to a Nuxt build or server steps through the original source and not the bundle. ([#1070](https://github.com/druxt/druxt.js/issues/1070), [`113ecdd`](https://github.com/druxt/druxt.js/commit/113ecdd324a9f4432089b6e9f7e164b158eecc7e))

  VS Code ignores source maps inside `node_modules` by default. To use them in a site, add `"resolveSourceMapLocations": ["${workspaceFolder}/**"]` to the launch configuration. The maps add about 0.8 MB to the installed packages in total, and nothing to what a browser downloads.

### Patch Changes

- A deprecated default `DruxtField` component now warns once, with a link to its own entry on the deprecations page. It warned on every mount, with a link to an address that has moved. ([#1101](https://github.com/druxt/druxt.js/issues/1101), [`4caf0fd`](https://github.com/druxt/druxt.js/commit/4caf0fd669da97140f8b10fad36cffb155d6a661))

  Passing the deprecated `options` prop to `DruxtField`, or using `DruxtEntityComponentSuggestionMixin`, now prints a warning too.

- An image field rendered by `DruxtField` now has the `width`, `height`, `alt` and `title` of its field item. The browser keeps the image's space while it loads, so the content below it no longer moves, and the alt text written in Drupal reaches the page. ([#1088](https://github.com/druxt/druxt.js/issues/1088), [`1440283`](https://github.com/druxt/druxt.js/commit/1440283bd294d9fa8f0097c42d52f514ed982ef9))

  An image with a `height` attribute is drawn stretched when CSS sets its width alone. If your styles give images a width, add `height: auto`:

  ```css
  img {
    max-width: 100%;
    height: auto;
  }
  ```

- In development, an entity whose display settings fail to load now says why. druxt-entity's `DruxtEntity` used to show "Missing display settings" for every failure, so an error such as a 403 looked like a display that was never configured. ([#836](https://github.com/druxt/druxt.js/issues/836), [`6cea376`](https://github.com/druxt/druxt.js/commit/6cea37676b496de51e1fa98ec94cfb9fc828b20c))

  The panel now names the resource type and the mode, such as `'node--page' in the 'teaser' view mode`, and shows the error when the display exists but couldn't be loaded. Nothing changes in production.

- A view, entity, block or menu shows the new language after a client-side language switch, even when the switch comes while the previous fetch is still running. ([#940](https://github.com/druxt/druxt.js/issues/940), [`2651ff7`](https://github.com/druxt/druxt.js/commit/2651ff765ebc324cc868e4f7bb4db495e9fa8959))

  The previous language's result is dropped when it arrives after the switch, rather than shown until the new language loads.

  Sites that carry a patch adding a `lang` watcher to `DruxtView` (druxt-views) or `DruxtEntity` (druxt-entity) can drop it.

- Updated dependencies: druxt@0.26.0, druxt-router@0.33.0, druxt-schema@0.13.0.

## 0.29.2 - 2026-11-22

### Patch Changes

- Fields with the same name in different entities on one page no longer share fetched data. Before, a field rendered in another component's slot could pick up another entity's data, so an edit form's field could show the display formatter instead of its widget. ([#1020](https://github.com/druxt/druxt.js/issues/1020), [`da21ff5`](https://github.com/druxt/druxt.js/commit/da21ff5d723ba5de34d455dab3f3dbc7210b2809))
- Loading `druxt-entity` no longer stops other Druxt modules from updating their `v-model`, so an exposed Views filter with the default auto apply filters the results on these sites. ([#1037](https://github.com/druxt/druxt.js/issues/1037), [`37a7d7e`](https://github.com/druxt/druxt.js/commit/37a7d7e85927749c943e3dd0849b86354d4570f8))

  Remove any workaround for the missing `input` events, or a value may be handled twice. A custom wrapper still emits `input` itself, as before.

- An empty string passed as the `value` of a module, a field or an exposed Views filter stays an empty string. Before, Vue read it as `true`. ([#1037](https://github.com/druxt/druxt.js/issues/1037), [`37a7d7e`](https://github.com/druxt/druxt.js/commit/37a7d7e85927749c943e3dd0849b86354d4570f8))

  A custom field component that emits `''` now passes `''` to its parent, where it used to arrive as `undefined`. Code that checks for `undefined` to spot a cleared field should check for `''` too. Druxt's built-in text input still sends `undefined`.

- A value set through `v-model` while `DruxtEntity` is still loading its entity is no longer replaced when the request finishes. ([#1036](https://github.com/druxt/druxt.js/issues/1036), [`3f1094c`](https://github.com/druxt/druxt.js/commit/3f1094ce851a0bb7119900b176a0ce0ead9cc174))
- Updated dependencies: druxt@0.25.2, druxt-schema@0.12.2.

## 0.29.1 - 2026-11-01

### Patch Changes

- Generated Storybook stories compile when a Drupal label, title or description contains a quote mark or a backslash. ([#905](https://github.com/druxt/druxt.js/issues/905), [`2c3ccf0`](https://github.com/druxt/druxt.js/commit/2c3ccf01bd31df7b01a678c884f75e3fd161ae06))

  Text such as "The documentation's sections" stopped Storybook compiling the story. Text reworded in Drupal to avoid the error can be changed back.

- Updated dependencies: druxt@0.25.1, druxt-router@0.32.1, druxt-schema@0.12.1.

## 0.29.0 - 2026-10-23

### Minor Changes

- **Breaking:** The deprecated `DruxtField` components are no longer registered by default. Set `druxt.entity.components.fields: true` to keep them. ([#517](https://github.com/druxt/druxt.js/issues/517), [`8e4d246`](https://github.com/druxt/druxt.js/commit/8e4d24600a8c1c18db3fd7dc622e4ae6fa13762f))
  ```js
  // nuxt.config.js
  export default {
    druxt: {
      entity: { components: { fields: true } },
    },
  };
  ```

### Patch Changes

- Components no longer flicker or fetch their data again on the first load of a production build. Remove any `components:extend` hook added to work around it. ([#854](https://github.com/druxt/druxt.js/issues/854), [`8b47d6f`](https://github.com/druxt/druxt.js/commit/8b47d6f9a446405a5aa9dd619cbd2cdc8b7f05f8))
- Each package exports its `package.json`, so `require('druxt/package.json')` works. ([#835](https://github.com/druxt/druxt.js/issues/835), [`14dca08`](https://github.com/druxt/druxt.js/commit/14dca0820203f9b1e7bec186f47f379cc245375f))
- Modules require the current `druxt` and `druxt-router`, where some still required versions from 2023, so a site no longer installs an older copy of either beside its own. ([#698](https://github.com/druxt/druxt.js/issues/698), [`a1d6708`](https://github.com/druxt/druxt.js/commit/a1d6708030851bfbde74a1986e4f4cd918793917))
- Package READMEs show their banner on npm. ([#863](https://github.com/druxt/druxt.js/issues/863), [`d963bcb`](https://github.com/druxt/druxt.js/commit/d963bcb01735d539fb29deb436ab65ef875f2b1e))
- Updated dependencies: druxt@0.25.0, druxt-router@0.32.0, druxt-schema@0.12.0.

## 0.28.1 - 2023-07-25

### Patch Changes

- Updated dependencies: druxt@0.23.0, druxt-router@0.30.0, druxt-schema@0.11.3.

## 0.28.0 - 2023-07-05

### Minor Changes

- Added bypassCache druxt setting to DruxtEntity components. ([#639](https://github.com/druxt/druxt.js/issues/639), [`41cab3a`](https://github.com/druxt/druxt.js/commit/41cab3a0))

### Patch Changes

- Updated dependencies: druxt@0.22.0, druxt-router@0.29.1, druxt-schema@0.11.2.

## 0.27.1 - 2023-05-15

### Patch Changes

- Added passthrough attrs to DruxtField. ([#632](https://github.com/druxt/druxt.js/issues/632), [`39af33a`](https://github.com/druxt/druxt.js/commit/39af33a4))

## 0.27.0 - 2022-11-03

### Minor Changes

- Updated missing schema/vue component message with DruxtDevelTemplate tool. ([#578](https://github.com/druxt/druxt.js/issues/578), [`f6b4a66`](https://github.com/druxt/druxt.js/commit/f6b4a664))

### Patch Changes

- Updated dependencies: druxt@0.21.0, druxt-router@0.29.0, druxt-schema@0.11.1.

## 0.26.1 - 2022-08-24

### Patch Changes

- Sanitised empty emitted strings, fixing themed text fields whose value became `true` when emptied. ([#552](https://github.com/druxt/druxt.js/issues/552), [`cc18581`](https://github.com/druxt/druxt.js/commit/cc185819))

## 0.26.0 - 2022-08-12

### Minor Changes

- Added watch for 'settings' prop. ([`2f2a7cc`](https://github.com/druxt/druxt.js/commit/2f2a7cce))

### Patch Changes

- Added DruxtModule props to component module stories. ([`fc811db`](https://github.com/druxt/druxt.js/commit/fc811db3))
- Updated dependencies: druxt-router@0.28.0, druxt@0.20.0, druxt-schema@0.11.0.

## 0.25.1 - 2022-07-08

### Patch Changes

- Fixed bug with DruxtEntity Storybook and unpublished content. ([`28bed4c`](https://github.com/druxt/druxt.js/commit/28bed4ca))
- Fixed support for nuxt/storybook. ([`45e14b8`](https://github.com/druxt/druxt.js/commit/45e14b84))
- Updated dependencies: druxt@0.19.3, druxt-router@0.27.4.

## 0.25.0 - 2022-05-23

### Minor Changes

- Added **langcode** prop to DruxtEntity and DruxtField components for multilingual support. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))

  example:

  ```jsx
  <DruxtEntity type="node--recipe" uuid="16268720-a0fa-4243-8bdc-491d8857eb26" langcode="es" />
  ```

- Added langcode to component mixins. ([`be21952`](https://github.com/druxt/druxt.js/commit/be21952))

### Patch Changes

- Updated dependencies: druxt@0.19.0, druxt-router@0.27.0, druxt-schema@0.10.4.

## 0.24.3 - 2022-04-14

### Patch Changes

- Updated drupal-jsonapi-params to 2.0.0. ([`540afca`](https://github.com/druxt/druxt.js/commit/540afca))
- Updated dependencies: druxt@0.18.2, druxt-schema@0.10.3.

## 0.24.2 - 2022-02-23

### Patch Changes

- Updated dependencies: druxt-schema@0.10.2, druxt@0.18.0, druxt-router@0.26.1.

## 0.24.1 - 2022-02-10

### Patch Changes

- Fixed DruxtEntity and DruxtEntityForm stories. ([#438](https://github.com/druxt/druxt.js/issues/438), [`d65eb40`](https://github.com/druxt/druxt.js/commit/d65eb40))

## 0.24.0 - 2022-02-07

### Minor Changes

- Improved DruxtEntity and DruxtEntityForm storybook stories and documentation. ([#249](https://github.com/druxt/druxt.js/issues/249), [`b79701c`](https://github.com/druxt/druxt.js/commit/b79701c))

### Patch Changes

- Fixed errors in storybook. ([#249](https://github.com/druxt/druxt.js/issues/249), [`d7e92b2`](https://github.com/druxt/druxt.js/commit/d7e92b2))
- Updated dependencies: druxt-router@0.26.0, druxt@0.17.0, druxt-schema@0.10.1.

## 0.23.0 - 2022-01-12

### Minor Changes

- Updated DruxtRouterEntity to use Full view mode. ([`87ec487`](https://github.com/druxt/druxt.js/commit/87ec487))

  ⚠ Potential breaking change

  _**Note:** This may effect the rendered template if the Full view mode is configured in Drupal._

  ```diff
  -components/DruxtEntityNodePageDefault.vue
  +components/DruxtEntityNodePageFull.vue
  -components/druxt/entity/node/page/Default.vue
  +components/druxt/entity/node/page/Full.vue
  ```

- Added DruxtEntity[EntityType][viewmode][SchemaType] component options. ([`60ee4e8`](https://github.com/druxt/druxt.js/commit/60ee4e8))

### Patch Changes

- Updated dependencies: druxt-schema@0.10.0.

## 0.22.0 - 2021-12-30

### Minor Changes

- Updated DruxtEntityForm error handling. ([`7b749bd`](https://github.com/druxt/druxt.js/commit/7b749bd))

### Patch Changes

- Updated dependencies: druxt@0.16.0, druxt-router@0.25.0, druxt-schema@0.9.3.

## 0.21.4 - 2021-12-11

### Patch Changes

- Updated dependencies: druxt@0.15.0, druxt-router@0.24.2, druxt-schema@0.9.2.

## 0.21.3 - 2021-12-04

### Patch Changes

- Updated dependencies: druxt@0.14.0, druxt-router@0.24.1, druxt-schema@0.9.1.

## 0.21.2 - 2021-11-24

### Patch Changes

- Updated dependencies: druxt-router@0.24.0.

## 0.21.1 - 2021-11-17

### Patch Changes

- Fixed Vuex mutation error. ([`6ade3a2`](https://github.com/druxt/druxt.js/commit/6ade3a2))

## 0.21.0 - 2021-11-10

### Minor Changes

- Added API Proxy support. ([#362](https://github.com/druxt/druxt.js/issues/362), [`77ab204`](https://github.com/druxt/druxt.js/commit/77ab204c))
- Added **include** option and the ability to filter related resources. ([`025315a`](https://github.com/druxt/druxt.js/commit/025315a))

  ```js
  export default {
    druxt: {
      query: {
        include: ['field_media_image', 'field_media_image.field_media_image'],
        fields: [
          ['file--file', ['uri']],
          ['media--image', []],
        ],
      },
    },
  };
  ```

- Added **settings** property to the DruxtEntity and DruxtEntityForm components. ([`025315a`](https://github.com/druxt/druxt.js/commit/025315a))

  ```vue
  <template>
    <DruxtEntity :settings="{ query: { include: ['uid'] } }" type="node--page" :uuid="uuid" />
  </template>
  ```

- Refactored DruxtModule fetch hooks. ([`e7b1533`](https://github.com/druxt/druxt.js/commit/e7b1533))

### Patch Changes

- Updated dependencies: druxt-schema@0.9.0, druxt@0.13.0, druxt-router@0.23.0.

## 0.20.0 - 2021-10-10

### Minor Changes

- Updated DruxtEntityForm to use new DruxtClient methods. ([`897dcbc`](https://github.com/druxt/druxt.js/commit/897dcbc))

### Patch Changes

- Updated dependencies: druxt@0.12.0, druxt-router@0.22.0, druxt-schema@0.8.1.

## 0.19.0 - 2021-09-29

### Minor Changes

- Added module-level options. ([`dae345e`](https://github.com/druxt/druxt.js/commit/dae345e))
- Updated storybook integration. ([`8d28c18`](https://github.com/druxt/druxt.js/commit/8d28c18))
- Moved `$druxtEntity` plugin settings to `$druxt.settings.entity`. ([`dae345e`](https://github.com/druxt/druxt.js/commit/dae345e))

### Patch Changes

- Updated dependencies: druxt-router@0.21.0, druxt-schema@0.8.0, druxt@0.11.0.

## 0.18.0 - 2021-09-19

### Minor Changes

- Updated component registration method to use the Nuxt `components:dirs` hook. ([`715e5ef`](https://github.com/druxt/druxt.js/commit/715e5ef))
- Updated to use DruxtDebug component. ([`2b8c3f3`](https://github.com/druxt/druxt.js/commit/2b8c3f3))

### Patch Changes

- Fixed path to components in Storybook. ([`49454cb`](https://github.com/druxt/druxt.js/commit/49454cb))
- Updated dependencies: druxt-router@0.20.0, druxt@0.10.0, druxt-schema@0.7.10.

## 0.17.1 - 2021-09-14

### Patch Changes

- Fixed dependencies. ([`c4616df`](https://github.com/druxt/druxt.js/commit/c4616df))
- Updated dependencies: druxt-router@0.19.1, druxt-schema@0.7.9.

## 0.17.0 - 2021-09-13

### Minor Changes

- Moved Vue components out of bundle. ([`21170fb`](https://github.com/druxt/druxt.js/commit/21170fb))

  ⚠ Potential breaking change

  _**Note:** This only effects custom Druxt modules and implementations._

  ```diff
  -import { DruxtEntity } from 'druxt-entity'
  +import DruxtEntity from 'druxt-entity/dist/components/DruxtEntity.vue'
  ```

### Patch Changes

- Updated dependencies: druxt@0.9.0, druxt-router@0.19.0, druxt-schema@0.7.8.

## 0.16.0 - 2021-07-04

### Minor Changes

- Added support for default template injection.

  - For details, see the [Druxt 0.8.0 release notes](/api/packages/druxt/CHANGELOG#080---2021-06-20)

- Added support for schema-less entities.
- Added improved defaults to the DruxtField component.
- Deprecated DruxtField default field components.

  The components can be tree shaken with the following setting in `nuxt.config.js`:

  ```js
  module.exports = {
    druxt: {
      entity: {
        components: {
          fields: false,
        },
      },
    },
  };
  ```

## 0.15.0 - 2021-06-18

### Minor Changes

- Fixed issue with EntityReferenceLabel component.
- Added watch to update DruxtEntity data on props change.
- Updated components v-model support.
- Updated Storybook integration.
- Updated dependencies.

## 0.14.2 - 2021-06-13

### Patch Changes

- Updated fetchKey.

## 0.14.1 - 2021-06-12

### Patch Changes

- Added custom fetchKey to fix hydration issues.

## 0.14.0 - 2021-05-06

### Minor Changes

- Added v-model support for DruxtEntity/DruxtEntityForm components.

  ```vue
  <template>
    <DruxtEntity v-model="entity" />
    <DruxtEntityForm v-model="entity" />
  </template>
  ```

## 0.13.0 - 2021-04-22

### Minor Changes

- Added DruxtEntityForm component.

  ```vue
  <DruxtEntityForm type="node--page" @submit="onSubmit" @error="onError" />
  ```

  - For more details, refer to the [DruxtEntityForm API documentation](/api/packages/entity/components/DruxtEntityForm)

## 0.12.0 - 2021-03-15

### Minor Changes

- Added ability to filter JSON:API fields.
- Updated Storybook integration.

## 0.11.2 - 2021-03-06

### Patch Changes

- Fixed issue with Storybook integration.
- Updated Storybook integration.

## 0.11.1 - 2021-03-04

### Patch Changes

- Fixed issue with Storybook integration.

## 0.11.0 - 2021-03-02

### Minor Changes

- Added DruxtEntity Storybook integration.
- Updated dependencies.

## 0.10.1 - 2021-02-28

### Patch Changes

- Added TextSummaryOrTrimmed field.
- Added TextTrimmed field.
- Updated dependencies.

## 0.10.0 - 2021-02-10

### Minor Changes

- Refactored module to use DruxtClient/DruxtStore.

## 0.9.0 - 2021-01-12

### Minor Changes

- Added support for Entity reference view mode.
- Added ability to passthrough \$attrs.

## 0.8.1 - 2021-01-07

### Patch Changes

- Updated dependencies.

## 0.8.0 - 2020-12-04

### Minor Changes

- Added DruxtRouter Entity component.
- Updated dependencies.

## 0.7.2 - 2020-11-14

### Patch Changes

- Updated dependencies.

## 0.7.1 - 2020-10-24

### Patch Changes

- Updated DruxtEntity for DruxtComponentMixin.
- Updated Field component mixins.
- Updated dependencies.

## 0.7.0 - 2020-10-23

### Minor Changes

- Updated DruxtEntity for DruxtComponentMixin.

## 0.6.3 - 2020-10-14

### Patch Changes

- Fixed issue with images and HMR.

## 0.6.2 - 2020-10-09

### Patch Changes

- Fixed issue with `internal:` links.
- Updated dependencies.

## 0.6.1 - 2020-08-29

### Patch Changes

- Updated dependencies.

## 0.6.0 - 2020-08-27

### Minor Changes

- Refactored to use Nuxt fetch hook.

## 0.5.2 - 2020-08-06

### Patch Changes

- Updated documentation.

## 0.5.1 - 2020-07-02

### Patch Changes

- Added support for UUIDs in component suggestions.

## 0.5.0 - 2020-06-29

### Minor Changes

- Added isEmpty method.
- Added FileDefault and Image fields.
- Added mode to EntityReferenceEntityView field.
- Added component suggestion system.
- Added context mixin.

## 0.4.0 - 2020-06-22

### Minor Changes

- Updated Field and label system.
- Updated Entity suggestions.

## 0.3.1 - 2020-06-14

### Patch Changes

- Added named slots for fields.

## 0.3.0 - 2020-06-13

### Minor Changes

- Added view mode suggestions.
- Added field id suggestions.

## 0.2.2 - 2020-05-31

### Patch Changes

- Fixed issues with EntityReferenceLabel field.
- Updated NumberInteger field.

## 0.2.1 - 2020-05-30

### Patch Changes

- Added BasicString field.
- Added Timestamp field.
- Fixed issue with ReferenceLabel field.
- Fixed empty field filter.

## 0.2.0 - 2020-05-29

### Minor Changes

- Added better multivalue field support.
- Added ResponsiveImage field.
- Added EntityReferenceEntityView field.
- Added NumberInteger field.
- Added EntityReferenceRevisionsEntityView field.
- Added ListDefault field.
- Added Link field.
- Added DatetimeDefault field.
- Updated dependencies.

## 0.1.0 - 2020-05-21

### Initial release
