/**
 * @jest-environment node
 */
import { cacheClearHandler } from '../../src/nuxt/cacheClear'
import {
  cachedRequest,
  clearHttpCache,
  dumpHttpCache,
} from '../../src/utils/httpCache'

const indexRequest = {
  method: 'GET',
  url: 'https://drupal.test/jsonapi',
  headers: {},
}
const send = async () => ({
  status: 200,
  headers: { 'cache-control': 'public, max-age=300' },
  body: '{}',
})

const call = (handler, { method = 'POST', headers = {}, url = '/' } = {}) => {
  const res = {
    statusCode: 200,
    headers: {},
    setHeader(name, value) {
      this.headers[name] = value
    },
    end: jest.fn(),
  }
  handler({ method, headers, url }, res)
  return res
}

describe('cache clear endpoint', () => {
  beforeEach(async () => {
    clearHttpCache()
    await cachedRequest(
      { area: 'index', maxSize: 1024 * 1024 },
      indexRequest,
      send,
    )
  })

  const stored = () => Object.keys(dumpHttpCache().index || {})
  const handler = cacheClearHandler('correct-horse-battery')

  test('clears every cache area for the right secret', async () => {
    const options = { maxSize: 1024 * 1024 }
    const menu = {
      ...indexRequest,
      url: 'https://drupal.test/jsonapi/menu_items/main',
    }
    const content = {
      ...indexRequest,
      url: 'https://drupal.test/jsonapi/node/article',
    }
    const fetch = jest.fn(send)
    await cachedRequest({ ...options, area: 'menu' }, menu, fetch)
    await cachedRequest(options, content, fetch)
    expect(
      (await cachedRequest({ ...options, area: 'menu' }, menu, fetch)).body,
    ).toBe('{}')
    expect((await cachedRequest(options, content, fetch)).body).toBe('{}')
    expect(fetch).toHaveBeenCalledTimes(2)

    const res = call(handler, {
      headers: { 'x-druxt-secret': 'correct-horse-battery' },
    })
    expect(res.statusCode).toBe(204)
    expect(res.end).toHaveBeenCalled()
    expect(dumpHttpCache()).toEqual({})
    await cachedRequest({ ...options, area: 'menu' }, menu, fetch)
    await cachedRequest(options, content, fetch)
    expect(fetch).toHaveBeenCalledTimes(4)
  })

  test('refuses a missing, wrong or query-string secret', () => {
    for (const request of [
      {},
      { headers: { 'x-druxt-secret': 'correct-horse-buttery' } },
      { headers: { 'x-druxt-secret': 'correct-horse' } },
      { url: '/?secret=correct-horse-battery' },
    ]) {
      expect(call(handler, request).statusCode).toBe(401)
      expect(stored()).toEqual([indexRequest.url])
    }
  })

  test('accepts POST only', () => {
    const res = call(handler, {
      method: 'GET',
      headers: { 'x-druxt-secret': 'correct-horse-battery' },
    })
    expect(res.statusCode).toBe(405)
    expect(res.headers.Allow).toBe('POST')
    expect(stored()).toEqual([indexRequest.url])
  })
})
