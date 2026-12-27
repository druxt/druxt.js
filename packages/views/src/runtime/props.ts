import type { PropType } from 'vue'
import type { DruxtViewConfig, DruxtViewPager, DruxtViewResults } from './types'

/**
 * The props a DruxtView **wrapper** declares. They are what `propsData` delivers.
 *
 * They replace 1.x's `DruxtViewsViewMixin`. A wrapper declares these props where a 1.x wrapper extended the mixin.
 * The module's own inputs are not here, because a wrapper does not set them.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtViewProps)
 * </script>
 */
export const druxtViewProps = {
  /** The view's configuration entity. */
  view: { type: Object as PropType<DruxtViewConfig | undefined>, default: undefined },
  /** The rows, as JSON:API resources. */
  resources: { type: Array as PropType<DruxtViewResults['resources']>, default: () => [] },
  /** Everything the rows reference, when the request included any. */
  included: { type: Array as PropType<DruxtViewResults['included']>, default: () => [] },
  /** The total `jsonapi_views` reported, when the display has a pager. */
  count: { type: Number, default: undefined },
  /** The result document's links. The pager reads them. */
  links: { type: Object as PropType<DruxtViewResults['links']>, default: undefined },
  /** The exposed filter values. */
  model: { type: Object as PropType<Record<string, unknown> | undefined>, default: undefined },
  /**
   * The display's pager: its type, its page size, and whether a request may set that size.
   *
   * `count` cannot be read without it. See DruxtViewResults.
   */
  pager: { type: Object as PropType<DruxtViewPager | undefined>, default: undefined },
  /** The language the view was read under. */
  langcode: { type: String, default: undefined },
}
