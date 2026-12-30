import { createApp, createRouter, toWebHandler } from 'h3'
import type { EventHandler } from 'h3'
import { createStorage } from 'unstorage'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { blocksFile } from '../../packages/blocks/src/utils/file'
import { DruxtClient } from '../../packages/client/src'
import { BASE_URL, drupal, index, json, requested } from './fake-drupal'
import type { Call } from './fake-drupal'
import umamiEn from './fixtures/blocks/placements.umami.en.json'
import umamiEs from './fixtures/blocks/placements.umami.es.json'
import { INHERITED_KEYS } from '../inherited'

const runtime = vi.hoisted(() => ({ storage: undefined as unknown, client: undefined as unknown, settings: {} as Record<string, unknown> }))
vi.mock('nitropack/runtime', () => ({ useStorage: () => runtime.storage, defineNitroPlugin: (plugin: unknown) => plugin }))
vi.mock('#imports', () => ({ useRuntimeConfig: () => ({ app: { buildId: 'b1' }, public: { druxt: { baseUrl: BASE_URL } } }) }))
// The real hold, which core's server entry exports, with the clients and the settings mocked.
vi.mock('@druxt/core/server', async () => ({
  createDruxtConfigHold: (await import('../../packages/core/src/runtime/server/hold')).createDruxtConfigHold,
  useDruxtServerClient: async () => runtime.client,
  useDruxtAnonymousClient: async () => runtime.client,
  druxtSettingsFrom: async () => runtime.settings,
}))
// A site with the umami theme's placements, that serves English unprefixed under `en` and Spanish under `es`.
vi.mock('#druxt/blocks', async () => {
  const placements = (await import('./fixtures/blocks/placements.umami.en.json')).default.data
  const blocks = Object.fromEntries(placements.flatMap((p) => [[p.id, 'umami'], [p.attributes.drupal_internal__id, 'umami']]))
  return { themes: ['umami'], blocks }
})
// The site's languages, as core's build read them: the one read every module shares.
vi.mock('#druxt/languages', () => ({ languages: [{ langcode: 'en', prefix: 'en' }, { langcode: 'es', prefix: 'es' }] }))

const { DRUXT_E08001, placementLangcode, readBlockIndex, readPlacements, servedIndex, trimPlacement } = await import('../../packages/blocks/src/runtime/server/placements')
const { heldPlacements, usePlacementHold } = await import('../../packages/blocks/src/runtime/server/plugins/blocks')

type Reply = Parameters<typeof drupal>[0][string]
let calls: Call[]
/** A Drupal with the umami placements in English and Spanish, and the routes given. */
const site = (routes: Record<string, Reply> = {}) => {
  const fake = drupal({
    'GET /en/jsonapi': index('/en', ['block--block']),
    'GET /es/jsonapi': index('/es', ['block--block']),
    'GET /jsonapi': index('', ['block--block']),
    'GET /en/jsonapi/block/block': () => json(umamiEn),
    'GET /es/jsonapi/block/block': () => json(umamiEs),
    'GET /jsonapi/block/block': () => json(umamiEn),
    ...routes,
  })
  calls = fake.calls
  runtime.client = new DruxtClient(BASE_URL, { fetch: fake.fetch })
  return runtime.client as DruxtClient
}
/** The placement reads, without the index. */
const reads = () => requested(calls).filter((call) => call.includes('/block/block'))

/** The placements routes, served alone, as Nitro serves them. */
const serve = async () => {
  const handler = (await import('../../packages/blocks/src/runtime/server/routes/region')).default as EventHandler
  const one = (await import('../../packages/blocks/src/runtime/server/routes/block')).default as EventHandler
  return toWebHandler(createApp().use(createRouter().get('/api/_druxt/blocks/-/:prefix/:block', one).get('/api/_druxt/blocks/:theme/:prefix', handler)))
}

/** The permissions a refused read's message names. */
const REFUSED = [DRUXT_E08001, 'access druxt resources', 'administer blocks', 'druxt.build.auth']

beforeEach(async () => {
  runtime.storage = createStorage()
  runtime.settings = {}
  site()
  await usePlacementHold().clear()
})

describe('readPlacements()', () => {
  it('reads one theme under one prefix, filtered by theme and sorted by weight, keeping each placement\'s type, id and attributes', async () => {
    const placements = await readPlacements(site(), 'umami', 'en')
    expect(reads()).toHaveLength(1)
    const url = new URL(calls.find((call) => call.url.includes('/block/block'))!.url)
    expect(url.pathname).toBe('/en/jsonapi/block/block')
    expect(url.searchParams.get('filter[theme]')).toBe('umami')
    expect(placements.map((p) => p.attributes.weight)).toEqual([...placements.map((p) => p.attributes.weight)].sort((a, b) => a - b))
    for (const placement of placements) {
      expect(Object.keys(placement)).toEqual(['type', 'id', 'attributes'])
      expect(Object.keys(placement.attributes).sort()).toEqual(['dependencies', 'drupal_internal__id', 'plugin', 'region', 'settings', 'status', 'theme', 'visibility', 'weight'])
    }
    expect(JSON.stringify(placements)).not.toContain(BASE_URL)
  })

  it('drops a disabled placement, which never renders', async () => {
    const disabled = { ...umamiEn.data[0]!, attributes: { ...umamiEn.data[0]!.attributes, status: false } }
    site({ 'GET /en/jsonapi/block/block': () => json({ ...umamiEn, data: [disabled, ...umamiEn.data.slice(1)] }) })
    const placements = await readPlacements(runtime.client as DruxtClient, 'umami', 'en')
    expect(placements.map((p) => p.id)).not.toContain(disabled.id)
    expect(placements).toHaveLength(umamiEn.data.length - 1)
  })

  it('throws a TypeError naming the theme for an empty one, with no read', async () => {
    await expect(readPlacements(site(), '', 'en')).rejects.toThrow(TypeError)
    await expect(readPlacements(site(), '', 'en')).rejects.toThrow(/theme/)
    expect(reads()).toEqual([])
  })

  it('keeps the attributes druxt.blocks.query.fields names too', async () => {
    const [placement] = await readPlacements(site(), 'umami', 'en', ['langcode'])
    expect(placement!.attributes.langcode).toBe('en')
    // 0.26.0 (#1160): the site's field list adds to what a block needs, and takes none of it away. Without its
    // dependencies a content block could not find its content.
    for (const name of ['dependencies', 'plugin', 'settings', 'visibility', 'region', 'weight']) expect(placement!.attributes, name).toHaveProperty(name)
  })

  it('throws DRUXT_E08001, naming the permissions and the build credentials, when Drupal refuses the read', async () => {
    site({ 'GET /en/jsonapi/block/block': () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403) })
    const error = await readPlacements(runtime.client as DruxtClient, 'umami', 'en').catch((e: Error) => e)
    expect(error).toBeInstanceOf(Error)
    for (const text of REFUSED) expect((error as Error).message).toContain(text)
  })

  it('throws DRUXT_E08001 when Drupal omits every placement, naming the permission Drupal names', async () => {
    site({
      'GET /en/jsonapi/block/block': () => json({
        data: [],
        meta: { omitted: { detail: 'Some resources have been omitted because of insufficient authorization.', links: { 'item--a': { href: `${BASE_URL}/en/jsonapi/block/block/a`, meta: { rel: 'item', detail: 'The \'access druxt resources\' permission is required.' } } } } },
        links: { self: { href: `${BASE_URL}/en/jsonapi/block/block` } },
      }),
    })
    const error = await readPlacements(runtime.client as DruxtClient, 'umami', 'en').catch((e: Error) => e)
    for (const text of REFUSED) expect((error as Error).message).toContain(text)
  })

  it('keeps the placements Drupal shows when it omits only some', async () => {
    site({ 'GET /en/jsonapi/block/block': () => json({ ...umamiEn, meta: { omitted: { detail: 'Some resources have been omitted.', links: { 'item--a': { href: '', meta: { rel: 'item', detail: 'The current user is not allowed to GET the selected resource.' } } } } } }) })
    expect(await readPlacements(runtime.client as DruxtClient, 'umami', 'en')).toHaveLength(umamiEn.data.length)
  })
})

describe('readBlockIndex()', () => {
  it('reads the themes with placements, and each placement\'s theme by id and uuid, at build', async () => {
    const { themes, blocks } = await readBlockIndex(site())
    expect(themes).toEqual(['umami'])
    expect(blocks.umami_branding).toBe('umami')
    expect(blocks[umamiEn.data[0]!.id]).toBe('umami')
    expect(new URL(calls.at(-1)!.url).searchParams.get('fields[block--block]')).toBe('drupal_internal__id,theme')
  })

  it('reads nothing when Drupal\'s JSON:API does not list placements', async () => {
    site({ 'GET /jsonapi': index('', ['node--article']) })
    expect(await readBlockIndex(runtime.client as DruxtClient)).toEqual({ themes: [], blocks: {} })
    expect(reads()).toEqual([])
  })

  it('throws DRUXT_E08001 when Drupal refuses the build\'s read', async () => {
    site({ 'GET /jsonapi/block/block': () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403) })
    const error = await readBlockIndex(runtime.client as DruxtClient).catch((e: Error) => e)
    for (const text of REFUSED) expect((error as Error).message).toContain(text)
  })
})

// A placement's machine name is Drupal's own. It can be one every object inherits a member for.
describe.each(INHERITED_KEYS)('a placement named %s', (name) => {
  it('is in the index the build reads and serves, with its theme', async () => {
    const placement = { type: 'block--block', id: 'p1', attributes: { drupal_internal__id: name, theme: 'umami' } }
    site({ 'GET /jsonapi/block/block': () => json({ data: [placement] }) })
    const index = servedIndex(await readBlockIndex(runtime.client as DruxtClient))
    expect(Object.entries(index.blocks)).toEqual([[name, 'umami'], ['p1', 'umami']])
  })

  it('is in the file the build writes for the server', async () => {
    const source = blocksFile({ themes: ['umami'], blocks: Object.fromEntries([[name, 'umami'], ['p1', 'umami']]) })
    const { themes, blocks } = await import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`) as { themes: string[], blocks: Record<string, string> }
    expect(themes).toEqual(['umami'])
    expect(Object.entries(blocks)).toEqual([[name, 'umami'], ['p1', 'umami']])
  })
})

describe('servedIndex()', () => {
  const index = { themes: ['claro', 'olivero', 'umami'], blocks: { claro_content: 'claro', olivero_content: 'olivero', umami_content: 'umami' } }

  it('serves every theme but the admin themes, with their placements alone', () => {
    expect(servedIndex(index)).toEqual({ themes: ['olivero', 'umami'], blocks: { olivero_content: 'olivero', umami_content: 'umami' } })
  })

  // A new install of Drupal places blocks in core's Default Admin theme, which sorts before a site's own theme.
  it('counts Drupal core\'s default_admin as an admin theme, beside claro and gin', () => {
    const core = { themes: ['claro', 'default_admin', 'gin', 'umami'], blocks: { claro_content: 'claro', default_admin_content: 'default_admin', gin_content: 'gin', umami_content: 'umami' } }
    expect(servedIndex(core)).toEqual({ themes: ['umami'], blocks: { umami_content: 'umami' } })
  })

  it('serves the themes druxt.blocks.themes lists, an admin theme too', () => {
    expect(servedIndex(index, ['umami', 'claro'])).toEqual({ themes: ['claro', 'umami'], blocks: { claro_content: 'claro', umami_content: 'umami' } })
  })
})

describe('placementLangcode()', () => {
  const languages = [{ langcode: 'en', prefix: 'fr' }, { langcode: 'fr', prefix: 'french' }]

  it('reads `-` as no language, a langcode as itself and a prefix as its language, and nothing else', () => {
    expect(placementLangcode('-', languages)).toBe('')
    expect(placementLangcode('en', languages)).toBe('en')
    expect(placementLangcode('fr', languages)).toBe('fr')
    expect(placementLangcode('french', languages)).toBe('fr')
    expect(placementLangcode('de', languages)).toBeUndefined()
  })

  it('reads a prefix two languages share as the default language', () => {
    expect(placementLangcode('eu', [{ langcode: 'nl', prefix: 'eu' }, { langcode: 'de', prefix: 'eu', default: true }])).toBe('de')
  })
})

describe('the placements route', () => {
  it('answers a theme\'s placements without links, read once, and 304 to its ETag', async () => {
    const handle = await serve()
    const response = await handle(new Request('http://site.test/api/_druxt/blocks/umami/en'))
    expect(response.status).toBe(200)
    expect(response.headers.get('cache-control')).toBe('no-cache')
    const body = await response.json() as Array<Record<string, unknown>>
    expect(body.map((p) => (p.attributes as { drupal_internal__id: string }).drupal_internal__id)).toContain('umami_branding')
    expect(JSON.stringify(body)).not.toContain('links')
    expect(JSON.stringify(body)).not.toContain(BASE_URL)

    const etag = response.headers.get('etag')!
    expect(etag).toMatch(/^".+"$/)
    const again = await handle(new Request('http://site.test/api/_druxt/blocks/umami/en', { headers: { 'if-none-match': etag } }))
    expect(again.status).toBe(304)
    expect(reads()).toEqual([`GET /en/jsonapi/block/block?${new URL(calls.find((call) => call.url.includes('/block/block'))!.url).search.slice(1)}`])
  })

  it('reads each prefix apart, Spanish labels under es', async () => {
    const handle = await serve()
    const labels = async (prefix: string) => ((await (await handle(new Request(`http://site.test/api/_druxt/blocks/umami/${prefix}`))).json()) as Array<{ attributes: { drupal_internal__id: string, settings: { label: string } } }>)
      .find((p) => p.attributes.drupal_internal__id === 'umami_branding')!.attributes.settings.label
    expect(await labels('en')).toBe('Site branding')
    expect(await labels('es')).toBe('Marca del sitio')
    expect(reads()).toHaveLength(2)
  })

  it('finds nothing, with no read, for a theme or a prefix the build did not see', async () => {
    const handle = await serve()
    expect((await handle(new Request('http://site.test/api/_druxt/blocks/claro/en'))).status).toBe(404)
    expect((await handle(new Request('http://site.test/api/_druxt/blocks/umami/fr'))).status).toBe(404)
    expect(reads()).toEqual([])
  })

  it('answers DRUXT_E08001, naming the permissions, when Drupal refuses the read', async () => {
    site({ 'GET /en/jsonapi/block/block': () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403) })
    const handle = await serve()
    const response = await handle(new Request('http://site.test/api/_druxt/blocks/umami/en'))
    expect(response.status).toBe(502)
    const body = await response.json() as { data?: { code?: string, message?: string } }
    expect(body.data?.code).toBe(DRUXT_E08001)
    for (const text of REFUSED) expect(body.data?.message).toContain(text)
  })
})

// What a server render reads through, in place of the route. DruxtSite renders the page alone for its 404, and an
// error for any other failure, so the two must stay apart.
describe('the server render\'s read of a theme', () => {
  it('rejects with a 404, with no read, for a theme or a language the build did not see', async () => {
    for (const [theme, lang] of [['claro', 'en'], ['stark', undefined], ['umami', 'fr']] as const) {
      const error = await heldPlacements(theme, lang).then(() => undefined, (err: unknown) => err)
      expect((error as { statusCode?: number } | undefined)?.statusCode, `${theme} in ${lang}`).toBe(404)
    }
    expect(reads()).toEqual([])
  })

  it.each([403, 404, 500])('rejects with no 404 when Drupal answers the read with a %i', async (status) => {
    site({ 'GET /en/jsonapi/block/block': () => json({ errors: [{ status: String(status), title: 'Failed' }] }, status) })
    const error = await heldPlacements('umami', 'en').then(() => undefined, (err: unknown) => err)
    expect(error).toBeInstanceOf(Error)
    expect((error as { statusCode?: number }).statusCode).not.toBe(404)
    expect(reads()).toHaveLength(1)
  })
})

describe('the one-placement route', () => {
  const BRANDING = umamiEn.data.find((p) => p.attributes.drupal_internal__id === 'umami_branding')!

  it('answers a placement by machine name or uuid, with its theme and without links, and 304 to its ETag', async () => {
    const handle = await serve()
    for (const name of ['umami_branding', BRANDING.id]) {
      const response = await handle(new Request(`http://site.test/api/_druxt/blocks/-/es/${name}`))
      expect(response.status).toBe(200)
      expect(response.headers.get('cache-control')).toBe('no-cache')
      const body = await response.json() as { theme: string, placement: { id: string, attributes: { settings: { label: string } } } }
      expect(body.theme).toBe('umami')
      expect(body.placement.id).toBe(BRANDING.id)
      expect(body.placement.attributes.settings.label).toBe('Marca del sitio')
      expect(JSON.stringify(body)).not.toContain('links')
      const again = await handle(new Request(`http://site.test/api/_druxt/blocks/-/es/${name}`, { headers: { 'if-none-match': response.headers.get('etag')! } }))
      expect(again.status).toBe(304)
    }
    // One read of the theme serves both.
    expect(reads()).toHaveLength(1)
  })

  it('finds nothing, with no read, for a placement or a prefix the build did not see, or a malformed name', async () => {
    const handle = await serve()
    expect((await handle(new Request('http://site.test/api/_druxt/blocks/-/en/%E0%A4%A'))).status).toBe(404)
    expect((await handle(new Request('http://site.test/api/_druxt/blocks/-/en/no_such_block'))).status).toBe(404)
    expect((await handle(new Request('http://site.test/api/_druxt/blocks/-/fr/umami_branding'))).status).toBe(404)
    expect(reads()).toEqual([])
  })

  it('answers DRUXT_E08001 when Drupal refuses the read', async () => {
    site({ 'GET /en/jsonapi/block/block': () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403) })
    const response = await (await serve())(new Request('http://site.test/api/_druxt/blocks/-/en/umami_branding'))
    expect(response.status).toBe(502)
    expect(((await response.json()) as { data?: { code?: string } }).data?.code).toBe(DRUXT_E08001)
  })
})

describe('the placements hold', () => {
  it('is emptied by druxt:cache:clear, so the next read asks Drupal again', async () => {
    const hooks: Record<string, () => Promise<void>> = {}
    const plugin = (await import('../../packages/blocks/src/runtime/server/plugins/blocks')).default as unknown as (app: unknown) => void
    plugin({ hooks: { hook: (name: string, fn: () => Promise<void>) => { hooks[name] = fn } } })
    await usePlacementHold().get('umami:en')
    await usePlacementHold().get('umami:en')
    expect(reads()).toHaveLength(1)
    await hooks['druxt:cache:clear']!()
    await usePlacementHold().get('umami:en')
    expect(reads()).toHaveLength(2)
  })
})

// `druxt.blocks.query.fields` names more attributes to keep. A placement has one only when Drupal sent it.
describe.each(INHERITED_KEYS)('trimPlacement(), asked to keep an attribute named %s', (name) => {
  const resource = { type: 'block--block', id: 'b1', attributes: { drupal_internal__id: 'b1', region: 'footer', weight: 0 } }

  it('keeps none the placement lacks, and the one it has', () => {
    expect(trimPlacement(resource as never, [name]).attributes).toEqual({ drupal_internal__id: 'b1', region: 'footer', weight: 0 })
    // `Object.fromEntries()` makes each key the object's own, `__proto__` too, as `JSON.parse()` does.
    const held = trimPlacement({ ...resource, attributes: { ...resource.attributes, ...Object.fromEntries([[name, 'Held']]) } } as never, [name])
    expect(Object.entries(held.attributes)).toContainEqual([name, 'Held'])
  })
})

// This is last, as it loads the server plugin again for another site.
describe('a site whose default language has a prefix', () => {
  // The default language is Spanish, under a prefix, and English has none. A read with no language is Spanish, so the
  // langcode reaches the client, which gives it its empty prefix.
  it('reads a langcode served with no prefix without one', async () => {
    const fake = drupal({
      'GET /jsonapi': index('', ['block--block']),
      'GET /es/jsonapi': index('/es', ['block--block']),
      'GET /jsonapi/block/block': () => json(umamiEn),
      'GET /es/jsonapi/block/block': () => json(umamiEs),
    })
    runtime.client = new DruxtClient(BASE_URL, { fetch: fake.fetch, prefixes: { en: '', es: 'es' }, defaultLangcode: 'es' })
    vi.resetModules()
    vi.doMock('#druxt/languages', () => ({ languages: [{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'es', default: true }] }))
    const { heldPlacements: held } = await import('../../packages/blocks/src/runtime/server/plugins/blocks')
    const label = async (name?: string) => (await held('umami', name)).find((p) => p.attributes.drupal_internal__id === 'umami_branding')!.attributes.settings.label
    expect(await label('en')).toBe('Site branding')
    expect(await label('es')).toBe('Marca del sitio')
    expect(await label()).toBe('Marca del sitio')
  })

  // A langcode can be the prefix of another language, as `pt` is of a Brazilian Portuguese served there.
  it('reads each language under its own prefix when a prefix is another language\'s langcode', async () => {
    const fake = drupal({
      'GET /fr/jsonapi': index('/fr', ['block--block']),
      'GET /french/jsonapi': index('/french', ['block--block']),
      'GET /fr/jsonapi/block/block': () => json(umamiEn),
      'GET /french/jsonapi/block/block': () => json(umamiEs),
    })
    runtime.client = new DruxtClient(BASE_URL, { fetch: fake.fetch, prefixes: { en: 'fr', fr: 'french' }, defaultLangcode: 'en' })
    vi.resetModules()
    vi.doMock('#druxt/languages', () => ({ languages: [{ langcode: 'en', prefix: 'fr', default: true }, { langcode: 'fr', prefix: 'french' }] }))
    const { heldPlacements: held } = await import('../../packages/blocks/src/runtime/server/plugins/blocks')
    const label = async (name?: string) => (await held('umami', name)).find((p) => p.attributes.drupal_internal__id === 'umami_branding')!.attributes.settings.label
    expect(await label('en')).toBe('Site branding')
    // The name is a langcode first, then the prefix of a language.
    expect(await label('fr')).toBe('Marca del sitio')
    expect(await label('french')).toBe('Marca del sitio')
    expect(await label()).toBe('Site branding')
    await expect(held('umami', 'de')).rejects.toMatchObject({ statusCode: 404 })
  })
})
