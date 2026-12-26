// Rules of the server cache that hold for any input, checked with generated requests. A failure prints the smallest
// input that breaks the rule, and the seed to run it again with.
import fc from 'fast-check'
import { describe, expect, it, vi } from 'vitest'
import { headersHaveCredentials } from '../../packages/client/src/cacheHeaders'
import { MAX_VARIANTS, byteSize, cachedRequest, clearHttpCache, dumpHttpCache } from '../../packages/client/src/httpCache'
import type { HttpCacheHeaders, HttpCacheRequest, HttpCacheResponse } from '../../packages/client/src/httpCache'

const CACHEABLE = { 'cache-control': 'public, max-age=300', vary: 'Accept-Language' }

// A visitor's request for one of a few pages, in a language and for a consumer.
const visit = fc.record({
  // Few pages, so one page gathers many answers.
  page: fc.integer({ min: 0, max: 2 }),
  language: fc.option(fc.constantFrom('en', 'es', 'fr'), { nil: undefined }),
  consumer: fc.option(fc.integer({ min: 0, max: 40 }).map(String), { nil: undefined }),
  // Neither changes Drupal's answer: a cookie that is not a session, and a reload.
  cookie: fc.option(fc.constantFrom('_ga=1', '_ga=2; theme=dark'), { nil: undefined }),
  reload: fc.boolean(),
  bypass: fc.boolean(),
})

/** A generated visit. */
interface Visit { page: number, language?: string, consumer?: string, cookie?: string, reload: boolean, bypass: boolean }

const requestOf = ({ page, language, consumer, cookie, reload }: Visit): HttpCacheRequest => ({
  method: 'GET',
  url: `https://drupal.test/jsonapi/node/page/${page}`,
  headers: {
    ...(language && { 'accept-language': language }),
    ...(consumer && { 'x-consumer-id': consumer }),
    ...(cookie && { cookie }),
    ...(reload && { 'cache-control': 'no-cache', pragma: 'no-cache' }),
  },
})

// Drupal's answer names the request it was made for, so an answer given to
// another request shows. Some pages are larger than others.
const bodyOf = ({ page, language, consumer }: Visit) => JSON.stringify({ page, language, consumer, text: 'x'.repeat(page * 1500) })

const held = (area = 'content') => Object.values(dumpHttpCache()[area] || {})

describe('cachedRequest, for any run of requests', () => {
  it('answers each request with the response made for it, within the size limit', async () => {
    await fc.assert(fc.asyncProperty(
      // Room for a few answers, or for more than a URL may have.
      fc.oneof(fc.integer({ min: 2000, max: 12000 }), fc.integer({ min: 60000, max: 200000 })),
      fc.array(visit, { minLength: 1, maxLength: 150 }),
      async (maxSize, visits) => {
        clearHttpCache()
        const options = { maxSize }
        for (const each of visits) {
          const send = vi.fn(async (): Promise<HttpCacheResponse> => ({ status: 200, headers: { ...CACHEABLE }, body: bodyOf(each) }))
          const answer = await cachedRequest(options, requestOf(each), send, { bypass: each.bypass })

          // Never another page's, language's or consumer's answer.
          expect(answer.body).toBe(bodyOf(each))
          // A bypass always asks Drupal.
          if (each.bypass) expect(send).toHaveBeenCalledTimes(1)

          // The area stays within its limit, and a URL within its count.
          const sizes = held()
          expect(sizes.flat().reduce((sum, size) => sum + size, 0)).toBeLessThanOrEqual(maxSize)
          for (const answers of sizes) expect(answers.length).toBeLessThanOrEqual(MAX_VARIANTS)

          // An answer said to be kept answers the same request again.
          if (answer.entry) {
            const again = vi.fn()
            expect((await cachedRequest(options, requestOf(each), again)).body).toBe(bodyOf(each))
            expect(again).not.toHaveBeenCalled()
          }
        }
      }
    ))
  })

  it('one URL with many answers keeps as many as fit, the last read among them', async () => {
    await fc.assert(fc.asyncProperty(
      fc.integer({ min: 2, max: 45 }),
      fc.integer({ min: 0, max: 4000 }),
      fc.integer({ min: 5000, max: 300000 }),
      async (consumers, length, maxSize) => {
        clearHttpCache()
        const options = { maxSize }
        const send = vi.fn(async (): Promise<HttpCacheResponse> => ({ status: 200, headers: { ...CACHEABLE }, body: 'x'.repeat(length) }))
        const request = (consumer: number): HttpCacheRequest => ({ method: 'GET', url: 'https://drupal.test/jsonapi/node/1', headers: { 'x-consumer-id': String(consumer) } })
        let size = Infinity
        // Each is read twice, so it leaves probation for the main store. The
        // size is the last answer's, and none when that one was not kept.
        for (let consumer = 0; consumer < consumers; consumer++) {
          const { entry } = await cachedRequest(options, request(consumer), send)
          await cachedRequest(options, request(consumer), send)
          size = entry ? entry.size : Infinity
        }

        const [answers = []] = held()
        expect(answers.length).toBeLessThanOrEqual(MAX_VARIANTS)
        expect(answers.reduce((sum, each) => sum + each, 0)).toBeLessThanOrEqual(maxSize)
        // The main store is the area less the tenth on probation. It holds as
        // many of the answers as fit, so one more never costs the others.
        const main = maxSize - Math.floor(maxSize * 0.1)
        if (size < main) {
          // An answer for a consumer with two digits is a byte larger.
          const fit = Math.floor((main - 1) / (size + 1))
          expect(answers.length).toBeGreaterThanOrEqual(Math.min(consumers, MAX_VARIANTS, fit))
          send.mockClear()
          await cachedRequest(options, request(consumers - 1), send)
          expect(send).not.toHaveBeenCalled()
        }
      }
    // The last answer here is a byte larger than the others and does not fit.
    ), { examples: [[11, 3842, 5555]] })
  })

  it('keeps a body as it was sent, whatever its text', async () => {
    await fc.assert(fc.asyncProperty(fc.string({ unit: 'binary', maxLength: 400 }), async (body) => {
      clearHttpCache()
      const request = { method: 'GET', url: 'https://drupal.test/jsonapi', headers: {} }
      const send = vi.fn(async (): Promise<HttpCacheResponse> => ({ status: 200, headers: { ...CACHEABLE }, body }))
      await cachedRequest({ maxSize: 1024 * 1024 }, request, send)
      expect((await cachedRequest({ maxSize: 1024 * 1024 }, request, send)).body).toBe(body)
      expect(send).toHaveBeenCalledTimes(1)
    }))
  })
})

describe('for any shape of credentials', () => {
  // A value as one text or as a list, as Node gives a header sent more than once.
  const listed = <T>(value: fc.Arbitrary<T>) => fc.oneof(value, fc.array(value, { minLength: 1, maxLength: 3 }))
  const text = fc.string({ minLength: 1, maxLength: 20 }).filter((value) => value.trim() !== '')
  const hex = fc.string({ unit: fc.constantFrom(...'0123456789abcdef'), minLength: 1, maxLength: 43 })
  const pair = fc.tuple(
    fc.string({ unit: fc.constantFrom(...'abcdefghij_'), minLength: 1, maxLength: 8 }),
    fc.string({ unit: fc.constantFrom(...'abcXYZ019%-'), maxLength: 12 }),
  ).map(([name, value]) => `${name}=${value}`)
  // Drupal's session cookie, or one of Druxt's own token cookies, anywhere among a visitor's other cookies.
  const secret = fc.oneof(
    fc.tuple(fc.boolean(), hex).map(([secure, hash]) => `${secure ? 'S' : ''}SESS${hash}=abc`),
    fc.constantFrom('druxt.auth.access_token=abc', 'druxt.auth.refresh_token=abc'),
  )
  const session = fc.tuple(secret, fc.array(pair, { maxLength: 3 }), fc.array(pair, { maxLength: 3 }), fc.constantFrom('; ', ';'))
    .map(([cookie, before, after, joint]) => [...before, cookie, ...after].join(joint))
  const credentials: fc.Arbitrary<HttpCacheHeaders> = fc.oneof(
    listed(text).map((authorization) => ({ authorization })),
    session.map((cookie) => ({ cookie })),
    // Each cookie as an item of a list, the session among them.
    fc.tuple(fc.array(pair, { maxLength: 3 }), secret).map(([others, cookie]) => ({ cookie: [...others, cookie] })),
  )
  const anonymous: HttpCacheRequest = { method: 'GET', url: 'https://drupal.test/jsonapi/node/1', headers: {} }

  it('a request with credentials goes to Drupal, and neither reads nor fills the cache', async () => {
    await fc.assert(fc.asyncProperty(credentials, async (headers) => {
      clearHttpCache()
      const options = { maxSize: 1024 * 1024 }
      const send = vi.fn(async (): Promise<HttpCacheResponse> => ({ status: 200, headers: { 'cache-control': 'public, max-age=300' }, body: '{}' }))
      // An anonymous answer is there to be read.
      await cachedRequest(options, anonymous, send)
      const before = JSON.stringify(dumpHttpCache())

      await cachedRequest(options, { ...anonymous, headers }, send)
      await cachedRequest(options, { ...anonymous, headers }, send)
      expect(send).toHaveBeenCalledTimes(3)
      expect(JSON.stringify(dumpHttpCache())).toBe(before)
    }))
  })

  // The client reads its own headers, whose names a site writes in any case, before a request is given to the cache.
  it('the client counts them as credentials, whatever the case of the header\'s name', () => {
    fc.assert(fc.property(credentials, fc.infiniteStream(fc.boolean()), (headers, upper) => {
      const cased = Object.fromEntries(Object.entries(headers).map(([name, value]) => [[...name].map((letter) => (upper.next().value ? letter.toUpperCase() : letter)).join(''), value]))
      expect(headersHaveCredentials(cased)).toBe(true)
    }))
  })

  it('cookies that are not a session are not credentials, and share the anonymous answer', async () => {
    const cookies = listed(fc.array(pair, { minLength: 1, maxLength: 4 }).map((pairs) => pairs.join('; ')))
    await fc.assert(fc.asyncProperty(cookies, async (cookie) => {
      clearHttpCache()
      const options = { maxSize: 1024 * 1024 }
      const send = vi.fn(async (): Promise<HttpCacheResponse> => ({ status: 200, headers: { 'cache-control': 'public, max-age=300', 'vary': 'Cookie' }, body: '{}' }))
      await cachedRequest(options, anonymous, send)
      await cachedRequest(options, { ...anonymous, headers: { cookie } }, send)
      expect(send).toHaveBeenCalledTimes(1)
      expect(headersHaveCredentials({ Cookie: cookie })).toBe(false)
    }))
  })
})

describe('byteSize, for any text', () => {
  it('is the length of its UTF-8 encoding', () => {
    // Text as Unicode has it, and text from any code units, where half of a
    // surrogate pair may stand alone.
    const units = fc.array(fc.integer({ min: 0, max: 0xFFFF }), { maxLength: 200 }).map((codes) => String.fromCharCode(...codes))
    fc.assert(fc.property(fc.oneof(fc.string({ unit: 'binary', maxLength: 200 }), units), (text) => {
      expect(byteSize(text)).toBe(Buffer.byteLength(text))
    // A high surrogate with no low one after it.
    }), { examples: [['\uD800\u0100']] })
  })
})
