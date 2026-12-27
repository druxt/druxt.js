import type { ComponentOptionsMixin, PropType } from 'vue'
import { druxtSiteProps } from '@druxt/site/runtime'
import { langcode } from './model'

/**
 * The 1.x `DruxtSiteMixin`, on top of `druxtSiteProps`.
 *
 * It gives a site wrapper its `regions`, `theme`, `props` and `langcode` props.
 */
export const DruxtSiteMixin: ComponentOptionsMixin = {
  props: {
    ...druxtSiteProps,
    regions: { type: Array as PropType<string[]>, default: () => [] },
    props: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) },
    langcode,
  },
}
