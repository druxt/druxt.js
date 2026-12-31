import { describe, expect, it, vi } from 'vitest'
import { MISSING } from '../../packages/schema/src/runtime/missing'
import { createSchemaService } from '../../packages/schema/src/runtime/service'
import type { Schema } from '../../packages/schema/src/runtime/types'
import { INHERITED_KEYS } from '../inherited'

// A stand-in schema, told apart by `v`.
const schema = (v: string) => ({ v }) as unknown as Schema
const chunk = (v: string) => async () => schema(v)
const chunks = { 'node--page--default--view': chunk('built default'), 'node--page--teaser--view': chunk('built teaser'), 'node--article--default--view': chunk('built article') }

describe('MISSING', () => {
  it('is the registered symbol, so two copies of the package agree', () => {
    expect(MISSING).toBe(Symbol.for('druxt.schema.missing'))
  })
})

describe('createSchemaService()', () => {
  it('without refresh, serves the built chunk', async () => {
    const refreshed = vi.fn(async () => undefined)
    const service = createSchemaService({ chunks, refreshed })
    expect(await service.import('node--page--default--view')).toEqual({ v: 'built default' })
    expect(refreshed).toHaveBeenCalledWith('node--page--default--view', undefined)
  })

  it('serves the refreshed schema first, and the built chunk when there is none', async () => {
    const refreshed = vi.fn(async (id: string) => (id === 'node--page--default--view' ? schema('held') : undefined))
    const service = createSchemaService({ chunks, refreshed })
    expect(await service.import('node--page--default--view')).toEqual({ v: 'held' })
    expect(await service.import('node--article--default--view')).toEqual({ v: 'built article' })
  })

  it('falls back to the default mode, refreshed first', async () => {
    const refreshed = vi.fn(async (id: string) => (id === 'node--page--default--view' ? schema('held default') : undefined))
    const service = createSchemaService({ chunks: { 'node--page--default--view': chunk('built default') }, refreshed })
    expect(await service.import('node--page--card--view')).toEqual({ v: 'held default' })
  })

  // A form display's default is the default form display, never the default view display.
  it('falls back to the default mode of the same schema type', async () => {
    const both = { 'node--page--default--view': chunk('built default view'), 'node--page--default--form': chunk('built default form') }
    const service = createSchemaService({ chunks: both, refreshed: async () => undefined })
    expect(await service.import('node--page--teaser--form')).toEqual({ v: 'built default form' })
    expect(await service.import('node--page--teaser--view')).toEqual({ v: 'built default view' })
    const viewOnly = createSchemaService({ chunks: { 'node--page--default--view': chunk('built default view') }, refreshed: async () => undefined })
    await expect(viewOnly.import('node--page--teaser--form')).rejects.toThrow('No Druxt schema: node--page--teaser--form')
  })

  it('does not serve a schema Drupal no longer has from the build', async () => {
    const refreshed = vi.fn(async (id: string) => (id === 'node--page--default--view' ? schema('held default') : MISSING))
    const service = createSchemaService({ chunks, refreshed })
    expect(await service.import('node--page--teaser--view')).toEqual({ v: 'held default' })
    await expect(createSchemaService({ chunks, refreshed: async () => MISSING }).import('node--page--default--view')).rejects.toThrow('No Druxt schema')
  })

  // 1.x marked the error with this code, so a component can tell a display that is missing from a load that failed.
  it('rejects with the code DRUXT_SCHEMA_MISSING when neither Drupal nor the build has the display', async () => {
    const missing = { code: 'DRUXT_SCHEMA_MISSING', absent: true }
    // Drupal no longer has the display, though the build has a chunk for it.
    await expect(createSchemaService({ chunks, refreshed: async () => MISSING }).import('node--page--default--view')).rejects.toMatchObject(missing)
    // The build has no chunk for the display, nor for its default mode.
    const service = createSchemaService({ chunks, excluded: ['node--page--card--view'], refreshed: async () => undefined })
    await expect(service.import('block_content--basic--default--view')).rejects.toMatchObject(missing)
    await expect(service.import('node--none--teaser--view')).rejects.toMatchObject(missing)
    // A display the filter excluded is not missing, and neither is a chunk that fails to load.
    expect(await service.import('node--page--card--view').catch((error: { code?: string }) => error.code)).toBeUndefined()
    const failing = createSchemaService({ chunks: { 'node--page--default--view': async () => { throw new Error('chunk failed') } }, refreshed: async () => undefined })
    expect(await failing.import('node--page--default--view').catch((error: { code?: string }) => error.code)).toBeUndefined()
  })

  it('throws for an id with no chunk and no default', async () => {
    await expect(createSchemaService({ chunks, refreshed: async () => undefined }).import('block_content--basic--default--view')).rejects.toThrow('No Druxt schema: block_content--basic--default--view')
  })

  it('throws an excluded error for a display the filter excluded, and never falls back to default', async () => {
    const refreshed = vi.fn(async () => undefined)
    const service = createSchemaService({ chunks, excluded: ['node--page--card--view'], refreshed })
    const error = await service.import('node--page--card--view').catch((e: unknown) => e) as { excluded?: boolean, absent?: boolean, id?: string, message: string }
    expect(error).toMatchObject({ excluded: true, id: 'node--page--card--view' })
    expect(error.absent).toBeUndefined()
    expect(error.message).toContain('druxt.schema.filter')
    expect(refreshed).not.toHaveBeenCalled()
    // A mode Drupal has no display for still falls back, quietly.
    expect(await service.import('node--page--full--view')).toEqual({ v: 'built default' })
  })

  it('throws an excluded error naming default when a missing mode falls back to an excluded default', async () => {
    const service = createSchemaService({ chunks: {}, excluded: ['node--page--default--view'], refreshed: async () => undefined })
    await expect(service.import('node--page--card--view')).rejects.toMatchObject({ excluded: true, id: 'node--page--default--view' })
  })

  it('serves a language\'s own chunk under its prefix, and the built chunk where the language has none', async () => {
    const refreshed = vi.fn(async () => undefined)
    const localized = { es: { 'node--page--default--view': chunk('built default, es') } }
    const service = createSchemaService({ chunks, localized, refreshed })
    expect(await service.import('node--page--default--view', 'es')).toEqual({ v: 'built default, es' })
    expect(await service.import('node--page--default--view')).toEqual({ v: 'built default' })
    // A schema whose config Drupal does not translate is built once, for every language.
    expect(await service.import('node--article--default--view', 'es')).toEqual({ v: 'built article' })
    expect(await service.import('node--page--default--view', 'en')).toEqual({ v: 'built default' })
    // The fallback to default keeps the language.
    expect(await service.import('node--page--card--view', 'es')).toEqual({ v: 'built default, es' })
    expect(refreshed).toHaveBeenCalledWith('node--page--card--view', 'es')
    expect(refreshed).toHaveBeenCalledWith('node--page--default--view', 'es')
  })

  // The empty prefix is the language served with no prefix. It has chunks of its own when the default language has a
  // prefix, and no prefix at all is the default language's.
  it('serves the chunks of the language served with no prefix under the empty prefix, and the built ones for none', async () => {
    const localized = { '': { 'node--page--default--view': chunk('built default, unprefixed') } }
    const service = createSchemaService({ chunks, localized, refreshed: async () => undefined })
    expect(await service.import('node--page--default--view', '')).toEqual({ v: 'built default, unprefixed' })
    expect(await service.import('node--page--default--view')).toEqual({ v: 'built default' })
    expect(await service.import('node--article--default--view', '')).toEqual({ v: 'built article' })
  })

  it('gives the default mode\'s schema when a mode\'s chunk fails to load, and the failure when that has none', async () => {
    const teaser = { 'node--page--teaser--view': async () => { throw new Error('chunk failed') } }
    expect(await createSchemaService({ chunks: { ...chunks, ...teaser }, refreshed: async () => undefined }).import('node--page--teaser--view')).toEqual({ v: 'built default' })
    // With no default to give, it is still a load that failed, and not a schema that does not exist.
    const error = await createSchemaService({ chunks: teaser, refreshed: async () => undefined }).import('node--page--teaser--view').catch((e: unknown) => e) as { absent?: boolean, message: string }
    expect(error.message).toBe('chunk failed')
    expect(error.absent).toBeUndefined()
  })

  // On 0.26.0, labels that failed to load left the built schema in place. A language's own schema is its labels now.
  it('serves the default language\'s chunk when a language\'s own chunk fails to load', async () => {
    const localized = { es: { 'node--page--default--view': async () => { throw new Error('chunk failed') } } }
    const service = createSchemaService({ chunks, localized, refreshed: async () => undefined })
    expect(await service.import('node--page--default--view', 'es')).toEqual({ v: 'built default' })
    // With no default language's chunk to serve, the failure is the language's own.
    await expect(createSchemaService({ chunks: {}, localized, refreshed: async () => undefined }).import('node--page--default--view', 'es')).rejects.toThrow('chunk failed')
  })

  it('names the requested id when it and the default are both absent', async () => {
    await expect(createSchemaService({ chunks, refreshed: async () => undefined }).import('node--none--teaser--view')).rejects.toThrow('No Druxt schema: node--none--teaser--view')
  })

  // An id or a prefix can be any text a site passes on, one named after a member every object inherits too.
  describe.each(INHERITED_KEYS)('with the name %s', (name) => {
    const localized = { es: { 'node--page--default--view': chunk('built default, es') } }

    it('has no schema of that id, in any language', async () => {
      const service = createSchemaService({ chunks, localized, refreshed: async () => undefined })
      await expect(service.import(name)).rejects.toMatchObject({ absent: true, message: `No Druxt schema: ${name}` })
      await expect(service.import(name, 'es')).rejects.toMatchObject({ absent: true, message: `No Druxt schema: ${name}` })
    })

    it('has no language of that prefix, and serves the build\'s own chunk for it', async () => {
      const service = createSchemaService({ chunks, localized, refreshed: async () => undefined })
      expect(await service.import('node--page--default--view', name)).toEqual({ v: 'built default' })
      // An id that names a member of what the prefix would reach, such as `Object.keys`, is no schema either.
      for (const id of ['keys', 'name', 'toString', 'call']) {
        await expect(service.import(id, name)).rejects.toMatchObject({ absent: true, message: `No Druxt schema: ${id}` })
      }
    })

    it('serves the chunk the build has under that id, and under that prefix', async () => {
      // `Object.fromEntries()` makes each key the object's own, `__proto__` too, as `JSON.parse()` does.
      const own = <T>(value: T) => Object.fromEntries([[name, value]]) as Record<string, T>
      const service = createSchemaService({ chunks: { ...chunks, ...own(chunk('built, by id')) }, localized: own({ 'node--page--default--view': chunk('built, by prefix') }), refreshed: async () => undefined })
      expect(await service.import(name)).toEqual({ v: 'built, by id' })
      expect(await service.import('node--page--default--view', name)).toEqual({ v: 'built, by prefix' })
    })
  })
})
