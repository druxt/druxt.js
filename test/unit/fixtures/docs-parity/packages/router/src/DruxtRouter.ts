// A component with a spread props object and a contract passed to useDruxtModule() in setup.
import { defineComponent } from 'vue'
import { druxtModuleProps, useDruxtModule } from '@druxt/core/runtime'
import type { DruxtModuleContract } from '@druxt/core/runtime'
import { sharedContract } from './store'

/** Renders the route for a path. */
export default defineComponent({
  name: 'DruxtRouter',

  props: {
    ...druxtModuleProps,
    /** The path to render. */
    path: { type: String, default: undefined },
  },

  setup(props) {
    const contract: DruxtModuleContract = {
      ...sharedContract,
      /** Fetches the route. */
      async fetchConfig() {},

      /**
       * The wrapper component's props.
       *
       * @example @lang js
       * { path: '/', route: {} }
       */
      propsData: () => ({ path: props.path }),

      key: () => `DruxtRouter:${props.path}`,
    }

    return useDruxtModule(props, contract)
  },
})
