import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { computed, defineComponent, h, provide } from 'vue'
import type { Component } from 'vue'
import { clearNuxtData, useNuxtApp } from '#imports'
import type { JsonApiCollection } from '@druxt/client'
import { useDruxtStore } from '@druxt/core/store'
import { linkTarget } from '@druxt/entity/runtime'
import type { DruxtLinkTarget } from '@druxt/entity/runtime'
import type { DruxtFieldSchema } from '@druxt/schema/types'
import DruxtFieldComponent from '../../packages/entity/src/runtime/components/DruxtField'
import { DRUXT_FIELD_ENTITY } from '../../packages/entity/src/runtime/contract'
import { fromMenuLinkContent } from '../../packages/menu/src/runtime/tree/sources'
import { drupal, index, PAGE_UUID } from '../unit/fake-drupal'
import { settle, withoutAnchors } from './helpers'

// The link field rule 1.x fixed in 0.26.0 (#1165): a link field links to the path Drupal resolved for it, its
// `resolvable_uri`, as a menu link does.

enableAutoUnmount(afterEach)

const page = { type: 'node--page', id: PAGE_UUID, attributes: { title: 'About Umami', drupal_internal__nid: 1, path: { alias: '/about-umami' } }, relationships: {} }

beforeAll(() => {
  useNuxtApp().vueApp.component('DruxtField', DruxtFieldComponent)
})

beforeEach(() => {
  clearNuxtData()
  useDruxtStore().clearCache()
  vi.spyOn(useNuxtApp().$druxtSchema, 'import').mockImplementation(async (id: string) => {
    throw Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true })
  })
  vi.stubGlobal('fetch', drupal({ 'GET /jsonapi': index('', ['node--page']), 'GET /es/jsonapi': index('/es', ['node--page']) }).fetch)
})

afterEach(() => vi.restoreAllMocks())

/** A link field's schema for a formatter, with its display settings. */
const schemaFor = (type: string, display: Record<string, unknown> = {}): DruxtFieldSchema => ({
  id: 'field_link',
  description: '',
  label: { text: null, position: null },
  required: false,
  type,
  weight: 0,
  thirdPartySettings: {},
  settings: { config: {}, display },
  config: { entityType: 'node', bundle: 'page', mode: 'default', schemaType: 'view', filter: [], href: '' },
} as unknown as DruxtFieldSchema)

/** The field's markup, inside the page it belongs to, once its item has rendered. */
const render = async (schema: DruxtFieldSchema, value: unknown, langcode?: string) => {
  const wrapper = await mountSuspended(defineComponent({
    setup: () => {
      provide(DRUXT_FIELD_ENTITY, computed(() => page as never))
      return () => h('main', [h(DruxtFieldComponent as Component, { schema, langcode, modelValue: value })])
    },
  }))
  await settle(() => expect(wrapper.find('.druxt-field__item').exists()).toBe(true))
  return { wrapper, html: withoutAnchors(wrapper.find('main').element.innerHTML) }
}

/** The URL a 2.x menu gives a menu link content entity with the same link item. */
const menuUrl = (link: Record<string, unknown>, prefix?: string) => {
  const collection = { data: [{ type: 'menu_link_content--menu_link_content', id: 'link', attributes: { title: 'Link', link, enabled: true, weight: 0 } }] }
  const [item] = fromMenuLinkContent([collection as unknown as JsonApiCollection], prefix)
  return { url: item!.url, external: item!.external }
}

// Link items as Drupal 11.4 sends them on a Spanish page: `uri` as stored, `resolvable_uri` as resolved.
const ENTITY = { uri: 'entity:node/1', resolvable_uri: '/es/acerca-de-umami', title: 'Acerca de Umami' }
const INTERNAL = { uri: 'internal:/recipes', resolvable_uri: '/es/recetas', title: 'Recetas' }
const EXTERNAL = { uri: 'https://www.drupal.org', resolvable_uri: 'https://www.drupal.org', title: 'Drupal' }

describe('a link field with a resolvable_uri (#1165)', () => {
  it('link: an entity: link goes to the alias Drupal resolved, as the menu link does', async () => {
    const { wrapper } = await render(schemaFor('link'), ENTITY, 'es')
    const link = wrapper.find('a')
    expect([link.attributes('href'), link.text()]).toEqual(['/es/acerca-de-umami', 'Acerca de Umami'])
    expect(menuUrl(ENTITY, 'es')).toEqual({ url: link.attributes('href'), external: false })
  })

  it('link: an internal: link goes to the alias Drupal resolved, as the menu link does', async () => {
    const { wrapper } = await render(schemaFor('link'), INTERNAL, 'es')
    expect(wrapper.find('a').attributes('href')).toBe('/es/recetas')
    expect(menuUrl(INTERNAL, 'es')).toEqual({ url: '/es/recetas', external: false })
  })

  it('link: a resolved path without the prefix goes under the URL\'s language, as the menu link does', async () => {
    const item = { uri: 'entity:node/1', resolvable_uri: '/acerca-de-umami', title: 'Acerca de Umami' }
    const { wrapper } = await render(schemaFor('link'), item, 'es')
    expect(wrapper.find('a').attributes('href')).toBe('/es/acerca-de-umami')
    expect(menuUrl(item, 'es').url).toBe('/es/acerca-de-umami')
  })

  it('link: an external link stays an href', async () => {
    const { html } = await render(schemaFor('link', { rel: 'nofollow', target: '_blank' }), EXTERNAL, 'es')
    expect(html).toContain('<a target="_blank" rel="nofollow noopener" href="https://www.drupal.org">Drupal</a>')
    expect(menuUrl(EXTERNAL, 'es')).toEqual({ url: 'https://www.drupal.org', external: true })
  })

  // 0.x opened every external link in a new tab. The target is now the formatter's "Open link in new window".
  it('link: an external link opens in the same tab when the formatter sets no target', async () => {
    const { wrapper } = await render(schemaFor('link'), EXTERNAL, 'es')
    expect(wrapper.find('a').attributes()).not.toHaveProperty('target')
    expect(wrapper.find('a').attributes('href')).toBe('https://www.drupal.org')
  })

  it('link: url_only shows the resolved path', async () => {
    const { wrapper } = await render(schemaFor('link', { url_only: true }), ENTITY, 'es')
    expect([wrapper.find('a').attributes('href'), wrapper.find('a').text()]).toEqual(['/es/acerca-de-umami', '/es/acerca-de-umami'])
  })

  it('link_separate: the title, then the resolved path as the link', async () => {
    const { wrapper } = await render(schemaFor('link_separate'), ENTITY, 'es')
    expect(wrapper.find('.druxt-field__link-title').text()).toBe('Acerca de Umami')
    const link = wrapper.find('a.druxt-field__link-url')
    expect([link.attributes('href'), link.text()]).toEqual(['/es/acerca-de-umami', '/es/acerca-de-umami'])
  })

  it('link: without a resolvable_uri, the link goes to its uri as a path under the URL\'s language', async () => {
    const item = { uri: 'entity:node/1', title: 'Acerca de Umami' }
    const { wrapper } = await render(schemaFor('link'), item, 'es')
    expect(wrapper.find('a').attributes('href')).toBe('/es/node/1')
    expect(menuUrl(item, 'es').url).toBe('/es/node/1')
  })

  // druxt-entity 0.30.0 linked under the prefix the site serves the URL's language at, which needn't be its langcode.
  it('link: links to the resolvable_uri, with its language prefix, on a site whose prefix is not the langcode', async () => {
    const options = useNuxtApp().$druxt.options
    const before = options.prefixes
    options.prefixes = { en: '', es: 'spanish' }
    try {
      const resolved = await render(schemaFor('link'), { uri: 'internal:/acerca-de-umami', resolvable_uri: '/spanish/acerca-de-umami', title: 'Acerca de Umami' }, 'es')
      expect(resolved.wrapper.find('a').attributes('href')).toBe('/spanish/acerca-de-umami')
      const stored = await render(schemaFor('link'), { uri: 'internal:/acerca-de-umami', title: 'Acerca de Umami' }, 'es')
      expect(stored.wrapper.find('a').attributes('href')).toBe('/spanish/acerca-de-umami')
    } finally {
      options.prefixes = before
    }
  })

  it('link: an empty resolvable_uri, as a link to nowhere has, renders no link', async () => {
    const { wrapper } = await render(schemaFor('link'), { uri: 'route:<nolink>', resolvable_uri: '', title: 'Nowhere' })
    expect(wrapper.find('a').exists()).toBe(false)
    expect(wrapper.find('.druxt-field__item').text()).toBe('Nowhere')
  })

  // Drupal resolved the link to no URL. 0.x took the empty resolvable_uri over the stored uri.
  it('link: an empty resolvable_uri beside a stored uri renders the title as text', async () => {
    const { wrapper } = await render(schemaFor('link'), { uri: 'internal:/recipes', resolvable_uri: '', title: 'Recetas' }, 'es')
    expect(wrapper.find('a').exists()).toBe(false)
    expect(wrapper.find('.druxt-field__item').text()).toBe('Recetas')
  })

  // 0.x's `getLinkUrl()` and `resolveLink()` gave a wrapper this. The rule the field follows is exported for a wrapper.
  it('link: a wrapper resolves a link item with linkTarget() from @druxt/entity/runtime, as the field does', async () => {
    const { wrapper } = await render(schemaFor('link'), INTERNAL, 'es')
    const target: DruxtLinkTarget | undefined = linkTarget(INTERNAL.resolvable_uri, 'es')
    expect(target).toEqual({ to: wrapper.find('a').attributes('href') })
    expect(linkTarget(EXTERNAL.uri)).toEqual({ href: 'https://www.drupal.org' })
  })

  // The three rules of #1165 the 2.x field lacked.
  it('link: a Drupal file is a plain link to Drupal, under no language prefix', async () => {
    const { wrapper } = await render(schemaFor('link'), { uri: 'base:sites/default/files/guide.pdf', resolvable_uri: '/sites/default/files/guide.pdf', title: 'Guide' }, 'es')
    expect(wrapper.find('a').attributes('href')).toBe('https://drupal.test/sites/default/files/guide.pdf')
    const stored = await render(schemaFor('link'), { uri: 'base:sites/default/files/guide.pdf', title: 'Guide' }, 'es')
    expect(stored.wrapper.find('a').attributes('href')).toBe('https://drupal.test/sites/default/files/guide.pdf')
  })

  it('link: an absolute URL on Drupal\'s host is a page of the site', async () => {
    const { wrapper } = await render(schemaFor('link'), { uri: 'https://drupal.test/recipes?tag=12', title: 'Tagged' }, 'es')
    expect(wrapper.find('a').attributes('href')).toBe('/recipes?tag=12')
  })

  it.each(['internal:#details', 'internal:?tab=2'])('link: %s stays on the current page', async (uri) => {
    const { wrapper } = await render(schemaFor('link'), { uri, title: 'Details' }, 'es')
    expect(wrapper.find('a').exists()).toBe(true)
    expect(wrapper.find('a').attributes('href')).toMatch(new RegExp(`${uri.replace('internal:', '').replace('?', '\\?')}$`))
    expect(wrapper.find('a').attributes('href')).not.toContain('/es')
    expect(wrapper.find('a').text()).toBe('Details')
  })
})
