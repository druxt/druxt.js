import { describe, expect, it } from 'vitest'
import { headersHaveCredentials, parseCacheLifetime } from '../../packages/client/src'

// The rules the server cache decides by. 0.25.1 kept a response that varies by `Origin` (#891), and 0.25.2 and
// 0.26.0 counted every way a request can carry credentials.
describe('headersHaveCredentials()', () => {
  it.each([
    [{ Authorization: 'Bearer token' }],
    [{ authorization: 'Basic credentials' }],
    // Drupal varies its answer by the origin, and the cache key holds no origin.
    [{ Origin: 'https://www.example.com' }],
    [{ origin: 'https://www.example.com' }],
    [{ Cookie: 'SESS0123456789abcdef=value' }],
    [{ cookie: 'theme=dark; SSESS0123456789abcdef=value' }],
    [{ cookie: ['theme=dark', 'SESS0123456789abcdef=value'] }],
  ])('counts %j as credentials', (headers) => {
    expect(headersHaveCredentials(headers as never)).toBe(true)
  })

  it.each([
    [{}],
    [{ Accept: 'application/vnd.api+json' }],
    [{ Cookie: 'theme=dark; consent=1' }],
    [{ Authorization: '' }],
    [{ Origin: undefined }],
  ])('counts %j as none', (headers) => {
    expect(headersHaveCredentials(headers as never)).toBe(false)
  })

  it('takes the session cookie\'s name from the pattern it is given', () => {
    expect(headersHaveCredentials({ cookie: 'my_session=1' }, 'my_session')).toBe(true)
    expect(headersHaveCredentials({ cookie: 'SESS0123456789abcdef=1' }, 'my_session')).toBe(false)
  })
})

describe('parseCacheLifetime()', () => {
  it.each([
    [{ 'cache-control': 'max-age=300, public' }, 300],
    [{ 'Cache-Control': 'public, max-age=300' }, 300],
    // A shared cache follows `s-maxage` before `max-age`.
    [{ 'cache-control': 's-maxage=60, max-age=300' }, 60],
    // Time already spent in a cache in front of Drupal is taken off.
    [{ 'cache-control': 'max-age=300', 'age': '100' }, 200],
    [{ 'cache-control': 'max-age=300', 'age': '400' }, 0],
    [{ 'cache-control': 'max-age=0' }, 0],
  ])('keeps %j for %i seconds', (headers, seconds) => {
    expect(parseCacheLifetime(headers)).toBe(seconds)
  })

  it.each([
    [undefined],
    [{}],
    [{ 'cache-control': 'private, max-age=300' }],
    [{ 'cache-control': 'no-store' }],
    [{ 'cache-control': 'no-cache, max-age=300' }],
    // The whole value must be digits.
    [{ 'cache-control': 'max-age=300abc' }],
    // An unusable `s-maxage` means stale. It does not fall back to `max-age`.
    [{ 'cache-control': 's-maxage=soon, max-age=300' }],
  ])('does not keep %j', (headers) => {
    expect(parseCacheLifetime(headers)).toBe(0)
  })

  // The cache is keyed by URL alone, so a response that varies by a header a browser sends cannot be stored.
  it.each(['Accept-Language', 'Authorization', 'Cookie, Accept-Language', 'User-Agent'])('does not keep a response that varies by %s', (vary) => {
    expect(parseCacheLifetime({ 'cache-control': 'max-age=300', vary })).toBe(0)
  })

  // Drupal's CORS adds `Origin` to every cacheable response. The site's server sends no `Origin`, so each answer is
  // the one for no origin.
  it.each(['Origin', 'Cookie', 'X-Consumer-ID', 'Accept-Encoding', 'Cookie, X-Consumer-ID, Accept-Encoding, Origin', 'origin, COOKIE'])('keeps a response that varies by %s', (vary) => {
    expect(parseCacheLifetime({ 'cache-control': 'max-age=300', vary })).toBe(300)
  })

  it('reads a header whatever its case, and joins a header given twice', () => {
    expect(parseCacheLifetime({ 'Vary': 'Origin', 'vary': 'Accept-Language', 'cache-control': 'max-age=300' })).toBe(0)
    expect(parseCacheLifetime({ 'CACHE-CONTROL': 'max-age=120' })).toBe(120)
  })
})
