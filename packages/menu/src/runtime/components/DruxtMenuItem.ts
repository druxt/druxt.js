import { defineComponent, getCurrentInstance, h, inject } from 'vue'
import type { Component, PropType, VNode, VNodeChild } from 'vue'
import { druxtLink, useDruxtClasses, useDruxtSiteLink } from '@druxt/core/runtime'
import { DRUXT_MENU } from '../composables'
import { element } from '../utils/element'
import type { DruxtMenuLink } from '../types'

/** The schemes of a URL a link must never carry, because it runs script or holds a document of its own. */
const UNSAFE = /^(?:javascript|data|vbscript|blob):/i

/**
 * The characters a browser ignores in a URL's scheme, such as a tab inside `java\tscript:`.
 *
 * They are taken out before the test.
 */
// eslint-disable-next-line no-control-regex
const IGNORED = /[\u0000-\u001F\s]/g

/** Whether a URL is one a link must never carry, as Nuxt checks it. */
const unsafe = (url: string): boolean => UNSAFE.test(url.replace(IGNORED, ''))

/** Makes an id from a link's id, for an element's `id` attribute. */
const idPart = (id: string): string => id.replace(/[^\w-]+/g, '-')

/**
 * The DruxtMenuItem component renders one menu link, and the links below it, inside a DruxtMenu.
 *
 * It is not a module. It reads the menu it is rendered in, and outside a DruxtMenu it renders nothing.
 *
 * When the site set the slots on DruxtMenu, it renders the menu's `parent` slot for a link with children, and its
 * `item` slot for a link without. Otherwise it renders this markup:
 *
 * - An `li.druxt-menu__item`, with `--active`, `--active-trail` and `--expanded`.
 * - In it, an `a.druxt-menu__link`. An internal link goes through a custom `NuxtLink`.
 * - The links below it, in a `ul.druxt-menu__items`.
 *
 * The active link carries `aria-current="page"`. A link with no URL, or with a `javascript:`, `data:`, `vbscript:`
 * or `blob:` URL, renders as text.
 *
 * In a collapsible menu, a link with children also renders a `button.druxt-menu__toggle` with `aria-expanded`. The
 * button is named by `druxt.menu.toggleLabel`, such as `Show Recipes submenu`. Its list is `hidden` while closed.
 *
 * @slot item { item, open, toggle } - Set on DruxtMenu: a link without children.
 * @slot parent { item, open, toggle } - Set on DruxtMenu: a link with children.
 *
 * @example <caption>Items rendered by the site, through DruxtMenu's slots</caption> @lang vue
 * <DruxtMenu name="main">
 *   <template #item="{ item }">
 *     <li><NuxtLink :to="item.url">{{ item.title }}</NuxtLink></li>
 *   </template>
 * </DruxtMenu>
 */
export default defineComponent({
  name: 'DruxtMenuItem',

  props: {
    /** The menu link, with its children. */
    item: { type: Object as PropType<DruxtMenuLink>, required: true },
  },

  /**
   * Renders the item from the menu it is in.
   *
   * It renders the item's link, and its children in the menu's list element. The menu's `item` or `parent` slot
   * renders in place of that markup. Outside a DruxtMenu it renders nothing.
   *
   * @param props - The item's props: the menu link, with its children.
   */
  setup(props) {
    const menu = inject(DRUXT_MENU, null)
    // This component itself. It renders itself for each of the links below.
    const self = getCurrentInstance()!.type as Component
    const classes = useDruxtClasses()
    // The site's rule for a link's URL: a Drupal file, or a URL on one of the site's own hosts.
    const siteLink = useDruxtSiteLink()

    /**
     * Renders the link itself.
     *
     * It is Druxt's `a`, through a custom NuxtLink when the link is internal. A link to nowhere, or one with an
     * unsafe URL, renders as text.
     *
     * A link to a Drupal file is a plain link to where the site serves Drupal's files. An absolute URL on Drupal's
     * host, or on the site's own, is a page of the site.
     */
    const link = (item: DruxtMenuLink, name: string): VNodeChild => {
      const names = classes({ element: 'link', menu: name, active: item.active })
      // Only the active link is the current page. When the menu's depth cuts the active link off, the deepest link
      // of the trail is.
      const attrs = { ...(names.length ? { class: names } : {}), ...(item.active || item.current ? { 'aria-current': 'page' } : {}) }

      if (!item.url || unsafe(item.url)) return item.title
      const own = siteLink(item.url)
      if (own && 'to' in own) return druxtLink(own.to, attrs, item.title)
      if (own || item.external) return h('a', { ...attrs, href: own ? own.href : item.url }, item.title)
      return druxtLink(item.url, attrs, item.title)
    }

    return (): VNode | VNode[] | null => {
      if (!menu) return null
      const { item } = props
      const options = menu.props
      const parent = item.children.length > 0
      const open = menu.isOpen(item.id)
      const toggle = () => menu.toggle(item.id)

      const slot = menu.slots[parent ? 'parent' : 'item']
      if (slot) return slot({ item, open, toggle })

      const collapsible = options.collapsible && parent
      const expanded = parent && (!options.collapsible || open)
      const listId = `${menu.id}-${idPart(item.id)}`
      const children: VNodeChild[] = [link(item, options.name)]

      if (collapsible) {
        const names = classes({ element: 'link', menu: options.name, part: 'toggle' })
        children.push(h('button', {
          ...(names.length ? { class: names } : {}),
          'type': 'button',
          'aria-expanded': String(open),
          'aria-controls': listId,
          'aria-label': menu.toggleLabel(item.title),
          'onClick': toggle,
        }))
      }

      if (parent) {
        const names = classes({ element: 'items', menu: options.name })
        children.push(element(options.parentWrapperComponent, {
          class: [names, options.parentWrapperClass],
          ...(collapsible ? { id: listId, hidden: !open } : {}),
        }, item.children.map((child) => h(self, { key: child.id, item: child }))))
      }

      const names = classes({ element: 'item', menu: options.name, active: item.active, activeTrail: item.activeTrail, expanded })
      const tag = parent ? options.parentComponent : options.itemComponent
      return element(tag, { class: [names, parent ? options.parentClass : options.itemClass] }, children)
    }
  },
})

