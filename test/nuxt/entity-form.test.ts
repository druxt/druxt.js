// cspell:ignore tabindex (an HTML attribute)
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref, useModel } from 'vue'
import type { Component, Ref } from 'vue'
import { useNuxtApp, useState } from '#imports'
import { defineDruxtClasses } from '@druxt/core/runtime'
import type { DruxtClassContext } from '@druxt/core/classes'
import { missingWrappers } from '@druxt/core/devel'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { useDruxtEditStore } from '@druxt/core/edit-store'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtSchemaStore } from '@druxt/schema/runtime'
import type { Schema } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtEntityFormComponent from '../../packages/entity/src/runtime/components/DruxtEntityForm'
import DruxtEntityFormButtonsComponent from '../../packages/entity/src/runtime/components/DruxtEntityFormButtons'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { useDruxtEntityForm } from '../../packages/entity/src/runtime/form'
import type { DruxtEntityFormContext } from '../../packages/entity/src/runtime/form'
import { BASE_URL, drupal, index, individual, json, PAGE_UUID, pageNode, requested, USER_UUID, userResource } from '../unit/fake-drupal'
import type { Call, FakeResource } from '../unit/fake-drupal'
import { payloadKeys, settle } from './helpers'

enableAutoUnmount(afterEach)

const NEW_UUID = 'b0b0b0b0-0000-4000-8000-000000000020'

/** A form display field's schema. */
const field = (id: string, type: string, extra: Record<string, unknown> = {}) => ({
  id,
  description: '',
  label: { text: id.replace(/^field_/, '').replace(/^./, (c) => c.toUpperCase()), position: 'above' },
  cardinality: 1,
  required: false,
  type,
  weight: 0,
  settings: { config: {}, display: {}, storage: {} },
  thirdPartySettings: {},
  ...extra,
})

const config = (resourceType: string, mode = 'default') => {
  const [entityType, bundle] = resourceType.split('--')
  return { entityType, bundle, mode, schemaType: 'form', filter: [], href: '' }
}

// A page's form display: a widget of each kind the default output has.
const pageForm = {
  id: 'node--page--default--form',
  resourceType: 'node--page',
  fields: [
    field('title', 'string_textfield', { description: 'The page title.', required: true }),
    field('body', 'text_textarea_with_summary'),
    field('promote', 'boolean_checkbox', { label: { text: 'Promoted', position: 'above' } }),
    field('field_keywords', 'string_textfield', { cardinality: -1 }),
    field('field_link', 'link_default'),
    field('path', 'path'),
  ],
  groups: [],
  config: config('node--page'),
} as unknown as Schema

// A page's form with a reference to its author, and the author's own form.
const authoredForm = { ...pageForm, id: 'node--page--authored--form', fields: [pageForm.fields[0], field('uid', 'inline_entity_form_complex', { label: { text: 'Authored by', position: 'above' }, settings: { config: {}, display: {}, storage: { target_type: 'user' } } })], config: config('node--page', 'authored') } as unknown as Schema
const userForm = { id: 'user--user--default--form', resourceType: 'user--user', fields: [field('name', 'string_textfield')], groups: [], config: config('user--user') } as unknown as Schema
// An article's, for the buttons' wrapper, which the file's one registry would otherwise answer for every form.
const articleForm = { ...pageForm, id: 'node--article--default--form', resourceType: 'node--article', fields: [pageForm.fields[0]], config: config('node--article') } as unknown as Schema

const SCHEMAS: Record<string, Schema> = {
  'node--page--default--form': pageForm,
  'node--page--authored--form': authoredForm,
  'user--user--default--form': userForm,
  'node--article--default--form': articleForm,
}

// The page as Drupal holds it, with a value for each widget.
const page: FakeResource = {
  ...pageNode,
  attributes: {
    ...pageNode.attributes,
    promote: true,
    field_keywords: ['pastry', 'egg'],
    field_link: { uri: 'internal:/about', title: 'About', options: {} },
  },
}

/** A body sent to the fake Drupal, parsed. */
const sent = (call?: Call) => JSON.parse(String(call?.body)) as { data: Record<string, unknown> }
/** The writes the fake Drupal received. */
const writes = () => calls.filter((call) => call.method === 'POST' || call.method === 'PATCH')

let calls: Call[]
type Reply = Parameters<typeof drupal>[0][string]
const site = (routes: Record<string, Reply> = {}) => {
  const fake = drupal({
    'GET /jsonapi': index('', ['node--page', 'node--article', 'user--user']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(page),
    [`GET /jsonapi/user/user/${USER_UUID}`]: individual(userResource),
    'POST /jsonapi/node/page': (call) => json({ data: { ...sent(call).data, id: NEW_UUID } }, 201),
    [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: (call) => json({ data: { ...page, ...sent(call).data, attributes: { ...page.attributes, ...(sent(call).data.attributes as object) } } }),
    [`PATCH /jsonapi/node/page/${NEW_UUID}`]: (call) => json({ data: sent(call).data }),
    ...routes,
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
}

// A field the form names and a failure that names none, as Drupal answers them.
const fieldError = { errors: [{ status: '422', title: 'Unprocessable Content', detail: 'title: This value should not be null.', source: { pointer: '/data/attributes/title' } }] }
const formError = { errors: [{ status: '403', title: 'Forbidden', detail: 'The current user is not permitted to create content at https://drupal.test/secret.' }] }

/** A reply held until the test lets it go, to see the form while it saves. */
const held = () => {
  let release: ((response: Response) => void) | undefined
  const reply = () => new Promise<Response>((resolve) => {
    release = resolve
  })
  return {
    reply,
    release: async (response: Response) => {
      await settle(() => expect(release).toBeDefined())
      release!(response)
    },
  }
}

const policy = (value: unknown) => {
  useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = value === undefined ? {} : { classes: value }
}
let rewrite: ((classes: string[], ctx: DruxtClassContext) => string[]) | undefined

beforeAll(() => {
  const nuxtApp = useNuxtApp()
  nuxtApp.vueApp.component('DruxtEntity', DruxtEntityComponent)
  nuxtApp.vueApp.component('DruxtField', DruxtFieldComponent)
  nuxtApp.vueApp.component('DruxtEntityForm', DruxtEntityFormComponent)
  nuxtApp.vueApp.component('DruxtEntityFormButtons', DruxtEntityFormButtonsComponent)
  nuxtApp.runWithContext(() => defineDruxtClasses((classes, ctx) => (rewrite ? rewrite(classes, ctx) : classes)))
})

beforeEach(() => {
  useNuxtApp().$druxt.auth?.clearTokens()
  // No drafts from an earlier test, as after a sign-out: a plain cache clear keeps unsaved edits.
  useDruxtStore().clearCache({ drafts: true })
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    const schema = SCHEMAS[id]
    if (!schema) throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
    return schema
  })
  site()
})

afterEach(() => {
  policy(undefined)
  rewrite = undefined
  vi.restoreAllMocks()
})

interface Mounted {
  wrapper: VueWrapper
  model: Ref<Record<string, unknown> | undefined>
  errors: Ref<unknown>
  props: Ref<Record<string, unknown>>
  events: { submit: unknown[][], error: unknown[][], reset: unknown[][] }
}

/**
 * Mounts DruxtEntityForm in a parent, which binds its v-model and v-model:errors when `bind` is set, and records its
 * events. Wrapper candidates are the module's own `components`, as the file's one app registry would keep a global one.
 */
const mountForm = async (initial: Record<string, unknown>, options: { bind?: boolean, components?: Record<string, Component> } = {}): Promise<Mounted> => {
  const Form = defineComponent({ ...DruxtEntityFormComponent, components: options.components || {} }) as Component
  const state = {
    model: ref<Record<string, unknown>>(),
    errors: ref<unknown>(),
    props: ref(initial),
    events: { submit: [] as unknown[][], error: [] as unknown[][], reset: [] as unknown[][] },
  }
  const wrapper = await mountSuspended(defineComponent({
    setup: () => () => h('main', [h(Form, {
      ...state.props.value,
      ...(options.bind
        ? {
            'modelValue': state.model.value,
            'onUpdate:modelValue': (value: Record<string, unknown>) => { state.model.value = value },
            'errors': state.errors.value,
            'onUpdate:errors': (value: unknown) => { state.errors.value = value },
          }
        : {}),
      'onSubmit': (...args: unknown[]) => state.events.submit.push(args),
      'onError': (...args: unknown[]) => state.events.error.push(args),
      'onReset': (...args: unknown[]) => state.events.reset.push(args),
    })]),
  }), { attachTo: document.body })
  await settle(() => expect(wrapper.find('form [role="status"]').exists()).toBe(true))
  return { wrapper, ...state }
}

const input = (wrapper: VueWrapper, selector: string) => wrapper.find(selector).element as HTMLInputElement
const titleInput = (wrapper: VueWrapper) => wrapper.find('.druxt-form__widget--string input')
const status = (wrapper: VueWrapper) => wrapper.find('.druxt-form__status')
const buttons = (wrapper: VueWrapper) => wrapper.findAll('form.druxt-entity-form > button')

describe('DruxtEntityForm', () => {
  describe('idle', () => {
    it('renders a form of widgets, the buttons as its children, and an empty status', async () => {
      const { wrapper } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      const form = wrapper.find('form')
      expect(form.classes()).toEqual(['druxt-entity-form'])
      expect(form.attributes('aria-busy')).toBeUndefined()
      expect(wrapper.findAll('form')).toHaveLength(1)
      expect(wrapper.find('.druxt-form__alert').exists()).toBe(false)

      // One widget per field, in the display's order.
      expect(wrapper.findAll('.druxt-form__widget').map((widget) => [widget.element.tagName, widget.classes().join(' ')])).toEqual([
        ['DIV', 'druxt-form__widget druxt-form__widget--string'],
        ['DIV', 'druxt-form__widget druxt-form__widget--text'],
        ['DIV', 'druxt-form__widget druxt-form__widget--checkbox'],
        ['FIELDSET', 'druxt-form__widget druxt-form__widget--string'],
        ['FIELDSET', 'druxt-form__widget druxt-form__widget--link'],
        ['DIV', 'druxt-form__widget druxt-form__widget--path'],
      ])

      // A widget holds its label, the control, the description, in order. The control names the description and is required.
      const title = wrapper.find('.druxt-form__widget')
      expect([...title.element.children].map((child) => child.tagName)).toEqual(['LABEL', 'INPUT', 'P'])
      const control = title.find('input')
      const description = title.find('p.druxt-form__description')
      expect(description.text()).toBe('The page title.')
      expect(control.attributes('aria-describedby')).toBe(description.attributes('id'))
      expect(control.attributes('required')).toBeDefined()
      expect(control.attributes('aria-invalid')).toBeUndefined()
      expect(title.find('label').attributes('for')).toBe(control.attributes('id'))
      // A form control carries no item classes: its widget carries Druxt's.
      expect(control.attributes('class')).toBeUndefined()

      // A checkbox comes before its label.
      expect([...wrapper.find('.druxt-form__widget--checkbox').element.children].map((child) => child.tagName)).toEqual(['INPUT', 'LABEL'])
      // A field that allows several values: its legend, then one control per value and one more, each with its own label.
      const keywords = wrapper.findAll('fieldset')[0]!
      expect(keywords.find('legend').text()).toBe('Keywords')
      expect(keywords.findAll('input').map((item) => (item.element as HTMLInputElement).value)).toEqual(['pastry', 'egg', ''])
      expect(keywords.findAll('label').map((label) => label.text())).toEqual(['Keywords (value 1)', 'Keywords (value 2)', 'Keywords (value 3)'])
      // A link: its legend, and a labelled input for the URL and one for its text.
      const link = wrapper.findAll('fieldset')[1]!
      expect(link.findAll('label').map((label) => label.text())).toEqual(['URL', 'Link text'])
      expect(link.findAll('input').map((item) => (item.element as HTMLInputElement).value)).toEqual(['internal:/about', 'About'])
      // The URL alias, in a text input.
      expect(input(wrapper, '.druxt-form__widget--path input').value).toBe('/about-druxt')

      // Submit and Reset are the form's children, then the status, empty.
      expect(buttons(wrapper).map((button) => [button.attributes('type'), button.text(), button.attributes('disabled')])).toEqual([['submit', 'Submit', undefined], ['reset', 'Reset', undefined]])
      expect(status(wrapper).attributes('role')).toBe('status')
      expect(status(wrapper).classes()).toEqual(['druxt-form__status'])
      expect(status(wrapper).text()).toBe('')
    })

    it('names the field on each widget, and the value on each control of a field that allows several', async () => {
      const { wrapper } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      expect(wrapper.findAll('.druxt-form__widget').map((widget) => widget.attributes('data-druxt-field'))).toEqual(['title', 'body', 'promote', 'field_keywords', 'field_link', 'path'])
      expect(wrapper.findAll('fieldset')[0]!.findAll('input').map((item) => [item.attributes('data-druxt-field'), item.attributes('data-druxt-delta')])).toEqual([['field_keywords', '0'], ['field_keywords', '1'], ['field_keywords', '2']])
      expect(wrapper.find('form').attributes()).toMatchObject({ 'data-druxt-entity': PAGE_UUID, 'data-druxt-type': 'node--page' })
    })

    it('starts a new entity without a uuid, with one control for an empty value', async () => {
      const { wrapper } = await mountForm({ type: 'node--page' })
      expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('')
      expect(wrapper.findAll('fieldset')[0]!.findAll('input')).toHaveLength(1)
      expect(requested(calls).filter((call) => !call.endsWith('/jsonapi'))).toEqual([])
    })

    it('applies the class policy and the hook to the form\'s classes', async () => {
      policy({ form: false })
      const plain = await mountForm({ type: 'node--page' })
      expect(plain.wrapper.find('form').attributes('class')).toBeUndefined()
      expect(plain.wrapper.find('[class*="druxt-form__"]').exists()).toBe(false)
      policy(undefined)

      rewrite = (classes, ctx) => (ctx.element === 'widget' && !ctx.part ? [...classes, `site-${ctx.kind}`] : classes)
      const rewritten = await mountForm({ type: 'node--page' })
      expect(rewritten.wrapper.find('.druxt-form__widget--checkbox').classes()).toContain('site-checkbox')
    })
  })

  describe('submitting', () => {
    it('marks the form busy, disables both buttons and reads "Saving…" until the save answers', async () => {
      const save = held()
      site({ 'POST /jsonapi/node/page': save.reply })
      const { wrapper } = await mountForm({ type: 'node--page' })
      await titleInput(wrapper).setValue('Test')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(wrapper.find('form').attributes('aria-busy')).toBe('true'))
      expect(buttons(wrapper).map((button) => button.attributes('disabled'))).toEqual(['', ''])
      expect(status(wrapper).text()).toBe('Saving…')

      // A second submit while saving sends nothing.
      await wrapper.find('form').trigger('submit')
      await save.release(json({ data: { type: 'node--page', id: NEW_UUID, attributes: { title: 'Test' }, relationships: {} } }, 201))
      await settle(() => expect(status(wrapper).text()).toBe('Saved'))
      expect(writes()).toHaveLength(1)
      expect(wrapper.find('form').attributes('aria-busy')).toBeUndefined()
    })

    it('returns false from a submit while one is running', async () => {
      const save = held()
      site({ 'POST /jsonapi/node/page': save.reply })
      let form: DruxtEntityFormContext | undefined
      const Probe = defineComponent({
        setup(_props, { slots }) {
          form = useDruxtEntityForm()
          return () => h('form', slots.default?.())
        },
      })
      const { wrapper } = await mountForm({ type: 'node--page' }, { components: { DruxtEntityFormNodePage: Probe } })
      await settle(() => expect(form).toBeDefined())
      await titleInput(wrapper).setValue('Test')
      const first = form!.submit()
      await settle(() => expect(form!.submitting.value).toBe(true))
      expect(await form!.submit()).toBe(false)
      await save.release(json({ data: { type: 'node--page', id: NEW_UUID, attributes: {}, relationships: {} } }, 201))
      expect(await first).toMatchObject({ id: NEW_UUID })
      expect(form!.submitting.value).toBe(false)
    })
  })

  describe('saved', () => {
    it('creates the entity with a POST of the fields, emits submit, stores it, and then updates it with a PATCH', async () => {
      const { wrapper, model, errors, events } = await mountForm({ type: 'node--page' }, { bind: true })
      await titleInput(wrapper).setValue('Test')
      await wrapper.find('.druxt-form__widget--checkbox input').setValue(true)
      await buttons(wrapper)[0]!.trigger('click')
      await settle(() => expect(status(wrapper).text()).toBe('Saved'))

      expect(writes().map((call) => `${call.method} ${call.url}`)).toEqual([`POST ${BASE_URL}/jsonapi/node/page`])
      expect(sent(writes()[0])).toEqual({ data: { type: 'node--page', attributes: { title: 'Test', promote: true }, relationships: {} } })
      expect(status(wrapper).classes()).toEqual(['druxt-form__status', 'druxt-form__status--saved'])
      expect(events.submit).toHaveLength(1)
      expect(events.submit[0]![0]).toMatchObject({ id: NEW_UUID, type: 'node--page' })
      expect(events.error).toEqual([])
      // The v-model is the saved entity, and the errors a new, empty array.
      expect(model.value).toMatchObject({ id: NEW_UUID, attributes: { title: 'Test' } })
      expect(errors.value).toEqual([])
      expect(useDruxtStore().peekResources({ type: 'node--page' }).map((resource) => resource.id)).toContain(NEW_UUID)

      // The next save updates what the first created.
      await titleInput(wrapper).setValue('Changed')
      // An edit after the save is the draft's, unsaved.
      expect(status(wrapper).text()).toBe('Unsaved changes')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(writes()).toHaveLength(2))
      expect(`${writes()[1]!.method} ${writes()[1]!.url}`).toBe(`PATCH ${BASE_URL}/jsonapi/node/page/${NEW_UUID}`)
      expect(sent(writes()[1]).data).toMatchObject({ id: NEW_UUID, attributes: { title: 'Changed' } })
    })

    it('shows an edit made after the first save in a form of the saved entity opened later', async () => {
      const created = (call: Call) => ({ data: { ...sent(call).data, id: NEW_UUID, attributes: { ...(sent(call).data.attributes as object), langcode: 'en' } } })
      let answer: unknown
      site({
        'POST /jsonapi/node/page': (call) => {
          answer = created(call)
          return json(answer, 201)
        },
        [`GET /jsonapi/node/page/${NEW_UUID}`]: () => json(answer),
      })
      const { wrapper } = await mountForm({ type: 'node--page' })
      await titleInput(wrapper).setValue('Created')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(status(wrapper).text()).toBe('Saved'))
      await titleInput(wrapper).setValue('Edited after')
      await settle(() => expect(status(wrapper).text()).toBe('Unsaved changes'))
      wrapper.unmount()

      const later = await mountForm({ type: 'node--page', uuid: NEW_UUID })
      await settle(() => expect((titleInput(later.wrapper).element as HTMLInputElement).value).toBe('Edited after'))
      expect(status(later.wrapper).text()).toBe('Unsaved changes')
    })

    it('edits an entity with a PATCH by its uuid, sending only the fields the user changed', async () => {
      const { wrapper, events } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      await titleInput(wrapper).setValue('About Druxt 2')
      await wrapper.findAll('fieldset')[0]!.findAll('input')[2]!.setValue('cake')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(events.submit).toHaveLength(1))

      expect(writes().map((call) => `${call.method} ${call.url}`)).toEqual([`PATCH ${BASE_URL}/jsonapi/node/page/${PAGE_UUID}`])
      const { data } = sent(writes()[0])
      expect(Object.keys(data)).toEqual(['type', 'id', 'attributes', 'relationships'])
      expect(data.attributes).toEqual({
        title: 'About Druxt 2',
        field_keywords: ['pastry', 'egg', 'cake'],
      })
      // The author is not in the form, so it is left as Drupal holds it.
      expect(data.relationships).toEqual({})
    })

    // 1.x sent the whole model. The form display shows neither the parent reference nor the published status.
    it('sends a value the display does not show, set on a new entity through the v-model', async () => {
      const parent = { data: { type: 'node--page', id: PAGE_UUID } }
      const Host = defineComponent({
        setup: () => {
          const model = ref<Record<string, unknown>>({ type: 'node--page', attributes: { status: false }, relationships: { field_parent: parent } })
          return () => h(DruxtEntityFormComponent as Component, { 'type': 'node--page', 'modelValue': model.value, 'onUpdate:modelValue': (value: Record<string, unknown>) => { model.value = value } })
        },
      })
      const wrapper = await mountSuspended(Host)
      await settle(() => expect(wrapper.find('form [role="status"]').exists()).toBe(true))
      await titleInput(wrapper).setValue('Child')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(writes()).toHaveLength(1))
      expect(sent(writes()[0])).toEqual({ data: { type: 'node--page', attributes: { title: 'Child', status: false }, relationships: { field_parent: parent } } })
    })

    it('sends a value the display does not show once the site changes it on a saved entity, and no other such value', async () => {
      const { wrapper, model, events } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { bind: true })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      const parent = { data: { type: 'node--page', id: NEW_UUID } }
      model.value = { ...model.value, attributes: { ...model.value!.attributes as object, status: false }, relationships: { ...model.value!.relationships as object, field_parent: parent } }
      await settle(() => expect(status(wrapper).text()).toBe('Unsaved changes'))
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(events.submit).toHaveLength(1))
      expect(sent(writes()[0])).toEqual({ data: { type: 'node--page', id: PAGE_UUID, attributes: { status: false }, relationships: { field_parent: parent } } })
    })

    // A parent that keeps a copy of what the form emits, such as in a store of its own.
    it('sends an edit made in a form whose parent gives back its own copy, and resets to the entity as loaded', async () => {
      const Form = defineComponent({ ...DruxtEntityFormComponent }) as Component
      const model = ref<string>()
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('main', [h(Form, { 'type': 'node--page', 'uuid': PAGE_UUID, 'modelValue': model.value && JSON.parse(model.value), 'onUpdate:modelValue': (value: unknown) => { model.value = JSON.stringify(value) } })]),
      }))
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      await titleInput(wrapper).setValue('About Druxt 2')
      await settle(() => expect(status(wrapper).text()).toBe('Unsaved changes'))
      await wrapper.find('form').trigger('reset')
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      await titleInput(wrapper).setValue('About Druxt 3')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(writes()).toHaveLength(1))
      expect(sent(writes()[0]).data.attributes).toEqual({ title: 'About Druxt 3' })
    })

    it('never sends the form\'s older copy of a value the display does not show, once another editor\'s draft has a newer one', async () => {
      const { wrapper, events } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      await titleInput(wrapper).setValue('About Druxt 2')
      const edits = useDruxtEditStore()
      const draft = Object.values(edits.drafts).find((candidate) => candidate.id === PAGE_UUID)!
      // Another editor opens the draft from a copy read later, whose revision is newer.
      edits.open({ type: draft.type, id: draft.id, ...(draft.langcode ? { langcode: draft.langcode } : {}) }, { ...page, attributes: { ...page.attributes, drupal_internal__vid: 99 } }, { prefix: draft.prefix })
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(events.submit).toHaveLength(1))
      expect(sent(writes()[0]).data.attributes).toEqual({ title: 'About Druxt 2' })
    })

    // Drupal's answer to a save has no included resources. 0.x left the entity's as they were loaded.
    it('leaves the entity\'s included resources as they were loaded when a save answers', async () => {
      site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(page, [userResource]) })
      const { wrapper, model } = await mountForm({ type: 'node--page', uuid: PAGE_UUID, settings: { query: { include: ['uid'] } } }, { bind: true })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      const included = () => ((model.value as { included?: Array<{ id: string }> }).included || []).map((item) => item.id)
      expect(included()).toEqual([USER_UUID])

      await titleInput(wrapper).setValue('Renamed')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(status(wrapper).text()).toBe('Saved'))
      expect(writes()).toHaveLength(1)
      expect((model.value as { attributes: { title: string } }).attributes.title).toBe('Renamed')
      expect(included()).toEqual([USER_UUID])
    })

    it('keeps an edit made while the save was out over the saved entity, and sends it with the next save', async () => {
      // The first save waits until the test lets it go. The next answers at once.
      let release: ((response: Response) => void) | undefined
      site({
        [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: (call) => (release
          ? json({ data: { ...page, attributes: { ...page.attributes, ...(sent(call).data.attributes as object) } } })
          : new Promise<Response>((resolve) => {
              release = resolve
            })),
      })
      const { wrapper, model } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { bind: true })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      await titleInput(wrapper).setValue('Sent title')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(release).toBeDefined())

      // Typed while the save is out, then Drupal answers with the title that was sent.
      await titleInput(wrapper).setValue('Typed while saving')
      release!(json({ data: { ...page, attributes: { ...page.attributes, title: 'Sent title' } } }))
      await settle(() => expect(status(wrapper).text()).not.toBe('Saving…'))
      expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Typed while saving')
      expect((model.value?.attributes as { title?: string }).title).toBe('Typed while saving')

      await wrapper.find('form').trigger('submit')
      await settle(() => expect(writes()).toHaveLength(2))
      expect(sent(writes()[1]).data.attributes).toEqual({ title: 'Typed while saving' })
    })

    // The parent gives the form another entity of the same type through v-model, with no uuid prop, while a save is out.
    it('leaves another entity the parent gave through v-model alone when the earlier one\'s save answers', async () => {
      let release: ((response: Response) => void) | undefined
      site({
        [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: () => new Promise<Response>((resolve) => { release = resolve }),
      })
      const { wrapper, model } = await mountForm({ type: 'node--page' }, { bind: true })
      model.value = { type: 'node--page', id: PAGE_UUID, attributes: { title: 'Page A' }, relationships: {} }
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Page A'))
      await titleInput(wrapper).setValue('Page A, edited')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(release).toBeDefined())
      const other = 'b0b0b0b0-0000-4000-8000-0000000000b2'
      model.value = { type: 'node--page', id: other, attributes: { title: 'Page B' }, relationships: {} }
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Page B'))
      release!(json({ data: { ...page, attributes: { ...page.attributes, title: 'Page A, edited' } } }))
      await settle(() => expect(status(wrapper).text()).not.toBe('Saving…'))
      expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Page B')
      expect((model.value as { id?: string }).id).toBe(other)
    })

    // Another editor of the entity, such as a toolbar, saves the draft that the form shares.
    it('sends a value the display does not show once the site sets it back after another editor saved a change to it', async () => {
      site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual({ ...page, attributes: { ...page.attributes, status: true } }) })
      const { wrapper, model } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { bind: true })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      const edits = useDruxtEditStore()
      const key = Object.keys(edits.drafts).find((each) => edits.drafts[each]!.id === PAGE_UUID)!
      const shown = () => (model.value!.attributes as { status?: boolean }).status
      expect(shown()).toBe(true)
      edits.edit(key, 'status', false, { origin: 'another editor' })
      await settle(() => expect(shown()).toBe(false))
      await edits.save(key)
      expect(writes()).toHaveLength(1)

      model.value = { ...model.value, attributes: { ...model.value!.attributes as object, status: true } }
      await settle(() => expect(status(wrapper).text()).toBe('Unsaved changes'))
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(status(wrapper).text()).toBe('Saved'))
      expect(sent(writes()[1]).data.attributes).toEqual({ status: true })
    })

    // A save-all button elsewhere on the page sends the form's own edit.
    it('sends a value the display does not show once the site sets it back after a batch save sent its change', async () => {
      site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual({ ...page, attributes: { ...page.attributes, status: true } }) })
      const { wrapper, model } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { bind: true })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      const publish = (value: boolean) => { model.value = { ...model.value, attributes: { ...model.value!.attributes as object, status: value } } }
      publish(false)
      await settle(() => expect(status(wrapper).text()).toBe('Unsaved changes'))
      await useDruxtEditStore().saveAll()
      expect(writes()).toHaveLength(1)

      publish(true)
      await settle(() => expect(status(wrapper).text()).toBe('Unsaved changes'))
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(status(wrapper).text()).toBe('Saved'))
      expect(sent(writes()[1]).data.attributes).toEqual({ status: true })
    })

    it('sends a value the display does not show once the site sets it back while a batch save of its change is out', async () => {
      const save = held()
      const answered = (value: boolean) => json({ data: { ...page, attributes: { ...page.attributes, status: value } } })
      site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual({ ...page, attributes: { ...page.attributes, status: true } }), [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: save.reply })
      const { wrapper, model } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { bind: true })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      const publish = (value: boolean) => { model.value = { ...model.value, attributes: { ...model.value!.attributes as object, status: value } } }
      publish(false)
      await settle(() => expect(status(wrapper).text()).toBe('Unsaved changes'))
      const batch = useDruxtEditStore().saveAll()
      await settle(() => expect(writes()).toHaveLength(1))
      publish(true)
      await settle()
      await save.release(answered(false))
      await batch
      await settle(() => expect(status(wrapper).text()).toBe('Unsaved changes'))
      expect((model.value!.attributes as { status?: boolean }).status).toBe(true)

      site({ [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: () => answered(true) })
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(status(wrapper).text()).toBe('Saved'))
      expect(sent(writes()[0]).data.attributes).toEqual({ status: true })
    })

    // Neither copy has an id, so nothing tells an edit of the new entity from another new entity. 1.x did the same.
    it('keeps a value the parent gives a new entity while its first save is out, over the saved entity', async () => {
      const save = held()
      site({ 'POST /jsonapi/node/page': save.reply })
      const { wrapper, model } = await mountForm({ type: 'node--page' }, { bind: true })
      model.value = { type: 'node--page', attributes: { title: 'Sent' }, relationships: {} }
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Sent'))
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(writes()).toHaveLength(1))
      model.value = { type: 'node--page', attributes: { title: 'Given while saving' }, relationships: {} }
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Given while saving'))
      await save.release(json({ data: { type: 'node--page', id: NEW_UUID, attributes: { title: 'Sent' }, relationships: {} } }, 201))
      await settle(() => expect(status(wrapper).text()).not.toBe('Saving…'))
      expect(model.value).toMatchObject({ id: NEW_UUID, attributes: { title: 'Given while saving' } })
      // The next save updates the entity the first one created.
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(writes()).toHaveLength(2))
      expect(`${writes()[1]!.method} ${writes()[1]!.url}`).toBe(`PATCH ${BASE_URL}/jsonapi/node/page/${NEW_UUID}`)
      expect(sent(writes()[1]).data.attributes).toEqual({ title: 'Given while saving' })
    })

    describe('when a sign-out overtakes the save', () => {
      const forNextVisitor = { ...page, attributes: { ...page.attributes, title: 'For the next visitor' } }

      it.each([
        ['answers', () => json({ data: { ...page, attributes: { ...page.attributes, title: 'Answered before' } } })],
        ['fails', () => json(formError, 403)],
      ])('shows a loaded entity as the next visitor reads it once the save %s, and emits nothing', async (_how, answer) => {
        const save = held()
        site({ [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: save.reply })
        const emitted: string[] = []
        const { wrapper, events } = await mountForm({ 'type': 'node--page', 'uuid': PAGE_UUID, 'onUpdate:modelValue': (value: { attributes: { title: string } }) => emitted.push(value.attributes.title) })
        await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
        await titleInput(wrapper).setValue('Edited before')
        await wrapper.find('form').trigger('submit')
        await settle(() => expect(writes()).toHaveLength(1))
        site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(forNextVisitor) })
        useDruxtStore().clearCache({ drafts: true })
        await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('For the next visitor'))
        await save.release(answer())
        await settle(() => expect(status(wrapper).text()).not.toBe('Saving…'))
        await settle()
        expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('For the next visitor')
        expect(emitted).not.toContain('Answered before')
        expect(events).toEqual({ submit: [], error: [], reset: [] })
        expect(wrapper.find('.druxt-form__alert').exists()).toBe(false)
      })

      it('leaves an entity the parent gave as it is once the save answers', async () => {
        const save = held()
        site({ [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: save.reply })
        const { wrapper, model, events } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { bind: true })
        await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
        await titleInput(wrapper).setValue('Edited before')
        await wrapper.find('form').trigger('submit')
        await settle(() => expect(writes()).toHaveLength(1))
        useDruxtStore().clearCache({ drafts: true })
        await save.release(json({ data: { ...page, attributes: { ...page.attributes, title: 'Answered before' } } }))
        await settle(() => expect(status(wrapper).text()).not.toBe('Saving…'))
        expect((model.value!.attributes as { title: string }).title).toBe('Edited before')
        expect(events.submit).toEqual([])
      })

      // The site's own destination asks for an approval first. The draft is closed before it comes.
      it('sends nothing for a new entity, and shows no error, when its destination agrees to the save afterwards', async () => {
        let agree: ((ok: boolean) => void) | undefined
        const save = vi.fn()
        useDruxtEditStore().addDestination({ name: 'approval', canSave: () => new Promise((resolve) => { agree = resolve }), save })
        useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = { editing: { destination: 'approval' } }
        const { wrapper, events } = await mountForm({ type: 'node--page' })
        await titleInput(wrapper).setValue('Typed before')
        await wrapper.find('form').trigger('submit')
        await settle(() => expect(agree).toBeDefined())
        useDruxtStore().clearCache({ drafts: true })
        agree!(true)
        await settle(() => expect(status(wrapper).text()).not.toBe('Saving…'))
        expect(save).not.toHaveBeenCalled()
        expect(events.error).toEqual([])
        expect(wrapper.find('.druxt-form__alert').exists()).toBe(false)
        expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Typed before')
      })

      // The entity exists by then, so a form left without its id would create it again.
      it('gives a new entity the id Drupal answered, so the next save updates it', async () => {
        const save = held()
        site({ 'POST /jsonapi/node/page': save.reply })
        const { wrapper, events } = await mountForm({ type: 'node--page' })
        await titleInput(wrapper).setValue('Created before')
        await wrapper.find('form').trigger('submit')
        await settle(() => expect(writes()).toHaveLength(1))
        useDruxtStore().clearCache({ drafts: true })
        await save.release(json({ data: { type: 'node--page', id: NEW_UUID, attributes: { title: 'Created before' }, relationships: {} } }, 201))
        await settle(() => expect(events.submit).toHaveLength(1))
        await titleInput(wrapper).setValue('Edited after')
        await wrapper.find('form').trigger('submit')
        await settle(() => expect(writes()).toHaveLength(2))
        expect(`${writes()[1]!.method} ${writes()[1]!.url}`).toBe(`PATCH ${BASE_URL}/jsonapi/node/page/${NEW_UUID}`)
      })
    })

    it('saves as the signed-in user, without the token in the markup or the payload', async () => {
      useNuxtApp().$druxt.auth!.setTokens({ access_token: 'form-secret-token' })
      const { wrapper, events } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(events.submit).toHaveLength(1))
      expect(writes()[0]!.headers.Authorization).toBe('Bearer form-secret-token')
      expect(wrapper.html()).not.toContain('form-secret-token')
      expect(JSON.stringify(useNuxtApp().payload)).not.toContain('form-secret-token')
    })
  })

  describe('field error', () => {
    it('shows each error at the field it names, marks the control invalid, and emits error with Drupal\'s response', async () => {
      site({ 'POST /jsonapi/node/page': () => json(fieldError, 422) })
      const { wrapper, errors, events } = await mountForm({ type: 'node--page' }, { bind: true })
      await titleInput(wrapper).setValue('Test')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(wrapper.find('.druxt-form__error').exists()).toBe(true))

      const title = wrapper.find('.druxt-form__widget')
      expect([...title.element.children].map((child) => child.tagName)).toEqual(['LABEL', 'INPUT', 'P', 'P'])
      const error = title.find('p.druxt-form__error')
      expect(error.text()).toBe('This value should not be null.')
      const control = title.find('input')
      expect(control.attributes('aria-invalid')).toBe('true')
      expect(control.attributes('aria-describedby')).toBe(`${title.find('.druxt-form__description').attributes('id')} ${error.attributes('id')}`)
      // Only the field it names.
      expect(wrapper.findAll('.druxt-form__error')).toHaveLength(1)
      // No form error: the failure names a field.
      expect(wrapper.find('.druxt-form__alert').exists()).toBe(false)
      expect(events.error).toEqual([[fieldError]])
      expect(events.submit).toEqual([])
      expect(errors.value).toEqual(fieldError.errors)
      // The status announces the failure.
      expect(status(wrapper).text()).toBe('Not saved')
    })

    // 0.x sent the request and emitted error with Drupal's answer. The form checks first, and still tells the page.
    it('emits error with the required fields\' errors as a document when one is empty, and sends nothing', async () => {
      const { wrapper, errors, events } = await mountForm({ type: 'node--page' }, { bind: true })
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(wrapper.find('.druxt-form__error').exists()).toBe(true))

      const required = [{ status: '422', title: 'Unprocessable Content', detail: 'Title field is required.', source: { pointer: '/data/attributes/title' } }]
      expect(events.error).toEqual([[{ errors: required }]])
      expect(events.submit).toEqual([])
      expect(errors.value).toEqual(required)
      expect(writes()).toEqual([])
    })

    it('emits error with the errors of a field\'s own step that fails, and does not save', async () => {
      const refused = [{ status: '403', title: 'Forbidden', detail: 'The tag could not be created.', source: { pointer: '/data/attributes/title' } }]
      const Probe = defineComponent({
        setup(_props, { slots }) {
          useDruxtEntityForm()!.beforeSave!(async () => refused)
          return () => h('form', slots.default?.())
        },
      })
      const { wrapper, errors, events } = await mountForm({ type: 'node--page' }, { bind: true, components: { DruxtEntityFormNodePage: Probe } })
      await titleInput(wrapper).setValue('Test')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(errors.value).toEqual(refused))
      expect(events.error).toEqual([[{ errors: refused }]])
      expect(events.submit).toEqual([])
      expect(writes()).toEqual([])
    })

    it('sets a new errors array for each failed save', async () => {
      site({ 'POST /jsonapi/node/page': () => json(fieldError, 422) })
      const { wrapper, errors } = await mountForm({ type: 'node--page' }, { bind: true })
      await titleInput(wrapper).setValue('Test')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(errors.value).toEqual(fieldError.errors))
      const first = errors.value
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(errors.value).not.toBe(first))
      expect(errors.value).toEqual(fieldError.errors)
    })
  })

  describe('form error', () => {
    it('shows a failure that names no field as an alert with the status text, focused, without Drupal\'s detail', async () => {
      site({ 'POST /jsonapi/node/page': () => json(formError, 403) })
      const { wrapper, events } = await mountForm({ type: 'node--page' })
      await titleInput(wrapper).setValue('Test')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(wrapper.find('.druxt-form__alert').exists()).toBe(true))
      const alert = wrapper.find('.druxt-form__alert')
      expect(alert.attributes()).toMatchObject({ role: 'alert', tabindex: '-1' })
      expect(alert.text()).toBe('Forbidden')
      expect(wrapper.find('form').element.firstElementChild).toBe(alert.element)
      await settle(() => expect(document.activeElement).toBe(alert.element))
      expect(wrapper.html()).not.toContain('https://drupal.test')
      expect(wrapper.html()).not.toContain('not permitted')
      expect(events.error).toEqual([[formError]])
    })

    it('announces and focuses a repeated failure again', async () => {
      site({ 'POST /jsonapi/node/page': () => json(formError, 403) })
      const { wrapper } = await mountForm({ type: 'node--page' })
      await titleInput(wrapper).setValue('Test')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(document.activeElement).toBe(wrapper.find('.druxt-form__alert').element))
      ;(titleInput(wrapper).element as HTMLInputElement).focus()
      const first = wrapper.find('.druxt-form__alert').element
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(wrapper.find('.druxt-form__alert').element).not.toBe(first))
      await settle(() => expect(document.activeElement).toBe(wrapper.find('.druxt-form__alert').element))
      expect(wrapper.find('.druxt-form__alert').text()).toBe('Forbidden')
    })

    it('shows "Request failed" when no response came back, emits error with undefined, and stops submitting', async () => {
      site({ 'POST /jsonapi/node/page': () => Promise.reject(new TypeError('Network Error')) })
      const { wrapper, events } = await mountForm({ type: 'node--page' })
      await titleInput(wrapper).setValue('Test')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(wrapper.find('.druxt-form__alert').exists()).toBe(true))
      expect(wrapper.find('.druxt-form__alert').text()).toBe('Request failed')
      expect(events.error).toEqual([[undefined]])
      expect(wrapper.find('form').attributes('aria-busy')).toBeUndefined()
      expect(buttons(wrapper).map((button) => button.attributes('disabled'))).toEqual([undefined, undefined])
    })
  })

  describe('reset', () => {
    it('restores the entity as it was loaded, clears the errors, reads "Reset" and emits reset', async () => {
      site({ [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: () => json({ errors: [...fieldError.errors, ...formError.errors] }, 422) })
      const { wrapper, errors, events } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { bind: true })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      await titleInput(wrapper).setValue('Rejected')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(wrapper.find('.druxt-form__alert').exists()).toBe(true))
      expect(wrapper.find('.druxt-form__error').exists()).toBe(true)

      await buttons(wrapper)[1]!.trigger('click')
      await settle(() => expect(status(wrapper).text()).toBe('Reset'))
      expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt')
      expect(wrapper.find('.druxt-form__error').exists()).toBe(false)
      expect(wrapper.find('.druxt-form__alert').exists()).toBe(false)
      expect(wrapper.find('.druxt-form__widget input').attributes('aria-invalid')).toBeUndefined()
      expect(errors.value).toEqual([])
      expect(events.reset).toEqual([[]])
      expect(status(wrapper).classes()).toEqual(['druxt-form__status'])
    })

    it('restores the entity as it was loaded while the store holds a copy without fields', async () => {
      const again = held()
      let reads = 0
      site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: () => ((reads += 1) === 1 ? json({ data: page }) : again.reply()) })
      const { wrapper } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      const title = () => input(wrapper, '.druxt-form__widget--string input').value
      await settle(() => expect(title()).toBe('About Druxt'))
      await titleInput(wrapper).setValue('Changed')

      // A collection asked for with one field answers before the entity's own read does, and stores the page without
      // the rest.
      useDruxtStore().flushResource({ type: 'node--page', id: PAGE_UUID })
      await settle(() => expect(reads).toBe(2))
      useDruxtStore().addResource({ resource: { data: { type: 'node--page', id: PAGE_UUID } }, partial: true })
      await wrapper.find('form').trigger('reset')
      await settle(() => expect(status(wrapper).text()).toBe('Reset'))
      expect(title()).toBe('About Druxt')

      await again.release(json({ data: page }))
      await settle()
      expect(title()).toBe('About Druxt')
    })

    it('restores a new entity to blank, and a saved one to what was saved', async () => {
      const { wrapper } = await mountForm({ type: 'node--page' })
      await titleInput(wrapper).setValue('Draft')
      await wrapper.find('form').trigger('reset')
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe(''))

      await titleInput(wrapper).setValue('Saved title')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(status(wrapper).text()).toBe('Saved'))
      await titleInput(wrapper).setValue('Unsaved edit')
      await wrapper.find('form').trigger('reset')
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Saved title'))
    })

    it('resets to what another editor saved through the shared draft, and never sends the older value back', async () => {
      const { wrapper } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      const edits = useDruxtEditStore()
      const key = Object.keys(edits.drafts).find((each) => edits.drafts[each]!.id === PAGE_UUID)!

      // Another editor of the entity changes the title and saves the draft.
      edits.edit(key, 'title', 'Saved elsewhere', { origin: 'another editor' })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Saved elsewhere'))
      await edits.save(key)
      expect(writes()).toHaveLength(1)

      await wrapper.find('form').trigger('reset')
      await settle(() => expect(status(wrapper).text()).toBe('Reset'))
      expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Saved elsewhere')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(status(wrapper).text()).toBe('Saved'))
      expect(writes().filter((call) => String(call.body).includes('About Druxt'))).toEqual([])
    })
  })

  describe('instances and inputs', () => {
    it('keeps two blank forms of one type apart: edits stay in each, and saving one leaves the other', async () => {
      const Form = defineComponent({ ...DruxtEntityFormComponent }) as Component
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Form, { type: 'node--page' }), h(Form, { type: 'node--page' })]) }))
      await settle(() => expect(wrapper.findAll('form.druxt-entity-form .druxt-form__status')).toHaveLength(2))
      const [first, second] = wrapper.findAll('form')
      await first!.find('.druxt-form__widget--string input').setValue('First')
      expect((second!.find('.druxt-form__widget--string input').element as HTMLInputElement).value).toBe('')
      await first!.trigger('submit')
      await settle(() => expect(first!.find('.druxt-form__status').text()).toBe('Saved'))
      expect((second!.find('.druxt-form__widget--string input').element as HTMLInputElement).value).toBe('')
      expect(second!.find('.druxt-form__status').text()).toBe('')
      // Each new entity's data is its own.
      expect(payloadKeys().filter((key) => key.startsWith('druxt:DruxtEntityForm:'))).toHaveLength(2)
    })

    it('keeps a new entity\'s edits when an input other than the type or uuid changes, and starts afresh for a new uuid', async () => {
      const { wrapper, props } = await mountForm({ type: 'node--page' })
      await titleInput(wrapper).setValue('Draft')
      props.value = { type: 'node--page', settings: { query: { bypassCache: true } } }
      await settle()
      expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Draft')

      props.value = { type: 'node--page', uuid: PAGE_UUID, settings: { query: { bypassCache: true } } }
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
    })
  })

  describe('models and loads', () => {
    it('loads again after a failed load, and then saves the loaded entity with a PATCH', async () => {
      let fail = true
      site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: (call) => (fail ? json({ errors: [{ status: '500', title: 'Internal Server Error' }] }, 500) : (individual(page) as (call: Call) => Response)(call)) })
      const Form = defineComponent({ ...DruxtEntityFormComponent }) as Component
      const settings = ref<Record<string, unknown>>({ query: {} })
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Form, { type: 'node--page', uuid: PAGE_UUID, settings: settings.value })]) }), { attachTo: document.body })
      await settle(() => expect(wrapper.find('.druxt-debug').exists()).toBe(true))
      expect(wrapper.find('form').exists()).toBe(false)

      fail = false
      settings.value = { query: { bypassCache: true } }
      await settle(() => expect((wrapper.find('.druxt-form__widget--string input').element as HTMLInputElement | undefined)?.value).toBe('About Druxt'))
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(writes()).toHaveLength(1))
      expect(`${writes()[0]!.method} ${writes()[0]!.url}`).toBe(`PATCH ${BASE_URL}/jsonapi/node/page/${PAGE_UUID}`)
    })

    it('renders a parent\'s model with a uuid as given, never overwriting it with a fetch', async () => {
      const Form = defineComponent({ ...DruxtEntityFormComponent }) as Component
      const model = ref<Record<string, unknown>>({ type: 'node--page', id: PAGE_UUID, attributes: { title: 'Given draft' }, relationships: {} })
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('main', [h(Form, { 'type': 'node--page', 'uuid': PAGE_UUID, 'modelValue': model.value, 'onUpdate:modelValue': (value: Record<string, unknown>) => { model.value = value } })]),
      }))
      await settle(() => expect((wrapper.find('.druxt-form__widget--string input').element as HTMLInputElement | undefined)?.value).toBe('Given draft'))
      await settle()
      expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Given draft')
      expect(requested(calls).filter((call) => call.startsWith('GET /jsonapi/node'))).toEqual([])
      expect((model.value.attributes as { title: string }).title).toBe('Given draft')
    })

    it('clears the last save\'s errors and status when another entity loads, and keeps them when the same one loads again', async () => {
      const SECOND_UUID = 'b0b0b0b0-0000-4000-8000-000000000021'
      const second: FakeResource = { ...page, id: SECOND_UUID, attributes: { ...page.attributes, title: 'Another page' } }
      site({
        [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: () => json({ errors: [...fieldError.errors, ...formError.errors] }, 422),
        [`GET /jsonapi/node/page/${SECOND_UUID}`]: individual(second),
      })
      const { wrapper, props, errors } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { bind: true })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      await titleInput(wrapper).setValue('Rejected')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(wrapper.find('.druxt-form__alert').exists()).toBe(true))

      // The same entity, loaded again, keeps the feedback.
      props.value = { type: 'node--page', uuid: PAGE_UUID, settings: { query: { bypassCache: true } } }
      await settle()
      expect(wrapper.find('.druxt-form__error').exists()).toBe(true)
      expect(status(wrapper).text()).toBe('Not saved')

      props.value = { type: 'node--page', uuid: SECOND_UUID }
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Another page'))
      expect(wrapper.find('.druxt-form__alert').exists()).toBe(false)
      expect(wrapper.find('.druxt-form__error').exists()).toBe(false)
      expect(status(wrapper).text()).toBe('')
      expect(errors.value).toEqual([])
    })

    it('keeps a loaded entity\'s edits when its settings change', async () => {
      const { wrapper, props } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      await titleInput(wrapper).setValue('Edited')
      props.value = { type: 'node--page', uuid: PAGE_UUID, settings: { query: { bypassCache: true } } }
      await settle()
      expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Edited')
    })

    // 0.26.0's rules for a form whose language changes (#1019): a save goes to the translation on screen, and an
    // edit made in one language is never written to another.
    describe('in another language', () => {
      const spanish: FakeResource = { ...page, attributes: { ...page.attributes, title: 'Acerca de Druxt', langcode: 'es' } }
      const spanishSite = () => site({
        'GET /es/jsonapi': index('/es', ['node--page', 'node--article', 'user--user']),
        [`GET /es/jsonapi/node/page/${PAGE_UUID}`]: individual(spanish),
        [`PATCH /es/jsonapi/node/page/${PAGE_UUID}`]: (call) => json({ data: { ...spanish, attributes: { ...spanish.attributes, ...(sent(call).data.attributes as object) } } }),
      })

      it('loads the translation and saves to it', async () => {
        spanishSite()
        const { wrapper } = await mountForm({ type: 'node--page', uuid: PAGE_UUID, langcode: 'es' })
        await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Acerca de Druxt'))
        await titleInput(wrapper).setValue('Acerca de Druxt 2')
        await wrapper.find('form').trigger('submit')
        await settle(() => expect(status(wrapper).text()).toBe('Saved'))
        expect(writes().map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual([`PATCH /es/jsonapi/node/page/${PAGE_UUID}`])
        expect((sent(writes()[0]).data.attributes as { title: string }).title).toBe('Acerca de Druxt 2')
      })

      it('shows the label and the description of the field in the language of its schema', async () => {
        spanishSite()
        const title = pageForm.fields[0]!
        const spanishForm = { ...pageForm, fields: [{ ...title, label: { text: 'Título', position: 'above' }, description: 'El título de la página.' }] } as unknown as Schema
        vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string, prefix?: string) => {
          const schema = prefix === 'es' && id === pageForm.id ? spanishForm : SCHEMAS[id]
          if (!schema) throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
          return schema
        })
        const { wrapper } = await mountForm({ type: 'node--page', uuid: PAGE_UUID, langcode: 'es' })
        await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Acerca de Druxt'))
        expect(wrapper.find('label').text()).toContain('Título')
        expect(wrapper.find('[id$="-description"]').text()).toBe('El título de la página.')
      })

      it('creates a new entity under the language\'s prefix', async () => {
        site({
          'GET /es/jsonapi': index('/es', ['node--page', 'node--article', 'user--user']),
          'POST /es/jsonapi/node/page': (call) => json({ data: { ...sent(call).data, id: NEW_UUID } }, 201),
        })
        const { wrapper } = await mountForm({ type: 'node--page', langcode: 'es' })
        await titleInput(wrapper).setValue('Acerca de Druxt')
        await wrapper.find('form').trigger('submit')
        await settle(() => expect(status(wrapper).text()).toBe('Saved'))
        expect(writes().map((call) => `${call.method} ${new URL(call.url).pathname}`)).toEqual(['POST /es/jsonapi/node/page'])
      })

      it('loads the other translation when the language changes, and writes no edit of one language to another', async () => {
        spanishSite()
        const { wrapper, props } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
        await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
        await titleInput(wrapper).setValue('An English edit')

        props.value = { ...props.value, langcode: 'es' }
        await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Acerca de Druxt'))
        await wrapper.find('form').trigger('submit')
        await settle()
        // Nothing was edited in Spanish, so nothing is sent, least of all the English title.
        expect(writes().filter((call) => String(call.body).includes('An English edit'))).toEqual([])

        // Back in the first language, its unsaved edit is still there.
        props.value = { type: 'node--page', uuid: PAGE_UUID }
        await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('An English edit'))
      })

      it('sends nothing when the language changes while a field prepares the save', async () => {
        // The Spanish read and the field's step each wait until the test lets them go.
        let load: (() => void) | undefined
        let finish: ((errors: never[]) => void) | undefined
        site({
          'GET /es/jsonapi': index('/es', ['node--page', 'node--article', 'user--user']),
          [`GET /es/jsonapi/node/page/${PAGE_UUID}`]: (call) => new Promise<Response>((resolve) => {
            load = () => resolve((individual(spanish) as (call: Call) => Response)(call))
          }),
        })
        let form: DruxtEntityFormContext | undefined
        const Probe = defineComponent({
          setup(_props, { slots }) {
            form = useDruxtEntityForm()
            form.beforeSave!(() => new Promise((resolve) => {
              finish = resolve
            }))
            return () => h('form', slots.default?.())
          },
        })
        const { wrapper, props } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { components: { DruxtEntityFormNodePage: Probe } })
        await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
        await titleInput(wrapper).setValue('An English edit')

        // The save waits on the field's step, then the language changes, and the step ends while Spanish loads.
        const saving = form!.submit()
        await settle(() => expect(finish).toBeDefined())
        props.value = { ...props.value, langcode: 'es' }
        await settle(() => expect(load).toBeDefined())
        finish!([])
        const outcome = await saving
        expect(writes()).toEqual([])
        expect(outcome).toBe(false)

        load!()
        await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('Acerca de Druxt'))
        expect(writes()).toEqual([])
      })
    })

    it('records a model set through useDruxtEntityForm() as an edit of the draft', async () => {
      let form: DruxtEntityFormContext | undefined
      const Probe = defineComponent({
        setup(_props, { slots }) {
          form = useDruxtEntityForm()
          return () => h('form', slots.default?.())
        },
      })
      const { wrapper } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { components: { DruxtEntityFormNodePage: Probe } })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      const entity = form!.model.value!
      form!.model.value = { ...entity, attributes: { ...entity.attributes, title: 'Set by a component' } }
      await settle(() => expect(status(wrapper).text()).toBe('Unsaved changes'))
      const edits = useDruxtEditStore()
      const draft = Object.values(edits.drafts).find((each) => each.id === PAGE_UUID)
      expect(draft?.dirty).toEqual(['title'])
    })

    it('records a value a component sets in place on the model as an edit of the draft', async () => {
      let form: DruxtEntityFormContext | undefined
      const Probe = defineComponent({
        setup(_props, { slots }) {
          form = useDruxtEntityForm()
          return () => h('form', slots.default?.())
        },
      })
      const { wrapper } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { components: { DruxtEntityFormNodePage: Probe } })
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
      const edits = useDruxtEditStore()
      const draft = () => Object.values(edits.drafts).find((each) => each.id === PAGE_UUID)
      expect(draft()?.dirty).toEqual([])
      form!.model.value!.attributes!.title = 'Set in place'
      ;(form!.model.value!.attributes!.field_keywords as string[]).push('cream')
      expect(draft()?.dirty).toEqual(['title', 'field_keywords'])
      await settle(() => expect(status(wrapper).text()).toBe('Unsaved changes'))
      // Set back in place, nothing is left to save.
      form!.model.value!.attributes!.title = 'About Druxt'
      ;(form!.model.value!.attributes!.field_keywords as string[]).pop()
      expect(draft()?.dirty).toEqual([])
      // The entity as it was loaded is kept apart, for a reset.
      form!.model.value!.attributes!.title = 'Set again'
      form!.reset()
      await settle(() => expect(input(wrapper, '.druxt-form__widget--string input').value).toBe('About Druxt'))
    })

    it('never saves a model of another type, and names the mistake in development', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      let form: DruxtEntityFormContext | undefined
      const Probe = defineComponent({
        setup(_props, { slots }) {
          form = useDruxtEntityForm()
          return () => h('form', slots.default?.())
        },
      })
      await mountForm({ type: 'node--page', modelValue: { type: 'node--article', attributes: { title: 'Wrong' }, relationships: {} } }, { components: { DruxtEntityFormNodePage: Probe } })
      expect(await form!.submit()).toBe(false)
      expect(writes()).toEqual([])
      expect(error.mock.calls.map((args) => String(args[0]))).toContainEqual(expect.stringContaining('DRUXT_E04001'))
    })

    it('renders no buttons and saves nothing without a form display', async () => {
      const { wrapper, events } = await mountForm({ type: 'file--file' })
      expect(wrapper.find('button').exists()).toBe(false)
      await wrapper.find('form').trigger('submit')
      await settle()
      expect(writes()).toEqual([])
      expect(events.submit).toEqual([])
      expect(events.error).toEqual([])
    })
  })

  describe('references', () => {
    it('renders a reference\'s form in a details element, as a div with no buttons, never a second form', async () => {
      const { wrapper } = await mountForm({ type: 'node--page', uuid: PAGE_UUID, mode: 'authored' })
      await settle(() => expect(wrapper.find('details .druxt-form__widget--string input').exists()).toBe(true))
      const widget = wrapper.find('.druxt-form__widget--reference')
      expect(widget.element.tagName).toBe('FIELDSET')
      expect(widget.find('legend').text()).toBe('Authored by')
      expect(wrapper.findAll('form')).toHaveLength(1)
      const nested = widget.find('details > div.druxt-entity-form')
      expect(nested.exists()).toBe(true)
      expect(nested.find('button').exists()).toBe(false)
      expect(nested.find('.druxt-form__status').exists()).toBe(false)
      await settle(() => expect(widget.find('summary').text()).toBe('Druxt'))
      expect((nested.find('input').element as HTMLInputElement).value).toBe('druxt')
    })
  })

  describe('hydration', () => {
    // A form holds its entity as a copy, edits included, and its schema by reference into the schema store, which the
    // payload carries beside it.
    const held = (model: Record<string, unknown>, saved: Record<string, unknown>) => {
      const schemas = useDruxtSchemaStore().schemas
      schemas[''] = { ...schemas[''], [pageForm.id]: pageForm }
      return { entity: { copy: model }, display: { id: pageForm.id, prefix: '' }, notice: null, saved }
    }
    const keyFor = (uuid: string | null, ...rest: unknown[]) => `druxt:DruxtEntityForm:${JSON.stringify(['node--page', uuid, 'default', null, null, 0, ...rest])}:wrapper`

    it('hands a wrapper on defineModel() the restored entity on its first render, without a request', async () => {
      const firsts: unknown[] = []
      const ModelWrapper = defineComponent({
        props: { modelValue: { type: Object, default: undefined } },
        emits: ['update:modelValue'],
        setup(props, { slots }) {
          const model = useModel(props, 'modelValue')
          firsts.push(model.value)
          return () => h('form', [h('p', (model.value as { id?: string } | undefined)?.id ?? 'none'), slots.default?.()])
        },
      })
      const nuxtApp = useNuxtApp()
      nuxtApp.payload.data[keyFor(PAGE_UUID)] = {
        is: 'DruxtEntityFormNodePage',
        options: ['DruxtEntityFormNodePage'],
        settings: { query: {} },
        wrapperProps: ['modelValue'],
        listens: true,
        state: held({ type: 'node--page', id: PAGE_UUID, attributes: { title: 'Hydrated' }, relationships: {} }, { type: 'node--page', id: PAGE_UUID, attributes: { title: 'Hydrated' }, relationships: {} }),
      }
      nuxtApp.isHydrating = true
      const Form = defineComponent({ ...DruxtEntityFormComponent, components: { DruxtEntityFormNodePage: ModelWrapper } }) as Component
      try {
        const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(Form, { type: 'node--page', uuid: PAGE_UUID }) }))
        await settle(() => expect(wrapper.find('p').text()).toBe(PAGE_UUID))
        // Each field is a module of its own, and renders once its own run settles.
        await settle(() => expect((wrapper.find('.druxt-form__widget--string input').element as HTMLInputElement).value).toBe('Hydrated'))
      } finally {
        nuxtApp.isHydrating = false
      }
      expect(firsts[0]).toMatchObject({ id: PAGE_UUID })
      expect(calls).toHaveLength(0)
    })

    it('leaves a new entity\'s v-model empty after hydration, while its fields render the server\'s values', async () => {
      const firsts: unknown[] = []
      const ModelWrapper = defineComponent({
        props: { modelValue: { type: Object, default: undefined } },
        emits: ['update:modelValue'],
        setup(props, { slots }) {
          const model = useModel(props, 'modelValue')
          firsts.push(model.value)
          return () => h('form', [h('p', model.value ? 'given' : 'none'), slots.default?.()])
        },
      })
      const Form = defineComponent({ ...DruxtEntityFormComponent, components: { DruxtEntityFormNodePage: ModelWrapper } }) as Component
      const Host = defineComponent({ setup: () => () => h(Form, { type: 'node--page' }) })
      // A new entity's key carries the instance's id, which useId() gives the module as the host's first child.
      const key = keyFor(null, 'v-0-0-0')
      const nuxtApp = useNuxtApp()
      nuxtApp.payload.data[key] = {
        is: 'DruxtEntityFormNodePage',
        options: ['DruxtEntityFormNodePage'],
        settings: { query: {} },
        wrapperProps: ['modelValue'],
        listens: true,
        state: held({ type: 'node--page', attributes: { title: 'Server draft' }, relationships: {} }, { type: 'node--page', attributes: {}, relationships: {} }),
      }
      nuxtApp.isHydrating = true
      try {
        const wrapper = await mountSuspended(Host)
        await settle(() => expect((wrapper.find('.druxt-form__widget--string input').element as HTMLInputElement | undefined)?.value).toBe('Server draft'))
        expect(wrapper.find('p').text()).toBe('none')
      } finally {
        nuxtApp.isHydrating = false
      }
      expect(payloadKeys().filter((k) => k.startsWith('druxt:DruxtEntityForm:'))).toEqual([key])
      expect(firsts[0]).toBeUndefined()
      expect(writes()).toEqual([])
    })
  })
})

describe('DruxtEntityFormButtons', () => {
  const candidates = () => [...missingWrappers.values()].find((entry) => entry.component === 'DruxtEntityFormButtons')?.options

  it('names its wrappers from the schema\'s entity type, bundle, mode and schema type', async () => {
    await mountSuspended(defineComponent({ setup: () => () => h(DruxtEntityFormButtonsComponent as Component, { schema: pageForm }) }))
    await settle(() => expect(candidates()).toEqual([
      'DruxtEntityFormButtonsNodePageDefaultForm',
      'DruxtEntityFormButtonsNodePageDefault',
      'DruxtEntityFormButtonsNodePageForm',
      'DruxtEntityFormButtonsNodePage',
      'DruxtEntityFormButtonsNode',
      'DruxtEntityFormButtonsDefault',
    ]))
  })

  it('gives a wrapper the submit, reset and default slots, and its props', async () => {
    const seen: Array<{ slots: string[], props: Record<string, unknown> }> = []
    const Wrapper = defineComponent({
      props: { schema: { type: Object, default: undefined }, submitting: Boolean },
      setup(props, { slots }) {
        return () => {
          seen.push({ slots: Object.keys(slots), props: { ...props } })
          return h('div', slots.default?.())
        }
      },
    })
    const Buttons = defineComponent({ ...DruxtEntityFormButtonsComponent, components: { DruxtEntityFormButtonsNodePage: Wrapper } }) as Component
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(Buttons, { schema: pageForm, submitting: true }) }))
    await settle(() => expect(seen.length).toBeGreaterThan(0))
    expect(seen.at(-1)!.slots).toEqual(['submit', 'reset', 'default'])
    expect(seen.at(-1)!.props).toEqual({ schema: pageForm, submitting: true })
    expect(wrapper.findAll('button').map((button) => [button.text(), button.attributes('disabled')])).toEqual([['Submit', ''], ['Reset', '']])
  })

  // A site's own form layout listens for the buttons' events, and its stylesheet or tests address them by id.
  it('emits submit and reset with its own model when a button is pressed, and gives each button its action as its id', async () => {
    const events = { submit: [] as unknown[][], reset: [] as unknown[][] }
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(DruxtEntityFormButtonsComponent as Component, {
        schema: pageForm,
        modelValue: { id: 'test' },
        onSubmit: (...args: unknown[]) => events.submit.push(args),
        onReset: (...args: unknown[]) => events.reset.push(args),
      }),
    }), { attachTo: document.body })
    await settle(() => expect(wrapper.findAll('button')).toHaveLength(2))
    await wrapper.find('button[type="submit"]').trigger('click')
    await wrapper.find('button[type="reset"]').trigger('click')
    expect(events.submit).toEqual([[{ id: 'test' }]])
    expect(events.reset).toEqual([[{ id: 'test' }]])

    expect(wrapper.findAll('button').map((button) => [button.attributes('id'), button.text()])).toEqual([['submit', 'Submit'], ['reset', 'Reset']])
  })

  it('emits submit and reset with its value from buttons rendered on their own', async () => {
    const heard: unknown[] = []
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [h(DruxtEntityFormButtonsComponent as Component, {
        schema: { id: 'node--page--default--form', resourceType: 'node--page', fields: [], groups: [], config: { entityType: 'node', bundle: 'page', mode: 'default', schemaType: 'form' } },
        modelValue: 'mine',
        onSubmit: (value: unknown) => heard.push(['submit', value]),
        onReset: (value: unknown) => heard.push(['reset', value]),
      })]),
    }))
    await settle(() => expect(wrapper.findAll('button')).toHaveLength(2))
    await wrapper.find('#submit').trigger('click')
    await wrapper.find('#reset').trigger('click')
    expect(heard).toEqual([['submit', 'mine'], ['reset', 'mine']])
  })

  it('saves through a wrapper calling useDruxtEntityForm().submit(), outside any form element', async () => {
    site({ 'POST /jsonapi/node/article': (call) => json({ data: { ...sent(call).data, id: NEW_UUID } }, 201) })
    const Save = defineComponent({
      setup() {
        const { submit } = useDruxtEntityForm()
        return () => h('button', { type: 'button', class: 'save', onClick: () => submit() }, 'Save')
      },
    })
    useNuxtApp().vueApp.component('DruxtEntityFormButtonsNodeArticle', Save)
    const { wrapper, events } = await mountForm({ type: 'node--article' })
    await settle(() => expect(wrapper.find('button.save').exists()).toBe(true))
    await titleInput(wrapper).setValue('Saved by a wrapper')
    await wrapper.find('button.save').trigger('click')
    await settle(() => expect(events.submit).toHaveLength(1))
    expect(sent(writes()[0])).toEqual({ data: { type: 'node--article', attributes: { title: 'Saved by a wrapper' }, relationships: {} } })
    expect(status(wrapper).text()).toBe('Saved')
  })

  it('does nothing outside a form', async () => {
    // runWithContext() types a sync callback's result as possibly a promise too.
    const form = useNuxtApp().runWithContext(() => useDruxtEntityForm()) as ReturnType<typeof useDruxtEntityForm>
    expect(await form.submit()).toBe(false)
    expect(() => form.reset()).not.toThrow()
    expect(form.submitting.value).toBe(false)
  })
})
