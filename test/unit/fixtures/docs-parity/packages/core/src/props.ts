// A props object every module spreads, resolved across packages.
export const druxtModuleProps = {
  /** The resource langcode. */
  langcode: { type: String, default: undefined },
  /** The module's v-model. */
  modelValue: { type: Object, default: undefined },
} as const
