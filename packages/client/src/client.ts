import { DruxtAuth, refreshRefused } from './auth'
import { JsonApiIndexCache } from './jsonApiIndex'
import type { FetchedIndex } from './jsonApiIndex'
import { headersHaveCredentials, lifetimeLeft, rememberLifetime } from './cacheHeaders'
import { cachedRequest, clearHttpCache, derive, lifetimeOf } from './httpCache'
import type { HttpCacheEntry, HttpCacheHeaders, HttpCacheOptions, HttpCacheResponse } from './httpCache'
import { DruxtPermissionsError, isSuperseded } from './errors'
import type { ErrorLike, RequestError } from './errors'
import { indexPath, resourceTypeOf, setHeader } from './utils/href'
import { ownValue } from './keys'
import { prefixOf, prefixPath } from './languages'
import { normalEndpoint, trimEndSlashes, trimStartSlashes } from './paths'
import { shownError, shownMessage } from './shownUrl'
import { listenerUrl, prefixed } from './utils/listener'
import { omittedResources, warnedOmitted } from './omitted'
import type { DruxtOmitted } from './omitted'
import { stringify, withQuery } from './utils/query'
import { supersededError } from './utils/superseded'
import { CACHE_SAFE_OPTIONS, DEFAULT_MAX_SIZE, parse, readOptions } from './utils/contentCache'
import type {
  DruxtAuthOptions,
  DruxtClientOptions,
  DruxtClientQuery,
  DruxtError,
  DruxtFetch,
  DruxtLogger,
  DruxtRequestEvent,
  DruxtRequestListener,
  DruxtRequestOptions,
  DruxtResponse,
  JsonApiCollection,
  JsonApiDocument,
  JsonApiIndex,
  JsonApiIndexEntry,
  JsonApiResource,
  DruxtReadOptions,
} from './types'

/** How a request uses the server cache: the cache options, and whether it reads past a kept answer. */
interface CacheUse { options: HttpCacheOptions, bypass: boolean }

// Carries a GET's cache use from `get()` to `send()`. A symbol, so no caller's option can name it.
const CACHE = Symbol('druxt.cache')
type CachedOptions = DruxtRequestOptions & { [CACHE]?: CacheUse }

// The server cache's entry for each document it answered with or kept.
const cacheEntries = new WeakMap<object, HttpCacheEntry>()

/** Gets Fetch headers as the plain object the server cache reads, names in lower case. */
const plainHeaders = (headers: Record<string, string> | Headers): HttpCacheHeaders => {
  const entries = headers instanceof Headers ? [...headers.entries()] : Object.entries(headers)
  return Object.fromEntries(entries.map(([name, value]) => [name.toLowerCase(), value]))
}

/** The read methods. Only a read is repeated as the anonymous visitor after the session ends. */
const READS = new Set(['GET', 'HEAD'])

/** Whether a request takes a status as an answer: a 2xx, or what its `validateStatus` accepts. */
const accepts = (status: number, options: DruxtRequestOptions): boolean => (options.validateStatus ? options.validateStatus(status) : status >= 200 && status < 300)

// The options a request reads. 1.x handed a request's options to Axios, which read many more, such as `timeout`.
const REQUEST_OPTIONS = ['method', 'headers', 'body', 'params', 'validateStatus', 'redirect', 'auth', 'bypassCache', 'cacheArea']

// The request options a warning has said are ignored. Each is warned about once for the process, as each server
// render builds a client of its own.
const warnedOptions = new Set<string>()

/** The origin a relative URL is resolved against where there is no page. No URL has it. */
const NO_ORIGIN = 'http://druxt.invalid'

/**
 * Whether two URLs share an origin.
 *
 * A relative URL is on the page's origin, so in a browser it is resolved against that. Where there is no page, such
 * as on a server, it is resolved against an origin no URL has: two relative URLs still match, and a relative URL
 * matches no absolute one.
 */
const sameOrigin = (a: string, b: string): boolean => {
  try {
    // An opaque origin reads as the string `null`, which no URL resolves against.
    const page = globalThis.location?.origin
    const base = /^https?:\/\//.test(page || '') ? page : NO_ORIGIN
    return new URL(a, base).origin === new URL(b, base).origin
  } catch {
    return false
  }
}

/** The client headers that carry credentials. They are sent only to the origin Drupal's requests go to. */
const CREDENTIAL_HEADERS = new Set(['authorization', 'proxy-authorization', 'cookie'])

/** The headers that describe a request's body. Fetch takes them off with the body, on a redirect it follows as a GET. */
const BODY_HEADERS = new Set(['content-encoding', 'content-language', 'content-length', 'content-location', 'content-type'])

/** The URL that a followed redirect ended at, for each response that came from one. */
const redirectedTo = new WeakMap<object, string>()

/**
 * Whether a request body is a stream: a `ReadableStream` or an async iterable.
 *
 * A `ReadableStream` is identified by its methods, not by `instanceof`, so a stream from another realm counts. No
 * JSON document has those methods.
 *
 * Fetch sends a stream with `duplex` and consumes it as it sends it. So a stream is sent once only, and never as JSON.
 */
const streamed = (body: unknown): boolean => !!body && (typeof body === 'object' || typeof body === 'function') && (
  (typeof (body as ReadableStream).getReader === 'function' && typeof (body as ReadableStream).locked === 'boolean')
  || typeof (body as { [Symbol.asyncIterator]?: unknown })[Symbol.asyncIterator] === 'function')

/**
 * The Druxt JSON:API client.
 *
 * It reads, creates and updates resources through Drupal's JSON:API.
 *
 * @see {@link https://druxtjs.org/api/packages/druxt/client|DruxtClient API reference}
 *
 * @example @lang js
 * import { DruxtClient } from '@druxt/client'
 *
 * const druxt = new DruxtClient('https://api.umami.demo.druxtjs.org')
 * const recipes = await druxt.getCollection('node--recipe', { 'page[limit]': 3 })
 */
export class DruxtClient {
  /** Where debug and warning messages go, `console` by default. */
  log: DruxtLogger

  /** The fetch function requests are sent with. */
  fetch: DruxtFetch

  /** Headers sent with every request. Its credential headers go only to Drupal's origin. */
  headers: Record<string, string>

  /** The names of the headers `forwardHeaders()` set, in lower case. */
  private forwarded: Set<string>

  /** The request listeners, from the `onRequest` option and `onRequest()`. */
  private requestListeners: Set<DruxtRequestListener>

  /** The id of the last request sent. */
  private requestCount: number

  /** True once a request has gone out with credentials. The server cache is then withheld from this client. */
  credentialed: boolean

  /** The options, with the defaults applied. `baseUrl` has no trailing slash, and `endpoint` has one spelling. */
  options: DruxtClientOptions & { baseUrl: string, endpoint: string, jsonapiResourceConfig: string }

  /** OAuth against Drupal's Simple OAuth. Set when the `auth` option has a `clientId`. */
  auth: DruxtAuth | undefined

  /** The key of this site's index in the server cache. */
  indexKey: string

  /** The JSON:API index for each prefix. Each is fetched once and shared between callers. */
  indexCache: JsonApiIndexCache

  /** A counter that `clearCache()` moves on. A cache keyed by this client compares it to know when to empty. */
  cacheGeneration: number

  /**
   * Creates a client for one Drupal site's JSON:API.
   *
   * Auth is turned on when the `auth` option has a `clientId`.
   *
   * @param baseUrl - The Drupal base URL.
   * @param options - The DruxtClient options.
   * @throws When `baseUrl` is empty.
   *
   * @example @lang js
   * import { DruxtClient } from '@druxt/client'
   * const druxt = new DruxtClient('https://api.umami.demo.druxtjs.org', {})
   */
  constructor(baseUrl: string, options: DruxtClientOptions = {}) {
    this.log = options.logger || prefixed(console)

    if (!baseUrl) {
      throw new Error('The \'baseUrl\' parameter is required.')
    }

    // Called through a wrapper: a browser's fetch throws when it is called as a method of another object.
    this.fetch = options.fetch || ((input, init) => globalThis.fetch(input, init))
    this.headers = {}
    this.forwarded = new Set()
    this.requestListeners = new Set(options.onRequest ? [options.onRequest] : [])
    this.requestCount = 0
    this.addHeaders({ ...options.headers })
    this.credentialed = false

    this.options = {
      endpoint: '/jsonapi',
      jsonapiResourceConfig: 'jsonapi_resource_config--jsonapi_resource_config',
      ...options,
      // A `baseUrl` option wins over the argument, as in 1.x. Its trailing slashes are removed, so the base URL strips
      // cleanly from the index's links.
      baseUrl: trimEndSlashes(options.baseUrl || baseUrl),
    }

    // One spelling, so a prefix joins the endpoint as `/es/api` however it was given.
    this.options.endpoint = normalEndpoint(this.options.endpoint)

    // Only a `clientId` turns auth on. 1.x code passes other `auth` shapes, such as the schema generator's
    // `{ type: false }`.
    const auth = this.options.auth as Partial<DruxtAuthOptions> | undefined
    this.auth = auth && auth.clientId ? new DruxtAuth(this, auth as DruxtAuthOptions) : undefined

    // This site's key: its base URL, endpoint and resource config. An index built from cached responses is kept under it.
    this.indexKey = JSON.stringify([this.options.baseUrl, this.options.endpoint, this.options.jsonapiResourceConfig])
    this.indexCache = new JsonApiIndexCache({ key: this.indexKey, fetchIndex: (prefix) => this.fetchIndex(prefix) })

    this.cacheGeneration = 0
  }

  /** The JSON:API index for each prefix, as fetched so far. */
  get index(): Record<string, JsonApiIndex> {
    return this.indexCache.indexes
  }

  /** The index fetches in flight. Concurrent callers share them. */
  get indexRequests(): Record<string, Promise<FetchedIndex> | undefined> {
    return this.indexCache.requests
  }

  /**
   * Clears the caches this client holds, and the server cache.
   *
   * It does four things:
   *
   * - Empties the JSON:API index.
   * - Empties the server cache.
   * - Moves `cacheGeneration` on, so results cached per client, such as menus, are fetched again.
   * - Lets `warnOmitted` warn again about each resource type on this client's site.
   *
   * @example @lang js
   * this.$druxt.clearCache()
   */
  clearCache(): void {
    this.indexCache.clear()
    clearHttpCache()
    this.cacheGeneration += 1
    warnedOmitted.delete(this.options.baseUrl)
  }

  /**
   * Gets the settings a request uses the server cache with, or undefined when it must not use it.
   *
   * The server cache keeps responses to requests without credentials between server requests. Each is kept for as
   * long as its `Cache-Control` allows. It is off unless the `cache` option is set. With it, the JSON:API index is
   * kept, and a caller's own area such as `menu`. Every other GET is kept only with `cache.content`.
   *
   * @param area - The caller's cache area, or none for the content area.
   * @returns The cache options, with the area.
   */
  private cacheOptions(area?: string): HttpCacheOptions | undefined {
    const settings = this.options.cache || undefined
    if (!settings || (!area && !settings.content)) return undefined
    const { ttl, sessionCookie, vary = [], maxSize = DEFAULT_MAX_SIZE } = settings
    // Each header the client itself sends parts its answers, `X-Consumer-ID` included. Such a header may pick a
    // variant that Drupal names in no `Vary`, as `Accept-Language` does. Clients whose headers differ never share an
    // answer.
    return { area: area || 'content', maxSize, ttl, sessionCookie, vary: [...new Set([...vary.map((name) => name.toLowerCase()), ...this.partingHeaders()])], fold: [...this.forwarded] }
  }

  /**
   * Gets the names of the client's own headers that part its answers in the server cache, in lower case.
   *
   * `Cookie` is not one of them, as on 1.x. A request the cache answers has no session, and its other cookies do not
   * change Drupal's answer. A site whose cookies do names `Cookie` in `cache.vary`.
   *
   * @returns The header names.
   */
  private partingHeaders(): string[] {
    return Object.keys(this.headers).map((name) => name.toLowerCase()).filter((name) => name !== 'cookie')
  }

  /**
   * Gets the server cache's entry for a document this client read, when the cache answered with it or kept it.
   *
   * A value built from documents, such as the index, is built once for the same entries through `derive()`.
   *
   * @param document - A document returned by this client.
   * @returns The entry, or undefined for a document that is not in the cache.
   */
  cacheEntry(document: unknown): HttpCacheEntry | undefined {
    return document && typeof document === 'object' ? cacheEntries.get(document) : undefined
  }

  /**
   * Gets how long a document this client fetched may still be cached.
   *
   * A document in the server cache has the time the cache keeps it for. That is never more than `cache.ttl`. Any other
   * document has the time its response's `Cache-Control` gives.
   *
   * @param document - A JSON:API document returned by this client.
   * @returns The seconds left. 0 when it may not be cached, or is unknown.
   */
  cacheLifetime(document: unknown): number {
    const entry = this.cacheEntry(document)
    return entry ? lifetimeOf({ entry }) : lifetimeLeft(document)
  }

  /**
   * Adds headers to every request.
   *
   * `Authorization`, `Proxy-Authorization` and `Cookie` are sent only to the origin Drupal's requests go to, as the
   * access token is. A request to another host goes without them.
   *
   * @param headers - The HTTP headers.
   *
   * @example @lang js
   * this.$druxt.addHeaders({ Authorization: `Basic ${token}` })
   */
  addHeaders(headers?: Record<string, string>): void {
    if (typeof headers === 'undefined') return
    for (const [name, value] of Object.entries(headers)) setHeader(this.headers, name, value)
  }

  /**
   * Sends headers of a visitor's request on with every request, as a server render does for the visitor it renders
   * for. `Accept-Language` is one.
   *
   * - Each is sent as given, and only to the origin Drupal's requests go to. A request that carries one follows its
   *   redirects itself, and leaves the forwarded and credential headers off a redirect to another origin.
   * - The server cache tells answers apart by each one. It compares a value as it was given, trimmed. A header whose
   *   value HTTP reads without case, such as `Accept-Language`, is compared in lower case, with each run of white
   *   space as one space. So a client is never answered with a response read for other values, and clients with the
   *   same values share one read.
   * - A forwarded `Cookie` tells answers apart too, though `cache.vary` doesn't name it.
   *
   * @param headers - The HTTP headers.
   *
   * @example @lang js
   * client.forwardHeaders({ 'Accept-Language': request.headers['accept-language'] })
   */
  forwardHeaders(headers: Record<string, string>): void {
    for (const [name, value] of Object.entries(headers)) {
      setHeader(this.headers, name, value)
      this.forwarded.add(name.toLowerCase())
    }
  }

  /**
   * Gets the absolute URL for a path.
   *
   * The path is joined to the Drupal base URL. When the API is proxied, with the `proxy.api` option, it is joined to
   * this page's origin instead. On a server there is no page origin, so a proxied path stays a path.
   *
   * @param url - A path, with or without its leading slash, or an absolute URL, which is returned as it is.
   * @returns The URL.
   *
   * @example @lang js
   * // 'https://api.umami.demo.druxtjs.org/en/jsonapi/node/article'
   * const url = this.$druxt.url('en/jsonapi/node/article')
   */
  url(url: string): string {
    if (/^https?:\/\//.test(url)) return url
    // The site serves the proxy at its origin, or under a path of it when `proxy.base` names one.
    const base = this.options.proxy?.api ? `${globalThis.location?.origin || ''}${trimEndSlashes(this.options.proxy.base || '')}` : this.options.baseUrl || ''
    return `${base.replace(/\/$/, '')}/${url.replace(/^\//, '')}`
  }

  /**
   * Sends a request, as the signed-in user when there is one.
   *
   * Without a signed-in user, or with `auth: false` in the options, the request is sent once.
   *
   * With a signed-in user:
   *
   * - An expired token is refreshed before the request is sent.
   * - A 401 is answered with one refresh and one retry. This recovers from a token that Drupal revoked before it
   *   expired.
   * - The token goes only to Drupal's origin, or to this origin when the API is proxied. A request to another host is
   *   sent without it, and its 401 is returned as it is.
   *
   * When Drupal refuses the refresh token, with a 400 or a 401, the session ends:
   *
   * - A read, a `GET` or a `HEAD`, is repeated as the anonymous visitor.
   * - A write is not repeated, because it was meant to be made as the user.
   * - A write whose refresh was refused before it was sent is not sent at all. It rejects with the token request's
   *   error.
   *
   * A refresh that fails any other way, such as a timeout, keeps the session:
   *
   * - When it fails before the request, the request is sent with the token it has. A 401 to it is refreshed again.
   * - When it fails after a 401, that 401 is returned, and the request is not sent again.
   *
   * A session with no refresh token cannot refresh. A 401 to its read ends the session, and the read is repeated as
   * the anonymous visitor. A 401 to its write is not retried, and the session is kept.
   *
   * A stream body is sent once. A 401 to it still refreshes the session, but the request is not sent again. The same
   * goes for a write whose 401 came after a redirect, as Drupal may have made the write before it redirected. A 401
   * from another host that a redirect led to is returned as it is.
   *
   * A `params` option is written into the URL as a query, as `buildQueryUrl()` writes one. An option the client does
   * not read, such as Axios's `timeout`, is ignored, with one warning for each.
   *
   * A request belongs to the session it was made for:
   *
   * - When another session signs in while the request waits on a refresh, the request is not sent. It rejects with an
   *   error that `isSuperseded()` identifies. A write rejects the same way when another client on the same storage,
   *   such as another tab, stored a session meanwhile, and a read is sent with what the storage holds.
   * - When the session ended while the request waited, the request is sent without a token. A sign-out ends it, and
   *   so does a sign-in that has not stored its tokens yet.
   * - A 401 that arrives after another session signed in is not refreshed or retried. One whose refresh resolves after that is
   *   returned too, with no retry.
   * - A 401 that arrives after another client on the same storage wrote it is not refreshed. A read is sent again
   *   once, with what the storage holds, and a write keeps its 401. That covers a refresh made in another tab too.
   *
   * @param url - A path or an absolute URL.
   * @param options - The request options.
   * @returns The response, with its body parsed.
   * @throws When the status fails `validateStatus`, which accepts only a 2xx by default. The error's `response` is
   * the response.
   *
   * @example @lang js
   * const { data, status } = await this.$druxt.request('/jsonapi/node/page', {
   *   method: 'POST',
   *   body: { data: { type: 'node--page', attributes: { title: 'About' } } },
   * })
   */
  async request<T = unknown>(url: string, options: DruxtRequestOptions = {}): Promise<DruxtResponse<T>> {
    this.warnIgnored(options)

    // `params` is written into the URL, as 1.x's Axios wrote it. The server cache then keeps an answer for each.
    if (options.params !== undefined) {
      const { params, ...rest } = options
      url = this.buildQueryUrl(url, params instanceof URLSearchParams ? params.toString() : params)
      options = rest
    }

    const auth = options.auth === false ? undefined : this.auth

    // In session mode the site's proxy adds the session's credentials to every request. This header tells it not to,
    // so a request without auth is anonymous. So is every request of a client with no marker: signed out, its cookies
    // may still hold a session that a site's own token route did not clear.
    // With the tokens in the browser, a request to the page's own origin still carries the browser's cookies, and
    // Drupal's session cookie can be one of them. So a request without auth tells the proxy too. So does every request
    // of a signed-out client with a `logoutUrl`: the site's server opened a Drupal session beside the tokens, and its
    // cookie can stay after they are gone. It does when Drupal refuses a refresh that the browser sent to Drupal itself.
    // A request for another origin is not given the header. Fetch keeps it on a redirect to one, where it says nothing
    // about the visitor. Taking it off would take it off a redirect within the origin too, as a browser hides where a
    // redirect goes.
    const page = globalThis.location?.origin
    const tells = this.auth?.session || (!!page && sameOrigin(this.url(url), page))
    const anonymous = (given: DruxtRequestOptions): DruxtRequestOptions => (
      tells ? { ...given, headers: { ...given.headers, 'X-Druxt-Auth': 'none' } } : given
    )
    // The options as the request is sent. A sign-out can overtake a request that waits on a refresh, and another client on
    // the same storage can sign in before a read is sent again, so this is asked for each send.
    const current = (): DruxtRequestOptions => {
      const signedOut = !!this.auth && !this.auth.loggedIn && (this.auth.session || !!this.auth.options.logoutUrl)
      return options.auth === false || signedOut ? anonymous(options) : options
    }

    // A read repeated as the anonymous visitor has no `Authorization` header at all, whatever set one: the client's
    // own headers, or this request's. A header a site set can sign a request in by itself, as Drupal's basic_auth
    // module reads one, and the repeat would then not be anonymous. druxt-auth 0.x took the header off the same way.
    const repeat = () => {
      const given = Object.fromEntries(Object.entries(options.headers || {}).filter(([name]) => name.toLowerCase() !== 'authorization'))
      return this.send<T>(url, anonymous({ ...options, headers: { ...given, Authorization: undefined } }))
    }
    // The same, for a read Drupal answered with a 401. When the repeat fails too, the 401 is the caller's answer, as in
    // druxt-auth 0.x: it says the session was refused, and a repeat's 403 or 404 does not.
    const repeatAfter = async (unauthorized: DruxtResponse<T>): Promise<DruxtResponse<T>> => {
      const repeated = await repeat().catch(() => undefined)
      return repeated && accepts(repeated.status, options) ? repeated : unauthorized
    }

    // The token goes only to the origin Drupal's requests go to. Another host gets no token. Its 401 says nothing
    // about Drupal's session, so it causes no refresh, retry or anonymous repeat.
    const own = sameOrigin(this.url(url), this.url('/'))
    const token = () => (own ? auth?.accessToken : undefined)

    // The session this request is made for. A sign-in or a sign-out changes the epoch. A refresh does not. Another
    // client on the same storage moves no epoch, so what the storage holds is kept too.
    const epoch = auth?.epoch
    const start = auth?.held()

    // An expired token is refreshed first. Only a refusal is kept, as it ends the session. Any other failure keeps
    // the session, and the request is sent with the token it has, so its 401 decides.
    let refused: unknown
    if (own && auth?.expired && auth.canRefresh) {
      await auth.refresh().catch((error: unknown) => {
        if (refreshRefused(error)) refused = error
      })
    }

    // Another session signed in while the request waited, so it is not sent as that session. A session that only
    // ended leaves a signed-out client, and its requests go without a token. A sign-out, a refused refresh and a
    // sign-in still running all end a session that way.
    if (auth && auth.epoch !== epoch && auth.loggedIn) throw supersededError()

    const read = READS.has((options.method || 'GET').toUpperCase())

    // Another client wrote the storage while the request waited, so the session may be another account's. A write is
    // not sent as it. A read is sent with what the storage holds.
    if (auth && start !== undefined && !read && auth.loggedIn && !auth.heldSince(start)) throw supersededError()

    // The refresh token was refused. A read goes on as the anonymous visitor. A write is not sent.
    if (refused) {
      if (!read) throw refused
      return this.checked(await repeat(), options)
    }

    // What the storage holds as the request is sent, and whether the request carries a session. A session is a
    // token, or in session mode, the credentials the proxy adds.
    const sent = auth?.held()
    const carried = own && !!auth && (auth.session ? auth.loggedIn : !!auth.accessToken)

    let response = await this.send<T>(url, current(), token())

    // A redirect may have led to another host, whose 401 says nothing about Drupal's session either.
    const end = redirectedTo.get(response)
    const unauthorized = response.status === 401 && own && (end === undefined || sameOrigin(end, this.url('/')))

    // The first send consumes a stream, so a stream is never sent again. The caller retries with a new one. A write
    // that was redirected is not sent again either, as Drupal may have made it before it answered with the redirect.
    const once = streamed(options.body) || (!read && end !== undefined)

    if (unauthorized && auth?.canRefresh && auth.epoch === epoch && sent !== undefined && !auth.heldSince(sent)) {
      // Another client wrote the storage after the request was sent, by a sign-in, a sign-out or a refresh of its
      // own. Nothing is refreshed, as the refresh token may be another account's. A read is sent again once, with
      // what the storage holds. A write keeps its 401.
      if (read && !once) response = auth.loggedIn ? await this.send<T>(url, current(), token()) : await repeatAfter(response)
    } else if (unauthorized && auth?.canRefresh) {
      // When another session signed in after the request was sent, the 401 is returned with no refresh or retry.
      if (auth.epoch === epoch) {
        try {
          // The refresh runs for a stream and a redirected write too. Neither is sent again, but the caller's own retry
          // then goes out as the refreshed session.
          await auth.refresh()
          // Another caller that waited on the same refresh may have gone on first, and signed in or out. The request
          // is sent again only as the session it was made for, and otherwise keeps its 401. A read is also sent with
          // what another client on the same storage stored, as above.
          const same = auth.epoch === epoch && (read || sent === undefined || auth.heldSince(sent))
          if (same && !once) response = await this.send<T>(url, current(), token())
        } catch (error) {
          // The repeat carries no session, so it is made whichever session is held by now.
          if (refreshRefused(error) && read && !once) response = await repeatAfter(response)
        }
      }
    } else if (unauthorized && auth && carried && sent !== undefined && read) {
      // A read got a 401, and there is nothing to refresh with. Either the session has no refresh token, or another
      // read's refused refresh ended it first. The session the read was sent with ends, unless another was stored
      // since. The read is repeated as the anonymous visitor only when the client is signed out by then. A session
      // stored since can hold the same token, as a site's own token route may hand over. The epoch tells it apart.
      if (auth.epoch === epoch) auth.drop(sent)
      if (!auth.loggedIn && !once) response = await repeatAfter(response)
    }

    return this.checked(response, options)
  }

  /**
   * Returns the response, or throws for a status that `validateStatus` refuses.
   *
   * Without a `validateStatus` option, any status but a 2xx is refused.
   *
   * @param response - The response.
   * @param options - The request options.
   * @returns The response.
   * @throws An error whose `response` is the response.
   */
  private checked<T>(response: DruxtResponse<T>, options: DruxtRequestOptions): DruxtResponse<T> {
    if (!accepts(response.status, options)) {
      const error = new Error(`Request failed with status code ${response.status}`) as RequestError
      error.response = response
      throw error
    }
    return response
  }

  /**
   * Warns about each request option the client does not read.
   *
   * 1.x handed a request's options to Axios. A site that still passes one of Axios's, such as `timeout`, is told that
   * the option is ignored, and what to use. An `auth` option is read only as `false`, so Axios's Basic credentials
   * are warned about too.
   *
   * @param options - The request options.
   */
  private warnIgnored(options: DruxtRequestOptions): void {
    for (const [name, value] of Object.entries(options)) {
      const read = REQUEST_OPTIONS.includes(name) && (name !== 'auth' || value === false)
      if (read || value === undefined || warnedOptions.has(name)) continue
      warnedOptions.add(name)
      if (name === 'auth') this.log.warn('The request option `auth` is ignored unless it is `false`, so the credentials in it were not sent. Send them as an `Authorization` header in the request\'s `headers`.')
      else if (name === 'data') this.log.warn('The request option `data` is ignored. Send the request\'s body as `body`.')
      else this.log.warn(`The request option \`${name}\` is ignored. 1.x passed it on to Axios, and the client reads ${REQUEST_OPTIONS.map((option) => `\`${option}\``).join(', ').replace(/, ([^,]+)$/, ' and $1')}. For anything else Fetch does, give the client a \`fetch\` option.`)
    }
  }

  /**
   * Listens to the requests this client sends.
   *
   * The listener is called when a request starts, with its method and URL. It is called again when the request ends,
   * with its status and duration. It never receives headers, a body or credentials. It suits logging and metrics.
   *
   * @param listener - Called with each start and end.
   * @returns The function that stops listening.
   *
   * @example @lang js
   * const stop = druxt.onRequest((event) => {
   *   if (event.type === 'end') console.log(event.method, event.url, event.status, `${Math.round(event.duration)} ms`)
   * })
   */
  onRequest(listener: DruxtRequestListener): () => void {
    this.requestListeners.add(listener)
    return () => { this.requestListeners.delete(listener) }
  }

  /**
   * Calls each request listener.
   *
   * A listener that throws or rejects is logged as a warning. It never fails the request.
   *
   * @param event - The request's start or end.
   */
  private notify(event: DruxtRequestEvent): void {
    const failed = (error: unknown) => this.log.warn('A request listener failed:', error)
    for (const listener of [...this.requestListeners]) {
      try {
        // A listener may be async, so its rejection is caught too.
        const result: unknown = listener(event)
        if (result && typeof (result as Promise<unknown>).then === 'function') {
          (result as Promise<unknown>).then(undefined, failed)
        }
      } catch (error) {
        failed(error)
      }
    }
  }

  /**
   * Sends a request and follows its redirects, as fetch does, with the client's credential headers and the headers it
   * forwards left off a redirect to another origin than Drupal's.
   *
   * A `303`, or a `301` or `302` to a `POST`, is followed as a `GET` with no body, as fetch follows it. A stream is
   * read by the first send, so any redirect of one but a `303` rejects, as fetch rejects it. The headers that describe
   * the body, such as `Content-Type`, go with it.
   *
   * Where fetch hides a redirect's target, as a browser does, a `GET` or a `HEAD` is sent again without those
   * headers, and fetch follows it itself. Any other method rejects, as the server may have made the write before it
   * answered with the redirect.
   *
   * @param href - The URL.
   * @param init - The request, as fetch takes it.
   * @returns The response at the end of the redirects.
   * @throws A `TypeError` after 20 redirects or for a stream that cannot be sent again, as fetch throws, and for a
   * write whose redirect fetch hides.
   */
  private async followRedirects(href: string, init: RequestInit & { duplex?: 'half' }): Promise<Response> {
    const kept = (headers: Record<string, string>) => Object.fromEntries(Object.entries(headers)
      .filter(([name]) => !this.forwarded.has(name.toLowerCase()) && !CREDENTIAL_HEADERS.has(name.toLowerCase())))
    let url = href
    let current = init
    for (let hop = 0; hop <= 20; hop++) {
      const res = await this.fetch(url, { ...current, redirect: 'manual' })
      // Fetch reads these methods in any case, and any other as it is written.
      const written = current.method || 'GET'
      const method = /^(?:delete|get|head|options|post|put)$/i.test(written) ? written.toUpperCase() : written
      if (res.type === 'opaqueredirect') {
        if (!READS.has(method)) throw new TypeError(`The ${method} to ${shownMessage(url, url)} was answered with a redirect that fetch does not show, so it was not sent again. The write may have been made. Send it to the URL it redirects to, or with the \`redirect: 'manual'\` option.`)
        return this.fetch(url, { ...current, headers: kept(current.headers as Record<string, string>), redirect: 'follow' })
      }
      const location = res.headers.get('location')
      if (![301, 302, 303, 307, 308].includes(res.status) || !location) {
        if (hop) redirectedTo.set(res, url)
        return res
      }
      if (current.duplex && res.status !== 303) throw new TypeError(`fetch failed: a ${res.status} redirect of a stream, which cannot be sent again`)
      // A path is followed as a path, which the site's own fetch resolves as it did the first.
      const target = new URL(location, new URL(url, NO_ORIGIN))
      const next = target.origin === NO_ORIGIN ? `${target.pathname}${target.search}${target.hash}` : target.href
      const get = res.status === 303 ? method !== 'HEAD' : (res.status === 301 || res.status === 302) && method === 'POST'
      let headers = { ...(current.headers as Record<string, string>) }
      if (get) headers = Object.fromEntries(Object.entries(headers).filter(([name]) => !BODY_HEADERS.has(name.toLowerCase())))
      if (!sameOrigin(next, this.url('/'))) headers = kept(headers)
      url = next
      const { body, duplex, ...rest } = current
      current = get ? { ...rest, method: 'GET', headers } : { ...current, headers }
    }
    throw new TypeError('fetch failed: redirect count exceeded')
  }

  /**
   * Sends one request, with no refresh and no retry.
   *
   * `request()` calls it. It builds the headers, sends a plain object or an array as JSON:API JSON, tells the request
   * listeners, and parses the response.
   *
   * @param url - A path or an absolute URL.
   * @param options - The request options.
   * @param token - An access token to send as a Bearer token.
   * @returns The response. Its `data` is the parsed JSON body, or the text when the body is not JSON.
   */
  async send<T>(url: string, options: DruxtRequestOptions, token?: string): Promise<DruxtResponse<T>> {
    const headers: Record<string, string> = { Accept: 'application/vnd.api+json, application/json;q=0.9, */*;q=0.8' }

    // The client's credential headers go only to Drupal's origin, as its token does. Fetch follows the same rule
    // when it drops an `Authorization` header on a redirect to another origin. A header forwarded from a visitor's
    // request goes only there too. Headers given for this one request are sent as given.
    const own = sameOrigin(this.url(url), this.url('/'))
    for (const [name, value] of Object.entries(this.headers)) {
      if (own || !(CREDENTIAL_HEADERS.has(name.toLowerCase()) || this.forwarded.has(name.toLowerCase()))) setHeader(headers, name, value)
    }
    // The client's own headers as this request is sent, which part its answer in the server cache. The read may have
    // waited on a refresh since its cache options were made, and the client may have gained a header meanwhile.
    const sentOwn = this.partingHeaders()
    if (token) setHeader(headers, 'Authorization', `Bearer ${token}`)

    let body = options.body as BodyInit | undefined
    const proto: unknown = body !== null && typeof body === 'object' ? Object.getPrototypeOf(body) : undefined

    // Only a plain object or an array is a JSON:API document. A Blob, a buffer, FormData, URLSearchParams or a
    // stream goes to fetch as given. So does a plain object that is an async iterable.
    const stream = streamed(body)
    if (!stream && (Array.isArray(body) || proto === Object.prototype || proto === null)) {
      setHeader(headers, 'Content-Type', 'application/vnd.api+json')
      body = JSON.stringify(body)
    }
    for (const [name, value] of Object.entries(options.headers || {})) setHeader(headers, name, value)

    // Once a request carries credentials, the client is known to send them. A module's own cache reads this.
    const credentials = headersHaveCredentials(headers, (this.options.cache || undefined)?.sessionCookie)
    if (credentials) this.credentialed = true

    const href = this.url(url)
    const method = options.method || 'GET'

    // Sends the request to Drupal. It sets `sent`, and resolves to the response as the server cache reads it.
    let sent: DruxtResponse<T> | undefined
    const dispatch = async (): Promise<HttpCacheResponse> => {
      if (this.options.debug) this.log.info(shownMessage(href, href))

      const event = { id: ++this.requestCount, method, url: listenerUrl(href) }
      const now = () => globalThis.performance?.now() ?? Date.now()
      const started = now()
      if (this.requestListeners.size) this.notify({ type: 'start', ...event })

      let res: Response
      try {
        const init: RequestInit & { duplex?: 'half' } = { method, headers, body, ...(options.redirect ? { redirect: options.redirect } : {}) }
        // Fetch refuses a stream body, or an async iterable one, without `duplex`.
        if (stream) init.duplex = 'half'
        // Fetch keeps a header such as a forwarded one on a redirect to another origin. A request that carries one
        // follows its redirects here, and leaves it off a redirect away from Drupal's origin.
        const forwarding = own && (options.redirect || 'follow') === 'follow' && Object.keys(headers).some((name) => this.forwarded.has(name.toLowerCase()))
        res = forwarding ? await this.followRedirects(href, init) : await this.fetch(href, init)
      } catch (error) {
        if (this.requestListeners.size) this.notify({ type: 'end', ...event, duration: now() - started, failed: true })
        throw shownError(error, href)
      }

      const duration = now() - started
      let text: string
      try {
        text = await res.text()
      } catch (error) {
        // The response came and its body did not, as when the connection drops after the headers. The request still
        // ends for its listeners: with the status it got, and as failed.
        if (this.requestListeners.size) this.notify({ type: 'end', ...event, status: res.status, duration: now() - started, failed: true })
        throw error
      }
      const data = parse(text) as T

      const omitted = omittedResources(data, this.options.endpoint)
      if (omitted && this.options.warnOmitted) this.warnOmitted(href, omitted)
      if (this.requestListeners.size) {
        this.notify({
          type: 'end',
          ...event,
          status: res.status,
          duration,
          ...(omitted ? { omitted: omitted.detail } : {}),
        })
      }

      sent = { data, status: res.status, statusText: res.statusText, headers: res.headers, url: href }
      const end = redirectedTo.get(res) ?? (res.redirected ? res.url : undefined)
      if (end !== undefined) redirectedTo.set(sent, end)
      // Only a JSON object or array is kept. Any other body is handed on with no text, which the cache keeps nothing of.
      const kept = data && typeof data === 'object' ? text : undefined
      return { status: res.status, statusText: res.statusText, headers: plainHeaders(res.headers), body: kept }
    }

    // The server cache, for a GET that `get()` marked. It reads the request as it is sent, so the headers it tells
    // answers apart by are the headers Drupal saw. A request with credentials goes to Drupal, and so does one from
    // a client whose session the site's server holds, as the site's proxy adds that session to it.
    const cache = (options as CachedOptions)[CACHE]
    const held = !!this.auth?.session && this.auth.loggedIn
    if (!cache || credentials || held || method !== 'GET' || body !== undefined) {
      await dispatch()
      return sent!
    }

    const answer = await cachedRequest({ ...cache.options, vary: [...new Set([...(cache.options.vary || []), ...sentOwn])], fold: [...this.forwarded] }, { method, url: href, headers: plainHeaders(headers) }, dispatch, { bypass: cache.bypass })
    if (sent) {
      if (answer.entry && sent.data && typeof sent.data === 'object') cacheEntries.set(sent.data, answer.entry)
      return sent
    }

    // The cache's answer. The document is parsed for this caller alone, so no caller can change what the next reads.
    const data = parse(answer.body || '') as T
    if (answer.entry && data && typeof data === 'object') cacheEntries.set(data, answer.entry)
    const kept = new Headers()
    for (const [name, value] of Object.entries(answer.headers)) {
      if (value !== undefined) kept.set(name, Array.isArray(value) ? value.join(', ') : value)
    }
    return { data, status: answer.status, statusText: answer.statusText || '', headers: kept, url: href }
  }

  /**
   * Warns that Drupal omitted resources from a response.
   *
   * Each resource type is warned about once per site, until a client of that site runs `clearCache()`. The types come
   * from the links of the omitted items. When the links name no type, the type is the one the request read.
   *
   * @param href - The request's URL.
   * @param omitted - What Drupal omitted.
   */
  private warnOmitted(href: string, { detail, resources }: DruxtOmitted): void {
    const asked = resourceTypeOf(href, this.options.endpoint)
    const types = resources.length ? [...new Set(resources.map((resource) => resource.type))] : [asked]

    let warned = warnedOmitted.get(this.options.baseUrl)
    if (!warned) warnedOmitted.set(this.options.baseUrl, (warned = new Set()))

    for (const type of types) {
      if (warned.has(type)) continue
      warned.add(type)
      const from = type === asked ? '' : ` in a read of ${asked}`
      this.log.warn(`DRUXT_E01001: Drupal omitted ${type} resources from a response${from}: "${detail}". What renders from it is incomplete. Read it as a user who may see them, such as with the build credentials on the server.`)
    }
  }

  /**
   * Adds a query to a URL.
   *
   * @param url - The URL to add the query to.
   * @param query - A JSON:API query: a string, an object with `getQueryString()` such as drupal-jsonapi-params, or a
   * plain object.
   * @returns The URL with its query string, or the URL alone when there is no query.
   *
   * @example @lang js
   * const query = new DrupalJsonApiParams()
   * query.addFilter('status', '1')
   * const queryUrl = this.$druxt.buildQueryUrl(resourceUrl, query)
   */
  buildQueryUrl(url: string, query?: DruxtClientQuery): string {
    if (!query) {
      return url
    }

    if (typeof query === 'string') {
      return withQuery(url, query.replace(/^\?/, ''))
    }

    if (typeof query.getQueryString === 'function') {
      return withQuery(url, (query.getQueryString as () => string)())
    }

    // Drupal reads one `include` and one `sort`, each a comma-separated list, so a list is joined into one value.
    const params: Record<string, unknown> = { ...query }
    for (const name of ['include', 'sort']) {
      if (Array.isArray(params[name])) params[name] = (params[name] as unknown[]).join(',')
    }
    return withQuery(url, stringify(params))
  }

  /**
   * Throws when Drupal omitted resources for lack of permissions.
   *
   * The error lists each permission Drupal named. It links Drupal's help on omitted resources when the response has
   * the link. Nothing is thrown when no resource was omitted, or when Drupal named no permission.
   *
   * @param res - The response to check.
   * @throws A `DruxtPermissionsError`.
   */
  checkPermissions(res: { data: JsonApiDocument<unknown> }): void {
    const omitted = res.data.meta?.omitted
    if (!omitted) return

    const permissions = new Set<string>()
    for (const [key, link] of Object.entries(omitted.links || {}) as [string, { meta?: { detail?: string } }][]) {
      if (key === 'help') continue
      const match = link?.meta?.detail?.match(/'(.*?)'/)
      if (match?.[1]) permissions.add(match[1])
    }
    if (!permissions.size) return

    throw new DruxtPermissionsError(omitted.detail, [...permissions], omitted.links?.help?.href)
  }

  /**
   * Creates a JSON:API resource.
   *
   * A resource that has an `id` is updated instead, through `updateResource()`.
   *
   * @param resource - The JSON:API resource.
   * @param prefix - The JSON:API endpoint prefix or langcode.
   * @returns The response.
   * @throws A `TypeError` when the resource has no type, and a formatted error when the request fails.
   *
   * @example @lang js
   * await this.$druxt.createResource(
   *   {
   *     type: 'node--page',
   *     attributes: {},
   *     relationships: {},
   *   },
   *   'en',
   * )
   */
  async createResource(
    resource: Partial<JsonApiResource> & { type: string },
    prefix = '',
  ): Promise<DruxtResponse<JsonApiDocument<JsonApiResource>>> {
    if (resource.id) {
      return this.updateResource(resource as JsonApiResource, prefix)
    }

    if (!resource.type) throw new TypeError('createResource() needs a type')

    const href = await this.resourceHref(resource.type, prefix)
    try {
      return await this.request<JsonApiDocument<JsonApiResource>>(href, { method: 'POST', body: { data: resource } })
    } catch (err) {
      this.error(err as ErrorLike, { url: href })
    }
  }

  /**
   * Throws a formatted error for a failed request.
   *
   * The message holds the status and its text, the URL without a user name or password, and the detail of Drupal's
   * first JSON:API error when there is one. The error carries the response as `response` and the context as `druxt`.
   *
   * Without a URL in the context, the URL is the response's own, or the one an Axios error keeps in
   * `response.config.url`, as 1.x read it.
   *
   * @param err - The error.
   * @param context - The error context: the requested URL.
   * @throws The formatted error, always. A superseded error is thrown as it is.
   *
   * @example @lang js
   * try {
   *   await this.$druxt.request(url)
   * } catch (err) {
   *   this.$druxt.error(err, { url })
   * }
   */
  error(err: ErrorLike, context: { url?: string } = {}): never {
    // A request that a newer session replaced was never sent, so there is nothing to format. It is thrown unchanged,
    // so `isSuperseded()` still identifies it.
    if (isSuperseded(err)) throw err

    let { url } = context
    // A response of the client's own has its URL. Axios keeps the request's URL in the response's `config`, which a
    // site's own Axios instance still rejects with.
    if (!url && err.response) {
      url = err.response.url || err.response.config?.url
    }

    const title = [
      err.response?.status,
      err.response?.statusText || err.message,
    ].filter((s) => s).join(': ')
    const meta = { url: url && this.url(url) }

    const message = [title]

    if (Object.values(meta).filter((o) => o).length) {
      message.push(
        Object.entries(meta).filter(([, v]) => v).map(([key, value]) => `${key.toUpperCase()}: ${value}`).join('\n'),
      )
    }

    const data = err.response?.data as { errors?: { detail?: string }[] } | undefined
    const detail = data?.errors?.[0]?.detail
    if (detail) {
      message.push(detail)
    }

    const text = message.join('\n\n')
    const error = new Error(meta.url ? shownMessage(text, meta.url) : text) as DruxtError
    error.response = err.response
    error.druxt = context
    throw error
  }

  /**
   * Sends a GET request and returns the HTTP response.
   *
   * The JSON:API document is the response's `data`. The resource methods, such as `getCollection()`, return the
   * document itself.
   *
   * It records the response's cache lifetime, which `cacheLifetime()` reads. With the `cache.content` option, it also
   * reads from the server cache and writes to it.
   *
   * A `params` option is written into the URL, as 1.x's Axios wrote it, and the server cache keeps an answer for each
   * such URL.
   *
   * @param url - The URL to GET.
   * @param options - The request options.
   * @returns The response, whose `data` is the JSON:API document.
   * @throws A formatted error, from `error()`, when the request fails.
   *
   * @example @lang js
   * // get() is the raw request: it returns the HTTP response.
   * const res = await druxt.get('/jsonapi/node/article')
   * res.data        // the JSON:API document
   * res.data.data   // the resources
   *
   * // The resource methods return the parsed document.
   * const col = await druxt.getCollection('node--article')
   * col.data        // the resources
   */
  async get<T = JsonApiDocument>(url: string, options?: DruxtRequestOptions): Promise<DruxtResponse<T>> {
    const { bypassCache, cacheArea, ...given } = options || {}
    // `params` is written into the URL here, as `request()` writes it, so an error names the URL Drupal was asked.
    const { params, ...request } = given
    if (params !== undefined) url = this.buildQueryUrl(url, params instanceof URLSearchParams ? params.toString() : params)

    // The server cache keeps a response to a request without credentials for as long as its `Cache-Control` allows.
    // The next server request for the same URL is answered from it.
    //
    // - It is told apart by the URL and by the request headers Drupal's `Vary` names. So a request whose own options
    //   could change the response, such as headers or a body, never reads the cache and is never kept.
    // - Only a 200 whose body is a JSON object or array is kept. So a caller whose `validateStatus` refuses a 200
    //   always goes to Drupal.
    const cache = this.cacheOptions(cacheArea)
    const cacheable = !!cache
      && Object.keys(request).every((option) => CACHE_SAFE_OPTIONS.has(option))
      && (typeof request.validateStatus !== 'function' || request.validateStatus(200))
    const sent: CachedOptions | undefined = cacheable
      ? { ...request, [CACHE]: { options: cache, bypass: !!bypassCache } }
      : Object.keys(request).length ? request : undefined

    try {
      const res = await this.request<T>(url, sent)
      rememberLifetime(res?.data, res?.headers)
      return res
    } catch (err) {
      this.error(err as ErrorLike, { url })
    }
  }

  /**
   * Gets a collection of resources.
   *
   * A type the index does not list is read from its conventional URL, such as `/jsonapi/node/recipe`.
   *
   * @param type - The JSON:API resource type.
   * @param query - A JSON:API query string or object.
   * @param prefix - The JSON:API endpoint prefix or langcode.
   * @param options - How the read goes to Drupal, such as `bypassCache`.
   * @returns The collection document.
   * @throws A `TypeError` when `type` is empty, and a formatted error when the request fails.
   *
   * @example @lang js
   * const collection = await this.$druxt.getCollection(
   *   'node--recipe',
   *   undefined,
   *   'en',
   * )
   */
  async getCollection(
    type: string,
    query?: DruxtClientQuery,
    prefix = '',
    options?: DruxtReadOptions,
  ): Promise<JsonApiCollection> {
    if (!type) throw new TypeError('getCollection() needs a type')

    const href = await this.resourceHref(type, prefix)
    const { data } = await this.get<JsonApiCollection>(this.buildQueryUrl(href, query), readOptions(options))
    return data
  }

  /**
   * Gets every page of a collection.
   *
   * It follows each page's `next` link until there is none.
   *
   * @param type - The JSON:API resource type.
   * @param query - A JSON:API query string or object.
   * @param prefix - The JSON:API endpoint prefix or langcode.
   * @param options - How the read goes to Drupal, such as `bypassCache`.
   * @returns One collection document per page, in order.
   * @throws A `TypeError` when `type` is empty, and a formatted error when a request fails.
   *
   * @example @lang js
   * const collections = await this.$druxt.getCollectionAll(
   *   'node--recipe',
   *   'fields[node--recipe]=title',
   *   'en',
   * )
   */
  async getCollectionAll(
    type: string,
    query?: DruxtClientQuery,
    prefix = '',
    options?: DruxtReadOptions,
  ): Promise<JsonApiCollection[]> {
    if (!type) throw new TypeError('getCollectionAll() needs a type')

    let res = await this.getCollection(type, query, prefix, options)
    const collections = [res]

    let next = res.links?.next?.href
    while (next) {
      res = await this.getCollection(type, next.split('?')[1], prefix, options)
      collections.push(res)
      next = res.links?.next?.href
    }

    return collections
  }

  /**
   * Gets the index of available resources, or one resource type's entry.
   *
   * Without a resource type, it returns the whole index for the prefix. With one, it returns that type's entry, or
   * undefined when the index has none.
   *
   * The index is fetched once for each prefix, and concurrent callers share the fetch.
   *
   * @param resource - A resource type, or nothing for the whole index.
   * @param prefix - The JSON:API endpoint prefix or langcode.
   * @returns The index, or the entry.
   *
   * @example @lang js
   * const entry = await this.$druxt.getIndex('node--article', 'en')
   * const href = entry ? entry.href : undefined
   *
   * @example @lang js
   * const index = await this.$druxt.getIndex(null, 'en')
   */
  async getIndex(resource?: null, prefix?: string): Promise<JsonApiIndex>
  async getIndex(resource: string, prefix?: string): Promise<JsonApiIndexEntry | undefined>
  async getIndex(resource?: string | null, prefix = ''): Promise<JsonApiIndex | JsonApiIndexEntry | undefined> {
    const index = await this.indexCache.get(this.urlPrefix(prefix))
    // A type the index does not list has no entry, one named after a member every object inherits too.
    return resource ? ownValue(index, resource) : index
  }

  /**
   * Gets the URL prefix that a `prefix` argument stands for.
   *
   * A langcode in the `prefixes` option gives its configured prefix, such as `spanish` for `es`. Any other value is
   * returned as it is: a prefix given as such, or a langcode the option lacks.
   *
   * Without an argument, it is the prefix of the `defaultLangcode` option's language. An empty string and null are
   * no argument.
   *
   * @param prefix - A langcode or a URL prefix. Empty for the default language.
   * @returns The URL prefix, with no slash.
   *
   * @example @lang js
   * // With prefixes { en: '', es: 'spanish' }:
   * druxt.urlPrefix('es') // 'spanish'
   * druxt.urlPrefix('en') // ''
   * druxt.urlPrefix('fr') // 'fr'
   *
   * @example @lang js
   * // With prefixes { en: 'en', es: 'es' } and defaultLangcode 'en':
   * druxt.urlPrefix() // 'en'
   */
  urlPrefix(prefix?: string | null): string {
    return prefixOf(prefix, this.options)
  }

  /**
   * Fetches the JSON:API index for a prefix from Drupal.
   *
   * `getIndex()` calls it and holds the result. Each link in the index becomes a path under the base URL. When JSON:API
   * Extras' resource config can be read, each entry also gets its resource type, entity type, bundle and fields.
   *
   * @param prefix - The JSON:API endpoint prefix or langcode.
   * @returns The index, and the seconds it may be cached, from the `Cache-Control` of its responses.
   * @throws A formatted error when the endpoint does not answer with a JSON:API index.
   */
  async fetchIndex(prefix = ''): Promise<FetchedIndex> {
    const url = `${prefixPath(prefix)}${this.options.endpoint}`
    // The index has a cache area of its own, which is kept without `cache.content`.
    const { data } = await this.get<{ links?: JsonApiIndex } | null | undefined>(url, { cacheArea: 'index' })

    // An empty body is no document at all, and is refused as any other answer that is no index.
    if (!data || typeof data.links !== 'object') {
      this.error({ response: { statusText: 'Invalid JSON:API endpoint' } }, { url })
    }
    const links = data.links!

    const baseUrl = this.options.baseUrl || ''
    // Drupal's default language has no URL prefix unless the site gives it one. On such a site, Drupal's Dynamic Page
    // Cache can answer one language's index with the links of another's: the index asked under `/es` lists its
    // resources unprefixed, or the unprefixed one lists them under `/es`. A read of such a link would fetch the other
    // language. So each link is put back under the prefix the index was asked under.
    const under = trimStartSlashes(trimEndSlashes(prefix))
    const endpoint = this.options.endpoint
    // Drupal writes a prefix such as `français` into its links as `fran%C3%A7ais`, so prefixes are compared decoded.
    const decoded = (segment: string): string => {
      try {
        return decodeURIComponent(segment)
      } catch {
        return segment
      }
    }
    // The prefixes the site's languages have. Only a known language's prefix is taken off a link, so a Drupal served
    // under a path of its own keeps that path.
    const known = new Set(Object.values(this.options.prefixes || {}).map((value) => decoded(trimStartSlashes(trimEndSlashes(value)))).filter(Boolean))
    // The endpoint as whole path segments, so a prefix such as `jsonapi-es` is not taken for it.
    const isEndpoint = (path: string): boolean => path.startsWith(endpoint) && /^(?:[/?#]|$)/.test(path.slice(endpoint.length))
    const prefixed = (path: string): string => {
      // A known prefix with the endpoint after it is looked for before the endpoint alone, so a prefix named
      // `jsonapi` is a prefix.
      const first = path.slice(1).split('/')[0] || ''
      const at = known.has(decoded(first)) && isEndpoint(path.slice(first.length + 1)) ? first : isEndpoint(path) ? '' : first
      // Cut by the segment as written, which is longer than its decoded text.
      const rest = at ? path.slice(at.length + 1) : path
      if (decoded(at) === decoded(under) || !isEndpoint(rest) || (at && !known.has(decoded(at)))) return path
      return `${prefixPath(under)}${rest}`
    }
    const hrefOf = (entry: JsonApiIndexEntry): string => prefixed(indexPath(entry.href, baseUrl))

    // Every response the index is built from. The merged index may be cached no longer than the shortest-lived one.
    const documents: object[] = [data]

    let resources: JsonApiResource[] = []
    const resourceConfig = ownValue(links, this.options.jsonapiResourceConfig)
    if (resourceConfig) {
      // Reading the resource config needs a permission. Without it the index is used as it is, and the failure is
      // logged as a warning.
      try {
        const config = (await this.get<JsonApiCollection>(hrefOf(resourceConfig), { cacheArea: 'index' })).data
        resources = config.data
        documents.push(config)
      } catch (err) {
        this.log.warn((err as Error).message)
      }
    }

    const build = (): JsonApiIndex => {
      const index: JsonApiIndex = Object.fromEntries(Object.entries(links).map(([key, value]) => [key, { ...value, href: hrefOf(value) }]))
      for (const resource of resources) {
        const internal = String(resource.attributes?.drupal_internal__id).split('--')
        const item = {
          resourceType: resource.attributes?.resourceType,
          entityType: internal[0],
          bundle: internal[1],
          resourceFields: resource.attributes?.resourceFields,
        }

        const id = [item.entityType, item.bundle].join('--')
        index[id] = { ...item, ...index[id] } as JsonApiIndexEntry
      }
      return index
    }

    // Built once for the same cached responses, whichever client asks. A response that is not from the cache, such
    // as one read with credentials, gives an index of this client's own. The known prefixes decide which links are
    // rewritten, so a client with other prefixes builds its own from the same responses.
    const index = derive(`index:${this.indexKey}:${JSON.stringify([...known].sort())}:${prefix}`, documents.map((document) => this.cacheEntry(document)), build)
    return { index, lifetime: Math.min(...documents.map((document) => this.cacheLifetime(document))) }
  }

  /**
   * Gets the related resources of a resource.
   *
   * @param type - The JSON:API resource type.
   * @param id - The resource UUID.
   * @param related - The relationship name.
   * @param query - A JSON:API query string or object.
   * @param prefix - The JSON:API endpoint prefix or langcode.
   * @param options - How the read goes to Drupal, such as `bypassCache`.
   * @returns The document of related resources.
   * @throws A `TypeError` when `type`, `id` or `related` is empty, and a formatted error when the request fails.
   *
   * @example @lang js
   * const related = await this.$druxt.getRelated(
   *   'node--page',
   *   id,
   *   'uid',
   *   undefined,
   *   'en',
   * )
   */
  async getRelated(
    type: string,
    id: string,
    related: string,
    query?: DruxtClientQuery,
    prefix = '',
    options?: DruxtReadOptions,
  ): Promise<JsonApiDocument> {
    if (!type) throw new TypeError('getRelated() needs a type')
    if (!id) throw new TypeError('getRelated() needs an id')
    if (!related) throw new TypeError('getRelated() needs a related field name')

    const href = await this.resourceHref(type, prefix)

    const { data } = await this.get(this.buildQueryUrl(`${href}/${id}/${related}`, query), readOptions(options))
    return data
  }

  /**
   * Gets a resource by type and ID.
   *
   * @param type - The JSON:API resource type.
   * @param id - The resource UUID.
   * @param query - A JSON:API query string or object.
   * @param prefix - The JSON:API endpoint prefix or langcode.
   * @param options - How the read goes to Drupal, such as `bypassCache`.
   * @returns The document.
   * @throws A `TypeError` when `type` or `id` is empty, and a formatted error when the request fails.
   *
   * @example @lang js
   * const document = await this.$druxt.getResource(
   *   'node--article',
   *   id,
   *   undefined,
   *   'en',
   * )
   */
  async getResource(
    type: string,
    id: string,
    query?: DruxtClientQuery,
    prefix = '',
    options?: DruxtReadOptions,
  ): Promise<JsonApiDocument<JsonApiResource>> {
    if (!type) throw new TypeError('getResource() needs a type')
    if (!id) throw new TypeError('getResource() needs an id')

    const href = await this.resourceHref(type, prefix)

    const { data } = await this.get<JsonApiDocument<JsonApiResource>>(
      this.buildQueryUrl([href, id].join('/'), query),
      readOptions(options),
    )
    return data
  }

  /**
   * Updates a resource.
   *
   * @param resource - The JSON:API resource, with its `type` and `id`.
   * @param prefix - The JSON:API endpoint prefix or langcode.
   * @returns The response.
   * @throws A `TypeError` when the resource has no type or no id, and a formatted error when the request fails.
   *
   * @example @lang js
   * await this.$druxt.updateResource(
   *   {
   *     type: 'node--page',
   *     id,
   *     attributes: {},
   *     relationships: {},
   *   },
   *   'en',
   * )
   */
  async updateResource(
    resource: JsonApiResource,
    prefix = '',
  ): Promise<DruxtResponse<JsonApiDocument<JsonApiResource>>> {
    if (!resource.type) throw new TypeError('updateResource() needs a type')
    if (!resource.id) throw new TypeError('updateResource() needs an id')

    const url = [await this.resourceHref(resource.type, prefix), resource.id].join('/')
    try {
      return await this.request<JsonApiDocument<JsonApiResource>>(url, { method: 'PATCH', body: { data: resource } })
    } catch (err) {
      this.error(err as ErrorLike, { url })
    }
  }

  /**
   * Gets a resource type's URL.
   *
   * The index's link is used. A type the index does not list gets the conventional URL: the prefix, the endpoint,
   * then the entity type and bundle, such as `/jsonapi/node/recipe`.
   *
   * @param type - The JSON:API resource type.
   * @param prefix - The JSON:API endpoint prefix or langcode.
   * @returns The URL, as a path.
   */
  private async resourceHref(type: string, prefix: string): Promise<string> {
    const entry = await this.getIndex(type, prefix)
    return (entry && entry.href) || `${prefixPath(this.urlPrefix(prefix))}${this.options.endpoint}/${type.replace('--', '/')}`
  }
}
