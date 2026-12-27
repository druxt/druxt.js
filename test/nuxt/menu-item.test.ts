import { afterEach, describe, expect, it } from 'vitest'
import { mountSuspended } from '@nuxt/test-utils/runtime'
import { enableAutoUnmount } from '@vue/test-utils'
import { computed, defineComponent, h, provide, ref } from 'vue'
import type { Slots } from 'vue'
import { DRUXT_MENU } from '../../packages/menu/src/runtime/composables'
import type { DruxtMenuContext } from '../../packages/menu/src/runtime/composables'
import DruxtMenuItem from '../../packages/menu/src/runtime/components/DruxtMenuItem'
import type { DruxtMenuLink } from '../../packages/menu/src/runtime/types'

enableAutoUnmount(afterEach)

const link = (id: string, title: string, url: string, fields: Partial<DruxtMenuLink> = {}): DruxtMenuLink =>
  ({ id, title, url, external: false, weight: 0, depth: 1, active: false, activeTrail: false, children: [], ...fields })

// A parent with an internal and an external child, as 1.x's test had.
const parent = link('parent', 'Parent', '/parent', {
  activeTrail: true,
  children: [
    link('internal', 'Child - Internal', '/node/1', { depth: 2, active: true, activeTrail: true }),
    link('external', 'Child - External', 'https://druxtjs.org', { depth: 2, external: true }),
  ],
})

/** DruxtMenuItem inside a menu context, as DruxtMenu provides it. */
const inMenu = (item: DruxtMenuLink, options: { collapsible?: boolean, slots?: Slots, parentClass?: string, itemComponent?: string } = {}) => defineComponent({
  setup() {
    const open = ref<string[]>([])
    const context: DruxtMenuContext = {
      props: { name: 'main', collapsible: !!options.collapsible, itemComponent: options.itemComponent || 'li', parentComponent: 'li', parentWrapperComponent: 'ul', parentClass: options.parentClass },
      id: 'druxt-menu-test',
      lang: computed(() => 'en'),
      tree: computed(() => [item]),
      open,
      isOpen: (id) => open.value.includes(id),
      toggle: (id) => { open.value = open.value.includes(id) ? open.value.filter((other) => other !== id) : [...open.value, id] },
      toggleLabel: (title) => `Show ${title} submenu`,
      slots: options.slots || {},
    }
    provide(DRUXT_MENU, context)
    return () => h('ul', [h(DruxtMenuItem, { item })])
  },
})

describe('DruxtMenuItem', () => {
  it('renders a parent with its link and its children, internal through NuxtLink and external as an a', async () => {
    const wrapper = await mountSuspended(inMenu(parent, { parentClass: 'site-parent' }))
    expect(wrapper.html().replace(/>\s+</g, '><')).toBe([
      '<ul>',
      '<li class="druxt-menu__item druxt-menu__item--active-trail druxt-menu__item--expanded site-parent"><a href="/parent" class="druxt-menu__link">Parent</a>',
      '<ul class="druxt-menu__items">',
      '<li class="druxt-menu__item druxt-menu__item--active druxt-menu__item--active-trail"><a href="/node/1" class="druxt-menu__link druxt-menu__link--active" aria-current="page">Child - Internal</a></li>',
      '<li class="druxt-menu__item"><a class="druxt-menu__link" href="https://druxtjs.org">Child - External</a></li>',
      '</ul></li></ul>',
    ].join(''))
  })

  // 0.26.0's menu link rules (#1165).
  it('renders a link to a Drupal file as a plain link to Drupal', async () => {
    const wrapper = await mountSuspended(inMenu(link('guide', 'Guide', '/sites/default/files/guide.pdf')))
    expect(wrapper.find('a').attributes('href')).toBe('https://drupal.test/sites/default/files/guide.pdf')
  })

  it('renders an absolute URL on Drupal\'s host as a page of the site', async () => {
    const wrapper = await mountSuspended(inMenu(link('tutorials', 'Tutorials', 'https://drupal.test/tutorials?page=2', { external: true })))
    expect(wrapper.find('a').attributes('href')).toBe('/tutorials?page=2')
  })

  it('renders nothing outside a DruxtMenu', async () => {
    const wrapper = await mountSuspended(defineComponent({ setup: () => () => h('div', [h(DruxtMenuItem, { item: parent })]) }))
    expect(wrapper.html()).toBe('<div>\n  <!---->\n</div>')
  })

  it('renders an external link as an a with its whole URL, and an item component the menu names', async () => {
    const wrapper = await mountSuspended(inMenu(link('external', 'External', 'https://druxtjs.org', { external: true }), { itemComponent: 'div' }))
    expect(wrapper.find('div.druxt-menu__item > a').attributes('href')).toBe('https://druxtjs.org')
  })

  it.each(['javascript:alert(1)', ' JavaScript:alert(1)', 'java\tscript:alert(1)', 'java\nscript:alert(1)', '\u0001javascript:alert(1)', 'data:text/html,<p>hi</p>', 'blob:https://example.com/0', ''])('renders a link to %j as text, never as an href', async (url) => {
    const wrapper = await mountSuspended(inMenu(link('unsafe', 'Unsafe', url, { external: !!url })))
    expect(wrapper.find('a').exists()).toBe(false)
    expect(wrapper.find('li').text()).toBe('Unsafe')
    expect(wrapper.html()).not.toMatch(/script|blob:|data:/)
  })

  it('renders the menu\'s item and parent slots in place of its own markup', async () => {
    const slots = {
      item: ({ item }: { item: DruxtMenuLink }) => h('li', { class: 'site-item' }, item.title),
      parent: ({ item, open, toggle }: { item: DruxtMenuLink, open: boolean, toggle: () => void }) => h('li', { class: 'site-parent' }, [
        h('button', { onClick: toggle }, `${item.title} ${open ? 'open' : 'closed'}`),
        h('ul', item.children.map((child) => h(DruxtMenuItem, { item: child }))),
      ]),
    } as unknown as Slots
    const wrapper = await mountSuspended(inMenu(parent, { slots }))
    expect(wrapper.find('.site-parent button').text()).toBe('Parent closed')
    expect(wrapper.findAll('.site-item').map((item) => item.text())).toEqual(['Child - Internal', 'Child - External'])
    await wrapper.find('button').trigger('click')
    expect(wrapper.find('.site-parent button').text()).toBe('Parent open')
  })
})
