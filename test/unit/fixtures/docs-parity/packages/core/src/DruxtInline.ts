// A module whose contract is an inline object literal in an arrow `setup`.
import { defineComponent } from 'vue'
import { druxtModuleProps, useDruxtModule } from '@druxt/core/runtime'
import { withSlots } from './contract'

/** A module with an inline contract. */
export default defineComponent({
  name: 'DruxtInline',
  props: { ...druxtModuleProps, modelValue: { type: Array, default: undefined } },
  setup: (props) => useDruxtModule(props, {
    ...withSlots({}),
    slots: () => ({ default: () => [] }),
    /** The wrapper component naming options. */
    componentOptions: () => [['default']],
  }),
})
