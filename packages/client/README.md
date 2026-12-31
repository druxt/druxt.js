# @druxt/client

The Druxt JSON:API client for Drupal. It reads, creates and updates resources, and signs in through Drupal's Simple OAuth module. It has no Vue or Nuxt dependency, so it runs in Node, a browser or any framework that has the Fetch API.

## Install

```sh
npm i @druxt/client
```

It needs Node `^22.19.0`, `^24.11.0` or `>=26.0.0`.

## Quick start

```js
import { DruxtClient } from '@druxt/client'

const druxt = new DruxtClient('https://api.umami.demo.druxtjs.org')
const recipes = await druxt.getCollection('node--recipe', { 'page[limit]': 3 })

for (const recipe of recipes.data) {
  console.log(recipe.attributes.title)
}
```

`getCollection()` returns the JSON:API document, so the resources are in `recipes.data`.

## Methods

Create a client with `new DruxtClient(baseUrl, options)`. The base URL is required.

| Method                                                     | What it does                                                                                                          | Returns                                  |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| `getResource(type, id, query?, prefix?, options?)`         | Reads one resource.                                                                                                   | The JSON:API document                    |
| `getCollection(type, query?, prefix?, options?)`           | Reads one page of a collection.                                                                                       | The JSON:API document                    |
| `getCollectionAll(type, query?, prefix?, options?)`        | Reads every page of a collection.                                                                                     | An array of documents, one for each page |
| `getRelated(type, id, related, query?, prefix?, options?)` | Reads the resources of one relationship.                                                                              | The JSON:API document                    |
| `getIndex(type?, prefix?)`                                 | Reads the JSON:API index, or one resource type's entry.                                                               | The index, the entry, or `undefined`     |
| `createResource(resource, prefix?)`                        | Creates a resource. A resource with an `id` is updated.                                                               | The HTTP response                        |
| `updateResource(resource, prefix?)`                        | Updates a resource.                                                                                                   | The HTTP response                        |
| `get(url, options?)`                                       | Sends a GET request. It uses the server cache when that is on.                                                        | The HTTP response                        |
| `request(url, options?)`                                   | Sends any request, as the signed-in user when there is one.                                                           | The HTTP response                        |
| `buildQueryUrl(url, query?)`                               | Adds a query to a URL.                                                                                                | The URL                                  |
| `url(path)`                                                | Joins a path to the Drupal base URL, or to the proxy's.                                                               | The absolute URL, or a path on a server  |
| `urlPrefix(prefix?)`                                       | Gets the URL prefix for a langcode, from the `prefixes` option.                                                       | The prefix                               |
| `addHeaders(headers)`                                      | Adds headers to every request.                                                                                        | Nothing                                  |
| `forwardHeaders(headers)`                                  | Sends headers of a visitor's request with every request to Drupal, and with no request or redirect to another origin. | Nothing                                  |
| `onRequest(listener)`                                      | Listens to the start and end of each request.                                                                         | A function that stops listening          |
| `clearCache()`                                             | Empties the index and the server cache.                                                                               | Nothing                                  |
| `cacheLifetime(document)`                                  | Tells how long a fetched document may still be cached.                                                                | Seconds, or `0`                          |
| `checkPermissions(response)`                               | Throws when Drupal omitted resources and named a permission.                                                          | Nothing                                  |
| `error(error, context?)`                                   | Throws a formatted error for a failed request.                                                                        | Never returns                            |

The arguments mean the same in every method:

- `type` is a JSON:API resource type, such as `node--recipe`.
- `query` is a query string, a plain object, or an object with `getQueryString()`, such as [drupal-jsonapi-params](https://www.npmjs.com/package/drupal-jsonapi-params).
- `prefix` is a langcode, or the URL prefix of a language. Without one, the request goes under the default language's prefix.
- `options` on a read method is `{ bypassCache: true }`. The read then goes to Drupal even when the answer is in the server cache. `cacheArea` names a cache area of the caller's own, such as `menu`, whose responses are kept without `cache.content`.
- `options` on `get()` and `request()` are the request's own: `method`, `headers`, `body`, `params`, `validateStatus`, `redirect` and `auth: false`. `get()` takes `bypassCache` and `cacheArea` too.
- `params` is a query written into the URL, as `buildQueryUrl()` writes one: `get('/jsonapi/node/recipe', { params: { include: 'field_image' } })`.

`cacheLifetime()` gives the time the server cache keeps a document for, when it keeps it. Any other document has the time its response's `Cache-Control` lets a shared cache keep it.

The HTTP response is `{ data, status, statusText, headers, url }`. Its `headers` is a Fetch `Headers`, and `headers.get('content-type')` reads one. Its `data` is the JSON:API document, or the body's text when the body is not JSON.

A method throws a `TypeError` when a required argument, such as `type` or `id`, is empty.

## Options

| Option                  | Type                                                          | Default                                            | Description                                                                                                                                  |
| ----------------------- | ------------------------------------------------------------- | -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `baseUrl`               | `string`                                                      | The constructor's argument                         | The Drupal base URL. It wins over the argument.                                                                                              |
| `endpoint`              | `string`                                                      | `/jsonapi`                                         | The JSON:API endpoint's path. `api`, `/api` and `/api/` are the same.                                                                        |
| `headers`               | `Record<string, string>`                                      | None                                               | Headers sent with every request.                                                                                                             |
| `fetch`                 | `(input, init?) => Promise<Response>`                         | `globalThis.fetch`                                 | The fetch function requests are sent with.                                                                                                   |
| `auth`                  | `DruxtAuthOptions`                                            | Off                                                | Simple OAuth sign-in. A `clientId` turns it on. See [Auth](#auth).                                                                           |
| `cache`                 | `DruxtCacheOptions \| false`                                  | Off                                                | The server-side cache. See [Server cache](#server-cache).                                                                                    |
| `prefixes`              | `Record<string, string>`                                      | None                                               | The URL prefix of each langcode, such as `{ en: '', es: 'spanish' }`.                                                                        |
| `defaultLangcode`       | `string`                                                      | None                                               | The langcode a request without one asks for. With `prefixes`, such a request goes under this language's prefix.                              |
| `proxy`                 | `{ api?: boolean, files?: boolean \| string, base?: string }` | None                                               | With `api`, a path is joined to the page's origin, not to `baseUrl`. `base` is the path the site serves the proxy under, when it is not `/`. |
| `onRequest`             | `(event) => void`                                             | None                                               | Called as each request starts and ends.                                                                                                      |
| `warnOmitted`           | `boolean`                                                     | `false`                                            | Warns when Drupal omits resources. See [Errors](#errors).                                                                                    |
| `logger`                | `{ info, warn }`                                              | `console`                                          | Where debug and warning messages go. It takes consola.                                                                                       |
| `debug`                 | `boolean`                                                     | `false`                                            | Logs each request's URL.                                                                                                                     |
| `jsonapiResourceConfig` | `string`                                                      | `jsonapi_resource_config--jsonapi_resource_config` | The resource type of JSON:API Extras' resource config.                                                                                       |

Notes on the options:

- The client's `Authorization`, `Proxy-Authorization` and `Cookie` headers are sent only to Drupal's origin, as the access token is. A header passed to one request, in its own options, is sent as given.
- A token request has no `Authorization` header, whether the client's headers or the request's own set one. Nor does a read that is repeated as the anonymous visitor. A header a site set could sign either request in by itself.
- With `proxy.api`, `url()` joins a path to the page's origin. A server has no page, so there it returns the path alone, under `proxy.base`.
- An `onRequest` listener gets each request's method and URL when it starts, and its status and duration when it ends. When the response never came, or its body could not be read, the request ends as `failed`. It never gets headers or a body. The URL has no user name or password, and the values of the `token`, `access_token`, `refresh_token`, `code`, `code_verifier`, `password` and `client_secret` query keys are emptied.
- A langcode the `prefixes` map lacks is its own prefix. Without `defaultLangcode`, a request with no langcode is unprefixed, as it is without the map.
- The Axios instance of 1.x is gone. An `axios` option is ignored, so set headers in `headers`.

## JSON:API index

The client reads Drupal's JSON:API index to find the URL of each resource type.

- The index is fetched once for each prefix. Concurrent calls share one fetch.
- Each link is used as a path under `baseUrl`, whatever host Drupal reports. When Drupal reports an internal host from behind a proxy, the client doesn't send a request to it. A link outside `baseUrl`'s own path goes under `baseUrl` with the path it has.
- A type the index does not list is read from its conventional URL, such as `/jsonapi/node/recipe`.
- When JSON:API Extras' resource config can be read, each entry also has its `resourceType`, `entityType`, `bundle` and `resourceFields`. When it cannot be read, the client logs a warning and uses the index as it is.

`getIndex()` returns the whole index. `getIndex('node--recipe')` returns that type's entry, or `undefined` when the index has none.

## Languages

Drupal serves each language under a URL prefix, which is not always its langcode. The `prefixes` option maps each langcode to its prefix, and these functions convert between a langcode, a prefix and a path. They are plain functions that take the map, and they work without a client.

```js
import { prefixOf, underPrefix } from '@druxt/client'

const languages = { prefixes: { en: '', es: 'spanish' }, defaultLangcode: 'en' }
prefixOf('es', languages) // 'spanish'
underPrefix('/recipes', prefixOf('es', languages)) // '/spanish/recipes'
```

| Function                      | What it gives                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------ |
| `prefixOf(langcode, options)` | The URL prefix of a langcode. A langcode the map lacks is its own prefix.                  |
| `langcodeOf(prefix, options)` | The langcode served under a prefix, or `undefined`.                                        |
| `pathPrefix(path, prefixes)`  | The known prefix a path starts with, as the path writes it, or an empty string.            |
| `underPrefix(path, prefix)`   | The path under the prefix. A path already under it, a fragment and a query are left as is. |
| `withoutPrefix(path, prefix)` | The path without the prefix it starts with. The prefix alone gives `/`.                    |
| `samePrefix(a, b)`            | Whether two texts are one prefix, compared decoded.                                        |
| `decodePrefix(text)`          | The prefix decoded, or as written when it is not valid percent-encoding.                   |
| `encodePrefix(prefix)`        | The prefix as one path segment of a URL, such as `fran%C3%A7ais` for `français`.           |
| `prefixPath(prefix)`          | The start of a request's path, such as `/a%23b` for `a#b`, or an empty string for none.    |
| `prefixSpellings(prefix)`     | Each spelling a URL can write the prefix in, the prefix as written first.                  |

`options` is `{ prefixes, defaultLangcode }`: each langcode's prefix, and the default language's langcode. A prefix is matched as a whole path segment, so `/spanish-food` is not under `spanish`.

The client writes a prefix into a request as one path segment: `français` is sent as `fran%C3%A7ais`, and a `#` or a `?` in a prefix is sent percent-encoded. Text that is already percent-encoded is sent as written.

## Server cache

The server cache keeps Drupal's responses on a server between requests. It is off unless the `cache` option is set, and it is never used in a browser. `clearCache()` empties it.

It works at the HTTP layer: it reads each request as it is sent, and Drupal's `Cache-Control`, `Age` and `Vary` headers decide what is kept and which later request it answers. [lru-cache](https://github.com/isaacs/node-lru-cache) holds the responses, and [http-cache-semantics](https://github.com/kornelski/http-cache-semantics) reads the headers.

| Option                | Type       | Default           | Description                                                                     |
| --------------------- | ---------- | ----------------- | ------------------------------------------------------------------------------- |
| `cache.content`       | `boolean`  | `false`           | Also keeps the responses to `get()`. Without it, only the index is kept.        |
| `cache.ttl`           | `number`   | None              | The most seconds an entry may live. It never extends `Cache-Control`.           |
| `cache.maxSize`       | `number`   | 50 MB             | The bytes each cache area keeps.                                                |
| `cache.sessionCookie` | `string`   | `S?SESS[0-9a-f]+` | A pattern for the name of the session cookie.                                   |
| `cache.vary`          | `string[]` | None              | Request headers that change Drupal's answer when its `Vary` does not name them. |

- Only a response to a request without credentials is kept. A client that sends an `Authorization` header, a session cookie or an `Origin` header, or that is signed in, does not use the cache. The cache reads the headers the client sends. It can't see a credential that a `fetch` of your own adds, so leave the cache off for a client with such a `fetch`.
- A response is kept for as long as its `Cache-Control` lets a shared cache keep it.
- With `cache.content`, a `get()` is kept when Drupal answers with a 200 whose body is a JSON object or array. A request with its own headers or body is not kept, because they could change the response.
- A read with `bypassCache` goes to Drupal. Its answer replaces the entry when it may be kept. Any other answer removes the entry, as a 404 does. A server error, or a request that fails because Drupal can't be reached, leaves the entry.
- A response is kept once for each value of the request headers it varies by. Those are the headers Drupal's `Vary` names, `X-Consumer-ID`, the headers in `cache.vary`, and every header the client itself is set to send. A header set with `forwardHeaders()` is compared as it was given, trimmed. One whose value HTTP reads without case, such as `Accept-Language`, is compared in lower case, with each run of white space as one space. A URL keeps 32 such answers at most. `Cookie` is left out unless `cache.vary` names it, or `forwardHeaders()` sets it, since a request this far has no session. That goes for a `Cookie` header the client is set to send too, so clients whose cookies differ share an answer.
- A cache area stores one kind of answer, such as the content, the index or a module's menus. Each answer counts its document with its URL and headers, and about a kilobyte for its record. Past `cache.maxSize`, the area's least recently used answers go first.
- A tenth of each area stores the answers that have been asked for once. An answer moves to the rest of the area the first time it is read again. This way, a run of requests that are never repeated does not push out the pages visitors read.

## Auth

With `auth: { clientId }`, the client signs in through Drupal's [Simple OAuth](https://www.drupal.org/project/simple_oauth) module. The auth methods are on `druxt.auth`.

| Method                                                                             | Grant                              |
| ---------------------------------------------------------------------------------- | ---------------------------------- |
| `authorize({ redirectUri })`, then `exchangeCode({ code, verifier, redirectUri })` | Authorization code, with PKCE      |
| `loginWithPassword({ username, password })`                                        | Password                           |
| `loginWithClientCredentials({ scope })`                                            | Client credentials                 |
| `refresh()`                                                                        | Refresh token                      |
| `getUser()`                                                                        | None. It reads the signed-in user. |
| `logout()`                                                                         | None. It ends the session.         |

`request()` sends each request as the signed-in user, and keeps the session alive:

- An expired token is refreshed before the request is sent.
- A 401 from Drupal's origin is refreshed, and the request is sent again once. A 401 from another host is returned as it is, also when a redirect from Drupal led there.
- When Drupal refuses the refresh token, the session ends and a read is repeated as the anonymous visitor. A write is never repeated, and one that was waiting on the refresh is not sent.
- With no refresh token, a 401 to a read ends the session and the read is repeated as the anonymous visitor. A 401 to a write does neither.
- When a read repeated after a 401 fails too, such as with a 403, the caller gets the 401.
- A refresh that fails any other way, such as a timeout, keeps the session. When it failed before the request, the request is sent with the token it has. When it failed after a 401, that 401 is returned.
- A stream body is never sent twice. A 401 to it still refreshes the session, and the caller sends a new stream.
- A write that was redirected is not sent again either, as Drupal may have made it before it answered with the redirect. A 401 from Drupal's origin after the redirect still refreshes the session.

A sign-in ends the session held as it starts, so the client is signed out after a sign-in that fails. A later sign-in, or a sign-out, replaces a sign-in or a refresh that is still running. The replaced one doesn't store anything, and rejects with an error that `isSuperseded(error)` tells from a failure. A request that waits on a refresh while another session signs in rejects the same way, and is not sent.

Tabs on the same cookies are clients that share one storage. Each request keeps a snapshot of the stored tokens as it is sent, and knows what its own client's refreshes stored since. When another client wrote the storage meanwhile, a 401 doesn't start a refresh:

- A read is sent again once, with the tokens stored now.
- A write keeps its 401, even when the other tab only refreshed the same session. The stored tokens look the same as another account's sign-in.
- A write that waited on a refresh rejects as superseded, unless the other tab stored the same tokens the refresh got.

With `auth.session`, the site's server stores the tokens in httpOnly cookies and the client has a marker and no token. A refresh goes to the route of the Consumer that issued the session: `passwordTokenUrl`, when set, for `passwordClientId`, and `tokenUrl` for `clientId`. With no `passwordClientId`, one Consumer has both sign-ins, and a refresh goes to `passwordTokenUrl` when it is set, after a code sign-in too. For a session from `passwordClientId`, the client keeps that ID beside the marker, when the storage takes it.

Set `auth.logoutUrl` to the site's route that clears those cookies. `logout()` posts to it first, and when it fails, `logout()` rejects and the session is kept. Without a `logoutUrl`, `logout()` forgets the marker alone, and the server's cookies stay. A sign-in forgets only the marker as it starts too, and the cookies keep the last session until the `tokenUrl` route answers.

With the tokens in the client's storage, `logout()` posts to `auth.logoutUrl` too, when it is set. Set it when the site's server opens a Drupal session beside the tokens, for the route to end. When the route fails, `logout()` rejects, and the tokens are forgotten all the same.

While signed out, a client with a `logoutUrl` sends `X-Druxt-Auth: none` on every request to the page's own origin. The client checks this as each request is sent, so it includes a request that waited on a refresh while the visitor signed out. The proxy then leaves Drupal's session cookie off, so a Drupal session still open after the tokens are gone signs no request in.

Without a marker, the client sends `X-Druxt-Auth: none` on every request, and the proxy then leaves the session's credentials off, Drupal's session cookie included. That covers the time after `logout()`, after a refused refresh, and while a sign-in runs, so a signed-out client is anonymous at the proxy. A request that waited on a refresh when the marker went sends it too.

The `tokenUrl` route clears its cookies when it answers a refresh with a 400 or a 401, as Druxt's does. When a sign-in or a sign-out ended that session while Drupal was asked, the cookies may be a newer session's. A route of your own then leaves them alone and answers with another status, as Druxt's does with a 409. A route that keeps them leaves the session in the cookies, and the proxy adds it again once the client stores a marker.

## Errors

- `get()` and the resource methods throw a formatted error when a request fails. Its message has the status, the URL and the detail of Drupal's first JSON:API error. The response is on `error.response`.
- `request()` throws for any status but a 2xx. Pass `validateStatus` in its options to choose which statuses throw.
- `request()` takes fetch's `redirect` option. With `manual`, a redirect is the answer, and no request goes to where it points. The client's own token requests use it, so a sign-in's form is never sent on. A token URL that answers with a redirect fails the sign-in, and the client logs what to set.
- `checkPermissions(response)` throws a `DruxtPermissionsError` when Drupal omitted resources and named the permissions they need. Its `permissions` lists them. When Drupal names none, it doesn't throw, so read `omittedResources()` to see what is missing.
- `isSuperseded(error)` tells an error for a replaced session from a failure. See [Auth](#auth).

Drupal can omit resources from a response without an error, as it does for lack of permission:

- `omittedResources(document)` returns Drupal's reason, and the type and id of each omitted resource.
- An `onRequest` listener's `end` event has Drupal's reason as `omitted`.
- With the `warnOmitted` option, the client logs a warning with the code `DRUXT_E01001`. The warning lists each omitted type and quotes the reason. Each type is warned about once for each site, until `clearCache()`. Druxt's Nuxt module turns it on in development.

## Deprecations

A module built on Druxt warns about its own deprecations with the functions Druxt's packages share. A deprecation is one record, and the warning prints that record's `message`. Declare it with the `DruxtDeprecation` type, and report it with the function `createDeprecator()` returns:

```ts
import { createDeprecator } from '@druxt/client'
import type { DruxtDeprecation } from '@druxt/client'

const ITEMS_PROP: DruxtDeprecation = {
  code: 'DRUXT_D90001',
  kind: 'prop',
  subject: 'MyGallery `items` prop',
  since: '2.1.0',
  removal: '3.0.0',
  message:
    'The MyGallery `items` prop is deprecated in 2.1.0 and is removed from 3.0.0. Use `images`.',
  replacement: 'Use the `images` prop.',
}

const deprecate = createDeprecator()

deprecate('druxt-gallery', ITEMS_PROP, 'RecipePage.vue')
```

It prints one line:

```text
[druxt-gallery] The MyGallery `items` prop is deprecated in 2.1.0 and is removed from 3.0.0. Use `images`. See https://druxtjs.org/modules/gallery/deprecations#druxt-d90001 Used in RecipePage.vue.
```

- A deprecator warns once for each code and place, so create one and share it. The place is optional.
- A code is `DRUXT_D` and five digits. Druxt's packages use the first two digits for the package, [as their error codes do](https://github.com/druxt/druxt.js/blob/2.0.x/packages/core/README.md#error-codes), so choose two that none of them has.
- A record whose `message` is `null` doesn't print a warning.
- The link always goes to druxtjs.org, to the page of the package's name without its scope and `druxt-` prefix. Druxt's own docs build writes those pages for Druxt's packages alone. For a module without a page there, put a link of its own in `message`.
- The warning is printed in production too. Pass `mode: 'off'` to stop it there.

| Function                           | What it does                                                                                                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createDeprecator({ warn, mode })` | Returns the function that reports. `warn` prints the line, `console.warn` by default. `mode` is `warn`, `error` to throw the line as an error, `off`, or a function that returns one. |
| `deprecationWarning(pkg, entry)`   | Gives the line without printing it, or `undefined` when `message` is `null`.                                                                                                          |
| `deprecationUrl(pkg, id)`          | Gives the link in the line.                                                                                                                                                           |
| `deprecationId(code)`              | Gives the link's fragment, such as `druxt-d90001`.                                                                                                                                    |
| `isDeprecationCode(code)`          | Tells whether a string is `DRUXT_D` and five digits.                                                                                                                                  |

## Coming from 1.x

- The Axios instance is gone, and the `axios` option with it. Requests go through `fetch`, and the client's `fetch` and `headers` options replace the instance's settings.
- `get(url, options)` handed its options to Axios. `params`, `headers` and `validateStatus` work as they did. The client ignores any other Axios option, and warns once for each one it is given:
  - `auth: { username, password }` sent Basic credentials. Send them as an `Authorization` header in the request's `headers`, or with `addHeaders()`. `auth` now takes `false` alone, to send a request without the signed-in user. In the browser, the client then sends `X-Druxt-Auth: none` to the page's own origin, and Druxt's proxy leaves Drupal's session cookie off as well.
  - `data` is `body`.
  - `timeout`, `responseType`, `baseURL` and the rest have no option. Give the client a `fetch` option of your own for anything else Fetch does, such as a `signal` that times out.
- A response's `headers` is a Fetch `Headers`, where Axios gave a plain object. `response.headers['content-type']` is `undefined`, and `response.headers.get('content-type')` is the value.
- `buildQueryUrl()` joins an `include` or a `sort` given as a list into one value, as in `include=uid,field_tags`. 1.x repeated the key for each item, and Drupal read the last one alone. Any other list still repeats its key. It percent-encodes every key, the brackets of a nested one too, as in `filter%5Bstatus%5D=1`, which Drupal reads as `filter[status]=1`.
- `cacheLifetime()` answers for a document the server cache did not keep too, with the time its own `Cache-Control` gives. On 1.x such a document had `0`, so every document had `0` in a browser and with the cache off. A document the cache keeps has the time the cache keeps it for, as before.
- `processCache()`, which 0.26.0 deprecated, is gone. Read with `get()`, which the server cache keeps the response of. A module gives its own reads a `cacheArea`, and they are kept without `cache.content`.
- `error()` reads the URL of a failed request from `error.response.url`. It still reads Axios's `error.response.config.url`, for an error from an Axios instance of the site's own.
