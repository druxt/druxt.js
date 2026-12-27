import { defineComponent } from 'vue'
import type { PropType } from 'vue'
import { druxtModuleEmits, druxtModuleProps, useDruxtModule } from '@druxt/core/runtime'
import { viewsContract } from '../contract'
import type { DruxtViewFilterValue } from '../types'

/**
 * The DruxtView component renders a Drupal View.
 *
 * It reads the view's configuration entity, and its results from `jsonapi_views`, under the URL's language. It then
 * renders the most specific wrapper component for the view and display.
 *
 * The rows are seeded into the Druxt store. A fields row rendered with DruxtField then makes no further request for
 * each field.
 *
 * The main `v-model` carries the results. Three named models carry the exposed state: `v-model:filters`,
 * `v-model:sort` and `v-model:page`. Each works unbound, so a view with no parent state keeps its own. A page that
 * owns them can sync them to the URL.
 *
 * @slot default { resources } - The rows, for a wrapper that renders them itself.
 *
 * @example @lang vue
 * <DruxtView view-id="frontpage" display-id="page_1" />
 *
 * @example <caption>A page owning the exposed state</caption> @lang vue
 * <DruxtView
 *   view-id="frontpage"
 *   display-id="page_1"
 *   v-model:filters="filters"
 *   v-model:page="page"
 * />
 *
 * @example <caption>A wrapper component, DruxtViewFrontpage.vue</caption> @lang vue
 * <script setup lang="ts">
 * defineProps(druxtViewProps)
 * </script>
 *
 * <template>
 *   <DruxtDebug :json="resources" />
 * </template>
 *
 * @example <caption>Template in the default slot</caption> @lang vue
 * <DruxtView view-id="frontpage" display-id="page_1">
 *   <template #default="{ resources }">
 *     <DruxtDebug :json="resources" />
 *   </template>
 * </DruxtView>
 */
export default defineComponent({
  name: 'DruxtView',

  /** The view and display to render, and the exposed state a parent can own. Core's module props are here too. */
  props: {
    ...druxtModuleProps,
    /**
     * The view's machine name.
     *
     * @example @lang vue
     * <DruxtView view-id="frontpage" />
     */
    viewId: { type: String, required: true },
    /**
     * The display's machine name. `default` when not set.
     *
     * @example @lang vue
     * <DruxtView view-id="frontpage" display-id="page_1" />
     */
    displayId: { type: String, default: 'default' },
    /**
     * The view config entity's uuid, when the caller knows it. The view is then read by uuid, not by machine name.
     *
     * @example @lang vue
     * <DruxtView view-id="frontpage" uuid="f6c38097-d534-4bfb-87d9-09526fe44e9c" />
     */
    uuid: { type: String, default: undefined },
    /**
     * Contextual filter values, in the order the display declares its arguments.
     *
     * @example @lang vue
     * <DruxtView view-id="articles_aside" display-id="block_1" :arguments="[entity.attributes.drupal_internal__nid]" />
     */
    arguments: { type: Array as PropType<Array<string | number>>, default: undefined },
    /**
     * The exposed filter values, keyed by identifier. Bind it with `v-model:filters`.
     *
     * A value is text, an object of named parts such as a range's `min` and `max`, or a list of several values.
     */
    filters: { type: Object as PropType<Record<string, DruxtViewFilterValue>>, default: undefined },
    /** The pager's zero-based page. Bind it with `v-model:page`. */
    page: { type: Number, default: undefined },
    /** The pager's page size, where the display lets a request set it. */
    itemsPerPage: { type: Number, default: undefined },
    /**
     * Gives a page's URL, by its zero-based number, for a view whose page is kept in the URL. The default pager then
     * renders links. A view's route sets it. Without it the pager renders buttons.
     */
    pageUrl: { type: Function as PropType<(page: number) => string>, default: undefined },
    /** The exposed sort's `sort_by` value. Bind it with `v-model:sort`. */
    sort: { type: String, default: undefined },
    /**
     * Settings merged over `druxt.views` and the wrapper's own `druxt` settings.
     *
     * - `query.include`: the relationships to include with the rows.
     * - `query.resourceTypes`: the rows' resource types to limit the fields of.
     * - `query.bundleFilter`: whether to add the resource types of the display's bundle filter to that list.
     * - `query.fields`: the fields Drupal sends of each of those types.
     * - `query.bypassCache`: whether to read past the store and the caches, or a function that answers it.
     * - `route`: whether the view keeps its filters, sort and page in the URL.
     *
     * @example @lang vue
     * <DruxtView
     *   view-id="promoted_items"
     *   display-id="block_1"
     *   :settings="{ query: { resourceTypes: ['node--article'], fields: ['title'] } }"
     * />
     *
     * @example <caption>A wrapper component's settings</caption> @lang vue
     * <script setup lang="ts">
     * defineOptions({ druxt: { query: { include: ['field_tags'] } } })
     * defineProps(druxtViewProps)
     * </script>
     */
    settings: { type: Object as PropType<Record<string, unknown>>, default: undefined },
  },

  // The module's events are spread, because Vue types `emits` as a mutable array. The three named models need their
  // own events.
  emits: [...druxtModuleEmits, 'update:filters', 'update:sort', 'update:page'],

  setup: (props) => useDruxtModule(props, viewsContract({ props })),
})
