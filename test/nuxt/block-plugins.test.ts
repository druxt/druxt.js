// cspell:ignore recetas articulos contentinfo (Spanish, in links and labels, and an ARIA role)
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MockInstance } from 'vitest'
import { mockComponent, mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, Fragment, h, ref } from 'vue'
import type { Component } from 'vue'
import { useNuxtApp, useRouter, useRuntimeConfig, useState } from '#imports'
import { missingWrappers } from '@druxt/core/devel'
import { DRUXT_LANGUAGES_STATE, DRUXT_PAGE_TITLE_STATE, useDruxtPageTitle } from '@druxt/core/runtime'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtRouterStore } from '@druxt/router/runtime'
import type { DruxtDevtoolsChannel } from '@druxt/devtools'
import DruxtBlockComponent from '../../packages/blocks/src/runtime/components/DruxtBlock'
import { DRUXT_BLOCKS_STATE } from '../../packages/blocks/src/runtime/placements'
import { useDruxtBlockContext } from '../../packages/blocks/src/runtime/composables'
import { druxtBlockProps } from '../../packages/blocks/src/runtime/props'
import type { DruxtBlockPlacement } from '../../packages/blocks/src/runtime/types'
import { withoutComments } from '../html'
import { drupal, index, individual, json, recetaRoute, recipeRoute, viewConfig, viewResults } from '../unit/fake-drupal'
import linksetEn from '../unit/fixtures/menu/linkset.main.en.json'
import linksetEs from '../unit/fixtures/menu/linkset.main.es.json'
import { useDruxtMenuStore } from '../../packages/menu/src/runtime/store'
import { DRUXT_MENU_SOURCE_STATE } from '../../packages/menu/src/runtime/plugins/menu'
import type { Call } from '../unit/fake-drupal'
import { matchAnyPath, nest, settle } from './helpers'
import { INHERITED_KEYS } from '../inherited'
import DruxtTestRootlessBlock from './components/DruxtTestRootlessBlock.vue'

// The page, as `#components` exports it to the main content default. Never registered by name: Nuxt does not.
mockComponent('NuxtPage', () => import('./components/DruxtTestPage.vue'))

enableAutoUnmount(afterEach)

// DruxtBlock one level deeper, so it keeps its own name, with wrapper candidates of its own beside the bundled ones.
const block = (components: Record<string, Component> = {}) => nest(defineComponent({ ...DruxtBlockComponent, components }) as Component)

/** A placement of a plugin, with the settings given. */
const placement = (plugin: string, settings: Record<string, unknown> = {}, attributes: Record<string, unknown> = {}): DruxtBlockPlacement => ({
  type: 'block--block',
  id: `${plugin.replace(/\W/g, '-')}-uuid`,
  attributes: {
    drupal_internal__id: `umami_${plugin.replace(/\W/g, '_')}`,
    plugin,
    region: 'content',
    theme: 'umami',
    weight: 0,
    status: true,
    settings: { id: plugin, label: plugin, label_display: '0', ...settings },
    visibility: [],
    dependencies: {},
    ...attributes,
  },
})

// The development tools' channel, as the Nuxt DevTools tab reads it.
const channel = (): DruxtDevtoolsChannel => (useNuxtApp().$druxtDevtools as { channel: DruxtDevtoolsChannel }).channel

/** The candidates the development tools list for the DruxtBlock instances that rendered no wrapper. */
const missing = () => [...missingWrappers.values()].filter((entry) => entry.component === 'DruxtBlock')
/** The notes on the DruxtBlock instances. */
const notes = () => channel().snapshot().modules.filter((m) => m.component === 'DruxtBlock').flatMap((m) => m.notes)

/** Umami's main menu, and a footer with no links, for the menu block default, from a fresh menu store. */
const menus = () => {
  useDruxtMenuStore().flush()
  useDruxtMenuStore().resetSource()
  vi.stubGlobal('fetch', drupal({
    'GET /jsonapi': index(),
    'GET /system/menu/main/linkset': () => json(linksetEn),
    'GET /system/menu/footer/linkset': () => json({ linkset: [{ anchor: '/system/menu/footer/linkset' }] }),
  }).fetch)
}

/** The markup without comments, for a check that nothing rendered. */
const elements = (html: string) => withoutComments(html).trim()

let warn: MockInstance<typeof console.warn>

beforeEach(() => {
  matchAnyPath()
  useState(DRUXT_BLOCKS_STATE).value = {}
  warn = vi.spyOn(console, 'warn')
})

afterEach(() => vi.restoreAllMocks())

/** The Vue warnings about attributes that fell nowhere. */
const extraneous = () => warn.mock.calls.filter((args) => String(args[0]).includes('Extraneous non-props attributes'))

describe('a rootless wrapper in <script setup>', () => {
  it('declares it through defineOptions(), and renders inside the block\'s element', async () => {
    const wrapper = await mountSuspended(block({ DruxtBlockDruxtTestBlock: DruxtTestRootlessBlock }), { props: { block: placement('druxt_test_block') }, attrs: { class: 'hero' }, route: '/' })
    await settle(() => expect(wrapper.find('.rootless-first').exists()).toBe(true))
    const roots = wrapper.findAll('.hero')
    expect(roots).toHaveLength(1)
    expect(roots[0]!.findAll('span').map((span) => span.classes()[0])).toEqual(['rootless-first', 'rootless-second'])
    expect(extraneous()).toEqual([])
  })
})

describe('a site\'s other attributes on a rootless block', () => {
  it('land on the block\'s element, role, aria and data attributes too', async () => {
    const wrapper = await mountSuspended(block(), {
      props: { block: placement('system_powered_by_block') },
      attrs: { 'class': 'hero', 'role': 'contentinfo', 'aria-label': 'Credits', 'data-test': 'powered' },
      route: '/',
    })
    await settle(() => expect(wrapper.find('a').exists()).toBe(true))
    const root = wrapper.find('.hero')
    expect(root.attributes()).toMatchObject({ 'role': 'contentinfo', 'aria-label': 'Credits', 'data-test': 'powered' })
    expect(wrapper.findAll('[role="contentinfo"]')).toHaveLength(1)
    expect(extraneous()).toEqual([])
  })
})

describe('the silent blocks', () => {
  it.each(['help_block', 'local_tasks_block', 'local_actions_block', 'system_messages_block'])('%s leaves no element, no missing wrapper and no note, even with a site class', async (plugin) => {
    const wrapper = await mountSuspended(block(), { props: { block: placement(plugin) }, attrs: { class: 'hero' }, route: '/' })
    await settle()
    expect(elements(wrapper.html())).toBe('')
    expect(missing()).toEqual([])
    expect(notes()).toEqual([])
    expect(extraneous()).toEqual([])
  })
})

describe('a site wrapper for a silent plugin', () => {
  it('renders, as the site decides what its messages show', async () => {
    const Site = defineComponent({ props: druxtBlockProps, setup: () => () => h('div', { class: 'site-messages' }, 'Saved') })
    const wrapper = await mountSuspended(block({ DruxtBlockSystemMessagesBlockUmami: Site }), { props: { block: placement('system_messages_block') }, route: '/' })
    await settle(() => expect(wrapper.find('.site-messages').exists()).toBe(true))
    expect(wrapper.find('.site-messages').text()).toBe('Saved')
  })

  // A component of the site's registered under the bundled name is the site's, not the bundled default.
  it('renders under the bundled name, as the site\'s own component', async () => {
    const Site = defineComponent({ props: druxtBlockProps, setup: () => () => h('div', { class: 'site-messages' }, 'Saved') })
    const wrapper = await mountSuspended(block({ DruxtBlockSystemMessagesBlock: Site }), { props: { block: placement('system_messages_block') }, route: '/' })
    await settle(() => expect(wrapper.find('.site-messages').exists()).toBe(true))
  })
})

describe('a site wrapper under a bundled name', () => {
  it('renders the site\'s branding on a backend that publishes no site settings', async () => {
    const Site = defineComponent({ props: druxtBlockProps, setup: () => () => h('p', { class: 'site-brand' }, 'Umami') })
    const bare = placement('system_branding_block', { label: 'Site branding', use_site_logo: true, use_site_slogan: true })
    const wrapper = await mountSuspended(block({ DruxtBlockSystemBrandingBlock: Site }), { props: { block: bare }, route: '/' })
    await settle(() => expect(wrapper.find('.site-brand').exists()).toBe(true))
  })
})

describe('a contributed plugin with no default', () => {
  it('renders nothing, even with a site class, and is listed in the development tools', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: placement('contrib_block') }, attrs: { class: 'hero' }, route: '/' })
    await settle(() => expect(missing()).toHaveLength(1))
    expect(elements(wrapper.html())).toBe('')
    expect(missing()[0]!.options).toEqual(['DruxtBlockContribBlockContentUmami', 'DruxtBlockContribBlockContent', 'DruxtBlockContribBlockUmami', 'DruxtBlockContribBlock', 'DruxtBlockDefault'])
  })
})

describe('a wrapper with no root element of its own', () => {
  // As the bundled wrappers declare themselves: the module renders the element, and the wrapper's content goes in it.
  const Rootless = defineComponent({
    druxtRootless: true,
    props: druxtBlockProps,
    setup: (props) => () => h(Fragment, [h('span', 'Powered by '), h('a', { href: 'https://www.drupal.org' }, props.block?.attributes.settings.label as string)]),
  })

  it('renders inside the block\'s element, which carries the classes, the anchors and the site\'s class, with no warning', async () => {
    const wrapper = await mountSuspended(block({ DruxtBlockDruxtTestBlock: Rootless }), { props: { block: placement('druxt_test_block') }, attrs: { class: 'hero' }, route: '/' })
    await settle(() => expect(wrapper.find('a').exists()).toBe(true))
    const roots = wrapper.findAll('.hero')
    expect(roots).toHaveLength(1)
    expect(roots[0]!.element.tagName).toBe('DIV')
    expect(roots[0]!.classes()).toEqual(['druxt-block', 'druxt-block--druxt-test-block', 'hero'])
    expect(roots[0]!.attributes('data-druxt-type')).toBe('block--block')
    expect(roots[0]!.find('a').text()).toBe('druxt_test_block')
    expect(extraneous()).toEqual([])
  })
})

// Runs before any test registers a DruxtEntity: the component test app installs no @druxt/entity.
describe('a hand-off to a module the site does not install', () => {
  it('renders nothing for block content without @druxt/entity, and notes DRUXT_E08004', async () => {
    const content = placement('block_content:9aadf4a1-ded6-4017-a10d-a5e043396edf', {}, { dependencies: { content: ['block_content:banner_block:9aadf4a1-ded6-4017-a10d-a5e043396edf'] } })
    const wrapper = await mountSuspended(block(), { props: { block: content }, attrs: { class: 'hero' }, route: '/' })
    await settle(() => expect(notes().map((note) => note.kind)).toEqual(['DRUXT_E08004']))
    expect(notes()[0]!.title).toContain('DruxtEntity')
    expect(elements(wrapper.html())).toBe('')
  })
})

describe('the block content default', () => {
  const seen: Array<Record<string, unknown>> = []
  beforeAll(() => {
    // A DruxtEntity that records what it is given, in place of @druxt/entity's.
    useNuxtApp().vueApp.component('DruxtEntity', defineComponent({
      props: { type: String, uuid: String, mode: String, langcode: String, pageTitle: { type: Boolean, default: undefined } },
      setup: (props) => () => {
        seen.push({ ...props })
        return h('article', { class: 'entity-stub' }, props.uuid)
      },
    }))
  })

  it('renders the block content entity from the placement\'s dependency, with no read and no page title', async () => {
    const content = placement('block_content:9aadf4a1-ded6-4017-a10d-a5e043396edf', {}, { dependencies: { content: ['block_content:banner_block:9aadf4a1-ded6-4017-a10d-a5e043396edf'] } })
    const wrapper = await mountSuspended(block(), { props: { block: content }, attrs: { class: 'hero' }, route: '/' })
    await settle(() => expect(wrapper.find('.entity-stub').exists()).toBe(true))
    expect(seen.at(-1)).toMatchObject({ type: 'block_content--banner_block', uuid: '9aadf4a1-ded6-4017-a10d-a5e043396edf', pageTitle: false })
    const roots = wrapper.findAll('.hero')
    expect(roots).toHaveLength(1)
    expect(roots[0]!.classes()).toEqual(['druxt-block', 'druxt-block--block-content', 'hero'])
    expect(roots[0]!.find('.entity-stub').exists()).toBe(true)
    expect(extraneous()).toEqual([])
  })

  // As the menu, breadcrumb and Views defaults hand theirs on. Without it the entity reads in the page's language.
  it('hands the entity the block\'s language, when the block is given another than the page\'s', async () => {
    const content = placement('block_content:9aadf4a1-ded6-4017-a10d-a5e043396edf', {}, { dependencies: { content: ['block_content:banner_block:9aadf4a1-ded6-4017-a10d-a5e043396edf'] } })
    const wrapper = await mountSuspended(block(), { props: { block: content, langcode: 'es' }, route: '/' })
    await settle(() => expect(wrapper.find('.entity-stub').exists()).toBe(true))
    expect(seen.at(-1)).toMatchObject({ uuid: '9aadf4a1-ded6-4017-a10d-a5e043396edf', langcode: 'es' })
    expect(extraneous()).toEqual([])
  })

  it('renders nothing for a placement with no content dependency', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: placement('block_content:missing') }, attrs: { class: 'hero' }, route: '/' })
    await settle()
    expect(elements(wrapper.html())).toBe('')
  })
})

describe('the page title default', () => {
  afterEach(() => {
    useDruxtRouterStore().route = {}
    useState(DRUXT_PAGE_TITLE_STATE).value = {}
  })

  it('renders the route\'s label in an h1, inside the block\'s element', async () => {
    useDruxtRouterStore().route = { label: 'Test' } as never
    const wrapper = await mountSuspended(block(), { props: { block: placement('page_title_block') }, attrs: { class: 'hero' }, route: '/' })
    await settle(() => expect(wrapper.find('h1').exists()).toBe(true))
    expect(wrapper.find('h1').text()).toBe('Test')
    expect(wrapper.find('h1').classes()).toEqual(['druxt-block__page-title'])
    expect(wrapper.find('.hero').classes()).toEqual(['druxt-block', 'druxt-block--page-title-block', 'hero'])
    expect(extraneous()).toEqual([])
  })

  // A full entity claims the title as `druxt-entity:<type>:<uuid>`, as DruxtEntity does.
  const Entity = defineComponent({
    setup() {
      const title = useDruxtPageTitle()
      return () => (title.claim('druxt-entity:node--recipe:r1') ? h('h1', { class: 'druxt-entity__label' }, 'Entity') : null)
    },
  })

  it.each([['the block first', true], ['the entity first', false]])('renders one h1 beside a full entity, %s', async (_order, blockFirst) => {
    useDruxtRouterStore().route = { label: 'Test' } as never
    const Block = block()
    // The second to render mounts once the first has rendered its h1.
    const second = ref(false)
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', blockFirst
        ? [h(Block, { block: placement('page_title_block') }), second.value ? h(Entity) : null]
        : [h(Entity), second.value ? h(Block, { block: placement('page_title_block') }) : null]),
    }), { route: '/' })
    await settle(() => expect(wrapper.find('h1').exists()).toBe(true))
    second.value = true
    await settle()
    expect(wrapper.findAll('h1').map((node) => node.text())).toEqual([blockFirst ? 'Test' : 'Entity'])
    // The block that lost the claim leaves no element.
    if (!blockFirst) expect(wrapper.find('.druxt-block').exists()).toBe(false)
  })
})

describe('a page title block with no wrapper', () => {
  afterEach(() => {
    useDruxtRouterStore().route = {}
    useState(DRUXT_PAGE_TITLE_STATE).value = {}
  })

  it('claims nothing, so a full entity on the page keeps its h1', async () => {
    useDruxtRouterStore().route = { label: 'Test' } as never
    const Entity = defineComponent({
      setup() {
        const title = useDruxtPageTitle()
        return () => (title.claim('druxt-entity:node--recipe:r1') ? h('h1', 'Entity') : null)
      },
    })
    const Block = block()
    const second = ref(false)
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [h(Block, { block: placement('page_title_block'), wrapper: false }), second.value ? h(Entity) : null]),
    }), { route: '/' })
    await settle()
    second.value = true
    await settle()
    expect(wrapper.findAll('h1').map((node) => node.text())).toEqual(['Entity'])
  })
})

describe('the page title default with no label to render', () => {
  afterEach(() => {
    useDruxtRouterStore().route = {}
    useState(DRUXT_PAGE_TITLE_STATE).value = {}
  })

  it('claims nothing, so a site\'s own full entity keeps its h1, and leaves no element', async () => {
    // A site's own page, with no route the router resolved: no label for the block.
    useDruxtRouterStore().route = {} as never
    const Entity = defineComponent({
      setup() {
        const title = useDruxtPageTitle()
        return () => (title.claim('druxt-entity:node--page:p1') ? h('h1', { class: 'entity-h1' }, 'About') : null)
      },
    })
    const Block = block()
    const second = ref(false)
    const wrapper = await mountSuspended(defineComponent({
      setup: () => () => h('main', [h(Block, { block: placement('page_title_block'), class: 'hero' }), second.value ? h(Entity) : null]),
    }), { route: '/about' })
    await settle()
    second.value = true
    await settle()
    expect(wrapper.findAll('h1').map((node) => node.text())).toEqual(['About'])
    expect(wrapper.find('.hero').exists()).toBe(false)
    expect(wrapper.find('.druxt-block').exists()).toBe(false)
  })
})

describe('the main content default', () => {
  it('renders the page, NuxtPage, inside the block\'s element', async () => {
    expect(useNuxtApp().vueApp.component('NuxtPage')).toBeUndefined()
    const wrapper = await mountSuspended(block(), { props: { block: placement('system_main_block') }, route: '/' })
    await settle(() => expect(wrapper.find('.druxt-block--system-main-block').exists()).toBe(true))
    expect(wrapper.find('.druxt-block--system-main-block').text()).toContain('Page')
  })
})

describe('the powered by default', () => {
  it('renders the Drupal credit inside the block\'s element, with no root of its own', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: placement('system_powered_by_block') }, attrs: { class: 'hero' }, route: '/' })
    await settle(() => expect(wrapper.find('a').exists()).toBe(true))
    const root = wrapper.find('.hero')
    expect(root.classes()).toEqual(['druxt-block', 'druxt-block--system-powered-by-block', 'hero'])
    expect(root.text()).toBe('Powered by Drupal')
    expect(root.find('a').attributes('href')).toBe('https://www.drupal.org')
    expect(extraneous()).toEqual([])
  })
})

describe('the menu, breadcrumb and Views defaults', () => {
  beforeEach(menus)

  // As DruxtMenu surfaces it: a read that fails, other than by refusing, is an error, never an empty menu.
  it('surfaces a menu read that fails as the block\'s error, never as an empty block', async () => {
    useState(DRUXT_MENU_SOURCE_STATE).value = 'linkset'
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal('fetch', drupal({ 'GET /jsonapi': index(), 'GET /system/menu/main/linkset': () => json({ errors: [{ status: '502' }] }, 502) }).fetch)
    const wrapper = await mountSuspended(block(), { props: { block: placement('system_menu_block:main') }, route: '/' })
    await settle(() => expect(wrapper.find('.druxt-debug').exists()).toBe(true))
    expect(wrapper.find('.druxt-menu').exists()).toBe(false)
  })

  it('renders nothing, its shown label included, for a menu block whose menu has no link at its levels', async () => {
    const footer = placement('system_menu_block:footer', { label: 'Tell us what you think', label_display: 'visible' })
    const wrapper = await mountSuspended(block(), { props: { block: footer }, attrs: { class: 'hero' }, route: '/' })
    await settle()
    expect(elements(wrapper.html())).toBe('')
    // Below the main menu's deepest level, there is nothing either.
    const deep = await mountSuspended(block(), { props: { block: placement('system_menu_block:main', { level: 5 }) }, route: '/' })
    await settle()
    expect(elements(deep.html())).toBe('')
  })

  // A menu that is empty for an anonymous visitor may have links for the one who signs in. The clear a sign-in makes
  // empties the menu store, and the region gives the block the placement it had.
  it('shows the menu of a block it is given once a clearCache() brings links, and keeps the block hidden until then', async () => {
    let links: unknown = { linkset: [{ anchor: '/system/menu/footer/linkset' }] }
    let release = () => {}
    let answered = Promise.resolve()
    vi.stubGlobal('fetch', drupal({
      'GET /jsonapi': index(),
      'GET /system/menu/footer/linkset': async () => {
        await answered
        return json(links)
      },
    }).fetch)
    const footer = placement('system_menu_block:footer', { label: 'Footer', label_display: 'visible' })
    const wrapper = await mountSuspended(block(), { props: { block: footer }, route: '/' })
    await settle()
    expect(elements(wrapper.html())).toBe('')

    links = linksetEn
    answered = new Promise<void>((resolve) => { release = resolve })
    useDruxtStore().clearCache()
    await settle()
    expect(elements(wrapper.html())).toBe('')
    release()
    await settle(() => expect(wrapper.find('nav a').exists()).toBe(true))
    expect(wrapper.text()).toContain('Footer')
  })

  // A region that reads its placements again gives a block its placement as an editor changed it, with the same uuid.
  it('follows a new version of the placement it is given', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: placement('system_menu_block:main', { level: 5 }) }, route: '/' })
    await settle()
    expect(elements(wrapper.html())).toBe('')
    await wrapper.setProps({ block: placement('system_menu_block:main', { level: 1 }) })
    await settle(() => expect(wrapper.findComponent({ name: 'DruxtMenu' }).exists()).toBe(true))
    // Another plugin under the same uuid has another wrapper.
    await wrapper.setProps({ block: { ...placement('system_powered_by_block'), id: placement('system_menu_block:main').id } })
    await settle(() => expect(wrapper.text()).toContain('Drupal'))
    expect(wrapper.findComponent({ name: 'DruxtMenu' }).exists()).toBe(false)
  })

  it('renders the menu block\'s menu by name, from level 1 to its depth, labelled by the block', async () => {
    const menu = placement('system_menu_block:main', { label: 'Main navigation', level: 2, depth: 1 })
    const wrapper = await mountSuspended(block(), { props: { block: menu }, attrs: { class: 'hero' }, route: '/' })
    await settle(() => expect(wrapper.findComponent({ name: 'DruxtMenu' }).exists()).toBe(true))
    const props = wrapper.findComponent({ name: 'DruxtMenu' }).props()
    // The menu name from the plugin id, as 1.x read it, and the levels as Drupal counts them.
    expect(props).toMatchObject({ name: 'main', minDepth: 2, depth: 1, label: 'Main navigation' })
    expect(extraneous()).toEqual([])
  })

  it('renders every level from the top for a menu block with no level or depth set', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: placement('system_menu_block:main') }, route: '/' })
    await settle(() => expect(wrapper.findComponent({ name: 'DruxtMenu' }).exists()).toBe(true))
    expect(wrapper.findComponent({ name: 'DruxtMenu' }).props()).toMatchObject({ name: 'main', minDepth: 0, depth: 0 })
  })

  it('makes the menu collapsible when the block expands only the active trail', async () => {
    const expand = async (expandAll?: boolean) => {
      const wrapper = await mountSuspended(block(), { props: { block: placement('system_menu_block:main', expandAll === undefined ? {} : { expand_all_items: expandAll }) }, route: '/' })
      await settle(() => expect(wrapper.findComponent({ name: 'DruxtMenu' }).exists()).toBe(true))
      const collapsible = wrapper.findComponent({ name: 'DruxtMenu' }).props('collapsible')
      wrapper.unmount()
      return collapsible
    }
    expect(await expand(false)).toBe(true)
    expect(await expand(true)).toBe(false)
    expect(await expand()).toBe(false)
  })

  // Drupal answers a page size outside the display's exposed options with no rows, so the block's is not sent until the
  // view knows which sizes it allows.
  it('sends no items_per_page for a Views block with a page size, and notes DRUXT_E08005 with it', async () => {
    // A display whose pager lets a request set the page size, so DruxtView would send one it was given.
    const fake = drupal({
      'GET /jsonapi': index('', ['view--view', 'node--article', 'user--user']),
      'GET /jsonapi/view/view': () => json({ data: [viewConfig().data] }),
      'GET /jsonapi/views/frontpage/page_1': () => json(viewResults()),
    })
    vi.stubGlobal('fetch', fake.fetch)
    const requested = () => fake.calls.map((call) => call.url)
    // A site's wrapper for the view, which reads the page size the block records.
    const seen: unknown[] = []
    const app = useNuxtApp().vueApp
    app.component('DruxtViewFrontpagePage1', defineComponent({
      setup: () => {
        const context = useDruxtBlockContext()
        return () => {
          seen.push(context?.settings.value.itemsPerPage)
          return h('div', { class: 'view-wrapper' })
        }
      },
    }))
    const wrapper = await mountSuspended(block(), { props: { block: placement('views_block:frontpage-page_1', { items_per_page: 6 }) }, route: '/' })
    await settle(() => expect(requested().some((url) => url.includes('/jsonapi/views/frontpage/page_1'))).toBe(true))
    expect(wrapper.findComponent({ name: 'DruxtView' }).props('itemsPerPage')).toBeUndefined()
    expect(requested().filter((url) => url.includes('items_per_page'))).toEqual([])
    expect(notes().filter((note) => note.kind === 'DRUXT_E08005').map((note) => note.title)).toEqual([
      'The block\'s items_per_page, 6, is not applied yet: the view shows its own page size.',
    ])
    // Recorded for a wrapper inside the block to read, such as the view's own.
    expect(seen).toContain(6)
    wrapper.unmount()
    // No page size, no note.
    const none = await mountSuspended(block(), { props: { block: placement('views_block:promoted_items-block_1', { items_per_page: 'none' }) }, route: '/' })
    await settle(() => expect(none.findComponent({ name: 'DruxtView' }).exists()).toBe(true))
    await settle()
    expect(notes().filter((note) => note.kind === 'DRUXT_E08005')).toEqual([])
  })

  it('renders the breadcrumb block\'s DruxtBreadcrumb by name', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: placement('system_breadcrumb_block') }, attrs: { class: 'hero' }, route: '/' })
    await settle(() => expect(wrapper.findComponent({ name: 'DruxtBreadcrumb' }).exists()).toBe(true))
    expect(extraneous()).toEqual([])
  })

  // 1.x's menu and breadcrumb blocks handed their own language to the module they rendered.
  it('hands the menu block\'s and the breadcrumb block\'s language to the module each renders', async () => {
    vi.stubGlobal('fetch', drupal({ 'GET /jsonapi': index(), 'GET /es/system/menu/main/linkset': () => json(linksetEs) }).fetch)
    const menu = await mountSuspended(block(), { props: { block: placement('system_menu_block:main'), langcode: 'es' }, route: '/' })
    await settle(() => expect(menu.findComponent({ name: 'DruxtMenu' }).exists()).toBe(true))
    expect(menu.findComponent({ name: 'DruxtMenu' }).props('langcode')).toBe('es')
    const breadcrumb = await mountSuspended(block(), { props: { block: placement('system_breadcrumb_block'), langcode: 'es' }, route: '/' })
    await settle(() => expect(breadcrumb.findComponent({ name: 'DruxtBreadcrumb' }).exists()).toBe(true))
    expect(breadcrumb.findComponent({ name: 'DruxtBreadcrumb' }).props('langcode')).toBe('es')
  })

  it('renders the view of a Views block in the block\'s language', async () => {
    vi.stubGlobal('fetch', drupal({ 'GET /jsonapi': index(), 'GET /es/jsonapi': index('/es') }).fetch)
    vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
    const wrapper = await mountSuspended(block(), { props: { block: placement('views_block:promoted_items-block_1'), langcode: 'es' }, route: '/' })
    await settle(() => expect(wrapper.findComponent({ name: 'DruxtView' }).exists()).toBe(true))
    expect(wrapper.findComponent({ name: 'DruxtView' }).props()).toMatchObject({ viewId: 'promoted_items', displayId: 'block_1', langcode: 'es' })
    // The page's client holds the Spanish index from here, which a later test reads for itself.
    useNuxtApp().$druxt.indexCache.clear()
  })

  it('renders the Views block\'s view and display from the plugin id', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: placement('views_block:promoted_items-block_1') }, route: '/' })
    await settle(() => expect(wrapper.findComponent({ name: 'DruxtView' }).exists()).toBe(true))
    expect(wrapper.findComponent({ name: 'DruxtView' }).props()).toMatchObject({ viewId: 'promoted_items', displayId: 'block_1' })
  })
})

describe('the branding default', () => {
  const drupalSettings = () => useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default'))
  afterEach(() => {
    drupalSettings().value = {}
  })
  const branding = (settings: Record<string, unknown> = {}) => placement('system_branding_block', { label: 'Site branding', use_site_logo: true, use_site_name: true, use_site_slogan: true, ...settings })

  // Umami's placement turns on the logo and the slogan, and a backend that publishes no site settings has neither.
  it('renders nothing, not even the block\'s element, on a backend that publishes no site settings', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: branding({ use_site_name: false }) }, attrs: { class: 'hero' }, route: '/' })
    await settle()
    expect(elements(wrapper.html())).toBe('')
  })

  it('shows the block\'s label as the name, linked home, when the name is on and the site has none', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: branding(), langcode: 'es' }, route: '/es' })
    await settle(() => expect(wrapper.find('.druxt-branding__name').exists()).toBe(true))
    expect(wrapper.find('.druxt-branding__name').text()).toBe('Site branding')
    expect(wrapper.find('.druxt-branding__name').attributes('href')).toBe('/es')
  })

  it('renders the site\'s name linking home, its logo and its slogan, inside the block\'s element', async () => {
    drupalSettings().value = { site: { name: 'Umami Food Magazine', slogan: 'Fresh recipes', logo: '/themes/umami/logo.svg' } }
    const wrapper = await mountSuspended(block(), { props: { block: branding() }, attrs: { class: 'hero' }, route: '/' })
    await settle(() => expect(wrapper.find('.druxt-branding__name').exists()).toBe(true))
    const root = wrapper.find('.hero')
    expect(root.classes()).toEqual(['druxt-block', 'druxt-block--system-branding-block', 'hero'])
    const name = root.find('a.druxt-branding__name')
    expect([name.text(), name.attributes('href')]).toEqual(['Umami Food Magazine', '/'])
    // Absolute on the backend: the component test app sets no files proxy.
    expect(root.find('img.druxt-branding__logo').attributes()).toMatchObject({ src: 'https://drupal.test/themes/umami/logo.svg', alt: 'Umami Food Magazine' })
    expect(root.find('p.druxt-branding__slogan').text()).toBe('Fresh recipes')
    expect(root.findAll('[class*="router-link"]')).toHaveLength(0)
    expect(extraneous()).toEqual([])
  })

  it('keeps an uploaded logo on the site through proxy.files, and a theme\'s logo on the backend', async () => {
    const druxt = useRuntimeConfig().public.druxt as Record<string, unknown>
    druxt.proxy = { ...(druxt.proxy as object), files: true }
    try {
      for (const [logo, src] of [['/sites/default/files/logo.png', '/sites/default/files/logo.png'], ['/core/themes/olivero/logo.svg', 'https://drupal.test/core/themes/olivero/logo.svg']]) {
        drupalSettings().value = { site: { name: 'Umami', logo } }
        const wrapper = await mountSuspended(block(), { props: { block: branding() }, route: '/' })
        await settle(() => expect(wrapper.find('img').exists()).toBe(true))
        expect(wrapper.find('img').attributes('src'), logo).toBe(src)
        wrapper.unmount()
      }
    } finally {
      druxt.proxy = { ...(druxt.proxy as object), files: undefined }
    }
  })

  it('makes an uploaded logo absolute on a static build, which has no proxy', async () => {
    const druxt = useRuntimeConfig().public.druxt as Record<string, unknown>
    druxt.proxy = { ...(druxt.proxy as object), files: true }
    druxt.staticBuild = true
    try {
      drupalSettings().value = { site: { name: 'Umami', logo: '/sites/default/files/logo.png' } }
      const wrapper = await mountSuspended(block(), { props: { block: branding() }, route: '/' })
      await settle(() => expect(wrapper.find('img').exists()).toBe(true))
      expect(wrapper.find('img').attributes('src')).toBe('https://drupal.test/sites/default/files/logo.png')
    } finally {
      druxt.proxy = { ...(druxt.proxy as object), files: undefined }
      delete druxt.staticBuild
    }
  })

  it('renders only the parts the block\'s settings turn on', async () => {
    drupalSettings().value = { site: { name: 'Umami Food Magazine', slogan: 'Fresh recipes', logo: '/themes/umami/logo.svg' } }
    const wrapper = await mountSuspended(block(), { props: { block: branding({ use_site_logo: false, use_site_slogan: false }) }, route: '/' })
    await settle(() => expect(wrapper.find('.druxt-branding__name').exists()).toBe(true))
    expect(wrapper.find('img').exists()).toBe(false)
    expect(wrapper.find('.druxt-branding__slogan').exists()).toBe(false)
  })

  it('falls back to the block\'s label when the settings name no site, linking home under the prefix', async () => {
    const wrapper = await mountSuspended(block(), { props: { block: branding(), langcode: 'es' }, route: '/es' })
    await settle(() => expect(wrapper.find('.druxt-branding__name').exists()).toBe(true))
    expect([wrapper.find('.druxt-branding__name').text(), wrapper.find('.druxt-branding__name').attributes('href')]).toEqual(['Site branding', '/es'])
    expect(wrapper.find('img').exists()).toBe(false)
  })
})

describe('the language switcher default', () => {
  const RECIPE = 'b0b0b0b0-0000-4000-8000-000000000002'
  const recipe = (langcode: string, alias: string) => individual({ type: 'node--recipe', id: RECIPE, attributes: { langcode, path: { alias, langcode } } })
  let calls: Call[] = []
  const site = (es = recipe('es', '/recetas/borscht')) => {
    const fake = drupal({
      'GET /en/jsonapi': index('/en', ['node--recipe']),
      'GET /es/jsonapi': index('/es', ['node--recipe']),
      [`GET /en/jsonapi/node/recipe/${RECIPE}`]: recipe('en', '/recipes/borscht'),
      [`GET /es/jsonapi/node/recipe/${RECIPE}`]: es,
    })
    calls = fake.calls
    vi.stubGlobal('fetch', fake.fetch)
  }
  /** Each link: its text, where it goes, whether it is the current language, and whether the page is untranslated. */
  const links = (wrapper: { findAll: (s: string) => Array<{ text: () => string, attributes: (n: string) => string | undefined, classes: () => string[] }> }) =>
    wrapper.findAll('ul.druxt-language-switcher > li.druxt-language-switcher__item > a').map((a) => [a.text(), a.attributes('href'), a.attributes('aria-current'), a.classes().includes('druxt-language-switcher__link--untranslated')])

  beforeEach(() => {
    useState(DRUXT_LANGUAGES_STATE).value = [{ langcode: 'en', prefix: 'en', label: 'English' }, { langcode: 'es', prefix: 'es', label: 'Spanish' }]
  })
  afterEach(() => {
    useState(DRUXT_LANGUAGES_STATE).value = []
    useDruxtRouterStore().route = {}
  })

  it('links each language to the recipe\'s own alias in it, under es too, the current one marked', async () => {
    site()
    useDruxtRouterStore().route = recetaRoute as never
    const wrapper = await mountSuspended(block(), { props: { block: placement('language_block:language_interface'), langcode: 'es' }, attrs: { class: 'hero' }, route: '/es/recetas/borscht' })
    await settle(() => expect(links(wrapper)).toHaveLength(2))
    expect(links(wrapper)).toEqual([
      ['English', '/en/recipes/borscht', undefined, false],
      ['Spanish', '/es/recetas/borscht', 'true', false],
    ])
    // Each language's alias is read sparsely, under its own prefix.
    const read = calls.filter((call) => call.url.includes(`/node/recipe/${RECIPE}`)).map((call) => new URL(call.url))
    expect(read.map((url) => [url.pathname.split('/')[1], url.searchParams.get('fields[node--recipe]')])).toEqual([['en', 'path,langcode'], ['es', 'path,langcode']])
    expect(wrapper.find('.hero').classes()).toEqual(['druxt-block', 'druxt-block--language-block', 'hero'])
    expect(extraneous()).toEqual([])
  })

  it('links a language the recipe has no translation in to its system path, marked untranslated', async () => {
    // Drupal answers the Spanish read with the English recipe.
    site(recipe('en', '/recipes/borscht'))
    useDruxtRouterStore().route = recipeRoute as never
    const wrapper = await mountSuspended(block(), { props: { block: placement('language_block:language_interface'), langcode: 'en' }, route: '/en/recipes/borscht' })
    await settle(() => expect(links(wrapper)).toHaveLength(2))
    expect(links(wrapper)).toEqual([
      ['English', '/en/recipes/borscht', 'true', false],
      ['Spanish', '/es/node/1', undefined, true],
    ])
  })

  it('links a term with no translation to its canonical path, and a translation with no alias to its own, unmarked', async () => {
    const TERM = 'c0c0c0c0-0000-4000-8000-000000000005'
    const term = (langcode: string) => individual({ type: 'taxonomy_term--tags', id: TERM, attributes: { langcode, path: { alias: null, langcode } } })
    const fake = drupal({
      'GET /en/jsonapi': index('/en', ['taxonomy_term--tags']),
      'GET /es/jsonapi': index('/es', ['taxonomy_term--tags']),
      [`GET /en/jsonapi/taxonomy_term/tags/${TERM}`]: term('en'),
      [`GET /es/jsonapi/taxonomy_term/tags/${TERM}`]: term('en'),
    })
    vi.stubGlobal('fetch', fake.fetch)
    useDruxtRouterStore().route = { label: 'Tag', entity: { type: 'taxonomy_term', bundle: 'tags', id: '5', uuid: TERM, langcode: 'en' } } as never
    const wrapper = await mountSuspended(block(), { props: { block: placement('language_block:language_interface'), langcode: 'en' }, route: '/en/taxonomy/term/5' })
    await settle(() => expect(links(wrapper)).toHaveLength(2))
    expect(links(wrapper)).toEqual([
      // Translated, in its own langcode, with no alias: its own canonical path, not marked.
      ['English', '/en/taxonomy/term/5', 'true', false],
      ['Spanish', '/es/taxonomy/term/5', undefined, true],
    ])
  })

  // An entity type is Drupal's own name. One every object inherits a member for, such as `constructor`, has the
  // canonical path of any type but a term: `/<type>/<id>`.
  it.each(INHERITED_KEYS)('links an entity of the type %s with no translation to /<type>/<id>', async (type) => {
    const ENTITY = 'c0c0c0c0-0000-4000-8000-000000000006'
    const entity = (langcode: string) => individual({ type: `${type}--thing`, id: ENTITY, attributes: { langcode, path: { alias: null, langcode } } })
    const fake = drupal({
      'GET /en/jsonapi': index('/en', ['node--recipe']),
      'GET /es/jsonapi': index('/es', ['node--recipe']),
      [`GET /en/jsonapi/${type}/thing/${ENTITY}`]: entity('en'),
      [`GET /es/jsonapi/${type}/thing/${ENTITY}`]: entity('en'),
    })
    vi.stubGlobal('fetch', fake.fetch)
    useDruxtRouterStore().route = { label: 'Thing', entity: { type, bundle: 'thing', id: '5', uuid: ENTITY, langcode: 'en' } } as never
    const wrapper = await mountSuspended(block(), { props: { block: placement('language_block:language_interface'), langcode: 'en' }, route: '/en/things/5' })
    await settle(() => expect(links(wrapper)).toHaveLength(2))
    expect(links(wrapper)).toEqual([
      ['English', `/en/${type}/5`, 'true', false],
      ['Spanish', `/es/${type}/5`, undefined, true],
    ])
  })

  describe('on a site that serves a language with no prefix', () => {
    /** Gives the client the site's prefixes and its default language. */
    const languages = (prefixes?: Record<string, string>, defaultLangcode?: string) => {
      Object.assign(useNuxtApp().$druxt.options, { prefixes, defaultLangcode })
      useNuxtApp().$druxt.clearCache()
    }
    let before: Parameters<typeof languages>
    beforeEach(() => {
      const { prefixes, defaultLangcode } = useNuxtApp().$druxt.options
      before = [prefixes, defaultLangcode]
    })
    afterEach(() => languages(...before))

    // The client reads the default language for an empty prefix, so the langcode names the language.
    it('reads the alias in each language, the unprefixed one too, when another language is the default', async () => {
      const fake = drupal({
        'GET /jsonapi': index('', ['node--recipe']),
        'GET /spanish/jsonapi': index('/spanish', ['node--recipe']),
        [`GET /jsonapi/node/recipe/${RECIPE}`]: recipe('en', '/recipes/borscht'),
        [`GET /spanish/jsonapi/node/recipe/${RECIPE}`]: recipe('es', '/recetas/borscht'),
      })
      vi.stubGlobal('fetch', fake.fetch)
      languages({ en: '', es: 'spanish' }, 'es')
      useDruxtRouterStore().route = recipeRoute as never
      const wrapper = await mountSuspended(block(), { props: { block: placement('language_block:language_interface'), langcode: 'en' }, route: '/recipes/borscht' })
      await settle(() => expect(links(wrapper)).toHaveLength(2))
      await settle()
      expect(links(wrapper)).toEqual([
        ['English', '/recipes/borscht', 'true', false],
        ['Spanish', '/spanish/recetas/borscht', undefined, false],
      ])
    })

    // A module on a page in the default language has no langcode.
    it.each([
      ['with no prefix', { en: '', es: 'es' }, '/about-us', '/about-us'],
      ['under its prefix', { en: 'en', es: 'es' }, '/en/about-us', '/en/about-us'],
    ])('marks the default language as the current one on its page %s', async (_name, prefixes, route, english) => {
      site()
      languages(prefixes, 'en')
      const wrapper = await mountSuspended(block(), { props: { block: placement('language_block:language_interface') }, route })
      await settle(() => expect(links(wrapper)).toHaveLength(2))
      expect(links(wrapper)).toEqual([
        ['English', english, 'true', false],
        ['Spanish', '/es/about-us', undefined, false],
      ])
    })
  })

  it('renders from the payload after hydration, with no request', async () => {
    site()
    useDruxtRouterStore().route = recetaRoute as never
    const nuxtApp = useNuxtApp()
    nuxtApp.payload.data[`druxt:language-switcher:${RECIPE}`] = { en: { alias: '/recipes/borscht', langcode: 'en' }, es: { alias: '/recetas/borscht', langcode: 'es' } }
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(block(), { props: { block: placement('language_block:language_interface'), langcode: 'es' }, route: '/es/recetas/borscht' })
      await settle(() => expect(links(wrapper)).toHaveLength(2))
      expect(links(wrapper)).toEqual([
        ['English', '/en/recipes/borscht', undefined, false],
        ['Spanish', '/es/recetas/borscht', 'true', false],
      ])
    } finally {
      nuxtApp.isHydrating = false
      delete nuxtApp.payload.data[`druxt:language-switcher:${RECIPE}`]
    }
    expect(calls).toEqual([])
  })

  it('swaps the prefix on a page with no entity', async () => {
    site()
    const wrapper = await mountSuspended(block(), { props: { block: placement('language_block:language_interface'), langcode: 'es' }, route: '/es/articulos' })
    await settle(() => expect(links(wrapper)).toHaveLength(2))
    expect(links(wrapper)).toEqual([
      ['English', '/en/articulos', undefined, false],
      ['Spanish', '/es/articulos', 'true', false],
    ])
    expect(calls.filter((call) => call.url.includes('/node/'))).toEqual([])
  })

  // The route's path is percent-encoded, and the prefix is as Drupal has it.
  it('swaps a prefix that is not ASCII, in the encoded path of the route', async () => {
    site()
    useState(DRUXT_LANGUAGES_STATE).value = [{ langcode: 'en', prefix: 'en', label: 'English' }, { langcode: 'fr', prefix: 'français', label: 'French' }]
    const wrapper = await mountSuspended(block(), { props: { block: placement('language_block:language_interface'), langcode: 'fr' }, route: '/fran%C3%A7ais/articles' })
    await settle(() => expect(links(wrapper)).toHaveLength(2))
    expect(links(wrapper)).toEqual([
      ['English', '/en/articles', undefined, false],
      ['French', '/fran%C3%A7ais/articles', 'true', false],
    ])
  })

  // A site's own page, such as /examples/views, is no Drupal route. The same path under a language's prefix is a page
  // only if the site made one. A link to a path Drupal would be asked for, and answer 404, is a dead link, and it
  // fails a static build.
  it('links no language on a site\'s own page that has no page under the prefix', async () => {
    site()
    const router = useRouter()
    // druxt-router's wildcard under each language's prefix, as its module adds them.
    for (const langcode of ['en', 'es']) router.addRoute({ name: `druxt-router__${langcode}`, path: `/${langcode}/:pathMatch(.*)*`, component: { render: () => null } })
    router.addRoute({ name: 'own-page', path: '/own-page', component: { render: () => null } })
    const wrapper = await mountSuspended(block(), { props: { block: placement('language_block:language_interface'), langcode: 'en' }, attrs: { class: 'hero' }, route: '/own-page' })
    await settle()
    await settle()
    expect(links(wrapper)).toEqual([])
    expect(wrapper.find('ul.druxt-language-switcher').exists()).toBe(false)
    // The block renders nothing, so it leaves no element, whatever the site set on it.
    expect(wrapper.find('.druxt-block--language-block').exists()).toBe(false)
    expect(wrapper.find('.hero').exists()).toBe(false)

    // A site that has the page under a prefix gets a link to it.
    router.addRoute({ name: 'own-page-es', path: '/es/own-page', component: { render: () => null } })
    const translated = await mountSuspended(block(), { props: { block: placement('language_block:language_interface'), langcode: 'en' }, route: '/own-page' })
    await settle(() => expect(links(translated)).toHaveLength(1))
    expect(links(translated)).toEqual([['Spanish', '/es/own-page', undefined, false]])
    for (const name of ['own-page', 'own-page-es', 'druxt-router__en', 'druxt-router__es']) router.removeRoute(name)
  })
})

describe('every bundled wrapper', () => {
  beforeEach(menus)
  beforeAll(() => {
    // A DruxtEntity, as the block content default needs one, when this describe runs alone.
    const app = useNuxtApp().vueApp
    if (!app.component('DruxtEntity')) app.component('DruxtEntity', defineComponent({ setup: () => () => h('article', 'Entity') }))
  })

  it.each([
    ['block_content:9aadf4a1-ded6-4017-a10d-a5e043396edf', 'DruxtBlockBlockContent', { dependencies: { content: ['block_content:banner_block:9aadf4a1-ded6-4017-a10d-a5e043396edf'] } }],
    ['system_main_block', 'DruxtBlockSystemMainBlock', {}],
    ['page_title_block', 'DruxtBlockPageTitleBlock', {}],
    ['system_branding_block', 'DruxtBlockSystemBrandingBlock', {}],
    ['language_block:language_interface', 'DruxtBlockLanguageBlock', {}],
    ['system_menu_block:main', 'DruxtBlockSystemMenuBlock', {}],
    ['system_breadcrumb_block', 'DruxtBlockSystemBreadcrumbBlock', {}],
    ['views_block:promoted_items-block_1', 'DruxtBlockViewsBlock', {}],
    ['system_powered_by_block', 'DruxtBlockSystemPoweredByBlock', {}],
  ])('puts a site class on one element, the block\'s, for %s, with no Vue warning', async (plugin, name, attributes) => {
    useDruxtRouterStore().route = { label: 'Test' } as never
    try {
      const wrapper = await mountSuspended(block(), { props: { block: placement(plugin, { use_site_name: true }, attributes) }, attrs: { class: 'hero' }, route: '/' })
      await settle()
      const roots = wrapper.findAll('.hero')
      expect(roots).toHaveLength(1)
      // The block's own div, with the bundled wrapper inside it.
      expect(roots[0]!.element.tagName).toBe('DIV')
      expect(roots[0]!.classes()).toEqual(expect.arrayContaining(['druxt-block', 'hero']))
      expect(roots[0]!.findComponent({ name }).exists()).toBe(true)
      expect(extraneous()).toEqual([])
    } finally {
      useDruxtRouterStore().route = {}
      useState(DRUXT_PAGE_TITLE_STATE).value = {}
    }
  })

  // Drupal shows a placement's label as a heading when its label_display is visible: so does every bundled wrapper.
  it.each([

    ['block_content:9aadf4a1-ded6-4017-a10d-a5e043396edf', 'DruxtBlockBlockContent', { dependencies: { content: ['block_content:banner_block:9aadf4a1-ded6-4017-a10d-a5e043396edf'] } }],
    ['system_main_block', 'DruxtBlockSystemMainBlock', {}],
    ['page_title_block', 'DruxtBlockPageTitleBlock', {}],
    ['system_branding_block', 'DruxtBlockSystemBrandingBlock', {}],
    ['language_block:language_interface', 'DruxtBlockLanguageBlock', {}],
    ['system_menu_block:main', 'DruxtBlockSystemMenuBlock', {}],
    ['system_breadcrumb_block', 'DruxtBlockSystemBreadcrumbBlock', {}],
    ['views_block:promoted_items-block_1', 'DruxtBlockViewsBlock', {}],
    ['system_powered_by_block', 'DruxtBlockSystemPoweredByBlock', {}],
  ])('renders a visible label as an h2 before the content, for %s', async (plugin, name, attributes) => {
    useDruxtRouterStore().route = { label: 'Test' } as never
    try {
      const shown = placement(plugin, { use_site_name: true, label: 'Tell us what you think', label_display: 'visible' }, attributes)
      const wrapper = await mountSuspended(block(), { props: { block: shown }, attrs: { class: 'hero' }, route: '/' })
      await settle(() => expect(wrapper.find('.hero').exists()).toBe(true))
      const root = wrapper.find('.hero')
      expect(root.findComponent({ name }).exists()).toBe(true)
      const heading = root.element.firstElementChild!
      expect([heading.tagName, heading.className, heading.textContent]).toEqual(['H2', 'druxt-block__label', 'Tell us what you think'])
      expect(root.findAll('h2')).toHaveLength(1)
      // The menu keeps it as its accessible name too.
      if (plugin.startsWith('system_menu_block')) expect(root.findComponent({ name: 'DruxtMenu' }).props('label')).toBe('Tell us what you think')
      // Hidden, as '0' is, there is no heading.
      wrapper.unmount()
      const hidden = await mountSuspended(block(), { props: { block: { ...shown, attributes: { ...shown.attributes, settings: { ...shown.attributes.settings, label_display: '0' } } } }, attrs: { class: 'hero' }, route: '/' })
      await settle(() => expect(hidden.find('.hero').exists()).toBe(true))
      expect(hidden.find('h2').exists()).toBe(false)
    } finally {
      useDruxtRouterStore().route = {}
      useState(DRUXT_PAGE_TITLE_STATE).value = {}
    }
  })
})
