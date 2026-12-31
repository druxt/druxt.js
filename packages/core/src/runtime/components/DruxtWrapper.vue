<script lang="ts">
import { Comment, defineComponent, Fragment, h, mergeProps, normalizeClass, normalizeStyle, renderSlot } from 'vue'
import type { ClassValue, PropType, SlotsType, StyleValue, VNode, VNodeArrayChildren } from 'vue'
import { DRUXT_MODULE } from '../context'
import type { DruxtModuleContext } from '../context'

/** Whether an attribute sets nothing. That is a missing or blank value, or an empty object or array. */
const isEmptyAttr = (value: unknown): boolean => value === undefined || value === null || value === false
  || (typeof value === 'string' && !value.trim())
  || (Array.isArray(value) && value.every(isEmptyAttr))
  || (typeof value === 'object' && !Array.isArray(value) && !Object.keys(value as object).length)

/** Whether rendered children hold anything other than comments and empty fragments. */
const hasContent = (children: VNodeArrayChildren | undefined): boolean => (children || []).some((child) => {
  if (Array.isArray(child)) return hasContent(child)
  if (!child || typeof child !== 'object') return child !== null && child !== undefined && child !== false && child !== true && child !== ''
  const node = child as VNode
  if (node.type === Comment) return false
  if (node.type === Fragment) return hasContent(node.children as VNodeArrayChildren)
  return true
})

/** The id, class and style from a set of attributes. Each is left out when empty. */
const bindings = (attrs: { id?: unknown, class?: unknown, style?: unknown }): Record<string, unknown> =>
  Object.fromEntries(Object.entries({ id: attrs.id === undefined || attrs.id === null ? undefined : String(attrs.id), class: attrs.class, style: attrs.style })
    .filter(([, value]) => !isEmptyAttr(value)))

/** Whether an attribute is a listener, such as `onClick`. */
const isListener = (name: string): boolean => /^on[A-Z]/.test(name)

/** The listeners from a set of attributes, but `v-model`'s, which is the module's to answer. */
const listeners = (attrs: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(attrs)
  .filter(([name, value]) => isListener(name) && name !== 'onUpdate:modelValue' && !!value))

/** The attributes other than id, class, style and listeners, such as `aria-*` and `data-*`. Each is left out when unset. */
const others = (attrs: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(attrs)
  .filter(([name, value]) => !['id', 'class', 'style'].includes(name) && !isListener(name) && value !== undefined && value !== null))

/** Whether a style holds every property of another, with the same values. */
const holdsStyle = (style: unknown, part: unknown): boolean => {
  const all = normalizeStyle([style]) as Record<string, unknown>
  return Object.entries(normalizeStyle([part]) as Record<string, unknown>).every(([name, value]) => all[name] === value)
}

/**
 * The default wrapper of the Druxt Wrapper theming system.
 *
 * A module renders it when no wrapper component of the site's or a module's matches. It renders its default slot,
 * inside an element only when there is something to put on one.
 */
export default defineComponent({
  name: 'DruxtWrapper',

  // The module's context is injected. Nuxt registers global components async, so `$parent` is the async wrapper, not
  // the module.
  inject: { druxtModule: { from: DRUXT_MODULE, default: null } },

  inheritAttrs: false,

  props: {
    /**
     * The module's own attributes for the element, from its contract's `wrapperAttrs()`. DruxtEntity's classes and
     * anchors are one example.
     *
     * - Unlike the site's attributes, they add an element only around content.
     * - When given, even empty, they add one. The module has a root of its own, whatever its attributes.
     * - Their classes join the site's.
     * - An `id` or a `style` set on this wrapper replaces theirs whole. One set on the module replaces both. An
     *   empty `style` sets nothing.
     */
    moduleAttrs: { type: Object as PropType<Record<string, unknown>>, default: undefined },
    /** The element of the module's root, from its contract's `wrapperTag`, such as DruxtEntityForm's `form`. */
    moduleTag: { type: String, default: 'div' },
  },

  // The slots are declared for the render function, as there is no template to show them. The default slot gets the
  // module's attributes, without its id, class and style.
  slots: Object as SlotsType<{ default: Record<string, unknown> }>,

  computed: {
    // The style the site set on the module, when this wrapper is the module's root.
    //
    // Vue passes the module's attributes to its root, so there they are among this wrapper's own. A wrapper further in,
    // as in a site's `<section><DruxtWrapper>`, is not passed them, and the section alone has them. Only the style needs
    // a look at the module: Vue joins it to this wrapper's, and the module's replaces it whole. An empty one sets nothing.
    //
    // With an element of the module's own, from the `wrapper` prop, that element is the root, and this wrapper never is.
    moduleSiteStyle(): StyleValue | undefined {
      const module = this.druxtModule as DruxtModuleContext | null
      const style = module?.attrs.style as StyleValue | undefined
      return !module?.ownElement?.value && !isEmptyAttr(style) && holdsStyle(this.$attrs.style, style) ? style : undefined
    },

    // The class, style and id set on the module or on this wrapper. Only an element can carry them.
    elementAttrs(): { id?: string, class?: ClassValue, style?: StyleValue } {
      const { id, style }: Record<string, unknown> = { ...this.moduleAttrs, ...this.$attrs, ...(this.moduleSiteStyle ? { style: this.moduleSiteStyle } : {}) }
      // The module's own classes, such as DruxtEntity's, joined with the site's. Each class appears once. As the
      // module's root, this wrapper's attributes already hold the site's classes.
      const classes = [...new Set(normalizeClass([this.moduleAttrs?.class, this.$attrs.class]).split(/\s+/).filter(Boolean))]
      return { id: id === undefined || id === null ? undefined : String(id), class: classes.join(' '), style: style as StyleValue }
    },

    // The element's attributes, without any left empty. A server render would write an empty style as `style=""`.
    // The module's other attributes, such as DruxtEntity's `data-druxt-*` anchors, go on the element too, and so do
    // the site's, such as an `aria-label` or a `data-*` attribute.
    //
    // The site's listeners go on it too, each beside the module's own for that event.
    //
    // An attribute the site set is kept as the site wrote it. `false` and an empty string are values there, as in
    // `aria-expanded="false"` and a bare `data-nosnippet`. Only a missing one is left out.
    elementBindings(): Record<string, unknown> {
      const { id, class: _class, style, ...own } = this.moduleAttrs || {}
      void id
      void _class
      void style
      const siteOthers = others(this.$attrs)
      const ownListeners = listeners(own)
      const attributes = Object.fromEntries(Object.entries({ ...this.elementAttrs, ...own, ...siteOthers }).filter(([name, value]) => (
        (name in own && name in this.$attrs) || name in siteOthers ? value !== undefined && value !== null : !isEmptyAttr(value)
      )))
      return { ...attributes, ...mergeProps(ownListeners, listeners(this.$attrs)) }
    },

    // What the site set, on the module or on this wrapper, but its listeners. It keeps the element even with nothing
    // in it.
    siteBindings(): Record<string, unknown> {
      return { ...bindings(this.$attrs), ...others(this.$attrs) }
    },

    // The module's attributes, for the default slot. The `id` is left out, as only one element can have it. So are the
    // listeners, as they were in 1.x: an element around the slot hears its events.
    slotAttrs(): Record<string, unknown> {
      const module = this.druxtModule as DruxtModuleContext | null
      const attrs = Object.fromEntries(Object.entries(module?.attrs || {}).filter(([name]) => !isListener(name)))
      delete attrs.id
      // Vue 2's `$attrs` had neither class nor style. The module's root already carries them.
      delete attrs.class
      delete attrs.style
      return attrs
    },
  },

  // An element is rendered only when there is something to put on one, or when a module has a root. 1.x always
  // rendered a div.
  //
  // A module's root, such as DruxtEntity's, needs content too: a module that renders nothing renders no element.
  // Around content, the root stays even with no attributes at all, so the class policy never changes the structure.
  render() {
    const slot = renderSlot(this.$slots, 'default', this.slotAttrs)
    const element = Object.keys(this.siteBindings).length > 0
      || ((this.moduleAttrs !== undefined || Object.keys(this.elementBindings).length > 0) && hasContent(slot.children as VNodeArrayChildren))
    return element ? h(this.moduleTag, this.elementBindings, [slot]) : slot
  },
})
</script>
