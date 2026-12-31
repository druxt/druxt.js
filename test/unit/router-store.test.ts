import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { druxtRoutePath, useDruxtRouterStore } from '../../packages/router/src/runtime/store'
import { INHERITED_KEYS, UNKEPT_KEYS, watchBuiltIns } from '../inherited'

let getRoute: ReturnType<typeof vi.fn>
let getRedirect: ReturnType<typeof vi.fn>

// A new Pinia, as each request to a server has its own.
const newRequest = (): void => {
  const pinia = createPinia()
  pinia.use(() => ({ $druxtRouter: () => ({ getRoute, getRedirect }) as never }))
  createApp({}).use(pinia)
  setActivePinia(pinia)
}

beforeEach(() => {
  getRoute = vi.fn(async (path: string) => ({ type: 'entity', label: path, props: {} }))
  getRedirect = vi.fn(() => undefined)
  newRequest()
})

describe('druxtRoutePath()', () => {
  it('gives the pathname, without the query, the hash or a trailing slash', () => {
    expect(druxtRoutePath('/about/?page=2#top')).toBe('/about')
    expect(druxtRoutePath('/about#top?page=2')).toBe('/about')
    expect(druxtRoutePath('/?page=2')).toBe('/')
    expect(druxtRoutePath('')).toBe('/')
  })

  // Every `?` was once a new search for the end of the text, which took seconds here.
  it('reads a long run of question marks once', () => {
    const started = performance.now()
    expect(druxtRoutePath(`/about${'?'.repeat(200_000)}\n`)).toBe('/about')
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('useDruxtRouterStore()', () => {
  it('starts empty', () => {
    const store = useDruxtRouterStore()
    expect(store.redirect).toBeUndefined()
    expect(store.route).toEqual({})
    expect(store.routes).toEqual({})
  })

  it('addRoute() and setRoute() by path or by object', () => {
    const store = useDruxtRouterStore()
    store.addRoute({ path: '/a', route: { label: 'A' } })
    store.setRoute('/a')
    expect(store.route).toEqual({ label: 'A' })
    store.setRoute({ path: '/b', route: { label: 'B' } })
    expect(store.route).toEqual({ label: 'B' })
    expect(store.routes['/b']).toBeUndefined()
    store.setRoute('/nope')
    expect(store.route).toEqual({ label: 'B' })
  })

  it('addRoute() and setRoute() leave the state alone for a payload with no path or no route', () => {
    const store = useDruxtRouterStore()
    store.addRoute({})
    store.addRoute({ path: '/a' })
    store.addRoute({ route: { label: 'A' } })
    expect(store.routes).toEqual({})
    store.setRoute()
    store.setRoute({})
    store.setRoute({ path: '/a' })
    store.setRoute({ route: { label: 'A' } })
    expect(store.route).toEqual({})
  })

  it('get() sets the active route and redirect, or returns the error', async () => {
    const store = useDruxtRouterStore()
    getRedirect.mockReturnValueOnce({ to: '/elsewhere', status: 302 })
    expect(await store.get('/a')).toMatchObject({ redirect: { to: '/elsewhere', status: 302 }, route: { label: '/a' } })
    expect(store.route.label).toBe('/a')
    // The state keeps the path, `get()` the target.
    expect(store.redirect).toBe('/elsewhere')

    getRoute.mockRejectedValueOnce({ message: 'Not Found', response: { status: 404, data: { message: 'Unable to resolve path /x.' } } })
    expect(await store.get('/x')).toEqual({ error: { statusCode: 404, message: 'Unable to resolve path /x.' }, route: { error: { statusCode: 404, message: 'Unable to resolve path /x.' } } })
    expect(store.route.label).toBe('/a')

    // No redirect: the state and the result hold none.
    const none = await store.get('/b')
    expect(none.redirect).toBeUndefined()
    expect(store.redirect).toBeUndefined()
  })

  it('getRoute() caches, stores a 4xx, and does not store another failure', async () => {
    const store = useDruxtRouterStore()
    await store.getRoute('/a')
    await store.getRoute('/a')
    expect(getRoute).toHaveBeenCalledTimes(1)

    getRoute.mockRejectedValueOnce({ message: 'Not Found', response: { status: 404 } })
    await store.getRoute('/missing')
    expect(store.routes['/missing']).toEqual({ error: { statusCode: 404, message: 'Not Found' } })

    getRoute.mockRejectedValueOnce(new Error('network'))
    expect(await store.getRoute('/down')).toEqual({ error: { statusCode: 500, message: 'The Drupal backend could not be reached.' } })
    expect(store.routes['/down']).toBeUndefined()

    // 0.25.0: a failure of Drupal's own, such as a gateway's 502, is transient too. It is answered and not stored,
    // so the next visit to the path asks again.
    getRoute.mockRejectedValueOnce({ message: 'Bad Gateway', response: { status: 502 } })
    expect((await store.getRoute('/flaky')).error?.statusCode).toBe(502)
    expect(store.routes['/flaky']).toBeUndefined()
    await store.getRoute('/flaky')
    expect(store.routes['/flaky']?.error).toBeUndefined()
    expect(getRoute.mock.calls.filter(([path]) => path === '/flaky')).toHaveLength(2)
  })

  it('getRoute() logs nothing for a failed request outside the server', async () => {
    // import.meta.server is unset here, as in the browser: a failed client-side navigation must not log there.
    const warn = vi.fn()
    const pinia = createPinia()
    pinia.use(() => ({ $druxtRouter: () => ({ getRoute: vi.fn().mockRejectedValue(new Error('request to the backend failed')), getRedirect, druxt: { log: { warn } } }) as never }))
    createApp({}).use(pinia)
    setActivePinia(pinia)
    expect(await useDruxtRouterStore().getRoute('/down')).toMatchObject({ error: { statusCode: 500 } })
    expect(warn).not.toHaveBeenCalled()
  })

  it('a flush during the request drops the route, and the next call fetches again', async () => {
    const store = useDruxtRouterStore()
    const pending: Array<(value: unknown) => void> = []
    getRoute.mockImplementation(() => new Promise((resolve) => pending.push(resolve)))

    const before = store.getRoute('/about')
    await Promise.resolve()
    store.flushRoutes()
    pending[0]!({ type: 'entity', props: {} })
    expect(await before).toEqual({ type: 'entity', props: {} })
    expect(store.routes).toEqual({})

    const after = store.getRoute('/about')
    await Promise.resolve()
    pending[1]!({ type: 'entity', props: { fresh: true } })
    await after
    expect((store.routes['/about'] as { props: { fresh: boolean } }).props.fresh).toBe(true)
  })

  // Two page visits overlap, and the first one's lookup answers last. The active route is the later navigation's.
  it('get() sets the active route and redirect of the latest call only, and returns each call its own', async () => {
    const store = useDruxtRouterStore()
    let answerFirst: () => void = () => {}
    getRoute.mockImplementation((path: string) => (path === '/first'
      ? new Promise((resolve) => { answerFirst = () => resolve({ label: path, props: {} }) })
      : Promise.resolve({ label: path, props: {} })))
    getRedirect.mockImplementation((path: string) => (path === '/first' ? { to: '/first-target', status: 301 } : undefined))
    const first = store.get('/first')
    const second = await store.get('/second')
    answerFirst()
    expect((await first).redirect).toEqual({ to: '/first-target', status: 301 })
    expect(second.route.label).toBe('/second')
    expect(store.route.label).toBe('/second')
    expect(store.redirect).toBeUndefined()
  })

  // A page of the site's own can set its route itself, as a `DruxtRouter` on it does, with no call of get().
  it('get() leaves the active route and redirect to a newer page that set its own while the lookup was out', async () => {
    const store = useDruxtRouterStore()
    store.setRoute({ path: '/before', route: { label: '/before' } })
    let answer: () => void = () => {}
    getRoute.mockImplementation((path: string) => new Promise((resolve) => { answer = () => resolve({ label: path, props: {} }) }))
    getRedirect.mockReturnValue({ to: '/slow-target', status: 301 })
    const slow = store.get('/slow')
    store.setRoute({ path: '/newer', route: { label: '/newer' } })
    answer()
    expect((await slow).route.label).toBe('/slow')
    expect(store.route.label).toBe('/newer')
    expect(store.redirect).toBeUndefined()
    // The page on screen can set its route again, such as after a flush, while the next page's lookup is out.
    const next = store.get('/next')
    store.setRoute({ path: '/newer?page=2', route: { label: '/newer' } })
    answer()
    await next
    expect(store.route.label).toBe('/next')
    expect(store.redirect).toBe('/slow-target')
  })

  it('get() during a flush still sets the active route', async () => {
    const store = useDruxtRouterStore()
    getRoute.mockImplementation(async (path: string) => { store.flushRoutes(); return { label: path, props: {} } })
    await store.get('/a')
    expect(store.route.label).toBe('/a')
    expect(store.routes).toEqual({})
  })

  it('flushRoutes() by path or all', () => {
    const store = useDruxtRouterStore()
    store.addRoute({ path: '/a', route: {} })
    store.addRoute({ path: '/b', route: {} })
    store.flushRoutes({ path: '/a' })
    expect(Object.keys(store.routes)).toEqual(['/b'])
    store.flushRoutes()
    expect(store.routes).toEqual({})
  })

  it('getRoute() stores a path under its pathname, and reads it back with any query or hash', async () => {
    const store = useDruxtRouterStore()
    await store.getRoute('/level-1?page=2')
    expect(Object.keys(store.routes)).toEqual(['/level-1'])
    await store.getRoute('/level-1')
    await store.getRoute('/level-1#top')
    expect(getRoute.mock.calls).toEqual([['/level-1']])
  })

  it('get() looks a page with a query up by its pathname, and hands the redirect the whole path', async () => {
    const store = useDruxtRouterStore()
    await store.get('/level-1?page=2')
    expect(getRoute.mock.calls).toEqual([['/level-1']])
    expect(getRedirect).toHaveBeenCalledWith('/level-1?page=2', { type: 'entity', label: '/level-1', props: {} })
    expect(store.route.label).toBe('/level-1')
  })

  it('addRoute(), setRoute() and flushRoutes() take a path with a query by its pathname', () => {
    const store = useDruxtRouterStore()
    store.addRoute({ path: '/a?x=1', route: { label: 'A' } })
    expect(Object.keys(store.routes)).toEqual(['/a'])
    store.setRoute('/a?y=2')
    expect(store.route).toEqual({ label: 'A' })
    store.flushRoutes({ path: '/a#top' })
    expect(store.routes).toEqual({})
  })

  it('getRoute() shares one request between readers of one path in the same tick', async () => {
    const store = useDruxtRouterStore()
    const [a, b, c] = await Promise.all([store.getRoute('/a'), store.getRoute('/a?page=2'), store.getRoute('/b')])
    expect(getRoute.mock.calls).toEqual([['/a'], ['/b']])
    expect(a).toBe(b)
    expect(c.label).toBe('/b')
  })

  it('shares a failed request too, and retries it on the next read', async () => {
    const store = useDruxtRouterStore()
    getRoute.mockRejectedValueOnce(new Error('network'))
    const [a, b] = await Promise.all([store.getRoute('/down'), store.getRoute('/down')])
    expect(getRoute).toHaveBeenCalledTimes(1)
    expect(a).toBe(b)
    expect(a.error?.statusCode).toBe(500)
    expect((await store.getRoute('/down')).label).toBe('/down')
    expect(getRoute).toHaveBeenCalledTimes(2)
  })

  it('a read after a flush does not join a request made before it', async () => {
    const store = useDruxtRouterStore()
    const pending: Array<(value: unknown) => void> = []
    getRoute.mockImplementation(() => new Promise((resolve) => pending.push(resolve)))
    const before = store.getRoute('/about')
    await Promise.resolve()
    store.flushRoutes()
    const after = store.getRoute('/about')
    await Promise.resolve()
    expect(pending).toHaveLength(2)
    pending[0]!({ label: 'old' })
    pending[1]!({ label: 'new' })
    expect((await before).label).toBe('old')
    expect((await after).label).toBe('new')
    expect(store.routes['/about']?.label).toBe('new')
  })

  it('getRoute() holds a path with a trailing slash under the path without it, and keeps the root', async () => {
    const store = useDruxtRouterStore()
    await store.getRoute('/a/')
    await store.getRoute('/a')
    await store.getRoute('/a//?page=2')
    await store.getRoute('/')
    expect(getRoute.mock.calls).toEqual([['/a'], ['/']])
    expect(Object.keys(store.routes)).toEqual(['/a', '/'])
  })
})

// A path a component or a composable is given can have no leading slash. It is then any text, one named after a
// member every object inherits too, such as `constructor`.
describe.each(INHERITED_KEYS)('useDruxtRouterStore() with the path %s', (path) => {
  // The state cannot keep a value under two of the names. Such a route is used and not stored.
  const kept = !UNKEPT_KEYS.includes(path)
  let changed: () => string[]
  beforeEach(() => { changed = watchBuiltIns() })
  // What a failed test changed on a built-in is put back, so the next test starts clean.
  afterEach(() => { changed() })

  it('asks Drupal for the route, and keeps it in its own state', async () => {
    const store = useDruxtRouterStore()
    expect(await store.getRoute(path)).toEqual({ type: 'entity', label: path, props: {} })
    expect(await store.getRoute(`${path}/?page=2`)).toEqual({ type: 'entity', label: path, props: {} })
    expect(getRoute).toHaveBeenCalledTimes(kept ? 1 : 2)
    expect(Object.keys(store.routes)).toEqual(kept ? [path] : [])
    expect(Object.getPrototypeOf(store.routes)).toBe(Object.prototype)
    expect(changed()).toEqual([])

    // Another request's store asks Drupal itself.
    newRequest()
    getRoute.mockClear()
    expect(await useDruxtRouterStore().getRoute(path)).toEqual({ type: 'entity', label: path, props: {} })
    expect(getRoute).toHaveBeenCalledTimes(1)
  })

  it('has no active route to set until the route is stored', async () => {
    const store = useDruxtRouterStore()
    store.setRoute(path)
    expect(store.route).toEqual({})
    store.addRoute({ path, route: { label: 'Stored' } })
    expect(Object.getPrototypeOf(store.routes)).toBe(Object.prototype)
    store.setRoute(path)
    expect(store.route).toEqual(kept ? { label: 'Stored' } : {})
    store.flushRoutes({ path })
    expect(store.routes).toEqual({})
    // `get()` sets the route it resolved as the active one, stored or not.
    expect((await store.get(path)).route).toEqual({ type: 'entity', label: path, props: {} })
    expect(store.route).toEqual({ type: 'entity', label: path, props: {} })
    expect(changed()).toEqual([])
  })
})
