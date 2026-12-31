import { describe, expect, it } from 'vitest'
import { DruxtClient } from '../../packages/client/src'
import { BASE_URL, drupal, index, json } from './fake-drupal'

/** A Drupal serving Spanish under /spanish and English unprefixed, as `language.negotiation` may configure it. */
const site = () => drupal({
  'GET /jsonapi': index('', ['node--article']),
  'GET /spanish/jsonapi': index('/spanish', ['node--article']),
  'GET /fr/jsonapi': index('/fr', ['node--article']),
  'GET /jsonapi/node/article': json({ data: [] }),
  'GET /spanish/jsonapi/node/article': json({ data: [] }),
  'GET /fr/jsonapi/node/article': json({ data: [] }),
})

const paths = (calls: Array<{ url: string }>) => calls.map((call) => new URL(call.url, BASE_URL).pathname)

describe('a client with the languages\' prefixes', () => {
  it('reads a langcode under its configured prefix, the default language unprefixed, and an unknown langcode as itself', async () => {
    const fake = site()
    const client = new DruxtClient(BASE_URL, { fetch: fake.fetch, prefixes: { en: '', es: 'spanish' } })
    await client.getCollection('node--article', undefined, 'es')
    await client.getCollection('node--article', undefined, 'en')
    await client.getCollection('node--article', undefined, 'fr')
    expect(paths(fake.calls)).toEqual(['/spanish/jsonapi', '/spanish/jsonapi/node/article', '/jsonapi', '/jsonapi/node/article', '/fr/jsonapi', '/fr/jsonapi/node/article'])
    expect(client.urlPrefix('es')).toBe('spanish')
    expect(client.urlPrefix('en')).toBe('')
    expect(client.urlPrefix()).toBe('')
  })

  // Drupal's index lists no `views--` type, so a View is read from its conventional URL.
  it('reads a type the index does not list under its langcode\'s configured prefix too', async () => {
    const fake = drupal({
      'GET /jsonapi': index('', ['node--article']),
      'GET /spanish/jsonapi': index('/spanish', ['node--article']),
      'GET /spanish/jsonapi/views/recipes/block': { data: [] },
      'GET /spanish/jsonapi/views/recipes/block/field': { data: [] },
      'GET /spanish/jsonapi/views/recipes': { data: [] },
      'GET /jsonapi/views/recipes/block': { data: [] },
    })
    const client = new DruxtClient(BASE_URL, { fetch: fake.fetch, prefixes: { en: '', es: 'spanish' } })
    await client.getResource('views--recipes', 'block', undefined, 'es')
    await client.getRelated('views--recipes', 'block', 'field', undefined, 'es')
    await client.getCollection('views--recipes', undefined, 'es')
    await client.getResource('views--recipes', 'block', undefined, 'en')
    expect(paths(fake.calls)).toEqual([
      '/spanish/jsonapi',
      '/spanish/jsonapi/views/recipes/block',
      '/spanish/jsonapi/views/recipes/block/field',
      '/spanish/jsonapi/views/recipes',
      '/jsonapi',
      '/jsonapi/views/recipes/block',
    ])
  })

  it('takes a prefix given as such, and a langcode as the prefix with no map, as before', async () => {
    const fake = site()
    const client = new DruxtClient(BASE_URL, { fetch: fake.fetch })
    await client.getCollection('node--article', undefined, 'fr')
    expect(paths(fake.calls)).toEqual(['/fr/jsonapi', '/fr/jsonapi/node/article'])
    const mapped = new DruxtClient(BASE_URL, { fetch: fake.fetch, prefixes: { es: 'spanish' } })
    expect(mapped.urlPrefix('spanish')).toBe('spanish')
  })

  // 0.26.0 sent a request without a langcode under the default language's prefix. On a site with every language
  // under a prefix, Drupal has no unprefixed JSON:API in a language the site chose.
  it('sends a request without a langcode to the default language, under its prefix', async () => {
    const fake = drupal({ 'GET /en/jsonapi': index('/en', ['node--article']) })
    const client = new DruxtClient(BASE_URL, { fetch: fake.fetch, prefixes: { en: 'en', es: 'es' }, defaultLangcode: 'en' })
    expect(client.urlPrefix()).toBe('en')
    expect(client.urlPrefix('es')).toBe('es')
    expect((await client.getIndex('node--article'))?.href).toBe('/en/jsonapi/node/article')
    expect(paths(fake.calls)).toEqual(['/en/jsonapi'])
  })

  it('reaches a default language the map lacks under its langcode, as any langcode the map lacks', () => {
    const lacking = new DruxtClient(BASE_URL, { prefixes: { es: 'spanish' }, defaultLangcode: 'en' })
    expect(lacking.urlPrefix('en')).toBe('en')
    expect(lacking.urlPrefix()).toBe('en')
    // A default language served with no prefix is asked for unprefixed.
    expect(new DruxtClient(BASE_URL, { prefixes: { en: '', es: 'spanish' }, defaultLangcode: 'en' }).urlPrefix()).toBe('')
    // Without the map, a default language changes nothing.
    expect(new DruxtClient(BASE_URL, { defaultLangcode: 'en' }).urlPrefix()).toBe('')
  })

  it('sends a request without a langcode unprefixed when the site names no default language', () => {
    expect(new DruxtClient(BASE_URL, { prefixes: { en: 'en', es: 'es' } }).urlPrefix()).toBe('')
  })

  it('reads a View, which the index does not list, under the configured prefix too', async () => {
    const fake = drupal({
      'GET /jsonapi': index('', ['node--article']),
      'GET /spanish/jsonapi': index('/spanish', ['node--article']),
      'GET /spanish/jsonapi/views/recipes/block': json({ data: [] }),
      'GET /spanish/jsonapi/views/recipes/block/field': json({ data: [] }),
      'GET /jsonapi/views/recipes/block': json({ data: [] }),
    })
    const client = new DruxtClient(BASE_URL, { fetch: fake.fetch, prefixes: { en: '', es: 'spanish' } })
    await client.getResource('views--recipes', 'block', undefined, 'es')
    await client.getRelated('views--recipes', 'block', 'field', undefined, 'es')
    await client.getResource('views--recipes', 'block', undefined, 'en')
    expect(paths(fake.calls).filter((path) => path.includes('/views/'))).toEqual([
      '/spanish/jsonapi/views/recipes/block',
      '/spanish/jsonapi/views/recipes/block/field',
      '/jsonapi/views/recipes/block',
    ])
  })

  // 1.x code passes null for no langcode. It is the default language, and never the text `null` in a URL.
  it('reads null as no langcode, never as a prefix named null', async () => {
    const fake = drupal({
      'GET /jsonapi': index('', ['node--article']),
      'GET /jsonapi/views/recipes/block': json({ data: [] }),
    })
    const client = new DruxtClient(BASE_URL, { fetch: fake.fetch })
    expect(client.urlPrefix(null)).toBe('')
    await client.getResource('views--recipes', 'block', undefined, null as unknown as string)
    expect(paths(fake.calls)).toEqual(['/jsonapi', '/jsonapi/views/recipes/block'])
  })
})

// 0.26.0 made a prefix with characters outside ASCII, or with a character a URL reserves, work. A `#` or a `?` written
// into a URL as it is would end the request's path, and Drupal would be asked for another resource.
describe('a prefix with a character a URL reserves', () => {
  const prefixes = { en: '', fr: 'a%23b', de: 'a#b', it: '50%' }

  it('asks for the index under the prefix as one path segment, however the site wrote it', async () => {
    const fake = drupal({})
    const client = new DruxtClient(BASE_URL, { fetch: fake.fetch, prefixes })
    for (const langcode of ['fr', 'de', 'it']) await client.getIndex(undefined, langcode).catch(() => undefined)
    expect(fake.calls.map((call) => call.url)).toEqual([`${BASE_URL}/a%23b/jsonapi`, `${BASE_URL}/a%23b/jsonapi`, `${BASE_URL}/50%25/jsonapi`])
  })

  it('reads a type the index does not list under the same segment', async () => {
    const fake = drupal({ 'GET /a%23b/jsonapi': index('/a%23b', ['node--article']), 'GET /a%23b/jsonapi/views/recipes/block': json({ data: [] }) })
    const client = new DruxtClient(BASE_URL, { fetch: fake.fetch, prefixes })
    await client.getResource('views--recipes', 'block', undefined, 'de')
    expect(fake.calls.map((call) => call.url)).toEqual([`${BASE_URL}/a%23b/jsonapi`, `${BASE_URL}/a%23b/jsonapi/views/recipes/block`])
  })

  it('puts a link of another language\'s index back under the segment, not under the text', async () => {
    // The index asked under `a#b`, answered with the unprefixed index's links.
    const fake = drupal({ 'GET /a%23b/jsonapi': index('', ['node--article']) })
    const client = new DruxtClient(BASE_URL, { fetch: fake.fetch, prefixes })
    expect((await client.getIndex('node--article', 'de'))?.href).toBe('/a%23b/jsonapi/node/article')
  })
})

// With a default language that has no prefix, Drupal's Dynamic Page Cache can answer one language's index with the
// links of another's. Following them, a Spanish request reads English, or an English one Spanish.
describe('an index whose links name another language\'s prefix', () => {
  /** The href a client reads for articles, from an index asked for a langcode. */
  const href = async (routes: Record<string, object>, prefixes: Record<string, string> | undefined, langcode?: string) => {
    const { fetch } = drupal(routes)
    return (await new DruxtClient(BASE_URL, { fetch, prefixes }).getIndex('node--article', langcode))?.href
  }

  it('puts a link back under the prefix the index was asked at, in either direction', async () => {
    const prefixes = { en: '', es: 'es' }
    // The Spanish index with the default language's links, and the default language's with the Spanish ones.
    expect(await href({ 'GET /es/jsonapi': index('', ['node--article']) }, prefixes, 'es')).toBe('/es/jsonapi/node/article')
    expect(await href({ 'GET /jsonapi': index('/es', ['node--article']) }, prefixes, 'en')).toBe('/jsonapi/node/article')
    // Each language with a prefix of its own.
    const named = { en: 'english', es: 'spanish' }
    expect(await href({ 'GET /spanish/jsonapi': index('/english', ['node--article']) }, named, 'es')).toBe('/spanish/jsonapi/node/article')
    expect(await href({ 'GET /english/jsonapi': index('/spanish', ['node--article']) }, named, 'en')).toBe('/english/jsonapi/node/article')
  })

  it('leaves a link under its own prefix, and one under a first segment that is no known prefix, as Drupal wrote it', async () => {
    const prefixes = { en: '', es: 'es' }
    expect(await href({ 'GET /es/jsonapi': index('/es', ['node--article']) }, prefixes, 'es')).toBe('/es/jsonapi/node/article')
    expect(await href({ 'GET /jsonapi': index('', ['node--article']) }, prefixes, 'en')).toBe('/jsonapi/node/article')
    // Without the map no prefix is known, so only the unprefixed endpoint is put under the prefix asked at.
    expect(await href({ 'GET /jsonapi': index('/es', ['node--article']) }, undefined)).toBe('/es/jsonapi/node/article')
    expect(await href({ 'GET /jsonapi': index('/drupal', ['node--article']) }, prefixes, 'en')).toBe('/drupal/jsonapi/node/article')
  })

  it('knows a prefix Drupal encodes in its links as the one in the map', async () => {
    const prefixes = { en: '', es: 'es', fr: 'français' }
    // Drupal writes `français` as `fran%C3%A7ais`. The French links, given to the Spanish index and to the unprefixed one.
    expect(await href({ 'GET /es/jsonapi': index('/fran%C3%A7ais', ['node--article']) }, prefixes, 'es')).toBe('/es/jsonapi/node/article')
    expect(await href({ 'GET /jsonapi': index('/fran%C3%A7ais', ['node--article']) }, prefixes, 'en')).toBe('/jsonapi/node/article')
    // A segment that is no valid encoding is compared as it is, and left alone.
    expect(await href({ 'GET /es/jsonapi': index('/%E0%A4%A', ['node--article']) }, prefixes, 'es')).toBe('/%E0%A4%A/jsonapi/node/article')
  })

  it('leaves a link under its own encoded prefix as Drupal wrote it, in either spelling of the prefix', async () => {
    const prefixes = { en: '', es: 'es', fr: 'français' }
    const french = index('/fran%C3%A7ais', ['node--article'])
    // Asked by langcode, which the map gives as `français`, and by the prefix itself as written and as encoded. Each
    // request writes the prefix as one encoded path segment, as a URL sends it.
    expect(await href({ 'GET /fran%C3%A7ais/jsonapi': french }, prefixes, 'fr')).toBe('/fran%C3%A7ais/jsonapi/node/article')
    expect(await href({ 'GET /fran%C3%A7ais/jsonapi': french }, prefixes, 'français')).toBe('/fran%C3%A7ais/jsonapi/node/article')
    expect(await href({ 'GET /fran%C3%A7ais/jsonapi': french }, prefixes, 'fran%C3%A7ais')).toBe('/fran%C3%A7ais/jsonapi/node/article')
  })

  it('takes a prefix named like the endpoint, or starting with its name, for a prefix when the endpoint follows it', async () => {
    const same = { en: '', es: 'jsonapi' }
    expect(await href({ 'GET /jsonapi/jsonapi': index('', ['node--article']) }, same, 'es')).toBe('/jsonapi/jsonapi/node/article')
    expect(await href({ 'GET /jsonapi/jsonapi': index('/jsonapi', ['node--article']) }, same, 'es')).toBe('/jsonapi/jsonapi/node/article')
    expect(await href({ 'GET /jsonapi': index('/jsonapi', ['node--article']) }, same, 'en')).toBe('/jsonapi/node/article')
    const longer = { en: '', es: 'jsonapi-es' }
    expect(await href({ 'GET /jsonapi-es/jsonapi': index('/jsonapi-es', ['node--article']) }, longer, 'es')).toBe('/jsonapi-es/jsonapi/node/article')
    expect(await href({ 'GET /jsonapi': index('/jsonapi-es', ['node--article']) }, longer, 'en')).toBe('/jsonapi/node/article')
    expect(await href({ 'GET /jsonapi-es/jsonapi': index('', ['node--article']) }, longer, 'es')).toBe('/jsonapi-es/jsonapi/node/article')
  })
})
