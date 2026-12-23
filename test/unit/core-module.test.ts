import DruxtNuxtModule from '../../src'
import { DruxtClient } from '../../src/client'

const options = {
  baseUrl: 'https://api.umami.demo.druxtjs.org',
  endpoint: '/jsonapi',
}

let mock

describe('DruxtJS Nuxt module', () => {
  beforeEach(() => {
    mock = {
      addModule: jest.fn(),
      addPlugin: jest.fn(),
      addServerMiddleware: jest.fn(),
      addTemplate: jest.fn(),
      nuxt: {
        hook: jest.fn((hook, fn) => {
          const arg = {
            'components:dirs': [],
            'storybook:config': { stories: [] },
          }
          return fn(arg[hook])
        }),
      },
      options: {
        buildDir: 'build',
        druxt: options,
        cli: {
          badgeMessages: [],
        },
      },
      DruxtNuxtModule,
    }
  })

  test('Module options', async () => {
    // Call Druxt module with module options.
    await DruxtNuxtModule.call(mock, options)

    // Expect addPlugin to have been called with options.
    expect(mock.addPlugin).toHaveBeenCalledWith(
      expect.objectContaining({ options: expect.objectContaining(options) }),
    )
  })

  test('Process cache defaults', async () => {
    // The client plugin is the addPlugin call that carries the module options.
    const pluginOptions = () =>
      mock.addPlugin.mock.calls
        .map(([plugin]) => plugin.options)
        .filter((o) => o && o.baseUrl)
        .pop()

    // On in production, for as long as Drupal's Cache-Control allows.
    mock.options.dev = false
    await DruxtNuxtModule.call(mock, options)
    expect(pluginOptions().cache).toStrictEqual({})

    // Off in development, where a content edit must show at once.
    mock.options.dev = true
    await DruxtNuxtModule.call(mock, options)
    expect(pluginOptions().cache).toBe(false)
    mock.options.dev = false

    // A site can cap the lifetime and name its session cookie.
    await DruxtNuxtModule.call(mock, {
      ...options,
      cache: { ttl: 60, sessionCookie: 'sid' },
    })
    expect(pluginOptions().cache).toStrictEqual({
      ttl: 60,
      sessionCookie: 'sid',
    })
    await DruxtNuxtModule.call(mock, { ...options, cache: false })
    expect(pluginOptions().cache).toBe(false)
  })

  test('Cache clear endpoint', async () => {
    const pluginOptions = () =>
      mock.addPlugin.mock.calls
        .map(([plugin]) => plugin.options)
        .filter((o) => o && o.baseUrl)
    const endpoint = () =>
      mock.addServerMiddleware.mock.calls
        .map(([m]) => m)
        .find((m) => m.path === '/_druxt/cache/clear')

    // Off without a secret.
    await DruxtNuxtModule.call(mock, options)
    expect(endpoint()).toBe(undefined)

    // On with one, and the secret never reaches a plugin, which would send it to the browser.
    mock.addPlugin.mockClear()
    await DruxtNuxtModule.call(mock, {
      ...options,
      cache: { secret: 'correct-horse-battery', ttl: 60 },
    })
    expect(typeof endpoint().handler).toBe('function')
    expect(pluginOptions().length).toBeGreaterThan(0)
    for (const pluginOption of pluginOptions()) {
      expect(JSON.stringify(pluginOption)).not.toContain(
        'correct-horse-battery',
      )
      expect(pluginOption.cache).toStrictEqual({ ttl: 60 })
    }
  })

  test('Root options', async () => {
    // Set root options.
    mock.options.druxt = options

    // Call Druxt module.
    await DruxtNuxtModule.call(mock)

    // Expect addPlugin to have been called with options.
    expect(mock.addPlugin).toHaveBeenCalledWith(
      expect.objectContaining({ options: expect.objectContaining(options) }),
    )
  })

  test('Default options', async () => {
    // Expect:
    // - Components enabled.
    // - Vuex store enabled.
    await DruxtNuxtModule.call(mock)
    expect(mock.options.components).toBe(true)
    expect(mock.options.store).toBe(true)

    // Expect:
    // - Components disabled.
    mock.options.components = false
    await DruxtNuxtModule.call(mock)
    expect(mock.options.components).toBe(false)
  })

  test('Axios transpile', async () => {
    // Expect:
    // - axios added to build.transpile, once only.
    await DruxtNuxtModule.call(mock)
    expect(mock.options.build.transpile).toContain('axios')

    await DruxtNuxtModule.call(mock)
    expect(
      mock.options.build.transpile.filter((o) => o === 'axios'),
    ).toHaveLength(1)
  })

  test('Plugin order', async () => {
    // Expect:
    // - extendPlugins to be a function.
    await DruxtNuxtModule.call(mock)
    expect(typeof mock.options.extendPlugins).toBe('function')

    // Expect:
    // - The plugins should have the $druxt plugin first.
    const plugins = [
      { src: `${mock.options.buildDir}/foobar.js` },
      { src: `${mock.options.buildDir}/druxt.js` },
      { src: `${mock.options.buildDir}/axios.js` },
    ]
    let sorted = mock.options.extendPlugins(plugins)
    expect(sorted[0].src).toBe(`${mock.options.buildDir}/axios.js`)
    expect(sorted[1].src).toBe(`${mock.options.buildDir}/druxt.js`)
  })

  test('@nuxtjs/axios module', async () => {
    mock.options.extendPlugins = jest.fn((o) => o)

    await DruxtNuxtModule.call(mock)

    // Expect addModule to have been called to install @nuxtjs/axios.
    expect(mock.addModule).toHaveBeenCalledWith('@nuxtjs/axios')
  })

  test('API Proxy', async () => {
    // Enable API Proxy.
    mock.options.druxt = {
      ...options,
      proxy: {
        api: true,
      },
    }
    await DruxtNuxtModule.call(mock)

    // Ensure Nuxt proxy is enabled.
    expect(mock.addModule).toHaveBeenCalledWith('@nuxtjs/proxy')
    // Ensure proxies are set.
    expect(mock.options.proxy).toStrictEqual({
      [`/en${options.endpoint}`]: options.baseUrl,
      [`/es${options.endpoint}`]: options.baseUrl,
      [options.endpoint]: options.baseUrl,
      '/router/translate-path': options.baseUrl,
      '/en/router/translate-path': options.baseUrl,
      '/es/router/translate-path': options.baseUrl,
    })
  })

  describe('languages under configured prefixes', () => {
    const { stubLanguages } = require('../../../../test/languages')
    const site = { baseUrl: 'https://languages.test', endpoint: '/jsonapi' }
    let stub
    afterEach(() => stub.restore())
    // Clients on one Axios instance share the index. Clearing it starts each test without the last one's site.
    beforeEach(() => new DruxtClient(site.baseUrl).clearCache())

    test("the proxies and the client follow each language's prefix", async () => {
      stub = stubLanguages({
        baseUrl: site.baseUrl,
        prefixes: { en: '', es: 'spanish' },
        decoupled: true,
      })
      mock.options.druxt = { ...site, proxy: { api: true } }
      await DruxtNuxtModule.call(mock)

      expect(mock.options.proxy).toStrictEqual({
        '/jsonapi': site.baseUrl,
        '/spanish/jsonapi': site.baseUrl,
        '/router/translate-path': site.baseUrl,
        '/spanish/router/translate-path': site.baseUrl,
      })
      const plugin = mock.addPlugin.mock.calls.find(
        ([o]) => o.fileName === 'druxt.js',
      )[0]
      expect(plugin.options.prefixes).toStrictEqual({ en: '', es: 'spanish' })
    })

    test('a prefix a URL percent-encodes is proxied as the request writes it', async () => {
      stub = stubLanguages({
        baseUrl: site.baseUrl,
        prefixes: { en: '', fr: 'français' },
        decoupled: true,
      })
      mock.options.druxt = { ...site, proxy: { api: true } }
      await DruxtNuxtModule.call(mock)

      expect(mock.options.proxy).toStrictEqual({
        '/jsonapi': site.baseUrl,
        '/français/jsonapi': site.baseUrl,
        '/fran%C3%A7ais/jsonapi': site.baseUrl,
        '/router/translate-path': site.baseUrl,
        '/français/router/translate-path': site.baseUrl,
        '/fran%C3%A7ais/router/translate-path': site.baseUrl,
      })
    })

    test('a prefix written partly percent-encoded is proxied as written and as a request writes it', async () => {
      stub = stubLanguages({
        baseUrl: site.baseUrl,
        prefixes: { en: '', fr: 'français-%C3%A9', de: '50%' },
        decoupled: true,
      })
      mock.options.druxt = { ...site, proxy: { api: true } }
      await DruxtNuxtModule.call(mock)

      // The part already encoded isn't encoded again. A `%` that encodes nothing is text, and is encoded.
      expect(mock.options.proxy).toStrictEqual({
        '/jsonapi': site.baseUrl,
        '/français-%C3%A9/jsonapi': site.baseUrl,
        '/fran%C3%A7ais-%C3%A9/jsonapi': site.baseUrl,
        '/50%/jsonapi': site.baseUrl,
        '/50%25/jsonapi': site.baseUrl,
        '/router/translate-path': site.baseUrl,
        '/français-%C3%A9/router/translate-path': site.baseUrl,
        '/fran%C3%A7ais-%C3%A9/router/translate-path': site.baseUrl,
        '/50%/router/translate-path': site.baseUrl,
        '/50%25/router/translate-path': site.baseUrl,
      })
    })

    test('a prefix with a character a URL reserves is proxied as one path segment', async () => {
      stub = stubLanguages({
        baseUrl: site.baseUrl,
        prefixes: { en: '', fr: 'a%23b' },
        decoupled: true,
      })
      mock.options.druxt = { ...site, proxy: { api: true } }
      await DruxtNuxtModule.call(mock)

      // A `#` written out would never match a request's path.
      expect(mock.options.proxy).toStrictEqual({
        '/jsonapi': site.baseUrl,
        '/a%23b/jsonapi': site.baseUrl,
        '/router/translate-path': site.baseUrl,
        '/a%23b/router/translate-path': site.baseUrl,
      })
    })

    test('the client gets the prefixes without the API proxy too', async () => {
      stub = stubLanguages({
        baseUrl: site.baseUrl,
        prefixes: { en: '', es: 'es' },
      })
      mock.options.druxt = { ...site }
      await DruxtNuxtModule.call(mock)

      const plugin = mock.addPlugin.mock.calls.find(
        ([o]) => o.fileName === 'druxt.js',
      )[0]
      expect(plugin.options.prefixes).toStrictEqual({ en: '', es: 'es' })
    })

    test('prefixes in the options override the ones read, language by language', async () => {
      stub = stubLanguages({
        baseUrl: site.baseUrl,
        prefixes: { en: '', es: 'es', fr: 'fr' },
      })
      mock.options.druxt = {
        ...site,
        prefixes: { es: 'espanol' },
        proxy: { api: true },
      }
      await DruxtNuxtModule.call(mock)

      expect(mock.options.proxy['/espanol/jsonapi']).toBe(site.baseUrl)
      expect(mock.options.proxy['/fr/jsonapi']).toBe(site.baseUrl)
      const plugin = mock.addPlugin.mock.calls.find(
        ([o]) => o.fileName === 'druxt.js',
      )[0]
      expect(plugin.options.prefixes).toStrictEqual({
        en: '',
        es: 'espanol',
        fr: 'fr',
      })
      expect(plugin.options.defaultLangcode).toBe('en')
    })

    test('prefixes in the options are used alone when Drupal does not answer', async () => {
      const warn = jest
        .spyOn(require('consola'), 'warn')
        .mockImplementation(() => {})
      stub = stubLanguages({
        baseUrl: site.baseUrl,
        prefixes: { en: '' },
        down: true,
      })
      mock.options.druxt = {
        ...site,
        prefixes: { en: '', es: 'espanol' },
        proxy: { api: true },
      }
      try {
        await DruxtNuxtModule.call(mock)
      } finally {
        warn.mockRestore()
      }

      expect(mock.options.proxy['/espanol/jsonapi']).toBe(site.baseUrl)
      const plugin = mock.addPlugin.mock.calls.find(
        ([o]) => o.fileName === 'druxt.js',
      )[0]
      expect(plugin.options.prefixes).toStrictEqual({ en: '', es: 'espanol' })
      // Only the default language can have no prefix in Drupal.
      expect(plugin.options.defaultLangcode).toBe('en')
    })

    test('the client gets the default language read from Drupal', async () => {
      stub = stubLanguages({
        baseUrl: site.baseUrl,
        prefixes: { en: 'en', es: 'es' },
      })
      mock.options.druxt = { ...site }
      await DruxtNuxtModule.call(mock)

      const plugin = mock.addPlugin.mock.calls.find(
        ([o]) => o.fileName === 'druxt.js',
      )[0]
      expect(plugin.options.prefixes).toStrictEqual({ en: 'en', es: 'es' })
      expect(plugin.options.defaultLangcode).toBe('en')
    })

    test("the default language is read when the prefixes in the options don't show it", async () => {
      stub = stubLanguages({
        baseUrl: site.baseUrl,
        prefixes: { en: 'en', es: 'es' },
      })
      mock.options.druxt = { ...site, prefixes: { en: 'english', es: 'es' } }
      await DruxtNuxtModule.call(mock)

      const plugin = mock.addPlugin.mock.calls.find(
        ([o]) => o.fileName === 'druxt.js',
      )[0]
      expect(plugin.options.prefixes).toStrictEqual({ en: 'english', es: 'es' })
      expect(plugin.options.defaultLangcode).toBe('en')
    })

    test('a default language in the options is used as it is', async () => {
      stub = stubLanguages({
        baseUrl: site.baseUrl,
        prefixes: { en: 'en', es: 'es' },
      })
      mock.options.druxt = {
        ...site,
        prefixes: { en: 'en', es: 'es' },
        defaultLangcode: 'es',
      }
      await DruxtNuxtModule.call(mock)

      const plugin = mock.addPlugin.mock.calls.find(
        ([o]) => o.fileName === 'druxt.js',
      )[0]
      expect(plugin.options.defaultLangcode).toBe('es')
    })
  })

  test('File Proxy', async () => {
    // Enable File proxy.
    mock.options.druxt = {
      ...options,
      proxy: {
        files: true,
      },
    }
    await DruxtNuxtModule.call(mock)

    expect(mock.options.proxy).toStrictEqual({
      '/sites/default/files': options.baseUrl,
    })

    // Use custom files directory.
    delete mock.options.proxy
    mock.options.druxt.proxy.files = 'druxtjs.org'
    await DruxtNuxtModule.call(mock)

    expect(mock.options.proxy).toStrictEqual({
      '/sites/druxtjs.org/files': options.baseUrl,
    })
  })

  test('Proxy - disabled', async () => {
    // Neither the API nor the files proxy is enabled.
    for (const proxy of [{ api: false }, { api: false, files: false }]) {
      mock.addModule.mockClear()
      delete mock.options.proxy
      mock.options.druxt = { ...options, proxy }
      await DruxtNuxtModule.call(mock)

      expect(mock.addModule).not.toHaveBeenCalledWith('@nuxtjs/proxy')
      expect(mock.options.proxy).toBeUndefined()
    }
  })

  test('Proxy - merge options', async () => {
    // Enable API Proxy.
    mock.options.druxt = {
      ...options,
      proxy: {
        api: true,
      },
    }

    // Set array proxy settings.
    mock.options.proxy = [`${options.baseUrl}/array-test`]

    await DruxtNuxtModule.call(mock)

    // Ensure Nuxt proxy is enabled.
    expect(mock.addModule).toHaveBeenCalledWith('@nuxtjs/proxy')
    // Ensure proxies are set.
    expect(mock.options.proxy).toStrictEqual([
      `${options.baseUrl}/array-test`,
      `${options.baseUrl}${options.endpoint}`,
      `${options.baseUrl}/en${options.endpoint}`,
      `${options.baseUrl}/es${options.endpoint}`,
      `${options.baseUrl}/router/translate-path`,
      `${options.baseUrl}/en/router/translate-path`,
      `${options.baseUrl}/es/router/translate-path`,
    ])

    // Set object proxy settings.
    mock.options.proxy = { '/object-test': options.baseUrl }

    await DruxtNuxtModule.call(mock)

    // Ensure Nuxt proxy is enabled.
    expect(mock.addModule).toHaveBeenCalledWith('@nuxtjs/proxy')
    // Ensure proxies are set.
    expect(mock.options.proxy).toStrictEqual({
      '/object-test': options.baseUrl,
      [`/en${options.endpoint}`]: options.baseUrl,
      [`/es${options.endpoint}`]: options.baseUrl,
      [options.endpoint]: options.baseUrl,
      '/router/translate-path': options.baseUrl,
      '/en/router/translate-path': options.baseUrl,
      '/es/router/translate-path': options.baseUrl,
    })
  })

  test('Devel - Server middleware', async () => {
    // Enable development mode.
    mock.options.dev = true
    await DruxtNuxtModule.call(mock)
    expect(mock.addServerMiddleware).toHaveBeenCalledWith({
      handler: 'druxt/dist/server-middleware/template.mjs',
      path: '/_druxt/template',
    })
  })

  test('Components register synchronously', async () => {
    const dirs = []
    const hook = jest.fn((name, fn) => name === 'components:dirs' && fn(dirs))
    await DruxtNuxtModule.call({
      ...mock,
      addModule: jest.fn(),
      nuxt: { ...mock.nuxt, hook },
      options: mock.options,
    })

    // Expect every directory to mark its components as not async.
    expect(dirs.length).toBeGreaterThan(0)
    for (const dir of dirs) {
      expect(dir.extendComponent({ isAsync: null })).toStrictEqual({
        isAsync: false,
      })
    }
  })
})
