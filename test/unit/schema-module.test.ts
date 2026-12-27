// cspell:ignore Bdrupal Bentity Bbundle (percent-encoded brackets in the paths a build requests)
// cspell:ignore espagnol (a language prefix with a quote in it)
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { consola, LogLevels } from 'consola'
import type { Nuxt, NuxtTemplate } from 'nuxt/schema'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { readFile } from 'node:fs/promises'
import { BASE_URL, display, drupal, index, json, requested } from './fake-drupal'
import { loadNuxt } from './offline-nuxt'

const repository = resolve(dirname(fileURLToPath(import.meta.url)), '../..')

let nuxt: Nuxt
beforeAll(async () => {
  nuxt = await loadNuxt({ cwd: join(repository, 'test/unit/fixtures/schema-module'), ready: true, overrides: { _prepare: true } })
}, 120_000)
afterAll(async () => {
  await nuxt?.close()
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

/** The schema template's contents, as a build of the given app compiles it. */
const compileOn = async (instance: Nuxt): Promise<string> => {
  const template = instance.options.build.templates.find((t: NuxtTemplate) => t.filename === 'druxt/schemas.mjs')!
  instance.options._prepare = false
  try {
    return await template.getContents!({ nuxt: instance, app: instance.apps.default!, options: {} } as never)
  } finally {
    instance.options._prepare = true
  }
}

/** The schema template's contents, as a build compiles it. */
const compile = (): Promise<string> => compileOn(nuxt)

/**
 * Loads an app with the schema module and the given `druxt` options.
 *
 * Each app is given a base URL of its own, because a build keeps its client and its index for each backend.
 */
const load = (druxt: Record<string, unknown>, fixture = 'schema-module'): Promise<Nuxt> =>
  loadNuxt({ cwd: join(repository, 'test/unit/fixtures', fixture), ready: true, overrides: { _prepare: true, druxt } as never })

/** What stops the build after the template compiled, if anything does. */
const stoppedBy = (instance: Nuxt): Promise<Error | undefined> => Promise.resolve(instance.callHook('build:before')).then(() => undefined, (error: Error) => error)

const EMPTY = 'export default {}\nexport const localized = {}\nexport const excluded = []\n'

// Drupal omitting every display from an anonymous build, and naming the permission it wants.
const omitted = {
  data: [],
  meta: {
    omitted: {
      detail: 'Some resources have been omitted because of insufficient authorization.',
      links: {
        help: { href: 'https://jsonapi.org/format/#fetching-sparse-fieldsets' },
        item: { href: 'https://drupal.test/jsonapi/entity_view_display/entity_view_display/x', meta: { rel: 'item', detail: 'The \'administer display modes\' permission is required.' } },
      },
    },
  },
}

describe('the schema template', () => {
  it('ends the build on the permissions explanation, with an empty module so no later error buries it', async () => {
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--page', 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display']),
      'GET /jsonapi/entity_view_display/entity_view_display?sort=drupal_internal__id': omitted,
      'GET /jsonapi/entity_form_display/entity_form_display?sort=drupal_internal__id': omitted,
    })
    vi.stubGlobal('fetch', fetch)
    // Everything the template and the hook print, so the explanation is seen to be the one report.
    const logged: string[] = []
    const capture = (...args: unknown[]) => { logged.push(args.map(String).join(' ')) }
    for (const method of ['error', 'warn', 'log', 'info'] as const) vi.spyOn(console, method).mockImplementation(capture)
    vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => { capture(chunk); return true }) as never)
    vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => { capture(chunk); return true }) as never)

    // The template compiles: an empty module, so Nuxt reports no template error and Vite finds the import.
    const contents = await compile()
    expect(contents).toBe('export default {}\nexport const localized = {}\nexport const excluded = []\n')

    // The build then stops on the explanation, with Drupal's permission and the credentials hint in it.
    const stopped = await Promise.resolve(nuxt.callHook('build:before')).then(() => undefined, (error: Error) => error)
    expect(stopped).toBeInstanceOf(Error)
    expect(stopped!.message).toContain('Druxt schemas could not be generated')
    expect(stopped!.message).toContain('administer display modes')
    expect(stopped!.message).toContain('DRUXT_BUILD_SCOPE')
    // Said once, by the error that stops the build: nothing printed it before, and no template or import error follows.
    expect(stopped!.message.match(/Druxt schemas could not be generated/g)).toHaveLength(1)
    expect(logged.filter((line) => /could not be generated|Could not compile|schemas\.mjs|error/i.test(line))).toEqual([])
  })
})

describe('the schema template, on a Drupal with no schema to give', () => {
  it('ends the build when Drupal has no enabled display, and says what can cause it', async () => {
    const root = '/no-displays'
    const empty = await load({ baseUrl: `${BASE_URL}${root}` })
    try {
      const { fetch } = drupal({
        // A site with a content type and no field config listed, so no default display can be built for it either.
        [`GET ${root}/jsonapi`]: index(root, ['node--page', 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display']),
        [`GET ${root}/jsonapi/entity_view_display/entity_view_display?sort=drupal_internal__id`]: { data: [] },
        [`GET ${root}/jsonapi/entity_form_display/entity_form_display?sort=drupal_internal__id`]: { data: [] },
      })
      vi.stubGlobal('fetch', fetch)
      expect(await compileOn(empty)).toBe(EMPTY)
      const stopped = await stoppedBy(empty)
      expect(stopped).toBeInstanceOf(Error)
      expect(stopped!.message).toMatch(/^No Druxt schema files generated\./)
      expect(stopped!.message).toContain('no content types yet')
      expect(stopped!.message).toContain('"access druxt resources"')
    } finally {
      await empty.close()
    }
  })

  // 1.x named the filter here too. A pattern with a typo matches no display, and nothing else says so.
  it('names the filter as a cause when its patterns leave every display out', async () => {
    const root = '/filtered-out'
    const filtered = await load({ baseUrl: `${BASE_URL}${root}`, schema: { filter: ['node--campaign'] } })
    try {
      const { fetch } = drupal({
        [`GET ${root}/jsonapi`]: index(root, ['node--page', 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display', 'field_config--field_config']),
        [`GET ${root}/jsonapi/entity_view_display/entity_view_display?sort=drupal_internal__id`]: { data: [display('node', 'page', 'default')] },
        [`GET ${root}/jsonapi/entity_form_display/entity_form_display?sort=drupal_internal__id`]: { data: [] },
      })
      vi.stubGlobal('fetch', fetch)
      expect(await compileOn(filtered)).toBe(EMPTY)
      const stopped = await stoppedBy(filtered)
      expect(stopped!.message).toMatch(/^No Druxt schema files generated\./)
      expect(stopped!.message).toContain('`druxt.schema.filter`')
    } finally {
      await filtered.close()
    }
  })
})

describe('the schema module\'s options', () => {
  const handlers = (instance: Nuxt): string[] => instance.options.serverHandlers.map((handler) => String(handler.route)).filter((route) => route.includes('/schema/'))
  const serverPlugins = (instance: Nuxt): string[] => (instance.options.nitro.plugins || []).map(String).filter((plugin) => /packages\/schema\/(?:src|dist)\/runtime\/server\/plugins\/schema/.test(plugin))

  it('adds the schema route and its server plugin, and leaves both out with refresh off in the config', async () => {
    expect(handlers(nuxt)).toEqual(['/api/_druxt/schema/:id', '/api/_druxt/schema/:prefix/:id'])
    expect(serverPlugins(nuxt)).toHaveLength(1)
    const off = await load({ baseUrl: `${BASE_URL}/refresh-off`, schema: { refresh: false } })
    try {
      expect(handlers(off)).toEqual([])
      expect(serverPlugins(off)).toEqual([])
    } finally {
      await off.close()
    }
  })

  // A site's API proxy is served by the site, which is not running while it builds.
  it('reads Drupal at its base URL while the site proxies the API', async () => {
    const root = '/proxied'
    const proxied = await load({ baseUrl: `${BASE_URL}${root}`, proxy: { api: true } })
    try {
      const { fetch, calls } = drupal({
        [`GET ${root}/jsonapi`]: index(root, ['node--page', 'entity_view_display--entity_view_display', 'field_config--field_config']),
        [`GET ${root}/jsonapi/entity_view_display/entity_view_display`]: () => json({ data: [display('node', 'page', 'default')] }),
        [`GET ${root}/jsonapi/field_config/field_config`]: () => json({ data: [] }),
      })
      vi.stubGlobal('fetch', fetch)
      vi.spyOn(console, 'log').mockImplementation(() => {})
      expect(await compileOn(proxied)).toContain('"node--page--default--view": () => import("./schemas/node--page--default--view.json")')
      expect(calls.length).toBeGreaterThan(0)
      expect(calls.filter((call) => !call.url.startsWith(`${BASE_URL}${root}/jsonapi`)).map((call) => call.url)).toEqual([])
    } finally {
      await proxied.close()
    }
  })

  // 1.x merged a module's inline options over `druxt.schema`, as `modules: [['druxt-schema', { filter }]]`.
  // Its own fixture is loaded for the first time here, which a loaded machine can take several seconds over.
  it('takes options given inline in the modules list, over those in druxt.schema', async () => {
    const inline = await load({ baseUrl: `${BASE_URL}/inline` }, 'schema-inline')
    try {
      const options = (inline.options as unknown as { druxt: { schema: Record<string, unknown> } }).druxt.schema
      // The inline filter wins. An option only `druxt.schema` sets is kept.
      expect(options).toEqual({ filter: ['node--page'], refresh: false })
      expect((inline.options.runtimeConfig.public.druxt as { schema?: unknown }).schema).toEqual({ filter: ['node--page'], refresh: false })
      expect(handlers(inline)).toEqual([])
    } finally {
      await inline.close()
    }
  }, 60_000)

  // An environment variable gives a filter as one string, and so can a config written by hand.
  it('takes a filter that is one pattern, not a list, as a list of that pattern', async () => {
    const one = await load({ baseUrl: `${BASE_URL}/one-pattern`, schema: { filter: 'node--page' } })
    try {
      expect((one.options as unknown as { druxt: { schema: { filter: unknown } } }).druxt.schema.filter).toEqual(['node--page'])
      expect((one.options.runtimeConfig.public.druxt as { schema?: unknown }).schema).toEqual({ filter: ['node--page'] })
    } finally {
      await one.close()
    }
    const regex = await load({ baseUrl: `${BASE_URL}/one-regex`, schema: { filter: /--form$/ } })
    try {
      expect((regex.options.runtimeConfig.public.druxt as { schema?: unknown }).schema).toEqual({ filter: ['/--form$/'] })
    } finally {
      await regex.close()
    }
  })
})

describe('the schema template, on a site with languages', () => {
  let multilingual: Nuxt
  afterAll(async () => {
    await multilingual?.close()
  })

  // English unprefixed, the default, and Spanish under /es, where Drupal translates the article's tags label. The page's
  // config has nothing translated. At a base URL of its own, as the build's client and its index are kept per backend.
  const root = '/multilingual'
  const site = (langcodes = ['en', 'es'], prefixes = ['', '/es'], at = root, more: Parameters<typeof drupal>[0] = {}) => {
    const types = ['node--article', 'node--page', 'entity_view_display--entity_view_display', 'field_config--field_config', 'configurable_language--configurable_language']
    const content = { field_tags: { type: 'entity_reference_label', label: 'above', weight: 0, settings: {} } }
    const views = (bundles: string[]) => ({ data: bundles.map((bundle) => ({ ...display('node', bundle, 'default'), attributes: { ...display('node', bundle, 'default').attributes, content } })) })
    const field = (label: string) => ({ data: [{ type: 'field_config--field_config', id: 'f1', attributes: { field_name: 'field_tags', label, settings: {} } }] })
    return drupal({
      [`GET ${at}/jsonapi`]: () => json(index(at, types), 200, { 'Content-Language': 'en' }),
      [`GET ${at}/es/jsonapi`]: () => json(index(`${at}/es`, types), 200, { 'Content-Language': 'es' }),
      ...(langcodes.includes('pt') ? { [`GET ${at}/__proto__/jsonapi`]: () => json(index(`${at}/__proto__`, types), 200, { 'Content-Language': 'pt' }) } : {}),
      [`GET ${at}/jsonapi/configurable_language/configurable_language`]: () => json({ data: langcodes.map((langcode) => ({ type: 'configurable_language--configurable_language', id: langcode, attributes: { drupal_internal__id: langcode } })) }),
      ...Object.fromEntries(prefixes.flatMap((prefix) => [
        [`GET ${at}${prefix}/jsonapi/entity_view_display/entity_view_display`, (call: { url: string }) => {
          const id = new URL(call.url).searchParams.get('filter[drupal_internal__id]')
          return json(id ? views([id.split('.')[1]!]) : views(['article', 'page']))
        }],
        [`GET ${at}${prefix}/jsonapi/field_config/field_config`, (call: { url: string }) => {
          const bundle = new URL(call.url).searchParams.get('filter[bundle]')
          return json(field(prefix && bundle === 'article' ? 'Etiquetas' : 'Tags'))
        }],
      ])),
      ...more,
    })
  }

  it('builds each other language\'s schemas, and keeps those Drupal translates as chunks under the prefix', async () => {
    multilingual = await loadNuxt({ cwd: join(repository, 'test/unit/fixtures/schema-module'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: `${BASE_URL}${root}` } } as never })
    const { fetch, calls } = site()
    vi.stubGlobal('fetch', fetch)
    vi.spyOn(console, 'log').mockImplementation(() => {})
    const template = multilingual.options.build.templates.find((t: NuxtTemplate) => t.filename === 'druxt/schemas.mjs')!
    multilingual.options._prepare = false
    let contents: string
    try {
      contents = await template.getContents!({ nuxt: multilingual, app: multilingual.apps.default!, options: {} } as never)
    } finally {
      multilingual.options._prepare = true
    }
    expect(contents).toContain(`export const localized = {\n  "es": {\n    "node--article--default--view": () => import("./schemas/es/node--article--default--view.json")`)
    // The page's config is the same in Spanish, so the default language's chunk serves it.
    expect(contents).not.toContain('./schemas/es/node--page--default--view.json')
    const spanish = JSON.parse(await readFile(join(multilingual.options.buildDir, 'druxt/schemas/es/node--article--default--view.json'), 'utf8'))
    expect(spanish.fields[0].label.text).toBe('Etiquetas')
    // The default language has no prefix here, so it is read once, unprefixed: nothing under `/en`.
    expect(calls.map((c) => c.url.slice(`${BASE_URL}${root}`.length)).filter((path) => path.startsWith('/en/'))).toEqual([])
  })

  it('says in the build log how many schemas it generated, and how many of them a language translates', async () => {
    const at = `${root}/logged`
    // A test run logs warnings and errors alone. The module takes its logger's level as it is installed.
    const level = consola.level
    consola.level = LogLevels.success
    const logging = await load({ baseUrl: `${BASE_URL}${at}` }).finally(() => { consola.level = level })
    try {
      vi.stubGlobal('fetch', site(['en', 'es'], ['', '/es'], at).fetch)
      const logged: string[] = []
      const capture = (...args: unknown[]) => { logged.push(args.map(String).join(' ')) }
      for (const method of ['error', 'warn', 'log', 'info'] as const) vi.spyOn(console, method).mockImplementation(capture)
      vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => { capture(chunk); return true }) as never)
      vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => { capture(chunk); return true }) as never)
      await compileOn(logging)
      expect(logged.filter((line) => line.includes('Druxt schemas generated'))).toHaveLength(1)
      expect(logged.find((line) => line.includes('Druxt schemas generated'))).toContain('Druxt schemas generated: 2, and 1 translated')
    } finally {
      await logging.close()
    }
  })

  // 1.x left a language out when its labels could not be read, with a warning, and built the rest.
  it('warns of a language whose schemas cannot be read, leaves it on the default language\'s, and builds the rest', async () => {
    const at = `${root}/unread`
    const unread = await load({ baseUrl: `${BASE_URL}${at}` })
    try {
      // Drupal fails under /es alone, and answers the default language.
      const { fetch } = site(['en', 'es'], ['', '/es'], at, {
        [`GET ${at}/es/jsonapi/entity_view_display/entity_view_display`]: () => json({ errors: [{ status: '500', title: 'Internal Server Error' }] }, 500),
      })
      vi.stubGlobal('fetch', fetch)
      const logged: string[] = []
      const capture = (...args: unknown[]) => { logged.push(args.map(String).join(' ')) }
      for (const method of ['error', 'warn', 'log', 'info'] as const) vi.spyOn(console, method).mockImplementation(capture)
      vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => { capture(chunk); return true }) as never)
      vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown) => { capture(chunk); return true }) as never)

      const contents = await compileOn(unread)
      expect(contents).toContain(`"node--article--default--view": () => import("./schemas/node--article--default--view.json")`)
      expect(contents).toContain('export const localized = {\n\n}')
      expect(await stoppedBy(unread)).toBeUndefined()
      const warnings = logged.filter((line) => line.includes('Druxt schemas for the language prefix es could not be generated'))
      expect(warnings).toHaveLength(1)
      expect(warnings[0]).toContain('so it uses the default language\'s')
    } finally {
      await unread.close()
    }
  })

  // A site can give a language any URL prefix. The schemas are kept by prefix, and can be kept under no prefix named
  // `__proto__`, so that language is built as the default language is.
  it('builds no schemas of its own for a language whose prefix is __proto__, and reads Drupal for none', async () => {
    const proto = await loadNuxt({ cwd: join(repository, 'test/unit/fixtures/schema-module'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: `${BASE_URL}${root}/proto`, prefixes: { pt: '__proto__' } } } as never })
    try {
      const { fetch, calls } = site(['en', 'es', 'pt'], ['', '/es', '/__proto__'], `${root}/proto`)
      vi.stubGlobal('fetch', fetch)
      vi.spyOn(console, 'log').mockImplementation(() => {})
      const template = proto.options.build.templates.find((t: NuxtTemplate) => t.filename === 'druxt/schemas.mjs')!
      proto.options._prepare = false
      const contents = await template.getContents!({ nuxt: proto, app: proto.apps.default!, options: {} } as never)
      expect(contents).toContain(`export const localized = {\n  "es": {\n    "node--article--default--view": () => import("./schemas/es/node--article--default--view.json")`)
      expect(contents).not.toContain('__proto__')
      expect(calls.map((c) => c.url.slice(`${BASE_URL}${root}/proto`.length)).filter((path) => path.startsWith('/__proto__/'))).toEqual([])
    } finally {
      await proto.close()
    }
  })

  // A prefix is a site's own text, and can hold a quote. The import's specifier is written as a string literal whole.
  it('writes a chunk\'s import that parses, for a prefix with a quote in it', async () => {
    const at = `${root}/quoted`
    const quoted = await loadNuxt({ cwd: join(repository, 'test/unit/fixtures/schema-module'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: `${BASE_URL}${at}`, prefixes: { en: '', es: 'l\'espagnol' } } } as never })
    try {
      const types = ['node--article', 'node--page', 'entity_view_display--entity_view_display', 'field_config--field_config', 'configurable_language--configurable_language']
      const { fetch } = site(['en', 'es'], ['', '/l\'espagnol'], at, { [`GET ${at}/l'espagnol/jsonapi`]: () => json(index(`${at}/l'espagnol`, types), 200, { 'Content-Language': 'es' }) })
      vi.stubGlobal('fetch', fetch)
      vi.spyOn(console, 'log').mockImplementation(() => {})
      const template = quoted.options.build.templates.find((t: NuxtTemplate) => t.filename === 'druxt/schemas.mjs')!
      quoted.options._prepare = false
      const contents = await template.getContents!({ nuxt: quoted, app: quoted.apps.default!, options: {} } as never)
      expect(contents).toContain(`import("./schemas/l'espagnol/node--article--default--view.json")`)
      // The module parses: each `export` is read as an expression statement.
      expect(() => new Function(contents.replace(/^export (?:default|const \w+ =)/gm, 'void'))).not.toThrow()
    } finally {
      await quoted.close()
    }
  })

  // On 0.26.0 a build that could not read the languages went on with those `druxt.prefixes` names, as the client does.
  it('builds the schemas of each language druxt.prefixes names when the languages cannot be read', async () => {
    const at = `${root}/given`
    const given = await loadNuxt({ cwd: join(repository, 'test/unit/fixtures/schema-module'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: `${BASE_URL}${at}`, prefixes: { en: '', es: 'es' } } } as never })
    try {
      const { fetch } = site(['en', 'es'], ['', '/es'], at)
      // Drupal refuses the list of languages, and serves everything else.
      vi.stubGlobal('fetch', (async (url, init) => (String(url).includes('/configurable_language/') ? json({ errors: [{ status: '503' }] }, 503) : fetch(url, init))) as typeof fetch)
      vi.spyOn(console, 'log').mockImplementation(() => {})
      const template = given.options.build.templates.find((t: NuxtTemplate) => t.filename === 'druxt/schemas.mjs')!
      given.options._prepare = false
      const contents = await template.getContents!({ nuxt: given, app: given.apps.default!, options: {} } as never)
      expect(contents).toContain(`export const localized = {\n  "es": {\n    "node--article--default--view": () => import("./schemas/es/node--article--default--view.json")`)
    } finally {
      await given.close()
    }
  })

  it('builds the default language\'s schemas under the prefix druxt.prefixes gives it when the languages cannot be read', async () => {
    const at = `${root}/given-default`
    const given = await loadNuxt({ cwd: join(repository, 'test/unit/fixtures/schema-module'), ready: true, overrides: { _prepare: true, druxt: { baseUrl: `${BASE_URL}${at}`, prefixes: { en: 'en', es: 'es' }, defaultLangcode: 'en' } } as never })
    try {
      const types = ['node--article', 'node--page', 'entity_view_display--entity_view_display', 'field_config--field_config', 'configurable_language--configurable_language']
      const { fetch, calls } = site(['en', 'es'], ['/en', '/es'], at, { [`GET ${at}/en/jsonapi`]: () => json(index(`${at}/en`, types), 200, { 'Content-Language': 'en' }) })
      vi.stubGlobal('fetch', (async (url, init) => (String(url).includes('/configurable_language/') ? json({ errors: [{ status: '503' }] }, 503) : fetch(url, init))) as typeof fetch)
      vi.spyOn(console, 'log').mockImplementation(() => {})
      const template = given.options.build.templates.find((t: NuxtTemplate) => t.filename === 'druxt/schemas.mjs')!
      given.options._prepare = false
      const contents = await template.getContents!({ nuxt: given, app: given.apps.default!, options: {} } as never)
      expect(contents).toContain('"node--article--default--view": () => import("./schemas/node--article--default--view.json")')
      const config = calls.map((c) => c.url.slice(`${BASE_URL}${at}`.length).split('?')[0]!).filter((path) => path.includes('/field_config/'))
      expect(config.length).toBeGreaterThan(0)
      expect(config.filter((path) => !path.startsWith('/en/') && !path.startsWith('/es/'))).toEqual([])
    } finally {
      await given.close()
    }
  })

  // druxt-schema 0.13.0 read the languages first, and generated the schemas under the default language's own prefix.
  // Its labels were then that language's, whatever Drupal answers a request with no prefix in.
  it('generates the schemas under the default language\'s own prefix, when it has one', async () => {
    const at = `${root}/own-prefix`
    const types = ['node--article', 'entity_view_display--entity_view_display', 'field_config--field_config', 'configurable_language--configurable_language']
    const content = { field_tags: { type: 'entity_reference_label', label: 'above', weight: 0, settings: {} } }
    const article = { data: [{ ...display('node', 'article', 'default'), attributes: { ...display('node', 'article', 'default').attributes, content } }] }
    // Drupal answers an unprefixed request in a language of its own choosing, with its labels.
    const labels: Record<string, string> = { '': 'Etiquetas', '/en': 'Tags', '/es': 'Etiquetas' }
    const { fetch, calls } = drupal({
      [`GET ${at}/jsonapi`]: () => json(index(at, types), 200, { 'Content-Language': 'en' }),
      [`GET ${at}/jsonapi/configurable_language/configurable_language`]: () => json({ data: ['en', 'es'].map((langcode) => ({ type: 'configurable_language--configurable_language', id: langcode, attributes: { drupal_internal__id: langcode } })) }),
      ...Object.fromEntries(Object.entries(labels).flatMap(([prefix, label]) => [
        [`GET ${at}${prefix}/jsonapi`, () => json(index(`${at}${prefix}`, types), 200, { 'Content-Language': prefix === '/es' ? 'es' : 'en' })],
        [`GET ${at}${prefix}/jsonapi/entity_view_display/entity_view_display`, () => json(article)],
        [`GET ${at}${prefix}/jsonapi/field_config/field_config`, () => json({ data: [{ type: 'field_config--field_config', id: 'f1', attributes: { field_name: 'field_tags', label, settings: {} } }] })],
      ])),
    })
    const own = await load({ baseUrl: `${BASE_URL}${at}`, prefixes: { en: 'en', es: 'es' } })
    try {
      vi.stubGlobal('fetch', fetch)
      vi.spyOn(console, 'log').mockImplementation(() => {})
      await compileOn(own)
      const built = JSON.parse(await readFile(join(own.options.buildDir, 'druxt/schemas/node--article--default--view.json'), 'utf8'))
      expect(built.fields[0].label.text).toBe('Tags')
      // No display or field config is read with no prefix.
      const paths = calls.map((c) => c.url.slice(`${BASE_URL}${at}`.length).split('?')[0]!)
      expect(paths.filter((path) => /^\/jsonapi\/(?:entity_view_display|field_config)\//.test(path))).toEqual([])
      expect(paths.filter((path) => path.startsWith('/en/jsonapi/field_config/')).length).toBeGreaterThan(0)
    } finally {
      await own.close()
    }
  })

  // With `druxt.defaultLangcode` choosing Spanish under /es, English is served with no prefix. As on druxt-schema
  // 0.13.0, each language gets its own schemas: the built ones are the default language's, and English has its own.
  it('builds a language served with no prefix its own chunks when the default language has a prefix', async () => {
    const at = `${root}/unprefixed-other`
    const types = ['node--article', 'entity_view_display--entity_view_display', 'field_config--field_config', 'configurable_language--configurable_language']
    const content = { field_tags: { type: 'entity_reference_label', label: 'above', weight: 0, settings: {} } }
    const article = { data: [{ ...display('node', 'article', 'default'), attributes: { ...display('node', 'article', 'default').attributes, content } }] }
    const labels: Record<string, string> = { '': 'Tags', '/es': 'Etiquetas' }
    const { fetch, calls } = drupal({
      [`GET ${at}/jsonapi/configurable_language/configurable_language`]: () => json({ data: ['en', 'es'].map((langcode) => ({ type: 'configurable_language--configurable_language', id: langcode, attributes: { drupal_internal__id: langcode } })) }),
      ...Object.fromEntries(Object.entries(labels).flatMap(([prefix, label]) => [
        [`GET ${at}${prefix}/jsonapi`, () => json(index(`${at}${prefix}`, types), 200, { 'Content-Language': prefix ? 'es' : 'en' })],
        [`GET ${at}${prefix}/jsonapi/entity_view_display/entity_view_display`, () => json(article)],
        [`GET ${at}${prefix}/jsonapi/field_config/field_config`, () => json({ data: [{ type: 'field_config--field_config', id: 'f1', attributes: { field_name: 'field_tags', label, settings: {} } }] })],
      ])),
    })
    const other = await load({ baseUrl: `${BASE_URL}${at}`, prefixes: { en: '', es: 'es' }, defaultLangcode: 'es' })
    try {
      vi.stubGlobal('fetch', fetch)
      vi.spyOn(console, 'log').mockImplementation(() => {})
      const contents = await compileOn(other)
      expect(contents).toContain('"node--article--default--view": () => import("./schemas/node--article--default--view.json")')
      expect(contents).toContain(`export const localized = {\n  "": {\n    "node--article--default--view": () => import("./schemas-unprefixed/node--article--default--view.json")`)
      const read = async (file: string) => JSON.parse(await readFile(join(other.options.buildDir, 'druxt', file), 'utf8'))
      expect((await read('schemas/node--article--default--view.json')).fields[0].label.text).toBe('Etiquetas')
      expect((await read('schemas-unprefixed/node--article--default--view.json')).fields[0].label.text).toBe('Tags')
      const config = calls.map((c) => c.url.slice(`${BASE_URL}${at}`.length).split('?')[0]!).filter((path) => path.includes('/field_config/'))
      expect(config.filter((path) => path.startsWith('/es/')).length).toBeGreaterThan(0)
      expect(config.filter((path) => path.startsWith('/jsonapi/')).length).toBeGreaterThan(0)
    } finally {
      await other.close()
    }
  })

  // The client takes a value that is a langcode for that language, so a build that names a language by its prefix can
  // read another one.
  it('builds a language under its own prefix when that prefix is another language\'s langcode', async () => {
    const at = `${root}/swapped`
    const types = ['node--article', 'entity_view_display--entity_view_display', 'field_config--field_config', 'configurable_language--configurable_language']
    const content = { field_tags: { type: 'entity_reference_label', label: 'above', weight: 0, settings: {} } }
    const article = { data: [{ ...display('node', 'article', 'default'), attributes: { ...display('node', 'article', 'default').attributes, content } }] }
    // English is served under /english, and French under /en.
    const labels: Record<string, string> = { '/english': 'Tags', '/en': 'French tags' }
    const { fetch } = drupal({
      [`GET ${at}/jsonapi`]: () => json(index(at, types), 200, { 'Content-Language': 'en' }),
      [`GET ${at}/jsonapi/configurable_language/configurable_language`]: () => json({ data: ['en', 'fr'].map((langcode) => ({ type: 'configurable_language--configurable_language', id: langcode, attributes: { drupal_internal__id: langcode } })) }),
      ...Object.fromEntries(Object.entries(labels).flatMap(([prefix, label]) => [
        [`GET ${at}${prefix}/jsonapi`, () => json(index(`${at}${prefix}`, types), 200, { 'Content-Language': prefix === '/en' ? 'fr' : 'en' })],
        [`GET ${at}${prefix}/jsonapi/entity_view_display/entity_view_display`, () => json(article)],
        [`GET ${at}${prefix}/jsonapi/field_config/field_config`, () => json({ data: [{ type: 'field_config--field_config', id: 'f1', attributes: { field_name: 'field_tags', label, settings: {} } }] })],
      ])),
    })
    const swapped = await load({ baseUrl: `${BASE_URL}${at}`, prefixes: { en: 'english', fr: 'en' }, defaultLangcode: 'en' })
    try {
      vi.stubGlobal('fetch', fetch)
      vi.spyOn(console, 'log').mockImplementation(() => {})
      const contents = await compileOn(swapped)
      expect(contents).toContain(`export const localized = {\n  "en": {\n    "node--article--default--view": () => import("./schemas/en/node--article--default--view.json")`)
      const read = async (file: string) => JSON.parse(await readFile(join(swapped.options.buildDir, 'druxt', file), 'utf8'))
      expect((await read('schemas/node--article--default--view.json')).fields[0].label.text).toBe('Tags')
      expect((await read('schemas/en/node--article--default--view.json')).fields[0].label.text).toBe('French tags')
    } finally {
      await swapped.close()
    }
  })

  // A site with one language, or a default language served with no prefix, reads as it always has: unprefixed.
  it('reads a site whose default language has no prefix with the same requests as before, all unprefixed', async () => {
    const at = `${root}/no-prefix`
    const types = ['node--page', 'entity_view_display--entity_view_display', 'field_config--field_config']
    const { fetch, calls } = drupal({
      [`GET ${at}/jsonapi`]: index(at, types),
      [`GET ${at}/jsonapi/entity_view_display/entity_view_display`]: () => json({ data: [display('node', 'page', 'default')] }),
      [`GET ${at}/jsonapi/field_config/field_config`]: () => json({ data: [] }),
    })
    const single = await load({ baseUrl: `${BASE_URL}${at}` })
    try {
      vi.stubGlobal('fetch', fetch)
      vi.spyOn(console, 'log').mockImplementation(() => {})
      await compileOn(single)
      // The requests a build of this site sent before the default language's prefix was read, in any order.
      expect(requested(calls).map((call) => call.replace(`${at}`, '')).sort()).toEqual([
        'GET /jsonapi',
        'GET /jsonapi',
        'GET /jsonapi/entity_view_display/entity_view_display?filter%5Bdrupal_internal__id%5D=node.page.default',
        'GET /jsonapi/entity_view_display/entity_view_display?sort=drupal_internal__id',
        'GET /jsonapi/field_config/field_config?filter%5Bentity_type%5D=node&filter%5Bbundle%5D=page',
      ])
    } finally {
      await single.close()
    }
  })
})

