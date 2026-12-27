import type { ComponentOptionsMixin } from 'vue'
import { druxtBlockProps, druxtBlockRegionProps } from '@druxt/blocks/runtime'
import { langcode } from './model'

/**
 * The 1.x `DruxtBlocksBlockMixin`, on top of `druxtBlockProps`.
 *
 * It gives a block wrapper its `block` and `langcode` props, and a `settings` computed with the block's settings.
 */
export const DruxtBlocksBlockMixin: ComponentOptionsMixin = {
  props: { ...druxtBlockProps, langcode },
  computed: {
    settings(this: { block?: { attributes?: { settings?: Record<string, unknown> } } }): Record<string, unknown> | undefined {
      return this.block?.attributes?.settings
    },
  },
}

/**
 * The 1.x `DruxtBlocksRegionMixin`, on top of `druxtBlockRegionProps`.
 *
 * It gives a region wrapper its `blocks`, `name`, `theme` and `langcode` props.
 */
export const DruxtBlocksRegionMixin: ComponentOptionsMixin = {
  props: { ...druxtBlockRegionProps, name: { type: String, default: 'content' }, langcode },
}
