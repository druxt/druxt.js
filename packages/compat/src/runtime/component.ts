import { defineComponent, h } from 'vue'
import type { Component } from 'vue'
import { isDruxtModuleTag } from './utils/modules'

/**
 * Creates the component that answers a 1.x component import, such as `druxt-entity/dist/components/DruxtEntity.vue`.
 *
 * It renders the 2.x module's component. A site's own component of the same name can render or extend it, as it could
 * the 1.x file.
 *
 * It has a `render()`, because a component that extends it does not inherit a `setup()`. The props that such a
 * component declares are passed on, beside its attributes.
 *
 * On a Druxt module, the 1.x `value` and `input` become the 2.x model. The template rewrite goes by a tag's name, and
 * a site can import the component under another one.
 *
 * @param name - The component's name.
 * @param original - The module's component.
 * @returns The component.
 */
export const registeredAlias = (name: string, original: Component): Component => defineComponent({
  name,
  inheritAttrs: false,
  render() {
    const given = Object.entries(this.$props).filter(([, value]) => value !== undefined)
    const props: Record<string, unknown> = { ...this.$attrs, ...Object.fromEntries(given) }
    if (isDruxtModuleTag(name)) {
      for (const [legacy, key] of [['value', 'modelValue'], ['onInput', 'onUpdate:modelValue']] as const) {
        if (!(legacy in props)) continue
        if (!(key in props)) props[key] = props[legacy]
        delete props[legacy]
      }
    }
    return h(original, props, this.$slots)
  },
})
