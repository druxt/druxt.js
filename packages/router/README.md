<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/router/banner.svg" alt="DruxtRouter provides Drupal routing for Nuxt, via Decoupled Router">

# DruxtRouter

[![npm](https://badgen.net/npm/v/druxt-router)](https://www.npmjs.com/package/druxt-router)
[![dev](https://badgen.net/npm/v/druxt-router/dev)](https://www.npmjs.com/package/druxt-router/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> Drupal router for Nuxt, powered by the Drupal Decoupled Router module.

DruxtRouter connects Nuxt routing to Drupal routing. A wildcard route catches
requests, resolves them through Drupal's
[Decoupled Router](https://www.drupal.org/project/decoupled_router) with path
aliases and redirects included, and renders the matching Druxt component for
the resolved entity or view. Your Nuxt `pages/` directory keeps working
alongside it, so a custom page can take over any route.

## Features

- Vue.js components:
  - **DruxtRouter** renders a Druxt component for the resolved Decoupled route
- Route providers:
  - **Content entity** routes resolve **DruxtEntity** components
  - **Drupal Views** page routes resolve **DruxtView** components

---

## Installation

> Included with [`druxt-site`](https://druxtjs.org/modules/site). Install it separately only when composing modules yourself.

1. Install the package:

   ```sh
   npm i druxt-router
   ```

2. Add the module to `nuxt.config.js`:

   ```js
   export default {
     modules: ['druxt-router/nuxt'],
   };
   ```

### Options

- `druxt.router.middleware`

  Type: `boolean`  
  Default: `true`

  Controls whether to execute the Route page middleware and process redirects.

- `druxt.router.pages`

  Type: `boolean`  
  Default: `true` if **pages/** directory exists, else `false`

  Controls whether the Nuxt **pages/** directory is used to generate routes.

- `druxt.router.wildcard`

  Type: `boolean`  
  Default: `true`

  Controls whether the wildcard route should be installed into the Nuxt/Vue router. The routes for each language's URL prefix are installed with it, so they need this option too.

---

### Development releases

Every change merged to `develop` is published under the `dev` tag:

```sh
npm i druxt-router@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## Vue.js components

### DruxtRouter

Renders a Druxt module router component based on the resolved route provided by the Drupal Decoupled Router module.

```vue
<DruxtRouter path="/" />
```

If no Path is provided, the component will default to the Vue router fullpath.

- For more details, refer to the [DruxtRouter API documentation](https://druxtjs.org/api/packages/router/components/DruxtRouter).

---

## Languages

Each Drupal language with a URL prefix gets two routes, both with the language in `meta.langcode`:

| Route                            | Path          | Serves                      |
| -------------------------------- | ------------- | --------------------------- |
| `druxt-router__<langcode>__home` | `/<prefix>`   | The language's front page   |
| `druxt-router__<langcode>`       | `/<prefix>/*` | Every path under the prefix |

A prefix outside ASCII, such as `français`, is matched both as written and as a browser percent-encodes it. A language without a prefix, usually the default, is served by the `druxt-router` wildcard route. Druxt reads the prefixes from Drupal at build, and the `prefixes` option of the [`druxt` module](https://druxtjs.org/modules/druxt) overrides them, language by language. Druxt modules on these routes fetch in the route's language.

### With @nuxtjs/i18n

On a Druxt page, Drupal decides the language. [`@nuxtjs/i18n`](https://i18n.nuxtjs.org) is for your own pages and interface strings. Druxt adds its routes after every other module, so i18n doesn't change them, whichever order the modules are listed in.

Set i18n to agree with Drupal:

- `strategy`: `prefix_except_default` when Drupal's default language has no prefix, or `prefix` when every language has one. `no_prefix` and `prefix_and_default` don't match how Drupal serves languages.
- Set `defaultLocale` to Drupal's default langcode.
- Give each of the `locales` the Drupal langcode as its `code`, such as `pt-br`. Its `iso` is the language tag, such as `pt-BR`.
- i18n builds a language's URL from its `code`. When Drupal serves a language under a prefix that isn't its langcode, such as `/spanish` for `es`, your own pages are at `/es` and Druxt's pages at `/spanish`. To have one prefix, make Drupal's prefix the langcode.
- `detectBrowserLanguage: false`, and no `rootRedirect`. Both redirect by i18n's locale, which can differ from the language Drupal serves the page in.
- Leave `routesNameSeparator` at its default. With `__`, i18n takes `druxt-router__es` for one of its own routes.

These don't work on Druxt pages yet:

- `$i18n.locale` doesn't follow a Druxt page's URL. Read the page's language from `$route.meta.langcode`, and on the `druxt-router` route, which has none, use `$druxt.options.defaultLangcode`.
- `switchLocalePath()` doesn't know Drupal's translated paths. Link each language's front page at `/` followed by `$druxt.urlPrefix(langcode)` instead, as the default language's prefix can be empty.
- `nuxtI18nHead({ addSeoAttributes: true })` adds a second canonical link, and hreflang links that all point at the current page. Leave `addSeoAttributes` off for Druxt pages.

---

## Deprecations

Retired `DruxtRouter` client pass-through methods and `druxtRouter` store
resource members, with their replacements, are listed on the
[deprecations page](https://druxtjs.org/modules/router/deprecations).

- For the routing API itself, see the
  [DruxtRouter API documentation](https://druxtjs.org/api/packages/router/router).

---

## Options

### Druxt Router options

These options are specific to this module.

| Option              | Type      | Required | Default                     | Description                                             |
| ------------------- | --------- | -------- | --------------------------- | ------------------------------------------------------- |
| `router.middleware` | `boolean` | No       | `true`                      | Whether to run the Route page middleware and redirects. |
| `router.pages`      | `boolean` | No       | `true` if **pages/** exists | Whether to parse the Nuxt `pages/` directory.           |
| `router.wildcard`   | `boolean` | No       | `true`                      | Whether to install the wildcard route.                  |

### Base Druxt options

These options are available to all DruxtJS modules.

| Option     | Type     | Required | Default    | Description                                                                  |
| ---------- | -------- | -------- | ---------- | ---------------------------------------------------------------------------- |
| `axios`    | `object` | No       | `{}`       | [Axios instance settings](https://github.com/axios/axios#axioscreateconfig). |
| `baseUrl`  | `string` | Yes      | `null`     | Base URL for the Drupal installation.                                        |
| `endpoint` | `string` | No       | `/jsonapi` | JSON:API Endpoint of the Drupal installation.                                |

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/router
- Community Discord server: https://discord.druxtjs.org
