import { describe, expect, it } from 'vitest'
import { parseSchemaId, schemaIdFor } from '../../packages/schema/src/runtime/utils/schemaId'

describe('parseSchemaId()', () => {
  it('reads the four parts of a schema id', () => {
    expect(parseSchemaId('node--page--default--view')).toEqual({ entityType: 'node', bundle: 'page', mode: 'default', schemaType: 'view' })
    expect(parseSchemaId('taxonomy_term--tags--teaser--form')).toEqual({ entityType: 'taxonomy_term', bundle: 'tags', mode: 'teaser', schemaType: 'form' })
  })

  it('refuses anything else', () => {
    for (const id of ['', 'node--page', 'node--page--default--edit', 'node--page--default--view--x', '../node--page--default--view', 'Node--page--default--view', undefined, 42]) {
      expect(parseSchemaId(id)).toBeUndefined()
    }
  })
})

describe('schemaIdFor()', () => {
  it('builds the id from a resource type, then from an entity type and bundle', () => {
    expect(schemaIdFor({ resourceType: 'node--page' })).toBe('node--page--default--view')
    expect(schemaIdFor({ resourceType: 'node--page', mode: 'teaser', schemaType: 'form' })).toBe('node--page--teaser--form')
    expect(schemaIdFor({ entityType: 'taxonomy_term', bundle: 'tags' })).toBe('taxonomy_term--tags--default--view')
    expect(schemaIdFor({ bundle: 'page' })).toBe('node--page--default--view')
  })

  it('keeps a given id, and is undefined without one', () => {
    expect(schemaIdFor({ id: 'node--page--default--view', resourceType: 'node--article' })).toBe('node--page--default--view')
    expect(schemaIdFor({})).toBeUndefined()
    expect(schemaIdFor({ entityType: 'node' })).toBeUndefined()
  })
})
