<img src="https://raw.githubusercontent.com/druxt/druxt.js/2.0.x/packages/core/banner.svg" alt="Druxt: the core module, client, store and module contract">

# @druxt/core

[![npm](https://badgen.net/npm/v/@druxt/core)](https://www.npmjs.com/package/@druxt/core)
[![dev](https://badgen.net/npm/v/@druxt/core/dev)](https://www.npmjs.com/package/@druxt/core/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> The Druxt module for Nuxt 4: the configured client, the store and the module contract.

`@druxt/core` is the Nuxt module every other Druxt module builds on. It provides the three pieces the whole framework shares:

- **[DruxtClient](#druxtclient)**: the `@druxt/client` JSON:API client, configured from `druxt`. `useDruxtClient()` gives it to components.
- **[DruxtStore](#druxtstore)**: the Pinia store that caches resources and collections for all modules, from `useDruxtStore()`.
- **[DruxtModule](#druxtmodule)**: `useDruxtModule()`, the contract behind the theme-component suggestion system.

## Installation

1. Install the package:

   ```sh
   npm i @druxt/core
   ```

   Druxt runs on the site's own Pinia, a peer dependency. npm and pnpm install it with Druxt. Yarn doesn't install a peer dependency. A Yarn site adds it with `yarn add pinia`.

2. Add the module and your backend URL to `nuxt.config.ts`:

   ```ts
   export default defineNuxtConfig({
     modules: ['@druxt/core'],
     druxt: {
       baseUrl: 'https://api.umami.demo.druxtjs.org',
     },
   })
   ```

   \* _Replace `https://api.umami.demo.druxtjs.org` with your own Drupal backend._

3. In Drupal, install and enable the [Druxt module](https://www.drupal.org/project/druxt). Grant the permission called **access druxt resources** to the relevant roles. Missing this is the most common cause of site-wide JSON:API failures. See [Troubleshooting](https://druxtjs.org/how-to/troubleshooting) if requests are failing after install.

### Development releases

Every change merged to a release line is published under the `dev` tag:

```sh
npm i --save-exact @druxt/core@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## Quick start

With the module installed, a page reads Drupal through the client:

```vue
<!-- pages/index.vue -->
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

`getCollection()` returns the JSON:API document, so the resources are in `recipes.data`.

## Requirements

Nuxt 4.4.4 or later in the 4.x line, and Vue 3.5.

Druxt runs on the current Nuxt 4, which is on vite 8, and that is what it is developed and tested on. It also supports Nuxt 4.4, the last minor on vite 7, for a site that another integration keeps on vite 7.

## Compatibility

|               | Supported                                                                                                                                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nuxt          | 4.4.4 or later in the 4.x line. CI tests 4.4.4 and the workspace's own Nuxt.                                                                                                                                          |
| Vue           | 3.5                                                                                                                                                                                                                   |
| Vite          | 7 on Nuxt 4.4, 8 on Nuxt 4.5 and later, as Nuxt requires. Nuxt 4.5 and 4.6 need Vite 8.3 or earlier. See [below](#nuxt-45-and-46-with-vite-84).                                                                       |
| Node          | 22.19 or later in 22, 24.11 or later in 24, or 26 and later, as Nuxt 4 requires. Tested on 24.                                                                                                                        |
| Drupal core   | 10 or 11. `drupal/druxt` 1.2.2 declares `^10 \|\| ^11 \|\| ^12` and ended 8 and 9 support. 12 is declared but waits on JSON:API Menu Items. Tested against 10 and 11.                                                 |
| Drupal module | `drupal/druxt` ^1.2.2, which brings `decoupled_router`, `jsonapi_menu_items` and `jsonapi_views`. Earlier 1.2.x releases are incompatible with Decoupled Router 2.0.7 ([#3618675](https://www.drupal.org/i/3618675)). |

### Nuxt 4.5 and 4.6 with Vite 8.4

Nuxt 4.5 and 4.6 accept Vite 8.4, and a new install brings it, but their production build then stops with `EXTERNAL_MODULES_CANNOT_BE_TRANSFORMED_TO_MODULES` or `INVALID_EXTERNAL_ID`, naming `unctx`. It is [a Nuxt bug](https://github.com/nuxt/nuxt/issues/37335), and a site with pages and no Druxt has it too. Nuxt 4.7.0 fixes it, so update Nuxt:

```sh
npm i nuxt@^4.7.0
```

A site that stays on Nuxt 4.5 or 4.6 can keep Vite at 8.3 in its `package.json`, then run `npm i`:

```json
{
  "overrides": {
    "vite": "~8.3.8"
  }
}
```

What these bounds promise over time is stated in the [support and versioning policy](https://druxtjs.org/explanation/support-and-versioning).

Translated routes need Decoupled Router 2.1.0 or later. See the [multilingual guide](https://druxtjs.org/how-to/multilingual).

## Settings

The options go in the `druxt` block of `nuxt.config.ts`. Options given with the module's entry in `modules`, as `['@druxt/core', { … }]`, are read too. Where both set a key, the `druxt` block's value is used, as in 1.x. Core then writes the merged options to the `druxt` block, which the other Druxt modules read. The order of the Druxt modules in `modules` does not matter. A module listed before core sets core up first, with the options of core's entry.

A module's own settings, such as `druxt.menu`, can also go in the options of core's entry or of the module's own. The module's own entry takes precedence over the `druxt` block, and the block over core's entry.

| Option                 | Type                   | Default                 | Description                                                                                                                                     |
| ---------------------- | ---------------------- | ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `baseUrl`              | `string`               |                         | The Drupal backend URL. **Required.**                                                                                                           |
| `endpoint`             | `string`               | `'/jsonapi'`            | The JSON:API endpoint path. `api`, `/api` and `/api/` are one path.                                                                             |
| `siteUrl`              | `string`               | `''`                    | The site's public origin. Set it in production. Also `NUXT_PUBLIC_DRUXT_SITE_URL`. See [The site's origin](#the-sites-origin).                  |
| `filesUrl`             | `string`               | `''`                    | The origin Drupal's files are served from, such as a CDN's. Unset, `baseUrl` is used. See [File URLs](#file-urls).                              |
| `prefixes`             | `object`               | Read at build           | URL prefixes by langcode, used over the ones the build reads, such as `{ es: 'spanish' }`. See [Languages](#languages).                         |
| `defaultLangcode`      | `string`               | Read at build           | The language of a request that has no langcode. See [Languages](#languages).                                                                    |
| `proxy.api`            | `boolean`              | `false`                 | Proxy API requests via Nuxt ([guide](https://druxtjs.org/how-to/proxy)). See [Proxy](#proxy).                                                   |
| `proxy.files`          | `boolean\|string`      | `false`                 | Proxy Drupal files. A string sets the site, for a multi-site's directory.                                                                       |
| `proxy.trustForwarded` | `boolean`              | `false`                 | Pass on a front proxy's forwarding headers. Server only. See [Proxy](#proxy).                                                                   |
| `cache`                | `false\|object`        | On in production        | The server cache. `false` turns it off. Development runs without it. See [Server cache](#server-cache).                                         |
| `auth`                 | `object`               | Off                     | Signs visitors in through Drupal's Simple OAuth module, as [Signing in](#signing-in) describes.                                                 |
| `headers`              | `object`               |                         | Headers the server and the browser both send to Drupal. Every page contains them: don't set a secret here. See [Configuration](#configuration). |
| `forwardHeaders`       | `string[]\|false`      | None                    | Headers of a visitor's request that a server render sends Drupal. Unset or `false`, it sends none. See [Forwarded headers](#forwarded-headers). |
| `classes`              | `boolean\|object`      | `true`                  | Which of Druxt's classes the default output has. See [Classes](#classes).                                                                       |
| `anchors`              | `boolean\|'dev'`       | `'dev'`                 | Whether the default output has its anchors. Read at build. See [Anchors](#anchors).                                                             |
| `develMessages`        | `'devtools'\|'inline'` | `'devtools'`            | Where development says a module has no wrapper. See [Development tools](#development-tools).                                                    |
| `decoupledSettings`    | `boolean\|object`      | `true`                  | Reads Drupal's decoupled settings, as [Settings from Drupal](#settings-from-drupal) describes.                                                  |
| `static`               | `boolean\|object`      | Follows `nitro.static`  | The static mode, for a site served with no Drupal at run time, as [Static builds](#static-builds) describes.                                    |
| `build.auth`           | `object`               |                         | The credentials for build-time requests. See [Build credentials](#build-credentials).                                                           |
| `editing`              | `object`               | See [Editing](#editing) | Whether the site offers editing, and where a draft saves to.                                                                                    |
| `connections`          | `object`               |                         | Reserved for a later release. The module warns about each entry and ignores it.                                                                 |

Each other Druxt module reads its own key, such as `druxt.router`. See the [Nuxt module API](https://druxtjs.org/api/packages/core/module) for the full options list.

The module stops the build when `baseUrl` is empty, or has a user name and password in it. It warns about an unknown `develMessages` or `anchors` value, and uses the default.

A page in a build without the Druxt modules gets the client from `useNuxtApp().$druxt`. Auto-imports such as `useDruxtClient()` exist only when the module is registered.

### Composables

The module auto-imports these in the app:

| Composable                                       | What it gives                                                                                                                    |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `useDruxtClient()`                               | The configured [DruxtClient](#druxtclient).                                                                                      |
| `useDruxtStore()`                                | The [DruxtStore](#druxtstore).                                                                                                   |
| `useDruxtSettings(connection?)`                  | The resolved settings. See [Configuration](#configuration).                                                                      |
| `setDrupalSettings(connection, tiers, options?)` | Nothing. It sets Drupal's settings for one request. See [Settings from Drupal](#settings-from-drupal).                           |
| `useDruxtLanguages()`                            | `{ languages, defaultLangcode }`. See [Languages](#languages).                                                                   |
| `useDruxtPageLangcode(langcode?)`                | The language of a module on the page: its own langcode, else the language served at the page's URL. See [Languages](#languages). |
| `useDruxtFileUrl()`                              | A function that resolves a file URL: `(url) => { url, rewritten }`. See [File URLs](#file-urls).                                 |
| `useDruxtSiteLink()`                             | A function that finds a link to a Drupal file or to the site's own hosts. See [Links from Drupal](#links-from-drupal).           |
| `defineDruxtClasses(hook)`                       | Nothing. It registers a hook that rewrites class lists. See [Classes](#classes).                                                 |
| `useDruxtClasses()`                              | A function that gives the classes for an element: `(ctx) => string[]`.                                                           |
| `useDruxtAnchors()`                              | The anchors state: `{ enabled, requiredBy, disabledBy }`. See [Anchors](#anchors).                                               |
| `useDruxtEditStore()`                            | The store of drafts. See [The edit store](#the-edit-store).                                                                      |
| `useDruxtEditing(target?)`                       | `{ enabled, signedIn, permission }`. See [Permission and controls](#permission-and-controls).                                    |
| `useDruxtModule(props, contract)`                | A module's render function. See [DruxtModule](#druxtmodule).                                                                     |
| `useDruxtModuleContext()`                        | The context of the module a component renders in, or `undefined` outside one.                                                    |
| `druxtModuleProps`, `druxtModuleEmits`           | The props and the emits every module declares.                                                                                   |
| `useDruxtPageTitle()`                            | `{ owner, claim(owner) }`, for the component that renders the page's `h1`.                                                       |
| `useDruxtDevtools()`                             | `section()`, `event()`, `action()`, `note()` and `removeNote()`. See [Extending the tools](#extending-the-tools-from-a-module).  |
| `useDruxtAuth()`                                 | The sign-in state and actions. Only with `druxt.auth`. See [Signing in](#signing-in).                                            |
| `DRUXT_AUTH_SIGNED_IN`                           | The `name` of the error a sign-in rejects with while signed in. Only with `druxt.auth`.                                          |

On the server, `useDruxtServerSettings(event)` and `storeDrupalSettings(connection, tiers)` are auto-imported in Nitro. `useDruxtServerClient()` comes from `@druxt/core/server`.

### Components

| Component            | Props                                                | What it renders                                                                                                      |
| -------------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `Druxt`              | `module`, `propsData`, `inner`, `wrapper`, `v-model` | Any Druxt module by name: `module="entity"` renders `DruxtEntity`. No element of its own unless `wrapper` names one. |
| `DruxtWrapper`       | `moduleAttrs`, `moduleTag`                           | A module's default output, when the site has no wrapper component for it.                                            |
| `DruxtDebug`         | `json`, `summary`, `visible`, `kind`                 | JSON data, formatted for reading, in development only.                                                               |
| `DruxtEditControls`  | `type`, `id`, `langcode`, `field`, `delta`           | An editing module's controls. See [Permission and controls](#permission-and-controls).                               |
| `DruxtAuthLogin`     | `redirect`                                           | The sign-in form. Only with `druxt.auth`. See [The sign-in form](#the-sign-in-form).                                 |
| `DruxtDevelTemplate` | `component`, `options`, `props`, `slots`, `template` | The development tool that creates a wrapper component. It renders nothing in a production build.                     |

### Entry points

These entry points do not import a framework, so they run on the server, in the browser and outside Nuxt:

| Import                | Holds                                                                         |
| --------------------- | ----------------------------------------------------------------------------- |
| `@druxt/core/anchors` | The anchor attributes, `entityAnchors()`, `fieldAnchors()` and `findAnchor()` |
| `@druxt/core/classes` | The class naming rules and `resolveDruxtClasses()`                            |
| `@druxt/core/edit`    | The draft model                                                               |
| `@druxt/core/fields`  | `resolveEntityFields()`, which decides the fields in an entity request        |
| `@druxt/core/files`   | `resolveFileUrl()`, `resolveSiteLink()` and the other file and link rules     |
| `@druxt/core/markup`  | `filterFieldMarkup()`                                                         |
| `@druxt/core/routes`  | `DRUXT_API_BASE`, the path of Druxt's own server routes                       |

`@druxt/core/kit` has the build-time helpers for Druxt modules, such as `addDruxtDefaults()`, `addDruxtProxy()`, `druxtPrefixPaths()`, `installWithSettings()` and `requireDruxtAnchors()`. `@druxt/core/server` has the server's helpers.

## Configuration

The `druxt` block in `nuxt.config.ts` stays one flat object. The module splits it once, when the app builds, into three objects. Each has one owner:

| Object           | Holds                                                                                  | Where it lives                                                                               |
| ---------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Client options   | How to reach Drupal: `baseUrl`, `endpoint`, `proxy`, `cache` and the public `auth`     | Built for each side from the public config. The browser uses the proxy, the server does not. |
| Settings         | What modules read: `siteUrl`, `develMessages` and one key per module, such as `router` | `runtimeConfig.public.druxt`, read resolved through `useDruxtSettings()`                     |
| Private settings | `auth.clientSecret`, `cache.secret` and `build.auth.*`                                 | `runtimeConfig.druxt`, on the server only                                                    |

The public config, the client bundle and the payload never contain one of those.

`druxt.headers` is a client option, so it is public too: the browser sends those headers as the server does, and every page contains them. Set a header there only when every visitor may hold it, such as the password of a staging site. The build warns with `DRUXT_E01009` when one is `Authorization`, `Proxy-Authorization` or `Cookie`.

Read the settings with `useDruxtSettings()`, never `useRuntimeConfig().public.druxt`. The settings leave out the client options and the credentials. The client's options are on `useNuxtApp().$druxt.options`:

```ts
const settings = useDruxtSettings()
if (settings.develMessages === 'inline') {
  // ...
}
```

A server route reads the settings with `useDruxtServerSettings(event)`, which adds the settings Drupal marks server only. A route that needs a secret reads the private `runtimeConfig.druxt`.

### Build credentials

`build.auth` signs the build in to Drupal, so it can read what an anonymous visitor cannot, such as restricted display configuration. It is read at build only.

The build reads the site's languages first, and each request of that read gives up after 30 seconds. A Drupal that takes the connection and never answers then fails the read. The build goes on as it does when it cannot connect to Drupal. The build's other reads, such as the schemas, don't have this limit.

Each read of the decoupled settings has the same limit. After one has timed out, the build doesn't wait for the settings again while its modules are set up. A later step, such as a static build's copy of the logo and favicon, asks again. When the build gives up on a request, it cancels it, and the process can end with the build.

| Option                    | Type     | Falls back to               | Description                                                                      |
| ------------------------- | -------- | --------------------------- | -------------------------------------------------------------------------------- |
| `build.auth.clientId`     | `string` | `DRUXT_BUILD_CLIENT_ID`     | The Simple OAuth Consumer the build signs in with.                               |
| `build.auth.clientSecret` | `string` | `DRUXT_BUILD_CLIENT_SECRET` | The Consumer's secret. With the client id, it is the client credentials grant.   |
| `build.auth.username`     | `string` | `DRUXT_BUILD_USERNAME`      | A user name. With `password`, the build uses the password grant.                 |
| `build.auth.password`     | `string` | `DRUXT_BUILD_PASSWORD`      | The user's password.                                                             |
| `build.auth.scope`        | `string` | `DRUXT_BUILD_SCOPE`         | The scope the build requests. A Simple OAuth token has no roles without a scope. |

`build.auth.clientSecret`, when written in `nuxt.config`, stays in the build-time options for the build client. Other modules can read it at build time, so prefer the environment variable.

The server's own routes do not use the build's credentials. They read theirs at runtime. See [Environment variables](#environment-variables).

### Classes

`druxt.classes` decides which of Druxt's classes the default output has:

- `true`, the default, keeps every class.
- `false` keeps none.
- An object lists the parts and modifiers to keep, such as `{ items: false, modifiers: ['field'] }`.

A plugin rewrites the classes with `defineDruxtClasses((classes, ctx) => classes)`. The hook runs on the server and in the browser alike, so it must return the same list for the same input.

The entity module's README lists every class and the policy's parts. The naming rules and `resolveDruxtClasses()` are in `@druxt/core/classes`.

`filterFieldMarkup(html)`, from `@druxt/core/markup`, filters the markup a field's settings hold, such as its description. It filters as Drupal's `FieldFilteredMarkup` does:

- It keeps the tags `a abbr b big code del em i ins pre q small span strong sub sup tt ol ul li p br img`.
- A `<script>` or `<style>` is removed with its content. Any other tag is removed, and its text is left.
- On a kept tag, only `href`, `title`, `alt`, `src` and `class` stay.
- `href` and `src` stay only for an `http`, `https` or `mailto` URL, or a path relative to the site. A protocol-relative `//host` URL never stays.

The result is safe to set as `innerHTML`. It does not use a DOM.

### Anchors

The default output identifies the entities and fields it renders with data attributes. An inline editor, a diff view or the site's tests find the elements again by them. `@druxt/core/anchors` holds the contract:

| Attribute             | Holds                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------- |
| `data-druxt-entity`   | The entity's id, exactly as JSON:API returned it                                            |
| `data-druxt-type`     | The resource type, such as `node--recipe`                                                   |
| `data-druxt-langcode` | The entity's language, on an entity's root and a standalone field's, when Drupal returns it |
| `data-druxt-field`    | The field's public name, on each item                                                       |
| `data-druxt-delta`    | The item's index, on each item of a multi-value field                                       |

`entityAnchors()` and `fieldAnchors()` write them. `findAnchor()` finds an element again, by anchors that are all on that one element. An entity's anchors are on its root, and a field's are on the items inside it, so find the entity first. Where there is nothing to search, it gives `null`, never an error:

```ts
import { findAnchor } from '@druxt/core/anchors'

const root = findAnchor(document, { entity: uuid })
const item = findAnchor(root, { field: 'field_tags', delta: 1 })
```

`druxt.anchors` has three values:

- `'dev'`, the default: on in development, off in production.
- `true`: on everywhere.
- `false`: off everywhere.

A module that needs the anchors, such as an inline editor, turns them on in production with `requireDruxtAnchors()` from `@druxt/core/kit`:

```ts
import { requireDruxtAnchors } from '@druxt/core/kit'

const anchors = requireDruxtAnchors(nuxt, {
  module: '@druxt-contrib/fae',
  reason: 'it finds the fields an editor edits',
})
nuxt.hook('modules:done', () => {
  if (!anchors.enabled) logger.warn('Front-end editing is off: this site turned Druxt anchors off.')
})
```

- A site that sets `anchors: false` keeps them off, because explicit config wins over a module. The build then warns once for each requiring module, naming it and its reason.
- The state settles once every module is installed, whatever order the modules run in. A module reads it in a `modules:done` hook, as above.
- The `druxt:anchors` build hook receives the state too, as `{ enabled, requiredBy, disabledBy }`.
- Drupal's settings cannot change it.

In the app, `useDruxtAnchors()` gives the same state, so a module can tell its users:

```vue
<script setup lang="ts">
const { enabled } = useDruxtAnchors()
</script>

<template>
  <p v-if="!enabled">Front-end editing is off because this site disabled Druxt anchors.</p>
</template>
```

The Settings section of the development tools shows the state and the modules that required it.

### Environment variables

Set secrets at runtime, never in `nuxt.config.ts`, where they are part of the build.

| Variable                                                                                          | Sets                                      |
| ------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| `NUXT_PUBLIC_DRUXT_SITE_URL`                                                                      | `siteUrl`                                 |
| `NUXT_PUBLIC_DRUXT_FILES_URL`                                                                     | `filesUrl`                                |
| `NUXT_PUBLIC_DRUXT_BASE_URL`                                                                      | `baseUrl`, after the build                |
| `NUXT_PUBLIC_DRUXT_PREFIXES`                                                                      | `prefixes`, as a JSON object              |
| `NUXT_PUBLIC_DRUXT_DEFAULT_LANGCODE`                                                              | `defaultLangcode`                         |
| `NUXT_DRUXT_AUTH_CLIENT_SECRET`                                                                   | The confidential Consumer's secret        |
| `NUXT_DRUXT_CACHE_SECRET`                                                                         | The `POST /api/_druxt/cache/clear` secret |
| `NUXT_DRUXT_PROXY_TRUST_FORWARDED`                                                                | `proxy.trustForwarded`                    |
| `NUXT_DRUXT_BUILD_AUTH_CLIENT_ID`                                                                 | The server's own Consumer                 |
| `NUXT_DRUXT_BUILD_AUTH_CLIENT_SECRET`                                                             | The server's own Consumer's secret        |
| `NUXT_DRUXT_BUILD_AUTH_USERNAME`, `NUXT_DRUXT_BUILD_AUTH_PASSWORD`, `NUXT_DRUXT_BUILD_AUTH_SCOPE` | The server's password grant and scope     |

`DRUXT_AUTH_CLIENT_SECRET` and the `DRUXT_BUILD_*` variables still work when they are present at runtime.

### The site's origin

`druxt.siteUrl` is the site's public origin, such as `https://www.example.com`. Druxt uses it for these:

- The canonical link of a page.
- Links. An absolute URL on its host is a page of the site. See [Links from Drupal](#links-from-drupal).
- The `Secure` flag of the sign-in's cookies, which an https `siteUrl` sets. See [Token cookies](#token-cookies).
- The check that a sign-in request came from the site's own pages.
- The address Drupal gives in a [password reset](#password-reset) mail.

Unset, Druxt uses the origin of the request, and a password reset mail has Drupal's own address.

### Proxy

With `proxy.api`, the browser sends its requests for Drupal to the site's own origin. The proxy serves:

- The JSON:API, under each language's URL prefix.
- `/oauth/token` and `/oauth/userinfo`, when `druxt.auth` is set, and `/oauth/authorize` with `auth.credentials`. On a proxied path Drupal's Consumer decides which grants it takes: `auth.password: false` turns off the site's own password sign-in, not Drupal's password grant at `/oauth/token`.
- Drupal's session paths, with `auth.sessionProxy`. See [Drupal's session paths](#drupals-session-paths).
- The router's `/router/translate-path`, when `@druxt/router` is installed. It is also proxied under each language's prefix, such as `/es/router/translate-path`.
- The files directory, with `proxy.files`.

One server handler serves them all. It reads the base URL for each request, so `NUXT_PUBLIC_DRUXT_BASE_URL` set after the build moves the browser's requests and the server's together.

The request to Drupal:

- The method and the headers pass through, and the body streams through.
- `Host`, `Accept` and `Accept-Encoding` are not forwarded, so Drupal sees its own host. Nor is `Connection`, a header it names, or another header for one hop only, such as `TE` and `Proxy-Authorization`.
- `X-Forwarded-For`, `X-Forwarded-Host` and `X-Forwarded-Proto` are set from the site's own view of the request. Every other forwarding header the browser sent is dropped: `Forwarded`, `X-Real-IP`, and any `X-Forwarded-*` such as `X-Forwarded-Port` and `X-Forwarded-Prefix`.
- Of the browser's cookies, Drupal gets only its own session cookie: `SESS` or `SSESS` and a hash. A `cache.sessionCookie` pattern replaces that name, and Drupal then gets every cookie whose name the pattern matches. Keep it to Drupal's cookie. A pattern as wide as `.*` also sends another module's cookie, such as nuxt-auth-utils' `nuxt-session`. Drupal never gets Druxt's `druxt.auth.*` cookies, whatever the pattern. A request with none of Drupal's goes to Drupal without a `Cookie` header.
- When the site's server has the sign-in, the proxy sends the access token from its cookie as the `Authorization` header. A request that sends its own header keeps it. The proxy doesn't add that token to `/oauth/token`, `/oauth/authorize` and Drupal's session paths, which keep Drupal's session cookie. A token cookie that does not decode, such as a bare `%`, counts as none, and the request then keeps that cookie too.
- A request that sends `X-Druxt-Auth: none` gets neither the token nor Drupal's session cookie, so Drupal answers it as an anonymous visitor's. An `Authorization` header the request sends itself is passed on, and Drupal then answers as that header's user. The client sends that header with `auth: false`, and on every request of a signed-out visitor while the site's server has the sign-in. With the tokens in the browser, a signed-out visitor's requests send it when `auth.passwordSession` or `auth.credentials` is on. `/oauth/token`, `/oauth/authorize` and Drupal's session paths keep the cookie with it. To read as a Drupal session with no sign-in of the site's beside it, send the request without that header, such as with Nuxt's `$fetch`.
- A request the proxy adds the access token to goes without Drupal's session cookie, since the token says who asks. Drupal asks a write that brings its session cookie for a CSRF token, so with both a signed-in visitor's every save would be refused. With `auth.exposeToken`, the browser sends its own access token. The proxy leaves the session cookie off that request too, when the token is the one in the browser's `druxt.auth.access_token` cookie. A request that brings an `X-CSRF-Token` header keeps the cookie, and so does one with any other `Authorization` header. `/oauth/token`, `/oauth/authorize` and Drupal's session paths always keep it.

The response to the browser:

- A redirect passes through to the browser. A `Location` on Drupal's base URL becomes the same path on the site, always a path that starts with one `/`. A `Location` on another host is left as it is, as any reverse proxy leaves it. The browser then follows Drupal's redirect off the site.
- A cookie Drupal sets for its own host is set for the site's host.
- On an app with a `baseURL` such as `/app/`, the moved `Location` starts with it, as in `/app/node/1`. So does the path of a cookie Drupal sets.
- The response's encoding and length headers are recomputed.
- A header whose value contains the access token the proxy added is left out, and so is a cookie that contains it.
- A file, below `/sites/<site>/files/` or `/system/files/`, comes with `X-Content-Type-Options: nosniff`. A type that a browser opens as a document, such as HTML, XML or SVG, also gets a `Content-Security-Policy` of `sandbox`. Scripts in an uploaded page or SVG then don't run on the site's origin when a visitor opens its URL. An SVG that a page shows as an image displays as before. The policy is for those types alone.
- The headers for one connection are dropped. The other headers, and the body, come back as Drupal sent them.

#### Behind a front proxy

Behind a front proxy, such as a hosting platform's nginx, Drupal sees that proxy as every visitor. Its flood control counts them as one. Set `proxy.trustForwarded`, or `NUXT_DRUXT_PROXY_TRUST_FORWARDED=true` at runtime, to pass the front proxy's headers on:

- The visitor's address is added to the front proxy's `X-Forwarded-For` chain.
- Its other `X-Forwarded-*` headers pass through, such as `X-Forwarded-Host` and `X-Forwarded-Proto`, and its `X-Real-IP` too. A `Forwarded` header never does.

It is safe only when a front proxy the site trusts sets those headers on every request. Otherwise a browser can forge them. It is server only, in the private runtime config.

With the site's server in Drupal's `reverse_proxy_addresses`, and `reverse_proxy` on, Drupal reads the host of a request from `X-Forwarded-Host`. List the site's hosts in Drupal's `trusted_host_patterns` too, beside Drupal's own. Drupal then answers no other host.

#### Druxt's own routes

Druxt's own server routes sit under `/api/_druxt`, such as `/api/_druxt/cache/clear` and `/api/_druxt/auth/token`, in Nitro's `/api` namespace. Modules read the path from `DRUXT_API_BASE`, in `@druxt/core/routes` and `@druxt/core/kit`.

The routes for [signing in](#signing-in) are each registered only when an option needs them:

- `POST /api/_druxt/auth/token` makes the token requests of a sign-in and a refresh.
- `POST /api/_druxt/auth/logout` signs out.
- `POST /api/_druxt/auth/password` asks for a password reset, with `auth.passwordReset`.
- `POST /api/_druxt/auth/session` opens a Drupal session for a username and password, with `auth.credentials`.

Many Drupal sites serve JSON:API at `/api`. Set `endpoint: '/api'` with `proxy.api` on, and the proxy takes `/api/**`. Druxt's routes and the site's own `server/api` routes answer first, so Drupal never sees them.

- A path under `/api/_druxt` never reaches Drupal. One that no Druxt route takes, such as a `GET` to the `POST` token route, answers 404, where a proxy at `/api/**` would otherwise take it.
- A route of the site's, or of another module, answers only its own methods. A request to it with another method goes through the proxy to Drupal, such as a `GET` to a `POST`-only `server/api/login.post.ts`. Only Druxt's own paths answer 404 for one.
- A JSON:API endpoint at or under `/api/_druxt`, with or without a language prefix, fails the build with `DRUXT_E01006`.

### Forwarded headers

Forwarding is off by default. Set `forwardHeaders: ['accept-language']` to send the visitor's language to Drupal on a server render. Each request Druxt makes for the page then has the header, the router's lookup included.

Turn it on when Drupal negotiates the language from the browser, or when Decoupled Router resolves a path with no prefix in the request's language. It has a cost: the server cache keeps one answer for each value of a forwarded header.

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  druxt: {
    forwardHeaders: ['accept-language', 'x-site-region'],
  },
})
```

- `forwardHeaders` lists the request headers to send. Unset, `false` or an empty list sends none.
- Each header `cache.vary` names is sent too, by the same rules, as 0.26.0 sent it. A site that sets neither option sends none. A header `cache.vary` names that is never forwarded, such as `Cookie`, is left out, and the build warns.
- `NUXT_DRUXT_FORWARD_HEADERS` replaces the whole list at runtime, those of `cache.vary` included, as names separated by commas, such as `accept-language,x-site-region`. An unset or empty value, or `false`, sends none. Any other value sends none, and the server warns once. A header that is never forwarded stays refused.
- A header the visitor did not send is not sent. A value is sent trimmed. A value longer than 256 characters is not sent.
- `Cookie`, `Authorization`, `Proxy-Authorization` and `X-CSRF-Token` are not forwarded: Druxt's own sign-in, `druxt.auth`, sends a signed-in visitor's requests. Nor are `Host`, `Content-Length`, `Content-Type`, or a header for one connection, such as `Connection`. The build stops with `DRUXT_E01010` when the list includes one of them.
- The build, a prerendered page and the server's own reads forward none. The server's own reads are those that serve every visitor, such as the schema, the block placements and the date formats.
- The server cache keeps one answer for each value. It compares an `Accept-Language` value, or another that HTTP reads without case, in lower case, with each run of white space as one space. It compares any other value as it was sent. With no header forwarded, it keeps its entries as before.
- The rendered page adds each listed header to its `Vary`, after any it has. A cache in front of the site then keeps one page for each value.
- Nitro's own page cache, a route rule with `cache` or `swr`, does not read `Vary`. It renders a cached route with only the request headers its `cache.varies` names, so such a route forwards nothing. To keep one page for each language, set `cache: { varies: ['accept-language'] }` on the route.
- The proxy passes the browser's `Accept-Language` on to Drupal, as it passes each header it doesn't drop.

### File URLs

Drupal gives a file's URL as a path on its own origin, such as `/sites/default/files/logo.png`. The default output resolves it with `resolveFileUrl()`, from `@druxt/core/files`:

- With `proxy.files` on, a path in the proxied files directory stays on the site.
- A Drupal served under a path, such as `/drupal`, writes that path into a file's URL. The file's URL on the site is the one without it.
- With it off, or for a path outside that directory, the path is made absolute on `druxt.filesUrl`. That is the origin Drupal's files are served from, such as a CDN's. Without it, the path is made absolute on `druxt.baseUrl`. `NUXT_PUBLIC_DRUXT_FILES_URL` sets `filesUrl` at runtime.
- A static build, as `nuxt generate` makes it, has no server to proxy the files. Its file URLs are absolute, unless `druxt.static.files` keeps a public file on the site. [Static builds](#static-builds) describes that option. With `proxy.files` on and no `static.files`, the build warns once with `DRUXT_E01002`.

A wrapper resolves a file URL the same way with `useDruxtFileUrl()`, which is auto-imported. In development, a field notes a rewritten URL in the Druxt DevTools tab.

`resolveFileUrlsInHtml(html, resolve)` resolves each `src` and `href` under `/sites/<site>/files/` or `/system/files/` inside markup, such as an editor's inline image. It leaves the rest byte for byte.

### Links from Drupal

A link field and a menu link both hold a URL an editor entered. `resolveSiteLink()`, from `@druxt/core/files`, finds the URLs that are not what they look like:

- A path to a Drupal file, under `/sites/<site>/files/` or `/system/files/`, is not a page of the site. It is an `href` to the URL `resolveFileUrl()` gives, under no language prefix.
- An absolute URL on Drupal's host, or on one of the site's own, is a page of the site. It is a route: its path, with its query and hash. In a component the site's own are the host of `druxt.siteUrl` and the host the page was asked for at. Behind a front proxy, the forwarded host counts with `proxy.trustForwarded`, as it does for the canonical link.

Any other URL gets `undefined`, and the caller's own rule applies. `DruxtField` and `DruxtMenuItem` call it first, so a link field and a menu link to one place agree.

That includes a link item's own `uri`: an `entity:`, `internal:`, `base:` or `route:` URI, a path such as `/about`, and a fragment. 1.x's `getLinkUrl()` and `resolveLink()` answered those as well, and gave a route as a location object. Here `to` is a string. `DruxtField` and `DruxtMenuItem` resolve a link's `uri` in their default output. A wrapper of your own calls `linkTarget()` from `@druxt/entity/runtime`, which the link field follows.

In a wrapper, `useDruxtSiteLink()` gives the same answer. It is auto-imported:

```ts
const siteLink = useDruxtSiteLink()
siteLink('/sites/default/files/guide.pdf') // { href: 'https://api.umami.demo.druxtjs.org/sites/default/files/guide.pdf' }
siteLink('https://api.umami.demo.druxtjs.org/about?tab=1') // { to: '/about?tab=1' }
siteLink('/about') // undefined
```

When Drupal's address is left out of the pages, a URL on Drupal's host is not told from any other.

### Languages

The JSON:API is proxied under each language's URL prefix as Drupal is configured, such as `/english/jsonapi` for `en`. A prefix is proxied as the site writes it and as a request writes it, so `français` is proxied at `/français/jsonapi` and at `/fran%C3%A7ais/jsonapi`. The proxy sends Drupal the path as the browser wrote it, so a prefix with a `#` or a `?` in it is proxied too. The build reads the prefixes from Drupal:

- When the decoupled_settings module publishes `language.negotiation` to visitors, the build reads every prefix from it. That is the one way to learn a prefix that is neither the langcode nor the default language's.
- Otherwise, the default language's prefix comes from the unprefixed index, when Drupal answers at that prefix in the default language. A default language with no prefix is served unprefixed.
- Each other language's prefix comes from a probe at its langcode. The language Drupal answers in decides.
- A prefix the build cannot read is taken to be the langcode, with a warning.
- The unprefixed index's link to itself is trusted only at the endpoint or one segment below a prefix, such as `/english/jsonapi`. When it points at a deeper path, such as `/a/b/jsonapi`, the default language is probed at its langcode like any other, and the list marks no default language. 1.x served that language with no prefix. Set `druxt.defaultLangcode`, or that language's prefix in `druxt.prefixes`, to choose it.

Drupal's Dynamic Page Cache can give one language's index the links of another's. The build reads a prefix from the language of Drupal's answer, and from the index's own links only when Drupal doesn't send a `Content-Language` header.

When the read fails:

- When Drupal refuses a production build's read of the languages, such as with the wrong build credentials, the build stops with `DRUXT_E01008`. The site would otherwise route and proxy only its default language.
- When Drupal does not answer, as in a build that cannot connect to it, the build warns once and goes on with the languages `druxt.prefixes` sets, or with none. `druxt.defaultLangcode` alone doesn't add a prefix to a request then, so set that language's prefix in `druxt.prefixes` too.
- Any failure in development does the same. This lets the site start while Drupal is away.

A module of your own reads the languages with `getLanguages(options)` from `@druxt/core`. It rejects when the read fails, where 1.x's gave the languages `druxt.prefixes` sets. Catch it and go on with `optionLanguages(options)`, as Druxt's own modules do.

With no languages read and none in `druxt.prefixes`, the proxy serves only the unprefixed endpoint. A request under a language prefix misses it until a build reads them. A site that must build without Drupal sets every language's prefix in `druxt.prefixes`, as `{ en: '', es: 'es' }`.

The prefixes are read at build, so rebuild after changing them in Drupal. The client gets the same map. It sends a request in a module's language to Drupal under the prefix that language is served at.

Where the build cannot read a prefix, `druxt.prefixes` gives it, as `{ es: 'spanish' }`. The routes, the proxy and the client all use a prefix set there in place of the one read, and the build doesn't probe for it. Any other language keeps the prefix the build read. A language set there that Drupal does not list is added to the site's languages.

The language of a page is the one served at its URL. `defaultLangcode` is for a read with no page:

- A module on a page takes the page's language when it has no `langcode` of its own. That is the route's language, or else the language served at the path's prefix. A path with no prefix is in the language served with no prefix, when there is one. `useDruxtPageLangcode()` from `@druxt/core/runtime` gives it.
- A request without a langcode, outside a page, goes under the default language's prefix. The default language is the language of Drupal's answer to an unprefixed request. Set `druxt.defaultLangcode` to choose that language yourself. A langcode with an empty prefix in `druxt.prefixes` chooses it too.
- This differs from 1.x for a site whose `defaultLangcode` names a language under a prefix while another language has none. 1.x asked for an unprefixed page's content in the default language. Druxt 2 asks for it in the language served there.

Both options can be set when the site starts:

```sh
NUXT_PUBLIC_DRUXT_DEFAULT_LANGCODE=es
NUXT_PUBLIC_DRUXT_PREFIXES='{"es":"spanish"}'
```

`NUXT_PUBLIC_DRUXT_PREFIXES` is a JSON object, and its entries go over the built ones. The client follows both at once, on the server and in the browser, and so do links and `useDruxtLanguages()`. The page routes, the proxy's paths and the prerendered pages are written at build. A prefix the build did not have warns at server start with `DRUXT_E01011`, until the site is built again with it.

In the app, `useDruxtLanguages()`, which is auto-imported, gives the same languages with their prefixes. It also gives `defaultLangcode`, the site's default language: the language of a request without a langcode. That is the `defaultLangcode` option when it is set, or else the language served with no prefix, or the one Drupal answers in when every language has a prefix. With the option set to a language under a prefix, an unprefixed page is still in the language served there. Each language in the list has `default: true` when it is that language.

```ts
const { languages, defaultLangcode } = useDruxtLanguages()
```

The build writes the list to `#druxt/languages`, with `default: true` on the language it found to be Drupal's default, but without a `defaultLangcode` export of its own. Read the default language from `useDruxtLanguages()`, which puts the site's `defaultLangcode` and `prefixes` options over the build's mark.

### Drupal's address in the pages

Nuxt writes the public runtime config into every page, and `druxt.baseUrl` is in it. When the browser has no use for that address, Druxt leaves it out. The page then contains only the path Drupal is served under, and the browser's client takes the site's own origin. The server still has the whole address.

Druxt leaves it out when all of these hold:

- The browser does not send Drupal a request: the build is static and not `hybrid`, or `proxy.api` is on.
- The browser does not take a file from it: `druxt.filesUrl` is set, a static build copies its files with `static.files`, or a server proxies them with `proxy.files`.
- The site does not send a visitor to it to sign in: `druxt.auth` is not set, or on a server `auth.authorizeUrl` is set to an address of your own.

Otherwise the address stays in the pages, because the browser needs it.

With the address left out:

- `useRuntimeConfig().public.druxt.baseUrl` is not Drupal's address in the browser.
- A file outside Drupal's public files, such as a private file, needs `druxt.filesUrl` for its URL.

### Static builds

`druxt.static` is the static mode, for a site served with no Drupal at run time, as `nuxt generate` makes it.

- Unset, it follows `nitro.static`, which `nuxt generate` sets.
- `true` turns it on, and `false` turns it off.
- An object sets the options below, and the mode still follows `nitro.static`. That way, `static: { files: true }` applies to `nuxt generate` and leaves `nuxt build` a server build. Its `enabled` turns the mode on or off.

| Option           | Type                             | Default                | Description                                                                            |
| ---------------- | -------------------------------- | ---------------------- | -------------------------------------------------------------------------------------- |
| `static.enabled` | `boolean`                        | Follows `nitro.static` | Turns the static mode on or off, whatever the build.                                   |
| `static.routes`  | `boolean\|Array<string\|RegExp>` | `true`                 | Prerender Drupal's published pages. A list gives the resource types to prerender.      |
| `static.files`   | `boolean`                        | `false`                | Keep a public file's URL on the site, and copy each file a page names into the output. |
| `static.hybrid`  | `boolean`                        | `false`                | The site is beside a live Drupal, which the router and the views may ask at run time.  |

The mode switches these together:

- File URLs are absolute on `druxt.filesUrl` or `druxt.baseUrl`. See [File URLs](#file-urls).
- The build prerenders Drupal's published pages.
- The build writes a prerender manifest, `/api/_druxt/prerender.json` under the app's `baseURL`. It lists the pages the build generated, and the redirect pages it wrote by source, such as the front page's alias.
- The public config marks the build static, with `files` and `hybrid`. `useDruxtStaticBuild()`, from `@druxt/core/settings`, reads it.

#### The pages a static build prerenders

- Each language's root is a page.
- So is every published node and taxonomy term of the types the JSON:API index lists. Each is under its language's URL prefix, at its alias when it has one, and otherwise at its system path.
- The pages are read through the build client. Unpublished content that a signed-in build may see is filtered out by status.
- A failed read stops the build, because the static site would be missing that type's pages. The error message includes each type and language the build could not list.
- `routes: false` turns the list off. The build then generates what Nitro's crawler reaches by following links, as a 0.x static build did.
- A list gives the types to prerender, for a site that renders only some of them: `routes: ['node--article']`, or a RegExp such as `/^node--/`. The build stops on a string that is not one of the site's node or taxonomy term types. A misspelt one would otherwise leave its pages out.
- The `druxt:prerender` build hook gets the set of paths before Nitro does. A module or the site's `nuxt.config.ts` adds paths to it, or removes them.
- Nitro's own `nitro.prerender.routes`, and the links it crawls, are added as usual.

A build has no visitor's session, so each page's content is read as an anonymous visitor reads it, whatever credentials the build listed the pages with. Display configuration and block placements are read with the build's credentials.

#### The manifest and the router

Core writes the manifest, and `@druxt/router` reads it. With the router:

- Client navigation reads a generated page's route from its payload, and follows a redirect page from the manifest. It doesn't send Drupal a request.
- A page the build did not generate answers 404, also with no request to Drupal. The manifest decides, because a static site's visitors may not reach Drupal at all. The build writes the app's `404.html`. Set the static host to serve that file for a path it has no file for. Some hosts do so by default, and others serve a 404 page of their own, which the router never sees. With it, the router gives the 404 on a hard load and on client navigation alike.
- `hybrid: true` has the router ask Drupal about such a page instead, for a static site beside a live Drupal. It answers 404 when Drupal cannot be reached.

Without the router, the site's own pages decide what an unbuilt path shows, whatever `hybrid` is.

#### A static site beside a live Drupal

`hybrid: true` is for a static site whose visitors can reach Drupal. The browser then asks Drupal for these:

- A page the build did not generate, with `@druxt/router`.
- The results of a view with `query.bypassCache`, with `@druxt/views`. The view reads them again once a generated page has hydrated, and keeps the build's rows when that read fails.

A `DruxtEntity` on a generated page is not read again when the page mounts. It renders what the build read, whatever `hybrid` is.

#### Copying the files

`files: true` copies the files into the build:

- A path in Drupal's public files, under `/sites/<site>/files/`, stays on the site, under the app's `baseURL`.
- Once the pages are written, the build copies each file a page names, in its HTML or its payload, into the output. It reads the file from `druxt.filesUrl` or `druxt.baseUrl`.
- An image style's file is made as it is copied.
- A file Drupal does not answer is left out, with `DRUXT_E01005`.
- A private file, under `/system/files/`, stays absolute on Drupal.
- The build can't set a file's headers, so the copies don't have the ones [the proxy](#proxy) adds. Configure the static host to send `X-Content-Type-Options: nosniff` for `/sites/<site>/files/`, and `Content-Security-Policy: sandbox` for the HTML, XML and SVG files there. Under a `baseURL` of `/docs/`, that is `/docs/sites/<site>/files/`. Without the policy, a script in an uploaded page or SVG can run on the site's origin when a visitor opens the file's URL.

In development, turn on `proxy.files` so the development server serves the same paths.

```js
export default defineNuxtConfig({
  druxt: {
    baseUrl: 'https://api.umami.demo.druxtjs.org',
    static: { files: true },
  },
  nitro: {
    prerender: {
      // Leave Drupal's user pages out of the static build, under a language's prefix too.
      ignore: [/^(?:\/[^/]+)?\/user(?:\/|$)/],
    },
  },
  hooks: {
    // Leave one content page out of the list.
    'druxt:prerender'(routes) {
      routes.delete('/internal-notes')
    },
  },
})
```

`nitro.prerender.ignore` leaves a path out however the build finds it. The `druxt:prerender` hook changes Druxt's list alone, so Nitro's crawler still adds a page that another page links to.

### Settings from Drupal

The [`decoupled_settings`](https://www.drupal.org/project/decoupled_settings) module for Drupal publishes what a frontend's Consumer needs: the site's name, slogan, logo, favicon, theme and regions. Core reads them when Drupal has the module. The module is optional, and without it the settings come from `nuxt.config.ts` alone.

| Option                         | Type       | Default                   | Description                                                                               |
| ------------------------------ | ---------- | ------------------------- | ----------------------------------------------------------------------------------------- |
| `decoupledSettings`            | `boolean`  | `true`                    | `false` turns the read off, and drops what an earlier run stored.                         |
| `decoupledSettings.consumerId` | `string`   | The connection's Consumer | The Consumer whose settings Drupal resolves, by client id.                                |
| `decoupledSettings.assets`     | `boolean`  | `true`                    | Serves the logo and favicon from the site's own origin, under `/api/_druxt/settings/`.    |
| `decoupledSettings.public`     | `string[]` | None                      | Exposed config objects to publish to the browser as well, by name, such as `system.site`. |

The read:

- It runs when the server starts, while `nuxt generate` builds the pages, and again on a Druxt cache clear. It never runs on a request.
- A running server takes requests while the first read runs. With no stored settings from an earlier run, a page rendered then has the name, logo and regions of `nuxt.config.ts`. That lasts until the first read ends.
- In a static build, a page waits for the first read before it uses the settings, with the build's credentials or as an anonymous visitor. The wait is 30 seconds at most. After that the build cancels the read. Then, or when the read fails, it goes on and warns once. The pages rendered without Drupal's settings keep what `druxt.site` sets, so set the values there that those pages need.
- Because it uses the server's client, the server needs its credentials at run time, in `NUXT_DRUXT_BUILD_AUTH_*`, to read settings an anonymous visitor may not.
- It fills `site.name`, `site.slogan`, `site.frontPage`, `site.logo`, `site.favicon`, `site.theme`, `site.regions` and `site.regionsHidden` in the public tier. `@druxt/site` and the branding block of `@druxt/blocks` read them.
- The whole document goes to the server tier, under `decoupled`. A signed-in read can hold settings a visitor may not see, so only the `site` keys and the objects named in `decoupledSettings.public` reach the browser.
- Each of the two files keeps its extension in its path on the site, such as `/api/_druxt/settings/assets/logo.svg`.
- On a server, each file is served with a `Content-Security-Policy` of `sandbox`. A script in an SVG logo then never runs on the site's origin, even when a visitor opens the file's URL.
- Of the other headers the file's host sends, only those that describe the file are passed on, such as `Content-Type` and `ETag`.
- A redirect from the file's host goes on to the browser, as with a proxied file. The server never follows one, and neither does the static build's copy. The build then warns with `DRUXT_E01005`, and the file is missing from the site. For a static build, configure Drupal with the file's final URL.
- A static build has no server to serve them. With `static.files`, the build copies the logo and favicon to those paths, and doesn't set headers for them. Configure the static host to send `Content-Security-Policy: sandbox` for `/api/_druxt/settings/assets/` under the app's `baseURL`. With a `baseURL` of `/docs/`, that is `/docs/api/_druxt/settings/assets/`. Without that header, a script in an SVG logo can run on the site's origin when a visitor opens the file's URL. Without `static.files`, they point at Drupal.

Each answer from Drupal has a log line and a fallback:

| Answer                | Log line                              | The settings                 |
| --------------------- | ------------------------------------- | ---------------------------- |
| No such module        | One line at the info level.           | From `nuxt.config.ts` alone. |
| The reader is refused | A warning with the permission's name. | From `nuxt.config.ts` alone. |
| No answer             | A warning.                            | As the last read left them.  |

In Drupal, grant the reader the `read decoupled settings` permission: the anonymous role for a public site, or the role of the build's Consumer.

Core keeps the settings in two tiers:

- **Public**: settings for the browser. `useDruxtSettings()` reads them from Nuxt state, so they reach the payload.
- **Server**: settings Drupal marks server only. They stay in Nitro's `druxt` storage and on the request, and never reach the browser.

`useDruxtSettings()` resolves the defaults, then the public tier, then the config, so `nuxt.config.ts` and the environment always win over Drupal. A config key left `undefined`, or set to an empty string, does not erase a value from Drupal. An array in the config replaces Drupal's whole, an empty one too. With nothing read from Drupal, both tiers are empty and nothing changes.

A module can store settings from another source in the same tiers.

Such a module stores both tiers at server start, and while `nuxt generate` builds static pages, from a Nitro plugin:

```ts
// server/plugins/drupal-settings.ts
import { useDruxtServerClient } from '@druxt/core/server'
// The fetcher's own reader, which splits what Drupal returns into the two tiers. It lives in Nuxt's `shared/`
// directory, which both plugins read. Nitro would load a file beside this one as a plugin of its own.
import { readDrupalSettings } from '#shared/read-drupal-settings'

export default defineNitroPlugin(async () => {
  const client = await useDruxtServerClient()
  const { publicSettings, serverSettings } = await readDrupalSettings(client)
  await storeDrupalSettings('default', { public: publicSettings, server: serverSettings })
})
```

- A call with one tier keeps the other.
- Calls for one connection write one after another, so two that overlap, such as one per tier, keep both.
- That holds within one server process. Instances that share a storage driver each write on their own, so store both tiers in one call there.

To set the settings for one request during a server render, the fetcher calls `setDrupalSettings()` from a server-only plugin:

```ts
// plugins/drupal-settings.server.ts
// The same reader as the Nitro plugin's. Core neither exports nor imports it.
import { readDrupalSettings } from '#shared/read-drupal-settings'

export default defineNuxtPlugin(async () => {
  // Fresh values for this request, over what the Nitro plugin above stored.
  const { publicSettings, serverSettings } = await readDrupalSettings(useDruxtClient())
  setDrupalSettings('default', { public: publicSettings, server: serverSettings })
})
```

- The public tier is merged over the stored one. A key stored at server start stays unless the request's tier sets it. Objects merge key by key, and arrays are replaced.
- Pass `{ replace: true }` as the third argument to replace the stored public tier instead.
- The server tier goes on the request, in place of the stored one.
- Pass a server tier only from a server-only plugin or `storeDrupalSettings()`. A universal plugin's source is bundled for the browser, server tier and all, even though the browser drops the value.

Each settings function takes a connection name, `default` unless named. Other connections, in `druxt.connections`, are reserved for a later release. The module warns about any other name and uses the flat keys.

### Writing a settings fetcher

Core reads Drupal's decoupled settings itself. A module that reads settings from another source, such as a contrib Drupal module's, follows the same pattern.

- It registers its own option with `addDruxtDefaults()` from `@druxt/core/kit`.
- For a source that resolves by Consumer, it falls back to the connection's Consumer. `connectionsFrom()` from `@druxt/client` gives that one, as `connections.default.consumer`.
- The module writes what it reads with `storeDrupalSettings()`, as above.
- Core's own read stores the `default` connection's settings whole, and clears them once Drupal publishes none. A site whose own fetcher stores them sets `druxt.decoupledSettings: false`.

## Signing in

`druxt.auth` signs visitors in to Drupal through Simple OAuth, with `useDruxtAuth()` and the `DruxtAuthLogin` component:

```ts
export default defineNuxtConfig({
  druxt: {
    baseUrl: 'https://drupal.example',
    auth: { clientId: 'my-site', password: true },
  },
})
```

| Option                     | Type              | Default                         | Description                                                                                                                                                                         |
| -------------------------- | ----------------- | ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth.clientId`            | `string`          |                                 | The Simple OAuth Consumer's client id. **Required** with `auth`.                                                                                                                    |
| `auth.clientSecret`        | `string`          |                                 | The Consumer's secret. Prefer `NUXT_DRUXT_AUTH_CLIENT_SECRET` at runtime.                                                                                                           |
| `auth.passwordClientId`    | `string`          |                                 | The client id of a Consumer of its own for the password grant.                                                                                                                      |
| `auth.scope`               | `string`          |                                 | The scopes a signed-in visitor needs, separated by spaces. A list, as druxt-auth 0.x took one, is joined with a space. See [Scope](#scope).                                         |
| `auth.authorizeUrl`        | `string`          | `/oauth/authorize` on `baseUrl` | Where a visitor is sent to sign in on Drupal.                                                                                                                                       |
| `auth.login`               | `string\|boolean` | `'/user/login'`                 | The path of the login page the build adds. `false` adds none, and `true` is the default path. See [Signed-in pages](#signed-in-pages).                                              |
| `auth.callback`            | `string`          | `'/callback'`                   | The path of the authorization code grant's callback page.                                                                                                                           |
| `auth.guard`               | `boolean`         | `false`                         | Keep every page behind sign-in. See [Signed-in pages](#signed-in-pages).                                                                                                            |
| `auth.home`                | `string`          | `'/'`                           | Where a visitor goes after a sign-in that has no return address.                                                                                                                    |
| `auth.logout`              | `string`          | `'/'`                           | Where a visitor goes after a sign-out without a path.                                                                                                                               |
| `auth.tokenUrl`            | `string`          | `/oauth/token`                  | The token endpoint the browser asks. The site's own route replaces it when the server has the sign-in.                                                                              |
| `auth.userInfoUrl`         | `string`          | `/oauth/userinfo`               | The OpenID Connect userinfo endpoint.                                                                                                                                               |
| `auth.password`            | `boolean`         | See below                       | Whether the username and password sign-in is offered.                                                                                                                               |
| `auth.exposeToken`         | `boolean`         | `false`                         | Keep the tokens in cookies the page's scripts can read, as they are without `proxy.api`. See [Token cookies](#token-cookies).                                                       |
| `auth.passwordSession`     | `boolean`         | `false`                         | Open a Drupal session with the password sign-in. See [A Drupal session](#a-drupal-session).                                                                                         |
| `auth.drupalLogin`         | `string`          | `/user/login?_format=json`      | Drupal's JSON login, for a [Drupal session](#a-drupal-session).                                                                                                                     |
| `auth.drupalLogout`        | `string`          | `/user/logout?_format=json`     | Drupal's JSON logout, for a Drupal session.                                                                                                                                         |
| `auth.sessionLogout`       | `string`          |                                 | A route of the site's own on Drupal that ends a Drupal session Druxt did not open.                                                                                                  |
| `auth.sessionLogoutMethod` | `string`          | `'post'`                        | The method that route takes.                                                                                                                                                        |
| `auth.csrfToken`           | `string\|false`   | `/session/token`                | Where the server reads the CSRF token it sends that route, as `X-CSRF-Token` and as its `token` query. `false` sends none.                                                          |
| `auth.sessionProxy`        | `boolean`         | `false`                         | Proxy Drupal's own session paths for the site's own code. See [Drupal's session paths](#drupals-session-paths).                                                                     |
| `auth.credentials`         | `boolean`         | `false`                         | Sign in with a username and password and no password grant. See [A username and password through Drupal's authorize step](#a-username-and-password-through-drupals-authorize-step). |
| `auth.passwordReset`       | `boolean\|string` | `false`                         | Offer the password reset. See [Password reset](#password-reset).                                                                                                                    |

`password` offers the username and password sign-in, through the `POST /api/_druxt/auth/token` route:

- Left unset, it is on when `auth.clientSecret` or `auth.passwordClientId` is set at build.
- Set `password: true` when the Consumer's secret arrives only at runtime, in `NUXT_DRUXT_AUTH_CLIENT_SECRET`, or when the Consumer is public and has no secret. The route adds the secret when one is set, and otherwise lets Drupal decide.
- The site's server sends the username and password to `druxt.baseUrl`, as `auth.credentials` does too. Use an `https` address there in production, unless the server and Drupal share a private network. Druxt also takes an `http` one, for local development and for such a network.
- `password: false` turns the password sign-in off. With `proxy.api` on, the route stays for the authorization code grant and the refresh, and refuses the password grant with a 400.

On Drupal, the password sign-in needs:

- The `simple_oauth_password_grant` module, which gives Simple OAuth its password grant. Without it, Drupal answers `unsupported_grant_type`.
- A Consumer that lists the `password` grant, and `refresh_token` to stay signed in. It can be public, with no secret.
- A scope that lists the `password` grant too, for each role the signed-in visitor needs. See [Scope](#scope).

The example backend in `examples/drupal` is set up this way. Its Consumer `druxt` is public, with PKCE, and has the `authorization_code`, `password` and `refresh_token` grants. Its authenticated role may grant codes, for the code grant sign-ins.

### Signed-in pages

The build adds two pages. A page the site already has at either path wins.

- The site's page is found in any letter case, and with or without a slash at its end, as the router matches it. With `router.options.sensitive` set in `nuxt.config`, a page in another case is another page.
- The site's login page is also found under one optional route parameter, such as the language prefix of `pages/[[langcode]]/user/login.vue`. Under a required one, such as `pages/[langcode]/user/login.vue`, it doesn't answer `/user/login`. The build then adds its own page there too.

The build's own pages:

- A login page at `auth.login`, `/user/login` by default.
- The authorization code grant's callback page at `auth.callback`, `/callback` by default.

A callback page of the site's own still finishes the sign-in. The core plugin exchanges the code as the app starts on that page, as nuxt/auth did for druxt-auth 0.x. A sign-in that Drupal refused ends there too. To show a failure, the page calls `handleCallback()` itself, as it mounts. Its call joins the plugin's while that one is running, and a call made after it ended is refused as a callback already taken:

```vue
<script setup lang="ts">
// app/pages/callback.vue
import { DRUXT_AUTH_SIGN_IN_REFUSED } from '@druxt/core/runtime'

const failed = ref('')
onMounted(() =>
  useDruxtAuth()
    .handleCallback(useRoute().query)
    .catch((error) => {
      failed.value =
        error.name === DRUXT_AUTH_SIGN_IN_REFUSED
          ? 'Drupal refused the sign-in.'
          : 'Sign in failed. Try again.'
    }),
)
</script>

<template>
  <p v-if="failed" role="alert">{{ failed }}</p>
  <p v-else>Signing in…</p>
</template>
```

The `name` of the error `handleCallback()` rejects with says what failed:

| `name`                        | When                                                                                                                                   |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `DRUXT_AUTH_CALLBACK_REFUSED` | This browser did not start the callback, or already took it.                                                                           |
| `DRUXT_AUTH_SIGN_IN_REFUSED`  | Drupal sent the visitor back with an `error` in place of a code, as it does when their role may not grant codes. `error.error` has it. |
| Any other                     | The sign-in failed another way, such as when Drupal refused the code.                                                                  |

Druxt's own callback page has a message for each. The message of a `DRUXT_AUTH_SIGN_IN_REFUSED` error ends with Drupal's reason, which can say that the user denied the request when their role was refused. Show the visitor a message of your own instead. After either failure at Drupal, the site asks Drupal to close a session the sign-in opened. The build auto-imports `useDruxtAuth()`, and `@druxt/core/runtime` exports it with both constants.

A page that only a signed-in visitor may see names the `druxt-auth` route middleware:

```ts
definePageMeta({ middleware: 'druxt-auth' })
```

A signed-out visitor goes to the login page instead, with the page they asked for in the `redirect` query. They come back there once signed in.

To keep every page behind sign-in, set `auth.guard`:

```ts
export default defineNuxtConfig({
  druxt: {
    baseUrl: 'https://drupal.example',
    auth: { clientId: 'my-site', scope: 'editor', guard: true },
  },
})
```

A page then says who else may see it, in its page meta. The `auth` key means the same on a page with the middleware in its own page meta, and on a parent page it counts for its children:

| Page meta                           | A signed-out visitor   | A signed-in visitor                                         |
| ----------------------------------- | ---------------------- | ----------------------------------------------------------- |
| None                                | Goes to the login page | Sees the page                                               |
| `definePageMeta({ auth: false })`   | Sees the page          | Sees the page                                               |
| `definePageMeta({ auth: 'guest' })` | Sees the page          | Goes to the page in the `redirect` query, or to `auth.home` |

The login page is a guest page without its page meta, and the callback page is open to everyone. An unknown path gives the site's not found page.

A sign-in with no page to come back to goes to `auth.home`, and `useDruxtAuth().logout()` with no path goes to `auth.logout`. Both are `/` unless set. They are nuxt/auth's `redirect.home` and `redirect.logout`.

- `auth.login: false` leaves the login page out. The middleware then sends a signed-out visitor to `/login`, as druxt-auth 0.x did, so the site's own page there signs them in.
- For a login page of the site's at another path, set `auth.login` to that path.

### The sign-in form

`DruxtAuthLogin` signs a visitor in with a username and password, when `password` or `credentials` is on, or through Drupal's own sign-in page.

When the visitor is signed in, it shows who is signed in and a **Sign out** button in place of the form. It signs no one in: a visitor signs out before signing in as someone else.

- The server render reads the session's cookies, so a signed-in visitor never sees the form, not even before the page hydrates.
- Signing out reloads the page the visitor is on, which then shows the form.

A sign-in that fails shows a message, and emits it with `error`. It never repeats Drupal's own text:

| The failure                                                               | The message                                                                                 |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| A wrong username or password, or an account or address that Drupal blocks | Check the username and password, then try again. Repeated attempts are blocked for a while. |
| A 5xx answer, or none, as when Drupal cannot be reached                   | Sign-in is unavailable right now. Try again later.                                          |
| An account that Drupal does not let sign in here                          | This account is not permitted to sign in here.                                              |
| A Consumer without the password grant                                     | Drupal does not take this sign-in from this site, so no password can work here.             |
| A Drupal session the site did not open                                    | A Drupal session is already open in this browser. Sign out of it first.                     |
| Any other failure                                                         | Sign in failed. Try again.                                                                  |

```html
<div class="druxt-auth-login druxt-auth-login--signed-in">
  <p class="druxt-auth-login__user">Signed in as Editor.</p>
  <button type="button" class="druxt-auth-login__sign-out">Sign out</button>
</div>
```

The `strategy` prop picks one sign-in, by its druxt-auth 0.x name:

```vue
<DruxtAuthLogin strategy="drupal-password" redirect="/account" />
```

- `drupal-password` shows the username and password form of the password grant, and no other sign-in.
- `drupal-authorization_code` shows the button for Drupal's own sign-in page. With `auth.credentials`, it also shows the form, which then signs in through the authorization code grant.
- Without the prop, the form offers each sign-in the site has.

To replace the markup:

- A `DruxtAuthLoginDefault` wrapper replaces the form, and a `DruxtAuthLoginSignedIn` wrapper replaces the signed-in state.
- A wrapper with the strategy in its name replaces the form for that strategy, before `DruxtAuthLoginDefault`: `DruxtAuthLoginDrupalAuthorizationCode` or `DruxtAuthLoginDrupalPassword`. Without the prop, the strategy is the one the form's fields sign in with.
- Each takes the props it declares of `busy`, `capabilities`, `credentials`, `error`, `loggedIn`, `reset`, `user`, `submit`, `signInWithDrupal`, `signOut` and `resetPassword`.
- `capabilities` says what the form offers: `credentials` for the username and password fields, `password` for the password grant behind them, `drupal` for Drupal's own sign-in page, and `resetPassword` for the [password reset](#password-reset). `reset` is true once a reset link has been asked for.
- A template in the component's default slot gets them all, and renders both states.
- `submit()` and `signInWithDrupal()` do nothing while the visitor is signed in, whatever markup calls them.

The pages keep the same rule:

- The login page sends a visitor who is already signed in on to the page in its `redirect` query, from the server. Its form then has no **Sign out** button to show. A site whose only sign-in is that page places `<DruxtAuthLogin />` on another page as well, such as in its header, for a signed-in visitor to sign out. A link of its own can call `useDruxtAuth().logout()` instead.
- The callback page sends them on to the page the sign-in was for, and exchanges no code.

`useDruxtAuth()` keeps the same rule wherever a site calls it. When the visitor is signed in, `loginWithPassword()`, `loginWithCredentials()` and `loginWithDrupal()` send nothing to the token route or to Drupal, and the session and `user` stay as they are. They reject with an error whose `name` is `DRUXT_AUTH_SIGNED_IN`. The build auto-imports that constant with `useDruxtAuth()`. So a site tells the refusal from a failed sign-in by the name, never by the message:

```ts
const auth = useDruxtAuth()
try {
  await auth.loginWithPassword({ username, password })
} catch (error) {
  if ((error as Error).name !== DRUXT_AUTH_SIGNED_IN) throw error
}
```

To sign in as someone else, sign out first. `await useDruxtAuth().logout('/user/login')` signs out and reloads the login page, which then shows the form.

### A Drupal session

A token signs a visitor in to the JSON:API alone. Drupal's own pages read Drupal's session cookie, and a token does not sign a visitor in to them. A site that proxies those pages, such as the admin pages or a preview, sets `auth.passwordSession`:

```ts
export default defineNuxtConfig({
  druxt: {
    baseUrl: 'https://drupal.example',
    proxy: { api: true },
    auth: { clientId: 'my-site', password: true, passwordSession: true },
  },
})
```

The site's server then opens a Drupal session with the password sign-in, and asks Drupal to close it at the sign-out:

- The token route signs in to Drupal's JSON login first, with the same username and password. Drupal refuses wrong credentials there, before any token request.
- The browser gets Drupal's session cookie, on the site's own host. The logout token stays in an `httpOnly` cookie, `druxt.auth.logout_token`. Scripts cannot read that cookie, and the proxy does not send it to Drupal.
- A sign-in that Drupal's token endpoint then refuses closes the session again. When Drupal can't be reached for that, Drupal keeps the session until it expires. The browser was given neither its cookie nor its logout token.
- `useDruxtAuth().logout()` asks Drupal to close the session, through `POST /api/_druxt/auth/logout`. So does the client's own `logout()`, as `useDruxtClient().auth.logout()`, wherever the tokens are. The visitor is signed out of the site whatever Drupal answers. Drupal keeps a session when it can't be reached, or answers with an error other than a 403. It also does when it answers with an HTML page, or with a redirect to its logout confirmation form. The server then logs it, and clears Drupal's session cookie and the logout token from the browser. Drupal's own pages on the site then show no one signed in. Drupal keeps that session until it expires.
- When the site's server has the sign-in, a sign-in by code closes the Drupal session the site opened for the sign-in before it. So does a password sign-in without `auth.passwordSession`. A session that `auth.credentials` opened for the code closes only when that sign-in fails. A sign-in with an empty username or password closes one too. Whatever Drupal answers, the session's cookies are cleared from the browser as at a sign-out, and the server logs a session that Drupal keeps. A newer sign-in's cookies stay when that answer comes late.
- `useDruxtAuth().loginWithDrupal()` closes a Drupal session the site still has open, such as after Drupal refused a refresh the browser sent to it. It asks before the visitor goes to Drupal's own sign-in page.
- A refresh that Drupal refuses signs the visitor out, and closes the Drupal session with it. Its cookies are cleared from the browser as at a sign-out, whatever Drupal answers. That goes for a page load whose server render refreshes the sign-in too. With the tokens in the browser, it also goes for a refresh through the token route, as `auth.passwordSession` makes it. When two tabs refresh one sign-in together through that route, Drupal is asked once, and each tab gets the new tokens. A tab that sends an older refresh token is refused. The Drupal session goes on when another tab's refresh succeeds, whichever answer comes first. A refresh that the browser sends to Drupal itself leaves the Drupal session open until the sign-out or the next sign-in. The signed-out client's requests go to Drupal without its cookie. A Drupal page the site proxies still gets it.
- The token route then sets cookies, so it only takes a sign-in or a refresh from the site's own pages, as in [Token cookies](#token-cookies).

The server opens the session as the proxy asks Drupal. `Host` is Drupal's own. The visitor's address, and the site's host and scheme, go in the forwarding headers. Drupal names its session cookie from the host and the scheme it sees, so each later request through the proxy finds the session. With the site's server listed in Drupal's `reverse_proxy_addresses`, those are the forwarded ones, and the cookie is `SSESS…` for https and `SESS…` for http.

A page proxy of the site's own must send Drupal the same: `Host` left as Drupal's, and the same `X-Forwarded-Host` and `X-Forwarded-Proto`. Otherwise Drupal looks for another cookie, and the visitor signs in but sees Drupal's pages signed out:

- When TLS ends at a front proxy in front of the site's server, set `proxy.trustForwarded`. Without it, Druxt tells Drupal the request came over http, and a page proxy that passes on the visitor's https names another cookie. The site's server warns once when it opens a Drupal session for a request that names https this way.
- A page proxy that sends the visitor's host in `Host` names another cookie too. It finds the session only when Drupal lists the site's server as a reverse proxy, and so reads that same host from Druxt's `X-Forwarded-Host`.

A page proxy must also pass Drupal's redirects back to the browser. Nitro's `proxy` route rule follows them on the server. After a save, the browser then shows the saved page's HTML while its address stays at the edit form. Set `redirect: 'manual'` on the rule, or on the fetch of a server route of the site's own:

```ts
export default defineNuxtConfig({
  routeRules: {
    '/node/*/edit': {
      proxy: {
        to: 'https://drupal.example/**',
        fetchOptions: { redirect: 'manual' },
      },
    },
  },
})
```

The rule passes the `Location` on as Drupal wrote it. When it names Drupal's own host, the browser goes there, so a server route of the site's own has to rewrite it.

A Drupal session that is already open in the browser is never reused. On a shared browser it may be another person's:

- A session the site opened is closed with its logout token, and the sign-in goes on. When Drupal does not close it, the sign-in is refused, the session's cookies are cleared from the browser and the server logs it. The next sign-in can then open its own.
- Any other session refuses the sign-in. The token route answers 409 with the error `session_in_use`. `loginWithPassword()` rejects with an error that has `sessionInUse` set, and `DruxtAuthLogin` tells the visitor to sign out of that session first.
- Drupal core cannot end a session it gave no logout token for. Add a route to Drupal that can, and set `auth.sessionLogout` to its path. The server then ends that session and signs in.
- The logout_token module gives an open session the token Drupal's own JSON logout reads, at `/session/logout/token`. With it, set `sessionLogout: '/user/logout?_format=json'` and `csrfToken: '/session/logout/token'`. The server sends the token in that route's `token` query, where Drupal reads it, as well as in `X-CSRF-Token`, which a route protected as core's writes reads. A `token` query already in the path is kept.

`auth.drupalLogin`, `auth.drupalLogout`, `auth.sessionLogout` and `auth.csrfToken` are in the options table of [Signing in](#signing-in). Each is a path on Drupal's base URL that starts with one slash. A request with the visitor's session cookie goes to no other host: the token route answers 500 with the option's name for any other value. For `auth.drupalLogout`, the build already stops with the option's name and its value. One that is set wrong at runtime keeps no one signed in: the sign-out answers 204, and the server logs the option's name.

### A username and password through Drupal's authorize step

`auth.credentials` signs a visitor in with a username and password through the authorization code grant. It doesn't need the `simple_oauth_password_grant` module or a secret, as with druxt-auth 0.x's `drupal-authorization_code` strategy:

```ts
export default defineNuxtConfig({
  druxt: {
    baseUrl: 'https://drupal.example',
    proxy: { api: true },
    auth: { clientId: 'my-site', credentials: true },
  },
})
```

- `DruxtAuthLogin` shows its username and password fields. `useDruxtAuth().loginWithCredentials({ username, password })` signs in from the site's own code.
- The browser posts the credentials to `POST /api/_druxt/auth/session`. The site's server opens a [Drupal session](#a-drupal-session) with them, and the same rules apply to a session that is already open.
- The browser then goes to `/oauth/authorize` on the site's own origin. The proxy passes that request to Drupal with the session's cookie and no access token. Drupal sends the visitor back to the callback page with the code.
- The Consumer needs **Automatically authorize this client** set. Otherwise Drupal shows its consent page at that step.
- The visitor's role needs Simple OAuth's **Grant OAuth2 codes** permission, `grant simple_oauth codes`. Without it, Drupal sends the visitor back to the callback page with `error=access_denied` in place of a code, and the sign-in fails though the password was right. Drupal's own sign-in page, `loginWithDrupal()`, needs it too.
- When a sign-in fails at the callback, the site asks Drupal to close the session again.

With `auth.password` on as well, the form signs in with the password grant. Without `proxy.api`, the site sends `/oauth/authorize` to Drupal itself, with Drupal's session cookie.

### Drupal's session paths

druxt-auth 0.x proxied five of Drupal's paths for a Drupal session, and a 1.x site's own code may ask them. With `proxy.api`, `auth.sessionProxy` proxies them again:

- `/user/login`, `/user/logout` and `/user/password`, for a `POST` with a `_format` query, such as `?_format=json`. Drupal's JSON routes take that method and need that query. A `GET` goes to the page the site has at the path, such as the login page.
- A `POST` to one of those three without `_format` never reaches Drupal. The proxy answers it with a 303 to the same path, which the site's page then answers. The login form sends such a post when the visitor submits it before the page's scripts load.
- `/oauth/authorize` and `/session/token`, for each method.

The proxy sends each with Drupal's session cookie and without the access token. Druxt's own sign-in, sign-out and password reset don't use these paths: the site's server asks Drupal for them. `auth.credentials` proxies `/oauth/authorize` without this option.

### Password reset

`auth.passwordReset` offers a password reset. Drupal mails the account a link to set a new password.

- `DruxtAuthLogin` shows a **Reset password** button in its form. It asks for a link for what the visitor typed in the username field: a username, or an email address. On a site without a username and password sign-in, the button is in a form with that field alone, beside the one for Drupal's sign-in page.
- `useDruxtAuth().resetPassword(value)` asks from the site's own code. It looks up a value with an `@` as an email address, and any other as a username. A Drupal username may contain `@`, so give the field for those accounts: `resetPassword('editor@example.com', 'name')`.
- Both go through `POST /api/_druxt/auth/password` on the site, which asks Drupal's JSON password route.

The answer does not say whether an account exists:

- The route answers 204 with an empty body whatever Drupal answers. Drupal's own answer says whether it has the account, and whether its flood control stopped the request.
- The form then shows `If that account exists, a reset link is on its way.` and emits `reset`. It reports only a site it could not reach, and keeps the button for another try.
- The route only takes a request from the site's own pages. It sends Drupal the visitor's address in `X-Forwarded-For`, and none of the browser's cookies.

Drupal's flood control counts the visitor's address only when Drupal's settings list the site's server as a reverse proxy. Otherwise it counts each visitor as the site's server.

A string in place of `true` is the path of Drupal's JSON password route on Drupal's base URL, `/user/password?_format=json` by default.

Drupal writes the link in its mail, for the address it sees the request at. The link is under the URL prefix of the account's language, such as `/en/user/reset/…`:

- By default that is Drupal's own address, the one in `druxt.baseUrl`. Visitors need to be able to reach it.
- With `druxt.siteUrl` set, Druxt sends Drupal the host and scheme of `siteUrl` in `X-Forwarded-Host` and `X-Forwarded-Proto`. Drupal uses them with `reverse_proxy` on in its `settings.php`, and the site's server in `reverse_proxy_addresses`. The link then has the site's address.
- With no `druxt.siteUrl`, Druxt leaves both headers off, and the link has Drupal's own address. A request's own `Host`, or a front proxy's `X-Forwarded-Host`, never sets the link's address.
- With `reverse_proxy` on, list the site's hosts in Drupal's `trusted_host_patterns`, beside Drupal's own. Drupal then answers a request only for a host on that list, whichever header names it. An example for a site at `www.example.com` is `$settings['trusted_host_patterns'] = ['^www\.example\.com$', '^drupal\.example$'];`.

Druxt doesn't proxy the pages behind the link. When the link has the site's address, the site proxies them to Drupal itself: `/user/reset/**`, and the account form at `/user/*/edit`, where the visitor sets the new password. Add both again under each language's prefix:

```ts
const drupalPage = {
  // The site's own address, as Drupal sees it from Druxt.
  headers: { 'X-Forwarded-Host': 'www.example.com', 'X-Forwarded-Proto': 'https' },
  fetchOptions: { redirect: 'manual' as const },
}

export default defineNuxtConfig({
  routeRules: {
    '/user/reset/**': { proxy: { to: 'https://drupal.example/user/reset/**', ...drupalPage } },
    '/user/*/edit': { proxy: { to: 'https://drupal.example/**', ...drupalPage } },
    '/en/user/reset/**': {
      proxy: { to: 'https://drupal.example/en/user/reset/**', ...drupalPage },
    },
    '/en/user/*/edit': { proxy: { to: 'https://drupal.example/**', ...drupalPage } },
  },
})
```

Drupal answers the link with redirects, and opens a session for the visitor on the way to the account form. The rules hand each redirect to the browser, and the two headers keep the redirects and the session's cookie on the site's address. [A Drupal session](#a-drupal-session) says what else a page proxy needs.

### Coming from druxt-auth 0.x

Druxt 2 has druxt-auth 0.x's sign-in in `@druxt/core`, without nuxt/auth. The `druxt-auth` module entry and its options are now `druxt.auth`:

```ts
// 0.x: nuxt.config.js
export default {
  modules: [
    'druxt',
    ['druxt-auth', { clientId: 'my-site', clientSecret: 'from-the-consumer', scope: ['editor'] }],
  ],
  druxt: { baseUrl: 'https://drupal.example' },
}
```

```ts
// 2.x: nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@druxt/core'],
  druxt: {
    baseUrl: 'https://drupal.example',
    auth: { clientId: 'my-site', scope: 'editor' },
  },
})
```

Set the secret at runtime, in `NUXT_DRUXT_AUTH_CLIENT_SECRET`.

A 0.x site also set nuxt/auth's own options, under the top-level `auth` key of `nuxt.config`. The build reads each of them that `druxt.auth` has an option for. A `druxt.auth` option wins when both are set.

| 0.x, under `auth`                                                             | 2.x, under `druxt.auth`     |
| ----------------------------------------------------------------------------- | --------------------------- |
| `redirect.callback`, `redirect.login`                                         | `callback`, `login`         |
| `redirect.home`, `redirect.logout`                                            | `home`, `logout`            |
| The `authorization` endpoint of `strategies['drupal-authorization_code']`     | `authorizeUrl`              |
| Its `token` and `userInfo` endpoints                                          | `tokenUrl`, `userInfoUrl`   |
| Its `credentials` and `scope`                                                 | `credentials`, `scope`      |
| The `session` of `strategies['drupal-password']`                              | `passwordSession`           |
| The `drupalLogin`, `drupalLogout` and `passwordReset` endpoints of either one | The option of the same name |
| Their `sessionLogout`, `sessionLogoutMethod` and `csrfToken` endpoints        | The option of the same name |

The build warns for what it does not read, by name:

- Each other key of those two strategies.
- A strategy of the site's own.
- nuxt/auth's other options, such as `auth.cookie` and `auth.defaultStrategy`.

What a 0.x site's own code called has a 2.x name:

| 0.x                                                             | 2.x                                                                                    |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `$auth.loggedIn`, `$auth.user`, `$auth.logout()`                | `useDruxtAuth()`, with `loggedIn`, `user` and `logout()`                               |
| `$auth.loginWith('drupal-password', { data })`                  | `useDruxtAuth().loginWithPassword({ username, password })`                             |
| `$auth.loginWith('drupal-authorization_code')`                  | `useDruxtAuth().loginWithDrupal()`                                                     |
| `$auth.loginWith('drupal-authorization_code', { credentials })` | `useDruxtAuth().loginWithCredentials({ username, password })`, with `auth.credentials` |
| `$auth.strategy.resetPassword()`                                | `useDruxtAuth().resetPassword()`, with `auth.passwordReset`                            |
| `middleware: 'auth'` on a page                                  | `definePageMeta({ middleware: 'druxt-auth' })`                                         |
| `router: { middleware: ['auth'] }` in `nuxt.config`             | `druxt.auth.guard: true`                                                               |
| `auth: false` or `auth: 'guest'` on a page's component          | `definePageMeta({ auth: false })` or `definePageMeta({ auth: 'guest' })`               |

`@druxt/compat` keeps `$auth` and the `auth` middleware working while a site moves. Without it, Nuxt fails a route whose page has `middleware: 'auth'` with `Unknown route middleware: 'auth'`, and does not render the page.

The username and password sign-in sends `auth.scope`. In 0.x it left the scope out, whatever the `scope` option was. Simple OAuth 6 falls back to a Consumer's own scopes for the authorization code grant, but not for the password grant. A password sign-in without a scope then gets a token with no roles. For each scope in `auth.scope`, turn on the password grant in Drupal, or the sign-in is refused.

Nuxt 4 does not read `router.middleware`. A build whose `nuxt.config` still has `auth` in it warns, and names `druxt.auth.guard`. Nuxt 4 does not read an `auth` key on a page's component either, so move each one into `definePageMeta()`.

### Scope

Set `auth.scope` to the scopes a signed-in visitor needs, separated by spaces.

On Simple OAuth 6, a token has the roles its scopes name, and no others. Each scope grants one role, so the scope list is the role list. A sign-in with no scope gets a token with no roles. Drupal then refuses the signed-in editor what it gives an anonymous visitor, so the site can go blank with a 403.

- Both sign-ins send `auth.scope`. In Drupal, turn on the grant of each sign-in the site offers for every scope in it, or the sign-in is refused with `invalid_scope`.
- The build warns with `DRUXT_E01004` when browser sign-in is on and `auth.scope` is empty.
- In development, after a sign-in, a read that Drupal refuses the editor and gives an anonymous visitor adds a note to the Druxt DevTools tab. The note names `druxt.auth.scope`.

### Token cookies

With `proxy.api` on and `auth.exposeToken` off, the browser never has a token:

- The token route keeps the access and refresh tokens in `httpOnly` cookies, which no script on the page can read.
- The proxy turns the access token into the `Authorization` header on the requests it sends to Drupal. Some go without it, such as `/oauth/token` and a request with `X-Druxt-Auth: none`: see [Proxy](#proxy).
- The browser reads only `druxt.auth.session`, which holds the access token's expiry and no token.
- `useDruxtAuth()` gives the signed-in state and the user, as before.

`useDruxtAuth().user` is the signed-in user. A server render reads it for the page. On a page with no server render for the visitor, such as a static build's page or an app with `ssr: false`, the browser reads it as the app starts. `fetchUser()` reads it again.

`user` is `null` once the tab sees that the session ended. After a sign-out in another tab, that is by the tab's next Druxt client request when the server has the session. With the tokens in the browser, it is at the browser's cookie change event.

The cookies:

- They are on the site's own host, under the app's `baseURL`, with `SameSite=Lax`.
- They are `Secure` when `druxt.siteUrl` is https, or when the request came over https, which a front proxy names with `proxy.trustForwarded`. A development server on plain http doesn't set `Secure`.
- A server render reads the same cookies. This lets a signed-in page render signed in.
- A session cookie that does not decode, such as a bare `%`, counts as none, for the proxy, the token route and the server render alike.

A page rendered for a browser that sent a `druxt.auth.*` cookie or Drupal's session cookie is for that visitor alone:

- The page says `Cache-Control: private, no-store`, and adds `Cookie` to its `Vary`. A cache in front of the site then does not store the page, or the token cookies a refresh sets.
- A `Cache-Control` the site or a route rule set keeps its stricter directives, such as `no-cache`. `public`, `max-age` and the other directives that let a cache keep the page are dropped.
- Any other page is left as it was.

Signing in, refreshing and signing out:

- The password grant, the authorization code grant and the refresh all go through `POST /api/_druxt/auth/token`.
- A refresh uses the refresh token from its cookie, which only the server reads, and a refused refresh ends the session.
- A refresh rotates the refresh token, so a test script that keeps a copy of the browser's cookies from before a refresh finds that copy refused.
- Inside one Nuxt process, the refreshes of one session that overlap are one request to Drupal, from server renders and from the token route. A tab that reloads and a tab that saves together both stay signed in. With the tokens in the browser, the token route takes part for a sign-in with a Drupal session beside it. Without that Drupal session, two tabs that refresh at once can sign the visitor out. A site that runs several processes sends one browser to one of them, or two requests that refresh at once can sign the visitor out.
- A request can arrive after the refresh, with the refresh token it spent. The token route gives it the new session for 10 seconds, and a server render for 30. A browser can hold back a page load while another tab loads the same address, so a page load can be that late. After that Drupal refuses the spent token. For a minute from the refresh, such a refusal leaves the browser's cookies alone, and the token route answers 409 when the server has the session.
- A sign-out, or a newer sign-in, can finish while a refresh still waits on Drupal. Inside one Nuxt process the late answer then leaves the browser's cookies alone. That goes for the token route and for a server render.
- Signing out goes through `POST /api/_druxt/auth/logout`, which clears the cookies. It also ends a [Drupal session](#a-drupal-session) the site opened.
- `useDruxtAuth()` does not start a sign-in while the browser has a session.
- A sign-in through the client itself, `$druxt.auth.loginWithPassword()`, ends the session the browser had as it asks Drupal, as druxt-auth 0.x did. A sign-in that Drupal refuses leaves the browser signed out, never signed in as the user before.

Requests from other sites:

- The token route and the logout route only take requests from the site's own pages.
- A request whose `Origin` header names another host answers 403. The route doesn't ask Drupal or change a cookie, so another site's form can neither sign a visitor in nor out.
- With no `Origin`, a `Sec-Fetch-Site` of another site is refused the same way.
- The site's host is the request's `Host`, or `druxt.siteUrl`'s when set. Behind a front proxy that sends another `Host`, set `druxt.siteUrl`, or `proxy.trustForwarded` for the proxy's `X-Forwarded-Host`. Otherwise every sign-in answers 403.

A token too large for a cookie:

- A browser keeps at most 4096 bytes of one cookie, counting its name, value and attributes. It drops a larger one without a word.
- When a token would make its cookie larger, the token route sets none of the new session's cookies. A sign-in then leaves the browser signed out.
- The route answers 502 with `DRUXT_E01007`, which identifies the token and gives its size. It logs the same line on the server.
- A refresh that answers such a token ends the session.
- Make Drupal's token smaller: fewer scopes or shorter-lived claims in the Simple OAuth token, or a smaller signing key.

A module that calls Drupal directly from the browser, outside the proxy, needs the token in the browser. `auth.exposeToken: true` keeps the tokens in cookies the page's scripts can read, as druxt-auth 0.x did. It is a weaker setting, because any script on the page can read the tokens. Without `proxy.api`, the browser calls Drupal itself, so the tokens are kept that way too. The build prints one notice that says so, unless `auth.exposeToken` is `true`. The token route's response is then `access_token`, `refresh_token`, `token_type`, `expires_in` and `scope`, as Drupal sent them.

### Beside nuxt-auth-utils

A site can sign visitors in with [nuxt-auth-utils](https://github.com/atinux/nuxt-auth-utils) as well as with `druxt.auth`. Each has a separate session. Neither reads the other's cookies, and signing out of one leaves the other signed in.

|               | Druxt                                                                                        | nuxt-auth-utils                                               |
| ------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| Routes        | `POST /api/_druxt/auth/token`, `POST /api/_druxt/auth/logout`, and the rest of `/api/_druxt` | `GET` and `DELETE /api/_auth/session`, and its OAuth handlers |
| Cookies       | `druxt.auth.*`, with the tokens `httpOnly` and the expiry in `druxt.auth.session`            | `nuxt-session`, sealed with `NUXT_SESSION_PASSWORD`           |
| In the app    | `useDruxtAuth()`, `DruxtAuthLogin`                                                           | `useUserSession()`, `AuthState`                               |
| On the server | The proxy adds the `Authorization` header                                                    | `getUserSession()`, `setUserSession()` and the other helpers  |

- The names do not overlap. The build registers both modules' auto-imports.
- With `proxy.api` on and Drupal's JSON:API at `/api`, both modules' routes answer before the proxy.
- A request with a method a route does not take, such as a `GET` to a `POST`-only route of the site's, goes through the proxy to Drupal.
- The proxy sends Drupal only Drupal's own session cookie. `nuxt-session` reaches Drupal only when a `cache.sessionCookie` pattern matches its name.

## Server cache

In production, the server keeps Drupal's responses between requests, for as long as Drupal's `Cache-Control` header allows. It keeps the JSON:API index, and with `cache.content` every other response.

Drupal sets that header from the maximum age of its page cache (Administration > Configuration > Development > Performance). At the default of 0, nothing is kept.

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  druxt: {
    cache: { content: true },
  },
})
```

Set the clear route's secret when the server starts, in `NUXT_DRUXT_CACHE_SECRET`. A `cache.secret` written in `nuxt.config.ts` is read when the app builds, and is part of the build's output.

| Option                | Type       | Default             | Description                                                                                                                                                    |
| --------------------- | ---------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `cache.content`       | `boolean`  | `false`             | Also keep entities, collections, views and route lookups.                                                                                                      |
| `cache.maxSize`       | `number`   | `52428800` (50 MB)  | Bytes kept per cache area. Each response counts its text with its URL and headers, and about a kilobyte. The least recently used go.                           |
| `cache.ttl`           | `number`   |                     | Seconds a response may be kept at most. With `0`, a response is not kept.                                                                                      |
| `cache.secret`        | `string`   |                     | Turns on `POST /api/_druxt/cache/clear`. Prefer `NUXT_DRUXT_CACHE_SECRET` at runtime.                                                                          |
| `cache.sessionCookie` | `string`   | `'S?SESS[0-9a-f]+'` | A pattern for the session cookie name, for a proxy that renames it. The proxy sends Drupal only the cookies it matches.                                        |
| `cache.vary`          | `string[]` |                     | Request headers that change Drupal's answer when its `Vary` header does not name them, such as `['Accept-Language']`. A server render forwards each to Drupal. |

The cache keeps these:

- A request with an `Authorization` header, a Drupal session cookie or the site's own `druxt.auth.*` token cookie skips the cache. A signed-in render then reads Drupal.
- `nuxt dev` runs without the cache.
- Only successful responses are kept, each as text. Each reader gets a fresh copy.
- A read with `bypassCache` fetches afresh and stores the result. An older request that resolves after it never replaces it.
- A response is kept once for each value of the request headers Drupal's `Vary` names, and of those in `cache.vary`.
- A tenth of each cache area holds responses that have been asked for once. A run of requests that are never repeated then does not push out the pages visitors read.
- A response larger than the limit is not kept.
- The modules' holds beside the cache, such as the schema, the date formats and the languages, are config. They are small and are not bounded by `maxSize` and `ttl`. The same clear drops them.
- `cache: false` turns off the response cache and the clear route. The modules' holds are still kept, in Nitro's `druxt` storage. That is in memory by default, so a change to that config in Drupal shows after the server restarts. With a persistent storage, it shows after the next build.
- A static build, as `nuxt generate` makes it, has no server, so none of this applies to it. The prerender manifest route is never cached.

After a write:

- An editor's save is a write Drupal accepts through the proxy. On this process, such a write drops the entries for that resource, for its type's collections and for the route lookups. The next anonymous render then reads the saved entity.
- It drops every JSON:API Views result too, under every language prefix, because a listing does not identify the entities it shows. Any accepted `POST`, `PATCH` or `DELETE` to a JSON:API resource drops every cached view.
- A write Drupal refuses doesn't drop anything.
- Another process's cache waits for Drupal's clear.

To clear the cache:

- Send `POST /api/_druxt/cache/clear` with the secret in an `X-Druxt-Secret` header. The secret is `cache.secret`, which `NUXT_DRUXT_CACHE_SECRET` sets at runtime. The module bundles that route, and Drupal can call it.
- `useDruxtStore().clearCache()` is for the browser. It empties the page's own stores, and leaves the server cache as it is.
- Each Nuxt process has its own cache to clear.

The [caching guide](https://druxtjs.org/how-to/caching) covers the cache in more depth.

### Clearing from Drupal with Purge

With `cache.content` on, anonymous visitors on another process see an edit only when its cache entry ends, unless Drupal clears the cache. That takes up to the maximum age of the page cache, or `cache.ttl` if that is shorter.

The [Purge](https://www.drupal.org/project/purge) module can send that request on every save:

1. Enable `purge`, `purge_purger_http`, `purge_queuer_coretags` and a processor such as `purge_processor_lateruntime`.
2. Add the bundled HTTP purger:

   ```sh
   drush p:purger-add httpbundled
   ```

3. Give it the method `POST`, the host and port of the Nuxt process, the path `/api/_druxt/cache/clear`, a header `X-Druxt-Secret` with the secret, and the invalidation type `tag`.

One save then costs one request to each purger, whatever it invalidates. A request through a load balancer clears only the process that answers it. A site with several Nuxt processes adds one purger for each, addressed to that process.

A request refused for a wrong secret is sent again with the next batch.

Keep the secret out of exported configuration: set it from `settings.php` as a `$config` override.

A purger set up for a 1.x site sends `/_druxt/cache/clear`. Change its path to `/api/_druxt/cache/clear` when the site moves to 2.x, or the clear answers 404.

## DruxtClient

The client is the communication layer between your application and Drupal's JSON:API. Resources, collections, indexing and authentication all go through it.

In a component, `useDruxtClient()` gives the client the module configured:

```ts
const client = useDruxtClient()
const collection = await client.getCollection('node--article')
```

Outside Nuxt, construct one from `@druxt/client`:

```ts
import { DruxtClient } from '@druxt/client'

const client = new DruxtClient('https://api.umami.demo.druxtjs.org')
const collection = await client.getCollection('node--article')
```

- [Use the Druxt client directly](https://druxtjs.org/how-to/use-the-druxt-client): practical guide, including non-Nuxt usage.
- [DruxtClient API](https://druxtjs.org/api/packages/client/client): full method reference.

## DruxtStore

The Pinia store that all Druxt modules share. It does request deduplication, the resource and collection cache, and include handling. `useDruxtStore()` is auto-imported.

```ts
const store = useDruxtStore()
const resource = await store.getResource({
  type: 'node--article',
  id: 'd8dfd355-7f2f-4fc3-a149-288e4e293bdd',
})
```

With an include in its `query`, a read answers `included`, as an empty list when nothing was included, fresh or stored alike. With no include in the `query`, the read has no `included` key.

A module that has resources from a request of its own seeds the store with `addResource({ resource, partial, query })` or `addCollection({ collection, type, hash, partial, query })`:

- With `partial: true`, such as for a view's rows, a resource has only the fields it came with: its own attribute and relationship keys. A later read of another field then fetches it.
- A resource with no self link is stored by its type and id.
- An included resource, at any depth, is recorded as having every field. A later read of it, sparse or not, then comes from the store. When the request asked for only some fields of an included type, pass its `query`, and the store records those resources as partial.
- The store does not keep Drupal's `links`, on a resource, its relationships or a collection, so the page payload does not contain a backend URL.
- The store records partial or full when it adds a resource. A hydrated page tells them apart too.

`storeResource({ resource, prefix })` stores Drupal's answer to a save, as 1.x's `druxt/storeResource` did. A read that started before it does not replace it, whether that read asked for the resource, for a collection that holds it or for a resource that includes it. The edit store publishes a saved entity with it.

`clearCache()` empties the client's caches and every Druxt store:

- It also forgets which resources Drupal denied. An include Drupal grants later is then read again.
- The edit store's drafts are unsaved edits, so they stay.
- `clearCache({ drafts: true })` closes the drafts too. A sign-in and a sign-out call it that way, so the next user never gets the previous user's unsaved edits.

Further reading:

- [The DruxtStore concept page](https://druxtjs.org/explanation/druxt-store): how it works and why it exists.
- [DruxtStore API](https://druxtjs.org/api/packages/core/runtime/store): its state and actions.
- [Deprecations](https://druxtjs.org/modules/druxt/deprecations): retired signatures.

## Editing

Editing belongs to core. Every editor of a Drupal entity shares one draft per entity and language, in the edit store. The editors are `DruxtEntityForm` and any inline editor, overlay tool or admin screen. The entity module's README has the design note: what core owns and what a module adds.

| Setting                 | Default     | Description                                                                                                                                                                     |
| ----------------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `editing.enabled`       | `true`      | Whether the site offers editing. `false` makes the permission `denied`.                                                                                                         |
| `editing.destination`   | `'jsonapi'` | The destination a draft saves to when it names none.                                                                                                                            |
| `editing.persistDrafts` | `true`      | Whether a saved entity's draft is kept after its form unmounts. `false` closes it when the last form that shows it unmounts. `DruxtEntityForm`, from `@druxt/entity`, reads it. |

### The draft model

`@druxt/core/edit` holds the drafts' model. It does not import a framework, so a later adapter for another framework keeps the same drafts. A draft is plain data:

| Key           | Holds                                                                                                                  |
| ------------- | ---------------------------------------------------------------------------------------------------------------------- |
| `key`         | `draftKey({ type, id, langcode })`, or a new entity's `local` name in place of its id                                  |
| `pristine`    | The entity as it was loaded or last saved, field values only                                                           |
| `edits`       | The changed attributes and relationships, by field, a relationship as `{ data }`                                       |
| `dirty`       | The changed fields' ids, in the order they changed                                                                     |
| `errors`      | The last save's or check's JSON:API errors, keyed by `source.pointer`, with `''` for one that doesn't identify a field |
| `status`      | `idle`, `saving`, `saved`, `failed`, or `staged` when the destination took the change elsewhere                        |
| `pending`     | The write in flight, its destination and payload, or `null`                                                            |
| `fields`      | The fields a save may send, such as a form display's, or every field when unset                                        |
| `destination` | The destination its save goes to, `druxt.editing.destination` when unset                                               |

A draft never contains a token, a credential, Drupal's links or its meta. Pure functions build on it:

| Function                    | What it does                                                                                                                               |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `editDraft()`               | Sets a field. A value equal to the pristine one is clean again.                                                                            |
| `draftPayload()`            | Builds the write: the changed fields of a saved entity, or every field of a new one.                                                       |
| `applySaved()`              | Takes the saved resource back as pristine. An edit made while the write ran stays.                                                         |
| `draftField()`              | Gives a field's pristine and edited values, whether it changed, and its errors.                                                            |
| `findDraft(drafts, anchor)` | Finds the draft an element's anchors name, from `{ entity, type, langcode, field, delta }`.                                                |
| `anchorOf(element)`         | Reads those anchors from an element and the elements around it. This lets a click inside a rendered field identify its draft and its item. |

### The edit store

`useDruxtEditStore()` is a Pinia store over that model, auto-imported. Drafts live in the browser's app, so they survive navigation. The store keeps them out of its serialized state, so none reaches the payload.

```ts
const edits = useDruxtEditStore()
const key = edits.open({ type: 'node--page', id, langcode: 'en' }, entity, { prefix: 'en' })
edits.edit(key, 'title', 'About us')
const { ok, errors } = await edits.save(key, { client: useDruxtClient() })
```

| Action                          | What it does                                                                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `open()`                        | Opens a draft. It keeps the draft's edits, over a newer pristine copy, unless `reset` is `true`. A reset does not undo a write in flight.  |
| `edit()`, `update()`            | Change a draft.                                                                                                                            |
| `discard()`                     | Drops a draft's edits and errors.                                                                                                          |
| `close()`                       | Forgets a draft.                                                                                                                           |
| `save()`                        | Sends one draft, through its destination.                                                                                                  |
| `saveAll()`                     | Sends every changed draft, one after another, each through its destination.                                                                |
| `hold()`, `release()`           | An editor calls `hold()` while it shows a draft, and `release()` when it stops. `release()` answers whether another editor still shows it. |
| `fromAnchor()`, `fromElement()` | Find the draft an inline editor opens on.                                                                                                  |
| `dirty`                         | Lists the changed drafts, for a save-all control or an unsaved-changes prompt.                                                             |

`saveAll()` never sends a new entity's draft that no editor holds.

### Destinations

A save goes to a destination. The default is `jsonapi`:

- It POSTs a new entity to Drupal's JSON:API, or PATCHes the changed fields of a saved one.
- It writes with the client it is given, so Drupal saves as that client's user, through the site's proxy when it has one.
- The resource Drupal answers becomes the draft's pristine copy and goes into the core store, so every module that reads the entity renders it.

An editing module can add a destination of its own, such as one that opens a change for review:

```ts
import { defineDruxtEditDestination } from '@druxt/core/edit'

useDruxtEditStore().addDestination(
  defineDruxtEditDestination({
    name: 'review',
    canSave: (draft) => draft.dirty.length > 0,
    async save(draft, { payload }) {
      await openChangeRequest(draft.key, payload)
    },
  }),
)
```

- A destination that answers no resource leaves the draft's edits in place, because Drupal does not hold them. The draft is then `staged`, and `saveAll()` skips it until it changes again. A draft edited while the destination took it is `idle`. The next batch sends it again.
- A new entity's draft takes the id of the entity Drupal answered, and its language when the draft was opened with none. An editor that opens the saved entity in that language finds the draft. When another editor opened that entity before the answer, its draft stays, and takes the edits made in the first one since the save was sent. A field changed in both keeps the value in the draft that stays, also when that draft has saved it already.
- A discard while a write runs clears the edits and leaves the draft `saving` until that write ends, so a new entity is never sent twice. The draft is then clean.
- `saveAll()` sends a new entity's draft only while an editor holds it. One that no editor holds when its turn comes is skipped, with `skipped: 'unheld'`.
- A draft opened while `saveAll()` runs, such as one closed and opened again, is one the batch doesn't send. A key given to it answers `skipped: 'missing'`.
- `canSave()` may answer with a promise. A draft closed before the answer, as a sign-out closes it, isn't sent. The save answers `skipped: 'missing'`, without a call to the `druxt:edit:save` hook.
- A draft specifies its destination when it is opened. Otherwise `druxt.editing.destination` names the default.
- A save to a destination that was not added does not run, and development logs `DRUXT_E01003`.

### Hooks

The store fires three app hooks, whichever editor or destination acted:

| Hook                | When                                                                       | Receives                                                                               |
| ------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `druxt:edit:start`  | A draft's first change, or an editor's `start(key, field)`                 | `{ key, entity: { type, id, langcode }, fields }`                                      |
| `druxt:edit:save`   | A save ended, through whichever destination ran, or `canSave()` refused it | The same, with `destination`, `payload`, `ok`, `status`, `reason`, `data` and `errors` |
| `druxt:edit:cancel` | A draft's edits were discarded, as a form's reset does                     | The same as `druxt:edit:start`, its changed fields                                     |

```ts
export default defineNuxtPlugin((nuxtApp) => {
  nuxtApp.hook('druxt:edit:save', ({ entity, ok }) => {
    if (ok) console.log(`Saved ${entity.type} ${entity.id}`)
  })
})
```

`ok` says whether the save went through, and `save()` answers with the same structure.

- A destination that took the change elsewhere and answered no resource is `ok`, with `status: 'staged'`, because Drupal does not hold the change yet. The form's status reads `Staged`.
- A save whose `canSave()` said no is not `ok`, with `reason: 'refused'`. It didn't send anything.

### Permission and controls

`useDruxtEditing()` says whether the current session can edit:

| Permission | When                                                                                                                                                     |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `denied`   | Editing is turned off, or no user is signed in through the browser's client.                                                                             |
| `allowed`  | The entity's links include an `update` or `edit-form` relation. A module such as JSON:API Hypermedia adds one only for a user who may update the entity. |
| `unknown`  | The entity's links don't include such a relation. An editor offers the edit, tries the save and reports Drupal's answer.                                 |

The core store does not keep links. The links come from the editor that read them.

```vue
<script setup lang="ts">
const { permission } = useDruxtEditing()
</script>

<template>
  <button v-if="permission !== 'denied'" type="button">Edit</button>
</template>
```

`DruxtEditControls` is where an editing module renders its controls:

- `DruxtEntity` and `DruxtField` render it first when their `editing` prop is set. Its props are the entity's type, id and language, with the field's id.
- A wrapper places it with its `editControls` slot.
- Core's own renders its default slot, with the draft, the field's state in it, whether it changed and the permission. It doesn't render anything without a slot.
- A module registers its own `DruxtEditControls` with a higher priority to replace it on every entity and field.

## DruxtModule

A Druxt module turns a contract (wrapper candidates, data, props and slots) into themeable rendering, through `useDruxtModule(props, contract)`.

- The [custom module tutorial](https://druxtjs.org/tutorials/first-custom-module) covers building one.
- [Component resolution](https://druxtjs.org/explanation/component-resolution) covers the mechanism.
- [DruxtModule API](https://druxtjs.org/api/packages/core/runtime/useDruxtModule).

### Writing a module

A module's name is what its wrapper candidates are built from. In `defineComponent()`, set `name` and return the render function from `setup()`:

```ts
export default defineComponent({
  name: 'DruxtRecipes',
  props: { ...druxtModuleProps, limit: Number },
  emits: druxtModuleEmits,
  setup(props) {
    const recipes = ref([])
    return useDruxtModule(props, {
      componentOptions: () => [['default']],
      async fetchData(ctx) {
        const query = { 'page[limit]': String(props.limit || 3) }
        recipes.value = (await ctx.client.getCollection('node--recipe', query, ctx.lang.value)).data
      },
      propsData: () => ({ recipes: recipes.value }),
      state: { recipes },
      watch: () => [props.limit],
    })
  },
})
```

In `<script setup>`, the name comes from the file name. Set `defineOptions({ name: 'DruxtRecipes' })` unless the file name is the full module name. Nuxt names `components/druxt/Recipes.vue` `DruxtRecipes`, but the file gives `Recipes`, and development warns about the difference. Render the render function as a component:

```vue
<script setup lang="ts">
const props = defineProps(druxtModuleProps)
defineEmits(druxtModuleEmits)
const Module = useDruxtModule(props, { componentOptions: () => [['default']] })
</script>

<template>
  <Module />
</template>
```

Both forms pass the attributes set on the module through to its wrapper's root: `class`, `style`, listeners, and others such as `id`, `aria-label` and `data-*`.

### Wrappers

A wrapper is the component a module resolves and hands its data. It is an ordinary component, and `<script setup>` suits it.

- Druxt's bundled block wrappers have no root element of their own. Such a wrapper declares `druxtRootless: true`. The module then renders its element around the wrapper. It puts its classes and anchors, and a class the site sets, on that one element.
- A contract hook reads the wrapper the module resolved from `ctx.wrapper`.
- With the `wrapper` prop, the module has an element of its own, and the attributes set on the module are on that element alone. `ctx.ownElement` is then true.
- With no wrapper of the site's, an attribute the site sets on a module is on `DruxtWrapper`'s element once. 1.x did the same. An `aria-label` or a `data-*` attribute alone gives the module that element. The default slot still receives them.
- A listener the site sets on a module, such as `@click`, is on that element too. 1.x took `@click.native` for it. A listener alone gives the module the element, around content. The default slot does not receive it.
- When the site's wrapper has a root element of its own, those attributes and listeners are on that element alone, unless the `wrapper` prop is set. A `DruxtWrapper` further in, as in `<section><DruxtWrapper>`, doesn't repeat them.
- A module renders its default output in place, as `DruxtWrapper` rendered it, when the site gives it neither a wrapper nor attributes and it has no root attributes of its own. The markup is the same either way.

Druxt's components register in two ways. Both resolve by name:

- The components that render on nearly every page register globally and sync: `Druxt`, `DruxtWrapper`, `DruxtRouter`, `DruxtEntity` and `DruxtField`.
- The rest, such as `DruxtDebug`, `DruxtEntityForm` and `DruxtAuthLogin`, register globally and lazily, as a site's own `Druxt*` components do. Each then loads with the page that uses it.

### The contract's hooks

- The hooks run outside the Nuxt context once they await, so a composable such as `useDruxtClient()` throws there. Use `ctx.client`, `ctx.store` and `ctx.lang`, or read anything else in `setup()` first.
- Every instance with the same inputs shares one request and one payload entry, and each renders all of it. A hook sets its data on the refs in `state`. An instance that did not fetch gets them restored, and then `restore()` is called.
- A module's `state` holds references into the stores, such as a menu's store key. It never holds values that depend on the page's route. Under shared prerender data another page reads the same entry, which a server's read again on a miss leaves as it was.
- A module with nothing to render says so through its contract's `empty()` hook, from its data, such as a menu with no links. While the hook answers `true`, the module renders no wrapper and no element, even for a class the site set on it. A default slot the site passes still renders, with the module's props. An empty state then shows what the slot renders.

### The page title

The page renders one `h1`. A component that renders the page's title calls `useDruxtPageTitle()` in `setup()`, and renders the `h1` only while `claim(owner)` answers `true`.

- The first claim on a page takes the title, so the page title block and the route's full-mode `DruxtEntity` never both render one.
- When the route identifies an entity, only that entity claims it.
- On a route with none, the first full `DruxtEntity` does, unless its `page-title` is `false`.
- A claimant claims for its own page's route. It lets the claim go when it unmounts or is deactivated, so a functional component cannot be one.

### A model from the parent

Core runs `fetchData` whether or not the parent gives a model through `v-model`. Skipping the fetch when the parent gives one is the module's choice. Keep what the module set itself, so its own model is not read back as the parent's:

```ts
const id = useId()
let fetched: unknown
const given = ref(0)
const owned = ref(!!props.modelValue)
watch(
  () => props.modelValue,
  (value) => {
    if (!value || toRaw(value) === toRaw(fetched)) return
    owned.value = true
    given.value++
  },
)

return useDruxtModule(props, {
  async fetchData(ctx) {
    const value = ctx.model.value
    if (value && toRaw(value) !== toRaw(fetched)) {
      item.value = value // Given by the parent: no request.
      return
    }
    item.value = fetched = await load(ctx)
    ctx.model.value = item.value
  },
  restore(ctx) {
    const own = !ctx.model.value || toRaw(ctx.model.value) === toRaw(fetched)
    fetched = item.value
    if (own) ctx.model.value = item.value
  },
  state: { item },
  watch: () => [props.id, given.value, ...(owned.value ? [id] : [])],
})
```

Instances with the same inputs share one payload entry. An instance with a model from its parent adds its id to `watch`, so it shares none. Otherwise, one instance could render the model that the parent of another gave.

During a server render, a parent bound to an empty ref sees the model only after its next render, which never comes on the server. Render the module's data through its wrapper or `ctx`, not the parent's own markup.

The module passes each `update:modelValue` of its wrapper up to its parent. That includes the model object itself, which a wrapper emits again after it edits it in place, as a 1.x wrapper did.

### A run that was overtaken

A changed input or language starts a new run of the pipeline. The run before it is not stopped: its hook goes on from its `await`, and what it sets then is for inputs the module has left. `fetchConfig` and `fetchData` are given their run as the last argument, and `run.current()` tells them whether it is still the newest for the inputs and the language the module has now. 1.x's `isFetchCurrent()` answered the same question.

```ts
return useDruxtModule(props, {
  async fetchData(ctx, settings, run) {
    const rows = await load(ctx)
    // Another run has started, or the inputs moved on, while this read was out.
    if (!run.current()) return
    items.value = rows
    ctx.model.value = rows
  },
  state: { items },
  watch: () => [props.id],
})
```

Core also repairs what a hook that does not check has done. Once an overtaken run ends, the module's `state` is put back from the current run's result, and `restore()` runs. A write that `state` and `restore()` do not cover, such as a request the hook sent, is the hook's own to guard.

## Development tools

Add the tools as a dev dependency:

```sh
npm install --save-dev @druxt/devtools
```

With it installed:

- Druxt adds a Druxt tab to Nuxt DevTools. Its sections are Missing wrappers, Quiet errors, Modules, Requests and Settings, then Connection and any other section a module adds.
- The Connection section lists `baseUrl`, `siteUrl`, the JSON:API endpoint, whether `proxy.api` is on, and whether the tokens are on the site's server or in the browser. It also shows whether the visitor is signed in, their name and user ID, and how the sign-in is kept: session cookies, or tokens in the browser. It never shows a token or a secret.
- A module that rendered Druxt's default output is listed with the wrapper names it looked for. The tab offers to create one, on localhost only.
- Vue DevTools gets a Druxt inspector of the page's modules, and a Druxt requests timeline layer.
- The console prints a summary when the page settles.
- The tools don't add anything to the page, and a production build has none of it.

Without it, development prints one line saying so. That is the only change.

| Package              | Needed for                                                |
| -------------------- | --------------------------------------------------------- |
| `@druxt/devtools`    | The tools: the tab, the inspector and the console summary |
| `@nuxt/devtools-kit` | The Nuxt DevTools tab                                     |
| `@vue/devtools-api`  | Vue DevTools                                              |

All three are optional peer dependencies of `@druxt/core`. Nuxt and Vue Router install the last two, and development says which is missing when Nuxt DevTools is on. With pnpm's strict layout, core finds one only when the site lists it. Add each to the site's own dev dependencies, and do not rely on another package to bring it.

The Druxt tab is one of Nuxt DevTools' app tabs. When the window is too short for every tab, it moves to the overflow menu at the bottom of the sidebar. Pin it under Nuxt DevTools' Settings > Tabs to keep it at the top, or make the sidebar scrollable under Settings > Appearance.

Set `develMessages: 'inline'` for 1.x's inline messages in the page instead.

The tab is a `<druxt-devtools>` custom element, fed by a model with no Vue or Nuxt dependency. Both are in `@druxt/devtools`.

### Extending the tools from a module

A Druxt module adds its own section, timeline events and actions to the tools with `useDruxtDevtools()`. It calls it from a client plugin that it registers with `addDruxtDevtoolsPlugin()` from `@druxt/core/kit`.

Because the plugin is registered in development only, and every call does nothing without the tools, a module never imports `@druxt/devtools` and never checks for it.

| Method                                    | What it adds                                                                                      |
| ----------------------------------------- | ------------------------------------------------------------------------------------------------- |
| `section({ id, label }, provider)`        | A tab in Nuxt DevTools, a node in Vue DevTools' Druxt inspector and lines in the console summary. |
| `event(label, detail)`                    | An event in the timeline, beside the requests.                                                    |
| `action({ id, label, section }, handler)` | A button whose handler runs in the app.                                                           |
| `note()`, `removeNote()`                  | A note on a module, added and cleared, as `addModuleNote()` and `removeModuleNote()` do.          |

A section's provider returns data, never markup: `pairs` (keys and values), `table` (columns and rows) and `tree` (any JSON value). It is read again on each page and as modules report, or on `refresh()`.

The router's Route section is built this way:

```ts
// In the module's setup.
addDruxtDevtoolsPlugin(nuxt, await resolvePath(resolve('./runtime/plugins/devtools')))
```

```ts
// runtime/plugins/devtools.ts
export default defineNuxtPlugin(() => {
  const route = useRoute()
  const store = useDruxtRouterStore()
  const section = useDruxtDevtools().section({ id: 'route', label: 'Route' }, () => [
    {
      type: 'pairs',
      items: {
        path: route.path,
        'entity type': store.route.props?.type ?? '',
        'entity uuid': store.route.entity?.uuid ?? '',
        // The URL's language prefix: empty for the unprefixed default language.
        'language prefix': route.meta.langcode ?? '',
      },
    },
  ])
  watch(
    () => [route.path, route.meta.langcode, store.route],
    () => section.refresh(),
    { deep: true },
  )
})
```

## Error codes

A development error Druxt reports names its code, `DRUXT_E` and five digits, so it can be found here. Each package has a code space of its own, its first two digits. A deprecation's code, `DRUXT_D` and five digits, uses the same code spaces:

| Package             | Codes |
| ------------------- | ----- |
| `@druxt/core`       | 01xxx |
| `@druxt/schema`     | 02xxx |
| `@druxt/router`     | 03xxx |
| `@druxt/entity`     | 04xxx |
| `@druxt/views`      | 05xxx |
| Druxt auth          | 06xxx |
| `@druxt/devtools`   | 07xxx |
| `@druxt/blocks`     | 08xxx |
| `@druxt/menu`       | 09xxx |
| `@druxt/breadcrumb` | 10xxx |
| `@druxt/site`       | 11xxx |
| `@druxt/compat`     | 12xxx |

| Code           | Meaning and what to do                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DRUXT_E01001` | Drupal omitted resources of a type from a response, quoting its reason, such as missing permissions, so what renders from it is incomplete. Read it as a user who may see them, such as through the server client with the build credentials. In development, the Druxt DevTools tab marks the request as partial.                                                                                                                                                                                     |
| `DRUXT_E01002` | `druxt.proxy.files` is on, but the build is static, as `nuxt generate` makes it, with no server to proxy Drupal's files. File URLs are absolute on `druxt.filesUrl`, or on `druxt.baseUrl`. The browser reads files from there. Set `filesUrl` to serve them from elsewhere, or deploy a server.                                                                                                                                                                                                       |
| `DRUXT_E01003` | A draft saved to a destination that was not added, so it didn't save. Add the destination with `useDruxtEditStore().addDestination()`, or set `druxt.editing.destination`, or the draft's own, to one that exists.                                                                                                                                                                                                                                                                                     |
| `DRUXT_E01004` | Browser sign-in is on, with `druxt.auth`, and `druxt.auth.scope` is empty. On Simple OAuth 6 a token has only the roles its scopes name. A signed-in editor then reads less than an anonymous visitor. Set `druxt.auth.scope` to the scopes of the roles your editors need. In development, the Druxt DevTools tab names a read the scope refused.                                                                                                                                                     |
| `DRUXT_E01005` | A file a prerendered page names, in Drupal's public files, was not copied into the static build, as Drupal did not answer it. The page links to a missing file on the site. The message includes the file and Drupal's answer. Check that the file exists on Drupal and that the build can read it, or set `druxt.filesUrl` to where the files are served from.                                                                                                                                        |
| `DRUXT_E01006` | The build stopped, as `druxt.endpoint`, with or without a language prefix, is at or under `/api/_druxt`, where Druxt's own server routes are, or `druxt.proxy.files` overlaps it. Set `druxt.endpoint` to the path Drupal serves JSON:API at, such as `/jsonapi` or `/api`, outside `/api/_druxt`.                                                                                                                                                                                                     |
| `DRUXT_E01007` | The token route refused a sign-in, or ended a session on a refresh, because of the size of Drupal's access or refresh token. The token would make its cookie larger than the 4096 bytes a browser keeps of one cookie, and the browser would drop that cookie. It answers 502, and the browser is signed out. The server's log identifies the token and gives its size, never its value. Give the Simple OAuth token fewer scopes or shorter-lived claims, or sign it with a smaller key, in Drupal.   |
| `DRUXT_E01008` | Drupal refused a production build's read of the site's languages, so the build stopped: the site would have routed and proxied no language prefix. Check the build's credentials and what their role may read. A Drupal that doesn't answer is a warning, as is any failure in development.                                                                                                                                                                                                            |
| `DRUXT_E01009` | `druxt.headers` names `Authorization`, `Proxy-Authorization` or `Cookie`. The browser sends `druxt.headers` as the server does, so every page contains that header's value. Keep it only when every visitor may hold it, such as a staging site's password. For the build's own reads, set `druxt.build.auth`.                                                                                                                                                                                         |
| `DRUXT_E01010` | `druxt.forwardHeaders` lists a header that is never forwarded, so the build stopped. That is `Cookie`, `Authorization`, `Proxy-Authorization`, `X-CSRF-Token`, `Host`, `Content-Length`, `Content-Type`, or a header for one connection, such as `Connection`. For a signed-in visitor's requests, use Druxt's own sign-in, `druxt.auth`. Remove the header from the list.                                                                                                                             |
| `DRUXT_E01011` | The site was started with a language prefix the build did not have, set in `NUXT_PUBLIC_DRUXT_PREFIXES`. Requests to Drupal and links use it. The site has no page route and no proxied path under it. Build the site again with `druxt.prefixes` set to the same prefixes.                                                                                                                                                                                                                            |
| `DRUXT_E01012` | `druxt.baseUrl` has a user name and password in it, so the build stopped. Every page contains `druxt.baseUrl`, and Node and browsers refuse to request such a URL. Take them out of the URL. For a Drupal behind HTTP authentication, such as a staging site, set an `Authorization` header in `druxt.headers`, which every page contains too.                                                                                                                                                         |
| `DRUXT_E02001` | `druxt.schema.filter` excluded a display Drupal has. The entity doesn't render anything in that mode. It doesn't render the `default` display in its place. Add the display's id, or a pattern matching it, to `druxt.schema.filter`.                                                                                                                                                                                                                                                                  |
| `DRUXT_E02002` | The build could not read a bundle's base field overrides. Drupal lists `base_field_override` and omits them for the build's reader. A base field then keeps Drupal's default label, Title where the bundle says Recipe Name. Give the build's credentials the `administer <entity type> fields` permission, or the Druxt Drupal module's `access druxt resources` once it grants the overrides.                                                                                                        |
| `DRUXT_E02003` | Drupal omitted some of the site's view displays or form displays from the build's read, without naming a permission. A bundle whose default display was omitted looks like a bundle that stores none. Druxt then doesn't build default displays of that kind, and an entity without one doesn't render anything in that mode. Give the role of the build's credentials access to every display.                                                                                                        |
| `DRUXT_E04001` | A `DruxtEntityForm`'s `v-model` is an entity of another type than its `type` prop, so the form didn't save, as it saves to its type's endpoint. Give the form the model's type, or a model of the form's type.                                                                                                                                                                                                                                                                                         |
| `DRUXT_E04002` | `DruxtRouterEntity` rendered a route whose `props` don't include an entity type and uuid, so it didn't render anything. A route Decoupled Router resolves to an entity always has them, so check a wrapper that hands it another route.                                                                                                                                                                                                                                                                |
| `DRUXT_E04003` | A `DruxtEntity` wrapper read an attribute or relationship the request didn't fetch, as `query.schema` limits a view to the display's fields and the fields the build found in the site's wrappers. Write the field's name in the wrapper's source, add it to `query.fields`, or set `query.schema: false`. The Druxt DevTools tab notes the read too.                                                                                                                                                  |
| `DRUXT_E04004` | Drupal refused an entity's request. A 400 with includes is read again, first without the includes Druxt can't confirm, then without any. Any other 4xx, or a failed retry, is logged with its status and the request's shape, and the entity doesn't render anything. The request's shape keeps the parameter names and drops the id and the values. It's logged once per shape, on the server in production too. Check that the bundle can serve each include, and the reader's access to the entity. |
| `DRUXT_E04005` | A `DruxtEntityForm` field uses a widget Druxt renders as the JSON textarea until a later release, such as `file_generic`, or Layout Builder's widget, which doesn't render anything. The Druxt DevTools tab notes the field. A `DruxtField` wrapper component for the widget renders your own control.                                                                                                                                                                                                 |
| `DRUXT_E04006` | A form display lists a component that doesn't have a widget or a field, such as a module's extra field, so `DruxtEntityForm` skipped it. The Druxt DevTools tab notes it. A `DruxtEntityForm` wrapper component can render it.                                                                                                                                                                                                                                                                         |
| `DRUXT_E04007` | Neither the form's credentials nor the build could read the workflow that moderates a bundle, so its moderation state widget is a text input. The build logs it once per bundle, and development once per field, with a Druxt DevTools note. Give the role of the build's credentials, `DRUXT_BUILD_CLIENT_ID` and `DRUXT_BUILD_CLIENT_SECRET` or `druxt.build.auth`, the "administer workflows" permission, and rebuild.                                                                              |
| `DRUXT_E04008` | A `DruxtEntity` or `DruxtField` has its `editing` prop set. It renders `DruxtEditControls` first, for an editing module's controls, and its output is otherwise the same. The form display in place, and a field's widget that saves the field alone, come in 2.1.0. The Druxt DevTools tab notes it. Edit the entity with `DruxtEntityForm`, which shares its draft with every editor.                                                                                                                |
| `DRUXT_E04009` | A reference widget's read of its candidates failed for another reason than a refusal, such as a 500 or a Drupal that didn't answer. The widget offers none and keeps the values it has. It reads again the next time it lists or searches. The Druxt DevTools tab notes the field. Check that Drupal is reachable, and its log for the request.                                                                                                                                                        |
| `DRUXT_E08001` | Drupal refused to list a theme's block placements, at build or on the server, by answering 401 or 403 or by omitting every placement. The build stops, and the placements route answers 502 with this code. Grant the role the build signs in with `access druxt resources`, from the Druxt Drupal module, or `administer blocks`, and set the build credentials in `druxt.build.auth` or the `DRUXT_BUILD_*` variables.                                                                               |
| `DRUXT_E08002` | A `DruxtBlock` has none of `id`, `uuid` and `block`, so it has no placement to render. It renders this error in development, and nothing in production. Give it one of the three.                                                                                                                                                                                                                                                                                                                      |
| `DRUXT_E08003` | A block placement has a visibility condition the frontend cannot check, such as `user_role`, `current_theme` or a contributed one, so the block is hidden. The development tools note it on its region. Set `druxt.blocks.visibility.unknown` to `show` to render such blocks anyway.                                                                                                                                                                                                                  |
| `DRUXT_E08004` | A bundled block wrapper hands off to a module the site does not install, such as a menu block to `DruxtMenu` without `@druxt/menu`. Block content needs `@druxt/entity`, and a Views block needs `@druxt/views`. Without the module, the block doesn't render anything, and the development tools note it on the block. Add the module, or a wrapper of your own for the plugin.                                                                                                                       |
| `DRUXT_E08005` | A Views block has its own page size, `items_per_page`, which is not sent yet, as Drupal answers a size outside the display's exposed options with no rows. The view shows its own page size. Set the size on the display in Drupal.                                                                                                                                                                                                                                                                    |
| `DRUXT_E09001` | Drupal answered 403 or 404 for linkset, JSON:API Menu Items and menu link content, so no menu source is readable and menus render empty. Turn on `system.feature_flags:linkset_endpoint` (Drupal 10.1 and later), install JSON:API Menu Items, or let visitors view menu link content. Restart the server, or clear Druxt's cache, to detect the source again.                                                                                                                                         |
| `DRUXT_E09002` | A menu source failed to answer the detection other than by refusing, such as a 5xx, a timeout or no response. The warning includes the source and the status. That menu renders empty, nothing is held, and the next read detects again. Check the backend's logs for the failing endpoint.                                                                                                                                                                                                            |
| `DRUXT_E10001` | Decoupled Router failed to answer for the page a `DruxtBreadcrumb` builds its trail for, such as with a 5xx or no response. The breadcrumb renders this error in development, and nothing in production. A path Drupal answers 404 for is not this error: its trail is the home crumb and any pages above it. Check the backend's logs for `/router/translate-path`.                                                                                                                                   |
| `DRUXT_E11001` | `DruxtSite` has no theme, so it renders the page alone. Set `druxt.site.theme`, give the `theme` prop, or let the build read the block placements.                                                                                                                                                                                                                                                                                                                                                     |
| `DRUXT_E11002` | The site's build has no default theme for `DruxtSite`, as the block placements could not be read or Drupal doesn't place any. Set `druxt.site.theme`.                                                                                                                                                                                                                                                                                                                                                  |
| `DRUXT_E11003` | The decoupled settings did not reach the site's build. Drupal publishes none, refused the build's reader or did not answer. The branding comes from `druxt.site` and the theme and regions from the placements. The `decoupled_settings` Drupal module publishes them, and the build's role needs `read decoupled settings`.                                                                                                                                                                           |
| `DRUXT_E11004` | No region `DruxtSite` renders holds the theme's main block. The page renders after the regions. Place the main block in a rendered region, or render that region with `druxt.site.regions`. A theme the site doesn't serve placements for has no regions, and the page renders alone. Set `druxt.site.theme` to a theme with placements, or list an admin theme in `druxt.blocks.themes`.                                                                                                              |
| `DRUXT_E10002` | A `DruxtBreadcrumb` has a `menu` prop, but `@druxt/menu`, which reads the menu, is not installed. The breadcrumb renders this error in development, and nothing in production. Add `@druxt/menu` to your modules, or leave out `menu` to build the trail from the router.                                                                                                                                                                                                                              |

## Coming from 1.x

`@druxt/compat` keeps most of the 1.x API working on these modules. What changed in core itself:

- `$druxt.settings` is gone. Read a module's settings from `useDruxtSettings()`, and the client's own options, such as `baseUrl`, from `$druxt.options`. `@druxt/compat` keeps `$druxt.settings` answering.
- A stored collection's key is no longer the md5 of its query. `flushCollection({ type, hash })` with a hash a 1.x site computed doesn't remove the collection. Flush by the `query` the collection was fetched with, or by `query: ''` for one fetched with no query. With no `query`, every collection of the type is flushed. `addResource()` takes no `hash`.
- The `druxt/hasCollection` getter is gone, and nothing takes its place. Call `getCollection()`, which answers from the store when it holds the collection, and asks Drupal when it does not.
- `getLinkUrl()`, `resolveLink()` and `getFrontendUrl()` are gone. `useDruxtSiteLink()` answers a Drupal file and a URL on the site's own hosts, as [Links from Drupal](#links-from-drupal) describes. For a link item's `uri`, call `linkTarget()` from `@druxt/entity/runtime`.
- The Storybook stories are gone, as 2.0 has no Storybook integration. 1.x registered a README, a `DruxtModule` and a `DruxtDebug` story. The Druxt tab in Nuxt DevTools lists a page's modules and their wrapper candidates in development.
- A module finds its wrappers among the components registered globally, and core registers a site's `Druxt*` components. Nuxt 2 registered every component. A module with another name, such as `MyCustomModule`, lists its wrappers in its own `components` option, or the site sets `global: true` on their directory.
- 1.x forwarded a visitor's request headers to Drupal through `@nuxtjs/axios`. 2.x forwards the headers `druxt.forwardHeaders` lists and those `cache.vary` names, and none by default, as [Forwarded headers](#forwarded-headers) describes. A 0.26.0 site's `cache: { vary: ['Accept-Language'] }` keeps sending Drupal the visitor's language.
- `<Druxt>` renders no element around its module, and gives the module no `wrapper` option, unless `wrapper` or `inner` sets one. 1.x rendered a `div` for each. A `wrapper` in `propsData` is used in place of `inner`, as in 1.x.

## Where to go next

- New to Druxt? Start with the [Getting started tutorial](https://druxtjs.org/tutorials/getting-started).
- Ready for the full site experience? See the [Site module](https://druxtjs.org/modules/site).

---

## Modules

- [@druxt/blocks](https://druxtjs.org/modules/blocks) - Decoupled Blocks and Regions
- [@druxt/breadcrumb](https://druxtjs.org/modules/breadcrumb) - Router based Breadcrumbs
- [@druxt/entity](https://druxtjs.org/modules/entity) - Decoupled Content entities, forms and fields
- [@druxt/menu](https://druxtjs.org/modules/menu) - Decoupled Menus
- [@druxt/router](https://druxtjs.org/modules/router) - Decoupled Router
- [@druxt/schema](https://druxtjs.org/modules/schema) - Drupal Display mode schemas
- [@druxt/site](https://druxtjs.org/modules/site) - A decoupled Drupal site from one module
- [@druxt/views](https://druxtjs.org/modules/views) - Decoupled Views

---

## Links

- Documentation: https://druxtjs.org
- Community Discord server: https://discord.druxtjs.org
- Demo - Umami Food Magazine:
  - https://demo.druxtjs.org
  - https://storybook.umami.demo.druxtjs.org

---

## Support

Druxt is an open-source project, built by the community for the community.

Find support or get involved in building Druxt via the community channels:

- [DruxtJS Discord server](https://discord.druxtjs.org)
- **#druxt** Slack channel on [Drupal.org slack](https://drupal.org/slack)

---

## Contributing

[![Open in DevPod!](https://devpod.sh/assets/open-in-devpod.svg)](https://devpod.sh/open#https://github.com/druxt/druxt.js)

See the [Contributing guide](https://github.com/druxt/druxt.js/blob/HEAD/CONTRIBUTING.md).

Before a change to a runtime option is done:

- Prove a runtime option by changing it after the build, not only by its presence in config.

---

## License

[MIT](https://github.com/druxt/druxt.js/blob/HEAD/LICENSE)
