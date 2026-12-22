<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/router/banner.svg" alt="DruxtRouter provides Drupal routing for Nuxt, via Decoupled Router">

# DruxtRouter

[![npm](https://badgen.net/npm/v/druxt-router)](https://www.npmjs.com/package/druxt-router)
[![dev](https://badgen.net/npm/v/druxt-router/dev)](https://www.npmjs.com/package/druxt-router/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> Drupal router for Nuxt, powered by the Drupal Decoupled Router module.

DruxtRouter connects Nuxt routing to Drupal routing. A wildcard route resolves
each request through Drupal's
[Decoupled Router](https://www.drupal.org/project/decoupled_router), with path
aliases and redirects included. It then renders a DruxtEntity component for a
content entity route, or a DruxtView component for a Views page route. Your
Nuxt `pages/` directory keeps working alongside it, so a custom page can take
over any route.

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
     druxt: {
       baseUrl: 'https://api.umami.demo.druxtjs.org',
     },
   }
   ```

   Drupal needs the Druxt module too: see the [Druxt install steps](https://druxtjs.org/modules/druxt).

### Development releases

A merge to `1.0.x` that adds or changes a changeset publishes a development release under the `dev` tag:

```sh
npm i druxt-router@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## DruxtRouter component

Renders the Druxt component for the route that Drupal's Decoupled Router resolves.

```vue
<DruxtRouter path="/" />
```

Without a `path`, the component uses the Vue router's full path.

API: [DruxtRouter](https://druxtjs.org/api/packages/router/components/DruxtRouter)

## Languages

Each Drupal language with a URL prefix gets two routes, both with the language in `meta.langcode`:

| Route                            | Path          | Serves                      |
| -------------------------------- | ------------- | --------------------------- |
| `druxt-router__<langcode>__home` | `/<prefix>`   | The language's front page   |
| `druxt-router__<langcode>`       | `/<prefix>/*` | Every path under the prefix |

A prefix outside ASCII, such as `français`, is matched both as written and as a browser percent-encodes it. A language without a prefix, usually the default, is served by the `druxt-router` wildcard route. Druxt reads the prefixes from Drupal at build, and the `prefixes` option of the [`druxt` module](https://druxtjs.org/modules/druxt) overrides them, language by language. Druxt modules on these routes fetch in the route's language.

### With @nuxtjs/i18n

On a Druxt page, Drupal decides the language. [`@nuxtjs/i18n`](https://i18n.nuxtjs.org) is for your own pages and interface strings. Druxt adds its routes after every other module, so i18n leaves them alone in any module order.

Set i18n to agree with Drupal:

| i18n option             | Value                                                                                                                                                                                     |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `strategy`              | `prefix_except_default` when Drupal's default language has no prefix, `prefix` when every language has one. `no_prefix` and `prefix_and_default` don't match how Drupal serves languages. |
| `defaultLocale`         | Drupal's default langcode.                                                                                                                                                                |
| `locales`               | Each `code` is the Drupal langcode, such as `pt-br`. Each `iso` is the language tag, such as `pt-BR`.                                                                                     |
| `detectBrowserLanguage` | `false`. It redirects by i18n's locale, which can differ from the language Drupal serves.                                                                                                 |
| `rootRedirect`          | Not set, for the same reason.                                                                                                                                                             |
| `routesNameSeparator`   | The default. With `__`, i18n takes `druxt-router__es` for one of its own routes.                                                                                                          |

i18n builds a language's URL from its `code`. When Drupal's prefix for a language isn't its langcode, such as `/spanish` for `es`, your own pages are at `/es` and Druxt's at `/spanish`. To have one prefix, make Drupal's prefix the langcode.

On Druxt pages:

- `$i18n.locale` doesn't follow the URL. Read the language from `$route.meta.langcode`. The `druxt-router` route has none, so use `$druxt.options.defaultLangcode` there.
- `switchLocalePath()` doesn't know Drupal's translated paths. Link each language's front page at `/` followed by `$druxt.urlPrefix(langcode)`, as the default language's prefix can be empty.
- `nuxtI18nHead({ addSeoAttributes: true })` adds a second canonical link, and hreflang links that all point at the current page. Leave `addSeoAttributes` off.

## Deprecations

The [deprecations page](https://druxtjs.org/modules/router/deprecations) lists
the retired `DruxtRouter` client methods and `druxtRouter` store members, with
their replacements.

API: [DruxtRouter class](https://druxtjs.org/api/packages/router/router)

## Options

| Option              | Type      | Default                   | Description                                                                                   |
| ------------------- | --------- | ------------------------- | --------------------------------------------------------------------------------------------- |
| `router.middleware` | `boolean` | `true`                    | Whether to run the route middleware. When off, redirects aren't followed.                     |
| `router.pages`      | `boolean` | `true` if `pages/` exists | Whether the Nuxt `pages/` directory is used to generate routes.                               |
| `router.wildcard`   | `boolean` | `true`                    | Whether to install the wildcard route, and with it the routes for each language's URL prefix. |

`baseUrl` is required. It and the other base options are in the [Druxt module's options](https://druxtjs.org/modules/druxt).

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/router
- Community Discord server: https://discord.druxtjs.org
