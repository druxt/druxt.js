<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/druxt/banner.svg" alt="Druxt: the core client, store and DruxtModule base">

# Druxt

[![npm](https://badgen.net/npm/v/druxt)](https://www.npmjs.com/package/druxt)
[![dev](https://badgen.net/npm/v/druxt/dev)](https://www.npmjs.com/package/druxt/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> The core module, DruxtClient, DruxtStore and the DruxtModule base component.

The core `druxt` package is the foundation every other Druxt module builds
on. It provides the three pieces the whole framework shares:

- **[DruxtClient](#druxtclient)**: the Drupal JSON:API communication layer.
- **[DruxtStore](#druxtstore)**: the Vuex module caching resources and
  collections for all modules.
- **[DruxtModule](#druxtmodule)**: the base component behind the
  theme-component suggestion system.

## Installation

1. Install the package:

   ```sh
   npm i druxt
   ```

2. Add the module and your backend URL to `nuxt.config.js`:

   ```js
   export default {
     modules: [['druxt', { baseUrl: 'https://api.umami.demo.druxtjs.org' }]],
   };
   ```

   \* _Replace `https://api.umami.demo.druxtjs.org` with your own
   Drupal backend._

3. In Drupal, install and enable the
   [Druxt module](https://www.drupal.org/project/druxt):

   ```sh
   composer require drupal/druxt
   drush pm:enable druxt
   ```

4. Grant the permission named **access druxt resources** to each role that
   reads the site. On a public site, anonymous and authenticated users both
   need it. A missing permission is the most common cause of JSON:API requests
   failing across a site. See
   [Troubleshooting](https://druxtjs.org/how-to/troubleshooting) if requests
   fail after install.

### Development releases

A merge to `0.x` that adds or changes a changeset publishes a development release under the `dev` tag:

```sh
npm i druxt@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## Compatibility

See the [releases](https://github.com/druxt/druxt.js/releases) for the current version.

|                     | Supported                                                                                                                                                     |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nuxt                | 2.15 or later. Nuxt 3 is not supported.                                                                                                                       |
| Vue                 | 2.7                                                                                                                                                           |
| Node                | 16. Later versions need `NODE_OPTIONS=--openssl-legacy-provider` to build.                                                                                    |
| Drupal core         | 10 or 11                                                                                                                                                      |
| Drupal module       | `drupal/druxt` 1.2.2 or later. It installs Decoupled Router, JSON:API Menu Items and JSON:API Views. Earlier 1.2.x releases fail with Decoupled Router 2.0.7. |
| Axios               | 0.35.0 or later, which the site installs as a peer                                                                                                            |
| `@nuxtjs/storybook` | 4. Later majors need Nuxt 3.                                                                                                                                  |

The [support and versioning policy](https://druxtjs.org/explanation/support-and-versioning)
says how long each version is supported.

Translated routes need Decoupled Router 2.1.0 or later. See the
[multilingual guide](https://druxtjs.org/how-to/multilingual).

## Settings

| Option            | Type              | Default       | Description                                                              |
| ----------------- | ----------------- | ------------- | ------------------------------------------------------------------------ |
| `baseUrl`         | `string`          |               | The Drupal backend URL. **Required.**                                    |
| `endpoint`        | `string`          | `'/jsonapi'`  | The JSON:API endpoint path.                                              |
| `proxy.api`       | `boolean`         | `false`       | Proxy API requests via Nuxt ([guide](https://druxtjs.org/how-to/proxy)). |
| `proxy.files`     | `boolean\|string` | `false`       | Proxy Drupal files. A string sets the site.                              |
| `cache`           | `boolean\|object` | `{}`          | The server cache, see below. `false` turns it off.                       |
| `prefixes`        | `object`          | Read at build | URL prefixes to use over the ones read, such as `{ es: 'spanish' }`.     |
| `defaultLangcode` | `string`          | Read at build | The language of a request that has no langcode.                          |

When Drupal can't be read at build, `prefixes` is used alone. A language whose prefix can't be read is served under its langcode, with a build warning.

API: [Nuxt module](https://druxtjs.org/api/packages/druxt/nuxt)

## Server cache

In production, the server keeps Drupal's responses between requests for as
long as Drupal's `Cache-Control` header allows. It keeps the JSON:API index
and menus, and with `cache.content` every other response. Drupal sets that
header from the maximum age of its page cache. That age is 0 by default, and
the server then doesn't keep responses.

```js
// nuxt.config.js
export default {
  druxt: {
    cache: { content: true, secret: process.env.DRUXT_CACHE_SECRET },
  },
};
```

| Option                | Type      | Default             | Description                                                                                               |
| --------------------- | --------- | ------------------- | --------------------------------------------------------------------------------------------------------- |
| `cache.content`       | `boolean` | `false`             | Also keep entities, collections, views and route lookups.                                                 |
| `cache.maxSize`       | `number`  | `52428800` (50 MB)  | Bytes of responses kept per cache area. When an area is full, the responses used longest ago are removed. |
| `cache.ttl`           | `number`  |                     | The longest a response is kept, in seconds. `0` turns the cache off.                                      |
| `cache.secret`        | `string`  |                     | Turns on `POST /_druxt/cache/clear`.                                                                      |
| `cache.sessionCookie` | `string`  | `'S?SESS[0-9a-f]+'` | A pattern for the session cookie name, for a proxy that renames it.                                       |
| `cache.vary`          | `array`   | `[]`                | Request headers that change Drupal's response, see below.                                                 |

- A request with an `Authorization` header, basic auth or a Drupal session
  cookie skips the cache. `nuxt dev` runs without the cache.
- Only requests Druxt makes use the cache, and only successful responses are
  kept.
- List a request header in `cache.vary` when Drupal's response depends on it
  and Drupal's `Vary` header leaves it out. A site that picks the language
  from the browser needs `['Accept-Language']`.
- A request made with `$druxt.get(url, { cacheArea: 'name' })` is kept in a
  cache area of its own, without `cache.content`.
- Clear the cache with the `druxt/clearCache` store action, or with
  `POST /_druxt/cache/clear` and the secret in an `X-Druxt-Secret` header.
  Each Nuxt process has its own cache. The endpoint needs Druxt under
  `modules`, not `buildModules`.

After `druxt/clearCache`, mounted menus, blocks, block regions, breadcrumbs,
routers, entities and views fetch again.

The [caching guide](https://druxtjs.org/how-to/caching) covers the cache in
more depth. It includes how Drupal can
[clear the cache on every save with Purge](https://druxtjs.org/how-to/caching#clear-on-save-with-purge).

## DruxtClient

The client is the communication layer between your application and Drupal's
JSON:API: resources, collections, indexing and authentication all flow
through it.

```js
import { DruxtClient } from 'druxt';

const client = new DruxtClient('https://api.umami.demo.druxtjs.org');
const collection = await client.getCollection('node--article');
```

- [Use the Druxt client directly](https://druxtjs.org/how-to/use-the-druxt-client): practical
  guide, including non-Nuxt usage.
- [DruxtClient API](https://druxtjs.org/api/packages/druxt/client): full method reference.

## DruxtStore

The Vuex module that all Druxt modules share. It caches resources and
collections, and sends one request when several components ask for the same
data.

```js
const resource = await this.$store.dispatch('druxt/getResource', {
  type: 'node--article',
  id: 'd8dfd355-7f2f-4fc3-a149-288e4e293bdd',
});
```

After a save, dispatch `druxt/storeResource` with Drupal's response and the
resource's `prefix`. It adds the resource to the store as the newest copy, so
a request that started earlier can't replace the saved copy.

```js
const response = await this.$druxt.updateResource(resource, prefix);
this.$store.dispatch('druxt/storeResource', { resource: response.data, prefix });
```

- [The DruxtStore concept page](https://druxtjs.org/explanation/druxt-store): how it works
  and why it exists.
- [DruxtStore API](https://druxtjs.org/api/packages/druxt/stores/druxt): mutations and
  actions.
- [Deprecations](https://druxtjs.org/modules/druxt/deprecations): retired signatures.

## DruxtModule

The base component for all Druxt components: it turns a `druxt()` options
object (component suggestions, props, slots) into themeable rendering.
Building on it is covered by the
[custom module tutorial](https://druxtjs.org/tutorials/first-custom-module), and the mechanism
by [Component resolution](https://druxtjs.org/explanation/component-resolution).

A module that keeps its data in the Vuex store can fetch again after
`druxt/clearCache`. Its `stored` setting returns a `key` for what the module
shows, and `held` for whether the store still has it:

```js
import DruxtModule from 'druxt/dist/components/DruxtModule.vue';

export default {
  extends: DruxtModule,
  druxt: {
    stored: ({ $store, lang, uuid }) => {
      const page = ($store.state.druxt.resources['node--page'] || {})[uuid];
      return { key: uuid, held: !!(page || {})[lang] };
    },
  },
};
```

The `isFetchCurrent(lang)` method says whether an answer is still for the
module's key and language. The `druxt/hasCollection` getter says whether
`druxt/getCollection` would answer from the store, which it never does with
`bypassCache`. A store module of the site's own is not cleared by
`druxt/clearCache`, so a `held` that reads one needs that store cleared too.

API: [DruxtModule](https://druxtjs.org/api/packages/druxt/components/DruxtModule)

## Where to go next

- New to Druxt? Start with the [Getting started tutorial](https://druxtjs.org/tutorials/getting-started).
- Ready for the full site experience? See the [Site module](https://druxtjs.org/modules/site).

## Modules

- [druxt-blocks](https://druxtjs.org/modules/blocks) - Decoupled Blocks and Regions
- [druxt-breadcrumb](https://druxtjs.org/modules/breadcrumb) - Router based Breadcrumbs
- [druxt-entity](https://druxtjs.org/modules/entity) - Decoupled Content entities, forms and fields
- [druxt-menu](https://druxtjs.org/modules/menu) - Decoupled Menus
- [druxt-router](https://druxtjs.org/modules/router) - Decoupled Router
- [druxt-schema](https://druxtjs.org/modules/schema) - Drupal Display mode schemas
- [druxt-site](https://druxtjs.org/modules/site) - Out-of-the-box decoupled Drupal Site
- [druxt-views](https://druxtjs.org/modules/views) - Decoupled Views

## Links

- Documentation: https://druxtjs.org
- Community Discord server: https://discord.druxtjs.org
- Demo - Umami Food Magazine:
  - https://demo.druxtjs.org
  - https://storybook.umami.demo.druxtjs.org

## Support

Druxt is an open-source project, built by the community for the community.

Find support or get involved in building Druxt via the community channels:

- [DruxtJS Discord server](https://discord.druxtjs.org)
- **#druxt** Slack channel on [Drupal.org slack](https://drupal.org/slack)

## Contributing

[![Open in DevPod!](https://devpod.sh/assets/open-in-devpod.svg)](https://devpod.sh/open#https://github.com/druxt/druxt.js)

See the [Contributing guide](https://github.com/druxt/druxt.js/blob/HEAD/CONTRIBUTING.md).

## License

[MIT](https://github.com/druxt/druxt.js/blob/HEAD/LICENSE)
