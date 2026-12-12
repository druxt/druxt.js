/* global globalThis */
import { DruxtMenu } from '../src/menu'

const baseUrl = 'https://api.umami.demo.druxtjs.org'

// A stub of the process cache that DruxtClient.processCache('menu') returns.
const store = new Map()
// As the real cache does, a write that may not be kept removes the earlier entry.
const handle = { get: (key) => store.get(key), set: (key, value, seconds) => { if (seconds > 0) store.set(key, value); else store.delete(key) } }

// Each server request gets its own client. `processCache` is null when the
// request carries credentials or the cache is off, and absent on an older druxt.
let menuCalls = 0
// `lifetimes` is the Cache-Control lifetime of each page of the menu, as the client reads it.
const requestMenu = (processCache = () => handle, lifetimes = [300]) => {
  const druxtClient = {
    indexKey: 'backend',
    options: { endpoint: '/jsonapi' },
    index: {},
    async getIndex(resource, prefix) {
      this.index[prefix] = this.index[prefix] || {}
      return resource ? { href: `${prefix || ''}/jsonapi/menu_link_content/menu_link_content` } : this.index[prefix]
    },
    async getCollectionAll() {
      menuCalls += 1
      return lifetimes.map((lifetime) => ({ lifetime, data: [{ id: 'a', attributes: { url: '/', title: 'Home' } }] }))
    },
    cacheLifetime: (collection) => (collection || {}).lifetime || 0,
    buildQueryUrl: (href, query) => `${href}?${typeof query === 'string' ? query : query.getQueryString()}`,
  }
  if (processCache) druxtClient.processCache = jest.fn(processCache)
  return new DruxtMenu(baseUrl, { druxtClient, menu: { jsonApiMenuItems: true } })
}

describe('DruxtMenu process cache', () => {
  beforeEach(() => {
    store.clear()
    menuCalls = 0
  })

  test('a menu whose pages were sent with different listed headers is not stored', async () => {
    // The instance's language changed between the first page and the second.
    const mixed = (variants) => {
      const menu = requestMenu(() => ({ ...handle, variant: variants[0] }), [300, 300])
      const pages = menu.druxt.getCollectionAll
      menu.druxt.getCollectionAll = async (...args) => (await pages.call(menu.druxt, ...args)).map((page, i) => ({ ...page, variant: variants[i] }))
      menu.druxt.cacheVariant = (collection) => collection.variant
      return menu
    }
    const es = '\naccept-language: es'
    const result = await mixed([es, '\naccept-language: en']).get('main')
    expect(result.entities.length).toBeGreaterThan(0)
    expect(store.size).toBe(0)

    // Pages that agree with the partition are stored.
    await mixed([es, es]).get('main')
    expect(store.size).toBe(1)
  })

  test('a menu survives between requests', async () => {
    const menu = requestMenu()
    const first = await menu.get('main')
    expect(menu.druxt.processCache).toHaveBeenCalledWith('menu', expect.stringMatching(/^\/jsonapi\/menu_items\/main\?/))
    const second = await requestMenu().get('main')
    expect(menuCalls).toBe(1)
    expect(second).toStrictEqual(first)
    expect(first.entities.length).toBe(1)

    // Another menu, other settings or another prefix still fetch.
    await requestMenu().get('footer')
    await requestMenu().get('main', { max_depth: 1 })
    await requestMenu().get('main', undefined, '/en')
    expect(menuCalls).toBe(4)
  })

  test('a client that withholds the cache neither reads nor fills it', async () => {
    await requestMenu(() => null).get('main')
    expect(store.size).toBe(0)
    await requestMenu().get('main')
    expect(menuCalls).toBe(2)
    await requestMenu(() => null).get('main')
    expect(menuCalls).toBe(3)
  })

  test('a client that withholds the cache once the request resolves does not fill it', async () => {
    // As when the request turns out to have carried credentials an interceptor added.
    let asked = 0
    await requestMenu(() => (asked++ === 0 ? handle : null)).get('main')
    expect(store.size).toBe(0)
  })

  test('a failed fetch leaves an earlier menu in place', async () => {
    await requestMenu().get('main')
    expect(store.size).toBe(1)

    // A reader that misses the entry, as a shorter-capped one can, and whose
    // fetch then fails, must not remove the entry others still read.
    const missing = { get: () => undefined, set: handle.set }
    const menu = requestMenu(() => missing)
    menu.druxt.getCollectionAll = async () => { throw new Error('backend down') }
    const result = await menu.get('main')
    expect(result.entities).toStrictEqual([])
    expect(store.size).toBe(1)
  })

  test('a menu fetched before a clear is not stored after it', async () => {
    // A generation-aware handle, as the real process cache is: it refuses a
    // write whose reported generation predates the last clear.
    let generation = 0
    const genHandle = () => ({
      generation,
      get: (key) => store.get(key),
      set: (key, value, seconds, since) => {
        if (since !== undefined && since !== generation) return
        if (seconds > 0) store.set(key, value)
      },
    })

    const menu = requestMenu(() => genHandle())
    // The cache is cleared while the menu request is in flight.
    const inFlight = menu.druxt.getCollectionAll.bind(menu.druxt)
    menu.druxt.getCollectionAll = async (...args) => {
      const collections = await inFlight(...args)
      generation += 1
      return collections
    }

    await menu.get('main')
    expect(store.size).toBe(0)
  })

  test('a menu fetched before a clear is not stored after it, when the cache was withheld as the request started', async () => {
    // The process cache's generation, which druxt moves on each clear.
    const GENERATION = Symbol.for('druxt.processCacheGeneration')
    const clears = globalThis[GENERATION] || (globalThis[GENERATION] = { value: 0 })
    const genHandle = {
      get: (key) => store.get(key),
      set: (key, value, seconds, since) => {
        if (since !== undefined && since !== clears.value) return
        if (seconds > 0) store.set(key, value)
      },
    }

    // An instance whose async interceptor keeps it off the cache until a response is seen.
    let asked = 0
    const menu = requestMenu(() => (asked++ === 0 ? null : genHandle))
    const inFlight = menu.druxt.getCollectionAll.bind(menu.druxt)
    menu.druxt.getCollectionAll = async (...args) => {
      const collections = await inFlight(...args)
      clears.value += 1
      return collections
    }

    await menu.get('main')
    expect(store.size).toBe(0)
  })

  test('only a resolved menu is stored, never the request', async () => {
    await requestMenu().get('main')
    const [stored] = [...store.values()]
    expect(typeof stored.then).toBe('undefined')
    expect(stored.entities.length).toBe(1)
  })

  test('a client without processCache still works', async () => {
    await requestMenu(false).get('main')
    await requestMenu(false).get('main')
    expect(menuCalls).toBe(2)
  })

  test('a menu lives for the shortest lifetime of its pages, and is not stored when any page may not be', async () => {
    const stored = []
    const recording = { get: () => undefined, set: (key, value, seconds) => stored.push(seconds) }
    await requestMenu(() => recording, [300, 60]).get('main')
    await requestMenu(() => recording, [300, 0]).get('footer')
    expect(stored).toStrictEqual([60, 0])
  })

  test('a client that cannot report a lifetime stores nothing', async () => {
    const menu = requestMenu()
    delete menu.druxt.cacheLifetime
    await menu.get('main')
    expect(store.size).toBe(0)
  })

  test('the cache is asked with the URL the menu is fetched from', async () => {
    // A site whose interceptor signs only menu requests: the cache is withheld for those.
    const signsMenus = (scope, url) => (url || '').includes('/menu') ? null : handle
    await requestMenu().get('main')
    await requestMenu(signsMenus).get('main')
    expect(menuCalls).toBe(2)
    // One that signs only requests with a query is seen too.
    const signsQueries = (scope, url) => (url || '').includes('?') ? null : handle
    await requestMenu(signsQueries).get('main')
    expect(menuCalls).toBe(3)

    const linkContent = requestMenu()
    linkContent.options.menu.jsonApiMenuItems = false
    await linkContent.get('main', undefined, '/es')
    expect(linkContent.druxt.processCache).toHaveBeenCalledWith('menu', expect.stringMatching(/^\/es\/jsonapi\/menu_link_content\/menu_link_content\?filter/))
  })
})
