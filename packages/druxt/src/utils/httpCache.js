/* global globalThis */
// A cache for server-side GET requests that carry no credentials, shared by
// every request the process serves. It does not depend on an HTTP client: it
// takes the request as it is sent and a function that sends it.
//
// lru-cache holds the responses, with the size limit and the expiry.
// http-cache-semantics reads Cache-Control, Age and Vary. It decides whether
// a response may be kept and for how long, and which later request a kept
// response answers. Drupal's session cookie, the clear and the values built
// from cached responses are handled here, as neither library has them.

// Held on globalThis so every copy of this module in the process shares it.
const STATE = Symbol.for('druxt.httpCache')
const state = globalThis[STATE] || (globalThis[STATE] = { areas: new Map(), sequence: 0 })

// Moves on each clear, so a response to a request that was in flight at the
// time is not kept. Other Druxt packages read it through this symbol.
const GENERATION = Symbol.for('druxt.processCacheGeneration')
const generation = globalThis[GENERATION] || (globalThis[GENERATION] = { value: 0 })

// Where the code runs. Tests replace isServer, as jsdom always has a window.
export const runtime = { isServer: () => typeof window === 'undefined' }

// Drupal names its session cookie SESS or SSESS plus a hash.
const DRUPAL_SESSION_COOKIE = 'S?SESS[0-9a-f]+'

// The most answers kept for one URL, one for each value of the headers the
// response varies by.
export const MAX_VARIANTS = 32

// Both libraries are loaded on first use, which only a server makes, so a
// browser bundle can leave them in a chunk it never fetches.
let libraries
const load = () => {
  if (!libraries) {
    libraries = Promise.all([import('lru-cache'), import('http-cache-semantics')])
      .then(([lru, policy]) => ({ LRUCache: lru.default || lru, CachePolicy: policy.default || policy }))
  }
  return libraries
}

/**
 * The bytes a text takes as UTF-8, which is what a cache area's size counts.
 *
 * @param {string} text - The text to measure.
 *
 * @returns {number} The size in bytes.
 * @private
 */
export const byteSize = (text) => Buffer.byteLength(text)

// The share of an area's size that holds answers nobody has read yet.
const PROBATION = 0.1

/**
 * Returns the stores for a cache area, made on first use.
 *
 * An area is a segmented cache, in which a new answer goes on probation in a
 * small store of its own. The first time it is read, it moves to the main
 * store. Many requests that are each made once, such as one header value
 * after another, then turn over the probation store and leave the answers
 * the site's visitors read where they are.
 *
 * @param {object} LRUCache - The lru-cache class.
 * @param {string} name - The area, such as `index` or `content`.
 * @param {number} maxSize - The bytes of responses the area may hold.
 *
 * @returns {{main: object, probation: object}} The area's stores, each URL to the answers kept for it.
 * @private
 */
const areaOf = (LRUCache, name, maxSize) => {
  let area = state.areas.get(name)
  // A site has one limit. A different one, as a test sets, starts the area
  // again.
  if (!area || area.maxSize !== maxSize) {
    const sizeCalculation = (variants) => variants.reduce((sum, { size }) => sum + size, 1)
    const store = (size) => new LRUCache({ maxSize: size, sizeCalculation })
    const probation = Math.max(1, Math.floor(maxSize * PROBATION))
    area = { maxSize, probation: store(probation), main: store(Math.max(1, maxSize - probation)) }
    state.areas.set(name, area)
  }
  return area
}

/**
 * Stores the answers kept for a URL, until the last of them expires.
 *
 * @param {object} store - One of an area's stores.
 * @param {string} url - The URL.
 * @param {object[]} variants - The answers, most recently used first.
 * @private
 */
const put = (store, url, variants) => {
  const kept = variants.slice(0, MAX_VARIANTS)
  if (!kept.length) return store.delete(url)
  store.set(url, kept, { ttl: Math.max(1, Math.max(...kept.map((variant) => variant.expires)) - Date.now()) })
}

/**
 * Whether a request's headers carry credentials.
 *
 * @param {object} headers - The request headers, names in lower case.
 * @param {string} [sessionCookie] - A pattern for the session cookie's name.
 *
 * @returns {boolean} True for an Authorization header or a Drupal session cookie.
 * @private
 */
export const hasCredentials = (headers, sessionCookie = DRUPAL_SESSION_COOKIE) => {
  if (headers.authorization) return true
  return new RegExp(`(^|;\\s*)${sessionCookie}=`).test(String(headers.cookie || ''))
}

/**
 * How long a response from `cachedRequest()` may still be kept.
 *
 * @param {object} response - The response.
 *
 * @returns {number} Seconds. 0 for a response that is not in the cache.
 * @private
 */
export const lifetimeOf = (response) => {
  const entry = response && response.entry
  return entry ? Math.max(0, Math.floor((entry.expires - Date.now()) / 1000)) : 0
}

/**
 * Answers a request from the cache, or sends it and keeps the answer.
 *
 * @param {object} options - The cache options.
 * @param {string} [options.area] - The cache area. Each has its own size limit.
 * @param {number} options.maxSize - The bytes of responses the area may hold.
 * @param {number} [options.ttl] - Seconds a response may be kept at most.
 * @param {string} [options.sessionCookie] - A pattern for the session cookie's name.
 * @param {string[]} [options.vary] - Request headers the answer varies by, besides those its Vary header names.
 * @param {{method: string, url: string, headers: object}} request - The request as sent, header names in lower case.
 * @param {function} send - Sends the request. Resolves to `{ status, headers, body }`, the body as text.
 * @param {object} [flags] - How this request uses the cache.
 * @param {boolean} [flags.bypass] - Send the request even when the cache holds an answer, and keep the new one.
 *
 * @returns {object} The response, as `send()` gives it. `entry` is set when the answer is in the cache.
 * @private
 */
export const cachedRequest = async (options, request, send, { bypass } = {}) => {
  const { area: name = 'content', maxSize, ttl, sessionCookie, vary = [] } = options || {}
  if (!runtime.isServer() || ttl === 0 || request.method !== 'GET') return send()
  if (hasCredentials(request.headers, sessionCookie)) return send()

  const { LRUCache, CachePolicy } = await load()
  // Drupal varies by Cookie. A request this far has no session, and its other
  // cookies do not change the answer.
  const headers = { ...request.headers }
  delete headers.cookie
  const asked = { method: 'GET', url: request.url, headers }
  const answers = (entry) => entry.policy.satisfiesWithoutRevalidation(asked)
  const live = (entry) => entry.expires > Date.now()

  const { main, probation } = areaOf(LRUCache, name, maxSize)
  const find = (store) => (store.get(request.url) || []).find((entry) => live(entry) && answers(entry))
  const promoted = !bypass && find(main)
  const held = promoted || (!bypass && find(probation))
  if (held) {
    // Read, so it is kept in the main store, and first among the answers for
    // its URL: the cap on them drops the ones nobody reads.
    if (!promoted) put(probation, request.url, probation.get(request.url).filter((entry) => entry !== held))
    const read = main.get(request.url) || []
    if (read[0] !== held) put(main, request.url, [held, ...read.filter((entry) => entry !== held)])
    // The headers as a cache sends them on, with an Age, and with the Vary
    // Drupal sent in place of the one the entry is matched by.
    const sent = held.policy.responseHeaders()
    if (held.vary === undefined) delete sent.vary
    else sent.vary = held.vary
    return { status: 200, headers: sent, body: held.body, entry: held }
  }

  const since = generation.value
  const started = ++state.sequence
  const response = await send()
  // Only a 200 is kept: a stored 404 would hide a page published after it.
  if (!response || response.status !== 200 || typeof response.body !== 'string') return response
  // A clear while the request was in flight: the answer predates it.
  if (since !== generation.value) return response

  const lower = {}
  for (const [key, value] of Object.entries(response.headers || {})) lower[key.toLowerCase()] = value
  // A response that sets a cookie was made for one visitor.
  if (lower['set-cookie']) return response
  // The consumers module varies every response by X-Consumer-ID, and the
  // site's own list names any header Drupal varies by without saying so.
  const varied = [lower.vary, 'x-consumer-id', ...vary].flat().filter(Boolean).join(', ')
  const policy = new CachePolicy(asked, { status: 200, headers: { ...lower, vary: varied } }, { shared: true })
  const life = Math.min(policy.timeToLive(), ttl > 0 ? ttl * 1000 : Infinity)
  if (!policy.storable() || !(life > 0)) return response

  // Read again, as another request may have stored while this one was out.
  const area = areaOf(LRUCache, name, maxSize)
  const kept = (store) => store.get(request.url) || []
  // A request that started later, such as a bypass, has the fresher answer.
  const fresher = (entry) => answers(entry) && entry.started > started
  if ([...kept(area.main), ...kept(area.probation)].some(fresher)) return response
  const { body } = response
  const entry = { policy, vary: lower.vary, body, size: byteSize(body), expires: Date.now() + life, started }
  // An answer that replaces one already read stays in the main store, and so
  // does one too large for probation. Any other starts on probation.
  const known = kept(area.main).some(answers) || entry.size >= area.probation.maxSize
  const [into, other] = known ? [area.main, area.probation] : [area.probation, area.main]
  const others = (store) => kept(store).filter((variant) => live(variant) && !answers(variant))
  put(into, request.url, [entry, ...others(into)])
  if (kept(other).some(answers)) put(other, request.url, others(other))
  return { ...response, entry }
}

// Values built from cached responses, such as the JSON:API index.
const derived = new WeakMap()

/**
 * Builds a value from cached responses once, for as long as the cache answers
 * with the same ones.
 *
 * @param {string} name - A name for the value, apart from any other built from the same responses.
 * @param {object[]} entries - The `entry` of each response the value is built from.
 * @param {function} build - Builds the value.
 *
 * @returns {*} The value. It is built again when any response is not from the cache.
 * @private
 */
export const derive = (name, entries, build) => {
  if (!entries.length || entries.some((entry) => !entry)) return build()
  const values = derived.get(entries[0]) || {}
  const kept = values[name]
  const same = kept && kept.entries.length === entries.length && kept.entries.every((entry, i) => entry === entries[i])
  if (same) return kept.value
  const value = build()
  derived.set(entries[0], { ...values, [name]: { entries, value } })
  return value
}

/**
 * Empties the cache. A response to a request already in flight is not kept.
 *
 * @private
 */
export const clearHttpCache = () => {
  generation.value += 1
  state.areas.clear()
}

/**
 * What the cache holds, for a test or a debugger.
 *
 * @returns {object} Each area's URLs, and for each the size of every answer kept.
 * @private
 */
export const dumpHttpCache = () => Object.fromEntries([...state.areas].map(([name, { main, probation }]) => {
  const urls = {}
  for (const store of [main, probation]) {
    for (const [url, variants] of store.entries()) {
      urls[url] = [...(urls[url] || []), ...variants.map(({ size }) => size)]
    }
  }
  return [name, urls]
}))

const TEXT_RESPONSES = [undefined, 'json', 'text']

/**
 * Puts the cache under an Axios instance.
 *
 * It wraps the instance's adapter, which gets each request after every
 * interceptor has run, so the headers read are the headers sent.
 *
 * @param {object} axios - The Axios instance.
 * @param {function} settings - Returns the cache options for now, or a falsy value when the cache is off.
 * @param {function} [getAdapter] - Axios 1's `getAdapter()`, which resolves the adapters it names.
 *
 * @returns {?boolean} False when the instance's adapter cannot be wrapped, and null when it has none.
 * @private
 */
export const cacheAxios = (axios, settings, getAdapter) => {
  const original = (axios.defaults || {}).adapter
  if (original && original.druxtCache) return true
  // Axios 1 names its adapters, and only its own getAdapter() resolves them.
  const named = typeof getAdapter === 'function' && original ? (config) => getAdapter(original)(config) : null
  const inner = typeof original === 'function' ? original : named
  // An instance with no adapter, such as a test's stand-in, has no requests
  // to cache.
  if (!inner) return original ? false : null

  const adapter = async (config) => {
    const options = settings()
    const { area, bypass } = config.druxtCache || {}
    const cacheable = options && (area || options.content) &&
      String(config.method).toUpperCase() === 'GET' &&
      TEXT_RESPONSES.includes(config.responseType) &&
      // Only a 200 is kept, so a caller whose validateStatus refuses one goes
      // to Drupal.
      (typeof config.validateStatus !== 'function' || config.validateStatus(200))
    if (!cacheable) return inner(config)

    const given = config.headers || {}
    const raw = typeof given.toJSON === 'function' ? given.toJSON() : given
    const headers = {}
    for (const [key, value] of Object.entries(raw)) {
      const unset = value === undefined || value === null || value === false
      if (!unset && typeof value !== 'object') headers[key.toLowerCase()] = String(value)
    }
    // Basic auth is credentials, whatever the header would hold.
    if (config.auth) headers.authorization = 'Basic'
    const path = axios.getUri({ url: config.url, params: config.params, paramsSerializer: config.paramsSerializer })
    // An older Axios leaves the base URL out of getUri().
    const absolute = /^[a-z][a-z\d+.-]*:\/\//i.test(path) || !config.baseURL
    const url = absolute ? path : `${String(config.baseURL).replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`

    let sent
    const send = async () => {
      sent = await inner(config)
      return { status: sent.status, headers: sent.headers, body: sent.data }
    }
    const request = { method: 'GET', url, headers }
    const answer = await cachedRequest({ ...options, area: area || 'content' }, request, send, { bypass })
    if (sent) return Object.assign(sent, { entry: answer.entry })
    return { data: answer.body, status: 200, statusText: 'OK', headers: answer.headers, config, entry: answer.entry }
  }
  adapter.druxtCache = true
  axios.defaults.adapter = adapter
  return true
}
