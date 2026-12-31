// cspell:ignore fieldsets (JSON:API's sparse fieldsets)
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import type { Schema } from '@druxt/schema/types'
import { getQuery, isEmpty } from '../../packages/entity/src/runtime/query'
import { INHERITED_KEYS } from '../inherited'

const schema = JSON.parse(readFileSync(new URL('../__fixtures__/schemas/node--page--default--view.json', import.meta.url), 'utf8')) as Schema
const decode = (query: { getQueryString: () => string }) => decodeURIComponent(query.getQueryString())

describe('getQuery()', () => {
  it('is empty without settings', () => {
    expect(decode(getQuery({ query: {} }, schema))).toBe('')
  })

  it('requests the root fields of a flat list', () => {
    expect(decode(getQuery({ query: { fields: ['title'] } }, undefined, 'node--page'))).toBe('fields[node--page]=title')
  })

  it('adds a required field only when the root fields are limited', () => {
    expect(decode(getQuery({ query: { fields: ['body'] } }, undefined, 'node--page', ['title']))).toBe('fields[node--page]=body,title')
    expect(decode(getQuery({ query: {} }, schema, 'node--page', ['title']))).toBe('')
  })

  it('requests a [type, fields] map for an included resource', () => {
    expect(decode(getQuery({ query: { include: ['uid'], fields: [['user--user', ['display_name']]] } }, schema))).toBe('include=uid&fields[user--user]=display_name')
  })

  it('requests both the root fields and a map', () => {
    const query = getQuery({ query: { include: ['uid'], fields: [['title'], ['user--user', ['display_name']]] } }, schema)
    expect(decode(query)).toBe('include=uid&fields[user--user]=display_name&fields[node--page]=title')
  })

  it('reads a map for the root\'s own type as the root fields, so the required and the schema\'s fields join it', () => {
    expect(decode(getQuery({ query: { fields: [['node--page', ['body']]] } }, undefined, 'node--page', ['title']))).toBe('fields[node--page]=body,title')
    expect(decode(getQuery({ query: { schema: true, fields: [['node--page', ['created']]] } }, schema))).toBe('fields[node--page]=field_body,body,created')
    expect(decode(getQuery({ query: { fields: [['title'], ['node--page', ['body']], ['user--user', ['display_name']]], include: ['uid'] } }, schema))).toBe('include=uid&fields[user--user]=display_name&fields[node--page]=title,body')
  })

  it('includes relationships', () => {
    expect(decode(getQuery({ query: { include: ['uid'] } }, schema))).toBe('include=uid')
  })

  it('adds the schema\'s field ids with query.schema, leaving out the components with no field', () => {
    // links and content_moderation_control are display components with no field definition, which Drupal never returns.
    expect(decode(getQuery({ query: { schema: true, fields: ['title'] } }, schema))).toBe('fields[node--page]=field_body,body,title')
  })

  it('lists a schema field once when query.fields names it too', () => {
    const form = JSON.parse(readFileSync(new URL('../__fixtures__/schemas/node--page--default--form.json', import.meta.url), 'utf8')) as Schema
    const query = decode(getQuery({ query: { schema: true, fields: ['title'] } }, form))
    expect(query).toBe(`fields[node--page]=${form.fields.filter((field) => field.type !== null).map((field) => field.id).join(',')}`)
    expect(query.match(/title/g)).toHaveLength(1)
  })

  it('ignores query.schema without a schema', () => {
    expect(decode(getQuery({ query: { schema: true } }))).toBe('')
  })
})

describe('isEmpty()', () => {
  it.each([undefined, null, '', [], { data: [] }, { data: null }, { value: '', processed: '', summary: '' }, { value: null }, [{ value: '', processed: '' }, { value: '' }]])('is true for %j', (value) => {
    expect(isEmpty(value)).toBe(true)
  })

  it.each([0, false, 'a', ['a'], { data: [{ id: 'a' }] }, { data: { id: 'a' } }, { value: 'a' }, { value: 0 }, { value: '', processed: '<p>Rendered</p>' }, { value: '', summary: 'A summary' }, [{ value: '' }, { value: 'a' }]])('is false for %j', (value) => {
    expect(isEmpty(value)).toBe(false)
  })
})

describe('getQuery() fieldsets for other types', () => {
  const settings = (include?: string[]) => ({ query: { fields: [['node--recipe', ['title']], ['taxonomy_term--tags', ['name']]] as Array<[string, string[]]>, ...(include ? { include } : {}) } })
  const fieldsets = (query: ReturnType<typeof getQuery>) => Object.keys((query.getQueryObject() as { fields?: Record<string, string> }).fields || {}).sort()

  it('sends only the fieldsets of types the request can return: its own and its include plan\'s', () => {
    expect(fieldsets(getQuery(settings(), undefined, 'media--image'))).toEqual([])
    expect(fieldsets(getQuery(settings(), undefined, 'node--recipe'))).toEqual(['node--recipe'])
    expect(fieldsets(getQuery(settings(), undefined, 'node--recipe', [], { include: ['field_tags'], fields: {}, rootFields: [], types: ['taxonomy_term--tags'] }))).toEqual(['node--recipe', 'taxonomy_term--tags'])
  })

  it('keeps them all with includes of its own, whose types it cannot know', () => {
    expect(fieldsets(getQuery(settings(['field_tags']), undefined, 'media--image'))).toEqual(['node--recipe', 'taxonomy_term--tags'])
  })

  it('keeps a site\'s map when the plan includes a reference whose target types the schema cannot name', () => {
    // A base field's reference in a view schema carries no storage, so its target type is unknown.
    const plan = { include: ['uid'], fields: {}, rootFields: [], types: [], unknown: true }
    expect(fieldsets(getQuery(settings(), undefined, 'node--recipe', [], plan))).toEqual(['node--recipe', 'taxonomy_term--tags'])
  })
})

// A resource type is a site's own name. It can be one every object inherits a member for, such as `constructor`.
describe.each(INHERITED_KEYS)('getQuery(), with a type named %s', (name) => {
  // The query library keeps no fieldset under `__proto__`, whoever asks for one.
  const sendable = name !== '__proto__'
  /** The request's parameters, whatever order they are sent in. */
  const sent = (query: { getQueryString: () => string }) => Object.fromEntries(new URLSearchParams(query.getQueryString()))

  it('sends the settings\' fields for that type only when the request can return it', () => {
    const settings = { query: { fields: [['title'], [name, ['label']]] as never } }
    expect(sent(getQuery(settings, undefined, 'node--page'))).toEqual({ 'fields[node--page]': 'title' })
    expect(sent(getQuery(settings, undefined, 'node--page', [], { include: ['field_ref'], fields: {}, rootFields: [], types: [name] })))
      .toEqual({ 'include': 'field_ref', 'fields[node--page]': 'title', ...(sendable ? { [`fields[${name}]`]: 'label' } : {}) })
  })

  it('sends a reference\'s fields for that type, unless the settings give their own', () => {
    // `Object.fromEntries()` makes each key the object's own, `__proto__` too, as `JSON.parse()` does.
    const references = { include: ['field_ref'], fields: Object.fromEntries([[name, ['label', 'path']]]), rootFields: [] }
    expect(sent(getQuery({ query: { fields: ['title'] } }, undefined, 'node--page', [], references)))
      .toEqual({ 'include': 'field_ref', 'fields[node--page]': 'title', ...(sendable ? { [`fields[${name}]`]: 'label,path' } : {}) })
    expect(sent(getQuery({ query: { fields: [['title'], [name, ['own']]] as never } }, undefined, 'node--page', [], references)))
      .toEqual({ 'include': 'field_ref', 'fields[node--page]': 'title', ...(sendable ? { [`fields[${name}]`]: 'own' } : {}) })
  })
})
