import { Fragment, getCurrentInstance, h as createVNode, isVNode, resolveDynamicComponent } from 'vue'
import type { Component, VNode, VNodeChild } from 'vue'
import { isDruxtModuleTag } from './utils/modules'
import type { LegacyCreateElement, LegacyVNodeData } from './types'

/**
 * Tells whether a tag is a Druxt module, given by name or by component.
 *
 * On 2.x a Druxt module's `value` and `input` are `modelValue` and `update:modelValue`.
 */
const isDruxtTag = (tag: unknown): boolean => {
  const name = typeof tag === 'string' ? tag : (tag as { name?: string, __name?: string } | null)?.name || (tag as { __name?: string } | null)?.__name
  return typeof name === 'string' && isDruxtModuleTag(name)
}

/** The listener prop of an event: `click` is `onClick`. */
const onEvent = (event: string): string => `on${event[0]!.toUpperCase()}${event.slice(1)}`

type Handler = (...args: unknown[]) => unknown

/**
 * Gets 1.x children as Vue 3 children.
 *
 * Null, undefined and a boolean are no children. An array is flattened, and its null, undefined and `false` items
 * are removed. An item that is not a vnode or a string becomes a string.
 */
const children = (value: unknown): VNodeChild => {
  if (value === null || value === undefined || typeof value === 'boolean') return null
  if (Array.isArray(value)) return value.flat(Infinity).filter((item) => item !== null && item !== undefined && item !== false).map((item) => (isVNode(item) || typeof item === 'string' ? item : String(item))) as VNodeChild
  return value as VNodeChild
}

/** Gets a slot's output as an array of nodes, which is how Vue reads a slot. */
const slotNodes = (value: unknown): VNodeChild[] => {
  const nodes = children(value)
  if (nodes === null || nodes === undefined) return []
  return Array.isArray(nodes) ? nodes as VNodeChild[] : [nodes]
}

/** Turns a tag name into a component. The default looks the name up in the rendering component's registry. */
export type LegacyResolver = (name: string) => Component | string

/** Resolves a name against the component that is rendering. Outside a render, the name is returned as it is. */
const renderingResolver: LegacyResolver = (name) => (getCurrentInstance() ? (resolveDynamicComponent(name) as Component | string | undefined) ?? name : name)

/**
 * Creates the 1.x `createElement`, on top of Vue 3's `h()`.
 *
 * With it, a 1.x module's `slots(h)` keeps its calls, such as
 * `h('DruxtBlockRegion', { props, attrs, on, key, ref, scopedSlots })`.
 *
 * It translates the 1.x data object:
 *
 * - `attrs`, `props` and `domProps` become one props object.
 * - `on` and `nativeOn` become `onX` listeners. When both name an event, their handlers are merged into one list.
 * - `staticClass` and `staticStyle` join `class` and `style`.
 * - `scopedSlots` become slots.
 * - On a Druxt tag, given by name or by component, `value` and `input` become `modelValue` and `update:modelValue`.
 * - `h('Nuxt')`, which was Nuxt 2's page, renders `NuxtPage`.
 *
 * Two things are not carried:
 *
 * - The `slot` data attribute. It was Vue 2's way of naming a slot from the child, and Vue 3 dropped it.
 * - `refInFor`.
 *
 * A string `ref` belongs to the component that renders the node, as it does on Vue 3.
 *
 * @param resolve - Turns a tag name into a component. The default resolves against the rendering component.
 * @returns The 1.x `h`.
 *
 * @example @lang js
 * h('DruxtBlockRegion', { props: { name: 'header', theme: 'umami' }, key: 'header' })
 * h('div', { class: 'wrapper' }, [h('p', 'Text')])
 */
export const createLegacyH = (resolve: LegacyResolver = renderingResolver): LegacyCreateElement => (tag, data, kids) => {
  // In `h(tag, children)` the second argument is the children. It is the children when it is not a data object.
  if (kids === undefined && (Array.isArray(data) || typeof data === 'string' || typeof data === 'number' || isVNode(data))) {
    kids = data
    data = undefined
  }

  const legacy = (data || {}) as LegacyVNodeData & { staticClass?: string, staticStyle?: Record<string, unknown> }
  const props: Record<string, unknown> = { ...(legacy.attrs || {}), ...(legacy.domProps || {}), ...(legacy.props || {}) }
  const classes = [legacy.staticClass, legacy.class].filter((value) => value !== undefined && value !== null && value !== '')
  if (classes.length) props.class = classes.length === 1 ? classes[0] : classes
  const styles = [legacy.staticStyle, legacy.style].filter((value) => value !== undefined && value !== null)
  if (styles.length) props.style = styles.length === 1 ? styles[0] : styles
  if (legacy.key !== undefined) props.key = legacy.key
  if (legacy.ref !== undefined) props.ref = legacy.ref

  const druxt = isDruxtTag(tag)
  if (druxt && 'value' in props) {
    props.modelValue = props.value
    delete props.value
  }

  const listeners: Record<string, Handler[]> = {}
  const listen = (name: string, handler: Handler | Handler[]) => {
    listeners[name] = [...(listeners[name] || []), ...(Array.isArray(handler) ? handler : [handler])]
  }
  for (const [event, handler] of Object.entries(legacy.nativeOn || {})) listen(onEvent(event), handler as Handler)
  for (const [event, handler] of Object.entries(legacy.on || {})) listen(druxt && event === 'input' ? 'onUpdate:modelValue' : onEvent(event), handler as Handler | Handler[])
  for (const [name, handlers] of Object.entries(listeners)) props[name] = handlers.length === 1 ? handlers[0] : handlers

  const name = tag === 'Nuxt' || tag === 'nuxt' ? 'NuxtPage' : tag
  const component = typeof name === 'string' ? resolve(name) : name
  const slots = legacy.scopedSlots
    ? Object.fromEntries(Object.entries(legacy.scopedSlots).map(([slot, render]) => [slot, (slotProps?: Record<string, unknown>) => slotNodes(render(slotProps))]))
    : undefined
  const content = children(kids)
  if (typeof component === 'string') {
    // An element takes no slots object. It takes its children as they are.
    return createVNode(component, props, content as never)
  }
  if (slots) return createVNode(component as never, props, { ...(content !== null && content !== undefined ? { default: () => content } : {}), ...slots })
  return createVNode(component as never, props, content !== null && content !== undefined ? { default: () => content } : undefined)
}

/** The 1.x `createElement`. It resolves names against the component that renders the node. */
export const legacyCreateElement: LegacyCreateElement = createLegacyH()

/**
 * Wraps 1.x children in a fragment, for a slot that returns an array.
 *
 * @param nodes - The children.
 * @returns The fragment.
 */
export const fragment = (nodes: unknown): VNode => createVNode(Fragment, null, children(nodes) as never)
