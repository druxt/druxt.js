import type { ComponentOptionsMixin } from 'vue'
import { druxtBreadcrumbProps } from '@druxt/breadcrumb/runtime'
import { langcode } from './model'

/**
 * The 1.x `DruxtBreadcrumbMixin`, on top of `druxtBreadcrumbProps`.
 *
 * It gives a breadcrumb wrapper its `crumbs` and `langcode` props.
 */
export const DruxtBreadcrumbMixin: ComponentOptionsMixin = {
  props: { ...druxtBreadcrumbProps, langcode },
}
