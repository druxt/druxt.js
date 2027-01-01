import { runWithNuxtContext } from 'nuxt/kit'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resolveFileUrl } from '../../packages/core/src/files'
import { readBuildDecoupledSettings, staticSettingsAssets } from '../../packages/core/src/module'
import { recordSettingsTimeouts } from '../../packages/core/src/utils/settings-timeouts'
import { readDecoupledSettings } from '../../packages/core/src/runtime/server/utils/decoupledSettings'
import { druxtSettingsFromDecoupled, settingsAssetName, themeSettingsObject } from '../../packages/core/src/runtime/utils/decoupled-settings'
import type { DruxtDecoupledSettingsDocument } from '../../packages/core/src/runtime/utils/decoupled-settings'
import { INHERITED_KEYS } from '../inherited'

const BASE = 'https://drupal.test'

/** A document as decoupled_settings answers it for a Consumer, with the theme structure exposed. */
const document = (overrides: Partial<DruxtDecoupledSettingsDocument> = {}): DruxtDecoupledSettingsDocument => ({
  consumer: 'partner_frontend',
  settings: {
    'system.site': { name: 'Partner Portal', slogan: 'Same code, different consumer', page: { front: '/node', 403: '', 404: '' } },
    'olivero.settings': { logo: { url: '/sites/default/files/logo.svg', use_default: false }, favicon: { url: 'https://cdn.test/favicon.ico', use_default: true } },
  },
  theme: {
    default: 'olivero',
    admin: 'claro',
    settings_object: 'olivero.settings',
    regions: { header: 'Header', content: 'Content', footer: 'Footer' },
    regions_hidden: ['page_top', 'page_bottom'],
  },
  ...overrides,
})

describe('druxtSettingsFromDecoupled()', () => {
  it('fills the site keys from system.site, the theme settings and the theme structure, and proxies the two files', () => {
    const tiers = druxtSettingsFromDecoupled(document(), { baseUrl: BASE })
    expect(tiers.public.site).toEqual({
      name: 'Partner Portal',
      slogan: 'Same code, different consumer',
      frontPage: '/node',
      // Each path keeps the file's extension, so a static host serves a copy of it with the right type.
      logo: '/api/_druxt/settings/assets/logo.svg',
      favicon: '/api/_druxt/settings/assets/favicon.ico',
      theme: 'olivero',
      regions: ['header', 'content', 'footer'],
      regionsHidden: ['page_top', 'page_bottom'],
    })
    // A relative file URL is made absolute on Drupal, and an absolute one is kept.
    expect(tiers.assets).toEqual({ logo: 'https://drupal.test/sites/default/files/logo.svg', favicon: 'https://cdn.test/favicon.ico' })
  })

  // A build that signs in can read settings a visitor may not. Only what the site names reaches the browser.
  it('keeps the document in the server tier, and publishes only the config objects the site names', () => {
    const tiers = druxtSettingsFromDecoupled(document(), { baseUrl: BASE })
    expect(Object.keys(tiers.public)).toEqual(['site'])
    expect(tiers.server.decoupled).toMatchObject({ consumer: 'partner_frontend', theme: { default: 'olivero' } })
    expect(tiers.server.decoupled.settings['system.site']).toMatchObject({ name: 'Partner Portal' })

    const named = druxtSettingsFromDecoupled(document(), { baseUrl: BASE, publish: ['system.site', 'not.exposed'] })
    expect(named.public.decoupled).toEqual({ settings: { 'system.site': document().settings['system.site'] } })
  })

  // A config object's name is Drupal's, or the site's own. Every object inherits a member for some names.
  it.each(INHERITED_KEYS)('has no config object named %s unless Drupal exposes one', (name) => {
    const structure = { ...document().theme!, settings_object: name }
    expect(themeSettingsObject(document({ theme: structure }))).toBeUndefined()
    const tiers = druxtSettingsFromDecoupled(document({ theme: structure }), { baseUrl: BASE, publish: [name] })
    expect(tiers.assets).toEqual({})
    expect(Object.keys(tiers.public)).toEqual(['site'])

    // `Object.fromEntries()` makes each key the object's own, `__proto__` too, as `JSON.parse()` does.
    const exposed = document({ theme: structure, settings: Object.fromEntries([[name, { logo: { url: '/own.svg' } }]]) })
    expect(themeSettingsObject(exposed)).toBe(name)
    expect(druxtSettingsFromDecoupled(exposed, { baseUrl: BASE, publish: [name] })).toMatchObject({ assets: { logo: 'https://drupal.test/own.svg' }, public: { decoupled: { settings: Object.fromEntries([[name, { logo: { url: '/own.svg' } }]]) } } })
  })

  it('joins a file to a base URL that ends in slashes, in linear time', () => {
    expect(druxtSettingsFromDecoupled(document(), { baseUrl: `${BASE}///`, proxyAssets: false }).public.site.logo).toBe('https://drupal.test/sites/default/files/logo.svg')
    // A run of slashes before another character took seconds to trim with /\/+$/.
    const base = `${BASE}${'/'.repeat(100_000)}x`
    const started = performance.now()
    expect(druxtSettingsFromDecoupled(document(), { baseUrl: base, proxyAssets: false }).public.site.logo).toBe(`${base}/sites/default/files/logo.svg`)
    expect(performance.now() - started).toBeLessThan(250)
  })

  // Drupal served under a path writes that path into the URL of a file it gives from its host's root.
  it('adds the path of a Drupal served under one to a file\'s URL once, as resolveFileUrl() does', () => {
    const under = 'https://cms.example/drupal'
    const settings = document({ settings: { 'system.site': { name: 'Site' }, 'olivero.settings': { logo: { url: '/drupal/themes/custom/site/logo.svg' }, favicon: { url: '/drupal/sites/default/files/favicon.ico' } } } })
    expect(druxtSettingsFromDecoupled(settings, { baseUrl: under }).assets).toEqual({ logo: 'https://cms.example/drupal/themes/custom/site/logo.svg', favicon: 'https://cms.example/drupal/sites/default/files/favicon.ico' })
    expect(druxtSettingsFromDecoupled(settings, { baseUrl: `${under}/`, proxyAssets: false }).public.site.logo).toBe('https://cms.example/drupal/themes/custom/site/logo.svg')
    expect(resolveFileUrl('/drupal/sites/default/files/favicon.ico', { baseUrl: under }).url).toBe('https://cms.example/drupal/sites/default/files/favicon.ico')
  })

  // A CDN module writes a file's URL with a host and no scheme.
  it('keeps a file whose URL has a host and no scheme on that host, for the page and the asset route', () => {
    const settings = document({ settings: { 'olivero.settings': { logo: { url: '//cdn.example/logo.svg' } } } })
    expect(druxtSettingsFromDecoupled(settings, { baseUrl: BASE, proxyAssets: false }).public.site.logo).toBe('https://cdn.example/logo.svg')
    expect(druxtSettingsFromDecoupled(settings, { baseUrl: BASE }).assets.logo).toBe('https://cdn.example/logo.svg')
  })

  it('points the files at Drupal with the proxy off, and serves nothing', () => {
    const tiers = druxtSettingsFromDecoupled(document(), { baseUrl: `${BASE}/`, proxyAssets: false })
    expect(tiers.public.site.logo).toBe('https://drupal.test/sites/default/files/logo.svg')
    expect(tiers.public.site.favicon).toBe('https://cdn.test/favicon.ico')
    expect(tiers.assets).toEqual({})
  })

  it('takes the theme from the settings object name when Drupal exposes no theme structure, and lists no regions', () => {
    const tiers = druxtSettingsFromDecoupled(document({ theme: null }), { baseUrl: BASE })
    expect(tiers.public.site.theme).toBe('olivero')
    expect(tiers.public.site.regions).toBeUndefined()
    expect(tiers.public.site.regionsHidden).toBeUndefined()
    expect(tiers.server.decoupled.theme).toBeNull()
  })

  it('leaves out what Drupal does not publish: an empty name, no theme settings, no consumer', () => {
    const tiers = druxtSettingsFromDecoupled({ consumer: null, settings: { 'system.site': { name: '', slogan: null } } }, { baseUrl: BASE })
    expect(tiers.public.site).toEqual({})
    expect(tiers.assets).toEqual({})
    expect(tiers.server.decoupled.consumer).toBeNull()
  })

  it('prefers the settings object the structure names over the first settings group', () => {
    const doc = document({ settings: { 'system.site': { name: 'A' }, 'claro.settings': { logo: { url: '/claro.svg' } }, 'olivero.settings': { logo: { url: '/olivero.svg' } } } })
    expect(themeSettingsObject(doc)).toBe('olivero.settings')
    expect(druxtSettingsFromDecoupled(doc, { baseUrl: BASE }).assets.logo).toBe('https://drupal.test/olivero.svg')
    expect(themeSettingsObject({ settings: { 'system.site': {}, 'claro.settings': {} } })).toBe('claro.settings')
  })

  it('takes no other theme\'s settings when the object the structure names is not exposed', () => {
    const doc = document({ settings: { 'system.site': { name: 'A' }, 'claro.settings': { logo: { url: '/claro.svg' }, favicon: { url: '/claro.ico' } } } })
    expect(doc.theme?.settings_object).toBe('olivero.settings')
    expect(themeSettingsObject(doc)).toBeUndefined()
    const tiers = druxtSettingsFromDecoupled(doc, { baseUrl: BASE })
    expect(tiers.assets).toEqual({})
    expect(tiers.public.site.logo).toBeUndefined()
  })

  // The branding block passes the logo through the file URL helper. A proxied logo is the site's own path, and with
  // Drupal's origin on it the browser asked Drupal for a file it does not have.
  it('gives a proxied logo a path the file URL helper leaves on the site', () => {
    const { logo } = druxtSettingsFromDecoupled(document(), { baseUrl: BASE }).public.site
    expect(resolveFileUrl(logo!, { baseUrl: BASE })).toEqual({ url: '/api/_druxt/settings/assets/logo.svg', rewritten: false })
    // Under an app base URL, the site's own path is under it too.
    expect(resolveFileUrl(logo!, { baseUrl: BASE, appBaseURL: '/docs/' })).toEqual({ url: '/docs/api/_druxt/settings/assets/logo.svg', rewritten: true })
    expect(resolveFileUrl('/sites/default/files/logo.svg', { baseUrl: BASE }).url).toBe('https://drupal.test/sites/default/files/logo.svg')
  })
})

describe('settingsAssetName()', () => {
  it('reads the asset from a path with or without its extension, and knows no other file', () => {
    expect(settingsAssetName('logo')).toBe('logo')
    expect(settingsAssetName('logo.svg')).toBe('logo')
    expect(settingsAssetName('favicon.ICO')).toBe('favicon')
    expect(settingsAssetName('settings.php')).toBeUndefined()
    expect(settingsAssetName('../logo')).toBeUndefined()
  })

  it('leaves the extension off a file that has none', () => {
    const doc = document({ settings: { 'system.site': {}, 'olivero.settings': { logo: { url: '/files/logo?itok=abc.def' } } }, theme: null })
    expect(druxtSettingsFromDecoupled(doc, { baseUrl: BASE }).public.site.logo).toBe('/api/_druxt/settings/assets/logo')
  })
})

/** A client whose get() answers as given, or fails as given, and records what it was asked. */
const client = (answer: unknown, failure?: unknown) => {
  const calls: Array<[string, unknown]> = []
  return { calls, get: async (url: string, options?: unknown) => {
    calls.push([url, options])
    if (failure) throw failure
    return { data: answer as { data?: { attributes?: unknown } } }
  } }
}

describe('readDecoupledSettings()', () => {
  it('reads the resource under the endpoint for the Consumer, past the cache', async () => {
    const drupal = client({ data: { attributes: { consumer: 'frontend', settings: { 'system.site': { name: 'Site' } }, theme: null } } })
    const answer = await readDecoupledSettings(drupal, { consumerId: 'frontend' })
    expect(drupal.calls).toEqual([['/jsonapi/decoupled/settings', { headers: { 'X-Consumer-ID': 'frontend' }, bypassCache: true }]])
    expect(answer).toEqual({ status: 'read', document: { consumer: 'frontend', settings: { 'system.site': { name: 'Site' } }, theme: null } })
  })

  it('names no Consumer when the site has none, and follows druxt.endpoint', async () => {
    const drupal = client({ data: { attributes: { settings: {} } } })
    expect(await readDecoupledSettings(drupal, { endpoint: '/api/' })).toEqual({ status: 'read', document: { consumer: null, settings: {}, theme: null } })
    expect(drupal.calls[0]).toEqual(['/api/decoupled/settings', { headers: {}, bypassCache: true }])
  })

  // The Drupal module is optional, so its absence is an answer and never an error.
  it.each([
    [404, 'missing'],
    [410, 'missing'],
    [401, 'refused'],
    [403, 'refused'],
    [500, 'unreachable'],
  ])('answers a %i from Drupal as %s', async (status, expected) => {
    const answer = await readDecoupledSettings(client(undefined, { message: 'Request failed', response: { status } }))
    expect(answer.status).toBe(expected)
  })

  // A client's error holds the status in one of three places.
  it('reads the status from the error itself as well as from its response', async () => {
    expect((await readDecoupledSettings(client(undefined, Object.assign(new Error('refused'), { status: 403 })))).status).toBe('refused')
    expect((await readDecoupledSettings(client(undefined, Object.assign(new Error('gone'), { statusCode: 404 })))).status).toBe('missing')
  })

  it('answers a network failure as unreachable, with its message, and a document with no settings as missing', async () => {
    expect(await readDecoupledSettings(client(undefined, new Error('fetch failed')))).toEqual({ status: 'unreachable', message: 'fetch failed' })
    expect(await readDecoupledSettings(client({ data: { attributes: {} } }))).toEqual({ status: 'missing' })
  })
})

// A static build has no server for the asset route. The build copies the two files to the paths the pages link.
describe('staticSettingsAssets()', () => {
  it('lists each file with its URL on Drupal and the path the site serves it at', async () => {
    const drupal = client({ data: { attributes: document() } })
    const files = await staticSettingsAssets(drupal as never, { baseUrl: BASE, endpoint: '/jsonapi', decoupledSettings: { consumerId: 'frontend' } } as never)
    expect(files).toEqual([
      { request: 'https://drupal.test/sites/default/files/logo.svg', file: '/api/_druxt/settings/assets/logo.svg' },
      { request: 'https://cdn.test/favicon.ico', file: '/api/_druxt/settings/assets/favicon.ico' },
    ])
    expect(drupal.calls[0]?.[1]).toMatchObject({ headers: { 'X-Consumer-ID': 'frontend' } })
  })

  it('lists none when Drupal publishes no decoupled settings', async () => {
    expect(await staticSettingsAssets(client(undefined, { response: { status: 404 } }) as never, { baseUrl: BASE } as never)).toEqual([])
  })
})

// The site module's check and the static copy both need the settings at build. Drupal is asked once.
describe('readBuildDecoupledSettings()', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('reads once for a build, however many ask', async () => {
    const drupal = client({ data: { attributes: document() } })
    const options = { baseUrl: 'https://once.test', endpoint: '/jsonapi' } as never
    const [first, second] = await Promise.all([readBuildDecoupledSettings(options, drupal as never), readBuildDecoupledSettings(options, drupal as never)])
    expect(first).toBe(second)
    expect(first.status).toBe('read')
    await staticSettingsAssets(drupal as never, options)
    expect(drupal.calls).toHaveLength(1)
  })

  it('answers a client that fails as it would a Drupal that does not answer, and asks again after it', async () => {
    const options = { baseUrl: 'https://down.test' } as never
    const answer = await readBuildDecoupledSettings(options, client(undefined, new Error('fetch failed')) as never)
    expect(answer).toEqual({ status: 'unreachable', message: 'fetch failed' })
    const drupal = client({ data: { attributes: document() } })
    expect((await readBuildDecoupledSettings(options, drupal as never)).status).toBe('read')
  })

  it('reads again for another build in the same process', async () => {
    const drupal = client({ data: { attributes: document() } })
    const options = { baseUrl: 'https://builds.test' } as never
    const build = {} as never
    const read = (nuxt: never) => runWithNuxtContext(nuxt, () => readBuildDecoupledSettings(options, drupal as never))
    await read(build)
    await read(build)
    expect(drupal.calls).toHaveLength(1)
    await read({} as never)
    expect(drupal.calls).toHaveLength(2)
  })

  // A build waits on this read while its modules are set up, and again for the static copy.
  describe('with a Drupal that is slow to answer', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => {
      vi.useRealTimers()
      vi.unstubAllGlobals()
    })

    /** The answer, once the read has ended. */
    const ended = (read: Promise<unknown>) => {
      const answers: unknown[] = []
      void read.then((answer) => { answers.push(answer) })
      return answers
    }
    const gaveUp = { status: 'unreachable', message: 'Drupal did not answer in 30 seconds.' }

    it('gives up after 30 seconds, for every caller that shares the read, and asks again after it', async () => {
      const options = { baseUrl: 'https://held.test', endpoint: '/jsonapi' } as never
      const get = vi.fn((): Promise<unknown> => new Promise(() => {}))
      const held = { get } as never
      const answers = ended(readBuildDecoupledSettings(options, held))
      const assets = ended(staticSettingsAssets(held, options))
      await vi.advanceTimersByTimeAsync(29_999)
      expect([...answers, ...assets]).toEqual([])
      await vi.advanceTimersByTimeAsync(1)
      expect(answers).toEqual([gaveUp])
      expect(assets).toEqual([[]])
      expect(get).toHaveBeenCalledTimes(1)
      // Drupal has recovered by the static copy, which then has the two files the pages link.
      expect(await staticSettingsAssets(client({ data: { attributes: document() } }) as never, options)).toHaveLength(2)
    })

    it('has an answer that comes within the limit, and leaves no timer behind', async () => {
      const get = () => new Promise((resolve) => { setTimeout(() => resolve({ data: { data: { attributes: document() } } }), 29_000) })
      const answers = ended(readBuildDecoupledSettings({ baseUrl: 'https://slow.test' } as never, { get } as never))
      await vi.advanceTimersByTimeAsync(29_000)
      expect(answers).toMatchObject([{ status: 'read' }])
      expect(vi.getTimerCount()).toBe(0)
    })

    it('counts the sign-in of the client it makes', async () => {
      const fetch = vi.fn((_input: string) => new Promise<Response>(() => {}))
      vi.stubGlobal('fetch', fetch)
      const answers = ended(readBuildDecoupledSettings({ baseUrl: 'https://token.test', endpoint: '/jsonapi', build: { auth: { clientId: 'build', clientSecret: 'secret' } } } as never))
      await vi.advanceTimersByTimeAsync(30_000)
      expect(fetch.mock.calls.map(([input]) => input)).toEqual(['https://token.test/oauth/token'])
      expect(answers).toEqual([gaveUp])
    })

    // A request left open holds the process after the build has ended, until Drupal closes it.
    it.each([
      ['the sign-in', '/oauth/token'],
      ['the settings', '/jsonapi/decoupled/settings'],
    ])('ends its request when it gives up on %s, and leaves no timer behind', async (name, held) => {
      const signals = new Map<string, AbortSignal | null | undefined>()
      vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
        const { pathname } = new URL(input)
        signals.set(pathname, init?.signal)
        if (pathname !== held) return new Response(JSON.stringify({ access_token: 'token', token_type: 'Bearer', expires_in: 300 }), { headers: { 'content-type': 'application/json' } })
        return new Promise<Response>((_resolve, reject) => { init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)) })
      }))
      const options = { baseUrl: `https://ends-${held.length}.test`, endpoint: '/jsonapi', build: { auth: { clientId: 'build', clientSecret: 'secret' } } } as never
      // The static build's copy of the logo and favicon reads the same way.
      const assets = ended(staticSettingsAssets(undefined, options))
      await vi.advanceTimersByTimeAsync(30_000)
      expect(assets, name).toEqual([[]])
      expect(signals.get(held)?.aborted).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
    })

    // Core, and then a module such as @druxt/site, ask while the modules are set up. One wait is enough for both.
    describe('while the modules are set up', () => {
      /** A build whose modules are being set up, until `done()`. */
      const setup = () => {
        const hooks: Array<() => void> = []
        const nuxt = { hook: (_name: string, hook: () => void) => { hooks.push(hook) } }
        recordSettingsTimeouts(nuxt as never)
        return {
          done: () => { for (const hook of hooks) hook() },
          run: <T>(read: () => T): T => runWithNuxtContext(nuxt as never, read),
        }
      }
      const held = () => ({ get: vi.fn((): Promise<unknown> => new Promise(() => {})) })

      it('waits once for a Drupal that does not answer, and asks nothing more of it', async () => {
        const options = { baseUrl: 'https://setup-held.test', endpoint: '/jsonapi' }
        const build = setup()
        const drupal = held()
        const first = ended(build.run(() => readBuildDecoupledSettings(options as never, drupal as never)))
        await vi.advanceTimersByTimeAsync(30_000)
        expect(first).toEqual([gaveUp])
        const second = ended(build.run(() => readBuildDecoupledSettings(options as never, drupal as never)))
        // Another Consumer's settings come from the same Drupal.
        const other = ended(build.run(() => readBuildDecoupledSettings({ ...options, decoupledSettings: { consumerId: 'other' } } as never, drupal as never)))
        await vi.advanceTimersByTimeAsync(0)
        expect([second, other]).toEqual([[gaveUp], [gaveUp]])
        expect(drupal.get).toHaveBeenCalledTimes(1)
        expect(vi.getTimerCount()).toBe(0)
      })

      it('asks again for the static copy, once the modules are set up', async () => {
        const options = { baseUrl: 'https://setup-recovered.test', endpoint: '/jsonapi' } as never
        const build = setup()
        void build.run(() => readBuildDecoupledSettings(options, held() as never))
        await vi.advanceTimersByTimeAsync(30_000)
        build.done()
        const recovered = client({ data: { attributes: document() } })
        expect(await build.run(() => staticSettingsAssets(recovered as never, options))).toHaveLength(2)
        expect(recovered.calls).toHaveLength(1)
      })

      it('gives each read after the setup a limit of its own', async () => {
        const options = { baseUrl: 'https://setup-late.test', endpoint: '/jsonapi' } as never
        const build = setup()
        build.done()
        const drupal = held()
        for (const calls of [1, 2]) {
          const answers = ended(build.run(() => readBuildDecoupledSettings(options, drupal as never)))
          await vi.advanceTimersByTimeAsync(29_999)
          expect(answers).toEqual([])
          await vi.advanceTimersByTimeAsync(1)
          expect(answers).toEqual([gaveUp])
          expect(drupal.get).toHaveBeenCalledTimes(calls)
        }
      })

      it.each([
        ['succeeded', () => client({ data: { attributes: document() } }), 'read'],
        ['was refused', () => client(undefined, { response: { status: 403 } }), 'refused'],
        ['failed at once', () => client(undefined, new Error('fetch failed')), 'unreachable'],
      ])('asks Drupal for another Consumer after a read that %s', async (_name, drupal, status) => {
        const options = { baseUrl: 'https://setup-answered.test', endpoint: '/jsonapi' }
        const build = setup()
        expect((await build.run(() => readBuildDecoupledSettings(options as never, drupal() as never))).status).toBe(status)
        const next = client({ data: { attributes: document() } })
        const answer = await build.run(() => readBuildDecoupledSettings({ ...options, decoupledSettings: { consumerId: 'other' } } as never, next as never))
        expect(answer.status).toBe('read')
        expect(next.calls).toHaveLength(1)
      })

      it('does not share the wait with another backend, or another build', async () => {
        const options = { baseUrl: 'https://setup-apart.test', endpoint: '/jsonapi' }
        const build = setup()
        void build.run(() => readBuildDecoupledSettings(options as never, held() as never))
        await vi.advanceTimersByTimeAsync(30_000)
        const drupal = client({ data: { attributes: document() } })
        expect((await build.run(() => readBuildDecoupledSettings({ ...options, baseUrl: 'https://setup-other.test' } as never, drupal as never))).status).toBe('read')
        expect((await setup().run(() => readBuildDecoupledSettings(options as never, drupal as never))).status).toBe('read')
      })
    })
  })

  // As the README says: the Consumer of the build's credentials, or else the one visitors sign in to.
  it('reads the settings of the connection\'s Consumer, unless druxt.decoupledSettings names one', async () => {
    const consumerOf = async (options: Record<string, unknown>) => {
      const drupal = client({ data: { attributes: document() } })
      await readBuildDecoupledSettings({ baseUrl: 'https://consumer.test', ...options } as never, drupal as never)
      // The key holds the Consumer, so no case is answered from another's read.
      expect(drupal.calls, JSON.stringify(options)).toHaveLength(1)
      return (drupal.calls[0]?.[1] as { headers?: Record<string, string> })?.headers?.['X-Consumer-ID']
    }
    const build = { auth: { clientId: 'build' } }
    const auth = { clientId: 'visitors' }
    expect(await consumerOf({})).toBeUndefined()
    expect(await consumerOf({ auth })).toBe('visitors')
    expect(await consumerOf({ auth, build })).toBe('build')
    expect(await consumerOf({ auth, build, decoupledSettings: { consumerId: 'frontend' } })).toBe('frontend')
    // The build reads its credentials from the environment too.
    vi.stubEnv('DRUXT_BUILD_CLIENT_ID', 'environment')
    expect(await consumerOf({ auth })).toBe('environment')
  })
})
