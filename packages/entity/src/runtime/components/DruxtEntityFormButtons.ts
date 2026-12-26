import { defineComponent, h } from 'vue'
import type { PropType, VNode } from 'vue'
import { druxtModuleEmits, druxtModuleProps, useDruxtModule } from '@druxt/core/runtime'
import type { DruxtSlots } from '@druxt/core/types'
import type { Schema } from '@druxt/schema/types'
import { useDruxtEntityForm } from '../form'

/**
 * The DruxtEntityFormButtons component renders a DruxtEntityForm's Submit and Reset buttons.
 *
 * DruxtEntityForm renders it with the form display's schema, and whether the form is saving.
 *
 * Without a wrapper, it renders two buttons: Submit, `type="submit"`, and Reset, `type="reset"`. The form holds them
 * as direct children. Both are disabled while the form saves.
 *
 * - Inside a `<form>`, they submit and reset it as any button does, so the browser checks the required fields first.
 * - Outside one, as in a wrapper's own layout, they call `submit()` and `reset()` from `useDruxtEntityForm()`.
 *
 * Each button has its action as its `id`: `submit` or `reset`. A press emits `submit` or `reset` with the
 * component's own v-model value, which a site's own form layout listens for.
 *
 * @slot default { schema, submitting, langcode, modelValue } - Both buttons, Submit then Reset.
 * @slot submit - The Submit button.
 * @slot reset - The Reset button.
 *
 * @see https://druxtjs.org/modules/entity
 *
 * @example <caption>DruxtEntityFormButtons wrapper component boilerplate</caption> @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtEntityFormButtonsProps)
 * const { submit } = useDruxtEntityForm()
 * </script>
 *
 * <template>
 *   <button type="button" :disabled="props.submitting" @click="submit()">Save</button>
 * </template>
 */
export default defineComponent({
  name: 'DruxtEntityFormButtons',

  props: {
    ...druxtModuleProps,
    /** The form display's schema. Its entity type, bundle and mode name the wrappers. */
    schema: { type: Object as PropType<Schema>, required: true },
    /** Whether the form is saving. Both buttons are then disabled. */
    submitting: { type: Boolean, default: false },
  },

  // Spread into a new array, because Vue types `emits` as a mutable array.
  emits: [...druxtModuleEmits, 'submit', 'reset'],

  setup(props, { emit }) {
    const form = useDruxtEntityForm()

    /**
     * Makes a button that submits or resets its form. Outside a `<form>`, it acts through the form's context.
     *
     * Its id is its action, and a press emits the action with the buttons' own model, as 1.x's buttons did.
     */
    const button = (action: 'submit' | 'reset', text: string) => (attrs?: Record<string, unknown>): VNode => h('button', {
      ...attrs,
      id: action,
      type: action,
      disabled: props.submitting || form.submitting.value || undefined,
      onClick: (event: Event) => {
        emit(action, props.modelValue)
        if ((event.currentTarget as HTMLButtonElement | null)?.form) return
        event.preventDefault()
        form[action]()
      },
    }, text)

    return useDruxtModule(props, {
      /**
       * The wrapper component naming options.
       *
       * They come from the schema's entity type, bundle, mode and schema type. `default` comes last.
       *
       * @example <caption>A page's default form</caption> @lang js
       * [
       *   'DruxtEntityFormButtonsNodePageDefaultForm',
       *   'DruxtEntityFormButtonsNodePageDefault',
       *   'DruxtEntityFormButtonsNodePageForm',
       *   'DruxtEntityFormButtonsNodePage',
       *   'DruxtEntityFormButtonsNode',
       *   'DruxtEntityFormButtonsDefault',
       * ]
       */
      componentOptions: () => {
        const config = props.schema?.config
        return [
          ...(config
            ? [
                [config.entityType, config.bundle, config.mode, config.schemaType],
                [props.schema.resourceType, config.mode, config.schemaType],
                [config.entityType, config.bundle, config.schemaType],
                [props.schema.resourceType, config.schemaType],
              ]
            : []),
          ['default'],
        ]
      },

      /** The wrapper component's props: the schema, and whether the form is saving. */
      propsData: () => ({ schema: props.schema, submitting: props.submitting }),

      /** The wrapper component's scoped slots: `submit`, `reset`, and `default`, which renders both. */
      slots: () => {
        const slots: DruxtSlots = { submit: button('submit', 'Submit'), reset: button('reset', 'Reset') }
        slots.default = (attrs) => [slots.submit!(attrs), slots.reset!(attrs)]
        return slots
      },

      /** What a wrapper created by the development template tool starts with. */
      template: {
        debug: '{ schema, submitting }',
        from: '@druxt/entity/runtime',
        props: 'druxtEntityFormButtonsProps',
      },

      /** Runs the pipeline again when the schema changes, to resolve its wrapper. */
      watch: () => [props.schema?.id],
    })
  },
})
