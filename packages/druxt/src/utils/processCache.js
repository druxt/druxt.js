/* global globalThis */
// Process-wide cache for server-side responses to requests that carry no credentials.
// Held on globalThis so every copy of this module in the process shares one cache.
const SCOPES = Symbol.for('druxt.processCache')
const scopes = globalThis[SCOPES] || (globalThis[SCOPES] = new Map())

// Moves on each clear, so a write from a request that was in flight at the time
// is refused. Shared like the scopes, so every copy of the module agrees.
const GENERATION = Symbol.for('druxt.processCacheGeneration')
const generation = globalThis[GENERATION] || (globalThis[GENERATION] = { value: 0 })

/**
 * The process cache's generation, which moves on each clear.
 *
 * Take it as a request starts and pass it to a handle's `set()`, so the value is dropped when a clear came while the
 * request was in flight. It is there whether or not the cache may be used when the request starts.
 *
 * @returns {number}
 */
export const processCacheGeneration = () => generation.value

// Numbers requests in the order they start, shared like the scopes so every
// copy of the module counts on one sequence.
const SEQUENCE = Symbol.for('druxt.processCacheSequence')
const sequence = globalThis[SEQUENCE] || (globalThis[SEQUENCE] = { value: 0 })

/**
 * The next number in the order requests start in, unique within the process.
 *
 * @returns {number}
 */
export const nextRequest = () => ++sequence.value

// The running size of a consumer's entries, held on its map of entries.
const SIZE = Symbol.for('druxt.processCacheSize')

// The key of a record stored on each scope's map of consumers. The record
// lists every entry in the scope, least recently used first, and their total
// size. It also tracks when to check for expired entries: the number of writes
// since the last check, and the earliest time at which an entry can expire.
const ORDER = Symbol.for('druxt.processCacheOrder')

/**
 * The maximum number of partitions in a cache scope. Each consumer has one
 * partition. Adding a partition beyond this limit evicts the least recently
 * used partition and all of its entries.
 */
export const MAX_PARTITIONS = 32

// Returns a scope's map of consumers. Creates the map, and the record of the
// order of its entries, when the scope is new.
const scopeOf = (scope) => {
  if (!scopes.has(scope)) scopes.set(scope, new Map())
  const consumers = scopes.get(scope)
  if (!consumers[ORDER]) consumers[ORDER] = { entries: new Map(), size: 0, writes: 0 }
  return consumers
}

// Removes an entry from its scope. Also removes the consumer's partition when
// that was its last entry.
const drop = (consumers, entry) => {
  const order = consumers[ORDER]
  if (!order.entries.delete(entry)) return
  order.size -= entry.size
  const entries = consumers.get(entry.consumer)
  if (!entries || entries.get(entry.key) !== entry) return
  entries.delete(entry.key)
  entries[SIZE] = (entries[SIZE] || 0) - entry.size
  if (!entries.size) consumers.delete(entry.consumer)
}

/**
 * The size of a string in UTF-8 bytes.
 *
 * Counted from its UTF-16 code units rather than with Buffer, which webpack
 * would otherwise polyfill into the browser bundle this file is part of.
 *
 * @param {string} text - The text to measure.
 *
 * @returns {number} Bytes.
 */
export const byteSize = (text) => {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    // A high surrogate and the low one after it are one four-byte character.
    else if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

// The size a value counts for against `maxSize`, as the bytes of its JSON.
const jsonSize = (value) => {
  try {
    return byteSize(typeof value === 'string' ? value : JSON.stringify(value) || '')
  } catch (err) {
    return 0
  }
}

// Axios instances seen sending credentials, instances a response has passed the watch on, and the patterns watched
// on each.
const credentialed = new WeakSet()
const seen = new WeakSet()
const watched = new WeakMap()

// Where the code runs. Tests replace isServer, as jsdom always has a window.
export const runtime = { isServer: () => typeof window === 'undefined' }

// Drupal names its session cookie SESS or SSESS plus a hash.
const DRUPAL_SESSION_COOKIE = 'S?SESS[0-9a-f]+'

// The consumers module varies every response by X-Consumer-ID, so a client
// sending one keeps entries of its own within a scope.
const consumerId = (axios) => {
  const headers = ((axios || {}).defaults || {}).headers || {}
  for (const set of [headers, headers.common, headers.get]) {
    const match = Object.entries(set || {}).find(([name]) => name.toLowerCase() === 'x-consumer-id')
    if (match && match[1]) return String(match[1])
  }
  return ''
}

// Headers whose values HTTP compares without regard to case, and where spacing
// in a list has no meaning. `Accept` is not included, because a media type's
// parameter can be case-sensitive and can be quoted.
const CASE_INSENSITIVE_HEADERS = ['accept-charset', 'accept-encoding', 'accept-language']

// Returns the part of a partition key that comes from `cache.vary`: the value
// the client sends for each listed header. A client that sends none of the
// listed headers gets an empty string, and shares its consumer's partition.
//
// The values are read from the headers a GET request would be sent with. The
// instance's defaults are merged the way Axios merges them, which means a
// header that a GET override turns off counts as not sent. The request
// interceptors and the request transforms then run on them, as in Axios.
//
// Header names match in any case, and an array value is joined into one
// string. Values are compared as sent, because a backend may treat `Blue` and
// `blue` differently. The exception is the headers HTTP compares without case.
//
// Returns `null` when the sent value is unknown. That happens when an
// interceptor can't be run, when a transform throws, and when two versions of
// Axios would send different values for a listed header.
const varyKey = (vary, probe) => {
  if (!vary || !vary.length) return ''
  const { config, skipped, initial, layer } = probe()
  if (skipped) return null
  const sent = (config || {}).headers || {}
  // Axios calls each transform with the config as `this`. It passes the
  // headers, and the data that the previous transform returned.
  let data = (config || {}).data
  for (const transform of [].concat((config || {}).transformRequest || [])) {
    if (typeof transform !== 'function') continue
    try {
      data = transform.call(config, data, sent)
    } catch {
      return null
    }
  }
  const UNCERTAIN = {}
  // The headers were copied. An array is compared by its values, because a
  // copy is never the same object as the original.
  const same = (a, b) => a === b || (Array.isArray(a) && Array.isArray(b) && JSON.stringify(a) === JSON.stringify(b))
  // Reads a header's value from a map, matching its name in any case. An
  // object value is a per-method map, and is skipped. A name spelt two ways
  // with two different values gives UNCERTAIN, because Axios 1 sends the later
  // value and the browser adapter of Axios 0.x sends both.
  const read = (map, name) => {
    const matches = Object.entries(map || {}).filter(([key, item]) => key.toLowerCase() === name && (Array.isArray(item) || typeof item !== 'object' || item === null))
    if (matches.some(([, item]) => !same(item, matches[0][1]))) return UNCERTAIN
    return matches.length ? matches[0][1] : undefined
  }
  // Works out the value a header is sent with. The probe starts with the
  // defaults flattened to the top level, which is how Axios 1 passes them to
  // an interceptor. Axios 0.x passes the `common` and GET maps instead, and
  // merges them in as the request leaves. The cases are:
  // - The top-level value changed. That value is sent. If it was deleted
  //   while a map still has a value, Axios 0.x would send the map's value,
  //   and the result is UNCERTAIN.
  // - The top-level value is unchanged and a map value changed. With no
  //   top-level value, the map value is sent. Otherwise the result is
  //   UNCERTAIN: the top-level value may be the probe's own copy, or the
  //   interceptor may have written the same value itself.
  // - Neither changed. The top-level value is sent.
  const effective = (name) => {
    const top = read(sent, name)
    const maps = [[read(layer, name), read(layer, name)], [read(sent.common, name), read((initial || {}).common, name)]]
    if (top === UNCERTAIN || maps.some(([value]) => value === UNCERTAIN)) return UNCERTAIN
    if (!same(top, read(initial, name))) {
      const held = maps.some(([value]) => value !== undefined && value !== false && value !== null)
      return top === undefined && held ? UNCERTAIN : top
    }
    for (const [value, before] of maps) {
      if (!same(value, before)) return top === undefined ? value : UNCERTAIN
    }
    return top
  }
  const values = vary.map((name) => String(name).toLowerCase()).sort().map((name) => [name, effective(name)])
  if (values.some(([, value]) => value === UNCERTAIN)) return null
  return variantOf(values)
}

// Formats listed headers and their values as the text used in a partition key.
const variantOf = (values) => values
  .map(([name, raw]) => {
    if (raw === undefined || raw === false || raw === null) return ''
    const value = String(Array.isArray(raw) ? raw.join(', ') : raw).trim()
    if (!CASE_INSENSITIVE_HEADERS.includes(name)) return `\n${name}: ${value}`
    return `\n${name}: ${value.toLowerCase().replace(/\s+/g, ' ').replace(/\s*([,;=])\s*/g, '$1')}`
  })
  .join('')

/**
 * Returns the values a request is expected to send for the headers a site
 * lists in `cache.vary`. A cache partition is keyed by these values. Call it
 * as the request starts, and compare the result with `sentVariant()` of the
 * response.
 *
 * @param {object} axios - The Axios instance.
 * @param {string[]} [vary] - The headers the site lists in `cache.vary`.
 * @param {string} [url] - The URL of the request about to be made.
 * @param {object} [request] - The request's own options, which an interceptor may read.
 *
 * @returns {?string} The values. An empty string in a browser or when no header is listed, and `null` when the values are unknown.
 */
export const requestVariant = (axios, vary, url, request) => runtime.isServer() ? varyKey(vary, () => probeRequest(axios, url, request)) : ''

/**
 * Returns the values a request was sent with for the headers a site lists in
 * `cache.vary`. They are read from the request config on the response.
 *
 * An interceptor may set a header differently each time it runs, and a request
 * can then be sent with a different value from the one the lookup expected.
 * Such a response doesn't belong in the partition the lookup used, and must
 * not be stored.
 *
 * @param {object} config - The request config from a response.
 * @param {string[]} [vary] - The headers the site lists in `cache.vary`.
 *
 * @returns {?string} The values, in the same form as `requestVariant()`, or `null` when they are unknown.
 */
export const sentVariant = (config, vary) => {
  if (!runtime.isServer() || !vary || !vary.length) return ''
  let headers = (config || {}).headers
  if (!headers || typeof headers !== 'object') return null
  // Axios 1 keeps headers in an AxiosHeaders object.
  if (typeof headers.toJSON === 'function') headers = headers.toJSON()
  const values = []
  for (const name of vary.map((item) => String(item).toLowerCase()).sort()) {
    const matches = Object.entries(headers || {}).filter(([key, item]) => key.toLowerCase() === name && (Array.isArray(item) || typeof item !== 'object' || item === null))
    // When a name is spelt two ways with two different values, either one
    // could have been sent.
    if (matches.some(([, item]) => JSON.stringify(item) !== JSON.stringify(matches[0][1]))) return null
    values.push([name, matches.length ? matches[0][1] : undefined])
  }
  return variantOf(values)
}

const headersHaveCredentials = (headers, sessionCookie) => {
  const session = new RegExp(`(?:^|;\\s*)(?:${sessionCookie})=`, 'i')
  return Object.entries(headers || {}).some(([name, raw]) => {
    // Axios takes an array for a value; other objects are the per-method maps.
    const value = Array.isArray(raw) ? raw.join('; ') : raw
    if (!value || typeof value === 'object') return false
    const header = name.toLowerCase()
    // An Origin counts too: Drupal varies by it, and the cache key holds none.
    return header === 'authorization' || header === 'origin' || (header === 'cookie' && session.test(String(value)))
  })
}

/**
 * Whether a request config, as sent, carries credentials, or an Origin the
 * cache key cannot tell apart.
 *
 * @param {object} config - The Axios request config.
 * @param {string} [sessionCookie] - A pattern for the session cookie name.
 *
 * @returns {boolean}
 */
export const configHasCredentials = (config, sessionCookie = DRUPAL_SESSION_COOKIE) => {
  if (!config) return false
  if (config.auth) return true
  const headers = config.headers || {}
  return headersHaveCredentials(headers, sessionCookie) ||
    headersHaveCredentials(headers.common, sessionCookie) ||
    headersHaveCredentials(headers.get, sessionCookie)
}

/**
 * Whether an Axios instance sends credentials, or an Origin, with its requests.
 *
 * True when its defaults hold credentials, or when a watched request was seen
 * leaving with credentials that an interceptor added.
 *
 * @param {object} axios - The Axios instance.
 * @param {string} [sessionCookie] - A pattern for the session cookie name.
 * @param {string} [url] - The URL of the request about to be made, which an interceptor may look at.
 *
 * @returns {boolean}
 */
export const hasCredentials = (axios, sessionCookie = DRUPAL_SESSION_COOKIE, url = '') => {
  if (!axios) return false
  if (credentialed.has(axios)) return true
  return configHasCredentials(axios.defaults, sessionCookie) || probeInterceptors(axios, sessionCookie, url).credentials
}

/**
 * Whether the cache may be used for a request on an instance. The instance mustn't send credentials, as
 * `hasCredentials` reads them. Nor may it have a request interceptor the probe passes over, such as an async one,
 * until a response has passed the watch on the instance. That response shows the request as it went out. The
 * interceptors run once.
 *
 * Once a response has passed, a request to another URL may be answered from the cache, so no request goes out for
 * the watch to see. An interceptor the probe passes over is taken to add the same credentials to every request on
 * the instance. One that adds them for some URLs only must add them synchronously, where the probe sees them.
 *
 * @param {object} axios - The Axios instance.
 * @param {string} sessionCookie - A pattern for the session cookie name.
 * @param {Function} probe - Returns the result of `probeRequest()` for the request about to be made.
 *
 * @returns {boolean}
 * @private
 */
const anonymous = (axios, sessionCookie = DRUPAL_SESSION_COOKIE, probe) => {
  if (!axios) return true
  if (credentialed.has(axios) || configHasCredentials(axios.defaults, sessionCookie)) return false
  const manager = (axios.interceptors || {}).request
  if (!manager || typeof manager.forEach !== 'function') return true
  const { config, skipped } = probe()
  return !configHasCredentials(config, sessionCookie) && !(skipped && !seen.has(axios))
}

/** Marks a probe config, so an interceptor can tell it from a request. */
const PROBE = Symbol.for('druxt.processCache.probe')

/**
 * Whether a request config is the process cache's probe rather than a request.
 *
 * An interceptor with side effects, such as logging, can leave a probe alone.
 *
 * @param {object} config - The Axios request config.
 *
 * @returns {boolean}
 */
export const isProbe = (config) => !!(config && config[PROBE])

// A copy of plain objects and arrays, so the probe cannot change the defaults.
// Anything else, such as a function or an agent, is shared as it is.
const copy = (value) => {
  if (Array.isArray(value)) return value.map(copy)
  if (!value || typeof value !== 'object' || Object.getPrototypeOf(value) !== Object.prototype) return value
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, copy(item)]))
}

// The headers a GET request starts with, as Axios 1 hands them to its
// interceptors. GET headers win over common ones, and the instance's own
// headers win over both. The per-method maps go, apart from the common one,
// which Axios 0.x hands to interceptors as it is.
const METHODS = ['delete', 'get', 'head', 'post', 'put', 'patch', 'options']
const flattenHeaders = (headers) => {
  const own = Object.fromEntries(Object.entries(headers).filter(([name]) => name !== 'common' && !METHODS.includes(name)))
  // Names are merged without regard to case, as AxiosHeaders sets them: a
  // name keeps its first spelling, and a false value is not replaced by a
  // name spelt another way.
  const flat = {}
  for (const layer of [headers.common, headers.get, own]) {
    for (const [name, value] of Object.entries(layer || {})) {
      const key = Object.keys(flat).find((item) => item.toLowerCase() === name.toLowerCase())
      if (key === undefined || key === name) flat[name] = value
      else if (flat[key] !== false) flat[key] = value
    }
  }
  if (headers.common && typeof headers.common === 'object') flat.common = headers.common
  return flat
}

// The probe's headers, with the methods of Axios 1's AxiosHeaders for an
// interceptor that uses them. The methods are not enumerable, so the headers
// still read as a plain object. Names are matched without regard to case.
const probeHeaders = (headers) => {
  const find = (name) => Object.keys(headers).find((key) => key.toLowerCase() === String(name).toLowerCase())
  const methods = {
    // As AxiosHeaders does: `false` turns the header off, and a header that
    // is off stays off unless `rewrite` is true.
    set(name, value, rewrite) {
      if (name && typeof name === 'object') {
        for (const [key, item] of Object.entries(name)) methods.set(key, item, value)
      } else if (value !== undefined) {
        const key = find(name)
        if (key && headers[key] === false && rewrite !== true) return headers
        if (key && key !== name) delete headers[key]
        headers[name] = value
      }
      return headers
    },
    get: (name) => { const key = find(name); return key ? headers[key] : undefined },
    has: (name) => !!find(name),
    delete: (name) => { const key = find(name); if (key) delete headers[key]; return !!key },
    toJSON: () => ({ ...headers }),
  }
  for (const name of ['Authorization', 'Content-Type', 'Accept']) {
    const suffix = name.replace('-', '')
    methods[`set${suffix}`] = (value) => methods.set(name, value)
    methods[`get${suffix}`] = () => methods.get(name)
    methods[`has${suffix}`] = () => methods.has(name)
  }
  for (const [name, fn] of Object.entries(methods)) {
    Object.defineProperty(headers, name, { value: fn, enumerable: false, configurable: true, writable: true })
  }
  return headers
}

/**
 * Whether an instance's request interceptors add credentials to a request.
 *
 * Runs them on a copy of the defaults, with the request's URL, as Axios does:
 * each `runWhen` is asked first, on the config as it starts and in the order
 * the interceptors were added, and those it does not refuse run last added
 * first.
 *
 * The probe can't tell what an async function, a returned promise or a throw
 * would add, so it passes over each of those and goes on with the config it
 * has, and says it did. An async function is never called, as running it may
 * send requests of its own. Only the response-side watch sees what they add,
 * so the cache is withheld from the instance until a response has passed it.
 *
 * Counting them as credentials would turn the cache off for every visitor on a
 * site using @nuxtjs/auth-next, which adds an async interceptor to refresh
 * tokens whether or not anyone is signed in. Its token goes on the defaults.
 *
 * @param {object} axios - The Axios instance.
 * @param {string} sessionCookie - A pattern for the session cookie name.
 * @param {string} url - The URL of the request about to be made.
 *
 * @returns {{credentials: boolean, skipped: boolean}} Whether they add credentials, and whether any was passed over.
 * @private
 */
const probeInterceptors = (axios, sessionCookie, url) => {
  const manager = ((axios || {}).interceptors || {}).request
  if (!manager || typeof manager.forEach !== 'function') return { credentials: false, skipped: false }
  const { config, skipped } = probeRequest(axios, url)
  return { credentials: configHasCredentials(config, sessionCookie), skipped }
}

/**
 * Builds the config a GET request would be sent with, as far as the probe can
 * work out. It starts from the instance's defaults, flattened the way Axios
 * flattens them, and runs the request interceptors on them.
 *
 * @param {object} axios - The Axios instance.
 * @param {string} url - The URL of the request about to be made.
 * @param {object} [request] - The request's own options, such as a timeout, which an interceptor may read.
 *
 * @returns {{config: object, skipped: boolean, initial: object, layer: object}} The config, whether an interceptor was skipped, the headers as they were before the interceptors ran, and the instance's GET defaults. The config lacks the changes of a skipped interceptor.
 * @private
 */
const probeRequest = (axios, url, request = {}) => {
  const defaults = copy({ ...((axios || {}).defaults || {}) })
  // Own properties only, so headers held in a class are copied too.
  const headers = probeHeaders(flattenHeaders(copy({ ...(((axios || {}).defaults || {}).headers || {}) })))
  // A copy of the headers before any interceptor runs. Comparing against it
  // shows what an interceptor changed.
  const initial = copy({ ...headers })
  // The GET defaults. Axios 0.x merges them in as the request leaves, after
  // the interceptors. They can't be kept on the probe's headers, because
  // `get` is a method of the headers class there.
  const layer = copy({ ...((((axios || {}).defaults || {}).headers || {}).get || {}) })
  let config = { ...defaults, ...copy({ ...request }), headers, method: 'get', url, [PROBE]: true }
  let skipped = false
  const manager = ((axios || {}).interceptors || {}).request
  if (!manager || typeof manager.forEach !== 'function') return { config, skipped, initial, layer }

  const handlers = []
  manager.forEach((handler) => {
    if (!handler || typeof handler.fulfilled !== 'function') return
    if (typeof handler.runWhen === 'function') {
      // A predicate that throws here is kept, so the probe never fails a request.
      let refused = false
      try {
        refused = handler.runWhen(config) === false
      } catch {
        refused = false
      }
      if (refused) return
    }
    handlers.unshift(handler)
  })

  for (const { fulfilled } of handlers) {
    if (fulfilled.constructor && fulfilled.constructor.name === 'AsyncFunction') {
      skipped = true
      continue
    }
    let next
    try {
      next = fulfilled(config)
    } catch {
      skipped = true
      continue
    }
    if (next && typeof next.then === 'function') {
      next.then(undefined, () => {})
      skipped = true
      continue
    }
    if (next) config = next
  }
  return { config, skipped, initial, layer }
}

/**
 * Watch an Axios instance for credentials added while a request is sent.
 *
 * A request interceptor can add an Authorization header that the defaults
 * never show. The response holds the config as sent, so the instance is
 * marked there and the cache is withheld from it from then on.
 *
 * Clients sharing an instance may each configure a different session cookie.
 * One interceptor is registered, against every pattern registered on the
 * instance, so a cookie only the second client would recognise is still seen.
 * A pattern registered after a response makes the instance unseen again, until a
 * response has been checked against it.
 *
 * @param {object} axios - The Axios instance.
 * @param {string} [sessionCookie] - A pattern for the session cookie name.
 */
export const watchCredentials = (axios, sessionCookie = DRUPAL_SESSION_COOKIE) => {
  const interceptors = ((axios || {}).interceptors || {}).response
  if (!interceptors || typeof interceptors.use !== 'function') return

  const registered = watched.get(axios)
  if (registered) {
    // No response has been checked against a new pattern, so the instance is unseen again.
    if (!registered.has(sessionCookie)) seen.delete(axios)
    registered.add(sessionCookie)
    return
  }
  const patterns = new Set([sessionCookie])
  watched.set(axios, patterns)

  // `sent` only for a request that went out. A request interceptor's rejection reaches the error handler with
  // the config it was given, before anything is sent, so it shows credentials but not the request as sent.
  const mark = (config, sent) => {
    if (config && sent) seen.add(axios)
    for (const pattern of patterns) {
      if (configHasCredentials(config, pattern)) {
        credentialed.add(axios)
        return
      }
    }
  }
  interceptors.use(
    (response) => { mark((response || {}).config, true); return response },
    // Axios gives an error `request` once the request is sent, and `response` once it is answered.
    (error) => { mark((error || {}).config, !!(error && (error.request || error.response))); return Promise.reject(error) }
  )
}

/**
 * How long a shared cache may keep a response, from its headers.
 *
 * Follows Cache-Control as a shared cache must: `private`, `no-store` or
 * `no-cache` forbid storing, `s-maxage` wins over `max-age`, time already spent
 * in a cache in front of Drupal (`Age`) is taken off, and no directive means 0.
 * A `Vary` on any request header other than `Cookie`, `X-Consumer-ID`,
 * `Accept-Encoding`, `Origin` or one the site lists in `cache.vary` also
 * forbids storing, because the cache key has no part that separates the
 * variants.
 *
 * @param {object} [headers] - The response headers.
 * @param {string[]} [vary] - The request headers listed in `cache.vary`. The cache stores a separate entry for each value of them.
 *
 * @returns {number} Seconds the response may be kept, 0 when it may not.
 */
export const parseCacheLifetime = (headers, vary = []) => {
  // Every key that names the header, whatever its case, joined as a list header is.
  const header = (name) => Object.entries(headers || {})
    .filter(([key]) => key.toLowerCase() === name)
    .map(([, value]) => String(value))
    .join(', ')

  const directives = header('cache-control').toLowerCase().split(',').map((d) => d.trim())
  if (directives.some((d) => ['private', 'no-store', 'no-cache'].includes(d))) return 0

  // The cache is keyed by URL alone, so a response that varies by a header the
  // visitor's browser sends, such as Accept-Language, cannot be stored. A
  // header the site's own client sends the same way on every request tells no
  // variants apart, and Drupal names four of those on cacheable responses:
  // Cookie, which its own page cache also ignores without a session;
  // X-Consumer-ID, which no browser sets and which keys a client's own entries;
  // Accept-Encoding, harmless since the decoded document is what is stored; and
  // Origin, which Drupal's CORS adds whenever it is on and which the site's
  // server does not send, so every answer is the one for no origin. A client
  // that does send one doesn't use the cache at all (see hasCredentials). The
  // cache stores a separate entry for each value of a header the site lists in
  // `cache.vary`, which makes a response that varies by it safe to store.
  const kept = ['cookie', 'x-consumer-id', 'accept-encoding', 'origin', ...vary.map((name) => String(name).toLowerCase())]
  const varies = header('vary').toLowerCase().split(',').map((v) => v.trim()).filter(Boolean)
  // `Vary: *` means the response varies by every header. No later request can
  // match it, whatever the site lists.
  if (varies.some((v) => v === '*' || !kept.includes(v))) return 0

  const seconds = (name) => {
    const directive = directives.find((d) => d.startsWith(`${name}=`))
    // The whole value must be digits: parseInt would read 300 from `300abc`.
    const value = directive ? directive.slice(name.length + 1) : ''
    return /^\d+$/.test(value) ? Number(value) : NaN
  }
  // A present but unusable s-maxage means stale, not "use max-age instead".
  const lifetime = directives.some((d) => d.startsWith('s-maxage=')) ? seconds('s-maxage') : seconds('max-age')
  if (Number.isNaN(lifetime)) return 0

  // Age already spent in a cache in front of Drupal, from the Age header
  // alone. Drupal's own page cache serves a stored response with its original
  // Date and no Age, so an age read from Date would leave nothing to keep
  // once that entry is five minutes old.
  const age = parseInt(header('age'), 10) || 0
  return Math.max(0, lifetime - age)
}

/**
 * Get the process cache for a scope.
 *
 * Returns null in a browser, when the Axios instance sends credentials, and
 * when an interceptor the probe can't run may add them, until a response has
 * shown that it doesn't. An
 * entry with no lifetime, such as a response Drupal marks `no-cache`, is never
 * stored. Each entry lives for the lifetime it is stored with, which comes from
 * the response's Cache-Control.
 * Store a value only after its request has resolved, and ask for the cache
 * again at that point: the request may have shown the instance to be credentialed.
 *
 * @param {string} scope - The cache scope, e.g. 'index'.
 * @param {object} options - The cache options.
 * @param {object} options.axios - The Axios instance the request uses.
 * @param {number} [options.ttl] - Seconds an entry may live at most. It shortens a lifetime, never extends one, and 0 keeps nothing.
 * @param {string} [options.sessionCookie] - A pattern for the session cookie name.
 * @param {number} [options.maxSize] - The maximum size of the scope, across all of its consumers, in bytes of stored JSON. When the scope is over it, expired entries are evicted first, then the least recently used entries of any consumer. A value larger than the whole limit is not stored.
 * @param {Function} [options.sizeOf] - Measures a value for `maxSize`. The bytes of its JSON by default.
 * @param {string} [options.url] - The URL of the request the cache is asked for, which the request interceptors are probed with.
 * @param {string[]} [options.vary] - Request headers that change Drupal's answer, such as `Accept-Language`. Entries are stored separately for each value a client sends for them, as they are for each consumer.
 * @param {object} [options.request] - The request's own options, such as a timeout, which a request interceptor may read.
 * @param {string} [options.partition] - The `partition` of the handle that was taken as the request started. Pass it when taking a second handle after the request has resolved.
 *
 * @returns {?{get: Function, set: Function, partition: string}} The cache, or `null` when it must not be used.
 */
export const processCache = (scope, { axios, ttl, sessionCookie, maxSize, sizeOf = jsonSize, url, vary, partition: given, request } = {}) => {
  if (!runtime.isServer()) return null
  // The interceptors run once for a lookup. The credentials and the listed
  // headers are read from the same run, as a second run may differ.
  let probed
  const probe = () => probed || (probed = probeRequest(axios, url, request))
  if (!anonymous(axios, sessionCookie, probe)) return null

  // A partition is named after the client's consumer ID and the values it
  // sends for the headers in `vary`. A handle taken after a request has
  // resolved is passed the partition the request started in, because the
  // instance's headers may have changed in the meantime.
  let consumer = given
  let variant
  if (consumer === undefined) {
    variant = varyKey(vary, probe)
    if (variant === null) return null
    consumer = consumerId(axios) + variant
  }
  const consumers = scopeOf(scope)
  const order = consumers[ORDER]
  // Returns this consumer's map of entries, and marks it as the most recently
  // used partition in the scope. With `create`, a consumer that has no
  // partition yet gets one. That evicts the least recently used partitions,
  // and their entries, to stay within MAX_PARTITIONS. Without `create`, such a
  // consumer gets undefined and the scope doesn't change, which is how a read
  // that misses avoids adding a partition.
  const partition = (create) => {
    const held = consumers.get(consumer)
    if (!held && !create) return undefined
    const entries = held || new Map()
    // A Map iterates in insertion order. Deleting the consumer here and adding
    // it again below moves it to the end, which leaves the least recently used
    // partition first.
    consumers.delete(consumer)
    if (!held) {
      for (const [key, evicted] of consumers) {
        if (consumers.size < MAX_PARTITIONS) break
        for (const entry of evicted.values()) drop(consumers, entry)
        consumers.delete(key)
      }
    }
    consumers.set(consumer, entries)
    return entries
  }
  // A ttl caps what may be kept, so 0 keeps nothing; without one, Drupal's lifetime stands.
  const cap = (seconds) => (typeof ttl === 'number' ? Math.min(seconds, ttl) : seconds)
  const taken = generation.value

  const expired = (entry, now = Date.now()) => now - entry.created >= entry.seconds * 1000
  const bounded = typeof maxSize === 'number'
  // Evicts entries until the scope is within `maxSize`. Expired entries are
  // evicted first, then the least recently used entries of any consumer.
  // Checking for expired entries reads every entry in the scope. The check
  // only runs once `order.expires` has passed, which is the earliest time at
  // which an entry can expire. A scope that another copy of this module has
  // written to has no `order.expires`. That scope is checked after as many
  // writes as it has entries.
  const bound = () => {
    if (!bounded || order.size <= maxSize) return
    const now = Date.now()
    if (order.expires === undefined ? order.writes >= order.entries.size : now >= order.expires) {
      order.writes = 0
      order.expires = Infinity
      for (const entry of [...order.entries.keys()]) {
        if (expired(entry, now)) drop(consumers, entry)
        else order.expires = Math.min(order.expires, entry.created + entry.seconds * 1000)
      }
    }
    for (const entry of order.entries.keys()) {
      if (order.size <= maxSize) break
      drop(consumers, entry)
    }
  }

  return {
    // The generation this handle was taken at. Compare a handle taken after a
    // request resolves against one taken before it started: a difference means
    // the cache was cleared while the request was in flight.
    generation: taken,

    // The partition this handle reads from and writes to. Pass it when taking
    // a second handle after the request has resolved.
    partition: consumer,

    // The values of the listed headers the lookup expects the request to be
    // sent with. Compare them with `sentVariant()` of the response before
    // storing it. Undefined on a handle that was passed its partition.
    variant,

    // The reader's cap applies too, so a shorter ttl never serves an older entry.
    get(key) {
      const entries = partition(false)
      const entry = entries && entries.get(key)
      if (!entry) return undefined
      // Past its own lifetime the entry is no use to any reader, so it goes.
      if (expired(entry)) {
        drop(consumers, entry)
        return undefined
      }
      if (Date.now() - entry.created >= cap(entry.seconds) * 1000) return undefined
      // A Map iterates in insertion order. Moving the entry that was read to
      // the end leaves the least recently used entry first.
      order.entries.delete(entry)
      order.entries.set(entry, true)
      return entry.value
    },

    /**
     * Store a value, unless a clear has happened since this handle was taken.
     *
     * A value that may not be kept also removes what an earlier response
     * stored under the key, so the cache follows Drupal's latest answer.
     *
     * @param {string} key - The cache key.
     * @param {*} value - The value to store.
     * @param {number} seconds - Seconds the value may be kept.
     * @param {number} [since] - A generation the value was fetched at. The value is dropped when a clear has happened since.
     *
     * @returns {*} The value, stored or not.
     */
    set(key, value, seconds, since) {
      if (since !== undefined && since !== generation.value) return value
      const earlier = (consumers.get(consumer) || new Map()).get(key)
      if (earlier) drop(consumers, earlier)
      // Not `<= 0`, which a lifetime that is not a number would pass.
      if (!(cap(seconds) > 0)) return value
      const size = sizeOf(value)
      // A value larger than the whole limit can never fit, and making room for
      // it would evict every other entry. It is not stored. The check comes
      // before `partition(true)`, which means a rejected value doesn't add a
      // partition.
      if (bounded && size > maxSize) return value
      const entries = partition(true)
      const entry = { value, seconds: cap(seconds), created: Date.now(), size, key, consumer }
      entries.set(key, entry)
      entries[SIZE] = (entries[SIZE] || 0) + size
      order.entries.set(entry, true)
      order.size += size
      order.writes += 1
      // `order.expires` is only reliable when this copy of the module has seen
      // every entry in the scope. Otherwise it is left undefined, and `bound()`
      // counts writes instead.
      if (order.expires !== undefined || order.entries.size === 1) {
        order.expires = Math.min(order.expires === undefined ? Infinity : order.expires, entry.created + entry.seconds * 1000)
      }
      bound()
      return value
    },
  }
}

/**
 * Empty the process cache.
 *
 * @param {string} [scope] - The scope to empty. All scopes when omitted.
 */
export const resetProcessCache = (scope) => {
  if (scope) scopes.delete(scope)
  else scopes.clear()
  generation.value += 1
}
