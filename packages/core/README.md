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
- **DruxtModule**: `useDruxtModule()`, the contract behind the theme-component suggestion system.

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
| `classes`              | `boolean\|object`      | `true`                 | Which of Druxt's classes the default output has. See Classes.                                                                                   |
| `anchors`              | `boolean\|'dev'`       | `'dev'`                | Whether the default output has its anchors. Read at build. See Anchors.                                                                         |
| `develMessages`        | `'devtools'\|'inline'` | `'devtools'`           | Where development says a module has no wrapper. See Development tools.                                                                          |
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
