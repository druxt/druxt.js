import { computed, defineComponent, h, ref, watch } from 'vue'
import type { PropType } from 'vue'
import { isMapKey, ownValue } from '@druxt/core/routes'
import type { DruxtViewExposedFilter, DruxtViewFilterValue } from '../types'

/**
 * The form of a view's exposed filters.
 *
 * DruxtView renders it above the rows of a display that exposes a filter. It has one text input for each filter, named
 * by the filter's identifier, and sends the values when the form is submitted, not as they are typed.
 *
 * A filter with `__proto__`, `hasOwnProperty` or a key Vue keeps for itself, such as `__v_raw`, as its identifier
 * has no input, because the form can hold no text under such a key.
 *
 * It is the default. A wrapper that wants other controls renders its own, and binds `v-model:filters` on DruxtView.
 *
 * @example @lang vue
 * <DruxtViewFilters v-model="filters" :filters="[{ id: 'title', identifier: 'title', label: 'Title' }]" />
 */
export default defineComponent({
  name: 'DruxtViewFilters',

  props: {
    /** The exposed filters, as `exposedFilters()` reads them from the view. */
    filters: { type: Array as PropType<DruxtViewExposedFilter[]>, default: () => [] },
    /**
     * The filter values, keyed by identifier.
     *
     * @example @lang vue
     * <DruxtViewFilters v-model="filters" :filters="exposedFilters(view, 'page_1')" />
     */
    modelValue: { type: Object as PropType<Record<string, DruxtViewFilterValue>>, default: undefined },
    /** The submit button's text. */
    submitLabel: { type: String, default: 'Apply' },
  },

  emits: ['update:modelValue'],

  setup(props, { emit }) {
    // A value with named parts or several values is not text, and its input stays empty.
    const text = (value: unknown): string => (value === undefined || value === null || typeof value === 'object' ? '' : String(value))

    // The filters the form shows. An identifier is the view's own name in Drupal, and the form can hold no text under
    // one such as `__proto__`, so such a filter has no input.
    const shown = computed(() => props.filters.filter(({ identifier }) => isMapKey(identifier)))

    // What is typed, until the form is submitted. A value set from outside, such as from the URL, replaces it.
    //
    // A filter has the value the model has for it as its own. Every object inherits a member for an identifier such
    // as `constructor`.
    const draft = ref<Record<string, string>>({})
    const drafts = (value: typeof props.modelValue): Record<string, string> =>
      Object.fromEntries(shown.value.map(({ identifier }) => [identifier, text(ownValue(value, identifier))]))
    watch(() => props.modelValue, (value) => { draft.value = drafts(value) }, { immediate: true, deep: true })
    // Another display can show another filter with the same values. It starts from the value the model has for it, and
    // what is typed in the others stays. A view hands over a new list at each render, so the names are compared.
    watch(() => JSON.stringify(shown.value.map(({ identifier }) => identifier)), () => { draft.value = { ...drafts(props.modelValue), ...draft.value } })

    const submit = (event: Event) => {
      event.preventDefault()
      // A value the form does not hold, such as one a wrapper set, is kept. An emptied input clears its filter. A
      // value the input cannot show, such as a range's parts, is kept until text is typed over it.
      const next: Record<string, DruxtViewFilterValue> = { ...props.modelValue }
      for (const { identifier } of shown.value) {
        const value = (draft.value[identifier] || '').trim()
        if (value) next[identifier] = value
        else if (typeof ownValue(props.modelValue, identifier) !== 'object') delete next[identifier]
      }
      emit('update:modelValue', next)
    }

    return () => h('form', { class: 'druxt-view-filters', role: 'search', onSubmit: submit }, [
      ...shown.value.map(({ identifier, label }) => h('label', { key: identifier }, [
        h('span', label || identifier),
        h('input', {
          type: 'text',
          name: identifier,
          value: draft.value[identifier] || '',
          onInput: (event: Event) => { draft.value = { ...draft.value, [identifier]: (event.target as HTMLInputElement).value } },
        }),
      ])),
      h('button', { type: 'submit' }, props.submitLabel),
    ])
  },
})
