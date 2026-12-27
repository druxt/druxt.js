import { defineComponent, h, resolveComponent } from 'vue'
import type { Component } from 'vue'

/**
 * Creates the component that answers a 1.x deep component import, such as
 * `druxt-entity/dist/components/DruxtEntity.vue`.
 *
 * It renders the 2.x module's registered component of that name. The modules register their components globally, so
 * the name resolves at render.
 *
 * @param name - The component's name.
 * @returns The component.
 */
export const registeredAlias = (name: string): Component => defineComponent({
  name: `${name}Alias`,
  inheritAttrs: false,
  setup: (_props, { attrs, slots }) => () => h(resolveComponent(name) as Component, attrs, slots),
})
