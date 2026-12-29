<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/router/banner.svg" alt="DruxtRouter provides Drupal routing for Nuxt, via Decoupled Router">

# DruxtRouter

[![npm](https://badgen.net/npm/v/@druxt/router)](https://www.npmjs.com/package/@druxt/router)
[![dev](https://badgen.net/npm/v/@druxt/router/dev)](https://www.npmjs.com/package/@druxt/router/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

The Druxt router module for Nuxt. It connects Nuxt routing to Drupal routing. A wildcard route catches each request and resolves its path through Drupal's [Decoupled Router](https://www.drupal.org/project/decoupled_router), with path aliases and redirects included. The `DruxtRouter` component then renders the Druxt component for the resolved entity or view. The Nuxt `pages/` directory keeps working beside it, so a page of your own can take over any route.

## Install

> Included with [`@druxt/site`](https://druxtjs.org/modules/site). Install it separately only when composing modules yourself.

```sh
npm i @druxt/router
```

It needs Node `^22.19.0`, `^24.11.0` or `>=26.0.0`, and Nuxt `^4.4.4`.

### Development releases

Every change merged to a release line is published under the `dev` tag:

```sh
npm i @druxt/router@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## Quick start

Add the module to `nuxt.config.ts`, with the Drupal base URL:

```ts
export default defineNuxtConfig({
  modules: ['@druxt/router'],
  druxt: {
    baseUrl: 'https://api.umami.demo.druxtjs.org',
  },
})
```

The module installs the wildcard route, so every path that has no page of its own is resolved by Drupal. To render a route yourself, use the component with its default slot:

```vue
<template>
  <DruxtRouter path="/">
    <template #default="{ route }">
      <h1>{{ route.label }}</h1>
    </template>
  </DruxtRouter>
</template>
```

## Options

Set these under `druxt.router` in `nuxt.config.ts`, such as `druxt: { router: { canonical: false } }`.

The `modules` entry takes the same options, as 1.x's did: `['@druxt/router', { wildcard: false }]`. Where both set an option, the entry's is used. A `baseUrl` in the entry is Drupal's base URL, and is used only when `druxt.baseUrl` is not set.

| Option       | Type      | Default                   | Description                                                                                                                              |
| ------------ | --------- | ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `canonical`  | `boolean` | `true`                    | Whether to emit the page's canonical link. See [Canonical link](#canonical-link).                                                        |
| `middleware` | `boolean` | `true`                    | Whether to run the `druxt-router` route middleware, which handles route errors and redirects.                                            |
| `pages`      | `boolean` | `true` if `pages/` exists | Whether to keep the pages of `pages/`, in the site and its layers. A page a module registers, such as core's sign-in page, always stays. |
| `wildcard`   | `boolean` | `true`                    | Whether to install the wildcard route.                                                                                                   |

`pages` is read only when `wildcard` is on, as on 1.x. With `wildcard` off, the site's own pages stay.

`middleware` is off for any value that is set and falsy, as on 1.x: `false`, or the `0` that an environment variable gives.

The module installs [`@druxt/core`](https://druxtjs.org/modules/core), and uses its options:

| Option     | Type     | Default    | Description                                      |
| ---------- | -------- | ---------- | ------------------------------------------------ |
| `baseUrl`  | `string` | Required   | The base URL of the Drupal site.                 |
| `endpoint` | `string` | `/jsonapi` | The JSON:API endpoint's path on the Drupal site. |

Reading settings at runtime:

- Read the router's settings with `useDruxtSettings().router`, and the site's address with `useDruxtSettings().siteUrl`.
- The router does not read the public runtime config directly, and `$druxt.settings` is gone.
- The shared client's options, such as `baseUrl`, are on `useNuxtApp().$druxt.options`.

## Components

| Component     | Prop      | Type                | Default               | Description                                              |
| ------------- | --------- | ------------------- | --------------------- | -------------------------------------------------------- |
| `DruxtRouter` | `path`    | `string`            | The Vue router's path | The path to resolve through Decoupled Router.            |
| `DruxtRouter` | `v-model` | A route             | None                  | A route to render, with no request to Drupal.            |
| `DruxtRouter` | `wrapper` | `boolean \| object` | None                  | An element around the module, or `false` for no wrapper. |

`DruxtRouter` renders the Druxt component for the route that Decoupled Router resolves.

```vue
<DruxtRouter path="/" />
```

- A route to a content entity renders `DruxtEntity`, from `@druxt/entity`.
- A Drupal Views page route renders `DruxtView`, from `@druxt/views`.
- The router installs neither of those modules. Each adds the wrapper the route renders through, `DruxtRouterEntity` or `DruxtRouterView`, and `@druxt/site` installs both. Install one of them, or give the site a wrapper of its own: otherwise the wildcard route's page is empty for that route in production. A `DruxtRouter` given its own default slot renders that slot instead.
- For a route error, the wrapper's default slot holds the error's status and message.
- The page title is the route's label.
- The title and the canonical link are the page's. A `DruxtRouter` given a `path` that is not the page's own sets neither, and renders that route as a part of the page.

For more details, see the [DruxtRouter API documentation](https://druxtjs.org/api/packages/router/runtime/components/DruxtRouter).

### Wrapper components

A wrapper component of your own can render a kind of route. `DruxtRouter` looks for the first of these names that the site has, here for an entity route on the front page in English:

```text
DruxtRouterEntityFrontEn
DruxtRouterEntityEn
DruxtRouterEntityFront
DruxtRouterDefaultEn
DruxtRouterEntity
DruxtRouterDefault
```

A route error uses `Error` in place of `Entity`, and a page that is not the front page uses `NotFront`. A route with no language has no names that end in a langcode.

A wrapper declares `druxtRouterProps`, and gets the `path`, the `route` and the `langcode`:

```vue
<script setup lang="ts">
const props = defineProps(druxtRouterProps)
</script>

<template>
  <DruxtDebug :json="route" />
</template>
```

A wrapper sets its own head. The 1.x `head()` with its `metatags` is gone, so call `useSeoMeta()` or `useHead()` in the wrapper.

## Composables

Nuxt auto-imports each of them.

| Name                          | What it does                                                             | Returns                  |
| ----------------------------- | ------------------------------------------------------------------------ | ------------------------ |
| `druxtRouterProps`            | The props a `DruxtRouter` wrapper declares: `langcode`, `path`, `route`. | Not a function           |
| `druxtRouterEntityProps`      | The props of a component that loads one entity of a route.               | Not a function           |
| `useDruxtRouter(props?)`      | Gets a wrapper's route and path.                                         | `{ route, path, model }` |
| `useDruxtRouterEntity(input)` | Loads one entity of a route.                                             | `{ entity, pending }`    |
| `useDruxtRouterStore()`       | Gets the `druxtRouter` Pinia store.                                      | The store                |

### druxtRouterProps and useDruxtRouter()

A `DruxtRouter` wrapper declares `druxtRouterProps` and calls `useDruxtRouter()` for its route and path.

```vue
<script setup lang="ts">
const props = defineProps(druxtRouterProps)
const { route, path } = useDruxtRouter(props)
</script>
```

Without props, `useDruxtRouter()` reads the route and the path from the module that renders the wrapper.

### useDruxtRouterEntity()

`useDruxtRouterEntity()` loads one entity of a route, for a component that is not a Druxt module.

| Input      | Default  | Description                                                   |
| ---------- | -------- | ------------------------------------------------------------- |
| `type`     | Required | The entity's JSON:API resource type, such as `node--page`.    |
| `uuid`     | Required | The entity's UUID.                                            |
| `mode`     | None     | The entity's display mode. It does not change what is loaded. |
| `langcode` | None     | The JSON:API language prefix the entity loads under.          |

- The input can be props, a ref or a getter. The entity follows the input.
- `entity` is `undefined` until it loads.
- Pass the language of the URL as `langcode`, not the entity's own langcode. On a monolingual site every entity's langcode is `en` and JSON:API has no prefix, so the entity's own langcode asks for a path that does not exist.

A route wrapper declares `druxtRouterProps`, whose `langcode` is the language of the URL, and passes it on:

```vue
<script setup lang="ts">
const props = defineProps(druxtRouterProps)
const { route } = useDruxtRouter(props)
const { entity } = useDruxtRouterEntity(() => ({
  type: route.value?.props?.type as string,
  uuid: route.value?.props?.uuid as string,
  langcode: props.langcode,
}))
</script>
```

A component that is given an entity's type and UUID declares `druxtRouterEntityProps` and passes its props whole:

```vue
<script setup lang="ts">
const props = defineProps(druxtRouterEntityProps)
const { entity } = useDruxtRouterEntity(props)
</script>
```

### The store

`useDruxtRouterStore()` holds the active route, the active redirect, and a cache of routes by pathname.

| Action                      | What it does                                                            | Returns                                      |
| --------------------------- | ----------------------------------------------------------------------- | -------------------------------------------- |
| `get(path)`                 | Gets a path's route and redirect, and makes them the active ones.       | `{ redirect, route }`, or `{ error, route }` |
| `getRoute(path)`            | Gets a route from Decoupled Router, and caches it.                      | The route                                    |
| `addRoute({ path, route })` | Adds a route to the cache.                                              | Nothing                                      |
| `setRoute(path)`            | Makes a cached route the active route. It also takes `{ path, route }`. | Nothing                                      |
| `setRedirect(redirect)`     | Sets the active redirect.                                               | Nothing                                      |
| `flushRoutes({ path? })`    | Removes one route from the cache, or every route.                       | Nothing                                      |

A `DruxtRouter` on the page resolves its route again when the store's copy of it is flushed, as a sign-out does through the Druxt store's `clearCache()`. It keeps its page until Drupal answers. A flush while the router's own lookup is out is followed too: the router asks again once that lookup answers. A router given its route by `v-model` asks nothing.

- The cache keys a route by its pathname. `/about?page=2`, `/about/` and `/about` are one route and one request.
- A stored route holds pathnames only. Decoupled Router's JSON:API links and the entity's canonical URL on the backend are not kept. On a site with resource type names of its own, `route.entity.resourceName` has the entity's.
- `get()` returns `{ error, route }` for a route error with a status code, such as a 403 or a 404, and doesn't set an active route.
- A failed lookup is cached only when Drupal answered with a 4xx. Any other failure is tried again on the next read.
- A Drupal without Decoupled Router answers every lookup with a 404 page of its own. The route error is then a plain `Not Found`, and the router logs a warning to check that the module is installed.

## The wildcard route and your pages

The module installs the wildcard route itself. Its middleware turns an unresolved path into a 404, and follows Drupal's redirects.

- A page at a specific path still takes that path over the wildcard.
- Do not add a catch-all page of your own at the root. It replaces the wildcard route, and the build warns when one is found.
- A catch-all page under a path, such as `pages/writing/[...slug].vue`, takes every path under `/writing`. Druxt doesn't resolve anything there, and Drupal's redirects there do not run. The build says so once for each such page.

## Route resolution

The middleware looks for a route in this order:

1. The store.
2. The target page's prerendered payload.
3. Drupal.

A prerender writes each page's route into its payload. Client navigation on a static build doesn't ask Drupal for a route it prerendered, and it works without a backend.

On a static build, in `druxt.static` mode, the middleware also reads the prerender manifest the build wrote:

- A redirect page in the manifest, such as the front page's alias, is followed with no request to Drupal. That is so when the store already has Drupal's answer for its path, with `hybrid` too.
- A generated page renders from its payload also when the store has an error for its path, such as a 403 that Drupal gave the visitor.
- A page the build didn't generate answers 404, also with no request to Drupal. That is so when the store already has Drupal's answer for its path, such as from a `<DruxtRouter>` with a `path`.
- With `druxt.static.hybrid`, the middleware asks Drupal about such a page instead. This is for a static site beside a live Drupal. It answers 404 when Drupal can't be reached.
- The middleware asks Drupal, even without `hybrid`, when it can't read the manifest, and for a generated page whose payload has no route. When Drupal can't be reached, such a navigation shows the error of that request, where a page missing from the manifest answers 404.

With `hybrid`, the browser asks Drupal at `druxt.baseUrl`. A static build has no server of its own for `druxt.proxy.api` to run on. Leave that option off, or have the static host pass the JSON:API endpoint and `/router/translate-path` on to Drupal. The endpoint is `druxt.endpoint`, `/jsonapi` by default. Pass both under each language's prefix too, such as `/es/jsonapi` and `/es/router/translate-path`, as the router asks under a path's prefix.

## The front page and languages

The front page has one URL. It is its language's prefixed root, `/en` on a site that serves English under `/en`, and `/` where the language has no prefix. Its alias, such as `/node`, redirects there with a 301. A static build writes the alias as a redirect page.

A language Drupal gained since the build is reached under its langcode, the prefix Drupal gives a new language. The site's prefixes lack it, so its front page is `/<langcode>`. Under another prefix, name the language in `druxt.prefixes`. Its pages have no route or proxied path of their own until the next build. The router reads the prefixes the client has, which are the build's with `druxt.prefixes` over them.

The router module reads the language prefixes from Drupal at build, and adds a route for each language that has a prefix:

- When Drupal refuses a production build's read, such as with the wrong build credentials, the build stops with core's `DRUXT_E01008`.
- When Drupal can't be reached, the build warns once and builds the routes for the languages `druxt.prefixes` sets, or the wildcard route alone.
- Any failure in development does the same.
- With `druxt.router.wildcard` off, the module doesn't add routes. It still reads the prefixes, for the proxy and the front page's home path.
- A language's route, `druxt-router__<langcode>`, takes its front page as well. 1.x added a second route for the front page, `druxt-router__<langcode>__home`. Link to `druxt-router__<langcode>` in its place.

The language of a page is the one served at its URL. `druxt.defaultLangcode` is for a read with no page.

- Decoupled Router doesn't report a langcode for a path with no prefix. Such a route is given the language served with no prefix, when that is not the default language, and its entity is read in it.
- A langcode Decoupled Router reports stays.
- This differs from 1.x for a site whose `defaultLangcode` names a language under a prefix while another has none. 1.x asked for an unprefixed page's content in the default language.

A path under a language's prefix is resolved under that prefix: `/es/recipes` asks Drupal at `/es/router/translate-path`. Decoupled Router resolves an unprefixed request in the default language. Asked under the prefix, Drupal answers in the path's own language, which covers its redirects and its labels. `router.pathPrefix(path)` gives the prefix a path starts with.

### With an i18n module

On a Druxt page, Drupal decides the language. An i18n module, such as [`@nuxtjs/i18n`](https://i18n.nuxtjs.org), is for your own pages and interface strings.

1.x added its routes once every module was set up, so a module that rewrites the routes never saw them. Druxt 2 adds them in Nuxt's `pages:extend` hook. Nuxt runs that hook's handlers in the order the modules are set up, which is the order of `modules`, and runs `pages:resolved` after them all:

- A module listed before the Druxt modules receives the pages without Druxt's routes in `pages:extend`.
- A module listed after them receives Druxt's routes too. One that adds a language prefix to every page it receives moves the wildcard route under each prefix.
- A module that changes the pages in `pages:resolved` receives Druxt's routes in any order.

List the i18n module before the Druxt modules, then check the routes the site ends with. `useRouter().getRoutes()` lists them. A right result has `druxt-router` once, at `/:pathMatch(.*)*`, and one `druxt-router__<langcode>` for each language under a prefix, at Drupal's prefix. Druxt's own tests run no i18n module, so make this check again when you upgrade either. If the routes are under the i18n module's prefixes, use that module's own setting for a page it is to leave alone.

Set the i18n module to agree with Drupal:

- Druxt's routes are at the prefixes Drupal serves, such as `/spanish` for `es`. An i18n module that builds a language's URL from its locale code puts your own pages at `/es`. For one prefix, make Drupal's prefix the langcode.
- Leave the default language without a prefix when Drupal serves it without one.
- A language's route is `druxt-router__<langcode>`, with `__` before the langcode. An i18n module that puts a separator in its own route names needs a different one.
- `DruxtRouter` sets the page's canonical link. An i18n module does not know Drupal's translated paths, so leave its own canonical and alternate links off on a Druxt page.

On a Druxt page, read the language from the route. `useRoute().meta.langcode` is the langcode on a language's route, and the wildcard route has none.

## Canonical link

`DruxtRouter` sets the page's canonical link. `druxt.router.canonical: false` turns it off.

- The link points at the page's own URL on this site. It is built from `druxt.siteUrl` when that is set, and from the request's origin otherwise.
- The path is the route's resolved path (the clean URL), not the requested one, under the app's `baseURL`. On the front page it is the home path.
- `druxt.siteUrl` is the production setting. A production server logs a warning while it is unset.
- The request's origin is the fallback for development. It follows the `X-Forwarded-Host` and `X-Forwarded-Proto` headers only with `druxt.proxy.trustForwarded`, which is for a front proxy that sets them. Any client can send those headers.
- `siteUrl` is also the answer for a host that builds the production branch under another origin, such as a branch-deploy URL. Without it, that origin would be published as the canonical.

## Coming from 1.x

- The Storybook integration is gone. 1.x added `DruxtRouter` stories to Nuxt Storybook. In development, the Route section of the Druxt tools shows the path, the entity Drupal resolved it to and the language prefix.
- The wildcard route's `params.pathMatch` is an array of the path's segments, as Vue Router gives a parameter that repeats. 1.x gave one string. It is absent on the front page. Read `useRoute().path` for the whole path.
- A module listed after the Druxt modules receives Druxt's routes. See [With an i18n module](#with-an-i18n-module).
- A route has one clean path, its `resolvedPath`, which the redirect and the canonical link both read. A route type of your own with no `canonical` has the path Decoupled Router resolved there. Its route redirects to that path, as a route of the default types does. On 1.x such a route did not redirect.

## Deprecations

The [deprecations page of `@druxt/compat`](https://druxtjs.org/modules/compat/deprecations) lists what 2.x changed or removed from the 1.x router. Each entry has its replacement.

## API

For the routing API itself, see the [DruxtRouter API documentation](https://druxtjs.org/api/packages/router/runtime/router).

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/router
- Community Discord server: https://discord.druxtjs.org
