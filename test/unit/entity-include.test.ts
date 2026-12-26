import { describe, expect, it } from 'vitest'
import type { Schema, SchemaField } from '../../packages/schema/src/runtime/types'
import { displayInclude as planInclude, labelFields, targetTypes } from '../../packages/entity/src/runtime/utils/include'
import { INHERITED_KEYS } from '../inherited'

/** The plan, without its list of types, which one test checks on its own. */
const displayInclude = async (...args: Parameters<typeof planInclude>) => {
  const { types: _types, unknown: _unknown, ...plan } = await planInclude(...args)
  return plan
}

/** A field of a display schema, with its storage and field settings. */
const field = (id: string, type: string | null, storage?: Record<string, unknown>, config: Record<string, unknown> = {}, display: Record<string, unknown> = {}): SchemaField => ({
  id, type, label: { text: null, position: 'hidden' }, description: null, required: false, weight: 0, thirdPartySettings: {},
  settings: { config, display, ...(storage ? { storage } : {}) },
} as unknown as SchemaField)

const schema = (resourceType: string, fields: SchemaField[]): Schema => ({ id: `${resourceType}--default--view`, resourceType, fields, groups: [], config: { entityType: '', bundle: '', mode: 'default', schemaType: 'view', filter: [] } })

const bundles = (...names: string[]) => ({ handler_settings: { target_bundles: Object.fromEntries(names.map((name) => [name, name])) } })

describe('targetTypes()', () => {
  it('names each target bundle of the target entity type', () => {
    expect(targetTypes(field('field_tags', 'entity_reference_label', { target_type: 'taxonomy_term' }, bundles('tags', 'recipe_category')))).toEqual(['taxonomy_term--tags', 'taxonomy_term--recipe_category'])
  })

  it('names the one type of an entity type with no bundles', () => {
    expect(targetTypes(field('uid', 'entity_reference_label', { target_type: 'user' }))).toEqual(['user--user'])
    expect(targetTypes(field('field_image', 'image', { target_type: 'file' }))).toEqual(['file--file'])
  })

  it('names each type a dynamic entity reference allows, each with its own bundles', () => {
    const der = field('field_related', 'dynamic_entity_reference_label', { exclude_entity_types: false, entity_type_ids: { node: 'node', taxonomy_term: 'taxonomy_term' } }, { node: bundles('page'), taxonomy_term: bundles('tags') })
    expect(targetTypes(der)).toEqual(['node--page', 'taxonomy_term--tags'])
  })

  it('names none when the settings do not say, as for a base field in a view schema or bundles left open', () => {
    expect(targetTypes(field('uid', 'entity_reference_label'))).toBeUndefined()
    expect(targetTypes(field('field_any', 'entity_reference_label', { target_type: 'node' }))).toBeUndefined()
    expect(targetTypes(field('field_excluded', 'dynamic_entity_reference_label', { exclude_entity_types: true, entity_type_ids: { node: 'node' } }))).toBeUndefined()
  })
})

describe('labelFields()', () => {
  it('asks for the label, the path, and the internal id the path falls back to', () => {
    expect(labelFields('taxonomy_term--tags')).toEqual(['name', 'path', 'drupal_internal__tid'])
    expect(labelFields('user--user')).toEqual(['display_name', 'path', 'drupal_internal__uid'])
    expect(labelFields('file--file')).toEqual(['filename', 'path'])
  })
})

describe('displayInclude()', () => {
  const read = async () => undefined

  it('adds a same-type target\'s display fields at the depth boundary too, where its own references stop', async () => {
    const teaser = schema('node--page', [field('field_teaser', 'text_default'), field('field_more', 'entity_reference_entity_view', { target_type: 'node' }, bundles('page'), { view_mode: 'teaser' })])
    const read = async (type: string, mode: string) => (type === 'node--page' && mode === 'teaser' ? teaser : type === 'media--image' ? media : undefined)
    // Depth 1: the page's teaser of another page.
    const page = schema('node--page', [field('field_related', 'entity_reference_entity_view', { target_type: 'node' }, bundles('page'), { view_mode: 'teaser' })])
    const one = await displayInclude(page, { depth: 1, read, rootType: 'node--page' })
    expect(one.include).toEqual(['field_related'])
    expect(one.rootFields).toEqual(expect.arrayContaining(['field_teaser', 'field_more', 'title', 'path']))
    // Depth 2: the page, its media, and the media's teaser of a page.
    const media = schema('media--image', [field('field_page', 'entity_reference_entity_view', { target_type: 'node' }, bundles('page'), { view_mode: 'teaser' })])
    const withMedia = schema('node--page', [field('field_media', 'entity_reference_entity_view', { target_type: 'media' }, bundles('image'))])
    const two = await displayInclude(withMedia, { depth: 2, read, rootType: 'node--page' })
    expect(two.include).toEqual(['field_media', 'field_media.field_page'])
    expect(two.rootFields).toEqual(expect.arrayContaining(['field_teaser', 'field_more', 'title']))
  })

  it('adds a nested entity of the requested type\'s display fields to the requested type\'s fieldset', async () => {
    const page = schema('node--page', [field('field_related', 'entity_reference_entity_view', { target_type: 'node' }, bundles('page'), { view_mode: 'teaser' }), field('body', 'text_default')])
    const teaser = schema('node--page', [field('field_teaser', 'text_default'), field('links', null)])
    const result = await displayInclude(page, { depth: 2, read: async (_type, mode) => (mode === 'teaser' ? teaser : undefined), rootType: 'node--page' })
    expect(result.include).toEqual(['field_related'])
    expect(result.fields).toEqual({})
    expect(result.rootFields.sort()).toEqual(['drupal_internal__nid', 'field_teaser', 'path', 'title'])
  })

  it('leaves a field the requested type does not serve out of its own fieldset too', async () => {
    const page = schema('node--page', [field('field_related', 'entity_reference_entity_view', { target_type: 'node' }, bundles('page'), { view_mode: 'teaser' }), field('body', 'text_default')])
    const teaser = schema('node--page', [field('field_teaser', 'text_default'), field('links', null)])
    // Drupal answers 400 for a field in a sparse fieldset that the type does not serve.
    const disabled = async (type: string) => new Set(type === 'node--page' ? ['path'] : [])
    const result = await displayInclude(page, { depth: 2, read: async (_type, mode) => (mode === 'teaser' ? teaser : undefined), rootType: 'node--page', disabled })
    expect(result.rootFields).not.toContain('path')
    expect(result.rootFields.sort()).toEqual(['drupal_internal__nid', 'field_teaser', 'title'])
  })

  it('gives each target type of a mixed-type label its own sparse fieldset, under one include', async () => {
    const der = field('field_related', 'entity_reference_label', { exclude_entity_types: false, entity_type_ids: { node: 'node', taxonomy_term: 'taxonomy_term' } }, { node: bundles('page'), taxonomy_term: bundles('tags') })
    expect(await displayInclude(schema('node--recipe', [der]), { depth: 2, read, rootType: 'node--recipe' })).toEqual({
      include: ['field_related'],
      fields: { 'node--page': ['title', 'path', 'drupal_internal__nid'], 'taxonomy_term--tags': ['name', 'path', 'drupal_internal__tid'] },
      rootFields: [],
    })
  })

  it('never limits the requested type, or a type another reference needs whole', async () => {
    const related = field('field_related', 'entity_reference_label', { target_type: 'node' }, bundles('recipe', 'page'))
    const featured = field('field_featured', 'entity_reference_entity_view', { target_type: 'node' }, bundles('page'), { view_mode: 'teaser' })
    const result = await displayInclude(schema('node--recipe', [related, featured]), { depth: 1, read, rootType: 'node--recipe' })
    // A label of the requested type gives its fields to the requested resource's own fieldset instead.
    expect(result).toEqual({ include: ['field_related', 'field_featured'], fields: {}, rootFields: ['title', 'path', 'drupal_internal__nid'] })
  })

  it('includes a formatter Druxt does not know when its storage names a target, and skips a field with no formatter', async () => {
    const contrib = field('field_contrib', 'contrib_formatter', { target_type: 'user' })
    const plain = field('field_plain', 'contrib_formatter')
    const hidden = field('field_hidden', null, { target_type: 'user' })
    expect(await displayInclude(schema('node--recipe', [contrib, plain, hidden]), { depth: 2, read, rootType: 'node--recipe' })).toEqual({ include: ['field_contrib'], fields: {}, rootFields: [] })
  })

  it('includes a formatter Druxt does not know when its storage names a target type with every bundle open, its targets unknown', async () => {
    const open = field('field_any', 'contrib_formatter', { target_type: 'node' })
    const plan = await planInclude(schema('node--recipe', [open]), { depth: 2, read, rootType: 'node--recipe' })
    expect([plan.include, plan.unknown]).toEqual([['field_any'], true])
  })

  it('leaves out a field the type does not serve, from the includes and the sparse field lists', async () => {
    const tags = field('field_tags', 'entity_reference_label', { target_type: 'taxonomy_term' }, bundles('tags'))
    const hidden = field('field_hidden', 'entity_reference_label', { target_type: 'taxonomy_term' }, bundles('tags'))
    const disabled = async (type: string) => new Set(type === 'node--recipe' ? ['field_hidden'] : ['path'])
    expect(await displayInclude(schema('node--recipe', [tags, hidden]), { depth: 2, read, rootType: 'node--recipe', disabled })).toEqual({
      include: ['field_tags'],
      fields: { 'taxonomy_term--tags': ['name', 'drupal_internal__tid'] },
      rootFields: [],
    })
  })
})

describe('displayInclude() types', () => {
  it('lists every type the plan includes, whole or sparse, but the requested one', async () => {
    const page = schema('node--page', [
      field('field_tags', 'entity_reference_label', { target_type: 'taxonomy_term' }, bundles('tags')),
      field('field_media', 'entity_reference_entity_view', { target_type: 'media' }, bundles('image')),
    ])
    expect((await planInclude(page, { depth: 1, read: async () => undefined, rootType: 'node--page' })).types?.sort()).toEqual(['media--image', 'taxonomy_term--tags'])
  })

  it('says when an include\'s target types are unknown, as for a base field with no storage', async () => {
    const page = schema('node--page', [field('uid', 'entity_reference_label')])
    const plan = await planInclude(page, { depth: 1, read: async () => undefined, rootType: 'node--page' })
    expect([plan.include, plan.unknown]).toEqual([['uid'], true])
    const known = await planInclude(schema('node--page', [field('field_tags', 'entity_reference_label', { target_type: 'taxonomy_term' }, bundles('tags'))]), { depth: 1, read: async () => undefined, rootType: 'node--page' })
    expect(known.unknown).toBe(false)
  })
})

// A resource type is a site's own name. It can be one every object inherits a member for, such as `constructor`.
describe.each(INHERITED_KEYS)('with the type %s', (name) => {
  it('labelFields() lists the label and the path of an entity type of that name, and no internal id', () => {
    expect(labelFields(`${name}--thing`)).toEqual(['label', 'path'])
    expect(labelFields(name)).toEqual(['label', 'path'])
  })

  it('displayInclude() plans the references of an entity of that type, with no fields of its own to add', async () => {
    const display = schema(name, [field('field_tags', 'entity_reference_label', { target_type: 'taxonomy_term' }, bundles('tags'))])
    expect(await displayInclude(display, { depth: 1, read: async () => undefined, rootType: name })).toEqual({
      include: ['field_tags'],
      fields: { 'taxonomy_term--tags': ['name', 'path', 'drupal_internal__tid'] },
      rootFields: [],
    })
  })
})
