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

  it('takes a prefix given as such, and a langcode as the prefix with no map, as before', async () => {
    const fake = site()
    const client = new DruxtClient(BASE_URL, { fetch: fake.fetch })
    await client.getCollection('node--article', undefined, 'fr')
    expect(paths(fake.calls)).toEqual(['/fr/jsonapi', '/fr/jsonapi/node/article'])
    const mapped = new DruxtClient(BASE_URL, { fetch: fake.fetch, prefixes: { es: 'spanish' } })
    expect(mapped.urlPrefix('spanish')).toBe('spanish')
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
