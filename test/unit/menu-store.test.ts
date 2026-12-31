import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, markRaw, nextTick, ref } from 'vue'
import type { Ref } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { DruxtClient, clearHttpCache } from '../../packages/client/src'
import { useDruxtStore } from '../../packages/core/src/runtime/store'
import * as fetch from '../../packages/menu/src/runtime/fetch'
import { menuKey, runtime } from '../../packages/menu/src/runtime/fetch'
import { useDruxtMenuStore, watchDruxtMenuLogin } from '../../packages/menu/src/runtime/store'
import { buildTree, markTrail, siblingsOf, trailLinks } from '../../packages/menu/src/runtime/tree'
import type { DruxtMenuLink, DruxtMenuSourceName } from '../../packages/menu/src/runtime/types'
import { BASE_URL, drupal, json } from './fake-drupal'
import { INHERITED_KEYS, UNKEPT_KEYS, watchBuiltIns } from '../inherited'

vi.mock('../../packages/menu/src/runtime/fetch', async (actual) => {
  const real = await actual<typeof import('../../packages/menu/src/runtime/fetch')>()
  return { ...real, readMenu: vi.fn(), resolveSource: vi.fn(real.resolveSource) }
})
const readMenu = vi.mocked(fetch.readMenu)
const resolveSource = vi.mocked(fetch.resolveSource)
const realReadMenu = (await vi.importActual<typeof import('../../packages/menu/src/runtime/fetch')>('../../packages/menu/src/runtime/fetch')).readMenu

/** A flat link, as a parser gives it. */
const link = (id: string, fields: Partial<DruxtMenuLink> = {}): DruxtMenuLink =>
  ({ id, title: id, url: `/${id}`, external: false, weight: 0, depth: 1, active: false, activeTrail: false, children: [], ...fields })

const ids = (links?: DruxtMenuLink[]) => links?.map((item) => item.id)

/** A promise each call to readMenu waits on, resolved by the test. */
const deferred = () => {
  const pending: Array<(links: DruxtMenuLink[]) => void> = []
  readMenu.mockImplementation(() => new Promise((resolve) => pending.push(resolve)))
  return pending
}

const settle = () => new Promise((resolve) => setTimeout(resolve))

let client: DruxtClient
let source: Ref<DruxtMenuSourceName | null | undefined>
const isServer = runtime.isServer

beforeEach(() => {
  clearHttpCache()
  readMenu.mockReset()
  readMenu.mockImplementation(async () => [link('test')])
  resolveSource.mockClear()
  runtime.isServer = () => false
  client = new DruxtClient(BASE_URL, { fetch: drupal({}).fetch })
  source = ref<DruxtMenuSourceName | null | undefined>('linkset')
  const pinia = createPinia()
  // Raw, as core's Pinia plugin gives the Druxt services, so the store does not unwrap the ref.
  pinia.use(() => ({ $druxt: markRaw(client), $druxtMenu: markRaw({ source, setting: 'auto' as const, tree: { buildTree, markTrail, siblingsOf, trailLinks } }) }))
  createApp({}).use(pinia)
  setActivePinia(pinia)
})
afterEach(() => {
  runtime.isServer = isServer
})

const KEY = menuKey('main', 'linkset')

describe('useDruxtMenuStore()', () => {
  it('starts empty, and needs a menu name', async () => {
    expect(useDruxtMenuStore().links).toEqual({})
    await expect(useDruxtMenuStore().get({ name: '' })).rejects.toThrow(TypeError)
  })

  it('reads with the client, the source and the menu, prefix and query asked for', async () => {
    const store = useDruxtMenuStore()
    await store.get({ name: 'main' })
    expect(readMenu).toHaveBeenLastCalledWith(client, { name: 'main', source: 'linkset', prefix: '', query: {}, fresh: false })

    const other = new DruxtClient(BASE_URL, { fetch: drupal({}).fetch })
    await store.get({ name: 'footer', prefix: 'es', query: { requiredOnly: true } }, other)
    expect(readMenu).toHaveBeenLastCalledWith(other, { name: 'footer', source: 'linkset', prefix: 'es', query: { requiredOnly: true }, fresh: false })
  })

  it('reads with a client other than the app\'s without the store, in either direction', async () => {
    readMenu.mockImplementation(realReadMenu)
    const linkset = (title: string) => json({ linkset: [{ item: [{ href: '/x', title, hierarchy: ['0'] }] }] })
    client = new DruxtClient(BASE_URL, { fetch: drupal({ 'GET /system/menu/main/linkset': () => linkset('App') }).fetch })
    source.value = undefined
    const store = useDruxtMenuStore()
    // Another backend, which finds a source of its own.
    const other = new DruxtClient('https://other.test', { fetch: async (url) => (String(url).includes('/menu_items/')
      ? json({ data: [{ type: 'menu_link_content--menu_link_content', id: 'x', attributes: { title: 'Other', url: '/x', enabled: true, menu_name: 'main', parent: '', weight: 0 } }] })
      : json({}, 404)) })

    expect((await store.get({ name: 'main' }, other))?.map((item) => item.title)).toEqual(['Other'])
    expect(store.links).toEqual({})
    expect(source.value).toBeUndefined()

    expect((await store.get({ name: 'main' }))?.map((item) => item.title)).toEqual(['App'])
    expect(source.value).toBe('linkset')
    expect((await store.get({ name: 'main' }, other))?.map((item) => item.title)).toEqual(['Other'])
  })

  it('stores what the parsers give, by prefix and by a key built from name and query', async () => {
    const store = useDruxtMenuStore()
    const links = await store.get({ name: 'main', prefix: 'es' })
    expect(Object.keys(store.links)).toEqual(['es'])
    expect(Object.keys(store.links.es!)).toEqual([KEY])
    expect(store.links.es![KEY]).toEqual([link('test')])
    expect(links).toEqual([link('test')])
  })

  it('answers a loaded menu from the store without a request', async () => {
    const store = useDruxtMenuStore()
    const fresh = await store.get({ name: 'main', query: { fields: ['title'] }, prefix: 'en' })
    const repeat = await store.get({ name: 'main', query: { fields: ['title'] }, prefix: 'en' })
    expect(readMenu).toHaveBeenCalledTimes(1)
    expect(repeat).toStrictEqual(fresh)

    // A different name or prefix still reads. Linkset sends no query, so other fields are the same menu.
    await store.get({ name: 'footer', prefix: 'en' })
    await store.get({ name: 'main', prefix: 'es' })
    await store.get({ name: 'main', query: { requiredOnly: true }, prefix: 'en' })
    expect(readMenu).toHaveBeenCalledTimes(3)

    // No prefix and an empty one are the same menu.
    await store.get({ name: 'main' })
    await store.get({ name: 'main', prefix: '' })
    expect(readMenu).toHaveBeenCalledTimes(4)

    // A query a JSON:API source sends keys a menu of its own.
    await store.get({ name: 'main', source: 'menu_link_content' })
    await store.get({ name: 'main', source: 'menu_link_content', query: { fields: ['title'] } })
    expect(readMenu).toHaveBeenCalledTimes(6)
  })

  it('shares a request in flight', async () => {
    const pending = deferred()
    const store = useDruxtMenuStore()
    const requests = [1, 2, 3].map(() => store.get({ name: 'main', prefix: 'en' }))
    await settle()
    expect(readMenu).toHaveBeenCalledTimes(1)
    pending[0]!([link('test')])
    expect((await Promise.all(requests)).map(ids)).toEqual([['test'], ['test'], ['test']])
    expect(readMenu).toHaveBeenCalledTimes(1)
  })

  it('reads again, fresh, when a flush lands during the request', async () => {
    const pending = deferred()
    const store = useDruxtMenuStore()
    const request = store.get({ name: 'main' })
    await settle()
    store.flush()

    // The response from before the flush is neither stored nor returned.
    pending[0]!([link('stale')])
    await settle()
    expect(store.links).toEqual({})
    expect(readMenu).toHaveBeenCalledTimes(2)
    expect(readMenu.mock.calls[1]![1].fresh).toBe(true)

    pending[1]!([link('fresh')])
    expect(ids(await request)).toEqual(['fresh'])
    expect(ids(store.links['']![KEY])).toEqual(['fresh'])
  })

  /** A Drupal whose first linkset answer waits until the test opens the gate. */
  const gated = (cache: boolean) => {
    let open = () => {}
    const gate = new Promise<void>((resolve) => { open = resolve })
    const replies = ['/before', '/after']
    let reply = 0
    const { fetch: serve, calls } = drupal({
      'GET /system/menu/main/linkset': async () => {
        const href = replies[reply++]!
        if (href === '/before') await gate
        return json({ linkset: [{ item: [{ href, title: 't', hierarchy: ['0'] }] }] }, 200, { 'cache-control': 'max-age=300' })
      },
    })
    client = new DruxtClient(BASE_URL, { fetch: serve, ...(cache ? { cache: {} } : {}) })
    readMenu.mockImplementation(realReadMenu)
    return { calls, open }
  }

  it('reads past the real client\'s caches when the cache is cleared during the request', async () => {
    runtime.isServer = () => true
    const { calls, open } = gated(true)
    const store = useDruxtMenuStore()
    const request = store.get({ name: 'main' }, client)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    // The order core's clearCache() uses: the client, then the stores.
    client.clearCache()
    store.flush()
    open()
    expect((await request)?.map((item) => item.url)).toEqual(['/after'])
    expect(calls).toHaveLength(2)
  })

  it('in a browser, a flush during a read reaches past the read the client still has in flight', async () => {
    const { calls, open } = gated(false)
    const store = useDruxtMenuStore()
    const request = store.get({ name: 'main' }, client)
    await vi.waitFor(() => expect(calls).toHaveLength(1))
    // A login: the store is flushed, and the client is not cleared.
    store.flush()
    open()
    expect((await request)?.map((item) => item.url)).toEqual(['/after'])
    expect(calls).toHaveLength(2)
  })

  it('stores and returns nothing when a flush lands during every attempt', async () => {
    const store = useDruxtMenuStore()
    readMenu.mockImplementation(async () => {
      store.flush()
      return [link('stale')]
    })
    expect(await store.get({ name: 'main' })).toBeUndefined()
    expect(readMenu).toHaveBeenCalledTimes(3)
    expect(store.links).toEqual({})
  })

  it('reads again after a flush of its prefix or of everything', async () => {
    const store = useDruxtMenuStore()
    await store.get({ name: 'main', prefix: 'en' })
    await store.get({ name: 'main', prefix: 'es' })
    store.flush({ prefix: 'en' })
    await store.get({ name: 'main', prefix: 'en' })
    await store.get({ name: 'main', prefix: 'es' })
    expect(readMenu).toHaveBeenCalledTimes(3)
    expect(ids(store.links.en![KEY])).toEqual(['test'])

    store.flush()
    await store.get({ name: 'main', prefix: 'es' })
    expect(readMenu).toHaveBeenCalledTimes(4)
  })

  it('stores only the menu read after a flush of its prefix', async () => {
    const pending = deferred()
    const store = useDruxtMenuStore()
    const request = store.get({ name: 'main', prefix: 'en' })
    await settle()
    store.flush({ prefix: 'en' })

    pending[0]!([link('stale')])
    await settle()
    expect(store.links.en).toEqual({})

    pending[1]!([link('fresh')])
    expect(ids(await request)).toEqual(['fresh'])
    expect(ids(store.links.en![KEY])).toEqual(['fresh'])
  })

  it('joins a read that starts during a flushed request to its retry', async () => {
    const pending = deferred()
    const store = useDruxtMenuStore()
    const before = store.get({ name: 'main', prefix: 'en' })
    await settle()
    store.flush({ prefix: 'en' })
    const after = store.get({ name: 'main', prefix: 'en' })

    // One request is retried for both callers, not a second request started.
    pending[0]!([link('stale')])
    await settle()
    expect(readMenu).toHaveBeenCalledTimes(2)

    pending[1]!([link('fresh')])
    expect((await Promise.all([before, after])).map(ids)).toEqual([['fresh'], ['fresh']])
    expect(readMenu).toHaveBeenCalledTimes(2)
  })

  it('keeps a request that a flush of another prefix does not name', async () => {
    const pending = deferred()
    const store = useDruxtMenuStore()
    const request = store.get({ name: 'main', prefix: 'en' })
    await settle()
    store.flush({ prefix: 'es' })
    pending[0]!([link('test')])
    await request
    expect(readMenu).toHaveBeenCalledTimes(1)
    expect(ids(store.links.en![KEY])).toEqual(['test'])
  })

  it('tries again after a failed request', async () => {
    readMenu.mockImplementation(() => Promise.reject(new Error('Backend down')))
    const store = useDruxtMenuStore()
    const failed = [1, 2].map(() => store.get({ name: 'main' }))
    await expect(failed[0]).rejects.toThrow('Backend down')
    await expect(failed[1]).rejects.toThrow('Backend down')
    expect(readMenu).toHaveBeenCalledTimes(1)

    readMenu.mockImplementation(async () => [link('test')])
    await store.get({ name: 'main' })
    expect(readMenu).toHaveBeenCalledTimes(2)
    expect(ids(store.links['']![KEY])).toEqual(['test'])
  })

  it.each([403, 404])('asks again for a menu Drupal refused with a %s, and keeps an empty one', async (status) => {
    readMenu.mockImplementation(realReadMenu)
    let refusing = true
    const { fetch: serve, calls } = drupal({
      'GET /system/menu/main/linkset': () => (refusing ? json({}, status) : json({ linkset: [{ item: [{ href: '/x', title: 'Home', hierarchy: ['0'] }] }] })),
      'GET /system/menu/empty/linkset': () => json({ linkset: [] }),
    })
    client = new DruxtClient(BASE_URL, { fetch: serve })
    const store = useDruxtMenuStore()
    expect(await store.get({ name: 'main' })).toEqual([])
    refusing = false
    expect((await store.get({ name: 'main' }))?.map((item) => item.title)).toEqual(['Home'])
    expect(await store.get({ name: 'main' })).toHaveLength(1)
    expect(calls).toHaveLength(2)
    await store.get({ name: 'empty' })
    expect(await store.get({ name: 'empty' })).toEqual([])
    expect(calls).toHaveLength(3)
  })

  it('merges the fields each menu asked for into the links they share', async () => {
    const entity = (attributes: Record<string, unknown>) => ({ type: 'menu_link_content--menu_link_content', id: 'home', attributes })
    const read: DruxtMenuLink[][] = []
    readMenu.mockImplementation(async (_client, { query }) => {
      read.push([link('home', { entity: entity(query?.fields?.includes('title') ? { title: 'Home' } : { url: '/' }) })])
      return read.at(-1)!
    })
    const store = useDruxtMenuStore()
    const titles = await store.get({ name: 'main', source: 'menu_link_content', query: { fields: ['title'] }, prefix: 'en' })
    const urls = await store.get({ name: 'main', source: 'menu_link_content', query: { fields: ['url'] }, prefix: 'en' })

    // The repeat is answered from the store, with what both reads fetched.
    const repeat = await store.get({ name: 'main', source: 'menu_link_content', query: { fields: ['title'] }, prefix: 'en' })
    expect(readMenu).toHaveBeenCalledTimes(2)
    expect(repeat?.[0]!.entity!.attributes).toEqual({ title: 'Home', url: '/' })
    expect(titles?.[0]!.entity!.attributes).toEqual({ title: 'Home', url: '/' })
    expect(urls?.[0]!.entity!.attributes).toEqual({ title: 'Home', url: '/' })
    // What each read returned is not changed in place: on the server it may be shared through the process cache.
    expect(read.map((links) => links[0]!.entity!.attributes)).toEqual([{ title: 'Home' }, { url: '/' }])
  })

  it('leaves no prefix after a full flush, so a read of one asks again', async () => {
    const store = useDruxtMenuStore()
    await store.get({ name: 'main', prefix: 'en' })
    // What core's clearCache() asks for: no prefix, so the whole tree goes.
    store.flush()
    expect(store.links.en).toBeUndefined()
    await store.get({ name: 'main', prefix: 'en' })
    expect(readMenu).toHaveBeenCalledTimes(2)
  })

  it('flushes one prefix, or every prefix', async () => {
    const store = useDruxtMenuStore()
    await store.get({ name: 'main' })
    await store.get({ name: 'main', prefix: 'es' })
    store.flush({ prefix: '' })
    expect(store.links['']).toEqual({})
    expect(Object.keys(store.links.es!)).toHaveLength(1)
    store.flush({})
    expect(store.links).toEqual({})
  })

  it('is flushed by core\'s clearCache()', async () => {
    const store = useDruxtMenuStore()
    await store.get({ name: 'main' })
    useDruxtStore().clearCache()
    expect(store.links).toEqual({})
  })
})

describe('the menu source in the store', () => {
  it('uses a source the site or the read names, without asking Drupal', async () => {
    source.value = undefined
    const store = useDruxtMenuStore()
    await store.get({ name: 'main', source: 'menu_link_content' })
    expect(readMenu.mock.calls[0]![1].source).toBe('menu_link_content')
    expect(resolveSource).toHaveBeenCalledWith(client, 'menu_link_content', '', 'main')
    expect(source.value).toBeUndefined()
  })

  it('resolves auto at the first read, and keeps the answer in the state the browser reads', async () => {
    source.value = undefined
    const { fetch: serve, calls } = drupal({ 'GET /system/menu/main/linkset': { linkset: [] } })
    client = new DruxtClient(BASE_URL, { fetch: serve })
    const store = useDruxtMenuStore()
    await store.get({ name: 'main' }, client)
    expect(source.value).toBe('linkset')
    expect(readMenu.mock.calls[0]![1].source).toBe('linkset')
    await store.get({ name: 'footer' }, client)
    expect(calls).toHaveLength(1)
  })

  it('reads an empty menu, with no request and no throw, when no source is readable', async () => {
    readMenu.mockImplementation(realReadMenu)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    source.value = undefined
    const { fetch: serve, calls } = drupal({})
    client = new DruxtClient(BASE_URL, { fetch: serve })
    const store = useDruxtMenuStore()
    expect(await store.get({ name: 'main' }, client)).toEqual([])
    // None readable is kept as null, so the browser does not ask again.
    expect(source.value).toBeNull()
    const asked = calls.length
    expect(await store.get({ name: 'main' }, client)).toEqual([])
    expect(calls).toHaveLength(asked)
  })

  it('never throws at render when a probe fails: the menu is empty, nothing is held, and the next read detects again', async () => {
    readMenu.mockImplementation(realReadMenu)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    source.value = undefined
    let failing = true
    const { fetch: serve, calls } = drupal({
      'GET /system/menu/main/linkset': () => (failing ? json({ errors: [{ status: '502' }] }, 502) : json({ linkset: [{ item: [{ href: '/', title: 'Home', hierarchy: ['0'] }] }] })),
    })
    client = new DruxtClient(BASE_URL, { fetch: serve })
    const store = useDruxtMenuStore()
    expect(await store.get({ name: 'main' }, client)).toEqual([])
    expect(source.value).toBeUndefined()
    expect(store.links).toEqual({})

    failing = false
    expect(ids(await store.get({ name: 'main' }, client))).toEqual(['0'])
    expect(source.value).toBe('linkset')
    expect(calls.filter((call) => call.url.endsWith('/system/menu/main/linkset')).length).toBeGreaterThanOrEqual(2)
  })

  it('names the key a read is stored under once its source is known, and none before auto resolves', () => {
    const store = useDruxtMenuStore()
    expect(store.keyFor({ name: 'main' })).toBe(menuKey('main', 'linkset'))
    expect(store.keyFor({ name: 'main', source: 'menu_link_content', query: { requiredOnly: true } })).toBe(menuKey('main', 'menu_link_content', { requiredOnly: true }))
    source.value = null
    expect(store.keyFor({ name: 'main' })).toBe(menuKey('main', undefined))
    source.value = undefined
    expect(store.keyFor({ name: 'main' })).toBeUndefined()
  })

  it('takes the answer the server sent, null included, with no request', async () => {
    source.value = null
    const store = useDruxtMenuStore()
    await store.get({ name: 'main' })
    expect(resolveSource).not.toHaveBeenCalled()
    expect(readMenu.mock.calls[0]![1].source).toBeUndefined()
  })
})

describe('a detection that a flush, a reset or a clear overtakes', () => {
  const linkset = (title: string) => json({ linkset: [{ item: [{ href: '/x', title, hierarchy: ['0'] }] }] })
  const items = (title: string) => json({ data: [{ type: 'menu_link_content--menu_link_content', id: 'x', attributes: { title, url: '/x', enabled: true, menu_name: 'main', parent: '', weight: 0 } }] })
  const titles = (links?: DruxtMenuLink[]) => links?.map((item) => item.title)

  /** A Drupal whose first linkset answer waits for `release()`. Later ones, and JSON:API Menu Items, answer at once. */
  const held = (first: string, later: () => Response, prefix = '') => {
    readMenu.mockImplementation(realReadMenu)
    source.value = undefined
    let release = () => {}
    let asked = 0
    client = new DruxtClient(BASE_URL, { fetch: drupal({
      [`GET ${prefix}/system/menu/main/linkset`]: () => (asked++ ? later() : new Promise<Response>((resolve) => { release = () => resolve(linkset(first)) })),
      [`GET ${prefix}/jsonapi/menu_items/main`]: () => items('Items'),
    }).fetch })
    return { store: useDruxtMenuStore(), release: () => release() }
  }

  it('asks again when the source is reset, and does not put its own answer back', async () => {
    const { store, release } = held('Linkset', () => json({}, 404))
    const reading = store.get({ name: 'main' })
    await settle()
    store.resetSource()
    release()
    expect(titles(await reading)).toEqual(['Items'])
    expect(source.value).toBe('jsonapi_menu_items')
  })

  // 1.x registered a request before it fetched anything, so a flush always reached it.
  it('gives no menu the last visitor could see, when they sign out during it', async () => {
    const { store, release } = held('Signed in', () => linkset('Anonymous'))
    const loggedIn = ref(true)
    watchDruxtMenuLogin(store, () => loggedIn.value)
    const reading = store.get({ name: 'main' })
    await settle()
    loggedIn.value = false
    release()
    expect(titles(await reading)).toEqual(['Anonymous'])
    expect(titles(await store.get({ name: 'main' }))).toEqual(['Anonymous'])
  })

  // As on a sign-in's callback page, whose menus are read while the visitor's tokens arrive. What the last visitor was
  // answered is asked again, for the source and the menu, and the answer that finds the source is the menu.
  it.each(['linkset', 'items'])('reads the menu once more, with the source, when a sign-in arrives while the %s is asked for', async (during) => {
    readMenu.mockImplementation(realReadMenu)
    source.value = undefined
    const requests: string[] = []
    const loggedIn = ref(false)
    const arrive = (request: string) => {
      const first = !requests.includes(request)
      requests.push(request)
      // The sign-in empties every cache once the tokens are stored.
      if (first && request === during) {
        loggedIn.value = true
        client.clearCache()
        store.flush()
      }
      return loggedIn.value && !first
    }
    client = new DruxtClient(BASE_URL, { fetch: drupal({
      'GET /system/menu/main/linkset': () => { arrive('linkset'); return json({}, 404) },
      'GET /jsonapi/menu_items/main': () => items(arrive('items') ? 'My account' : 'Anonymous'),
    }).fetch })
    const store = useDruxtMenuStore()
    watchDruxtMenuLogin(store, () => loggedIn.value)
    expect(titles(await store.get({ name: 'main' }))).toEqual(['My account'])
    expect(requests).toEqual(['linkset', 'items', 'linkset', 'items'])
  })

  it('reads the menu again when its prefix is flushed', async () => {
    const { store, release } = held('Old', () => linkset('New'), '/es')
    const reading = store.get({ name: 'main', prefix: 'es' })
    await settle()
    store.flush({ prefix: 'es' })
    release()
    expect(titles(await reading)).toEqual(['New'])
  })

  it('keeps its answer when another prefix is flushed', async () => {
    const { store, release } = held('Old', () => linkset('New'), '/es')
    const reading = store.get({ name: 'main', prefix: 'es' })
    await settle()
    store.flush({ prefix: 'fr' })
    release()
    expect(titles(await reading)).toEqual(['Old'])
  })

  it('gives nothing when a reset lands during every attempt', async () => {
    readMenu.mockImplementation(realReadMenu)
    source.value = undefined
    let asked = 0
    client = new DruxtClient(BASE_URL, { fetch: drupal({
      'GET /system/menu/main/linkset': async () => {
        asked += 1
        await settle()
        store.resetSource()
        return linkset('Never')
      },
    }).fetch })
    const store = useDruxtMenuStore()
    expect(await store.get({ name: 'main' })).toBeUndefined()
    expect(asked).toBe(3)
    expect(source.value).toBeUndefined()
  })

  // The detection's document is handed to the read that follows it. A flush in between makes it an old one.
  it('gives no later read the document a detection read before a flush', async () => {
    const { store, release } = held('Before', () => linkset('After'))
    const reading = store.get({ name: 'main' })
    await settle()
    store.flush()
    release()
    expect(titles(await reading)).toEqual(['After'])
    store.flush()
    expect(titles(await store.get({ name: 'main' }))).toEqual(['After'])
  })

  it('gives no later read of main the document that a detection for another menu read before a flush', async () => {
    readMenu.mockImplementation(realReadMenu)
    source.value = undefined
    let title = 'Before'
    client = new DruxtClient(BASE_URL, { fetch: drupal({ 'GET /system/menu/main/linkset': () => linkset(title) }).fetch })
    const store = useDruxtMenuStore()
    expect(await store.get({ name: 'footer' })).toEqual([])
    title = 'After'
    store.flush()
    expect(titles(await store.get({ name: 'main' }))).toEqual(['After'])
  })

  it('finds the source again when a sign-out overtakes the read of the links', async () => {
    let on = true
    let release = () => {}
    readMenu.mockImplementation(realReadMenu)
    const requests: string[] = []
    client = new DruxtClient(BASE_URL, { fetch: drupal({
      'GET /system/menu/main/linkset': () => {
        requests.push('linkset')
        return on ? new Promise<Response>((resolve) => { release = () => resolve(linkset('Signed in')) }) : json({}, 403)
      },
      'GET /jsonapi/menu_items/main': () => { requests.push('items'); return items('Anonymous') },
    }).fetch })
    const store = useDruxtMenuStore()
    const loggedIn = ref(true)
    watchDruxtMenuLogin(store, () => loggedIn.value)
    const reading = [store.get({ name: 'main' }), store.get({ name: 'main' })]
    await settle()
    expect(requests).toEqual(['linkset'])
    on = false
    loggedIn.value = false
    release()
    expect((await Promise.all(reading)).map(titles)).toEqual([['Anonymous'], ['Anonymous']])
    expect(source.value).toBe('jsonapi_menu_items')
    const key = store.keyFor({ name: 'main' })
    expect(titles(store.links['']![key!])).toEqual(['Anonymous'])
  })

  it('finds the source again when a reset of the source alone overtakes the read of the links', async () => {
    let on = true
    let release = () => {}
    readMenu.mockImplementation(realReadMenu)
    const requests: string[] = []
    client = new DruxtClient(BASE_URL, { fetch: drupal({
      'GET /system/menu/main/linkset': () => {
        requests.push('linkset')
        return on ? new Promise<Response>((resolve) => { release = () => resolve(linkset('Before')) }) : json({}, 403)
      },
      'GET /jsonapi/menu_items/main': () => { requests.push('items'); return items('After') },
    }).fetch })
    const store = useDruxtMenuStore()
    const reading = [store.get({ name: 'main' }), store.get({ name: 'main' })]
    await settle()
    expect(requests).toEqual(['linkset'])
    on = false
    store.resetSource()
    release()
    expect((await Promise.all(reading)).map(titles)).toEqual([['After'], ['After']])
    expect(source.value).toBe('jsonapi_menu_items')
    const key = store.keyFor({ name: 'main' })
    expect(titles(store.links['']![key!])).toEqual(['After'])
  })

  it('stops when a sign-out overtakes the read of the links every time', async () => {
    const store = useDruxtMenuStore()
    readMenu.mockImplementation(async () => {
      store.flush()
      store.resetSource()
      return [link('stale')]
    })
    client = new DruxtClient(BASE_URL, { fetch: drupal({ 'GET /system/menu/main/linkset': () => linkset('Linkset') }).fetch })
    expect(await store.get({ name: 'main' })).toBeUndefined()
    expect(readMenu).toHaveBeenCalledTimes(3)
    expect(store.links).toEqual({})
  })

  it('detects again after core\'s clearCache(), and not after a flush of the menus', async () => {
    readMenu.mockImplementation(realReadMenu)
    source.value = undefined
    let on = true
    client = new DruxtClient(BASE_URL, { fetch: drupal({
      'GET /system/menu/main/linkset': () => (on ? linkset('Linkset') : json({}, 404)),
      'GET /jsonapi/menu_items/main': () => items('Items'),
    }).fetch })
    const store = useDruxtMenuStore()
    expect(titles(await store.get({ name: 'main' }))).toEqual(['Linkset'])

    on = false
    store.flush()
    // The source is kept, and Drupal now refuses it.
    expect(await store.get({ name: 'main' })).toEqual([])
    useDruxtStore().clearCache()
    expect(titles(await store.get({ name: 'main' }))).toEqual(['Items'])
    expect(source.value).toBe('jsonapi_menu_items')
  })
})

describe('watchDruxtMenuLogin()', () => {
  it('in a browser, flushes the menus at a login or a logout, before the next read', async () => {
    const loggedIn = ref(false)
    const store = useDruxtMenuStore()
    watchDruxtMenuLogin(store, () => loggedIn.value)
    await store.get({ name: 'main', prefix: 'en' })

    // The next read follows the login at once, with no tick in between.
    loggedIn.value = true
    await store.get({ name: 'main', prefix: 'en' })
    expect(readMenu).toHaveBeenCalledTimes(2)

    loggedIn.value = false
    await store.get({ name: 'main', prefix: 'en' })
    expect(readMenu).toHaveBeenCalledTimes(3)
  })

  it('forgets the source at a browser logout, so the re-read detects again', async () => {
    readMenu.mockImplementation(realReadMenu)
    // The payload said linkset. Signed out, the visitor may not read it, and Menu Items answers.
    source.value = 'linkset'
    const { fetch: serve, calls } = drupal({
      'GET /system/menu/main/linkset': () => json({ errors: [{ status: '403' }] }, 403),
      'GET /jsonapi/menu_items/main': () => json({ data: [{ type: 'menu_link_content--menu_link_content', id: 'standard.front_page', attributes: { title: 'Home', url: '/', weight: 0, parent: '', enabled: true } }] }),
    })
    client = new DruxtClient(BASE_URL, { fetch: serve })
    const loggedIn = ref(true)
    const store = useDruxtMenuStore()
    watchDruxtMenuLogin(store, () => loggedIn.value)

    loggedIn.value = false
    expect(source.value).toBeUndefined()
    expect(ids(await store.get({ name: 'main' }, client))).toEqual(['standard.front_page'])
    expect(source.value).toBe('jsonapi_menu_items')
    // Detection's answer from Menu Items is the read: one request to it.
    expect(calls.map((call) => call.url.replace(BASE_URL, '').split('?')[0])).toEqual(['/system/menu/main/linkset', '/jsonapi/menu_items/main'])
  })

  it('keeps a loaded menu through a login during a server render', async () => {
    runtime.isServer = () => true
    const loggedIn = ref(false)
    const store = useDruxtMenuStore()
    watchDruxtMenuLogin(store, () => loggedIn.value)
    await store.get({ name: 'main', prefix: 'en' })
    loggedIn.value = true
    await nextTick()
    await store.get({ name: 'main', prefix: 'en' })
    expect(readMenu).toHaveBeenCalledTimes(1)
  })

  it('returns the function that stops watching', async () => {
    const loggedIn = ref(false)
    const store = useDruxtMenuStore()
    const stop = watchDruxtMenuLogin(store, () => loggedIn.value)
    await store.get({ name: 'main' })
    stop()
    loggedIn.value = true
    await store.get({ name: 'main' })
    expect(readMenu).toHaveBeenCalledTimes(1)
  })
})

// A language prefix can be any path segment, one named after a member every object inherits too, such as
// `constructor`.
describe.each(INHERITED_KEYS)('useDruxtMenuStore() with the prefix %s', (prefix) => {
  // The state cannot keep a value under two of the names. Such a menu's links are used and not stored.
  const kept = !UNKEPT_KEYS.includes(prefix)
  let changed: () => string[]
  beforeEach(() => { changed = watchBuiltIns() })
  // What a failed test changed on a built-in is put back, so the next test starts clean.
  afterEach(() => { changed() })

  // A store of its own Pinia, as each request to a server has.
  const requestStore = () => {
    const pinia = createPinia()
    pinia.use(() => ({ $druxt: markRaw(client), $druxtMenu: markRaw({ source, setting: 'auto' as const, tree: { buildTree, markTrail, siblingsOf, trailLinks } }) }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    return useDruxtMenuStore()
  }

  it('keeps a menu in its own state, and reads it once', async () => {
    const store = requestStore()
    expect(ids(await store.get({ name: 'main', prefix }))).toEqual(['test'])
    expect(ids(await store.get({ name: 'main', prefix }))).toEqual(['test'])
    expect(readMenu).toHaveBeenCalledTimes(kept ? 1 : 2)
    expect(Object.keys(store.links)).toEqual(kept ? [prefix] : [])
    expect(Object.getPrototypeOf(store.links)).toBe(Object.prototype)
    expect(changed()).toEqual([])
  })

  it('gives another request its own menu, never one a request before it read', async () => {
    readMenu.mockImplementation(async () => [link('first')])
    await requestStore().get({ name: 'main', prefix })
    readMenu.mockImplementation(async () => [link('second')])
    const store = requestStore()
    expect(ids(await store.get({ name: 'main', prefix }))).toEqual(['second'])
    expect(ids(await store.get({ name: 'main', prefix: 'es' }))).toEqual(['second'])
    expect(changed()).toEqual([])
  })

  it('flushes that prefix alone, and reads its menu again', async () => {
    const store = requestStore()
    await store.get({ name: 'main', prefix: 'es' })
    await store.get({ name: 'main', prefix })
    store.flush({ prefix })
    expect(Object.getPrototypeOf(store.links)).toBe(Object.prototype)
    expect(ids(store.links.es![KEY])).toEqual(['test'])
    readMenu.mockClear()
    await store.get({ name: 'main', prefix })
    expect(readMenu).toHaveBeenCalledTimes(1)
    expect(changed()).toEqual([])
  })
})
