// A Pinia store: its state, getters and actions.
import { defineStore } from 'pinia'

/** The hooks that the component spreads. */
export const sharedContract = {
  /** The wrapper candidates. */
  componentOptions: () => [['Default']],
}

/** The routes store. */
export const useDruxtRouterStore = defineStore('druxtRouter', {
  /** The routes, by path. */
  state: () => ({ routes: {} as Record<string, unknown> }),

  getters: {
    /** How many routes the store holds. */
    count: (state) => Object.keys(state.routes).length,
  },

  actions: {
    /**
     * Gets a route.
     *
     * @param path - The route path.
     */
    async getRoute(path: string) {
      return this.routes[path]
    },
  },
})
