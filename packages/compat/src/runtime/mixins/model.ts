import type { ComponentInternalInstance, ComponentOptionsMixin, PropType } from 'vue'

type ModelHost = { $: ComponentInternalInstance, value?: unknown, modelValue?: unknown, model: unknown, $emit: (event: string, ...args: unknown[]) => void }

/**
 * Gets the `value` the parent gives a wrapper.
 *
 * The `value` prop itself is no answer, because Vue fills in its default for a wrapper that is given none.
 *
 * @param vm - The wrapper.
 * @returns The value, or undefined when the parent gives none.
 */
export const givenValue = (vm: { $: ComponentInternalInstance }): unknown => vm.$.vnode.props?.value

/** What the parent gives as the model: its `value`, else its `modelValue`, else the default of `value`. */
const given = (vm: ModelHost): unknown => {
  const value = givenValue(vm)
  if (value !== undefined) return value
  return vm.modelValue !== undefined ? vm.modelValue : vm.value
}

/** The model each wrapper last took from its parent, until the wrapper's own watcher has seen it. */
const taken = new WeakMap<ComponentInternalInstance, unknown>()

/** Sets the model to what the parent gives. The parent is told nothing of it. */
const take = (vm: ModelHost, to: unknown): void => {
  if (to === vm.model) return
  taken.set(vm.$, to)
  vm.model = to
}

/**
 * Creates the mixin for the 1.x wrapper model.
 *
 * A 1.x wrapper has a `value` prop, a `model` in its data that it binds, and an `input` event on each change.
 *
 * The mixin adds the 2.x pair that the module uses: the `modelValue` prop and the `update:modelValue` event. So the
 * module's model reaches the wrapper, and the wrapper's changes reach the module. The 1.x wrapper needs no change.
 *
 * The model starts as the `value` or the `modelValue` the parent gives. The default of `value` is for a wrapper given
 * neither. A parent that sets its value to undefined clears the model.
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
    return { model: given(this) }
  },
  watch: {
    ...(emits
      ? {
          model(this: ModelHost, to: unknown) {
            const fromParent = taken.has(this.$) && taken.get(this.$) === to
            taken.delete(this.$)
            if (fromParent) return
            if (to !== givenValue(this)) this.$emit('input', to)
            if (to !== this.modelValue) this.$emit('update:modelValue', to)
          },
        }
      : {}),
    value(this: ModelHost) {
      take(this, given(this))
    },
    modelValue(this: ModelHost, to: unknown) {
      take(this, to !== undefined ? to : given(this))
    },
  },
})

/** The `langcode` prop that every 1.x wrapper mixin declared. The module passes its language as this prop. */
export const langcode = { type: String, default: undefined }
