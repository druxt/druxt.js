import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DruxtClient, clearHttpCache } from '../../packages/client/src'
import type { DruxtClientOptions } from '../../packages/client/src'
import { DRUXT_E09001, DRUXT_E09002, forgetSource, menuKey, menuLifetime, menuQuery, readMenu, resolveSource, runtime } from '../../packages/menu/src/runtime/fetch'
import type { DruxtMenuSourceName } from '../../packages/menu/src/runtime/types'
import { BASE_URL, drupal, index, json, requested } from './fake-drupal'
import type { Call } from './fake-drupal'

// Recorded from the example Umami backend: see menu-sources.test.ts.
const fixture = (name: string): Record<string, unknown> =>
  JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/menu', name), 'utf8')) as Record<string, unknown>

const MLC = '/jsonapi/menu_link_content/menu_link_content'
// A shared cache may keep each of these for five minutes.
const cacheable = { 'cache-control': 'max-age=300, public' }

type Reply = Parameters<typeof drupal>[0][string]

/** A Drupal offering every menu source, with the fixtures, and any route replaced. */
const backend = (routes: Record<string, Reply> = {}) => drupal({
  'GET /jsonapi': index(''),
  'GET /system/menu/main/linkset': () => json(fixture('linkset.main.en.json'), 200, cacheable),
  'GET /jsonapi/menu_items/main': () => json(fixture('menu_items.main.en.json'), 200, cacheable),
  [`GET ${MLC}`]: () => json(fixture('menu_link_content.main.en.json'), 200, cacheable),
  ...routes,
})

const refuse = (status: number): Reply => () => json({ errors: [{ status: String(status) }] }, status)

const client = (fetch: DruxtClientOptions['fetch'], options: DruxtClientOptions = {}) => new DruxtClient(BASE_URL, { fetch, ...options })

/** The requests made to a path, whatever their query. */
const to = (calls: Call[], path: string) => requested(calls).filter((call) => call.split('?')[0] === `GET ${path}`)

const isServer = runtime.isServer
const dev = runtime.dev
beforeEach(() => {
  // The source hold and the process cache let go on a clear.
  clearHttpCache()
  runtime.isServer = () => true
})
afterEach(() => {
  runtime.isServer = isServer
  runtime.dev = dev
  vi.restoreAllMocks()
})

describe('resolveSource()', () => {
  it('returns a source the site names, with no request', async () => {
    const { fetch, calls } = backend()
    for (const source of ['linkset', 'jsonapi_menu_items', 'menu_link_content'] as DruxtMenuSourceName[]) {
      expect(await resolveSource(client(fetch), source, '')).toBe(source)
    }
    expect(calls).toEqual([])
  })

  it('picks linkset under auto when Drupal serves it', async () => {
    const { fetch, calls } = backend()
    expect(await resolveSource(client(fetch), 'auto', '')).toBe('linkset')
    expect(requested(calls)).toEqual(['GET /system/menu/main/linkset'])
  })

  it('moves on to JSON:API Menu Items when linkset answers 403', async () => {
    const { fetch, calls } = backend({ 'GET /system/menu/main/linkset': refuse(403) })
    expect(await resolveSource(client(fetch), 'auto', '')).toBe('jsonapi_menu_items')
    expect(requested(calls)).toEqual(['GET /system/menu/main/linkset', 'GET /jsonapi/menu_items/main'])
  })

  it('moves on to menu_link_content when neither linkset nor menu items answer', async () => {
    const { fetch } = backend({ 'GET /system/menu/main/linkset': refuse(404), 'GET /jsonapi/menu_items/main': refuse(404) })
    expect(await resolveSource(client(fetch), 'auto', '')).toBe('menu_link_content')
  })

  it('moves on from a 200 that is not the source, such as a page in place of a linkset', async () => {
    const { fetch } = backend({ 'GET /system/menu/main/linkset': { data: [] } })
    expect(await resolveSource(client(fetch), 'auto', '')).toBe('jsonapi_menu_items')
  })

  it('asks under the language prefix', async () => {
    const { fetch, calls } = drupal({ 'GET /es/system/menu/main/linkset': () => json(fixture('linkset.main.es.json')) })
    expect(await resolveSource(client(fetch), 'auto', 'es')).toBe('linkset')
    expect(requested(calls)).toEqual(['GET /es/system/menu/main/linkset'])
  })

  // As the client writes a prefix into its own requests, so a `#` or a `?` in it cannot end the path.
  it('asks under a prefix with a reserved character as one percent-encoded path segment', async () => {
    const { fetch, calls } = drupal({ 'GET /a%23b/system/menu/main/linkset': () => json(fixture('linkset.main.es.json')) })
    expect(await resolveSource(client(fetch, { prefixes: { en: '', fr: 'a#b' }, defaultLangcode: 'en' }), 'auto', 'fr')).toBe('linkset')
    expect(requested(calls)).toEqual(['GET /a%23b/system/menu/main/linkset'])
  })

  it('answers undefined, never throwing, when no source is readable, with DRUXT_E09001 in development', async () => {
    runtime.dev = () => true
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { fetch } = backend({
      'GET /system/menu/main/linkset': refuse(404),
      'GET /jsonapi/menu_items/main': refuse(403),
      [`GET ${MLC}`]: refuse(403),
    })
    await expect(resolveSource(client(fetch), 'auto', '')).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(String(warn.mock.calls[0]![0])).toContain(DRUXT_E09001)
    expect(DRUXT_E09001).toBe('DRUXT_E09001')
  })

  it('says nothing about an unreadable menu outside development', async () => {
    runtime.dev = () => false
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { fetch } = drupal({})
    await expect(resolveSource(client(fetch), 'auto', '')).resolves.toBeUndefined()
    expect(warn).not.toHaveBeenCalled()
  })

  it('holds the answer for the process, per backend, so a later request asks nothing', async () => {
    const { fetch, calls } = backend()
    await resolveSource(client(fetch), 'auto', '')
    expect(await resolveSource(client(fetch), 'auto', '')).toBe('linkset')
    expect(await resolveSource(client(fetch), 'auto', 'es')).toBe('linkset')
    expect(calls).toHaveLength(1)

    // Another backend asks for itself.
    const other = backend({ 'GET /system/menu/main/linkset': refuse(404) })
    const elsewhere = new DruxtClient('https://other.test', { fetch: other.fetch })
    await resolveSource(elsewhere, 'auto', '')
    expect(other.calls.length).toBeGreaterThan(0)
  })

  it('holds an unreadable answer too, so the backend is not asked three times on each request', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { fetch, calls } = drupal({})
    await resolveSource(client(fetch), 'auto', '')
    const asked = calls.length
    expect(await resolveSource(client(fetch), 'auto', '')).toBeUndefined()
    expect(calls).toHaveLength(asked)
  })

  it('shares one detection between reads that start together', async () => {
    const { fetch, calls } = backend()
    expect(await Promise.all([resolveSource(client(fetch), 'auto', ''), resolveSource(client(fetch), 'auto', '')])).toEqual(['linkset', 'linkset'])
    expect(calls).toHaveLength(1)
  })

  it('detects again after the cache is cleared', async () => {
    const { fetch, calls } = backend()
    const druxt = client(fetch)
    await resolveSource(druxt, 'auto', '')
    druxt.clearCache()
    await resolveSource(druxt, 'auto', '')
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(2)
  })

  // A cold process asks the source once: the read takes the document detection already has.
  it.each([
    ['linkset', '/system/menu/main/linkset', 'linkset.main.en.json'],
    ['jsonapi_menu_items', '/jsonapi/menu_items/main', 'menu_items.main.en.json'],
  ] as const)('hands on no %s answer it asked for before a cache clear or a reset of the source', async (name, path, answer) => {
    for (const overtake of [(druxt: DruxtClient) => druxt.clearCache(), forgetSource]) {
      let asked = 0
      const { fetch } = backend({
        ...(name === 'linkset' ? {} : { 'GET /system/menu/main/linkset': refuse(404) }),
        [`GET ${path}`]: () => {
          asked += 1
          if (asked === 1) overtake(druxt)
          return json(fixture(answer))
        },
      })
      const druxt: DruxtClient = client(fetch)
      expect(await resolveSource(druxt, 'auto')).toBe(name)
      await readMenu(druxt, { name: 'main', source: name })
      expect(asked).toBe(2)
    }
  })

  it('hands the answer it read to the read that follows, so a cold read asks the source once', async () => {
    const { fetch, calls } = backend()
    const druxt = client(fetch)
    const source = await resolveSource(druxt, 'auto', '')
    const links = await readMenu(druxt, { name: 'main', source, prefix: '' })
    expect(links.map((link) => link.title)).toContain('Home')
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(1)
  })

  it('hands JSON:API Menu Items\' answer on too, when the read sends no query', async () => {
    const { fetch, calls } = backend({ 'GET /system/menu/main/linkset': refuse(404) })
    const druxt = client(fetch)
    const source = await resolveSource(druxt, 'auto', '')
    expect(source).toBe('jsonapi_menu_items')
    expect((await readMenu(druxt, { name: 'main', source, prefix: '' })).length).toBeGreaterThan(0)
    expect(to(calls, '/jsonapi/menu_items/main')).toHaveLength(1)
    // A read with fields asks for them, and a fresh one asks again.
    await readMenu(druxt, { name: 'main', source, prefix: '', query: { fields: ['title'] } })
    expect(to(calls, '/jsonapi/menu_items/main')).toHaveLength(2)
  })

  it('never hands a detection\'s answer to a fresh read, or to one after a clear', async () => {
    const { fetch, calls } = backend()
    const druxt = client(fetch)
    await resolveSource(druxt, 'auto', '')
    await readMenu(druxt, { name: 'main', source: 'linkset', prefix: '', fresh: true })
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(2)
    const other = client(fetch)
    clearHttpCache()
    await resolveSource(other, 'auto', '')
    other.clearCache()
    await readMenu(other, { name: 'main', source: 'linkset', prefix: '' })
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(4)
  })

  it('lets go of a detection\'s answer once a fresh read has replaced it', async () => {
    let title = 'Before'
    const { fetch } = backend({ 'GET /system/menu/main/linkset': () => json({ linkset: [{ item: [{ href: '/x', title, hierarchy: ['0'] }] }] }) })
    runtime.isServer = () => false
    const druxt = client(fetch)
    await resolveSource(druxt, 'auto', '')
    title = 'After'
    const read = async (fresh: boolean) => (await readMenu(druxt, { name: 'main', source: 'linkset', prefix: '', fresh })).map((link) => link.title)
    expect(await read(true)).toEqual(['After'])
    expect(await read(false)).toEqual(['After'])
  })

  it('throws, and holds nothing, when Drupal fails other than by refusing', async () => {
    const failing = backend({ 'GET /system/menu/main/linkset': refuse(500) })
    await expect(resolveSource(client(failing.fetch), 'auto', '')).rejects.toThrow('500')
    const { fetch, calls } = backend()
    expect(await resolveSource(client(fetch), 'auto', '')).toBe('linkset')
    expect(calls).toHaveLength(1)
  })

  it('reports a probe that fails other than by refusing as DRUXT_E09002 in development, naming the source and status', async () => {
    runtime.dev = () => true
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { fetch } = backend({ 'GET /system/menu/main/linkset': refuse(502) })
    await expect(resolveSource(client(fetch), 'auto', '')).rejects.toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    const said = String(warn.mock.calls[0]![0])
    expect(said).toContain(DRUXT_E09002)
    expect(said).toContain('linkset')
    expect(said).toContain('502')
    expect(DRUXT_E09002).toBe('DRUXT_E09002')
  })

  it('asks for the first requested menu by its name', async () => {
    const { fetch, calls } = backend({ 'GET /system/menu/footer/linkset': () => json({ linkset: [] }) })
    expect(await resolveSource(client(fetch), 'auto', '', 'footer')).toBe('linkset')
    expect(requested(calls)).toEqual(['GET /system/menu/footer/linkset'])
  })

  it('falls back to main only when the requested menu is unreadable from every source', async () => {
    // menu_link_content answers only for main, as a site whose footer a visitor may not read.
    const { fetch, calls } = backend({
      [`GET ${MLC}`]: (call) => (decodeURIComponent(call.url).includes('filter[menu_name]=main') ? json(fixture('menu_link_content.main.en.json')) : json({ errors: [] }, 403)),
    })
    expect(await resolveSource(client(fetch), 'auto', '', 'footer')).toBe('linkset')
    expect(requested(calls).map((call) => call.split('?')[0])).toEqual([
      'GET /system/menu/footer/linkset',
      'GET /jsonapi/menu_items/footer',
      // The index, which the collection's URL is read from.
      'GET /jsonapi',
      `GET ${MLC}`,
      'GET /system/menu/main/linkset',
    ])
  })

  it('lets a signed-in visitor reuse the detection the process holds', async () => {
    const { fetch, calls } = backend()
    await resolveSource(client(fetch), 'auto', '')
    expect(await resolveSource(client(fetch, { headers: { Authorization: 'Bearer signed-in' } }), 'auto', '')).toBe('linkset')
    expect(calls).toHaveLength(1)
  })

  // A signed-in visitor may read a source others cannot, so a held "none" is no answer for them.
  it('detects for a signed-in visitor when the process holds that no source is readable', async () => {
    const anonymous = refuse(403)
    const { fetch, calls } = backend({
      'GET /system/menu/main/linkset': (call) => (call.headers.Authorization ? json(fixture('linkset.main.en.json')) : (anonymous as () => Response)()),
      'GET /jsonapi/menu_items/main': anonymous,
      [`GET ${MLC}`]: anonymous,
    })
    expect(await resolveSource(client(fetch), 'auto', '')).toBeUndefined()
    const request = client(fetch, { headers: { Authorization: 'Bearer signed-in' } })
    expect(await Promise.all([resolveSource(request, 'auto', '', 'main'), resolveSource(request, 'auto', '', 'footer')])).toEqual(['linkset', 'linkset'])
    // One for the anonymous visitor, and one that the signed-in visitor's menus share.
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(2)
    // The answer is not everyone's.
    expect(await resolveSource(client(fetch), 'auto', '')).toBeUndefined()
  })

  it('detects once per request for a signed-in visitor when the process holds none, shared by its menus', async () => {
    const { fetch, calls } = backend()
    const request = client(fetch, { headers: { Authorization: 'Bearer signed-in' } })
    expect(await Promise.all([resolveSource(request, 'auto', '', 'main'), resolveSource(request, 'auto', '', 'footer')])).toEqual(['linkset', 'linkset'])
    expect(await resolveSource(request, 'auto', '', 'main')).toBe('linkset')
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(1)
    // The next request's client detects for itself.
    await resolveSource(client(fetch, { headers: { Authorization: 'Bearer signed-in' } }), 'auto', '')
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(2)
  })

  it('never shares a detection in flight between a signed-in visitor and an anonymous one', async () => {
    const { fetch, calls } = backend()
    await Promise.all([
      resolveSource(client(fetch, { headers: { Authorization: 'Bearer signed-in' } }), 'auto', ''),
      resolveSource(client(fetch), 'auto', ''),
    ])
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(2)
  })

  it('lets go of an answer a request turned out to make with credentials', async () => {
    const { fetch, calls } = backend()
    const druxt = client(async (url, init) => {
      // As when the request shows credentials an interceptor added.
      druxt.credentialed = true
      return fetch(url, init)
    })
    await resolveSource(druxt, 'auto', '')
    await resolveSource(client(fetch), 'auto', '')
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(2)
  })

  it('never holds what a visitor signed in with a session was answered', async () => {
    const { fetch, calls } = backend()
    // Session mode holds no token: the site's proxy adds the session to the request.
    const signedIn = client(fetch)
    signedIn.auth = { session: true, loggedIn: true, held: () => undefined } as never
    await resolveSource(signedIn, 'auto', '')
    await resolveSource(client(fetch), 'auto', '')
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(2)
  })

  it('never holds what a signed-in visitor was answered', async () => {
    const { fetch, calls } = backend()
    await resolveSource(client(fetch, { headers: { Authorization: 'Bearer signed-in' } }), 'auto', '')
    await resolveSource(client(fetch), 'auto', '')
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(2)
  })
})

describe('menuQuery() and menuKey()', () => {
  // Decoded, to read: the query itself is URL-encoded.
  const query = (...args: Parameters<typeof menuQuery>) => decodeURIComponent(menuQuery(...args))

  it('filters menu_link_content by menu and enabled, with the fields the settings ask for', () => {
    expect(menuQuery('menu_link_content', 'main')).toBe('filter%5Benabled%5D=1&filter%5Bmenu_name%5D=main')
    expect(query('menu_link_content', 'main', { requiredOnly: true }))
      .toBe('filter[enabled]=1&filter[menu_name]=main&fields[menu_link_content--menu_link_content]=bundle,enabled,link,menu_name,parent,title,weight')
    expect(query('menu_link_content', 'main', { fields: ['title', 'description'] }))
      .toBe('filter[enabled]=1&filter[menu_name]=main&fields[menu_link_content--menu_link_content]=title,description,bundle,enabled,link,menu_name,parent,weight')
  })

  it('asks JSON:API Menu Items only for fields, and linkset for nothing', () => {
    expect(menuQuery('jsonapi_menu_items', 'main')).toBe('')
    expect(query('jsonapi_menu_items', 'main', { requiredOnly: true }))
      .toBe('fields[menu_link_content--menu_link_content]=enabled,menu_name,parent,title,url,weight')
    expect(menuQuery('linkset', 'main', { fields: ['title'], requiredOnly: true })).toBe('')
  })

  it('keys a menu by its name, its source and the query it sends', () => {
    expect(menuKey('main', 'linkset', { fields: ['title'] })).toBe(menuKey('main', 'linkset'))
    expect(menuKey('main', 'menu_link_content', { requiredOnly: true })).toBe(menuKey('main', 'menu_link_content', { requiredOnly: true, fields: undefined }))
    expect(menuKey('main', 'menu_link_content', { fields: ['title'] })).not.toBe(menuKey('main', 'menu_link_content'))
    expect(menuKey('footer', 'linkset')).not.toBe(menuKey('main', 'linkset'))
    expect(menuKey('main', 'jsonapi_menu_items')).not.toBe(menuKey('main', 'linkset'))
  })
})

describe('readMenu()', () => {
  it('needs a menu name', async () => {
    const { fetch } = backend()
    await expect(readMenu(client(fetch), { name: '', source: 'linkset' })).rejects.toThrow(TypeError)
  })

  it('reads a linkset under the language prefix', async () => {
    const { fetch, calls } = drupal({ 'GET /es/system/menu/main/linkset': () => json(fixture('linkset.main.es.json')) })
    const links = await readMenu(client(fetch), { name: 'main', source: 'linkset', prefix: 'es' })
    expect(requested(calls)).toEqual(['GET /es/system/menu/main/linkset'])
    expect(links).toHaveLength(7)
    expect(links.filter((link) => !link.external).every((link) => link.url.startsWith('/es'))).toBe(true)
  })

  it('reads under the prefix the site serves a language at, which is not always its langcode', async () => {
    const { fetch, calls } = drupal({
      'GET /spanish/system/menu/main/linkset': () => json(fixture('linkset.main.es.json')),
      'GET /spanish/jsonapi/menu_items/main': () => json(fixture('menu_items.main.es.json')),
    })
    const druxt = client(fetch, { prefixes: { es: 'spanish' } })
    await readMenu(druxt, { name: 'main', source: 'linkset', prefix: 'es' })
    await readMenu(druxt, { name: 'main', source: 'jsonapi_menu_items', prefix: 'es' })
    expect(requested(calls).map((call) => call.split('?')[0])).toEqual([
      'GET /spanish/system/menu/main/linkset',
      'GET /spanish/jsonapi/menu_items/main',
    ])
  })

  // druxt-menu 0.23.0 linked under the prefix the site serves the language at. Drupal writes its links under it.
  it('links under the prefix the site serves a language at, and never under its langcode', async () => {
    const spanish = (name: string) => JSON.parse(JSON.stringify(fixture(name)).replaceAll('"/es', '"/spanish')) as Record<string, unknown>
    const { fetch } = drupal({
      'GET /spanish/system/menu/main/linkset': () => json(spanish('linkset.main.es.json')),
      'GET /spanish/jsonapi/menu_items/main': () => json(spanish('menu_items.main.es.json')),
    })
    const druxt = client(fetch, { prefixes: { en: '', es: 'spanish' } })
    for (const source of ['linkset', 'jsonapi_menu_items'] as const) {
      const urls = (await readMenu(druxt, { name: 'main', source, prefix: 'es' })).filter((link) => !link.external).map((link) => link.url)
      expect(urls.length, source).toBeGreaterThan(0)
      expect(urls.filter((url) => !url.startsWith('/spanish')), source).toEqual([])
    }
  })

  it('reads JSON:API Menu Items, and no links for a menu Drupal does not have', async () => {
    const { fetch } = backend()
    expect(await readMenu(client(fetch), { name: 'main', source: 'jsonapi_menu_items' })).toHaveLength(7)
    expect(await readMenu(client(fetch), { name: 'missing', source: 'jsonapi_menu_items' })).toEqual([])
  })

  it('reads menu_link_content, every page, with the query its key was built from', async () => {
    const { fetch, calls } = backend()
    const links = await readMenu(client(fetch), { name: 'main', source: 'menu_link_content', query: { requiredOnly: true } })
    expect(links.map((link) => link.title)).toEqual(['Explore', 'Sign in', 'Reset password', 'Drupal'])
    expect(to(calls, MLC)[0]).toBe(`GET ${MLC}?${menuQuery('menu_link_content', 'main', { requiredOnly: true })}`)
  })

  it('reads no links, and makes no request, with no readable source', async () => {
    const { fetch, calls } = backend()
    expect(await readMenu(client(fetch), { name: 'main', source: undefined })).toEqual([])
    expect(calls).toEqual([])
  })

  it.each(['linkset', 'jsonapi_menu_items', 'menu_link_content'] as DruxtMenuSourceName[])('keeps no backend link from %s, so none reaches the payload', async (source) => {
    // The documents as Drupal sends them: a linkset's anchor and every JSON:API link name the backend. A linkset's item
    // hrefs are the menu's own paths, which Drupal sends relative.
    const absolute = (name: string, key: string) => () => json(JSON.parse(JSON.stringify(fixture(name)).replaceAll(`"${key}":"/`, `"${key}":"${BASE_URL}/`)))
    const { fetch } = backend({
      'GET /system/menu/main/linkset': absolute('linkset.main.en.json', 'anchor'),
      'GET /jsonapi/menu_items/main': absolute('menu_items.main.en.json', 'href'),
      [`GET ${MLC}`]: absolute('menu_link_content.main.en.json', 'href'),
    })
    const links = await readMenu(client(fetch), { name: 'main', source })
    expect(links.length).toBeGreaterThan(0)
    const serialized = JSON.stringify(links)
    expect(serialized).not.toContain(BASE_URL)
    expect(serialized).not.toMatch(/"links"/)
    if (source === 'menu_link_content') expect(links[0]!.entity!.attributes!.title).toBe('Explore')
  })

  it('shares one fetch between reads that start together', async () => {
    const { fetch, calls } = backend()
    const druxt = client(fetch)
    await Promise.all([readMenu(druxt, { name: 'main', source: 'linkset' }), readMenu(druxt, { name: 'main', source: 'linkset' })])
    expect(calls).toHaveLength(1)
  })

  it('drops a failed read, so the next one fetches again', async () => {
    let fail = true
    const { fetch, calls } = backend({ 'GET /system/menu/main/linkset': () => (fail ? json({}, 500) : json(fixture('linkset.main.en.json'))) })
    const druxt = client(fetch)
    await expect(readMenu(druxt, { name: 'main', source: 'linkset' })).rejects.toThrow('500')
    fail = false
    await Promise.all([readMenu(druxt, { name: 'main', source: 'linkset' }), readMenu(druxt, { name: 'main', source: 'linkset' })])
    expect(calls).toHaveLength(2)
  })

  // 1.x dropped a failed read of menu link content too.
  it.each([403, 404])('drops a read Drupal refused with a %s, so the next one fetches again, and keeps an empty menu', async (status) => {
    let refusing = true
    const { fetch, calls } = backend({
      'GET /system/menu/main/linkset': () => (refusing ? json({}, status) : json(fixture('linkset.main.en.json'))),
      'GET /system/menu/empty/linkset': () => json({ linkset: [] }),
    })
    const druxt = client(fetch)
    expect(await readMenu(druxt, { name: 'main', source: 'linkset' })).toEqual([])
    refusing = false
    expect((await readMenu(druxt, { name: 'main', source: 'linkset' })).length).toBeGreaterThan(0)
    expect(await readMenu(druxt, { name: 'empty', source: 'linkset' })).toEqual([])
    expect(await readMenu(druxt, { name: 'empty', source: 'linkset' })).toEqual([])
    expect(to(calls, '/system/menu/empty/linkset')).toHaveLength(1)
  })

  it('shares one fetch between settings that build the same query', async () => {
    const { fetch, calls } = backend()
    const druxt = client(fetch)
    // Linkset takes no query, so its fields settings change nothing.
    await readMenu(druxt, { name: 'main', source: 'linkset' })
    await readMenu(druxt, { name: 'main', source: 'linkset', query: { fields: ['title'], requiredOnly: true } })
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(1)

    await readMenu(druxt, { name: 'main', source: 'menu_link_content', query: { requiredOnly: true } })
    await readMenu(druxt, { name: 'main', source: 'menu_link_content', query: { requiredOnly: true, fields: undefined } })
    expect(to(calls, MLC)).toHaveLength(1)
    await readMenu(druxt, { name: 'main', source: 'menu_link_content', query: { fields: ['title'] } })
    expect(to(calls, MLC)).toHaveLength(2)
  })

  it('sends the query its key was built from, whatever the settings become meanwhile', async () => {
    const query = { requiredOnly: true } as { requiredOnly: boolean, fields?: string[] }
    const keyed = menuQuery('menu_link_content', 'main', query)
    // The settings change while the read waits on the index.
    const { fetch, calls } = backend({ 'GET /jsonapi': () => { query.fields = ['description']; return json(index('')) } })
    await readMenu(client(fetch), { name: 'main', source: 'menu_link_content', query })
    expect(to(calls, MLC)).toEqual([`GET ${MLC}?${keyed}`])
  })

  it('keys JSON:API Menu Items reads on the fields they ask for', async () => {
    const { fetch, calls } = backend()
    const druxt = client(fetch)
    await readMenu(druxt, { name: 'main', source: 'jsonapi_menu_items', query: { requiredOnly: true } })
    await readMenu(druxt, { name: 'main', source: 'jsonapi_menu_items', query: { requiredOnly: true, fields: [] } })
    expect(to(calls, '/jsonapi/menu_items/main')).toHaveLength(1)
    await readMenu(druxt, { name: 'main', source: 'jsonapi_menu_items', query: { fields: ['description'] } })
    expect(to(calls, '/jsonapi/menu_items/main')).toHaveLength(2)
  })

  it('caches per client and per source', async () => {
    const { fetch, calls } = backend()
    const druxt = client(fetch)
    await readMenu(druxt, { name: 'main', source: 'linkset' })
    await readMenu(druxt, { name: 'main', source: 'jsonapi_menu_items' })
    await readMenu(druxt, { name: 'main', source: 'linkset' })
    expect(calls).toHaveLength(2)

    // Another client never sees the first client's results.
    await readMenu(client(fetch), { name: 'main', source: 'linkset' })
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(2)
  })

  // druxt-menu 0.23.0 kept a menu asked without a langcode by the language it resolved to, the default language.
  it('keeps a menu asked without a langcode by the language it resolves to', async () => {
    const { fetch, calls } = drupal({
      'GET /jsonapi/menu_items/main': () => json(fixture('menu_items.main.en.json')),
      'GET /es/jsonapi/menu_items/main': () => json(fixture('menu_items.main.es.json')),
    })
    await readMenu(client(fetch, { prefixes: { en: '', es: 'es' }, defaultLangcode: 'en' }), { name: 'main', source: 'jsonapi_menu_items' })
    const spanish = client(fetch, { prefixes: { en: '', es: 'es' }, defaultLangcode: 'es' })
    await readMenu(spanish, { name: 'main', source: 'jsonapi_menu_items' })
    expect(requested(calls).map((call) => call.split('?')[0])).toEqual(['GET /jsonapi/menu_items/main', 'GET /es/jsonapi/menu_items/main'])
    // The default language's langcode names the same menu.
    await readMenu(spanish, { name: 'main', source: 'jsonapi_menu_items', prefix: 'es' })
    expect(calls).toHaveLength(2)
  })

  it('caches per process, for a later request\'s client', async () => {
    const { fetch, calls } = backend()
    const first = await readMenu(client(fetch, { cache: {} }), { name: 'main', source: 'linkset' })
    const second = await readMenu(client(fetch, { cache: {} }), { name: 'main', source: 'linkset' })
    expect(calls).toHaveLength(1)
    expect(second).toEqual(first)
    expect(second).toHaveLength(7)
  })

  it('in a browser, shares a read only while it is in flight', async () => {
    runtime.isServer = () => false
    const { fetch, calls } = backend()
    const druxt = client(fetch)
    await Promise.all([readMenu(druxt, { name: 'main', source: 'linkset' }), readMenu(druxt, { name: 'main', source: 'linkset' })])
    expect(calls).toHaveLength(1)
    // After a login the same client asks again, and gets the signed-in menu.
    druxt.addHeaders({ Authorization: 'Bearer signed-in' })
    await readMenu(druxt, { name: 'main', source: 'linkset' })
    expect(calls).toHaveLength(2)
    expect(calls[1]!.headers.Authorization).toBe('Bearer signed-in')
  })

  it('in a browser, drops a failed read without an unhandled rejection', async () => {
    runtime.isServer = () => false
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      let fail = true
      const { fetch, calls } = backend({ 'GET /system/menu/main/linkset': () => (fail ? json({}, 500) : json(fixture('linkset.main.en.json'))) })
      const druxt = client(fetch)
      await expect(readMenu(druxt, { name: 'main', source: 'linkset' })).rejects.toThrow('500')
      fail = false
      await readMenu(druxt, { name: 'main', source: 'linkset' })
      expect(calls).toHaveLength(2)
      await new Promise((resolve) => setTimeout(resolve))
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })

  it('fetches again after the client cache is cleared', async () => {
    const { fetch, calls } = backend()
    const druxt = client(fetch)
    await readMenu(druxt, { name: 'main', source: 'linkset' })
    await readMenu(druxt, { name: 'main', source: 'linkset' })
    expect(calls).toHaveLength(1)
    druxt.clearCache()
    await readMenu(druxt, { name: 'main', source: 'linkset' })
    expect(calls).toHaveLength(2)
  })

  it('fetches again, past every cache, when asked for a fresh read', async () => {
    const { fetch, calls } = backend()
    const druxt = client(fetch, { cache: {} })
    const pending = readMenu(druxt, { name: 'main', source: 'linkset' })
    await readMenu(druxt, { name: 'main', source: 'linkset', fresh: true })
    await pending
    expect(calls).toHaveLength(2)
  })
})

describe('readMenu() and the server cache', () => {
  /**
   * A server request's client, narrowed to what a read asks of it. `lifetimes` is each page's Cache-Control lifetime.
   */
  const requestClient = (lifetimes = [300]) => {
    const pages = lifetimes.map((lifetime) => ({ lifetime, data: [{ type: 'menu_link_content--menu_link_content', id: 'a', attributes: { title: 'Home', link: { uri: 'internal:/' } } }] }))
    const druxt = {
      indexKey: 'backend',
      cacheGeneration: 0,
      credentialed: false,
      headers: {} as Record<string, string>,
      options: { endpoint: '/jsonapi' },
      buildQueryUrl: (url: string) => url,
      urlPrefix: (prefix?: string) => prefix || '',
      get: vi.fn(async () => ({ data: pages[0] })),
      getCollectionAll: vi.fn(async (..._args: unknown[]) => pages),
      cacheLifetime: (document: unknown) => (document as { lifetime?: number })?.lifetime || 0,
    }
    return druxt as Omit<typeof druxt, 'cacheLifetime'> & { cacheLifetime?: typeof druxt.cacheLifetime }
  }
  const read = (druxt: ReturnType<typeof requestClient>, name = 'main', prefix?: string, query = {}, fresh = false) =>
    readMenu(druxt as unknown as DruxtClient, { name, source: 'menu_link_content', prefix, query, fresh })

  it('reads its documents in the menu\'s own cache area, and past it for a fresh read', async () => {
    const druxt = requestClient()
    await read(druxt)
    expect(druxt.getCollectionAll.mock.calls[0]![3]).toEqual({ cacheArea: 'menu' })
    await read(druxt, 'main', undefined, {}, true)
    expect(druxt.getCollectionAll.mock.calls[1]![3]).toEqual({ cacheArea: 'menu', bypassCache: true })
  })

  it('keeps a menu\'s documents between server requests, without cache.content', async () => {
    const { fetch, calls } = backend()
    const first = await readMenu(client(fetch, { cache: {} }), { name: 'main', source: 'linkset' })
    const asked = calls.length
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(1)
    // Another request's client reads the documents from the cache, and builds the same links from them.
    const second = await readMenu(client(fetch, { cache: {} }), { name: 'main', source: 'linkset' })
    expect(calls).toHaveLength(asked)
    expect(second).toStrictEqual(first)
    expect(first.length).toBeGreaterThan(0)
    // Another prefix still asks Drupal.
    await readMenu(client(fetch, { cache: {} }), { name: 'main', source: 'linkset', prefix: 'es' }).catch(() => [])
    expect(calls.length).toBeGreaterThan(asked)
  })

  it('keeps nothing between requests when the cache option is not set', async () => {
    const { fetch, calls } = backend()
    await readMenu(client(fetch), { name: 'main', source: 'linkset' })
    await readMenu(client(fetch), { name: 'main', source: 'linkset' })
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(2)
  })

  it('asks Drupal again after a clear', async () => {
    const { fetch, calls } = backend()
    await readMenu(client(fetch, { cache: {} }), { name: 'main', source: 'linkset' })
    clearHttpCache()
    await readMenu(client(fetch, { cache: {} }), { name: 'main', source: 'linkset' })
    expect(to(calls, '/system/menu/main/linkset')).toHaveLength(2)
  })

  it('gives no links for a refused read, and rejects for one that fails', async () => {
    const refused = requestClient()
    refused.getCollectionAll = vi.fn(async () => { throw Object.assign(new Error('403'), { response: { status: 403 } }) })
    expect(await read(refused)).toStrictEqual([])
    const failing = requestClient()
    failing.getCollectionAll = vi.fn(async () => { throw new Error('backend down') })
    await expect(read(failing)).rejects.toThrow('backend down')
  })

  it('reports the shortest lifetime of a menu\'s pages, and 0 when any page may not be kept', async () => {
    const first = await read(requestClient([300, 60]))
    const second = await read(requestClient([300, 0]), 'footer')
    expect(menuLifetime(first)).toBe(60)
    expect(menuLifetime(second)).toBe(0)
  })

  it('reports a lifetime of 0 for a client that cannot report one', async () => {
    const druxt = requestClient()
    delete druxt.cacheLifetime
    expect(menuLifetime(await read(druxt))).toBe(0)
  })

  it('gives a read that carried credentials a lifetime of 0', async () => {
    const signedIn = requestClient()
    signedIn.credentialed = true
    expect(menuLifetime(await read(signedIn))).toBe(0)
  })

  it('keeps a signed-in read out of the cache', async () => {
    const { fetch, calls } = backend()
    const links = await readMenu(client(fetch, { cache: {}, headers: { Authorization: 'Bearer signed-in' } }), { name: 'main', source: 'linkset' })
    expect(menuLifetime(links)).toBe(0)
    await readMenu(client(fetch, { cache: {} }), { name: 'main', source: 'linkset' })
    expect(calls).toHaveLength(2)
    expect(calls[1]!.headers.Authorization).toBeUndefined()
  })
})
