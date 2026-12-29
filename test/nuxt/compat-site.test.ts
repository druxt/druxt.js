import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, toValue } from 'vue'
import { injectHead, useNuxtApp } from '#imports'
import { useDruxtStore } from '@druxt/core/store'
import { DruxtRouterComponent, useDruxtRouterStore } from '@druxt/router/runtime'
import { useDruxtViewsStore } from '@druxt/views/runtime'
import { addLegacySettings } from '../../packages/compat/src/runtime/settings'
import { useDruxtMenuStore } from '@druxt/menu/runtime'
import { createLegacyStore } from '../../packages/compat/src/runtime/store'
import { resetCompatWarnings } from '../../packages/compat/src/runtime/warn'
import { mapActions } from '../../packages/compat/src/runtime/aliases/vuex'
import { legacyOptionsMixin } from '../../packages/compat/src/runtime/options'
import * as druxt from '../../packages/compat/src/runtime/aliases/druxt'
import * as entity from '../../packages/compat/src/runtime/aliases/druxt-entity'
import * as views from '../../packages/compat/src/runtime/aliases/druxt-views'
import * as menu from '../../packages/compat/src/runtime/aliases/druxt-menu'
import * as router from '../../packages/compat/src/runtime/aliases/druxt-router'
import * as routerComponents from '../../packages/compat/src/runtime/aliases/druxt-router-components'
import * as schema from '../../packages/compat/src/runtime/aliases/druxt-schema'
import { DruxtSchema as DruxtSchemaGenerator } from '@druxt/schema/generator'
import * as site from '../../packages/compat/src/runtime/aliases/druxt-site'
import * as blocks from '../../packages/compat/src/runtime/aliases/druxt-blocks'
import * as breadcrumb from '../../packages/compat/src/runtime/aliases/druxt-breadcrumb'
import { registeredAlias } from '../../packages/compat/src/runtime/component'
import { drupal, index, individual, json, PAGE_UUID, pageNode, viewResults } from '../unit/fake-drupal'
import linksetEn from '../unit/fixtures/menu/linkset.main.en.json'
import { settle } from './helpers'
import { INHERITED_KEYS } from '../inherited'

enableAutoUnmount(afterEach)
afterEach(() => vi.restoreAllMocks())

beforeEach(() => {
  useDruxtStore().clearCache()
  useDruxtRouterStore().flushRoutes()
  vi.stubGlobal('fetch', drupal({
    'GET /jsonapi': index('', ['node--page']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(pageNode),
    'GET /jsonapi/node/page': () => json({ data: [pageNode] }),
  }).fetch)
})

describe('the Vuex-shaped $store', () => {
  it('reads each store\'s state under its 1.x namespace', () => {
    const store = createLegacyStore()
    expect(Object.keys(store.state)).toEqual(expect.arrayContaining(['druxt', 'druxtRouter', 'druxtSchema', 'druxtViews', 'druxtMenu']))
    expect(store.state.druxt).toHaveProperty('resources')
    expect(store.state.druxtRouter).toHaveProperty('routes')
    expect(store.state.nothing).toBeUndefined()
  })

  it('dispatches to the action of that name, maps a moved call, and refuses a gone one by name', async () => {
    const store = createLegacyStore()
    const { data } = await store.dispatch('druxt/getResource', { type: 'node--page', id: PAGE_UUID }) as { data: { attributes: { title: string } } }
    expect(data.attributes.title).toBe('About Druxt')
    // 1.x returned the entity, not the document, and took the type as `resource` for a collection.
    const moved = await store.dispatch('druxtRouter/getEntity', { type: 'node--page', id: PAGE_UUID }) as { id: string }
    expect(moved.id).toBe(PAGE_UUID)
    const collection = await store.dispatch('druxtRouter/getResources', { resource: 'node--page', query: { 'page[limit]': 1 } }) as { id: string }[]
    expect(Array.isArray(collection)).toBe(true)
    store.commit('druxtRouter/addEntity', { type: 'node--page', id: 'added', attributes: {} })
    expect(useDruxtStore().peekResource({ type: 'node--page', id: 'added' })?.id).toBe('added')
    store.commit('druxtRouter/setRoute', { path: '/x' })
    await expect(store.dispatch('druxtSchema/addSchema', {})).rejects.toThrow('there is nothing to add')
    await expect(store.dispatch('druxt/nothing')).rejects.toThrow('has no "nothing" action')
    // 0.26.0's action for a save's answer is an action of the same name.
    await store.dispatch('druxt/storeResource', { resource: { data: { type: 'node--page', id: 'saved', attributes: { title: 'Saved' } } } })
    expect(useDruxtStore().peekResource({ type: 'node--page', id: 'saved' })?.attributes?.title).toBe('Saved')
    await expect(store.dispatch('nope/thing')).rejects.toThrow('no store is registered as "nope"')
    expect(store.getters.anything).toBeUndefined()
  })

  // 1.x's action took a menu's name alone, or an object with the menu's query as `settings`.
  it('reads a menu named by a string, and with its query as settings, as 1.x\'s druxtMenu/get took them', async () => {
    vi.stubGlobal('fetch', drupal({ 'GET /system/menu/main/linkset': () => json(linksetEn) }).fetch)
    const menus = useDruxtMenuStore()
    menus.resetSource()
    menus.flush()
    const get = vi.spyOn(menus, 'get')
    const store = createLegacyStore()

    const links = await store.dispatch('druxtMenu/get', 'main') as Array<{ title: string }>
    expect(links.map((link) => link.title)).toContain('Home')
    expect(get).toHaveBeenLastCalledWith({ name: 'main' })

    await store.dispatch('druxtMenu/get', { name: 'main', settings: { requiredOnly: true }, prefix: '' })
    expect(get).toHaveBeenLastCalledWith({ name: 'main', query: { requiredOnly: true }, prefix: '' })
    // The 2.x names are passed as they are.
    await store.dispatch('druxtMenu/get', { name: 'main', query: { fields: ['title'] } })
    expect(get).toHaveBeenLastCalledWith({ name: 'main', query: { fields: ['title'] } })
  })
})

// 1.x keyed a resource by a `hash`, deprecated in 0.6.0, and a collection by the md5 of its query.
describe('a 1.x hash in a $store call', () => {
  it('is named in a warning for druxt/addResource, which stores the resource, and for an md5 in druxt/flushCollection', () => {
    const nuxtApp = useNuxtApp() as unknown as object
    const store = createLegacyStore()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const said = () => warn.mock.calls.map(([message]) => String(message)).filter((message) => message.includes('`hash`'))
    resetCompatWarnings(nuxtApp)
    try {
      store.commit('druxt/addResource', { resource: { data: { type: 'node--page', id: 'hashed', attributes: {} } }, hash: 'abc' })
      expect(useDruxtStore().peekResource({ type: 'node--page', id: 'hashed' })?.id).toBe('hashed')
      expect(said()).toEqual(['[druxt/compat] the `hash` argument of `druxt/addResource` is 1.x. On 2.x, leave it out, since the store has one record for each resource.'])

      // The key 2.x stored the collection under is no md5, so a flush by one removes nothing.
      useDruxtStore().addCollection({ collection: { data: [pageNode] } as never, type: 'node--page', hash: '_default' })
      store.commit('druxt/flushCollection', { type: 'node--page', hash: 'abefce528d89d7fcf5c59d4469f33e12' })
      expect(Object.keys(useDruxtStore().collections['node--page'] || {})).toEqual(['_default'])
      expect(said()[1]).toBe('[druxt/compat] an md5 `hash` in `druxt/flushCollection` is 1.x. On 2.x, pass the `query` the collection was fetched with, since a collection\'s key is no longer the md5 of its query.')

      // A call without a hash, or with a key 2.x stored a collection under, says nothing more.
      store.commit('druxt/addResource', { resource: { data: { type: 'node--page', id: 'plain', attributes: {} } } })
      store.commit('druxt/flushCollection', { type: 'node--page', hash: '_default' })
      expect(said()).toHaveLength(2)
      expect(useDruxtStore().collections['node--page']).toEqual({})
    } finally {
      warn.mockRestore()
      resetCompatWarnings(nuxtApp)
    }
  })
})

// 1.x's views store was the Vuex module `druxt/views`. Its action answered Drupal's document, or `false`, and its
// state kept each document by view, display, language and query.
describe('the Vuex-shaped $store, for the 1.x views store druxt/views', () => {
  beforeEach(() => {
    useDruxtViewsStore().flushResults()
    vi.stubGlobal('fetch', drupal({
      'GET /jsonapi': index('', ['node--article']),
      'GET /jsonapi/views/frontpage/page_1': (call) => (call.url.includes('page=9') ? json({ errors: [{ status: '404', title: 'Not Found' }] }, 404) : json(viewResults())),
      'GET /es/jsonapi': index('/es', ['node--article']),
      'GET /es/jsonapi/views/frontpage/page_1': () => json(viewResults(1)),
    }).fetch)
  })

  it('answers getResults with Drupal\'s document, and false for a request that fails', async () => {
    const store = createLegacyStore()
    const document = await store.dispatch('druxt/views/getResults', { viewId: 'frontpage', displayId: 'page_1' }) as { data: Array<{ id: string }>, included: unknown[], meta: { count: number }, links: { self: { href: string } } }
    expect(document.data.map((row) => row.id)).toEqual(viewResults().data.map((row) => row.id))
    expect(document.included).toHaveLength(1)
    expect(document.meta).toEqual({ count: 2 })
    expect(document.links.self.href).toContain('/jsonapi/views/frontpage/page_1')
    // The query as 1.x's DruxtView passed it, a query string.
    expect(await store.dispatch('druxt/views/getResults', { viewId: 'frontpage', displayId: 'page_1', query: 'page=9' })).toBe(false)
    // The action through Vuex's helper, as 1.x's own DruxtView mapped it.
    const vm = { $store: store }
    const mapped = await mapActions({ getResults: 'druxt/views/getResults' }).getResults!.call(vm as never, { viewId: 'frontpage', displayId: 'page_1' }) as { meta: unknown }
    expect(mapped.meta).toEqual({ count: 2 })
  })

  it('reads the state by view, display, language and query, each with Drupal\'s document', async () => {
    const store = createLegacyStore()
    await store.dispatch('druxt/views/getResults', { viewId: 'frontpage', displayId: 'page_1' })
    await store.dispatch('druxt/views/getResults', { viewId: 'frontpage', displayId: 'page_1', prefix: 'es' })
    const state = store.state['druxt/views'] as { results: Record<string, Record<string, Record<string, Record<string, { meta: { count: number }, data: unknown[] }>>>> }
    // 1.x kept the results of a site with no language prefix under `undefined`.
    expect(Object.keys(state.results.frontpage!.page_1!)).toEqual(['undefined', 'es'])
    expect(state.results.frontpage!.page_1!.undefined!._default!.meta).toEqual({ count: 2 })
    expect(state.results.frontpage!.page_1!.es!._default!.data).toHaveLength(2)
    expect('druxt/views' in store.state).toBe(true)
  })

  it('keeps every value of a parameter that a query string repeats', async () => {
    const { fetch, calls } = drupal({
      'GET /jsonapi': index('', ['node--article']),
      'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    })
    vi.stubGlobal('fetch', fetch)
    await createLegacyStore().dispatch('druxt/views/getResults', { viewId: 'frontpage', displayId: 'page_1', query: 'views-filter[tags][]=a&views-filter[tags][]=b&page=1' })
    const { searchParams } = new URL(calls.find((call) => call.url.includes('/views/'))!.url)
    expect([...searchParams]).toEqual([['views-filter[tags][]', 'a'], ['views-filter[tags][]', 'b'], ['page', '1']])
  })

  it('follows the views store from a state that is kept', async () => {
    const store = createLegacyStore()
    const state = store.state['druxt/views'] as { results: Record<string, unknown> }
    expect(state.results).toEqual({})
    await store.dispatch('druxt/views/getResults', { viewId: 'frontpage', displayId: 'page_1' })
    expect(Object.keys(state.results)).toEqual(['frontpage'])
    expect(store.state['druxt/views']).toBe(state)
    store.commit('druxt/views/flushResults', {})
    expect(state.results).toEqual({})
  })

  it('flushes with flushResults, and refuses addResults by its 1.x name', async () => {
    const store = createLegacyStore()
    await store.dispatch('druxt/views/getResults', { viewId: 'frontpage', displayId: 'page_1' })
    await store.dispatch('druxt/views/getResults', { viewId: 'frontpage', displayId: 'page_1', prefix: 'es' })
    store.commit('druxt/views/flushResults', { viewId: 'frontpage', displayId: 'page_1', prefix: 'es' })
    expect(Object.keys((store.state['druxt/views'] as { results: Record<string, Record<string, object>> }).results.frontpage!.page_1!)).toEqual(['undefined'])
    store.commit('druxt/views/flushResults', {})
    expect((store.state['druxt/views'] as { results: object }).results).toEqual({})
    expect(() => store.commit('druxt/views/addResults', {})).toThrow('[druxt/compat] $store has no "druxt/views/addResults": the views store fills results on `getResults()`; there is nothing to add.')
  })
})

// A 1.x call names its store and its action in one text. Every object inherits a member for a name such as
// `constructor`, and that is no store and no action.
describe.each(INHERITED_KEYS)('the Vuex-shaped $store, with the name %s', (name) => {
  it('has no store of that namespace, and no action of that name in a store', async () => {
    const store = createLegacyStore()
    expect(name in store.state).toBe(false)
    expect(store.state[name]).toBeUndefined()
    expect(store.store(name)).toBeUndefined()
    await expect(store.dispatch(`${name}/use`, () => ({}))).rejects.toThrow(`no store is registered as "${name}"`)
    expect(() => store.commit(`${name}/install`)).toThrow(`no store is registered as "${name}"`)
    await expect(store.dispatch(`druxt/${name}`, {})).rejects.toThrow(`the druxt store has no "${name}" action`)
    await expect(store.dispatch(name)).rejects.toThrow(`$store has no "${name}": no store is registered as "${name}"`)
  })
})

// 1.x's plugin set `druxt.settings` to the module's options, and a site read `this.$druxt.settings.baseUrl`.
describe('the 1.x $druxt.settings', () => {
  it('gives the site\'s options with each module\'s settings, and names the 2.x replacements once', () => {
    const nuxtApp = useNuxtApp()
    const druxt = nuxtApp.$druxt as unknown as { settings?: Record<string, unknown> }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    resetCompatWarnings(nuxtApp as unknown as object)
    try {
      addLegacySettings(nuxtApp)
      expect(druxt.settings).toMatchObject({ baseUrl: 'https://drupal.test', endpoint: '/jsonapi', proxy: { api: false } })
      // A module's settings are the resolved ones: the site's option here, and a default the site left unset.
      expect(druxt.settings!.router).toMatchObject({ wildcard: false })
      expect(druxt.settings!.develMessages).toBe('devtools')
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn.mock.calls[0]![0]).toBe('[druxt/compat] `$druxt.settings` is 1.x. On 2.x, call `useDruxtSettings()` for a module\'s settings, and read the client\'s own options, such as `baseUrl`, from `$druxt.options`.')
      // The client's own keys stay as they were, so nothing that lists them sees the 1.x name.
      expect(Object.keys(druxt)).not.toContain('settings')
    } finally {
      warn.mockRestore()
      resetCompatWarnings(nuxtApp as unknown as object)
      delete druxt.settings
    }
  })
})

describe('Nuxt 2\'s fetch() and head() options', () => {
  const title = (): string | undefined => [...injectHead().entries.values()].map((entry) => (toValue(entry.input) as { title?: string }).title).findLast((text) => typeof text === 'string')

  it('runs fetch() on the client, keeps $fetchState, re-runs with $fetch(), and applies head()', async () => {
    let runs = 0
    const wrapper = await mountSuspended(defineComponent({
      name: 'Legacy',
      mixins: [legacyOptionsMixin as never],
      data: () => ({ text: 'none' }),
      async fetch(this: { text: string }) {
        runs += 1
        this.text = `fetched ${runs}`
      },
      head: () => ({ title: 'From head()', meta: [{ hid: 'description', name: 'description', content: 'd' }] }),
      render(this: { text: string, $fetchState: { pending: boolean } }) {
        return h('p', `${this.text}:${String(this.$fetchState.pending)}`)
      },
    } as never))
    await settle(() => expect(wrapper.text()).toBe('fetched 1:false'))
    expect(title()).toBe('From head()')
    await (wrapper.vm as unknown as { $fetch: () => Promise<void> }).$fetch()
    await settle(() => expect(wrapper.text()).toBe('fetched 2:false'))
  })

  it('restores the data the server carried for the component instead of fetching, when hydrating', async () => {
    const nuxtApp = useNuxtApp()
    const key = 'druxt:compat:fetch:carried:0'
    nuxtApp.payload.data[key] = { text: 'from the server' }
    const hydrating = vi.spyOn(nuxtApp, 'isHydrating', 'get').mockReturnValue(true)
    let runs = 0
    const wrapper = await mountSuspended(defineComponent({
      name: 'Carried',
      mixins: [legacyOptionsMixin as never],
      fetchKey: 'carried',
      data: () => ({ text: 'none' }),
      async fetch() {
        runs += 1
      },
      render(this: { text: string }) {
        return h('p', this.text)
      },
    } as never))
    hydrating.mockRestore()
    await settle()
    expect(wrapper.text()).toBe('from the server')
    expect(runs).toBe(0)
    delete nuxtApp.payload.data[key]
  })

  it('restores the error of a fetch() that failed on the server, and does not run it', async () => {
    const nuxtApp = useNuxtApp()
    const key = 'druxt:compat:fetch:failed:0'
    nuxtApp.payload.data[key] = { _error: { message: 'offline', statusCode: 503 } }
    const hydrating = vi.spyOn(nuxtApp, 'isHydrating', 'get').mockReturnValue(true)
    const run = vi.fn()
    const wrapper = await mountSuspended(defineComponent({
      name: 'Failed',
      mixins: [legacyOptionsMixin as never],
      fetchKey: 'failed',
      fetch: run,
      render(this: { $fetchState: { pending: boolean, error: { message: string } | null } }) {
        return h('p', `${this.$fetchState.pending}:${this.$fetchState.error?.message}`)
      },
    } as never))
    hydrating.mockRestore()
    await settle()
    expect(wrapper.text()).toBe('false:offline')
    expect(run).not.toHaveBeenCalled()
    delete nuxtApp.payload.data[key]
  })

  it('runs a fetch() once for calls that overlap', async () => {
    const releases: Array<() => void> = []
    const wrapper = await mountSuspended(defineComponent({
      name: 'Overlapping',
      mixins: [legacyOptionsMixin as never],
      fetch: () => new Promise<void>((resolve) => { releases.push(resolve) }),
      render(this: { $fetchState: { pending: boolean } }) {
        return h('p', String(this.$fetchState.pending))
      },
    } as never))
    const vm = wrapper.vm as unknown as { $fetch: () => Promise<void> }
    const second = vm.$fetch()
    expect(releases).toHaveLength(1)
    releases[0]!()
    await second
    await settle(() => expect(wrapper.text()).toBe('false'))
    void vm.$fetch()
    expect(releases).toHaveLength(2)
    releases[1]!()
  })
})

describe('the 1.x package aliases', () => {
  it('export every 1.x name', () => {
    expect(Object.keys(druxt).sort()).toEqual(['DruxtClass', 'DruxtClient', 'DruxtModule', 'DruxtStore'])
    expect(() => new druxt.DruxtClass()).toThrow('gone in 2.x')
    expect(Object.keys(entity).sort()).toEqual(['DruxtEntityContextMixin', 'DruxtEntityMixin', 'DruxtFieldMixin'])
    expect(Object.keys(views).sort()).toEqual(['DruxtViewsFilterMixin', 'DruxtViewsFiltersMixin', 'DruxtViewsPagerMixin', 'DruxtViewsSortsMixin', 'DruxtViewsStore', 'DruxtViewsViewMixin'])
    expect(Object.keys(menu).sort()).toEqual(['DruxtMenu', 'DruxtMenuMixin', 'DruxtMenuStore'])
    expect(Object.keys(router).sort()).toEqual(['DruxtRouter', 'DruxtRouterEntityMixin', 'DruxtRouterMixin', 'DruxtRouterStore'])
    expect(Object.keys(schema).sort()).toEqual(['DruxtSchema', 'DruxtSchemaMixin', 'DruxtSchemaStore'])
    expect(Object.keys(site)).toEqual(['DruxtSiteMixin'])
    expect(Object.keys(blocks).sort()).toEqual(['DruxtBlocksBlockMixin', 'DruxtBlocksRegionMixin'])
    expect(Object.keys(breadcrumb)).toEqual(['DruxtBreadcrumbMixin'])
  })

  describe('of a component, by its 1.x path', () => {
    const Original = defineComponent({
      name: 'DruxtEntity',
      props: { type: String, modelValue: String },
      emits: ['update:modelValue'],
      setup: (props, { emit, slots }) => () => h('button', { onClick: () => emit('update:modelValue', 'new') }, [`${props.type}:${props.modelValue}`, slots.default?.()]),
    })

    // A site's override of the name renders the component it imports, as `<Original v-bind="$attrs" />`.
    it('render the component of the module, inside a site\'s own component of that name', async () => {
      const Alias = registeredAlias('DruxtEntity', Original)
      const Site = defineComponent({ name: 'DruxtEntity', inheritAttrs: false, setup: (_, { attrs }) => () => h('section', [h(Alias, attrs)]) })
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(Site, { type: 'node--page' }) }), { global: { components: { DruxtEntity: Site } } })
      expect(wrapper.findAll('section')).toHaveLength(1)
      expect(wrapper.find('button').text()).toContain('node--page')
    })

    it('render through a component that extends them, with the props that it declares', async () => {
      const Extended = defineComponent({ name: 'MyEntity', extends: registeredAlias('DruxtEntity', Original) as never, props: { type: { type: String, default: 'node--article' } } })
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(Extended as never, { modelValue: 'given' }, { default: () => ' slot' }) }))
      expect(wrapper.find('button').text()).toBe('node--article:given slot')
    })

    // A template's `:value` is rewritten by the tag's name, and a site can import the component under another one.
    it('take the 1.x value and input, under any name', async () => {
      const input = vi.fn()
      const Alias = registeredAlias('DruxtEntity', Original)
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h(Alias, { type: 'node--page', value: 'given', onInput: input }) }))
      expect(wrapper.find('button').text()).toBe('node--page:given')
      await wrapper.find('button').trigger('click')
      expect(input).toHaveBeenCalledExactlyOnceWith('new')
    })
  })

  // 1.x's `DruxtSchema` is the class that generates schemas, which a site constructs with its Drupal's base URL.
  it('give druxt-schema\'s DruxtSchema as the schema generator class', () => {
    expect(schema.DruxtSchema).toBe(DruxtSchemaGenerator)
    const generator = new schema.DruxtSchema('https://drupal.test', {})
    expect(typeof generator.get).toBe('function')
    expect(typeof generator.getSchema).toBe('function')
    expect(typeof generator.getSchemaById).toBe('function')
    expect(() => new schema.DruxtSchema('')).toThrow('The \'baseUrl\' parameter is required.')
  })

  // 1.x's `DruxtRouterStore({ store })` registered the router's Vuex module on a store. The router's plugin registers
  // the Pinia store on 2.x, so a 1.x call has nothing left to do.
  it('DruxtRouterStore takes the 1.x call with a Vuex store, and is the Pinia store definition otherwise', () => {
    const register = router.DruxtRouterStore as unknown as (options: { store: unknown }) => unknown
    expect(register({ store: createLegacyStore() })).toBeUndefined()
    expect(router.DruxtRouterStore.$id).toBe('druxtRouter')
    expect(router.DruxtRouterStore()).toBe(useDruxtRouterStore())
    expect(router.DruxtRouterStore(useNuxtApp().$pinia)).toBe(useDruxtRouterStore())
  })

  // 1.x's docs imported the router component from the package's component index, to register it locally.
  it('export DruxtRouterComponent from the router package\'s component index, as the 2.x component', () => {
    expect(Object.keys(routerComponents)).toEqual(['DruxtRouterComponent'])
    expect(routerComponents.DruxtRouterComponent).toBe(DruxtRouterComponent)
  })
})
