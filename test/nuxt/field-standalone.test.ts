// cspell:ignore renderiza (Spanish test content)
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { createSSRApp, defineComponent, h, reactive, ref } from 'vue'
import type { Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { clearNuxtData, useNuxtApp } from '#imports'
import { develNotes, missingWrappers } from '@druxt/core/devel'
import { useDruxtStore } from '@druxt/core/store'
import type { Schema, SchemaField } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { useDruxtField } from '../../packages/entity/src/runtime/composables'
import { druxtFieldProps } from '../../packages/entity/src/runtime/props'
import { BASE_URL, drupal, FILE_UUID, fileResource, index, individual, json, PAGE_UUID, pageNode, requested, USER_UUID, userResource } from '../unit/fake-drupal'
import type { Call, FakeResource } from '../unit/fake-drupal'
import { nest, settle } from './helpers'
import { INHERITED_KEYS } from '../inherited'

enableAutoUnmount(afterEach)

/** A field of a display schema. */
const field = (id: string, type: string | null, display: Record<string, unknown> = {}, label: SchemaField['label'] = { text: null, position: 'hidden' }): SchemaField => ({
  id, type, label, description: null, required: false, weight: 0, thirdPartySettings: {}, settings: { config: {}, display },
} as unknown as SchemaField)

/** A display schema. */
const display = (resourceType: string, mode: string, fields: SchemaField[]): Schema => {
  const [entityType, bundle] = resourceType.split('--') as [string, string]
  return { id: `${resourceType}--${mode}--view`, resourceType, fields, groups: [], config: { entityType, bundle, mode, schemaType: 'view', filter: [], href: '' } } as unknown as Schema
}

const SCHEMAS: Record<string, Schema> = {
  'node--page--default--view': display('node--page', 'default', [
    field('body', 'text_default'),
    field('field_image', 'image', { image_link: '' }, { text: 'Image', position: 'above' }),
    field('uid', 'entity_reference_entity_view', { view_mode: 'compact' }),
    field('field_secret', 'string', {}, { text: 'Secret', position: 'above' }),
    { ...field('field_related', 'contrib_related_formatter'), settings: { config: {}, display: {}, storage: { target_type: 'user' } } } as SchemaField,
    field('created', 'timestamp', { date_format: 'custom', custom_date_format: 'Y-m-d', timezone: 'UTC' }),
    field('links', null),
  ]),
  // The form display holds the storage facts of fields the view display hides.
  'node--page--default--form': { ...display('node--page', 'default', [{ ...field('field_keywords', 'string_textfield', { size: 60 }), cardinality: -1 } as SchemaField]), id: 'node--page--default--form', config: { entityType: 'node', bundle: 'page', mode: 'default', schemaType: 'form', filter: [], href: '' } } as unknown as Schema,
  'user--user--default--view': display('user--user', 'default', [field('display_name', 'string')]),
  // A base field with no label text of its own, which takes Drupal's label for its entity type.
  'user--user--account--view': display('user--user', 'account', [field('name', 'string', {}, { text: null, position: 'above' })]),
}

// The page with an image, and the file's alt text in the relationship's meta.
const page: FakeResource = {
  ...pageNode,
  attributes: { ...pageNode.attributes, drupal_internal__nid: 4, field_keywords: 'druxt', created: '2021-10-25T00:48:44+00:00' },
  relationships: {
    ...pageNode.relationships,
    field_related: { data: { type: 'user--user', id: USER_UUID } },
    field_image: { data: { type: 'file--file', id: FILE_UUID, meta: { alt: 'The Druxt logo' } } as never },
  },
}

let calls: Call[]
let imported: string[]
/** The resource requests, without the index. */
const resourceCalls = () => requested(calls).filter((r) => !r.endsWith('/jsonapi'))
/** A request's query parameter. */
const param = (call: string, name: string) => new URL(`${BASE_URL}${call.split(' ')[1]}`).searchParams.get(name)

const site = (routes: Record<string, Parameters<typeof drupal>[0][string]> = {}) => {
  const fake = drupal({
    'GET /jsonapi': index('', ['node--page', 'user--user', 'file--file']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(page, [userResource, fileResource]),
    [`GET /jsonapi/user/user/${USER_UUID}`]: individual(userResource),
    [`GET /jsonapi/file/file/${FILE_UUID}`]: individual(fileResource),
    'GET /es/jsonapi': index('/es', ['node--page', 'user--user', 'file--file']),
    [`GET /es/jsonapi/node/page/${PAGE_UUID}`]: individual({ ...page, attributes: { ...page.attributes, body: { value: '<p>Druxt renderiza Drupal.</p>', format: 'basic_html', processed: '<p>Druxt renderiza Drupal.</p>' } } }),
    ...routes,
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
}

// DruxtField with wrapper candidates of its own: the file's one app registry would keep a global one.
const Field = (components: Record<string, Component> = {}) => nest(defineComponent({ ...DruxtFieldComponent, components }) as Component)
const candidates = () => [...missingWrappers.values()].filter((e) => e.component === 'DruxtField').map((e) => e.options)

beforeAll(() => {
  const app = useNuxtApp().vueApp
  app.component('DruxtEntity', DruxtEntityComponent)
  app.component('DruxtField', DruxtFieldComponent)
})

beforeEach(() => {
  clearNuxtData()
  imported = []
  useDruxtStore().clearCache()
  // As the schema service: a mode with no schema falls back to `default`, and a type with none is absent.
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    imported.push(id)
    const parts = id.split('--')
    parts[2] = 'default'
    const schema = SCHEMAS[id] || SCHEMAS[parts.join('--')]
    if (!schema) throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
    return schema
  })
  site()
})

afterEach(() => vi.restoreAllMocks())

describe('DruxtField, standalone', () => {
  it('renders a text field of a named entity with one request for that field', async () => {
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'body' } })
    await settle(() => expect(wrapper.find('div.druxt-field__item--text').exists()).toBe(true))
    expect(wrapper.find('div.druxt-field__item').element.innerHTML).toBe('<p>Druxt renders Drupal.</p>')
    expect(resourceCalls()).toHaveLength(1)
    // The test app runs in development, where the anchors add the entity's langcode, for the root's anchors.
    expect(param(resourceCalls()[0]!, 'fields[node--page]')).toBe('body,langcode')
    expect(param(resourceCalls()[0]!, 'include')).toBeNull()
    expect(imported).toEqual(['node--page--default--view'])
    // The same wrapper names as inside an entity.
    expect(candidates()).toContainEqual(['DruxtFieldTextDefaultBodyView', 'DruxtFieldTextDefaultBody', 'DruxtFieldTextDefaultView', 'DruxtFieldDefaultView', 'DruxtFieldTextDefault', 'DruxtFieldDefault'])
  })

  // In 1.x each field read for itself.
  it('renders the second of two fields sharing a read when the first unmounts before it ends', async () => {
    let answer: () => void = () => {}
    const held = new Promise<void>((resolve) => { answer = resolve })
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: async (call) => {
      await held
      return (individual(page) as (call: Call) => Response)(call)
    } })
    const Body = Field()
    const props = { type: 'node--page', uuid: PAGE_UUID, field: 'body' }
    const shown = ref(true)
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [shown.value ? h(Body, { ...props, key: 'first' }) : null, h(Body, { ...props, key: 'second' })]),
    }))
    await settle(() => expect(resourceCalls()).toHaveLength(1))
    shown.value = false
    await settle()
    answer()
    await settle(() => expect(wrapper.find('div.druxt-field__item--text').text()).toBe('Druxt renders Drupal.'))
    expect(resourceCalls()).toHaveLength(1)
  })

  // The origin an entity's root gives the fields inside it.
  it('renders one root around its label and items, with its origin\'s classes', async () => {
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'field_image', mode: 'full' } })
    await settle(() => expect(wrapper.find('img').exists()).toBe(true))
    const root = wrapper.find('div.druxt-field--standalone')
    expect(root.classes()).toEqual(['druxt-field', 'druxt-field--standalone', 'druxt-field--node--page', 'druxt-field--field-image'])
    expect(root.findAll(':scope > *').map((child) => child.classes()[0])).toEqual(['druxt-field__label', 'druxt-field__item'])
    // Inside an entity, the field has no root of its own.
    const embedded = await mountSuspended(nest(DruxtEntityComponent as Component), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(embedded.find('.druxt-field__item--text').exists()).toBe(true))
    expect(embedded.find('.druxt-field').exists()).toBe(false)
  })

  it('renders an image field, its file included in the one request', async () => {
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'field_image' } })
    await settle(() => expect(wrapper.find('div.druxt-field__item > img').exists()).toBe(true))
    expect(wrapper.find('img').attributes()).toMatchObject({ src: 'https://drupal.test/sites/default/files/druxt.png', alt: 'The Druxt logo' })
    expect(wrapper.find('.druxt-field__label').text()).toBe('Image')
    expect(resourceCalls()).toHaveLength(1)
    expect(param(resourceCalls()[0]!, 'fields[node--page]')).toBe('field_image,langcode')
    expect(param(resourceCalls()[0]!, 'include')).toBe('field_image')
  })

  it('renders through a given display\'s formatter, settings and label, its candidates naming that formatter, from the default display', async () => {
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'body', display: { type: 'text_trimmed', settings: { trim_length: 5 }, label: 'Summary' } } })
    await settle(() => expect(wrapper.find('.druxt-field__item--text-trimmed').exists()).toBe(true))
    expect(wrapper.find('.druxt-field__item').text()).toBe('Druxt')
    expect(wrapper.find('.druxt-field__label').text()).toBe('Summary')
    expect(imported).toEqual(['node--page--default--view'])
    await settle(() => expect(candidates()[0]?.[0]).toBe('DruxtFieldTextTrimmedBodyView'))
  })

  it('makes no extra request or schema read beside a DruxtEntity of the same entity', async () => {
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [
        h(DruxtEntityComponent as Component, { type: 'node--page', uuid: PAGE_UUID }),
        h('aside', [h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: 'body' })]),
      ]),
    }))
    await settle(() => expect(wrapper.find('aside .druxt-field__item--text').exists()).toBe(true))
    await settle()
    // The entity's own request only, which includes its image and author: the field waits for it.
    expect(resourceCalls().filter((r) => r.includes('/node/page/')).map((r) => r.split('?')[0])).toEqual([`GET /jsonapi/node/page/${PAGE_UUID}`])
    expect(imported.filter((id) => id.startsWith('node--page'))).toEqual(['node--page--default--view'])
  })

  it('includes a relationship and renders its entity in the display\'s view mode, without a request of its own', async () => {
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'uid' } })
    await settle(() => expect(wrapper.find('.druxt-field__item--string').exists()).toBe(true))
    expect(wrapper.find('.druxt-field__item--display-name').text()).toBe('Druxt')
    expect(wrapper.findComponent({ name: 'DruxtEntity' }).props()).toMatchObject({ type: 'user--user', uuid: USER_UUID, mode: 'compact' })
    expect(resourceCalls()).toHaveLength(1)
    expect(param(resourceCalls()[0]!, 'include')).toBe('uid')
    expect(imported).toContain('user--user--compact--view')
  })

  it('hydrates without a request, its v-model holding the value', async () => {
    const Page = (model: { value?: unknown }) => defineComponent({
      setup: () => () => h('main', [h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: 'body', 'onUpdate:modelValue': (value: unknown) => { model.value = value } })]),
    })
    const first = await mountSuspended(Page({}))
    await settle(() => expect(first.find('.druxt-field__item').exists()).toBe(true))
    const data = { ...useNuxtApp().payload.data }
    first.unmount()

    // The browser: an empty store, rendering from the server's payload.
    useDruxtStore().clearCache()
    calls.length = 0
    const nuxtApp = useNuxtApp()
    Object.assign(nuxtApp.payload.data, data)
    const model: { value?: unknown } = {}
    const app = createSSRApp(Page(model))
    Object.assign(app._context.provides, nuxtApp.vueApp._context.provides)
    Object.assign(app._context.components, nuxtApp.vueApp._context.components)
    app.config.globalProperties = nuxtApp.vueApp.config.globalProperties
    nuxtApp.isHydrating = true
    let html: string
    try {
      html = await renderToString(app)
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(html).toContain('<p>Druxt renders Drupal.</p>')
    expect(calls).toEqual([])
    expect(model.value).toEqual(pageNode.attributes!.body)
  })

  it('renders the error path for an entity Drupal denies', async () => {
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: () => json({ errors: [{ status: '403', title: 'Forbidden', detail: `Denied at ${BASE_URL}.` }] }, 403) })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'body' } })
    await settle(() => expect(wrapper.find('.druxt-debug').exists()).toBe(true))
    expect(wrapper.find('summary').text()).toContain('Forbidden')
    expect(wrapper.text()).not.toContain('drupal.test')
  })

  it('renders nothing for a field the display does not show, without a request, and names it in development', async () => {
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'field_hidden' } })
    await settle(() => expect([...develNotes.values()].map((n) => n.summary)).toContain('field_hidden is not in the node--page default view display.'))
    expect(wrapper.find('.druxt-field__item').exists()).toBe(false)
    expect(wrapper.text()).toBe('')
    expect(resourceCalls()).toEqual([])
    // No root either: there is nothing to put in one.
    expect(wrapper.find('div').exists()).toBe(false)
    wrapper.unmount()
    expect([...develNotes.values()].map((n) => n.summary)).not.toContain('field_hidden is not in the node--page default view display.')
  })

  it('renders nothing for a field of a display the schema filter excluded, without falling back or a request, and names the filter', async () => {
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
      imported.push(id)
      throw Object.assign(new Error(`Druxt schema excluded by druxt.schema.filter: ${id}`), { excluded: true, id })
    })
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'body', mode: 'teaser' } })
    await settle(() => expect([...develNotes.values()].map((n) => n.summary)).toContain('druxt.schema.filter excluded the node--page--teaser--view display, so body has no schema.'))
    expect(wrapper.text()).toBe('')
    expect(wrapper.find('.druxt-debug').exists()).toBe(false)
    expect(imported).toEqual(['node--page--teaser--view'])
    expect(resourceCalls()).toEqual([])
  })

  // A field and an entity type are a site's own names. Either can be one every object inherits a member for, such as
  // `constructor`.
  it.each(INHERITED_KEYS)('renders nothing for a field named %s that the entity lacks, and names it in development', async (name) => {
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: name, display: { type: 'string' } } })
    await settle(() => expect([...develNotes.values()].map((n) => n.summary)).toContain(`Drupal did not return ${name} of node--page.`))
    expect(wrapper.text()).toBe('')
  })

  it.each(INHERITED_KEYS)('asks for no internal id of an entity type named %s when a field links to its entity', async (name) => {
    const type = `${name}--thing`
    site({ [`GET /jsonapi/${name}/thing/${PAGE_UUID}`]: individual({ type, id: PAGE_UUID, attributes: { title: 'Linked', path: { alias: '/linked' } } }) })
    const wrapper = await mountSuspended(Field(), { props: { type, uuid: PAGE_UUID, field: 'title', display: { type: 'string', settings: { link_to_entity: true }, label: false } } })
    await settle(() => expect(wrapper.text()).toBe('Linked'))
    expect(param(resourceCalls()[0]!, `fields[${type}]`)).toBe('title,path,langcode')
  })

  it('renders nothing for a field Drupal does not return, and names it in development', async () => {
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'field_secret' } })
    await settle(() => expect([...develNotes.values()].map((n) => n.summary)).toContain('Drupal did not return field_secret of node--page.'))
    expect(wrapper.find('.druxt-field__item').exists()).toBe(false)
    // Its visible label goes too, and it names no wrapper.
    expect(wrapper.find('.druxt-field__label').exists()).toBe(false)
    expect(wrapper.text()).toBe('')
    // No root either: there is nothing to put in one.
    expect(wrapper.find('div').exists()).toBe(false)
    expect(resourceCalls()).toHaveLength(1)
  })

  // Drupal answers an empty field with null, and an empty reference with `data: null`, so the emptiness is known
  // before the render.
  describe('an empty field', () => {
    const EMPTY = 'b0b0b0b0-0000-4000-8000-0000000000ee'
    const empty: FakeResource = { ...page, id: EMPTY, attributes: { ...page.attributes, field_secret: null }, relationships: { ...page.relationships, field_image: { data: null } as never } }
    beforeEach(() => site({ [`GET /jsonapi/node/page/${EMPTY}`]: individual(empty) }))

    it.each([['a reference', 'field_image', 'Image'], ['a value', 'field_secret', 'Secret']])('renders nothing standalone, label included, for %s', async (_kind, id, label) => {
      const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: EMPTY, field: id } })
      await settle(() => expect(resourceCalls()).toHaveLength(1))
      await settle()
      expect(wrapper.text()).not.toContain(label)
      expect(wrapper.find('div').exists()).toBe(false)
      // Positive control: the same field of an entity that has a value renders its label.
      const full = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'field_image' } })
      await settle(() => expect(full.find('.druxt-field__label').text()).toBe('Image'))
    })

    it.each([['a reference', 'field_image', 'Image', { data: null }, true], ['a value', 'field_secret', 'Secret', null, false]])('renders nothing inside an entity, label included, for %s', async (_kind, id, label, value, relationship) => {
      const entity = await mountSuspended(nest(DruxtEntityComponent as Component), { props: { type: 'node--page', uuid: EMPTY } })
      await settle(() => expect(entity.find('.druxt-entity').exists()).toBe(true))
      expect(entity.text()).not.toContain(label)
      // Given its schema and an empty value, as an entity's slot renders it.
      const schema = { config: SCHEMAS['node--page--default--view']!.config, ...SCHEMAS['node--page--default--view']!.fields.find((field) => field.id === id)! }
      const field = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema, relationship, modelValue: value })]) }))
      await settle()
      expect(field.find('main').element.innerHTML).not.toContain(label)
      expect(field.find('main').text()).toBe('')
    })

    // Drupal counts a string item of '' as empty, and so does an entity's view, which leaves the field out.
    it('renders nothing standalone, label included, for a value of an empty string', async () => {
      const BLANK = 'b0b0b0b0-0000-4000-8000-0000000000ef'
      site({ [`GET /jsonapi/node/page/${BLANK}`]: individual({ ...page, id: BLANK, attributes: { ...page.attributes, field_secret: '' } }) })
      const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: BLANK, field: 'field_secret' } })
      await settle(() => expect(resourceCalls()).toHaveLength(1))
      await settle()
      expect(wrapper.text()).not.toContain('Secret')
      expect(wrapper.find('div').exists()).toBe(false)
    })
  })

  it('throws a TypeError naming the conflict when given a schema and an entity both', async () => {
    const schema = { config: SCHEMAS['node--page--default--view']!.config, ...SCHEMAS['node--page--default--view']!.fields[0]! }
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(mountSuspended(DruxtFieldComponent as Component, { props: { schema, type: 'node--page', uuid: PAGE_UUID, field: 'body' } }))
      .rejects.toThrow(new TypeError('DruxtField takes a schema, or a type, uuid and field, not both: it was given schema and type, uuid, field.'))
  })

  it('gives useDruxtField() the same schema, items, label and kind for a named entity', async () => {
    const seen: Array<ReturnType<typeof useDruxtField>> = []
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const result = useDruxtField({ type: 'node--page', uuid: PAGE_UUID, field: 'field_image' })
        seen.push(result)
        return () => h('p', result.label.value.text)
      },
    }))
    await settle(() => expect(wrapper.find('p').text()).toBe('Image'))
    const [result] = seen
    expect(result!.kind.value).toBe('image')
    expect(result!.relationship.value).toBe(true)
    expect(result!.items.value).toEqual([{ type: 'file--file', uuid: FILE_UUID, mode: 'default', meta: { alt: 'The Druxt logo' } }])
    expect(result!.schema.value).toMatchObject({ id: 'field_image', type: 'image', config: { schemaType: 'view' } })
    expect(resourceCalls()).toHaveLength(1)
  })

  it('gives useDruxtField() the label of its entity type\'s base field, as the component shows it', async () => {
    const named = { type: 'user--user', uuid: USER_UUID, field: 'name', mode: 'account' }
    const component = await mountSuspended(Field(), { props: named })
    await settle(() => expect(component.find('.druxt-field__label').exists()).toBe(true))
    expect(component.find('.druxt-field__label').text()).toBe('Name')
    const seen: Array<ReturnType<typeof useDruxtField>> = []
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const result = useDruxtField(named)
        seen.push(result)
        return () => h('p', result.items.value.join())
      },
    }))
    await settle(() => expect(wrapper.find('p').text()).toBe('druxt'))
    expect(seen[0]!.label.value).toEqual({ text: 'Name', position: 'above' })
  })

  // The built-in labels are English, so an entity in another language shows none, standalone as in its entity.
  it('shows no built-in English label for an entity in another language', async () => {
    site({ [`GET /jsonapi/user/user/${USER_UUID}`]: individual({ ...userResource, attributes: { ...userResource.attributes, langcode: 'es' } }) })
    const named = { type: 'user--user', uuid: USER_UUID, field: 'name', mode: 'account' }
    const component = await mountSuspended(Field(), { props: named })
    await settle(() => expect(component.text()).toContain('druxt'))
    expect(component.find('.druxt-field__label').exists()).toBe(false)
    const seen: Array<ReturnType<typeof useDruxtField>> = []
    clearNuxtData()
    useDruxtStore().clearCache()
    calls.length = 0
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const result = useDruxtField(named)
        seen.push(result)
        return () => h('p', result.items.value.join())
      },
    }))
    await settle(() => expect(wrapper.find('p').text()).toBe('druxt'))
    expect(seen[0]!.label.value).toEqual({ position: 'hidden' })
    expect(param(resourceCalls()[0]!, 'fields[user--user]')).toBe('name,langcode')
  })

  it('gives useDruxtField() the errors it was given for a named entity\'s field', async () => {
    const errors = [{ status: '422', detail: 'body: This value should not be null.', source: { pointer: '/data/attributes/body' } }]
    const seen: Array<ReturnType<typeof useDruxtField>> = []
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        seen.push(useDruxtField({ type: 'node--page', uuid: PAGE_UUID, field: 'body', errors }), useDruxtField({ type: 'node--page', uuid: PAGE_UUID, field: 'body' }))
        return () => h('p', seen[0]!.kind.value)
      },
    }))
    await settle(() => expect(wrapper.find('p').text()).toBe('text'))
    expect(seen[0]!.errors.value).toEqual(errors)
    expect(seen[1]!.errors.value).toEqual([])
  })

  it('throws from useDruxtField() for a named entity\'s field in a form, as the component does', async () => {
    const form = { type: 'node--page', uuid: PAGE_UUID, field: 'field_keywords', schemaType: 'form' }
    const refused = new TypeError('DruxtField renders a standalone field in a view only, not the form schema type.')
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(mountSuspended(DruxtFieldComponent as Component, { props: form })).rejects.toThrow(refused)
    await expect(mountSuspended(defineComponent({
      setup() {
        const { kind } = useDruxtField(form)
        return () => h('p', kind.value)
      },
    }))).rejects.toThrow(refused)
    expect(imported).toEqual([])
  })

  // Nuxt reads the field again when its key changes, and every input is in the key.
  it('reads the field again through useDruxtField() when the language or the entity it names changes', async () => {
    const other = '0b9f7a2e-5d1c-4c3a-9f0e-6f6f0c3f9a11'
    site({ [`GET /jsonapi/node/page/${other}`]: individual({ ...page, id: other, attributes: { ...page.attributes, body: { value: '<p>Another page.</p>', format: 'basic_html', processed: '<p>Another page.</p>' } } }) })
    const named = reactive<{ type: string, uuid: string, field: string, langcode?: string }>({ type: 'node--page', uuid: PAGE_UUID, field: 'body' })
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const { model } = useDruxtField(named)
        return () => h('p', (model.value as { processed?: string } | undefined)?.processed)
      },
    }))
    await settle(() => expect(wrapper.find('p').text()).toBe('<p>Druxt renders Drupal.</p>'))
    named.langcode = 'es'
    await settle(() => expect(wrapper.find('p').text()).toBe('<p>Druxt renderiza Drupal.</p>'))
    named.langcode = undefined
    named.uuid = other
    await settle(() => expect(wrapper.find('p').text()).toBe('<p>Another page.</p>'))
    expect(resourceCalls().map((call) => call.split('?')[0])).toEqual([`GET /jsonapi/node/page/${PAGE_UUID}`, `GET /es/jsonapi/node/page/${PAGE_UUID}`, `GET /jsonapi/node/page/${other}`])
  })

  it('renders a field the view display hides through a given display, its storage from the form display', async () => {
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'title', display: { type: 'string' } } })
    await settle(() => expect(wrapper.find('.druxt-field__item--string').exists()).toBe(true))
    expect(wrapper.find('.druxt-field__item').text()).toBe('About Druxt')
    expect(param(resourceCalls()[0]!, 'fields[node--page]')).toBe('title,langcode')
    expect(imported).toEqual(['node--page--default--view', 'node--page--default--form'])

    const keywords = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'field_keywords', display: { type: 'string', label: 'Keywords' } } })
    await settle(() => expect(keywords.find('.druxt-field__item--field-keywords').exists()).toBe(true))
    // The form display's cardinality: a field that allows several values, holding one.
    expect(keywords.find('.druxt-field__item').classes()).toContain('druxt-field__item--multiple')
    // A standalone field renders a list as an embedded one does, one list item for the one value.
    expect(keywords.find('ul.druxt-field__items.druxt-field__items--field-keywords').findAll('li.druxt-field__item')).toHaveLength(1)
    expect(keywords.find('.druxt-field__label').text()).toBe('Keywords')
  })

  it('requests the entity\'s path for a formatter that links to the entity, and links to it', async () => {
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'title', display: { type: 'string', settings: { link_to_entity: true }, label: false } } })
    await settle(() => expect(wrapper.find('div.druxt-field__item > a').exists()).toBe(true))
    expect(wrapper.find('a').attributes('href')).toBe('/about-druxt')
    expect(wrapper.find('a').text()).toBe('About Druxt')
    expect(param(resourceCalls()[0]!, 'fields[node--page]')).toBe('title,path,drupal_internal__nid,langcode')
  })

  it('includes a relationship by its storage\'s target type, whatever its formatter', async () => {
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'field_related' } })
    await settle(() => expect(resourceCalls()).toHaveLength(1))
    await settle()
    expect(param(resourceCalls()[0]!, 'include')).toBe('field_related')
    expect(wrapper.find('.druxt-debug').exists()).toBe(false)
  })

  it('requests and renders under the URL\'s language prefix, and hands the wrapper that language', async () => {
    const seen: Array<Record<string, unknown>> = []
    const Wrapper = defineComponent({
      props: { ...druxtFieldProps, modelValue: { type: null, default: undefined } },
      setup(props, { slots }) {
        return () => {
          seen.push({ ...props })
          return h('section', slots.default?.())
        }
      },
    })
    const wrapper = await mountSuspended(Field({ DruxtFieldTextDefault: Wrapper }), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'body', langcode: 'es' } })
    await settle(() => expect(wrapper.find('section .druxt-field__item').exists()).toBe(true))
    expect(wrapper.find('.druxt-field__item').element.innerHTML).toBe('<p>Druxt renderiza Drupal.</p>')
    expect(resourceCalls()).toEqual([`GET /es/jsonapi/node/page/${PAGE_UUID}?fields%5Bnode--page%5D=${encodeURIComponent('body,langcode')}`])
    expect(seen.at(-1)).toMatchObject({ langcode: 'es', type: 'node--page', uuid: PAGE_UUID, field: 'body' })
  })

  it('renders first in the tree, before its DruxtEntity, with no request of its own', async () => {
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [
        h('aside', [h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: 'body' })]),
        h(DruxtEntityComponent as Component, { type: 'node--page', uuid: PAGE_UUID }),
      ]),
    }))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--body')).toHaveLength(2))
    await settle()
    // The entity reads its schema and entity in fewer steps, so its request is in flight when the field asks, and the
    // field waits for it.
    expect(resourceCalls().filter((r) => r.includes('/node/page/')).map((r) => r.split('?')[0])).toEqual([`GET /jsonapi/node/page/${PAGE_UUID}`])
    expect(imported.filter((id) => id.startsWith('node--page'))).toEqual(['node--page--default--view'])
  })

  // A views fields row or a Layout Builder section renders several fields of one entity at once.
  it('reads several fields of one entity in one request, the union of their fields and includes', async () => {
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [
        h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: 'body' }),
        h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: 'field_image' }),
        h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: 'created' }),
      ]),
    }))
    await settle(() => expect(wrapper.find('img').exists()).toBe(true))
    await settle(() => expect(wrapper.find('.druxt-field__item--text').exists()).toBe(true))
    await settle()
    expect(resourceCalls()).toHaveLength(1)
    expect(param(resourceCalls()[0]!, 'fields[node--page]')!.split(',').sort()).toEqual(['body', 'created', 'field_image', 'langcode'])
    expect(param(resourceCalls()[0]!, 'include')).toBe('field_image')
    expect(wrapper.find('time').exists()).toBe(true)
  })

  it('keeps the reads of different entities, and of different languages, apart', async () => {
    const other = { ...page, id: 'b0b0b0b0-0000-4000-8000-0000000000aa' }
    site({ [`GET /jsonapi/node/page/${other.id}`]: individual(other) })
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [
        h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: 'body' }),
        h(DruxtFieldComponent as Component, { type: 'node--page', uuid: other.id, field: 'body' }),
        h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: 'body', langcode: 'es' }),
      ]),
    }))
    await settle(() => expect(wrapper.findAll('.druxt-field__item--text')).toHaveLength(3))
    expect(resourceCalls().map((r) => r.split('?')[0])).toEqual(expect.arrayContaining([`GET /jsonapi/node/page/${PAGE_UUID}`, `GET /jsonapi/node/page/${other.id}`, `GET /es/jsonapi/node/page/${PAGE_UUID}`]))
    expect(resourceCalls()).toHaveLength(3)
  })

  it('fails only the read whose include Drupal refuses, not the rest of its batch', async () => {
    site({
      [`GET /jsonapi/node/page/${PAGE_UUID}`]: (call: Call) => new URL(call.url).searchParams.get('include')?.includes('field_image')
        ? json({ errors: [{ status: '400', title: 'Bad Request' }] }, 400)
        : (individual(page, [userResource, fileResource]) as (call: Call) => Response)(call),
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [
        h('section', { class: 'body' }, [h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: 'body' })]),
        h('section', { class: 'image' }, [h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: 'field_image' })]),
      ]),
    }))
    await settle(() => expect(wrapper.find('.body .druxt-field__item--text').exists()).toBe(true))
    await settle()
    expect(wrapper.find('.image img').exists()).toBe(false)
    // The batch, then each read alone.
    expect(resourceCalls()).toHaveLength(3)
  })

  it('reports a denied entity to each field of a batch, with one request', async () => {
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403) })
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [
        h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: 'body' }),
        h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: 'created' }),
      ]),
    }))
    await settle(() => expect(wrapper.findAll('.druxt-debug')).toHaveLength(2))
    expect(resourceCalls()).toHaveLength(1)
  })

  it('renders a date field\'s text, computed in the pipeline', async () => {
    const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'created' } })
    await settle(() => expect(wrapper.find('div.druxt-field__item > time').exists()).toBe(true))
    expect(wrapper.find('time').text()).toBe('2021-10-25')
    expect(wrapper.find('time').attributes('datetime')).toBe('2021-10-25T00:48:44+00:00')
  })

  it('gives useDruxtField() the failure of a denied entity, without the backend URL', async () => {
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: () => json({ errors: [{ status: '403', title: 'Forbidden', detail: `Denied at ${BASE_URL}.` }] }, 403) })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const seen: Array<ReturnType<typeof useDruxtField>> = []
    const wrapper = await mountSuspended(defineComponent({
      setup() {
        const result = useDruxtField({ type: 'node--page', uuid: PAGE_UUID, field: 'body' })
        seen.push(result)
        return () => h('p', result.error.value ? 'failed' : 'loading')
      },
    }))
    await settle(() => expect(wrapper.find('p').text()).toBe('failed'))
    expect((seen[0]!.error.value as { statusCode?: number }).statusCode).toBe(403)
    expect(JSON.stringify(seen[0]!.error.value)).not.toContain('drupal.test')
    expect(seen[0]!.items.value).toEqual([])
  })

  it('clears the v-model it set when its field changes to one with nothing to render', async () => {
    const field = ref('body')
    const model = ref<unknown>()
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: field.value, modelValue: model.value, 'onUpdate:modelValue': (value: unknown) => { model.value = value } }),
    }))
    await settle(() => expect(model.value).toEqual(pageNode.attributes!.body))
    field.value = 'field_hidden'
    await settle(() => expect(model.value).toBeUndefined())
    expect(wrapper.find('.druxt-field__item').exists()).toBe(false)
  })

  it('keeps the v-model empty when a read for its previous field answers after the field changed', async () => {
    // The page's read waits until the test lets it go.
    let release: (() => void) | undefined
    site({
      [`GET /jsonapi/node/page/${PAGE_UUID}`]: (call) => new Promise<Response>((resolve) => {
        release = () => resolve((individual(page, [userResource, fileResource]) as (call: Call) => Response)(call))
      }),
    })
    const field = ref('body')
    const model = ref<unknown>()
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: field.value, modelValue: model.value, 'onUpdate:modelValue': (value: unknown) => { model.value = value } }),
    }))
    await settle(() => expect(release).toBeDefined())
    // The field changes to one the display hides, which reads nothing, and then the body's read answers.
    field.value = 'field_hidden'
    await settle(() => expect([...develNotes.values()].map((n) => n.summary)).toContain('field_hidden is not in the node--page default view display.'))
    release!()
    await settle()
    expect(model.value).toBeUndefined()
    expect(wrapper.find('.druxt-field__item').exists()).toBe(false)
  })

  describe('follows the store\'s copy of its value', () => {
    const body = (text: string) => ({ value: text, format: 'basic_html', processed: `<p>${text}</p>` })
    /** Puts a copy of the page in the store, as another reader of it does. */
    const store = (resource: Partial<FakeResource>) => useDruxtStore().addResource({ resource: { data: { ...page, ...resource } as never } })

    it('renders a newer value, with no request and without going empty on the way', async () => {
      const model: { value?: unknown } = {}
      const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'body', 'onUpdate:modelValue': (value: unknown) => { model.value = value } }, attachTo: document.body })
      await settle(() => expect(wrapper.text()).toBe('Druxt renders Drupal.'))
      const seen = new Set<string>()
      const observer = new MutationObserver(() => seen.add(document.body.textContent!.includes('Druxt') ? 'old' : document.body.textContent!.includes('Newer') ? 'new' : 'empty'))
      observer.observe(document.body, { childList: true, subtree: true, characterData: true })
      calls.length = 0
      store({ attributes: { ...page.attributes, langcode: 'en', body: body('Newer.') } })
      await settle(() => expect(wrapper.text()).toBe('Newer.'))
      observer.disconnect()
      expect([...seen]).not.toContain('empty')
      expect(model.value).toMatchObject(body('Newer.'))
      expect(calls).toEqual([])
    })

    it('renders the entity a relationship now names', async () => {
      const other = 'c0c0c0c0-0000-4000-8000-00000000000c'
      site({ [`GET /jsonapi/user/user/${other}`]: individual({ ...userResource, id: other, attributes: { ...userResource.attributes, display_name: 'Other' } }) })
      const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'uid' } })
      await settle(() => expect(wrapper.find('.druxt-field__item--display-name').text()).toBe('Druxt'))
      store({ relationships: { ...page.relationships, uid: { data: { type: 'user--user', id: other } } } })
      await settle(() => expect(wrapper.find('.druxt-field__item--display-name').text()).toBe('Other'))
    })

    // The entity's path and language are not the field's value. The field renders them beside it.
    it('links to the entity\'s new path when only the path changes, with no request', async () => {
      const link = { type: 'string', label: false, settings: { link_to_entity: true } }
      const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'field_keywords', display: link } })
      await settle(() => expect(wrapper.find('a').exists()).toBe(true))
      const before = wrapper.find('a').attributes('href')
      calls.length = 0
      store({ attributes: { ...page.attributes, langcode: 'en', path: { alias: '/moved', pid: 1, langcode: 'en' } } })
      await settle(() => expect(wrapper.find('a').attributes('href')).toBe('/moved'))
      expect(before).not.toBe('/moved')
      expect(wrapper.text()).toBe('druxt')
      expect(calls).toEqual([])
    })

    it('names the entity\'s new language on its root when only the language changes', async () => {
      const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'body' } })
      await settle(() => expect(wrapper.text()).toBe('Druxt renders Drupal.'))
      store({ attributes: { ...page.attributes, langcode: 'en' } })
      await settle(() => expect(wrapper.find('.druxt-field--standalone').attributes('data-druxt-langcode')).toBe('en'))
      store({ attributes: { ...page.attributes, langcode: 'es' } })
      await settle(() => expect(wrapper.find('.druxt-field--standalone').attributes('data-druxt-langcode')).toBe('es'))
    })

    it('keeps its value, and reads nothing, when the store has no copy, a copy of other fields or the same value', async () => {
      const wrapper = await mountSuspended(Field(), { props: { type: 'node--page', uuid: PAGE_UUID, field: 'body' } })
      await settle(() => expect(wrapper.text()).toBe('Druxt renders Drupal.'))
      const { body: _body, ...others } = page.attributes!
      calls.length = 0
      useDruxtStore().clearCache()
      await settle()
      store({ attributes: { ...others, title: 'New title' } })
      await settle()
      store({ attributes: { ...page.attributes, title: 'Newer title' } })
      await settle()
      expect(wrapper.text()).toBe('Druxt renders Drupal.')
      expect(calls).toEqual([])
      // It still follows the store after all three.
      store({ attributes: { ...page.attributes, langcode: 'en', body: body('Newer.') } })
      await settle(() => expect(wrapper.text()).toBe('Newer.'))
    })
  })

  it('never hands an embedded field the standalone props a wrapper passes through its slot attributes', async () => {
    const Wrapper = defineComponent({
      setup: (_props, { slots }) => () => h('article', slots.body?.({ type: 'node--page', uuid: PAGE_UUID, field: 'body', mode: 'full', display: { type: 'string' }, class: 'kept' })),
    })
    const Entity = nest(defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePage: Wrapper } }) as Component)
    const wrapper = await mountSuspended(Entity, { props: { type: 'node--page', uuid: PAGE_UUID } })
    // Given both a schema and an entity, DruxtField would throw.
    await settle(() => expect(wrapper.find('article div.druxt-field__item--text').exists()).toBe(true))
  })
})
