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

Druxt runs on the current Nuxt 4, which is on vite 8, and that is what it is developed and tested on. It also supports Nuxt 4.4, the last minor on vite 7, for a site that another integration keeps on vite 7.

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

| Option        | Type              | Default          | Description                                                                                                                                     |
| ------------- | ----------------- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `baseUrl`     | `string`          |                  | The Drupal backend URL. **Required.**                                                                                                           |
| `endpoint`    | `string`          | `'/jsonapi'`     | The JSON:API endpoint path. `api`, `/api` and `/api/` are one path.                                                                             |
| `siteUrl`     | `string`          | `''`             | The site's public origin, for its canonical link. Unset, the request's origin is used. Set it in production. Also `NUXT_PUBLIC_DRUXT_SITE_URL`. |
| `proxy.api`   | `boolean`         | `false`          | Proxy API requests via Nuxt ([guide](https://druxtjs.org/how-to/proxy)). See [Proxy](#proxy).                                                   |
| `proxy.files` | `boolean\|string` | `false`          | Proxy Drupal files. A string sets the site, for a multi-site's directory.                                                                       |
| `cache`       | `false\|object`   | On in production | The server cache. `false` turns it off. Development runs without it. See [Server cache](#server-cache).                                         |
| `classes`     | `boolean\|object` | `true`           | Which of Druxt's classes the default output has. See [Classes](#classes).                                                                       |
| `anchors`     | `boolean\|'dev'`  | `'dev'`          | Whether the default output has its anchors. Read at build. See [Anchors](#anchors).                                                             |

Each other Druxt module reads its own key, such as `druxt.router`. See the [Nuxt module API](https://druxtjs.org/api/packages/core/module) for the full options list.

A page in a build without the Druxt modules gets the client from `useNuxtApp().$druxt`. Auto-imports such as `useDruxtClient()` exist only when the module is registered.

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

`build.auth.clientSecret`, when written in `nuxt.config`, stays in the build-time options for the build client. Other modules can read it at build time, so prefer the environment variable.

### Classes

`druxt.classes` decides which of Druxt's classes the default output has:

- An object lists the parts and modifiers to keep, such as `{ items: false, modifiers: ['field'] }`.

A plugin rewrites the classes with `defineDruxtClasses((classes, ctx) => classes)`. The hook runs on the server and in the browser alike, so it must return the same list for the same input.

The entity module's README lists every class and the policy's parts. The naming rules and `resolveDruxtClasses()` are in `@druxt/core/classes`.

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

- `'dev'`, the default: on in development, off in production.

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
| `NUXT_DRUXT_AUTH_CLIENT_SECRET`                                                                   | The confidential Consumer's secret        |
| `NUXT_DRUXT_CACHE_SECRET`                                                                         | The `POST /api/_druxt/cache/clear` secret |
| `NUXT_DRUXT_PROXY_TRUST_FORWARDED`                                                                | `proxy.trustForwarded`                    |
| `NUXT_DRUXT_BUILD_AUTH_CLIENT_ID`                                                                 | The server's own Consumer                 |
| `NUXT_DRUXT_BUILD_AUTH_CLIENT_SECRET`                                                             | The server's own Consumer's secret        |
| `NUXT_DRUXT_BUILD_AUTH_USERNAME`, `NUXT_DRUXT_BUILD_AUTH_PASSWORD`, `NUXT_DRUXT_BUILD_AUTH_SCOPE` | The server's password grant and scope     |

`DRUXT_AUTH_CLIENT_SECRET` and the `DRUXT_BUILD_*` variables still work when they are present at runtime.

### Proxy

One server handler serves them all. It reads the base URL for each request, so `NUXT_PUBLIC_DRUXT_BASE_URL` set after the build moves the browser's requests and the server's together.

- The method and the headers pass through, and the body streams through.
- `Host`, `Accept` and `Accept-Encoding` are not forwarded, so Drupal sees its own host. Nor is `Connection`, a header it names, or another header for one hop only, such as `TE` and `Proxy-Authorization`.
- `X-Forwarded-For`, `X-Forwarded-Host` and `X-Forwarded-Proto` are set from the site's own view of the request. Every other forwarding header the browser sent is dropped: `Forwarded`, `X-Real-IP`, and any `X-Forwarded-*` such as `X-Forwarded-Port` and `X-Forwarded-Prefix`.
- When the site's server has the sign-in, the proxy sends the access token from its cookie as the `Authorization` header. A request that sends its own header keeps it. The proxy doesn't add that token to `/oauth/token`, `/oauth/authorize` and Drupal's session paths, which keep Drupal's session cookie. A token cookie that does not decode, such as a bare `%`, counts as none, and the request then keeps that cookie too.
- A request that sends `X-Druxt-Auth: none` gets neither the token nor Drupal's session cookie, so Drupal answers it as an anonymous visitor's. An `Authorization` header the request sends itself is passed on, and Drupal then answers as that header's user. The client sends that header with `auth: false`, and on every request of a signed-out visitor while the site's server has the sign-in. With the tokens in the browser, a signed-out visitor's requests send it when `auth.passwordSession` or `auth.credentials` is on. `/oauth/token`, `/oauth/authorize` and Drupal's session paths keep the cookie with it. To read as a Drupal session with no sign-in of the site's beside it, send the request without that header, such as with Nuxt's `$fetch`.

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

Many Drupal sites serve JSON:API at `/api`. Set `endpoint: '/api'` with `proxy.api` on, and the proxy takes `/api/**`. Druxt's routes and the site's own `server/api` routes answer first, so Drupal never sees them.

- A path under `/api/_druxt` never reaches Drupal. One that no Druxt route takes, such as a `GET` to the `POST` token route, answers 404, where a proxy at `/api/**` would otherwise take it.
- A route of the site's, or of another module, answers only its own methods. A request to it with another method goes through the proxy to Drupal, such as a `GET` to a `POST`-only `server/api/login.post.ts`. Only Druxt's own paths answer 404 for one.
- A JSON:API endpoint at or under `/api/_druxt`, with or without a language prefix, fails the build with `DRUXT_E01006`.

### File URLs

Drupal gives a file's URL as a path on its own origin, such as `/sites/default/files/logo.png`. The default output resolves it with `resolveFileUrl()`, from `@druxt/core/files`:

- With `proxy.files` on, a path in the proxied files directory stays on the site.
- A Drupal served under a path, such as `/drupal`, writes that path into a file's URL. The file's URL on the site is the one without it.
- With it off, or for a path outside that directory, the path is made absolute on `druxt.filesUrl`. That is the origin Drupal's files are served from, such as a CDN's. Without it, the path is made absolute on `druxt.baseUrl`. `NUXT_PUBLIC_DRUXT_FILES_URL` sets `filesUrl` at runtime.

`resolveFileUrlsInHtml(html, resolve)` resolves each `src` and `href` under `/sites/<site>/files/` or `/system/files/` inside markup, such as an editor's inline image. It leaves the rest byte for byte.

### Languages

- When the decoupled_settings module publishes `language.negotiation` to visitors, the build reads every prefix from it. That is the one way to learn a prefix that is neither the langcode nor the default language's.
- Otherwise, the default language's prefix comes from the unprefixed index, when Drupal answers at that prefix in the default language. A default language with no prefix is served unprefixed.
- Each other language's prefix comes from a probe at its langcode. The language Drupal answers in decides.
- A prefix the build cannot read is taken to be the langcode, with a warning.

- When Drupal refuses a production build's read of the languages, such as with the wrong build credentials, the build stops with `DRUXT_E01008`. The site would otherwise route and proxy only its default language.
- When Drupal does not answer, as in a build that cannot connect to it, the build warns once and goes on with the languages `druxt.prefixes` sets, or with none.

The prefixes are read at build, so rebuild after changing them in Drupal. The client gets the same map. It sends a request in a module's language to Drupal under the prefix that language is served at.

In the app, `useDruxtLanguages()`, which is auto-imported, gives the same languages with their prefixes.

```ts
const { languages, defaultLangcode } = useDruxtLanguages()
```

### Static builds

- `true` turns it on, and `false` turns it off.

### Settings from Drupal

- **Public**: settings for the browser. `useDruxtSettings()` reads them from Nuxt state, so they reach the payload.
- **Server**: settings Drupal marks server only. They stay in Nitro's `druxt` storage and on the request, and never reach the browser.

`useDruxtSettings()` resolves the defaults, then the public tier, then the config, so `nuxt.config.ts` and the environment always win over Drupal. A config key left `undefined`, or set to an empty string, does not erase a value from Drupal. An array in the config replaces Drupal's whole, an empty one too. With nothing read from Drupal, both tiers are empty and nothing changes.

A module can store settings from another source in the same tiers.

Such a module stores both tiers at server start, and while `nuxt generate` builds static pages, from a Nitro plugin:

- A call with one tier keeps the other.
- Calls for one connection write one after another, so two that overlap, such as one per tier, keep both.
- That holds within one server process. Instances that share a storage driver each write on their own, so store both tiers in one call there.

To set the settings for one request during a server render, the fetcher calls `setDrupalSettings()` from a server-only plugin:

- The public tier is merged over the stored one. A key stored at server start stays unless the request's tier sets it. Objects merge key by key, and arrays are replaced.
- Pass `{ replace: true }` as the third argument to replace the stored public tier instead.
- The server tier goes on the request, in place of the stored one.
- Pass a server tier only from a server-only plugin or `storeDrupalSettings()`. A universal plugin's source is bundled for the browser, server tier and all, even though the browser drops the value.

Each settings function takes a connection name, `default` unless named. Other connections, in `druxt.connections`, are reserved for a later release. The module warns about any other name and uses the flat keys.

### Writing a settings fetcher

- It registers its own option with `addDruxtDefaults()` from `@druxt/core/kit`.
- For a source that resolves by Consumer, it falls back to the connection's Consumer. `connectionsFrom()` from `@druxt/client` gives that one, as `connections.default.consumer`.
- The module writes what it reads with `storeDrupalSettings()`, as above.

## Signing in

### Coming from druxt-auth 0.x

The build warns for what it does not read, by name:

### Token cookies

- The proxy turns the access token into the `Authorization` header on the requests it sends to Drupal. Some go without it, such as `/oauth/token` and a request with `X-Druxt-Auth: none`: see [Proxy](#proxy).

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

| Option                | Type      | Default             | Description                                                                                                                          |
| --------------------- | --------- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `cache.content`       | `boolean` | `false`             | Also keep entities, collections, views and route lookups.                                                                            |
| `cache.maxSize`       | `number`  | `52428800` (50 MB)  | Bytes kept per cache area. Each response counts its text with its URL and headers, and about a kilobyte. The least recently used go. |
| `cache.ttl`           | `number`  |                     | Seconds a response may be kept at most. With `0`, a response is not kept.                                                            |
| `cache.secret`        | `string`  |                     | Turns on `POST /api/_druxt/cache/clear`. Prefer `NUXT_DRUXT_CACHE_SECRET` at runtime.                                                |
| `cache.sessionCookie` | `string`  | `'S?SESS[0-9a-f]+'` | A pattern for the session cookie name, for a proxy that renames it. The proxy sends Drupal only the cookies it matches.              |

- A request with an `Authorization` header, a Drupal session cookie or the site's own `druxt.auth.*` token cookie skips the cache. A signed-in render then reads Drupal.
- Only successful responses are kept, each as text. Each reader gets a fresh copy.
- A read with `bypassCache` fetches afresh and stores the result. An older request that resolves after it never replaces it.
- A response larger than the limit is not kept.
- The modules' holds beside the cache, such as the schema, the date formats and the languages, are config. They are small and are not bounded by `maxSize` and `ttl`. The same clear drops them.
- `cache: false` turns off the response cache and the clear route. The modules' holds are still kept, in Nitro's `druxt` storage. That is in memory by default, so a change to that config in Drupal shows after the server restarts. With a persistent storage, it shows after the next build.
- A static build, as `nuxt generate` makes it, has no server, so none of this applies to it. The prerender manifest route is never cached.

- An editor's save is a write Drupal accepts through the proxy. On this process, such a write drops the entries for that resource, for its type's collections and for the route lookups. The next anonymous render then reads the saved entity.
- It drops every JSON:API Views result too, under every language prefix, because a listing does not identify the entities it shows. Any accepted `POST`, `PATCH` or `DELETE` to a JSON:API resource drops every cached view.
- Another process's cache waits for Drupal's clear.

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

A module that has resources from a request of its own seeds the store with `addResource({ resource, partial, query })` or `addCollection({ collection, type, hash, partial, query })`:

- With `partial: true`, such as for a view's rows, a resource has only the fields it came with: its own attribute and relationship keys. A later read of another field then fetches it.
- A resource with no self link is stored by its type and id.
- An included resource, at any depth, is recorded as having every field. A later read of it, sparse or not, then comes from the store. When the request asked for only some fields of an included type, pass its `query`, and the store records those resources as partial.
- The store does not keep Drupal's `links`, on a resource, its relationships or a collection, so the page payload does not contain a backend URL.
- The store records partial or full when it adds a resource. A hydrated page tells them apart too.

`clearCache()` empties the client's caches and every Druxt store:

- It also forgets which resources Drupal denied. An include Drupal grants later is then read again.
- The edit store's drafts are unsaved edits, so they stay.
- `clearCache({ drafts: true })` closes the drafts too. A sign-in and a sign-out call it that way, so the next user never gets the previous user's unsaved edits.

- [The DruxtStore concept page](https://druxtjs.org/explanation/druxt-store): how it works and why it exists.
- [DruxtStore API](https://druxtjs.org/api/packages/core/runtime/store): its state and actions.
- [Deprecations](https://druxtjs.org/modules/druxt/deprecations): retired signatures.

## DruxtModule

A Druxt module turns a contract (wrapper candidates, data, props and slots) into themeable rendering, through `useDruxtModule(props, contract)`.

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

A `<script setup>` module passes only `class`, `style` and listeners through to its wrapper. A `defineComponent()` module passes its other attributes too, such as `id` and `data-*`.

### Wrappers

A wrapper is the component a module resolves and hands its data. It is an ordinary component, and `<script setup>` suits it.

- Druxt's bundled block wrappers have no root element of their own. Such a wrapper declares `druxtRootless: true`. The module then renders its element around the wrapper. It puts its classes and anchors, and a class the site sets, on that one element.
- A contract hook reads the wrapper the module resolved from `ctx.wrapper`.
- With the `wrapper` prop, the module has an element of its own, and the attributes set on the module are on that element alone. `ctx.ownElement` is then true.
- A module renders its default output in place, as `DruxtWrapper` rendered it, when the site gives it neither a wrapper nor attributes and it has no root attributes of its own. The markup is the same either way.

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

## Development tools

Add the tools as a dev dependency:

```sh
npm install --save-dev @druxt/devtools
```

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

| Code           | Meaning and what to do                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DRUXT_E01001` | Drupal omitted resources of a type from a response, quoting its reason, such as missing permissions, so what renders from it is incomplete. Read it as a user who may see them, such as through the server client with the build credentials. In development, the Druxt DevTools tab marks the request as partial.                                                                                                                                                                                   |
| `DRUXT_E01004` | Browser sign-in is on, with `druxt.auth`, and `druxt.auth.scope` is empty. On Simple OAuth 6 a token has only the roles its scopes name. A signed-in editor then reads less than an anonymous visitor. Set `druxt.auth.scope` to the scopes of the roles your editors need. In development, the Druxt DevTools tab names a read the scope refused.                                                                                                                                                   |
| `DRUXT_E01006` | The build stopped, as `druxt.endpoint`, with or without a language prefix, is at or under `/api/_druxt`, where Druxt's own server routes are, or `druxt.proxy.files` overlaps it. Set `druxt.endpoint` to the path Drupal serves JSON:API at, such as `/jsonapi` or `/api`, outside `/api/_druxt`.                                                                                                                                                                                                   |
| `DRUXT_E01007` | The token route refused a sign-in, or ended a session on a refresh, because of the size of Drupal's access or refresh token. The token would make its cookie larger than the 4096 bytes a browser keeps of one cookie, and the browser would drop that cookie. It answers 502, and the browser is signed out. The server's log identifies the token and gives its size, never its value. Give the Simple OAuth token fewer scopes or shorter-lived claims, or sign it with a smaller key, in Drupal. |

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
