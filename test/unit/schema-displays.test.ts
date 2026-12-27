// cspell:ignore Bdrupal Bentity Bbundle (percent-encoded brackets in the route keys)
// What the generator writes for a stored display, field by field.
//
// The first two groups read Drupal's Umami demo site, as the mock Drupal answers for it. Their values are the ones
// Druxt 1.x generated for the same displays, with what Druxt 2 adds to a field: `cardinality` and `settings.storage`
// in a view schema, and `settings.translatable` in both.
import { describe, expect, it } from 'vitest'
import { createMock } from 'decoupled-drupal-mock'
import umami from 'decoupled-drupal-mock-umami'
import { DruxtClient } from '../../packages/client/src'
import { DruxtSchema } from '../../packages/schema/src/runtime/generator'
import type { Schema, SchemaField } from '../../packages/schema/src/runtime/types'
import { BASE_URL, display, displays, drupal, index } from './fake-drupal'

// Umami, read once, at a base URL of its own: a client's index is kept for each backend. Its languages are English
// under `/en` and Spanish under `/es`.
const UMAMI = 'https://umami.test'
const site = createMock(umami(), { baseUrl: UMAMI })
const generator = new DruxtSchema(UMAMI, {
  druxtClient: new DruxtClient(UMAMI, { fetch: (url, init) => site.fetch(url, init), cache: {}, prefixes: { en: 'en', es: 'es' } }),
})

const generate = async (id: string): Promise<Schema> => {
  const schema = await generator.getSchemaById(id)
  if (!schema) throw new Error(`Umami has no display for ${id}.`)
  return schema
}
const fieldOf = (schema: Schema, id: string): SchemaField | undefined => schema.fields.find((field) => field.id === id)

describe('the schema of a stored view display', () => {
  const ID = 'node--recipe--default--view'

  it('names the display it was generated from', async () => {
    const { fields: _fields, config, ...schema } = await generate(ID)
    expect(schema).toEqual({ id: ID, resourceType: 'node--recipe', groups: [] })
    const { href, ...display } = config
    expect(display).toEqual({ entityType: 'node', bundle: 'recipe', mode: 'default', schemaType: 'view', filter: [], thirdPartySettings: {} })
    // The JSON:API index entry of the resource type is in the config too.
    expect(href).toBe('/jsonapi/node/recipe')
  })

  // Drupal stores a display's fields by name. The schema has them by weight.
  it('lists the fields in weight order, each with its formatter, its weight and where its label goes', async () => {
    expect((await generate(ID)).fields.map((field) => [field.id, field.type, field.weight, field.label.position])).toEqual([
      ['field_summary', 'text_default', 0, 'hidden'],
      ['field_recipe_category', 'entity_reference_label', 1, 'above'],
      ['field_tags', 'entity_reference_label', 2, 'above'],
      ['field_media_image', 'entity_reference_entity_view', 4, 'hidden'],
      ['field_preparation_time', 'number_integer', 5, 'above'],
      ['field_cooking_time', 'number_integer', 6, 'above'],
      ['field_number_of_servings', 'number_integer', 7, 'above'],
      ['field_difficulty', 'list_default', 8, 'above'],
      ['field_ingredients', 'string', 9, 'above'],
      ['field_recipe_instruction', 'text_default', 10, 'above'],
      ['links', null, 11, null],
    ])
  })

  it('gives each field its formatter\'s settings', async () => {
    expect(Object.fromEntries((await generate(ID)).fields.map((field) => [field.id, field.settings.display]))).toEqual({
      field_summary: [],
      field_recipe_category: { link: true },
      field_tags: { link: true },
      field_media_image: { view_mode: 'responsive_3x2', link: false },
      field_preparation_time: { thousand_separator: '', prefix_suffix: true },
      field_cooking_time: { thousand_separator: '', prefix_suffix: true },
      field_number_of_servings: { thousand_separator: '', prefix_suffix: true },
      field_difficulty: [],
      field_ingredients: { link_to_entity: false },
      field_recipe_instruction: [],
      links: [],
    })
  })

  it('gives a field the label, description, required flag and settings of its field config', async () => {
    expect(fieldOf(await generate(ID), 'field_preparation_time')).toEqual({
      id: 'field_preparation_time',
      description: '',
      label: { text: 'Preparation time', position: 'above' },
      cardinality: 1,
      required: true,
      type: 'number_integer',
      weight: 5,
      settings: {
        config: { min: 0, max: null, prefix: '', suffix: ' minutes' },
        display: { thousand_separator: '', prefix_suffix: true },
        storage: { unsigned: false, size: 'normal' },
        translatable: false,
      },
      thirdPartySettings: [],
    })
    expect((await generate(ID)).fields.map((field) => [field.id, field.label.text, field.required])).toEqual([
      ['field_summary', 'Summary', true],
      ['field_recipe_category', 'Recipe category', false],
      ['field_tags', 'Tags', false],
      ['field_media_image', 'Media Image', true],
      ['field_preparation_time', 'Preparation time', true],
      ['field_cooking_time', 'Cooking time', false],
      ['field_number_of_servings', 'Number of servings', true],
      ['field_difficulty', 'Difficulty', true],
      ['field_ingredients', 'Ingredients', false],
      ['field_recipe_instruction', 'Directions', true],
      ['links', null, false],
    ])
  })

  // The node links are in the display with a weight alone: Drupal renders them, and no formatter does.
  it('gives a field with no formatter a null type and label, and empty settings', async () => {
    expect(fieldOf(await generate(ID), 'links')).toEqual({
      id: 'links',
      description: null,
      label: { text: null, position: null },
      cardinality: null,
      required: false,
      type: null,
      weight: 11,
      settings: { config: {}, display: [], storage: {}, translatable: true },
      thirdPartySettings: [],
    })
  })
})

describe('the schema of a stored form display', () => {
  const ID = 'node--page--default--form'

  it('names the display it was generated from', async () => {
    const { fields: _fields, config, ...schema } = await generate(ID)
    expect(schema).toEqual({ id: ID, resourceType: 'node--page', groups: [] })
    const { href, ...display } = config
    expect(display).toEqual({ entityType: 'node', bundle: 'page', mode: 'default', schemaType: 'form', filter: [], thirdPartySettings: {} })
    expect(href).toBe('/jsonapi/node/page')
  })

  // Two fields of one weight stay in the order the display stores them.
  it('lists the fields in weight order, each with its widget and its weight, and no label position', async () => {
    expect((await generate(ID)).fields.map((field) => [field.id, field.type, field.weight, field.label.position])).toEqual([
      ['title', 'string_textfield', 0, null],
      ['uid', 'entity_reference_autocomplete', 1, null],
      ['created', 'datetime_timestamp', 2, null],
      ['langcode', 'language_select', 2, null],
      ['path', 'path', 5, null],
      ['field_body', 'text_textarea', 6, null],
      ['status', 'boolean_checkbox', 7, null],
      ['moderation_state', 'moderation_state_default', 8, null],
      ['translation', null, 10, null],
      ['body', 'text_textarea_with_summary', 26, null],
    ])
  })

  it('gives each field its widget\'s settings', async () => {
    expect(Object.fromEntries((await generate(ID)).fields.map((field) => [field.id, field.settings.display]))).toEqual({
      title: { size: 60, placeholder: '' },
      uid: { match_operator: 'CONTAINS', match_limit: 10, size: 60, placeholder: '' },
      created: [],
      langcode: { include_locked: true },
      path: [],
      field_body: { rows: 9, placeholder: '' },
      status: { display_label: true },
      moderation_state: [],
      translation: [],
      body: { rows: 9, summary_rows: 3, placeholder: '', show_summary: false },
    })
  })

  it('gives a field its field config and its storage, and a base field neither', async () => {
    const schema = await generate(ID)
    expect(fieldOf(schema, 'body')).toEqual({
      id: 'body',
      description: '',
      label: { text: 'Body', position: null },
      cardinality: 1,
      required: false,
      type: 'text_textarea_with_summary',
      weight: 26,
      settings: {
        config: { display_summary: true, required_summary: false, allowed_formats: [] },
        display: { rows: 9, summary_rows: 3, placeholder: '', show_summary: false },
        storage: [],
        translatable: true,
      },
      thirdPartySettings: [],
    })
    // The title is a base field: Drupal lists no field config and no field storage for it.
    expect(fieldOf(schema, 'title')).toEqual({
      id: 'title',
      description: null,
      label: { text: null, position: null },
      cardinality: null,
      required: false,
      type: 'string_textfield',
      weight: 0,
      settings: { config: {}, display: { size: 60, placeholder: '' }, storage: {}, translatable: true },
      thirdPartySettings: [],
    })
  })

  // The translation settings are in the display with a weight alone: Drupal's form shows them, and no widget does.
  it('gives a field with no widget a null type and label, and empty settings', async () => {
    expect(fieldOf(await generate(ID), 'translation')).toEqual({
      id: 'translation',
      description: null,
      label: { text: null, position: null },
      cardinality: null,
      required: false,
      type: null,
      weight: 10,
      settings: { config: {}, display: [], storage: {}, translatable: true },
      thirdPartySettings: [],
    })
  })
})

// Umami gives no field third-party settings, another public name or a missing weight, so this display is written here.
describe.each(['view', 'form'] as const)('a stored %s display', (schemaType) => {
  const q = (params: Record<string, string>) => new URLSearchParams(params).toString()
  const stored = {
    ...display('node', 'article', 'default', true),
    attributes: {
      ...display('node', 'article', 'default', true).attributes,
      content: {
        field_late: { type: 'string', label: 'above', weight: 1, settings: {}, third_party_settings: {} },
        field_unweighted: { type: 'string', label: 'above', settings: {}, third_party_settings: {} },
        field_early: { type: 'string', label: 'above', weight: -1, settings: {}, third_party_settings: { fences: { fences_field_tag: 'div' } } },
      },
    },
  }
  const generated = async (resourceFields?: Record<string, { publicName: string }>) => {
    const { fetch } = drupal({
      'GET /jsonapi': index('', ['node--article', `entity_${schemaType}_display--entity_${schemaType}_display`, 'field_config--field_config', 'field_storage_config--field_storage_config']),
      [`GET /jsonapi/entity_${schemaType}_display/entity_${schemaType}_display?${q({ 'filter[drupal_internal__id]': 'node.article.default' })}`]: displays(schemaType, [stored]),
      ['GET /jsonapi/field_config/field_config?' + q({ 'filter[entity_type]': 'node', 'filter[bundle]': 'article' })]: { data: [] },
      ['GET /jsonapi/field_storage_config/field_storage_config?' + q({ 'filter[entity_type]': 'node' })]: { data: [] },
    })
    const druxtSchema = new DruxtSchema(BASE_URL, { druxtClient: new DruxtClient(BASE_URL, { fetch, cache: {} }) })
    const schema = await druxtSchema.getSchema({ entityType: 'node', bundle: 'article', schemaType, resourceType: 'node--article', ...(resourceFields ? { resourceFields: resourceFields as never } : {}) })
    return schema!.schema!
  }

  it('carries each field\'s third-party settings from the display', async () => {
    const schema = await generated()
    expect(Object.fromEntries(schema.fields.map((field) => [field.id, field.thirdPartySettings]))).toEqual({
      field_early: { fences: { fences_field_tag: 'div' } },
      field_unweighted: {},
      field_late: {},
    })
  })

  it('sorts a field with no weight as weight 0', async () => {
    expect((await generated()).fields.map((field) => [field.id, field.weight])).toEqual([['field_early', -1], ['field_unweighted', null], ['field_late', 1]])
  })

  it('keys a field by the public name the JSON:API resource config gives it', async () => {
    const schema = await generated({ field_early: { publicName: 'summary' }, field_late: { publicName: 'field_late' } })
    expect(schema.fields.map((field) => field.id)).toEqual(['summary', 'field_unweighted', 'field_late'])
  })
})
