import { createStorage } from 'unstorage'
import type { Storage } from 'unstorage'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// What Drupal answers the read with: a document, or an error to throw.
const runtime = vi.hoisted(() => ({ storage: undefined as unknown, answer: undefined as unknown, config: {} as { druxt?: object, public?: object }, headers: [] as unknown[], urls: [] as string[] }))
vi.mock('nitropack/runtime', () => ({ defineNitroPlugin: (plugin: unknown) => plugin, useStorage: () => runtime.storage }))
vi.mock('#imports', () => ({ useRuntimeConfig: () => ({ druxt: runtime.config.druxt, public: { druxt: { baseUrl: 'https://drupal.test', endpoint: '/jsonapi', ...runtime.config.public } } }) }))
vi.mock('../../packages/core/src/runtime/server/client', () => ({
  useDruxtServerClient: async () => ({
    get: async (url: string, options: { headers?: unknown }) => {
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
