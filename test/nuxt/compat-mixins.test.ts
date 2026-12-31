import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import type { Component } from 'vue'
import { useNuxtApp, useRouter, useState } from '#imports'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtRouterStore } from '@druxt/router/runtime'
import { useDruxtViewsStore } from '@druxt/views/runtime'
import type { Schema } from '@druxt/schema/types'
import DruxtEntityComponent from '../../packages/entity/src/runtime/components/DruxtEntity'
import DruxtBlockComponent from '../../packages/blocks/src/runtime/components/DruxtBlock'
import DruxtBlockRegionComponent from '../../packages/blocks/src/runtime/components/DruxtBlockRegion'
import DruxtBreadcrumbComponent from '../../packages/breadcrumb/src/runtime/components/DruxtBreadcrumb'
import DruxtMenuComponent from '../../packages/menu/src/runtime/components/DruxtMenu'
import DruxtRouterComponent from '../../packages/router/src/runtime/components/DruxtRouter'
import DruxtSiteComponent from '../../packages/site/src/runtime/components/DruxtSite'
import DruxtViewComponent from '../../packages/views/src/runtime/components/DruxtView'
import { DRUXT_BLOCKS_STATE } from '../../packages/blocks/src/runtime/placements'
import { trimPlacement } from '../../packages/blocks/src/runtime/server/placements'
import type { DruxtBlockPlacement } from '../../packages/blocks/src/runtime/types'
import {
  DruxtBlocksBlockMixin, DruxtBlocksRegionMixin, DruxtBreadcrumbMixin, DruxtEntityMixin, DruxtFieldMixin, DruxtMenuMixin,
  DruxtRouterEntityMixin, DruxtRouterMixin, DruxtSchemaMixin, DruxtSiteMixin, DruxtViewsFilterMixin, DruxtViewsFiltersMixin,
  DruxtViewsPagerMixin, DruxtViewsSortsMixin, DruxtViewsViewMixin,
} from '../../packages/compat/src/runtime/mixins'
import { legacyOptionsMixin } from '../../packages/compat/src/runtime/options'
import { createLegacyStore } from '../../packages/compat/src/runtime/store'
import { BASE_URL, drupal, homeRoute, index, individual, json, PAGE_UUID, translatePath, umamiPageNode, viewConfig, viewResults } from '../unit/fake-drupal'
import umamiEn from '../unit/fixtures/blocks/placements.umami.en.json'
import linksetEn from '../unit/fixtures/menu/linkset.main.en.json'
import pageView from '../__fixtures__/schemas/node--page--default--view.json'
import { matchAnyPath, nest, settle } from './helpers'

enableAutoUnmount(afterEach)
afterEach(() => vi.restoreAllMocks())

const EN = (umamiEn.data as unknown as DruxtBlockPlacement[]).map((resource) => trimPlacement(resource))

/** A module with the 1.x-shaped wrappers a site registered beside it. */
const under = (module: Component, components: Record<string, Component>) => nest(defineComponent({ ...(module as object), components }) as Component)

/** A 1.x wrapper: a mixin, a render reading what the mixin gives. */
// Typed as any component: the mixin declares the props a test passes.
const legacy = (mixin: Component, render: (vm: Record<string, unknown>) => unknown): Component => defineComponent({
  mixins: [mixin as never],
  render() {
    return render(this as unknown as Record<string, unknown>)
  },
})

const Page = defineComponent({ name: 'MixinPage', setup: () => () => h('div', { class: 'page' }) })

beforeAll(() => {
  for (const name of ['en', 'es', '-']) registerEndpoint(`/api/_druxt/blocks/umami/${name}`, () => EN)
})

beforeEach(() => {
  matchAnyPath()
  const router = useRouter()
  if (!router.hasRoute('mixin-en')) router.addRoute({ name: 'mixin-en', path: '/en/:slug(.*)*', component: Page, meta: { langcode: 'en' } })
  if (!router.hasRoute('mixin-page')) router.addRoute({ name: 'mixin-page', path: '/mixin-page', component: Page })
  useDruxtStore().clearCache()
  useDruxtRouterStore().flushRoutes()
  useDruxtRouterStore().route = {}
  useDruxtViewsStore().flushResults()
  useState<Record<string, unknown>>(DRUXT_BLOCKS_STATE).value = {}
  useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = {}
  vi.stubGlobal('fetch', drupal({
    'GET /jsonapi': index('', ['node--page', 'user--user', 'view--view', 'node--article']),
    [`GET /jsonapi/node/page/${PAGE_UUID}`]: individual(umamiPageNode),
    'GET /router/translate-path?path=/': translatePath(homeRoute),
    'GET /router/translate-path?path=/about': () => json({ resolved: `${BASE_URL}/about`, isHomePath: false, label: 'About', entity: { canonical: `${BASE_URL}/about`, type: 'node', bundle: 'page', id: '1', uuid: PAGE_UUID }, jsonapi: { individual: `${BASE_URL}/jsonapi/node/page/${PAGE_UUID}`, entryPoint: `${BASE_URL}/jsonapi` } }),
    'GET /en/system/menu/main/linkset': () => json(linksetEn),
    'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
    'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
  }).fetch)
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    if (id === 'node--page--default--view') return pageView as unknown as Schema
    throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
  })
})

// @druxt/views registers a default DruxtRouterView. These tests are about a views route with no wrapper of its own,
// so the default is taken out of the app for this file.
beforeAll(() => {
  delete (useNuxtApp().vueApp._context.components as Record<string, unknown>).DruxtRouterView
})

describe('the 1.x wrapper mixins under the 2.x modules', () => {
  it('DruxtEntityMixin: the entity, the schema and the classes', async () => {
    const wrapper = await mountSuspended(under(DruxtEntityComponent, {
      DruxtEntityNodePage: legacy(DruxtEntityMixin, (vm) => h('article', { class: vm.classes as string }, (vm.entity as { attributes: { title: string } }).attributes.title)),
    }), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.find('article').exists()).toBe(true))
    expect(wrapper.find('article').text()).toBe('About Druxt')
    expect(wrapper.find('article').classes()).toContain('node--page')
  })

  // The module hands its wrapper a new object when the stored entity changes.
  it('DruxtEntityMixin: its model follows a new value, given the 1.x way or the 2.x way', async () => {
    const titled = (title: string) => ({ id: '1', attributes: { title } })
    const Wrapper = legacy(DruxtEntityMixin, (vm) => h('article', (vm.model as { attributes: { title: string } }).attributes.title))
    const wrapper = await mountSuspended(Wrapper, { props: { value: titled('First') } })
    expect(wrapper.find('article').text()).toBe('First')
    await wrapper.setProps({ value: titled('Stored') })
    expect(wrapper.find('article').text()).toBe('Stored')

    const modern = await mountSuspended(Wrapper, { props: { modelValue: titled('First') } })
    expect(modern.find('article').text()).toBe('First')
    await modern.setProps({ modelValue: titled('Stored') })
    expect(modern.find('article').text()).toBe('Stored')
  })

  // Vue reads an empty string as `true` for a prop whose types start with Boolean.
  it('DruxtFieldMixin: an empty string given as its value stays an empty string', async () => {
    const Wrapper = legacy(DruxtFieldMixin, (vm) => h('p', JSON.stringify([vm.value, vm.model])))
    const wrapper = await mountSuspended(Wrapper, { props: { schema: { config: {} }, value: '' } })
    expect(wrapper.find('p').text()).toBe('["",""]')
  })

  it('DruxtBlocksRegionMixin and DruxtBlocksBlockMixin: the blocks, the name, the theme and a block\'s settings', async () => {
    const DruxtBlock = defineComponent({ ...(DruxtBlockComponent as object), components: { DruxtBlockSystemMenuBlockUmami: legacy(DruxtBlocksBlockMixin, (vm) => h('p', { class: 'block' }, String((vm.settings as { label?: string } | undefined)?.label))) } }) as Component
    const wrapper = await mountSuspended(under(DruxtBlockRegionComponent, {
      DruxtBlockRegionDefault: legacy(DruxtBlocksRegionMixin, (vm) => h('section', { 'data-name': vm.name as string, 'data-theme': vm.theme as string, 'data-count': (vm.blocks as unknown[]).length }, (vm.blocks as DruxtBlockPlacement[]).map((block) => h(DruxtBlock, { block, key: block.id })))),
    }), { props: { name: 'header', theme: 'umami' }, route: '/en/' })
    await settle(() => expect(wrapper.find('section').exists()).toBe(true))
    expect(wrapper.find('section').attributes()).toMatchObject({ 'data-name': 'header', 'data-theme': 'umami' })
    expect(Number(wrapper.find('section').attributes('data-count'))).toBeGreaterThan(0)
    // The menu block's wrapper, by plugin and theme, reads the placement's settings.
    expect(wrapper.findAll('p.block').map((p) => p.text())).toEqual(['Main navigation'])
  })

  it('DruxtBreadcrumbMixin: the crumbs', async () => {
    const wrapper = await mountSuspended(under(DruxtBreadcrumbComponent, {
      DruxtBreadcrumbDefault: legacy(DruxtBreadcrumbMixin, (vm) => h('ol', (vm.crumbs as { text: string }[]).map((crumb) => h('li', crumb.text)))),
    }), { props: { path: '/about' }, route: '/' })
    await settle(() => expect(wrapper.findAll('li').length).toBeGreaterThan(0))
    expect(wrapper.findAll('li').map((li) => li.text())).toContain('About')
  })

  it('DruxtMenuMixin: the items and the langcode', async () => {
    const wrapper = await mountSuspended(under(DruxtMenuComponent, {
      DruxtMenuDefault: legacy(DruxtMenuMixin, (vm) => h('ul', { 'data-langcode': vm.langcode as string }, (vm.items as { title: string }[]).map((item) => h('li', item.title)))),
    }), { route: '/en/about' })
    await settle(() => expect(wrapper.findAll('li').length).toBeGreaterThan(0))
    expect(wrapper.find('ul').attributes('data-langcode')).toBe('en')
  })

  // 1.x's menu mixin declared `value`: the menu's items, as the module's value.
  it('DruxtMenuMixin: the value, which is the menu\'s items', async () => {
    const wrapper = await mountSuspended(under(DruxtMenuComponent, {
      DruxtMenuDefault: legacy(DruxtMenuMixin, (vm) => h('ul', ((vm.value as { title: string }[] | undefined) || []).map((item) => h('li', item.title)))),
    }), { route: '/en/about' })
    await settle(() => expect(wrapper.findAll('li').map((li) => li.text())).toContain('Home'))
  })

  it('DruxtRouterMixin: the route and the path', async () => {
    await useRouter().push('/')
    const wrapper = await mountSuspended(under(DruxtRouterComponent, {
      DruxtRouterDefault: legacy(DruxtRouterMixin, (vm) => h('p', { 'data-path': vm.path as string }, (vm.route as { label?: string }).label)),
    }))
    await settle(() => expect(wrapper.find('p').exists()).toBe(true))
    expect(wrapper.find('p').text()).toBe(homeRoute.label)
    expect(wrapper.find('p').attributes('data-path')).toBe('/')
  })

  it('DruxtSiteMixin: the theme and the regions', async () => {
    const Region = defineComponent({ name: 'DruxtBlockRegion', props: { name: String, theme: String }, setup: (p) => () => h('div', { class: 'region' }, p.name) })
    const wrapper = await mountSuspended(under(DruxtSiteComponent, {
      DruxtBlockRegion: Region,
      // As 1.x's Umami wrapper did: each region's DruxtBlockRegion props from the `props` map.
      DruxtSiteUmami: legacy(DruxtSiteMixin, (vm) => h('main', { 'data-theme': vm.theme as string }, (vm.regions as string[]).map((region) => h(Region, { ...(vm.props as Record<string, Record<string, unknown>>)[region], key: region })))),
    }), { props: { theme: 'umami' }, route: '/mixin-page' })
    await settle(() => expect(wrapper.find('main').exists()).toBe(true))
    expect(wrapper.find('main').attributes('data-theme')).toBe('umami')
    expect(wrapper.findAll('.region').length).toBeGreaterThan(1)
    expect(wrapper.findAll('.region').map((region) => region.text())).toContain('header')
  })

  it('DruxtViewsViewMixin: the results, the display and the model, and a page change reaches the module', async () => {
    const wrapper = await mountSuspended(under(DruxtViewComponent, {
      // `results` is 1.x's name for the rows slot, which a 1.x wrapper renders as <slot name="results" />.
      DruxtViewFrontpagePage1: legacy(DruxtViewsViewMixin, (vm) => h('div', { 'class': 'view', 'data-display': (vm.display as { id?: string }).id, 'data-count': (vm.results as unknown[]).length, 'data-results-slot': String(typeof (vm.$slots as Record<string, unknown>).results === 'function'), 'onClick': () => { (vm.model as { page: number | null }).page = 2 } }, JSON.stringify(vm.model))),
    }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle(() => expect(wrapper.find('.view').exists()).toBe(true))
    expect(wrapper.find('.view').attributes('data-display')).toBe('page_1')
    expect(Number(wrapper.find('.view').attributes('data-count'))).toBe(2)
    expect(wrapper.find('.view').attributes('data-results-slot')).toBe('true')
    await wrapper.find('.view').trigger('click')
    await settle(() => expect(wrapper.findComponent({ name: 'DruxtView' }).emitted('update:page')?.at(-1)).toEqual([2]))
  })

  // 1.x's view model has the page, the filters and the sort. The 2.x module's model is the view's results.
  it('DruxtViewsViewMixin: a new page of results leaves the model its page, which a parent that binds it requests', async () => {
    const View = under(DruxtViewComponent, {
      DruxtViewFrontpagePage1: legacy(DruxtViewsViewMixin, (vm) => h('div', { class: 'view', onClick: () => { (vm.model as { page: number | null }).page = 1 } }, JSON.stringify(vm.model))),
    })
    const requested: string[] = []
    vi.stubGlobal('fetch', drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article']),
      'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
      'GET /jsonapi/views/frontpage/page_1': (call) => {
        requested.push(new URL(call.url).search)
        return json(viewResults())
      },
    }).fetch)
    const page = ref<number | undefined>()
    const heard: unknown[] = []
    const bound = await mountSuspended(defineComponent({ setup: () => () => h(View, { 'viewId': 'frontpage', 'displayId': 'page_1', 'page': page.value, 'onUpdate:page': (to: number) => { heard.push(to); page.value = to } }) }))
    await settle(() => expect(bound.find('.view').exists()).toBe(true))
    expect(bound.find('.view').text()).toBe('{"page":null}')
    await bound.find('.view').trigger('click')
    await settle(() => expect(requested.at(-1)).toBe('?page=1'))
    await settle()
    expect(bound.find('.view').text()).toBe('{"page":1}')
    expect([heard, page.value]).toEqual([[1], 1])
    // The page the parent goes to is the wrapper's too, and the parent does not hear it again.
    page.value = 2
    await settle(() => expect(bound.find('.view').text()).toBe('{"page":2}'))
    await settle()
    expect([heard, page.value]).toEqual([[1], 2])
    page.value = undefined
    await settle(() => expect(bound.find('.view').text()).toBe('{"page":null}'))
    await settle()
    expect(heard).toEqual([1])
    bound.unmount()

    // Without a binding the model changes, and nothing is requested. The README says so.
    useDruxtViewsStore().flushResults()
    const free = await mountSuspended(View, { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle(() => expect(free.find('.view').exists()).toBe(true))
    const before = requested.length
    await free.find('.view').trigger('click')
    await settle()
    expect(free.find('.view').text()).toBe('{"page":1}')
    expect(requested).toHaveLength(before)
  })

  it('DruxtViewsViewMixin: gives a view wrapper the langcode as a prop', async () => {
    const answers = {
      'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
      'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    }
    vi.stubGlobal('fetch', drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article']),
      'GET /es/jsonapi': index('/es', ['view--view', 'node--article']),
      ...answers,
      ...Object.fromEntries(Object.entries(answers).map(([route, answer]) => [route.replace('GET ', 'GET /es'), answer])),
    }).fetch)
    const wrapper = await mountSuspended(under(DruxtViewComponent, {
      DruxtViewFrontpagePage1: legacy(DruxtViewsViewMixin, (vm) => h('div', { 'class': 'view', 'data-langcode': String(vm.langcode) })),
    }), { props: { viewId: 'frontpage', displayId: 'page_1', langcode: 'es' } })
    await settle(() => expect(wrapper.find('.view').exists()).toBe(true))
    expect(wrapper.find('.view').attributes('data-langcode')).toBe('es')
  })

  // 1.x handed a view wrapper the display's own pager option, the rows' view mode, and a count that is a number.
  it('DruxtViewsViewMixin: the pager as the display configures it, the rows\' view mode and the count', async () => {
    const wrapper = await mountSuspended(under(DruxtViewComponent, {
      DruxtViewFrontpagePage1: legacy(DruxtViewsViewMixin, (vm) => {
        const pager = vm.pager as { type?: string, options?: { items_per_page?: number } }
        return h('div', { 'class': 'view', 'data-mode': vm.mode, 'data-pager': `${pager.type}:${pager.options?.items_per_page}`, 'data-count': String(vm.count) })
      }),
    }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle(() => expect(wrapper.find('.view').exists()).toBe(true))
    // The fixture's rows are nodes in the teaser view mode, in a full pager of 10.
    expect(wrapper.find('.view').attributes()).toMatchObject({ 'data-mode': 'teaser', 'data-pager': 'full:10', 'data-count': '2' })
  })

  it('DruxtViewsViewMixin: no pager is false, a fields row has the default view mode, and no count is 0', async () => {
    const config = viewConfig()
    config.data.attributes.display.default.display_options = { row: { type: 'fields' } } as never
    vi.stubGlobal('fetch', drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article']),
      'GET /jsonapi/view/view': () => json({ data: [config.data] }),
      // A document with no count, as a display with no pager sends.
      'GET /jsonapi/views/frontpage/page_1': () => json({ data: viewResults().data, links: {} }),
    }).fetch)
    const wrapper = await mountSuspended(under(DruxtViewComponent, {
      DruxtViewFrontpagePage1: legacy(DruxtViewsViewMixin, (vm) => h('div', { 'class': 'view', 'data-mode': vm.mode, 'data-pager': String(vm.pager), 'data-count': String(vm.count) })),
    }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle(() => expect(wrapper.find('.view').exists()).toBe(true))
    expect(wrapper.find('.view').attributes()).toMatchObject({ 'data-mode': 'default', 'data-pager': 'false', 'data-count': '0' })
  })

  // `JSON.parse()` makes `__proto__` a display's own key. Written with a plain write, it would name the merged
  // display's prototype, and its values would read as the display's own options.
  it('DruxtViewsViewMixin: merges nothing from a key named __proto__ of the display into the display', async () => {
    const config = JSON.stringify({ data: [viewConfig().data] }).replace('"page_1":{', '"page_1":{"__proto__":{"smuggled":"yes"},')
    vi.stubGlobal('fetch', drupal({
      'GET /jsonapi': index('', ['view--view']),
      'GET /jsonapi/view/view': () => new Response(config, { status: 200, headers: { 'content-type': 'application/vnd.api+json' } }),
      'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    }).fetch)
    const wrapper = await mountSuspended(under(DruxtViewComponent, {
      DruxtViewFrontpagePage1: legacy(DruxtViewsViewMixin, (vm) => {
        const display = vm.display as Record<string, unknown>
        return h('div', { 'class': 'view', 'data-display': display.id, 'data-smuggled': String(display.smuggled), 'data-plain': String(Object.getPrototypeOf(display) === Object.prototype) })
      }),
    }), { props: { viewId: 'frontpage', displayId: 'page_1' } })
    await settle(() => expect(wrapper.find('.view').exists()).toBe(true))
    expect(wrapper.find('.view').attributes()).toMatchObject({ 'data-display': 'page_1', 'data-smuggled': 'undefined', 'data-plain': 'true' })
  })

  it('DruxtRouterEntityMixin: loads the entity through the composable', async () => {
    const wrapper = await mountSuspended(legacy(DruxtRouterEntityMixin, (vm) => h('p', vm.loading ? 'loading' : (vm.entity as { attributes: { title: string } }).attributes.title)), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.text()).toBe('About Druxt'))
  })

  // 1.x's mixin mapped the Druxt store's resources as `entities`.
  it('DruxtRouterEntityMixin: entities is the Druxt store\'s resources', async () => {
    useDruxtStore().addResource({ resource: { data: { type: 'node--page', id: 'held-by-the-store', attributes: {} } } })
    const held = (vm: Record<string, unknown>) => Object.keys((vm.entities as Record<string, Record<string, unknown>>)['node--page'] || {})
    const wrapper = await mountSuspended(legacy(DruxtRouterEntityMixin, (vm) => h('p', held(vm).includes('held-by-the-store') ? 'held' : 'none')), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(wrapper.text()).toBe('held'))
  })

  it('DruxtSchemaMixin: loads the schema through the composable', async () => {
    const wrapper = await mountSuspended(legacy(DruxtSchemaMixin, (vm) => h('p', vm.schema ? (vm.schema as { id: string }).id : 'none')), { props: { type: 'node--page' } })
    await settle(() => expect(wrapper.text()).toBe('node--page--default--view'))
  })

  // 1.x's getSchema() was the store's `druxtSchema/get`, which takes an id, a resource type, or an entity type and bundle.
  it('DruxtSchemaMixin: getSchema() takes an id, a resource type, or an entity type and bundle', async () => {
    let getSchema: (query: object) => Promise<{ id: string } | undefined> = async () => undefined
    await mountSuspended(legacy(DruxtSchemaMixin, (vm) => {
      getSchema = vm.getSchema as typeof getSchema
      return h('p')
    }), { props: { type: 'node--page' } })
    for (const query of [{ id: 'node--page--default--view' }, { resourceType: 'node--page' }, { entityType: 'node', bundle: 'page' }, { bundle: 'page' }, { resourceType: 'node--page', mode: 'default', schemaType: 'view' }]) {
      expect((await getSchema(query))?.id, JSON.stringify(query)).toBe('node--page--default--view')
    }
    // The site has no form display for the page, nor a display for any other type.
    expect(await getSchema({ resourceType: 'node--page', schemaType: 'form' })).toBeUndefined()
    expect(await getSchema({ bundle: 'article' })).toBeUndefined()
  })

  // druxt-schema 0.13.0's mixin asked for the schema with the labels of the component's `lang`.
  it('DruxtSchemaMixin: loads the schema in the component\'s language, and getSchema() takes a langcode', async () => {
    const spanish = { ...pageView, id: 'node--page--default--view', fields: [] } as unknown as Schema
    const imported = vi.mocked(useNuxtApp().$druxtSchema.import)
    imported.mockImplementation(async (id: string, prefix?: string) => (prefix === 'es' ? spanish : pageView as unknown as Schema))
    const Spanish = defineComponent({ mixins: [DruxtSchemaMixin as never], computed: { lang: () => 'es' }, render() {
      const schema = (this as unknown as { schema: Schema | false }).schema
      return h('p', schema ? String(schema.fields.length) : 'none')
    } })
    const wrapper = await mountSuspended(Spanish, { props: { type: 'node--page' } })
    await settle(() => expect(wrapper.text()).toBe('0'))
    expect(imported).toHaveBeenCalledWith('node--page--default--view', 'es')
    expect(await (wrapper.vm as unknown as { getSchema: (query: Record<string, string>) => Promise<unknown> }).getSchema({ resourceType: 'node--page', langcode: 'es' })).toEqual(spanish)
    expect(await createLegacyStore().dispatch('druxtSchema/get', { resourceType: 'node--page', langcode: 'es' })).toEqual(spanish)
  })

  // 1.x's schema and router entity mixins loaded in fetch(), so a wrapper read $fetchState.pending with no fetch()
  // of its own: the example site's SchemaComponent does.
  it('DruxtSchemaMixin and DruxtRouterEntityMixin: $fetchState.pending follows the loading, with no fetch() of their own', async () => {
    const pending = (vm: Record<string, unknown>) => h('p', String((vm.$fetchState as { pending: boolean }).pending))
    const schema = await mountSuspended(legacy(DruxtSchemaMixin, pending), { props: { type: 'node--page' } })
    await settle(() => expect(schema.text()).toBe('false'))
    const entity = await mountSuspended(legacy(DruxtRouterEntityMixin, pending), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle(() => expect(entity.text()).toBe('false'))
    // A wrapper with a fetch() of its own keeps its own state: the options mixin, global in a site, comes first.
    const own = defineComponent({ mixins: [legacyOptionsMixin as never, DruxtSchemaMixin as never], fetch() { (this as unknown as { own: boolean }).own = true }, data: () => ({ own: false }), render() { return h('p', `${String((this as unknown as { $fetchState: { pending: boolean } }).$fetchState.pending)}:${String((this as unknown as { own: boolean }).own)}`) } })
    const wrapper = await mountSuspended(own, { props: { type: 'node--page' } })
    await settle(() => expect(wrapper.text()).toBe('false:true'))
  })

  // 1.x's mixins loaded in fetch(), so a failed load was in $fetchState.error, and $fetch() loaded again.
  it('DruxtSchemaMixin: a failed load is in $fetchState.error, and $fetch() loads again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    vi.mocked(useNuxtApp().$druxtSchema.import).mockRejectedValueOnce(new Error('offline'))
    type State = { pending: boolean, error: Error | null, timestamp: number }
    const read = (vm: Record<string, unknown>) => h('p', `${String((vm.$fetchState as State).pending)}:${(vm.$fetchState as State).error?.message ?? 'none'}:${vm.schema ? (vm.schema as { id: string }).id : 'none'}`)
    const mixin = { mixins: [legacyOptionsMixin, DruxtSchemaMixin] } as unknown as Component
    const wrapper = await mountSuspended(legacy(mixin, read), { props: { type: 'node--page' } })
    await settle(() => expect(wrapper.text()).toBe('false:offline:none'))
    const vm = wrapper.vm as unknown as { $fetch: () => Promise<void>, $fetchState: State }
    expect(Date.now() - vm.$fetchState.timestamp).toBeLessThan(60_000)
    await vm.$fetch()
    await settle(() => expect(wrapper.text()).toBe('false:none:node--page--default--view'))
    // 1.x's $fetch() recorded a failure, and did not reject. The schema stays.
    vi.mocked(useNuxtApp().$druxtSchema.import).mockRejectedValueOnce(new Error('offline again'))
    await vm.$fetch()
    await settle(() => expect(wrapper.text()).toBe('false:offline again:node--page--default--view'))
  })

  it('DruxtSchemaMixin: a component with a fetch() of its own runs that with $fetch()', async () => {
    let runs = 0
    const own = defineComponent({ mixins: [legacyOptionsMixin as never, DruxtSchemaMixin as never], fetch() { runs += 1 }, render: () => h('p') } as never)
    const wrapper = await mountSuspended(own, { props: { type: 'node--page' } as never })
    await settle()
    await (wrapper.vm as unknown as { $fetch: () => Promise<void> }).$fetch()
    expect(runs).toBe(2)
  })

  it('DruxtRouterEntityMixin: getResource() and getEntity() pass on the query and bypassCache', async () => {
    let vm: Record<string, unknown> = {}
    await mountSuspended(legacy(DruxtRouterEntityMixin, (self) => {
      vm = self
      return h('p')
    }), { props: { type: 'node--page', uuid: PAGE_UUID } })
    await settle()
    const read = vi.spyOn(useDruxtStore(), 'getResource')
    const query = { include: 'uid' }
    const asked = { type: 'node--page', id: PAGE_UUID, query, bypassCache: true }
    expect(await (vm.getResource as (query: object) => Promise<{ data: { id: string } }>)(asked)).toMatchObject({ data: { id: PAGE_UUID } })
    expect(await (vm.getEntity as (query: object) => Promise<{ id: string }>)(asked)).toMatchObject({ id: PAGE_UUID })
    expect(read.mock.calls).toEqual([[{ ...asked, prefix: undefined }], [{ ...asked, prefix: undefined }]])
  })

  it('DruxtFieldMixin: the items from the model, for a value and for a relationship', async () => {
    const plain = await mountSuspended(legacy(DruxtFieldMixin, (vm) => h('p', JSON.stringify(vm.items))), { props: { schema: { id: 'title' }, value: 'One' } })
    expect(plain.text()).toBe('["One"]')
    const related = await mountSuspended(legacy(DruxtFieldMixin, (vm) => h('p', JSON.stringify(vm.items))), { props: { schema: { id: 'uid', settings: { display: { view_mode: 'teaser' } } }, relationship: true, modelValue: { data: { type: 'user--user', id: 'u1' } } } })
    expect(related.text()).toBe('[{"type":"user--user","uuid":"u1","mode":"teaser"}]')
  })

  // The 2.x module gives a wrapper its model as `modelValue` alone.
  it('the views pager and filters mixins: a modelValue with no value is the model, before the value\'s default', async () => {
    const shown = (vm: Record<string, unknown>) => h('p', JSON.stringify(vm.model))
    const model = async (mixin: Component, props: Record<string, unknown>) => (await mountSuspended(legacy(mixin, shown), { props })).text()
    expect(await model(DruxtViewsPagerMixin, { modelValue: 3 })).toBe('3')
    expect(await model(DruxtViewsFiltersMixin, { modelValue: { type: 'recipe' } })).toBe('{"type":"recipe"}')
    // A value that is given is the model, and the default is for a wrapper given neither.
    expect(await model(DruxtViewsPagerMixin, { value: 1, modelValue: 3 })).toBe('1')
    expect(await model(DruxtViewsPagerMixin, {})).toBe('0')
    expect(await model(DruxtViewsFiltersMixin, {})).toBe('{}')
  })

  // 1.x's pager emitted each change of its model, a return to the first page included.
  it('DruxtViewsPagerMixin: a pager given no value emits input for a return to its default', async () => {
    const pager = await mountSuspended(legacy(DruxtViewsPagerMixin, (vm) => h('button', { onClick: () => { vm.model = vm.model ? 0 : 2 } })))
    await pager.find('button').trigger('click')
    await pager.find('button').trigger('click')
    expect(pager.emitted('input')).toEqual([[2], [0]])
  })

  it('DruxtFieldMixin: a parent clears the model with undefined, and hears nothing of it', async () => {
    const Wrapper = legacy(DruxtFieldMixin, (vm) => h('p', JSON.stringify([vm.model ?? null, vm.items])))
    for (const prop of ['value', 'modelValue']) {
      const field = await mountSuspended(Wrapper, { props: { schema: { id: 'title' }, [prop]: 'old' } })
      expect(field.text()).toBe('["old",["old"]]')
      await field.setProps({ [prop]: undefined })
      expect(field.text(), prop).toBe('[null,[]]')
      expect(field.emitted('input'), prop).toBeUndefined()
      expect(field.emitted('update:modelValue'), prop).toBeUndefined()
    }
    // With both given, the one that is left is the model.
    const both = await mountSuspended(Wrapper, { props: { schema: { id: 'title' }, value: 'first', modelValue: 'second' } })
    await both.setProps({ value: undefined })
    expect(both.text()).toBe('["second",["second"]]')
    // A pager goes back to its first page.
    const pager = await mountSuspended(legacy(DruxtViewsPagerMixin, (vm) => h('p', String(vm.model))), { props: { modelValue: 3 } })
    await pager.setProps({ modelValue: undefined })
    expect(pager.text()).toBe('0')
    expect(pager.emitted('update:modelValue')).toBeUndefined()
  })

  it('the views filter, pager and sorts mixins: value in, input and update:modelValue out', async () => {
    const pager = await mountSuspended(legacy(DruxtViewsPagerMixin, (vm) => h('button', { onClick: () => { vm.model = 3 } }, `${vm.type}:${vm.model}`)), { props: { type: 'full', count: 10, value: 1 } })
    expect(pager.text()).toBe('full:1')
    await pager.find('button').trigger('click')
    await settle(() => expect(pager.emitted('input')?.at(-1)).toEqual([3]))
    expect(pager.emitted('update:modelValue')?.at(-1)).toEqual([3])
    const sorts = await mountSuspended(legacy(DruxtViewsSortsMixin, (vm) => h('p', `${vm.type}:${String(vm.model)}`)), { props: { modelValue: 'created' } })
    expect(sorts.text()).toBe('basic:created')
    // An emptied filter is an empty string, never true.
    const emptied = await mountSuspended(legacy(DruxtViewsFilterMixin, (vm) => h('p', JSON.stringify(vm.model))), { props: { filter: { id: 'title' }, value: '' } })
    expect(emptied.text()).toBe('""')
    const field = await mountSuspended(legacy(DruxtFieldMixin, (vm) => h('p', JSON.stringify(vm.model))), { props: { schema: { id: 'title' }, value: '' } })
    expect(field.text()).toBe('""')
    const filter = await mountSuspended(legacy(DruxtViewsFilterMixin, (vm) => h('p', `${(vm.filter as { id?: string }).id}:${String(vm.model)}`)), { props: { filter: { id: 'title' }, value: 'a' } })
    expect(filter.text()).toBe('title:a')
    await filter.setProps({ value: 'b' })
    await settle(() => expect(filter.text()).toBe('title:b'))
  })

  // 1.x's filters mixin had the model and no watcher on it. A filters wrapper emits when it chooses to, as a form
  // with an Apply button does.
  it('DruxtViewsFiltersMixin: the model changes with no input, and the wrapper emits its own', async () => {
    const filters = await mountSuspended(legacy(DruxtViewsFiltersMixin, (vm) => h('form', {
      onInput: () => { vm.model = { ...(vm.model as object), title: 'soup' } },
      onSubmit: () => (vm.$emit as (event: string, value: unknown) => void)('input', vm.model),
    }, JSON.stringify(vm.model))), { props: { filters: [{ id: 'title' }], value: { type: 'recipe' } } })
    expect(filters.text()).toBe('{"type":"recipe"}')
    await filters.find('form').trigger('input')
    await settle(() => expect(filters.text()).toBe('{"type":"recipe","title":"soup"}'))
    expect(filters.emitted('input')).toBeUndefined()
    expect(filters.emitted('update:modelValue')).toBeUndefined()
    await filters.find('form').trigger('submit')
    expect(filters.emitted('input')).toEqual([[{ type: 'recipe', title: 'soup' }]])
    // A value its parent sets still reaches the model.
    await filters.setProps({ value: { type: 'article' } })
    await settle(() => expect(filters.text()).toBe('{"type":"article"}'))
  })
})
