import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h } from 'vue'
import type { Component } from 'vue'
import { createError, useNuxtApp, useRouter, useState } from '#imports'
import { missingWrappers } from '@druxt/core/devel'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { DRUXT_LANGUAGES_STATE } from '@druxt/core/runtime'
import { useDruxtStore } from '@druxt/core/store'
import type { DruxtDevtoolsChannel } from '@druxt/devtools'
import { useDruxtRouterStore } from '@druxt/router/runtime'
import DruxtBlockRegionComponent from '../../packages/blocks/src/runtime/components/DruxtBlockRegion'
import { DRUXT_BLOCKS_STATE } from '../../packages/blocks/src/runtime/placements'
import { druxtBlockProps } from '../../packages/blocks/src/runtime/props'
import { useDruxtBlock } from '../../packages/blocks/src/runtime/composables'
import { trimPlacement } from '../../packages/blocks/src/runtime/server/placements'
import type { DruxtBlockPlacement } from '../../packages/blocks/src/runtime/types'
import { homeRoute, recipeRoute } from '../unit/fake-drupal'
import umamiEn from '../unit/fixtures/blocks/placements.umami.en.json'
import umamiEs from '../unit/fixtures/blocks/placements.umami.es.json'
import { matchAnyPath, nest, payloadKeys, settle } from './helpers'
import { INHERITED_KEYS, UNKEPT_KEYS } from '../inherited'

// When set, a region's read of a theme waits on it, so a test decides the order two reads end in.
const gate = vi.hoisted(() => ({ wait: undefined as ((lang?: string) => Promise<void>) | undefined }))
vi.mock('../../packages/blocks/src/runtime/placements', async (original) => {
  const module = await original<typeof import('../../packages/blocks/src/runtime/placements')>()
  return {
    ...module,
    useDruxtPlacements: () => {
      const placements = module.useDruxtPlacements()
      return { ...placements, get: (theme: string, lang?: string) => (gate.wait ? gate.wait(lang).then(() => placements.get(theme, lang)) : placements.get(theme, lang)) }
    },
  }
})

enableAutoUnmount(afterEach)

// DruxtBlockRegion one level deeper, so it keeps its own name, with wrapper candidates of its own.
const region = (components: Record<string, Component> = {}) => nest(defineComponent({ ...DruxtBlockRegionComponent, components }) as Component)

const EN = (umamiEn.data as unknown as DruxtBlockPlacement[]).map((resource) => trimPlacement(resource))
const ES = (umamiEs.data as unknown as DruxtBlockPlacement[]).map((resource) => trimPlacement(resource))

// What the site's placements route answers, by prefix name, and each request it gets.
const served = new Map<string, DruxtBlockPlacement[]>()
let requests: string[] = []
// When set, the placements route waits on it before it answers.
let hold: Promise<void> | undefined

/** A placement in the footer, with the visibility given. */
const footer = (id: string, visibility: DruxtBlockPlacement['attributes']['visibility'], weight = 0): DruxtBlockPlacement => ({
  type: 'block--block',
  id: `${id}-uuid`,
  attributes: { drupal_internal__id: id, plugin: 'system_powered_by_block', region: 'footer', theme: 'umami', weight, status: true, settings: { id: 'system_powered_by_block', label: id, label_display: 'visible' }, visibility, dependencies: {} },
})

// The development tools' channel, as the Nuxt DevTools tab reads it.
const channel = (): DruxtDevtoolsChannel => (useNuxtApp().$druxtDevtools as { channel: DruxtDevtoolsChannel }).channel

/** The ids of the blocks a region rendered, through the site's own wrapper. */
const rendered = (wrapper: { findAll: (s: string) => Array<{ attributes: (name: string) => string | undefined }> }) => wrapper.findAll('.site-block').map((p) => p.attributes('data-id'))

beforeAll(() => {
  for (const name of ['en', 'es', '-']) {
    // The served list is read at each request, so a test can change it.
    registerEndpoint(`/api/_druxt/blocks/umami/${name}`, async () => {
      requests.push(name)
      // The answer is the list served as the request arrives, however long it waits.
      const answer = served.get(name)
      if (hold) await hold
      if (!answer) throw createError({ statusCode: 404 })
      return answer
    })
  }
  // The site's wrapper for every block, which shows its label and its placement id: as the default, and for each plugin
  // under the theme, which outranks the bundled wrapper for the plugin.
  const SiteBlock = defineComponent({
    props: druxtBlockProps,
    setup(props) {
      const { block, label } = useDruxtBlock(props)
      return () => h('p', { 'class': 'site-block', 'data-id': block.value?.attributes.drupal_internal__id }, label.value)
    },
  })
  const app = useNuxtApp().vueApp
  for (const plugin of ['Default', 'BlockContentUmami', 'PageTitleBlockUmami', 'SystemBrandingBlockUmami', 'SystemMainBlockUmami', 'SystemMenuBlockUmami', 'ViewsBlockUmami', 'SystemPoweredByBlockUmami']) {
    app.component(`DruxtBlock${plugin}`, SiteBlock)
  }
})

beforeEach(() => {
  const router = useRouter()
  matchAnyPath()
  for (const langcode of ['en', 'es']) {
    if (!router.hasRoute(`druxt-blocks-test__${langcode}`)) {
      router.addRoute({ name: `druxt-blocks-test__${langcode}`, path: `/${langcode}/:slug(.*)*`, component: { render: () => null }, meta: { langcode } })
    }
  }
  hold = undefined
  gate.wait = undefined
  served.clear()
  served.set('en', EN)
  served.set('es', ES)
  requests = []
  useState(DRUXT_BLOCKS_STATE).value = {}
  useDruxtRouterStore().route = homeRoute as never
})

afterEach(() => {
  vi.restoreAllMocks()
  useState(DRUXT_LANGUAGES_STATE).value = []
})

describe('DruxtBlockRegion', () => {
  it('renders the region\'s visible blocks from one read of the theme, with no element of its own', async () => {
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami' }, route: '/en' })
    await settle(() => expect(rendered(wrapper)).toEqual(['umami_content']))
    expect(requests).toEqual(['en'])
    // The region's name defaults to content. Its candidates: the name and theme, then its default.
    expect([...missingWrappers.values()].find((entry) => entry.component === 'DruxtBlockRegion')?.options).toEqual([
      'DruxtBlockRegionContentUmamiEn',
      'DruxtBlockRegionContentEn',
      'DruxtBlockRegionContentUmami',
      'DruxtBlockRegionDefaultEn',
      'DruxtBlockRegionContent',
      'DruxtBlockRegionDefault',
    ])
    // Each block is a DruxtBlock, whose root carries its classes. The region adds no element around them.
    const block = wrapper.find('.site-block')
    expect(block.classes()).toEqual(['site-block', 'druxt-block', 'druxt-block--system-main-block'])
    expect(wrapper.findAll('div').filter((div) => div.find('.site-block').exists() && div.element !== wrapper.element)).toHaveLength(0)
  })

  it('sorts by weight and filters by visibility, again on a client navigation, with no read', async () => {
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'banner_top' }, route: '/en' })
    await settle(() => expect(rendered(wrapper)).toEqual(['umami_banner_home', 'umami_views_block__promoted_items_block_1']))

    useDruxtRouterStore().route = { ...recipeRoute, isHomePath: false } as never
    await useRouter().push('/en/recipes')
    await settle(() => expect(rendered(wrapper)).toEqual(['umami_banner_recipes']))
    expect(requests).toEqual(['en'])
  })

  // 0.26.0 (#1118): Drupal's URL prefix for a language is not always its langcode. The page a path condition sees
  // is the path after the prefix the URL has, whatever the langcode is.
  it('checks a path condition against the path after the URL\'s own prefix, which is not the langcode', async () => {
    const router = useRouter()
    if (!router.hasRoute('druxt-blocks-test__spanish')) {
      router.addRoute({ name: 'druxt-blocks-test__spanish', path: '/spanish/:slug(.*)*', component: { render: () => null }, meta: { langcode: 'es' } })
    }
    const options = useNuxtApp().$druxt.options
    const before = options.prefixes
    options.prefixes = { en: '', es: 'spanish' }
    try {
      useDruxtRouterStore().route = { ...recipeRoute, isHomePath: false, entity: { ...recipeRoute.entity, langcode: 'es' } } as never
      const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'banner_top' }, route: '/spanish/recipes' })
      await settle(() => expect(rendered(wrapper)).toEqual(['umami_banner_recipes']))
      expect(requests).toEqual(['es'])
    } finally {
      options.prefixes = before
    }
  })

  // Drupal's own path for a term is `/taxonomy/term/<id>`, where a node's is `/node/<id>`.
  it.each([['taxonomy_term', '/taxonomy/term/5'], ['node', '/node/5']])('checks a path condition against the own path of the page\'s %s, on its aliased page', async (type, pages) => {
    useDruxtRouterStore().route = { isHomePath: false, entity: { type, bundle: 'tags', id: '5', uuid: 'c0c0c0c0-0000-4000-8000-000000000005' } } as never
    served.set('en', [
      footer('umami_shown', { request_path: { id: 'request_path', negate: false, pages } }),
      footer('umami_hidden', { request_path: { id: 'request_path', negate: true, pages } }, 1),
    ])
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'footer' }, route: '/en/tags/vegan' })
    await settle(() => expect(rendered(wrapper)).toHaveLength(1))
    expect(rendered(wrapper)).toEqual(['umami_shown'])
  })

  // 1.x took the first segment off only when it was the language's own prefix.
  it('keeps the first segment of a site\'s own page that has a langcode and no language prefix', async () => {
    const router = useRouter()
    router.addRoute({ name: 'contact', path: '/contact', component: { render: () => null }, meta: { langcode: 'es' } })
    useDruxtRouterStore().route = {} as never
    served.set('es', [
      footer('umami_contact', { request_path: { id: 'request_path', negate: false, pages: '/contact' } }),
      footer('umami_front', { request_path: { id: 'request_path', negate: false, pages: '<front>' } }, 1),
    ])
    try {
      const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'footer' }, route: '/contact' })
      await settle(() => expect(rendered(wrapper)).toEqual(['umami_contact']))
    } finally {
      router.removeRoute('contact')
    }
  })

  // druxt-blocks 0.19.0: a region given a language took that language's own URL prefix off the path, on a route that
  // names no language too.
  it('shows a block limited to a path under a language prefix that is not the langcode, given the region\'s langcode', async () => {
    const options = useNuxtApp().$druxt.options
    const before = options.prefixes
    options.prefixes = { en: '', es: 'spanish' }
    try {
      registerEndpoint('/api/_druxt/blocks/umami/spanish', () => {
        requests.push('spanish')
        return ES
      })
      useDruxtRouterStore().route = { ...recipeRoute, isHomePath: false, entity: { ...recipeRoute.entity, langcode: 'es' } } as never
      const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'banner_top', langcode: 'es' }, route: '/spanish/recipes' })
      await settle(() => expect(rendered(wrapper)).toEqual(['umami_banner_recipes']))
    } finally {
      options.prefixes = before
    }
  })

  it('hands a custom default slot the visible blocks, the name and the theme', async () => {
    const seen: Array<Record<string, unknown>> = []
    await mountSuspended(region(), {
      props: { theme: 'umami', name: 'header' },
      route: '/en',
      slots: { default: (props: Record<string, unknown>) => { seen.push(props); return h('p', 'slot') } },
    })
    await settle(() => expect((seen.at(-1)?.blocks as unknown[] | undefined)?.length).toBe(2))
    const last = seen.at(-1)!
    expect(Object.keys(last)).toEqual(['langcode', 'blocks', 'name', 'theme', 'modelValue'])
    expect((last.blocks as DruxtBlockPlacement[]).map((block) => block.attributes.drupal_internal__id)).toEqual(['umami_branding', 'umami_main_menu'])
    expect(last).toMatchObject({ langcode: 'en', name: 'header', theme: 'umami' })
  })

  it('renders each block\'s own slot by its id in a site wrapper', async () => {
    const DruxtBlockRegionHeaderUmami = defineComponent({
      setup: (_props, { slots }) => () => h('header', { class: 'site-header' }, slots.umami_main_menu?.()),
    })
    const wrapper = await mountSuspended(region({ DruxtBlockRegionHeaderUmami }), { props: { theme: 'umami', name: 'header' }, route: '/en' })
    await settle(() => expect(rendered(wrapper)).toEqual(['umami_main_menu']))
    expect(wrapper.find('header.site-header').exists()).toBe(true)
  })

  // 1.x gave each block a ref on DruxtBlockRegion, named for the placement, and handed a block the attributes its slot
  // was rendered with. The default slot handed its own to every block.
  it('gives each block a ref on DruxtBlockRegion, and a block the attributes of its slot', async () => {
    served.set('en', [footer('first', []), footer('second', [], 1)])
    const DruxtBlockRegionFooterUmami = defineComponent({
      setup: (_props, { slots }) => () => h('footer', [
        h('div', { class: 'own' }, slots.first?.({ class: 'top' })),
        h('div', { class: 'all' }, slots.default?.({ class: 'every' })),
      ]),
    })
    const wrapper = await mountSuspended(region({ DruxtBlockRegionFooterUmami }), { props: { theme: 'umami', name: 'footer' }, route: '/en' })
    await settle(() => expect(rendered(wrapper)).toEqual(['first', 'first', 'second']))
    expect(wrapper.findAll('.own .site-block.top')).toHaveLength(1)
    expect(wrapper.findAll('.all .site-block.every')).toHaveLength(2)
    const refs = wrapper.findComponent({ name: 'DruxtBlockRegion' }).vm.$refs as Record<string, { $props?: { block?: DruxtBlockPlacement } } | undefined>
    expect(Object.keys(refs)).toEqual(['first', 'second'])
    expect(refs.second?.$props?.block?.id).toBe('second-uuid')
  })

  // A block's machine name is Drupal's own. It can be one every object inherits a member for, such as `constructor`.
  // A map of slots can hold none under `__proto__` or `hasOwnProperty`, so such a block has no slot of its own.
  it.each(INHERITED_KEYS)('renders a block named %s in its region, and in a slot of its own when a map can hold one', async (name) => {
    served.set('en', [footer('before', []), footer(name, [], 1)])
    // A site's wrapper that renders the block's own slot, when the region gives it one, and then every block.
    const DruxtBlockRegionFooterUmami = defineComponent({
      setup: (_props, { slots }) => () => h('footer', { class: 'site-footer' }, [
        h('div', { class: 'own' }, Object.hasOwn(slots, name) ? (slots as Record<string, () => never>)[name]!() : undefined),
        h('div', { class: 'all' }, slots.default?.()),
      ]),
    })
    const wrapper = await mountSuspended(region({ DruxtBlockRegionFooterUmami }), { props: { theme: 'umami', name: 'footer' }, route: '/en' })
    await settle(() => expect(rendered({ findAll: (selector) => wrapper.findAll(`.all ${selector}`) })).toEqual(['before', name]))
    expect(rendered({ findAll: (selector) => wrapper.findAll(`.own ${selector}`) })).toEqual(UNKEPT_KEYS.includes(name) ? [] : [name])
  })

  // The region's slots have a `default` of their own, which renders every block.
  it('renders a block named default once, with the region\'s other blocks', async () => {
    served.set('en', [footer('before', []), footer('default', [], 1)])
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'footer' }, route: '/en' })
    await settle(() => expect(rendered(wrapper)).toEqual(['before', 'default']))
  })

  it('reads again and renders the new region when its name or theme changes', async () => {
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'header' }, route: '/en' })
    await settle(() => expect(rendered(wrapper)).toEqual(['umami_branding', 'umami_main_menu']))
    await wrapper.setProps({ name: 'content' })
    await settle(() => expect(rendered(wrapper)).toEqual(['umami_content']))
    expect(requests).toEqual(['en'])
  })

  it('makes one placements read for every region of a theme, and none for their blocks', async () => {
    const Region = region()
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('div', [h(Region, { theme: 'umami', name: 'header' }), h(Region, { theme: 'umami', name: 'banner_top' }), h(Region, { theme: 'umami' })]),
    }), { route: '/en' })
    await settle(() => expect(rendered(wrapper)).toHaveLength(5))
    expect(requests).toEqual(['en'])
  })

  it('renders nothing for a region with no visible block, even with a site class', async () => {
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'sidebar' }, attrs: { class: 'hero' }, route: '/en' })
    await settle(() => expect(requests).toEqual(['en']))
    await settle()
    expect(wrapper.html()).not.toContain('hero')
  })

  it('hands a wrapper the blocks after hydration, with no request', async () => {
    useState<Record<string, DruxtBlockPlacement[]>>(DRUXT_BLOCKS_STATE).value = { 'umami:en': EN }
    const nuxtApp = useNuxtApp()
    // The inputs: the region, the theme, the page, and the router store's entity and front page flag.
    const key = `druxt:DruxtBlockRegion:en:${JSON.stringify(['header', 'umami', '/en', null, true])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtWrapper', options: ['DruxtBlockRegionHeaderUmami', 'DruxtBlockRegionDefault'], settings: {},
      // The server's decision, not one the browser makes again: only the main menu showed on the server's page.
      wrapperProps: [], listens: false, state: { blocks: ['umami_main_menu'], read: 'umami:en' },
    }
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'header' }, route: '/en' })
      await settle(() => expect(rendered(wrapper)).toEqual(['umami_main_menu']))
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(requests).toEqual([])
    expect(payloadKeys().filter((k) => k.startsWith('druxt:DruxtBlockRegion:'))).toEqual([key])
  })

  it('reads the placements when a shared payload names placements this page does not hold, as a shared prerender gives', async () => {
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtBlockRegion:en:${JSON.stringify(['header', 'umami', '/en', null, true])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtWrapper', options: ['DruxtBlockRegionHeaderUmami', 'DruxtBlockRegionDefault'], settings: {},
      wrapperProps: [], listens: false, state: { blocks: ['umami_branding', 'umami_main_menu'], read: 'umami:en' },
    }
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'header' }, route: '/en' })
      await settle(() => expect(rendered(wrapper)).toEqual(['umami_branding', 'umami_main_menu']))
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(requests).toEqual(['en'])
  })

  it('reads the Spanish placements, and renders their labels, after a client language switch', async () => {
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'header' }, route: '/en' })
    await settle(() => expect(wrapper.find('.site-block').text()).toBe('Site branding'))
    await useRouter().push('/es/recetas')
    await settle(() => expect(wrapper.find('.site-block').text()).toBe('Marca del sitio'))
    expect(requests).toEqual(['en', 'es'])
    expect(wrapper.text()).not.toContain('Site branding')
    expect(wrapper.text()).not.toContain('Main navigation')
  })

  // 1.x set a read's blocks only when it was still the current read.
  it('keeps the Spanish blocks when the English answer lands right after the Spanish one', async () => {
    useState<Record<string, DruxtBlockPlacement[]>>(DRUXT_BLOCKS_STATE).value = { 'umami:en': [footer('english', [])], 'umami:es': [footer('spanish', [])] }
    const release = new Map<string | undefined, () => void>()
    gate.wait = (lang) => new Promise((resolve) => { release.set(lang, resolve) })
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'footer', langcode: 'en' }, route: '/en' })
    await settle(() => expect([...release.keys()]).toEqual(['en']))
    await wrapper.setProps({ langcode: 'es' })
    await settle(() => expect([...release.keys()]).toEqual(['en', 'es']))
    // Both answers arrive in one turn, the newer read's first.
    release.get('es')!()
    release.get('en')!()
    await settle(() => expect(rendered(wrapper)).toHaveLength(1))
    await settle()
    expect(rendered(wrapper)).toEqual(['spanish'])
  })

  it('hides a block whose condition it cannot check, notes it, and shows it under visibility.unknown show', async () => {
    served.set('en', [
      footer('umami_roles', { user_role: { id: 'user_role', negate: false, roles: { editor: 'editor' } } }),
      footer('umami_open', {}, 1),
    ])
    const notes = () => channel().snapshot().modules.filter((m) => m.component === 'DruxtBlockRegion').flatMap((m) => m.notes.map((note) => [note.kind, note.title]))
    const hidden = await mountSuspended(region(), { props: { theme: 'umami', name: 'footer' }, route: '/en' })
    await settle(() => expect(rendered(hidden)).toEqual(['umami_open']))
    await settle(() => expect(notes()).toEqual([['DRUXT_E08003', expect.stringContaining('umami_roles')]]))
    expect(notes()[0]![1]).toContain('user_role')
    hidden.unmount()

    const drupalSettings = useState(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    drupalSettings.value = { blocks: { visibility: { unknown: 'show' } } }
    try {
      useState(DRUXT_BLOCKS_STATE).value = {}
      const shown = await mountSuspended(region(), { props: { theme: 'umami', name: 'footer' }, route: '/en' })
      await settle(() => expect(rendered(shown)).toEqual(['umami_roles', 'umami_open']))
    } finally {
      drupalSettings.value = {}
    }
  })

  it('decides again when the router store resolves the page after the region\'s first read', async () => {
    served.set('en', [
      footer('umami_articles', { 'entity_bundle:node': { id: 'entity_bundle:node', negate: false, bundles: { article: 'article' } } }),
      footer('umami_open', {}, 1),
    ])
    // No route middleware has run: the store has no route yet.
    useDruxtRouterStore().route = {} as never
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'footer' }, route: '/en/articles/give-it-a-go' })
    await settle(() => expect(rendered(wrapper)).toEqual(['umami_open']))
    useDruxtRouterStore().route = { ...recipeRoute, isHomePath: false, entity: { ...recipeRoute.entity, bundle: 'article', uuid: 'b0b0b0b0-0000-4000-8000-000000000020' } } as never
    await settle(() => expect(rendered(wrapper)).toEqual(['umami_articles', 'umami_open']))
    expect(requests).toEqual(['en'])
  })

  it('shows Umami\'s articles aside on an article, once the router store has the page, and not on a recipe', async () => {
    // Umami's placement, as its block layout stores it: a Views block in the sidebar, for article nodes.
    const aside: DruxtBlockPlacement = {
      type: 'block--block',
      id: 'a51de0b0-0000-4000-8000-000000000001',
      attributes: {
        drupal_internal__id: 'umami_views_block__articles_aside_block_1',
        plugin: 'views_block:articles_aside-block_1',
        region: 'sidebar',
        theme: 'umami',
        weight: 0,
        status: true,
        settings: { id: 'views_block:articles_aside-block_1', label: '', label_display: 'visible', views_label: 'More featured articles' },
        visibility: { 'entity_bundle:node': { id: 'entity_bundle:node', negate: false, context_mapping: { node: '@node.node_route_context:node' }, bundles: { article: 'article' } } },
        dependencies: { config: ['views.view.articles_aside'], module: ['node', 'views'], theme: ['umami'] },
      },
    }
    served.set('en', [aside])
    const article = { ...recipeRoute, isHomePath: false, label: 'Give it a go', entity: { ...recipeRoute.entity, bundle: 'article', id: '11', uuid: 'b0b0b0b0-0000-4000-8000-000000000021' } }
    // The router store resolves the article after the region's first read, as on a client navigation.
    useDruxtRouterStore().route = {} as never
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'sidebar' }, route: '/en/articles/give-it-a-go' })
    await settle(() => expect(requests).toEqual(['en']))
    // Until the region has decided on the page as it was, which the read's answer comes before.
    await settle()
    expect(rendered(wrapper)).toEqual([])
    useDruxtRouterStore().route = article as never
    await settle(() => expect(rendered(wrapper)).toEqual(['umami_views_block__articles_aside_block_1']))
    wrapper.unmount()

    useDruxtRouterStore().route = { ...recipeRoute, isHomePath: false } as never
    const recipe = await mountSuspended(region(), { props: { theme: 'umami', name: 'sidebar' }, route: '/en/recipes/borscht' })
    await settle(() => expect(requests).toEqual(['en']))
    await settle()
    expect(rendered(recipe)).toEqual([])
  })

  it('reads an unprefixed page as the default language, whatever its entity\'s langcode', async () => {
    useState(DRUXT_LANGUAGES_STATE).value = [{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'es' }]
    served.set('-', [
      footer('umami_english', { language: { id: 'language', negate: false, langcodes: { en: 'en' } } }),
      footer('umami_spanish', { language: { id: 'language', negate: false, langcodes: { es: 'es' } } }, 1),
    ])
    // An untranslated Spanish node, at an unprefixed path.
    useDruxtRouterStore().route = { ...recipeRoute, isHomePath: false, entity: { ...recipeRoute.entity, langcode: 'es' } } as never
    const node = await mountSuspended(region(), { props: { theme: 'umami', name: 'footer' }, route: '/recetas/borscht' })
    await settle(() => expect(rendered(node)).toEqual(['umami_english']))
    node.unmount()
    // A site page with no entity.
    useDruxtRouterStore().route = {} as never
    const page = await mountSuspended(region(), { props: { theme: 'umami', name: 'footer' }, route: '/about-us' })
    await settle(() => expect(rendered(page)).toEqual(['umami_english']))
    expect(requests).toEqual(['-'])
  })

  it('reads the placements again after the Druxt store\'s clearCache()', async () => {
    const first = await mountSuspended(region(), { props: { theme: 'umami', name: 'header' }, route: '/en' })
    await settle(() => expect(rendered(first)).toHaveLength(2))
    first.unmount()
    useDruxtStore().clearCache()
    const second = await mountSuspended(region(), { props: { theme: 'umami', name: 'content' }, route: '/en' })
    await settle(() => expect(rendered(second)).toEqual(['umami_content']))
    expect(requests).toEqual(['en', 'en'])
  })

  // 0.26.0 (#1115): a region on the page reads its placements again after a cache clear, as a sign-in or a sign-out
  // makes. The roles a block shows for may be the next visitor's.
  it('reads the placements again for a region that stays on the page through a clearCache()', async () => {
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'header' }, route: '/en' })
    await settle(() => expect(rendered(wrapper)).toHaveLength(2))
    const before = rendered(wrapper)
    expect(requests).toEqual(['en'])
    useDruxtStore().clearCache()
    await settle(() => expect(requests).toEqual(['en', 'en']))
    await settle(() => expect(rendered(wrapper)).toEqual(before))
  })

  // 0.26.0: the region shows what it has until the answer to the read after a clear arrives.
  it('keeps its blocks on the page while the read after a clearCache() is out', async () => {
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'header' }, route: '/en' })
    await settle(() => expect(rendered(wrapper)).toHaveLength(2))
    const before = rendered(wrapper)
    let release = () => {}
    hold = new Promise<void>((resolve) => { release = resolve })
    try {
      useDruxtStore().clearCache()
      // The read is out, and the page holds no placements.
      await settle(() => expect(requests).toEqual(['en', 'en']))
      await settle()
      expect(useState<Record<string, unknown>>(DRUXT_BLOCKS_STATE).value).toEqual({})
      expect(rendered(wrapper)).toEqual(before)
    } finally {
      release()
    }
    await settle(() => expect(useState<Record<string, unknown>>(DRUXT_BLOCKS_STATE).value).toHaveProperty('umami:en'))
    expect(rendered(wrapper)).toEqual(before)
  })

  // A read that a cache clear overtook was made for the last visitor. Its answer must not replace the newer one.
  it('keeps the placements read after a clearCache() when a read from before it lands later', async () => {
    const { useDruxtPlacements } = await import('../../packages/blocks/src/runtime/placements')
    let placements: ReturnType<typeof useDruxtPlacements> | undefined
    const Probe = defineComponent({
      setup() {
        placements = useDruxtPlacements()
        return () => null
      },
    })
    await mountSuspended(Probe)
    const ids = (list?: DruxtBlockPlacement[]) => list?.map((block) => block.attributes.drupal_internal__id)

    served.set('en', [footer('umami_before', {})])
    let release = () => {}
    hold = new Promise<void>((resolve) => { release = resolve })
    const before = placements!.get('umami', 'en')
    try {
      await settle(() => expect(requests).toEqual(['en']))
      // The clear, then the read after it, which answers at once.
      hold = undefined
      served.set('en', [footer('umami_after', {})])
      useDruxtStore().clearCache()
      expect(ids(await placements!.get('umami', 'en'))).toEqual(['umami_after'])
    } finally {
      release()
    }
    await before
    await settle()
    expect(ids(placements!.state.value['umami:en'])).toEqual(['umami_after'])
  })

  /** The page's placements, from a module that has made no read in this app yet. */
  const fresh = async () => {
    vi.resetModules()
    const { useDruxtPlacements } = await import('../../packages/blocks/src/runtime/placements')
    let placements: ReturnType<typeof useDruxtPlacements> | undefined
    await mountSuspended(defineComponent({
      setup() {
        placements = useDruxtPlacements()
        return () => null
      },
    }))
    return placements!
  }

  // A clear can overtake the only read there is, as one that a site's own component made. The answer is from before
  // the clear, so the placements are read once more.
  it('reads again for a caller whose read a clearCache() overtook, when nothing else has', async () => {
    const placements = await fresh()
    const ids = (list?: DruxtBlockPlacement[]) => list?.map((block) => block.attributes.drupal_internal__id)
    served.set('en', [footer('umami_before', {})])
    let release = () => {}
    hold = new Promise<void>((resolve) => { release = resolve })
    const read = placements.get('umami', 'en')
    await settle(() => expect(requests).toEqual(['en']))
    hold = undefined
    served.set('en', [footer('umami_after', {})])
    useDruxtStore().clearCache()
    release()
    expect(ids(await read)).toEqual(['umami_after'])
    expect(ids(placements.state.value['umami:en'])).toEqual(['umami_after'])
    expect(requests).toEqual(['en', 'en'])
  })

  // The page a server rendered brings its placements in the payload's state, and its components read none.
  it('takes the placements of a hydrated page with no request, and reads them after a clearCache()', async () => {
    useState(DRUXT_BLOCKS_STATE).value = { 'umami:en': [footer('umami_hydrated', {})] }
    const placements = await fresh()
    expect((await placements.get('umami', 'en')).map((block) => block.id)).toEqual(['umami_hydrated-uuid'])
    expect(requests).toEqual([])

    useState(DRUXT_BLOCKS_STATE).value = { 'umami:en': [footer('umami_hydrated', {})] }
    const again = await fresh()
    useDruxtStore().clearCache()
    expect(await again.get('umami', 'en')).toHaveLength(EN.length)
    expect(requests).toEqual(['en'])
  })

  it('throws a TypeError naming the theme for an empty one', async () => {
    const { useDruxtPlacements } = await import('../../packages/blocks/src/runtime/placements')
    const Probe = defineComponent({
      setup() {
        const placements = useDruxtPlacements()
        expect(() => placements.get('')).toThrow(TypeError)
        expect(() => placements.get('')).toThrow(/theme/)
        return () => null
      },
    })
    await mountSuspended(Probe)
    expect(requests).toEqual([])
  })

  it('renders DruxtDebug in development when the placements read fails', async () => {
    served.delete('en')
    const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'header' }, route: '/en' })
    await settle(() => expect(wrapper.text()).toContain('404'))
    expect(rendered(wrapper)).toEqual([])
  })

  describe('in the development tools', () => {
    it('lists each placement with its visibility decision and the reason', async () => {
      served.set('en', [...EN, footer('umami_roles', { user_role: { id: 'user_role', negate: false, roles: { editor: 'editor' } } })])
      const Region = region()
      const wrapper = await mountSuspended(defineComponent({
        setup: () => () => h('div', [h(Region, { theme: 'umami', name: 'banner_top' }), h(Region, { theme: 'umami', name: 'footer' })]),
      }), { route: '/en' })
      await settle(() => expect(rendered(wrapper)).toHaveLength(2))
      const section = () => channel().snapshot().sections.find((item) => item.id === 'blocks')
      await settle(() => expect(section()?.blocks[0]).toMatchObject({ type: 'table', columns: ['region', 'block', 'plugin', 'decision', 'reason'] }))
      expect((section()!.blocks[0] as { rows: unknown[][] }).rows).toEqual([
        ['banner_top', 'umami_banner_recipes', 'block_content:4c7d58a3-a45d-412d-9068-259c57e40541', 'hidden', 'not met: request_path'],
        ['banner_top', 'umami_banner_home', 'block_content:9aadf4a1-ded6-4017-a10d-a5e043396edf', 'shown', 'met: request_path'],
        ['banner_top', 'umami_views_block__promoted_items_block_1', 'views_block:promoted_items-block_1', 'shown', 'met: request_path'],
        ['footer', 'umami_roles', 'system_powered_by_block', 'hidden', 'not checked: user_role'],
      ])
      wrapper.unmount()
      expect(section()).toBeUndefined()
    })

    it('decides in the language the region renders in, its langcode prop over the route\'s', async () => {
      served.set('es', [footer('umami_spanish', { language: { id: 'language', negate: false, langcodes: { es: 'es' } } })])
      const wrapper = await mountSuspended(region(), { props: { theme: 'umami', name: 'footer', langcode: 'es' }, route: '/en' })
      await settle(() => expect(rendered(wrapper)).toEqual(['umami_spanish']))
      const section = () => channel().snapshot().sections.find((item) => item.id === 'blocks')
      await settle(() => expect((section()?.blocks[0] as { rows: unknown[][] } | undefined)?.rows).toEqual([
        ['footer', 'umami_spanish', 'system_powered_by_block', 'shown', 'met: language'],
      ]))
    })
  })
})
