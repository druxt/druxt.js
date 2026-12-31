// cspell:ignore Mostrar submenú (Spanish, in a toggle label example)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mockNuxtImport, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, ref, useModel } from 'vue'
import type { Pinia } from 'pinia'
import type { Component } from 'vue'
import { clearNuxtData, useNuxtApp, useRouter, useRuntimeConfig, useState } from '#imports'
import { useDruxtModuleContext } from '@druxt/core/runtime'
// Auto-imported only when druxt.auth is set, which the typecheck app does not set.
import { useDruxtAuth } from '../../packages/core/src/runtime/auth'
import { useDruxtStore } from '@druxt/core/store'
import { missingWrappers } from '@druxt/core/devel'
import { renderTemplate, validateTemplateRequest } from '../../packages/core/src/runtime/utils/template'
import type { DruxtDevtoolsChannel } from '@druxt/devtools'
import { useDruxtRouterStore } from '@druxt/router/runtime'
import { menuKey } from '../../packages/menu/src/runtime/fetch'
import { useDruxtMenuStore } from '../../packages/menu/src/runtime/store'
import { DRUXT_MENU_SOURCE_STATE } from '../../packages/menu/src/runtime/plugins/menu'
import { druxtMenuProps } from '../../packages/menu/src/runtime/props'
import { useDruxtMenu } from '../../packages/menu/src/runtime/composables'
import { fromLinkset, fromMenuItems } from '../../packages/menu/src/runtime/tree/sources'
import { buildTree } from '../../packages/menu/src/runtime/tree/tree'
import DruxtMenuComponent from '../../packages/menu/src/runtime/components/DruxtMenu'
import type { DruxtMenuLink } from '../../packages/menu/src/runtime/types'
import { drupal, json, requested } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import linksetEn from '../unit/fixtures/menu/linkset.main.en.json'
import linksetEs from '../unit/fixtures/menu/linkset.main.es.json'
import menuItemsEn from '../unit/fixtures/menu/menu_items.main.en.json'
import { matchAnyPath, nest, payloadKeys, settle } from './helpers'
import { INHERITED_KEYS, UNKEPT_KEYS } from '../inherited'

enableAutoUnmount(afterEach)

// A sign-in and a sign-out reload the app. The page stays here, so its reads can be counted.
mockNuxtImport('reloadNuxtApp', () => async () => {})

// DruxtMenu one level deeper, so it keeps its own name and a stable useId(), with wrapper candidates of its own.
const menu = (components: Record<string, Component> = {}) => nest(defineComponent({ ...DruxtMenuComponent, components }) as Component)

type Reply = Parameters<typeof drupal>[0][string]
let calls: Call[]
const site = (routes: Record<string, Reply> = {}) => {
  const fake = drupal({
    'GET /en/system/menu/main/linkset': () => json(linksetEn),
    'GET /es/system/menu/main/linkset': () => json(linksetEs),
    ...routes,
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
}

/** The menu reads, without the index. */
const reads = () => requested(calls).filter((call) => call.includes('/system/menu/'))

// The development tools' channel, as the Nuxt DevTools tab reads it.
const channel = (): DruxtDevtoolsChannel => (useNuxtApp().$druxtDevtools as { channel: DruxtDevtoolsChannel }).channel

/** The source state, which the payload carries: `linkset`, as the server would have detected it. */
const source = () => useState(DRUXT_MENU_SOURCE_STATE)

beforeEach(() => {
  // The app has no wildcard pages, so the test adds the language routes the router module registers.
  const router = useRouter()
  for (const langcode of ['en', 'es']) {
    if (!router.hasRoute(`druxt-menu-test__${langcode}`)) {
      router.addRoute({ name: `druxt-menu-test__${langcode}`, path: `/${langcode}/:slug(.*)*`, component: { render: () => null }, meta: { langcode } })
    }
  }
  // No detection held from an earlier test, and the source the server would have sent.
  useDruxtMenuStore().resetSource()
  source().value = 'linkset'
  useDruxtMenuStore().flush()
  site()
})

afterEach(() => vi.restoreAllMocks())

/** A wrapper that records the propsData its module hands it. */
const recording = (seen: Array<Record<string, unknown>>) => defineComponent({
  props: druxtMenuProps,
  setup(_props, { slots }) {
    const module = useDruxtModuleContext()
    return () => {
      seen.push({ ...module!.propsData.value })
      return h('div', { class: 'recorded' }, slots.default?.())
    }
  },
})

describe('DruxtMenu', () => {
  it('reads the whole menu once, and renders every level in a nav, with the trail marked', async () => {
    const wrapper = await mountSuspended(menu(), { route: '/en/user/login' })
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))

    expect(reads()).toEqual(['GET /en/system/menu/main/linkset'])
    const nav = wrapper.find('nav')
    expect(nav.classes()).toEqual(['druxt-menu', 'druxt-menu--main'])
    // No source gives the menu's own label, and its machine name is no label.
    expect(nav.attributes('aria-label')).toBeUndefined()
    expect(nav.findAll(':scope > ul.druxt-menu__items > li').map((li) => li.find('a').text())).toEqual(['Home', 'Articles', 'Recipes', 'Explore', 'Drupal'])
    // Every level, with no JavaScript: no disclosure button, nothing hidden.
    expect(nav.findAll('li li li').map((li) => li.text())).toEqual(['Reset password'])
    expect(nav.find('button').exists()).toBe(false)
    expect(nav.find('[hidden]').exists()).toBe(false)
    // The trail: Explore, then Sign in, the active link.
    expect(nav.findAll('.druxt-menu__item--active-trail > a').map((a) => a.text())).toEqual(['Explore', 'Sign in'])
    const active = nav.find('a[aria-current="page"]')
    expect(active.text()).toBe('Sign in')
    expect(active.classes()).toEqual(['druxt-menu__link', 'druxt-menu__link--active'])
    expect(nav.find('.druxt-menu__item--active').find('a').text()).toBe('Sign in')
    expect(nav.find('a[href="https://www.drupal.org"]').exists()).toBe(true)
    expect([...missingWrappers.values()].find((entry) => entry.component === 'DruxtMenu')?.options).toEqual(['DruxtMenuMainEn', 'DruxtMenuDefaultEn', 'DruxtMenuMain', 'DruxtMenuDefault'])
  })

  // Drupal's own path for a term is `/taxonomy/term/<id>`, where a node's is `/node/<id>`.
  it.each([['taxonomy_term', '/taxonomy/term/5'], ['node', '/node/5']])('marks a link to the page\'s %s by its own path, on its aliased page', async (type, path) => {
    const items = buildTree(fromLinkset(linksetEn, 'en').map((link) => (link.title === 'Recipes' ? { ...link, url: `/en${path}` } : link)))
    const router = useDruxtRouterStore()
    const route = { entity: { type, bundle: 'tags', id: '5', uuid: 'c0c0c0c0-0000-4000-8000-000000000005' } } as never
    router.addRoute({ path: '/en/tags/vegan', route })
    router.setRoute('/en/tags/vegan')
    try {
      const wrapper = await mountSuspended(menu(), { props: { modelValue: items }, route: '/en/tags/vegan' })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      const current = () => wrapper.findAll('[aria-current="page"]').map((node) => node.text())
      expect(current()).toEqual(['Recipes'])
      // A cache clear empties the routes, and the page is still the entity's.
      router.flushRoutes()
      await settle()
      expect(current()).toEqual(['Recipes'])
    } finally {
      router.flushRoutes()
      router.route = {}
    }
  })

  // Only the router's middleware sets the active route. A page of the site's own without it leaves the one before.
  it('marks no link to the entity of the page before, on a page the router did not resolve', async () => {
    const items = buildTree(fromLinkset(linksetEn, 'en').map((link) => (link.title === 'Recipes' ? { ...link, url: '/en/node/5' } : link)))
    const router = useDruxtRouterStore()
    router.addRoute({ path: '/en/tags/vegan', route: { entity: { type: 'node', bundle: 'page', id: '5', uuid: 'c0c0c0c0-0000-4000-8000-000000000005' } } as never })
    router.setRoute('/en/tags/vegan')
    try {
      const wrapper = await mountSuspended(menu(), { props: { modelValue: items }, route: '/en/tags/vegan' })
      const current = () => wrapper.findAll('[aria-current="page"]').map((node) => node.text())
      await settle(() => expect(current()).toEqual(['Recipes']))
      await useRouter().push('/en/contact-us')
      await settle()
      expect(wrapper.find('nav').exists()).toBe(true)
      expect(current()).toEqual([])
    } finally {
      router.flushRoutes()
      router.route = {}
    }
  })

  it('marks only the active link with aria-current, and no trail parent, whatever the router matches', async () => {
    for (const [path, current] of [['/en/user/login', ['Sign in']], ['/en/user/login/2fa', []], ['/en', ['Home']]] as const) {
      const wrapper = await mountSuspended(menu(), { route: path })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      expect(wrapper.findAll('[aria-current]').map((node) => [node.text(), node.attributes('aria-current')]), path).toEqual(current.map((text) => [text, 'page']))
      wrapper.unmount()
    }
    // A parent that shares its child's URL is in the trail, and only the child is the current page.
    const items = buildTree(fromLinkset(linksetEn, 'en').map((link) => (link.title === 'Explore' ? { ...link, url: '/en/user/login' } : link)))
    const shared = await mountSuspended(menu(), { props: { modelValue: items }, route: '/en/user/login' })
    await settle(() => expect(shared.find('nav').exists()).toBe(true))
    expect(shared.findAll('[aria-current]').map((node) => node.text())).toEqual(['Sign in'])
    expect(shared.findAll('.druxt-menu__item--active-trail > a').map((a) => a.text())).toEqual(['Explore', 'Sign in'])
  })

  it('leaves the router\'s own active classes off every link, as Druxt\'s classes carry the state', async () => {
    for (const path of ['/en', '/en/user/login', '/en/articles/give-it-a-go']) {
      const wrapper = await mountSuspended(menu(), { route: path })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      expect(wrapper.html(), path).not.toContain('router-link')
      // The router marks a link active by its route's match, which lit Home on every prefixed page on a real site, and
      // NuxtLink turns an empty activeClass back into the router's. Each link is a custom NuxtLink around Druxt's own
      // anchor, which carries only Druxt's classes. test/standalone/generate.test.ts checks the written pages.
      const links = wrapper.findAllComponents({ name: 'NuxtLink' })
      expect(links.length).toBeGreaterThan(0)
      for (const link of links) expect(link.props('custom'), path).toBe(true)
      for (const anchor of wrapper.findAll('a')) expect(anchor.classes().every((name) => name.startsWith('druxt-')), path).toBe(true)
      wrapper.unmount()
    }
  })

  it('gives aria-current to the deepest rendered link of the trail when the active link is cut off', async () => {
    const wrapper = await mountSuspended(menu(), { props: { depth: 1 }, route: '/en/user/login' })
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
    expect(wrapper.findAll('[aria-current]').map((node) => [node.text(), node.attributes('aria-current')])).toEqual([['Explore', 'page']])
  })

  it('renders the depth asked for', async () => {
    const wrapper = await mountSuspended(menu(), { props: { depth: 1 }, route: '/en' })
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
    expect(wrapper.findAll('li').map((li) => li.find('a').text())).toEqual(['Home', 'Articles', 'Recipes', 'Explore', 'Drupal'])
    expect(wrapper.findAll('ul')).toHaveLength(1)
  })

  it('cuts the tree to minDepth, maxDepth and parentId', async () => {
    const titles = async (props: Record<string, unknown>) => {
      const wrapper = await mountSuspended(menu(), { props, route: '/en' })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      return wrapper.findAll('a').map((a) => a.text())
    }
    expect(await titles({ minDepth: 2 })).toEqual(['Sign in', 'Reset password'])
    expect(await titles({ maxDepth: 2 })).toEqual(['Home', 'Articles', 'Recipes', 'Explore', 'Sign in', 'Drupal'])
    expect(await titles({ parentId: '3' })).toEqual(['Sign in', 'Reset password'])
  })

  it('hands the default slot the items, the parent and the name', async () => {
    const seen: Array<Record<string, unknown>> = []
    await mountSuspended(menu(), {
      props: { parentId: '3' },
      route: '/en',
      slots: { default: (props: Record<string, unknown>) => { seen.push(props); return h('p', 'slot') } },
    })
    await settle(() => expect(seen.length).toBeGreaterThan(0))
    const last = seen.at(-1)!
    expect(Object.keys(last)).toEqual(['langcode', 'items', 'parentId', 'name', 'modelValue'])
    expect((last.items as DruxtMenuLink[]).map((item) => item.title)).toEqual(['Sign in'])
    expect(last).toMatchObject({ langcode: 'en', parentId: '3', name: 'main' })
    expect(last.modelValue).toBe(last.items)
  })

  it('renders the menu read after a flush that lands during the read', async () => {
    let first = true
    site({
      'GET /en/system/menu/main/linkset': () => {
        if (!first) return json({ linkset: [{ item: [{ href: '/en/fresh', title: 'Fresh', hierarchy: ['0'] }] }] })
        first = false
        useDruxtMenuStore().flush()
        return json({ linkset: [{ item: [{ href: '/en/stale', title: 'Stale', hierarchy: ['0'] }] }] })
      },
    })
    const wrapper = await mountSuspended(menu(), { route: '/en' })
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
    expect(wrapper.findAll('a').map((a) => a.text())).toEqual(['Fresh'])
  })

  it('builds no model for a menu unmounted during a flushed read', async () => {
    const pending: Array<() => void> = []
    site({ 'GET /en/system/menu/main/linkset': () => new Promise<Response>((resolve) => pending.push(() => resolve(json(linksetEn)))) })
    const emitted: unknown[] = []
    const Menu = menu()
    const show = ref(true)
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => (show.value ? h(Menu, { 'onUpdate:modelValue': (value: unknown) => emitted.push(value) }) : h('p', 'gone')),
    }), { route: '/en' })
    await settle(() => expect(pending).toHaveLength(1))
    useDruxtMenuStore().flush()
    show.value = false
    await settle(() => expect(wrapper.text()).toBe('gone'))
    pending.shift()!()
    await settle(() => expect(pending).toHaveLength(1))
    pending.shift()!()
    await settle()
    expect(emitted).toEqual([])
    expect(wrapper.text()).toBe('gone')
  })

  it('renders a site\'s DruxtMenuMain by the menu\'s name', async () => {
    const seen: Array<Record<string, unknown>> = []
    const wrapper = await mountSuspended(menu({ DruxtMenuMain: recording(seen), DruxtMenuDefault: defineComponent({ setup: () => () => h('p', 'default') }) }), { route: '/en' })
    await settle(() => expect(wrapper.find('.recorded').exists()).toBe(true))
    expect(wrapper.text()).not.toContain('default')
    expect((seen.at(-1)!.items as DruxtMenuLink[]).map((item) => item.title)).toEqual(['Home', 'Articles', 'Recipes', 'Explore', 'Drupal'])
    // A site wrapper renders its own root: the classes and the label land on it.
    expect(wrapper.find('.recorded').classes()).toEqual(['recorded', 'druxt-menu', 'druxt-menu--main'])
    expect(wrapper.find('.recorded').attributes('aria-label')).toBeUndefined()
  })

  it('names the nav by the label, or by the site\'s own aria attribute', async () => {
    const labelled = await mountSuspended(menu(), { props: { label: 'Main navigation' }, route: '/en' })
    await settle(() => expect(labelled.find('nav').attributes('aria-label')).toBe('Main navigation'))
    labelled.unmount()
    const byHeading = await mountSuspended(menu(), { attrs: { 'aria-labelledby': 'menu-heading' }, route: '/en' })
    await settle(() => expect(byHeading.find('nav').attributes('aria-labelledby')).toBe('menu-heading'))
    expect(byHeading.find('nav').attributes('aria-label')).toBeUndefined()
  })

  it('renders the list alone, with no nav, for a site that has one around the menu', async () => {
    const wrapper = await mountSuspended(menu(), { props: { wrapper: false }, route: '/en' })
    await settle(() => expect(wrapper.find('ul.druxt-menu__items').exists()).toBe(true))
    expect(wrapper.find('nav').exists()).toBe(false)
    expect(wrapper.findAll('.druxt-menu__items > li > a').map((a) => a.text())).toContain('Articles')
  })

  // 1.x passed the attributes a wrapper writes on the slot on to each of the menu's items.
  it('gives each item the attributes a wrapper writes on its slot', async () => {
    const DruxtMenuMain = defineComponent({ setup: (_, { slots }) => () => h('div', slots.default?.({ 'class': 'from-slot', 'data-slot': 'yes' })) })
    const wrapper = await mountSuspended(menu({ DruxtMenuMain }), { props: { depth: 1 }, route: '/en' })
    await settle(() => expect(wrapper.findAll('li')).toHaveLength(5))
    expect(wrapper.findAll('li.druxt-menu__item.from-slot[data-slot="yes"]')).toHaveLength(5)
  })

  it('renders nothing for a menu with no links, even with a site class and a site wrapper', async () => {
    const DruxtMenuMain = defineComponent({ setup: () => () => h('div', { class: 'site-menu' }, 'Menu') })
    const wrapper = await mountSuspended(menu({ DruxtMenuMain }), { props: { modelValue: [] }, attrs: { class: 'hero' }, route: '/en' })
    await settle()
    expect(wrapper.html()).not.toContain('hero')
    expect(wrapper.find('nav').exists()).toBe(false)
    expect(wrapper.find('.site-menu').exists()).toBe(false)
  })

  it('renders a site\'s default slot for a menu with no links, which decides what an empty menu shows', async () => {
    const wrapper = await mountSuspended(menu(), {
      props: { modelValue: [] },
      route: '/en',
      slots: { default: (data: { items: unknown[] }) => h('p', { class: 'no-links' }, `${data.items.length} links`) },
    })
    await settle(() => expect(wrapper.find('.no-links').exists()).toBe(true))
    expect(wrapper.find('.no-links').text()).toBe('0 links')
  })

  it('renders a v-model menu without a request', async () => {
    const items = [{ id: 'given', title: 'Given', url: '/en/given', external: false, weight: 0, depth: 1, active: false, activeTrail: false, children: [] }]
    const wrapper = await mountSuspended(menu(), { props: { modelValue: items }, route: '/en' })
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
    expect(wrapper.findAll('a').map((a) => a.text())).toEqual(['Given'])
    expect(reads()).toEqual([])
  })

  it('hands a wrapper on defineModel() the items after hydration, without a request', async () => {
    const stored = menuKey('main', 'linkset')
    useDruxtMenuStore().links = { en: { [stored]: fromLinkset(linksetEn, 'en') } }
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtMenu:en:${JSON.stringify(['main', 0, 0, undefined, undefined, 0])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtMenuMain', options: ['DruxtMenuMain', 'DruxtMenuDefault'], settings: { source: 'linkset', query: {} },
      wrapperProps: ['modelValue'], listens: true, state: { key: JSON.stringify(['en', stored]) },
    }
    const firsts: unknown[] = []
    const ModelWrapper = defineComponent({
      props: { modelValue: { type: Array, default: undefined } },
      emits: ['update:modelValue'],
      setup(props) {
        const model = useModel(props, 'modelValue')
        firsts.push(model.value)
        return () => h('p', ((model.value || []) as DruxtMenuLink[]).map((item) => item.title).join(','))
      },
    })
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(menu({ DruxtMenuMain: ModelWrapper }), { route: '/en' })
      await settle(() => expect(wrapper.find('p').text()).toBe('Home,Articles,Recipes,Explore,Drupal'))
    } finally {
      nuxtApp.isHydrating = false
    }
    expect((firsts[0] as DruxtMenuLink[]).map((item) => item.title)).toEqual(['Home', 'Articles', 'Recipes', 'Explore', 'Drupal'])
    expect(calls).toHaveLength(0)
    expect(payloadKeys().filter((k) => k.startsWith('druxt:DruxtMenu:'))).toEqual([key])
  })

  // The browser after a server render: the payload's data and Pinia state, with nothing else held, and every request
  // refused, as a static site's browser has no Drupal to ask.
  it('renders from a replayed server render after hydration, with nothing held and every request refused', async () => {
    const Menu = menu()
    const first = await mountSuspended(Menu, { route: '/en/recipes' })
    await settle(() => expect(first.findAll('nav > ul > li > a').length).toBeGreaterThan(0))
    const titles = first.findAll('nav > ul > li > a').map((a) => a.text())
    const nuxtApp = useNuxtApp()
    // Copies, as the browser parses them from the page: none is an object this app produced.
    const data = JSON.parse(JSON.stringify(nuxtApp.payload.data)) as Record<string, unknown>
    const state = JSON.parse(JSON.stringify(nuxtApp.payload.state)) as Record<string, unknown>
    const pinia = JSON.parse(JSON.stringify((nuxtApp.$pinia as Pinia).state.value)) as Record<string, unknown>
    first.unmount()

    // The browser: empty stores and no async data, then what the payload carries, its data, its state and Pinia's, and
    // no backend.
    clearNuxtData()
    useDruxtStore().clearCache()
    useDruxtMenuStore().links = {}
    useDruxtMenuStore().resetSource()
    Object.assign(nuxtApp.payload.data, data)
    Object.assign(nuxtApp.payload.state, state)
    // The store exists already, so its state is set as hydration would have before it was made.
    useDruxtMenuStore().$patch(pinia.druxtMenu as never)
    const refused: string[] = []
    vi.stubGlobal('fetch', (input: RequestInfo | URL) => {
      refused.push(String(input instanceof Request ? input.url : input))
      return Promise.reject(new TypeError('fetch failed'))
    })
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(Menu, { route: '/en/recipes' })
      await settle(() => expect(wrapper.findAll('nav > ul > li > a').map((a) => a.text())).toEqual(titles))
      expect(wrapper.find('.druxt-menu__item--active-trail > a').text()).toBe('Recipes')
    } finally {
      nuxtApp.isHydrating = false
    }
    // Nor any read after it: a restore that missed would read again once the render is done.
    await settle()
    expect(refused).toEqual([])
  })

  it('reads the menu when a shared payload names a store entry this page\'s store lacks, as a shared prerender gives', async () => {
    // Another prerendered page's entry: its state names a key, but this page's menu store is empty.
    useDruxtMenuStore().links = {}
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtMenu:en:${JSON.stringify(['main', 0, 0, undefined, undefined, 0])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtWrapper', options: ['DruxtMenuMain', 'DruxtMenuDefault'], settings: { source: 'linkset', query: {} },
      wrapperProps: [], listens: false, state: { key: JSON.stringify(['en', menuKey('main', 'linkset')]) },
    }
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(menu(), { route: '/en' })
      await settle(() => expect(wrapper.findAll('nav > ul > li > a').map((a) => a.text())).toEqual(['Home', 'Articles', 'Recipes', 'Explore', 'Drupal']))
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(reads()).toEqual(['GET /en/system/menu/main/linkset'])
  })

  // A generated site's page has the menu an anonymous visitor may see. 1.x read the menu again as it mounted, for a
  // visitor whose browser already held a sign-in.
  it('reads the menu again with the visitor\'s access, for one who arrives signed in on a prerendered page', async () => {
    const nuxtApp = useNuxtApp()
    const auth = nuxtApp.$druxt.auth!
    auth.setTokens({ access_token: 'visitor', token_type: 'Bearer' })
    try {
      // The browser of a static site: the page's payload has the prerender's copy of the links, and no store.
      useDruxtMenuStore().links = {}
      source().value = 'linkset'
      const stored = menuKey('main', 'linkset')
      const key = `druxt:DruxtMenu:en:${JSON.stringify(['main', 0, 0, undefined, undefined, 0])}:wrapper`
      nuxtApp.payload.data[key] = {
        is: 'DruxtWrapper', options: ['DruxtMenuMain', 'DruxtMenuDefault'], settings: { source: 'linkset', query: {} },
        wrapperProps: [], listens: false, state: { key: JSON.stringify(['en', stored]), copy: fromLinkset(linksetEn, 'en') },
      }
      site({ 'GET /en/system/menu/main/linkset': () => json({ linkset: [{ item: [{ href: '/en/user', title: 'My account', hierarchy: ['0'] }] }] }) })
      nuxtApp.isHydrating = true
      const wrapper = await mountSuspended(menu(), { route: '/en' }).finally(() => { nuxtApp.isHydrating = false })
      // The page hydrates with the prerender's links, which are what its markup has.
      expect(wrapper.findAll('nav > ul > li > a').map((a) => a.text())).toEqual(['Home', 'Articles', 'Recipes', 'Explore', 'Drupal'])
      expect(reads()).toEqual([])
      // The end of hydration, as Nuxt marks it.
      await nuxtApp.callHook('app:suspense:resolve')
      await settle(() => expect(wrapper.findAll('a').map((a) => a.text())).toEqual(['My account']))
      expect(reads()).toEqual(['GET /en/system/menu/main/linkset'])
    } finally {
      auth.clearTokens()
    }
  })

  // Every menu of the page has a prerender's copy to replace. They are flushed together, so no menu's flush overtakes
  // the read another one's brought.
  it('finds the source and reads each menu once, for one who arrives signed in on a prerendered page with several', async () => {
    const nuxtApp = useNuxtApp()
    const auth = nuxtApp.$druxt.auth!
    auth.setTokens({ access_token: 'visitor', token_type: 'Bearer' })
    try {
      useDruxtMenuStore().links = {}
      source().value = 'jsonapi_menu_items'
      const document = (title: string) => ({ data: [{ type: 'menu_link_content--menu_link_content', id: title, attributes: { title, url: '/en/user', enabled: true, menu_name: 'main', parent: '', weight: 0 } }] })
      for (const name of ['main', 'footer']) {
        const key = `druxt:DruxtMenu:en:${JSON.stringify([name, 0, 0, undefined, undefined, 0])}:wrapper`
        nuxtApp.payload.data[key] = {
          is: 'DruxtWrapper', options: ['DruxtMenuDefault'], settings: { source: 'auto', query: {} },
          wrapperProps: [], listens: false, state: { key: JSON.stringify(['en', menuKey(name, 'jsonapi_menu_items')]), copy: fromMenuItems([document('Prerendered')] as never, 'en') },
        }
      }
      // Drupal takes a moment to answer, as it does for a real page.
      const later = async (body: unknown, status = 200) => {
        await new Promise((resolve) => setTimeout(resolve, 20))
        return json(body, status)
      }
      site({
        'GET /en/system/menu/main/linkset': () => later({}, 404),
        'GET /en/system/menu/footer/linkset': () => later({}, 404),
        'GET /en/jsonapi/menu_items/main': () => later(document('My account')),
        'GET /en/jsonapi/menu_items/footer': () => later(document('My orders')),
      })
      const Menu = menu()
      const page = defineComponent({ setup: () => () => ['main', 'footer', 'main'].map((name) => h(Menu, { name })) })
      nuxtApp.isHydrating = true
      const wrapper = await mountSuspended(page, { route: '/en' }).finally(() => { nuxtApp.isHydrating = false })
      expect(requested(calls)).toEqual([])
      await nuxtApp.callHook('app:suspense:resolve')
      await settle(() => expect(wrapper.findAll('a').map((a) => a.text())).toEqual(['My account', 'My orders', 'My account']))
      await settle()
      expect(requested(calls).sort()).toEqual([
        'GET /en/jsonapi/menu_items/footer',
        'GET /en/jsonapi/menu_items/main',
        'GET /en/system/menu/main/linkset',
      ])
      // Unmounted before the sign-out below, which would have the menus read again.
      wrapper.unmount()
    } finally {
      auth.clearTokens()
    }
  })

  // An anonymous visitor of the same page reads nothing: the prerender's copy is theirs.
  it('reads nothing for an anonymous visitor of a prerendered page', async () => {
    const nuxtApp = useNuxtApp()
    useDruxtMenuStore().links = {}
    const stored = menuKey('main', 'linkset')
    const key = `druxt:DruxtMenu:en:${JSON.stringify(['main', 0, 0, undefined, undefined, 0])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtWrapper', options: ['DruxtMenuMain', 'DruxtMenuDefault'], settings: { source: 'linkset', query: {} },
      wrapperProps: [], listens: false, state: { key: JSON.stringify(['en', stored]), copy: fromLinkset(linksetEn, 'en') },
    }
    nuxtApp.isHydrating = true
    const wrapper = await mountSuspended(menu(), { route: '/en' }).finally(() => { nuxtApp.isHydrating = false })
    await nuxtApp.callHook('app:suspense:resolve')
    await settle()
    expect(wrapper.findAll('nav > ul > li > a').map((a) => a.text())).toEqual(['Home', 'Articles', 'Recipes', 'Explore', 'Drupal'])
    expect(reads()).toEqual([])
  })

  // The page a browser loads has the menu store in its payload, beside the prerender's copy of the links. A client
  // navigation gets the copy alone.
  describe('on the prerendered page a browser loads', () => {
    const anonymous = ['Home', 'Articles', 'Recipes', 'Explore', 'Drupal']
    const titles = (wrapper: { findAll: (selector: string) => Array<{ text: () => string }> }) => wrapper.findAll('nav > ul > li > a').map((a) => a.text())
    const druxt = () => useRuntimeConfig().public.druxt as { staticBuild?: boolean }
    const auth = () => useNuxtApp().$druxt.auth!
    const signIn = {
      // The browser has the tokens.
      token: () => auth().setTokens({ access_token: 'visitor', token_type: 'Bearer' }),
      // The site's server has the tokens, and the browser a marker of the session.
      marker: () => {
        auth().options.session = true
        auth().setTokens({ access_token: '', token_type: 'Bearer' })
      },
      none: () => {},
    }

    /** A prerendered page's data: the menu's reference into the store, and the prerender's copy of its links. */
    const stored = menuKey('main', 'linkset')
    const data = () => ({
      [`druxt:DruxtMenu:en:${JSON.stringify(['main', 0, 0, undefined, undefined, 0])}:wrapper`]: {
        is: 'DruxtWrapper', options: ['DruxtMenuMain', 'DruxtMenuDefault'], settings: { source: 'auto', query: {} },
        wrapperProps: [], listens: false, state: { key: JSON.stringify(['en', stored]), copy: fromLinkset(linksetEn, 'en') },
      },
    })

    /** Loads the page: the payload as the prerender wrote it, hydrated, and then ready. */
    const load = async () => {
      const nuxtApp = useNuxtApp()
      nuxtApp.payload.prerenderedAt = 1
      useDruxtMenuStore().links = { en: { [stored]: fromLinkset(linksetEn, 'en') } }
      Object.assign(nuxtApp.payload.data, data())
      site({ 'GET /en/system/menu/main/linkset': () => json({ linkset: [{ item: [{ href: '/en/user', title: 'My account', hierarchy: ['0'] }] }] }) })
      nuxtApp.isHydrating = true
      const wrapper = await mountSuspended(menu(), { route: '/en' }).finally(() => { nuxtApp.isHydrating = false })
      // The page hydrates with the prerender's links, which are what its markup has.
      expect(titles(wrapper)).toEqual(anonymous)
      expect(reads()).toEqual([])
      await nuxtApp.callHook('app:suspense:resolve')
      await settle()
      await settle()
      return wrapper
    }

    afterEach(() => {
      delete useNuxtApp().payload.prerenderedAt
      for (const key of Object.keys(data())) delete useNuxtApp().static.data[key]
      delete druxt().staticBuild
      auth().clearTokens()
      delete auth().options.session
    })

    it.each([
      ['whose browser has the tokens, on a static build', 'token', true],
      ['whose browser has the tokens, beside a server', 'token', false],
      ['whose tokens the site\'s server has', 'marker', false],
    ] as const)('reads the menu once more with the access of a signed-in visitor %s', async (_, session, staticBuild) => {
      druxt().staticBuild = staticBuild
      signIn[session]()
      expect(auth().loggedIn).toBe(true)
      const first = await load()
      expect(titles(first)).toEqual(['My account'])
      expect(reads()).toEqual(['GET /en/system/menu/main/linkset'])
      first.unmount()
      // A navigation to another prerendered page loads its data, which has the prerender's copy. The menu is the
      // visitor's own, from the store, and nothing more is read.
      Object.assign(useNuxtApp().static.data, data())
      const next = await mountSuspended(menu(), { route: '/en/recipes' })
      await settle()
      expect(titles(next)).toEqual(['My account'])
      expect(reads()).toHaveLength(1)
      next.unmount()
    })

    it.each([
      ['an anonymous visitor', 'none', false],
      // No server is there to send the visitor's token, so Drupal would answer as it answered the build, or not at all.
      ['a visitor whose tokens a site\'s server has, on a static build', 'marker', true],
    ] as const)('keeps the prerender\'s menu, and reads nothing, for %s', async (_, session, staticBuild) => {
      druxt().staticBuild = staticBuild
      signIn[session]()
      const wrapper = await load()
      expect(titles(wrapper)).toEqual(anonymous)
      expect(reads()).toEqual([])
      wrapper.unmount()
    })
  })

  // A language prefix can be any path segment, one every object inherits a member for too, such as `constructor`.
  // The store can keep no menus under `__proto__` or `hasOwnProperty`.
  it.each(INHERITED_KEYS)('puts a prerender\'s copy of a menu under the prefix %s in the store only as the store\'s own', async (prefix) => {
    useDruxtMenuStore().links = {}
    const stored = menuKey('main', 'linkset')
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtMenu:${prefix}:${JSON.stringify(['main', 0, 0, undefined, undefined, 0])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtWrapper', options: ['DruxtMenuMain', 'DruxtMenuDefault'], settings: { source: 'linkset', query: {} },
      wrapperProps: [], listens: false, state: { key: JSON.stringify([prefix, stored]), copy: fromLinkset(linksetEn, 'en') },
    }
    const kept = !UNKEPT_KEYS.includes(prefix)
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(menu(), { props: { langcode: prefix }, route: '/en' })
      await settle()
      if (kept) expect(wrapper.findAll('nav > ul > li > a').map((a) => a.text())).toEqual(['Home', 'Articles', 'Recipes', 'Explore', 'Drupal'])
    } finally {
      nuxtApp.isHydrating = false
    }
    const links = useDruxtMenuStore().links
    expect(Object.getPrototypeOf(links)).toBe(Object.prototype)
    expect(Object.keys(links)).toEqual(kept ? [prefix] : [])
    if (kept) expect(Object.keys(links[prefix]!)).toEqual([stored])
  })

  // What the two JSON:API sources request: the query of `druxt.menu`, with a wrapper's own `druxt` query over it.
  it('reads with the query of druxt.menu, and with a wrapper\'s own druxt query over it', async () => {
    const { DRUXT_SETTINGS_DRUPAL_KEY } = await import('@druxt/core/settings')
    const drupalSettings = useState(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    drupalSettings.value = { menu: { source: 'jsonapi_menu_items', query: { requiredOnly: true } } }
    site({ 'GET /en/jsonapi/menu_items/main': () => json(menuItemsEn) })
    const fields = () => requested(calls).filter((call) => call.includes('/jsonapi/menu_items/main'))
      .map((call) => new URLSearchParams(call.split('?')[1]).get('fields[menu_link_content--menu_link_content]'))
    try {
      const plain = await mountSuspended(menu(), { route: '/en' })
      await settle(() => expect(plain.findAll('a').length).toBeGreaterThan(0))
      expect(fields()).toEqual(['enabled,menu_name,parent,title,url,weight'])
      plain.unmount()

      const Wrapper = defineComponent({ props: druxtMenuProps, druxt: { query: { fields: ['description'] } }, setup: (_props, { slots }) => () => h('div', slots.default?.()) })
      const themed = await mountSuspended(menu({ DruxtMenuMain: Wrapper }), { route: '/en' })
      await settle(() => expect(themed.findAll('a').length).toBeGreaterThan(0))
      expect(fields().at(-1)).toBe('description,enabled,menu_name,parent,title,url,weight')
    } finally {
      drupalSettings.value = {}
    }
  })

  it('reads once for two instances of main at different depths', async () => {
    const Menu = menu()
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [h(Menu, { depth: 1 }), h(Menu, { maxDepth: 2 })]),
    }), { route: '/en' })
    await settle(() => expect(wrapper.findAll('nav')).toHaveLength(2))
    expect(reads()).toEqual(['GET /en/system/menu/main/linkset'])
    expect(wrapper.findAll('nav').map((nav) => nav.findAll('a').length)).toEqual([5, 6])
  })

  // A page's language is the one served at its URL. With Spanish the default under /es, an unprefixed page is the
  // language served with no prefix, and its menu is that language's.
  it('reads an unprefixed page\'s menu in the language served with no prefix, when the default language has a prefix', async () => {
    const options = useNuxtApp().$druxt.options
    const before = { prefixes: options.prefixes, defaultLangcode: options.defaultLangcode }
    Object.assign(options, { prefixes: { en: '', es: 'es' }, defaultLangcode: 'es' })
    try {
      matchAnyPath()
      site({ 'GET /system/menu/main/linkset': () => json(linksetEn) })
      const wrapper = await mountSuspended(menu(), { route: '/how-to/troubleshooting' })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      expect(reads()).toEqual(['GET /system/menu/main/linkset'])
      expect(wrapper.find('a').text()).toBe('Home')
    } finally {
      Object.assign(options, before)
    }
  })

  it('reads the Spanish menu, and renders its titles, after a client language switch', async () => {
    const wrapper = await mountSuspended(menu(), { route: '/en' })
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
    expect(wrapper.find('a').text()).toBe('Home')

    await useRouter().push('/es/recipes')
    await settle(() => expect(wrapper.find('a').text()).toBe('Inicio'))
    expect(reads()).toEqual(['GET /en/system/menu/main/linkset', 'GET /es/system/menu/main/linkset'])
    expect(wrapper.text()).not.toContain('Articles')
    expect(wrapper.findAll('.druxt-menu__item--active-trail > a').map((a) => a.text())).toEqual(['Recetas'])
  })

  // 1.x's `isFetchCurrent()` kept the answer for a language the page had left away from the model.
  it.each([
    ['menu', { name: 'footer' }, 'GET /en/system/menu/footer/linkset'],
    ['language', { langcode: 'es' }, 'GET /es/system/menu/main/linkset'],
  ] as const)('tells its parent only the items of the %s it has moved on to', async (_name, next, path) => {
    const linkset = (title: string) => json({ linkset: [{ item: [{ href: '/x', title, hierarchy: ['0'] }] }] })
    let release = () => {}
    site({
      'GET /en/system/menu/main/linkset': () => new Promise<Response>((resolve) => { release = () => resolve(linkset('Before')) }),
      [path]: () => linkset('After'),
    })
    const heard: string[] = []
    const wrapper = await mountSuspended(menu(), { route: '/en', props: { 'langcode': 'en', 'onUpdate:modelValue': (value: unknown) => { heard.push((value as DruxtMenuLink[]).map((item) => item.title).join()) } } })
    await settle()
    await wrapper.setProps(next)
    await settle(() => expect(wrapper.text()).toBe('After'))
    release()
    await settle()
    expect(wrapper.text()).toBe('After')
    expect(heard).toContain('After')
    expect(heard).not.toContain('Before')
  })

  // 1.x's items were the module's `model`, so what a wrapper wrote rendered until the next read.
  it('renders the items a wrapper writes to the model, until its menu or language changes', async () => {
    const linkset = (title: string) => json({ linkset: [{ item: [{ href: '/x', title, hierarchy: ['0'] }] }] })
    site({
      'GET /en/system/menu/main/linkset': () => linkset('Drupal'),
      'GET /es/system/menu/main/linkset': () => linkset('Drupal es'),
      'GET /es/system/menu/footer/linkset': () => linkset('Footer'),
    })
    let api: ReturnType<typeof useDruxtMenu> | undefined
    const Wrapper = defineComponent({
      props: druxtMenuProps,
      setup: (props, { slots }) => {
        api = useDruxtMenu(props)
        return () => h('div', [h('p', api!.items.value.map((item) => item.title).join()), slots.default?.()])
      },
    })
    const wrapper = await mountSuspended(menu({ DruxtMenuMain: Wrapper, DruxtMenuFooter: Wrapper }), { route: '/en', props: { langcode: 'en' } })
    const shown = () => [wrapper.find('p').text(), wrapper.find('a').text()]
    await settle(() => expect(wrapper.find('p').text()).toBe('Drupal'))

    const write = async (title: string) => {
      api!.model.value = [{ ...(api!.model.value as DruxtMenuLink[])[0]!, title }]
      await settle(() => expect(shown()).toEqual([title, title]))
      expect(api!.find(title)).toHaveLength(1)
    }
    await write('Written')
    await write('Written again')
    const before = reads().length

    await wrapper.setProps({ langcode: 'es' })
    await settle(() => expect(shown()).toEqual(['Drupal es', 'Drupal es']))
    expect((api!.model.value as DruxtMenuLink[]).map((item) => item.title)).toEqual(['Drupal es'])
    // Writing reads nothing.
    expect(reads()).toHaveLength(before + 1)

    await write('Written in Spanish')
    await wrapper.setProps({ name: 'footer' })
    await settle(() => expect(shown()).toEqual(['Footer', 'Footer']))
  })

  // A write and a change in one tick: the change comes last, so its menu replaces what was written.
  it.each([
    ['name', { name: 'footer' }, 'Footer'],
    ['language', { langcode: 'es' }, 'Drupal es'],
  ])('replaces the items a wrapper writes in the tick its menu\'s %s changes', async (_, change, expected) => {
    const linkset = (title: string) => json({ linkset: [{ item: [{ href: '/x', title, hierarchy: ['0'] }] }] })
    site({
      'GET /en/system/menu/main/linkset': () => linkset('Drupal'),
      'GET /es/system/menu/main/linkset': () => linkset('Drupal es'),
      'GET /en/system/menu/footer/linkset': () => linkset('Footer'),
    })
    let api: ReturnType<typeof useDruxtMenu> | undefined
    const Wrapper = defineComponent({
      props: druxtMenuProps,
      setup: (props, { slots }) => {
        api = useDruxtMenu(props)
        return () => h('div', slots.default?.())
      },
    })
    const wrapper = await mountSuspended(menu({ DruxtMenuMain: Wrapper, DruxtMenuFooter: Wrapper }), { route: '/en', props: { langcode: 'en' } })
    await settle(() => expect(wrapper.find('a').text()).toBe('Drupal'))

    const items = api!.model.value as DruxtMenuLink[]
    api!.model.value = [{ ...items[0]!, title: 'Written' }]
    await wrapper.setProps(change)
    await settle()
    expect(wrapper.find('a').text()).toBe(expected)
    expect((api!.model.value as DruxtMenuLink[]).map((item) => item.title)).toEqual([expected])

    // A write after the change stays.
    api!.model.value = [{ ...items[0]!, title: 'Written after' }]
    await settle()
    expect(wrapper.find('a').text()).toBe('Written after')
  })

  it('keeps the items a wrapper writes over a parent\'s v-model, which the parent then gives', async () => {
    const given = (title: string): DruxtMenuLink => ({ id: 'given', title, url: '/en/given', external: false, weight: 0, depth: 1, active: false, activeTrail: false, children: [] })
    const items = ref([given('Given')])
    let model: ReturnType<typeof useDruxtMenu>['model'] | undefined
    const Wrapper = defineComponent({
      props: druxtMenuProps,
      setup: (props, { slots }) => {
        model = useDruxtMenu(props).model
        return () => h('div', slots.default?.())
      },
    })
    const Menu = menu({ DruxtMenuMain: Wrapper })
    const langcode = ref('en')
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(Menu, { 'langcode': langcode.value, 'modelValue': items.value, 'onUpdate:modelValue': (value: DruxtMenuLink[]) => { items.value = value } }),
    }), { route: '/en' })
    await settle(() => expect(wrapper.text()).toBe('Given'))
    model!.value = [given('Written')]
    await settle(() => expect(wrapper.text()).toBe('Written'))
    expect(items.value.map((item) => item.title)).toEqual(['Written'])
    langcode.value = 'es'
    await settle()
    expect(wrapper.text()).toBe('Written')
    expect(reads()).toEqual([])
  })

  it('reads again when a browser login or logout flushes the menus', async () => {
    const wrapper = await mountSuspended(menu(), { route: '/en' })
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
    site({ 'GET /en/system/menu/main/linkset': () => json({ linkset: [{ item: [{ href: '/en/user', title: 'My account', hierarchy: ['0'] }] }] }) })
    const store = useDruxtMenuStore()
    store.flush()
    store.resetSource()
    await settle(() => expect(wrapper.findAll('a').map((a) => a.text())).toEqual(['My account']))
  })

  // A session change flushes the menus as the tokens change, and `useDruxtAuth()` then empties every cache.
  it.each([
    ['sign-out', true, false],
    ['sign-out through the site\'s server', true, true],
    ['password sign-in', false, false],
  ])('finds the source and reads the menu once more after a %s', async (_, signedIn, server) => {
    const auth = useNuxtApp().$druxt.auth!
    // The server ends the session it keeps, so the browser is signed out as the route answers.
    const logoutUrl = `${window.location.origin}/api/_druxt/auth/logout`
    if (server) auth.options.logoutUrl = logoutUrl
    const stop = useNuxtApp().$druxt.onRequest((event) => { if (event.type === 'end' && event.url.endsWith('/auth/logout')) auth.clearTokens() })
    if (signedIn) auth.setTokens({ access_token: 'visitor', token_type: 'Bearer' })
    const later = async (body: unknown, status = 200) => {
      await new Promise((resolve) => setTimeout(resolve, 20))
      return json(body, status)
    }
    const document = () => ({ data: [{ type: 'menu_link_content--menu_link_content', id: 'x', attributes: { title: auth.loggedIn ? 'My account' : 'Log in', url: '/en/user', enabled: true, menu_name: 'main', parent: '', weight: 0 } }] })
    site({
      'GET /en/system/menu/main/linkset': () => later({}, 404),
      'GET /en/jsonapi/menu_items/main': () => later(document()),
      'GET /oauth/userinfo': () => later({ sub: '1', name: 'Editor' }),
      [`POST ${logoutUrl}`]: () => new Response(null, { status: 204 }),
      [`POST ${window.location.origin}/api/_druxt/auth/token`]: () => json({ access_token: 'next', token_type: 'Bearer' }),
    })
    source().value = undefined
    let session!: ReturnType<typeof useDruxtAuth>
    const Menu = menu()
    const wrapper = await mountSuspended(defineComponent({ setup: () => { session = useDruxtAuth(); return () => h(Menu) } }), { route: '/en' })
    try {
      await settle(() => expect(wrapper.text()).toBe(signedIn ? 'My account' : 'Log in'))
      calls.length = 0
      await (signedIn ? session.logout() : session.loginWithPassword({ username: 'editor', password: 'sesame' }))
      await settle(() => expect(wrapper.text()).toBe(signedIn ? 'Log in' : 'My account'))
      await new Promise((resolve) => setTimeout(resolve, 100))
      expect(requested(calls).filter((call) => call.includes('/main'))).toEqual(['GET /en/system/menu/main/linkset', 'GET /en/jsonapi/menu_items/main'])
    } finally {
      wrapper.unmount()
      stop()
      delete auth.options.logoutUrl
      auth.clearTokens()
    }
  })

  // 1.x kept a menu's items on the page while it read again. Here a flush empties the menu at once, so the links
  // one visitor could see are never shown to the next, and the links come back when the read lands.
  it('shows no link of the last visitor while the read after a flush is out', async () => {
    const wrapper = await mountSuspended(menu(), { route: '/en' })
    await settle(() => expect(wrapper.findAll('a').length).toBeGreaterThan(0))
    let release: () => void = () => {}
    site({
      'GET /en/system/menu/main/linkset': () => new Promise<Response>((resolve) => {
        release = () => resolve(json({ linkset: [{ item: [{ href: '/en/user/login', title: 'Log in', hierarchy: ['0'] }] }] }))
      }),
    })
    const store = useDruxtMenuStore()
    store.flush()
    store.resetSource()
    await settle(() => expect(wrapper.findAll('a')).toHaveLength(0))
    release()
    await settle(() => expect(wrapper.findAll('a').map((a) => a.text())).toEqual(['Log in']))
  })

  // As on 1.x, where a flush brought a read and the read replaced what a wrapper had written.
  it('replaces the items a wrapper wrote with the menu read after a flush', async () => {
    const linkset = (title: string) => json({ linkset: [{ item: [{ href: '/x', title, hierarchy: ['0'] }] }] })
    site({ 'GET /en/system/menu/main/linkset': () => linkset('Drupal') })
    let model: ReturnType<typeof useDruxtMenu>['model'] | undefined
    const Wrapper = defineComponent({
      props: druxtMenuProps,
      setup: (props, { slots }) => {
        model = useDruxtMenu(props).model
        return () => h('div', slots.default?.())
      },
    })
    const wrapper = await mountSuspended(menu({ DruxtMenuMain: Wrapper }), { route: '/en' })
    await settle(() => expect(wrapper.text()).toBe('Drupal'))
    model!.value = [{ ...(model!.value as DruxtMenuLink[])[0]!, title: 'Written' }]
    await settle(() => expect(wrapper.text()).toBe('Written'))
    site({ 'GET /en/system/menu/main/linkset': () => linkset('Next visitor') })
    useDruxtMenuStore().flush()
    useDruxtMenuStore().resetSource()
    await settle(() => expect(wrapper.text()).toBe('Next visitor'))
  })

  it('reads a menu whose source failed to answer again when the menus are flushed, and not before', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    source().value = undefined
    site({ 'GET /en/system/menu/main/linkset': () => json({ errors: [] }, 502) })
    const wrapper = await mountSuspended(menu(), { route: '/en' })
    await settle(() => expect(reads()).toHaveLength(1))
    await settle()
    expect(reads()).toHaveLength(1)
    const store = useDruxtMenuStore()
    // A flush of another language's menus is not this one's.
    store.flush({ prefix: 'es' })
    await settle()
    expect(reads()).toHaveLength(1)
    // Drupal is still away: the flush brings one read, and its failure no other.
    store.flush()
    await settle(() => expect(reads()).toHaveLength(2))
    await settle()
    expect(reads()).toHaveLength(2)
    site()
    useDruxtStore().clearCache()
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
  })

  it('reads a menu Drupal refused once, and again after a flush', async () => {
    site({ 'GET /en/system/menu/main/linkset': () => json({}, 403) })
    const wrapper = await mountSuspended(menu(), { route: '/en' })
    await settle(() => expect(reads()).toHaveLength(1))
    await settle()
    expect(reads()).toHaveLength(1)
    expect(wrapper.find('nav').exists()).toBe(false)
    site()
    useDruxtMenuStore().flush()
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
    expect(reads()).toHaveLength(1)
  })

  it('reads nothing after a flush for a menu given by v-model, and keeps its items', async () => {
    const calls: string[] = []
    site({ 'GET /en/system/menu/main/linkset': () => { calls.push('linkset'); return json(linksetEn) } })
    const items = [{ id: 'given', title: 'Given', url: '/en/given', external: false, weight: 0, depth: 1, active: false, activeTrail: false, children: [] }]
    const wrapper = await mountSuspended(menu(), { route: '/en', props: { modelValue: items } })
    await settle(() => expect(wrapper.findAll('a').map((a) => a.text())).toEqual(['Given']))
    const store = useDruxtMenuStore()
    store.flush()
    store.resetSource()
    await settle()
    expect(wrapper.findAll('a').map((a) => a.text())).toEqual(['Given'])
    expect(calls).toEqual([])
  })

  describe('the open model', () => {
    it('keeps a local open state, unbound, that starts at the trail, and emits each toggle', async () => {
      const opened: unknown[] = []
      const Menu = menu({
        DruxtMenuMain: defineComponent({
          props: druxtMenuProps,
          setup() {
            const { open, toggle } = useDruxtMenu()
            return () => h('button', { onClick: () => toggle('1') }, open.value.join(','))
          },
        }),
      })
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h(Menu, { 'onUpdate:open': (value: unknown) => opened.push(value) }),
      }), { route: '/en/user/password' })
      await settle(() => expect(wrapper.find('button').text()).toBe('3,3.0,3.0.0'))
      await wrapper.find('button').trigger('click')
      expect(wrapper.find('button').text()).toBe('3,3.0,3.0.0,1')
      expect(opened).toEqual([['3', '3.0', '3.0.0', '1']])
      await wrapper.find('button').trigger('click')
      expect(wrapper.find('button').text()).toBe('3,3.0,3.0.0')
    })

    it('follows v-model:open when bound', async () => {
      const open = ref<string[]>(['3'])
      const Menu = menu()
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h(Menu, { 'collapsible': true, 'open': open.value, 'onUpdate:open': (value: string[]) => { open.value = value } }),
      }), { route: '/en' })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      const toggle = () => wrapper.find('li li button')
      expect(wrapper.find('button').attributes('aria-expanded')).toBe('true')
      expect(toggle().attributes('aria-expanded')).toBe('false')
      await toggle().trigger('click')
      expect(open.value).toEqual(['3', '3.0'])
      await settle(() => expect(toggle().attributes('aria-expanded')).toBe('true'))
      open.value = []
      await settle(() => expect(wrapper.find('button').attributes('aria-expanded')).toBe('false'))
    })
  })

  it('renders a disclosure button and hides closed children when collapsible', async () => {
    const wrapper = await mountSuspended(menu(), { props: { collapsible: true }, route: '/en' })
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
    const explore = wrapper.find('.druxt-menu__item--expanded, li:has(> button)')
    const button = explore.find('button')
    expect(button.classes()).toEqual(['druxt-menu__toggle'])
    // Named by druxt.menu.toggleLabel, not by the link's title alone, which the link already says.
    expect(button.attributes()).toMatchObject({ 'type': 'button', 'aria-expanded': 'false', 'aria-label': 'Show Explore submenu' })
    const list = explore.find('ul')
    expect(list.attributes('hidden')).toBeDefined()
    expect(button.attributes('aria-controls')).toBe(list.attributes('id'))
    await button.trigger('click')
    expect(button.attributes('aria-expanded')).toBe('true')
    expect(list.attributes('hidden')).toBeUndefined()
    expect(explore.classes()).toContain('druxt-menu__item--expanded')
  })

  it('names the disclosure button from druxt.menu.toggleLabel, per langcode', async () => {
    const { DRUXT_SETTINGS_DRUPAL_KEY } = await import('@druxt/core/settings')
    const drupalSettings = useState(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    drupalSettings.value = { menu: { toggleLabel: { es: 'Mostrar el submenú %title' } } }
    try {
      const spanish = await mountSuspended(menu(), { props: { collapsible: true }, route: '/es' })
      await settle(() => expect(spanish.find('button').exists()).toBe(true))
      expect(spanish.find('button').attributes('aria-label')).toBe('Mostrar el submenú Explore')
      // A langcode the map does not name takes the default.
      const english = await mountSuspended(menu(), { props: { collapsible: true }, route: '/en' })
      await settle(() => expect(english.find('button').exists()).toBe(true))
      expect(english.find('button').attributes('aria-label')).toBe('Show Explore submenu')
    } finally {
      drupalSettings.value = {}
    }
  })

  it('gives a v-model menu the trail, siblings, search, open state and devtools entry from the given items', async () => {
    const link = (id: string, title: string, url: string, children: DruxtMenuLink[] = []): DruxtMenuLink =>
      ({ id, title, url, external: false, weight: 0, depth: 1, active: false, activeTrail: false, children })
    const items = [link('a', 'Alpha', '/en/alpha', [link('a.b', 'Beta', '/en/alpha/beta')]), link('c', 'Gamma', '/en/gamma')]
    let menuApi: ReturnType<typeof useDruxtMenu> | undefined
    const wrapper = await mountSuspended(menu({
      DruxtMenuMain: defineComponent({
        props: druxtMenuProps,
        setup(props) {
          menuApi = useDruxtMenu(props)
          return () => h('p', menuApi!.items.value.length)
        },
      }),
    }), { props: { modelValue: items }, route: '/en/alpha/beta' })
    await settle(() => expect(wrapper.find('p').text()).toBe('2'))
    expect(menuApi!.trail.value.map((item) => item.title)).toEqual(['Alpha', 'Beta'])
    expect(menuApi!.siblingsOf('c').map((item) => item.id)).toEqual(['a', 'c'])
    expect(menuApi!.find('beta').map((entry) => entry.id)).toEqual(['a.b'])
    expect(menuApi!.open.value).toEqual(['a', 'a.b'])
    const rows = () => (channel().snapshot().sections.find((item) => item.id === 'menus')?.blocks[0] as { rows: unknown[][] } | undefined)?.rows
    await settle(() => expect(rows()).toEqual([['main', 'en', 'v-model', 3, 'Alpha > Beta']]))
    expect(reads()).toEqual([])
  })

  it('gives a wrapper the trail as links, a link\'s siblings and a search over every link', async () => {
    let menuApi: ReturnType<typeof useDruxtMenu> | undefined
    const wrapper = await mountSuspended(menu({
      DruxtMenuMain: defineComponent({
        props: druxtMenuProps,
        setup(props) {
          menuApi = useDruxtMenu(props)
          return () => h('p', menuApi!.items.value.length)
        },
      }),
    }), { props: { depth: 1 }, route: '/es/user/login' })
    await settle(() => expect(wrapper.find('p').text()).toBe('5'))
    // The whole menu, whatever the instance's depth.
    expect(menuApi!.trail.value.map((link) => link.title)).toEqual(['Explore', 'Sign in'])
    expect(menuApi!.siblingsOf('3').map((link) => link.title)).toEqual(['Inicio', 'Artículos', 'Recetas', 'Explore', 'Drupal'])
    expect(menuApi!.find('ARTICULOS').map((entry) => entry.title)).toEqual(['Artículos'])
    expect(menuApi!.find('explore').map((entry) => entry.title)).toEqual(['Explore', 'Sign in', 'Reset password'])
    expect(menuApi!.name.value).toBe('main')
  })

  it('outputs no menu classes under druxt.classes menu false', async () => {
    const { DRUXT_SETTINGS_DRUPAL_KEY } = await import('@druxt/core/settings')
    const drupalSettings = useState(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    drupalSettings.value = { classes: { menu: false } }
    try {
      const wrapper = await mountSuspended(menu(), { route: '/en' })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      expect(wrapper.html()).not.toContain('druxt-menu')
      expect(wrapper.find('nav').attributes('class')).toBeUndefined()
    } finally {
      drupalSettings.value = {}
    }
  })

  describe('in the development tools', () => {
    // The template tool writes a starter wrapper from what a menu with no wrapper registers of itself.
    it('gives the template tool a starter that declares druxtMenuProps and reads the items from useDruxtMenu()', async () => {
      const wrapper = await mountSuspended(menu(), { route: '/en' })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      const { component, options, props, slots, template } = [...missingWrappers.values()].find((entry) => entry.component === 'DruxtMenu')!
      const source = renderTemplate(validateTemplateRequest({ component, name: options[0], props, slots, template }))
      expect(source).toContain('import { druxtMenuProps, useDruxtMenu } from \'@druxt/menu/runtime\'')
      expect(source).toContain('const props = defineProps(druxtMenuProps)')
      expect(source).toContain('const { items } = useDruxtMenu(props)')
      expect(source).toContain('<DruxtDebug :json="items" />')
    })

    it('lists each menu\'s source, count and trail in a Menus section', async () => {
      const Menu = menu()
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('div', [h(Menu, { depth: 1 }), h(Menu, { name: 'main', minDepth: 2 })]),
      }), { route: '/en/user/login' })
      await settle(() => expect(wrapper.findAll('nav')).toHaveLength(2))
      const section = () => channel().snapshot().sections.find((item) => item.id === 'menus')
      await settle(() => expect(section()?.blocks[0]).toMatchObject({ type: 'table', columns: ['menu', 'prefix', 'source', 'links', 'trail'] }))
      expect((section()!.blocks[0] as { rows: unknown[][] }).rows).toEqual([
        ['main', 'en', 'linkset', 7, 'Explore > Sign in'],
        ['main', 'en', 'linkset', 7, 'Explore > Sign in'],
      ])
      wrapper.unmount()
      expect(section()).toBeUndefined()
    })

    it('notes DRUXT_E09001 on the instance when no source is readable, and DRUXT_E09002 when a source failed', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const notes = () => channel().snapshot().modules.filter((m) => m.component === 'DruxtMenu').flatMap((m) => m.notes.map((note) => note.kind))

      source().value = null
      const none = await mountSuspended(menu(), { route: '/en' })
      await settle(() => expect(notes()).toEqual(['DRUXT_E09001']))
      none.unmount()

      source().value = undefined
      site({ 'GET /en/system/menu/main/linkset': () => json({ errors: [] }, 502) })
      const failed = await mountSuspended(menu(), { route: '/en' })
      await settle(() => expect(notes()).toEqual(['DRUXT_E09002']))
      expect(failed.find('nav').exists()).toBe(false)
    })
  })
})
