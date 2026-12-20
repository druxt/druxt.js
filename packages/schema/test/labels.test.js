import consola from 'consola'
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import { getLanguages } from 'druxt'
import { DruxtSchema } from '../src'
import { parseLabelsPath } from '../src/utils/hold'

// The languages Drupal has, for a site whose prefixes aren't in the options. The rest of druxt is real.
jest.mock('druxt', () => ({
  ...jest.requireActual('druxt'),
  getLanguages: jest.fn(),
}))

const baseUrl = 'https://example.com'

// Field config as Drupal serves it under each URL prefix, with config translations applied.
const fieldConfig = (labels) => [
  {
    data: Object.entries(labels).map(([id, [label, description]]) => {
      const [entity_type, bundle, field_name] = id.split('.')
      return {
        type: 'field_config--field_config',
        attributes: { entity_type, bundle, field_name, label, description },
      }
    }),
  },
]

const site = ({ prefixes, defaultLangcode, byPrefix, resourceFields = {} }) => {
  const schema = new DruxtSchema(baseUrl, { prefixes, defaultLangcode })
  const reads = []
  schema.druxt.getCollectionAll = jest.fn(async (type, query, langcode) => {
    const prefix = schema.druxt.urlPrefix(langcode)
    reads.push(prefix)
    if (!(prefix in byPrefix)) throw new Error(`404 at /${prefix}`)
    return fieldConfig(byPrefix[prefix])
  })
  schema.druxt.getIndex = jest.fn(async () => ({
    'node--recipe': { resourceFields },
  }))
  return { schema, reads }
}

const english = {
  'node.recipe.field_preparation_time': [
    'Preparation time',
    'Minutes to prepare',
  ],
  'node.recipe.field_difficulty': ['Difficulty', null],
}

// A Drupal that isn't read. The languages are then the prefixes in the options, as `getLanguages()` gives them.
// The tests of a site whose languages are read set their own answer.
const unread = async (druxt, { prefixes = {} } = {}) =>
  Object.entries(prefixes).map(([langcode, prefix]) => ({ langcode, prefix }))

describe('DruxtSchema.getLabels', () => {
  beforeEach(() => {
    getLanguages.mockReset()
    getLanguages.mockImplementation(unread)
  })

  test('gives the labels a language translates, by resource type and field', async () => {
    const { schema } = site({
      prefixes: { en: '', es: 'es' },
      byPrefix: {
        '': english,
        es: {
          'node.recipe.field_preparation_time': [
            'Tiempo de preparación',
            'Minutes to prepare',
          ],
          'node.recipe.field_difficulty': ['Difficulty', null],
        },
      },
    })

    expect(await schema.getLabels('es')).toStrictEqual({
      'node--recipe': {
        field_preparation_time: {
          label: 'Tiempo de preparación',
          description: 'Minutes to prepare',
        },
      },
    })
  })

  test("reads under the language URL prefix, which needn't be its langcode", async () => {
    const { schema, reads } = site({
      prefixes: { en: '', es: 'spanish' },
      byPrefix: {
        '': english,
        spanish: {
          'node.recipe.field_difficulty': ['Dificultad', 'Qué tan difícil'],
        },
      },
    })

    expect(await schema.getLabels('es')).toStrictEqual({
      'node--recipe': {
        field_difficulty: {
          label: 'Dificultad',
          description: 'Qué tan difícil',
        },
      },
    })
    expect(reads.sort()).toStrictEqual(['', 'spanish'])
  })

  test('keys a field by its public name, as the schema does', async () => {
    const { schema } = site({
      prefixes: { en: '', es: 'es' },
      byPrefix: {
        '': english,
        es: { 'node.recipe.field_difficulty': ['Dificultad', null] },
      },
      resourceFields: { field_difficulty: { publicName: 'difficulty' } },
    })

    expect(await schema.getLabels('es')).toStrictEqual({
      'node--recipe': {
        difficulty: { label: 'Dificultad', description: null },
      },
    })
  })

  test('nothing for a language served without a prefix, the default language', async () => {
    const { schema, reads } = site({
      prefixes: { en: '', es: 'es' },
      byPrefix: { '': english },
    })

    expect(await schema.getLabels('en')).toStrictEqual({})
    expect(reads).toStrictEqual([])
  })

  test('the labels of a language without a prefix, when the default language has one', async () => {
    // The schemas are built in Spanish, the default language, which Drupal serves under /es.
    const { schema, reads } = site({
      prefixes: { en: '', es: 'es' },
      defaultLangcode: 'es',
      byPrefix: {
        '': english,
        es: {
          'node.recipe.field_preparation_time': [
            'Tiempo de preparación',
            'Minutes to prepare',
          ],
          'node.recipe.field_difficulty': ['Difficulty', null],
        },
      },
    })

    expect(await schema.getLabels('en')).toStrictEqual({
      'node--recipe': {
        field_preparation_time: {
          label: 'Preparation time',
          description: 'Minutes to prepare',
        },
      },
    })

    reads.length = 0
    expect(await schema.getLabels('es')).toStrictEqual({})
    expect(reads).toStrictEqual([])
  })

  test('nothing for a language whose labels match the default language', async () => {
    const { schema } = site({
      prefixes: { en: 'en', es: 'es' },
      byPrefix: { '': english, en: english },
    })

    expect(await schema.getLabels('en')).toStrictEqual({})
  })

  test('false for a langcode the site does not have, without asking Drupal', async () => {
    const { schema, reads } = site({
      prefixes: { en: '', es: 'es' },
      byPrefix: { '': english },
    })

    expect(await schema.getLabels('fr')).toBe(false)
    expect(reads).toStrictEqual([])
  })

  test('reads field config by entity type and bundle when a page after the first fails', async () => {
    const config = {
      prefixes: { en: '', es: 'es' },
      byPrefix: {
        '': english,
        es: { 'node.recipe.field_difficulty': ['Dificultad', null] },
      },
    }
    const expected = await site(config).schema.getLabels('es')

    // Drupal Canvas 1.12.0 answers 500 to any page of a config collection after the first.
    const { schema } = site(config)
    const read = schema.druxt.getCollectionAll
    const filters = (query) =>
      decodeURIComponent(
        new DrupalJsonApiParams().initialize(query).getQueryString(),
      )
    const first = jest.fn(async () => ({
      data: [],
      links: {
        next: {
          href: `${baseUrl}/jsonapi/field_config/field_config?page[offset]=50`,
        },
      },
    }))
    schema.druxt.getCollection = first
    schema.druxt.getCollectionAll = jest.fn(async (type, query, langcode) => {
      if (!filters(query).includes('filter[bundle]=recipe'))
        throw Object.assign(new Error('500: Internal Server Error'), {
          response: { status: 500 },
        })
      return read(type, query, langcode)
    })

    expect(await schema.getLabels('es')).toStrictEqual(expected)
    expect(
      first.mock.calls.some(([, query]) =>
        filters(query).includes('filter[entity_type]=node'),
      ),
    ).toBe(true)
  })

  test("getAllLabels gives each language's labels by langcode", async () => {
    const { schema } = site({
      prefixes: { en: '', es: 'es' },
      byPrefix: {
        '': english,
        es: { 'node.recipe.field_difficulty': ['Dificultad', null] },
      },
    })

    expect(await schema.getAllLabels()).toStrictEqual({
      en: {},
      es: {
        'node--recipe': {
          field_difficulty: { label: 'Dificultad', description: null },
        },
      },
    })
  })

  test('getAllLabels leaves out a language whose labels cannot be read, with a warning, and gives the rest', async () => {
    // Drupal serves Spanish at /es. The French prefix is wrong, so nothing answers under it.
    const { schema } = site({
      prefixes: { en: '', es: 'es', fr: 'french' },
      byPrefix: {
        '': english,
        es: { 'node.recipe.field_difficulty': ['Dificultad', null] },
      },
    })
    // The first page fails under it too, which is the error the read throws.
    schema.druxt.getCollection = schema.druxt.getCollectionAll
    const warn = jest.spyOn(consola, 'warn').mockImplementation(() => {})

    expect(await schema.getAllLabels()).toStrictEqual({
      en: {},
      es: {
        'node--recipe': {
          field_difficulty: { label: 'Dificultad', description: null },
        },
      },
    })
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0][0]).toContain('"fr"')
    expect(warn.mock.calls[0][0]).toContain('404 at /french')
    warn.mockRestore()

    // Asked for by itself, the language still fails, as the caller then has its own answer to give.
    await expect(schema.getLabels('fr')).rejects.toThrow('404 at /french')
  })

  test('without the prefixes option, the prefixes are read from Drupal once, for the build', async () => {
    const { schema } = site({
      byPrefix: {
        '': english,
        es: { 'node.recipe.field_difficulty': ['Dificultad', null] },
      },
    })
    getLanguages.mockResolvedValue([
      { langcode: 'en', prefix: '', default: true },
      { langcode: 'es', prefix: 'es' },
    ])
    const build = {}

    expect(await schema.getAllLabels({ build })).toStrictEqual({
      en: {},
      es: {
        'node--recipe': {
          field_difficulty: { label: 'Dificultad', description: null },
        },
      },
    })
    expect(schema.druxt.options.prefixes).toStrictEqual({ en: '', es: 'es' })
    expect(getLanguages).toHaveBeenCalledTimes(1)
    expect(getLanguages).toHaveBeenCalledWith(schema.druxt, {
      endpoint: '/jsonapi',
      build,
    })
  })

  test('with the prefixes option, the languages are still read, and its prefixes go over them', async () => {
    const { schema, reads } = site({
      prefixes: { es: 'spanish' },
      byPrefix: {
        '': english,
        spanish: { 'node.recipe.field_difficulty': ['Dificultad', null] },
        fr: { 'node.recipe.field_difficulty': ['Challenge', null] },
      },
    })
    // The option names Spanish alone. Drupal has English and French too.
    getLanguages.mockResolvedValue([
      { langcode: 'en', prefix: '', default: true },
      { langcode: 'es', prefix: 'spanish' },
      { langcode: 'fr', prefix: 'fr' },
    ])

    expect(await schema.getAllLabels()).toStrictEqual({
      en: {},
      es: {
        'node--recipe': {
          field_difficulty: { label: 'Dificultad', description: null },
        },
      },
      fr: {
        'node--recipe': {
          field_difficulty: { label: 'Challenge', description: null },
        },
      },
    })
    expect(getLanguages).toHaveBeenCalledTimes(1)
    expect(getLanguages.mock.calls[0][1].prefixes).toStrictEqual({
      es: 'spanish',
    })
    expect(reads).toContain('fr')

    // One read for the generator, as the prefixes it has are then the site's.
    await schema.getLabels('fr')
    expect(getLanguages).toHaveBeenCalledTimes(1)
  })

  test('fails while no languages can be read, rather than call the language missing, and reads them again', async () => {
    const { schema } = site({
      byPrefix: {
        '': english,
        es: { 'node.recipe.field_difficulty': ['Dificultad', null] },
      },
    })
    // An unreachable Drupal reads as an empty list, which says nothing about Spanish, so the refresh fails and
    // the built labels are used. False would mean the site has no such language.
    getLanguages.mockReset()
    getLanguages.mockResolvedValueOnce([])
    await expect(schema.getLabels('es')).rejects.toThrow('languages')
    expect(schema.druxt.options.prefixes).toBe(undefined)

    getLanguages.mockResolvedValue([
      { langcode: 'en', prefix: '', default: true },
      { langcode: 'es', prefix: 'es' },
    ])
    expect(await schema.getLabels('es')).toStrictEqual({
      'node--recipe': {
        field_difficulty: { label: 'Dificultad', description: null },
      },
    })
    expect(await schema.getLabels('fr')).toBe(false)
    expect(getLanguages).toHaveBeenCalledTimes(2)
  })
})

describe('DruxtSchema.getSchemaById with a langcode', () => {
  const built = {
    id: 'node--recipe--default--view',
    resourceType: 'node--recipe',
    fields: [
      {
        id: 'field_difficulty',
        label: { text: 'Difficulty', position: 'above' },
        description: null,
      },
      {
        id: 'title',
        label: { text: 'Title', position: 'hidden' },
        description: null,
      },
    ],
  }
  const recipes = (config) => {
    const { schema } = site(config)
    schema.getDisplayIds = async () => new Set([built.id])
    schema.getSchema = jest.fn(async () => ({ schema: built }))
    return schema
  }
  const spanish = {
    prefixes: { en: '', es: 'es' },
    byPrefix: {
      '': english,
      es: { 'node.recipe.field_difficulty': ['Dificultad', null] },
    },
  }

  beforeEach(() => {
    getLanguages.mockReset()
    getLanguages.mockImplementation(unread)
  })

  test('gives the schema with the labels the language translates', async () => {
    const schema = recipes(spanish)

    expect(
      await schema.getSchemaById(built.id, { langcode: 'es' }),
    ).toStrictEqual({
      ...built,
      fields: [
        {
          id: 'field_difficulty',
          label: { text: 'Dificultad', position: 'above' },
          description: null,
        },
        built.fields[1],
      ],
    })
    // The built schema is left as it was.
    expect(built.fields[0].label.text).toBe('Difficulty')
  })

  test('reads the languages before it generates, so the schema and its labels share a default language', async () => {
    // Without the prefixes option, the default language's prefix is known once Drupal's languages are read.
    const { schema } = site({
      defaultLangcode: 'es',
      byPrefix: {
        '': english,
        es: { 'node.recipe.field_difficulty': ['Dificultad', null] },
      },
    })
    getLanguages.mockResolvedValue([
      { langcode: 'en', prefix: '', default: true },
      { langcode: 'es', prefix: 'es' },
    ])
    schema.getDisplayIds = async () => new Set([built.id])
    // Drupal gives the labels of the language whose prefix the schema is generated under.
    schema.getSchema = jest.fn(async () => {
      const text =
        schema.druxt.urlPrefix() === 'es' ? 'Dificultad' : 'Difficulty'
      return {
        schema: {
          ...built,
          fields: [
            { ...built.fields[0], label: { text, position: 'above' } },
            built.fields[1],
          ],
        },
      }
    })

    expect(
      (await schema.getSchemaById(built.id, { langcode: 'es' })).fields[0].label
        .text,
    ).toBe('Dificultad')
    expect(
      (await schema.getSchemaById(built.id, { langcode: 'en' })).fields[0].label
        .text,
    ).toBe('Difficulty')
  })

  test('gives the schema as built without a langcode, or in a language that translates none of its labels', async () => {
    const schema = recipes(spanish)

    expect(await schema.getSchemaById(built.id)).toBe(built)
    expect(await schema.getSchemaById(built.id, { langcode: 'en' })).toBe(built)
  })

  test('gives no schema for a language the site does not have', async () => {
    expect(
      await recipes(spanish).getSchemaById(built.id, { langcode: 'fr' }),
    ).toBe(false)
  })

  test('gives no schema for a labels path, which is not a schema ID', async () => {
    const schema = recipes(spanish)

    expect(await schema.getSchemaById('labels/es')).toBe(false)
    expect(schema.druxt.getCollectionAll).not.toHaveBeenCalled()
  })
})

describe('parseLabelsPath', () => {
  test('a labels ID gives its langcode', () => {
    expect(parseLabelsPath('labels/es')).toBe('es')
    expect(parseLabelsPath('labels/pt-br')).toBe('pt-br')
    // Drupal takes one to eight letters, then hyphenated parts of one to eight letters or digits.
    expect(parseLabelsPath('labels/x-demo')).toBe('x-demo')
    expect(parseLabelsPath('labels/zh-hans')).toBe('zh-hans')
  })

  test('anything else is not a labels ID', () => {
    for (const id of [
      'labels/',
      'labels/../es',
      'node--page--default--view',
      'es',
      'labels/es/x',
      'labels/abcdefghi',
      'labels/es-abcdefghi',
      'labels/es-',
    ]) {
      expect(parseLabelsPath(id)).toBe(false)
    }
  })
})
