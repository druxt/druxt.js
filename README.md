<a href="https://druxtjs.org">
  <img src=".github/banner.svg" alt="DruxtJS, the fully decoupled Drupal framework">
</a>

# DruxtJS

[![npm](https://badgen.net/npm/v/druxt)](https://www.npmjs.com/package/druxt)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg?branch=1.0.x)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> Druxt = DRUpal + nUXT: fully decoupled Drupal, rendered by Nuxt.

Druxt connects a [Drupal](https://www.drupal.org) backend to a
[Nuxt](https://v2.nuxt.com) frontend. Drupal stays the editorial system your
authors know, and Nuxt renders the site from Drupal's JSON:API. Use the whole
of it for a complete decoupled site, or single modules in an existing Nuxt
project.

## Features

- A complete decoupled site from your Drupal display configuration, with
  `druxt-site`.
- Drupal routes, entities, menus, blocks, breadcrumbs and Views as Vue
  components.
- Theming through wrapper components and slots, chosen by entity type, bundle
  and display mode.
- A JSON:API client with Vuex caching, working with
  [nuxt/axios](https://axios.nuxtjs.org/) and
  [nuxt/auth](https://auth.nuxtjs.org/).
- Multilingual content.
- A proxy for Drupal's files directory, on by default with DruxtSite, and an opt-in one for
  the JSON:API.

## Demo

The [Umami demo](https://umami.demo.druxtjs.org) is a food magazine. It renders
Drupal's Umami install profile through Druxt, with a
[Storybook](https://storybook.umami.demo.druxtjs.org) of its components.

To edit it yourself with nothing to install, open a copy that runs on recorded
Drupal responses:

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/druxt/druxt-drupal-mock-umami?quickstart=1)
[![Open in StackBlitz](https://developer.stackblitz.com/img/open_in_stackblitz.svg)](https://stackblitz.com/github/druxt/druxt-drupal-mock-umami?file=DEMO.md)

## Getting started

Create a working Drupal + Nuxt + Druxt project from the quickstart template:

```sh
npx giget@1 gh:druxt/quickstart#0.x my-druxt-site --install
cd my-druxt-site
npm run dev
```

The [getting started tutorial](https://druxtjs.org/tutorials/getting-started)
walks through the same steps. Other starters cover
[Tome static content](https://github.com/druxt/quickstart-druxt-site-tome) and
[serverless](https://github.com/druxt/quickstart-druxt-serverless) setups.

Or add Druxt to an existing Nuxt 2 project against any Drupal site with
JSON:API enabled:

```sh
npm i druxt-site
```

```js
// nuxt.config.js
export default {
  modules: ['druxt-site'],
  druxt: {
    baseUrl: 'https://api.umami.demo.druxtjs.org',
  },
}
```

Each change merged to `1.0.x` is published under the `dev` tag. See
[development releases](https://druxtjs.org/how-to/use-development-releases)
before using one.

## Modules

| Module                                               | Package            | Purpose                                    |
| ---------------------------------------------------- | ------------------ | ------------------------------------------ |
| [Druxt](https://druxtjs.org/modules/druxt)           | `druxt`            | The client, store and component foundation |
| [Blocks](https://druxtjs.org/modules/blocks)         | `druxt-blocks`     | Decoupled block and region rendering       |
| [Breadcrumb](https://druxtjs.org/modules/breadcrumb) | `druxt-breadcrumb` | Router based breadcrumbs                   |
| [Entity](https://druxtjs.org/modules/entity)         | `druxt-entity`     | Content entities, forms and fields         |
| [Menu](https://druxtjs.org/modules/menu)             | `druxt-menu`       | Decoupled Drupal menus                     |
| [Router](https://druxtjs.org/modules/router)         | `druxt-router`     | Drupal routes in Nuxt                      |
| [Schema](https://druxtjs.org/modules/schema)         | `druxt-schema`     | Display mode schemas                       |
| [Site](https://druxtjs.org/modules/site)             | `druxt-site`       | A decoupled Drupal site out of the box     |
| [Views](https://druxtjs.org/modules/views)           | `druxt-views`      | Decoupled Drupal Views                     |

## Versions

This branch, `1.0.x`, is Druxt for Nuxt 2 and Vue 2. It leads to 1.0.0, the
first stable release and the last on Nuxt 2.

Druxt 2.0.0 is a rewrite for Nuxt 4, Vue 3 and TypeScript, with its packages
under `@druxt/*`. It's in progress on the `2.0.x` branch. `@druxt/client`,
`@druxt/core` and `@druxt/devtools` are merged there, with development releases
under the `dev` tag. The feature modules are in review. Follow
[#337](https://github.com/druxt/druxt.js/issues/337) for news.

## Documentation and community

The documentation is at [druxtjs.org](https://druxtjs.org): tutorials, how-to
guides, module documentation and the full API reference. For help, or to get
involved, join the [DruxtJS Discord server](https://discord.druxtjs.org) or
**#druxt** on [Drupal Slack](https://drupal.org/slack).

## Contributing

Druxt is an open-source project, built by the community for the community.
See the [Contributing guide](./CONTRIBUTING.md) for how to get involved.

This repository includes a dev container (`.devcontainer/devcontainer.json`) for
VS Code, GitHub Codespaces and [DevPod](https://devpod.sh), with Node, Yarn
and all dependencies installed on first open.

<a href="https://devpod.sh/open#https://github.com/druxt/druxt.js"><img src="https://devpod.sh/assets/open-in-devpod.svg" alt="Open in DevPod!" height="32"></a>
<a href="https://codespaces.new/druxt/druxt.js?quickstart=1"><img src="https://github.com/codespaces/badge.svg" alt="Open in GitHub Codespaces" height="32"></a>

## License

[MIT](https://github.com/druxt/druxt.js/blob/HEAD/LICENSE)
