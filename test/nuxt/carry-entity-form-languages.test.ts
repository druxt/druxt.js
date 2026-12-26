import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import type { Component } from 'vue'
import { useNuxtApp } from '#imports'
import { useDruxtEditStore } from '@druxt/core/edit-store'
import { useDruxtStore } from '@druxt/core/store'
import type { Schema } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtEntityFormComponent from '../../packages/entity/src/runtime/components/DruxtEntityForm'
import DruxtEntityFormButtonsComponent from '../../packages/entity/src/runtime/components/DruxtEntityFormButtons'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { drupal, index, individual, json, PAGE_UUID, pageNode } from '../unit/fake-drupal'
import type { Call, FakeResource } from '../unit/fake-drupal'
import { settle } from './helpers'

// What 0.26.0 fixed for a form whose language changes around a save, a load or a reset, checked against the 2.x form.
// Each language's edits are a draft of their own, and a save's answer goes to the draft that was saved.

enableAutoUnmount(afterEach)

const SECOND_UUID = 'b0b0b0b0-0000-4000-8000-000000000021'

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

/** A page with its own id, title and language. */
const pageOf = (id: string, title: string, langcode = 'en'): FakeResource => ({ ...pageNode, id, attributes: { ...pageNode.attributes, title, langcode } })
const english = pageOf(PAGE_UUID, 'About Druxt')
const spanish = pageOf(PAGE_UUID, 'Acerca de Druxt', 'es')
const second = pageOf(SECOND_UUID, 'Second page')

type Reply = Parameters<typeof drupal>[0][string]
const answer = (resource: FakeResource, call: Call) => (individual(resource) as (call: Call) => Response)(call)

/** A reply a test can hold, and let go later. While it is not held, it answers at once. */
const holdable = (reply: (call: Call) => Response) => {
  let holding = false
  const waiting: Array<() => void> = []
  return {
    reply: (async (call: Call) => {
      if (holding) await new Promise<void>((resolve) => waiting.push(resolve))
      return reply(call)
    }) as unknown as Reply,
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

const sent = (call?: Call) => JSON.parse(String(call?.body)) as { data: { id?: string, attributes?: Record<string, unknown> } }
/** A save's answer: the resource with the fields that were sent. */
const saved = (resource: FakeResource) => (call: Call) => json({ data: { ...resource, attributes: { ...resource.attributes, ...sent(call).data.attributes } } })

let calls: Call[]
// The English and Spanish reads, the second page's Spanish read and the English save, each of which a test can hold.
let reads: { en: ReturnType<typeof holdable>, es: ReturnType<typeof holdable>, other: ReturnType<typeof holdable> }
let save: ReturnType<typeof holdable>
const writes = () => calls.filter((call) => call.method === 'POST' || call.method === 'PATCH')
const readsOf = (path: string) => calls.filter((call) => call.method === 'GET' && call.url.includes(path)).length
const site = () => {
  reads = {
    en: holdable((call) => answer(english, call)),
    es: holdable((call) => answer(spanish, call)),
    other: holdable((call) => answer(pageOf(SECOND_UUID, 'Acerca de Umami', 'es'), call)),
  }
  save = holdable(saved(english))
  const fake = drupal({
    'GET /jsonapi': index('', ['node--page', 'user--user']),
    'GET /es/jsonapi': index('/es', ['node--page', 'user--user']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: reads.en.reply,
    [`GET /es/jsonapi/node/page/${PAGE_UUID}`]: reads.es.reply,
    [`GET /jsonapi/node/page/${SECOND_UUID}`]: individual(second) as Reply,
    [`GET /es/jsonapi/node/page/${SECOND_UUID}`]: reads.other.reply,
    [`PATCH /jsonapi/node/page/${PAGE_UUID}`]: save.reply,
    [`PATCH /es/jsonapi/node/page/${PAGE_UUID}`]: saved(spanish) as unknown as Reply,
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
    if (id !== pageForm.id) throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
    return pageForm
  })
  site()
})

afterEach(() => {
  for (const held of [reads.en, reads.es, reads.other, save]) held.release()
  vi.restoreAllMocks()
})

/** Mounts the page's form in a parent that can change its language and its uuid. */
const mountForm = async () => {
  const Form = defineComponent({ ...DruxtEntityFormComponent, components: {} }) as Component
  const props = ref<Record<string, unknown>>({ type: 'node--page', uuid: PAGE_UUID })
  const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Form, props.value)]) }), { attachTo: document.body })
  await settle(() => expect(title(wrapper)).toBe('About Druxt'))
  return { wrapper, props }
}

const title = (wrapper: VueWrapper) => (wrapper.find('.druxt-form__widget--string input').element as HTMLInputElement | undefined)?.value
const typeTitle = (wrapper: VueWrapper, text: string) => wrapper.find('.druxt-form__widget--string input').setValue(text)
const status = (wrapper: VueWrapper) => wrapper.find('form [role="status"]').text()
const storedTitle = (prefix?: string) => useDruxtStore().peekResource({ type: 'node--page', id: PAGE_UUID, prefix })?.attributes?.title
/** The fields the drafts hold unsaved edits of. */
const unsaved = () => useDruxtEditStore().dirty.flatMap((draft) => draft.dirty)
const inSpanish = (props: { value: Record<string, unknown> }) => {
  props.value = { ...props.value, langcode: 'es' }
}
const inEnglish = (props: { value: Record<string, unknown> }) => {
  props.value = { type: props.value.type, uuid: props.value.uuid }
}

describe('a form whose language changes while it saves', () => {
  it('keeps the save\'s answer in the language it saved, and shows it with no unsaved edits when that language comes back', async () => {
    const { wrapper, props } = await mountForm()
    await typeTitle(wrapper, 'Saved')
    save.hold()
    void wrapper.find('form').trigger('submit')
    await save.hit()

    inSpanish(props)
    await settle(() => expect(title(wrapper)).toBe('Acerca de Druxt'))
    save.release()
    await settle(() => expect(storedTitle()).toBe('Saved'))
    await settle()
    // The answer went to the English copy alone, and the form still shows the Spanish one.
    expect(storedTitle('es')).toBe('Acerca de Druxt')
    expect(title(wrapper)).toBe('Acerca de Druxt')
    expect(writes().map((call) => call.url)).toEqual([expect.stringContaining(`/jsonapi/node/page/${PAGE_UUID}`)])
    expect(writes()[0]!.url).not.toContain('/es/')

    // The saved language shows what was saved, and not the edit before it as an unsaved one.
    inEnglish(props)
    await settle(() => expect(title(wrapper)).toBe('Saved'))
    expect(status(wrapper)).toBe('')
  })

  it('keeps an edit made while the save was out when the language changes and comes back', async () => {
    const { wrapper, props } = await mountForm()
    await typeTitle(wrapper, 'Saved')
    save.hold()
    void wrapper.find('form').trigger('submit')
    await save.hit()
    await typeTitle(wrapper, 'Edited during the save')

    inSpanish(props)
    await settle(() => expect(title(wrapper)).toBe('Acerca de Druxt'))
    save.release()
    await settle(() => expect(storedTitle()).toBe('Saved'))

    inEnglish(props)
    await settle(() => expect(title(wrapper)).toBe('Edited during the save'))
    expect(status(wrapper)).toBe('Unsaved changes')
    // The next save sends the edit.
    await wrapper.find('form').trigger('submit')
    await settle(() => expect(writes()).toHaveLength(2))
    expect(sent(writes()[1]).data.attributes).toEqual({ title: 'Edited during the save' })
  })

  it('keeps an edit made while the save was out when its language is chosen again before the save answers', async () => {
    const { wrapper, props } = await mountForm()
    await typeTitle(wrapper, 'Saved')
    save.hold()
    void wrapper.find('form').trigger('submit')
    await save.hit()
    await typeTitle(wrapper, 'Edited during the save')

    inSpanish(props)
    await settle(() => expect(title(wrapper)).toBe('Acerca de Druxt'))
    inEnglish(props)
    await settle(() => expect(title(wrapper)).toBe('Edited during the save'))
    save.release()
    await settle(() => expect(storedTitle()).toBe('Saved'))
    await settle()

    // The form shows the edit over the saved entity, and its draft still has it to send.
    expect(title(wrapper)).toBe('Edited during the save')
    expect(unsaved()).toEqual(['title'])
    expect(storedTitle('es')).toBe('Acerca de Druxt')
  })

  it('keeps a field emptied while the save was out emptied, over the saved value', async () => {
    const { wrapper } = await mountForm()
    await typeTitle(wrapper, 'Saved')
    save.hold()
    void wrapper.find('form').trigger('submit')
    await save.hit()
    await typeTitle(wrapper, '')
    save.release()
    await settle(() => expect(storedTitle()).toBe('Saved'))
    await settle()

    expect(title(wrapper)).toBe('')
    expect(unsaved()).toEqual(['title'])
  })

  it('shows the saved entity, with no unsaved edits, when the save answers after the form left its language and came back', async () => {
    const { wrapper, props } = await mountForm()
    await typeTitle(wrapper, 'Saved')
    save.hold()
    void wrapper.find('form').trigger('submit')
    await save.hit()

    inSpanish(props)
    await settle(() => expect(title(wrapper)).toBe('Acerca de Druxt'))
    inEnglish(props)
    await settle(() => expect(title(wrapper)).toBe('Saved'))
    save.release()
    await settle(() => expect(storedTitle()).toBe('Saved'))
    await settle()

    // The form shows English as saved. The Spanish copy it showed meanwhile took none of the answer.
    expect(title(wrapper)).toBe('Saved')
    expect(wrapper.find('form').attributes('data-druxt-langcode')).toBe('en')
    expect(status(wrapper)).not.toBe('Unsaved changes')
    expect(storedTitle('es')).toBe('Acerca de Druxt')
    expect(writes()).toHaveLength(1)
  })
})

describe('a form whose next language is still loading', () => {
  it('resets nothing and sends nothing until that language has loaded', async () => {
    const { wrapper, props } = await mountForm()
    reads.es.hold()
    inSpanish(props)
    await reads.es.hit()

    await wrapper.find('form').trigger('reset')
    await wrapper.find('form').trigger('submit')
    await settle()
    expect(writes()).toEqual([])

    reads.es.release()
    await settle(() => expect(title(wrapper)).toBe('Acerca de Druxt'))
    expect(writes()).toEqual([])
  })

  it('sends nothing when the uuid changed away and back while the language changed, until this language\'s copy loads', async () => {
    const { wrapper, props } = await mountForm()
    reads.es.hold()
    reads.other.hold()
    // The language changes while another entity loads, so the form still shows the first entity in English.
    props.value = { type: 'node--page', uuid: SECOND_UUID, langcode: 'es' }
    await reads.other.hit()
    props.value = { type: 'node--page', uuid: PAGE_UUID, langcode: 'es' }
    await reads.es.hit()

    // A save now would send English values to the Spanish translation.
    await wrapper.find('form').trigger('submit')
    await settle()
    expect(writes()).toEqual([])

    reads.es.release()
    reads.other.release()
    await settle(() => expect(title(wrapper)).toBe('Acerca de Druxt'))
    expect(wrapper.find('form').attributes('data-druxt-langcode')).toBe('es')
  })

  it('keeps what is typed meanwhile out of the edits of the language it left', async () => {
    const { wrapper, props } = await mountForm()
    await typeTitle(wrapper, 'English edit')
    reads.es.hold()
    inSpanish(props)
    await reads.es.hit()
    await typeTitle(wrapper, 'Typed while loading')
    reads.es.release()
    await settle(() => expect(title(wrapper)).toBe('Acerca de Druxt'))

    inEnglish(props)
    await settle(() => expect(title(wrapper)).toBe('English edit'))
  })

  it('keeps the language it left, with its edits, when the form goes back before the other has loaded', async () => {
    const { wrapper, props } = await mountForm()
    await typeTitle(wrapper, 'English edit')
    reads.es.hold()
    inSpanish(props)
    await reads.es.hit()
    inEnglish(props)
    await settle()
    reads.es.release()
    await settle()

    expect(title(wrapper)).toBe('English edit')
    expect(wrapper.find('form').attributes('data-druxt-langcode')).toBe('en')
    expect(status(wrapper)).toBe('Unsaved changes')
  })

  it('reads the entity once for a change of language', async () => {
    const { wrapper, props } = await mountForm()
    inSpanish(props)
    await settle(() => expect(title(wrapper)).toBe('Acerca de Druxt'))
    await settle()
    expect(readsOf(`/es/jsonapi/node/page/${PAGE_UUID}`)).toBe(1)
  })
})
