// A composable: its own name, with its parameter tags.
import { computed } from 'vue'

/**
 * One entity of a route.
 *
 * @param input - The entity's resource type and UUID.
 */
export const useDruxtRouterEntity = (input: { type: string, uuid: string }) => ({ entity: computed(() => input) })
