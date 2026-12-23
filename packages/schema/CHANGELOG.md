# druxt-schema

## 1.0.0-rc.0 - 2026-12-23

### Major Changes

- The first stable release, and the last line for Nuxt 2 and Vue 2. ([#1120](https://github.com/druxt/druxt.js/issues/1120), [`0ef3059`](https://github.com/druxt/druxt.js/commit/0ef3059cd59b6d39303d1592c1ab38d7980968b3))

  It is the code of the 0.26 releases under a stable version, with no breaking change from them.

  Every package is now at the same version, and they are released together from here. A breaking change is a major release from now on, where it was a minor before 1.0.0.

  A module with a 0.x range of `druxt` as a peer dependency needs a release that accepts 1.x.

### Patch Changes

- Updated dependencies: druxt@1.0.0-rc.0.

## 0.13.0 - 2026-12-22

### Minor Changes

- The built files include source maps, and a debugger attached to a Nuxt build or server steps through the original source. ([#1070](https://github.com/druxt/druxt.js/issues/1070), [`113ecdd`](https://github.com/druxt/druxt.js/commit/113ecdd324a9f4432089b6e9f7e164b158eecc7e))

  By default, VS Code doesn't read source maps inside `node_modules`. To use them in a site, add `"resolveSourceMapLocations": ["${workspaceFolder}/**"]` to the launch configuration. The maps add about 0.8 MB to the installed packages and nothing to what a browser downloads.

- Field labels and descriptions show in the entity's language, such as `Tiempo de preparación` on a Spanish recipe. ([#1056](https://github.com/druxt/druxt.js/issues/1056), [`06d5b74`](https://github.com/druxt/druxt.js/commit/06d5b74d3d457039cc508d574c41cf386ec22d90))

  Druxt reads each language's labels at build, and druxt-entity's `DruxtEntity` applies them for its `langcode`. A wrapper that calls `druxtSchema/get` can pass a `langcode`. On a server, `getSchemaById()` takes a `langcode` option and `getLabels()` returns the labels a language translates. It leaves out a label that matches the default language's, and returns none for the default language:

  ```js
  const schema = await druxtSchema.getSchemaById('node--recipe--default--view', { langcode: 'es' })
  const labels = await druxtSchema.getLabels('es')
  ```

### Patch Changes

- In development, druxt-entity's `DruxtEntity` says why an entity's display settings failed to load. ([#836](https://github.com/druxt/druxt.js/issues/836), [`6cea376`](https://github.com/druxt/druxt.js/commit/6cea37676b496de51e1fa98ec94cfb9fc828b20c))

  The panel shows the resource type and the mode. It also shows the error, such as a 403, when the display exists but couldn't be loaded. Production builds are unchanged.

- A build that doesn't get any entity displays from Drupal names access as the likely cause, and the permission to grant, **access druxt resources**. ([#1128](https://github.com/druxt/druxt.js/issues/1128), [`8271095`](https://github.com/druxt/druxt.js/commit/8271095eaa17a8837a31e4921af59a8cbc534f2d))

  Drupal's [SA-CORE-2026-020](https://www.drupal.org/sa-core-2026-020) security releases (12.0.1, 11.5.1, 11.4.15 and 10.6.24) stop JSON:API listing what it withheld. An updated site no longer sends the "Required permissions" error by default.

  To see what Drupal withheld, set `jsonapi.debug: true` under `parameters` in the services file of a development site, then rebuild its cache.

- Reword the source comments and API reference text written for this release. ([#1145](https://github.com/druxt/druxt.js/issues/1145), [`fa66385`](https://github.com/druxt/druxt.js/commit/fa663857d07174a03f20f36dd8408c06cc6e54bc))

  The packages behave as before.

- Updated dependencies: druxt@0.26.0.

## 0.12.2 - 2026-11-22

### Patch Changes

- The schema build no longer stops when Drupal's JSON:API fails on a later page of the entity view or form displays, as it does on every site with Drupal Canvas 1.12.0 installed. ([#1022](https://github.com/druxt/druxt.js/issues/1022), [`56c843c`](https://github.com/druxt/druxt.js/commit/56c843ced78aa34b7352a49fe3de49ae9d6fba20))

  Druxt reads those displays again in smaller requests, filtered by entity type and bundle. A Composer patch to Canvas added for `nuxt build` to pass can stay or go. A bundle with more than 50 view or form displays of its own still stops the build on such a site.

- Updated dependencies: druxt@0.25.2.

## 0.12.1 - 2026-11-01

### Patch Changes

- `this.$druxtSchema.getSchema()` resolves `false` when the bundle has no view or form display for the requested mode, as it does for an invalid configuration. ([#836](https://github.com/druxt/druxt.js/issues/836), [`c924e65`](https://github.com/druxt/druxt.js/commit/c924e65aed54e69e58bfc58548128e99e8ca85a3))

  It resolved a schema object whose `schema` property was `undefined`. Check the result for `false` before reading from it. The `druxtSchema/get` store action, and the mixin's `getSchema()` that maps to it, are unchanged.

- Updated dependencies: druxt@0.25.1.

## 0.12.0 - 2026-10-23

### Minor Changes

- Schemas can follow display changes in Drupal without a rebuild. Set `druxt.schema.refresh`, and the Nuxt server regenerates them after each cache clear. A server that serves one site does so even when it starts with a different `baseUrl` from its build, as a container often does. The [druxt-schema README](https://github.com/druxt/druxt.js/tree/HEAD/packages/schema#refresh-schemas-without-a-rebuild) covers it, including `createSchemaRefresh` for a static site's own Node server. ([#127](https://github.com/druxt/druxt.js/issues/127), [`b07a3e3`](https://github.com/druxt/druxt.js/commit/b07a3e3b4e1521a97ba4d5187c260432dadf47ac))
  ```js
  // nuxt.config.js
  export default {
    druxt: {
      schema: { refresh: true },
    },
  }
  ```
- `vue` and `vuex` are now peer dependencies, so the packages use the site's own copy. A second copy stopped Nuxt at startup with a version mismatch. ([#875](https://github.com/druxt/druxt.js/issues/875), [`46e77f7`](https://github.com/druxt/druxt.js/commit/46e77f7adc61e35d5a4c43595ca2ba8b647f17cb))

### Patch Changes

- Each package exports its `package.json`, so `require('druxt/package.json')` works. ([#835](https://github.com/druxt/druxt.js/issues/835), [`14dca08`](https://github.com/druxt/druxt.js/commit/14dca0820203f9b1e7bec186f47f379cc245375f))
- Modules require the current `druxt` and `druxt-router`, where some still required versions from 2023, so a site no longer installs an older copy of either beside its own. ([#698](https://github.com/druxt/druxt.js/issues/698), [`a1d6708`](https://github.com/druxt/druxt.js/commit/a1d6708030851bfbde74a1986e4f4cd918793917))
- Schema generation shares and caches its configuration requests, so a build makes fewer of them. ([#843](https://github.com/druxt/druxt.js/issues/843), [`43ddd7b`](https://github.com/druxt/druxt.js/commit/43ddd7b7b59be0a76fd98a715857fd64f60be9b4))
- Package READMEs show their banner on npm. ([#863](https://github.com/druxt/druxt.js/issues/863), [`d963bcb`](https://github.com/druxt/druxt.js/commit/d963bcb01735d539fb29deb436ab65ef875f2b1e))
- Updated dependencies: druxt@0.25.0.

## 0.11.3 - 2023-07-25

### Patch Changes

- Updated dependencies: druxt@0.23.0.

## 0.11.2 - 2023-07-05

### Patch Changes

- Updated dependencies: druxt@0.22.0.

## 0.11.1 - 2022-11-03

### Patch Changes

- Updated dependencies: druxt@0.21.0.

## 0.11.0 - 2022-08-12

### Minor Changes

- Added a permission check to schema generation, part of the fix for permission-restricted blocks breaking DruxtSite page renders. ([#543](https://github.com/druxt/druxt.js/issues/543), [`49b6787`](https://github.com/druxt/druxt.js/commit/49b67872))

### Patch Changes

- Updated dependencies: druxt@0.20.0.

## 0.10.4 - 2022-05-23

### Patch Changes

- Updated dependencies: druxt@0.19.0.

## 0.10.3 - 2022-04-14

### Patch Changes

- Updated drupal-jsonapi-params to 2.0.0. ([`540afca`](https://github.com/druxt/druxt.js/commit/540afca))
- Updated dependencies: druxt@0.18.2.

## 0.10.2 - 2022-02-23

### Patch Changes

- Added support for the @nuxtjs/axios module. ([#63](https://github.com/druxt/druxt.js/issues/63), [`e3d5238`](https://github.com/druxt/druxt.js/commit/e3d5238c))
- Added error if no schema files are generated. ([`de8fc92`](https://github.com/druxt/druxt.js/commit/de8fc92))
- Updated dependencies: druxt@0.18.0.

## 0.10.1 - 2022-02-07

### Patch Changes

- Updated dependencies: druxt@0.17.0.

## 0.10.0 - 2022-01-12

### Minor Changes

- Added fallback to 'default' if schema view mode is missing. ([`87ec487`](https://github.com/druxt/druxt.js/commit/87ec487))

## 0.9.3 - 2021-12-30

### Patch Changes

- Updated dependencies: druxt@0.16.0.

## 0.9.2 - 2021-12-11

### Patch Changes

- Updated dependencies: druxt@0.15.0.

## 0.9.1 - 2021-12-04

### Patch Changes

- Updated dependencies: druxt@0.14.0.

## 0.9.0 - 2021-11-10

### Minor Changes

- Disabled API Proxy when generating schema files. ([`77ab204`](https://github.com/druxt/druxt.js/commit/77ab204))

### Patch Changes

- Added missing schemaType prop to DruxtSchemaMixin. ([`d12dfb5`](https://github.com/druxt/druxt.js/commit/d12dfb5))
- Updated dependencies: druxt@0.13.0.

## 0.8.1 - 2021-10-10

### Patch Changes

- Updated dependencies: druxt@0.12.0.

## 0.8.0 - 2021-09-29

### Minor Changes

- Added module-level options. ([`dae345e`](https://github.com/druxt/druxt.js/commit/dae345e))

### Patch Changes

- Updated dependencies: druxt@0.11.0.

## 0.7.10 - 2021-09-19

### Patch Changes

- Updated dependencies: druxt@0.10.0.

## 0.7.9 - 2021-09-14

### Patch Changes

- Fixed dependencies. ([`c4616df`](https://github.com/druxt/druxt.js/commit/c4616df))

## 0.7.8 - 2021-09-13

### Patch Changes

- Updated dependencies: druxt@0.9.0.

## 0.7.7 - 2021-06-08

### Patch Changes

- Fixed issue with inconsistent schemas.

## 0.7.6 - 2021-05-24

- No release notes were recorded for this version.

## 0.7.5 - 2021-05-24

- No release notes were recorded for this version.

## 0.7.4 - 2021-04-27

- No release notes were recorded for this version.

## 0.7.3 - 2021-04-27

- No release notes were recorded for this version.

## 0.7.2 - 2021-03-29

### Patch Changes

- Updated get() query.

## 0.7.1 - 2021-03-02

### Patch Changes

- Updated Nuxt module.

## 0.7.0 - 2021-02-09

### Minor Changes

- Refactored to use DruxtClient.

## 0.6.2 - 2021-01-12

### Patch Changes

- Added support for more than 50 schemas.

## 0.6.1 - 2021-01-08

### Patch Changes

- Updated dependencies.

## 0.6.0 - 2020-10-08

### Minor Changes

- Removed auth functionality.
- Updated dependencies.

## 0.5.1 - 2020-08-28

### Patch Changes

- Fixed dependencies.

## 0.5.0 - 2020-08-27

### Minor Changes

- Refactored to use Nuxt fetch hook.

## 0.4.0 - 2020-06-30

### Minor Changes

- Added support for remapped resources.

## 0.3.0 - 2020-06-12

### Minor Changes

- Added support for custom endpoint.
- Added message to Nuxt build.

## 0.2.0 - 2020-05-17

### Minor Changes

- Added ability to filter require schemas.

## 0.1.0 - 2020-05-04

### Initial release
