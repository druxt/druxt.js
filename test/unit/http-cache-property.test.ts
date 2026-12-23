/**
 * @jest-environment node
 *
 * Rules of the server cache that hold for any input, checked with generated
 * requests. A failure prints the smallest input that breaks the rule, and the
 * seed to run it again with.
 */
import fc from 'fast-check'

import {
  MAX_VARIANTS,
  byteSize,
  cacheAxios,
  cachedRequest,
  clearHttpCache,
  dumpHttpCache,
} from '../../src/utils/httpCache'

const CACHEABLE = {
  'cache-control': 'public, max-age=300',
  vary: 'Accept-Language',
}

// A visitor's request for one of a few pages, in a language and for a consumer.
const visit = fc.record({
  // Few pages, so one page gathers many answers.
  page: fc.integer({ min: 0, max: 2 }),
  language: fc.option(fc.constantFrom('en', 'es', 'fr'), { nil: undefined }),
  consumer: fc.option(fc.integer({ min: 0, max: 40 }).map(String), {
    nil: undefined,
  }),
  // Neither changes Drupal's answer: a cookie that is not a session, and a reload.
  cookie: fc.option(fc.constantFrom('_ga=1', '_ga=2; theme=dark'), {
    nil: undefined,
  }),
  reload: fc.boolean(),
  bypass: fc.boolean(),
})

const requestOf = ({ page, language, consumer, cookie, reload }) => ({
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
const bodyOf = ({ page, language, consumer }) =>
  JSON.stringify({ page, language, consumer, text: 'x'.repeat(page * 1500) })

const held = (area = 'content') => Object.values(dumpHttpCache()[area] || {})

describe('cachedRequest, for any run of requests', () => {
  test('answers each request with the response made for it, within the size limit', async () => {
    await fc.assert(
      fc.asyncProperty(
        // Room for a few answers, or for more than a URL may have.
        fc.oneof(
          fc.integer({ min: 2000, max: 12000 }),
          fc.integer({ min: 60000, max: 200000 }),
        ),
        fc.array(visit, { minLength: 1, maxLength: 150 }),
        async (maxSize, visits) => {
          clearHttpCache()
          const options = { maxSize }
          for (const each of visits) {
            const send = jest.fn(async () => ({
              status: 200,
              headers: { ...CACHEABLE },
              body: bodyOf(each),
            }))
            const answer = await cachedRequest(options, requestOf(each), send, {
              bypass: each.bypass,
            })

            // Never another page's, language's or consumer's answer.
            expect(answer.body).toBe(bodyOf(each))
            // A bypass always asks Drupal.
            if (each.bypass) expect(send).toHaveBeenCalledTimes(1)

            // The area stays within its limit, and a URL within its count.
            const sizes = held()
            expect(
              sizes.flat().reduce((sum, size) => sum + size, 0),
            ).toBeLessThanOrEqual(maxSize)
            for (const answers of sizes)
              expect(answers.length).toBeLessThanOrEqual(MAX_VARIANTS)

            // An answer said to be kept answers the same request again.
            if (answer.entry) {
              const again = jest.fn()
              expect(
                (await cachedRequest(options, requestOf(each), again)).body,
              ).toBe(bodyOf(each))
              expect(again).not.toHaveBeenCalled()
            }
          }
        },
      ),
    )
  })

  test('one URL with many answers keeps as many as fit, the last read among them', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.integer({ min: 2, max: 45 }),
        fc.integer({ min: 0, max: 4000 }),
        fc.integer({ min: 5000, max: 300000 }),
        async (consumers, length, maxSize) => {
          clearHttpCache()
          const options = { maxSize }
          const send = jest.fn(async () => ({
            status: 200,
            headers: { ...CACHEABLE },
            body: 'x'.repeat(length),
          }))
          const request = (consumer) => ({
            method: 'GET',
            url: 'https://drupal.test/jsonapi/node/1',
            headers: { 'x-consumer-id': String(consumer) },
          })
          let size = Infinity
          // Each is read twice, so it leaves probation for the main store. The
          // size is the last answer's, and none when that one was not kept.
          for (let consumer = 0; consumer < consumers; consumer++) {
            const { entry } = await cachedRequest(
              options,
              request(consumer),
              send,
            )
            await cachedRequest(options, request(consumer), send)
            size = entry ? entry.size : Infinity
          }

          const [answers = []] = held()
          expect(answers.length).toBeLessThanOrEqual(MAX_VARIANTS)
          expect(
            answers.reduce((sum, each) => sum + each, 0),
          ).toBeLessThanOrEqual(maxSize)
          // The main store is the area less the tenth on probation. It holds as
          // many of the answers as fit, so one more never costs the others.
          const main = maxSize - Math.floor(maxSize * 0.1)
          if (size < main) {
            // An answer for a consumer with two digits is a byte larger.
            const fit = Math.floor((main - 1) / (size + 1))
            expect(answers.length).toBeGreaterThanOrEqual(
              Math.min(consumers, MAX_VARIANTS, fit),
            )
            send.mockClear()
            await cachedRequest(options, request(consumers - 1), send)
            expect(send).not.toHaveBeenCalled()
          }
        },
        // The last answer here is a byte larger than the others and does not fit.
      ),
      { examples: [[11, 3842, 5555]] },
    )
  })

  test('keeps a body as it was sent, whatever its text', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.string({ unit: 'binary', maxLength: 400 }),
        async (body) => {
          clearHttpCache()
          const request = {
            method: 'GET',
            url: 'https://drupal.test/jsonapi',
            headers: {},
          }
          const send = jest.fn(async () => ({
            status: 200,
            headers: { ...CACHEABLE },
            body,
          }))
          await cachedRequest({ maxSize: 1024 * 1024 }, request, send)
          expect(
            (await cachedRequest({ maxSize: 1024 * 1024 }, request, send)).body,
          ).toBe(body)
          expect(send).toHaveBeenCalledTimes(1)
        },
      ),
    )
  })
})

describe('byteSize, for any text', () => {
  test('is the length of its UTF-8 encoding', () => {
    // Text as Unicode has it, and text from any code units, where half of a
    // surrogate pair may come without the other.
    const units = fc
      .array(fc.integer({ min: 0, max: 0xffff }), { maxLength: 200 })
      .map((codes) => String.fromCharCode(...codes))
    fc.assert(
      fc.property(
        fc.oneof(fc.string({ unit: 'binary', maxLength: 200 }), units),
        (text) => {
          expect(byteSize(text)).toBe(Buffer.byteLength(text))
          // A high surrogate with no low one after it.
        },
      ),
      { examples: [['\uD800\u0100']] },
    )
  })
})

describe('cacheAxios, for any shape of credentials', () => {
  const druxtCache = { options: { maxSize: 1024 * 1024, content: true } }
  const instance = () => {
    const adapter = jest.fn(async (config) => ({
      status: 200,
      headers: { 'cache-control': 'public, max-age=300' },
      data: '{}',
      config,
    }))
    return { adapter, defaults: { adapter }, getUri: ({ url }) => url }
  }
  const get = (axios, config) =>
    axios.defaults.adapter({
      method: 'get',
      url: 'https://drupal.test/jsonapi/node/1',
      headers: {},
      druxtCache,
      ...config,
    })

  // A header name in any case, as a site may write it.
  const named = (name) => fc.mixedCase(fc.constant(name))
  // A value as one text or as a list, both of which Axios sends.
  const listed = (value) =>
    fc.oneof(value, fc.array(value, { minLength: 1, maxLength: 3 }))
  const text = fc
    .string({ minLength: 1, maxLength: 20 })
    .filter((value) => value.trim() !== '')
  const hex = fc.string({
    unit: fc.constantFrom(...'0123456789abcdef'),
    minLength: 1,
    maxLength: 43,
  })
  const pair = fc
    .tuple(
      fc.string({
        unit: fc.constantFrom(...'abcdefghij_'),
        minLength: 1,
        maxLength: 8,
      }),
      fc.string({ unit: fc.constantFrom(...'abcXYZ019%-'), maxLength: 12 }),
    )
    .map(([name, value]) => `${name}=${value}`)
  // Drupal's session cookie, anywhere among a visitor's other cookies.
  const session = fc
    .tuple(
      fc.boolean(),
      hex,
      fc.array(pair, { maxLength: 3 }),
      fc.array(pair, { maxLength: 3 }),
      fc.constantFrom('; ', ';'),
    )
    .map(([secure, hash, before, after, joint]) =>
      [...before, `${secure ? 'S' : ''}SESS${hash}=abc`, ...after].join(joint),
    )

  const credentials = fc.oneof(
    fc
      .tuple(named('authorization'), listed(text))
      .map(([name, value]) => ({ headers: { [name]: value } })),
    fc
      .tuple(named('cookie'), session)
      .map(([name, value]) => ({ headers: { [name]: value } })),
    // Each cookie as an item of a list, the session among them.
    fc
      .tuple(named('cookie'), fc.array(pair, { maxLength: 3 }), hex)
      .map(([name, others, hash]) => ({
        headers: { [name]: [...others, `SESS${hash}=abc`] },
      })),
    fc.record({ username: text, password: text }).map((auth) => ({ auth })),
  )
  // The headers as a plain object, or as Axios 1's AxiosHeaders gives them.
  const shaped = fc
    .tuple(credentials, fc.boolean())
    .map(([config, wrapped]) =>
      wrapped && config.headers
        ? { ...config, headers: { toJSON: () => config.headers } }
        : config,
    )

  test('a request with credentials goes to Drupal, and neither reads nor fills the cache', async () => {
    await fc.assert(
      fc.asyncProperty(shaped, async (config) => {
        clearHttpCache()
        const axios = instance()
        cacheAxios(axios)
        // An anonymous answer is there to be read.
        await get(axios)
        const before = JSON.stringify(dumpHttpCache())

        await get(axios, config)
        await get(axios, config)
        expect(axios.adapter).toHaveBeenCalledTimes(3)
        expect(JSON.stringify(dumpHttpCache())).toBe(before)
      }),
    )
  })

  test('cookies that are not a session share the anonymous answer', async () => {
    await fc.assert(
      fc.asyncProperty(
        listed(
          fc
            .array(pair, { minLength: 1, maxLength: 4 })
            .map((pairs) => pairs.join('; ')),
        ),
        async (cookie) => {
          clearHttpCache()
          const axios = instance()
          cacheAxios(axios)
          await get(axios)
          await get(axios, { headers: { cookie } })
          expect(axios.adapter).toHaveBeenCalledTimes(1)
        },
      ),
    )
  })
})
