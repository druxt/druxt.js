import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Schema } from '@druxt/schema/types'
import type { DruxtEntityModel } from '../../packages/entity/src/runtime/types'
import { buildFields } from '../../packages/entity/src/runtime/fields'

const load = (name: string) => JSON.parse(readFileSync(new URL(`../__fixtures__/schemas/${name}.json`, import.meta.url), 'utf8')) as Schema
const view = load('node--page--default--view')
const form = load('node--page--default--form')
const model = (attributes: Record<string, unknown>, relationships: DruxtEntityModel['relationships'] = {}): DruxtEntityModel => ({ type: 'node--page', attributes, relationships })

describe('buildFields()', () => {
  it('is undefined without a schema', () => {
    expect(buildFields({ model: model({}) })).toBeUndefined()
  })

  it('keeps a field with a value and drops an empty one', () => {
    const withEmpty = { ...view, fields: [...view.fields, { ...view.fields[0]!, id: 'field_empty' }] }
    const fields = buildFields({ model: model({ field_body: { value: 'Hello' }, field_empty: null }), schema: withEmpty, schemaType: 'view' })!
    expect(Object.keys(fields)).toEqual(['field_body'])
    expect(fields.field_body).toMatchObject({ id: 'field_body', relationship: false, value: { value: 'Hello' }, errors: [] })
    expect(fields.field_body!.schema).toMatchObject({ id: 'field_body', type: 'text_default', config: { mode: 'default' } })
  })

  it('drops a field of type null in a view, even with a value', () => {
    const fields = buildFields({ model: model({ field_body: 'a', links: ['a'] }), schema: view, schemaType: 'view' })!
    expect(fields).not.toHaveProperty('links')
  })

  it('drops a field of type null in a form', () => {
    const fields = buildFields({ model: model({}), schema: form, schemaType: 'form' })!
    expect(fields).not.toHaveProperty('translation')
  })

  it('keeps empty fields in a form', () => {
    const fields = buildFields({ model: model({}), schema: form, schemaType: 'form' })!
    expect(Object.keys(fields)).toContain('title')
    expect(fields.title!.value).toBeUndefined()
  })

  it('matches an error by its pointer', () => {
    const errors = [
      { source: { pointer: '/data/attributes/title' }, detail: 'Required' },
      { source: { pointer: '/data/relationships/uid/data' }, detail: 'Bad' },
      { source: { pointer: '/data/attributes/titles' }, detail: 'Other' },
    ]
    const fields = buildFields({ model: model({}), schema: form, schemaType: 'form', errors })!
    expect(fields.title!.errors).toEqual([errors[0]])
    expect(fields.uid!.errors).toEqual([errors[1]])
  })

  it('detects a relationship from the model in a view schema', () => {
    const relationships = { uid: { data: { type: 'user--user', id: 'a' } } }
    const schema = { ...view, fields: [{ ...view.fields[0]!, id: 'uid', type: 'entity_reference_label' }] }
    const fields = buildFields({ model: model({ uid: 'wrong' }, relationships), schema, schemaType: 'view' })!
    expect(fields.uid).toMatchObject({ relationship: true, value: relationships.uid })
  })

  it('detects a relationship from the storage target type', () => {
    const field = { ...view.fields[0]!, id: 'uid', settings: { ...view.fields[0]!.settings, storage: { target_type: 'user' } } }
    const fields = buildFields({ model: model({}), schema: { ...form, fields: [field] }, schemaType: 'form' })!
    expect(fields.uid).toMatchObject({ relationship: true, value: undefined })
  })

  it('leaves denied and missing targets out of a view\'s relationship, and drops a field left empty, but not a form\'s', () => {
    const tags = { ...view.fields[0]!, id: 'field_tags', type: 'entity_reference_label', settings: { ...view.fields[0]!.settings, storage: { target_type: 'taxonomy_term' } } }
    const author = { ...tags, id: 'uid' }
    const schema = { ...view, fields: [tags, author] }
    const value = model({}, {
      field_tags: { data: [{ type: 'taxonomy_term--tags', id: 'denied' }, { type: 'taxonomy_term--tags', id: 'kept' }, { type: 'taxonomy_term--tags', id: 'missing' }] },
      uid: { data: { type: 'user--user', id: 'gone' } },
    })
    const omitted = [{ type: 'taxonomy_term--tags', id: 'denied' }, { type: 'user--user', id: 'gone' }]
    const fields = buildFields({ model: value, schema, schemaType: 'view', omitted })!
    expect(fields.field_tags!.value).toEqual({ data: [{ type: 'taxonomy_term--tags', id: 'kept' }] })
    expect(fields).not.toHaveProperty('uid')
    // The model keeps them: a form saves what Drupal holds.
    expect((value.relationships.field_tags!.data as unknown[])).toHaveLength(3)
    expect(buildFields({ model: value, schema: { ...schema, config: { ...schema.config, schemaType: 'form' } }, schemaType: 'form', omitted })!.uid!.value).toEqual({ data: { type: 'user--user', id: 'gone' } })
  })

  it('passes the langcode', () => {
    const fields = buildFields({ model: model({ field_body: 'a' }), schema: view, schemaType: 'view', langcode: 'fr' })!
    expect(fields.field_body!.langcode).toBe('fr')
  })
})
