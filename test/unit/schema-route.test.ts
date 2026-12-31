// cspell:ignore Bdrupal Bentity Bbundle (percent-encoded brackets in the route keys)
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { IncomingMessage, ServerResponse } from 'node:http'
import { Socket } from 'node:net'
import { createEvent } from 'h3'
import type { H3Event } from 'h3'
import { createStorage } from 'unstorage'
import { DruxtClient } from '../../packages/client/src'
import { schemaResponse } from '../../packages/schema/src/runtime/server/utils/response'
import { BASE_URL, display, displays, drupal, index } from './fake-drupal'

const runtime = vi.hoisted(() => ({ storage: undefined as unknown, client: undefined as unknown, filter: undefined as unknown, reads: 0, refresh: undefined as boolean | number | undefined, built: '' }))

vi.mock('nitropack/runtime', () => ({
  defineNitroPlugin: (plugin: unknown) => plugin,
  useStorage: () => runtime.storage,
}))
vi.mock('#imports', () => ({
  useRuntimeConfig: () => ({ public: { druxt: { baseUrl: 'https://drupal.test' } }, app: { buildId: 'b1' } }),
}))
vi.mock('#druxt/schema-prefixes', () => ({ default: ['es'], get buildBaseUrl() { return runtime.built } }))
vi.mock('@druxt/core/server', () => ({ useDruxtServerClient: async () => runtime.client, useDruxtAnonymousClient: async () => runtime.client, druxtSettingsFrom: async () => { runtime.reads++; return { schema: { filter: runtime.filter, refresh: runtime.refresh } } }, useDruxtServerSettings: async () => ({ schema: { refresh: runtime.refresh } }) }))

const ID = 'node--article--default--view'
const DISPLAYS = 'GET /jsonapi/entity_view_display/entity_view_display?sort=drupal_internal__id'

const site = (views: object) => drupal({
  'GET /jsonapi': index('', ['node--article', 'entity_view_display--entity_view_display', 'field_config--field_config']),
  [DISPLAYS]: views,
  'GET /jsonapi/entity_view_display/entity_view_display?filter%5Bdrupal_internal__id%5D=node.article.default': displays('view', [display('node', 'article', 'default')]),
  'GET /jsonapi/field_config/field_config?filter%5Bentity_type%5D=node&filter%5Bbundle%5D=article': { data: [] },
})

describe('the schema route and its Nitro plugin', () => {
  beforeEach(() => {
    vi.resetModules()
    runtime.storage = createStorage()
  })

  it('serves the build until a Druxt cache clear, which the plugin passes to the hold', async () => {
    const { fetch, calls } = site(displays('view', [display('node', 'article', 'default')]))
    runtime.client = new DruxtClient(BASE_URL, { fetch, cache: false })
    const { useSchemaHold } = await import('../../packages/schema/src/runtime/server/routes/schema')
    const { default: plugin } = await import('../../packages/schema/src/runtime/server/plugins/schema')

    const hooks: Record<string, () => Promise<void>> = {}
    ;(plugin as unknown as (app: object) => void)({ hooks: { hook: (name: string, fn: () => Promise<void>) => { hooks[name] = fn } } })

    expect(await useSchemaHold().get(ID)).toBeUndefined()
    expect(calls).toEqual([])

    // Before any request made the hold: the clear makes it, and moves the epoch.
    await hooks['druxt:cache:clear']!()
    expect(await (runtime.storage as ReturnType<typeof createStorage>).getItem('schema:b1:epoch')).toBe(1)
    const schema = await useSchemaHold().get(ID)
    expect(typeof schema === 'object' && schema.id).toBe(ID)
  })

  it('logs a failed regeneration with the request\'s status, its standard phrase and its URL', async () => {
    const logged: string[] = []
    vi.doMock('consola', () => ({ consola: { withTag: () => ({ error: (message: string) => logged.push(message), warn: () => {} }) } }))
    try {
      const { fetch } = site(() => new Response(JSON.stringify({ errors: [{ status: '503', title: 'Closed', detail: 'Back at nine.' }] }), { status: 503, statusText: 'Closed today', headers: { 'Content-Type': 'application/vnd.api+json' } }))
      runtime.client = new DruxtClient(BASE_URL, { fetch, cache: false })
      const { useSchemaHold } = await import('../../packages/schema/src/runtime/server/routes/schema')
      await useSchemaHold().clear()
      await Promise.resolve(useSchemaHold().get(ID)).catch(() => {})
      expect(logged).toHaveLength(1)
      expect(logged[0]).toContain('could not be regenerated: 503: Service Unavailable (https://drupal.test/jsonapi/entity_view_display/entity_view_display?')
      expect(logged[0]).not.toMatch(/Closed|Back at nine/)
    } finally {
      vi.doUnmock('consola')
    }
  })

  it('answers 502, not missing, when the Consumer lacks a permission to read displays', async () => {
    const help = `${BASE_URL}/jsonapi/omitted-help`
    const { fetch } = site({
      ...displays('view', []),
      meta: { omitted: { detail: 'Some resources have been omitted because of insufficient authorization.', links: {
        help: { href: help },
        a: { href: `${BASE_URL}/jsonapi/x`, meta: { rel: 'item', detail: 'The \'administer display modes\' permission is required.' } },
      } } },
    })
    runtime.client = new DruxtClient(BASE_URL, { fetch, cache: false })
    const { clearSchemaHolds, useSchemaHold } = await import('../../packages/schema/src/runtime/server/routes/schema')
    await clearSchemaHolds()
    const res = await schemaResponse(ID, (id) => useSchemaHold().get(id))
    expect(res.status).toBe(502)
    expect(res.headers['X-Druxt-Schema']).toBeUndefined()
  })

  it('regenerates a language\'s schema under its prefix, through a generator of its own', async () => {
    const { fetch, calls } = drupal({
      'GET /es/jsonapi': index('/es', ['node--article', 'entity_view_display--entity_view_display', 'field_config--field_config']),
      [`GET /es${DISPLAYS.slice(4)}`]: displays('view', [display('node', 'article', 'default')]),
      'GET /es/jsonapi/entity_view_display/entity_view_display?filter%5Bdrupal_internal__id%5D=node.article.default': displays('view', [display('node', 'article', 'default')]),
      'GET /es/jsonapi/field_config/field_config?filter%5Bentity_type%5D=node&filter%5Bbundle%5D=article': { data: [] },
    })
    runtime.client = new DruxtClient(BASE_URL, { fetch, cache: false })
    const { useSchemaHold } = await import('../../packages/schema/src/runtime/server/routes/schema')
    await useSchemaHold().clear()
    const schema = await useSchemaHold().get(ID, 'es')
    expect(schema && typeof schema === 'object' && schema.id).toBe(ID)
    expect(calls.map((c) => new URL(c.url).pathname).every((path) => path.startsWith('/es/jsonapi'))).toBe(true)
  })

  // druxt-schema 0.13.0 read the default language's schemas under its own prefix. The server's client has the build's
  // languages and default language, so a schema regenerated for the default language is read there too.
  it('regenerates the default language\'s schema under its own prefix, when it has one', async () => {
    const { fetch, calls } = drupal({
      'GET /en/jsonapi': index('/en', ['node--article', 'entity_view_display--entity_view_display', 'field_config--field_config']),
      [`GET /en${DISPLAYS.slice(4)}`]: displays('view', [display('node', 'article', 'default')]),
      'GET /en/jsonapi/entity_view_display/entity_view_display?filter%5Bdrupal_internal__id%5D=node.article.default': displays('view', [display('node', 'article', 'default')]),
      'GET /en/jsonapi/field_config/field_config?filter%5Bentity_type%5D=node&filter%5Bbundle%5D=article': { data: [] },
    })
    runtime.client = new DruxtClient(BASE_URL, { fetch, cache: false, prefixes: { en: 'en', es: 'es' }, defaultLangcode: 'en' })
    const { useSchemaHold } = await import('../../packages/schema/src/runtime/server/routes/schema')
    await useSchemaHold().clear()
    const schema = await useSchemaHold().get(ID)
    expect(schema && typeof schema === 'object' && schema.id).toBe(ID)
    expect(calls.map((c) => new URL(c.url).pathname).every((path) => path.startsWith('/en/jsonapi'))).toBe(true)
  })

  // `/api/_druxt/schema/:id` is the language served with no prefix, and `/:prefix/:id` each language with one, the
  // default language's included. With Spanish the default under /es, English is read unprefixed.
  it('regenerates the language served with no prefix unprefixed, and the default language under its own prefix', async () => {
    const route = (prefix: string) => ({
      [`GET ${prefix}/jsonapi`]: index(prefix, ['node--article', 'entity_view_display--entity_view_display', 'field_config--field_config']),
      [`GET ${prefix}${DISPLAYS.slice(4)}`]: displays('view', [display('node', 'article', 'default')]),
      [`GET ${prefix}/jsonapi/entity_view_display/entity_view_display?filter%5Bdrupal_internal__id%5D=node.article.default`]: displays('view', [display('node', 'article', 'default')]),
      [`GET ${prefix}/jsonapi/field_config/field_config?filter%5Bentity_type%5D=node&filter%5Bbundle%5D=article`]: { data: [] },
    })
    const { fetch, calls } = drupal({ ...route(''), ...route('/es') })
    runtime.client = new DruxtClient(BASE_URL, { fetch, cache: false, prefixes: { en: '', es: 'es' }, defaultLangcode: 'es' })
    const { useSchemaHold } = await import('../../packages/schema/src/runtime/server/routes/schema')
    await useSchemaHold().clear()
    const paths = () => calls.map((c) => new URL(c.url).pathname)
    expect(await useSchemaHold().get(ID)).toMatchObject({ id: ID })
    expect(paths().length).toBeGreaterThan(0)
    expect(paths().filter((path) => path.startsWith('/es/'))).toEqual([])
    calls.length = 0
    expect(await useSchemaHold().get(ID, 'es')).toMatchObject({ id: ID })
    expect(paths().length).toBeGreaterThan(0)
    expect(paths().every((path) => path.startsWith('/es/jsonapi'))).toBe(true)
  })

  // The client takes a value that is a langcode for that language. A prefix that is another language's langcode names
  // the wrong one.
  it('regenerates a language under its own prefix when that prefix is another language\'s langcode', async () => {
    const route = (prefix: string) => ({
      [`GET ${prefix}/jsonapi`]: index(prefix, ['node--article', 'entity_view_display--entity_view_display', 'field_config--field_config']),
      [`GET ${prefix}${DISPLAYS.slice(4)}`]: displays('view', [display('node', 'article', 'default')]),
      [`GET ${prefix}/jsonapi/entity_view_display/entity_view_display?filter%5Bdrupal_internal__id%5D=node.article.default`]: displays('view', [display('node', 'article', 'default')]),
      [`GET ${prefix}/jsonapi/field_config/field_config?filter%5Bentity_type%5D=node&filter%5Bbundle%5D=article`]: { data: [] },
    })
    const { fetch, calls } = drupal({ ...route('/english'), ...route('/en') })
    runtime.client = new DruxtClient(BASE_URL, { fetch, cache: false, prefixes: { en: 'english', fr: 'en' }, defaultLangcode: 'en' })
    const { useSchemaHold } = await import('../../packages/schema/src/runtime/server/routes/schema')
    await useSchemaHold().clear()
    // French is served under /en.
    expect(await useSchemaHold().get(ID, 'en')).toMatchObject({ id: ID })
    expect([...new Set(calls.map((c) => new URL(c.url).pathname.split('/')[1]))]).toEqual(['en'])
  })

  it('reads the filter from the process settings, once, for the generator the hold keeps', async () => {
    runtime.filter = ['node--article']
    runtime.reads = 0
    const { fetch } = site(displays('view', [display('node', 'article', 'default')]))
    runtime.client = new DruxtClient(BASE_URL, { fetch, cache: false })
    const { useSchemaHold } = await import('../../packages/schema/src/runtime/server/routes/schema')
    // The hold takes no request: no request's own tiers can reach the generator it keeps.
    expect(useSchemaHold.length).toBe(0)
    await useSchemaHold().clear()
    await useSchemaHold().get(ID)
    await useSchemaHold().get('node--article--default--form')
    expect(runtime.reads).toBe(1)
  })

  // 1.x's hold emptied with the server cache, and its README named `druxt/clearCache` beside the clear route.
  it('regenerates after a clearCache() made in server code, with no call of the clear route', async () => {
    const { fetch, calls } = site(displays('view', [display('node', 'article', 'default')]))
    const client = new DruxtClient(BASE_URL, { fetch, cache: false })
    runtime.client = client
    const { clearSchemaHolds, default: route } = await import('../../packages/schema/src/runtime/server/routes/schema')
    const { default: plugin } = await import('../../packages/schema/src/runtime/server/plugins/schema')
    const hooks: Record<string, (event: H3Event) => void> = {}
    await (plugin as unknown as (app: object) => Promise<void>)({ hooks: { hook: (name: string, fn: (event: H3Event) => void) => { hooks[name] = fn } } })
    const storage = runtime.storage as ReturnType<typeof createStorage>
    const ask = async () => {
      const req = new IncomingMessage(new Socket())
      req.method = 'GET'
      req.url = `/api/_druxt/schema/${ID}`
      const event = createEvent(req, new ServerResponse(req))
      event.context.params = { id: ID }
      hooks.request!(event)
      const epoch = await event.context.druxtSchemaEpoch!()
      await (route as unknown as (event: H3Event) => Promise<string>)(event)
      return { epoch, status: event.node.res.statusCode, displaysRead: calls.filter((call) => call.url.includes('filter%5Bdrupal_internal__id%5D')).length }
    }

    // The clear route's hook, then a page: the schema is generated once, and held.
    await clearSchemaHolds()
    expect(await ask()).toEqual({ epoch: 1, status: 200, displaysRead: 1 })
    expect(await ask()).toEqual({ epoch: 1, status: 200, displaysRead: 1 })

    // The site's own server code clears through the client, as the Druxt store's `clearCache()` does.
    client.clearCache()
    expect(await ask()).toEqual({ epoch: 2, status: 200, displaysRead: 2 })
    expect(await storage.getItem('schema:b1:epoch')).toBe(2)
    // One clear moves the hold on once.
    expect(await ask()).toEqual({ epoch: 2, status: 200, displaysRead: 2 })
  })

  it('tries a clear again after the storage refused it', async () => {
    const { fetch } = site(displays('view', [display('node', 'article', 'default')]))
    const client = new DruxtClient(BASE_URL, { fetch, cache: false })
    runtime.client = client
    const { clearSchemaHolds, followCacheClears, useSchemaHold } = await import('../../packages/schema/src/runtime/server/routes/schema')
    await clearSchemaHolds()
    expect(await useSchemaHold().epoch()).toBe(1)
    const set = vi.spyOn(runtime.storage as ReturnType<typeof createStorage>, 'setItem').mockRejectedValueOnce(new Error('The storage is away.'))
    client.clearCache()
    // Two requests that find the clear at once share it, and its failure.
    const both = await Promise.allSettled([followCacheClears(), followCacheClears()])
    expect(both.map(({ status }) => status)).toEqual(['rejected', 'rejected'])
    set.mockRestore()
    await Promise.all([followCacheClears(), followCacheClears()])
    expect(await useSchemaHold().epoch()).toBe(2)
    await followCacheClears()
    expect(await useSchemaHold().epoch()).toBe(2)
  })

  // `NUXT_PUBLIC_DRUXT_SCHEMA_FILTER=node--article` gives the settings one string, not a list.
  it('regenerates with a filter the settings give as one pattern, not a list', async () => {
    runtime.filter = 'node--article'
    const { fetch } = site(displays('view', [display('node', 'article', 'default')]))
    runtime.client = new DruxtClient(BASE_URL, { fetch, cache: false })
    const { useSchemaHold } = await import('../../packages/schema/src/runtime/server/routes/schema')
    try {
      await useSchemaHold().clear()
      const schema = await useSchemaHold().get(ID)
      expect(typeof schema === 'object' && schema.id).toBe(ID)
    } finally {
      runtime.filter = undefined
    }
  })

  // A clear moves this build's epoch and removes the schemas other builds hold on the same storage.
  it('clears at start with another base URL than the build\'s, and not while the settings turn refresh off', async () => {
    const { fetch } = site(displays('view', [display('node', 'article', 'default')]))
    runtime.client = new DruxtClient(BASE_URL, { fetch, cache: false })
    runtime.built = 'https://built.test/'
    const storage = runtime.storage as ReturnType<typeof createStorage>
    const start = async () => {
      vi.resetModules()
      const { default: plugin } = await import('../../packages/schema/src/runtime/server/plugins/schema')
      await (plugin as unknown as (app: object) => Promise<void>)({ hooks: { hook: () => {} } })
    }
    try {
      runtime.refresh = false
      await storage.setItem('schema:older:node--page--default--view', { epoch: 1, schema: { id: 'node--page--default--view' } })
      await start()
      expect(await storage.getItem('schema:b1:epoch')).toBeNull()
      expect(await storage.getItem('schema:older:node--page--default--view')).not.toBeNull()

      runtime.refresh = undefined
      await start()
      expect(await storage.getItem('schema:b1:epoch')).toBe(1)
      expect(await storage.getItem('schema:older:node--page--default--view')).toBeNull()
    } finally {
      runtime.refresh = undefined
      runtime.built = ''
    }
  })

  // One Drupal can be written with a slash at its end in the build's config, and without one in the server's.
  it('does not clear at start when the base URL differs from the build\'s only by slashes at its end', async () => {
    const storage = runtime.storage as ReturnType<typeof createStorage>
    const start = async (built: string, started: string) => {
      vi.resetModules()
      runtime.built = built
      runtime.client = { options: { baseUrl: started } }
      const { default: plugin } = await import('../../packages/schema/src/runtime/server/plugins/schema')
      await (plugin as unknown as (app: object) => Promise<void>)({ hooks: { hook: () => {} } })
    }
    try {
      await start('https://drupal.test/', 'https://drupal.test')
      expect(await storage.getItem('schema:b1:epoch')).toBeNull()
      await start('https://drupal.test', 'https://drupal.test//')
      expect(await storage.getItem('schema:b1:epoch')).toBeNull()
      // Another host is another Drupal.
      await start('https://drupal.test/', 'https://other.test')
      expect(await storage.getItem('schema:b1:epoch')).toBe(1)
    } finally {
      runtime.built = ''
    }
  })

  // The pages read the build's record of the displays its filter left out. A server can be given another filter.
  it('answers a display that a filter set at runtime leaves out as one Drupal does not have', async () => {
    runtime.filter = ['node--page']
    const { fetch } = site(displays('view', [display('node', 'article', 'default')]))
    runtime.client = new DruxtClient(BASE_URL, { fetch, cache: false })
    const { clearSchemaHolds, useSchemaHold } = await import('../../packages/schema/src/runtime/server/routes/schema')
    try {
      await clearSchemaHolds()
      const res = await schemaResponse(ID, (id) => useSchemaHold().get(id))
      expect(res.status).toBe(404)
      expect(res.headers['X-Druxt-Schema']).toBe('missing')
    } finally {
      runtime.filter = undefined
    }
  })

  // The build registers the route unless its own config turns refresh off. Drupal's settings can turn it off later.
  it('holds nothing, and reads Drupal for no one, while the settings at runtime turn refresh off', async () => {
    const { fetch, calls } = site(displays('view', [display('node', 'article', 'default')]))
    runtime.client = new DruxtClient(BASE_URL, { fetch, cache: false })
    const { clearSchemaHolds, default: route } = await import('../../packages/schema/src/runtime/server/routes/schema')
    await clearSchemaHolds()
    const ask = async () => {
      const req = new IncomingMessage(new Socket())
      req.method = 'GET'
      req.url = `/api/_druxt/schema/${ID}`
      const event = createEvent(req, new ServerResponse(req))
      event.context.params = { id: ID }
      const body = await (route as unknown as (event: H3Event) => Promise<string>)(event)
      return { status: event.node.res.statusCode, missing: event.node.res.getHeader('X-Druxt-Schema'), body }
    }

    runtime.refresh = false
    try {
      expect(await ask()).toEqual({ status: 404, missing: undefined, body: '' })
      expect(calls).toEqual([])
    } finally {
      runtime.refresh = undefined
    }
    const answered = await ask()
    expect(answered.status).toBe(200)
    expect(JSON.parse(answered.body).id).toBe(ID)
  })

  // `NUXT_PUBLIC_DRUXT_SCHEMA_REFRESH=0` gives the settings the number 0, and 1.x read the option for its truth.
  it('takes refresh set to 0 as turned off, in the route and at start', async () => {
    const { fetch, calls } = site(displays('view', [display('node', 'article', 'default')]))
    runtime.client = new DruxtClient(BASE_URL, { fetch, cache: false })
    runtime.built = 'https://built.test/'
    const storage = runtime.storage as ReturnType<typeof createStorage>
    runtime.refresh = 0
    try {
      // The server starts with another base URL than its build had, and clears nothing.
      const { default: plugin } = await import('../../packages/schema/src/runtime/server/plugins/schema')
      await (plugin as unknown as (app: object) => Promise<void>)({ hooks: { hook: () => {} } })
      expect(await storage.getItem('schema:b1:epoch')).toBeNull()

      // After a clear, the route still answers as before any clear, and reads Drupal for no one.
      const { clearSchemaHolds, default: route } = await import('../../packages/schema/src/runtime/server/routes/schema')
      await clearSchemaHolds()
      const req = new IncomingMessage(new Socket())
      req.method = 'GET'
      req.url = `/api/_druxt/schema/${ID}`
      const event = createEvent(req, new ServerResponse(req))
      event.context.params = { id: ID }
      expect(await (route as unknown as (event: H3Event) => Promise<string>)(event)).toBe('')
      expect(event.node.res.statusCode).toBe(404)
      expect(calls).toEqual([])
    } finally {
      runtime.refresh = undefined
      runtime.built = ''
    }
  })
})
