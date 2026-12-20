import axios from 'axios'
import { DruxtSchema } from '../../src'
import { Schema } from '../../src/utils/schema'

jest.mock('axios')

const baseURL = 'https://example.com'
const options = { axios }

let druxtSchema

describe('Schema', () => {
  beforeEach(async () => {
    druxtSchema = new DruxtSchema(baseURL, options)
  })

  test('a disabled display has no schema', async () => {
    for (const schemaType of ['view', 'form']) {
      const data = {
        type: `entity_${schemaType}_display--entity_${schemaType}_display`,
        attributes: { status: false },
      }
      const schema = new Schema(
        { entityType: 'node', bundle: 'page', schemaType },
        { druxtSchema, data },
      )
      expect(await schema.generate()).toBe(false)
    }
  })

  test('generate:view', async () => {
    const config = {
      entityType: 'node',
      bundle: 'page',
    }

    const schema = new Schema(config, { druxtSchema })
    const result = await schema.generate()

    expect(result).toHaveProperty('id')
    expect(result).toHaveProperty('resourceType')

    expect(result.config).toHaveProperty('entityType')
    expect(result.config).toHaveProperty('bundle')
    expect(result.config).toHaveProperty('mode')
    expect(result.config).toHaveProperty('schemaType')

    expect(result.fields[0]).toHaveProperty('id')
    expect(result.fields[0]).toHaveProperty('description')
    expect(result.fields[0]).toHaveProperty('label.text')
    expect(result.fields[0]).toHaveProperty('label.position')
    expect(result.fields[0]).toHaveProperty('required')
    expect(result.fields[0]).toHaveProperty('type')
    expect(result.fields[0]).toHaveProperty('weight')
    expect(result.fields[0]).toHaveProperty('settings.config')
    expect(result.fields[0]).toHaveProperty('settings.display')
    expect(result.fields[0]).toHaveProperty('thirdPartySettings')
  })

  test('generate:form', async () => {
    const config = {
      entityType: 'node',
      bundle: 'page',
      schemaType: 'form',
    }

    const schema = new Schema(config, { druxtSchema })
    const result = await schema.generate()

    expect(result).toHaveProperty('id')
    expect(result).toHaveProperty('resourceType')

    expect(result.config).toHaveProperty('entityType')
    expect(result.config).toHaveProperty('bundle')
    expect(result.config).toHaveProperty('mode')
    expect(result.config).toHaveProperty('schemaType')

    expect(result.fields[0]).toHaveProperty('id')
    expect(result.fields[0]).toHaveProperty('description')
    expect(result.fields[0]).toHaveProperty('label.text')
    expect(result.fields[0]).toHaveProperty('label.position')
    expect(result.fields[0]).toHaveProperty('required')
    expect(result.fields[0]).toHaveProperty('type')
    expect(result.fields[0]).toHaveProperty('weight')
    expect(result.fields[0]).toHaveProperty('settings.config')
    expect(result.fields[0]).toHaveProperty('settings.display')
    expect(result.fields[0]).toHaveProperty('thirdPartySettings')
  })

  test('filter', () => {
    const config = {
      entityType: 'node',
      bundle: 'page',
      filter: ['node--page--default--view'],
    }

    const nodePage = new Schema(config, { druxtSchema })
    expect(nodePage).not.toBe(false)

    config.filter = ['node--article--default--view']
    const nodeArticle = new Schema(config, { druxtSchema })
    expect(nodeArticle.isValid).toBe(false)
  })

  test('data', () => {
    const config = {
      entityType: 'node',
      bundle: 'page',
      filter: ['node--page--default--view'],
    }

    const schema = new Schema(config, {
      druxtSchema,
      data: { type: 'node--page' },
    })
    expect(schema.data).toStrictEqual({ 'node--page': { type: 'node--page' } })
  })

  test('getResources - cached per process', async () => {
    druxtSchema.druxt.getCollection = jest.fn(async () => ({ data: [] }))

    const config = { entityType: 'node', bundle: 'page' }
    const query = { 'filter[drupal_internal__id]': 'node.page.cache-test' }

    const schemaA = new Schema(config, { druxtSchema })
    await schemaA.getResources(
      'entity_view_display--entity_view_display',
      query,
    )
    expect(druxtSchema.druxt.getCollection).toHaveBeenCalledTimes(1)

    // A second Schema instance reuses the cached collection.
    const schemaB = new Schema(config, { druxtSchema })
    await schemaB.getResources(
      'entity_view_display--entity_view_display',
      query,
    )
    expect(druxtSchema.druxt.getCollection).toHaveBeenCalledTimes(1)

    // A different query is cached separately.
    await schemaB.getResources('entity_view_display--entity_view_display', {
      'filter[entity_type]': 'node',
    })
    expect(druxtSchema.druxt.getCollection).toHaveBeenCalledTimes(2)

    // Concurrent requests for one collection share a fetch.
    const concurrent = { 'filter[drupal_internal__id]': 'node.page.concurrent' }
    await Promise.all([
      schemaA.getResources('field_config--field_config', concurrent),
      schemaB.getResources('field_config--field_config', concurrent),
    ])
    expect(druxtSchema.druxt.getCollection).toHaveBeenCalledTimes(3)

    // Another client has its own cache.
    const otherSchema = {
      druxt: { getCollection: jest.fn(async () => ({ data: [] })) },
    }
    await new Schema(config, { druxtSchema: otherSchema }).getResources(
      'entity_view_display--entity_view_display',
      query,
    )
    expect(otherSchema.druxt.getCollection).toHaveBeenCalledTimes(1)
  })

  test('getResources - preloaded data wins', async () => {
    druxtSchema.druxt.getCollection = jest.fn(async () => ({ data: [] }))
    const preloaded = {
      type: 'entity_view_display--entity_view_display',
      data: [{ id: 'preloaded' }],
    }
    const schema = new Schema(
      { entityType: 'node', bundle: 'page' },
      { druxtSchema, data: preloaded },
    )

    expect(await schema.getResources(preloaded.type, {})).toStrictEqual(
      preloaded,
    )
    expect(druxtSchema.druxt.getCollection).toHaveBeenCalledTimes(0)
  })
})
