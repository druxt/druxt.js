// What a request's headers and a response's headers say about caching: whether a request carries credentials, and how
// long a shared cache may keep a response.

// Drupal names its session cookie `SESS` or `SSESS`, followed by a hash.
const DRUPAL_SESSION_COOKIE = 'S?SESS[0-9a-f]+'

// Druxt's own token cookies, which the site's server sets when it holds the session. They are credentials whatever
// the site's session cookie is named. So a `sessionCookie` pattern adds to them, and never replaces them.
export const DRUXT_TOKEN_COOKIE = 'druxt\\.auth\\.(?:access|refresh)_token'

type HeaderSet = Record<string, unknown> | Headers | undefined

/** Gets headers as a plain object, from a record or a Fetch `Headers`. */
const plain = (headers: unknown): Record<string, unknown> => {
  if (typeof Headers !== 'undefined' && headers instanceof Headers) return Object.fromEntries(headers.entries())
  return (headers && typeof headers === 'object' ? headers : {}) as Record<string, unknown>
}

/**
 * Whether headers carry credentials.
 *
 * Credentials are an `Authorization` header, or a cookie that holds a session or one of Druxt's tokens. An `Origin`
 * header counts too, because Drupal varies its answer by it and the cache key holds no origin.
 *
 * @param headers - The request headers.
 * @param sessionCookie - A pattern for the session cookie's name. Druxt's token cookies count whatever it is.
 */
export const headersHaveCredentials = (headers: HeaderSet, sessionCookie = DRUPAL_SESSION_COOKIE): boolean => {
  const session = new RegExp(`(?:^|;\\s*)(?:${sessionCookie}|${DRUXT_TOKEN_COOKIE})=`, 'i')
  return Object.entries(plain(headers)).some(([name, raw]) => {
    // A header object such as Node's may hold an array as a value.
    const value = Array.isArray(raw) ? raw.join('; ') : raw
    if (!value || typeof value === 'object') return false
    const header = name.toLowerCase()
    return header === 'authorization' || header === 'origin' || (header === 'cookie' && session.test(String(value)))
  })
}

/**
 * Gets how long a shared cache may keep a response, from its headers.
 *
 * It follows `Cache-Control` as a shared cache must:
 *
 * - `private`, `no-store` or `no-cache` forbids storing.
 * - `s-maxage` wins over `max-age`.
 * - Time already spent in a cache in front of Drupal, the `Age` header, is taken off.
 * - No directive means 0.
 *
 * A `Vary` on a request header also forbids storing, because the cache key holds nothing that tells the variants
 * apart. `Cookie`, `X-Consumer-ID`, `Accept-Encoding` and `Origin` are the exceptions.
 *
 * @param headers - The response headers.
 * @returns The seconds the response may be kept. 0 when it may not be kept.
 */
export const parseCacheLifetime = (headers?: unknown): number => {
  // Every key that names the header, whatever its case, joined as a list header is.
  const header = (name: string) => Object.entries(plain(headers))
    .filter(([key]) => key.toLowerCase() === name)
    .map(([, value]) => String(value))
    .join(', ')

  const directives = header('cache-control').toLowerCase().split(',').map((d) => d.trim())
  if (directives.some((d) => ['private', 'no-store', 'no-cache'].includes(d))) return 0

  // The cache is keyed by URL alone. So a response that varies by a header the visitor's browser sends, such as
  // `Accept-Language`, cannot be stored.
  //
  // Four headers tell no variants apart, because the site's own client sends each the same way on every request.
  // Drupal names them on cacheable responses:
  //
  // - `Cookie`: Drupal's own page cache ignores it too when there is no session.
  // - `X-Consumer-ID`: no browser sets it, and it already keys a client's own entries.
  // - `Accept-Encoding`: the decoded document is what is stored.
  // - `Origin`: Drupal's CORS adds it whenever CORS is on. The site's server never sends an `Origin`, so every
  //   answer is the one for no origin.
  const vary = header('vary').toLowerCase().split(',').map((v) => v.trim()).filter(Boolean)
  if (vary.some((v) => !['cookie', 'x-consumer-id', 'accept-encoding', 'origin'].includes(v))) return 0

  const seconds = (name: string) => {
    const directive = directives.find((d) => d.startsWith(`${name}=`))
    // The whole value must be digits. `parseInt` would read 300 from `300abc`.
    const value = directive ? directive.slice(name.length + 1) : ''
    return /^\d+$/.test(value) ? Number(value) : NaN
  }

  // An `s-maxage` that is present but unusable means the response is stale. It does not fall back to `max-age`.
  const lifetime = directives.some((d) => d.startsWith('s-maxage=')) ? seconds('s-maxage') : seconds('max-age')
  if (Number.isNaN(lifetime)) return 0

  // The age comes from the `Age` header alone, never from `Date`. Drupal's own page cache serves a stored response
  // with its original `Date` and no `Age`. An age read from `Date` would leave nothing to keep once that entry is
  // five minutes old.
  const age = parseInt(header('age'), 10) || 0
  return Math.max(0, lifetime - age)
}

// How long each fetched document may be cached, with the time it arrived.
const lifetimes = new WeakMap<object, { seconds: number, at: number }>()

/**
 * Remembers how long a document may be cached, from the headers it arrived with.
 *
 * @param document - A parsed response body. Anything but an object is not remembered.
 * @param headers - The response headers.
 */
export const rememberLifetime = (document: unknown, headers: unknown): void => {
  if (!document || typeof document !== 'object') return
  lifetimes.set(document, { seconds: parseCacheLifetime(headers), at: Date.now() })
}

/**
 * Gets how long a remembered document may still be cached.
 *
 * @param document - A document that `rememberLifetime()` saw.
 * @returns The seconds left, counted from when the response arrived. 0 when it may not be cached, or is unknown.
 */
export const lifetimeLeft = (document: unknown): number => {
  if (!document || typeof document !== 'object') return 0
  const record = lifetimes.get(document)
  if (!record) return 0
  return Math.max(0, record.seconds - Math.floor((Date.now() - record.at) / 1000))
}
