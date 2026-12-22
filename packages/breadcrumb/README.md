<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/breadcrumb/banner.svg" alt="DruxtBreadcrumb: breadcrumb trails from the Drupal Decoupled Router">

# DruxtBreadcrumb

[![npm](https://badgen.net/npm/v/druxt-breadcrumb)](https://www.npmjs.com/package/druxt-breadcrumb)
[![dev](https://badgen.net/npm/v/druxt-breadcrumb/dev)](https://www.npmjs.com/package/druxt-breadcrumb/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> Render a breadcrumb trail in Nuxt from the Drupal Decoupled Router, with the DruxtBreadcrumb component and its theming options.

DruxtBreadcrumb builds a breadcrumb trail for the current route. It resolves
each parent path of the route through Drupal's Decoupled Router. The trail
follows your Drupal path hierarchy without configuration, and it themes like
every other Druxt component.

![Example DruxtBreadcrumb component](https://druxtjs.org/images/druxt-breadcrumb.png)

## Features

- Vue.js components:
  - **DruxtBreadcrumb** renders Drupal breadcrumbs by route

## Installation

> Included with [`druxt-site`](https://druxtjs.org/modules/site). Install it separately only when composing modules yourself.

1. Install the package:

   ```sh
   npm i druxt-breadcrumb
   ```

2. Add the module to `nuxt.config.js`:

   ```js
   export default {
     modules: ['druxt-breadcrumb'],
     druxt: {
       baseUrl: 'https://api.umami.demo.druxtjs.org',
     },
   }
   ```

   Drupal needs the Druxt module too: see the [Druxt install steps](https://druxtjs.org/modules/druxt).

### Development releases

A merge to `1.0.x` that adds or changes a changeset publishes a development release under the `dev` tag:

```sh
npm i druxt-breadcrumb@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## DruxtBreadcrumb component

Renders a list of breadcrumbs based on the active route.

```vue
<DruxtBreadcrumb />
```

API: [DruxtBreadcrumb](https://druxtjs.org/api/packages/breadcrumb/components/DruxtBreadcrumb)

## Options

`baseUrl` is required. It and the other base options are in the [Druxt module's options](https://druxtjs.org/modules/druxt).

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/breadcrumb
- Community Discord server: https://discord.druxtjs.org
