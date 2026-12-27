// A module whose contract is an inline object literal in an arrow `setup`.
import { defineComponent } from 'vue'
import { druxtModuleProps, useDruxtModule } from '@druxt/core/runtime'

/** A module with an inline contract. */
export default defineComponent({
  name: 'DruxtInline',
  props: { ...druxtModuleProps },
  setup: (props) => useDruxtModule(props, {
    /** The wrapper component naming options. */
    componentOptions: () => [['default']],
  }),
})
