import { createStorage } from 'unstorage'
import type { Storage } from 'unstorage'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// What Drupal answers the read with: a document, or an error to throw.
const runtime = vi.hoisted(() => ({ storage: undefined as unknown, answer: undefined as unknown, config: {} as { druxt?: object, public?: object }, headers: [] as unknown[], urls: [] as string[], signals: [] as Array<AbortSignal | undefined>, prerender: false }))
vi.mock('nitropack/runtime', () => ({ defineNitroPlugin: (plugin: unknown) => plugin, useStorage: () => runtime.storage }))
vi.mock('#imports', () => ({ useRuntimeConfig: () => ({ druxt: runtime.config.druxt, public: { druxt: { baseUrl: 'https://drupal.test', endpoint: '/jsonapi', ...runtime.config.public } } }) }))
vi.mock('../../packages/core/src/runtime/server/utils/prerender', () => ({ isPrerender: () => runtime.prerender }))
vi.mock('../../packages/core/src/runtime/server/client', () => ({
  useDruxtServerClient: async (_event?: unknown, signal?: AbortSignal) => ({
    get: async (url: string, options: { headers?: unknown }) => {
      runtime.signals.push(signal)
      runtime.urls.push(url)
      runtime.headers.push(options.headers)
      // A function answers each read in its own time.
      const answer = typeof runtime.answer === 'function' ? await (runtime.answer as () => unknown)() : runtime.answer
      if (answer instanceof Error) throw answer
      return answer
    },
  }),
}))

const read = { data: { data: { attributes: { consumer: null, settings: { 'system.site': { name: 'Partner Portal' }, 'olivero.settings': { logo: { url: '/logo.svg' } } }, theme: null } } } }
const refused = () => Object.assign(new Error('Forbidden'), { response: { status: 403 } })
const missing = () => Object.assign(new Error('Not Found'), { response: { status: 404 } })

/** The plugin started on a fresh storage, with the read it runs on a Druxt cache clear. */
const start = async (storage: Storage) => {
  runtime.storage = storage
  const hooked: Record<string, () => Promise<void>> = {}
  const plugin = (await import('../../packages/core/src/runtime/server/plugins/decoupledSettings')).default as unknown as (nitro: unknown) => Promise<void>
  await plugin({ hooks: { hook: (name: string, handler: () => Promise<void>) => { hooked[name] = handler } } })
  return hooked['druxt:cache:clear']!
}

beforeEach(() => {
  runtime.config = {}
  runtime.headers = []
  runtime.urls = []
  runtime.signals = []
  runtime.prerender = false
  vi.spyOn(console, 'info').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

describe('the decoupled settings plugin', () => {
  it('drops what an earlier read stored when Drupal later refuses or publishes none, and keeps it with no answer', async () => {
    const storage = createStorage()
    runtime.answer = read
    const again = await start(storage)
    expect(await storage.getItem('settings:default')).toMatchObject({ public: { site: { name: 'Partner Portal' } } })
    expect(await storage.getItem('decoupled-settings:assets')).toEqual({ logo: 'https://drupal.test/logo.svg' })

    // Drupal does not answer: the last values stay.
    runtime.answer = new Error('fetch failed')
    await again()
    expect(await storage.getItem('settings:default')).toMatchObject({ public: { site: { name: 'Partner Portal' } } })
    expect(await storage.getItem('decoupled-settings:assets')).toEqual({ logo: 'https://drupal.test/logo.svg' })

    // Drupal refuses the reader: the settings come from the site's config alone, and the asset route serves nothing.
    runtime.answer = refused()
    await again()
    expect(await storage.getItem('decoupled-settings:assets')).toBeNull()
    expect(await storage.getItem('settings:default')).toEqual({ public: {}, server: {} })

    // A later read stores again, and a Drupal that then publishes none drops it again.
    runtime.answer = read
    await again()
    expect(await storage.getItem('settings:default')).toMatchObject({ public: { site: { name: 'Partner Portal' } } })
    runtime.answer = missing()
    await again()
    expect(await storage.getItem('decoupled-settings:assets')).toBeNull()
    expect(await storage.getItem('settings:default')).toEqual({ public: {}, server: {} })
  })

  it('reads the settings of the connection\'s Consumer, unless druxt.decoupledSettings names one', async () => {
    runtime.answer = read
    const consumerOf = async (config: typeof runtime.config) => {
      runtime.config = config
      runtime.headers = []
      await start(createStorage())
      return runtime.headers
    }
    const visitors = { auth: { clientId: 'visitors' } }
    const server = { build: { auth: { clientId: 'server' } } }
    expect(await consumerOf({})).toEqual([{}])
    expect(await consumerOf({ public: visitors })).toEqual([{ 'X-Consumer-ID': 'visitors' }])
    expect(await consumerOf({ public: visitors, druxt: server })).toEqual([{ 'X-Consumer-ID': 'server' }])
    expect(await consumerOf({ public: { ...visitors, decoupledSettings: { consumerId: 'frontend' } }, druxt: server })).toEqual([{ 'X-Consumer-ID': 'frontend' }])
    // The server reads its credentials from the environment as well, as its client does.
    vi.stubEnv('DRUXT_BUILD_CLIENT_ID', 'environment')
    expect(await consumerOf({ public: visitors })).toEqual([{ 'X-Consumer-ID': 'environment' }])
    vi.unstubAllEnvs()
  })

  // `NUXT_PUBLIC_DRUXT_ENDPOINT` replaces the endpoint the build wrote, as it is typed.
  it.each(['/api', 'api', '/api/', 'api//', '//api'])('reads the settings under the endpoint the build would write for %s', async (endpoint) => {
    runtime.answer = read
    runtime.config = { public: { endpoint } }
    await start(createStorage())
    expect(runtime.urls).toEqual(['/api/decoupled/settings'])
  })

  it('reads one at a time, so two cache clears leave what the later read found', async () => {
    // A driver that takes a moment over each operation, as one on a network does.
    const inner = createStorage()
    const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))
    const slow = {
      getItem: async (key: string) => { await wait(5); return inner.getItem(key) },
      setItem: async (key: string, value: never) => { await wait(5); return inner.setItem(key, value) },
      removeItem: async (key: string) => { await wait(5); return inner.removeItem(key) },
    } as unknown as Storage
    runtime.answer = read
    const again = await start(slow)
    expect(await inner.getItem('decoupled-settings:assets')).toEqual({ logo: 'https://drupal.test/logo.svg' })

    // Drupal answers the first clear late, with the settings. It refuses the second, which asked after it, at once.
    const answers = [async () => { await wait(9); return read }, async () => { await wait(2); return refused() }]
    runtime.answer = () => answers.shift()!()
    await Promise.all([again(), again()])
    await wait(40)
    // Without the wait for the first read, the logo's URL stayed in the settings while its file was gone.
    expect(await inner.getItem('decoupled-settings:assets')).toBeNull()
    expect(await inner.getItem('settings:default')).toEqual({ public: {}, server: {} })
    expect(answers).toHaveLength(0)
  })

  // Nitro calls a plugin and does not wait for it, so the site takes requests while the first read runs.
  it.each([true, false])('reads again after a cache clear that arrives while the first read runs, with assets: %s', async (assets) => {
    runtime.storage = createStorage()
    runtime.config = { public: { decoupledSettings: { assets } } }
    let release!: () => void
    const held = new Promise<void>((resolve) => { release = resolve })
    runtime.answer = async () => {
      if (runtime.urls.length === 1) await held
      return read
    }
    const clears: Array<() => Promise<void>> = []
    const plugin = (await import('../../packages/core/src/runtime/server/plugins/decoupledSettings')).default as unknown as (nitro: unknown) => Promise<void>
    const started = plugin({ hooks: { hook: (_name: string, handler: () => Promise<void>) => { clears.push(handler) } } })
    await vi.waitFor(() => expect(runtime.urls).toHaveLength(1))
    const cleared = clears.map((clear) => clear())
    release()
    await Promise.all([started, ...cleared])
    expect(runtime.urls).toHaveLength(2)
  })

  it('keeps the files with the settings they came with when the settings cannot be stored', async () => {
    const inner = createStorage()
    let full = true
    const storage = {
      getItem: (key: string) => inner.getItem(key),
      setItem: async (key: string, value: never) => {
        if (full && key === 'settings:default') throw new Error('disk full')
        return inner.setItem(key, value)
      },
      removeItem: (key: string) => inner.removeItem(key),
    } as unknown as Storage
    // The first read stores nothing of either.
    runtime.answer = read
    const again = await start(storage)
    expect(await inner.getItem('decoupled-settings:assets')).toBeNull()
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('disk full'))

    full = false
    await again()
    expect(await inner.getItem('decoupled-settings:assets')).toEqual({ logo: 'https://drupal.test/logo.svg' })

    // A later read finds another logo and another name, and fails to store the name.
    full = true
    runtime.answer = { data: { data: { attributes: { consumer: null, settings: { 'system.site': { name: 'Renamed' }, 'olivero.settings': { logo: { url: '/new.svg' } } }, theme: null } } } }
    await again()
    expect(await inner.getItem('settings:default')).toMatchObject({ public: { site: { name: 'Partner Portal' } } })
    expect(await inner.getItem('decoupled-settings:assets')).toEqual({ logo: 'https://drupal.test/logo.svg' })
  })

  it('leaves another fetcher\'s settings alone on a Drupal that never published any', async () => {
    const storage = createStorage()
    await storage.setItem('settings:default', { public: { siteUrl: 'https://site.test' }, server: { apiKey: 'k' } })
    runtime.answer = missing()
    const again = await start(storage)
    await again()
    expect(await storage.getItem('settings:default')).toEqual({ public: { siteUrl: 'https://site.test' }, server: { apiKey: 'k' } })
  })
})

describe('the decoupled settings plugin, with `assets` turned off over what an earlier run stored', () => {
  // The site mounted a storage of its own under `druxt`, so what a run stores outlives a restart.
  const earlier = async () => {
    const storage = createStorage()
    runtime.answer = read
    await start(storage)
    expect(await storage.getItem('settings:default')).toMatchObject({ public: { site: { name: 'Partner Portal', logo: '/api/_druxt/settings/assets/logo.svg' } } })
    expect(await storage.getItem('decoupled-settings:assets')).toEqual({ logo: 'https://drupal.test/logo.svg' })
    return storage
  }
  const logoOf = async (storage: Storage) => ((await storage.getItem('settings:default')) as { public?: { site?: { name?: string, logo?: string } } } | null)?.public?.site

  // The control: Drupal answers the first read after the change, and the logo points at Drupal.
  it('points the logo at Drupal once Drupal answers', async () => {
    const storage = await earlier()
    runtime.config = { public: { decoupledSettings: { assets: false } } }
    await start(storage)
    expect(await logoOf(storage)).toMatchObject({ name: 'Partner Portal', logo: 'https://drupal.test/logo.svg' })
    expect(await storage.getItem('decoupled-settings:assets')).toEqual({})
  })

  // The build with `assets` off has no asset route. Drupal is out when it starts.
  it('leaves no logo on the asset route when Drupal does not answer, and keeps the other settings', async () => {
    const storage = await earlier()
    runtime.config = { public: { decoupledSettings: { assets: false } } }
    runtime.answer = new Error('fetch failed')
    await start(storage)
    const site = await logoOf(storage)
    expect(site?.name).toBe('Partner Portal')
    expect(String(site?.logo)).not.toMatch(/^\/api\/_druxt\/settings\/assets\//)
  })
})

describe('the decoupled settings plugin, with an object taken out of `public` over what an earlier run stored', () => {
  const publishing = async (storage: Storage, objects: string[] | undefined, answer: unknown) => {
    runtime.config = { public: { decoupledSettings: { public: objects } } }
    runtime.answer = answer
    await start(storage)
    return (await storage.getItem('settings:default')) as { public: { site?: unknown, decoupled?: { settings: object } }, server: { decoupled?: unknown } }
  }

  it('publishes only the objects it still names, though Drupal does not answer at the restart', async () => {
    const storage = createStorage()
    const both = await publishing(storage, ['system.site', 'olivero.settings'], read)
    expect(Object.keys(both.public.decoupled!.settings)).toEqual(['system.site', 'olivero.settings'])

    const one = await publishing(storage, ['olivero.settings'], new Error('fetch failed'))
    expect(Object.keys(one.public.decoupled!.settings)).toEqual(['olivero.settings'])
    const none = await publishing(storage, undefined, new Error('fetch failed'))
    expect(none.public).toEqual({ site: both.public.site })
    // The server's own tier keeps the whole document.
    expect(none.server).toEqual(both.server)
  })

  // The storage is away as the server starts, and Drupal does not answer any read.
  it('takes them out at the next cache clear when the storage failed at the start, and points the logo at Drupal', async () => {
    const storage = createStorage()
    await publishing(storage, ['system.site', 'olivero.settings'], read)
    let away = true
    const failing = {
      getItem: (key: string) => storage.getItem(key),
      setItem: async (key: string, value: never) => { if (away) throw new Error('storage away'); return storage.setItem(key, value) },
      removeItem: (key: string) => storage.removeItem(key),
    } as unknown as Storage
    runtime.config = { public: { decoupledSettings: { public: ['olivero.settings'], assets: false } } }
    runtime.answer = new Error('fetch failed')
    const again = await start(failing)
    type Stored = { public: { site: { logo: string }, decoupled: { settings: object } } }
    const stored = async () => ((await storage.getItem('settings:default')) as Stored).public
    expect(Object.keys((await stored()).decoupled.settings)).toEqual(['system.site', 'olivero.settings'])

    away = false
    await again()
    expect(Object.keys((await stored()).decoupled.settings)).toEqual(['olivero.settings'])
    expect((await stored()).site.logo).toBe('https://drupal.test/logo.svg')
  })

  it('leaves the public tier of another fetcher alone, whatever it names there', async () => {
    const storage = createStorage()
    const own = { public: { decoupled: { settings: { 'their.settings': { a: 1 } } } }, server: {} }
    await storage.setItem('settings:default', own)
    expect(await publishing(storage, [], new Error('fetch failed'))).toEqual(own)
  })
})

describe('the decoupled settings, turned off over what an earlier run stored', () => {
  const earlier = async () => {
    const storage = createStorage()
    runtime.answer = read
    await start(storage)
    runtime.urls = []
    return storage
  }
  /** The plugin of a build with `decoupledSettings: false`. */
  const off = async () => (await import('../../packages/core/src/runtime/server/plugins/decoupledSettingsOff')).default as unknown as () => Promise<void>
  const startOff = async (storage: Storage) => {
    runtime.storage = storage
    await (await off())()
  }
  /** What a page's render is given of the stored settings. */
  const rendered = async () => (await import('../../packages/core/src/runtime/server/storage')).storedDrupalSettings({ path: '/' } as never)('default')

  it('gives a render of the site built with the read off none of them, and no logo on a route it does not have', async () => {
    const storage = await earlier()
    expect((await rendered())?.public).toMatchObject({ site: { logo: '/api/_druxt/settings/assets/logo.svg' } })
    await startOff(storage)
    expect(await rendered()).toEqual({ public: {}, server: {} })
    expect(await storage.getItem('decoupled-settings:assets')).toBeNull()
  })

  it('leaves the settings of the site\'s own fetcher, stored before the start or as the server starts', async () => {
    const own = { public: { siteUrl: 'https://site.test' }, server: { apiKey: 'k' } }
    const before = createStorage()
    await before.setItem('settings:default', own)
    await startOff(before)
    expect(await before.getItem('settings:default')).toEqual(own)

    // The site moves from Druxt's reader to its own, whose plugin Nitro starts after core's and does not wait for.
    const moved = await earlier()
    const { storeDrupalSettings } = await import('../../packages/core/src/runtime/server/storage')
    const plugin = await off()
    runtime.storage = moved
    await Promise.all([plugin(), storeDrupalSettings('default', own)])
    expect(await moved.getItem('settings:default')).toEqual(own)
    expect(await moved.getItem('decoupled-settings:assets')).toBeNull()
  })

  it('warns, and lets the server start, when the storage does not answer', async () => {
    await expect(startOff({ getItem: async () => { throw new Error('storage away') } } as unknown as Storage)).resolves.toBeUndefined()
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('storage away'))
  })

  // `NUXT_PUBLIC_DRUXT_DECOUPLED_SETTINGS=false` over a build with the read on.
  it('asks Drupal nothing, and drops them, when the environment turns the read off as the server starts', async () => {
    const storage = await earlier()
    runtime.config = { public: { decoupledSettings: false } }
    expect(await start(storage)).toBeUndefined()
    expect(runtime.urls).toEqual([])
    expect(await rendered()).toEqual({ public: {}, server: {} })
  })
})

// Nitro starts a page as soon as the prerender server is up, and does not wait for a plugin.
describe.each([
  ['with the build\'s credentials', { druxt: { build: { auth: { clientId: 'server', clientSecret: 'secret' } } } }],
  ['as an anonymous reader', {}],
])('the first page of a prerender, while the decoupled settings are read %s', (_, config) => {
  const fallback = expect.stringMatching(/`druxt\.site`/)

  beforeEach(() => {
    vi.useFakeTimers()
    vi.mocked(console.warn).mockClear()
    runtime.prerender = true
    runtime.config = config
    runtime.storage = createStorage()
  })
  afterEach(() => { vi.useRealTimers() })

  /** Starts the plugin on a read that waits for `answer()`, and the pages that render meanwhile. */
  const begin = async () => {
    let answer!: (value: unknown) => void
    const held = new Promise<unknown>((resolve) => { answer = resolve })
    runtime.answer = () => held
    const plugin = (await import('../../packages/core/src/runtime/server/plugins/decoupledSettings')).default as unknown as (nitro: unknown) => Promise<void>
    const { storedDrupalSettings } = await import('../../packages/core/src/runtime/server/storage')
    const started = plugin({ hooks: { hook: () => {} } })
    const pages: Array<string | undefined> = []
    /** What a page finds, as the app's plugin reads it for the render. */
    const page = async () => {
      const stored = await storedDrupalSettings({ path: '/', context: {} } as never)('default')
      pages.push((stored?.public?.site as { name?: string } | undefined)?.name)
    }
    return { answer, page, pages, started }
  }

  it('waits for the read, and has Drupal\'s values', async () => {
    const { answer, page, pages, started } = await begin()
    const rendered = Promise.all([page(), page()])
    await vi.advanceTimersByTimeAsync(20_000)
    expect(pages).toEqual([])
    answer(read)
    await Promise.all([rendered, started])
    expect(pages).toEqual(['Partner Portal', 'Partner Portal'])
    // The limit went with the read.
    expect(vi.getTimerCount()).toBe(0)
    await vi.advanceTimersByTimeAsync(60_000)
    expect(console.warn).not.toHaveBeenCalled()
  })

  it('waits in a server route that reads the settings with no request', async () => {
    const { answer, started } = await begin()
    vi.doMock('#druxt/defaults', () => ({ default: {} }))
    const { druxtSettingsFrom } = await import('../../packages/core/src/runtime/server/settings')
    const settings = druxtSettingsFrom({ public: { druxt: {} } })
    answer(read)
    await started
    expect(await settings).toMatchObject({ site: { name: 'Partner Portal' } })
  })

  it.each(['answers later', 'fails later'])('renders without them once 30 seconds have passed, and warns once, when Drupal %s', async (later) => {
    const { answer, page, pages, started } = await begin()
    const rendered = Promise.all([page(), page()])
    await vi.advanceTimersByTimeAsync(29_000)
    expect(pages).toEqual([])
    await vi.advanceTimersByTimeAsync(1_000)
    await rendered
    // The next page does not wait for a limit of its own.
    await page()
    expect(pages).toEqual([undefined, undefined, undefined])
    answer(later === 'fails later' ? new Error('fetch failed') : read)
    await started
    await page()
    expect(pages[3]).toBe(later === 'fails later' ? undefined : 'Partner Portal')
    expect(console.warn).toHaveBeenCalledTimes(1)
    expect(console.warn).toHaveBeenCalledWith(fallback)
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('30 seconds'))
  })

  it.each([
    ['refuses the reader', refused],
    ['does not answer', () => new Error('fetch failed')],
  ])('goes on at once, and warns once, when Drupal %s', async (_, failure) => {
    const { answer, page, pages, started } = await begin()
    const rendered = page()
    answer(failure())
    await Promise.all([rendered, started])
    await page()
    expect(pages).toEqual([undefined, undefined])
    expect(console.warn).toHaveBeenCalledTimes(1)
    expect(console.warn).toHaveBeenCalledWith(fallback)
  })

  // A request left open holds the build's process after its pages are written.
  it('ends the client\'s requests once 30 seconds have passed, and not before', async () => {
    const { answer, page, started } = await begin()
    const rendered = page()
    await vi.advanceTimersByTimeAsync(29_999)
    expect(runtime.signals.map((signal) => signal?.aborted)).toEqual([false])
    await vi.advanceTimersByTimeAsync(1)
    expect(runtime.signals.map((signal) => signal?.aborted)).toEqual([true])
    answer(new Error('This operation was aborted'))
    await Promise.all([rendered, started])
    expect(vi.getTimerCount()).toBe(0)
    expect(console.warn).toHaveBeenCalledTimes(1)
  })

  it('reads through the server\'s shared client, with no limit, on a running server', async () => {
    runtime.prerender = false
    const { answer, started } = await begin()
    answer(read)
    await started
    expect(runtime.signals).toEqual([undefined])
  })

  it('does not wait on a running server', async () => {
    runtime.prerender = false
    const { answer, page, pages, started } = await begin()
    await page()
    expect(pages).toEqual([undefined])
    answer(read)
    await started
    await page()
    expect(pages).toEqual([undefined, 'Partner Portal'])
    expect(console.warn).not.toHaveBeenCalled()
  })
})
