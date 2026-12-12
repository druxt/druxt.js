/**
 * @jest-environment node
 */
import { cacheClearHandler } from '../../src/nuxt/cacheClear'
import { cachedRequest, clearHttpCache, dumpHttpCache } from '../../src/utils/httpCache'

const indexRequest = { method: 'GET', url: 'https://drupal.test/jsonapi', headers: {} }
const send = async () => ({ status: 200, headers: { 'cache-control': 'public, max-age=300' }, body: '{}' })

const call = (handler, { method = 'POST', headers = {}, url = '/' } = {}) => {
  const res = { statusCode: 200, headers: {}, setHeader(name, value) { this.headers[name] = value }, end: jest.fn() }
  handler({ method, headers, url }, res)
  return res
}

describe('cache clear endpoint', () => {
  beforeEach(async () => {
    clearHttpCache()
    await cachedRequest({ area: 'index', maxSize: 1024 * 1024 }, indexRequest, send)
  })

  const stored = () => Object.keys(dumpHttpCache().index || {})
  const handler = cacheClearHandler('correct-horse-battery')

  test('clears the server cache for the right secret', () => {
    const res = call(handler, { headers: { 'x-druxt-secret': 'correct-horse-battery' } })
    expect(res.statusCode).toBe(204)
    expect(res.end).toHaveBeenCalled()
    expect(stored()).toEqual([])
  })

  test('refuses a missing, wrong or query-string secret', () => {
    for (const request of [{}, { headers: { 'x-druxt-secret': 'correct-horse-buttery' } }, { headers: { 'x-druxt-secret': 'correct-horse' } }, { url: '/?secret=correct-horse-battery' }]) {
      expect(call(handler, request).statusCode).toBe(401)
      expect(stored()).toEqual([indexRequest.url])
    }
  })

  test('accepts POST only', () => {
    const res = call(handler, { method: 'GET', headers: { 'x-druxt-secret': 'correct-horse-battery' } })
    expect(res.statusCode).toBe(405)
    expect(res.headers.Allow).toBe('POST')
    expect(stored()).toEqual([indexRequest.url])
  })
})
