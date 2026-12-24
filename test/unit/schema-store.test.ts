import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, markRaw } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import type { Pinia } from 'pinia'
import { useDruxtSchemaStore } from '../../packages/schema/src/runtime/store'

let pinia: Pinia
let importSchema: ReturnType<typeof vi.fn<(id: string, prefix?: string) => Promise<unknown>>>

beforeEach(() => {
  pinia = createPinia()
  importSchema = vi.fn(async (id: string) => ({ id }))
  // The service core's Pinia plugin gives every store, as `this.$druxtSchema`.
  pinia.use(() => ({ $druxtSchema: markRaw({ import: (id: string, prefix?: string) => importSchema(id, prefix) as never }) }))
  // Plugins wait for an app before they apply.
  createApp({}).use(pinia)
  setActivePinia(pinia)
})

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

  it('returns the last schema without storing it when every load is flushed', async () => {
    const store = useDruxtSchemaStore()
    importSchema.mockImplementation(async () => { store.flushSchemas(); return { version: 'last' } })
    expect(await store.get({ id: 'test' })).toEqual({ version: 'last' })
    expect(importSchema).toHaveBeenCalledTimes(3)
    expect(store.schemas).toEqual({})
  })
})
