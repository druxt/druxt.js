import { factoryContract, withSlots } from './contract'
import { druxtModuleProps } from './props'

/** A component whose contract a function returns. */
export default defineComponent({
  name: 'DruxtFactory',
  props: druxtModuleProps,
  setup: (props) => {
    const contract = factoryContract({ props })
    /** The hooks, with the root's attributes. */
    const module = {
      ...withSlots(contract),
      /** The root's attributes. */
      wrapperAttrs: () => ({}),
    }
    return useDruxtModule(props, module)
  },
})
