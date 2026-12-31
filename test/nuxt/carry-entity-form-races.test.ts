import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import type { Component, Ref } from 'vue'
import { useNuxtApp, useState } from '#imports'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtEditStore } from '@druxt/core/edit-store'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import type { Schema } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtEntityFormComponent from '../../packages/entity/src/runtime/components/DruxtEntityForm'
import DruxtEntityFormButtonsComponent from '../../packages/entity/src/runtime/components/DruxtEntityFormButtons'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { druxtEntityProps } from '../../packages/entity/src/runtime/props'
import { useDruxtEntityForm } from '../../packages/entity/src/runtime/form'
import type { DruxtEntityFormContext } from '../../packages/entity/src/runtime/form'
import { drupal, index, individual, json, PAGE_UUID, pageNode } from '../unit/fake-drupal'
import type { Call, FakeResource } from '../unit/fake-drupal'
import { settle } from './helpers'
import { INHERITED_KEYS, UNKEPT_KEYS } from '../inherited'
import pageView from '../__fixtures__/schemas/node--page--default--view.json'

// The rules the 1.x line fixed late in 0.26.0, for issues 1149, 1157 and 1159, checked against the 2.x components.

enableAutoUnmount(afterEach)

const SECOND_UUID = 'b0b0b0b0-0000-4000-8000-000000000021'
const THIRD_UUID = 'b0b0b0b0-0000-4000-8000-000000000022'

// A page's form display with its title only.
const pageForm = {
  id: 'node--page--default--form',
  resourceType: 'node--page',
  fields: [{
    id: 'title',
    description: '',
    label: { text: 'Title', position: 'above' },
    cardinality: 1,
    required: true,
    type: 'string_textfield',
    weight: 0,
    settings: { config: {}, display: {}, storage: {} },
    thirdPartySettings: {},
  }],
  groups: [],
  config: { entityType: 'node', bundle: 'page', mode: 'default', schemaType: 'form', filter: [], href: '' },
} as unknown as Schema

const SCHEMAS = { 'node--page--default--form': pageForm, 'node--page--default--view': pageView } as unknown as Record<string, Schema>

/** A page with its own id and title. */
const pageOf = (id: string, title: string): FakeResource => ({
  ...pageNode,
  id,
  attributes: { ...pageNode.attributes, title, field_body: { value: `<p>${title} body.</p>`, format: 'basic_html', processed: `<p>${title} body.</p>` } },
})
const first = pageOf(PAGE_UUID, 'First page')
const second = pageOf(SECOND_UUID, 'Second page')
const third = pageOf(THIRD_UUID, 'Third page')

type Reply = Parameters<typeof drupal>[0][string]
const answer = (resource: FakeResource, call: Call) => (individual(resource) as (call: Call) => Response)(call)

/** A page's reply that a test can hold, and let go later. While it is not held, the page answers at once. */
const holdable = (resource: FakeResource) => {
  let holding = false
  const waiting: Array<() => void> = []
  const reply = (async (call: Call) => {
    if (holding) await new Promise<void>((resolve) => waiting.push(resolve))
    return answer(resource, call)
  }) as unknown as Reply
  return {
    reply,
    hold: () => {
      holding = true
    },
    /** Waits for a request to be held. */
    hit: () => settle(() => expect(waiting.length).toBeGreaterThan(0)),
    release: () => {
      holding = false
      waiting.splice(0).forEach((resolve) => resolve())
    },
  }
}

let calls: Call[]
let pages: Record<string, ReturnType<typeof holdable>>
const sent = (call?: Call) => JSON.parse(String(call?.body)) as { data: { id?: string, attributes?: Record<string, unknown> } }
const writes = () => calls.filter((call) => call.method === 'POST' || call.method === 'PATCH')
const site = (routes: Record<string, Reply> = {}) => {
  pages = { [PAGE_UUID]: holdable(first), [SECOND_UUID]: holdable(second), [THIRD_UUID]: holdable(third) }
  const patch = (resource: FakeResource): Reply => (call) => json({ data: { ...resource, attributes: { ...resource.attributes, ...sent(call).data.attributes } } })
  const fake = drupal({
    'GET /jsonapi': index('', ['node--page', 'user--user']),
    ...Object.fromEntries(Object.entries(pages).map(([id, page]) => [`GET /jsonapi/node/page/${id}`, page.reply])),
    [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: patch(first),
    [`PATCH /jsonapi/node/page/${SECOND_UUID}`]: patch(second),
    ...routes,
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
}

beforeAll(() => {
  const nuxtApp = useNuxtApp()
  nuxtApp.vueApp.component('DruxtEntity', DruxtEntityComponent)
  nuxtApp.vueApp.component('DruxtField', DruxtFieldComponent)
  nuxtApp.vueApp.component('DruxtEntityForm', DruxtEntityFormComponent)
  nuxtApp.vueApp.component('DruxtEntityFormButtons', DruxtEntityFormButtonsComponent)
})

beforeEach(() => {
  useNuxtApp().$druxt.auth?.clearTokens()
  useDruxtStore().clearCache({ drafts: true })
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    const schema = SCHEMAS[id]
    if (!schema) throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
    return schema
  })
  site()
})

afterEach(() => {
  Object.values(pages).forEach((page) => page.release())
  vi.restoreAllMocks()
})

interface Mounted {
  wrapper: VueWrapper
  model: Ref<Record<string, unknown> | undefined>
  errors: Ref<unknown>
  props: Ref<Record<string, unknown>>
  resets: unknown[][]
}

/** Mounts DruxtEntityForm in a parent that can change its props, and binds its v-model when `bind` is set. */
const mountForm = async (initial: Record<string, unknown>, options: { bind?: boolean, model?: Record<string, unknown> } = {}): Promise<Mounted> => {
  const Form = defineComponent({ ...DruxtEntityFormComponent, components: {} }) as Component
  const state = { model: ref(options.model), errors: ref<unknown>(), props: ref(initial), resets: [] as unknown[][] }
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
      'onReset': (...args: unknown[]) => state.resets.push(args),
    })]),
  }), { attachTo: document.body })
  await settle(() => expect(wrapper.find('form [role="status"]').exists()).toBe(true))
  return { wrapper, ...state }
}

const title = (wrapper: VueWrapper) => (wrapper.find('.druxt-form__widget--string input').element as HTMLInputElement).value
const typeTitle = (wrapper: VueWrapper, text: string) => wrapper.find('.druxt-form__widget--string input').setValue(text)

// A view wrapper that renders the entity it is handed, so a test reads the content the entity holds.
const Shown = defineComponent({
  props: druxtEntityProps,
  setup: (props) => () => {
    const entity = props.entity as { id?: string, attributes?: Record<string, unknown> } | undefined
    return h('article', { 'data-id': entity?.id }, JSON.stringify(entity?.attributes || {}))
  },
})

/** Mounts DruxtEntity with the wrapper above, in a parent that can change its uuid. */
const mountView = async (uuid: string) => {
  const Entity = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePage: Shown } }) as Component
  const props = ref<Record<string, unknown>>({ type: 'node--page', uuid })
  const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Entity, props.value)]) }), { attachTo: document.body })
  await settle(() => expect(wrapper.find('article').exists()).toBe(true))
  return { wrapper, props }
}

describe('entity and form races carried from 1.x', () => {
  describe('#1149', () => {
    it('sends nothing when the form is submitted while another entity loads', async () => {
      const { wrapper, props } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(title(wrapper)).toBe('First page'))
      await typeTitle(wrapper, 'Changed before the move')

      pages[SECOND_UUID]!.hold()
      props.value = { type: 'node--page', uuid: SECOND_UUID }
      await pages[SECOND_UUID]!.hit()
      await wrapper.find('form').trigger('submit')
      await settle()
      expect(writes().map((call) => `${call.method} ${call.url}`)).toEqual([])

      pages[SECOND_UUID]!.release()
      await settle(() => expect(title(wrapper)).toBe('Second page'))
      expect(writes()).toEqual([])
    })

    // The last clause of the 0.26.0 fix: a save that returns after the form moved on leaves the entity on screen alone.
    it('leaves the entity on screen alone when a save for the previous entity returns', async () => {
      let release: (response: Response) => void = () => {}
      site({ [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: () => new Promise<Response>((resolve) => { release = resolve }) })
      const { wrapper, props } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(title(wrapper)).toBe('First page'))
      await typeTitle(wrapper, 'Saved late')
      void wrapper.find('form').trigger('submit')
      await settle(() => expect(writes()).toHaveLength(1))

      // The form moves to another entity while the save is out.
      props.value = { type: 'node--page', uuid: SECOND_UUID }
      await settle(() => expect(title(wrapper)).toBe('Second page'))
      release(json({ data: { ...first, attributes: { ...first.attributes, title: 'Saved late' } } }))
      await settle()
      expect(title(wrapper)).toBe('Second page')
      expect(wrapper.find('form').attributes('data-druxt-entity')).toBe(SECOND_UUID)
      // A reset goes back to the second entity as it was loaded, not to the first entity's saved copy.
      await typeTitle(wrapper, 'Typed on the second')
      await wrapper.find('form').trigger('reset')
      await settle(() => expect(title(wrapper)).toBe('Second page'))
      // The save itself reached the store, for any other reader of the first entity.
      expect(useDruxtStore().peekResource({ type: 'node--page', id: PAGE_UUID })?.attributes?.title).toBe('Saved late')
    })

    it('leaves the previous entity\'s edits alone when the form is reset while another entity loads', async () => {
      const { wrapper, props, resets } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(title(wrapper)).toBe('First page'))
      await typeTitle(wrapper, 'Typed before the move')

      pages[SECOND_UUID]!.hold()
      props.value = { type: 'node--page', uuid: SECOND_UUID }
      await pages[SECOND_UUID]!.hit()
      await wrapper.find('form').trigger('reset')
      await settle()
      expect(resets).toEqual([])
      pages[SECOND_UUID]!.release()
      await settle(() => expect(title(wrapper)).toBe('Second page'))

      // Back on the first entity, the edit is still its draft's.
      props.value = { type: 'node--page', uuid: PAGE_UUID }
      await settle(() => expect(title(wrapper)).toBe('Typed before the move'))
    })

    it('keeps a rendered entity when the store gets copies with fewer fields after a cache clear', async () => {
      const { wrapper } = await mountView(PAGE_UUID)
      await settle(() => expect(wrapper.find('article').text()).toContain('First page body.'))
      const store = useDruxtStore()

      store.clearCache()
      await settle()
      // A collection asked for with the ids only stores the page without its fields.
      store.addResource({ resource: { data: { type: 'node--page', id: PAGE_UUID, links: {} } as never }, partial: true })
      await settle()
      expect(wrapper.find('article').text()).toContain('First page body.')
      // Another, asked for with the title only, stores a copy that still lacks the body the entity renders.
      store.addResource({ resource: { data: { type: 'node--page', id: PAGE_UUID, links: {}, attributes: { title: 'First page' } } as never }, partial: true })
      await settle()
      expect(wrapper.find('article').attributes('data-id')).toBe(PAGE_UUID)
      expect(wrapper.find('article').text()).toContain('First page body.')

      // A copy with every field the entity holds is still followed, as after an editor's save.
      const saved = { ...first, attributes: { ...first.attributes, title: 'First page, saved' } }
      store.addResource({ resource: { data: saved as never } })
      await settle(() => expect(wrapper.find('article').text()).toContain('First page, saved'))
      expect(wrapper.find('article').text()).toContain('First page body.')
    })
  })

  // A field is Drupal's own name. A copy has one only when Drupal sent it, even one every object inherits a member
  // for, such as `constructor`. The store keeps no field under `__proto__` or `hasOwnProperty`, so no entity has one.
  it.each(INHERITED_KEYS.filter((name) => !UNKEPT_KEYS.includes(name)))('keeps a rendered entity with a field named %s when the store gets a copy without that field', async (name) => {
    // `Object.fromEntries()` makes the field the entity's own, `__proto__` too, as `JSON.parse()` does.
    const held = { ...first, attributes: { ...first.attributes, ...Object.fromEntries([[name, 'Held']]) } }
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(held) })
    const { wrapper } = await mountView(PAGE_UUID)
    const shown = () => JSON.parse(wrapper.find('article').text()) as Record<string, unknown>
    await settle(() => expect(shown().title).toBe('First page'))
    expect(Object.hasOwn(shown(), name)).toBe(true)

    // The store's copy is replaced by one with every other field and another title, as a later read with a sparse
    // fieldset leaves it.
    const store = useDruxtStore()
    store.resources['node--page']![PAGE_UUID]!.undefined = { data: { ...first, attributes: { ...first.attributes, title: 'Changed' } } as never, _druxt_partial: 1 }
    await settle()
    expect(shown().title).toBe('First page')
    expect(Object.hasOwn(shown(), name)).toBe(true)
  })

  // Another editor of the entity can edit any field of its draft, one a form's entity can hold nothing under too.
  it.each(INHERITED_KEYS)('takes another editor\'s edit of a field named %s into its entity only as a field of its own', async (name) => {
    const { wrapper, model } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { bind: true })
    await settle(() => expect(title(wrapper)).toBe('First page'))
    const edits = useDruxtEditStore()
    const key = Object.keys(edits.drafts)[0]!
    edits.edit(key, name, { value: 'From another editor' }, { origin: 'another editor' })
    edits.edit(key, 'title', 'Edited elsewhere', { origin: 'another editor' })
    await settle(() => expect(title(wrapper)).toBe('Edited elsewhere'))
    const attributes = (model.value as { attributes: Record<string, unknown> }).attributes
    expect(Object.getPrototypeOf(attributes)).toBe(Object.prototype)
    expect(Object.hasOwn(attributes, name)).toBe(!UNKEPT_KEYS.includes(name))
    expect(attributes.value).toBeUndefined()
  })

  describe('#1157', () => {
    it('drops input typed while another entity loads when uuid changes back, and never saves it', async () => {
      const { wrapper, props } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(title(wrapper)).toBe('First page'))

      pages[SECOND_UUID]!.hold()
      props.value = { type: 'node--page', uuid: SECOND_UUID }
      await pages[SECOND_UUID]!.hit()
      await typeTitle(wrapper, 'Typed while loading')
      props.value = { type: 'node--page', uuid: PAGE_UUID }
      await settle(() => expect(title(wrapper)).toBe('First page'))
      expect(wrapper.find('.druxt-form__status').text()).toBe('')

      await wrapper.find('form').trigger('submit')
      await settle(() => expect(wrapper.find('.druxt-form__status').text()).toBe('Saved'))
      expect(JSON.stringify(writes().map((call) => sent(call)))).not.toContain('Typed while loading')

      pages[SECOND_UUID]!.release()
      await settle()
      expect(title(wrapper)).toBe('First page')
      expect(JSON.stringify(writes().map((call) => sent(call)))).not.toContain('Typed while loading')
    })

    it('does not show the answer for the previous uuid when an entity\'s uuid changes while it loads', async () => {
      const { wrapper, props } = await mountView(PAGE_UUID)
      await settle(() => expect(wrapper.find('article').text()).toContain('First page'))

      pages[SECOND_UUID]!.hold()
      props.value = { type: 'node--page', uuid: SECOND_UUID }
      await pages[SECOND_UUID]!.hit()
      props.value = { type: 'node--page', uuid: THIRD_UUID }
      await settle(() => expect(wrapper.find('article').text()).toContain('Third page'))

      // The second page answers after the entity moved on to the third.
      pages[SECOND_UUID]!.release()
      await settle()
      expect(wrapper.find('article').attributes('data-id')).toBe(THIRD_UUID)
      expect(wrapper.find('article').text()).toContain('Third page')
    })

    it('does not show the answer for the previous uuid when a form\'s uuid changes while it loads', async () => {
      const { wrapper, props } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(title(wrapper)).toBe('First page'))

      pages[SECOND_UUID]!.hold()
      props.value = { type: 'node--page', uuid: SECOND_UUID }
      await pages[SECOND_UUID]!.hit()
      props.value = { type: 'node--page', uuid: THIRD_UUID }
      await settle(() => expect(title(wrapper)).toBe('Third page'))

      pages[SECOND_UUID]!.release()
      await settle()
      expect(title(wrapper)).toBe('Third page')
    })

    it('does not show the other entity\'s answer once a form\'s uuid changes back', async () => {
      const { wrapper, props } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(title(wrapper)).toBe('First page'))

      pages[SECOND_UUID]!.hold()
      props.value = { type: 'node--page', uuid: SECOND_UUID }
      await pages[SECOND_UUID]!.hit()
      props.value = { type: 'node--page', uuid: PAGE_UUID }
      await settle()
      pages[SECOND_UUID]!.release()
      await settle()
      expect(title(wrapper)).toBe('First page')

      // A save then goes to the first entity, the one the form names.
      await typeTitle(wrapper, 'First page, edited')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(writes()).toHaveLength(1))
      expect(writes()[0]!.url).toContain(`/node/page/${PAGE_UUID}`)
      expect(sent(writes()[0]).data.id).toBe(PAGE_UUID)
    })
  })

  describe('#1159', () => {
    it('resets a form given a value and a uuid to the entity it was given, and clears its errors', async () => {
      const refused = { errors: [{ status: '422', title: 'Unprocessable Content', detail: 'title: Refused.', source: { pointer: '/data/attributes/title' } }] }
      site({ [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: () => json(refused, 422) })
      const given = JSON.parse(JSON.stringify(first)) as Record<string, unknown>
      const { wrapper, model, errors, resets } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { bind: true, model: given })
      await settle(() => expect(title(wrapper)).toBe('First page'))
      // The parent's value is the entity, so the form reads none from Drupal, and the store holds none.
      expect(calls.filter((call) => call.url.includes(`/node/page/${PAGE_UUID}`))).toEqual([])
      expect(useDruxtStore().peekResource({ type: 'node--page', id: PAGE_UUID })).toBeUndefined()

      await typeTitle(wrapper, 'Changed')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(wrapper.find('.druxt-form__error').exists()).toBe(true))
      expect((errors.value as unknown[]).length).toBe(1)

      await wrapper.find('form').trigger('reset')
      await settle(() => expect(title(wrapper)).toBe('First page'))
      expect(resets).toHaveLength(1)
      expect(errors.value).toEqual([])
      expect(wrapper.find('.druxt-form__error').exists()).toBe(false)
      expect(wrapper.find('.druxt-form__status').text()).toBe('Reset')
      expect((model.value as { id?: string, attributes: { title: string } }).attributes.title).toBe('First page')
      expect((model.value as { id?: string }).id).toBe(PAGE_UUID)
    })
  })
})

// 0.x's README: flip `schemaType` between `form` and `view` to preview unsaved edits on the form itself.
describe('a form whose schema type flips', () => {
  it('previews its unsaved edit in the view display, with no request, and saves it once it is a form again', async () => {
    const { wrapper, props } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
    await settle(() => expect(title(wrapper)).toBe('First page'))
    await typeTitle(wrapper, 'Draft')
    const reads = calls.filter((call) => call.method === 'GET').length

    props.value = { type: 'node--page', uuid: PAGE_UUID, schemaType: 'view' }
    await settle(() => expect(wrapper.find('.druxt-form__widget--string input').exists()).toBe(false))
    await settle()
    // The view display has the entity's label, which reads the edit.
    expect(wrapper.find('form h2').text()).toBe('Draft')
    expect(calls.filter((call) => call.method === 'GET')).toHaveLength(reads)

    props.value = { type: 'node--page', uuid: PAGE_UUID }
    await settle(() => expect(wrapper.find('.druxt-form__widget--string input').exists()).toBe(true))
    expect(title(wrapper)).toBe('Draft')
    await wrapper.find('form').trigger('submit')
    await settle(() => expect(writes()).toHaveLength(1))
    expect(sent(writes()[0]).data.attributes).toEqual({ title: 'Draft' })
  })
})

// 0.26.0's `dirty`, read through a template ref, for a page's unsaved changes notice.
describe('dirty on a form', () => {
  /** Mounts a form with a template ref a test reads `dirty` from, bound to a v-model when one is given. */
  const mountRef = async (given: Record<string, unknown>, bound?: Record<string, unknown>) => {
    const Form = defineComponent({ ...DruxtEntityFormComponent, components: {} }) as Component
    const form = ref<{ dirty?: boolean }>()
    const model = ref(bound)
    const binding = () => (bound ? { 'modelValue': model.value, 'onUpdate:modelValue': (value: Record<string, unknown>) => { model.value = value } } : {})
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Form, { ...given, ...binding(), ref: form })]) }), { attachTo: document.body })
    await settle(() => expect(wrapper.find('form [role="status"]').exists()).toBe(true))
    return { wrapper, form, model }
  }

  it('is false for a loaded form, true after an edit, and false again after a save and after a reset', async () => {
    const { wrapper, form } = await mountRef({ type: 'node--page', uuid: PAGE_UUID })
    await settle(() => expect(title(wrapper)).toBe('First page'))
    expect(form.value!.dirty).toBe(false)

    await typeTitle(wrapper, 'Edited')
    expect(form.value!.dirty).toBe(true)
    await wrapper.find('form').trigger('submit')
    await settle(() => expect(writes()).toHaveLength(1))
    await settle(() => expect(form.value!.dirty).toBe(false))

    await typeTitle(wrapper, 'Edited again')
    expect(form.value!.dirty).toBe(true)
    await wrapper.find('form').trigger('reset')
    await settle(() => expect(form.value!.dirty).toBe(false))
  })

  it('stays false for a new entity before its first save, and for a form bound with v-model', async () => {
    const created = await mountRef({ type: 'node--page' })
    await typeTitle(created.wrapper, 'A new page')
    expect(created.form.value!.dirty).toBe(false)

    const given = await mountRef({ type: 'node--page', uuid: PAGE_UUID }, JSON.parse(JSON.stringify(first)) as Record<string, unknown>)
    await settle(() => expect(title(given.wrapper)).toBe('First page'))
    await typeTitle(given.wrapper, 'Edited by the parent')
    expect((given.model.value as { attributes: { title: string } }).attributes.title).toBe('Edited by the parent')
    expect(given.form.value!.dirty).toBe(false)
  })
})

// The entity's own cases of 0.x's check for a read that is no longer current (#940, #1037).
describe('an entity whose read was overtaken', () => {
  const shownTitle = (wrapper: VueWrapper) => (JSON.parse(wrapper.find('article').text() || '{}') as { title?: string }).title

  it('leaves a value the parent set while the entity loaded in place', async () => {
    const Entity = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePage: Shown } }) as Component
    const model = ref<Record<string, unknown> | undefined>()
    const updates: unknown[] = []
    pages[PAGE_UUID]!.hold()
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [h(Entity, {
        'type': 'node--page',
        'uuid': PAGE_UUID,
        'modelValue': model.value,
        'onUpdate:modelValue': (value: Record<string, unknown>) => {
          updates.push(value)
          model.value = value
        },
      })]),
    }), { attachTo: document.body })
    await pages[PAGE_UUID]!.hit()
    // The parent sets its own entity before Drupal's answer arrives.
    model.value = { type: 'node--page', id: PAGE_UUID, attributes: { title: 'Draft' }, relationships: {} }
    await settle(() => expect(wrapper.find('article').exists()).toBe(true))
    expect(shownTitle(wrapper)).toBe('Draft')
    pages[PAGE_UUID]!.release()
    await settle()
    expect(shownTitle(wrapper)).toBe('Draft')
    expect((model.value as { attributes: { title: string } }).attributes.title).toBe('Draft')
    // Drupal's copy never reached the parent.
    expect(updates.some((value) => (value as { attributes?: { title?: string } })?.attributes?.title === 'First page')).toBe(false)
  })

  it('shows the new language\'s entity when the language changes during the read', async () => {
    const spanish = pageOf(PAGE_UUID, 'Acerca de Druxt')
    site({ 'GET /es/jsonapi': index('/es', ['node--page', 'user--user']), [`GET /es/jsonapi/node/page/${PAGE_UUID}`]: individual(spanish) as Reply })
    const Entity = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePage: Shown } }) as Component
    // The page's own language first, with no prefix, then Spanish under `/es`.
    const props = ref<Record<string, unknown>>({ type: 'node--page', uuid: PAGE_UUID })
    const updates: unknown[] = []
    pages[PAGE_UUID]!.hold()
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Entity, { ...props.value, 'onUpdate:modelValue': (value: unknown) => updates.push(value) })]) }), { attachTo: document.body })
    await pages[PAGE_UUID]!.hit()
    props.value = { ...props.value, langcode: 'es' }
    await settle(() => expect(wrapper.find('article').exists()).toBe(true))
    expect(shownTitle(wrapper)).toBe('Acerca de Druxt')
    // The first language's read answers after the Spanish one.
    pages[PAGE_UUID]!.release()
    await settle()
    expect(shownTitle(wrapper)).toBe('Acerca de Druxt')
    expect(updates.some((value) => (value as { attributes?: { title?: string } })?.attributes?.title === 'First page')).toBe(false)
  })
})

// A sign-in or a sign-out clears the store under an entity that is on the page. 0.x read it again then (#1115), and
// kept its content until the answer arrived.
describe('a rendered entity and a cache clear', () => {
  const reads = (uuid = PAGE_UUID) => calls.filter((call) => call.method === 'GET' && call.url.includes(`/node/page/${uuid}`)).length
  const shownTitle = (wrapper: VueWrapper) => (JSON.parse(wrapper.find('article').text() || '{}') as { title?: string }).title

  it('reads the entity again after a cache clear, and keeps its content until the answer arrives', async () => {
    const { wrapper } = await mountView(PAGE_UUID)
    expect(reads()).toBe(1)
    pages[PAGE_UUID]!.hold()
    useDruxtStore().clearCache()
    await pages[PAGE_UUID]!.hit()
    expect(reads()).toBe(2)
    expect(shownTitle(wrapper)).toBe('First page')
    pages[PAGE_UUID]!.release()
    await settle()
    expect(shownTitle(wrapper)).toBe('First page')
    expect(reads()).toBe(2)
  })

  it('shows what Drupal answers the next visitor', async () => {
    const { wrapper } = await mountView(PAGE_UUID)
    // The signed-out visitor is given another copy of the page.
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(pageOf(PAGE_UUID, 'First page, for a visitor')) as Reply })
    useDruxtStore().clearCache()
    await settle(() => expect(shownTitle(wrapper)).toBe('First page, for a visitor'))
  })

  it('stops showing an entity Drupal refuses the next visitor', async () => {
    const { wrapper } = await mountView(PAGE_UUID)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403) })
    useDruxtStore().clearCache()
    await settle(() => expect(wrapper.text()).not.toContain('First page'))
    expect(wrapper.find('article').exists()).toBe(false)
  })

  // An entity Drupal refused has nothing in the store to follow. A sign-in clears the whole store.
  it('asks again for an entity Drupal refused, once the store is cleared', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    site({ [`GET /jsonapi/node/page/${PAGE_UUID}`]: () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403) })
    const Entity = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePage: Shown } }) as Component
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Entity, { type: 'node--page', uuid: PAGE_UUID })]) }), { attachTo: document.body })
    await settle(() => expect(reads()).toBe(1))
    await settle()
    expect(wrapper.find('article').exists()).toBe(false)
    // The visitor signs in, and may read the page.
    site()
    useDruxtStore().clearCache()
    await settle(() => expect(wrapper.find('article').exists()).toBe(true))
    expect(shownTitle(wrapper)).toBe('First page')
  })

  it('leaves an entity the parent gave alone', async () => {
    const Entity = defineComponent({ ...DruxtEntityComponent, components: { DruxtEntityNodePage: Shown } }) as Component
    const given = JSON.parse(JSON.stringify(first)) as Record<string, unknown>
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Entity, { type: 'node--page', uuid: PAGE_UUID, modelValue: given })]) }), { attachTo: document.body })
    await settle(() => expect(wrapper.find('article').exists()).toBe(true))
    useDruxtStore().clearCache()
    await settle()
    expect(reads()).toBe(0)
    expect(shownTitle(wrapper)).toBe('First page')
  })
})


// A form stays on the page while the store is cleared under it, and while its own save or another form's runs.
describe('a form\'s draft and a cache clear', () => {
  const statusOf = (wrapper: VueWrapper) => wrapper.find('.druxt-form__status').text()
  const draftOf = (uuid: string) => Object.values(useDruxtEditStore().drafts).find((draft) => draft.id === uuid)
  const loadForm = async () => {
    const mounted = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
    await settle(() => expect(title(mounted.wrapper)).toBe('First page'))
    return mounted
  }

  it('keeps what the user types while the entity is read again', async () => {
    const { wrapper } = await loadForm()
    await typeTitle(wrapper, 'Before the clear')
    pages[PAGE_UUID]!.hold()
    useDruxtStore().clearCache()
    await pages[PAGE_UUID]!.hit()
    await typeTitle(wrapper, 'Typed during the read')
    pages[PAGE_UUID]!.release()
    await settle()
    expect(title(wrapper)).toBe('Typed during the read')
    expect(statusOf(wrapper)).toBe('Unsaved changes')
    await wrapper.find('form').trigger('submit')
    await settle(() => expect(writes()).toHaveLength(1))
    expect(sent(writes()[0]).data.attributes).toEqual({ title: 'Typed during the read' })
  })

  it('ends the edits from before a sign-out, and keeps what is typed after it', async () => {
    const { wrapper } = await loadForm()
    await typeTitle(wrapper, 'Before the sign-out')
    pages[PAGE_UUID]!.hold()
    useDruxtStore().clearCache({ drafts: true })
    await pages[PAGE_UUID]!.hit()
    // The earlier edit is gone at once, and no draft opens by itself.
    expect(title(wrapper)).toBe('First page')
    expect(draftOf(PAGE_UUID)).toBeUndefined()
    await typeTitle(wrapper, 'Typed after the sign-out')
    expect(draftOf(PAGE_UUID)?.edits.attributes).toEqual({ title: 'Typed after the sign-out' })
    pages[PAGE_UUID]!.release()
    await settle()
    expect(title(wrapper)).toBe('Typed after the sign-out')
    expect(statusOf(wrapper)).toBe('Unsaved changes')
  })

  it('saves a new entity whose draft a sign-in closed, with the values on screen', async () => {
    site({ 'POST /jsonapi/node/page': (call) => json({ data: { ...sent(call).data, id: THIRD_UUID } }, 201) })
    const { wrapper } = await mountForm({ type: 'node--page' })
    await typeTitle(wrapper, 'Typed before the sign-in')
    useDruxtStore().clearCache({ drafts: true })
    await settle()
    // It opens no draft by itself.
    expect(Object.keys(useDruxtEditStore().drafts)).toEqual([])
    expect(title(wrapper)).toBe('Typed before the sign-in')
    await wrapper.find('form').trigger('submit')
    await settle(() => expect(statusOf(wrapper)).toBe('Saved'))
    expect(sent(writes()[0]).data.attributes?.title).toBe('Typed before the sign-in')
  })

  it('opens a new entity\'s draft again on the next edit, and a batch save sends it', async () => {
    site({ 'POST /jsonapi/node/page': (call) => json({ data: { ...sent(call).data, id: THIRD_UUID } }, 201) })
    const { wrapper } = await mountForm({ type: 'node--page' })
    await typeTitle(wrapper, 'Before')
    useDruxtStore().clearCache({ drafts: true })
    await settle()
    await typeTitle(wrapper, 'After')
    const edits = useDruxtEditStore()
    expect(Object.values(edits.drafts).map((draft) => draft.edits.attributes.title)).toEqual(['After'])
    await settle()
    expect(title(wrapper)).toBe('After')
    // The form holds the draft again, so a batch save doesn't skip it as one that no editor shows.
    expect((await edits.saveAll()).map(({ ok }) => ok)).toEqual([true])
  })

  it('saves an entity the parent gave after its draft was closed', async () => {
    const { wrapper } = await mountForm({ type: 'node--page', uuid: PAGE_UUID }, { bind: true, model: JSON.parse(JSON.stringify(first)) as Record<string, unknown> })
    await typeTitle(wrapper, 'Edited by the parent')
    useDruxtStore().clearCache({ drafts: true })
    await settle()
    expect(title(wrapper)).toBe('Edited by the parent')
    await wrapper.find('form').trigger('submit')
    await settle(() => expect(statusOf(wrapper)).toBe('Saved'))
    expect(sent(writes()[0]).data.attributes).toEqual({ title: 'Edited by the parent' })
  })

  it('holds the draft it opens after a clear, so another form that unmounts leaves it open', async () => {
    const settings = useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    settings.value = { editing: { persistDrafts: false } }
    try {
      const Form = defineComponent({ ...DruxtEntityFormComponent, components: {} }) as Component
      const both = ref(true)
      const given = { type: 'node--page', uuid: PAGE_UUID }
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Form, { ...given, key: 'kept' }), both.value ? h(Form, { ...given, key: 'other' }) : null]) }), { attachTo: document.body })
      await settle(() => expect(wrapper.findAll('.druxt-form__widget--string input')).toHaveLength(2))
      useDruxtStore().clearCache({ drafts: true })
      await settle()
      await typeTitle(wrapper, 'Mine')
      both.value = false
      await settle()
      expect(draftOf(PAGE_UUID)?.edits.attributes).toEqual({ title: 'Mine' })
    } finally {
      settings.value = {}
    }
  })
})

describe('a save that waits on a field\'s step', () => {
  /** Mounts a form and submits it. The save waits on a step until the test ends it. */
  const submitWaiting = async (given: Record<string, unknown>) => {
    let form: DruxtEntityFormContext | undefined
    let finish: ((errors: never[]) => void) | undefined
    const Probe = defineComponent({
      setup(_props, { slots }) {
        form = useDruxtEntityForm()
        form.beforeSave!(() => new Promise((resolve) => {
          finish = resolve
        }))
        return () => h('form', slots.default?.())
      },
    })
    const Form = defineComponent({ ...DruxtEntityFormComponent, components: { DruxtEntityFormNodePage: Probe } }) as Component
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Form, given)]) }), { attachTo: document.body })
    await settle(() => expect(wrapper.find('.druxt-form__widget--string input').exists()).toBe(true))
    await typeTitle(wrapper, 'From the first form')
    const saving = form!.submit()
    await settle(() => expect(finish).toBeDefined())
    return { wrapper, saving, finish: () => finish!([]) }
  }
  /** Submits a form, and takes it off the page while its save waits. */
  const leaveWhileSaving = async () => {
    const { wrapper, ...rest } = await submitWaiting({ type: 'node--page', uuid: PAGE_UUID })
    wrapper.unmount()
    return rest
  }

  it.each([true, false])('leaves a newer form\'s edits alone once its form unmounts, with persistDrafts %s', async (persistDrafts) => {
    const settings = useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    settings.value = { editing: { persistDrafts } }
    try {
      const { saving, finish } = await leaveWhileSaving()
      const { wrapper } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
      await settle(() => expect(title(wrapper)).toBe(persistDrafts ? 'From the first form' : 'First page'))
      await typeTitle(wrapper, 'From the second form')
      finish()
      expect(await saving).toBe(false)
      await settle()
      expect(writes()).toEqual([])
      expect(title(wrapper)).toBe('From the second form')
      expect(wrapper.find('.druxt-form__status').text()).toBe('Unsaved changes')
    } finally {
      settings.value = {}
    }
  })

  it('leaves the edits of a newer form that has also unmounted alone', async () => {
    const { saving, finish } = await leaveWhileSaving()
    const { wrapper } = await mountForm({ type: 'node--page', uuid: PAGE_UUID })
    await settle(() => expect(title(wrapper)).toBe('From the first form'))
    await typeTitle(wrapper, 'From the second form')
    wrapper.unmount()
    finish()
    expect(await saving).toBe(false)
    expect(writes()).toEqual([])
    expect(Object.values(useDruxtEditStore().drafts).map((draft) => draft.edits.attributes.title)).toEqual(['From the second form'])
  })

  it('still saves once its form unmounts, when no one changed the draft since', async () => {
    const { saving, finish } = await leaveWhileSaving()
    finish()
    expect(await saving).toMatchObject({ id: PAGE_UUID })
    expect(sent(writes()[0]).data.attributes).toEqual({ title: 'From the first form' })
  })

  it.each([
    ['a loaded entity', { type: 'node--page', uuid: PAGE_UUID }],
    ['a new entity', { type: 'node--page' }],
  ])('sends nothing for %s when a sign-out closes the draft meanwhile', async (_name, given) => {
    const { wrapper, saving, finish } = await submitWaiting(given)
    useDruxtStore().clearCache({ drafts: true })
    await settle()
    await typeTitle(wrapper, 'Typed after the sign-out')
    finish()
    expect(await saving).toBe(false)
    expect(writes()).toEqual([])
    expect(Object.values(useDruxtEditStore().drafts).map((draft) => draft.edits.attributes.title)).toEqual(['Typed after the sign-out'])
  })

  it('puts what is typed after a sign-out in a draft at once, while the step still runs, and a batch save sends it', async () => {
    const { wrapper, saving, finish } = await submitWaiting({ type: 'node--page' })
    const edits = useDruxtEditStore()
    useDruxtStore().clearCache({ drafts: true })
    await settle()
    expect(Object.keys(edits.drafts)).toEqual([])
    await typeTitle(wrapper, 'Typed after the sign-out')
    expect(Object.values(edits.drafts).map((draft) => draft.edits.attributes.title)).toEqual(['Typed after the sign-out'])
    finish()
    expect(await saving).toBe(false)
    await settle(() => expect(wrapper.find('.druxt-form__status').text()).toBe('Unsaved changes'))
    expect(writes()).toEqual([])
    await edits.saveAll()
    expect(writes()).toHaveLength(1)
    expect(sent(writes()[0]).data.attributes).toMatchObject({ title: 'Typed after the sign-out' })
  })
})
