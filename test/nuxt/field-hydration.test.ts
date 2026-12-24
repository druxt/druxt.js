import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { createSSRApp, defineComponent, h } from 'vue'
import type { Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { clearNuxtData, useNuxtApp, useRuntimeConfig } from '#imports'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtSchemaStore } from '@druxt/schema/runtime'
import type { DruxtFieldSchema } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { drupal, index, individual, json, USER_UUID, userResource } from '../unit/fake-drupal'
import { settle } from './helpers'

enableAutoUnmount(afterEach)

const schema = {
  id: 'uid',
  description: '',
  label: { text: 'Author', position: 'above' },
  required: false,
  type: 'entity_reference_label',
  weight: 0,
  thirdPartySettings: {},
  settings: { config: {}, display: { link: false } },
  config: { entityType: 'node', bundle: 'page', mode: 'default', schemaType: 'view', filter: [], href: '' },
} as unknown as DruxtFieldSchema

// A user Drupal denies.
const DENIED = 'b0b0b0b0-0000-4000-8000-0000000000ff'

const Field = defineComponent({
  setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema, relationship: true, modelValue: { data: { type: 'user--user', id: USER_UUID } } })]),
})

/**
 * The field rendered to HTML, fragment anchors included, from the data a first run left in the payload, as the server
 * and a hydrating browser each render it. Rendering from the payload is what hydration does: no module fetches.
 *
 * @param data - The payload's data.
 * @param root - The component to render.
 * @param errors - The payload's errors.
 */
const render = async (data: Record<string, unknown>, root: Component = Field, errors: Record<string, unknown> = {}): Promise<string> => {
  const nuxtApp = useNuxtApp()
  Object.assign(nuxtApp.payload.data, data)
  Object.assign(nuxtApp.payload._errors, errors)
  const app = createSSRApp(root)
  Object.assign(app._context.provides, nuxtApp.vueApp._context.provides)
  Object.assign(app._context.components, nuxtApp.vueApp._context.components)
  app.config.globalProperties = nuxtApp.vueApp.config.globalProperties
  ;(app as unknown as { $nuxt: unknown }).$nuxt = nuxtApp
  nuxtApp.isHydrating = true
  try {
    // Not inside runWithContext(): Vue's inject() would then read the Nuxt app's provides, not this app's.
    return await renderToString(app)
  } finally {
    nuxtApp.isHydrating = false
  }
}

beforeAll(() => {
  const app = useNuxtApp().vueApp
  app.component('DruxtEntity', DruxtEntityComponent)
  app.component('DruxtField', DruxtFieldComponent)
})

beforeEach(() => {
  clearNuxtData()
  useDruxtStore().clearCache()
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
  })
  vi.stubGlobal('fetch', drupal({
    'GET /jsonapi': index('', ['user--user']),
    [`GET /jsonapi/user/user/${USER_UUID}`]: individual(userResource),
    [`GET /jsonapi/user/user/${DENIED}`]: () => json({ errors: [{ status: '403', title: 'Forbidden' }] }, 403),
  }).fetch)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('DruxtField, server and browser', () => {
  // A reference field on a page: on the server, the referenced entity is not in the store when the field renders, and
  // a nested DruxtEntity loads it. The browser hydrates with the store the server sent, which holds it by then.
  it('renders a reference label the same tree, anchors included, whether or not the store holds the entity', async () => {
    // The first run, as on the server. A second DruxtEntity of the same user keeps the nested entity's data, as the
    // server's payload carries it.
    const first = await mountSuspended(defineComponent({
      setup: () => () => [h(Field), h(DruxtEntityComponent as Component, { type: 'user--user', uuid: USER_UUID }, { default: () => 'kept' })],
    }))
    await settle(() => expect(first.find('div.druxt-field__item').text()).toBe('Druxt'))
    const data = { ...useNuxtApp().payload.data }
    first.unmount()

    // The browser: the store holds the user, restored from the server's state.
    const browser = await render(data)
    // A second browser, its store emptied and refilled from the payload: a nested entity holds its entity by
    // reference into the store, which the payload carries once.
    const stored = JSON.parse(JSON.stringify({ druxt: useDruxtStore().$state, druxtSchema: useDruxtSchemaStore().$state }))
    useDruxtStore().clearCache()
    useDruxtStore().$patch(stored.druxt)
    useDruxtSchemaStore().$patch(stored.druxtSchema)
    // The second pass reads the stores alone: any request would mean the payload fell short.
    const refused = vi.fn(async () => { throw new Error('A hydrating render made a request.') })
    vi.stubGlobal('fetch', refused)
    const server = await render(data)

    expect(refused).not.toHaveBeenCalled()
    expect(browser).toBe(server)
    expect(server).toBe('<main><!--[-->'
      + '<span class="druxt-field__label druxt-field__label--above druxt-field__label--uid">Author</span>'
      + '<!--[--><!--[--><div class="druxt-field__item druxt-field__item--reference-label druxt-field__item--entity-reference-label druxt-field__item--uid" data-druxt-field="uid">Druxt</div><!--]--><!--]-->'
      + '<!--]--></main>')
  })

  it('renders a multi-value field\'s list the same tree on both sides, one list item per item', async () => {
    const listed = { ...schema, cardinality: -1 } as DruxtFieldSchema
    const value = { data: [{ type: 'user--user', id: USER_UUID }, { type: 'user--user', id: USER_UUID }] }
    const List = defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema: listed, relationship: true, modelValue: value })]) })
    const first = await mountSuspended(defineComponent({
      setup: () => () => [h(List), h(DruxtEntityComponent as Component, { type: 'user--user', uuid: USER_UUID }, { default: () => 'kept' })],
    }))
    await settle(() => expect(first.findAll('li.druxt-field__item').map((item) => item.text())).toEqual(['Druxt', 'Druxt']))
    const data = { ...useNuxtApp().payload.data }
    first.unmount()

    const browser = await render(data, List)
    const stored = JSON.parse(JSON.stringify({ druxt: useDruxtStore().$state, druxtSchema: useDruxtSchemaStore().$state }))
    useDruxtStore().clearCache()
    useDruxtStore().$patch(stored.druxt)
    useDruxtSchemaStore().$patch(stored.druxtSchema)
    // The second pass reads the stores alone: any request would mean the payload fell short.
    const refused = vi.fn(async () => { throw new Error('A hydrating render made a request.') })
    vi.stubGlobal('fetch', refused)
    const server = await render(data, List)

    expect(refused).not.toHaveBeenCalled()
    expect(browser).toBe(server)
    // The nested entity renders the list item, so a denied entity leaves none.
    const item = (delta: number) => `<!--[--><!--[--><li class="druxt-field__item druxt-field__item--reference-label druxt-field__item--entity-reference-label druxt-field__item--uid druxt-field__item--multiple" data-druxt-field="uid" data-druxt-delta="${delta}">Druxt</li><!--]--><!--]-->`
    expect(server).toBe('<main><!--[-->'
      + '<span class="druxt-field__label druxt-field__label--above druxt-field__label--uid">Author</span>'
      + `<ul class="druxt-field__items druxt-field__items--uid">${item(0)}${item(1)}</ul>`
      + '<!--]--></main>')
  })

  it('renders time ago text from the server\'s time when it hydrates, not the browser\'s', async () => {
    const ago = { ...schema, id: 'created', type: 'timestamp_ago', label: { text: null, position: 'hidden' }, settings: { config: {}, display: { past_format: '@interval ago', future_format: '@interval hence', granularity: 2 } } } as unknown as DruxtFieldSchema
    const Ago = defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema: ago, modelValue: '2021-10-25T00:48:44+00:00' })]) })
    vi.useFakeTimers({ toFake: ['Date'] })

    // The server renders three days after the date.
    vi.setSystemTime(new Date('2021-10-28T00:48:44Z'))
    const first = await mountSuspended(Ago)
    await settle(() => expect(first.find('time').text()).toBe('3 days ago'))
    const data = { ...useNuxtApp().payload.data }
    first.unmount()
    const server = await render(data, Ago)

    // The browser hydrates a month later, and renders the server's text.
    vi.setSystemTime(new Date('2021-11-28T00:48:44Z'))
    const browser = await render(data, Ago)
    expect(browser).toBe(server)
    expect(server).toBe('<main><!--[--><div class="druxt-field__item druxt-field__item--datetime druxt-field__item--timestamp-ago druxt-field__item--created" data-druxt-field="created"><time datetime="2021-10-25T00:48:44+00:00">3 days ago</time></div><!--]--></main>')
  })

  it('renders a reference label Drupal denies the same, nothing in its place, from the restored payload', async () => {
    const Denied = defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema, relationship: true, modelValue: { data: { type: 'user--user', id: DENIED } } })]) })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const first = await mountSuspended(Denied)
    await settle(() => expect(Object.values(useNuxtApp().payload._errors).some(Boolean)).toBe(true))
    const data = { ...useNuxtApp().payload.data }
    const errors = { ...useNuxtApp().payload._errors }
    first.unmount()

    const server = await render(data, Denied, errors)
    const browser = await render(data, Denied, errors)
    expect(browser).toBe(server)
    expect(server).toBe('<main><!--[-->'
      + '<span class="druxt-field__label druxt-field__label--above druxt-field__label--uid">Author</span>'
      + '<!--[--><!--druxt--><!--]-->'
      + '<!--]--></main>')
  })

  it('renders the server\'s date and language text when it hydrates, whatever the browser\'s Intl data and store', async () => {
    const field = (id: string, type: string, display: Record<string, unknown>) => ({ ...schema, id, type, label: { text: null, position: 'hidden' }, settings: { config: {}, display } }) as unknown as DruxtFieldSchema
    const Texts = defineComponent({
      setup: () => () => h('main', [
        h(DruxtFieldComponent as Component, { schema: field('created', 'timestamp', { date_format: 'medium', timezone: 'UTC' }), modelValue: '2021-10-25T00:48:44+00:00' }),
        h(DruxtFieldComponent as Component, { schema: field('langcode', 'language', { native_language: false }), modelValue: 'es' }),
      ]),
    })
    useDruxtStore().addResource({ resource: { data: { type: 'configurable_language--configurable_language', id: 'lang-es', attributes: { drupal_internal__id: 'es', label: 'Spanish (Drupal)' } } as never } })
    const first = await mountSuspended(Texts)
    await settle(() => expect(first.find('time').exists()).toBe(true))
    const data = { ...useNuxtApp().payload.data }
    first.unmount()
    const server = await render(data, Texts)

    // The browser: other Intl data, as another ICU version writes, and a store without the language.
    useDruxtStore().clearCache()
    // `format` is a getter on the prototype, which the types declare as a method.
    vi.spyOn(Intl.DateTimeFormat.prototype as unknown as { format: unknown }, 'format', 'get').mockReturnValue(() => 'browser text')
    vi.spyOn(Intl.DisplayNames.prototype, 'of').mockReturnValue('browser name')
    const browser = await render(data, Texts)
    expect(browser).toBe(server)
    expect(server).toBe('<main>'
      + '<!--[--><div class="druxt-field__item druxt-field__item--datetime druxt-field__item--timestamp druxt-field__item--created" data-druxt-field="created"><time datetime="2021-10-25T00:48:44+00:00">Oct 25, 2021, 12:48 AM</time></div><!--]-->'
      + '<!--[--><div class="druxt-field__item druxt-field__item--string druxt-field__item--language druxt-field__item--langcode" data-druxt-field="langcode">Spanish (Drupal)</div><!--]-->'
      + '</main>')
  })

  it('renders a reference field\'s nested entity without an empty style attribute, on both sides', async () => {
    const reference = { ...schema, type: 'entity_reference_entity_view', settings: { config: {}, display: { view_mode: 'default' } } } as unknown as DruxtFieldSchema
    const Reference = defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema: reference, relationship: true, modelValue: { data: { type: 'user--user', id: USER_UUID } } })]) })
    const first = await mountSuspended(Reference)
    await settle(() => expect(first.find('.druxt-field__item--reference').exists()).toBe(true))
    expect(first.find('main').element.innerHTML).not.toContain('style=')
    const data = { ...useNuxtApp().payload.data }
    first.unmount()
    const server = await render(data, Reference)
    expect(server).toContain('druxt-field__item--entity-reference-entity-view')
    expect(server).not.toMatch(/style=""/)
  })

  // The item's element is the nested entity's own, so the one Drupal denies leaves no list item on either side.
  it('renders a list of referenced entities the same on both sides, with no item for one Drupal denies', async () => {
    const reference = { ...schema, type: 'entity_reference_entity_view', cardinality: -1, settings: { config: {}, display: { view_mode: 'default' } } } as unknown as DruxtFieldSchema
    const value = { data: [{ type: 'user--user', id: USER_UUID }, { type: 'user--user', id: DENIED }] }
    const References = defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema: reference, relationship: true, modelValue: value })]) })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const first = await mountSuspended(References)
    await settle(() => expect(first.find('li.druxt-field__item--reference').exists()).toBe(true))
    await settle(() => expect(Object.values(useNuxtApp().payload._errors).some(Boolean)).toBe(true))
    expect(first.findAll('li')).toHaveLength(1)
    const data = { ...useNuxtApp().payload.data }
    const errors = { ...useNuxtApp().payload._errors }
    first.unmount()

    const server = await render(data, References, errors)
    const browser = await render(data, References, errors)
    expect(browser).toBe(server)
    expect(server.match(/<li/g)).toHaveLength(1)
    expect(server).toContain('<li class="druxt-field__item druxt-field__item--reference druxt-field__item--entity-reference-entity-view druxt-field__item--uid druxt-field__item--multiple" data-druxt-field="uid" data-druxt-delta="0">')
  })

  // The inline image's URL is resolved in the render, from the config both sides read, so the server's markup and the
  // browser's match byte for byte.
  it('renders processed text with an inline image the same on the server and in the browser', async () => {
    const druxt = useRuntimeConfig().public.druxt as Record<string, unknown>
    const text = { ...schema, id: 'body', type: 'text_default', label: { text: 'Body', position: 'hidden' }, settings: { config: {}, display: {} } } as unknown as DruxtFieldSchema
    const body = { value: '', processed: '<p><img src="/sites/default/files/inline-images/logo.png" alt="Logo"></p>', summary: '' }
    const Text = defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema: text, modelValue: body })]) })
    try {
      for (const proxy of [{ api: true, files: true }, { api: true, files: false }]) {
        druxt.proxy = proxy
        const browser = await mountSuspended(Text)
        await settle(() => expect(browser.find('div.druxt-field__item').exists()).toBe(true))
        const markup = browser.find('div.druxt-field__item').element.outerHTML
        browser.unmount()
        const server = await render({}, Text)
        expect(server).toContain(markup)
        expect(markup).toContain(proxy.files ? 'src="/sites/default/files/inline-images/logo.png"' : 'src="https://drupal.test/sites/default/files/inline-images/logo.png"')
      }
    } finally {
      druxt.proxy = { api: false }
    }
  })
})
