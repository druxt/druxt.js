import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { useNuxtApp, useRoute, useState } from '#imports'
import { useDruxtSchema, useDruxtSchemaStore } from '@druxt/schema/runtime'
import { settle } from './helpers'

enableAutoUnmount(afterEach)
afterEach(() => vi.restoreAllMocks())

const schema = { id: 'node--article--default--view', resourceType: 'node--article', fields: [{ id: 'title' }], groups: [], config: {} }

describe('@druxt/schema', () => {
  it('useDruxtSchema() loads a schema through the store', async () => {
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockResolvedValue(schema as never)
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const { schema } = useDruxtSchema({ resourceType: 'node--article' })
        return () => h('p', schema.value ? schema.value.fields.map((f) => f.id).join(',') : 'none')
      },
    }))
    await settle(() => expect(wrapper.text()).toBe('title'))
    expect(useDruxtSchemaStore().schemas['']?.['node--article--default--view']).toEqual(schema)
  })

  // Drupal's URL prefix for a language may differ from its langcode, and schemas are keyed by the prefix.
  it('useDruxtSchema() reads the schema under the URL prefix of the route\'s language, not its langcode', async () => {
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockResolvedValue(schema as never)
    const languages = useState<Array<{ langcode: string, prefix: string }>>('druxt:languages')
    const before = languages.value
    languages.value = [{ langcode: 'en', prefix: '' }, { langcode: 'de', prefix: 'german' }]
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        useRoute().meta.langcode = 'de'
        const { schema } = useDruxtSchema({ resourceType: 'node--article' })
        return () => h('p', schema.value ? 'loaded' : 'none')
      },
    }))
    try {
      await settle(() => expect(wrapper.text()).toBe('loaded'))
      expect(useDruxtSchemaStore().schemas.german?.['node--article--default--view']).toEqual(schema)
      expect(useDruxtSchemaStore().schemas.de).toBeUndefined()
    } finally {
      delete useRoute().meta.langcode
      languages.value = before
    }
  })

  // Nuxt fetches again at hydration when the payload holds undefined, so the payload holds null for none.
  it('useDruxtSchema() puts null in the payload and gives undefined for no schema', async () => {
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockResolvedValue(undefined as never)
    useDruxtSchemaStore().flushSchemas()
    const seen: Record<string, unknown> = {}
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const empty = useDruxtSchema({})
        const none = useDruxtSchema({ resourceType: 'node--none' })
        return () => {
          seen.empty = empty.schema.value
          seen.none = none.schema.value
          return h('p', `${empty.pending.value} ${none.pending.value}`)
        }
      },
    }))
    await settle(() => expect(wrapper.text()).toBe('false false'))
    const { data } = useNuxtApp().payload
    expect(data['druxt:schema:']).toBeNull()
    expect(data['druxt:schema:node--none--default--view']).toBeNull()
    expect(seen).toStrictEqual({ empty: undefined, none: undefined })
  })

  it('refresh() loads the schema again, and keeps the one on the page until it arrives', async () => {
    const fields = (id: string) => ({ ...schema, fields: [{ id }] }) as never
    const spy = vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockResolvedValue(fields('title'))
    useDruxtSchemaStore().flushSchemas()
    let refresh: () => Promise<void> = async () => {}
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const loaded = useDruxtSchema({ resourceType: 'node--refreshed' })
        refresh = loaded.refresh
        return () => h('p', `${loaded.schema.value?.fields.map((field) => field.id).join(',')} ${loaded.pending.value}`)
      },
    }))
    await settle(() => expect(wrapper.text()).toBe('title false'))
    expect(spy).toHaveBeenCalledTimes(1)

    let answer: (value: never) => void = () => {}
    spy.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
    const request = refresh()
    await settle(() => expect(wrapper.text()).toBe('title true'))
    answer(fields('summary'))
    await request
    await settle(() => expect(wrapper.text()).toBe('summary false'))
    expect(spy).toHaveBeenCalledTimes(2)

    // A refresh that fails tells its caller, and leaves the schema in place.
    spy.mockRejectedValueOnce(new Error('offline'))
    await expect(refresh()).rejects.toThrow('offline')
    await settle(() => expect(wrapper.text()).toBe('summary false'))
  })

  // The reload's own answer is what the page shows. A second import could bring the removed display back.
  it('refresh() gives no schema once Drupal has removed the display, to every component that shares it, with one import', async () => {
    const spy = vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockResolvedValue(schema as never)
    useDruxtSchemaStore().flushSchemas()
    let refresh: () => Promise<void> = async () => {}
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const loaded = useDruxtSchema({ resourceType: 'node--removed' })
        const shared = useDruxtSchema({ resourceType: 'node--removed' })
        refresh = loaded.refresh
        return () => h('p', `${loaded.schema.value ? 'schema' : 'none'} ${shared.schema.value ? 'schema' : 'none'} ${loaded.pending.value}`)
      },
    }))
    await settle(() => expect(wrapper.text()).toBe('schema schema false'))
    expect(spy).toHaveBeenCalledTimes(1)

    spy.mockRejectedValueOnce(Object.assign(new Error('No Druxt schema'), { absent: true }))
    await refresh()
    await settle(() => expect(wrapper.text()).toBe('none none false'))
    expect(spy).toHaveBeenCalledTimes(2)
    expect(useNuxtApp().payload.data['druxt:schema:node--removed--default--view']).toBeNull()
  })

  it('the store answers from itself once loaded', async () => {
    const spy = vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockResolvedValue(schema as never)
    const store = useDruxtSchemaStore()
    store.flushSchemas()
    await store.get({ resourceType: 'node--article' })
    await store.get({ resourceType: 'node--article' })
    expect(spy).toHaveBeenCalledTimes(1)
  })

  const mountAsking = async (epoch: number) => {
    // The earlier tests stub the service's import.
    vi.restoreAllMocks()
    const calls: string[] = []
    vi.spyOn($fetch, 'raw').mockImplementation((async (url: string) => { calls.push(url); return { ok: false, status: 404, headers: new Headers() } }) as never)
    useState<number>('druxt:schema:epoch').value = epoch
    useDruxtSchemaStore().flushSchemas()
    await mountSuspended(defineComponent({
      setup() {
        useDruxtSchema({ resourceType: 'node--article' })
        return () => h('p')
      },
    }))
    await settle(() => expect(useDruxtSchemaStore().schemas['']?.['node--article--default--view']).toBeTruthy())
    return calls
  }

  it('does not ask the schema route while the payload says this build was never cleared', async () => {
    expect(await mountAsking(0)).toEqual([])
  })

  it('asks the schema route once the payload carries a clear', async () => {
    expect(await mountAsking(1)).toEqual(['/api/_druxt/schema/node--article--default--view'])
  })

  it('loads a language\'s own schema under the prefix, and asks the route under it once cleared', async () => {
    const spy = vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string, prefix?: string) => ({ ...schema, id, fields: [{ id: prefix ? `title-${prefix}` : 'title' }] }) as never)
    useDruxtSchemaStore().flushSchemas()
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const { schema: spanish } = useDruxtSchema({ resourceType: 'node--article', prefix: 'es' })
        return () => h('p', spanish.value ? spanish.value.fields.map((f) => f.id).join(',') : 'none')
      },
    }))
    await settle(() => expect(wrapper.text()).toBe('title-es'))
    expect(spy).toHaveBeenCalledWith('node--article--default--view', 'es')
    expect(useNuxtApp().payload.data['druxt:schema:es:node--article--default--view']).toBeTruthy()
    vi.restoreAllMocks()
    const calls: string[] = []
    vi.spyOn($fetch, 'raw').mockImplementation((async (url: string) => { calls.push(url); return { ok: false, status: 404, headers: new Headers() } }) as never)
    useState<number>('druxt:schema:epoch').value = 1
    await useNuxtApp().$druxtSchema.import('node--article--default--view', 'es')
    expect(calls).toEqual(['/api/_druxt/schema/es/node--article--default--view'])
  })
})
