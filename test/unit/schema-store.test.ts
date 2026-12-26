import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, markRaw } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { Pinia } from 'pinia'
import { useDruxtSchemaStore } from '../../packages/schema/src/runtime/store'
import { INHERITED_KEYS, UNKEPT_KEYS, watchBuiltIns } from '../inherited'

let pinia: Pinia
let importSchema: ReturnType<typeof vi.fn<(id: string, prefix?: string) => Promise<unknown>>>
let changed: () => string[]

// A new Pinia, as each request to a server has its own.
const newRequest = (): void => {
  pinia = createPinia()
  // The service core's Pinia plugin gives every store, as `this.$druxtSchema`.
  pinia.use(() => ({ $druxtSchema: markRaw({ import: (id: string, prefix?: string) => importSchema(id, prefix) as never }) }))
  // Plugins wait for an app before they apply.
  createApp({}).use(pinia)
  setActivePinia(pinia)
}

beforeEach(() => {
  importSchema = vi.fn(async (id: string) => ({ id }))
  newRequest()
  changed = watchBuiltIns()
})

// What a failed test changed on a built-in is put back, so the next test starts clean.
afterEach(() => { changed() })

describe('useDruxtSchemaStore()', () => {
  it('is undefined without an id', async () => {
    expect(await useDruxtSchemaStore().get({})).toBeUndefined()
  })

  it('loads a schema once and keeps it', async () => {
    const store = useDruxtSchemaStore()
    expect(await store.get({ resourceType: 'node--page' })).toEqual({ id: 'node--page--default--view' })
    await store.get({ entityType: 'node', bundle: 'page' })
    expect(importSchema).toHaveBeenCalledTimes(1)
    expect(store.schemas['']!['node--page--default--view']).toEqual({ id: 'node--page--default--view' })
  })

  it('shares one load between instances asking for a schema at once', async () => {
    const store = useDruxtSchemaStore()
    const [first, second] = await Promise.all([store.get({ resourceType: 'node--page' }), store.get({ resourceType: 'node--page' })])
    expect(first).toBe(second)
    expect(importSchema).toHaveBeenCalledTimes(1)
  })

  it('loads and keeps a schema per language prefix, each from the service under its prefix', async () => {
    importSchema.mockImplementation(async (id: string, prefix?: string) => ({ id, label: prefix === 'es' ? 'Etiquetas' : 'Tags' }))
    const store = useDruxtSchemaStore()
    expect(await store.get({ resourceType: 'node--recipe' })).toEqual({ id: 'node--recipe--default--view', label: 'Tags' })
    expect(await store.get({ resourceType: 'node--recipe', prefix: 'es' })).toEqual({ id: 'node--recipe--default--view', label: 'Etiquetas' })
    await store.get({ resourceType: 'node--recipe', prefix: 'es' })
    expect(importSchema.mock.calls).toEqual([['node--recipe--default--view', undefined], ['node--recipe--default--view', 'es']])
    expect(Object.keys(store.schemas)).toEqual(['', 'es'])
  })

  it('flushSchemas() empties the store', async () => {
    const store = useDruxtSchemaStore()
    await store.get({ id: 'test' })
    store.flushSchemas()
    expect(store.schemas).toEqual({})
  })

  it('loads the schema again when a flush happens during the load', async () => {
    const pending: Array<(value: unknown) => void> = []
    importSchema.mockImplementation(() => new Promise((resolve) => pending.push(resolve)))
    const store = useDruxtSchemaStore()

    const request = store.get({ id: 'test' })
    await Promise.resolve()
    store.flushSchemas()
    pending[0]!({ version: 'stale' })
    await new Promise((resolve) => setTimeout(resolve))
    expect(store.schemas).toEqual({})

    pending[1]!({ version: 'fresh' })
    expect(await request).toEqual({ version: 'fresh' })
    expect(store.schemas['']!.test).toEqual({ version: 'fresh' })
  })

  // The service rejects with `absent` for a display Drupal does not have, and with `excluded` for one the filter left out.
  it('is undefined for a display Drupal does not have, and asks again on the next call', async () => {
    importSchema.mockImplementation(async (id: string) => { throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true }) })
    const store = useDruxtSchemaStore()
    expect(await store.get({ resourceType: 'node--none' })).toBeUndefined()
    expect(await store.get({ resourceType: 'node--none' })).toBeUndefined()
    expect(importSchema).toHaveBeenCalledTimes(2)
    expect(store.schemas).toEqual({})
  })

  it('rejects for a display the filter excluded, and for a load that failed', async () => {
    const excluded = Object.assign(new Error('excluded'), { excluded: true, id: 'node--page--teaser--view' })
    importSchema.mockRejectedValueOnce(excluded)
    const store = useDruxtSchemaStore()
    await expect(store.get({ resourceType: 'node--page', mode: 'teaser' })).rejects.toBe(excluded)
    importSchema.mockRejectedValueOnce(new Error('offline'))
    await expect(store.get({ resourceType: 'node--page' })).rejects.toThrow('offline')
  })

  it('loads a stored schema again when asked to reload, and keeps the stored one until the new one arrives', async () => {
    const store = useDruxtSchemaStore()
    importSchema.mockResolvedValueOnce({ version: 'first' })
    await store.get({ id: 'test' })

    let answer: (value: unknown) => void = () => {}
    importSchema.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
    const request = store.get({ id: 'test' }, { reload: true })
    expect(store.schemas['']!.test).toEqual({ version: 'first' })
    // A reload shares a load already in flight.
    const second = store.get({ id: 'test' }, { reload: true })
    answer({ version: 'second' })
    expect(await request).toEqual({ version: 'second' })
    expect(await second).toEqual({ version: 'second' })
    expect(store.schemas['']!.test).toEqual({ version: 'second' })
    expect(importSchema).toHaveBeenCalledTimes(2)
  })

  it('removes a stored schema when a reload finds its display gone, and keeps it when the reload fails', async () => {
    const store = useDruxtSchemaStore()
    await store.get({ id: 'test' })
    importSchema.mockRejectedValueOnce(new Error('offline'))
    await expect(store.get({ id: 'test' }, { reload: true })).rejects.toThrow('offline')
    expect(store.schemas['']!.test).toEqual({ id: 'test' })
    importSchema.mockRejectedValueOnce(Object.assign(new Error('gone'), { absent: true }))
    expect(await store.get({ id: 'test' }, { reload: true })).toBeUndefined()
    expect(store.schemas['']!.test).toBeUndefined()
  })

  it('returns the last schema without storing it when every load is flushed', async () => {
    const store = useDruxtSchemaStore()
    importSchema.mockImplementation(async () => { store.flushSchemas(); return { version: 'last' } })
    expect(await store.get({ id: 'test' })).toEqual({ version: 'last' })
    expect(importSchema).toHaveBeenCalledTimes(3)
    expect(store.schemas).toEqual({})
  })

  // A language prefix can be any path segment, one named after a member every object inherits too.
  describe.each(INHERITED_KEYS)('with the name %s', (name) => {
    // The state cannot keep a value under two of the names. Such a schema is loaded each time, used and not stored.
    const kept = !UNKEPT_KEYS.includes(name)

    it('keeps a schema under that prefix in its own state, and loads it once', async () => {
      const store = useDruxtSchemaStore()
      expect(await store.get({ id: 'node--page--default--view', prefix: name })).toEqual({ id: 'node--page--default--view' })
      expect(await store.get({ id: 'node--page--default--view', prefix: name })).toEqual({ id: 'node--page--default--view' })
      expect(changed()).toEqual([])
      expect(Object.getPrototypeOf(store.schemas)).toBe(Object.prototype)
      expect(importSchema).toHaveBeenCalledTimes(kept ? 1 : 2)
      expect(Object.keys(store.schemas)).toEqual(kept ? [name] : [])
    })

    it('gives another request its own schema under that prefix, never one a request before it loaded', async () => {
      importSchema.mockImplementation(async (id: string) => ({ id, label: 'first' }))
      await useDruxtSchemaStore().get({ id: 'node--page--default--view', prefix: name })
      newRequest()
      importSchema.mockImplementation(async (id: string) => ({ id, label: 'second' }))
      const store = useDruxtSchemaStore()
      expect(await store.get({ id: 'node--page--default--view', prefix: name })).toEqual({ id: 'node--page--default--view', label: 'second' })
      // Another language's schema of the same id is not the first request's either.
      expect(await store.get({ id: 'node--page--default--view', prefix: 'es' })).toEqual({ id: 'node--page--default--view', label: 'second' })
      expect(changed()).toEqual([])
    })

    it('removes nothing but its own schema when a reload under that prefix finds the display gone', async () => {
      const store = useDruxtSchemaStore()
      await store.get({ id: 'toString', prefix: name })
      importSchema.mockRejectedValueOnce(Object.assign(new Error('gone'), { absent: true }))
      expect(await store.get({ id: 'toString', prefix: name }, { reload: true })).toBeUndefined()
      expect(changed()).toEqual([])
    })

    it('keeps a schema of that id in its own state, and loads it once', async () => {
      const store = useDruxtSchemaStore()
      expect(await store.get({ id: name, prefix: 'es' })).toEqual({ id: name })
      expect(await store.get({ id: name, prefix: 'es' })).toEqual({ id: name })
      expect(changed()).toEqual([])
      expect(importSchema).toHaveBeenCalledTimes(kept ? 1 : 2)
      expect(Object.keys(store.schemas)).toEqual(kept ? ['es'] : [])
      if (kept) expect(Object.getPrototypeOf(store.schemas.es)).toBe(Object.prototype)
    })
  })
})
