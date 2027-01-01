import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, markRaw } from 'vue'
import { createPinia, getActivePinia, setActivePinia } from 'pinia'
import { defineDruxtEditDestination, draftKey } from '../../packages/core/src/edit'
import type { DruxtDraft, DruxtEditResource } from '../../packages/core/src/edit'
import type { DruxtEditEvent, DruxtEditSaveEvent } from '../../packages/core/src/runtime/edit-store'
import { INHERITED_KEYS, watchBuiltIns } from '../inherited'

// The store reads the Nuxt app for its hooks, its client and `druxt.editing`. A fake one stands in, so the store runs
// with core alone, no Nuxt build and no other Druxt module.
const app = vi.hoisted(() => ({ current: undefined as unknown, settings: {} as Record<string, unknown> }))
vi.mock('#app', () => ({ tryUseNuxtApp: () => app.current }))
vi.mock('../../packages/core/src/runtime/settings', () => ({ useDruxtSettings: () => app.settings }))
vi.mock('@druxt/core/edit', () => import('../../packages/core/src/edit'))

const { useDruxtEditStore } = await import('../../packages/core/src/runtime/edit-store')
const { useDruxtStore } = await import('../../packages/core/src/runtime/store')

const ID = 'b0b0b0b0-0000-4000-8000-000000000020'
const target = { type: 'node--page', id: ID, langcode: 'en' }
const pristine: DruxtEditResource = { type: 'node--page', id: ID, attributes: { title: 'About' }, relationships: {} }

/** A deferred answer, settled by the test. */
const deferred = <T>() => {
  let settle!: (value: T) => void
  const promise = new Promise<T>((resolve) => { settle = resolve })
  return { promise, settle }
}

/** The edit store over a fresh Pinia and a fake Nuxt app, with what its hooks received. */
const setup = (settings: Record<string, unknown> = {}) => {
  const hooked: Array<[string, DruxtEditEvent | DruxtEditSaveEvent]> = []
  // Nuxt's callHook, which awaits each hook: here, a record of what each received.
  const callHook = async (name: string, event: DruxtEditEvent | DruxtEditSaveEvent) => { hooked.push([name, JSON.parse(JSON.stringify(event))]) }
  app.settings = { editing: settings }
  app.current = { runWithContext: <T>(fn: () => T) => fn(), callHook, $druxt: undefined }
  const pinia = createPinia()
  // Core's Pinia plugin gives every store the client as `this.$druxt`. The edit store writes through a destination.
  pinia.use(() => ({ $druxt: markRaw({}) as never }))
  createApp({}).use(pinia)
  setActivePinia(pinia)
  return { edits: useDruxtEditStore(), store: useDruxtStore(), hooked }
}

afterEach(() => {
  app.current = undefined
})

describe('useDruxtEditStore().save() while canSave() decides', () => {
  it('leaves saving when canSave() refuses after an edit made meanwhile, and keeps that edit unsent', async () => {
    const { edits } = setup()
    const answers: Array<(ok: boolean) => void> = []
    const save = vi.fn(async (_draft: DruxtDraft, { payload }: { payload: unknown }) => ({ data: { ...pristine, attributes: { ...(payload as DruxtEditResource).attributes } } }))
    edits.addDestination(defineDruxtEditDestination({
      name: 'review',
      canSave: () => {
        const answer = deferred<boolean>()
        answers.push(answer.settle)
        return answer.promise
      },
      save,
    }))
    const key = edits.open(target, pristine, { destination: 'review' })
    edits.edit(key, 'title', 'First')

    const refused = edits.save(key)
    expect(edits.get(key)!.status).toBe('saving')
    edits.edit(key, 'title', 'Second')
    answers[0]!(false)
    expect(await refused).toMatchObject({ ok: false, reason: 'refused' })

    const draft = edits.get(key)!
    expect(draft.status).toBe('idle')
    expect(draft.pending).toBeNull()
    expect(draft.edits.attributes.title).toBe('Second')
    expect(save).not.toHaveBeenCalled()

    // The draft saves again, through its check, with the edit it kept.
    const again = edits.save(key)
    answers[1]!(true)
    expect(await again).toMatchObject({ ok: true })
    expect(save).toHaveBeenCalledTimes(1)
    expect(save.mock.calls[0]![1].payload).toMatchObject({ attributes: { title: 'Second' } })
    expect(edits.get(key)).toMatchObject({ status: 'saved', dirty: [] })
  })

  it('sends what canSave() was asked about when it agrees, and keeps an edit made meanwhile as unsaved', async () => {
    const { edits } = setup()
    const answer = deferred<boolean>()
    const save = vi.fn(async (_draft: DruxtDraft, { payload }: { payload: unknown }) => ({ data: { ...pristine, attributes: { ...(payload as DruxtEditResource).attributes } } }))
    edits.addDestination(defineDruxtEditDestination({ name: 'review', canSave: () => answer.promise, save }))
    const key = edits.open(target, pristine, { destination: 'review' })
    edits.edit(key, 'title', 'First')

    const saving = edits.save(key)
    edits.edit(key, 'title', 'Second')
    answer.settle(true)
    expect(await saving).toMatchObject({ ok: true })

    expect(save.mock.calls[0]![1].payload).toMatchObject({ attributes: { title: 'First' } })
    expect(edits.get(key)).toMatchObject({ status: 'saved', pending: null, dirty: ['title'], pristine: { attributes: { title: 'First' } } })
    expect(edits.get(key)!.edits.attributes.title).toBe('Second')
  })

  it('restores the draft as it was when canSave() refuses with no edit meanwhile', async () => {
    const { edits } = setup()
    edits.addDestination(defineDruxtEditDestination({ name: 'review', canSave: async () => false, save: vi.fn() }))
    const key = edits.open(target, pristine, { destination: 'review' })
    edits.edit(key, 'title', 'First')
    const before = edits.get(key)!

    expect(await edits.save(key)).toEqual({ ok: false, key, errors: [], reason: 'refused' })
    expect(edits.get(key)).toMatchObject({ status: before.status, pending: null, dirty: ['title'], edits: before.edits })
    expect(edits.get(key)!.revision).toBeGreaterThan(before.revision)
  })

  it('leaves a draft closed while canSave() decided closed', async () => {
    const { edits } = setup()
    const answer = deferred<boolean>()
    edits.addDestination(defineDruxtEditDestination({ name: 'review', canSave: () => answer.promise, save: vi.fn() }))
    const key = edits.open(target, pristine, { destination: 'review' })
    edits.edit(key, 'title', 'First')
    const saving = edits.save(key)
    edits.close(key)
    answer.settle(false)
    await saving
    expect(edits.get(key)).toBeUndefined()
  })

  it.each([
    ['closed', false],
    ['closed and opened again', true],
  ])('sends nothing for a draft %s while canSave() decided, when it agrees', async (_how, reopened) => {
    const { edits, hooked } = setup()
    const answer = deferred<boolean>()
    const save = vi.fn()
    edits.addDestination(defineDruxtEditDestination({ name: 'review', canSave: () => answer.promise, save }))
    const key = edits.open(target, pristine, { destination: 'review' })
    edits.edit(key, 'title', 'First')
    const saving = edits.save(key)
    edits.close(key)
    if (reopened) {
      edits.open(target, pristine, { destination: 'review' })
      edits.edit(key, 'title', 'Second')
    }
    hooked.length = 0
    answer.settle(true)
    expect(await saving).toEqual({ ok: false, key, errors: [], skipped: 'missing' })
    expect(save).not.toHaveBeenCalled()
    expect(hooked).toEqual([])
    expect(edits.get(key)?.edits.attributes).toEqual(reopened ? { title: 'Second' } : undefined)
  })

  it('reports a canSave() that rejects as a failed save, with nothing sent, and saves again', async () => {
    const { edits, hooked } = setup()
    const save = vi.fn(async () => ({}))
    const canSave = vi.fn<() => Promise<boolean>>().mockRejectedValueOnce(new TypeError('fetch failed')).mockResolvedValue(true)
    edits.addDestination(defineDruxtEditDestination({ name: 'review', canSave, save }))
    const key = edits.open(target, pristine, { destination: 'review' })
    edits.edit(key, 'title', 'First')

    expect(await edits.save(key)).toMatchObject({ ok: false, key, errors: [], network: true })
    expect(save).not.toHaveBeenCalled()
    expect(edits.get(key)).toMatchObject({ status: 'failed', pending: null, dirty: ['title'] })
    expect(hooked.at(-1)).toEqual(['druxt:edit:save', expect.objectContaining({ ok: false, destination: 'review', errors: [] })])

    expect(await edits.save(key)).toMatchObject({ ok: true })
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('carries on through saveAll() past a draft whose canSave() rejects', async () => {
    const { edits, hooked } = setup()
    const save = vi.fn(async () => ({}))
    const canSave = vi.fn(async (draft: DruxtDraft) => {
      if (draft.pristine.id === ID) throw new TypeError('fetch failed')
      return true
    })
    edits.addDestination(defineDruxtEditDestination({ name: 'review', canSave, save }))
    const other = 'b0b0b0b0-0000-4000-8000-000000000021'
    const first = edits.open(target, pristine, { destination: 'review' })
    const second = edits.open({ ...target, id: other }, { ...pristine, id: other }, { destination: 'review' })
    edits.edit(first, 'title', 'First')
    edits.edit(second, 'title', 'Second')

    const outcomes = await edits.saveAll()
    expect(outcomes.map((outcome) => outcome.ok)).toEqual([false, true])
    expect(save).toHaveBeenCalledTimes(1)
    expect(hooked.filter(([name]) => name === 'druxt:edit:save')).toHaveLength(2)
  })
})

/** A JSON:API writer, as the Druxt client is to the default destination, answering each write with `reply`. */
const writer = (reply: (payload: DruxtEditResource, prefix?: string) => Promise<unknown> = async (payload) => ({ data: { data: { ...payload, id: payload.id || 'created' } } })) => {
  const createResource = vi.fn(reply)
  return { createResource }
}

describe('useDruxtEditStore()', () => {
  it('opens one draft per entity and language, and keeps its edits over a newer pristine resource unless reset', () => {
    const { edits } = setup()
    const key = edits.open(target, pristine, { prefix: 'en' })
    expect(edits.open({ ...target, langcode: 'es' }, pristine)).not.toBe(key)
    edits.edit(key, 'title', 'Edited')
    expect(edits.open(target, { ...pristine, attributes: { title: 'Newer' } })).toBe(key)
    expect(edits.get(key)).toMatchObject({ dirty: ['title'], pristine: { attributes: { title: 'Newer' } }, edits: { attributes: { title: 'Edited' } } })
    edits.open(target, pristine, { reset: true })
    expect(edits.get(key)).toMatchObject({ dirty: [], status: 'idle' })
    expect(edits.dirty).toEqual([])
  })

  it('fires druxt:edit:start on a draft\'s first change only, and druxt:edit:cancel with the fields a discard dropped', () => {
    const { edits, hooked } = setup()
    const key = edits.open(target, pristine)
    edits.edit(key, 'title', 'One')
    edits.edit(key, 'title', 'Two')
    edits.update(key, { attributes: { title: 'Two', body: 'Text' } })
    expect(hooked.map(([name]) => name)).toEqual(['druxt:edit:start'])
    expect(hooked[0]![1]).toEqual({ key, entity: target, fields: ['title'] })

    edits.discard(key, 'form')
    expect(edits.get(key)).toMatchObject({ dirty: [], status: 'idle', pending: null, errors: {}, origin: 'form' })
    expect(hooked.at(-1)).toEqual(['druxt:edit:cancel', { key, entity: target, fields: ['title', 'body'] }])
    edits.start(key, 'title')
    expect(hooked.at(-1)).toEqual(['druxt:edit:start', { key, entity: target, fields: ['title'] }])
  })

  it('saves through the JSON:API destination with the client it is given, and publishes the saved resource', async () => {
    const { edits, store, hooked } = setup()
    const client = writer()
    const key = edits.open(target, pristine, { prefix: 'en' })
    edits.edit(key, 'title', 'Saved')
    const outcome = await edits.save(key, { client })
    expect(client.createResource).toHaveBeenCalledWith({ type: 'node--page', id: ID, attributes: { title: 'Saved' }, relationships: {} }, 'en')
    expect(outcome).toMatchObject({ ok: true, key, data: { attributes: { title: 'Saved' } }, errors: [] })
    expect(edits.get(key)).toMatchObject({ status: 'saved', dirty: [], pending: null, pristine: { attributes: { title: 'Saved' } } })
    expect(store.peekResource({ type: 'node--page', id: ID, prefix: 'en' })?.attributes?.title).toBe('Saved')
    expect(hooked.at(-1)).toEqual(['druxt:edit:save', expect.objectContaining({ key, destination: 'jsonapi', ok: true, fields: ['title'], errors: [] })])
  })

  // 0.26.0 stored a save's answer with `druxt/storeResource` (#1019), so a slower read could not put the old copy back.
  it('publishes the saved resource as newer than a read of it that started before the save', async () => {
    const { edits, store } = setup()
    const read = deferred<unknown>()
    ;(store as unknown as { $druxt: Record<string, unknown> }).$druxt.getResource = vi.fn(() => read.promise)
    const reading = store.getResource({ type: 'node--page', id: ID, prefix: 'en' })
    const key = edits.open(target, pristine, { prefix: 'en' })
    edits.edit(key, 'title', 'Saved')
    await edits.save(key, { client: writer() })
    expect(store.peekResource({ type: 'node--page', id: ID, prefix: 'en' })?.attributes?.title).toBe('Saved')
    // The read answers with the copy from before the save.
    read.settle({ data: pristine })
    await reading
    expect(store.peekResource({ type: 'node--page', id: ID, prefix: 'en' })?.attributes?.title).toBe('Saved')
  })

  it('saves to the site\'s default destination when the draft names none', async () => {
    const { edits } = setup({ destination: 'review' })
    const save = vi.fn(async () => {})
    edits.addDestination(defineDruxtEditDestination({ name: 'review', save }))
    const key = edits.open(target, pristine)
    edits.edit(key, 'title', 'Staged')
    expect(await edits.save(key)).toMatchObject({ ok: true, status: 'staged' })
    expect(save).toHaveBeenCalledTimes(1)
    expect(edits.get(key)).toMatchObject({ status: 'staged', dirty: ['title'] })
  })

  it('refuses through canSave(), with nothing sent, the edits kept and reason refused in the outcome and the hook', async () => {
    const { edits, hooked } = setup()
    // The JSON:API destination refuses a save with no client to write with.
    const key = edits.open(target, pristine)
    edits.edit(key, 'title', 'Kept')
    expect(await edits.save(key)).toEqual({ ok: false, key, errors: [], reason: 'refused' })
    expect(edits.get(key)).toMatchObject({ status: 'idle', pending: null, dirty: ['title'] })
    expect(hooked.at(-1)).toEqual(['druxt:edit:save', expect.objectContaining({ ok: false, reason: 'refused', destination: 'jsonapi' })])
  })

  it('keeps the edits of a failed save, with Drupal\'s errors keyed by their pointer, and saves again', async () => {
    const { edits, hooked } = setup()
    const errors = [{ status: '422', detail: 'title: This value should not be null.', source: { pointer: '/data/attributes/title' } }, { status: '422', detail: 'Something else.' }]
    const client = writer(async () => {
      throw Object.assign(new Error('Unprocessable'), { response: { status: 422, data: { errors } } })
    })
    const key = edits.open(target, pristine)
    edits.edit(key, 'title', '')
    const outcome = await edits.save(key, { client })
    expect(outcome).toMatchObject({ ok: false, key, errors, statusCode: 422, network: false })
    expect(edits.get(key)).toMatchObject({ status: 'failed', pending: null, dirty: ['title'], errors: { '/data/attributes/title': [errors[0]], '': [errors[1]] } })
    expect(edits.errors(key)).toHaveLength(2)
    expect(hooked.at(-1)).toEqual(['druxt:edit:save', expect.objectContaining({ ok: false, errors })])

    // No response at all is a network failure.
    const offline = writer(async () => {
      throw new TypeError('fetch failed')
    })
    expect(await edits.save(key, { client: offline })).toMatchObject({ ok: false, network: true, errors: [] })

    edits.setErrors(key, [])
    expect(edits.get(key)!.status).toBe('idle')
    edits.edit(key, 'title', 'Fixed')
    expect(await edits.save(key, { client: writer() })).toMatchObject({ ok: true })
    expect(edits.get(key)).toMatchObject({ status: 'saved', errors: {} })
  })

  it('reports a save that fails with no error at all as one that never reached Drupal', async () => {
    const { edits, hooked } = setup()
    const canSave = vi.fn(async () => true)
    edits.addDestination(defineDruxtEditDestination({ name: 'silent', canSave, save: async () => {} }))
    const key = edits.open(target, pristine, { destination: 'silent' })
    edits.edit(key, 'title', 'Edited')
    // A destination is a module's own code, so it can reject with nothing, or with null.
    for (const reason of [undefined, null]) {
      canSave.mockRejectedValueOnce(reason)
      expect(await edits.save(key)).toMatchObject({ ok: false, errors: [], network: true })
      expect(edits.get(key)).toMatchObject({ status: 'failed', dirty: ['title'], pending: null })
    }
    expect(hooked.filter(([name]) => name === 'druxt:edit:save')).toHaveLength(2)
  })

  it('runs one save of a draft at a time, and keeps an edit made while the write ran', async () => {
    const { edits } = setup()
    const written = deferred<unknown>()
    const client = writer(() => written.promise)
    const key = edits.open(target, pristine)
    edits.edit(key, 'title', 'Sent')
    const saving = edits.save(key, { client })
    expect(await edits.save(key, { client })).toEqual({ ok: false, key, errors: [], skipped: 'saving' })
    edits.edit(key, 'title', 'Typed meanwhile')
    written.settle({ data: { data: { ...pristine, attributes: { title: 'Sent' } } } })
    expect(await saving).toMatchObject({ ok: true })
    expect(client.createResource).toHaveBeenCalledTimes(1)
    expect(edits.get(key)).toMatchObject({ status: 'saved', dirty: ['title'], edits: { attributes: { title: 'Typed meanwhile' } } })
  })

  it('skips a draft it does not hold and a destination no module added', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { edits } = setup()
    expect(await edits.save('missing')).toEqual({ ok: false, key: 'missing', errors: [], skipped: 'missing' })
    const key = edits.open(target, pristine, { destination: 'nowhere' })
    edits.edit(key, 'title', 'Lost')
    expect(await edits.save(key)).toEqual({ ok: false, key, errors: [], skipped: 'destination' })
    expect(edits.get(key)!.status).toBe('idle')
    error.mockRestore()
  })

  it('moves a new entity\'s draft to its id\'s key once saved, and publishes it', async () => {
    const { edits, store } = setup()
    const key = edits.open({ type: 'node--page', local: 'form-1', langcode: 'en' }, { type: 'node--page' }, { prefix: 'en' })
    edits.hold(key, 'form')
    edits.edit(key, 'title', 'New')
    const outcome = await edits.save(key, { client: writer(async (payload) => ({ data: { data: { ...payload, id: 'created' } } })) })
    const saved = draftKey({ type: 'node--page', id: 'created', langcode: 'en' })
    expect(outcome).toMatchObject({ ok: true, key: saved })
    expect(edits.get(key)).toBeUndefined()
    expect(edits.get(saved)).toMatchObject({ id: 'created', status: 'saved', dirty: [] })
    expect(store.peekResource({ type: 'node--page', id: 'created', prefix: 'en' })?.attributes?.title).toBe('New')
  })

  it('moves the editors that hold a new entity\'s draft with it, so its old key is held by none', async () => {
    const { edits } = setup()
    const unsaved = { type: 'node--page', local: 'form-1' }
    const key = edits.open(unsaved, { type: 'node--page' })
    edits.hold(key, 'form')
    edits.edit(key, 'title', 'New')
    const outcome = await edits.save(key, { client: writer(async (payload) => ({ data: { data: { ...payload, id: 'created' } } })) })
    // The editor lets go of the key the save answered. Another new entity then takes the first one's local name.
    edits.release(outcome.key, 'form')
    edits.edit(edits.open(unsaved, { type: 'node--page' }), 'title', 'Held by none')
    const client = writer()
    expect(await edits.saveAll(undefined, { client })).toEqual([])
    expect(await edits.saveAll([key], { client })).toMatchObject([{ ok: false, skipped: 'unheld' }])
  })

  // The destination can show the entity before it answers, so another editor can open it by its id meanwhile.
  describe('when another editor opened the created entity before its save answered', () => {
    const resource = { type: 'node--page', id: ID, attributes: { title: 'New', status: true, langcode: 'en' }, relationships: {} }
    const race = () => {
      const { edits } = setup()
      const created = deferred<{ data: { data: DruxtEditResource } }>()
      const local = edits.open({ type: 'node--page', local: 'form-1' }, { type: 'node--page' })
      edits.hold(local, 'form')
      edits.edit(local, 'title', 'New')
      const saving = edits.save(local, { client: writer(() => created.promise) })
      const key = edits.open(target, { ...resource, attributes: { ...resource.attributes, field_summary: 'Drupal\'s' } })
      edits.hold(key, 'inline')
      return { edits, local, key, answer: () => { created.settle({ data: { data: resource } }); return saving } }
    }

    it('keeps that editor\'s edits, with the ones made in the first since the save was sent', async () => {
      const { edits, local, key, answer } = race()
      edits.edit(key, 'title', 'Theirs')
      edits.edit(key, 'status', false)
      edits.edit(local, 'title', 'Ours')
      edits.edit(local, 'field_summary', 'Ours')
      expect(await answer()).toMatchObject({ ok: true, key })
      expect(edits.get(local)).toBeUndefined()
      // An edit both made keeps the value the saved entity's editor gave it.
      expect(edits.get(key)!.edits.attributes).toEqual({ title: 'Theirs', status: false, field_summary: 'Ours' })
      // Both hold the one draft.
      expect(edits.release(key, 'form')).toBe(true)
      expect(edits.release(key, 'inline')).toBe(false)
    })

    it('lets that editor\'s own save take its answer', async () => {
      const { edits, key, answer } = race()
      const updated = deferred<{ data: { data: DruxtEditResource } }>()
      edits.edit(key, 'title', 'Theirs')
      const second = edits.save(key, { client: writer(() => updated.promise) })
      await answer()
      expect(edits.get(key)!.status).toBe('saving')
      updated.settle({ data: { data: { ...resource, attributes: { ...resource.attributes, title: 'Theirs' } } } })
      expect(await second).toMatchObject({ ok: true, key })
      expect(edits.get(key)).toMatchObject({ status: 'saved', dirty: [], pristine: { attributes: { title: 'Theirs' } } })
    })

    // The two answers can come in either order.
    it.each(['first', 'last'])('keeps the value that editor saved, over an edit of it made in the first, when its save ends %s', async (order) => {
      const { edits, local, key, answer } = race()
      const updated = deferred<{ data: { data: DruxtEditResource } }>()
      edits.edit(key, 'title', 'Theirs')
      const second = edits.save(key, { client: writer(() => updated.promise) })
      edits.edit(local, 'title', 'Ours')
      edits.edit(local, 'field_summary', 'Ours')
      const saved = async () => {
        updated.settle({ data: { data: { ...resource, attributes: { ...resource.attributes, title: 'Theirs' } } } })
        expect(await second).toMatchObject({ ok: true, key })
      }
      if (order === 'first') await saved()
      await answer()
      if (order === 'last') await saved()
      expect(edits.get(key)!.edits.attributes).toEqual({ field_summary: 'Ours' })
      expect(edits.get(key)!.pristine.attributes!.title).toBe('Theirs')
    })

    it('takes the first\'s edit of a field that editor discarded while its save was out, or saved before it closed the draft', async () => {
      const discarded = race()
      const updated = deferred<{ data: { data: DruxtEditResource } }>()
      discarded.edits.edit(discarded.key, 'title', 'Theirs')
      const second = discarded.edits.save(discarded.key, { client: writer(() => updated.promise) })
      discarded.edits.discard(discarded.key)
      discarded.edits.edit(discarded.local, 'title', 'Ours')
      const theirs = { ...resource, attributes: { ...resource.attributes, title: 'Theirs' } }
      updated.settle({ data: { data: theirs } })
      await second
      await discarded.answer()
      expect(discarded.edits.get(discarded.key)!.edits.attributes).toEqual({ title: 'Ours' })

      // Opened again, it is another draft, with no change of its own.
      const reopened = race()
      reopened.edits.edit(reopened.key, 'title', 'Theirs')
      await reopened.edits.save(reopened.key, { client: writer(async () => ({ data: { data: theirs } })) })
      reopened.edits.close(reopened.key)
      reopened.edits.open(target, theirs)
      reopened.edits.edit(reopened.local, 'title', 'Ours')
      await reopened.answer()
      expect(reopened.edits.get(reopened.key)!.edits.attributes).toEqual({ title: 'Ours' })
    })

    // An editor that opens the entity afresh starts again, whether or not a save of it is out.
    it.each([false, true])('takes the first\'s edit of a field that editor saved before it opened the draft afresh, with a save out: %s', async (writing) => {
      const { edits, local, key, answer } = race()
      const theirs = { ...resource, attributes: { ...resource.attributes, title: 'Theirs' } }
      edits.edit(key, 'title', 'Theirs')
      await edits.save(key, { client: writer(async () => ({ data: { data: theirs } })) })
      edits.edit(local, 'title', 'Ours')
      const updated = deferred<{ data: { data: DruxtEditResource } }>()
      edits.edit(key, 'status', false)
      const second = writing ? edits.save(key, { client: writer(() => updated.promise) }) : undefined
      edits.open(target, theirs, { reset: true })
      updated.settle({ data: { data: { ...theirs, attributes: { ...theirs.attributes, status: false } } } })
      await second
      await answer()
      expect(edits.get(key)!.edits.attributes).toEqual({ title: 'Ours' })
    })

    it('keeps a field that editor set back while its save is out, over an edit of it made in the first', async () => {
      const { edits, local, key, answer } = race()
      const updated = deferred<{ data: { data: DruxtEditResource } }>()
      edits.edit(key, 'title', 'Theirs')
      const second = edits.save(key, { client: writer(() => updated.promise) })
      // Set back to the title it had. The draft has no edit of it until the save answers.
      edits.edit(key, 'title', 'New')
      edits.edit(local, 'title', 'Ours')
      edits.edit(local, 'field_summary', 'Ours')
      await answer()
      updated.settle({ data: { data: { ...resource, attributes: { ...resource.attributes, title: 'Theirs', field_summary: 'Drupal\'s' } } } })
      expect(await second).toMatchObject({ ok: true, key })
      expect(edits.get(key)!.edits.attributes).toEqual({ title: 'New', field_summary: 'Ours' })
    })
  })

  it('sends a staged draft again once an editor opens it with other save settings, and not for the same ones', async () => {
    const { edits } = setup()
    const save = vi.fn(async () => {})
    edits.addDestination(defineDruxtEditDestination({ name: 'review', save }))
    edits.addDestination(defineDruxtEditDestination({ name: 'publish', save }))
    const key = edits.open(target, pristine, { destination: 'review', fields: ['title'], prefix: 'en' })
    const stage = async () => {
      edits.edit(key, 'title', `Edited ${save.mock.calls.length}`)
      expect(await edits.save(key)).toMatchObject({ ok: true, status: 'staged' })
      return edits.get(key)
    }

    // Opened with the same settings, it is the same draft, still staged.
    const staged = await stage()
    edits.open(target, pristine, { destination: 'review', fields: ['title'], prefix: 'en' })
    expect(edits.get(key)).toBe(staged)

    // The change is staged where the draft used to save. Its new settings have sent nothing yet.
    for (const options of [{ destination: 'publish' }, { fields: ['title', 'status'] }, { prefix: 'es' }]) {
      await stage()
      edits.open(target, pristine, options)
      expect(edits.get(key), JSON.stringify(options)).toMatchObject({ ...options, status: 'idle', dirty: ['title'] })
      const sent = save.mock.calls.length
      await edits.saveAll()
      expect(save, JSON.stringify(options)).toHaveBeenCalledTimes(sent + 1)
    }
  })

  it('sends a draft again when an editor opened it with other save settings while a save of it ran, and not for the same ones', async () => {
    for (const [options, status] of [[{ destination: 'publish' }, 'idle'], [{ prefix: 'es' }, 'idle'], [{ destination: 'review' }, 'staged']] as const) {
      const { edits } = setup()
      const taken = deferred<undefined>()
      const review = vi.fn(() => taken.promise)
      const publish = vi.fn(async () => {})
      edits.addDestination(defineDruxtEditDestination({ name: 'review', save: review }))
      edits.addDestination(defineDruxtEditDestination({ name: 'publish', save: publish }))
      const key = edits.open(target, pristine, { destination: 'review' })
      edits.edit(key, 'title', 'Edited')
      const first = edits.saveAll()
      edits.open(target, pristine, options)
      taken.settle(undefined)
      expect(await first).toMatchObject([{ ok: true, status: 'staged' }])
      expect(edits.get(key), JSON.stringify(options)).toMatchObject({ status, dirty: ['title'] })
      await edits.saveAll()
      expect([review.mock.calls.length, publish.mock.calls.length], JSON.stringify(options)).toEqual('prefix' in options ? [2, 0] : [1, status === 'idle' ? 1 : 0])
    }
  })

  it('keeps a staged draft staged when an editor opens it with the same save settings, written another way', async () => {
    const { edits } = setup({ destination: 'review' })
    const save = vi.fn(async () => {})
    edits.addDestination(defineDruxtEditDestination({ name: 'review', save }))
    const key = edits.open(target, pristine, { fields: ['title', 'status'] })
    edits.edit(key, 'title', 'Edited')
    expect(await edits.save(key)).toMatchObject({ ok: true, status: 'staged' })

    // A save sends the same fields in any order. The destination named here is the site's own, which it was sent to.
    for (const options of [{ fields: ['status', 'title'] }, { fields: ['title', 'status', 'title'] }, { destination: 'review' }]) {
      edits.open(target, pristine, options)
      expect(edits.get(key), JSON.stringify(options)).toMatchObject({ status: 'staged', dirty: ['title'] })
    }
    await edits.saveAll()
    expect(save).toHaveBeenCalledTimes(1)
  })

  it('sends the fields a limited save left out in the next batch, when the destination staged the rest', async () => {
    const { edits } = setup()
    const sent: unknown[] = []
    edits.addDestination(defineDruxtEditDestination({ name: 'review', save: async (_draft, { payload }) => { sent.push(payload.attributes) } }))
    const key = edits.open(target, pristine, { destination: 'review' })
    edits.edit(key, 'title', 'New title')
    edits.edit(key, 'body', 'New body')
    expect(await edits.save(key, { fields: ['title'] })).toMatchObject({ ok: true, status: 'staged' })
    expect(edits.get(key)!.status).toBe('idle')
    await edits.saveAll()
    expect(sent).toEqual([{ title: 'New title' }, { title: 'New title', body: 'New body' }])
    expect(edits.get(key)!.status).toBe('staged')
  })

  it('saves in a batch every changed draft but a staged one and a new entity no editor holds', async () => {
    const { edits } = setup()
    const client = writer()
    const changed = edits.open(target, pristine)
    edits.edit(changed, 'title', 'Batch')
    edits.open({ type: 'node--page', id: 'clean' }, { type: 'node--page', id: 'clean' })
    const loose = edits.open({ type: 'node--page', local: 'loose' }, { type: 'node--page' })
    edits.edit(loose, 'title', 'Loose')
    edits.addDestination(defineDruxtEditDestination({ name: 'review', save: async () => {} }))
    const staged = edits.open({ type: 'node--page', id: 'staged' }, { type: 'node--page', id: 'staged' }, { destination: 'review' })
    edits.edit(staged, 'title', 'Staged')
    await edits.save(staged)

    const outcomes = await edits.saveAll(undefined, { client })
    expect(outcomes.map((outcome) => outcome.key)).toEqual([changed])
    edits.hold(loose, 'form')
    expect((await edits.saveAll(undefined, { client })).map((outcome) => outcome.ok)).toEqual([true])
    edits.release(loose, 'form')
  })

  it('sends a draft once when two batches overlap, as each reads the draft again when its turn comes', async () => {
    const { edits } = setup()
    const held = deferred<unknown>()
    const save = vi.fn(async (draft: DruxtDraft) => { if (draft.id === 'a') await held.promise })
    edits.addDestination(defineDruxtEditDestination({ name: 'review', save }))
    const a = edits.open({ type: 'node--page', id: 'a' }, { type: 'node--page', id: 'a' }, { destination: 'review' })
    const b = edits.open({ type: 'node--page', id: 'b' }, { type: 'node--page', id: 'b' }, { destination: 'review' })
    edits.edit(a, 'title', 'A2')
    edits.edit(b, 'title', 'B2')

    // The first batch waits on A. The second finds A being saved and stages B. The first then comes to B.
    const first = edits.saveAll()
    const second = await edits.saveAll()
    expect(second.map((outcome) => [outcome.key, outcome.ok, outcome.skipped])).toEqual([[a, false, 'saving'], [b, true, undefined]])
    held.settle(undefined)
    expect((await first).map((outcome) => [outcome.key, outcome.ok])).toEqual([[a, true]])
    expect(save.mock.calls.map(([draft]) => draft.id)).toEqual(['a', 'b'])
    expect(edits.get(b)).toMatchObject({ status: 'staged' })

    // A draft the caller names is still sent, staged or not.
    expect((await edits.saveAll([b])).map((outcome) => outcome.ok)).toEqual([true])
    expect(save).toHaveBeenCalledTimes(3)
  })

  it('keeps a write in flight through a discard, so a new entity is never created twice', async () => {
    const { edits } = setup()
    const written = deferred<unknown>()
    const client = writer(() => written.promise)
    const key = edits.open({ type: 'node--page', local: 'form-1' }, { type: 'node--page' })
    edits.hold(key, 'form')
    edits.edit(key, 'title', 'New')
    const saving = edits.save(key, { client })
    edits.discard(key, 'form')
    expect(edits.get(key)).toMatchObject({ dirty: [], status: 'saving' })
    expect(await edits.save(key, { client })).toEqual({ ok: false, key, errors: [], skipped: 'saving' })
    written.settle({ data: { data: { type: 'node--page', id: 'created', attributes: { title: 'New' } } } })
    expect(await saving).toMatchObject({ ok: true })
    expect(client.createResource).toHaveBeenCalledTimes(1)
    // The entity was created, so the draft is its draft, with no edits.
    expect(edits.get(draftKey({ type: 'node--page', id: 'created' }))).toMatchObject({ status: 'saved', dirty: [], pending: null })
  })

  it('keeps a write in flight through a reset, so a new entity is never created twice', async () => {
    const { edits } = setup()
    const written = deferred<unknown>()
    const client = writer(() => written.promise)
    const blank = { type: 'node--page' }
    const key = edits.open({ type: 'node--page', local: 'form-1' }, blank)
    edits.hold(key, 'form')
    edits.edit(key, 'title', 'New')
    const saving = edits.save(key, { client })
    expect(edits.open({ type: 'node--page', local: 'form-1' }, blank, { reset: true })).toBe(key)
    // The edits are gone, and the write still holds the draft.
    expect(edits.get(key)).toMatchObject({ dirty: [], status: 'saving' })
    expect(await edits.save(key, { client })).toEqual({ ok: false, key, errors: [], skipped: 'saving' })
    written.settle({ data: { data: { type: 'node--page', id: 'created', attributes: { title: 'New' } } } })
    expect(await saving).toMatchObject({ ok: true })
    expect(client.createResource).toHaveBeenCalledTimes(1)
    expect(edits.get(draftKey({ type: 'node--page', id: 'created' }))).toMatchObject({ status: 'saved', dirty: [], pending: null })
  })

  it('leaves a discarded draft idle, with no errors, when the write it was in fails', async () => {
    const { edits } = setup()
    const written = deferred<unknown>()
    const key = edits.open(target, pristine)
    edits.edit(key, 'title', 'Sent')
    const saving = edits.save(key, { client: writer(() => written.promise.then(() => { throw Object.assign(new Error('422'), { response: { status: 422, data: { errors: [{ detail: 'No.' }] } } }) })) })
    edits.discard(key)
    written.settle(undefined)
    expect(await saving).toMatchObject({ ok: false, statusCode: 422 })
    expect(edits.get(key)).toMatchObject({ status: 'idle', dirty: [], errors: {}, pending: null })
  })

  it('sends a staged draft again in a batch when it was edited while the destination took it', async () => {
    const { edits } = setup()
    const taken: Array<ReturnType<typeof deferred<undefined>>> = []
    const save = vi.fn((_draft: DruxtDraft) => {
      taken.push(deferred<undefined>())
      return taken.at(-1)!.promise
    })
    edits.addDestination(defineDruxtEditDestination({ name: 'review', save }))
    const key = edits.open(target, pristine, { destination: 'review' })
    edits.edit(key, 'title', 'B')
    const first = edits.save(key)
    edits.edit(key, 'title', 'C')
    taken[0]!.settle(undefined)
    expect(await first).toMatchObject({ ok: true, status: 'staged' })
    expect(edits.get(key)).toMatchObject({ status: 'idle', dirty: ['title'] })

    const batch = edits.saveAll()
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(2))
    taken[1]!.settle(undefined)
    expect((await batch).map((outcome) => outcome.status)).toEqual(['staged'])
    expect(save.mock.calls[1]![0].pending!.payload.attributes).toEqual({ title: 'C' })
    // It holds what the destination took, so a batch leaves it be.
    expect(edits.get(key)!.status).toBe('staged')
    expect(await edits.saveAll()).toEqual([])
  })

  it('does not publish a saved resource that a cache clear overtook, as a sign-out\'s does', async () => {
    const { edits, store } = setup()
    const written = deferred<unknown>()
    const key = edits.open(target, pristine, { prefix: 'en' })
    edits.edit(key, 'title', 'Private')
    const saving = edits.save(key, { client: writer(() => written.promise) })
    store.clearCache({ drafts: true })
    written.settle({ data: { data: { ...pristine, attributes: { title: 'Private' } } } })
    expect(await saving).toMatchObject({ ok: true })
    expect(store.peekResource({ type: 'node--page', id: ID, prefix: 'en' })).toBeUndefined()
    expect(store.resources).toEqual({})
    expect(edits.drafts).toEqual({})
  })

  it('drops the stored copy of a saved resource when a flush of something else overtook the save', async () => {
    const { edits, store } = setup()
    const written = deferred<unknown>()
    store.addResource({ prefix: 'en', resource: { data: pristine as never } })
    const key = edits.open(target, pristine, { prefix: 'en' })
    edits.edit(key, 'title', 'Saved')
    const saving = edits.save(key, { client: writer(() => written.promise) })
    store.flushCollection({ type: 'node--article' })
    written.settle({ data: { data: { ...pristine, attributes: { title: 'Saved' } } } })
    expect(await saving).toMatchObject({ ok: true })
    // The copy from before the save is not left for a reader to render.
    expect(store.peekResource({ type: 'node--page', id: ID, prefix: 'en' })).toBeUndefined()
    expect(edits.get(key)).toMatchObject({ status: 'saved', pristine: { attributes: { title: 'Saved' } } })
  })

  // The first save's draft was closed and opened again, so the second save runs beside it. Which of the two Drupal wrote
  // last can't be told from the answers when the first one's comes last.
  it.each([
    ['in the order they were sent', ['Old', 'Newer'], 'Newer'],
    ['the other way round', ['Newer', 'Old'], undefined],
  ])('stores no older save over a newer one when two of an entity answer %s', async (_, order, held) => {
    const { edits, store } = setup()
    const start = (title: string) => {
      const written = deferred<unknown>()
      const key = edits.open(target, pristine, { prefix: 'en' })
      edits.edit(key, 'title', title)
      const saving = edits.save(key, { client: writer(() => written.promise) })
      return async () => {
        written.settle({ data: { data: { ...pristine, attributes: { title } } } })
        expect(await saving).toMatchObject({ ok: true })
      }
    }
    const old = start('Old')
    edits.close(draftKey(target))
    const answers: Record<string, () => Promise<void>> = { Old: old, Newer: start('Newer') }
    await answers[order[0]!]!()
    expect(store.peekResource({ type: 'node--page', id: ID, prefix: 'en' })?.attributes?.title).toBe(order[0])
    await answers[order[1]!]!()
    // No copy is left when the order is unknown, so the next read asks Drupal.
    expect(store.peekResource({ type: 'node--page', id: ID, prefix: 'en' })?.attributes?.title).toBe(held)
    // The draft that is open has its own save's answer either way.
    expect(edits.get(draftKey(target))).toMatchObject({ status: 'saved', dirty: [], pristine: { attributes: { title: 'Newer' } } })
  })

  it('leaves a draft that was closed and opened again while a save ran as it is, whatever that save answers', async () => {
    const { edits } = setup()
    const first = deferred<unknown>()
    const second = deferred<unknown>()
    const key = edits.open(target, pristine)
    edits.edit(key, 'title', 'Old')
    const old = edits.save(key, { client: writer(() => first.promise) })
    edits.close(key)
    expect(edits.open(target, pristine)).toBe(key)
    edits.edit(key, 'title', 'Newer')
    const newer = edits.save(key, { client: writer(() => second.promise) })
    const before = edits.get(key)!
    expect(before).toMatchObject({ status: 'saving', pending: { payload: { attributes: { title: 'Newer' } } } })

    first.settle({ data: { data: { ...pristine, attributes: { title: 'Old' } } } })
    expect(await old).toMatchObject({ ok: true })
    // The old save's answer is not this draft's: its pristine copy and its own write are untouched.
    expect(edits.get(key)).toBe(before)
    second.settle({ data: { data: { ...pristine, attributes: { title: 'Newer' } } } })
    expect(await newer).toMatchObject({ ok: true })
    expect(edits.get(key)).toMatchObject({ status: 'saved', dirty: [], pristine: { attributes: { title: 'Newer' } } })

    // The same for a save that fails, and for one that canSave() refuses.
    edits.addDestination(defineDruxtEditDestination({ name: 'review', canSave: () => first.promise.then(() => false), save: async () => {} }))
    for (const [destination, client] of [['jsonapi', writer(async () => { throw new Error('offline') })], ['review', undefined]] as const) {
      edits.close(key)
      edits.open(target, pristine, { destination })
      edits.edit(key, 'title', 'Old')
      const ended = edits.save(key, { client })
      edits.close(key)
      edits.open(target, pristine)
      const reopened = edits.get(key)
      expect((await ended).ok).toBe(false)
      expect(edits.get(key)).toBe(reopened)
    }
  })

  it('never sends in a batch a new entity that no editor holds when its turn comes, named or not', async () => {
    const { edits } = setup()
    const written = deferred<unknown>()
    const client = writer((payload) => (payload.id ? written.promise : Promise.resolve({ data: { data: { ...payload, id: 'created' } } })))
    const loose = edits.open({ type: 'node--page', local: 'loose' }, { type: 'node--page' })
    edits.edit(loose, 'title', 'Loose')
    expect(await edits.saveAll([loose], { client })).toEqual([{ ok: false, key: loose, errors: [], skipped: 'unheld' }])
    expect(client.createResource).not.toHaveBeenCalled()

    // Its last editor leaves while an earlier draft of the batch is written.
    const changed = edits.open(target, pristine)
    edits.edit(changed, 'title', 'Batch')
    const later = edits.open({ type: 'node--page', local: 'later' }, { type: 'node--page' })
    edits.edit(later, 'title', 'Later')
    edits.hold(later, 'form')
    const batch = edits.saveAll(undefined, { client })
    edits.release(later, 'form')
    written.settle({ data: { data: { ...pristine, attributes: { title: 'Batch' } } } })
    expect((await batch).map((outcome) => [outcome.key, outcome.ok, outcome.skipped])).toEqual([[changed, true, undefined], [later, false, 'unheld']])
    expect(client.createResource).toHaveBeenCalledTimes(1)

    // Held, it is saved.
    edits.hold(later, 'form')
    expect(await edits.saveAll([later], { client })).toMatchObject([{ ok: true }])
  })

  it('closes a draft, and every draft on a cache clear that asks for them, as a sign-in or sign-out does', () => {
    const { edits, store } = setup()
    const key = edits.open(target, pristine)
    edits.edit(key, 'title', 'Unsaved')
    store.clearCache()
    expect(edits.get(key)).toMatchObject({ dirty: ['title'] })
    store.clearCache({ drafts: true })
    expect(edits.drafts).toEqual({})
    const again = edits.open(target, pristine)
    edits.close(again)
    expect(edits.get(again)).toBeUndefined()
  })

  it('finds the draft an element\'s anchors name', () => {
    const { edits } = setup()
    const key = edits.open(target, pristine)
    edits.edit(key, 'title', 'Inline')
    const match = edits.fromAnchor({ entity: ID, type: 'node--page', langcode: 'en', field: 'title' })
    expect(match?.draft.key).toBe(key)
    expect(match?.field).toMatchObject({ id: 'title', value: 'Inline', dirty: true })
  })
})

describe('what the edit store never holds or serializes', () => {
  it('keeps drafts out of the store\'s state, so no unsaved edit reaches the page payload', () => {
    const { edits } = setup()
    const key = edits.open(target, pristine)
    edits.edit(key, 'title', 'Unsaved secret edit')
    expect(edits.get(key)).toBeDefined()
    expect(JSON.stringify(getActivePinia()!.state.value)).not.toContain('Unsaved secret edit')
  })

  it('drops links, meta and never-loaded relationships from a pristine resource, so no backend URL rides along', () => {
    const { edits } = setup()
    const key = edits.open(target, {
      ...pristine,
      links: { self: { href: 'https://drupal.internal/jsonapi/node/page/x' } },
      meta: { token: 'secret' },
      relationships: { uid: { data: { type: 'user--user', id: 'u1' }, links: { related: { href: 'https://drupal.internal/u1' } } }, tags: { links: { related: { href: 'https://drupal.internal/tags' } } } },
    } as DruxtEditResource)
    const draft = JSON.stringify(edits.get(key))
    expect(draft).not.toContain('drupal.internal')
    expect(draft).not.toContain('secret')
    expect(edits.get(key)!.pristine.relationships).toEqual({ uid: { data: { type: 'user--user', id: 'u1' } } })
  })

  it('holds no credential of the client it writes with, in the write in flight, the payload or the saved draft', async () => {
    const { edits, hooked } = setup()
    const written = deferred<unknown>()
    const client = { token: 'in-flight-secret-token', ...writer(() => written.promise) }
    const key = edits.open(target, pristine)
    edits.edit(key, 'title', 'Once')
    const saving = edits.save(key, { client })
    expect(JSON.stringify(edits.get(key))).not.toContain('in-flight-secret-token')
    written.settle({ data: { data: { ...pristine, attributes: { title: 'Once' } } } })
    await saving
    expect(JSON.stringify(edits.get(key))).not.toContain('in-flight-secret-token')
    expect(JSON.stringify(hooked)).not.toContain('in-flight-secret-token')
  })
})

// A draft's key is `open()`'s. Any other text names no draft, one named after a member every object inherits too.
describe.each(INHERITED_KEYS)('useDruxtEditStore() with the key %s', (key) => {
  let changed: () => string[]
  beforeEach(() => { changed = watchBuiltIns() })
  // What a failed test changed on a built-in is put back, so the next test starts clean.
  afterEach(() => { changed() })

  it('has no draft under it, and changes nothing for it', async () => {
    const { edits, hooked } = setup()
    const opened = edits.open(target, pristine)
    expect(edits.get(key)).toBeUndefined()
    expect(edits.errors(key)).toEqual([])
    edits.edit(key, 'title', 'Edited')
    edits.update(key, { attributes: { title: 'Edited' } })
    edits.setErrors(key, [{ status: '422', detail: 'Bad.' }])
    edits.start(key, 'title')
    edits.discard(key)
    expect(await edits.save(key)).toEqual({ ok: false, key, errors: [], skipped: 'missing' })
    expect(await edits.saveAll([key])).toEqual([{ ok: false, key, errors: [], skipped: 'missing' }])
    edits.close(key)
    expect(Object.keys(edits.drafts)).toEqual([opened])
    expect(Object.getPrototypeOf(edits.drafts)).toBe(Object.prototype)
    expect(edits.get(opened)).toMatchObject({ dirty: [], errors: {}, status: 'idle' })
    expect(hooked).toEqual([])
    expect(changed()).toEqual([])
  })
})

describe('useDruxtEditStore().open() on a draft that exists, with a destination named', () => {
  it('keeps the destination an editor names on opening it again, though it is the site\'s default then', () => {
    const { edits } = setup({ destination: 'review' })
    edits.addDestination(defineDruxtEditDestination({ name: 'review', save: vi.fn(async () => {}) }))
    const key = edits.open(target, pristine)
    edits.open(target, pristine, { destination: 'review' })
    expect(edits.get(key)!.destination).toBe('review')
  })

  it('saves to the destination named on opening it again, after the site\'s default changed', async () => {
    const { edits } = setup({ destination: 'review' })
    const review = vi.fn(async () => {})
    edits.addDestination(defineDruxtEditDestination({ name: 'review', save: review }))
    const key = edits.open(target, pristine)
    edits.open(target, pristine, { destination: 'review' })
    // The default changes while the draft is open, as a settings tier stored from Drupal changes it.
    ;(app.settings.editing as { destination: string }).destination = 'jsonapi'
    edits.edit(key, 'title', 'For review')
    const client = writer()
    await edits.save(key, { client })
    expect(client.createResource).not.toHaveBeenCalled()
    expect(review).toHaveBeenCalledTimes(1)
  })

  it('leaves the draft the same object when it is opened again with the destination it already has', () => {
    const { edits } = setup({ destination: 'review' })
    const key = edits.open(target, pristine, { destination: 'review', prefix: 'en' })
    const before = edits.get(key)
    edits.open(target, pristine, { destination: 'review', prefix: 'en' })
    expect(edits.get(key)).toBe(before)
  })
})

describe('useDruxtEditStore().saveAll() and a draft opened again while the batch waits', () => {
  it('leaves out a draft that was closed and opened again after the batch chose its key', async () => {
    const { edits } = setup()
    const written = deferred<unknown>()
    // The batch's own client, prefix and fields. The first draft's write waits.
    const client = writer((payload) => (payload.id === 'a' ? written.promise : Promise.resolve({ data: { data: payload } })))
    const a = edits.open({ type: 'node--page', id: 'a' }, { type: 'node--page', id: 'a', attributes: { title: 'A' } })
    const b = edits.open({ type: 'node--page', id: 'b' }, { type: 'node--page', id: 'b', attributes: { title: 'B', body: 'Body' } }, { prefix: 'en' })
    edits.edit(a, 'title', 'A2')
    edits.edit(b, 'title', 'B2')
    const batch = edits.saveAll(undefined, { client, prefix: 'es', fields: ['title'] })

    // While A is written, B's editor closes its draft. Another editor opens the entity again and changes it.
    edits.close(b)
    expect(edits.open({ type: 'node--page', id: 'b' }, { type: 'node--page', id: 'b', attributes: { title: 'B', body: 'Body' } }, { prefix: 'en' })).toBe(b)
    edits.edit(b, 'title', 'Typed after the batch began')
    const reopened = edits.get(b)

    written.settle({ data: { data: { type: 'node--page', id: 'a', attributes: { title: 'A2' } } } })
    const outcomes = await batch
    // The batch chose the draft that was closed. The one opened since is another draft, which no one asked it to send.
    expect(client.createResource.mock.calls.map(([payload, prefix]) => [payload.id, prefix, payload.attributes])).toEqual([['a', 'es', { title: 'A2' }]])
    expect(outcomes.map((outcome) => outcome.key)).toEqual([a])
    expect(edits.get(b)).toBe(reopened)
  })

  it('answers skipped: missing for a key it was given whose draft was closed and opened again meanwhile', async () => {
    const { edits } = setup()
    const written = deferred<unknown>()
    const client = writer((payload) => (payload.id === 'a' ? written.promise : Promise.resolve({ data: { data: payload } })))
    const a = edits.open({ type: 'node--page', id: 'a' }, { type: 'node--page', id: 'a', attributes: { title: 'A' } })
    const b = edits.open({ type: 'node--page', id: 'b' }, { type: 'node--page', id: 'b', attributes: { title: 'B' } })
    edits.edit(a, 'title', 'A2')
    edits.edit(b, 'title', 'B2')
    const batch = edits.saveAll([a, b], { client })
    edits.close(b)
    edits.open({ type: 'node--page', id: 'b' }, { type: 'node--page', id: 'b', attributes: { title: 'B' } })
    edits.edit(b, 'title', 'Typed after the batch began')
    written.settle({ data: { data: { type: 'node--page', id: 'a', attributes: { title: 'A2' } } } })
    expect((await batch).map((outcome) => [outcome.key, outcome.ok, outcome.skipped])).toEqual([[a, true, undefined], [b, false, 'missing']])
    expect(client.createResource).toHaveBeenCalledTimes(1)
  })

  it('answers skipped: missing for a key it was given that had no draft until an editor opened one meanwhile', async () => {
    const { edits } = setup()
    const written = deferred<unknown>()
    const client = writer((payload) => (payload.id === 'a' ? written.promise : Promise.resolve({ data: { data: payload } })))
    const a = edits.open({ type: 'node--page', id: 'a' }, { type: 'node--page', id: 'a', attributes: { title: 'A' } })
    const b = draftKey({ type: 'node--page', id: 'b' })
    edits.edit(a, 'title', 'A2')
    const batch = edits.saveAll([a, b], { client })
    expect(edits.open({ type: 'node--page', id: 'b' }, { type: 'node--page', id: 'b', attributes: { title: 'B' } })).toBe(b)
    edits.edit(b, 'title', 'Half typed')
    written.settle({ data: { data: { type: 'node--page', id: 'a', attributes: { title: 'A2' } } } })
    expect((await batch).map((outcome) => [outcome.key, outcome.ok, outcome.skipped])).toEqual([[a, true, undefined], [b, false, 'missing']])
    expect(client.createResource).toHaveBeenCalledTimes(1)
    expect(edits.get(b)).toMatchObject({ dirty: ['title'], status: 'idle' })
  })

  // The control, and what the README says: a draft changed in place while the batch waits is read again at its turn.
  it('sends a draft edited in place while the batch waits, with the edit', async () => {
    const { edits } = setup()
    const written = deferred<unknown>()
    const client = writer((payload) => (payload.id === 'a' ? written.promise : Promise.resolve({ data: { data: payload } })))
    const a = edits.open({ type: 'node--page', id: 'a' }, { type: 'node--page', id: 'a', attributes: { title: 'A' } })
    const b = edits.open({ type: 'node--page', id: 'b' }, { type: 'node--page', id: 'b', attributes: { title: 'B' } })
    edits.edit(a, 'title', 'A2')
    edits.edit(b, 'title', 'B2')
    const batch = edits.saveAll(undefined, { client })
    edits.edit(b, 'title', 'B3')
    written.settle({ data: { data: { type: 'node--page', id: 'a', attributes: { title: 'A2' } } } })
    expect((await batch).map((outcome) => [outcome.key, outcome.ok])).toEqual([[a, true], [b, true]])
    expect(client.createResource.mock.calls[1]![0].attributes).toEqual({ title: 'B3' })
  })
})

describe('useDruxtEditStore().release()', () => {
  it('answers whether another editor still shows the draft', () => {
    const { edits } = setup()
    const key = edits.open(target, pristine)
    edits.hold(key, 'first')
    edits.hold(key, 'second')
    expect(edits.release(key, 'first')).toBe(true)
    expect(edits.release(key, 'second')).toBe(false)
  })
})
