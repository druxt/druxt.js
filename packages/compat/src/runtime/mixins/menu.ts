import type { ComponentOptionsMixin, PropType } from 'vue'
import { druxtMenuProps } from '@druxt/menu/runtime'
import { langcode } from './model'

/**
 * The 1.x `DruxtMenuMixin`, on top of `druxtMenuProps`.
 *
 * It gives a menu wrapper its `items`, `parentId` and `langcode` props, and `value`: the menu's items, as the
 * module's model has them.
 */
export const DruxtMenuMixin: ComponentOptionsMixin = {
  props: { ...druxtMenuProps, parentId: { type: String, default: null }, langcode, modelValue: { type: Array as PropType<unknown[]>, default: undefined } },
  computed: {
    value(this: { modelValue?: unknown[] }): unknown[] | undefined {
      return this.modelValue
    },
  },
}
