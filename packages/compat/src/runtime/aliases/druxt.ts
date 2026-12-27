/** The exports of 1.x's `druxt` package, as 2.x provides them. */
export { DruxtClient } from '@druxt/client'
/** 1.x's Vuex module, under its 1.x name. On 2.x it is the Pinia store definition, `useDruxtStore`. */
export { useDruxtStore as DruxtStore } from '@druxt/core/store'
export { default as DruxtModule } from '../components/DruxtModule'

/**
 * 1.x's deprecated `DruxtClass`. It is gone in 2.x, and constructing it throws.
 *
 * Its helpers for component options are in `useDruxtModule()`.
 */
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- the 1.x name stays constructible, to fail where it is constructed.
export class DruxtClass {
  constructor() {
    throw new Error('[druxt/compat] DruxtClass is gone in 2.x: a module is written on useDruxtModule(), or on compat\'s DruxtModule.')
  }
}
