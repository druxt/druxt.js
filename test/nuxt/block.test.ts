import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineAsyncComponent, defineComponent, h } from 'vue'
import type { Component } from 'vue'
import { createError, useNuxtApp, useState } from '#imports'
import { useDruxtModuleContext } from '@druxt/core/runtime'
import { missingWrappers } from '@druxt/core/devel'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { useDruxtStore } from '@druxt/core/store'
import type { DruxtDevtoolsChannel } from '@druxt/devtools'
import { useDruxtAuth } from '../../packages/core/src/runtime/auth'
import DruxtBlockComponent from '../../packages/blocks/src/runtime/components/DruxtBlock'
import { DRUXT_BLOCKS_STATE, useDruxtPlacements } from '../../packages/blocks/src/runtime/placements'
import { druxtBlockProps } from '../../packages/blocks/src/runtime/props'
import { useDruxtBlock } from '../../packages/blocks/src/runtime/composables'
import { trimPlacement } from '../../packages/blocks/src/runtime/server/placements'
import type { DruxtBlockPlacement } from '../../packages/blocks/src/runtime/types'
import umamiEn from '../unit/fixtures/blocks/placements.umami.en.json'
import { matchAnyPath, nest, payloadKeys, settle } from './helpers'

enableAutoUnmount(afterEach)

// DruxtBlock one level deeper, so it keeps its own name, with wrapper candidates of its own.
const block = (components: Record<string, Component> = {}) => nest(defineComponent({ ...DruxtBlockComponent, components }) as Component)

const PLACEMENTS = (umamiEn.data as unknown as DruxtBlockPlacement[]).map((resource) => trimPlacement(resource))
const placement = (id: string) => PLACEMENTS.find((p) => p.attributes.drupal_internal__id === id)!
const BRANDING = placement('umami_branding')
const BANNER = placement('umami_banner_home')

let requests: string[] = []

/** The candidates the development tools list for the DruxtBlock instances that rendered no wrapper. */
const missing = () => [...missingWrappers.values()].filter((entry) => entry.component === 'DruxtBlock').map((entry) => entry.options)

/** The candidates the development tools list for the DruxtBlock on the page, whether one resolved or not. */
const candidates = (): string[] => (useNuxtApp().$druxtDevtools as { channel: DruxtDevtoolsChannel }).channel.snapshot().modules
  .find((entry) => entry.component === 'DruxtBlock')?.candidates || []

/** A wrapper that records the propsData its module hands it. */
const recording = (seen: Array<Record<string, unknown>>) => defineComponent({
  props: druxtBlockProps,
  setup(props) {
    const module = useDruxtModuleContext()
    const { label } = useDruxtBlock(props)
    return () => {
      seen.push({ ...module!.propsData.value })
      return h('p', { class: 'recorded' }, label.value)
    }
  },
})

beforeAll(() => {
  // The site's placements routes, unprefixed: the app serves one language. A theme's placements, and one placement.
  registerEndpoint('/api/_druxt/blocks/umami/-', () => {
    requests.push('umami')
    return PLACEMENTS
  })
  for (const name of ['umami_branding', BRANDING.id, BANNER.id, 'no_such_block']) {
    registerEndpoint(`/api/_druxt/blocks/-/-/${name}`, () => {
      requests.push(name)
      const found = PLACEMENTS.find((p) => p.id === name || p.attributes.drupal_internal__id === name)
      if (!found) throw createError({ statusCode: 404 })
      return { theme: 'umami', placement: found }
    })
  }
})

beforeEach(() => {
  matchAnyPath()
  requests = []
  useState(DRUXT_BLOCKS_STATE).value = {}
})

describe('DruxtBlock', () => {
  it('renders a block by uuid, read alone, with 1.x\'s candidates', async () => {
    const seen: Array<Record<string, unknown>> = []
    // A site's own branding wrapper, by theme: the bundled one renders nothing where no site settings are published.
    const wrapper = await mountSuspended(block({ DruxtBlockSystemBrandingBlockUmami: recording(seen) }), { props: { uuid: BRANDING.id }, route: '/' })
    await settle(() => expect(wrapper.find('.recorded').text()).toBe('Site branding'))
    // The one placement, not its theme's: the browser holds no list of placements by theme.
    expect(requests).toEqual([BRANDING.id])
    expect(useState<Record<string, unknown>>(DRUXT_BLOCKS_STATE).value).toEqual({ [`@${BRANDING.id}:-`]: [BRANDING] })
    expect(seen.at(-1)!.block).toEqual(BRANDING)
    expect(wrapper.find('.recorded').classes()).toEqual(['recorded', 'druxt-block', 'druxt-block--system-branding-block'])
    // The block config entity's anchors, as development writes them.
    expect(wrapper.find('.recorded').attributes('data-druxt-entity')).toBe(BRANDING.id)
    expect(wrapper.find('.recorded').attributes('data-druxt-type')).toBe('block--block')
  })

  it('names the candidates of a plugin with a derivative, the plugin id first', async () => {
    await mountSuspended(block(), { props: { uuid: BANNER.id }, route: '/' })
    await settle(() => expect(candidates()).toHaveLength(9))
    expect(candidates()).toEqual([
      'DruxtBlockBlockContent9aadf4a1Ded64017A10dA5e043396edfBannerTopUmami',
      'DruxtBlockBlockContent9aadf4a1Ded64017A10dA5e043396edfBannerTop',
      'DruxtBlockBlockContent9aadf4a1Ded64017A10dA5e043396edfUmami',
      'DruxtBlockBlockContentBannerTopUmami',
      'DruxtBlockBlockContent9aadf4a1Ded64017A10dA5e043396edf',
      'DruxtBlockBlockContentBannerTop',
      'DruxtBlockBlockContentUmami',
      'DruxtBlockBlockContent',
      'DruxtBlockDefault',
    ])
  })

  it('renders a block by its placement id', async () => {
    await mountSuspended(block(), { props: { id: 'umami_branding' }, route: '/' })
    await settle(() => expect(candidates()).toHaveLength(5))
    expect(candidates()).toEqual([
      'DruxtBlockSystemBrandingBlockHeaderUmami',
      'DruxtBlockSystemBrandingBlockHeader',
      'DruxtBlockSystemBrandingBlockUmami',
      'DruxtBlockSystemBrandingBlock',
      'DruxtBlockDefault',
    ])
    expect(requests).toEqual(['umami_branding'])
  })

  it('finds a placement in a theme the page already holds, with no request', async () => {
    useState<Record<string, DruxtBlockPlacement[]>>(DRUXT_BLOCKS_STATE).value = { 'umami:-': PLACEMENTS }
    const wrapper = await mountSuspended(block({ DruxtBlockSystemBrandingBlockUmami: recording([]) }), { props: { id: 'umami_branding' }, route: '/' })
    await settle(() => expect(wrapper.find('.recorded').text()).toBe('Site branding'))
    expect(requests).toEqual([])
  })

  it('reads a placement once for two blocks that name it at once', async () => {
    const Block = block({ DruxtBlockSystemBrandingBlockUmami: recording([]) })
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('div', [h(Block, { id: 'umami_branding' }), h(Block, { id: 'umami_branding' })]) }), { route: '/' })
    await settle(() => expect(wrapper.findAll('.recorded')).toHaveLength(2))
    expect(requests).toEqual(['umami_branding'])
  })

  it('renders a placement it is given, with no request', async () => {
    const wrapper = await mountSuspended(block({ DruxtBlockSystemBrandingBlockUmami: recording([]) }), { props: { block: BRANDING }, route: '/' })
    await settle(() => expect(wrapper.find('.recorded').text()).toBe('Site branding'))
    expect(requests).toEqual([])
  })

  it('renders nothing inline for a block with no wrapper, and lists it in the development tools', async () => {
    // A contributed plugin: core's own have bundled defaults.
    const contrib = { ...BRANDING, attributes: { ...BRANDING.attributes, plugin: 'contrib_block', settings: { id: 'contrib_block', label: 'Contrib' } } }
    const wrapper = await mountSuspended(block(), { props: { block: contrib }, route: '/' })
    await settle(() => expect(missing()).toHaveLength(1))
    expect(wrapper.text()).toBe('')
    expect(wrapper.find('details').exists()).toBe(false)
  })

  // In 1.x Drupal answered a block's read for the visitor who asked, so a block limited to a role rendered for that
  // role alone. Here every visitor reads the same placement, and the frontend cannot check a role.
  it('renders nothing for a block named by id whose condition it cannot check, unless the site shows such blocks', async () => {
    const roles: DruxtBlockPlacement = { ...BRANDING, id: 'roles-uuid', attributes: { ...BRANDING.attributes, drupal_internal__id: 'umami_roles', visibility: { user_role: { id: 'user_role', negate: false, roles: { editor: 'editor' } } } } }
    registerEndpoint('/api/_druxt/blocks/-/-/umami_roles', () => ({ theme: 'umami', placement: roles }))
    const notes = () => (useNuxtApp().$druxtDevtools as { channel: DruxtDevtoolsChannel }).channel.snapshot().modules
      .filter((entry) => entry.component === 'DruxtBlock').flatMap((entry) => entry.notes.map((note) => [note.kind, note.title]))
    const Block = block({ DruxtBlockSystemBrandingBlockUmami: recording([]) })

    const hidden = await mountSuspended(Block, { props: { id: 'umami_roles' }, route: '/' })
    await settle(() => expect(useState<Record<string, unknown>>(DRUXT_BLOCKS_STATE).value).toHaveProperty('@umami_roles:-'))
    await settle()
    expect(hidden.find('.recorded').exists()).toBe(false)
    expect(notes()).toEqual([['DRUXT_E08003', expect.stringContaining('user_role')]])
    hidden.unmount()

    const drupalSettings = useState(DRUXT_SETTINGS_DRUPAL_KEY('default'))
    drupalSettings.value = { blocks: { visibility: { unknown: 'show' } } }
    try {
      useState(DRUXT_BLOCKS_STATE).value = {}
      const shown = await mountSuspended(Block, { props: { id: 'umami_roles' }, route: '/' })
      await settle(() => expect(shown.find('.recorded').text()).toBe('Site branding'))
    } finally {
      drupalSettings.value = {}
    }
  })

  // A region has checked the placements it hands on, and a site that hands one on itself has decided for it. This
  // is the README's way to show a block to some visitors only.
  it('renders a placement it is given, whatever its conditions, for the visitors a site chooses', async () => {
    const roles: DruxtBlockPlacement = { ...BRANDING, id: 'roles-uuid', attributes: { ...BRANDING.attributes, drupal_internal__id: 'umami_roles', visibility: { user_role: { id: 'user_role', negate: false, roles: { editor: 'editor' } } } } }
    registerEndpoint('/api/_druxt/blocks/-/-/umami_roles', () => ({ theme: 'umami', placement: roles }))
    const Block = block({ DruxtBlockSystemBrandingBlockUmami: recording([]) })
    const Site = defineComponent({
      async setup() {
        const { loggedIn } = useDruxtAuth()
        const { placement } = await useDruxtPlacements().one('umami_roles')
        return () => (loggedIn.value ? h(Block, { block: placement }) : h('span', { class: 'anonymous' }))
      },
    })
    const auth = useNuxtApp().$druxt.auth!
    const anonymous = await mountSuspended(Site, { route: '/' })
    await settle(() => expect(anonymous.find('.anonymous').exists()).toBe(true))
    expect(anonymous.find('.recorded').exists()).toBe(false)
    anonymous.unmount()

    auth.setTokens({ access_token: 'editor', token_type: 'Bearer' })
    try {
      const editor = await mountSuspended(Site, { route: '/' })
      await settle(() => expect(editor.find('.recorded').text()).toBe('Site branding'))
    } finally {
      auth.clearTokens()
    }
  })

  // 0.26.0: a block on the page is read again after a cache clear, as a sign-in or a sign-out makes, and it shows
  // what it has until the answer arrives.
  it.each([['id', 'umami_branding'], ['uuid', BRANDING.id]])('reads a block named by %s again after the Druxt store\'s clearCache(), and keeps it on the page', async (prop, name) => {
    const wrapper = await mountSuspended(block({ DruxtBlockSystemBrandingBlockUmami: recording([]) }), { props: { [prop]: name }, route: '/' })
    await settle(() => expect(wrapper.find('.recorded').text()).toBe('Site branding'))
    expect(requests).toEqual([name])
    useDruxtStore().clearCache()
    await settle(() => expect(requests).toEqual([name, name]))
    expect(wrapper.find('.recorded').text()).toBe('Site branding')
  })

  // A region on the same page reads at once after a clear, which empties the page's placements. A block that was
  // read alone then has its own placement read again.
  it('keeps a block named by id on the page when a region reads after a clearCache()', async () => {
    const Block = block({ DruxtBlockSystemBrandingBlockUmami: recording([]) })
    const reader = defineComponent({
      setup() {
        const placements = useDruxtPlacements()
        return () => h('div', [h(Block, { id: 'umami_branding' }), h('button', { onClick: () => void placements.get('umami') })])
      },
    })
    const wrapper = await mountSuspended(reader, { route: '/' })
    await settle(() => expect(wrapper.find('.recorded').text()).toBe('Site branding'))
    useDruxtStore().clearCache()
    // Another reader of the page asks for its theme, as a region does after a clear.
    await wrapper.find('button').trigger('click')
    await settle(() => expect(requests).toContain('umami'))
    await settle()
    expect(wrapper.find('.recorded').exists()).toBe(true)
    expect(wrapper.find('.recorded').text()).toBe('Site branding')
  })

  it('hands a custom default slot the block', async () => {
    const seen: Array<Record<string, unknown>> = []
    await mountSuspended(block(), {
      props: { uuid: BANNER.id },
      route: '/',
      slots: { default: (props: Record<string, unknown>) => { seen.push(props); return h('p', 'slot') } },
    })
    await settle(() => expect(seen.at(-1)?.block).toBeTruthy())
    expect(Object.keys(seen.at(-1)!)).toEqual(['langcode', 'block', 'modelValue'])
    expect(seen.at(-1)!.block).toEqual(BANNER)
  })

  it('renders another block when its id, uuid or block changes', async () => {
    const DruxtBlockDefault = defineComponent({
      props: druxtBlockProps,
      setup(props) {
        const { block: placed } = useDruxtBlock(props)
        return () => h('p', { class: 'site-block' }, placed.value?.attributes.drupal_internal__id)
      },
    })
    // Under each plugin's theme name too, which outranks the bundled wrappers.
    const wrapper = await mountSuspended(block({ DruxtBlockDefault, DruxtBlockSystemBrandingBlockUmami: DruxtBlockDefault, DruxtBlockBlockContentUmami: DruxtBlockDefault, DruxtBlockSystemMainBlockUmami: DruxtBlockDefault }), { props: { id: 'umami_branding' }, route: '/' })
    await settle(() => expect(wrapper.find('.site-block').text()).toBe('umami_branding'))
    await wrapper.setProps({ id: undefined, uuid: BANNER.id })
    await settle(() => expect(wrapper.find('.site-block').text()).toBe('umami_banner_home'))
    await wrapper.setProps({ uuid: undefined, block: placement('umami_content') })
    await settle(() => expect(wrapper.find('.site-block').text()).toBe('umami_content'))
    expect(requests).toEqual(['umami_branding', BANNER.id])
  })

  // The module starts a read for the new name at once, and the one before goes on to its end.
  it('renders the block its newest id names when the read of the one before ends last', async () => {
    const DruxtBlockDefault = defineComponent({
      props: druxtBlockProps,
      setup(props) {
        const { block: placed } = useDruxtBlock(props)
        return () => h('p', { class: 'site-block' }, placed.value?.attributes.drupal_internal__id)
      },
    })
    const answers: Record<string, () => void> = {}
    for (const [name, found] of [['slow_block', BRANDING], ['quick_block', BANNER]] as const) {
      registerEndpoint(`/api/_druxt/blocks/-/-/${name}`, async () => {
        requests.push(name)
        await new Promise<void>((resolve) => { answers[name] = resolve })
        return { theme: 'umami', placement: found }
      })
    }
    // The newest block's wrapper is loaded when it is first needed, so its read is still out when the older one ends.
    let load = () => {}
    const loaded = new Promise<void>((resolve) => { load = resolve })
    const Lazy = defineAsyncComponent(async () => {
      await loaded
      return DruxtBlockDefault
    })
    const wrapper = await mountSuspended(block({ DruxtBlockSystemBrandingBlockUmami: DruxtBlockDefault, DruxtBlockBlockContentUmami: Lazy }), { props: { id: 'slow_block' }, route: '/' })
    await settle(() => expect(requests).toEqual(['slow_block']))
    await wrapper.setProps({ id: 'quick_block' })
    await settle(() => expect(requests).toEqual(['slow_block', 'quick_block']))
    answers.quick_block!()
    await settle()
    answers.slow_block!()
    await settle()
    load()
    await settle(() => expect(wrapper.find('.site-block').exists()).toBe(true))
    await settle()
    expect(wrapper.find('.site-block').text()).toBe('umami_banner_home')
  })

  it('renders DRUXT_E08002 in development when given no id, uuid or block', async () => {
    const wrapper = await mountSuspended(block(), { route: '/' })
    await settle(() => expect(wrapper.text()).toContain('DRUXT_E08002'))
    expect(wrapper.text()).toContain('id')
    expect(requests).toEqual([])
  })

  it('renders a 404 in development for a placement the build did not see', async () => {
    const wrapper = await mountSuspended(block(), { props: { id: 'no_such_block' }, route: '/' })
    await settle(() => expect(wrapper.text()).toContain('no_such_block'))
    expect(wrapper.text()).toContain('404')
    expect(requests).toEqual(['no_such_block'])
  })

  it('hands a wrapper the block after hydration, with no request', async () => {
    useState<Record<string, DruxtBlockPlacement[]>>(DRUXT_BLOCKS_STATE).value = { 'umami:-': PLACEMENTS }
    const nuxtApp = useNuxtApp()
    // The inputs, id, uuid and the given block's id, with no language on a site that has one.
    const key = `druxt:DruxtBlock:${JSON.stringify(['umami_branding', null, null])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtBlockSystemBrandingBlockUmami', options: ['DruxtBlockSystemBrandingBlockUmami', 'DruxtBlockSystemBrandingBlock', 'DruxtBlockDefault'], settings: {},
      // The placement the server found, which names the banner, so the test sees the payload's and not a lookup's.
      wrapperProps: ['block'], listens: false, state: { read: JSON.stringify(['umami:-', BANNER.id]) },
    }
    const seen: Array<Record<string, unknown>> = []
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(block({ DruxtBlockSystemBrandingBlockUmami: recording(seen) }), { props: { id: 'umami_branding' }, route: '/' })
      await settle(() => expect(wrapper.find('.recorded').text()).toBe('Umami Home Banner'))
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(requests).toEqual([])
    expect(payloadKeys().filter((k) => k.startsWith('druxt:DruxtBlock:'))).toEqual([key])
  })
})

describe('DruxtBlock under a shared prerender', () => {
  it('reads the placement when a shared payload names one this page does not hold', async () => {
    const nuxtApp = useNuxtApp()
    const key = `druxt:DruxtBlock:${JSON.stringify(['umami_branding', null, null])}:wrapper`
    nuxtApp.payload.data[key] = {
      is: 'DruxtBlockSystemBrandingBlockUmami', options: ['DruxtBlockSystemBrandingBlockUmami', 'DruxtBlockSystemBrandingBlock', 'DruxtBlockDefault'], settings: {},
      wrapperProps: ['block'], listens: false, state: { read: JSON.stringify(['@umami_branding:-', BRANDING.id]) },
    }
    nuxtApp.isHydrating = true
    try {
      const wrapper = await mountSuspended(block({ DruxtBlockSystemBrandingBlockUmami: recording([]) }), { props: { id: 'umami_branding' }, route: '/' })
      await settle(() => expect(wrapper.find('.recorded').text()).toBe('Site branding'))
    } finally {
      nuxtApp.isHydrating = false
    }
    expect(requests).toEqual(['umami_branding'])
  })
})

describe('useDruxtBlock()', () => {
  it('reads the block\'s settings, plugin, plugin id and label, as 1.x\'s mixin read its settings', async () => {
    const results: Array<Record<string, unknown>> = []
    const Probe = defineComponent({
      props: druxtBlockProps,
      setup(props) {
        const { block: placed, settings, plugin, pluginId, label, labelVisible } = useDruxtBlock(props)
        return () => {
          results.push({ block: placed.value, settings: settings.value, plugin: plugin.value, pluginId: pluginId.value, label: label.value, labelVisible: labelVisible.value })
          return null
        }
      },
    })
    // A placement with only settings, as no Drupal sends, so every other field takes its default.
    await mountSuspended(Probe, { props: { block: { type: 'block--block', id: 'x', attributes: { settings: {} } } as never } })
    expect(results.at(-1)).toMatchObject({ settings: {}, plugin: '', pluginId: undefined, label: '', labelVisible: false })

    await mountSuspended(Probe, { props: { block: BANNER } })
    expect(results.at(-1)).toMatchObject({ settings: BANNER.attributes.settings, plugin: 'block_content', pluginId: '9aadf4a1-ded6-4017-a10d-a5e043396edf', label: 'Umami Home Banner', labelVisible: false })
    await mountSuspended(Probe, { props: { block: { ...BANNER, attributes: { ...BANNER.attributes, settings: { ...BANNER.attributes.settings, label_display: 'visible' } } } } })
    expect(results.at(-1)!.labelVisible).toBe(true)
  })
})
