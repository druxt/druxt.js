import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import type { Component } from 'vue'
import { useNuxtApp, useState } from '#imports'
import { defineDruxtEditDestination, draftKey } from '@druxt/core/edit'
import type { DruxtDraft } from '@druxt/core/edit'
import { useDruxtEditStore } from '@druxt/core/edit-store'
import type { DruxtEditEvent, DruxtEditSaveEvent } from '@druxt/core/edit-store'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { useDruxtStore } from '@druxt/core/store'
import type { Schema } from '@druxt/schema/types'
import DruxtEditControlsComponent from '../../packages/core/src/runtime/components/DruxtEditControls'
import { useDruxtEditing } from '../../packages/core/src/runtime/editing'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtEntityFormComponent from '../../packages/entity/src/runtime/components/DruxtEntityForm'
import DruxtEntityFormButtonsComponent from '../../packages/entity/src/runtime/components/DruxtEntityFormButtons'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { drupal, index, individual, json, PAGE_UUID, pageNode, USER_UUID, userResource } from '../unit/fake-drupal'
import type { Call, FakeResource } from '../unit/fake-drupal'
import { settle } from './helpers'

enableAutoUnmount(afterEach)

const field = (id: string, type: string, extra: Record<string, unknown> = {}) => ({
  id,
  description: '',
  label: { text: id.replace(/^./, (c) => c.toUpperCase()), position: 'hidden' },
  cardinality: 1,
  required: false,
  type,
  weight: 0,
  settings: { config: {}, display: {}, storage: {} },
  thirdPartySettings: {},
  ...extra,
})
const config = (schemaType: string) => ({ entityType: 'node', bundle: 'page', mode: 'default', schemaType, filter: [], href: '' })

const SCHEMAS: Record<string, Schema> = {
  'node--page--default--form': { id: 'node--page--default--form', resourceType: 'node--page', fields: [field('title', 'string_textfield', { required: true })], groups: [], config: config('form') } as unknown as Schema,
  'node--page--default--view': { id: 'node--page--default--view', resourceType: 'node--page', fields: [field('title', 'string')], groups: [], config: config('view') } as unknown as Schema,
}

const page: FakeResource = { ...pageNode }

let calls: Call[]
const sent = (call?: Call) => JSON.parse(String(call?.body)) as { data: { attributes: Record<string, unknown> } }
const writes = () => calls.filter((call) => call.method === 'PATCH' || call.method === 'POST')
const fieldError = { errors: [{ status: '422', title: 'Unprocessable Content', detail: 'title: This value should not be null.', source: { pointer: '/data/attributes/title' } }] }

const site = (patch?: (call: Call) => Response) => {
  const fake = drupal({
    'GET /jsonapi': index('', ['node--page', 'user--user']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(page),
    [`GET /jsonapi/user/user/${USER_UUID}`]: individual(userResource),
    [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: patch || ((call) => json({ data: { ...page, attributes: { ...page.attributes, ...sent(call).data.attributes } } })),
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
}

// What the edit hooks received, in order.
let hooked: Array<[string, DruxtEditEvent | DruxtEditSaveEvent]>
let unhook: Array<() => void>

beforeAll(() => {
  const nuxtApp = useNuxtApp()
  nuxtApp.vueApp.component('DruxtEntity', DruxtEntityComponent)
  nuxtApp.vueApp.component('DruxtField', DruxtFieldComponent)
  nuxtApp.vueApp.component('DruxtEntityForm', DruxtEntityFormComponent)
  nuxtApp.vueApp.component('DruxtEntityFormButtons', DruxtEntityFormButtonsComponent)
  nuxtApp.vueApp.component('DruxtEditControls', DruxtEditControlsComponent)
})

beforeEach(() => {
  const nuxtApp = useNuxtApp()
  nuxtApp.$druxt.auth?.clearTokens()
  // Each test starts with no drafts, as after a sign-out.
  useDruxtStore().clearCache({ drafts: true })
  vi.spyOn(nuxtApp.$druxtSchema, 'import').mockImplementation(async (id: string) => {
    const schema = SCHEMAS[id]
    if (!schema) throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
    return schema
  })
  site()
  hooked = []
  unhook = (['druxt:edit:start', 'druxt:edit:save', 'druxt:edit:cancel'] as const).map((name) => nuxtApp.hook(name, (event: DruxtEditEvent) => {
    hooked.push([name, JSON.parse(JSON.stringify(event))])
  }))
})

afterEach(() => {
  unhook.forEach((off) => off())
  useState(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = {}
  vi.restoreAllMocks()
})

const KEY = draftKey({ type: 'node--page', id: PAGE_UUID, langcode: 'en' })
const titleInput = (wrapper: VueWrapper) => wrapper.find('.druxt-form__widget--string input')

/** A page with the form and, beside it, a DruxtEntity of the same node, each event the form emits recorded. */
const mountPage = async (options: { view?: boolean } = {}) => {
  const events: string[] = []
  const wrapper = await mountSuspended(defineComponent({
    setup: () => () => h('main', [
      h(DruxtEntityFormComponent as Component, {
        type: 'node--page',
        uuid: PAGE_UUID,
        onSubmit: () => events.push('submit'),
        onError: () => events.push('error'),
        onReset: () => events.push('reset'),
      }),
      ...(options.view === false ? [] : [h(DruxtEntityComponent as Component, { type: 'node--page', uuid: PAGE_UUID, mode: 'default', settings: { label: false } })]),
    ]),
  }), { attachTo: document.body })
  await settle(() => expect((titleInput(wrapper).element as HTMLInputElement | undefined)?.value).toBe('About Druxt'))
  return { wrapper, events }
}

describe('the edit store', () => {
  describe('with DruxtEntityForm', () => {
    it('emits submit, error and reset to the page, and a save updates a DruxtEntity of the same entity beside it', async () => {
      const { wrapper, events } = await mountPage()
      await settle(() => expect(wrapper.find('.druxt-entity').text()).toContain('About Druxt'))

      // A failed save.
      site(() => json(fieldError, 422))
      await titleInput(wrapper).setValue('')
      await titleInput(wrapper).setValue('Rejected')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(events).toEqual(['error']))
      // A save Drupal accepts: the view beside the form renders the saved title, from the core store.
      site()
      await titleInput(wrapper).setValue('Saved title')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(events).toEqual(['error', 'submit']))
      expect(sent(writes()[0]).data.attributes).toEqual({ title: 'Saved title' })
      expect(useDruxtStore().peekResource({ type: 'node--page', id: PAGE_UUID, prefix: undefined })?.attributes?.title).toBe('Saved title')
      await settle(() => expect(wrapper.find('.druxt-entity').text()).toContain('Saved title'))
      // A reset.
      await titleInput(wrapper).setValue('Unsaved')
      await wrapper.find('form').trigger('reset')
      await settle(() => expect(events).toEqual(['error', 'submit', 'reset']))
      expect((titleInput(wrapper).element as HTMLInputElement).value).toBe('Saved title')
    })

    it('keeps the form\'s edits in the entity\'s draft, and shows another editor\'s edits in the form', async () => {
      const { wrapper } = await mountPage({ view: false })
      const edits = useDruxtEditStore()
      expect(edits.get(KEY)).toMatchObject({ type: 'node--page', id: PAGE_UUID, langcode: 'en', dirty: [], status: 'idle' })

      await titleInput(wrapper).setValue('From the form')
      expect(edits.get(KEY)).toMatchObject({ dirty: ['title'], edits: { attributes: { title: 'From the form' } } })
      // An inline editor writing the same draft.
      edits.edit(KEY, 'title', 'From inline', { origin: 'inline' })
      await settle(() => expect((titleInput(wrapper).element as HTMLInputElement).value).toBe('From inline'))
      // The form's save sends what the draft holds, and the draft is clean after it.
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(writes()).toHaveLength(1))
      expect(sent(writes()[0]).data.attributes).toEqual({ title: 'From inline' })
      await settle(() => expect(edits.get(KEY)).toMatchObject({ status: 'saved', dirty: [] }))
      expect(edits.get(KEY)!.pristine.attributes!.title).toBe('From inline')
    })

    it('fires the edit hooks from the store, whichever editor acts', async () => {
      const { wrapper } = await mountPage({ view: false })
      await titleInput(wrapper).setValue('Hooked')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(hooked.map(([name]) => name)).toEqual(['druxt:edit:start', 'druxt:edit:save']))
      expect(hooked[0]![1]).toEqual({ key: KEY, entity: { type: 'node--page', id: PAGE_UUID, langcode: 'en' }, fields: ['title'] })
      expect(hooked[1]![1]).toMatchObject({ key: KEY, destination: 'jsonapi', ok: true, fields: ['title'], errors: [], payload: { type: 'node--page', id: PAGE_UUID, attributes: { title: 'Hooked' } } })
      expect((hooked[1]![1] as DruxtEditSaveEvent).data?.attributes?.title).toBe('Hooked')

      await titleInput(wrapper).setValue('Discarded')
      await wrapper.find('form').trigger('reset')
      await settle(() => expect(hooked.map(([name]) => name)).toEqual(['druxt:edit:start', 'druxt:edit:save', 'druxt:edit:start', 'druxt:edit:cancel']))
      expect(hooked[3]![1]).toMatchObject({ key: KEY, fields: ['title'] })
    })

    it('keeps a draft through a navigation and a cache clear, until a sign-out closes it', async () => {
      const first = await mountPage({ view: false })
      await titleInput(first.wrapper).setValue('Kept')
      first.wrapper.unmount()
      // The form comes back, as after a navigation, and shows the unsaved edit.
      const again = await mountSuspended(defineComponent({ setup: () => () => h(DruxtEntityFormComponent as Component, { type: 'node--page', uuid: PAGE_UUID }) }))
      await settle(() => expect((titleInput(again).element as HTMLInputElement).value).toBe('Kept'))
      again.unmount()
      // A cache clear keeps unsaved edits. A sign-out clears with the drafts.
      useDruxtStore().clearCache()
      expect(useDruxtEditStore().get(KEY)).toMatchObject({ dirty: ['title'] })
      useDruxtStore().clearCache({ drafts: true })
      expect(useDruxtEditStore().get(KEY)).toBeUndefined()
    })

    it('saves through the site\'s default destination, and keeps the edits when it answers no entity', async () => {
      const save = vi.fn(async () => {})
      useDruxtEditStore().addDestination(defineDruxtEditDestination({ name: 'staged', save }))
      useState(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = { editing: { destination: 'staged' } }
      const { wrapper, events } = await mountPage({ view: false })
      await titleInput(wrapper).setValue('Staged')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(events).toEqual(['submit']))
      expect(save).toHaveBeenCalledOnce()
      expect(writes()).toEqual([])
      // Drupal holds nothing new, so the form says Staged, never Saved.
      expect(wrapper.find('.druxt-form__status').text()).toBe('Staged')
      expect(wrapper.find('.druxt-form__status--saved').exists()).toBe(false)
      expect(useDruxtEditStore().get(KEY)).toMatchObject({ status: 'staged', dirty: ['title'] })
      expect((titleInput(wrapper).element as HTMLInputElement).value).toBe('Staged')
    })

    it('holds a new entity\'s draft the moment it opens, so a save-all in the same tick sees the form', async () => {
      const edits = useDruxtEditStore()
      const hold = vi.spyOn(edits, 'hold')
      const open = edits.open
      // Code that runs right after the draft opens, before Vue's scheduler, as another module's save-all could.
      let heldAtOpen: boolean | undefined
      vi.spyOn(edits, 'open').mockImplementation((...args: Parameters<typeof open>) => {
        const key = open(...args)
        void Promise.resolve().then(() => {
          heldAtOpen = hold.mock.calls.some(([held]) => held === key)
        })
        return key
      })
      await mountSuspended(defineComponent({ setup: () => () => h(DruxtEntityFormComponent as Component, { type: 'node--page' }) }))
      await settle(() => expect(heldAtOpen).toBeDefined())
      expect(heldAtOpen).toBe(true)
    })

    it('says a form has unsaved changes, kept through a navigation unless the site sets persistDrafts: false', async () => {
      const remount = () => mountSuspended(defineComponent({ setup: () => () => h(DruxtEntityFormComponent as Component, { type: 'node--page', uuid: PAGE_UUID }) }))
      const status = (wrapper: VueWrapper) => wrapper.find('.druxt-form__status').text()
      const first = await mountPage({ view: false })
      expect(status(first.wrapper)).toBe('')
      await titleInput(first.wrapper).setValue('Kept')
      expect(status(first.wrapper)).toBe('Unsaved changes')
      first.wrapper.unmount()
      const again = await remount()
      await settle(() => expect((titleInput(again).element as HTMLInputElement).value).toBe('Kept'))
      expect(status(again)).toBe('Unsaved changes')
      again.unmount()

      useState(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = { editing: { persistDrafts: false } }
      const edited = await remount()
      await settle(() => expect((titleInput(edited).element as HTMLInputElement).value).toBe('Kept'))
      edited.unmount()
      expect(useDruxtEditStore().get(KEY)).toBeUndefined()
      const clean = await remount()
      await settle(() => expect((titleInput(clean).element as HTMLInputElement).value).toBe('About Druxt'))
      expect(status(clean)).toBe('')
    })

    // Two forms show one entity's draft. The site keeps no draft after its form leaves.
    it('keeps a shared draft while another form holds it, with persistDrafts: false', async () => {
      useState(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = { editing: { persistDrafts: false } }
      const form = () => mountSuspended(defineComponent({ setup: () => () => h(DruxtEntityFormComponent as Component, { type: 'node--page', uuid: PAGE_UUID }) }))
      const first = await form()
      const second = await form()
      await settle(() => expect(titleInput(second).exists()).toBe(true))
      await titleInput(second).setValue('Shared')
      first.unmount()
      expect(useDruxtEditStore().get(KEY)).toMatchObject({ dirty: ['title'] })
      second.unmount()
      expect(useDruxtEditStore().get(KEY)).toBeUndefined()
    })

    it('closes an abandoned create form\'s draft, so a batch save never creates it', async () => {
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(DruxtEntityFormComponent as Component, { type: 'node--page' }) }))
      await settle(() => expect(titleInput(wrapper).exists()).toBe(true))
      await titleInput(wrapper).setValue('Never created')
      const edits = useDruxtEditStore()
      expect(edits.dirty).toHaveLength(1)
      wrapper.unmount()
      expect(edits.dirty).toEqual([])
      expect(await edits.saveAll()).toEqual([])
      expect(writes()).toEqual([])
    })

    it('puts the save\'s errors on the draft, keyed by their pointer', async () => {
      site(() => json(fieldError, 422))
      const { wrapper } = await mountPage({ view: false })
      await titleInput(wrapper).setValue('Bad')
      await wrapper.find('form').trigger('submit')
      const edits = useDruxtEditStore()
      await settle(() => expect(edits.get(KEY)?.status).toBe('failed'))
      expect(Object.keys(edits.get(KEY)!.errors)).toEqual(['/data/attributes/title'])
      expect(edits.fromAnchor({ entity: PAGE_UUID, field: 'title' })?.field).toMatchObject({ dirty: true, value: 'Bad', errors: [fieldError.errors[0]] })
      expect(hooked.at(-1)).toEqual(['druxt:edit:save', expect.objectContaining({ ok: false, errors: fieldError.errors })])
    })

    it('finds the draft of the element an inline editor opens on, by its anchors', async () => {
      const { wrapper } = await mountPage({ view: false })
      await titleInput(wrapper).setValue('Anchored')
      const match = useDruxtEditStore().fromElement(titleInput(wrapper).element)
      expect(match?.draft.key).toBe(KEY)
      expect(match?.field).toMatchObject({ id: 'title', pristine: 'About Druxt', value: 'Anchored', dirty: true })
    })

    it('never puts a draft, or the form\'s token, into the payload', async () => {
      useNuxtApp().$druxt.auth!.setTokens({ access_token: 'edit-secret-token' })
      const { wrapper } = await mountPage({ view: false })
      await titleInput(wrapper).setValue('Private edit')
      await wrapper.find('form').trigger('submit')
      await settle(() => expect(writes()).toHaveLength(1))
      expect(writes()[0]!.headers.Authorization).toBe('Bearer edit-secret-token')
      const nuxtApp = useNuxtApp()
      const serialized = JSON.stringify([nuxtApp.payload, nuxtApp.$pinia.state.value])
      expect(nuxtApp.$pinia.state.value.druxtEdit ?? {}).toEqual({})
      expect(serialized).not.toContain('edit-secret-token')
      expect(JSON.stringify(useDruxtEditStore().get(KEY))).not.toContain('edit-secret-token')
    })
  })

  describe('alone', () => {
    const open = () => {
      const edits = useDruxtEditStore()
      return { edits, key: edits.open({ type: 'node--page', id: PAGE_UUID, langcode: 'en' }, page as never, { prefix: '' }) }
    }

    it('saves through a destination a module adds, which the draft names', async () => {
      const save = vi.fn(async () => {})
      const { edits, key } = open()
      // canSave may answer later, as a check of the destination's own would.
      edits.addDestination(defineDruxtEditDestination({ name: 'review', canSave: async (draft: DruxtDraft) => draft.dirty.length > 0, save }))
      edits.close(key)
      const named = edits.open({ type: 'node--page', id: PAGE_UUID, langcode: 'en' }, page as never, { destination: 'review' })
      const refused = await edits.save(named)
      expect(refused).toMatchObject({ ok: false, reason: 'refused' })
      expect(refused).not.toHaveProperty('skipped')
      expect(hooked.at(-1)).toEqual(['druxt:edit:save', expect.objectContaining({ destination: 'review', ok: false, reason: 'refused', errors: [] })])
      edits.edit(named, 'title', 'For review')
      const outcome = await edits.save(named)
      expect(outcome).toMatchObject({ ok: true, status: 'staged', key: named, errors: [] })
      expect(hooked.at(-1)).toEqual(['druxt:edit:save', expect.objectContaining({ destination: 'review', ok: true, status: 'staged' })])
      expect(hooked.at(-1)![1]).not.toHaveProperty('reason')
      expect(save).toHaveBeenCalledWith(expect.objectContaining({ key: named, status: 'saving' }), expect.objectContaining({ payload: { type: 'node--page', id: PAGE_UUID, attributes: { title: 'For review' }, relationships: {} } }))
      // Staged elsewhere: Drupal holds nothing new, so the edits stay.
      expect(edits.get(named)).toMatchObject({ status: 'staged', dirty: ['title'] })
      // A batch skips a staged draft until it changes again.
      expect(await edits.saveAll()).toEqual([])
      edits.edit(named, 'title', 'For review again')
      expect((await edits.saveAll()).map((outcome) => outcome.ok)).toEqual([true])
      expect(save).toHaveBeenCalledTimes(2)
      expect(writes()).toEqual([])
      expect(hooked.at(-1)).toEqual(['druxt:edit:save', expect.objectContaining({ destination: 'review', ok: true, status: 'staged' })])
    })

    it('sends no new entity\'s draft in a batch unless an editor holds it', async () => {
      const edits = useDruxtEditStore()
      const key = edits.open({ type: 'node--page', local: 'loose' }, { type: 'node--page' })
      edits.edit(key, 'title', 'Loose')
      expect(await edits.saveAll()).toEqual([])
      edits.hold(key, 'editor')
      const posted = drupal({ 'GET /jsonapi': index('', ['node--page']), 'POST /jsonapi/node/page': () => json({ data: { type: 'node--page', id: 'created', attributes: { title: 'Loose' } } }, 201) })
      calls = posted.calls
      vi.stubGlobal('fetch', posted.fetch)
      expect((await edits.saveAll()).map((outcome) => outcome.ok)).toEqual([true])
      expect(writes()).toHaveLength(1)
    })

    it('refuses a save to a destination no module added, naming DRUXT_E01003', async () => {
      const error = vi.spyOn(console, 'error').mockImplementation(() => {})
      const edits = useDruxtEditStore()
      const key = edits.open({ type: 'node--page', id: PAGE_UUID }, page as never, { destination: 'missing' })
      edits.edit(key, 'title', 'Lost')
      expect(await edits.save(key)).toMatchObject({ ok: false, skipped: 'destination' })
      expect(error.mock.calls.flat().join(' ')).toContain('DRUXT_E01003')
      expect(writes()).toEqual([])
      expect(await edits.save('nothing')).toMatchObject({ ok: false, skipped: 'missing' })
    })

    it('saves every changed draft in a batch, through the app\'s client by default', async () => {
      const { edits, key } = open()
      edits.open({ type: 'node--page', id: 'clean' }, { type: 'node--page', id: 'clean' })
      edits.edit(key, 'title', 'Batch')
      expect(edits.dirty.map((draft) => draft.key)).toEqual([key])
      const outcomes = await edits.saveAll()
      expect(outcomes.map((outcome) => outcome.ok)).toEqual([true])
      expect(sent(writes()[0]).data.attributes).toEqual({ title: 'Batch' })
      expect(edits.dirty).toEqual([])
    })

    it('keeps a second save from running while one runs, and the draft in flight holds no credential', async () => {
      useNuxtApp().$druxt.auth!.setTokens({ access_token: 'in-flight-secret-token' })
      let release: ((response: Response) => void) | undefined
      site(() => new Promise<Response>((resolve) => {
        release = resolve
      }) as unknown as Response)
      const { edits, key } = open()
      edits.edit(key, 'title', 'Once')
      const first = edits.save(key)
      expect(edits.get(key)).toMatchObject({ status: 'saving', pending: { destination: 'jsonapi', payload: { attributes: { title: 'Once' } } } })
      expect(await edits.save(key)).toMatchObject({ ok: false, skipped: 'saving' })
      await settle(() => expect(release).toBeDefined())
      // The live draft while the write runs: the request carries the token, the draft never does.
      expect(writes()[0]!.headers.Authorization).toBe('Bearer in-flight-secret-token')
      expect(edits.get(key)!.status).toBe('saving')
      expect(JSON.stringify(edits.get(key))).not.toContain('in-flight-secret-token')
      release!(json({ data: { ...page, attributes: { ...page.attributes, title: 'Once' } } }))
      expect(await first).toMatchObject({ ok: true })
      expect(writes()).toHaveLength(1)
    })

    it('leaves a draft closed while its write ran closed, and still publishes the saved resource', async () => {
      let release: ((response: Response) => void) | undefined
      site(() => new Promise<Response>((resolve) => {
        release = resolve
      }) as unknown as Response)
      const { edits, key } = open()
      edits.edit(key, 'title', 'Closed')
      const saving = edits.save(key)
      edits.close(key)
      await settle(() => expect(release).toBeDefined())
      release!(json({ data: { ...page, attributes: { ...page.attributes, title: 'Closed' } } }))
      expect(await saving).toMatchObject({ ok: true })
      expect(edits.get(key)).toBeUndefined()
      expect(useDruxtStore().peekResource({ type: 'node--page', id: PAGE_UUID, prefix: '' })?.attributes?.title).toBe('Closed')
    })
  })

  describe('useDruxtEditing()', () => {
    const mountEditing = async (links?: Record<string, unknown>) => {
      let result: ReturnType<typeof useDruxtEditing> | undefined
      await mountSuspended(defineComponent({
        setup() {
          result = useDruxtEditing(() => ({ links }))
          return () => h('p')
        },
      }))
      return result!
    }

    it('answers denied when no user is signed in, unknown when one is, and allowed on an update link', async () => {
      expect((await mountEditing()).permission.value).toBe('denied')
      useNuxtApp().$druxt.auth!.setTokens({ access_token: 'token' })
      const editing = await mountEditing()
      expect(editing.signedIn.value).toBe(true)
      expect(editing.enabled.value).toBe(true)
      expect(editing.permission.value).toBe('unknown')
      expect((await mountEditing({ update: { href: '/' } })).permission.value).toBe('allowed')
    })

    it('answers denied when the site turns editing off', async () => {
      useNuxtApp().$druxt.auth!.setTokens({ access_token: 'token' })
      useState(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = { editing: { enabled: false } }
      const editing = await mountEditing({ update: { href: '/' } })
      expect(editing.enabled.value).toBe(false)
      expect(editing.permission.value).toBe('denied')
    })
  })

  describe('the editing prop and DruxtEditControls', () => {
    // An editing module's controls, registered over core's.
    const Controls = defineComponent({
      props: { type: String, id: String, langcode: String, field: String, delta: Number },
      setup: (props) => () => h('button', { class: 'edit', 'data-target': JSON.stringify(props) }, 'Edit'),
    })

    it('renders the controls before an entity\'s and a field\'s output while editing, and notes DRUXT_E04008', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const editing = ref(false)
      // Registered before the mount, which copies the app's components.
      useNuxtApp().vueApp.component('DruxtEditControls', Controls)
      try {
        const wrapper = await mountSuspended(defineComponent({
          setup: () => () => h('main', [
            h(DruxtEntityComponent as Component, { type: 'node--page', uuid: PAGE_UUID, settings: { label: false }, editing: editing.value }),
            h(DruxtFieldComponent as Component, { type: 'node--page', uuid: PAGE_UUID, field: 'title', editing: editing.value }),
          ]),
        }))
        // The entity's field has no root of its own: the standalone field's carries `druxt-field`.
        await settle(() => expect([wrapper.find('.druxt-entity').text(), wrapper.find('.druxt-field').text()]).toEqual(['About Druxt', 'About Druxt']))
        expect(wrapper.find('button.edit').exists()).toBe(false)
        expect(warn.mock.calls.flat().join(' ')).not.toContain('DRUXT_E04008')
        editing.value = true
        await settle(() => expect(wrapper.findAll('button.edit')).toHaveLength(2))
        const [entity, standalone] = wrapper.findAll('button.edit').map((button) => JSON.parse(button.attributes('data-target')!))
        expect(entity).toMatchObject({ type: 'node--page', id: PAGE_UUID, langcode: 'en' })
        expect(standalone).toMatchObject({ type: 'node--page', id: PAGE_UUID, field: 'title' })
        // First, before the output, which is otherwise the same.
        expect(wrapper.find('.druxt-entity').element.firstElementChild?.tagName).toBe('BUTTON')
        expect(wrapper.find('.druxt-entity').text()).toBe('EditAbout Druxt')
        expect(warn.mock.calls.flat().join(' ')).toContain('DRUXT_E04008')
      } finally {
        useNuxtApp().vueApp.component('DruxtEditControls', DruxtEditControlsComponent)
      }
    })

    it('hands core\'s controls slot the entity\'s draft and the session\'s permission', async () => {
      const { edits, key } = (() => {
        const store = useDruxtEditStore()
        return { edits: store, key: store.open({ type: 'node--page', id: PAGE_UUID, langcode: 'en' }, page as never) }
      })()
      edits.edit(key, 'title', 'Dirty')
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h(DruxtEditControlsComponent, { type: 'node--page', id: PAGE_UUID, field: 'title' }, {
          default: ({ draftKey: found, dirty, permission, field: state }: { draftKey?: string, dirty: boolean, permission: string, field?: { value: unknown } }) => h('p', [found, String(dirty), permission, String(state?.value)].join('|')),
        }),
      }))
      expect(wrapper.find('p').text()).toBe(`${key}|true|denied|Dirty`)
      // Nothing without a slot.
      const empty = await mountSuspended(defineComponent({ setup: () => () => h('div', [h(DruxtEditControlsComponent, { type: 'node--page', id: PAGE_UUID })]) }))
      expect(empty.find('div').text()).toBe('')
    })
  })
})
