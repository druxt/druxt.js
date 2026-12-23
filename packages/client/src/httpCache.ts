/* global globalThis */
// A cache for server-side GET requests without credentials, shared by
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
const state =
  globalThis[STATE] || (globalThis[STATE] = { areas: new Map(), sequence: 0 })

// Moves on each clear, so a response to a request that was in flight at the
// time is not kept. Other Druxt packages read it through this symbol.
const GENERATION = Symbol.for('druxt.processCacheGeneration')
const generation =
  globalThis[GENERATION] || (globalThis[GENERATION] = { value: 0 })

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
    libraries = Promise.all([
      import('lru-cache'),
      import('http-cache-semantics'),
    ]).then(([lru, policy]) => ({
      LRUCache: lru.default || lru,
      CachePolicy: policy.default || policy,
    }))
  }
  return libraries
}

/**
 * The bytes a text takes as UTF-8.
 *
 * Counted from its UTF-16 code units, not with Buffer, which webpack would
 * add to the browser bundle this file is part of.
 *
 * @param {string} text - The text to measure.
 *
 * @returns {number} The size in bytes.
 * @private
 */
export const byteSize = (text) => {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    // A high surrogate and the low one after it are one four-byte character.
    // Either on its own is encoded as the three-byte U+FFFD.
    else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      (text.charCodeAt(i + 1) & 0xfc00) === 0xdc00
    ) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

// Bytes an answer takes in memory besides its texts, for the policy that
// reads its headers and its record in the store. Measured on Node 24.
const ENTRY_COST = 1024
const textOf = (headers) =>
  Object.entries(headers).reduce(
    (sum, [name, value]) => sum + name.length + String(value).length,
    0,
  )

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
    const sizeCalculation = (variants) =>
      variants.reduce((sum, { size }) => sum + size, 1)
    const store = (size) => new LRUCache({ maxSize: size, sizeCalculation })
    const probation = Math.max(1, Math.floor(maxSize * PROBATION))
    area = {
      maxSize,
      probation: store(probation),
      main: store(Math.max(1, maxSize - probation)),
    }
    state.areas.set(name, area)
  }
  return area
}

/**
 * Stores the answers kept for a URL in one store, until the last of them
 * expires.
 *
 * @param {object} store - One of an area's stores.
 * @param {string} url - The URL.
 * @param {object[]} variants - The answers, most recently used first.
 * @private
 */
const put = (store, url, variants) => {
  const now = store.peek(url) || []
  if (
    now.length === variants.length &&
    now.every((entry, i) => entry === variants[i])
  )
    return
  const kept = [...variants]
  const size = () => kept.reduce((sum, entry) => sum + entry.size, 1)
  // lru-cache drops a value larger than the store whole. To fit, the answers
  // read least recently go first.
  while (kept.length && size() > store.maxSize) kept.pop()
  if (!kept.length) return store.delete(url)
  store.set(url, kept, {
    ttl: Math.max(
      1,
      Math.max(...kept.map((variant) => variant.expires)) - Date.now(),
    ),
  })
}

/**
 * Stores the answers kept for a URL, MAX_VARIANTS of them at most.
 *
 * @param {{main: object, probation: object}} area - The area's stores.
 * @param {string} url - The URL.
 * @param {object[]} read - The answers that have been read, most recently used first.
 * @param {object[]} unread - The answers on probation, newest first.
 * @private
 */
const write = (area, url, read, unread) => {
  // A new answer always has a place, so a URL with a full set of read
  // answers gives up the one read least recently.
  const main = read.slice(0, unread.length ? MAX_VARIANTS - 1 : MAX_VARIANTS)
  put(area.main, url, main)
  put(area.probation, url, unread.slice(0, MAX_VARIANTS - main.length))
}

/**
 * Whether a request's headers include credentials.
 *
 * @param {object} headers - The request headers, names in lower case.
 * @param {string} [sessionCookie] - A pattern for the session cookie's name.
 *
 * @returns {boolean} True for an Authorization header or a Drupal session cookie.
 * @private
 */
export const hasCredentials = (
  headers,
  sessionCookie = DRUPAL_SESSION_COOKIE,
) => {
  if (headers.authorization) return true
  return new RegExp(`(^|;\\s*)${sessionCookie}=`).test(
    String(headers.cookie || ''),
  )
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
  return entry
    ? Math.max(0, Math.floor((entry.expires - Date.now()) / 1000))
    : 0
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
 * @param {boolean} [flags.bypass] - Send the request even when an answer is in the cache, and keep the new one.
 *
 * @returns {object} The response, as `send()` gives it. `entry` is set when the answer is in the cache.
 * @private
 */
export const cachedRequest = async (
  options,
  request,
  send,
  { bypass } = {},
) => {
  const {
    area: name = 'content',
    maxSize,
    ttl,
    sessionCookie,
    vary = [],
  } = options || {}
  if (!runtime.isServer() || ttl === 0 || request.method !== 'GET')
    return send()
  if (hasCredentials(request.headers, sessionCookie)) return send()

  const { LRUCache, CachePolicy } = await load()
  const varies = vary.map((header) => String(header).toLowerCase())
  const headers = { ...request.headers }
  // Drupal varies by Cookie. A request this far has no session, and its other
  // cookies do not change the answer, unless the site says they do.
  if (!varies.includes('cookie')) delete headers.cookie
  // A visitor's reload is not a reason to ask Drupal again: `bypass` is.
  delete headers['cache-control']
  delete headers.pragma
  const asked = { method: 'GET', url: request.url, headers }
  const answers = (entry) => entry.policy.satisfiesWithoutRevalidation(asked)
  const live = (entry) => entry.expires > Date.now()
  // This reader's own settings, which may not be those of the client that
  // stored the answer: a shorter limit, or a header the answer varies by.
  const young = (entry) => !(ttl > 0) || Date.now() - entry.stored < ttl * 1000
  const parted = (entry) =>
    varies.every((header) => entry.names.includes(header))
  const kept = (area) => [
    area.main.get(request.url) || [],
    area.probation.get(request.url) || [],
  ]
  const except = (list, entry) => list.filter((other) => other !== entry)

  if (!bypass) {
    const area = areaOf(LRUCache, name, maxSize)
    const [read, unread] = kept(area)
    const held = [...read, ...unread].find(
      (entry) => live(entry) && young(entry) && parted(entry) && answers(entry),
    )
    if (held) {
      // Read, so it is kept in the main store, and first among the answers for
      // its URL: the cap on them drops the ones nobody reads.
      if (read[0] !== held)
        write(
          area,
          request.url,
          [held, ...except(read, held)],
          except(unread, held),
        )
      // The headers as a cache sends them on, with an Age, and with the Vary
      // Drupal sent in place of the one the entry is matched by.
      const sent = held.policy.responseHeaders()
      if (held.vary === undefined) delete sent.vary
      else sent.vary = held.vary
      return { status: 200, headers: sent, body: held.body, entry: held }
    }
  }

  const since = generation.value
  const started = ++state.sequence
  const response = await send()
  // Only a 200 is kept: a stored 404 would hide a page published after it.
  if (!response || response.status !== 200) return response
  // A clear while the request was in flight: the answer predates it.
  if (since !== generation.value) return response

  const lower = {}
  for (const [key, value] of Object.entries(response.headers || {}))
    lower[key.toLowerCase()] = value
  // The consumers module varies every response by X-Consumer-ID, and the
  // site's own list names any header Drupal varies by without saying so.
  const varied = [lower.vary, 'x-consumer-id', ...varies]
    .flat()
    .filter(Boolean)
    .join(', ')
  // The headers this answer is told apart by. Cookie is not one of them when
  // the request's cookies were dropped.
  const names = varied
    .split(',')
    .map((header) => header.trim().toLowerCase())
    .filter((header) => header !== 'cookie' || varies.includes('cookie'))
  const made = () => {
    // A response that sets a cookie was made for one visitor, and one that
    // varies by everything answers no other request.
    if (
      typeof response.body !== 'string' ||
      lower['set-cookie'] ||
      names.includes('*')
    )
      return
    const policy = new CachePolicy(
      asked,
      { status: 200, headers: { ...lower, vary: varied } },
      { shared: true },
    )
    const life = Math.min(policy.timeToLive(), ttl > 0 ? ttl * 1000 : Infinity)
    if (!policy.storable() || !(life > 0)) return
    const { body } = response
    const size =
      byteSize(body) +
      2 * request.url.length +
      textOf(headers) +
      textOf(lower) +
      ENTRY_COST
    return {
      policy,
      vary: lower.vary,
      names,
      body,
      size,
      stored: Date.now(),
      expires: Date.now() + life,
      started,
    }
  }
  const entry = made()

  // Read again, as another request may have stored while this one was out.
  const area = areaOf(LRUCache, name, maxSize)
  const [read, unread] = kept(area)
  // A request that started later, such as a bypass, has the fresher answer.
  if (
    [...read, ...unread].some(
      (other) => answers(other) && other.started > started,
    )
  )
    return response
  // The answer this one replaces goes, even when this one may not be kept.
  const others = (list) =>
    list.filter((other) => live(other) && !answers(other))
  if (!entry) {
    write(area, request.url, others(read), others(unread))
    return response
  }
  // An answer that replaces one already read stays in the main store, and so
  // does one too large for probation. Any other starts on probation.
  if (read.some(answers) || entry.size >= area.probation.maxSize)
    write(area, request.url, [entry, ...others(read)], others(unread))
  else write(area, request.url, others(read), [entry, ...others(unread)])
  // One larger than the area has room for is not kept.
  const stored = [area.main, area.probation].some((store) =>
    (store.peek(request.url) || []).includes(entry),
  )
  return stored ? { ...response, entry } : response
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
  const same =
    kept &&
    kept.entries.length === entries.length &&
    kept.entries.every((entry, i) => entry === entries[i])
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
 * The cache's contents, for a test or a debugger.
 *
 * @returns {object} Each area's URLs, and for each the size of every answer kept.
 * @private
 */
export const dumpHttpCache = () =>
  Object.fromEntries(
    [...state.areas].map(([name, { main, probation }]) => {
      const urls = {}
      for (const store of [main, probation]) {
        for (const [url, variants] of store.entries()) {
          urls[url] = [
            ...(urls[url] || []),
            ...variants.map(({ size }) => size),
          ]
        }
      }
      return [name, urls]
    }),
  )

const TEXT_RESPONSES = [undefined, 'json', 'text']

/**
 * Puts the cache under an Axios instance.
 *
 * It wraps the instance's adapter, which gets each request after every
 * interceptor has run. The headers read are then the headers sent. A request
 * uses the cache when its config has `druxtCache`. Each client keeps its own
 * settings that way on an instance it shares, and the site's other requests
 * are left alone.
 *
 * `config.druxtCache` holds `options`, the cache options, `area`, and
 * `bypass`.
 *
 * @param {object} axios - The Axios instance.
 * @param {function} [getAdapter] - Axios 1's `getAdapter()`, which resolves the adapters it names.
 *
 * @returns {?boolean} False when the instance's adapter cannot be wrapped, and null when it has none.
 * @private
 */
export const cacheAxios = (axios, getAdapter) => {
  const original = (axios.defaults || {}).adapter
  if (original && original.druxtCache) return true
  // Axios 1 gives its adapters as names, which its own getAdapter() resolves.
  const named =
    typeof getAdapter === 'function' && original
      ? (config) => getAdapter(original)(config)
      : null
  const inner = typeof original === 'function' ? original : named
  // An instance with no adapter, such as a test's stand-in, has no requests
  // to cache.
  if (!inner) return original ? false : null

  const adapter = async (config) => {
    const { options, area, bypass } = config.druxtCache || {}
    const cacheable =
      options &&
      (area || options.content) &&
      String(config.method).toUpperCase() === 'GET' &&
      TEXT_RESPONSES.includes(config.responseType) &&
      // Only a 200 is kept. A caller whose validateStatus refuses one goes
      // to Drupal.
      (typeof config.validateStatus !== 'function' ||
        config.validateStatus(200))
    if (!cacheable) return inner(config)

    const given = config.headers || {}
    const raw = typeof given.toJSON === 'function' ? given.toJSON() : given
    const headers = {}
    for (const [key, value] of Object.entries(raw)) {
      const name = key.toLowerCase()
      // A list of values is sent as one header, so it is read as one.
      if (Array.isArray(value))
        headers[name] = value.join(name === 'cookie' ? '; ' : ', ')
      else if (
        value !== undefined &&
        value !== null &&
        value !== false &&
        typeof value !== 'object'
      )
        headers[name] = String(value)
    }
    // Basic auth is credentials, whatever the header's value would be.
    if (config.auth) headers.authorization = 'Basic'
    // The base URL of this request, which may not be the instance's.
    const { baseURL, allowAbsoluteUrls } = config
    const path = axios.getUri({
      url: config.url,
      params: config.params,
      paramsSerializer: config.paramsSerializer,
      baseURL,
      allowAbsoluteUrls,
    })
    // An older Axios leaves the base URL out of getUri().
    const absolute = /^[a-z][a-z\d+.-]*:\/\//i.test(path) || !baseURL
    const url = absolute
      ? path
      : `${String(baseURL).replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`

    let sent
    const send = async () => {
      sent = await inner(config)
      return { status: sent.status, headers: sent.headers, body: sent.data }
    }
    const request = { method: 'GET', url, headers }
    const answer = await cachedRequest(
      { ...options, area: area || 'content' },
      request,
      send,
      { bypass },
    )
    if (sent) return Object.assign(sent, { entry: answer.entry })
    return {
      data: answer.body,
      status: 200,
      statusText: 'OK',
      headers: answer.headers,
      config,
      entry: answer.entry,
    }
  }
  adapter.druxtCache = true
  axios.defaults.adapter = adapter
  return true
}
