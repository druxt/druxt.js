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

| Method                                                     | What it does                                                    | Returns                                  |
| ---------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------- |
| `getResource(type, id, query?, prefix?, options?)`         | Reads one resource.                                             | The JSON:API document                    |
| `getCollection(type, query?, prefix?, options?)`           | Reads one page of a collection.                                 | The JSON:API document                    |
| `getCollectionAll(type, query?, prefix?, options?)`        | Reads every page of a collection.                               | An array of documents, one for each page |
| `getRelated(type, id, related, query?, prefix?, options?)` | Reads the resources of one relationship.                        | The JSON:API document                    |
| `getIndex(type?, prefix?)`                                 | Reads the JSON:API index, or one resource type's entry.         | The index, the entry, or `undefined`     |
| `createResource(resource, prefix?)`                        | Creates a resource. A resource with an `id` is updated.         | The HTTP response                        |
| `updateResource(resource, prefix?)`                        | Updates a resource.                                             | The HTTP response                        |
| `get(url, options?)`                                       | Sends a GET request. It uses the server cache when that is on.  | The HTTP response                        |
| `request(url, options?)`                                   | Sends any request, as the signed-in user when there is one.     | The HTTP response                        |
| `buildQueryUrl(url, query?)`                               | Adds a query to a URL.                                          | The URL                                  |
| `url(path)`                                                | Joins a path to the Drupal base URL, or to the proxy's.         | The absolute URL, or a path on a server  |
| `urlPrefix(prefix?)`                                       | Gets the URL prefix for a langcode, from the `prefixes` option. | The prefix                               |
| `addHeaders(headers)`                                      | Adds headers to every request.                                  | Nothing                                  |
| `onRequest(listener)`                                      | Listens to the start and end of each request.                   | A function that stops listening          |
| `clearCache()`                                             | Empties the index and the server cache.                         | Nothing                                  |
| `cacheLifetime(document)`                                  | Tells how long a fetched document may still be cached.          | Seconds, or `0`                          |
| `checkPermissions(response)`                               | Throws when Drupal omitted resources and named a permission.    | Nothing                                  |
| `error(error, context?)`                                   | Throws a formatted error for a failed request.                  | Never returns                            |

The arguments mean the same in every method:

- `type` is a JSON:API resource type, such as `node--recipe`.
- `query` is a query string, a plain object, or an object with `getQueryString()`, such as [drupal-jsonapi-params](https://www.npmjs.com/package/drupal-jsonapi-params).
- `prefix` is the URL prefix of a language, such as `es`. With the `prefixes` option, it can be a langcode.
- `options` on a read method is `{ bypassCache: true }`. The read then goes to Drupal even when the answer is in the server cache. `cacheArea` names a cache area of the caller's own, such as `menu`, whose responses are kept without `cache.content`.

The HTTP response is `{ data, status, statusText, headers, url }`. Its `data` is the JSON:API document, or the body's text when the body is not JSON.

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
| `proxy`                 | `{ api?: boolean, files?: boolean \| string, base?: string }` | None                                               | With `api`, a path is joined to the page's origin, not to `baseUrl`. `base` is the path the site serves the proxy under, when it is not `/`. |
| `onRequest`             | `(event) => void`                                             | None                                               | Called as each request starts and ends.                                                                                                      |
| `warnOmitted`           | `boolean`                                                     | `false`                                            | Warns when Drupal omits resources. See [Errors](#errors).                                                                                    |
| `logger`                | `{ info, warn }`                                              | `console`                                          | Where debug and warning messages go. It takes consola.                                                                                       |
| `debug`                 | `boolean`                                                     | `false`                                            | Logs each request's URL.                                                                                                                     |
| `jsonapiResourceConfig` | `string`                                                      | `jsonapi_resource_config--jsonapi_resource_config` | The resource type of JSON:API Extras' resource config.                                                                                       |

Notes on the options:

- The client's `Authorization`, `Proxy-Authorization` and `Cookie` headers are sent only to Drupal's origin, as the access token is. A header passed to one request, in its own options, is sent as given.
- With `proxy.api`, `url()` joins a path to the page's origin. A server has no page, so there it returns the path alone, under `proxy.base`.
- An `onRequest` listener gets each request's method and URL when it starts, and its status and duration when it ends. When the response never came, or its body could not be read, the request ends as `failed`. It never gets headers or a body. The URL has no user name or password, and the values of the `token`, `access_token`, `refresh_token`, `code`, `code_verifier`, `password` and `client_secret` query keys are emptied.
- The Axios instance of 1.x is gone. An `axios` option is ignored, so set headers in `headers`.

## JSON:API index

The client reads Drupal's JSON:API index to find the URL of each resource type.

- The index is fetched once for each prefix. Concurrent calls share one fetch.
- Each link is used as a path under `baseUrl`, whatever host Drupal reports. When Drupal reports an internal host from behind a proxy, the client doesn't send a request to it. A link outside `baseUrl`'s own path goes under `baseUrl` with the path it has.
- A type the index does not list is read from its conventional URL, such as `/jsonapi/node/recipe`.
- When JSON:API Extras' resource config can be read, each entry also has its `resourceType`, `entityType`, `bundle` and `resourceFields`. When it cannot be read, the client logs a warning and uses the index as it is.

`getIndex()` returns the whole index. `getIndex('node--recipe')` returns that type's entry, or `undefined` when the index has none.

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
- A response is kept once for each value of the request headers it varies by. Those are the headers Drupal's `Vary` names, `X-Consumer-ID`, the headers in `cache.vary`, and every header the client itself is set to send. A URL keeps 32 such answers at most. `Cookie` is left out unless `cache.vary` names it, since a request this far has no session.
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
- A 401 from Drupal's origin is refreshed, and the request is sent again once. A 401 from another host is returned as it is.
- When Drupal refuses the refresh token, the session ends and a read is repeated as the anonymous visitor. A write is never repeated, and one that was waiting on the refresh is not sent.
- With no refresh token, a 401 to a read ends the session and the read is repeated as the anonymous visitor. A 401 to a write does neither.
- A refresh that fails any other way, such as a timeout, keeps the session. When it failed before the request, the request is sent with the token it has. When it failed after a 401, that 401 is returned.
- A stream body is never sent twice. A 401 to it still refreshes the session, and the caller sends a new stream.

A sign-in ends the session held as it starts, so the client is signed out after a sign-in that fails. A later sign-in, or a sign-out, replaces a sign-in or a refresh that is still running. The replaced one doesn't store anything, and rejects with an error that `isSuperseded(error)` tells from a failure. A request that waits on a refresh while another session signs in rejects the same way, and is not sent.

With `auth.session`, the site's server stores the tokens in httpOnly cookies and the client has only a marker. Set `auth.logoutUrl` to the site's route that clears those cookies. `logout()` calls it first, and when it fails, `logout()` rejects and the session is kept. Without a `logoutUrl`, `logout()` forgets the marker alone, and the server's cookies stay. A sign-in forgets only the marker as it starts too, and the cookies hold the last session until the `tokenUrl` route answers.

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
