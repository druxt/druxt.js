// cspell:ignore acerca (Spanish test content)
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { computed, defineComponent, h, provide, ref } from 'vue'
import type { Component, Ref } from 'vue'
import { clearNuxtData, useNuxtApp, useRuntimeConfig } from '#imports'
import { DRUXT_QUIET, useDruxtFileUrl } from '@druxt/core/runtime'
import { develNotes, missingWrappers } from '@druxt/core/devel'
import { useDruxtStore } from '@druxt/core/store'
import type { DruxtFieldSchema, Schema } from '@druxt/schema/types'
import type { DruxtDevtoolsChannel } from '@druxt/devtools'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { DRUXT_FIELD_ENTITY } from '../../packages/entity/src/runtime/contract'
import { druxtFieldProps } from '../../packages/entity/src/runtime/props'
import { useDruxtField } from '../../packages/entity/src/runtime/composables'
import { drupal, FILE_UUID, fileResource, index, individual, PAGE_UUID, requested, umamiPageNode, USER_UUID, userResource } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import { nest, settle } from './helpers'
import cardView from '../__fixtures__/schemas/node--article--card--view.json'
import pageForm from '../__fixtures__/schemas/node--page--default--form.json'
import pageView from '../__fixtures__/schemas/node--page--default--view.json'

enableAutoUnmount(afterEach)

const SCHEMAS = { 'node--page--default--view': pageView, 'node--page--default--form': pageForm } as unknown as Record<string, Schema>

/** A field's schema from a display schema fixture, with the display's config, as DruxtEntity hands it. */
const fromDisplay = (schema: unknown, id: string): DruxtFieldSchema => {
  const display = schema as Schema
  return { config: display.config, ...display.fields.find((field) => field.id === id)! }
}

/** A field's schema, for a formatter or widget the fixtures lack. */
const fieldSchema = (overrides: Omit<Partial<DruxtFieldSchema>, 'settings'> & { settings?: Record<string, unknown> }, schemaType = 'view'): DruxtFieldSchema => ({
  id: 'field_test',
  description: '',
  label: { text: null, position: null },
  required: false,
  type: 'string',
  weight: 0,
  thirdPartySettings: {},
  ...overrides,
  settings: { config: {}, display: {}, ...overrides.settings },
  config: { entityType: 'node', bundle: 'page', mode: 'default', schemaType, filter: [], href: '' },
} as unknown as DruxtFieldSchema)

/** The wrapper names a DruxtField with no wrapper reported to the development tools. */
const candidates = () => [...missingWrappers.values()].filter((e) => e.component === 'DruxtField').map((e) => e.options)

let calls: Call[]
const resourceCalls = () => requested(calls).filter((r) => !r.endsWith('/jsonapi'))

/** The DruxtEntityForm a relationship's form item renders: a later task's, so it records its props. */
let forms: Array<Record<string, unknown>> = []
const DruxtEntityForm = defineComponent({
  name: 'DruxtEntityForm',
  inheritAttrs: false,
  setup(_props, { attrs }) {
    return () => {
      forms.push({ ...attrs })
      return h('form', { class: 'entity-form-stub' })
    }
  },
})

beforeAll(() => {
  const app = useNuxtApp().vueApp
  app.component('DruxtEntity', DruxtEntityComponent)
  app.component('DruxtField', DruxtFieldComponent)
  app.component('DruxtEntityForm', DruxtEntityForm)
})

beforeEach(() => {
  forms = []
  useDruxtStore().clearCache()
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    const schema = SCHEMAS[id]
    if (!schema) throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
    return schema
  })
  const fake = drupal({
    'GET /jsonapi': index('', ['node--page', 'user--user', 'file--file']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(umamiPageNode, [userResource]),
    [`GET /jsonapi/user/user/${USER_UUID}`]: individual(userResource),
    [`GET /jsonapi/file/file/${FILE_UUID}`]: individual(fileResource),
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
})

afterEach(() => vi.restoreAllMocks())

interface Mounted {
  schema: Ref<DruxtFieldSchema>
  value: Ref<unknown>
  updates: unknown[]
}

/**
 * Mounts DruxtField in a parent that binds its v-model, as DruxtEntity does, and records each update.
 * Wrapper candidates are the module's own `components`: the file's one app registry would keep a global one.
 */
const mountField = async (props: { schema: DruxtFieldSchema, value?: unknown, relationship?: boolean, langcode?: string, errors?: unknown[] }, components: Record<string, Component> = {}, slots?: Record<string, unknown>) => {
  const Field = nest(defineComponent({ ...DruxtFieldComponent, components }) as Component)
  const state: Mounted = { schema: ref(props.schema) as Ref<DruxtFieldSchema>, value: ref(props.value), updates: [] }
  const wrapper = await mountSuspended(defineComponent({
    setup: () => () => h(Field, {
      schema: state.schema.value,
      relationship: props.relationship,
      langcode: props.langcode,
      errors: props.errors,
      modelValue: state.value.value,
      'onUpdate:modelValue': (next: unknown) => {
        state.updates.push(next)
        state.value.value = next
      },
    }, slots),
  }))
  return { wrapper, ...state }
}

/** A wrapper that records its props, its slots' names and useDruxtField(), and renders the default slot. */
const recording = (seen: Array<Record<string, unknown>>) => defineComponent({
  props: { ...druxtFieldProps, modelValue: { type: null, default: undefined } },
  emits: ['update:modelValue'],
  setup(props, { slots }) {
    const field = useDruxtField(props)
    return () => {
      seen.push({ props: { ...props }, slots: Object.keys(slots), field })
      return h('section', slots.default?.())
    }
  },
})

describe('DruxtField', () => {
  it('defaults: hands the wrapper its props, and gives a slot per item and the default', async () => {
    const seen: Array<Record<string, unknown>> = []
    const body = fromDisplay(pageView, 'field_body')
    await mountField({ schema: body, value: umamiPageNode.attributes!.field_body }, { DruxtFieldDefault: recording(seen) })
    await settle(() => expect(seen.length).toBeGreaterThan(0))
    const last = seen.at(-1)! as { props: Record<string, unknown>, slots: string[] }
    // The schema with the formatter's settings resolved: Drupal's empty settings list is an empty object.
    expect(last.props).toMatchObject({ errors: [], relationship: false, schema: { ...body, settings: { ...body.settings, display: {} } }, modelValue: umamiPageNode.attributes!.field_body })
    // The body's label is hidden in this display.
    expect(last.slots).toEqual(['field-0', 'default'])
  })

  it.each([['above', ['label', 'label-above', 'field-0', 'default']], ['inline', ['label', 'label-inline', 'field-0', 'default']]])('gives the label and label-%s slots', async (position, slots) => {
    const seen: Array<Record<string, unknown>> = []
    const { wrapper } = await mountField({ schema: fieldSchema({ label: { text: 'Title', position } }), value: 'About Druxt' }, { DruxtFieldDefault: recording(seen) })
    await settle(() => expect(seen.length).toBeGreaterThan(0))
    expect((seen.at(-1) as { slots: string[] }).slots).toEqual(slots)
    expect(wrapper.find('section').html({ raw: true })).toBe(`<section><span class="druxt-field__label druxt-field__label--${position} druxt-field__label--field-test">Title</span><div class="druxt-field__item druxt-field__item--string druxt-field__item--field-test" data-druxt-field="field_test">About Druxt</div></section>`)
  })

  it('body - view: names its wrappers from the formatter and field, and renders the processed HTML', async () => {
    const { wrapper } = await mountField({ schema: fromDisplay(pageView, 'field_body'), value: umamiPageNode.attributes!.field_body })
    await settle(() => expect(candidates()).toEqual([[
      'DruxtFieldTextDefaultFieldBodyView',
      'DruxtFieldTextDefaultFieldBody',
      'DruxtFieldTextDefaultView',
      'DruxtFieldDefaultView',
      'DruxtFieldTextDefault',
      'DruxtFieldDefault',
    ]]))
    expect(wrapper.find('div.druxt-field__item').element.innerHTML).toBe('<p>Druxt renders Drupal.</p>')
  })

  it('renders the wrapper the formatter names', async () => {
    const Wrapper = defineComponent({ setup: (_p, { slots }) => () => h('article', { class: 'text-default' }, slots.default?.()) })
    const { wrapper } = await mountField({ schema: fromDisplay(pageView, 'field_body'), value: umamiPageNode.attributes!.field_body }, { DruxtFieldTextDefault: Wrapper })
    await settle(() => expect(wrapper.find('article.text-default .druxt-field__item').exists()).toBe(true))
  })

  it('swaps to the form widget when the schema changes, without a request', async () => {
    const { wrapper, schema } = await mountField({ schema: fromDisplay(pageView, 'field_body'), value: umamiPageNode.attributes!.field_body })
    await settle(() => expect(wrapper.find('div.druxt-field__item').exists()).toBe(true))
    schema.value = fromDisplay(pageForm, 'field_body')
    await settle(() => expect(wrapper.find('.druxt-form__widget--text textarea').exists()).toBe(true))
    expect((wrapper.find('textarea[name="field_body[0]"]').element as HTMLTextAreaElement).value).toBe('<p>Druxt renders Drupal.</p>')
    await settle(() => expect(candidates()[0]?.[0]).toBe('DruxtFieldTextTextareaFieldBodyForm'))
    expect(calls).toEqual([])
  })

  it('boolean - form: a checkbox writing the model', async () => {
    const { wrapper, updates } = await mountField({ schema: fromDisplay(pageForm, 'status'), value: true })
    await settle(() => expect(wrapper.find('input[type="checkbox"]').exists()).toBe(true))
    const input = wrapper.find('input[type="checkbox"]')
    expect((input.element as HTMLInputElement).checked).toBe(true)
    ;(input.element as HTMLInputElement).checked = false
    await input.trigger('change')
    expect(updates).toEqual([false])
  })

  it('datetime - form: a datetime-local input keeping the offset', async () => {
    const { wrapper, updates } = await mountField({ schema: fromDisplay(pageForm, 'created'), value: '2021-10-25T00:48:44+00:00' })
    await settle(() => expect(wrapper.find('input[type="datetime-local"]').exists()).toBe(true))
    const input = wrapper.find('input[type="datetime-local"]')
    expect((input.element as HTMLInputElement).value).toMatch(/^2021-10-25T00:48:44/)
    await input.setValue('2021-07-03T16:20')
    expect(updates).toEqual(['2021-07-03T16:20:00+00:00'])
  })

  it('datetime - form: keeps another offset, and writes UTC for a value with none', async () => {
    const offset = await mountField({ schema: fromDisplay(pageForm, 'created'), value: '2021-10-25T00:48:44-05:00' })
    await settle(() => expect(offset.wrapper.find('input[type="datetime-local"]').exists()).toBe(true))
    await offset.wrapper.find('input').setValue('2021-07-03T16:20:15')
    expect(offset.updates).toEqual(['2021-07-03T16:20:15-05:00'])

    const none = await mountField({ schema: fromDisplay(pageForm, 'created'), value: '2021-10-25T00:48:44' })
    await settle(() => expect(none.wrapper.find('input[type="datetime-local"]').exists()).toBe(true))
    await none.wrapper.find('input').setValue('2021-07-03T16:20')
    expect(none.updates).toEqual(['2021-07-03T16:20:00+00:00'])
  })

  it.each([
    ['storage', fieldSchema({ type: 'datetime_default', settings: { storage: { datetime_type: 'date' } } }, 'form'), '2021-10-25T00:00:00+00:00'],
    ['value', fieldSchema({ type: 'datetime_default' }, 'form'), '2021-10-25'],
  ])('datetime - form: a date input writing Y-m-d for a date only, from its %s', async (_from, schema, value) => {
    const { wrapper, updates } = await mountField({ schema, value })
    await settle(() => expect(wrapper.find('input[type="date"]').exists()).toBe(true))
    expect((wrapper.find('input').element as HTMLInputElement).value).toBe('2021-10-25')
    await wrapper.find('input').setValue('2021-11-01')
    expect(updates).toEqual(['2021-11-01'])
  })

  it.each([
    ['an integer as a number', fieldSchema({ type: 'number' }, 'form'), 5, '6', 6],
    ['a decimal as a string, keeping its scale', fieldSchema({ type: 'number' }, 'form'), '12.50', '13.50', '13.50'],
    ['a float as a number', fieldSchema({ type: 'number' }, 'form'), 1.5, '2.25', 2.25],
    ['a new decimal as a string', fieldSchema({ type: 'number', settings: { storage: { precision: 10, scale: 2 } } }, 'form'), undefined, '1.10', '1.10'],
    ['a new integer as a number', fieldSchema({ type: 'number', settings: { storage: { unsigned: false, size: 'normal' } } }, 'form'), undefined, '3', 3],
  ])('number - form: writes %s', async (_case, schema, value, input, written) => {
    const { wrapper, updates } = await mountField({ schema, value })
    await settle(() => expect(wrapper.find('input[type="number"]').exists()).toBe(true))
    await wrapper.find('input').setValue(input)
    expect(updates).toEqual([written])
  })

  it('file - view: a link to the file, through a nested DruxtEntity', async () => {
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'file_default' }), relationship: true, value: { data: { type: 'file--file', id: FILE_UUID } } })
    await settle(() => expect(wrapper.find('div.druxt-field__item > a').exists()).toBe(true))
    expect(wrapper.find('a').attributes('href')).toBe('https://drupal.test/sites/default/files/druxt.png')
    expect(wrapper.find('a').text()).toBe('druxt.png')
  })

  // A file's link has no target, as Drupal's own file formatters render it. 0.x opened it in a new tab. A site that
  // wants that renders the link itself, as the README's wrapper does.
  it('file - view: a wrapper renders the link itself, with a target, from the file a nested DruxtEntity loads', async () => {
    const Wrapper = defineComponent({
      props: druxtFieldProps,
      setup(props) {
        const { items } = useDruxtField(props)
        const fileUrl = useDruxtFileUrl()
        return () => (items.value as Array<{ type: string, uuid: string }>).map((item) => h(DruxtEntityComponent as Component, { key: item.uuid, type: item.type, uuid: item.uuid }, {
          default: ({ entity }: { entity: { attributes: { filename: string, uri: { url: string } } } }) =>
            h('a', { href: fileUrl(entity.attributes.uri.url).url, target: '_blank', rel: 'noopener' }, entity.attributes.filename),
        }))
      },
    })
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'file_default' }), relationship: true, value: { data: { type: 'file--file', id: FILE_UUID } } }, { DruxtFieldFileDefault: Wrapper })
    await settle(() => expect(wrapper.find('a').exists()).toBe(true))
    expect(wrapper.find('a').attributes()).toMatchObject({ href: 'https://drupal.test/sites/default/files/druxt.png', target: '_blank', rel: 'noopener' })
    expect(wrapper.find('a').text()).toBe('druxt.png')
  })

  describe('file URLs', () => {
    const druxt = () => useRuntimeConfig().public.druxt as Record<string, unknown>
    const image = async () => {
      const { wrapper } = await mountField({ schema: fieldSchema({ type: 'image' }), relationship: true, value: { data: { type: 'file--file', id: FILE_UUID, meta: { alt: 'Logo' } } } })
      await settle(() => expect(wrapper.find('img').exists()).toBe(true))
      return wrapper.find('img').attributes('src')
    }
    const fileNotes = () => (useNuxtApp().$druxtDevtools as { channel: DruxtDevtoolsChannel }).channel.snapshot().modules
      .flatMap((m) => m.notes).filter((note) => note.kind === 'file-url').map((note) => note.title)
    afterEach(() => {
      for (const key of ['proxy', 'filesUrl', 'staticBuild']) delete druxt()[key]
      druxt().proxy = { api: false }
    })

    it('keeps a file on the site with proxy.files on, and notes no rewrite', async () => {
      druxt().proxy = { api: true, files: true }
      expect(await image()).toBe('/sites/default/files/druxt.png')
      await settle()
      expect(fileNotes()).toEqual([])
    })

    it('makes it absolute on Drupal\'s base URL with proxy.files off, or on filesUrl, and notes the rewritten URL in development', async () => {
      druxt().proxy = { api: true, files: false }
      expect(await image()).toBe('https://drupal.test/sites/default/files/druxt.png')
      await settle(() => expect(fileNotes()).toContain('Rewrote Drupal\'s file URL /sites/default/files/druxt.png to https://drupal.test/sites/default/files/druxt.png.'))
      druxt().filesUrl = 'https://cdn.drupal.test'
      expect(await image()).toBe('https://cdn.drupal.test/sites/default/files/druxt.png')
    })

    it('resolves an inline image in processed text the same way, in all four cases', async () => {
      const body = { value: '', processed: '<p>Logo <img src="/sites/default/files/inline-images/logo.png" alt="Logo"> and <a href="/about">about</a></p>', summary: '' }
      const inline = async (type = 'text_default') => {
        const { wrapper } = await mountField({ schema: fieldSchema({ type }), value: body })
        await settle(() => expect(wrapper.find('div.druxt-field__item').exists()).toBe(true))
        return wrapper.find('div.druxt-field__item').element.innerHTML
      }
      const expected = (src: string) => `<p>Logo <img src="${src}" alt="Logo"> and <a href="/about">about</a></p>`
      druxt().proxy = { api: true, files: true }
      expect(await inline()).toBe(expected('/sites/default/files/inline-images/logo.png'))
      druxt().proxy = { api: true, files: false }
      expect(await inline()).toBe(expected('https://drupal.test/sites/default/files/inline-images/logo.png'))
      expect(await inline('text_trimmed')).toBe(expected('https://drupal.test/sites/default/files/inline-images/logo.png'))
      druxt().filesUrl = 'https://cdn.drupal.test'
      expect(await inline()).toBe(expected('https://cdn.drupal.test/sites/default/files/inline-images/logo.png'))
      delete druxt().filesUrl
      druxt().proxy = { api: true, files: true }
      druxt().staticBuild = true
      expect(await inline('text_summary_or_trimmed')).toBe(expected('https://drupal.test/sites/default/files/inline-images/logo.png'))
    })

    it('makes it absolute on a static build, whatever proxy.files says', async () => {
      druxt().proxy = { api: true, files: true }
      druxt().staticBuild = true
      expect(await image()).toBe('https://drupal.test/sites/default/files/druxt.png')
    })
  })

  // 0.x passed a field's attributes on to the DruxtEntity it nests for a file, an image or a reference. Here the
  // field's root has them, once, around the item's element that entity renders into.
  it.each([
    ['a file', 'file_default', { type: 'file--file', id: FILE_UUID }, 'a'],
    ['an image', 'image', { type: 'file--file', id: FILE_UUID, meta: { alt: 'The Druxt logo' } }, 'img'],
    ['a reference', 'entity_reference_entity_view', { type: 'node--page', id: PAGE_UUID }, '.druxt-entity'],
  ])('puts an attribute on DruxtField once, on its root around the nested DruxtEntity, for %s', async (_kind, type, data, selector) => {
    const Field = nest(defineComponent({ ...DruxtFieldComponent, components: {} }) as Component)
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(Field, { 'schema': fieldSchema({ type }), 'relationship': true, 'modelValue': { data }, 'data-source': 'site' }),
    }))
    await settle(() => expect(wrapper.find(selector).exists()).toBe(true))
    expect(wrapper.findAll('[data-source="site"]')).toHaveLength(1)
    expect(wrapper.find(`[data-source="site"] > .druxt-field__item > ${selector}`).exists()).toBe(true)
  })

  it('image - view: the original file with its alt text, through a nested DruxtEntity', async () => {
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'image' }), relationship: true, value: { data: { type: 'file--file', id: FILE_UUID, meta: { alt: 'The Druxt logo', width: 64, height: 32 } } } })
    await settle(() => expect(wrapper.find('div.druxt-field__item > img').exists()).toBe(true))
    expect(wrapper.find('img').attributes()).toMatchObject({ src: 'https://drupal.test/sites/default/files/druxt.png', alt: 'The Druxt logo', width: '64', height: '32' })
  })

  it('image - view: an empty alt text is kept, as for a decorative image, and an item with none has no alt attribute', async () => {
    const image = async (meta: Record<string, unknown>) => {
      const { wrapper } = await mountField({ schema: fieldSchema({ type: 'image' }), relationship: true, value: { data: { type: 'file--file', id: FILE_UUID, meta } } })
      await settle(() => expect(wrapper.find('img').exists()).toBe(true))
      return wrapper.find('img').attributes()
    }
    expect((await image({ alt: '', title: '', width: 64, height: 32 })).alt).toBe('')
    const bare = await image({})
    expect(Object.keys(bare).filter((name) => ['alt', 'title', 'width', 'height'].includes(name))).toEqual([])
  })

  it.each([
    ['https://druxtjs.org', undefined, 'https://druxtjs.org'],
    ['internal:/path', undefined, '/path'],
    ['internal:/path', 'es', '/es/path'],
    ['/path', undefined, '/path'],
  ])('link - view: %s under %s links to %s', async (uri, langcode, href) => {
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'link' }), langcode, value: { title: 'DruxtJS', uri } })
    await settle(() => expect(wrapper.find('div.druxt-field__item > a').exists()).toBe(true))
    expect(wrapper.find('a').attributes('href')).toBe(href)
    expect(wrapper.find('a').text()).toBe('DruxtJS')
  })

  it('link - view: renders a javascript: URI as text, never as a link', async () => {
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'link' }), value: { title: 'Run', uri: 'javascript:alert(1)' } })
    await settle(() => expect(wrapper.find('div.druxt-field__item').exists()).toBe(true))
    expect(wrapper.find('a').exists()).toBe(false)
  })

  it('text - form: a text input writing the model', async () => {
    const { wrapper, updates } = await mountField({ schema: fromDisplay(pageForm, 'title'), value: 'About Druxt' })
    await settle(() => expect(wrapper.find('input[type="text"]').exists()).toBe(true))
    const input = wrapper.find('input[type="text"]')
    expect((input.element as HTMLInputElement).value).toBe('About Druxt')
    await input.setValue('Test')
    expect(updates).toEqual(['Test'])
  })

  it('text - form: an empty value stays empty', async () => {
    const { wrapper } = await mountField({ schema: fromDisplay(pageForm, 'title'), value: '' })
    await settle(() => expect(wrapper.find('input[type="text"]').exists()).toBe(true))
    expect((wrapper.find('input[type="text"]').element as HTMLInputElement).value).toBe('')
  })

  it('labels a form control, naming it by id', async () => {
    const { wrapper } = await mountField({ schema: fromDisplay(pageForm, 'title'), value: 'About Druxt' })
    await settle(() => expect(wrapper.find('label.druxt-field__label').exists()).toBe(true))
    expect(wrapper.find('label').text()).toBe('Title')
    expect(wrapper.find('label').attributes('for')).toBe(wrapper.find('input').attributes('id'))
  })

  it('relationship - view: a nested DruxtEntity in the display\'s view mode, and the wrapper names', async () => {
    const field = fromDisplay(cardView, 'field_media_image')
    const { wrapper } = await mountField({ schema: field, relationship: true, value: { data: { type: 'user--user', id: USER_UUID }, links: {} } })
    await settle(() => expect(wrapper.findComponent({ name: 'DruxtEntity' }).exists()).toBe(true))
    expect(wrapper.findComponent({ name: 'DruxtEntity' }).props()).toMatchObject({ type: 'user--user', uuid: USER_UUID, mode: 'responsive_3x2' })
    await settle(() => expect(candidates()).toContainEqual([
      'DruxtFieldEntityReferenceEntityViewFieldMediaImageView',
      'DruxtFieldEntityReferenceEntityViewFieldMediaImage',
      'DruxtFieldEntityReferenceEntityViewView',
      'DruxtFieldDefaultView',
      'DruxtFieldEntityReferenceEntityView',
      'DruxtFieldDefault',
    ]))
  })

  it('relationship - form: a details element with DruxtEntityForm, for a widget Druxt has no picker for', async () => {
    const composite = { ...fromDisplay(pageForm, 'uid'), type: 'inline_entity_form_complex' } as DruxtFieldSchema
    const { wrapper } = await mountField({ schema: composite, relationship: true, value: { data: { type: 'user--user', id: USER_UUID } } })
    await settle(() => expect(wrapper.find('fieldset.druxt-form__widget--reference details').exists()).toBe(true))
    expect(wrapper.find('details .entity-form-stub').exists()).toBe(true)
    expect(forms.at(-1)).toMatchObject({ type: 'user--user', uuid: USER_UUID, mode: 'default' })

    const compact = { ...composite, settings: { config: {}, display: { view_mode: 'compact' } } } as DruxtFieldSchema
    await mountField({ schema: compact, relationship: true, value: { data: { type: 'user--user', id: USER_UUID } } })
    await settle(() => expect(forms.at(-1)).toMatchObject({ mode: 'compact' }))
  })

  it('number - form: writes a new decimal as a string, from a form schema as the generator builds it', async () => {
    // As the schema generator writes a decimal field: the field config's settings, the widget's, and the storage's.
    const decimal = {
      id: 'field_price',
      description: '',
      label: { text: 'Price', position: 'above' },
      cardinality: 1,
      required: false,
      type: 'number',
      weight: 3,
      settings: {
        config: { min: null, max: null, prefix: '$', suffix: '' },
        display: { placeholder: '' },
        storage: { precision: 10, scale: 2 },
      },
      thirdPartySettings: {},
      config: { entityType: 'node', bundle: 'recipe', mode: 'default', schemaType: 'form', filter: [], href: '' },
    } as unknown as DruxtFieldSchema
    const { wrapper, updates } = await mountField({ schema: decimal })
    await settle(() => expect(wrapper.find('input[type="number"]').exists()).toBe(true))
    await wrapper.find('input').setValue('12.50')
    expect(updates).toEqual(['12.50'])
  })

  // A rendered reference is quiet of its own, as a reference label is, so a quiet module around it changes nothing.
  it('renders a field\'s failing entity reference quietly, with a development note in place of an error panel', async () => {
    const field = fieldSchema({ type: 'entity_reference_entity_view' })
    const Quiet = defineComponent({
      setup() {
        provide(DRUXT_QUIET, true)
        return () => h(DruxtFieldComponent as Component, { schema: field, relationship: true, modelValue: { data: { type: 'node--page', id: 'b0b0b0b0-0000-4000-8000-0000000000ff' } } })
      },
    })
    const wrapper = await mountSuspended(Quiet)
    await settle(() => expect([...develNotes.values()].map((n) => n.component)).toContain('DruxtEntity'))
    expect(wrapper.find('.druxt-debug').exists()).toBe(false)
  })

  it('fallback - form: an object as JSON in a textarea, read on blur, keeping the value for text that is not JSON', async () => {
    const { wrapper, updates } = await mountField({ schema: fieldSchema({ id: 'path', type: 'some_contrib_widget' }, 'form'), value: umamiPageNode.attributes!.path })
    await settle(() => expect(wrapper.find('textarea').exists()).toBe(true))
    const textarea = wrapper.find('textarea')
    expect(JSON.parse((textarea.element as HTMLTextAreaElement).value)).toEqual(umamiPageNode.attributes!.path)
    // Typing writes nothing: a half-typed object is not JSON.
    await textarea.setValue('{"alias":')
    expect(updates).toEqual([])
    await textarea.trigger('change')
    expect(updates).toEqual([])
    ;(textarea.element as HTMLTextAreaElement).value = '{"alias":"/druxt"}'
    await textarea.trigger('change')
    expect(updates).toEqual([{ alias: '/druxt' }])
  })

  it('fallback - form: a string as text, never parsed', async () => {
    const { wrapper, updates } = await mountField({ schema: fieldSchema({ type: 'some_contrib_widget' }, 'form'), value: 'draft' })
    await settle(() => expect(wrapper.find('textarea').exists()).toBe(true))
    expect((wrapper.find('textarea').element as HTMLTextAreaElement).value).toBe('draft')
    await wrapper.find('textarea').setValue('123')
    await wrapper.find('textarea').setValue('{"a":1}')
    expect(updates).toEqual(['123', '{"a":1}'])
  })

  it('fallback - form: a reference\'s textarea writes linkage alone, and blank text leaves a reference with no targets empty', async () => {
    const file = fieldSchema({ id: 'field_file', type: 'file_generic', settings: { storage: { target_type: 'file' } } }, 'form')
    const { wrapper, updates } = await mountField({ schema: file, relationship: true, value: { data: null } })
    await settle(() => expect(wrapper.find('textarea').exists()).toBe(true))
    // A number, a boolean and a string are JSON, and none is linkage.
    for (const scalar of ['5', 'true', '"a"']) await wrapper.find('textarea').setValue(scalar)
    expect(updates).toEqual([])
    await wrapper.find('textarea').setValue('')
    expect(updates).toEqual([{ data: null }])
    await wrapper.find('textarea').setValue('[]')
    expect(updates).toEqual([{ data: null }, { data: [] }])
    // With linkage, the textarea is read when it loses focus. A scalar is not written then either.
    await wrapper.find('textarea').setValue('5')
    await wrapper.find('textarea').trigger('change')
    expect(updates).toHaveLength(2)
  })

  // A member that is not an object would break the field's items on the next render.
  it('fallback - form: a reference\'s textarea writes no list with a member that is not linkage', async () => {
    const file = fieldSchema({ id: 'field_file', type: 'file_generic', settings: { storage: { target_type: 'file' } } }, 'form')
    const { wrapper, updates } = await mountField({ schema: file, relationship: true, value: { data: null } })
    await settle(() => expect(wrapper.find('textarea').exists()).toBe(true))
    for (const list of ['[null]', '[5]', '[{"type":"file--file","id":"a"}, null]', '[[]]']) await wrapper.find('textarea').setValue(list)
    expect(updates).toEqual([])
    await wrapper.find('textarea').setValue('[{"type":"file--file","id":"a"}]')
    expect(updates).toEqual([{ data: [{ type: 'file--file', id: 'a' }] }])
  })

  it('fallback - form: a reference with a target keeps it for an emptied textarea or a JSON scalar, and JSON null clears it', async () => {
    const file = fieldSchema({ id: 'field_file', type: 'file_generic', settings: { storage: { target_type: 'file' } } }, 'form')
    const target = { type: 'file--file', id: FILE_UUID }
    const { wrapper, updates } = await mountField({ schema: file, relationship: true, value: { data: target } })
    await settle(() => expect(wrapper.find('textarea').exists()).toBe(true))
    expect(JSON.parse((wrapper.find('textarea').element as HTMLTextAreaElement).value)).toEqual(target)
    // The textarea is read as JSON when it loses focus. The JSON for an empty string is a scalar, as any string is.
    await wrapper.find('textarea').setValue('""')
    await wrapper.find('textarea').trigger('change')
    expect(updates).toEqual([])
    // Blank text is not JSON, so an emptied textarea is not read. Nor is a scalar written.
    for (const text of ['', '  ', '"a"', '5', 'true']) {
      await wrapper.find('textarea').setValue(text)
      await wrapper.find('textarea').trigger('change')
      await wrapper.find('textarea').trigger('blur')
    }
    expect(updates).toEqual([])
    await wrapper.find('textarea').setValue('null')
    await wrapper.find('textarea').trigger('change')
    expect(updates).toEqual([{ data: null }])
  })

  it('entity_reference_autocomplete - form: the one value as a removable label, and a search box', async () => {
    const author = fieldSchema({ id: 'uid', type: 'entity_reference_autocomplete', cardinality: 1, settings: { config: { handler_settings: {} }, display: {}, storage: { target_type: 'user' } } }, 'form')
    const { wrapper, updates } = await mountField({ schema: author, relationship: true, value: { data: { type: 'user--user', id: USER_UUID } } })
    await settle(() => expect(wrapper.find('.druxt-form__widget--autocomplete ul li span').text()).toBe('Druxt'))
    expect(wrapper.find('input[role="combobox"]').attributes('name')).toBe('uid')
    await wrapper.find('button[aria-label="Remove Druxt"]').trigger('click')
    expect(updates).toEqual([{ data: null }])
  })

  it('datetime_timestamp - form: a datetime-local input keeping the offset', async () => {
    const { wrapper, updates } = await mountField({ schema: fieldSchema({ id: 'created', type: 'datetime_timestamp' }, 'form'), value: '2021-10-25T00:48:44+10:00' })
    await settle(() => expect(wrapper.find('input[type="datetime-local"]').exists()).toBe(true))
    expect((wrapper.find('input').element as HTMLInputElement).value).toMatch(/^2021-10-25T00:48:44/)
    await wrapper.find('input').setValue('2021-10-26T09:30')
    expect(updates).toEqual(['2021-10-26T09:30:00+10:00'])
  })

  it('datetime_datelist - form: the JSON textarea until 2.1.0, editing the date as text', async () => {
    const { wrapper, updates } = await mountField({ schema: fieldSchema({ type: 'datetime_datelist' }, 'form'), value: '2021-10-25' })
    await settle(() => expect(wrapper.find('.druxt-form__widget--json textarea').exists()).toBe(true))
    expect((wrapper.find('textarea').element as HTMLTextAreaElement).value).toBe('2021-10-25')
    await wrapper.find('textarea').setValue('2021-10-26')
    expect(updates).toEqual(['2021-10-26'])
  })

  it('link - form: an input for the URI and one for the title', async () => {
    const { wrapper, updates } = await mountField({ schema: fieldSchema({ type: 'link_default' }, 'form'), value: { uri: 'internal:/about', title: 'About', options: {} } })
    await settle(() => expect(wrapper.find('fieldset.druxt-form__widget--link').exists()).toBe(true))
    const [uri, title] = wrapper.findAll('fieldset input')
    expect(wrapper.findAll('fieldset label').map((label) => [label.text(), label.attributes('for')])).toEqual([['URL', uri!.attributes('id')], ['Link text', title!.attributes('id')]])
    expect((uri!.element as HTMLInputElement).value).toBe('internal:/about')
    expect((title!.element as HTMLInputElement).value).toBe('About')
    await title!.setValue('About Druxt')
    expect(updates).toEqual([{ uri: 'internal:/about', title: 'About Druxt', options: {} }])
    await uri!.setValue('https://druxtjs.org')
    expect(updates.at(-1)).toEqual({ uri: 'https://druxtjs.org', title: 'About Druxt', options: {} })
  })

  it.each([
    ['unlimited', -1, ['Pastry', 'Egg'], 3],
    ['room for one more', 3, ['Pastry', 'Egg'], 3],
    ['full', 2, ['Pastry', 'Egg'], 2],
    ['empty', -1, undefined, 1],
  ])('form: a control per value of a field that allows several, and one more when its cardinality has room: %s', async (_case, cardinality, value, count) => {
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'string_textfield', cardinality, label: { text: 'Tags', position: 'above' } }, 'form'), value })
    await settle(() => expect(wrapper.findAll('fieldset input')).toHaveLength(count))
    expect(wrapper.find('fieldset legend').text()).toBe('Tags')
    expect(wrapper.findAll('fieldset label').map((label) => label.text())).toEqual(Array.from({ length: count }, (_v, i) => `Tags (value ${i + 1})`))
  })

  it('form: renders a description\'s markup filtered as Drupal filters it, in a div when it holds a block', async () => {
    const inline = await mountField({ schema: fieldSchema({ type: 'string_textfield', description: 'Use <em>one</em> word<script>steal()</script>, <a href="javascript:steal()" onclick="steal()">here</a>.' }, 'form'), value: 'x' })
    await settle(() => expect(inline.wrapper.find('.druxt-form__description').exists()).toBe(true))
    const description = inline.wrapper.find('.druxt-form__description')
    expect(description.element.tagName).toBe('P')
    expect(description.element.innerHTML).toBe('Use <em>one</em> word, <a>here</a>.')
    expect(inline.wrapper.find('input').attributes('aria-describedby')).toBe(description.attributes('id'))

    const block = await mountField({ schema: fieldSchema({ type: 'string_textfield', description: '<ul><li>One</li></ul>' }, 'form'), value: 'x' })
    await settle(() => expect(block.wrapper.find('.druxt-form__description').exists()).toBe(true))
    expect(block.wrapper.find('.druxt-form__description').element.tagName).toBe('DIV')

    // A description the filter empties describes nothing.
    const empty = await mountField({ schema: fieldSchema({ type: 'string_textfield', description: '<script>steal()</script>' }, 'form'), value: 'x' })
    await settle(() => expect(empty.wrapper.find('input').exists()).toBe(true))
    expect(empty.wrapper.find('.druxt-form__description').exists()).toBe(false)
    expect(empty.wrapper.find('input').attributes('aria-describedby')).toBeUndefined()
  })

  it('form: a required field of several values requires its first control', async () => {
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'string_textfield', cardinality: -1, required: true, label: { text: 'Tags', position: 'above' } }, 'form'), value: ['Pastry'] })
    await settle(() => expect(wrapper.findAll('fieldset input')).toHaveLength(2))
    expect(wrapper.findAll('fieldset input').map((input) => input.attributes('required'))).toEqual(['', undefined])
  })

  it('form: the empty control adds a value, and emptying the last value removes it', async () => {
    const { wrapper, updates } = await mountField({ schema: fieldSchema({ type: 'string_textfield', cardinality: -1 }, 'form'), value: ['Pastry'] })
    await settle(() => expect(wrapper.findAll('fieldset input')).toHaveLength(2))
    await wrapper.findAll('fieldset input')[1]!.setValue('Egg')
    expect(updates.at(-1)).toEqual(['Pastry', 'Egg'])
    await settle(() => expect(wrapper.findAll('fieldset input')).toHaveLength(3))
    await wrapper.findAll('fieldset input')[1]!.setValue('')
    expect(updates.at(-1)).toEqual(['Pastry'])
  })

  it('text - form: edits the value, keeping the format and summary', async () => {
    const { wrapper, updates } = await mountField({ schema: fromDisplay(pageForm, 'body'), value: { value: '<p>Old</p>', format: 'basic_html', summary: 'Sum' } })
    await settle(() => expect(wrapper.find('textarea').exists()).toBe(true))
    await wrapper.find('textarea[name="body[0]"]').setValue('<p>New</p>')
    expect(updates).toEqual([{ value: '<p>New</p>', format: 'basic_html', summary: 'Sum' }])
  })

  it('gives a wrapper the items of a scalar and of a relationship', async () => {
    const seen: Array<Record<string, unknown>> = []
    await mountField({ schema: fromDisplay(pageView, 'field_body'), value: umamiPageNode.attributes!.field_body }, { DruxtFieldDefault: recording(seen) })
    await settle(() => expect(seen.length).toBeGreaterThan(0))
    const scalar = (seen.at(-1) as { field: ReturnType<typeof useDruxtField> }).field
    expect(scalar.items.value).toEqual([umamiPageNode.attributes!.field_body])
    expect(scalar.kind.value).toBe('text')
    expect(scalar.isMultiple.value).toBe(false)
    expect(scalar.label.value).toEqual({ text: 'Body', position: 'hidden' })

    seen.length = 0
    const media = fromDisplay(cardView, 'field_media_image')
    await mountField({ schema: media, relationship: true, value: { data: { type: 'user--user', id: USER_UUID } } }, { DruxtFieldDefault: recording(seen) })
    await settle(() => expect(seen.length).toBeGreaterThan(0))
    const related = (seen.at(-1) as { field: ReturnType<typeof useDruxtField> }).field
    expect(related.items.value).toEqual([{ type: 'user--user', uuid: USER_UUID, mode: 'responsive_3x2' }])
    expect(related.relationship.value).toBe(true)
  })

  it('writes the model through update:modelValue from a wrapper', async () => {
    const Wrapper = defineComponent({
      setup() {
        const { model } = useDruxtField()
        return () => h('button', { onClick: () => { model.value = 'Edited' } }, String(model.value))
      },
    })
    const { wrapper, updates } = await mountField({ schema: fieldSchema({}), value: 'About Druxt' }, { DruxtFieldDefault: Wrapper })
    await settle(() => expect(wrapper.find('button').text()).toBe('About Druxt'))
    await wrapper.find('button').trigger('click')
    expect(updates).toEqual(['Edited'])
    await settle(() => expect(wrapper.find('button').text()).toBe('Edited'))
  })

  it('renders a number with the prefix and suffix the field sets', async () => {
    const schema = fieldSchema({ type: 'number_integer', settings: { config: { prefix: '$', suffix: ' serving| servings' }, display: { prefix_suffix: true } } })
    const { wrapper } = await mountField({ schema, value: [1, 4] })
    await settle(() => expect(wrapper.findAll('ul.druxt-field__items > li.druxt-field__item').map((s) => s.text())).toEqual(['$1 serving', '$4 servings']))
    const plain = await mountField({ schema: fieldSchema({ type: 'number_integer', settings: { config: { prefix: '$' }, display: { prefix_suffix: false } } }), value: 4 })
    await settle(() => expect(plain.wrapper.find('div.druxt-field__item').text()).toBe('4'))
  })

  it('renders a list item as its allowed value\'s label, or its key without the allowed values', async () => {
    const labelled = await mountField({ schema: fieldSchema({ type: 'list_default', settings: { allowed_values: { veg: 'Vegetarian' } } }), value: 'veg' })
    await settle(() => expect(labelled.wrapper.find('div.druxt-field__item').text()).toBe('Vegetarian'))
    const bare = await mountField({ schema: fieldSchema({ type: 'list_default' }), value: 'veg' })
    await settle(() => expect(bare.wrapper.find('div.druxt-field__item').text()).toBe('veg'))
  })

  it('trims text to the formatter\'s trim length, closing its elements', async () => {
    const value = { value: 'raw', processed: '<p>Druxt renders <strong>Drupal</strong> content.</p>', summary: '' }
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'text_trimmed', settings: { display: { trim_length: 22 } } }), value })
    await settle(() => expect(wrapper.find('div.druxt-field__item').exists()).toBe(true))
    expect(wrapper.find('div.druxt-field__item').element.innerHTML).toBe('<p>Druxt renders <strong>Drupal</strong></p>')
  })

  it('renders the summary as text for text_summary_or_trimmed, else the trimmed text', async () => {
    const schema = fieldSchema({ type: 'text_summary_or_trimmed', settings: { display: { trim_length: 5 } } })
    const summarized = await mountField({ schema, value: { value: '<p>Long</p>', processed: '<p>Long</p>', summary: '<em>Short</em> summary' } })
    await settle(() => expect(summarized.wrapper.find('div.druxt-field__item').exists()).toBe(true))
    expect(summarized.wrapper.find('div.druxt-field__item').element.innerHTML).toBe('Short summary')
    const trimmed = await mountField({ schema, value: { value: '', processed: '<p>Druxt renders</p>', summary: '' } })
    await settle(() => expect(trimmed.wrapper.find('div.druxt-field__item').element.innerHTML).toBe('<p>Druxt</p>'))
  })

  it('renders only processed text as HTML, and a raw value as escaped text', async () => {
    const processed = await mountField({ schema: fieldSchema({ type: 'text_default' }), value: { value: '<script>alert(1)</script>', processed: '<p>Filtered</p>' } })
    await settle(() => expect(processed.wrapper.find('div.druxt-field__item p').text()).toBe('Filtered'))
    expect(processed.wrapper.html()).not.toContain('<script>')

    const raw = await mountField({ schema: fieldSchema({ type: 'text_default' }), value: { value: '<script>alert(1)</script><b>Bold</b>' } })
    await settle(() => expect(raw.wrapper.find('div.druxt-field__item').exists()).toBe(true))
    const item = raw.wrapper.find('div.druxt-field__item')
    expect(item.find('script').exists()).toBe(false)
    expect(item.find('b').exists()).toBe(false)
    expect(item.text()).toBe('<script>alert(1)</script><b>Bold</b>')
  })

  it('links a reference label to the entity\'s alias under the URL\'s language when the store holds it', async () => {
    useDruxtStore().addResource({ prefix: 'es', resource: { data: { ...umamiPageNode, attributes: { ...umamiPageNode.attributes, title: 'Acerca de Druxt', path: { alias: '/acerca-de-druxt', langcode: 'es' } } } as never } })
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'entity_reference_label', settings: { display: { link: true } } }), relationship: true, langcode: 'es', value: { data: { type: 'node--page', id: PAGE_UUID } } })
    await settle(() => expect(wrapper.find('div.druxt-field__item > a').exists()).toBe(true))
    expect(wrapper.find('a').attributes('href')).toBe('/es/acerca-de-druxt')
    expect(wrapper.find('a').text()).toBe('Acerca de Druxt')
    expect(resourceCalls()).toEqual([])
  })

  it('renders a reference label without a link when the formatter sets none', async () => {
    useDruxtStore().addResource({ resource: { data: userResource as never } })
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'entity_reference_label', settings: { display: { link: false } } }), relationship: true, value: { data: { type: 'user--user', id: USER_UUID } } })
    await settle(() => expect(wrapper.find('div.druxt-field__item').text()).toBe('Druxt'))
  })

  it('renders a reference label from its entity, silently, when the schema filter excluded the target\'s display', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
      throw Object.assign(new Error(`Druxt schema excluded by druxt.schema.filter: ${id}`), { excluded: true, id })
    })
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'entity_reference_label', settings: { display: { link: false } } }), relationship: true, value: { data: { type: 'user--user', id: USER_UUID } } })
    await settle(() => expect(wrapper.find('div.druxt-field__item').text()).toBe('Druxt'))
    expect(wrapper.text()).not.toContain(USER_UUID)
    // Only what a label renders: the label, and the path with the internal id it falls back to.
    expect(resourceCalls()).toEqual([`GET /jsonapi/user/user/${USER_UUID}?${new URLSearchParams({ 'fields[user--user]': 'display_name,path,drupal_internal__uid' })}`])
    expect(warn.mock.calls.map((args) => args.join(' ')).filter((line) => line.includes('DRUXT_E02001'))).toEqual([])
  })

  it('renders a language as its label when the store holds it, else its name in the URL\'s language', async () => {
    const schema = fieldSchema({ type: 'language' })
    const bare = await mountField({ schema, value: 'es' })
    await settle(() => expect(bare.wrapper.find('div.druxt-field__item').text()).toBe('Spanish'))
    const translated = await mountField({ schema, value: 'es', langcode: 'es' })
    await settle(() => expect(translated.wrapper.find('div.druxt-field__item').text()).toBe('español'))
    useDruxtStore().addResource({ resource: { data: { type: 'configurable_language--configurable_language', id: 'lang-es', attributes: { drupal_internal__id: 'es', label: 'Spanish (Drupal)' } } as never } })
    // A field with the same inputs shares the first one's text, as on a page, so this one starts afresh.
    clearNuxtData()
    const labelled = await mountField({ schema, value: 'es' })
    await settle(() => expect(labelled.wrapper.find('div.druxt-field__item').text()).toBe('Spanish (Drupal)'))
  })

  it('renders a timestamp as a time element', async () => {
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'timestamp' }), value: '2021-10-25T00:48:44+00:00' })
    await settle(() => expect(wrapper.find('div.druxt-field__item > time').exists()).toBe(true))
    expect(wrapper.find('time').attributes('datetime')).toBe('2021-10-25T00:48:44+00:00')
    expect(wrapper.find('time').text()).toContain('2021')
  })

  it('renders a boolean as the formatter\'s label', async () => {
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'boolean', settings: { display: { format: 'yes-no' } } }), value: [true, false] })
    await settle(() => expect(wrapper.findAll('li.druxt-field__item').map((s) => s.text())).toEqual(['Yes', 'No']))
  })

  it('renders nothing for a reference label Drupal denies, with no inline panel, and notes it in development', async () => {
    const { wrapper } = await mountField({ schema: fieldSchema({ id: 'field_owner', type: 'entity_reference_label' }), relationship: true, value: { data: { type: 'node--page', id: 'b0b0b0b0-0000-4000-8000-0000000000ff' } } })
    // In development, the failure is listed in the development tools.
    await settle(() => expect([...develNotes.values()].map((n) => n.component)).toContain('DruxtEntity'))
    // Production renders the same: nothing in place of the label, and no DruxtDebug. Only the note is development's.
    expect(wrapper.find('.druxt-debug').exists()).toBe(false)
    expect(wrapper.text()).toBe('')
    expect(wrapper.find('.druxt-field__item').exists()).toBe(false)
    wrapper.unmount()
    expect([...develNotes.values()].map((n) => n.component)).not.toContain('DruxtEntity')
  })

  it('renders no list item for a reference Drupal denies in a multi-value field, and lists the others', async () => {
    const value = { data: [{ type: 'user--user', id: USER_UUID }, { type: 'node--page', id: 'b0b0b0b0-0000-4000-8000-0000000000ff' }] }
    const { wrapper } = await mountField({ schema: fieldSchema({ id: 'uid', type: 'entity_reference_label', cardinality: -1 }), relationship: true, value })
    await settle(() => expect(wrapper.findAll('li').map((item) => item.text())).toEqual(['Druxt']))
    await settle(() => expect([...develNotes.values()].map((n) => n.component)).toContain('DruxtEntity'))
    expect(wrapper.findAll('ul.druxt-field__items > li')).toHaveLength(1)
    expect(wrapper.find('li').classes()).toContain('druxt-field__item--multiple')
  })

  it('renders an image or file Drupal denies quietly, with no list item and no error panel, and notes it in development', async () => {
    const DENIED_FILE = 'b0b0b0b0-0000-4000-8000-0000000000fe'
    for (const type of ['image', 'file_default']) {
      // The registry's own map, emptied between the two types.
      (develNotes as Map<number, unknown>).clear()
      const value = { data: [{ type: 'file--file', id: FILE_UUID }, { type: 'file--file', id: DENIED_FILE }] }
      const { wrapper } = await mountField({ schema: fieldSchema({ id: 'field_media', type, cardinality: -1 }), relationship: true, value })
      await settle(() => expect(wrapper.findAll('ul.druxt-field__items > li')).toHaveLength(1))
      await settle(() => expect([...develNotes.values()].map((n) => n.component)).toContain('DruxtEntity'))
      expect(wrapper.find('.druxt-debug').exists()).toBe(false)
      expect(wrapper.find('details').exists()).toBe(false)
      expect(wrapper.find('li').find(type === 'image' ? 'img' : 'a').exists()).toBe(true)
      wrapper.unmount()
    }
    // A single denied file renders nothing at all.
    const single = await mountField({ schema: fieldSchema({ type: 'image' }), relationship: true, value: { data: { type: 'file--file', id: DENIED_FILE } } })
    await settle(() => expect([...develNotes.values()].map((n) => n.component)).toContain('DruxtEntity'))
    expect(single.wrapper.text()).toBe('')
    expect(single.wrapper.find('.druxt-debug').exists()).toBe(false)
  })

  it('renders no list when no item renders anything', async () => {
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'email_mailto', cardinality: -1 }), value: ['', ''] })
    await settle()
    expect(wrapper.find('ul').exists()).toBe(false)
    expect(wrapper.find('li').exists()).toBe(false)
    const some = await mountField({ schema: fieldSchema({ type: 'email_mailto', cardinality: -1 }), value: ['', 'hello@druxtjs.org'] })
    await settle(() => expect(some.wrapper.findAll('ul > li').map((item) => item.text())).toEqual(['hello@druxtjs.org']))
  })

  it('loads a reference label the store does not hold, and renders its label', async () => {
    const { wrapper } = await mountField({ schema: fieldSchema({ id: 'uid', type: 'entity_reference_label' }), relationship: true, value: { data: { type: 'user--user', id: USER_UUID } } })
    await settle(() => expect(wrapper.find('div.druxt-field__item').text()).toBe('Druxt'))
    expect(resourceCalls().map((r) => r.split('?')[0])).toContain(`GET /jsonapi/user/user/${USER_UUID}`)
  })

  it('renders a responsive image as the original file', async () => {
    const { wrapper } = await mountField({ schema: fieldSchema({ id: 'field_image', type: 'responsive_image' }), relationship: true, value: { data: { type: 'file--file', id: FILE_UUID, meta: { alt: 'The Druxt logo' } } } })
    await settle(() => expect(wrapper.find('img').exists()).toBe(true))
    expect(wrapper.find('img').attributes('src')).toBe('https://drupal.test/sites/default/files/druxt.png')
    expect(wrapper.find('div.druxt-field__item').classes()).toContain('druxt-field__item--image')
  })

  it('names the kind, formatter and field in each item\'s classes, and the position and field in the label\'s', async () => {
    const body = await mountField({ schema: { ...fromDisplay(pageView, 'field_body'), label: { text: 'Body', position: 'above' } } as DruxtFieldSchema, value: umamiPageNode.attributes!.field_body })
    await settle(() => expect(body.wrapper.find('div.druxt-field__item').exists()).toBe(true))
    expect(body.wrapper.find('div.druxt-field__item').classes()).toEqual(['druxt-field__item', 'druxt-field__item--text', 'druxt-field__item--text-default', 'druxt-field__item--field-body'])
    expect(body.wrapper.find('span.druxt-field__label').classes()).toEqual(['druxt-field__label', 'druxt-field__label--above', 'druxt-field__label--field-body'])

    const images = await mountField({ schema: fieldSchema({ id: 'field_image', type: 'image' }), relationship: true, value: { data: [{ type: 'file--file', id: FILE_UUID }, { type: 'file--file', id: FILE_UUID }] } })
    await settle(() => expect(images.wrapper.findAll('img')).toHaveLength(2))
    // A multi-value field's list item carries the item's classes, and the image inside it none.
    for (const item of images.wrapper.findAll('li')) {
      expect(item.classes()).toEqual(['druxt-field__item', 'druxt-field__item--image', 'druxt-field__item--field-image', 'druxt-field__item--multiple'])
      expect(item.find('img').attributes('class')).toBeUndefined()
    }
    expect(images.wrapper.findAll('li')).toHaveLength(2)
  })

  it('keeps a form\'s hidden label in the markup, marked hidden, for screen readers and the stylesheet to hide', async () => {
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'string_textfield', label: { text: 'Title', position: 'hidden' } }, 'form'), value: 'About Druxt' })
    await settle(() => expect(wrapper.find('input').exists()).toBe(true))
    const label = wrapper.find('label.druxt-field__label--hidden')
    expect(label.text()).toBe('Title')
    expect(label.attributes('for')).toBe(wrapper.find('input').attributes('id'))
  })

  it('joins a class the site sets on a slot to the item\'s and label\'s own', async () => {
    const Wrapper = defineComponent({ setup: (_p, { slots }) => () => h('section', [slots.label?.({ class: 'site-label' }), slots['field-0']?.({ class: 'site-item' })]) })
    const { wrapper } = await mountField({ schema: fieldSchema({ label: { text: 'Title', position: 'above' } }), value: 'About Druxt' }, { DruxtFieldDefault: Wrapper })
    await settle(() => expect(wrapper.find('section span').exists()).toBe(true))
    expect(wrapper.find('.druxt-field__label').classes()).toEqual(['site-label', 'druxt-field__label', 'druxt-field__label--above', 'druxt-field__label--field-test'])
    expect(wrapper.find('.druxt-field__item').classes()).toEqual(['site-item', 'druxt-field__item', 'druxt-field__item--string', 'druxt-field__item--field-test'])
  })

  it('gives a wrapper the language through useDruxtField()', async () => {
    const seen: Array<Record<string, unknown>> = []
    const Bare = defineComponent({
      setup() {
        const field = useDruxtField()
        return () => {
          seen.push({ langcode: field.langcode.value })
          return h('p')
        }
      },
    })
    await mountField({ schema: fieldSchema({}), langcode: 'es', value: 'Hola' }, { DruxtFieldDefault: Bare })
    await settle(() => expect(seen.at(-1)).toEqual({ langcode: 'es' }))
  })

  it('gives a wrapper the label the field shows for its entity\'s language through useDruxtField()', async () => {
    // A user's name has no label text of its own, and the built-in label is English.
    const name = { ...fieldSchema({ id: 'name', label: { text: null, position: 'above' } }), config: { entityType: 'user', bundle: 'user', mode: 'default', schemaType: 'view', filter: [], href: '' } } as unknown as DruxtFieldSchema
    // Each mount reads afresh, as one with the same inputs would share the data of the one before.
    const inEntity = (langcode: string, components: Record<string, Component> = {}) => clearNuxtData() ?? mountSuspended(defineComponent({
      setup() {
        provide(DRUXT_FIELD_ENTITY, computed(() => ({ type: 'user--user', id: USER_UUID, attributes: { langcode, name: 'druxt' }, relationships: {} })))
        return () => h(nest(defineComponent({ ...DruxtFieldComponent, components }) as Component), { schema: name, modelValue: 'druxt' })
      },
    }))
    const seen: unknown[] = []
    const Labelled = defineComponent({
      setup() {
        const field = useDruxtField()
        return () => {
          seen.push(field.label.value)
          return h('p')
        }
      },
    })

    // A French user's field shows no label, and its wrapper gets none either.
    const french = await inEntity('fr')
    await settle(() => expect(french.find('.druxt-field__item').exists()).toBe(true))
    expect(french.find('.druxt-field__label').exists()).toBe(false)
    french.unmount()
    const wrapped = await inEntity('fr', { DruxtFieldDefault: Labelled })
    await settle(() => expect(seen.length).toBeGreaterThan(0))
    expect(seen.at(-1)).toEqual({ position: 'hidden' })
    wrapped.unmount()

    // Positive control: an English user's field and its wrapper both have the built-in label.
    const english = await inEntity('en')
    await settle(() => expect(english.find('.druxt-field__label').text()).toBe('Name'))
    english.unmount()
    await inEntity('en', { DruxtFieldDefault: Labelled })
    await settle(() => expect(seen.at(-1)).toEqual({ text: 'Name', position: 'above' }))
  })

  it('decodes the entities in a summary rendered as text', async () => {
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'text_summary_or_trimmed' }), value: { value: '', processed: '', summary: '<p>Fish &amp; chips&#33; &lt;b&gt;</p>' } })
    await settle(() => expect(wrapper.find('div.druxt-field__item').exists()).toBe(true))
    expect(wrapper.find('div.druxt-field__item').text()).toBe('Fish & chips! <b>')
    expect(wrapper.find('div.druxt-field__item b').exists()).toBe(false)
  })

  it('renders nothing, label included, for a text item with no text', async () => {
    const { wrapper } = await mountField({ schema: fieldSchema({ type: 'text_default' }), value: [{ value: '', processed: '', summary: '' }] })
    await settle()
    expect(wrapper.find('.druxt-field__item').exists()).toBe(false)
    expect(wrapper.find('.druxt-field__label').exists()).toBe(false)
  })

  it('renders nothing for a field with no formatter, and names no wrapper', async () => {
    const { wrapper } = await mountField({ schema: { ...fromDisplay(pageView, 'links') }, value: 'value' })
    await settle()
    expect(wrapper.text()).toBe('')
    expect(wrapper.find('.druxt-field__item').exists()).toBe(false)
    expect(candidates()).toEqual([])
  })

  it('renders no element without a class', async () => {
    const value = { value: 'raw', processed: '<p>Body</p>' }
    const host = defineComponent({
      setup: () => () => [
        h(DruxtFieldComponent as Component, { schema: fieldSchema({ type: 'text_default', label: { text: 'Body', position: 'above' } }), modelValue: value }),
        h(DruxtFieldComponent as Component, { schema: fieldSchema({ type: 'number_integer' }), modelValue: [1, 2] }),
        h(DruxtFieldComponent as Component, { schema: fieldSchema({ type: 'link' }), modelValue: { uri: 'https://druxtjs.org', title: 'Druxt' } }),
        h(DruxtFieldComponent as Component, { schema: fieldSchema({ type: 'boolean' }), modelValue: true }),
        h(DruxtFieldComponent as Component, { schema: fieldSchema({ type: 'timestamp' }), modelValue: '2021-10-25T00:48:44+00:00' }),
        h(DruxtFieldComponent as Component, { schema: fieldSchema({ type: 'file_default' }), relationship: true, modelValue: { data: { type: 'file--file', id: FILE_UUID } } }),
        h(DruxtFieldComponent as Component, { schema: fromDisplay(pageForm, 'title'), modelValue: 'Title' }),
        h(DruxtFieldComponent as Component, { schema: fromDisplay(pageForm, 'status'), modelValue: true }),
      ],
    })
    const wrapper = await mountSuspended(host)
    await settle(() => expect(wrapper.findAll('.druxt-field__item, .druxt-form__widget')).toHaveLength(9))
    // The processed HTML is Drupal's, so only DruxtField's own elements are checked. A form control's widget carries
    // its classes, so the control itself has none.
    const own = wrapper.findAll('div, span, a, time, input, label')
      .filter((node) => !node.element.closest('.druxt-field__item') || node.classes('druxt-field__item'))
      .filter((node) => !(node.element.tagName === 'INPUT' && node.element.closest('.druxt-form__widget')))
    for (const node of own) expect(node.classes().length, node.html()).toBeGreaterThan(0)
    expect(wrapper.findAll('div:not([class])').filter((node) => !node.element.parentElement?.closest('.druxt-field__item'))).toHaveLength(0)
  })

  it('renders real field output through a real DruxtEntity', async () => {
    const wrapper = await mountSuspended(nest(DruxtEntityComponent as Component), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.find('div.druxt-field__item').exists()).toBe(true))
    expect(wrapper.find('div.druxt-field__item').element.innerHTML).toBe('<p>Druxt renders Drupal.</p>')
  })
})
