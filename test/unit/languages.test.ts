import { afterEach, describe, expect, it, vi } from 'vitest'
import { buildRead, createBuildClient, defaultLangcodeOf, getLanguagePrefixes, getLanguages, optionLanguages } from '../../packages/core/src/module'
import type { DruxtOptions } from '../../packages/core/src/module'

// The build's warnings, as core logs them.
const warn = vi.hoisted(() => vi.fn())
vi.mock('@nuxt/kit', async (importOriginal) => ({
  ...await importOriginal<Record<string, unknown>>(),
  useLogger: () => ({ warn, info: vi.fn(), error: vi.fn(), success: vi.fn() }),
}))

const type = 'configurable_language--configurable_language'

/** How a stub Drupal departs from a plain one. */
interface StubOptions {
  defaultLangcode?: string
  defaultPrefix?: string
  langcodes?: string[]
  /** The other languages that answer under their langcode. */
  prefixed?: string[]
  contentLanguage?: boolean
  /** Prefixes whose request fails at the network. */
  unreachable?: string[]
  /** Whether the index lists the languages. */
  listed?: boolean
  /** Each language's label, by langcode, when Drupal sends one. */
  labels?: Record<string, string>
  /** `language.negotiation` url.prefixes, published by decoupled_settings to a visitor. */
  decoupled?: Record<string, string>
  /** The path Drupal serves JSON:API at, `/jsonapi` unless the site moved it. */
  endpoint?: string
  /**
   * Indexes that Drupal's Dynamic Page Cache answers with another prefix's links, by the prefix asked:
   * `{ es: '' }` gives `/es/jsonapi` the links of `/jsonapi`, still in Spanish.
   */
  cachedAs?: Record<string, string>
}

/**
 * A Drupal whose default language is `defaultLangcode`, under `defaultPrefix`, and whose other languages answer under
 * their langcode only when listed in `prefixed`. It issues a token to any client credentials.
 */
const stubDrupal = (base: string, { defaultLangcode = 'en', defaultPrefix = '', langcodes = ['en', 'es', 'und', 'zxx'], prefixed = ['es'], contentLanguage = true, unreachable = [], listed = true, labels = {}, decoupled, endpoint = '/jsonapi', cachedAs = {} }: StubOptions = {}) => {
  const fetchMock = vi.fn(async (input: string, _init?: RequestInit) => {
    const url = new URL(input)
    // A request writes a prefix such as `français` percent-encoded. The stub reads it as Drupal does, decoded.
    const path = decodeURI(url.pathname).slice(new URL(base).pathname.replace(/\/$/, '').length)
    const reply = (body: unknown, langcode?: string) => new Response(JSON.stringify(body), {
      status: 200,
      headers: { 'content-type': 'application/vnd.api+json', ...(langcode && contentLanguage ? { 'content-language': langcode } : {}) },
    })
    if (path === '/oauth/token') return reply({ access_token: 'build-token', token_type: 'Bearer', expires_in: 300 })
    if (path === `${endpoint}/decoupled/settings`) {
      if (!decoupled) return new Response('{}', { status: 404 })
      return reply({ data: { type: 'decoupled-settings', id: 'decoupled-settings', attributes: { consumer: null, settings: { 'language.negotiation': { url: { source: 'path_prefix', prefixes: decoupled } } } } } })
    }
    const at = defaultPrefix ? `/${defaultPrefix}` : ''
    // The index asked at a prefix, with its own links or with those of the prefix the cache answers it with.
    const indexAt = (asked: string) => {
      const named = Object.hasOwn(cachedAs, asked) ? cachedAs[asked]! : asked
      const under = `${base}${named ? `/${named}` : ''}${endpoint}`
      return { links: { self: { href: under }, ...(listed ? { [type]: { href: `${under}/configurable_language/configurable_language` } } : {}) } }
    }
    // Drupal answers an unprefixed request in the default language, and its index names that language's prefix.
    if (path === endpoint) return reply(Object.hasOwn(cachedAs, '') ? indexAt('') : indexAt(defaultPrefix), defaultLangcode)
    // The default language answers at its own prefix too, in that language.
    if (defaultPrefix && path === `${at}${endpoint}`) return reply(indexAt(defaultPrefix), defaultLangcode)
    if ([defaultPrefix, ...prefixed].some((prefix) => path === `${prefix ? `/${prefix}` : ''}${endpoint}/configurable_language/configurable_language`)) {
      return reply({ data: langcodes.map((langcode) => ({ type, id: langcode, attributes: { drupal_internal__id: langcode, ...(labels[langcode] ? { label: labels[langcode] } : {}) } })), links: {} })
    }
    const match = path.endsWith(endpoint) ? /^\/([^/]+)$/.exec(path.slice(0, -endpoint.length)) : null
    if (match && unreachable.includes(match[1]!)) throw new TypeError('fetch failed')
    if (match && prefixed.includes(match[1]!)) return reply({ links: { self: { href: indexAt(match[1]!).links.self.href } } }, match[1])
    return new Response('{}', { status: 404 })
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

/** The Authorization header each request to `path` carried. */
const authorizations = (fetchMock: ReturnType<typeof stubDrupal>, path: RegExp) => fetchMock.mock.calls
  .filter(([input]) => path.test(new URL(input).pathname))
  .map(([, init]) => (init?.headers as Record<string, string> | undefined)?.Authorization)

const options = (baseUrl: string): DruxtOptions => ({ baseUrl, endpoint: '/jsonapi' })

describe('getLanguages()', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('reads the default language\'s configured prefix, such as english for en', async () => {
    stubDrupal('https://english.test', { defaultPrefix: 'english' })
    expect(await getLanguages(options('https://english.test'))).toEqual([{ langcode: 'en', prefix: 'english', default: true }, { langcode: 'es', prefix: 'es' }])
    expect(await getLanguagePrefixes(options('https://english.test'))).toEqual(['/english', '/es'])
  })

  it('reads a language\'s configured prefix from decoupled settings, such as spanish for es, with no probe', async () => {
    const fetchMock = stubDrupal('https://spanish.test', { prefixed: [], decoupled: { en: '', es: 'spanish' } })
    expect(await getLanguages(options('https://spanish.test'))).toEqual([{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'spanish' }])
    expect(fetchMock.mock.calls.map(([input]) => new URL(input).pathname)).not.toContain('/es/jsonapi')
    expect(warn).not.toHaveBeenCalled()
  })

  // 0.26.0 took a language's prefix from the `prefixes` option, over the one it read (#1054). It is the remedy for a
  // Drupal whose prefix the build cannot read.
  it('takes a language\'s prefix from the prefixes option, over the one it reads, with no probe and no warning', async () => {
    // Drupal serves Spanish under `/spanish` and publishes no decoupled settings, so a probe of `/es` finds nothing.
    const fetchMock = stubDrupal('https://given.test', { prefixed: [] })
    const given = { ...options('https://given.test'), prefixes: { es: 'spanish' } }
    expect(await getLanguages(given)).toEqual([{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'spanish' }])
    expect(await getLanguagePrefixes(given)).toEqual(['/spanish'])
    expect(fetchMock.mock.calls.map(([input]) => new URL(input).pathname)).not.toContain('/es/jsonapi')
    expect(warn).not.toHaveBeenCalled()
  })

  it('takes the option over a prefix Drupal publishes too', async () => {
    stubDrupal('https://over.test', { prefixed: [], decoupled: { en: '', es: 'spanish' } })
    expect(await getLanguages({ ...options('https://over.test'), prefixes: { es: 'hispanic' } })).toEqual([{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'hispanic' }])
  })

  // Drupal's Dynamic Page Cache can answer one language's index with the links of another's, when the default
  // language has no prefix. 0.26.0 read each prefix from the language Drupal answers in, and not from those links.
  it('reads each prefix from an index cached with another prefix\'s links, and warns nothing', async () => {
    warn.mockClear()
    // The unprefixed index with the links of /es/jsonapi, and /es/jsonapi with those of the unprefixed one.
    stubDrupal('https://cached.test', { cachedAs: { '': 'es', es: '' } })
    expect(await getLanguages(options('https://cached.test'))).toEqual([{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'es' }])
    expect(warn).not.toHaveBeenCalled()
  })

  it('reads the default language\'s published prefix over the link of a cached index', async () => {
    // Decoupled settings publish the prefixes, and only the unprefixed index has another prefix's links.
    stubDrupal('https://cached-published.test', { cachedAs: { '': 'es' }, decoupled: { en: '', es: 'es' } })
    expect(await getLanguages(options('https://cached-published.test'))).toEqual([{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'es' }])
  })

  it('takes the default language\'s prefix as Drupal publishes it, not as the index\'s link encodes it', async () => {
    stubDrupal('https://published-default.test', { defaultLangcode: 'fr', defaultPrefix: 'français', langcodes: ['fr', 'en'], prefixed: ['en'], decoupled: { fr: 'français', en: 'en' } })
    expect(await getLanguages(options('https://published-default.test'))).toEqual([{ langcode: 'fr', prefix: 'français', default: true }, { langcode: 'en', prefix: 'en' }])
  })

  it('trusts a language\'s own index link only when Drupal names no language in its answer', async () => {
    warn.mockClear()
    // No `Content-Language`: Spanish answers at /es/jsonapi with its own link. English, the default, is not known.
    stubDrupal('https://headerless.test', { contentLanguage: false })
    expect(await getLanguages(options('https://headerless.test'))).toEqual([{ langcode: 'en', prefix: 'en' }, { langcode: 'es', prefix: 'es' }])
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]![0]).toContain('\'en\'')
  })

  // The read asks Drupal where each language is served. It never goes through the site's own map, which is partial
  // until the read is done.
  it('reads the languages under no prefix of the site\'s own, with a partial prefixes option and a default language', async () => {
    const fetchMock = stubDrupal('https://partial.test', { prefixed: [], decoupled: { en: '', es: 'spanish' } })
    const given = { ...options('https://partial.test'), prefixes: { en: '' }, defaultLangcode: 'es' }
    expect(await getLanguages(given)).toEqual([{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'spanish' }])
    expect(fetchMock.mock.calls.map(([input]) => new URL(input).pathname).filter((path) => path.startsWith('/es/'))).toEqual([])
  })

  // 0.26.0 kept a language only the option names. The client's map has it too, so its requests go under that
  // prefix, and the prefix needs a route and a proxied path.
  it('adds a language only the prefixes option names, after the ones Drupal lists', async () => {
    stubDrupal('https://added.test')
    const given = { ...options('https://added.test'), prefixes: { fr: 'francais' } }
    expect(await getLanguages(given)).toEqual([{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'es' }, { langcode: 'fr', prefix: 'francais' }])
    expect(await getLanguagePrefixes(given)).toEqual(['/es', '/francais'])
  })

  it('reads each language\'s label, for a language switcher', async () => {

    stubDrupal('https://labels.test', { labels: { en: 'English', es: 'Spanish' } })
    expect(await getLanguages(options('https://labels.test'))).toEqual([{ langcode: 'en', prefix: '', default: true, label: 'English' }, { langcode: 'es', prefix: 'es', label: 'Spanish' }])
  })

  it('serves a default language with no prefix unprefixed, and leaves it out of the prefixes', async () => {
    stubDrupal('https://unprefixed.test')
    expect(await getLanguages(options('https://unprefixed.test'))).toEqual([{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'es' }])
    expect(await getLanguagePrefixes(options('https://unprefixed.test'))).toEqual(['/es'])
  })

  // One spelling of the endpoint for every reader: core hands in its own options, the router and the entity module the
  // site's, as written.
  it.each([
    ['/jsonapi/', '/jsonapi', 'slash'],
    ['jsonapi', '/jsonapi', 'bare'],
    ['api', '/api', 'api'],
    ['/api/', '/api', 'api-slash'],
    [undefined, '/jsonapi', 'unset'],
  ])('reads the same languages for the endpoint %j as for %s', async (endpoint, served, host) => {
    const fetchMock = stubDrupal(`https://${host}.test`, { endpoint: served })
    const given = { baseUrl: `https://${host}.test`, ...(endpoint === undefined ? {} : { endpoint }) } as DruxtOptions
    expect(await getLanguages(given)).toEqual([{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'es' }])
    expect(await getLanguagePrefixes(given)).toEqual(['/es'])
    expect(warn).not.toHaveBeenCalled()
    // Every request under the endpoint as Drupal serves it, and the other spelling shares the one read.
    const paths = fetchMock.mock.calls.map(([input]) => new URL(input).pathname).filter((path) => path !== '/oauth/token')
    expect(paths.filter((path) => !path.startsWith(served) && path !== `/es${served}`)).toEqual([])
    expect(paths.filter((path) => path.includes('//'))).toEqual([])
    const calls = fetchMock.mock.calls.length
    await getLanguages({ baseUrl: `https://${host}.test`, endpoint: served })
    expect(fetchMock.mock.calls.length).toBe(calls)
  })

  it('reads the prefix under a base URL with a path', async () => {
    stubDrupal('https://sub.test/drupal', { defaultPrefix: 'english' })
    expect(await getLanguagePrefixes(options('https://sub.test/drupal'))).toEqual(['/english', '/es'])
  })

  it('keeps the langcode as the prefix of a language it cannot read, as 1.x did', async () => {
    stubDrupal('https://unknown.test', { langcodes: ['en', 'es', 'fr'], prefixed: ['es'] })
    expect(await getLanguagePrefixes(options('https://unknown.test'))).toEqual(['/es', '/fr'])
  })

  it('falls back to the langcodes when Drupal names no language', async () => {
    stubDrupal('https://nameless.test', { defaultPrefix: 'english', prefixed: [], contentLanguage: false })
    expect(await getLanguagePrefixes(options('https://nameless.test'))).toEqual(['/en', '/es'])
  })

  it('reads once for a build, whichever options object asks', async () => {
    const fetchMock = stubDrupal('https://once.test')
    await Promise.all([getLanguages(options('https://once.test')), getLanguagePrefixes(options('https://once.test/'))])
    const calls = fetchMock.mock.calls.length
    await getLanguages(options('https://once.test'))
    expect(fetchMock.mock.calls.length).toBe(calls)
  })

  it('reads again for a caller whose prefixes option differs, as 1.x did, and once for each such option', async () => {
    // Drupal serves Spanish under `/spanish`, and publishes no decoupled settings.
    const fetchMock = stubDrupal('https://twice.test', { prefixed: [] })
    expect(await getLanguagePrefixes(options('https://twice.test'))).toEqual(['/es'])
    // A second caller, such as another build module or a script, gives the prefix. The first caller's read is not its.
    const given = { ...options('https://twice.test'), prefixes: { es: 'spanish' } }
    expect(await getLanguagePrefixes(given)).toEqual(['/spanish'])
    expect(await getLanguagePrefixes(options('https://twice.test'))).toEqual(['/es'])
    const calls = fetchMock.mock.calls.length
    // Each of those is read once. The same prefixes in another object, and in another order of keys, share a read.
    await getLanguagePrefixes({ ...given })
    expect(fetchMock.mock.calls.length).toBe(calls)
    expect(await getLanguagePrefixes({ ...options('https://twice.test'), prefixes: { es: 'spanish', en: '' } })).toEqual(['/spanish'])
    const again = fetchMock.mock.calls.length
    expect(again).toBeGreaterThan(calls)
    await getLanguagePrefixes({ ...options('https://twice.test'), prefixes: { en: '', es: 'spanish' } })
    expect(fetchMock.mock.calls.length).toBe(again)
  })

  it('asks for the prefixes without credentials, and reads the languages with them', async () => {
    const fetchMock = stubDrupal('https://credentials.test', { defaultPrefix: 'english' })
    const credentialed = { ...options('https://credentials.test'), build: { auth: { clientId: 'build', clientSecret: 'secret' } } }
    expect(await getLanguagePrefixes(credentialed)).toEqual(['/english', '/es'])
    expect(authorizations(fetchMock, /configurable_language$/)).toEqual(['Bearer build-token'])
    expect(authorizations(fetchMock, /^\/(?:es\/)?jsonapi$/).filter(Boolean)).toHaveLength(1)
    // The one credentialed index read is the client's own, for the languages: the probes go without.
    const probes = fetchMock.mock.calls.filter(([input]) => /^\/es\/jsonapi$/.test(new URL(input).pathname))
    expect(probes.map(([, init]) => (init?.headers as Record<string, string>).Authorization)).toEqual([undefined])
  })

  it('trusts the default language\'s index only at one prefix segment or none', async () => {
    stubDrupal('https://deep-self.test', { defaultPrefix: 'a/b' })
    expect(await getLanguagePrefixes(options('https://deep-self.test'))).toEqual(['/en', '/es'])
  })

  it('falls back with a warning, not a failed build, when a probe fails at the network', async () => {
    stubDrupal('https://unreachable.test', { prefixed: [], unreachable: ['es'] })
    expect(await getLanguagePrefixes(options('https://unreachable.test'))).toEqual(['/es'])
    expect(warn).toHaveBeenCalledWith("The URL prefix of the language 'es' on Drupal at https://unreachable.test could not be read, so '/es' is assumed. Requests under its real prefix are neither proxied nor routed.")
  })

  it('gives up on a Drupal that takes the connection and never answers, as on one it cannot reach', async () => {
    // Each request hangs until it is aborted, as against a Drupal that accepts the connection and sends nothing.
    const hung = vi.fn((_input: string, init?: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))
    }))
    vi.stubGlobal('fetch', hung)
    const timeout = buildRead.timeout
    buildRead.timeout = 20
    try {
      // The read fails, which each module that asks for the languages already handles. It no longer holds the build.
      await expect(getLanguages(options('https://hanging.test'))).rejects.toThrow(/did not answer in 0\.02 seconds/)
    } finally {
      buildRead.timeout = timeout
    }
    expect(hung).toHaveBeenCalled()
    expect(hung.mock.calls[0]![1]?.signal).toBeInstanceOf(AbortSignal)
  })

  it('gives up on a Drupal that sends its headers and then no body, too', async () => {
    // The response comes at once. Its body never does: the stream ends only when the request is aborted.
    const stalled = vi.fn(async (_input: string, init?: RequestInit) => new Response(new ReadableStream({
      start(controller) {
        init?.signal?.addEventListener('abort', () => controller.error(init.signal!.reason))
      },
    }), { status: 200, headers: { 'content-type': 'application/vnd.api+json' } }))
    vi.stubGlobal('fetch', stalled)
    const timeout = buildRead.timeout
    buildRead.timeout = 20
    try {
      await expect(getLanguages(options('https://stalled-body.test'))).rejects.toThrow(/did not answer in 0\.02 seconds/)
    } finally {
      buildRead.timeout = timeout
    }
    expect(stalled).toHaveBeenCalled()
  }, 2000)

  // A schema build asks for many resources at once. A slow Drupal answers them in turn, so a later one can take longer
  // than the limit without anything being wrong.
  it('gives the build\'s other reads no such limit', async () => {
    const slow = vi.fn(async (_input: string, _init?: RequestInit) => {
      await new Promise((resolve) => setTimeout(resolve, 60))
      return new Response(JSON.stringify({ links: {} }), { status: 200, headers: { 'content-type': 'application/vnd.api+json' } })
    })
    vi.stubGlobal('fetch', slow)
    const timeout = buildRead.timeout
    buildRead.timeout = 20
    try {
      const client = await createBuildClient(options('https://slow.test'))
      expect((await client.request('/jsonapi', { auth: false })).status).toBe(200)
    } finally {
      buildRead.timeout = timeout
    }
    expect(slow.mock.calls[0]![1]?.signal).toBeUndefined()
  })

  it('gives each request of the language read 30 seconds by default', () => {
    expect(buildRead.timeout).toBe(30_000)
  })

  it('reads no languages, with a warning, when an anonymous build is shown none', async () => {
    stubDrupal('https://hidden.test', { langcodes: [] })
    expect(await getLanguages(options('https://hidden.test'))).toEqual([])
    expect(warn).toHaveBeenCalledWith(expect.stringMatching(/^Drupal at https:\/\/hidden\.test lists languages but shows none to an anonymous build, so no language prefixes are proxied or routed\. Set build credentials/))
  })

  it('reads no languages, and warns nothing, for a site without the language module', async () => {
    warn.mockClear()
    stubDrupal('https://monolingual.test', { listed: false })
    expect(await getLanguages(options('https://monolingual.test'))).toEqual([])
    expect(warn).not.toHaveBeenCalled()
  })

  // One anonymous request answers it: the index lists no language type, so there is no sign-in and no other read.
  it('reads only the anonymous index on a site without the language module, with no sign-in', async () => {
    const fetchMock = stubDrupal('https://monolingual-signed.test', { listed: false })
    const languages = await getLanguages({ ...options('https://monolingual-signed.test'), build: { auth: { clientId: 'build', clientSecret: 'secret' } } })
    expect(languages).toEqual([])
    expect(fetchMock.mock.calls.map(([input]) => new URL(input).pathname)).toEqual(['/jsonapi'])
    expect(authorizations(fetchMock, /^\/jsonapi$/)).toEqual([undefined])
  })

  it('probes the other languages at once', async () => {
    const fetchMock = stubDrupal('https://concurrent.test', { langcodes: ['en', 'es', 'fr', 'de'], prefixed: ['es', 'fr', 'de'] })
    let inFlight = 0
    let most = 0
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      if (!/^\/[a-z]{2}\/jsonapi$/.test(new URL(input).pathname)) return fetchMock(input, init)
      most = Math.max(most, ++inFlight)
      await new Promise((resolve) => setTimeout(resolve, 20))
      inFlight--
      return fetchMock(input, init)
    })
    expect(await getLanguages(options('https://concurrent.test'))).toHaveLength(4)
    expect(most).toBe(3)
  })
})

// 0.26.0 used the `prefixes` option alone when Drupal could not be read, and took the default language from it.
describe('optionLanguages()', () => {
  it('lists the languages the prefixes option names, the one with no prefix as the default', () => {
    expect(optionLanguages({ prefixes: { en: '', es: 'spanish' } })).toEqual([{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'spanish' }])
  })

  it('marks the language the defaultLangcode option names, over the one with no prefix', () => {
    expect(optionLanguages({ prefixes: { en: '', es: 'es' }, defaultLangcode: 'es' })).toEqual([{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'es', default: true }])
    expect(optionLanguages({ prefixes: { en: 'en', es: 'es' } })).toEqual([{ langcode: 'en', prefix: 'en' }, { langcode: 'es', prefix: 'es' }])
  })

  it('lists none without the option, and leaves out a value that is not a string', () => {
    expect(optionLanguages({})).toEqual([])
    expect(optionLanguages({ prefixes: { en: '', es: 1, fr: null } as unknown as Record<string, string> })).toEqual([{ langcode: 'en', prefix: '', default: true }])
  })
})

describe('defaultLangcodeOf()', () => {
  const prefixed = [{ langcode: 'en', prefix: 'en', default: true as const }, { langcode: 'es', prefix: 'es' }]

  it('takes the language Drupal answers an unprefixed request in, beside a partial prefixes option', () => {
    expect(defaultLangcodeOf({ prefixes: { es: 'espanol' } }, [{ langcode: 'en', prefix: '', default: true }, { langcode: 'es', prefix: 'espanol' }, { langcode: 'fr', prefix: 'fr' }])).toBe('en')
  })

  it('takes the language the prefixes option gives an empty prefix, when Drupal was not read', () => {
    expect(defaultLangcodeOf({ prefixes: { en: '', es: 'espanol' } }, [])).toBe('en')
  })

  it('takes the language Drupal marks as its default when every language has a prefix', () => {
    expect(defaultLangcodeOf({}, prefixed)).toBe('en')
    expect(defaultLangcodeOf({ prefixes: { en: 'english', es: 'es' } }, prefixed)).toBe('en')
  })

  it('takes the defaultLangcode option as it is, over both', () => {
    expect(defaultLangcodeOf({ prefixes: { en: 'en', es: 'es' }, defaultLangcode: 'es' }, prefixed)).toBe('es')
    expect(defaultLangcodeOf({ prefixes: { en: '', es: 'es' }, defaultLangcode: 'es' }, prefixed)).toBe('es')
  })

  it('gives none when nothing names a default language', () => {
    expect(defaultLangcodeOf({}, [])).toBeUndefined()
    expect(defaultLangcodeOf({ defaultLangcode: '' }, [{ langcode: 'en', prefix: 'en' }])).toBeUndefined()
  })
})
