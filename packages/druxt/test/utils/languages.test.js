import consola from 'consola'
import { DruxtClient } from '../../src/client'
import { getLanguages } from '../../src/utils/languages'

const { stubLanguages } = require('../../../../test/languages')

const baseUrl = 'https://languages.test'

let site
afterEach(() => site && site.restore())

// A client of its own, without the index another test's site left.
const client = (url = baseUrl) => {
  const druxt = new DruxtClient(url)
  druxt.clearCache()
  return druxt
}
const read = () => getLanguages(client(), { endpoint: '/jsonapi' })

describe('getLanguages()', () => {
  test('a default language without a prefix, and another under its langcode', async () => {
    site = stubLanguages({ baseUrl, prefixes: { en: '', es: 'es' } })
    expect(await read()).toStrictEqual([
      { langcode: 'en', prefix: '', default: true },
      { langcode: 'es', prefix: 'es' },
    ])
  })

  test('a default language under a prefix of its own', async () => {
    site = stubLanguages({ baseUrl, prefixes: { en: 'english', es: 'es' } })
    expect(await read()).toStrictEqual([
      { langcode: 'en', prefix: 'english', default: true },
      { langcode: 'es', prefix: 'es' },
    ])
  })

  test('a prefix that is not the langcode, from decoupled settings, with no probe', async () => {
    site = stubLanguages({
      baseUrl,
      prefixes: { en: '', es: 'spanish' },
      decoupled: true,
    })
    expect(await read()).toStrictEqual([
      { langcode: 'en', prefix: '', default: true },
      { langcode: 'es', prefix: 'spanish' },
    ])
    expect(site.urls()).not.toContain('/es/jsonapi')
  })

  test("an index cached with another prefix's links still reads each prefix", async () => {
    const warn = jest.spyOn(consola, 'warn').mockImplementation(() => {})
    // The unprefixed index cached from /es/jsonapi, and /es/jsonapi's from /jsonapi.
    site = stubLanguages({
      baseUrl,
      prefixes: { en: '', es: 'es' },
      cachedAs: { '': 'es', es: '' },
    })
    try {
      expect(await read()).toStrictEqual([
        { langcode: 'en', prefix: '', default: true },
        { langcode: 'es', prefix: 'es' },
      ])
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  test('a prefix that cannot be read is taken to be the langcode, with a warning', async () => {
    const warn = jest.spyOn(consola, 'warn').mockImplementation(() => {})
    site = stubLanguages({ baseUrl, prefixes: { en: '', es: 'spanish' } })
    try {
      expect(await read()).toStrictEqual([
        { langcode: 'en', prefix: '', default: true },
        { langcode: 'es', prefix: 'es' },
      ])
      expect(warn.mock.calls.join(' ')).toContain("'es'")
    } finally {
      warn.mockRestore()
    }
  })

  test('a prefix the options give is used for its language, and the rest are read', async () => {
    const warn = jest.spyOn(consola, 'warn').mockImplementation(() => {})
    site = stubLanguages({
      baseUrl,
      prefixes: { en: '', es: 'spanish', fr: 'fr' },
    })
    try {
      expect(
        await getLanguages(client(), { prefixes: { es: 'spanish' } }),
      ).toStrictEqual([
        { langcode: 'en', prefix: '', default: true },
        { langcode: 'es', prefix: 'spanish' },
        { langcode: 'fr', prefix: 'fr' },
      ])
      // A prefix from the options is not asked for, so there is nothing to warn about.
      expect(site.urls()).not.toContain('/es/jsonapi')
      expect(warn).not.toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  test('a language only the options give is kept', async () => {
    site = stubLanguages({ baseUrl, prefixes: { en: '', es: 'es' } })
    expect(
      await getLanguages(client(), { prefixes: { fr: 'francais' } }),
    ).toStrictEqual([
      { langcode: 'en', prefix: '', default: true },
      { langcode: 'es', prefix: 'es' },
      { langcode: 'fr', prefix: 'francais' },
    ])
  })

  test('a Drupal that does not answer has the languages the options give', async () => {
    const warn = jest.spyOn(consola, 'warn').mockImplementation(() => {})
    site = stubLanguages({ baseUrl, prefixes: { en: '' }, down: true })
    try {
      expect(
        await getLanguages(client(), { prefixes: { en: '', es: 'spanish' } }),
      ).toStrictEqual([
        { langcode: 'en', prefix: '' },
        { langcode: 'es', prefix: 'spanish' },
      ])
      expect(warn).toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  test('a partial prefixes map with a default language it leaves out still reads the rest', async () => {
    site = stubLanguages({
      baseUrl,
      prefixes: { en: '', es: 'spanish' },
      decoupled: true,
    })
    // The client a Nuxt module reads with: the options' own prefixes and default language.
    const druxt = new DruxtClient(baseUrl, {
      prefixes: { en: '' },
      defaultLangcode: 'es',
    })
    druxt.clearCache()
    expect(await getLanguages(druxt, { prefixes: { en: '' } })).toStrictEqual([
      { langcode: 'en', prefix: '', default: true },
      { langcode: 'es', prefix: 'spanish' },
    ])
    // The read doesn't request anything under the prefix the client assumes for Spanish.
    expect(site.urls().filter((url) => url.startsWith('/es/'))).toStrictEqual(
      [],
    )
  })

  test('every request of the read gives up after a set time', async () => {
    const mockAxios = require('jest-mock-axios').default
    site = stubLanguages({ baseUrl, prefixes: { en: '', es: 'es', fr: 'fr' } })
    mockAxios.get.mockClear()
    await read()
    expect(mockAxios.get.mock.calls.length).toBeGreaterThan(3)
    for (const [url, config] of mockAxios.get.mock.calls) {
      expect([url, (config || {}).timeout]).toStrictEqual([url, 30000])
    }
    // Each is asked by its path on the base URL. Drupal builds its links on the scheme and host it saw, which behind
    // TLS or a proxy is not the base URL.
    expect(
      mockAxios.get.mock.calls
        .map(([url]) => url)
        .filter((url) => !url.startsWith('/')),
    ).toStrictEqual([])
  })

  test('a Drupal that never answers has the languages the options give, with a warning', async () => {
    const mockAxios = require('jest-mock-axios').default
    const warn = jest.spyOn(consola, 'warn').mockImplementation(() => {})
    const get = mockAxios.get.getMockImplementation()
    // As axios rejects a request that passes its timeout.
    mockAxios.get.mockImplementation(() =>
      Promise.reject(
        Object.assign(new Error('timeout of 30000ms exceeded'), {
          code: 'ECONNABORTED',
        }),
      ),
    )
    try {
      expect(
        await getLanguages(client(), { prefixes: { en: '', es: 'spanish' } }),
      ).toStrictEqual([
        { langcode: 'en', prefix: '' },
        { langcode: 'es', prefix: 'spanish' },
      ])
      expect(warn).toHaveBeenCalledTimes(1)
    } finally {
      mockAxios.get.mockImplementation(get)
      warn.mockRestore()
    }
  })

  test('one build reads once', async () => {
    site = stubLanguages({ baseUrl, prefixes: { en: '', es: 'es' } })
    const build = {}
    const first = await getLanguages(client(), { build })
    const requests = site.urls().length
    expect(await getLanguages(client(), { build })).toBe(first)
    expect(site.urls().length).toBe(requests)
  })

  test("one build keeps a caller's prefixes out of what another caller reads", async () => {
    site = stubLanguages({ baseUrl, prefixes: { en: '', es: 'es' } })
    const build = {}
    expect(
      await getLanguages(client(), { build, prefixes: { es: 'spanish' } }),
    ).toStrictEqual([
      { langcode: 'en', prefix: '', default: true },
      { langcode: 'es', prefix: 'spanish' },
    ])
    expect(await getLanguages(client(), { build })).toStrictEqual([
      { langcode: 'en', prefix: '', default: true },
      { langcode: 'es', prefix: 'es' },
    ])
  })

  test('one build reads once for callers that give the same prefixes', async () => {
    site = stubLanguages({ baseUrl, prefixes: { en: '', es: 'spanish' } })
    const build = {}
    await getLanguages(client(), { build, prefixes: { es: 'spanish' } })
    const requests = site.urls().length
    await getLanguages(client(), { build, prefixes: { es: 'spanish' } })
    expect(site.urls().length).toBe(requests)
  })

  test('a site without the language module has no languages', async () => {
    site = stubLanguages({ baseUrl, prefixes: { en: '' }, multilingual: false })
    expect(await read()).toStrictEqual([])
    expect(site.urls()).toStrictEqual(['/jsonapi'])
  })

  test('a Drupal whose endpoint does not answer has no languages, with a warning', async () => {
    const warn = jest.spyOn(consola, 'warn').mockImplementation(() => {})
    site = stubLanguages({ baseUrl, prefixes: { en: '' }, down: true })
    try {
      expect(await read()).toStrictEqual([])
      expect(warn).toHaveBeenCalled()
    } finally {
      warn.mockRestore()
    }
  })

  test('the Umami mock serves every language under its langcode', async () => {
    const languages = await getLanguages(
      client('https://api.umami.demo.druxtjs.org'),
      { endpoint: '/jsonapi' },
    )
    expect(
      languages.map(({ langcode, prefix }) => [langcode, prefix]),
    ).toStrictEqual([
      ['en', 'en'],
      ['es', 'es'],
    ])
  })
})
