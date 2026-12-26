import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadNuxt } from 'nuxt/kit'
import type { Nuxt, NuxtTemplate } from 'nuxt/schema'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { readFile } from 'node:fs/promises'
import { BASE_URL, display, drupal, index, json } from './fake-drupal'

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

/** The schema template's contents, as a build compiles it. */
const compile = async (): Promise<string> => {
  const template = nuxt.options.build.templates.find((t: NuxtTemplate) => t.filename === 'druxt/schemas.mjs')!
  nuxt.options._prepare = false
  try {
    return await template.getContents!({ nuxt, app: nuxt.apps.default!, options: {} } as never)
  } finally {
    nuxt.options._prepare = true
  }
}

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

describe('the schema template, on a site with languages', () => {
  let multilingual: Nuxt
  afterAll(async () => {
    await multilingual?.close()
  })

  // English unprefixed, the default, and Spanish under /es, where Drupal translates the article's tags label. The page's
  // config has nothing translated. At a base URL of its own, as the build's client and its index are kept per backend.
  const root = '/multilingual'
  const site = (langcodes = ['en', 'es'], prefixes = ['', '/es'], at = root) => {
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
    expect(contents).toContain(`export const localized = {\n  "es": {\n    "node--article--default--view": () => import('./schemas/es/node--article--default--view.json')`)
    // The page's config is the same in Spanish, so the default language's chunk serves it.
    expect(contents).not.toContain('./schemas/es/node--page--default--view.json')
    const spanish = JSON.parse(await readFile(join(multilingual.options.buildDir, 'druxt/schemas/es/node--article--default--view.json'), 'utf8'))
    expect(spanish.fields[0].label.text).toBe('Etiquetas')
    // The default language is read once, unprefixed: nothing under its own prefix.
    expect(calls.map((c) => c.url.slice(`${BASE_URL}${root}`.length)).filter((path) => path.startsWith('/en/'))).toEqual([])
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
      expect(contents).toContain(`export const localized = {\n  "es": {\n    "node--article--default--view": () => import('./schemas/es/node--article--default--view.json')`)
      expect(contents).not.toContain('__proto__')
      expect(calls.map((c) => c.url.slice(`${BASE_URL}${root}/proto`.length)).filter((path) => path.startsWith('/__proto__/'))).toEqual([])
    } finally {
      await proto.close()
    }
  })
})
