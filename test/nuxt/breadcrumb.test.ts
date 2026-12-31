// cspell:ignore Inicio Recetas Portada (Spanish titles)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import type { VueWrapper } from '@vue/test-utils'
import { defineComponent, h, ref, useModel } from 'vue'
import type { Component } from 'vue'
import { useNuxtApp, useRoute, useRouter, useState } from '#imports'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { getDruxtStores } from '@druxt/core/registry'
import { DRUXT_LANGUAGES_STATE } from '@druxt/core/runtime'
import { missingWrappers } from '@druxt/core/devel'
import { renderTemplate, validateTemplateRequest } from '../../packages/core/src/runtime/utils/template'
import { useDruxtRouterStore } from '@druxt/router/runtime'
import routeMiddleware from '../../packages/router/src/runtime/middleware/router'
import { useDruxtMenuStore } from '../../packages/menu/src/runtime/store'
import { DRUXT_MENU_SOURCE_STATE } from '../../packages/menu/src/runtime/plugins/menu'
import DruxtBreadcrumbComponent from '../../packages/breadcrumb/src/runtime/components/DruxtBreadcrumb'
import { druxtBreadcrumbProps } from '../../packages/breadcrumb/src/runtime/props'
import { useDruxtBreadcrumb } from '../../packages/breadcrumb/src/runtime/composables'
import type { DruxtCrumb } from '../../packages/breadcrumb/src/runtime/types'
import { BASE_URL, drupal, json, requested } from '../unit/fake-drupal'
import type { Call } from '../unit/fake-drupal'
import linksetEn from '../unit/fixtures/menu/linkset.main.en.json'
import linksetEs from '../unit/fixtures/menu/linkset.main.es.json'
import { matchAnyPath, nest, payloadKeys, settle } from './helpers'
import { INHERITED_KEYS, UNKEPT_KEYS } from '../inherited'

enableAutoUnmount(afterEach)

// DruxtBreadcrumb one level deeper, so it keeps its own name, with wrapper candidates of its own.
const breadcrumb = (components: Record<string, Component> = {}) => nest(defineComponent({ ...DruxtBreadcrumbComponent, components }) as Component)

type Reply = Parameters<typeof drupal>[0][string]

/** Decoupled Router's answer for a page, with the backend's absolute URLs, as Drupal sends them. */
const page = (path: string, label = path, extra: Record<string, unknown> = {}): Reply => () => json({
  resolved: `${BASE_URL}${path}`,
  isHomePath: false,
  label,
  entity: { canonical: `${BASE_URL}${path}`, type: 'node', bundle: 'page', id: '9', uuid: 'b0b0b0b0-0000-4000-8000-000000000099' },
  jsonapi: { individual: `${BASE_URL}/jsonapi/node/page/b0b0b0b0-0000-4000-8000-000000000099`, entryPoint: `${BASE_URL}/jsonapi` },
  ...extra,
})
const missing: Reply = () => json({ message: 'Unable to resolve path.' }, 404)
const failing: Reply = () => json({ message: 'Bad gateway' }, 502)

let calls: Call[]
/** The fake Drupal, with a translate-path answer per path. */
const site = (pages: Record<string, Reply> = {}, more: Record<string, Reply> = {}) => {
  const fake = drupal({
    ...Object.fromEntries(Object.entries(pages).map(([path, reply]) => [`GET /router/translate-path?path=${path}`, reply])),
    'GET /en/system/menu/main/linkset': () => json(linksetEn),
    ...more,
  })
  calls = fake.calls
  vi.stubGlobal('fetch', fake.fetch)
}

/** The router lookups, by path. */
const lookups = () => requested(calls).filter((call) => call.includes('translate-path')).map((call) => call.replace('GET /router/translate-path?path=', ''))

/** The crumbs as rendered: each item's text, its link and whether it is the current page. */
const rendered = (wrapper: Pick<VueWrapper, 'findAll'>) =>
  wrapper.findAll('nav > ol > li').map((li) => {
    const link = li.find('a')
    return [li.text(), link.exists() ? link.attributes('href') : undefined, li.attributes('aria-current')]
  })

beforeEach(() => {
  const router = useRouter()
  matchAnyPath()
  for (const langcode of ['en', 'es']) {
    if (!router.hasRoute(`druxt-breadcrumb-test__${langcode}`)) {
      router.addRoute({ name: `druxt-breadcrumb-test__${langcode}`, path: `/${langcode}/:slug(.*)*`, component: { render: () => null }, meta: { langcode } })
    }
  }
  const routerStore = useDruxtRouterStore()
  routerStore.flushRoutes()
  routerStore.route = {}
  useDruxtMenuStore().resetSource()
  useState(DRUXT_MENU_SOURCE_STATE).value = 'linkset'
  useDruxtMenuStore().flush()
  site()
})

afterEach(() => vi.restoreAllMocks())

describe('DruxtBreadcrumb', () => {
  describe('ported from 1.x', () => {
    it('root: renders the home crumb alone, as the current page, with no lookup', async () => {
      const wrapper = await mountSuspended(breadcrumb(), { route: '/' })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      const nav = wrapper.find('nav')
      expect(nav.classes()).toEqual(['druxt-breadcrumb'])
      expect(nav.attributes('aria-label')).toBe('Breadcrumb')
      expect(nav.find('ol').classes()).toEqual(['druxt-breadcrumb__items'])
      expect(nav.findAll('ol > li').map((li) => li.classes())).toEqual([['druxt-breadcrumb__item']])
      expect(rendered(wrapper)).toEqual([['Home', undefined, 'page']])
      expect(lookups()).toEqual([])
    })

    // Druxt's own sign-in pages are no Drupal path, and Drupal answers their lookup with a 404.
    it.each(['/callback', '/user/login'])('looks up no route on Druxt\'s own sign-in page %s', async (path) => {
      const wrapper = await mountSuspended(breadcrumb(), { route: path })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      expect(useRoute().name).toMatch(/^druxt-auth-/)
      expect(lookups()).toEqual([])
      expect(rendered(wrapper)[0]![0]).toBe('Home')
    })

    // A site can put the sign-in page under a page of Drupal's, or have read a route for a path above it.
    it.each([['the home crumb', true, [['Home', '/', undefined]]], ['nothing without the home crumb', false, []]])('renders %s on a sign-in page under a page the store has', async (_, home, expected) => {
      const routerStore = useDruxtRouterStore()
      routerStore.addRoute({ path: '/user', route: { label: 'User', isHomePath: false, resolvedPath: '/user' } })
      routerStore.addRoute({ path: '/user/login', route: { label: 'Log in', isHomePath: false, resolvedPath: '/user/login' } })
      const wrapper = await mountSuspended(breadcrumb(), { props: { home }, route: '/user/login' })
      await settle()
      expect(useRoute().name).toMatch(/^druxt-auth-/)
      expect(rendered(wrapper)).toEqual(expected)
      expect(lookups()).toEqual([])
      // Its trail is built from no route, so a flush of the routes reads nothing.
      routerStore.flushRoutes()
      await settle()
      expect(rendered(wrapper)).toEqual(expected)
      expect(lookups()).toEqual([])
    })

    it('level 1: renders the home crumb and the current page', async () => {
      site({ '/level-1': page('/level-1', 'Level 1') })
      const wrapper = await mountSuspended(breadcrumb(), { route: '/level-1' })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      expect(rendered(wrapper)).toEqual([['Home', '/', undefined], ['Level 1', undefined, 'page']])
      expect(wrapper.find('a').classes()).toEqual(['druxt-breadcrumb__link'])
      expect(lookups()).toEqual(['/level-1'])
    })

    it('level 2: renders the home crumb, the page above and the current page', async () => {
      site({ '/level-1': page('/level-1', 'Level 1'), '/level-1/level-2': page('/level-1/level-2', 'Level 2') })
      const wrapper = await mountSuspended(breadcrumb(), { route: '/level-1/level-2' })
      await settle(() => expect(wrapper.findAll('li')).toHaveLength(3))
      expect(rendered(wrapper)).toEqual([['Home', '/', undefined], ['Level 1', '/level-1', undefined], ['Level 2', undefined, 'page']])
    })

    // 1.x read `this.path || this.$route.path`, so an empty path, such as an alias still to arrive, read the route.
    it('empty path: builds the trail for the route, as for no path prop', async () => {
      site({ '/level-1': page('/level-1', 'Level 1') })
      const wrapper = await mountSuspended(breadcrumb(), { props: { path: '' }, route: '/level-1' })
      await settle(() => expect(wrapper.findAll('li')).toHaveLength(2))
      expect(rendered(wrapper)).toEqual([['Home', '/', undefined], ['Level 1', undefined, 'page']])
    })

    it('manual path: builds the trail for the path prop, not the route', async () => {
      site({ '/level-1': page('/level-1', 'Level 1'), '/level-1/level-2': page('/level-1/level-2', 'Level 2') })
      const wrapper = await mountSuspended(breadcrumb(), { props: { path: '/level-1/level-2' }, route: '/' })
      await settle(() => expect(wrapper.findAll('li')).toHaveLength(3))
      expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Level 1', 'Level 2'])
    })

    it('missing parent: skips a page above that Drupal does not know', async () => {
      site({ '/level-1': missing, '/level-1/level-2': page('/level-1/level-2', 'Level 2') })
      const wrapper = await mountSuspended(breadcrumb(), { route: '/level-1/level-2' })
      await settle(() => expect(wrapper.findAll('li')).toHaveLength(2))
      expect(rendered(wrapper)).toEqual([['Home', '/', undefined], ['Level 2', undefined, 'page']])
    })

    it('404 route: renders the home crumb alone for a path Drupal does not know', async () => {
      const seen: unknown[] = []
      const wrapper = await mountSuspended(breadcrumb(), {
        route: '/level-1/level-2',
        slots: { default: (props: Record<string, unknown>) => { seen.push(props.crumbs); return h('p', 'slot') } },
      })
      await settle(() => expect(seen.at(-1)).toEqual([{ text: 'Home', to: '/' }]))
      expect(wrapper.text()).toBe('slot')
    })

    it('multilingual home: links the home crumb to the prefixed front page, with no lookup of it', async () => {
      const wrapper = await mountSuspended(breadcrumb(), { route: '/en/level-1' })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      expect(rendered(wrapper)).toEqual([['Home', '/en', undefined]])
      expect(lookups()).toEqual(['/en/level-1'])
    })

    it('error: skips a page above whose lookup failed', async () => {
      site({ '/error': failing, '/error/level-2': page('/error/level-2', 'Level 2') })
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const wrapper = await mountSuspended(breadcrumb(), { route: '/error/level-2' })
      await settle(() => expect(wrapper.findAll('li')).toHaveLength(2))
      expect(rendered(wrapper)).toEqual([['Home', '/', undefined], ['Level 2', undefined, 'page']])
    })

    it('no home: renders nothing on the front page without the home crumb', async () => {
      const emitted: unknown[] = []
      const Breadcrumb = breadcrumb()
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('div', [h(Breadcrumb, { 'home': false, 'onUpdate:modelValue': (value: unknown) => emitted.push(value) })]),
      }), { route: '/' })
      await settle(() => expect(emitted).toEqual([[]]))
      expect(wrapper.find('nav').exists()).toBe(false)
      expect(wrapper.find('div').text()).toBe('')
    })

    it('custom default slot: hands the slot the crumbs, the langcode and the model', async () => {
      const seen: Array<Record<string, unknown>> = []
      await mountSuspended(breadcrumb(), {
        route: '/',
        slots: { default: (props: Record<string, unknown>) => { seen.push(props); return h('p', 'slot') } },
      })
      await settle(() => expect(seen.at(-1)?.crumbs).toEqual([{ text: 'Home', current: true }]))
      const last = seen.at(-1)!
      expect(Object.keys(last)).toEqual(['langcode', 'crumbs', 'modelValue'])
      expect(last.modelValue).toBe(last.crumbs)
    })

    it('watch: builds the trail again when the path, home or the route changes', async () => {
      site({ '/level-1': page('/level-1', 'Level 1'), '/other': page('/other', 'Other') })
      const path = ref<string | undefined>('/level-1')
      const home = ref(true)
      const Breadcrumb = breadcrumb()
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h(Breadcrumb, { path: path.value, home: home.value }),
      }), { route: '/' })
      await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Level 1']))
      home.value = false
      await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Level 1']))
      path.value = undefined
      home.value = true
      await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home']))
      await useRouter().push('/other')
      await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Other']))
    })
  })

  it('renders nothing for an empty trail, even with a site class', async () => {
    const wrapper = await mountSuspended(breadcrumb(), { props: { home: false }, attrs: { class: 'hero' }, route: '/' })
    await settle()
    expect(wrapper.html()).not.toContain('hero')
    expect(wrapper.find('nav').exists()).toBe(false)
  })

  it('reads a page with a query string from the lookup the route middleware made, with no second request', async () => {
    site({ '/level-1': page('/level-1', 'Level 1') })
    const to = { fullPath: '/level-1?page=2', path: '/level-1' } as Parameters<typeof routeMiddleware>[0]
    await routeMiddleware(to, to)
    expect(lookups()).toEqual(['/level-1'])
    const wrapper = await mountSuspended(breadcrumb(), { route: '/level-1?page=2' })
    await settle(() => expect(rendered(wrapper)).toEqual([['Home', '/', undefined], ['Level 1', undefined, 'page']]))
    expect(lookups()).toEqual(['/level-1'])
  })

  it('shares one lookup per path between two breadcrumbs whose trails overlap', async () => {
    site({ '/a': page('/a', 'A'), '/a/b': page('/a/b', 'B'), '/a/b/c': page('/a/b/c', 'C') })
    const Crumbs = breadcrumb()
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => [h(Crumbs, { path: '/a/b/c' }), h(Crumbs, { path: '/a/b' })],
    }), { route: '/' })
    await settle(() => expect(wrapper.findAll('nav')).toHaveLength(2))
    await settle(() => expect(wrapper.findAll('nav').map((nav) => nav.findAll('li').map((li) => li.text()))).toEqual([['Home', 'A', 'B', 'C'], ['Home', 'A', 'B']]))
    expect(lookups().sort()).toEqual(['/a', '/a/b', '/a/b/c'])
  })

  it('starts every lookup of the path and the paths above it before any answers', async () => {
    const pending: Array<() => void> = []
    const held = (path: string): Reply => (call) => new Promise<Response>((resolve) => pending.push(() => resolve((page(path, path.slice(1)) as (call: Call) => Response)(call))))
    site({ '/a': held('/a'), '/a/b': held('/a/b'), '/a/b/c': held('/a/b/c'), '/a/b/c/d': held('/a/b/c/d') })
    const wrapper = await mountSuspended(breadcrumb(), { route: '/a/b/c/d' })
    await settle(() => expect(pending).toHaveLength(4))
    expect(lookups().sort()).toEqual(['/a', '/a/b', '/a/b/c', '/a/b/c/d'])
    for (const release of pending) release()
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'a', 'a/b', 'a/b/c', 'a/b/c/d']))
  })

  it('takes the trail from a menu, with no router request', async () => {
    const wrapper = await mountSuspended(breadcrumb(), { props: { menu: 'main' }, route: '/en/user/login' })
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
    expect(rendered(wrapper)).toEqual([['Home', '/en', undefined], ['Explore', '/en/node', undefined], ['Sign in', undefined, 'page']])
    expect(lookups()).toEqual([])
    expect(requested(calls)).toEqual(['GET /en/system/menu/main/linkset'])
  })

  // Drupal's own path for a term is `/taxonomy/term/<id>`, where a node's is `/node/<id>`.
  it.each([['taxonomy_term', '/en/taxonomy/term/5'], ['node', '/en/node/5']])('ends a menu trail at the link to the page\'s %s by its own path, on its aliased page', async (type, href) => {
    const linkset = JSON.parse(JSON.stringify(linksetEn).replace('"/en/user/login"', JSON.stringify(href))) as typeof linksetEn
    site({}, { 'GET /en/system/menu/main/linkset': () => json(linkset) })
    const router = useDruxtRouterStore()
    router.addRoute({ path: '/en/tags/vegan', route: { entity: { type, bundle: 'tags', id: '5', uuid: 'c0c0c0c0-0000-4000-8000-000000000005' } } as never })
    router.setRoute('/en/tags/vegan')
    const wrapper = await mountSuspended(breadcrumb(), { props: { menu: 'main' }, route: '/en/tags/vegan' })
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
    await settle()
    expect(rendered(wrapper)).toEqual([['Home', '/en', undefined], ['Explore', '/en/node', undefined], ['Sign in', undefined, 'page']])
    expect(lookups()).toEqual([])
  })

  // The menu's link to a node by its own path, and a page of that node at its alias.
  describe('with a menu link to node 9 by its own path', () => {
    const linkset = () => json(JSON.parse(JSON.stringify(linksetEn).replace('"/en/user/login"', '"/en/node/9"')))
    const menuRoute = { 'GET /en/system/menu/main/linkset': linkset }
    const trail = [['Home', '/en', undefined], ['Explore', '/en/node', undefined], ['Sign in', undefined, 'page']]

    // Only the router's middleware sets the active route. A page of the site's own without it leaves the one before.
    it('ends the trail with the page itself after a page of that node, where the router\'s middleware does not run', async () => {
      const other = page('/en/contact-us', 'Contact us', { entity: { type: 'node', bundle: 'page', id: '7', uuid: 'c0c0c0c0-0000-4000-8000-000000000007' } })
      site({ '/en/tags/vegan': page('/en/tags/vegan', 'Vegan'), '/en/contact-us': other }, menuRoute)
      await useDruxtRouterStore().get('/en/tags/vegan')
      const wrapper = await mountSuspended(breadcrumb(), { props: { menu: 'main' }, route: '/en/tags/vegan' })
      await settle(() => expect(rendered(wrapper)).toEqual(trail))
      await useRouter().push('/en/contact-us')
      await settle(() => expect(rendered(wrapper).at(-1)).toEqual(['Contact us', undefined, 'page']))
      expect(useDruxtRouterStore().route.entity?.id).toBe('9')
    })

    // The routes are empty as the trail is read, so the page's entity is known after its lookup alone.
    it('ends the trail at that link again after a cache clear', async () => {
      site({ '/en/tags/vegan': page('/en/tags/vegan', 'Vegan') }, menuRoute)
      await useDruxtRouterStore().get('/en/tags/vegan')
      const wrapper = await mountSuspended(breadcrumb(), { props: { menu: 'main' }, route: '/en/tags/vegan' })
      await settle(() => expect(rendered(wrapper)).toEqual(trail))
      const menus = () => requested(calls).filter((call) => call.includes('/linkset'))
      expect([lookups().length, menus().length]).toEqual([1, 1])
      useDruxtRouterStore().flushRoutes()
      useDruxtMenuStore().flush()
      await settle(() => expect(menus()).toHaveLength(2))
      await settle()
      expect(rendered(wrapper)).toEqual(trail)
      expect(lookups()).toHaveLength(2)
    })
  })

  it('leaves the router\'s own active classes off every crumb link, from the menu and from the router', async () => {
    const fromMenu = await mountSuspended(breadcrumb(), { props: { menu: 'main' }, route: '/en/user/login' })
    await settle(() => expect(fromMenu.find('nav').exists()).toBe(true))
    expect(fromMenu.html()).not.toContain('router-link')
    // The router marks a link active by its route's match, which lit Home on every prefixed page on a real site, and
    // NuxtLink turns an empty activeClass back into the router's. Each crumb link is a custom NuxtLink around Druxt's
    // own anchor. test/standalone/generate.test.ts checks the written pages.
    const classes = (wrapper: typeof fromMenu) => wrapper.findAllComponents({ name: 'NuxtLink' }).map((link) => link.props('custom'))
    expect(classes(fromMenu)).toEqual([true, true])
    fromMenu.unmount()
    site({ '/en/level-1': page('/en/level-1', 'Level 1'), '/en/level-1/level-2': page('/en/level-1/level-2', 'Level 2') })
    const fromRouter = await mountSuspended(breadcrumb(), { route: '/en/level-1/level-2' })
    await settle(() => expect(rendered(fromRouter)).toHaveLength(3))
    expect(fromRouter.html()).not.toContain('router-link')
    expect(classes(fromRouter)).toEqual([true, true])
    expect(fromRouter.findAll('a').map((anchor) => anchor.classes())).toEqual([['druxt-breadcrumb__link'], ['druxt-breadcrumb__link']])
  })

  it('ends a menu trail with the page itself when the page is not in the menu, from the route\'s label', async () => {
    site({ '/en/recipes/borscht': page('/en/recipes/borscht', 'Borscht') }, { 'GET /en/system/menu/main/linkset': () => json(linksetEn) })
    const wrapper = await mountSuspended(breadcrumb(), { props: { menu: 'main' }, route: '/en/recipes/borscht' })
    await settle(() => expect(rendered(wrapper)).toHaveLength(3))
    expect(rendered(wrapper)).toEqual([['Home', '/en', undefined], ['Recipes', '/en/recipes', undefined], ['Borscht', undefined, 'page']])
  })

  it('reads the page\'s route after hydration when the store lacks it, for a page not in the menu', async () => {
    site({ '/en/recipes/borscht': page('/en/recipes/borscht', 'Borscht') })
    const { menuKey } = await import('../../packages/menu/src/runtime/fetch')
    const { fromLinkset } = await import('../../packages/menu/src/runtime/tree/sources')
    const stored = menuKey('main', 'linkset')
    useDruxtMenuStore().links = { en: { [stored]: fromLinkset(linksetEn, 'en') } }
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtBreadcrumb:en:${JSON.stringify(['/en/recipes/borscht', true, 'main', 0])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtWrapper', options: ['DruxtBreadcrumbDefault'], settings: {}, wrapperProps: [], listens: false,
      state: { read: { source: 'menu', path: '/en/recipes/borscht', lang: 'en', key: JSON.stringify(['en', stored]) } },
    }
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(breadcrumb(), { props: { menu: 'main' }, route: '/en/recipes/borscht' })
      await settle(() => expect(rendered(wrapper).at(-1)).toEqual(['Borscht', undefined, 'page']))
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(lookups()).toEqual(['/en/recipes/borscht'])
  })

  it('keeps a menu link the page itself as the current crumb, with no crumb added', async () => {
    const wrapper = await mountSuspended(breadcrumb(), { props: { menu: 'main' }, route: '/en/recipes' })
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
    expect(rendered(wrapper)).toEqual([['Home', '/en', undefined], ['Recipes', undefined, 'page']])
  })

  describe('with a path prop', () => {
    beforeEach(() => {
      useState(DRUXT_LANGUAGES_STATE).value = [{ langcode: 'en', prefix: 'en' }, { langcode: 'es', prefix: 'es' }]
    })
    afterEach(() => {
      useState(DRUXT_LANGUAGES_STATE).value = []
    })

    it('links the home crumb under the path\'s prefix, not the page\'s', async () => {
      site({ '/es/recetas': page('/es/recetas', 'Recetas') })
      const wrapper = await mountSuspended(breadcrumb(), { props: { path: '/es/recetas' }, route: '/' })
      await settle(() => expect(rendered(wrapper)).toHaveLength(2))
      expect(rendered(wrapper)).toEqual([['Home', '/es', undefined], ['Recetas', undefined, 'page']])
    })

    it('reads the menu trail under the path\'s prefix', async () => {
      site({}, { 'GET /es/system/menu/main/linkset': () => json(linksetEs) })
      const wrapper = await mountSuspended(breadcrumb(), { props: { path: '/es/recipes', menu: 'main' }, route: '/' })
      await settle(() => expect(rendered(wrapper)).toHaveLength(2))
      expect(rendered(wrapper)).toEqual([['Inicio', '/es', undefined], ['Recetas', undefined, 'page']])
    })

    it('ends with the page for a path outside the menu, with one home crumb', async () => {
      site({ '/es/recipes/borscht': page('/es/recipes/borscht', 'Borscht') }, { 'GET /es/system/menu/main/linkset': () => json(linksetEs) })
      const wrapper = await mountSuspended(breadcrumb(), { props: { path: '/es/recipes/borscht', menu: 'main' }, route: '/' })
      await settle(() => expect(rendered(wrapper)).toHaveLength(3))
      expect(rendered(wrapper)).toEqual([['Inicio', '/es', undefined], ['Recetas', '/es/recipes', undefined], ['Borscht', undefined, 'page']])
    })

    it('maps a prefix to its langcode, and a langcode prop to its prefix, en-gb under uk', async () => {
      useState(DRUXT_LANGUAGES_STATE).value = [{ langcode: 'en', prefix: '' }, { langcode: 'en-gb', prefix: 'uk' }]
      const drupalSettings = useState(DRUXT_SETTINGS_DRUPAL_KEY('default'))
      drupalSettings.value = { breadcrumb: { homeLabel: { 'en': 'Home', 'en-gb': 'Home page' } } }
      try {
        site({ '/uk/recipes': page('/uk/recipes', 'Recipes') })
        const byPath = await mountSuspended(breadcrumb(), { props: { path: '/uk/recipes' }, route: '/' })
        await settle(() => expect(rendered(byPath)).toHaveLength(2))
        expect(rendered(byPath)).toEqual([['Home page', '/uk', undefined], ['Recipes', undefined, 'page']])
        byPath.unmount()

        site({ '/uk/recipes': page('/uk/recipes', 'Recipes') })
        const byLangcode = await mountSuspended(breadcrumb(), { props: { path: '/uk/recipes', langcode: 'en-gb' }, route: '/' })
        await settle(() => expect(rendered(byLangcode)).toHaveLength(2))
        expect(rendered(byLangcode)[0]).toEqual(['Home page', '/uk', undefined])
      } finally {
        drupalSettings.value = {}
      }
    })

    it('takes the language from the langcode prop over the path', async () => {
      site({ '/recetas': page('/recetas', 'Recetas') })
      const wrapper = await mountSuspended(breadcrumb(), { props: { path: '/recetas', langcode: 'es' }, route: '/' })
      await settle(() => expect(rendered(wrapper)).toHaveLength(2))
      expect(rendered(wrapper)[0]).toEqual(['Home', '/es', undefined])
    })
  })

  // A page's language is the one served at its URL. With Spanish the default under /es, an unprefixed page is the
  // language served with no prefix: its home crumb is that language's, linked to its front page.
  it('builds an unprefixed page\'s trail in the language served with no prefix, when the default language has a prefix', async () => {
    const options = useNuxtApp().$druxt.options
    const before = { prefixes: options.prefixes, defaultLangcode: options.defaultLangcode }
    Object.assign(options, { prefixes: { en: '', es: 'es' }, defaultLangcode: 'es' })
    const languages = useState(DRUXT_LANGUAGES_STATE)
    const languagesBefore = languages.value
    languages.value = [{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'es', default: true }]
    const drupalSettings = useState(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    drupalSettings.value = { breadcrumb: { homeLabel: { en: 'Start', es: 'Portada' } } }
    try {
      matchAnyPath()
      site({ '/how-to': page('/how-to', 'How to') })
      const wrapper = await mountSuspended(breadcrumb(), { route: '/how-to' })
      await settle(() => expect(rendered(wrapper)).toHaveLength(2))
      expect(rendered(wrapper)).toEqual([['Start', '/', undefined], ['How to', undefined, 'page']])
    } finally {
      drupalSettings.value = {}
      languages.value = languagesBefore
      Object.assign(options, before)
    }
  })

  it('labels the home crumb with the menu\'s front page link on the menu source, Inicio under es', async () => {
    site({}, { 'GET /es/system/menu/main/linkset': () => json(linksetEs) })
    const wrapper = await mountSuspended(breadcrumb(), { props: { menu: 'main' }, route: '/es/recipes' })
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
    expect(rendered(wrapper)).toEqual([['Inicio', '/es', undefined], ['Recetas', undefined, 'page']])
  })

  it('labels the home crumb from an explicit homeLabel over the menu\'s front page title', async () => {
    const drupalSettings = useState(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    drupalSettings.value = { breadcrumb: { homeLabel: { en: 'Home', es: 'Portada' } } }
    try {
      site({}, { 'GET /es/system/menu/main/linkset': () => json(linksetEs) })
      const wrapper = await mountSuspended(breadcrumb(), { props: { menu: 'main' }, route: '/es/recipes' })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      expect(rendered(wrapper)[0]).toEqual(['Portada', '/es', undefined])
    } finally {
      drupalSettings.value = {}
    }
  })

  it('gives a wrapper the levels: the menu\'s siblings at each level, and none from the router', async () => {
    let api: ReturnType<typeof useDruxtBreadcrumb> | undefined
    const recording = defineComponent({
      props: druxtBreadcrumbProps,
      setup(props) {
        api = useDruxtBreadcrumb(props)
        return () => h('p', api!.crumbs.value.length)
      },
    })
    const fromMenu = await mountSuspended(breadcrumb({ DruxtBreadcrumbDefault: recording }), { props: { menu: 'main' }, route: '/en/user/login' })
    await settle(() => expect(fromMenu.find('p').text()).toBe('3'))
    expect(api!.levels.value.map((level) => [level.crumb.text, level.siblings.map((link) => link.title)])).toEqual([
      ['Home', []],
      ['Explore', ['Home', 'Articles', 'Recipes', 'Explore', 'Drupal']],
      ['Sign in', ['Sign in']],
    ])
    expect(api!.current.value).toEqual({ text: 'Sign in', current: true })
    fromMenu.unmount()

    site({ '/level-1': page('/level-1', 'Level 1') })
    const fromRouter = await mountSuspended(breadcrumb({ DruxtBreadcrumbDefault: recording }), { route: '/level-1' })
    await settle(() => expect(fromRouter.find('p').text()).toBe('2'))
    expect(api!.levels.value).toEqual([{ crumb: { text: 'Home', to: '/' }, siblings: [] }, { crumb: { text: 'Level 1', current: true }, siblings: [] }])
  })

  it('labels the home crumb from a homeLabel map by langcode, linking to the prefixed front page', async () => {
    const drupalSettings = useState(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    drupalSettings.value = { breadcrumb: { homeLabel: { en: 'Home', es: 'Inicio' } } }
    try {
      site({ '/es/recetas': page('/es/recetas', 'Recetas') })
      const wrapper = await mountSuspended(breadcrumb(), { route: '/es/recetas' })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      expect(rendered(wrapper)).toEqual([['Inicio', '/es', undefined], ['Recetas', undefined, 'page']])
    } finally {
      drupalSettings.value = {}
    }
  })

  it('renders the current crumb with aria-current and no link', async () => {
    site({ '/level-1': page('/level-1', 'Level 1') })
    const wrapper = await mountSuspended(breadcrumb(), { route: '/level-1' })
    await settle(() => expect(wrapper.find('[aria-current]').exists()).toBe(true))
    const current = wrapper.find('[aria-current]')
    expect(current.attributes('aria-current')).toBe('page')
    expect(current.text()).toBe('Level 1')
    expect(current.find('a').exists()).toBe(false)
    expect(wrapper.findAll('[aria-current]')).toHaveLength(1)
  })

  it('renders v-model crumbs without a request, the current one without a link even when it has one', async () => {
    const crumbs: DruxtCrumb[] = [{ text: 'Given', to: '/given' }, { text: 'Here', to: '/here', current: true }]
    const wrapper = await mountSuspended(breadcrumb(), { props: { modelValue: crumbs }, route: '/level-1' })
    await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
    expect(rendered(wrapper)).toEqual([['Given', '/given', undefined], ['Here', undefined, 'page']])
    expect(calls).toHaveLength(0)
  })

  it('keeps a breadcrumb given crumbs at mount apart from a plain one on the same page', async () => {
    site({ '/level-1': page('/level-1', 'Level 1') })
    const given: DruxtCrumb[] = [{ text: 'Given', current: true }]
    const Breadcrumb = breadcrumb()
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [h(Breadcrumb, { modelValue: given }), h(Breadcrumb)]),
    }), { route: '/level-1' })
    await settle(() => expect(wrapper.findAll('nav')).toHaveLength(2))
    await settle(() => expect(wrapper.findAll('nav').map((nav) => nav.findAll('li').map((li) => li.text()))).toEqual([['Given'], ['Home', 'Level 1']]))
    expect(lookups()).toEqual(['/level-1'])
  })

  it('keeps the backend\'s origin and the routes out of its payload entry', async () => {
    site({ '/level-1': page('/level-1', 'Level 1'), '/level-1/level-2': page('/level-1/level-2', 'Level 2') })
    const wrapper = await mountSuspended(breadcrumb(), { route: '/level-1/level-2' })
    await settle(() => expect(wrapper.findAll('li')).toHaveLength(3))
    const entries = payloadKeys().filter((key) => key.startsWith('druxt:DruxtBreadcrumb:'))
    expect(entries).toHaveLength(1)
    const entry = useNuxtApp().payload.data[entries[0]!] as { state: Record<string, unknown> }
    expect(entry.state).toEqual({ read: { source: 'path', path: '/level-1/level-2' } })
    expect(JSON.stringify(entry)).not.toContain(BASE_URL)
  })

  it('reads the trail when a shared payload names routes this page\'s store lacks, as a shared prerender gives', async () => {
    site({ '/level-1': page('/level-1', 'Level 1'), '/level-1/level-2': page('/level-1/level-2', 'Level 2') })
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtBreadcrumb:${JSON.stringify(['/level-1/level-2', true, undefined, 0])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtWrapper', options: ['DruxtBreadcrumbDefault'], settings: {},
      wrapperProps: [], listens: false, state: { read: { source: 'path', path: '/level-1/level-2' } },
    }
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(breadcrumb(), { route: '/level-1/level-2' })
      await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Level 1', 'Level 2']))
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(lookups().sort()).toEqual(['/level-1', '/level-1/level-2'])
  })

  it('reads again at most once per breadcrumb when a lookup leaves the store lacking, for two sharing a key', async () => {
    // A parent's lookup fails, so the store lacks it after every read: each breadcrumb's restore misses.
    site({ '/level-1/level-2': page('/level-1/level-2', 'Level 2'), '/level-1': failing })
    const Breadcrumb = breadcrumb()
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [h(Breadcrumb), h(Breadcrumb)]),
    }), { route: '/level-1/level-2' })
    await settle(() => expect(wrapper.findAll('nav')).toHaveLength(2))
    await new Promise((resolve) => setTimeout(resolve, 500))
    await settle()
    const parents = lookups().filter((path) => path === '/level-1')
    // One read, shared by the two. Its result came from this app, so neither reads again on the other's result, where
    // they once answered each other's miss without end.
    expect(parents).toEqual(['/level-1'])
  })

  it('reads again once, for two breadcrumbs that hydrate one entry, when the read still leaves the store lacking', async () => {
    site({ '/level-1/level-2': page('/level-1/level-2', 'Level 2'), '/level-1': failing })
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtBreadcrumb:${JSON.stringify(['/level-1/level-2', true, undefined, 0])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtWrapper', options: ['DruxtBreadcrumbDefault'], settings: {},
      wrapperProps: [], listens: false, state: { read: { source: 'path', path: '/level-1/level-2' } },
    }
    const Breadcrumb = breadcrumb()
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('div', [h(Breadcrumb), h(Breadcrumb)]) }), { route: '/level-1/level-2' })
      await settle(() => expect(wrapper.findAll('nav')).toHaveLength(2))
      await new Promise((resolve) => setTimeout(resolve, 500))
      await settle()
    } finally {
      nuxtApp.isHydrating = false
    }
    // Each misses on the server's entry and reads once. The other's result came from this app, so neither reads again.
    expect(lookups().filter((path) => path === '/level-1').length).toBeLessThanOrEqual(2)
  })

  it('hands a wrapper on defineModel() the crumbs after hydration, without a request', async () => {
    const routerStore = useDruxtRouterStore()
    routerStore.addRoute({ path: '/level-1', route: { label: 'Level 1', isHomePath: false, resolvedPath: '/level-1' } })
    routerStore.addRoute({ path: '/level-1/level-2', route: { label: 'Level 2', isHomePath: false, resolvedPath: '/level-1/level-2' } })
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtBreadcrumb:${JSON.stringify(['/level-1/level-2', true, undefined, 0])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtBreadcrumbDefault', options: ['DruxtBreadcrumbDefault'], settings: {},
      wrapperProps: ['modelValue'], listens: true, state: { read: { source: 'path', path: '/level-1/level-2' } },
    }
    const firsts: unknown[] = []
    const ModelWrapper = defineComponent({
      props: { modelValue: { type: Array, default: undefined } },
      emits: ['update:modelValue'],
      setup(props) {
        const model = useModel(props, 'modelValue')
        firsts.push(model.value)
        return () => h('p', ((model.value || []) as DruxtCrumb[]).map((crumb) => crumb.text).join(','))
      },
    })
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(breadcrumb({ DruxtBreadcrumbDefault: ModelWrapper }), { route: '/level-1/level-2' })
      await settle(() => expect(wrapper.find('p').text()).toBe('Home,Level 1,Level 2'))
    } finally {
      nuxtApp.isHydrating = false
    }
    expect((firsts[0] as DruxtCrumb[]).map((crumb) => crumb.text)).toEqual(['Home', 'Level 1', 'Level 2'])
    expect(calls).toHaveLength(0)
    expect(payloadKeys().filter((k) => k.startsWith('druxt:DruxtBreadcrumb:'))).toEqual([key])
  })

  it('builds the trail again when the routes are flushed, as a cache clear does', async () => {
    site({ '/level-1': page('/level-1', 'Level 1') })
    const wrapper = await mountSuspended(breadcrumb(), { route: '/level-1' })
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Level 1']))
    site({ '/level-1': page('/level-1', 'Level one') })
    useDruxtRouterStore().flushRoutes()
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Level one']))
  })

  // A `path` with no leading slash can be any text, one every object inherits a member for too. The router's store
  // holds its route only once it is resolved, and holds none under `__proto__` or `hasOwnProperty`.
  it.each(INHERITED_KEYS.filter((name) => !UNKEPT_KEYS.includes(name)))('builds the trail of the path %s from its own route, and again when the routes are flushed', async (name) => {
    site({ [name]: page(`/${name}`, 'Named') })
    const wrapper = await mountSuspended(breadcrumb(), { props: { path: name }, route: '/' })
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Named']))
    site({ [name]: page(`/${name}`, 'Renamed') })
    useDruxtRouterStore().flushRoutes()
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Renamed']))
  })

  // 1.x kept the crumbs on the page while it read again. Here the trail comes from the router's store, so a flush
  // leaves the home crumb alone until the lookups answer, and nothing read for the last visitor stays.
  it('shows the home crumb alone while the lookups after a flush are out', async () => {
    site({ '/level-1': page('/level-1', 'Level 1') })
    const wrapper = await mountSuspended(breadcrumb(), { route: '/level-1' })
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Level 1']))
    let release: () => void = () => {}
    const answer = page('/level-1', 'Level one') as () => Response
    site({ '/level-1': () => new Promise<Response>((resolve) => { release = () => resolve(answer()) }) })
    useDruxtRouterStore().flushRoutes()
    await settle(() => expect(lookups()).toEqual(['/level-1']))
    expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home'])
    release()
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Level one']))
  })

  // 1.x fetched once more when a flush happened while its fetch ran, so the trail it settled on was whole.
  it.each([
    ['its first read', false],
    ['the read after an earlier flush', true],
  ])('reads the trail again when a flush lands while %s is out', async (_name, earlier) => {
    let release: () => void = () => {}
    const held = (label: string): Reply => () => new Promise<Response>((resolve) => { release = () => resolve((page('/level-1', label) as () => Response)()) })
    site({ '/level-1': earlier ? page('/level-1', 'Level 1') : held('Level 1') })
    const wrapper = await mountSuspended(breadcrumb(), { route: '/level-1' })
    if (earlier) {
      await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Level 1']))
      site({ '/level-1': held('Level 1') })
      useDruxtRouterStore().flushRoutes()
    }
    await settle(() => expect(lookups()).toEqual(['/level-1']))
    // The flush overtakes the lookup that is out, which then stores nothing.
    useDruxtRouterStore().flushRoutes()
    const first = release
    site({ '/level-1': page('/level-1', 'Level one') })
    first()
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Level one']))
    expect(lookups()).toEqual(['/level-1'])
  })

  it('looks nothing up after a flush for a breadcrumb given its crumbs, and keeps them', async () => {
    site({ '/level-1': page('/level-1', 'Level 1') })
    const crumbs: DruxtCrumb[] = [{ text: 'Given', to: '/given' }, { text: 'Here', to: '/here', current: true }]
    const wrapper = await mountSuspended(breadcrumb(), { props: { modelValue: crumbs }, route: '/level-1' })
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Given', 'Here']))
    useDruxtRouterStore().flushRoutes()
    await settle()
    expect(rendered(wrapper).map(([text]) => text)).toEqual(['Given', 'Here'])
    expect(calls).toHaveLength(0)
  })

  it('builds the trail again when the page\'s own route is flushed, alone', async () => {
    site({ '/level-1': page('/level-1', 'Level 1') })
    const wrapper = await mountSuspended(breadcrumb(), { route: '/level-1' })
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Level 1']))
    site({ '/level-1': page('/level-1', 'Level one') })
    // One path, which the store removes in place: its routes object stays the same object.
    useDruxtRouterStore().flushRoutes({ path: '/level-1' })
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Level one']))
  })

  it('builds a menu trail again when the routes are flushed, for a page that is no link of the menu', async () => {
    const routes = { 'GET /es/system/menu/main/linkset': () => json(linksetEs) }
    site({ '/es/recipes/borscht': page('/es/recipes/borscht', 'Borscht') }, routes)
    const wrapper = await mountSuspended(breadcrumb(), { props: { path: '/es/recipes/borscht', menu: 'main' }, route: '/' })
    await settle(() => expect(rendered(wrapper).at(-1)).toEqual(['Borscht', undefined, 'page']))
    // The last crumb is the page's route title, which the menu does not hold.
    site({ '/es/recipes/borscht': page('/es/recipes/borscht', 'Borscht con costillas') }, routes)
    useDruxtRouterStore().flushRoutes()
    await settle(() => expect(rendered(wrapper).at(-1)).toEqual(['Borscht con costillas', undefined, 'page']))
  })

  it('reads a page above again when its route is flushed, alone', async () => {
    site({ '/a': page('/a', 'A'), '/a/b': page('/a/b', 'B') })
    const wrapper = await mountSuspended(breadcrumb(), { route: '/a/b' })
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'A', 'B']))
    site({ '/a': page('/a', 'A renamed') })
    useDruxtRouterStore().flushRoutes({ path: '/a' })
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'A renamed', 'B']))
    expect(lookups()).toEqual(['/a'])
  })

  it('reads a page above again when a flush of another path overtakes its lookup', async () => {
    let release: () => void = () => {}
    let asked = 0
    site({
      '/a': () => (asked++ ? (page('/a', 'A') as () => Response)() : new Promise<Response>((resolve) => { release = () => resolve((page('/a', 'A') as () => Response)()) })),
      '/a/b': page('/a/b', 'B'),
    })
    const wrapper = await mountSuspended(breadcrumb(), { route: '/a/b' })
    await settle(() => expect(useDruxtRouterStore().routes['/a/b']?.label).toBe('B'))
    useDruxtRouterStore().flushRoutes({ path: '/other' })
    release()
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'A', 'B']))
  })

  /** A breadcrumb whose path the test changes, with every value its parent hears. */
  const followed = async (first: string, props: Record<string, unknown> = {}) => {
    const path = ref(first)
    const heard: string[][] = []
    const Breadcrumb = breadcrumb()
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h(Breadcrumb, { ...props, 'path': path.value, 'onUpdate:modelValue': (value: DruxtCrumb[]) => { heard.push(value.map((crumb) => crumb.text)) } }),
    }), { route: '/' })
    return { path, heard, wrapper }
  }

  it.each([
    ['the router', {}],
    ['a menu', { menu: 'main' }],
  ])('gives its parent no trail of an earlier path when that read from %s ends last', async (_, props) => {
    let release: () => void = () => {}
    site({
      '/en/recipes/a': () => new Promise<Response>((resolve) => { release = () => resolve((page('/en/recipes/a', 'A') as () => Response)()) }),
      '/en/recipes/b': page('/en/recipes/b', 'B'),
    })
    const { path, heard, wrapper } = await followed('/en/recipes/a', { langcode: 'en', ...props })
    await settle(() => expect(lookups()).toContain('/en/recipes/a'))
    path.value = '/en/recipes/b'
    await settle(() => expect(rendered(wrapper).at(-1)![0]).toBe('B'))
    release()
    await settle()
    expect(rendered(wrapper).at(-1)![0]).toBe('B')
    expect(heard.length).toBeGreaterThan(0)
    expect(heard.filter((texts) => texts.includes('A'))).toEqual([])
  })

  it('builds the trail of the path it has now when flushes overtake every attempt to read the menu', async () => {
    site({ '/en/recipes/a': page('/en/recipes/a', 'A'), '/en/recipes/b': page('/en/recipes/b', 'B') })
    const { path, wrapper } = await followed('/en/recipes/a', { langcode: 'en', menu: 'main' })
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Recipes', 'A']))

    const store = useDruxtMenuStore()
    const get = store.get
    let overtaken = 2
    // The store gives nothing when a flush landed during each of its own attempts.
    vi.spyOn(store, 'get').mockImplementation((...args) => (overtaken-- > 0 ? Promise.resolve(undefined) : get.apply(store, args)))
    path.value = '/en/recipes/b'
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Recipes', 'B']))
  })

  it('labels a page outside the menu when a flush of the routes overtakes its lookup', async () => {
    let release: () => void = () => {}
    let asked = 0
    const answer = page('/en/recipes/borscht', 'Borscht') as () => Response
    site({ '/en/recipes/borscht': () => (asked++ ? answer() : new Promise<Response>((resolve) => { release = () => resolve(answer()) })) })
    const wrapper = await mountSuspended(breadcrumb(), { props: { menu: 'main' }, route: '/en/recipes/borscht' })
    await settle(() => expect(lookups()).toHaveLength(1))
    useDruxtRouterStore().flushRoutes()
    release()
    await settle(() => expect(rendered(wrapper).map(([text]) => text)).toEqual(['Home', 'Recipes', 'Borscht']))
  })

  // As on 1.x, where the crumbs were the model, until the next read replaced it.
  it.each([
    ['its path changes', 'path'],
    ['the routes are flushed', 'flush'],
  ])('renders the crumbs a wrapper writes to the model, until %s', async (_, ends) => {
    site({ '/level-1': page('/level-1', 'Level 1'), '/other': page('/other', 'Other') })
    let api: ReturnType<typeof useDruxtBreadcrumb> | undefined
    const Wrapper = defineComponent({
      props: druxtBreadcrumbProps,
      setup: (props, { slots }) => {
        api = useDruxtBreadcrumb(props)
        return () => h('nav', slots.default?.())
      },
    })
    const wrapper = await mountSuspended(breadcrumb({ DruxtBreadcrumbDefault: Wrapper }), { props: { path: '/level-1' }, route: '/' })
    const texts = () => rendered(wrapper).map(([text]) => text)
    await settle(() => expect(texts()).toEqual(['Home', 'Level 1']))
    api!.model.value = [{ text: 'Written', current: true }]
    await settle(() => expect(texts()).toEqual(['Written']))
    expect(api!.levels.value.map((level) => level.crumb.text)).toEqual(['Written'])
    if (ends === 'path') {
      await wrapper.setProps({ path: '/other' })
      await settle(() => expect(texts()).toEqual(['Home', 'Other']))
    } else {
      useDruxtRouterStore().flushRoutes()
      await settle(() => expect(texts()).toEqual(['Home', 'Level 1']))
    }
    expect((api!.model.value as DruxtCrumb[]).map((crumb) => crumb.text)).toEqual(texts())
  })

  // A write and a change in one tick: the change comes last, so its trail replaces what was written.
  it('replaces the crumbs a wrapper writes in the tick its path changes', async () => {
    site({ '/level-1': page('/level-1', 'Level 1'), '/other': page('/other', 'Other') })
    let api: ReturnType<typeof useDruxtBreadcrumb> | undefined
    const Wrapper = defineComponent({
      props: druxtBreadcrumbProps,
      setup: (props, { slots }) => {
        api = useDruxtBreadcrumb(props)
        return () => h('nav', slots.default?.())
      },
    })
    const wrapper = await mountSuspended(breadcrumb({ DruxtBreadcrumbDefault: Wrapper }), { props: { path: '/level-1' }, route: '/' })
    const texts = () => rendered(wrapper).map(([text]) => text)
    await settle(() => expect(texts()).toEqual(['Home', 'Level 1']))
    api!.model.value = [{ text: 'Written', current: true }]
    await wrapper.setProps({ path: '/other' })
    await settle()
    expect(texts()).toEqual(['Home', 'Other'])
    expect((api!.model.value as DruxtCrumb[]).map((crumb) => crumb.text)).toEqual(['Home', 'Other'])

    // A write after the change stays.
    api!.model.value = [{ text: 'Written after', current: true }]
    await settle()
    expect(texts()).toEqual(['Written after'])
  })

  it('outputs no breadcrumb classes under druxt.classes breadcrumb false', async () => {
    const drupalSettings = useState(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    drupalSettings.value = { classes: { breadcrumb: false } }
    try {
      const wrapper = await mountSuspended(breadcrumb(), { route: '/' })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      expect(wrapper.html()).not.toContain('druxt-breadcrumb')
      expect(wrapper.find('nav').attributes('aria-label')).toBe('Breadcrumb')
    } finally {
      drupalSettings.value = {}
    }
  })

  describe('in development', () => {
    // The template tool writes a starter wrapper from what a breadcrumb with no wrapper registers of itself.
    it('gives the template tool a starter that declares druxtBreadcrumbProps and reads the crumbs from useDruxtBreadcrumb()', async () => {
      const wrapper = await mountSuspended(breadcrumb(), { route: '/' })
      await settle(() => expect(wrapper.find('nav').exists()).toBe(true))
      const { component, options, props, slots, template } = [...missingWrappers.values()].find((entry) => entry.component === 'DruxtBreadcrumb')!
      const source = renderTemplate(validateTemplateRequest({ component, name: options[0], props, slots, template }))
      expect(source).toContain('import { druxtBreadcrumbProps, useDruxtBreadcrumb } from \'@druxt/breadcrumb/runtime\'')
      expect(source).toContain('const props = defineProps(druxtBreadcrumbProps)')
      expect(source).toContain('const { crumbs } = useDruxtBreadcrumb(props)')
      expect(source).toContain('<DruxtDebug :json="crumbs" />')
    })

    it('renders DRUXT_E10001 when Drupal fails to give the page\'s route', async () => {
      site({ '/level-1': failing })
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      const wrapper = await mountSuspended(breadcrumb(), { route: '/level-1' })
      await settle(() => expect(wrapper.find('.druxt-debug').exists()).toBe(true))
      expect(wrapper.text()).toContain('DRUXT_E10001')
      expect(wrapper.find('nav').exists()).toBe(false)
    })

    it('renders DRUXT_E10002 for a menu prop without @druxt/menu', async () => {
      // As an app without the menu module, whose plugin registers the menu store.
      const stores = getDruxtStores() as Record<string, unknown>
      const useMenuStore = stores.druxtMenu
      delete stores.druxtMenu
      try {
        const wrapper = await mountSuspended(breadcrumb(), { props: { menu: 'main' }, route: '/en/user/login' })
        await settle(() => expect(wrapper.find('.druxt-debug').exists()).toBe(true))
        expect(wrapper.text()).toContain('DRUXT_E10002')
        expect(calls).toHaveLength(0)
      } finally {
        stores.druxtMenu = useMenuStore
      }
    })
  })
})
