import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended, registerEndpoint } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { defineComponent, h, toValue } from 'vue'
import type { Component } from 'vue'
import { createError, injectHead, useHead, useNuxtApp, useRouter, useState } from '#imports'
import { useDruxtRouterStore } from '@druxt/router/runtime'
import { DRUXT_SETTINGS_DRUPAL_KEY } from '@druxt/core/settings'
import { useDruxtStore } from '@druxt/core/store'
import { missingWrappers } from '@druxt/core/devel'
import { renderTemplate, validateTemplateRequest } from '../../packages/core/src/runtime/utils/template'
import DruxtSiteComponent from '../../packages/site/src/runtime/components/DruxtSite'
import { druxtSiteProps } from '../../packages/site/src/runtime/props'
import { useDruxtSite } from '../../packages/site/src/runtime/composables'

import { DRUXT_BLOCKS_STATE } from '../../packages/blocks/src/runtime/placements'
import { trimPlacement } from '../../packages/blocks/src/runtime/server/placements'
import type { DruxtBlockPlacement } from '../../packages/blocks/src/runtime/types'
import umamiEn from '../unit/fixtures/blocks/placements.umami.en.json'
import { matchAnyPath, nest, settle } from './helpers'
import { INHERITED_KEYS, UNKEPT_KEYS } from '../inherited'

enableAutoUnmount(afterEach)

const EN = (umamiEn.data as unknown as DruxtBlockPlacement[]).map((resource) => trimPlacement(resource))
/** Umami's regions, as its placements name them, in first appearance order. */
const REGIONS = EN.map((block) => block.attributes.region).filter((region, index, all) => all.indexOf(region) === index)

// What the site's placements route answers, and how often it was asked.
let served: DruxtBlockPlacement[] = EN
let reads = 0

// The themes the site serves no placements for, as the build read them: Drupal places no blocks in them, or they are
// admin themes the site does not list. The route answers not found for each, with no read of Drupal.
const UNSERVED = ['stark', 'olivero']
let refusals: string[] = []

/** The page of the route the tests mount at, so the test sees where the site renders it through NuxtPage. */
const Page = defineComponent({
  name: 'SitePage',
  setup() {
    // The page titles itself, as DruxtRouter titles a page with the route's label.
    useHead({ title: 'Home' })
    return () => h('div', { class: 'page' })
  },
})

/** The head's title, as the last title template applied to the last title gives it. */
const title = (): string | null | undefined => {
  type Input = { title?: string, titleTemplate?: (title?: string | null) => string | null }
  const inputs = [...injectHead().entries.values()].map((entry) => toValue(entry.input) as Input)
  const template = inputs.map((input) => input.titleTemplate).findLast((fn) => typeof fn === 'function')
  const page = inputs.map((input) => input.title).findLast((text) => typeof text === 'string')
  return template ? template(page) : page
}
const PAGE = '/site-page'

/** A stand-in for DruxtBlockRegion, which shows what the site handed it. */
const Region = defineComponent({
  name: 'DruxtBlockRegion',
  props: { name: String, theme: String, langcode: String },
  setup: (props) => () => h('div', { 'class': 'region', 'data-name': props.name, 'data-theme': props.theme }),
})

// DruxtSite one level deeper, so it keeps its own name, with wrapper candidates of its own, and the stand-in region.
const site = (components: Record<string, Component> = {}) => nest(defineComponent({ ...DruxtSiteComponent, components: { DruxtBlockRegion: Region, ...components } }) as Component)

/** The regions the site rendered, in order. */
const rendered = (wrapper: { findAll: (s: string) => Array<{ attributes: (name: string) => string | undefined }> }) => wrapper.findAll('.region').map((region) => region.attributes('data-name'))

const drupal = (settings: Record<string, unknown>) => {
  useState<Record<string, unknown>>(DRUXT_SETTINGS_DRUPAL_KEY('default')).value = settings
}

beforeAll(() => {
  for (const name of ['en', 'es', '-']) {
    registerEndpoint(`/api/_druxt/blocks/umami/${name}`, () => {
      reads++
      return served
    })
  }

  // The route's own answers: a 404 for a theme or a language the build did not see, and a 502 for a failed read.
  for (const path of [...UNSERVED.map((theme) => `${theme}/-`), 'umami/fr']) {
    registerEndpoint(`/api/_druxt/blocks/${path}`, () => {
      refusals.push(path)
      throw createError({ statusCode: 404, statusMessage: 'Not Found' })
    })
  }
  registerEndpoint('/api/_druxt/blocks/failing/-', () => {
    throw createError({ statusCode: 502, statusMessage: 'Bad Gateway' })
  })
})

beforeEach(() => {
  matchAnyPath()
  useDruxtRouterStore().route = {}
  const router = useRouter()
  if (!router.hasRoute('druxt-site-page')) router.addRoute({ name: 'druxt-site-page', path: PAGE, component: Page })
  useDruxtStore().clearCache()
  useState<Record<string, unknown>>(DRUXT_BLOCKS_STATE).value = {}
  served = EN
  reads = 0
  refusals = []
  drupal({})
})

afterEach(() => vi.restoreAllMocks())

describe('DruxtSite', () => {
  it('no theme: renders the page alone and warns once', async () => {
    const warn = vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
    const wrapper = await mountSuspended(site(), { route: PAGE })
    await settle(() => expect(wrapper.find('.page').exists()).toBe(true))
    expect(rendered(wrapper)).toEqual([])
    expect(warn.mock.calls.map(([message]) => String(message)).filter((message) => message.startsWith('DRUXT_E11001'))).toHaveLength(1)
    expect(reads).toBe(0)
  })

  describe('a theme the site serves no placements for', () => {
    /** The warnings of one code that the site logged. */
    const warnings = (warn: { mock: { calls: unknown[][] } }, code: string) => warn.mock.calls.map(([message]) => String(message)).filter((message) => message.startsWith(code))

    it('renders the page alone, and warns once in development with the theme\'s name', async () => {
      const warn = vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
      drupal({ site: { theme: 'stark' } })
      const wrapper = await mountSuspended(site(), { route: PAGE })
      await settle(() => expect(wrapper.find('.page').exists()).toBe(true))
      expect(rendered(wrapper)).toEqual([])
      expect(refusals).toEqual(['stark/-'])
      expect(warnings(warn, 'DRUXT_E11004')).toHaveLength(1)
      expect(warnings(warn, 'DRUXT_E11004')[0]).toContain('stark')
      expect(warnings(warn, 'DRUXT_E11001')).toEqual([])

      // A second site for the theme, as another page's render makes, says nothing more.
      wrapper.unmount()
      const again = await mountSuspended(site(), { route: PAGE })
      await settle(() => expect(again.find('.page').exists()).toBe(true))
      expect(warnings(warn, 'DRUXT_E11004')).toHaveLength(1)
    })

    // A region of such a theme would ask for the same placements, and render the route's 404 in the page's place.
    it('renders no region of druxt.site.regions, and still the page', async () => {
      vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
      drupal({ site: { theme: 'olivero', regions: ['header', 'content', 'footer'] } })
      const wrapper = await mountSuspended(site(), { route: PAGE })
      await settle(() => expect(wrapper.find('.page').exists()).toBe(true))
      expect(rendered(wrapper)).toEqual([])
      expect(wrapper.text()).not.toContain('404')
    })

    it('renders the page alone for a language the site serves none in, and names the language', async () => {
      const warn = vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
      drupal({ site: { theme: 'umami' } })
      const wrapper = await mountSuspended(site(), { route: PAGE, props: { langcode: 'fr' } })
      await settle(() => expect(wrapper.find('.page').exists()).toBe(true))
      expect(rendered(wrapper)).toEqual([])
      expect(refusals).toEqual(['umami/fr'])
      expect(warnings(warn, 'DRUXT_E11004').filter((message) => message.includes('fr'))).toHaveLength(1)
    })

    // A read that failed is no theme without placements: the regions may exist, and the site says so.
    it('keeps a failed read of the placements as an error, with no page in its place', async () => {
      const warn = vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
      drupal({ site: { theme: 'failing' } })
      const wrapper = await mountSuspended(site(), { route: PAGE })
      await settle(() => expect(wrapper.text()).toContain('502'))
      expect(wrapper.find('.page').exists()).toBe(false)
      expect(rendered(wrapper)).toEqual([])
      expect(warnings(warn, 'DRUXT_E11004')).toEqual([])
    })
  })

  describe('ported from 1.x', () => {
    it('defaults: renders a region per distinct region of the theme\'s placements, as they appear', async () => {
      drupal({ site: { theme: 'umami' } })
      const wrapper = await mountSuspended(site(), { route: PAGE })
      await settle(() => expect(wrapper.findAll('.region').length).toBeGreaterThan(0))
      expect(rendered(wrapper)).toEqual(REGIONS)
      expect(wrapper.find('.region').attributes('data-theme')).toBe('umami')
      expect(wrapper.find('.page').exists()).toBe(false)
      expect(reads).toBe(1)
    })

    it('default slot: hands the template the regions and theme', async () => {
      drupal({ site: { theme: 'umami' } })
      const wrapper = await mountSuspended(site(), {
        route: PAGE,
        slots: { default: ({ regions, theme }: { regions: string[], theme: string }) => h('p', { class: 'custom' }, `${theme}: ${regions.join(', ')}`) },
      })
      await settle(() => expect(wrapper.find('.custom').exists()).toBe(true))
      expect(wrapper.find('.custom').text()).toBe(`umami: ${REGIONS.join(', ')}`)
      expect(rendered(wrapper)).toEqual([])
    })

    it('no blocks: renders the page alone when the theme has no placements', async () => {
      drupal({ site: { theme: 'umami' } })
      served = []
      const wrapper = await mountSuspended(site(), { route: PAGE })
      await settle(() => expect(wrapper.find('.page').exists()).toBe(true))
      expect(rendered(wrapper)).toEqual([])
      expect(reads).toBe(1)
    })

    it('wrapper: useDruxtSite() gives a DruxtSiteUmami wrapper the regions and theme', async () => {
      drupal({ site: { theme: 'umami' } })
      const DruxtSiteUmami = defineComponent({
        props: druxtSiteProps,
        setup(props) {
          const { regions, theme, regionProps } = useDruxtSite(props)
          return () => h('div', { 'class': 'site-wrapper', 'data-theme': theme.value }, regions.value.map((region) => h('span', { 'class': 'named', 'data-name': regionProps(region).name, 'data-theme': regionProps(region).theme })))
        },
      })
      const wrapper = await mountSuspended(site({ DruxtSiteUmami }), { route: PAGE })
      await settle(() => expect(wrapper.find('.site-wrapper').exists()).toBe(true))
      expect(wrapper.find('.site-wrapper').attributes('data-theme')).toBe('umami')
      expect(wrapper.findAll('.named').map((span) => [span.attributes('data-name'), span.attributes('data-theme')])).toEqual(REGIONS.map((region) => [region, 'umami']))
    })
  })

  it('renders the settings\' regions in their order, less the hidden ones, and the page after them when the main block\'s region is hidden', async () => {
    const warn = vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
    drupal({ site: { theme: 'umami', regions: ['footer', 'header', 'content'], regionsHidden: ['content', 'sidebar_first'] } })
    const wrapper = await mountSuspended(site(), { route: PAGE })
    await settle(() => expect(wrapper.findAll('.region').length).toBeGreaterThan(0))
    expect(rendered(wrapper)).toEqual(['footer', 'header'])
    expect(wrapper.find('.page').exists()).toBe(true)
    expect(warn.mock.calls.map(([message]) => String(message)).filter((message) => message.startsWith('DRUXT_E11004'))).toHaveLength(1)
  })

  // A region's machine name is Drupal's own. It can be one every object inherits a member for, such as
  // `constructor`. A map of slots can hold none under `__proto__` or `hasOwnProperty`, so such a region has no slot
  // of its own.
  it.each(INHERITED_KEYS)('renders a region named %s among the regions, and in a slot of its own when a map can hold one', async (name) => {
    drupal({ site: { theme: 'umami', regions: ['header', name] } })
    // A site's wrapper that renders the region's own slot, when the site gives it one, and then every region.
    const DruxtSiteUmami = defineComponent({
      setup: (_props, { slots }) => () => h('div', { class: 'site-wrapper' }, [
        h('div', { class: 'own' }, Object.hasOwn(slots, name) ? (slots as Record<string, () => never>)[name]!() : undefined),
        h('div', { class: 'all' }, slots.default?.()),
      ]),
    })
    const wrapper = await mountSuspended(site({ DruxtSiteUmami }), { route: PAGE })
    await settle(() => expect(rendered({ findAll: (selector) => wrapper.findAll(`.all ${selector}`) })).toEqual(['header', name]))
    expect(rendered({ findAll: (selector) => wrapper.findAll(`.own ${selector}`) })).toEqual(UNKEPT_KEYS.includes(name) ? [] : [name])
  })

  it('renders the page in the content region alone when a rendered region holds the main block', async () => {
    drupal({ site: { theme: 'umami', regions: ['header', 'content'] } })
    const wrapper = await mountSuspended(site(), { route: PAGE })
    await settle(() => expect(wrapper.findAll('.region').length).toBe(2))
    expect(wrapper.find('.page').exists()).toBe(false)
  })

  it('reads the regions again when the theme prop changes', async () => {
    drupal({ site: {} })
    const Site = site()
    const wrapper = await mountSuspended(defineComponent({
      props: { theme: { type: String, default: 'umami' } },
      setup: (props) => () => h('div', [h(Site, { theme: props.theme })]),
    }), { route: PAGE })
    await settle(() => expect(rendered(wrapper)).toEqual(REGIONS))
    vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
    // Olivero is a theme the site serves no placements for, so it has no regions, and the page renders alone.
    await wrapper.setProps({ theme: 'olivero' })
    await settle(() => expect(refusals).toEqual(['olivero/-']))
    await settle(() => expect(rendered(wrapper)).toEqual([]))
    expect(wrapper.find('.page').exists()).toBe(true)
  })

  it('takes the theme prop over the settings\' theme', async () => {
    drupal({ site: { theme: 'claro', regions: ['header'] } })
    const wrapper = await mountSuspended(site(), { route: PAGE, props: { theme: 'umami' } })
    await settle(() => expect(wrapper.findAll('.region').length).toBeGreaterThan(0))
    expect(wrapper.find('.region').attributes('data-theme')).toBe('umami')
  })

  // 1.x rendered the regions a parent gave through `value`, and read none. With `v-model`, the parent got the theme's
  // regions.
  describe('the v-model', () => {
    it('renders the regions the parent gives, in its order, and not the theme\'s', async () => {
      drupal({ site: { theme: 'umami' } })
      const wrapper = await mountSuspended(site(), { route: PAGE, props: { modelValue: ['footer', 'header'] } })
      await settle(() => expect(wrapper.findAll('.region').length).toBeGreaterThan(0))
      expect(rendered(wrapper)).toEqual(['footer', 'header'])
    })

    it('gives a parent that binds it the regions the site renders, and renders a new list the parent gives', async () => {
      drupal({ site: { theme: 'umami' } })
      const emitted: unknown[] = []
      const Site = site()
      const wrapper = await mountSuspended(defineComponent({
        props: { regions: { type: Array, default: undefined } },
        setup: (props) => () => h('div', [h(Site, { 'modelValue': props.regions, 'onUpdate:modelValue': (value: unknown) => emitted.push(value) })]),
      }), { route: PAGE })
      await settle(() => expect(emitted).toEqual([REGIONS]))
      expect(rendered(wrapper)).toEqual(REGIONS)
      await wrapper.setProps({ regions: ['content'] })
      await settle(() => expect(rendered(wrapper)).toEqual(['content']))
      expect(emitted).toEqual([REGIONS])
    })
  })

  describe('the v-model of a parent that binds it', () => {
    /** A parent that binds the model and passes its own theme and list on. */
    const bound = (emitted: unknown[]) => {
      const Site = site()
      return defineComponent({
        props: { theme: { type: String, default: undefined }, regions: { type: Array, default: undefined } },
        setup: (props) => () => h('div', [h(Site, { 'theme': props.theme, 'modelValue': props.regions, 'onUpdate:modelValue': (value: unknown) => emitted.push(value) })]),
      })
    }

    it('gets the site\'s own regions back when it takes its list away', async () => {
      drupal({ site: { theme: 'umami' } })
      const emitted: unknown[] = []
      const wrapper = await mountSuspended(bound(emitted), { route: PAGE, props: { regions: ['footer'] } })
      await settle(() => expect(rendered(wrapper)).toEqual(['footer']))
      await wrapper.setProps({ regions: undefined })
      await settle(() => expect(rendered(wrapper)).toEqual(REGIONS))
      expect(emitted.at(-1)).toEqual(REGIONS)
      // And a list it gives after that renders again.
      await wrapper.setProps({ regions: ['header'] })
      await settle(() => expect(rendered(wrapper)).toEqual(['header']))
    })

    it('gets an empty list when the theme changes to one with no regions, or to none', async () => {
      vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
      const emitted: unknown[] = []
      const wrapper = await mountSuspended(bound(emitted), { route: PAGE, props: { theme: 'umami' } })
      await settle(() => expect(emitted).toEqual([REGIONS]))
      await wrapper.setProps({ theme: 'olivero' })
      await settle(() => expect(emitted).toEqual([REGIONS, []]))
      await wrapper.setProps({ theme: 'umami' })
      await settle(() => expect(emitted.at(-1)).toEqual(REGIONS))
      await wrapper.setProps({ theme: undefined })
      await settle(() => expect(emitted.at(-1)).toEqual([]))
    })

    it('hears nothing from a site that has had no regions', async () => {
      vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
      const emitted: unknown[] = []
      const wrapper = await mountSuspended(bound(emitted), { route: PAGE, props: { theme: 'stark' } })
      await settle(() => expect(wrapper.find('.page').exists()).toBe(true))
      expect(emitted).toEqual([])
    })

    it('hears no regions of a theme it has left, when their read ends late', async () => {
      const answers: Record<string, () => void> = {}
      for (const [theme, region] of [['first', 'left'], ['second', 'kept']] as const) {
        registerEndpoint(`/api/_druxt/blocks/${theme}/-`, async () => {
          await new Promise<void>((resolve) => { answers[theme] = resolve })
          return [{ ...EN[0]!, attributes: { ...EN[0]!.attributes, theme, region } }]
        })
      }
      vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
      const emitted: unknown[] = []
      const wrapper = await mountSuspended(bound(emitted), { route: PAGE, props: { theme: 'first' } })
      await settle(() => expect(answers.first).toBeTypeOf('function'))
      await wrapper.setProps({ theme: 'second' })
      await settle(() => expect(answers.second).toBeTypeOf('function'))
      answers.first!()
      await settle()
      expect(emitted).toEqual([])
      answers.second!()
      await settle(() => expect(emitted).toEqual([['kept']]))
    })
  })

  it('renders no region, and the page, for an empty druxt.site.regions', async () => {
    drupal({ site: { theme: 'umami', regions: [] } })
    const wrapper = await mountSuspended(site(), { route: PAGE })
    await settle(() => expect(wrapper.find('.page').exists()).toBe(true))
    expect(rendered(wrapper)).toEqual([])
  })

  // Drupal renders the page's content itself, in the content region, when no main block shows on the page.
  describe('a main block with visibility conditions', () => {
    const ONLY = '/site-only'
    const MAIN = EN.find((block) => block.attributes.plugin === 'system_main_block')!
    /** The theme's placements with these main blocks. */
    const mains = (...blocks: Array<Partial<DruxtBlockPlacement['attributes']>>) => {
      served = [...EN.filter((block) => block !== MAIN), ...blocks.map((attributes, index) => ({ ...MAIN, id: `main-${index}`, attributes: { ...MAIN.attributes, drupal_internal__id: `main_${index}`, ...attributes } }))]
    }
    const only = { request_path: { id: 'request_path', negate: false, pages: ONLY } }

    beforeEach(() => {
      const router = useRouter()
      if (!router.hasRoute('druxt-site-only')) router.addRoute({ name: 'druxt-site-only', path: ONLY, component: Page })
      drupal({ site: { theme: 'umami', regions: ['header', 'content'] } })
      vi.spyOn(useNuxtApp().$druxt.log, 'warn').mockImplementation(() => {})
    })

    it('renders the page after the regions on each page the block does not show on, with no new read', async () => {
      mains({ visibility: only })
      const wrapper = await mountSuspended(site(), { route: PAGE })
      await settle(() => expect(wrapper.findAll('.region')).toHaveLength(2))
      expect(wrapper.find('.page').exists()).toBe(true)
      await useRouter().push(ONLY)
      await settle(() => expect(wrapper.find('.page').exists()).toBe(false))
      expect(rendered(wrapper)).toEqual(['header', 'content'])
      await useRouter().push(PAGE)
      await settle(() => expect(wrapper.find('.page').exists()).toBe(true))
      expect(reads).toBe(1)
    })

    it('leaves the page to a second main block that shows in a rendered region', async () => {
      mains({ region: 'sidebar_first' }, { region: 'content' })
      const wrapper = await mountSuspended(site(), { route: PAGE })
      await settle(() => expect(wrapper.findAll('.region')).toHaveLength(2))
      expect(wrapper.find('.page').exists()).toBe(false)
    })

    it('follows druxt.blocks.visibility.unknown for a condition the frontend cannot check, as the region does', async () => {
      mains({ visibility: { user_role: { id: 'user_role', negate: false, roles: { editor: 'editor' } } } })
      const hidden = await mountSuspended(site(), { route: PAGE })
      await settle(() => expect(hidden.findAll('.region')).toHaveLength(2))
      expect(hidden.find('.page').exists()).toBe(true)
      hidden.unmount()
      drupal({ site: { theme: 'umami', regions: ['header', 'content'] }, blocks: { visibility: { unknown: 'show' } } })
      const shown = await mountSuspended(site(), { route: PAGE })
      await settle(() => expect(shown.findAll('.region')).toHaveLength(2))
      expect(shown.find('.page').exists()).toBe(false)
    })
  })

  it('gives a wrapper each region\'s props with the language the site renders in', async () => {
    drupal({ site: { theme: 'umami', regions: ['header'] } })
    const DruxtSiteUmami = defineComponent({
      props: druxtSiteProps,
      setup(props) {
        const { regionProps } = useDruxtSite(props)
        return () => h('p', { class: 'given' }, JSON.stringify(regionProps('header')))
      },
    })
    const wrapper = await mountSuspended(site({ DruxtSiteUmami }), { route: PAGE, props: { langcode: 'es' } })
    await settle(() => expect(wrapper.find('.given').exists()).toBe(true))
    expect(JSON.parse(wrapper.find('.given').text())).toEqual({ name: 'header', theme: 'umami', langcode: 'es' })
  })

  // The template tool writes a starter wrapper from what a site with no wrapper registers of itself. 1.x's showed
  // the regions and the theme.
  it('gives the template tool a starter that shows the regions and the theme from useDruxtSite()', async () => {
    drupal({ site: { theme: 'umami' } })
    const wrapper = await mountSuspended(site(), { route: PAGE })
    await settle(() => expect(wrapper.findAll('.region').length).toBeGreaterThan(0))
    const { component, options, props, slots, template } = [...missingWrappers.values()].find((entry) => entry.component === 'DruxtSite')!
    const source = renderTemplate(validateTemplateRequest({ component, name: options[0], props, slots, template }))
    expect(source).toContain('import { druxtSiteProps, useDruxtSite } from \'@druxt/site/runtime\'')
    expect(source).toContain('const props = defineProps(druxtSiteProps)')
    expect(source).toContain('const { regions, theme } = useDruxtSite(props)')
    expect(source).toContain('<DruxtDebug :json="{ regions, theme }" />')
  })

  describe('the head', () => {
    it('titles a page after itself and the site, and the front page after the site and its slogan alone', async () => {
      drupal({ site: { theme: 'umami', regions: ['header'], name: 'Umami Test', slogan: 'Tasty' } })
      useDruxtRouterStore().route = { label: 'Home', isHomePath: false }
      const wrapper = await mountSuspended(site(), { route: PAGE })
      await settle(() => expect(wrapper.find('.region').exists()).toBe(true))
      expect(title()).toBe('Home | Umami Test')
      useDruxtRouterStore().route = { label: 'Home', isHomePath: true }
      await settle()
      expect(title()).toBe('Umami Test | Tasty')
    })

    it('leaves the title alone without a site name', async () => {
      drupal({ site: { theme: 'umami', regions: ['header'] } })
      useDruxtRouterStore().route = { label: 'Home', isHomePath: true }
      const wrapper = await mountSuspended(site(), { route: PAGE })
      await settle(() => expect(wrapper.find('.region').exists()).toBe(true))
      expect(title()).toBe('Home')
    })
  })

  // 1.x gave each region a ref on DruxtSite, named for the region, and handed a region the attributes its slot was
  // rendered with.
  it('gives each region a ref on DruxtSite, and a region the attributes of its slot', async () => {
    drupal({ site: { theme: 'umami', regions: ['header', 'footer'] } })
    const DruxtSiteUmami = defineComponent({
      setup: (_props, { slots }) => () => h('div', [slots.header?.({ class: 'top' }), slots.footer?.()]),
    })
    const wrapper = await mountSuspended(site({ DruxtSiteUmami }), { route: PAGE })
    await settle(() => expect(rendered(wrapper)).toEqual(['header', 'footer']))
    expect(wrapper.find('.region.top').attributes('data-name')).toBe('header')
    const refs = wrapper.findComponent({ name: 'DruxtSite' }).vm.$refs as Record<string, { $props?: { name?: string } } | undefined>
    expect(Object.keys(refs)).toEqual(['header', 'footer'])
    expect(refs.footer?.$props?.name).toBe('footer')
  })

  it('renders one region through its named slot', async () => {
    drupal({ site: { theme: 'umami' } })
    const wrapper = await mountSuspended(site(), {
      route: PAGE,
      slots: { default: () => h('div', { class: 'only' }, [h('p', 'before')]), header: () => null },
    })
    await settle(() => expect(wrapper.find('.only').exists()).toBe(true))
    expect(wrapper.find('.only').text()).toBe('before')
  })
})
