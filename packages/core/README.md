<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/core/banner.svg" alt="Druxt: the core module, client, store and module contract">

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
npm i @druxt/core@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## Requirements

Nuxt 4.4.4 or later in the 4.x line, and Vue 3.5.

Nuxt 4.4 is the last minor on vite 7. Nuxt 4.5 and later need vite 8, so an integration that caps vite at 7 holds a site on Nuxt 4.4.

## Compatibility

|               | Supported                                                                                                                                                                                                             |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nuxt          | 4.4.4 or later in the 4.x line. CI tests 4.4.4 and the workspace's own Nuxt.                                                                                                                                          |
| Vue           | 3.5                                                                                                                                                                                                                   |
| Vite          | 7 on Nuxt 4.4, 8 on Nuxt 4.5 and later, as Nuxt requires.                                                                                                                                                             |
| Node          | 22.19 or later in 22, 24.11 or later in 24, or 26 and later, as Nuxt 4 requires. Tested on 24.                                                                                                                        |
| Drupal core   | 10 or 11. `drupal/druxt` 1.2.2 declares `^10 \|\| ^11 \|\| ^12` and ended 8 and 9 support. 12 is declared but waits on JSON:API Menu Items. Tested against 10 and 11.                                                 |
| Drupal module | `drupal/druxt` ^1.2.2, which brings `decoupled_router`, `jsonapi_menu_items` and `jsonapi_views`. Earlier 1.2.x releases are incompatible with Decoupled Router 2.0.7 ([#3618675](https://www.drupal.org/i/3618675)). |

What these bounds promise over time is stated in the [support and versioning policy](https://druxtjs.org/explanation/support-and-versioning).

Translated routes need Decoupled Router 2.1.0 or later. See the [multilingual guide](https://druxtjs.org/how-to/multilingual).

## Settings

The options go in the `druxt` block of `nuxt.config.ts`.

| Option                 | Type                   | Default                | Description                                                                                                                                     |
| ---------------------- | ---------------------- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `baseUrl`              | `string`               |                        | The Drupal backend URL. **Required.**                                                                                                           |
| `endpoint`             | `string`               | `'/jsonapi'`           | The JSON:API endpoint path. `api`, `/api` and `/api/` are one path.                                                                             |
| `siteUrl`              | `string`               | `''`                   | The site's public origin, for its canonical link. Unset, the request's origin is used. Set it in production. Also `NUXT_PUBLIC_DRUXT_SITE_URL`. |
| `filesUrl`             | `string`               | `''`                   | The origin Drupal's files are served from, such as a CDN's. Unset, `baseUrl` is used. See File URLs.                                            |
| `proxy.api`            | `boolean`              | `false`                | Proxy API requests via Nuxt ([guide](https://druxtjs.org/how-to/proxy)). See [Proxy](#proxy).                                                   |
| `proxy.files`          | `boolean\|string`      | `false`                | Proxy Drupal files. A string sets the site, for a multi-site's directory.                                                                       |
| `proxy.trustForwarded` | `boolean`              | `false`                | Pass on a front proxy's forwarding headers. Server only. See [Proxy](#proxy).                                                                   |
| `cache`                | `false\|object`        | On in production       | The server cache. `false` turns it off. Development runs without it. See [Server cache](#server-cache).                                         |
| `auth`                 | `object`               | Off                    | Signs visitors in through Drupal's Simple OAuth module, as Signing in describes.                                                                |
| `classes`              | `boolean\|object`      | `true`                 | Which of Druxt's classes the default output has. See [Classes](#classes).                                                                       |
| `anchors`              | `boolean\|'dev'`       | `'dev'`                | Whether the default output has its anchors. Read at build. See [Anchors](#anchors).                                                             |
| `develMessages`        | `'devtools'\|'inline'` | `'devtools'`           | Where development says a module has no wrapper. See [Development tools](#development-tools).                                                    |
| `decoupledSettings`    | `boolean\|object`      | `true`                 | Reads Drupal's decoupled settings, as [Settings from Drupal](#settings-from-drupal) describes.                                                  |
| `static`               | `boolean\|object`      | Follows `nitro.static` | The static mode, for a site served with no Drupal at run time, as Static builds describes.                                                      |
| `build.auth`           | `object`               |                        | The credentials for build-time requests. See Build credentials.                                                                                 |
| `editing`              | `object`               | See Editing            | Whether the site offers editing, and where a draft saves to.                                                                                    |
| `connections`          | `object`               |                        | Reserved for a later release. The module warns about each entry and ignores it.                                                                 |

Each other Druxt module reads its own key, such as `druxt.router`. See the [Nuxt module API](https://druxtjs.org/api/packages/core/module) for the full options list.

The module stops the build when `baseUrl` is empty. It warns about an unknown `develMessages` or `anchors` value, and uses the default.

A page in a build without the Druxt modules gets the client from `useNuxtApp().$druxt`. Auto-imports such as `useDruxtClient()` exist only when the module is registered.

## Configuration

The `druxt` block in `nuxt.config.ts` stays one flat object. The module splits it once, when the app builds, into three objects. Each has one owner:

| Object           | Holds                                                                                  | Where it lives                                                                               |
| ---------------- | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Client options   | How to reach Drupal: `baseUrl`, `endpoint`, `proxy`, `cache` and the public `auth`     | Built for each side from the public config. The browser uses the proxy, the server does not. |
| Settings         | What modules read: `siteUrl`, `develMessages` and one key per module, such as `router` | `runtimeConfig.public.druxt`, read resolved through `useDruxtSettings()`                     |
| Private settings | `auth.clientSecret`, `cache.secret` and `build.auth.*`                                 | `runtimeConfig.druxt`, on the server only                                                    |

The public config, the client bundle and the payload never contain a secret.

Read the settings with `useDruxtSettings()`, never `useRuntimeConfig().public.druxt`. The settings leave out the client options and the credentials. The client's options are on `useNuxtApp().$druxt.options`:

```ts
const settings = useDruxtSettings()
if (settings.develMessages === 'inline') {
  // ...
}
```

A server route reads the settings with `useDruxtServerSettings(event)`, which adds the settings Drupal marks server only. A route that needs a secret reads the private `runtimeConfig.druxt`.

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

`entityAnchors()` and `fieldAnchors()` write them. `findAnchor()` finds an element again. Where there is nothing to search, it gives `null`, never an error:

```ts
import { findAnchor } from '@druxt/core/anchors'

const item = findAnchor(document, { entity: uuid, field: 'field_tags', delta: 1 })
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
| `NUXT_DRUXT_AUTH_CLIENT_SECRET`                                                                   | The confidential Consumer's secret        |
| `NUXT_DRUXT_CACHE_SECRET`                                                                         | The `POST /api/_druxt/cache/clear` secret |
| `NUXT_DRUXT_PROXY_TRUST_FORWARDED`                                                                | `proxy.trustForwarded`                    |
| `NUXT_DRUXT_BUILD_AUTH_CLIENT_ID`                                                                 | The server's own Consumer                 |
| `NUXT_DRUXT_BUILD_AUTH_CLIENT_SECRET`                                                             | The server's own Consumer's secret        |
| `NUXT_DRUXT_BUILD_AUTH_USERNAME`, `NUXT_DRUXT_BUILD_AUTH_PASSWORD`, `NUXT_DRUXT_BUILD_AUTH_SCOPE` | The server's password grant and scope     |

`DRUXT_AUTH_CLIENT_SECRET` and the `DRUXT_BUILD_*` variables still work when they are present at runtime.

### Proxy

With `proxy.api`, the browser sends its requests for Drupal to the site's own origin. The proxy serves:

- The JSON:API, under each language's URL prefix.
- `/oauth/token` and `/oauth/userinfo`, when `druxt.auth` is set.
- The router's `/router/translate-path`, when `@druxt/router` is installed. It is also proxied under each language's prefix, such as `/es/router/translate-path`.
- The files directory, with `proxy.files`.

One server handler serves them all. It reads the base URL for each request, so `NUXT_PUBLIC_DRUXT_BASE_URL` set after the build moves the browser's requests and the server's together.

The request to Drupal:

- The method and the headers pass through, and the body streams through.
- `Host`, `Accept` and `Accept-Encoding` are not forwarded, so Drupal sees its own host. Nor is `Connection`, a header it names, or another header for one hop only, such as `TE` and `Proxy-Authorization`.
- `X-Forwarded-For`, `X-Forwarded-Host` and `X-Forwarded-Proto` are set from the site's own view of the request. Any forwarding header the browser sent is dropped, along with `Forwarded`, `X-Forwarded-Port`, `X-Forwarded-Server` and `X-Real-IP`.
- Of the browser's cookies, Drupal gets only its own session cookie: `SESS` or `SSESS` and a hash, or the one `cache.sessionCookie` matches. Drupal never gets Druxt's `druxt.auth.*` cookies, another module's, such as nuxt-auth-utils' `nuxt-session`, or the site's own. A request with none of Drupal's goes to Drupal without a `Cookie` header.
- When the site's server has the sign-in, the proxy sends the access token from its cookie as the `Authorization` header. A request that sends its own header keeps it. The proxy doesn't add credentials to a request that sends `X-Druxt-Auth: none`. A token cookie that does not decode, such as a bare `%`, counts as none, and the request goes to Drupal anonymously.

The response to the browser:

- A redirect passes through to the browser. A `Location` on Drupal's base URL becomes the same path on the site, always a path that starts with one `/`. A `Location` on another host is left as it is, as any reverse proxy leaves it. The browser then follows Drupal's redirect off the site.
- A cookie Drupal sets for its own host is set for the site's host.
- The response's encoding and length headers are recomputed. The others come back as Drupal sent them.

### Settings from Drupal

The [`decoupled_settings`](https://www.drupal.org/project/decoupled_settings) module for Drupal publishes what a frontend's Consumer needs: the site's name, slogan, logo, favicon, theme and regions. Core reads them when Drupal has the module. The module is optional, and without it the settings come from `nuxt.config.ts` alone.

| Option                         | Type       | Default                   | Description                                                                               |
| ------------------------------ | ---------- | ------------------------- | ----------------------------------------------------------------------------------------- |
| `decoupledSettings`            | `boolean`  | `true`                    | `false` turns the read off.                                                               |
| `decoupledSettings.consumerId` | `string`   | The connection's Consumer | The Consumer whose settings Drupal resolves, by client id.                                |
| `decoupledSettings.assets`     | `boolean`  | `true`                    | Serves the logo and favicon from the site's own origin, under `/api/_druxt/settings/`.    |
| `decoupledSettings.public`     | `string[]` | None                      | Exposed config objects to publish to the browser as well, by name, such as `system.site`. |

The read:

- It runs when the server starts, while `nuxt generate` builds the pages, and again on a Druxt cache clear. It never runs on a request.
- Because it uses the server's client, the server needs its credentials at run time, in `NUXT_DRUXT_BUILD_AUTH_*`, to read settings an anonymous visitor may not.
- It fills `site.name`, `site.slogan`, `site.frontPage`, `site.logo`, `site.favicon`, `site.theme`, `site.regions` and `site.regionsHidden` in the public tier. `@druxt/site` and the branding block of `@druxt/blocks` read them.
- The whole document goes to the server tier, under `decoupled`. A signed-in read can hold settings a visitor may not see, so only the `site` keys and the objects named in `decoupledSettings.public` reach the browser.
- Each of the two files keeps its extension in its path on the site, such as `/api/_druxt/settings/assets/logo.svg`.
- A static build has no server to serve them. With `static.files`, the build copies the logo and favicon to those paths. Without it, they point at Drupal.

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

`useDruxtSettings()` resolves the defaults, then the public tier, then the config, so `nuxt.config.ts` and the environment always win over Drupal. A config key left `undefined` or empty does not erase a value from Drupal. With nothing read from Drupal, both tiers are empty and nothing changes.

A module can store settings from another source in the same tiers.

Such a module stores both tiers at server start, and while `nuxt generate` builds static pages, from a Nitro plugin:

```ts
// server/plugins/drupal-settings.ts
import { useDruxtServerClient } from '@druxt/core/server'
// The fetcher's own reader, which splits what Drupal returns into the two tiers.
import { readDrupalSettings } from './read-drupal-settings'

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
- For a source that resolves by Consumer, it falls back to the connection's Consumer, which the client exposes as `consumer.id`.
- The module writes what it reads with `storeDrupalSettings()`, as above.

## Server cache

In production, the server keeps Drupal's responses between requests, for as long as Drupal's `Cache-Control` header allows. It keeps the JSON:API index, and with `cache.content` every other response.

Drupal sets that header from the maximum age of its page cache (Administration > Configuration > Development > Performance). At the default of 0, nothing is kept.

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  druxt: {
    cache: { content: true, secret: process.env.DRUXT_CACHE_SECRET },
  },
})
```

| Option                | Type       | Default             | Description                                                                                                                          |
| --------------------- | ---------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `cache.content`       | `boolean`  | `false`             | Also keep entities, collections, views and route lookups.                                                                            |
| `cache.maxSize`       | `number`   | `52428800` (50 MB)  | Bytes kept per cache area. Each response counts its text with its URL and headers, and about a kilobyte. The least recently used go. |
| `cache.ttl`           | `number`   |                     | Seconds a response may be kept at most. With `0`, a response is not kept.                                                            |
| `cache.secret`        | `string`   |                     | Turns on `POST /api/_druxt/cache/clear`.                                                                                             |
| `cache.sessionCookie` | `string`   | `'S?SESS[0-9a-f]+'` | A pattern for the session cookie name, for a proxy that renames it. The proxy sends Drupal only the cookies it matches.              |
| `cache.vary`          | `string[]` |                     | Request headers that change Drupal's answer when its `Vary` header does not name them, such as `['Accept-Language']`.                |

The cache keeps these:

- A request with an `Authorization` header, a Drupal session cookie or the site's own `druxt.auth.*` token cookie skips the cache. A signed-in render then reads Drupal.
- `nuxt dev` runs without the cache.
- Only successful responses are kept, each as text. Each reader gets a fresh copy.
- A read with `bypassCache` fetches afresh and stores the result. An older request that resolves after it never replaces it.
- A response is kept once for each value of the request headers Drupal's `Vary` names, and of those in `cache.vary`.
- A tenth of each cache area holds responses that have been asked for once. A run of requests that are never repeated then does not push out the pages visitors read.
- A response larger than the limit is not kept.
- The modules' holds beside the cache, such as the schema, the date formats and the languages, are config. They are small and are not bounded by `maxSize` and `ttl`. The same clear drops them.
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

3. Give it the method `POST`, the Nuxt host and port, the path `/api/_druxt/cache/clear`, a header `X-Druxt-Secret` with the secret, and the invalidation type `tag`.

One save then costs one request, whatever it invalidates. A request refused for a wrong secret is sent again with the next batch.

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

A module that has resources from a request of its own seeds the store with `addResource({ resource, partial })` or `addCollection({ collection, type, hash, partial })`:

- With `partial: true`, such as for a view's rows, a resource has only the fields it came with: its own attribute and relationship keys. A later read of another field then fetches it.
- A resource with no self link is stored by its type and id.
- An included resource, at any depth, has every field. A later read of it, sparse or not, then comes from the store.
- The store does not keep Drupal's `links`, on a resource, its relationships or a collection, so the page payload does not contain a backend URL.
- The store records partial or full when it adds a resource. A hydrated page tells them apart too.

`clearCache()` empties the client's caches and every Druxt store:

- It also forgets which resources Drupal denied. An include Drupal grants later is then read again.
- The edit store's drafts are unsaved edits, so they stay.
- `clearCache({ drafts: true })` closes the drafts too. A sign-in and a sign-out call it that way, so the next user never gets the previous user's unsaved edits.

Further reading:

- [The DruxtStore concept page](https://druxtjs.org/explanation/druxt-store): how it works and why it exists.
- [DruxtStore API](https://druxtjs.org/api/packages/core/runtime/store): its state and actions.
- [Deprecations](https://druxtjs.org/modules/druxt/deprecations): retired signatures.

## DruxtModule

A Druxt module turns a contract (wrapper candidates, data, props and slots) into themeable rendering, through `useDruxtModule(props, contract)`.

- The [custom module tutorial](https://druxtjs.org/tutorials/first-custom-module) covers building one.
- [Component resolution](https://druxtjs.org/explanation/component-resolution) covers the mechanism.
- [DruxtModule API](https://druxtjs.org/api/packages/core/runtime/useDruxtModule).

## Development tools

Add the tools as a dev dependency:

```sh
npm install --save-dev @druxt/devtools
```

With it installed:

- Druxt adds a Druxt tab to Nuxt DevTools. Its sections are Missing wrappers, Quiet errors, Modules, Requests and Settings.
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
| `DRUXT_E02001` | `druxt.schema.filter` excluded a display Drupal has. The entity doesn't render anything in that mode. It doesn't render the `default` display in its place. Add the display's id, or a pattern matching it, to `druxt.schema.filter`.                                                                                                                                                                                                                                                                  |
| `DRUXT_E02002` | The build could not read a bundle's base field overrides. Drupal lists `base_field_override` and omits them for the build's reader. A base field then keeps Drupal's default label, Title where the bundle says Recipe Name. Give the build's credentials the `administer <entity type> fields` permission, or the Druxt Drupal module's `access druxt resources` once it grants the overrides.                                                                                                        |
| `DRUXT_E04001` | A `DruxtEntityForm`'s `v-model` is an entity of another type than its `type` prop, so the form didn't save, as it saves to its type's endpoint. Give the form the model's type, or a model of the form's type.                                                                                                                                                                                                                                                                                         |
| `DRUXT_E04002` | `DruxtRouterEntity` rendered a route whose `props` don't include an entity type and uuid, so it didn't render anything. A route Decoupled Router resolves to an entity always has them, so check a wrapper that hands it another route.                                                                                                                                                                                                                                                                |
| `DRUXT_E04003` | A `DruxtEntity` wrapper read an attribute or relationship the request didn't fetch, as `query.schema` limits a view to the display's fields and the fields the build found in the site's wrappers. Write the field's name in the wrapper's source, add it to `query.fields`, or set `query.schema: false`. The Druxt DevTools tab notes the read too.                                                                                                                                                  |
| `DRUXT_E04004` | Drupal refused an entity's request. A 400 with includes is read again without them. Any other 4xx, or a failed retry, is logged with its status and the request's shape, and the entity doesn't render anything. The request's shape keeps the parameter names and drops the id and the values. It's logged once per shape, on the server in production too. Check each include is a relationship the bundle serves, such as a wrapper's `druxt.query.include`, and the reader's access to the entity. |
| `DRUXT_E04005` | A `DruxtEntityForm` field uses a widget Druxt renders as the JSON textarea until a later release, such as `file_generic`, or Layout Builder's widget, which doesn't render anything. The Druxt DevTools tab notes the field. A `DruxtField` wrapper component for the widget renders your own control.                                                                                                                                                                                                 |
| `DRUXT_E04006` | A form display lists a component that doesn't have a widget or a field, such as a module's extra field, so `DruxtEntityForm` skipped it. The Druxt DevTools tab notes it. A `DruxtEntityForm` wrapper component can render it.                                                                                                                                                                                                                                                                         |
| `DRUXT_E04007` | Neither the form's credentials nor the build could read the workflow that moderates a bundle, so its moderation state widget is a text input. The build logs it once per bundle, and development once per field, with a Druxt DevTools note. Give the role of the build's credentials, `DRUXT_BUILD_AUTH_CLIENT_ID` and `DRUXT_BUILD_AUTH_CLIENT_SECRET` or `druxt.build.auth`, the "administer workflows" permission, and rebuild.                                                                    |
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
| `DRUXT_E11004` | No region `DruxtSite` renders holds the theme's main block. The page renders after the regions. Place the main block in a rendered region, or render that region with `druxt.site.regions`.                                                                                                                                                                                                                                                                                                            |
| `DRUXT_E10002` | A `DruxtBreadcrumb` has a `menu` prop, but `@druxt/menu`, which reads the menu, is not installed. The breadcrumb renders this error in development, and nothing in production. Add `@druxt/menu` to your modules, or leave out `menu` to build the trail from the router.                                                                                                                                                                                                                              |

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
