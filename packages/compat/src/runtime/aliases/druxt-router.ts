/** The exports of 1.x's `druxt-router` package, as 2.x provides them. */
import type { Pinia } from 'pinia'
import { useDruxtRouterStore } from '@druxt/router/runtime'

export { DruxtRouter } from '@druxt/router/runtime'
export { DruxtRouterEntityMixin, DruxtRouterMixin } from '../mixins/router'

/** The router's Pinia store. */
type RouterStore = ReturnType<typeof useDruxtRouterStore>

/** 1.x's call, with the Vuex store to register the router's module on. It does nothing on 2.x. */
export function DruxtRouterStore(given: { store: unknown }): void
/** The Pinia store, as `useDruxtRouterStore()` gets it. */
export function DruxtRouterStore(given?: Pinia | null): RouterStore
/**
 * 1.x's Vuex module, under its 1.x name. On 2.x it is the Pinia store definition, `useDruxtRouterStore`.
 *
 * 1.x called it with a Vuex store, as `DruxtRouterStore({ store })`, to register the module on that store. On 2.x
 * the router's plugin registers the Pinia store, so that call does nothing.
 *
 * @param given - A Pinia to get the store of, or 1.x's `{ store }`.
 * @returns The store, or nothing for 1.x's call.
 */
export function DruxtRouterStore(given?: Pinia | { store: unknown } | null): RouterStore | undefined {
  if (given && 'store' in given) return undefined
  return useDruxtRouterStore(given)
}
DruxtRouterStore.$id = useDruxtRouterStore.$id
