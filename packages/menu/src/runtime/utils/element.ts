import { h, normalizeClass, resolveDynamicComponent } from 'vue'
import type { Component, VNode, VNodeChild } from 'vue'

/**
 * Renders an element or a component by name, with its children.
 *
 * The name is an element's, such as `li`, or the name of a site's own component.
 *
 * @param name - The element or component's name.
 * @param attrs - Its attributes. An empty class is left off.
 * @param children - Its children. A component gets them as its default slot.
 * @returns The vnode.
 */
export const element = (name: string, attrs: Record<string, unknown>, children: VNodeChild[]): VNode => {
  const { class: classes, ...rest } = attrs
  const names = normalizeClass(classes)
  const props = names ? { ...rest, class: names } : rest
  const resolved = resolveDynamicComponent(name)
  return typeof resolved === 'string' ? h(resolved, props, children as VNode[]) : h(resolved as Component, props, () => children)
}
