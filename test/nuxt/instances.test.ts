// What must hold however many component instances a module renders: written before DruxtWrapper was skipped for a
// module with nothing to wrap, and passing before and after.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { createSSRApp, defineComponent, h, provide, resolveComponent } from 'vue'
import type { Component } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { clearNuxtData, useNuxtApp } from '#imports'
import { DRUXT_QUIET, druxtModuleEmits, druxtModuleProps, useDruxtModule, useDruxtModuleContext } from '@druxt/core/runtime'
import type { DruxtDevtoolsChannel } from '@druxt/devtools'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtSchemaStore } from '@druxt/schema/runtime'
import type { DruxtFieldSchema, Schema } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { drupal, index, individual, PAGE_UUID, umamiPageNode, USER_UUID, userResource } from '../unit/fake-drupal'
import { nest, settle } from './helpers'
import pageView from '../__fixtures__/schemas/node--page--default--view.json'

enableAutoUnmount(afterEach)

const view = pageView as unknown as Schema
const body = { config: view.config, ...view.fields[0] } as unknown as DruxtFieldSchema

/** A component of the module's own, so a wrapper registered for one test answers no other. */
const withComponents = (module: Component, components: Record<string, Component>) => nest(defineComponent({ ...(module as object), components }) as Component)

/** A site wrapper that renders its name, its props' keys and the default slot. */
const named = (name: string, props: string[] = []): Component => defineComponent({
  props,
  setup: (p: Record<string, unknown>, { slots }) => () => h('section', { 'data-wrapper': name }, [h('i', Object.keys(p).filter((key) => p[key] !== undefined).join(',')), slots.default?.()]),
})

const druxtDevtools = (): DruxtDevtoolsChannel => (useNuxtApp().$druxtDevtools as { channel: DruxtDevtoolsChannel }).channel

// A module of a third party's, built on useDruxtModule() alone.
const ThirdParty = defineComponent({
  name: 'DruxtThirdParty',
  props: { ...druxtModuleProps, kind: { type: String, default: 'card' } },
  emits: [...druxtModuleEmits],
  setup: (props) => useDruxtModule(props, {
    componentOptions: () => [[props.kind, 'full'], ['default']],
    propsData: () => ({ title: 'Third' }),
    slots: () => ({ default: () => [h('b', 'third')], extra: (attrs) => [h('u', JSON.stringify(attrs || {}))] }),
  }),
})

beforeAll(() => {
  const app = useNuxtApp().vueApp
  app.component('DruxtEntity', DruxtEntityComponent)
  app.component('DruxtField', DruxtFieldComponent)
})

beforeEach(() => {
  clearNuxtData()
  useDruxtStore().clearCache()
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    if (id.startsWith('node--page--')) return view
    throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
  })
  vi.stubGlobal('fetch', drupal({
    'GET /jsonapi': index('', ['node--page', 'user--user']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(umamiPageNode),
    [`GET /jsonapi/user/user/${USER_UUID}`]: individual(userResource),
  }).fetch)
})

afterEach(() => vi.restoreAllMocks())

describe('a site wrapper', () => {
  const cases: Array<[string, Component, Record<string, unknown>, string[]]> = [
    ['DruxtEntity', DruxtEntityComponent as Component, { type: 'node--page', uuid: PAGE_UUID }, ['DruxtEntityNodePageDefaultView', 'DruxtEntityNodeDefaultView', 'DruxtEntityNodePageDefault', 'DruxtEntityNodeDefault', 'DruxtEntityNodePage', 'DruxtEntityNode', 'DruxtEntityDefault']],
    ['DruxtField', DruxtFieldComponent as Component, { schema: body, modelValue: umamiPageNode.attributes!.field_body }, ['DruxtFieldTextDefaultFieldBodyView', 'DruxtFieldTextDefaultFieldBody', 'DruxtFieldTextDefaultView', 'DruxtFieldDefaultView', 'DruxtFieldTextDefault', 'DruxtFieldDefault']],
    ['DruxtThirdParty', ThirdParty, {}, ['DruxtThirdPartyCardFull', 'DruxtThirdPartyCard', 'DruxtThirdPartyDefault']],
  ]

  it.each(cases)('of %s resolves by each of its candidate names, and replaces the default', async (_name, module, props, names) => {
    for (const name of names) {
      const wrapper = await mountSuspended(withComponents(module, { [name]: named(name) }), { props })
      await settle(() => expect(wrapper.find('section').attributes('data-wrapper')).toBe(name))
      wrapper.unmount()
    }
  })

  it.each(cases)('of %s resolves most specific first', async (_name, module, props, names) => {
    const wrapper = await mountSuspended(withComponents(module, { [names.at(-1)!]: named('last'), [names[1]!]: named('second'), [names[0]!]: named('first') }), { props })
    await settle(() => expect(wrapper.find('section').attributes('data-wrapper')).toBe('first'))
  })

  it('with one root receives the module\'s classes, and one with several roots puts them where it binds them', async () => {
    const one = await mountSuspended(withComponents(DruxtEntityComponent as Component, { DruxtEntityNodePage: named('one') }), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(one.find('section').exists()).toBe(true))
    expect(one.find('section').classes()).toEqual(['druxt-entity', 'druxt-entity--default', 'druxt-entity--node--page'])

    const Several = defineComponent({ inheritAttrs: false, setup: (_props, { attrs, slots }) => () => [h('h2', { class: attrs.class }, 'Title'), h('div', { class: 'rest' }, slots.default?.())] })
    const several = await mountSuspended(withComponents(DruxtEntityComponent as Component, { DruxtEntityNodePage: Several }), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(several.find('h2').exists()).toBe(true))
    expect(several.find('h2').classes()).toEqual(['druxt-entity', 'druxt-entity--default', 'druxt-entity--node--page'])
    expect(several.find('div.rest').classes()).toEqual(['rest'])
  })

  it('receives the propsData it declares, the slots and their scoped props, unchanged', async () => {
    const seen: Array<{ props: Record<string, unknown>, slots: string[] }> = []
    const Recording = defineComponent({
      props: ['title', 'langcode', 'modelValue'],
      setup(p, { slots }) {
        const module = useDruxtModuleContext()
        return () => {
          seen.push({ props: { ...p }, slots: Object.keys(slots) })
          expect(module!.propsData.value).toMatchObject({ title: 'Third' })
          return h('section', [slots.default?.(), slots.extra?.({ given: 1 })])
        }
      },
    })
    const wrapper = await mountSuspended(withComponents(ThirdParty, { DruxtThirdPartyDefault: Recording }))
    await settle(() => expect(wrapper.find('section').exists()).toBe(true))
    expect(seen.at(-1)).toEqual({ props: { title: 'Third', langcode: undefined, modelValue: undefined }, slots: ['default', 'extra'] })
    expect(wrapper.find('section').html()).toBe('<section><b>third</b><u>{"given":1}</u></section>')
  })
})

describe('a module without a site wrapper', () => {
  it('renders its default output with no element of its own, and an element only for what the site sets on it', async () => {
    const field = (attrs: Record<string, unknown> = {}) => defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema: body, modelValue: umamiPageNode.attributes!.field_body, ...attrs })]) })
    const plain = await mountSuspended(field())
    await settle(() => expect(plain.find('.druxt-field__item').exists()).toBe(true))
    expect(plain.find('main').element.innerHTML).toBe('<div class="druxt-field__item druxt-field__item--text druxt-field__item--text-default druxt-field__item--field-body" data-druxt-field="field_body"><p>Druxt renders Drupal.</p></div>')

    const classed = await mountSuspended(field({ class: 'site', id: 'body', 'data-site': 'yes' }))
    await settle(() => expect(classed.find('.druxt-field__item').exists()).toBe(true))
    expect(classed.find('main').element.innerHTML).toBe('<div id="body" class="site"><div data-site="yes" class="druxt-field__item druxt-field__item--text druxt-field__item--text-default druxt-field__item--field-body" data-druxt-field="field_body"><p>Druxt renders Drupal.</p></div></div>')
  })

  it('renders no DruxtWrapper instance when there is nothing to wrap, and one for what the site sets', async () => {
    const field = (attrs: Record<string, unknown> = {}) => defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema: body, modelValue: umamiPageNode.attributes!.field_body, ...attrs })]) })
    const plain = await mountSuspended(field())
    await settle(() => expect(plain.find('.druxt-field__item').exists()).toBe(true))
    expect(plain.findComponent({ name: 'DruxtWrapper' }).exists()).toBe(false)
    const classed = await mountSuspended(field({ class: 'site' }))
    await settle(() => expect(classed.find('.druxt-field__item').exists()).toBe(true))
    expect(classed.findComponent({ name: 'DruxtWrapper' }).exists()).toBe(true)
    // An entity's root carries its classes, so its DruxtWrapper stays.
    const entity = await mountSuspended(nest(DruxtEntityComponent as Component), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(entity.find('.druxt-entity').exists()).toBe(true))
    expect(entity.findAllComponents({ name: 'DruxtWrapper' })).toHaveLength(1)
  })

  it('reports itself to the development tools, its candidates, and the default in use', async () => {
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(DruxtFieldComponent as Component, { schema: body, modelValue: umamiPageNode.attributes!.field_body })]) }))
    await settle(() => expect(wrapper.find('.druxt-field__item').exists()).toBe(true))
    await settle(() => expect(druxtDevtools().snapshot().modules.some((m) => m.component === 'DruxtField')).toBe(true))
    expect(druxtDevtools().snapshot().modules.find((m) => m.component === 'DruxtField')).toMatchObject({
      candidates: ['DruxtFieldTextDefaultFieldBodyView', 'DruxtFieldTextDefaultFieldBody', 'DruxtFieldTextDefaultView', 'DruxtFieldDefaultView', 'DruxtFieldTextDefault', 'DruxtFieldDefault'],
      wrapper: null,
      status: 'default',
    })
  })

  it('reports the wrapper that rendered, when one did', async () => {
    const wrapper = await mountSuspended(withComponents(ThirdParty, { DruxtThirdPartyCard: named('card') }))
    await settle(() => expect(wrapper.find('section').exists()).toBe(true))
    await settle(() => expect(druxtDevtools().snapshot().modules.find((m) => m.component === 'DruxtThirdParty')).toMatchObject({ wrapper: 'DruxtThirdPartyCard', status: 'ready' }))
  })
})

describe('the states a module renders', () => {
  it('renders a module that declares a prop as null, which Vue reads as any type', async () => {
    const Any = defineComponent({
      name: 'DruxtAnyProbe',
      props: { ...druxtModuleProps, anything: null, need: { type: String, required: true } },
      emits: [...druxtModuleEmits],
      setup: (p) => useDruxtModule(p, { slots: () => ({ default: () => [h('b', 'rendered')] }) }),
    })
    const given = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Any, { need: 'x', anything: 1 })]) }))
    await settle(() => expect(given.find('main').element.innerHTML).toBe('<b>rendered</b>'))
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const absent = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Any as Component)]) }))
    await settle(() => expect(absent.find('.druxt-debug').text()).toContain('Missing required props: need.'))
  })

  it('renders the missing props, loading, error and quiet states as before', async () => {
    const Required = defineComponent({ name: 'DruxtRequiredProbe', props: { ...druxtModuleProps, need: { type: String, required: true } }, emits: [...druxtModuleEmits], setup: (p) => useDruxtModule(p, {}) })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const missing = await mountSuspended(nest(Required))
    await settle(() => expect(missing.find('.druxt-debug').exists()).toBe(true))
    expect(missing.find('.druxt-debug').text()).toContain('Missing required props: need.')

    // A required prop given a falsy value is given: 0, false and an empty string are values.
    const Falsy = defineComponent({
      name: 'DruxtFalsyProbe',
      props: { ...druxtModuleProps, count: { type: Number, required: true }, on: { type: Boolean, required: true }, text: { type: String, required: true } },
      emits: [...druxtModuleEmits],
      setup: (p) => useDruxtModule(p, { slots: () => ({ default: () => [h('b', 'given')] }) }),
    })
    const given = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Falsy, { count: 0, on: false, text: '' })]) }))
    await settle(() => expect(given.find('main').element.innerHTML).toBe('<b>given</b>'))
    // Cast, as the types refuse a module without its required props.
    const absent = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Falsy as Component, { count: 0 })]) }))
    await settle(() => expect(absent.find('.druxt-debug').exists()).toBe(true))
    expect(absent.find('.druxt-debug').text()).toContain('Missing required props: on, text.')

    let release!: () => void
    const Slow = defineComponent({ name: 'DruxtSlowProbe', props: druxtModuleProps, emits: [...druxtModuleEmits], setup: (p) => useDruxtModule(p, { fetchData: () => new Promise<void>((resolve) => { release = resolve }), slots: () => ({ default: () => [h('b', 'done')] }) }) })
    const slow = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Slow)]) }))
    expect(slow.find('main').element.innerHTML).toBe('<!--druxt-->')
    release()
    await settle(() => expect(slow.find('main').element.innerHTML).toBe('<b>done</b>'))

    const Failing = defineComponent({ name: 'DruxtFailingProbe', props: druxtModuleProps, emits: [...druxtModuleEmits], setup: (p) => useDruxtModule(p, { fetchConfig: () => { throw { response: { status: 403, statusText: 'Forbidden' } } } }) })
    const loud = await mountSuspended(defineComponent({ setup: () => () => h('main', [h(Failing)]) }))
    await settle(() => expect(loud.find('.druxt-debug').exists()).toBe(true))
    expect(loud.find('.druxt-debug').text()).toContain('403: Forbidden')
    const Quiet = defineComponent({ setup() { provide(DRUXT_QUIET, true); return () => h('main', [h(Failing)]) } })
    const quiet = await mountSuspended(Quiet)
    await settle(() => expect(quiet.find('main').element.innerHTML).toBe('<!--druxt-->'))
  })
})

describe('Druxt\'s components by name', () => {
  it('resolve in a site\'s template', async () => {
    const resolved: Record<string, unknown> = {}
    await mountSuspended(defineComponent({
      setup: () => {
        for (const name of ['Druxt', 'DruxtWrapper', 'DruxtDebug', 'DruxtRouter', 'DruxtEntity', 'DruxtField']) resolved[name] = resolveComponent(name)
        return () => null
      },
    }))
    for (const [name, component] of Object.entries(resolved)) expect(typeof component, name).toBe('object')
  })
})

describe('a full entity, server and browser', () => {
  // The page rendered to HTML from the payload, as field-hydration.test.ts renders it.
  const render = async (root: Component): Promise<string> => {
    const nuxtApp = useNuxtApp()
    const app = createSSRApp(root)
    Object.assign(app._context.provides, nuxtApp.vueApp._context.provides)
    Object.assign(app._context.components, nuxtApp.vueApp._context.components)
    app.config.globalProperties = nuxtApp.vueApp.config.globalProperties
    ;(app as unknown as { $nuxt: unknown }).$nuxt = nuxtApp
    nuxtApp.isHydrating = true
    try {
      return await renderToString(app)
    } finally {
      nuxtApp.isHydrating = false
    }
  }

  // Pinned: fewer component instances must leave the markup byte for byte as it was.
  it('renders the same markup, anchors included', async () => {
    const Page = defineComponent({ setup: () => () => h('main', [h(DruxtEntityComponent as Component, { type: 'node--page', uuid: PAGE_UUID, mode: 'full' })]) })
    const first = await mountSuspended(Page)
    await settle(() => expect(first.find('.druxt-field__item').exists()).toBe(true))
    first.unmount()
    const server = await render(Page)
    // The browser's store, refilled from the payload: the entity is held there by reference.
    const stored = JSON.parse(JSON.stringify({ druxt: useDruxtStore().$state, druxtSchema: useDruxtSchemaStore().$state }))
    useDruxtStore().clearCache()
    useDruxtStore().$patch(stored.druxt)
    useDruxtSchemaStore().$patch(stored.druxtSchema)
    // The second pass reads the stores alone: any request would mean the payload fell short.
    const refused = vi.fn(async () => { throw new Error('A hydrating render made a request.') })
    vi.stubGlobal('fetch', refused)
    expect(await render(Page)).toBe(server)
    expect(refused).not.toHaveBeenCalled()
    expect(server).toBe('<main><div class="druxt-entity druxt-entity--full druxt-entity--node--page" data-druxt-entity="b0b0b0b0-0000-4000-8000-000000000010" data-druxt-type="node--page" data-druxt-langcode="en"><!--[-->'
      + '<h1 class="druxt-entity__label">About Druxt</h1>'
      + '<!--[--><div class="druxt-field__item druxt-field__item--text druxt-field__item--text-default druxt-field__item--field-body" data-druxt-field="field_body"><p>Druxt renders Drupal.</p></div><!--]-->'
      + '<!--]--></div></main>')
  })
})
