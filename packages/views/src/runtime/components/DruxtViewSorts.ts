import { defineComponent, h } from 'vue'
import type { PropType } from 'vue'
import type { DruxtViewExposedSort } from '../types'

/**
 * The list of a view's exposed sorts.
 *
 * DruxtView renders it above the rows of a display that exposes a sort. Each sort is a button, and the one in use is
 * marked pressed.
 *
 * It is the default. A wrapper that wants other controls renders its own, and binds `v-model:sort` on DruxtView.
 *
 * @example @lang vue
 * <DruxtViewSorts v-model="sort" :sorts="[{ id: 'created', value: 'created', label: 'Newest' }]" />
 */
export default defineComponent({
  name: 'DruxtViewSorts',

  props: {
    /** The exposed sorts, as `exposedSorts()` reads them from the view. */
    sorts: { type: Array as PropType<DruxtViewExposedSort[]>, default: () => [] },
    /**
     * The sort in use: an exposed sort's value.
     *
     * @example @lang vue
     * <DruxtViewSorts v-model="sort" :sorts="exposedSorts(view, 'page_1')" />
     */
    modelValue: { type: String, default: undefined },
    /** The list's label, for a reader who cannot see it. */
    label: { type: String, default: 'Sort by' },
  },

  emits: ['update:modelValue'],

  setup: (props, { emit }) => () => h('ul', { 'class': 'druxt-view-sorts', 'aria-label': props.label }, props.sorts.map(({ value, label }) =>
    h('li', { key: value }, [
      h('button', { 'type': 'button', 'aria-pressed': props.modelValue === value ? 'true' : 'false', 'onClick': () => emit('update:modelValue', value) }, label),
    ]))),
})
