// A cache for server-side GET requests that carry no credentials, shared by every request the process serves. It does
// not depend on an HTTP client: it takes the request as it is sent and a function that sends it.
//
// lru-cache holds the responses, with the size limit and the expiry. http-cache-semantics reads Cache-Control, Age and
// Vary. It decides whether a response may be kept and for how long, and which later request a kept response answers.
// Drupal's session cookie, the clear and the values built from cached responses are handled here, as neither library
// has them.

import type CachePolicyClass from 'http-cache-semantics'
import type { LRUCache as LRUCacheClass } from 'lru-cache'
import { DRUXT_TOKEN_COOKIE } from './cacheHeaders'

/** Request or response headers, names in lower case. */
export type HttpCacheHeaders = Record<string, string | string[] | undefined>

/** A request as it is sent. */
export interface HttpCacheRequest {
  method: string
  url: string
  headers: HttpCacheHeaders
}

/** A response as `send()` gives it, the body as text. `entry` is set when the answer is in the cache. */
export interface HttpCacheResponse {
  status: number
  statusText?: string
  headers: HttpCacheHeaders
  body?: string
  entry?: HttpCacheEntry
}

/** An answer the cache keeps. */
export interface HttpCacheEntry {
  policy: CachePolicyClass
  /** The Vary header Drupal sent, which a hit has in place of the one the entry is matched by. */
  vary: string | string[] | undefined
  /** The request headers this answer is told apart by. */
  names: string[]
  body: string
  statusText?: string
  size: number
  stored: number
  expires: number
  /** The request's place in the order requests started in. */
  started: number
}

/** The cache options a request is made with. */
export interface HttpCacheOptions {
  /** The cache area. Each has its own size limit. `content` when not set. */
  area?: string
  /** The bytes of responses the area may hold. */
  maxSize: number
  /** Seconds a response may be kept at most. `0` turns the cache off. */
  ttl?: number
  /** A pattern for the session cookie's name. */
  sessionCookie?: string
  /** Request headers the answer varies by, beside those its Vary header names. */
  vary?: string[]
  /**
   * Request headers the answer varies by, whose values are compared in lower case with each run of white space as
   * one space. They are the headers a client forwards from a visitor's request.
   */
  fold?: string[]
}

type Store = LRUCacheClass<string, HttpCacheEntry[]>
interface Area { maxSize: number, main: Store, probation: Store }
/** A removal of some of an area's URLs, and the last request that had started when it was made. */
interface Forgotten { area: string, test: (url: string) => boolean, sequence: number, at: number }
interface State {
  areas: Map<string, Area>
  sequence: number
  forgotten?: Forgotten[]
  /** The last request Drupal answered with no answer to keep, for each area and URL. An older request's answer is stale. */
  refused?: Map<string, { sequence: number, at: number }>
}

// Held on globalThis so every copy of this module in the process shares it.
const STATE = Symbol.for('druxt.httpCache')
const GENERATION = Symbol.for('druxt.processCacheGeneration')
const shared = globalThis as unknown as Record<symbol, unknown>
const state = (shared[STATE] || (shared[STATE] = { areas: new Map(), sequence: 0 })) as State

// Moves on each clear, so a response to a request that was in flight at the time is not kept.
const generation = (shared[GENERATION] || (shared[GENERATION] = { value: 0 })) as { value: number }

/** Where the code runs. A test replaces `isServer`, as a browser-like test environment always has a window. */
export const httpCacheRuntime = { isServer: (): boolean => typeof window === 'undefined' }

// Drupal names its session cookie SESS or SSESS plus a hash.
const DRUPAL_SESSION_COOKIE = 'S?SESS[0-9a-f]+'

/** The most answers kept for one URL, one for each value of the headers the response varies by. */
export const MAX_VARIANTS = 32

// Both libraries are loaded on first use, which only a server makes, so a browser bundle can leave them in a chunk it
// never fetches.
let libraries: Promise<{ LRUCache: typeof LRUCacheClass, CachePolicy: typeof CachePolicyClass }> | undefined
const load = () => {
  if (!libraries) {
    libraries = Promise.all([import('lru-cache'), import('http-cache-semantics')]).then(([lru, policy]) => ({
      LRUCache: lru.LRUCache,
      CachePolicy: ((policy as { default?: unknown }).default || policy) as typeof CachePolicyClass,
    }))
  }
  return libraries
}

/**
 * Counts the bytes a text takes as UTF-8.
 *
 * It is counted from the text's UTF-16 code units, with no `Buffer` and no `TextEncoder`, so it runs wherever the
 * client does.
 *
 * @param text - The text to measure.
 * @returns The size in bytes.
 */
export const byteSize = (text: string): number => {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    // A high surrogate and the low one after it are one four-byte character. Either on its own is encoded as the
    // three-byte U+FFFD.
    else if (code >= 0xD800 && code <= 0xDBFF && (text.charCodeAt(i + 1) & 0xFC00) === 0xDC00) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

// Bytes an answer takes in memory beside its texts, for the policy that reads its headers and its record in the
// store. Measured on Node 24.
const ENTRY_COST = 1024
const textOf = (headers: HttpCacheHeaders): number =>
  Object.entries(headers).reduce((sum, [name, value]) => sum + name.length + String(value).length, 0)

// The share of an area's size that holds answers nobody has read yet.
const PROBATION = 0.1

/**
 * Returns the stores for a cache area, made on first use.
 *
 * An area is a segmented cache, in which a new answer goes on probation in a small store of its own. The first time
 * it is read, it moves to the main store. Many requests that are each made once, such as one header value after
 * another, then turn over the probation store and leave the answers the site's visitors read where they are.
 */
const areaOf = (LRUCache: typeof LRUCacheClass, name: string, maxSize: number): Area => {
  let area = state.areas.get(name)
  // A site has one limit. A different one, as a test sets, starts the area again.
  if (!area || area.maxSize !== maxSize) {
    const sizeCalculation = (variants: HttpCacheEntry[]) => variants.reduce((sum, { size }) => sum + size, 1)
    const store = (size: number): Store => new LRUCache<string, HttpCacheEntry[]>({ maxSize: size, sizeCalculation, ttlAutopurge: false })
    const probation = Math.max(1, Math.floor(maxSize * PROBATION))
    area = { maxSize, probation: store(probation), main: store(Math.max(1, maxSize - probation)) }
    state.areas.set(name, area)
  }
  return area
}

/** Stores the answers kept for a URL in one store, until the last of them expires. */
const put = (store: Store, url: string, variants: HttpCacheEntry[]): void => {
  const now = store.peek(url) || []
  if (now.length === variants.length && now.every((entry, i) => entry === variants[i])) return
  const kept = [...variants]
  const size = () => kept.reduce((sum, entry) => sum + entry.size, 1)
  // lru-cache drops a value larger than the store whole, so the answers read least recently go first.
  while (kept.length && size() > store.maxSize) kept.pop()
  if (!kept.length) {
    store.delete(url)
    return
  }
  store.set(url, kept, { ttl: Math.max(1, Math.max(...kept.map((variant) => variant.expires)) - Date.now()) })
}

/** Stores the answers kept for a URL, `MAX_VARIANTS` of them at most. */
const write = (area: Area, url: string, read: HttpCacheEntry[], unread: HttpCacheEntry[]): void => {
  // A new answer always has a place, so a URL with a full set of read answers gives up the one read least recently.
  const main = read.slice(0, unread.length ? MAX_VARIANTS - 1 : MAX_VARIANTS)
  put(area.main, url, main)
  put(area.probation, url, unread.slice(0, MAX_VARIANTS - main.length))
}

/**
 * Says whether a request's headers carry credentials.
 *
 * @param headers - The request headers, names in lower case.
 * @param sessionCookie - A pattern for the session cookie's name. Drupal's own when not set. Druxt's token cookies
 *   count whatever it is.
 * @returns True for an Authorization header, a session cookie or one of Druxt's token cookies.
 */
export const hasCredentials = (headers: HttpCacheHeaders, sessionCookie = DRUPAL_SESSION_COOKIE): boolean => {
  if (headers.authorization) return true
  const cookie = headers.cookie
  return new RegExp(`(^|;\\s*)(?:${sessionCookie}|${DRUXT_TOKEN_COOKIE})=`).test(Array.isArray(cookie) ? cookie.join('; ') : String(cookie || ''))
}

/**
 * Gets how long a response from `cachedRequest()` may still be kept.
 *
 * @param response - The response.
 * @returns Seconds. 0 for a response that is not in the cache.
 */
export const lifetimeOf = (response?: { entry?: HttpCacheEntry } | null): number => {
  const entry = response?.entry
  return entry ? Math.max(0, Math.floor((entry.expires - Date.now()) / 1000)) : 0
}

/**
 * The request headers whose values HTTP reads without case. A forwarded value of one is folded to lower case.
 *
 * `Accept` is not one: the value of a media type's parameter, such as a profile's URL, can depend on its case.
 */
const CASE_FREE_HEADERS = new Set(['accept-charset', 'accept-encoding', 'accept-language'])

/**
 * Answers a request from the cache, or sends it and keeps the answer.
 *
 * @param options - The cache options.
 * @param request - The request as sent, header names in lower case.
 * @param send - Sends the request. It resolves to the response, the body as text.
 * @param flags - How this request uses the cache.
 * @param flags.bypass - Send the request even when the cache holds an answer, and keep the new one.
 * @returns The response, as `send()` gives it. `entry` is set when the answer is in the cache.
 */
export const cachedRequest = async <R extends HttpCacheResponse>(
  options: HttpCacheOptions | undefined,
  request: HttpCacheRequest,
  send: () => Promise<R>,
  { bypass }: { bypass?: boolean } = {},
): Promise<R | HttpCacheResponse> => {
  const { area: name = 'content', maxSize = 0, ttl, sessionCookie, vary = [], fold = [] } = options || {}
  if (!httpCacheRuntime.isServer() || ttl === 0 || request.method !== 'GET') return send()
  if (hasCredentials(request.headers, sessionCookie)) return send()

  const { LRUCache, CachePolicy } = await load()
  const folded = fold.map((header) => String(header).toLowerCase())
  const varies = [...new Set([...vary.map((header) => String(header).toLowerCase()), ...folded])]
  const headers = { ...request.headers }
  // Drupal varies by Cookie. A request this far has no session, and its other cookies do not change the answer,
  // unless the site says they do.
  if (!varies.includes('cookie')) delete headers.cookie
  // A visitor's reload is not a reason to ask Drupal again: `bypass` is. A header the client forwards from its
  // visitor's request is one the answer is told apart by, whatever its name.
  if (!folded.includes('cache-control')) delete headers['cache-control']
  if (!folded.includes('pragma')) delete headers.pragma
  // A forwarded value is compared as it was sent, trimmed. A header whose value HTTP reads without case, such as
  // `Accept-Language`, is compared in lower case, with each run of white space as one space.
  for (const header of folded) {
    const value = headers[header]
    if (value === undefined) continue
    const text = [value].flat().join(', ').trim()
    headers[header] = CASE_FREE_HEADERS.has(header) ? text.toLowerCase().replace(/\s+/g, ' ') : text
  }
  const asked = { method: 'GET', url: request.url, headers }
  const answers = (entry: HttpCacheEntry) => entry.policy.satisfiesWithoutRevalidation(asked)
  const live = (entry: HttpCacheEntry) => entry.expires > Date.now()
  // This reader's own settings, which may not be those of the client that stored the answer: a shorter limit, or a
  // header the answer varies by.
  const young = (entry: HttpCacheEntry) => !(ttl! > 0) || Date.now() - entry.stored < ttl! * 1000
  const parted = (entry: HttpCacheEntry) => varies.every((header) => entry.names.includes(header))
  // An answer read without the headers this reader forwards is another reader's. This reader's answer does not
  // replace it, and it does not stand in for this reader's.
  const own = (entry: HttpCacheEntry) => folded.every((header) => entry.names.includes(header))
  const kept = (area: Area): [HttpCacheEntry[], HttpCacheEntry[]] => [area.main.get(request.url) || [], area.probation.get(request.url) || []]
  const except = (list: HttpCacheEntry[], entry: HttpCacheEntry) => list.filter((other) => other !== entry)

  if (!bypass) {
    const area = areaOf(LRUCache, name, maxSize)
    const [read, unread] = kept(area)
    const held = [...read, ...unread].find((entry) => live(entry) && young(entry) && parted(entry) && answers(entry))
    if (held) {
      // Read, so it is kept in the main store, and first among the answers for its URL: the cap on them drops the
      // ones nobody reads.
      if (read[0] !== held) write(area, request.url, [held, ...except(read, held)], except(unread, held))
      // The headers as a cache sends them on, with an Age, and with the Vary Drupal sent in place of the one the
      // entry is matched by.
      const sent = held.policy.responseHeaders() as HttpCacheHeaders
      if (held.vary === undefined) delete sent.vary
      else sent.vary = held.vary
      return { status: 200, statusText: held.statusText, headers: sent, body: held.body, entry: held }
    }
  }

  const since = generation.value
  const started = ++state.sequence
  const startedAt = Date.now()
  const response = await send()
  // A server error is a failed read, not Drupal's answer, so what is kept stays.
  if (!response || response.status >= 500) return response
  // A removal is remembered for `FORGET_FOR`. A read that took as long may predate one that is no longer remembered,
  // so its answer is not kept.
  if (Date.now() - startedAt >= FORGET_FOR) return response
  // A clear while the request was in flight: the answer predates it. So does a removal of this URL's answers, as
  // after a write to Drupal.
  if (since !== generation.value) return response
  if (forgotten().some((mark) => mark.area === name && started <= mark.sequence && mark.test(request.url))) return response
  // So does an answer that a later request has since replaced with one that may not be kept, such as a 404.
  const place = `${name}\n${request.url}`
  if ((refused().get(place)?.sequence || 0) > started) return response

  const lower: HttpCacheHeaders = {}
  for (const [key, value] of Object.entries(response.headers || {})) lower[key.toLowerCase()] = value
  // A client that decodes the body, as `fetch` does, leaves the headers of the encoded one. Kept, a hit would say its
  // plain text is compressed.
  delete lower['content-encoding']
  delete lower['content-length']
  // The consumers module varies every response by X-Consumer-ID, and the site's own list names any header Drupal
  // varies by without saying so.
  const varied = [lower.vary, 'x-consumer-id', ...varies].flat().filter(Boolean).join(', ')
  // The headers this answer is told apart by. Cookie is not one of them when the request's cookies were dropped.
  const names = varied.split(',').map((header) => header.trim().toLowerCase())
    .filter((header) => header !== 'cookie' || varies.includes('cookie'))
  const made = (): HttpCacheEntry | undefined => {
    // Only a 200 is kept: a stored 404 would hide a page published after it. A response that sets a cookie was made
    // for one visitor, and one that varies by everything answers no other request.
    if (response.status !== 200 || typeof response.body !== 'string' || lower['set-cookie'] || names.includes('*')) return undefined
    const policy = new CachePolicy(asked, { status: 200, headers: { ...lower, vary: varied } }, { shared: true })
    const life = Math.min(policy.timeToLive(), ttl! > 0 ? ttl! * 1000 : Infinity)
    if (!policy.storable() || !(life > 0)) return undefined
    const { body, statusText } = response
    const size = byteSize(body) + 2 * request.url.length + textOf(headers) + textOf(lower) + ENTRY_COST
    return { policy, vary: lower.vary, names, body, statusText, size, stored: Date.now(), expires: Date.now() + life, started }
  }
  const entry = made()

  // Read again, as another request may have stored while this one was out.
  const area = areaOf(LRUCache, name, maxSize)
  const [read, unread] = kept(area)
  // A request that started later, such as a bypass, has the fresher answer.
  if ([...read, ...unread].some((other) => answers(other) && own(other) && other.started > started)) return response
  // The answer this one replaces goes, even when this one may not be kept. Drupal's latest answer is then a 404, or
  // one made for a single visitor, and the cache follows it.
  const others = (list: HttpCacheEntry[]) => list.filter((other) => live(other) && !(answers(other) && own(other)))
  if (!entry) {
    write(area, request.url, others(read), others(unread))
    noteRefused(place, started)
    return response
  }
  // An answer that replaces one already read stays in the main store, and so does one too large for probation. Any
  // other starts on probation.
  if (read.some((other) => answers(other) && own(other)) || entry.size >= area.probation.maxSize) write(area, request.url, [entry, ...others(read)], others(unread))
  else write(area, request.url, others(read), [entry, ...others(unread)])
  // One larger than the area has room for is not kept.
  const stored = [area.main, area.probation].some((store) => (store.peek(request.url) || []).includes(entry))
  return stored ? { ...response, entry } : response
}

// Values built from cached responses, such as the JSON:API index.
const derived = new WeakMap<HttpCacheEntry, Record<string, { entries: HttpCacheEntry[], value: unknown }>>()

/**
 * Builds a value from cached responses once, for as long as the cache answers with the same ones.
 *
 * @param name - A name for the value, apart from any other built from the same responses.
 * @param entries - The `entry` of each response the value is built from.
 * @param build - Builds the value.
 * @returns The value. It is built again when any response is not from the cache.
 */
export const derive = <T>(name: string, entries: Array<HttpCacheEntry | undefined>, build: () => T): T => {
  if (!entries.length || entries.some((entry) => !entry)) return build()
  const all = entries as HttpCacheEntry[]
  const values = derived.get(all[0]!) || {}
  // A value may have any name, one that every object inherits a member of too, such as `constructor`.
  const kept = Object.prototype.hasOwnProperty.call(values, name) ? values[name] : undefined
  const same = kept && kept.entries.length === all.length && kept.entries.every((entry, i) => entry === all[i])
  if (same) return kept.value as T
  const value = build()
  derived.set(all[0]!, { ...values, [name]: { entries: all, value } })
  return value
}

// How long a removal is remembered. A read in flight for as long keeps nothing: see `cachedRequest()`.
const FORGET_FOR = 5 * 60 * 1000

/** Gets the removals that a request still in flight may predate. */
const forgotten = (): Forgotten[] => {
  const now = Date.now()
  return (state.forgotten = (state.forgotten || []).filter((mark) => now - mark.at < FORGET_FOR))
}

// The most URLs remembered as last answered with nothing to keep.
const REFUSED_MOST = 5000

/** Gets the record of each area and URL that Drupal last answered with nothing to keep. */
const refused = (): Map<string, { sequence: number, at: number }> => (state.refused ||= new Map())

/** Records that the request numbered `sequence` was answered with nothing to keep. */
const noteRefused = (place: string, sequence: number): void => {
  const marks = refused()
  marks.delete(place)
  marks.set(place, { sequence, at: Date.now() })
  if (marks.size <= REFUSED_MOST) return
  // The oldest go first: those no request can still predate, then as many as it takes.
  const now = Date.now()
  for (const [key, mark] of marks) {
    if (marks.size <= REFUSED_MOST && now - mark.at < FORGET_FOR) break
    marks.delete(key)
  }
}

/** Gets the count of clears so far. A cache of a module's own compares it, to know when to empty. */
export const httpCacheGeneration = (): number => generation.value

/** Empties the cache. A response to a request already in flight is not kept. */
export const clearHttpCache = (): void => {
  generation.value += 1
  state.areas.clear()
  state.forgotten = []
  state.refused = new Map()
}

/**
 * Removes the answers kept for some URLs of an area, such as those a write made stale.
 *
 * A response to a request that was in flight at the time is not kept either, as it may predate what made the answers
 * stale.
 *
 * @param area - The cache area, such as `content`.
 * @param test - Says whether a URL's answers go.
 * @returns How many URLs were removed.
 */
export const forgetHttpCache = (area: string, test: (url: string) => boolean): number => {
  forgotten().push({ area, test, sequence: state.sequence, at: Date.now() })
  const stores = state.areas.get(area)
  if (!stores) return 0
  const urls = new Set<string>()
  for (const store of [stores.main, stores.probation]) {
    for (const url of [...store.keys()]) {
      if (!test(url)) continue
      store.delete(url)
      urls.add(url)
    }
  }
  return urls.size
}

/**
 * Lists what the cache holds, for a test or a debugger.
 *
 * @returns Each area's URLs, and for each the size of every answer kept.
 */
export const dumpHttpCache = (): Record<string, Record<string, number[]>> =>
  Object.fromEntries([...state.areas].map(([name, { main, probation }]) => {
    const urls: Record<string, number[]> = {}
    for (const store of [main, probation]) {
      for (const [url, variants] of store.entries()) urls[url] = [...(urls[url] || []), ...variants.map(({ size }) => size)]
    }
    return [name, urls]
  }))
