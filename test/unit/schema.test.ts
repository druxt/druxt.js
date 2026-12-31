// cspell:ignore Bdrupal Bentity Bbundle (percent-encoded brackets in the route keys)
import { describe, expect, it, vi } from 'vitest'
import { DruxtClient } from '../../packages/client/src'
import { DruxtSchema, revive } from '../../packages/schema/src/runtime/generator'
import { Schema } from '../../packages/schema/src/runtime/utils/schema'
import { BASE_URL, display, displays, drupal, index, json, requested } from './fake-drupal'
import { INHERITED_KEYS, UNKEPT_KEYS } from '../inherited'

const schemaFor = (types?: string[]) => {
  const { fetch, calls } = drupal({ 'GET /jsonapi': index('', types) })
  return { calls, druxtSchema: new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) }) }
}

// A plain Node script imports the generator by this subpath, so it must stay free of Nuxt's imports.
describe('@druxt/schema/generator', () => {
  it('is an entry point of the package, with no framework import in what it loads', async () => {
    const { readFileSync } = await import('node:fs')
    const read = (path: string) => readFileSync(new URL(`../../packages/schema/${path}`, import.meta.url), 'utf8')
    const { exports } = JSON.parse(read('package.json')) as { exports: Record<string, { source: string }> }
    expect(exports['./generator']?.source).toBe('./src/runtime/generator.ts')
    for (const file of ['src/runtime/generator.ts', 'src/runtime/utils/schema.ts', 'src/runtime/utils/schemaId.ts']) {
      expect(read(file)).not.toMatch(/from '(#imports|#app|nuxt|vue|h3|nitropack)[/']/)
    }
  })
})

describe('DruxtSchema', () => {
  it.each([
    ['no languages', {}, '/jsonapi/node/article'],
    ['a default language with no prefix', { prefixes: { en: '', es: 'es' }, defaultLangcode: 'en' }, '/jsonapi/node/article'],
    ['a default language with a prefix', { prefixes: { en: 'en', es: 'es' }, defaultLangcode: 'en' }, '/en/jsonapi/node/article'],
  ])('gives config.href as the default language\'s path of the resource type, for %s', async (_name, options, href) => {
    const article = display('node', 'article', 'default')
    const list = displays('view', [{ ...article, attributes: { ...article.attributes, content: { field_tags: { type: 'string', label: 'above', weight: 0, settings: {} } } } }])
    const at = (prefix: string) => ({
      [`GET ${prefix}/jsonapi`]: index(prefix, ['node--article', 'entity_view_display--entity_view_display', 'field_config--field_config']),
      [`GET ${prefix}/jsonapi/entity_view_display/entity_view_display`]: () => json(list),
      [`GET ${prefix}/jsonapi/field_config/field_config`]: () => json({ data: [] }),
    })
    const { fetch } = drupal({ ...at(''), ...at('/en') })
    const { schemas } = await new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {}, ...options }) }).get()
    expect(Object.values(schemas).map((schema) => (schema as unknown as { config: { href: string } }).config.href)).toEqual([href])
  })

  it('generates no schemas when the index does not list the display types', async () => {
    const { calls, druxtSchema } = schemaFor()
    expect((await druxtSchema.get()).schemas).toEqual({})
    expect(calls.map((call) => call.url)).toEqual([`${BASE_URL}/jsonapi`])
  })

  it('reads an unlisted configuration type as unavailable', async () => {
    const { calls, druxtSchema } = schemaFor()
    const schema = new Schema({ entityType: 'node', bundle: 'article' }, { druxtSchema })
    expect(await schema.getResources('field_config--field_config', {})).toBeUndefined()
    expect(calls.map((call) => call.url)).toEqual([`${BASE_URL}/jsonapi`])
  })

  // The client refuses an empty base URL too, so the generator is given a client here.
  it('needs a base URL, with a client of its own or one it is given', () => {
    const { druxtSchema } = schemaFor()
    expect(() => new DruxtSchema('')).toThrow('The \'baseUrl\' parameter is required.')
    expect(() => new DruxtSchema('', { druxtClient: druxtSchema.druxt })).toThrow('The \'baseUrl\' parameter is required.')
    expect(new DruxtSchema(BASE_URL)).toBeInstanceOf(DruxtSchema)
  })

  it('reads the displays again after a read that failed, and does not keep the failure', async () => {
    let down = true
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--article', 'entity_view_display--entity_view_display']),
      'GET /jsonapi/entity_view_display/entity_view_display': () => (down ? json({ errors: [{ status: '500', title: 'Internal Server Error' }] }, 500) : json(displays('view', [display('node', 'article', 'default')]))),
    })
    const druxtSchema = new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) })
    await expect(druxtSchema.getDisplayIds()).rejects.toThrow('500')
    down = false
    expect([...(await druxtSchema.getDisplayIds())]).toEqual(['node--article--default--view'])
  })
})

describe('Schema', () => {
  const preloaded = { type: 'entity_view_display--entity_view_display', id: 'd1', attributes: { status: true, content: {} } }

  it('keeps a preloaded resource under its resource type', () => {
    const { druxtSchema } = schemaFor()
    const schema = new Schema({ entityType: 'node', bundle: 'page' }, { druxtSchema, data: preloaded })
    expect(schema.data).toStrictEqual({ 'entity_view_display--entity_view_display': preloaded })
    expect(new Schema({ entityType: 'node', bundle: 'page' }, { druxtSchema }).data).toStrictEqual({})
  })

  it('answers a preloaded resource before it asks Drupal', async () => {
    const { calls, druxtSchema } = schemaFor(['node--page', 'entity_view_display--entity_view_display'])
    const schema = new Schema({ entityType: 'node', bundle: 'page' }, { druxtSchema, data: preloaded })
    expect(await schema.getResources('entity_view_display--entity_view_display', { 'filter[drupal_internal__id]': 'node.page.default' })).toBe(preloaded)
    expect(calls).toEqual([])
  })
})

describe('DruxtSchema.getSchemaById()', () => {
  const site = (filter?: Array<string | RegExp>) => {
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['node--article', 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display', 'field_config--field_config']),
      'GET /jsonapi/entity_view_display/entity_view_display?sort=drupal_internal__id': displays('view', [display('node', 'article', 'default', true), display('node', 'article', 'teaser', false)]),
      'GET /jsonapi/entity_form_display/entity_form_display?sort=drupal_internal__id': displays('form', []),
      'GET /jsonapi/entity_view_display/entity_view_display?filter%5Bdrupal_internal__id%5D=node.article.default': displays('view', [display('node', 'article', 'default', true)]),
      // Drupal answers a filter that matches no display with an empty collection.
      'GET /jsonapi/entity_view_display/entity_view_display?filter%5Bdrupal_internal__id%5D=node.article.missing': { data: [] },
      'GET /jsonapi/field_config/field_config?filter%5Bentity_type%5D=node&filter%5Bbundle%5D=article': { data: [] },
    })
    return { calls, druxtSchema: new DruxtSchema(BASE_URL, { schema: { filter }, druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) }) }
  }

  it('generates a schema the build could have generated', async () => {
    const { druxtSchema } = site()
    const schema = await druxtSchema.getSchemaById('node--article--default--view')
    expect(schema && schema.id).toBe('node--article--default--view')
  })

  // 1.x answered `false` here (#836). A caller tests the answer before it reads `.schema`.
  it('getSchema() answers undefined for a mode the bundle has no display for', async () => {
    const { druxtSchema } = site()
    const index = await druxtSchema.druxt.getIndex()
    expect(await druxtSchema.getSchema({ entityType: 'node', bundle: 'article', mode: 'missing', ...index['node--article'] })).toBeUndefined()
    expect((await druxtSchema.getSchema({ entityType: 'node', bundle: 'article', mode: 'default', ...index['node--article'] }))?.schema?.id).toBe('node--article--default--view')
  })

  it('refuses an id the index cannot build, without asking Drupal', async () => {
    const { calls, druxtSchema } = site()
    expect(await druxtSchema.getSchemaById('node--page--default--view')).toBeUndefined()
    expect(await druxtSchema.getSchemaById('not an id')).toBeUndefined()
    expect(calls.map((c) => c.url)).toEqual([`${BASE_URL}/jsonapi`])
  })

  it('refuses an invented or disabled mode, reading the display list once', async () => {
    const { calls, druxtSchema } = site()
    expect(await druxtSchema.getSchemaById('node--article--card--view')).toBeUndefined()
    expect(await druxtSchema.getSchemaById('node--article--teaser--view')).toBeUndefined()
    expect(requested(calls).filter((r) => r.includes('sort=drupal_internal__id'))).toHaveLength(2)
  })

  it('refuses a display the build\'s filter excludes, without generating it', async () => {
    const { calls, druxtSchema } = site(['node--page'])
    expect(await druxtSchema.getSchemaById('node--article--default--view')).toBeUndefined()
    expect(requested(calls).filter((r) => r.includes('field_config'))).toEqual([])
  })

  // An environment variable gives the server its filter as one string.
  it('takes a filter that is one pattern, not a list, as a list of that pattern', async () => {
    expect((await site('node--article--default' as never).druxtSchema.getSchemaById('node--article--default--view'))?.id).toBe('node--article--default--view')
    expect(await site('node--page' as never).druxtSchema.getSchemaById('node--article--default--view')).toBeUndefined()
    expect(new DruxtSchema(BASE_URL, { schema: { filter: /--form$/ as never } }).options.schema.filter).toEqual([/--form$/])
  })

  it('records the ids of the displays the filter excluded, apart from the schemas it built', async () => {
    const { druxtSchema } = site(['node--article--default'])
    const { schemas, excluded } = await druxtSchema.get()
    // The default form display Drupal stores none of is synthesized.
    expect(Object.keys(schemas).sort()).toEqual(['node--article--default--form', 'node--article--default--view'])
    // The disabled teaser is not a display Drupal shows, so it is neither built nor excluded.
    expect(excluded).toEqual([])
    const { excluded: all } = await site(['node--page']).druxtSchema.get()
    expect(all.sort()).toEqual(['node--article--default--form', 'node--article--default--view'])
  })

  it('reads the display collections once across get() and getSchemaById()', async () => {
    const { calls, druxtSchema } = site()
    await druxtSchema.get()
    await druxtSchema.getSchemaById('node--article--default--view')
    expect(requested(calls).filter((r) => r.includes('sort=drupal_internal__id'))).toHaveLength(2)
  })
})

describe('view schemas', () => {
  const q = (params: Record<string, string>) => new URLSearchParams(params).toString()
  const recipe = {
    ...display('node', 'recipe', 'full', true),
    attributes: {
      ...display('node', 'recipe', 'full', true).attributes,
      content: {
        field_tags: { type: 'entity_reference_label', label: 'above', weight: 1, settings: { link: true }, third_party_settings: {} },
        field_difficulty: { type: 'list_default', label: 'inline', weight: 2, settings: {}, third_party_settings: {} },
      },
      third_party_settings: { layout_builder: { enabled: true, allow_custom: false } },
    },
  }
  const storage = {
    data: [
      { type: 'field_storage_config--field_storage_config', id: 's1', attributes: { field_name: 'field_tags', type: 'entity_reference', cardinality: -1, settings: { target_type: 'taxonomy_term' } } },
      { type: 'field_storage_config--field_storage_config', id: 's2', attributes: { field_name: 'field_difficulty', type: 'list_string', cardinality: 1, settings: { allowed_values: { easy: 'Easy', hard: 'Hard' }, allowed_values_function: '' } } },
    ],
  }
  const site = (types = ['node--recipe', 'node--article', 'entity_view_display--entity_view_display', 'field_config--field_config', 'field_storage_config--field_storage_config']) => {
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', types),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ sort: 'drupal_internal__id' })]: displays('view', [recipe, display('node', 'article', 'default', true)]),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ 'filter[drupal_internal__id]': 'node.recipe.full' })]: displays('view', [recipe]),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ 'filter[drupal_internal__id]': 'node.article.default' })]: displays('view', [display('node', 'article', 'default', true)]),
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': 'node', 'filter[bundle]': 'recipe' })]: { data: [] },
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': 'node', 'filter[bundle]': 'article' })]: { data: [] },
      ['GET /jsonapi/field_storage_config/field_storage_config?' + q({ 'filter[entity_type]': 'node' })]: storage,
    })
    return { calls, druxtSchema: new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) }) }
  }

  it('carry the field storage settings and cardinality, as form schemas do', async () => {
    const { druxtSchema } = site()
    const { schemas } = await druxtSchema.get()
    const fields = Object.fromEntries(schemas['node--recipe--full--view']!.fields.map((field) => [field.id, field]))
    expect(fields.field_tags!.settings.storage).toEqual({ target_type: 'taxonomy_term' })
    expect(fields.field_tags!.cardinality).toBe(-1)
    expect(fields.field_difficulty!.settings.storage!.allowed_values).toEqual({ easy: 'Easy', hard: 'Hard' })
    expect(fields.field_difficulty!.cardinality).toBe(1)
  })

  it('carry the display\'s third-party settings, such as Layout Builder\'s', async () => {
    const { druxtSchema } = site()
    const { schemas } = await druxtSchema.get()
    expect(schemas['node--recipe--full--view']!.config.thirdPartySettings).toEqual({ layout_builder: { enabled: true, allow_custom: false } })
    expect(schemas['node--article--default--view']!.config.thirdPartySettings).toEqual({})
  })

  it('read the field storage once per entity type, however many bundles', async () => {
    const { calls, druxtSchema } = site()
    await druxtSchema.get()
    expect(requested(calls).filter((r) => r.includes('field_storage_config'))).toHaveLength(1)
  })

  it('carry each field\'s translatable flag, from its field config, else a base field override, else true', async () => {
    const view = {
      ...display('node', 'article', 'default', true),
      attributes: { ...display('node', 'article', 'default', true).attributes, content: Object.fromEntries(['field_tags', 'field_body', 'title', 'created'].map((id, weight) => [id, { type: 'string', label: 'above', weight, settings: {} }])) },
    }
    const config = (field_name: string, translatable: boolean) => ({ type: 'field_config--field_config', id: field_name, attributes: { field_name, translatable, label: field_name, settings: {} } })
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--article', 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display', 'field_config--field_config', 'base_field_override--base_field_override']),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ sort: 'drupal_internal__id' })]: displays('view', [view]),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ 'filter[drupal_internal__id]': 'node.article.default' })]: displays('view', [view]),
      ['GET /jsonapi/entity_form_display/entity_form_display?' + q({ sort: 'drupal_internal__id' })]: displays('form', []),
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': 'node', 'filter[bundle]': 'article' })]: { data: [config('field_tags', false), config('field_body', true)] },
      ['GET /jsonapi/base_field_override/base_field_override?' + q({ 'filter[entity_type]': 'node', 'filter[bundle]': 'article' })]: { data: [
        { type: 'base_field_override--base_field_override', id: 'o1', attributes: { field_name: 'created', translatable: false } },
        // The bundle labels its title, as Umami's recipe does with "Recipe Name".
        { type: 'base_field_override--base_field_override', id: 'o2', attributes: { field_name: 'title', label: 'Article name', description: 'The headline.', required: true, translatable: true } },
      ] },
    })
    const { schemas } = await new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) }).get()
    const flags = Object.fromEntries(schemas['node--article--default--view']!.fields.map((field) => [field.id, field.settings.translatable]))
    expect(flags).toEqual({ field_tags: false, field_body: true, title: true, created: false })
    // The override's label, description and required flag reach the base field; a field with no override keeps none.
    const title = schemas['node--article--default--view']!.fields.find((field) => field.id === 'title')!
    expect([title.label.text, title.description, title.required]).toEqual(['Article name', 'The headline.', true])
    expect(schemas['node--article--default--view']!.fields.find((field) => field.id === 'created')!.label.text).toBeNull()
  })

  it('warns once per type when Drupal omits the base field overrides for the reader, and labels nothing from them', async () => {
    const view = {
      ...display('node', 'article', 'default', true),
      attributes: { ...display('node', 'article', 'default', true).attributes, content: { title: { type: 'string', label: 'above', weight: 0, settings: {} } } },
    }
    const omitted = { data: [], meta: { omitted: { detail: 'Some resources have been omitted because of insufficient authorization.', links: {} } } }
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--article', 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display', 'field_config--field_config', 'base_field_override--base_field_override']),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ sort: 'drupal_internal__id' })]: displays('view', [view]),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ 'filter[drupal_internal__id]': 'node.article.default' })]: displays('view', [view]),
      ['GET /jsonapi/entity_form_display/entity_form_display?' + q({ sort: 'drupal_internal__id' })]: displays('form', []),
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': 'node', 'filter[bundle]': 'article' })]: { data: [] },
      ['GET /jsonapi/base_field_override/base_field_override?' + q({ 'filter[entity_type]': 'node', 'filter[bundle]': 'article' })]: omitted,
    })
    const warn = vi.fn()
    const client = new DruxtClient(BASE_URL, { fetch, cache: {} })
    client.log = { ...client.log, warn } as never
    const { schemas } = await new DruxtSchema(BASE_URL, { druxtClient: client }).get()
    expect(schemas['node--article--default--view']!.fields[0]!.label.text).toBeNull()
    const warnings = warn.mock.calls.map(([message]) => String(message)).filter((message) => message.startsWith('DRUXT_E02002'))
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('node--article')
    expect(warnings[0]).toContain('administer node fields')
    expect(warnings[0]).toContain('DRUXT_BUILD_CLIENT_ID and DRUXT_BUILD_CLIENT_SECRET')
  })

  it('still build, with no storage, when Drupal does not list field storage', async () => {
    const { druxtSchema } = site(['node--recipe', 'node--article', 'entity_view_display--entity_view_display', 'field_config--field_config'])
    const { schemas } = await druxtSchema.get()
    const tags = schemas['node--recipe--full--view']!.fields.find((field) => field.id === 'field_tags')!
    expect(tags.settings.storage).toBeUndefined()
    expect(tags.cardinality).toBeUndefined()
  })
})

describe('DruxtSchema under a language prefix', () => {
  it('reads the displays and the field config under the prefix, in the language Drupal answers there', async () => {
    const q = (params: Record<string, string>) => new URLSearchParams(params).toString()
    const field = (label: string) => ({ data: [{ type: 'field_config--field_config', id: 'f1', attributes: { field_name: 'field_tags', label, settings: {} } }] })
    const article = { ...display('node', 'article', 'default', true), attributes: { ...display('node', 'article', 'default', true).attributes, content: { field_tags: { type: 'entity_reference_label', label: 'above', weight: 0, settings: {} } } } }
    const routes = (prefix: string, label: string) => ({
      [`GET ${prefix}/jsonapi`]: index(prefix, ['node--article', 'entity_view_display--entity_view_display', 'field_config--field_config']),
      [`GET ${prefix}/jsonapi/entity_view_display/entity_view_display?` + q({ sort: 'drupal_internal__id' })]: displays('view', [article]),
      [`GET ${prefix}/jsonapi/entity_view_display/entity_view_display?` + q({ 'filter[drupal_internal__id]': 'node.article.default' })]: displays('view', [article]),
      [`GET ${prefix}/jsonapi/field_config/field_config?` + q({ 'filter[entity_type]': 'node', 'filter[bundle]': 'article' })]: field(label),
    })
    const { fetch, calls } = drupal({ ...routes('', 'Tags'), ...routes('/es', 'Etiquetas') })
    const druxtClient = new DruxtClient(BASE_URL, { fetch, cache: {} })
    const es = new DruxtSchema(BASE_URL, { druxtClient, prefix: 'es' })
    const { schemas } = await es.get()
    expect(schemas['node--article--default--view']!.fields[0]!.label.text).toBe('Etiquetas')
    expect(await es.getSchemaById('node--article--default--view')).toMatchObject({ fields: [{ label: { text: 'Etiquetas' } }] })
    expect(requested(calls).every((r) => r.startsWith('GET /es/jsonapi'))).toBe(true)
    const { schemas: base } = await new DruxtSchema(BASE_URL, { druxtClient }).get()
    expect(base['node--article--default--view']!.fields[0]!.label.text).toBe('Tags')
  })

  // druxt-schema 0.13.0 read a language's labels for `getSchemaById(id, { langcode })` under the prefix the site
  // serves that language at, which needn't be its langcode.
  it('reads a langcode\'s schema under the prefix the site serves the language at, for getSchemaById()', async () => {
    const q = (params: Record<string, string>) => new URLSearchParams(params).toString()
    const field = (label: string) => ({ data: [{ type: 'field_config--field_config', id: 'f1', attributes: { field_name: 'field_prep_time', label, settings: {} } }] })
    const recipe = { ...display('node', 'recipe', 'default', true), attributes: { ...display('node', 'recipe', 'default', true).attributes, content: { field_prep_time: { type: 'number_integer', label: 'above', weight: 0, settings: {} } } } }
    const routes = (prefix: string, label: string) => ({
      [`GET ${prefix}/jsonapi`]: index(prefix, ['node--recipe', 'entity_view_display--entity_view_display', 'field_config--field_config']),
      [`GET ${prefix}/jsonapi/entity_view_display/entity_view_display?` + q({ sort: 'drupal_internal__id' })]: displays('view', [recipe]),
      [`GET ${prefix}/jsonapi/entity_view_display/entity_view_display?` + q({ 'filter[drupal_internal__id]': 'node.recipe.default' })]: displays('view', [recipe]),
      [`GET ${prefix}/jsonapi/field_config/field_config?` + q({ 'filter[entity_type]': 'node', 'filter[bundle]': 'recipe' })]: field(label),
    })
    const { fetch, calls } = drupal({ ...routes('', 'Preparation time'), ...routes('/spanish', 'Tiempo de preparación') })
    const druxtSchema = new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {}, prefixes: { en: '', es: 'spanish' } }) })
    expect(await druxtSchema.getSchemaById('node--recipe--default--view', { langcode: 'es' })).toMatchObject({ fields: [{ label: { text: 'Tiempo de preparación' } }] })
    expect(requested(calls).every((r) => r.startsWith('GET /spanish/jsonapi'))).toBe(true)
    calls.length = 0
    expect(await druxtSchema.getSchemaById('node--recipe--default--view')).toMatchObject({ fields: [{ label: { text: 'Preparation time' } }] })
    expect(await druxtSchema.getSchemaById('node--recipe--default--view', { langcode: 'en' })).toMatchObject({ fields: [{ label: { text: 'Preparation time' } }] })
    expect(requested(calls).filter((r) => r.startsWith('GET /spanish'))).toEqual([])
  })
})

// 1.x's labels.test, "the labels of a language without a prefix, when the default language has one": with Spanish the
// default under /es, English, served with no prefix, read its own labels unprefixed. The default language read none.
describe('DruxtSchema.getSchemaById(), for a language served with no prefix that is not the default', () => {
  it('reads that language unprefixed, and the default language under its own prefix', async () => {
    const q = (params: Record<string, string>) => new URLSearchParams(params).toString()
    const field = (label: string, description: string | null) => ({ data: [
      { type: 'field_config--field_config', id: 'f1', attributes: { field_name: 'field_preparation_time', label, description, settings: {} } },
      { type: 'field_config--field_config', id: 'f2', attributes: { field_name: 'field_difficulty', label: 'Difficulty', description: null, settings: {} } },
    ] })
    const content = { field_preparation_time: { type: 'number_integer', label: 'above', weight: 0, settings: {} }, field_difficulty: { type: 'string', label: 'above', weight: 1, settings: {} } }
    const recipe = { ...display('node', 'recipe', 'default', true), attributes: { ...display('node', 'recipe', 'default', true).attributes, content } }
    const routes = (prefix: string, label: string, description: string | null) => ({
      [`GET ${prefix}/jsonapi`]: index(prefix, ['node--recipe', 'entity_view_display--entity_view_display', 'field_config--field_config']),
      [`GET ${prefix}/jsonapi/entity_view_display/entity_view_display?` + q({ sort: 'drupal_internal__id' })]: displays('view', [recipe]),
      [`GET ${prefix}/jsonapi/entity_view_display/entity_view_display?` + q({ 'filter[drupal_internal__id]': 'node.recipe.default' })]: displays('view', [recipe]),
      [`GET ${prefix}/jsonapi/field_config/field_config?` + q({ 'filter[entity_type]': 'node', 'filter[bundle]': 'recipe' })]: field(label, description),
    })
    const { fetch, calls } = drupal({ ...routes('', 'Preparation time', 'Minutes to prepare'), ...routes('/es', 'Tiempo de preparación', 'Minutes to prepare') })
    const druxtSchema = new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {}, prefixes: { en: '', es: 'es' }, defaultLangcode: 'es' }) })
    const label = (schema: unknown, id: string) => (schema as { fields: Array<{ id: string, label: { text: string }, description?: string | null }> }).fields.find((f) => f.id === id)
    const ID = 'node--recipe--default--view'

    const english = await druxtSchema.getSchemaById(ID, { langcode: 'en' })
    expect(label(english, 'field_preparation_time')).toMatchObject({ label: { text: 'Preparation time' }, description: 'Minutes to prepare' })
    expect(label(english, 'field_difficulty')).toMatchObject({ label: { text: 'Difficulty' } })
    expect(requested(calls).filter((r) => r.startsWith('GET /es/'))).toEqual([])

    // The default language reads under its own prefix, asked by its langcode or with none, and never unprefixed.
    calls.length = 0
    expect(label(await druxtSchema.getSchemaById(ID, { langcode: 'es' }), 'field_preparation_time')).toMatchObject({ label: { text: 'Tiempo de preparación' } })
    expect(label(await druxtSchema.getSchemaById(ID), 'field_preparation_time')).toMatchObject({ label: { text: 'Tiempo de preparación' } })
    expect(requested(calls).length).toBeGreaterThan(0)
    expect(requested(calls).filter((r) => !r.startsWith('GET /es/'))).toEqual([])
  })
})

describe('revive()', () => {
  it('rebuilds a serialized RegExp, and leaves a plain string alone', () => {
    const round = revive(String(/^node--.*--teaser/i))
    expect(round).toEqual(/^node--.*--teaser/i)
    expect(revive('/node')).toBe('/node')
    expect(revive('node--page')).toBe('node--page')
    const regex = /a/
    expect(revive(regex)).toBe(regex)
  })
})

describe('a bundle with no stored view display', () => {
  const q = (params: Record<string, string>) => new URLSearchParams(params).toString()
  // A vocabulary made in the UI: no display of its own, while another vocabulary has one.
  const site = () => {
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['taxonomy_term--tags', 'taxonomy_term--topics', 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display', 'field_config--field_config', 'field_storage_config--field_storage_config']),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ sort: 'drupal_internal__id' })]: displays('view', [display('taxonomy_term', 'tags', 'default', true)]),
      ['GET /jsonapi/entity_form_display/entity_form_display?' + q({ sort: 'drupal_internal__id' })]: displays('form', []),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ 'filter[drupal_internal__id]': 'taxonomy_term.topics.default' })]: displays('view', []),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ 'filter[drupal_internal__id]': 'taxonomy_term.tags.default' })]: displays('view', [display('taxonomy_term', 'tags', 'default', true)]),
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': 'taxonomy_term', 'filter[bundle]': 'topics' })]: {
        data: [
          { type: 'field_config--field_config', id: 'f1', attributes: { field_name: 'field_icon', field_type: 'image', label: 'Icon', required: false, settings: {} } },
          { type: 'field_config--field_config', id: 'f2', attributes: { field_name: 'field_related', field_type: 'entity_reference', label: 'Related', required: false, settings: {} } },
          { type: 'field_config--field_config', id: 'f3', attributes: { field_name: 'field_custom', field_type: 'some_contrib_type', label: 'Custom', required: false, settings: {} } },
        ],
      },
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': 'taxonomy_term', 'filter[bundle]': 'tags' })]: { data: [] },
      ['GET /jsonapi/field_storage_config/field_storage_config?' + q({ 'filter[entity_type]': 'taxonomy_term' })]: {
        data: [{ type: 'field_storage_config--field_storage_config', id: 's1', attributes: { field_name: 'field_related', cardinality: -1, settings: { target_type: 'taxonomy_term' } } }],
      },
    })
    return { calls, druxtSchema: new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) }) }
  }

  it('gets a default display synthesized from its fields, in field order, each with its type\'s default formatter', async () => {
    const { druxtSchema } = site()
    const schema = await druxtSchema.getSchemaById('taxonomy_term--topics--default--view')
    expect(schema?.synthesized).toBe(true)
    expect(schema?.fields.map((field) => [field.id, field.type, field.label])).toEqual([
      ['description', 'text_default', { text: 'Description', position: 'hidden' }],
      ['field_icon', 'image', { text: 'Icon', position: 'above' }],
      ['field_related', 'entity_reference_label', { text: 'Related', position: 'above' }],
    ])
    expect(schema?.fields[2]).toMatchObject({ cardinality: -1, settings: { storage: { target_type: 'taxonomy_term' } } })
  })

  it('never synthesizes over a stored display, nor for another mode', async () => {
    const { druxtSchema } = site()
    expect((await druxtSchema.getSchemaById('taxonomy_term--tags--default--view'))?.synthesized).toBeUndefined()
    expect(await druxtSchema.getSchemaById('taxonomy_term--topics--teaser--view')).toBeUndefined()
    // Neither vocabulary stores a form display, so both get one synthesized.
    expect(Object.keys((await druxtSchema.get()).schemas).sort()).toEqual(['taxonomy_term--tags--default--form', 'taxonomy_term--tags--default--view', 'taxonomy_term--topics--default--form', 'taxonomy_term--topics--default--view'])
  })

  // Drupal can omit a display without naming a permission, as an access module's refusal does.
  it('synthesizes no display of a kind Drupal omitted some of, as the bundle may store one', async () => {
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['taxonomy_term--topics', 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display', 'field_config--field_config', 'field_storage_config--field_storage_config']),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ sort: 'drupal_internal__id' })]: {
        ...displays('view', []),
        meta: { omitted: { detail: 'Some resources have been omitted because of insufficient authorization.', links: {
          'item--a': { href: `${BASE_URL}/jsonapi/entity_view_display/entity_view_display/a1`, meta: { rel: 'item', detail: 'The current user is not allowed to GET the selected resource.' } },
        } } },
      },
      ['GET /jsonapi/entity_form_display/entity_form_display?' + q({ sort: 'drupal_internal__id' })]: displays('form', []),
    })
    const druxtClient = new DruxtClient(BASE_URL, { fetch, cache: {} })
    const warn = vi.fn()
    druxtClient.log = { ...druxtClient.log, warn } as typeof druxtClient.log
    expect([...(await new DruxtSchema(BASE_URL, { druxtClient }).getDisplayIds())]).toEqual(['taxonomy_term--topics--default--form'])
    const omitted = warn.mock.calls.map(([message]) => String(message)).filter((message) => message.startsWith('DRUXT_E02003: Drupal omitted some of the view displays'))
    expect(omitted).toHaveLength(1)
    expect(omitted[0]).toContain('DRUXT_BUILD_CLIENT_ID and DRUXT_BUILD_CLIENT_SECRET')
  })

  it('leaves a display it could not generate out of the schemas, so every id listed has a schema', async () => {
    const generate = Schema.prototype.generate
    const spy = vi.spyOn(Schema.prototype, 'generate').mockImplementation(function (this: Schema) {
      return this.id.endsWith('--form') ? Promise.resolve(false) : generate.call(this)
    } as never)
    try {
      const { schemas } = await site().druxtSchema.get()
      expect(Object.keys(schemas).sort()).toEqual(['taxonomy_term--tags--default--view', 'taxonomy_term--topics--default--view'])
      expect(Object.values(schemas).every(Boolean)).toBe(true)
    } finally {
      spy.mockRestore()
    }
  })
})

// Drupal Canvas 1.12.0 answers 500 to every page of a config collection after the first.
describe('a Drupal that fails past the first page of the displays', () => {
  const q = (params: Record<string, string>) => new URLSearchParams(params).toString()
  const path = '/jsonapi/entity_view_display/entity_view_display'
  const paged = (data: ReturnType<typeof display>[], next: boolean) => ({
    ...displays('view', data),
    links: { self: { href: `${BASE_URL}${path}` }, ...(next ? { next: { href: `${BASE_URL}${path}?${q({ sort: 'drupal_internal__id', 'page[offset]': '50' })}` } } : {}) },
  })
  const broken = () => json({ errors: [{ status: '500', title: 'Internal Server Error' }] }, 500)
  const site = (firstPage: 'ok' | 'fails', bigBundle = false) => {
    // What Drupal answers by the request's filters: an entity type whose displays fit one page, one with more, read
    // by bundle, and an empty collection for a type with no displays, as the display type itself is.
    const answers: Record<string, () => object> = {
      '': () => paged([display('media', 'image', 'default')], true),
      media: () => paged([display('media', 'image', 'default')], false),
      node: () => paged([display('node', 'article', 'default')], true),
      'node/article': () => paged([display('node', 'article', 'default'), display('node', 'article', 'teaser')], false),
      'node/page': () => paged([display('node', 'page', 'default')], bigBundle),
    }
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['node--article', 'node--page', 'media--image', 'entity_view_display--entity_view_display']),
      [`GET ${path}`]: ({ url }) => {
        const params = new URL(url).searchParams
        const filters = [params.get('filter[targetEntityType]'), params.get('filter[bundle]')].filter(Boolean).join('/')
        if (params.has('page[offset]') || (firstPage === 'fails' && !filters)) return broken()
        return json((answers[filters] || (() => paged([], false)))())
      },
    })
    return { calls, druxtSchema: new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) }) }
  }

  it('reads the displays again by entity type, and by bundle for a type with more than a page', async () => {
    const { druxtSchema, calls } = site('ok')
    expect([...(await druxtSchema.getDisplayIds())].sort()).toEqual([
      'media--image--default--view',
      'node--article--default--view',
      'node--article--teaser--view',
      'node--page--default--view',
    ])
    // After the failed page, no request asks for a page offset.
    const after = requested(calls).slice(requested(calls).findIndex((request) => request.includes('offset')) + 1)
    expect(after.filter((request) => request.includes('offset'))).toEqual([])
  })

  it('fails, and leaves no display out, when one bundle has more than a page of displays', async () => {
    await expect(site('ok', true).druxtSchema.getDisplayIds()).rejects.toThrow('500')
  })

  it('still fails when the first page does, as a missing permission must be reported', async () => {
    await expect(site('fails').druxtSchema.getDisplayIds()).rejects.toThrow()
  })
})

describe('a bundle with more than a page of configuration', () => {
  const path = '/jsonapi/field_storage_config/field_storage_config'
  const names = ['field_a', 'field_b', 'field_c']
  // Two storages to a page. Any page asked for by its offset fails, as Drupal Canvas 1.12.0 answers one.
  const site = () => {
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['node--article', 'entity_view_display--entity_view_display', 'field_config--field_config', 'field_storage_config--field_storage_config']),
      'GET /jsonapi/entity_view_display/entity_view_display': () => json({ data: [{ ...display('node', 'article', 'default', true), attributes: { ...display('node', 'article', 'default', true).attributes, content: Object.fromEntries(names.map((name, weight) => [name, { type: 'string', label: 'above', weight, settings: {} }])) } }] }),
      'GET /jsonapi/field_config/field_config': () => json({ data: names.map((name) => ({ type: 'field_config--field_config', id: name, attributes: { drupal_internal__id: `node.article.${name}`, field_name: name, field_type: 'string', label: name, settings: {} } })) }),
      [`GET ${path}`]: ({ url }) => {
        const params = new URL(url).searchParams
        if (params.has('page[offset]')) return json({ errors: [{ status: '500', title: 'Internal Server Error' }] }, 500)
        const after = params.get('filter[after][condition][value]') ?? ''
        const rest = names.map((name) => `node.${name}`).filter((id) => id > after)
        return json({
          data: rest.slice(0, 2).map((id) => ({ type: 'field_storage_config--field_storage_config', id, attributes: { drupal_internal__id: id, field_name: id.split('.')[1], cardinality: 3, settings: { max_length: 255 } } })),
          links: rest.length > 2 ? { next: { href: `${BASE_URL}${path}?page%5Boffset%5D=2` } } : {},
        })
      },
    })
    return { calls, druxtSchema: new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) }) }
  }

  it('reads every page of it, each by the id it starts after, so no field loses its storage', async () => {
    const { calls, druxtSchema } = site()
    const schema = await druxtSchema.getSchema({ entityType: 'node', bundle: 'article' })
    expect(schema!.schema!.fields.map((field) => [field.id, field.cardinality, field.settings.storage])).toEqual(names.map((name) => [name, 3, { max_length: 255 }]))
    const pages = requested(calls).filter((request) => request.includes(path)).map((request) => new URLSearchParams(request.split('?')[1]))
    expect(pages.map((params) => params.get('filter[after][condition][value]'))).toEqual([null, null, 'node.field_b'])
    expect(pages.every((params) => params.get('filter[entity_type]') === 'node')).toBe(true)
  })

  it('asks once for configuration that fits a page', async () => {
    const { calls, druxtSchema } = site()
    await druxtSchema.getSchema({ entityType: 'node', bundle: 'article' })
    expect(requested(calls).filter((request) => request.includes('/field_config/'))).toHaveLength(1)
  })

  // Drupal leaves out what the reader may not see, and still links the next page. Such a page has no id to go on from.
  describe('with a page whose every storage Drupal omits for the reader', () => {
    const all = ['field_a', 'field_b', 'field_c', 'field_d', 'field_e']
    const shown = ['field_a', 'field_b', 'field_e']
    const hidden = (offsets: 'answered' | 'refused') => {
      const { fetch, calls } = drupal({
        'GET /jsonapi': index('', ['node--article', 'entity_view_display--entity_view_display', 'field_config--field_config', 'field_storage_config--field_storage_config']),
        'GET /jsonapi/entity_view_display/entity_view_display': () => json({ data: [{ ...display('node', 'article', 'default', true), attributes: { ...display('node', 'article', 'default', true).attributes, content: Object.fromEntries(shown.map((name, weight) => [name, { type: 'string', label: 'above', weight, settings: {} }])) } }] }),
        'GET /jsonapi/field_config/field_config': () => json({ data: shown.map((name) => ({ type: 'field_config--field_config', id: name, attributes: { drupal_internal__id: `node.article.${name}`, field_name: name, field_type: 'string', label: name, settings: {} } })) }),
        [`GET ${path}`]: ({ url }) => {
          const params = new URL(url).searchParams
          const offset = Number(params.get('page[offset]') || 0)
          if (offset && offsets === 'refused') return json({ errors: [{ status: '500', title: 'Internal Server Error' }] }, 500)
          const after = params.get('filter[after][condition][value]') ?? ''
          const rest = all.map((name) => `node.${name}`).filter((id) => id > after).slice(offset)
          return json({
            data: rest.slice(0, 2).filter((id) => shown.includes(id.split('.')[1]!)).map((id) => ({ type: 'field_storage_config--field_storage_config', id, attributes: { drupal_internal__id: id, field_name: id.split('.')[1], cardinality: 3, settings: { max_length: 255 } } })),
            links: rest.length > 2 ? { next: { href: `${BASE_URL}${path}?page%5Boffset%5D=${offset + 2}` } } : {},
          })
        },
      })
      return { calls, druxtSchema: new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) }) }
    }

    it('reads on by the offset of that page\'s next link, then by id again', async () => {
      const { calls, druxtSchema } = hidden('answered')
      const schema = await druxtSchema.getSchema({ entityType: 'node', bundle: 'article' })
      expect(schema!.schema!.fields.map((field) => [field.id, field.cardinality])).toEqual(shown.map((name) => [name, 3]))
      const pages = requested(calls).filter((request) => request.includes(path)).map((request) => new URLSearchParams(request.split('?')[1]))
      expect(pages.map((params) => [params.get('filter[after][condition][value]'), params.get('page[offset]')])).toEqual([[null, null], [null, null], ['node.field_b', null], ['node.field_b', '2']])
    })

    it('fails when Drupal refuses a page by its offset, so no schema comes from part of the storages', async () => {
      await expect(hidden('refused').druxtSchema.getSchema({ entityType: 'node', bundle: 'article' })).rejects.toThrow('500')
    })
  })
})

describe('a form display with a moderation state', () => {
  const q = (params: Record<string, string>) => new URLSearchParams(params).toString()
  const form = { ...display('node', 'article', 'default', true), type: 'entity_form_display--entity_form_display', attributes: { ...display('node', 'article', 'default', true).attributes, content: { moderation_state: { type: 'moderation_state_default', weight: 0, settings: {} } } } }
  const workflow = { type: 'workflow--workflow', id: 'w1', attributes: { drupal_internal__id: 'editorial', type: 'content_moderation', type_settings: { states: { draft: { label: 'Draft' } }, transitions: {}, entity_types: { node: ['article'] }, default_moderation_state: 'draft' } } }
  const site = (workflows: object) => {
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--article', 'entity_form_display--entity_form_display', 'field_config--field_config', 'field_storage_config--field_storage_config', 'workflow--workflow']),
      ['GET /jsonapi/entity_form_display/entity_form_display?' + q({ 'filter[drupal_internal__id]': 'node.article.default' })]: { data: [form] },
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': 'node', 'filter[bundle]': 'article' })]: { data: [] },
      ['GET /jsonapi/field_storage_config/field_storage_config?' + q({ 'filter[entity_type]': 'node' })]: { data: [] },
      'GET /jsonapi/workflow/workflow': workflows,
    })
    return new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) })
  }

  it('carries the workflow that moderates the bundle, read with the build\'s credentials', async () => {
    const schema = await site({ data: [workflow] }).getSchema({ entityType: 'node', bundle: 'article', schemaType: 'form', resourceType: 'node--article' })
    expect(schema!.schema!.fields[0]!.settings.workflow).toEqual(workflow.attributes.type_settings)
  })

  it('leaves the build user\'s own permitted transitions out of the copy', async () => {
    const own = { ...workflow, attributes: { ...workflow.attributes, type_settings: { ...workflow.attributes.type_settings, permitted_transitions: ['publish'] } } }
    const schema = await site({ data: [own] }).getSchema({ entityType: 'node', bundle: 'article', schemaType: 'form', resourceType: 'node--article' })
    expect(schema!.schema!.fields[0]!.settings.workflow).toEqual(workflow.attributes.type_settings)
  })

  it('carries none when the build cannot read the workflow, and logs why with DRUXT_E04007', async () => {
    const warnings: string[] = []
    const druxtSchema = site({ data: [] })
    druxtSchema.druxt.log = { ...druxtSchema.druxt.log, warn: (message: string) => warnings.push(message) } as typeof druxtSchema.druxt.log
    const schema = await druxtSchema.getSchema({ entityType: 'node', bundle: 'article', schemaType: 'form', resourceType: 'node--article' })
    expect(schema!.schema!.fields[0]!.settings.workflow).toBeUndefined()
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toMatch(/^DRUXT_E04007: .*node--article/)
    expect(warnings[0]).toContain('"administer workflows"')
    // The variables the build reads, `DRUXT_BUILD_CLIENT_ID` and `DRUXT_BUILD_CLIENT_SECRET`.
    expect(warnings[0]).toContain('DRUXT_BUILD_CLIENT_ID and DRUXT_BUILD_CLIENT_SECRET')
    expect(warnings[0]).not.toContain('DRUXT_BUILD_AUTH_')
  })
})

describe('an entity type with no stored display at all', () => {
  const q = (params: Record<string, string>) => new URLSearchParams(params).toString()
  const site = () => {
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['taxonomy_term--tags', 'user--user', 'oauth2_token--access_token', 'path_alias--path_alias', 'field_config--field_config', 'field_storage_config--field_storage_config', 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display']),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ sort: 'drupal_internal__id' })]: displays('view', []),
      ['GET /jsonapi/entity_form_display/entity_form_display?' + q({ sort: 'drupal_internal__id' })]: displays('form', []),
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': 'taxonomy_term', 'filter[bundle]': 'tags' })]: {
        data: [{ type: 'field_config--field_config', id: 'f1', attributes: { field_name: 'field_colour', field_type: 'list_string', label: 'Colour', required: true, settings: {} } }],
      },
      ['GET /jsonapi/field_storage_config/field_storage_config?' + q({ 'filter[entity_type]': 'taxonomy_term' })]: { data: [] },
    })
    return new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) })
  }

  it('gives a synthesized base field the bundle\'s override of it, and its public name', async () => {
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['taxonomy_term--tags', 'field_config--field_config', 'field_storage_config--field_storage_config', 'base_field_override--base_field_override', 'entity_form_display--entity_form_display']),
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': 'taxonomy_term', 'filter[bundle]': 'tags' })]: { data: [] },
      ['GET /jsonapi/field_storage_config/field_storage_config?' + q({ 'filter[entity_type]': 'taxonomy_term' })]: { data: [] },
      ['GET /jsonapi/base_field_override/base_field_override?' + q({ 'filter[entity_type]': 'taxonomy_term', 'filter[bundle]': 'tags' })]: {
        data: [{ type: 'base_field_override--base_field_override', id: 'o1', attributes: { field_name: 'name', label: 'Tag', description: 'One word.', required: true, translatable: false } }],
      },
    })
    const generator = new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) })
    const { schema } = (await generator.getSchema({
      entityType: 'taxonomy_term',
      bundle: 'tags',
      schemaType: 'form',
      synthesized: true,
      resourceFields: { name: { publicName: 'title' }, description: { publicName: 'description' } } as never,
    }))!
    expect(schema!.fields.map((field) => [field.id, field.label.text, field.description, field.required, field.settings.translatable])).toEqual([
      ['title', 'Tag', 'One word.', true, false],
      ['description', 'Description', null, false, true],
    ])
  })

  it('synthesizes none for a type the site names in druxt.schema.withoutPages', async () => {
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['taxonomy_term--tags', 'field_config--field_config', 'field_storage_config--field_storage_config', 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display']),
      ['GET /jsonapi/entity_view_display/entity_view_display?' + q({ sort: 'drupal_internal__id' })]: displays('view', []),
      ['GET /jsonapi/entity_form_display/entity_form_display?' + q({ sort: 'drupal_internal__id' })]: displays('form', []),
    })
    const generator = new DruxtSchema(BASE_URL, { schema: { withoutPages: ['taxonomy_term'] }, druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) })
    expect(Object.keys((await generator.get()).schemas)).toEqual([])
  })

  it('synthesizes a bundle\'s view and form displays from the index, and none for a type with no bundles or no pages', async () => {
    const { schemas } = await site().get()
    expect(Object.keys(schemas).sort()).toEqual(['taxonomy_term--tags--default--form', 'taxonomy_term--tags--default--view'])
    expect(schemas['taxonomy_term--tags--default--view']!.fields.map((field) => [field.id, field.type])).toEqual([['description', 'text_default'], ['field_colour', 'list_default']])
    const form = schemas['taxonomy_term--tags--default--form']!
    expect(form.synthesized).toBe(true)
    expect(form.fields.map((field) => [field.id, field.type, field.label.text, field.required])).toEqual([
      ['name', 'string_textfield', 'Name', true],
      ['description', 'text_textarea', 'Description', false],
      ['field_colour', 'options_select', 'Colour', true],
    ])
  })
})

// A field, a field type and an entity type are Drupal's own names. Any of them can be named after a member every
// object inherits, such as `constructor`.
describe.each(INHERITED_KEYS)('a schema with the name %s', (name) => {
  const q = (params: Record<string, string>) => new URLSearchParams(params).toString()
  const generatorFor = (routes: Parameters<typeof drupal>[0]) => {
    const { fetch, calls } = drupal(routes)
    return { calls, druxtSchema: new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) }) }
  }
  // A map cannot keep a field under two of the names, so such a field is in no schema.
  const kept = !UNKEPT_KEYS.includes(name)
  // A display's content with a field of that name before the title. `Object.fromEntries()` makes each key the
  // object's own, `__proto__` too, and Drupal's JSON answer is read the same way.
  const content = Object.fromEntries([[name, { type: 'string', label: 'above', weight: 0, settings: {} }], ['title', { type: 'string', label: 'hidden', weight: 1, settings: {} }]])
  const types = ['node--article', 'entity_view_display--entity_view_display', 'entity_form_display--entity_form_display', 'field_config--field_config', 'field_storage_config--field_storage_config']

  it.each(['view', 'form'] as const)('lists a field of that name in a %s schema under its own name, when the resource config has no other', async (schemaType) => {
    const shown = { ...display('node', 'article', 'default', true), attributes: { ...display('node', 'article', 'default', true).attributes, content } }
    const { druxtSchema } = generatorFor({
      'GET /jsonapi': index('', types),
      [`GET /jsonapi/entity_${schemaType}_display/entity_${schemaType}_display?${q({ 'filter[drupal_internal__id]': 'node.article.default' })}`]: displays(schemaType, [shown]),
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': 'node', 'filter[bundle]': 'article' })]: { data: [] },
      ['GET /jsonapi/field_storage_config/field_storage_config?' + q({ 'filter[entity_type]': 'node' })]: { data: [] },
    })
    // JSON:API Extras lists the title alone, under another public name.
    const schema = await druxtSchema.getSchema({ entityType: 'node', bundle: 'article', schemaType, resourceType: 'node--article', resourceFields: { title: { publicName: 'heading' } } as never })
    expect(schema!.schema!.fields.map((field) => field.id)).toEqual(kept ? [name, 'heading'] : ['heading'])
    expect(Object.getPrototypeOf(schema!.fields)).toBe(Object.prototype)
  })

  it('finds no workflow for an entity type of that name which no workflow moderates', async () => {
    const form = { ...display(name, 'article', 'default', true), type: 'entity_form_display--entity_form_display', attributes: { ...display(name, 'article', 'default', true).attributes, content: { moderation_state: { type: 'moderation_state_default', weight: 0, settings: {} } } } }
    const workflow = { type: 'workflow--workflow', id: 'w1', attributes: { drupal_internal__id: 'editorial', type: 'content_moderation', type_settings: { states: {}, transitions: {}, entity_types: { node: ['article'] } } } }
    const { druxtSchema } = generatorFor({
      'GET /jsonapi': index('', [...types, 'workflow--workflow']),
      ['GET /jsonapi/entity_form_display/entity_form_display?' + q({ 'filter[drupal_internal__id]': `${name}.article.default` })]: { data: [form] },
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': name, 'filter[bundle]': 'article' })]: { data: [] },
      ['GET /jsonapi/field_storage_config/field_storage_config?' + q({ 'filter[entity_type]': name })]: { data: [] },
      'GET /jsonapi/workflow/workflow': { data: [workflow] },
    })
    druxtSchema.druxt.log = { ...druxtSchema.druxt.log, warn: () => {} } as typeof druxtSchema.druxt.log
    const schema = await druxtSchema.getSchema({ entityType: name, bundle: 'article', schemaType: 'form', resourceType: `${name}--article` })
    expect(schema!.schema!.fields.map((field) => [field.id, field.settings.workflow])).toEqual([['moderation_state', undefined]])
  })

  it('synthesizes a display for an entity type of that name from its own fields, and leaves out a field type of that name', async () => {
    const { druxtSchema } = generatorFor({
      'GET /jsonapi': index('', types),
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': name, 'filter[bundle]': 'tags' })]: {
        data: [
          { type: 'field_config--field_config', id: 'f1', attributes: { field_name: 'field_icon', field_type: 'image', label: 'Icon', required: false, settings: {} } },
          { type: 'field_config--field_config', id: 'f2', attributes: { field_name: 'field_custom', field_type: name, label: 'Custom', required: false, settings: {} } },
        ],
      },
      ['GET /jsonapi/field_storage_config/field_storage_config?' + q({ 'filter[entity_type]': name })]: { data: [] },
    })
    for (const schemaType of ['view', 'form'] as const) {
      const schema = await druxtSchema.getSchema({ entityType: name, bundle: 'tags', schemaType, synthesized: true })
      expect(schema!.schema!.fields.map((field) => [field.id, field.type])).toEqual([['field_icon', schemaType === 'view' ? 'image' : 'image_image']])
    }
  })

  it('reads the displays of an entity type of that name by its type, when Drupal fails past the first page', async () => {
    const path = '/jsonapi/entity_view_display/entity_view_display'
    const paged = (data: ReturnType<typeof display>[], next: boolean) => ({
      ...displays('view', data),
      links: { self: { href: `${BASE_URL}${path}` }, ...(next ? { next: { href: `${BASE_URL}${path}?${q({ sort: 'drupal_internal__id', 'page[offset]': '50' })}` } } : {}) },
    })
    const { druxtSchema } = generatorFor({
      'GET /jsonapi': index('', [`${name}--page`, 'node--article', 'entity_view_display--entity_view_display']),
      [`GET ${path}`]: ({ url }) => {
        const params = new URL(url).searchParams
        if (params.has('page[offset]')) return json({ errors: [{ status: '500', title: 'Internal Server Error' }] }, 500)
        const type = params.get('filter[targetEntityType]')
        return json(type === null ? paged([display('node', 'article', 'default')], true) : paged(type === name ? [display(name, 'page', 'default')] : type === 'node' ? [display('node', 'article', 'default')] : [], false))
      },
    })
    expect([...(await druxtSchema.getDisplayIds())].sort()).toEqual([`${name}--page--default--view`, 'node--article--default--view'].sort())
  })

  it('reads a preloaded resource of that type as its own, and none it was not given', async () => {
    const { druxtSchema, calls } = generatorFor({ 'GET /jsonapi': index() })
    const preloaded = { type: name, id: 'x', attributes: {} }
    const given = new Schema({ entityType: 'node', bundle: 'article' }, { druxtSchema, data: preloaded })
    expect(Object.getPrototypeOf(given.data)).toBe(Object.prototype)
    expect(await given.getResources(name, {})).toBe(kept ? preloaded : undefined)
    expect(await new Schema({ entityType: 'node', bundle: 'article' }, { druxtSchema }).getResources(name, {})).toBeUndefined()
    expect(calls.map((call) => call.url)).toEqual([`${BASE_URL}/jsonapi`])
  })
})
