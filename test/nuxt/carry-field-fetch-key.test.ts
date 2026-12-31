// The 1.x rule of #1140: two renders of one field that differ in the view mode, or in a view against a form, each keep
// their own fetched data. In 1.x, both took one fetch key, so a full static page gave the second the first's data.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import type { Component } from 'vue'
import { clearNuxtData, useNuxtApp } from '#imports'
import { useDruxtStore } from '@druxt/core/store'
import type { DruxtFieldSchema, Schema, SchemaField } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { useDruxtField } from '../../packages/entity/src/runtime/composables'
import { drupal, index, individual, PAGE_UUID, pageNode, requested } from '../unit/fake-drupal'
import type { Call, FakeResource } from '../unit/fake-drupal'
import { payloadKeys, settle } from './helpers'

enableAutoUnmount(afterEach)

/** A field of a display schema. */
const field = (id: string, type: string | null, display: Record<string, unknown> = {}): SchemaField => ({
  id, type, label: { text: null, position: 'hidden' }, description: null, required: false, weight: 0, thirdPartySettings: {}, settings: { config: {}, display },
} as unknown as SchemaField)

/** A display schema. */
const display = (mode: string, schemaType: string, fields: SchemaField[]): Schema =>
  ({ id: `node--page--${mode}--${schemaType}`, resourceType: 'node--page', fields, groups: [], config: { entityType: 'node', bundle: 'page', mode, schemaType, filter: [], href: '' } } as unknown as Schema)

const custom = (format: string) => ({ date_format: 'custom', custom_date_format: format, timezone: 'UTC' })

// Each view mode shows the same fields with the same formatters, and differs in the formatters' settings alone.
const SCHEMAS: Record<string, Schema> = {
  'node--page--default--view': display('default', 'view', [field('title', 'string'), field('created', 'timestamp', custom('Y-m-d')), field('body', 'text_trimmed', { trim_length: 600 })]),
  'node--page--teaser--view': display('teaser', 'view', [field('title', 'string'), field('created', 'timestamp', custom('d/m/Y')), field('body', 'text_trimmed', { trim_length: 5 })]),
  'node--page--default--form': display('default', 'form', [field('title', 'string_textfield', { size: 60 }), field('created', 'datetime_timestamp')]),
}

/** A field's schema with its display's config, as DruxtEntity hands it. */
const embedded = (id: string, name: string): DruxtFieldSchema =>
  ({ config: SCHEMAS[id]!.config, ...SCHEMAS[id]!.fields.find((item) => item.id === name)! }) as DruxtFieldSchema

const CREATED = '2021-10-25T00:48:44+00:00'
const page: FakeResource = { ...pageNode, attributes: { ...pageNode.attributes, created: CREATED } }

let calls: Call[]

/** Mounts every given DruxtField on one page, each in an element named by its key. */
const mountFields = (fields: Record<string, Record<string, unknown>>) => mountSuspended(defineComponent({
  setup: () => () => h('main', Object.entries(fields).map(([name, props]) => h('section', { key: name, id: name }, [h(DruxtFieldComponent as Component, props)]))),
}))

/** The payload's keys for DruxtField's data. */
const fieldKeys = () => payloadKeys().filter((key) => key.startsWith('druxt:DruxtField'))

beforeAll(() => {
  const app = useNuxtApp().vueApp
  app.component('DruxtEntity', DruxtEntityComponent)
  app.component('DruxtField', DruxtFieldComponent)
})

beforeEach(() => {
  clearNuxtData()
  useDruxtStore().clearCache()
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    const schema = SCHEMAS[id]
    if (!schema) throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
    return schema
  })
  const fake = drupal({
    'GET /jsonapi': index('', ['node--page']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(page),
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
})

afterEach(() => vi.restoreAllMocks())

describe('a field\'s fetch key (#1140)', () => {
  describe('in an entity, which hands the field its schema and value', () => {
    it('keeps a field in a view and the same field in a form apart, the #1140 case', async () => {
      const wrapper = await mountFields({
        view: { schema: embedded('node--page--default--view', 'title'), modelValue: 'About Druxt' },
        form: { schema: embedded('node--page--default--form', 'title'), modelValue: 'About Druxt' },
      })
      await settle(() => expect(wrapper.find('#form input').exists()).toBe(true))
      // The view renders the formatter, and the form renders the widget.
      expect(wrapper.find('#view .druxt-field__item--string').text()).toBe('About Druxt')
      expect(wrapper.find('#view input').exists()).toBe(false)
      expect((wrapper.find('#form input').element as HTMLInputElement).value).toBe('About Druxt')
      expect(wrapper.find('#form .druxt-field__item--string').exists()).toBe(false)
      expect(fieldKeys()).toHaveLength(2)
    })

    it('keeps a date in two view modes apart when its formatter differs in settings alone', async () => {
      const wrapper = await mountFields({
        full: { schema: embedded('node--page--default--view', 'created'), modelValue: CREATED },
        teaser: { schema: embedded('node--page--teaser--view', 'created'), modelValue: CREATED },
      })
      await settle(() => expect(wrapper.find('#teaser time').exists()).toBe(true))
      // The pipeline computes a date's text and holds it in the fetched data, so each mode needs its own.
      expect(wrapper.find('#full time').text()).toBe('2021-10-25')
      expect(wrapper.find('#teaser time').text()).toBe('25/10/2021')
      expect(fieldKeys()).toHaveLength(2)
    })

    it('keeps a date of two entities apart in one view mode', async () => {
      const schema = embedded('node--page--default--view', 'created')
      const wrapper = await mountFields({
        first: { schema, modelValue: CREATED },
        second: { schema, modelValue: '2022-03-04T05:06:07+00:00' },
      })
      await settle(() => expect(wrapper.find('#second time').exists()).toBe(true))
      expect(wrapper.find('#first time').text()).toBe('2021-10-25')
      expect(wrapper.find('#second time').text()).toBe('2022-03-04')
      expect(fieldKeys()).toHaveLength(2)
    })

    it('renders text in two view modes from each mode\'s own settings, though the two share one key', async () => {
      const body = pageNode.attributes!.body
      const wrapper = await mountFields({
        full: { schema: embedded('node--page--default--view', 'body'), modelValue: body },
        teaser: { schema: embedded('node--page--teaser--view', 'body'), modelValue: body },
      })
      await settle(() => expect(wrapper.find('#teaser .druxt-field__item').exists()).toBe(true))
      // The fetched data of such a field is the wrapper alone, which the formatter and the field name decide. The
      // schema and the value are props, so the shared key shares nothing a mode owns.
      expect(wrapper.find('#full .druxt-field__item').text()).toBe('Druxt renders Drupal.')
      expect(wrapper.find('#teaser .druxt-field__item').text()).not.toBe('Druxt renders Drupal.')
      expect(wrapper.find('#teaser .druxt-field__item').text().length).toBeLessThanOrEqual(5)
      expect(fieldKeys()).toHaveLength(1)
    })
  })

  describe('standalone, where the field fetches its own schema and value', () => {
    const named = { type: 'node--page', uuid: PAGE_UUID, field: 'created' }

    it('keeps one field of one entity in two view modes apart', async () => {
      const wrapper = await mountFields({ full: { ...named }, teaser: { ...named, mode: 'teaser' } })
      await settle(() => {
        expect(wrapper.find('#full time').exists()).toBe(true)
        expect(wrapper.find('#teaser time').exists()).toBe(true)
      })
      expect(wrapper.find('#full time').text()).toBe('2021-10-25')
      expect(wrapper.find('#teaser time').text()).toBe('25/10/2021')
      expect(fieldKeys()).toHaveLength(2)
      // The two share the store, so the entity's field is read once.
      expect(requested(calls).filter((call) => call.includes(`/node/page/${PAGE_UUID}`))).toHaveLength(1)
    })

    it('keeps one field apart when a given display differs', async () => {
      const wrapper = await mountFields({
        own: { ...named },
        given: { ...named, display: { type: 'timestamp', settings: custom('Y') } },
      })
      await settle(() => {
        expect(wrapper.find('#own time').exists()).toBe(true)
        expect(wrapper.find('#given time').exists()).toBe(true)
      })
      expect(wrapper.find('#own time').text()).toBe('2021-10-25')
      expect(wrapper.find('#given time').text()).toBe('2021')
      expect(fieldKeys()).toHaveLength(2)
    })

    it('keeps useDruxtField() of one field in two view modes apart', async () => {
      const wrapper = await mountSuspended(defineComponent({
        setup() {
          const full = useDruxtField({ ...named })
          const teaser = useDruxtField({ ...named, mode: 'teaser' })
          const format = (schema?: DruxtFieldSchema) => schema?.settings?.display?.custom_date_format as string | undefined
          return () => h('main', [h('p', { id: 'full' }, format(full.schema.value)), h('p', { id: 'teaser' }, format(teaser.schema.value))])
        },
      }))
      await settle(() => expect(wrapper.find('#teaser').text()).toBe('d/m/Y'))
      expect(wrapper.find('#full').text()).toBe('Y-m-d')
      expect(payloadKeys().filter((key) => key.startsWith('druxt:useDruxtField'))).toHaveLength(2)
    })
  })
})
