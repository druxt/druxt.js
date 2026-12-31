import { defineComponent, h } from 'vue'
import type { PropType } from 'vue'
import type { DruxtViewPagerLabels } from '../types'

/**
 * A view's pager: a previous and a next button.
 *
 * DruxtView renders it below the rows of a display that has a pager. The previous button shows after the first page,
 * and the next button while Drupal's results link to a next page.
 *
 * It is the default. A wrapper that wants a numbered pager renders its own from `count` and `pager`, and binds
 * `v-model:page` on DruxtView.
 *
 * @example @lang vue
 * <DruxtViewPager v-model="page" :has-next="!!links?.next" />
 */
export default defineComponent({
  name: 'DruxtViewPager',

  props: {
    /**
     * The zero-based page.
     *
     * @example @lang vue
     * <DruxtViewPager v-model="page" :has-next="!!links?.next" />
     */
    modelValue: { type: Number, default: 0 },
    /** Whether there is a page after this one. */
    hasNext: { type: Boolean, default: false },
    /** The two buttons' text, as the view configures them. */
    labels: { type: Object as PropType<DruxtViewPagerLabels>, default: () => ({ previous: '‹ Previous', next: 'Next ›' }) },
    /** The pager's label, for a reader who cannot see it. */
    label: { type: String, default: 'Pagination' },
    /**
     * Gives a page's URL, by its zero-based number. With it the pager renders links, so a crawler finds each page and a
     * visitor can open one in a new tab. Without it the pager renders buttons, as a view with no URL of its own does.
     */
    pageUrl: { type: Function as PropType<(page: number) => string>, default: undefined },
  },

  emits: ['update:modelValue'],

  setup: (props, { emit }) => () => {
    const page = props.modelValue || 0
    if (page <= 0 && !props.hasNext) return undefined
    const control = (rel: 'prev' | 'next', to: number, label: string | undefined) => {
      if (!props.pageUrl) return h('button', { type: 'button', rel, onClick: () => emit('update:modelValue', to) }, label)
      return h('a', {
        href: props.pageUrl(to),
        rel,
        // The page changes in place. A click meant for the browser, such as one that opens a new tab, is left to it.
        onClick: (event: MouseEvent) => {
          if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          emit('update:modelValue', to)
        },
      }, label)
    }
    return h('nav', { 'class': 'druxt-view-pager', 'aria-label': props.label }, [
      page > 0 ? control('prev', page - 1, props.labels.previous) : undefined,
      props.hasNext ? control('next', page + 1, props.labels.next) : undefined,
    ])
  },
})
