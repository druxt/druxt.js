// A composable: its own name, with its parameter tags.
import { computed } from 'vue'

/** Named as the contract in store.ts is. */
export const sharedContract = {
  /** Nothing the component has. */
  unrelated: () => [],
}

/**
 * One entity of a route.
 *
 * @param input - The entity's resource type and UUID.
 */
export const useDruxtRouterEntity = (input: { type: string, uuid: string }) => ({ entity: computed(() => input) })
