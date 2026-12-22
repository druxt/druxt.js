<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/site/banner.svg" alt="DruxtSite: a decoupled Drupal site out of the box">

# DruxtSite

[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)
[![npm](https://badgen.net/npm/v/druxt-site)](https://www.npmjs.com/package/druxt-site)
[![dev](https://badgen.net/npm/v/druxt-site/dev)](https://www.npmjs.com/package/druxt-site/v/dev)

> Out-of-the-box decoupled Drupal sites with DruxtSite, wiring layout, blocks, menus and content together from one Nuxt module.

DruxtSite is the whole framework in one module. Install it and you get
routing, entities, blocks, menus, views and breadcrumbs preconfigured: the
`DruxtSite` component renders your Drupal theme's regions and content using
Drupal's own display configuration. Start here if you want a decoupled Drupal
site rather than individual building blocks.

![Drupal Umami Parity demo](https://druxtjs.org/images/umami.png)

## Features

- **Router** with path alias and redirect support for Entity and Views pages.
- **Vuex** store that loads JSON:API resources on demand.
- **Entity / Field** render system powered by Drupal display modes.
- **Block** region and **Content block** component rendering.
- **Views** and **Views blocks** via the [Drupal JSON:API Views module](https://www.drupal.org/project/jsonapi_views).
- **Breadcrumb**, **Menus** and more.
- **File Proxy** enabled by default, and support for API proxying.

## Installation

1. Install the package:

   ```sh
   npm i druxt-site
   ```

2. Add the module to `nuxt.config.js`:

   ```js
   export default {
     modules: ['druxt-site'],
     druxt: {
       baseUrl: 'https://api.umami.demo.druxtjs.org',
     },
   }
   ```

   Drupal needs the Druxt module too: see the [Druxt install steps](https://druxtjs.org/modules/druxt).

### Development releases

A merge to `1.0.x` that adds or changes a changeset publishes a development release under the `dev` tag:

```sh
npm i druxt-site@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## DruxtSite component

Renders all available block regions based on the specified theme.

```vue
<DruxtSite :theme="theme" />
```

API: [DruxtSite](https://druxtjs.org/api/packages/site/components/DruxtSite)

## Options

| Option        | Type      | Default | Description                                                                                   |
| ------------- | --------- | ------- | --------------------------------------------------------------------------------------------- |
| `site.layout` | `boolean` | `true`  | Adds a default layout when the site has no layouts directory.                                 |
| `site.theme`  | `string`  |         | The Drupal theme DruxtSite renders. Without it, the first theme the JSON:API returns is used. |

`baseUrl` is required. It and the other base options are in the [Druxt module's options](https://druxtjs.org/modules/druxt).

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/site
- Community Discord server: https://discord.druxtjs.org
