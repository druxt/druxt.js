<a href="https://druxtjs.org">
  <img src=".github/banner.svg" alt="DruxtJS, the fully decoupled Drupal framework">
</a>

# DruxtJS

[![npm](https://badgen.net/npm/v/@druxt/core/dev)](https://www.npmjs.com/package/@druxt/core)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg?branch=2.0.x)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)

> Druxt = DRUpal + nUXT: fully decoupled Drupal, rendered by Nuxt.

Druxt connects a [Drupal](https://www.drupal.org) backend to a
[Nuxt](https://nuxt.com) frontend. Drupal stays the editorial system your
authors know, and Nuxt renders the site from Drupal's JSON:API.

This branch, `2.0.x`, is Druxt 2: a rewrite in TypeScript for Nuxt 4 and Vue 3.
It's in development. For a site in production today, use
[Druxt 1](https://github.com/druxt/druxt.js/tree/1.0.x), on Nuxt 2.

## Features

The client, the core module and the development tools are on this branch:

- A JSON:API client on the Fetch API, which also runs outside Nuxt.
- A Pinia store that shares resources and collections between modules.
- `useDruxtModule()`, for modules a site themes with its own wrapper components.
- Sign-in through Drupal's Simple OAuth module.
- A server cache, and opt-in proxies for the JSON:API and Drupal's files.
- Languages and URL prefixes read from Drupal.
- A Druxt tab in Nuxt DevTools, with `@druxt/devtools` installed.

The modules that render routes, entities, menus, blocks and Views are in
review. See [Packages](#packages).

## What's different from Druxt 1

- The packages are named `@druxt/*`. Druxt 1 keeps `druxt` and `druxt-*`.
- The client is a package of its own, `@druxt/client`. It uses Fetch in place
  of Axios, and doesn't depend on Vue or Nuxt.
- The store is Pinia in place of Vuex, and modules are built with composables.
- Signing in is part of the client and the core module, with no separate auth
  module to install.

## Getting started

You need Nuxt 4.4.4 or later in the 4.x line, and a Drupal site with the
[Druxt module](https://www.drupal.org/project/druxt). Grant the permission
called **access druxt resources** to the roles that read the site.

For a new site, use Nuxt 4.7 or later. Nuxt 4.5 and 4.6
[don't build with Vite 8.4](packages/core/README.md#nuxt-45-and-46-with-vite-84),
which a new install brings.

Add the core module to your Nuxt project:

```sh
npm i @druxt/core@dev --save-exact
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@druxt/core'],
  druxt: {
    baseUrl: 'https://api.umami.demo.druxtjs.org',
  },
})
```

That URL is the Umami demo's backend. Replace it with your own. A page then
reads Drupal through the client:

```vue
<!-- app/pages/index.vue -->
<script setup lang="ts">
const druxt = useDruxtClient()
const { data: recipes } = await useAsyncData('recipes', () =>
  druxt.getCollection('node--recipe', { 'page[limit]': 3 }),
)
</script>

<template>
  <ul>
    <li v-for="recipe in recipes?.data" :key="recipe.id">{{ recipe.attributes?.title }}</li>
  </ul>
</template>
```

A complete site from your Drupal display configuration needs `@druxt/site` and
the modules under it, which are still in review. Follow
[#337](https://github.com/druxt/druxt.js/issues/337) for their progress.

The packages are development releases, published under the `dev` tag. They can
change without notice, so keep the exact version that `--save-exact` writes.
See [Releasing](./RELEASING.md#on-the-2x-line) for how they're made.

## Packages

| Package                                  | Purpose                                            | Status                                                                                                                                                                                                                            |
| ---------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [`@druxt/client`](./packages/client)     | The JSON:API client, for Node and browsers         | On this branch                                                                                                                                                                                                                    |
| [`@druxt/core`](./packages/core)         | The Nuxt module: client, store and module contract | On this branch                                                                                                                                                                                                                    |
| [`@druxt/devtools`](./packages/devtools) | The development tools                              | On this branch                                                                                                                                                                                                                    |
| `@druxt/schema`                          | Display mode schemas                               | In review: [#1204](https://github.com/druxt/druxt.js/pull/1204)                                                                                                                                                                   |
| `@druxt/router`                          | Drupal routes in Nuxt                              | In review: [#1205](https://github.com/druxt/druxt.js/pull/1205), [#1209](https://github.com/druxt/druxt.js/pull/1209)                                                                                                             |
| `@druxt/entity`                          | Content entities, forms and fields                 | In review: [#1206](https://github.com/druxt/druxt.js/pull/1206), [#1207](https://github.com/druxt/druxt.js/pull/1207), [#1208](https://github.com/druxt/druxt.js/pull/1208), [#1209](https://github.com/druxt/druxt.js/pull/1209) |
| `@druxt/views`                           | Decoupled Drupal Views                             | In review: [#1212](https://github.com/druxt/druxt.js/pull/1212)                                                                                                                                                                   |
| `@druxt/menu`                            | Decoupled Drupal menus                             | In review: [#1213](https://github.com/druxt/druxt.js/pull/1213)                                                                                                                                                                   |
| `@druxt/breadcrumb`                      | Breadcrumbs from the router or a menu              | In review: [#1214](https://github.com/druxt/druxt.js/pull/1214)                                                                                                                                                                   |
| `@druxt/blocks`                          | Decoupled block and region rendering               | In review: [#1215](https://github.com/druxt/druxt.js/pull/1215)                                                                                                                                                                   |
| `@druxt/site`                            | A decoupled Drupal site from one module            | In review: [#1216](https://github.com/druxt/druxt.js/pull/1216)                                                                                                                                                                   |
| `@druxt/compat`                          | The 1.x API on Druxt 2, to upgrade in steps        | In review: [#1217](https://github.com/druxt/druxt.js/pull/1217), [#1218](https://github.com/druxt/druxt.js/pull/1218)                                                                                                             |

Until a module is merged, its directory in `packages/` holds the Druxt 1
source, which this branch doesn't build.

## Versions

| Version | Branch                                                  | Packages              | For              | Status                        |
| ------- | ------------------------------------------------------- | --------------------- | ---------------- | ----------------------------- |
| Druxt 2 | `2.0.x`, this branch                                    | `@druxt/*`            | Nuxt 4 and Vue 3 | In development                |
| Druxt 1 | [`1.0.x`](https://github.com/druxt/druxt.js/tree/1.0.x) | `druxt` and `druxt-*` | Nuxt 2 and Vue 2 | The line to use in production |

A Druxt 1 site will upgrade through `@druxt/compat`, which is in review.

## Documentation and community

The documentation for Druxt 2 is in the package READMEs:
[client](./packages/client/README.md), [core](./packages/core/README.md) and
[devtools](./packages/devtools/README.md). The site at
[druxtjs.org](https://druxtjs.org) documents Druxt 1.

For help, or to get involved, join the
[DruxtJS Discord server](https://discord.druxtjs.org) or **#druxt** on
[Drupal Slack](https://drupal.org/slack).

## Contributing

Druxt is an open-source project, built by the community for the community.
See the [Contributing guide](./CONTRIBUTING.md) for how to get involved. Trying
a pull request from the table and saying what you find is a good start.

This repository includes a dev container (`.devcontainer/devcontainer.json`) for
VS Code, GitHub Codespaces and [DevPod](https://devpod.sh), with Node, Yarn
and all dependencies installed on first open. These open this branch:

<a href="https://devpod.sh/open#https://github.com/druxt/druxt.js@2.0.x"><img src="https://devpod.sh/assets/open-in-devpod.svg" alt="Open in DevPod!" height="32"></a>
<a href="https://codespaces.new/druxt/druxt.js/tree/2.0.x?quickstart=1"><img src="https://github.com/codespaces/badge.svg" alt="Open in GitHub Codespaces" height="32"></a>

## License

[MIT](https://github.com/druxt/druxt.js/blob/HEAD/LICENSE)
