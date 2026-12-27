import type { ComponentOptionsMixin, PropType } from 'vue'

type ModelHost = { value?: unknown, modelValue?: unknown, model: unknown, $emit: (event: string, ...args: unknown[]) => void }

/**
 * Creates the mixin for the 1.x wrapper model.
 *
 * A 1.x wrapper has a `value` prop, a `model` in its data that it binds, and an `input` event on each change.
 *
 * The mixin adds the 2.x pair that the module uses: the `modelValue` prop and the `update:modelValue` event. So the
 * module's model reaches the wrapper, and the wrapper's changes reach the module. The 1.x wrapper needs no change.
 *
 * @param type - The type of the 1.x `value` prop.
 * @param defaultValue - The default of the 1.x `value` prop.
 * @param emits - Whether a change to the model is emitted. 1.x's filters mixin left that to its wrapper.
 * @returns The mixin.
 */
export const legacyModelMixin = (type: PropType<unknown>, defaultValue?: unknown, emits = true): ComponentOptionsMixin => ({
  props: {
    value: { type, default: defaultValue },
    modelValue: { type: null as unknown as PropType<unknown>, default: undefined },
  },
  emits: ['input', 'update:modelValue'],
  data(this: ModelHost) {
    return { model: this.value !== undefined ? this.value : this.modelValue }
  },
  watch: {
    ...(emits
      ? {
          model(this: ModelHost, to: unknown) {
            if (to !== this.value) this.$emit('input', to)
            if (to !== this.modelValue) this.$emit('update:modelValue', to)
          },
        }
      : {}),
    value(this: ModelHost, to: unknown) {
      if (to !== undefined && to !== this.model) this.model = to
    },
    modelValue(this: ModelHost, to: unknown) {
      if (to !== undefined && to !== this.model) this.model = to
    },
  },
})

/** The `langcode` prop that every 1.x wrapper mixin declared. The module passes its language as this prop. */
export const langcode = { type: String, default: undefined }
