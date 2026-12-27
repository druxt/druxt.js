// A props object: each key is an entry, described by its JSDoc.
import type { PropType } from 'vue'

/** The props a wrapper declares. */
export const druxtRouterProps = {
  /** The Decoupled Router object. */
  route: { type: Object as PropType<Record<string, unknown>>, required: true },
  path: { type: String, default: undefined },
} as const
