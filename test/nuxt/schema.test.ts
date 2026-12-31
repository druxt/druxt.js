import { afterEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import { useNuxtApp, useRoute, useState } from '#imports'
import { localized } from '#build/druxt/schemas.mjs'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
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

  // 0.26.0 gave a wrapper the schema with a language's labels for its `langcode`. A site's own component speaks
  // langcode too, whatever prefix Drupal serves the language under.
  it('useDruxtSchema() takes a langcode, and reads the schema under the URL prefix of that language', async () => {
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockResolvedValue(schema as never)
    const languages = useState<Array<{ langcode: string, prefix: string }>>('druxt:languages')
    const before = languages.value
    languages.value = [{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'spanish' }]
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const { schema } = useDruxtSchema({ resourceType: 'node--article', langcode: 'es' })
        // A `prefix` of null is none given, as a component's unset prop can hold.
        const { schema: teaser } = useDruxtSchema({ resourceType: 'node--article', mode: 'teaser', langcode: 'es', prefix: null })
        return () => h('p', schema.value && teaser.value ? 'loaded' : 'none')
      },
    }))
    try {
      await settle(() => expect(useNuxtApp().$druxtSchema.import).toHaveBeenCalledWith('node--article--teaser--view', 'spanish'))
      await settle(() => expect(wrapper.text()).toBe('loaded'))
      expect(useNuxtApp().$druxtSchema.import).toHaveBeenCalledWith('node--article--default--view', 'spanish')
      expect(useDruxtSchemaStore().schemas.spanish?.['node--article--default--view']).toEqual(schema)
      expect(useDruxtSchemaStore().schemas.es).toBeUndefined()
    } finally {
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

  it('error is what the last load failed with, until a load succeeds', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const imported = vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockRejectedValueOnce(new Error('offline'))
    let refresh: () => Promise<void> = async () => {}
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const loaded = useDruxtSchema({ resourceType: 'node--failed' })
        refresh = loaded.refresh
        return () => h('p', `${loaded.error.value?.message ?? 'none'}:${loaded.schema.value?.id ?? 'none'}`)
      },
    }))
    await settle(() => expect(wrapper.text()).toBe('offline:none'))
    imported.mockResolvedValue({ id: 'node--failed--default--view' } as never)
    await refresh()
    await settle(() => expect(wrapper.text()).toBe('none:node--failed--default--view'))
    imported.mockRejectedValueOnce(new Error('offline again'))
    await expect(refresh()).rejects.toThrow('offline again')
    await settle(() => expect(wrapper.text()).toBe('offline again:node--failed--default--view'))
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

  it('refresh() keeps the schema it loaded when the first load, from before a cache clear, fails after it', async () => {
    let fail: (reason: Error) => void = () => {}
    const spy = vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementationOnce(() => new Promise((_resolve, reject) => { fail = reject }))
    useDruxtSchemaStore().flushSchemas()
    let refresh: () => Promise<void> = async () => {}
    // As a component that renders while its schema loads does, the setup does not wait for it.
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const loaded = useDruxtSchema({ resourceType: 'node--late' })
        refresh = loaded.refresh
        return () => h('p', loaded.schema.value ? 'schema' : 'none')
      },
    }))
    await settle(() => expect(spy).toHaveBeenCalledTimes(1))
    useDruxtSchemaStore().flushSchemas()
    spy.mockResolvedValue(schema as never)
    await refresh()
    await settle(() => expect(wrapper.text()).toBe('schema'))
    fail(new Error('offline'))
    await settle()
    await settle()
    expect(wrapper.text()).toBe('schema')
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

  // `NUXT_PUBLIC_DRUXT_SCHEMA_REFRESH=0` gives the settings the number 0, and Drupal's settings may publish it too.
  it('does not ask the schema route while the settings give refresh as 0', async () => {
    const drupal = useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    const before = drupal.value
    drupal.value = { schema: { refresh: 0 } }
    try {
      expect(await mountAsking(1)).toEqual([])
    } finally {
      drupal.value = before
    }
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

  // The route with no prefix is the language served with no prefix. The default language, under its own prefix,
  // asks the route under it.
  it('asks the route under the default language\'s prefix for no prefix, and with none for the language served with none', async () => {
    const options = useNuxtApp().$druxt.options
    const before = { prefixes: options.prefixes, defaultLangcode: options.defaultLangcode }
    Object.assign(options, { prefixes: { en: '', es: 'es' }, defaultLangcode: 'es' })
    try {
      vi.restoreAllMocks()
      const calls: string[] = []
      vi.spyOn($fetch, 'raw').mockImplementation((async (url: string) => { calls.push(url); return { ok: false, status: 404, headers: new Headers() } }) as never)
      useState<number>('druxt:schema:epoch').value = 1
      await useNuxtApp().$druxtSchema.import('node--article--default--view')
      await useNuxtApp().$druxtSchema.import('node--article--default--view', '')
      expect(calls).toEqual(['/api/_druxt/schema/es/node--article--default--view', '/api/_druxt/schema/node--article--default--view'])
    } finally {
      Object.assign(options, before)
    }
  })

  // `NUXT_PUBLIC_DRUXT_DEFAULT_LANGCODE` changes the default language as the site starts. The built schemas stay those
  // of the default language the build had, with each other language's own beside them.
  it('gives a default language chosen after the build its own built schema', async () => {
    const options = useNuxtApp().$druxt.options
    const before = { prefixes: options.prefixes, defaultLangcode: options.defaultLangcode }
    Object.assign(options, { prefixes: { en: '', es: 'es' }, defaultLangcode: 'es' })
    localized.es = { [schema.id]: async () => ({ ...schema, fields: [{ id: 'título' }] }) as never }
    useState<number>('druxt:schema:epoch').value = 0
    const store = useDruxtSchemaStore()
    store.flushSchemas()
    try {
      vi.restoreAllMocks()
      expect((await store.get({ resourceType: 'node--article', langcode: 'es' }))?.fields).toEqual([{ id: 'título' }])
      expect((await store.get({ resourceType: 'node--article' }))?.fields).toEqual([{ id: 'título' }])
      expect((await store.get({ resourceType: 'node--article', langcode: 'en' }))?.fields).not.toEqual([{ id: 'título' }])
    } finally {
      delete localized.es
      store.flushSchemas()
      Object.assign(options, before)
    }
  })

  // What the plugin does with each answer of the schema route, once the payload carries a clear.
  describe('the schema route\'s answers', () => {
    const ID = 'node--article--default--view'
    const regenerated = { ...schema, fields: [{ id: 'regenerated' }] }
    const answering = (answer: () => unknown) => {
      vi.restoreAllMocks()
      useState<number>('druxt:schema:epoch').value = 1
      return vi.spyOn($fetch, 'raw').mockImplementation((async () => answer()) as never)
    }

    it('takes a schema the route answers with', async () => {
      answering(() => ({ ok: true, status: 200, headers: new Headers(), _data: regenerated }))
      expect((await useNuxtApp().$druxtSchema.import(ID)).fields.map((field) => field.id)).toEqual(['regenerated'])
    })

    // 1.x asked with the router's base before the path. Nuxt gives its `$fetch` the app's base URL, and the plugin's
    // request goes through one made that way here. Only the path under the base answers with a schema.
    it('asks the route under the app\'s base URL', async () => {
      let asked = 0
      const remove = registerEndpoint(`/site/api/_druxt/schema/${ID}`, () => {
        asked += 1
        return regenerated
      })
      const based = $fetch.create({ baseURL: '/site/' })
      vi.restoreAllMocks()
      useState<number>('druxt:schema:epoch').value = 1
      vi.spyOn($fetch, 'raw').mockImplementation(((request: string, options: object) => based.raw(request, options)) as never)
      try {
        expect((await useNuxtApp().$druxtSchema.import(ID)).fields.map((field) => field.id)).toEqual(['regenerated'])
        expect(asked).toBe(1)
      } finally {
        remove()
      }
    })

    // A host or a CDN that answers the path itself can give its own page, with a 200.
    it('uses the built schema when a 200 has something that is not a schema', async () => {
      for (const body of ['<!doctype html><title>Page not found</title>', '', null, ['<html>'], { message: 'Not found' }]) {
        answering(() => ({ ok: true, status: 200, headers: new Headers(), _data: body }))
        expect((await useNuxtApp().$druxtSchema.import(ID)).id, JSON.stringify(body)).toBe(ID)
      }
    })

    it('uses the built schema when the request fails', async () => {
      answering(() => { throw new Error('Failed to fetch') })
      expect((await useNuxtApp().$druxtSchema.import(ID)).id).toBe(ID)
    })

    it('uses the built schema when the server could not regenerate, and warns of it in development', async () => {
      answering(() => ({ ok: false, status: 502, headers: new Headers() }))
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect((await useNuxtApp().$druxtSchema.import(ID)).id).toBe(ID)
      expect(warn.mock.calls.map(([message]) => String(message))).toEqual([`Druxt schema ${ID} could not be regenerated on the server, so the built schema is used. See the server log.`])
    })

    // The route marks a display Drupal no longer has. The build's chunk for it is then out of date too.
    it('has no schema for a display the route marks as missing, though the build has one', async () => {
      answering(() => ({ ok: false, status: 404, headers: new Headers({ 'X-Druxt-Schema': 'missing' }) }))
      await expect(useNuxtApp().$druxtSchema.import(ID)).rejects.toMatchObject({ code: 'DRUXT_SCHEMA_MISSING', message: `No Druxt schema: ${ID}` })
    })
  })
})
