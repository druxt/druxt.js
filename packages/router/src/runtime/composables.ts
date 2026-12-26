import { computed, ref, toValue } from 'vue'
import type { ComputedRef, MaybeRefOrGetter, Ref } from 'vue'
import type { JsonApiResource } from '@druxt/client'
import { useAsyncData } from '#imports'
import { useDruxtModuleContext } from '@druxt/core/runtime'
import { useDruxtStore } from '@druxt/core/store'
import type { DruxtStoredRoute } from './store'

/** The props a DruxtRouter wrapper may declare. */
export interface DruxtRouterWrapperProps {
  langcode?: string
  path?: string
  route?: DruxtStoredRoute
}

/**
 * Gets a DruxtRouter wrapper's route and path.
 *
 * They come from the wrapper's props when it declared them, and otherwise from the module that renders it. It takes
 * the place of 1.x's DruxtRouterMixin.
 *
 * @param props - The wrapper's props, when it declares `druxtRouterProps`.
 * @returns The `route`, the `path`, and the module's `model`.
 */
export const useDruxtRouter = (props?: DruxtRouterWrapperProps): { route: ComputedRef<DruxtStoredRoute | undefined>, path: ComputedRef<string | undefined>, model: Ref<unknown> } => {
  const module = useDruxtModuleContext()
  const fromModule = <T>(key: string): T | undefined => module?.propsData.value[key] as T | undefined
  return {
    route: computed(() => props?.route ?? fromModule<DruxtStoredRoute>('route')),
    path: computed(() => props?.path ?? fromModule<string>('path')),
    // Without a module the model is an empty ref, so `model.value` reads undefined and does not throw.
    model: module?.model ?? ref(undefined),
  }
}

/**
 * What `useDruxtRouterEntity()` loads: one entity of a route.
 *
 * It is loaded under the language prefix that `langcode` names, or under no prefix without one.
 */
export interface DruxtRouterEntityInput {
  type: string
  uuid: string
  mode?: string
  langcode?: string
}

/**
 * Loads one entity of a route through the Druxt store, for a component that is not a Druxt module.
 *
 * It takes the place of 1.x's DruxtRouterEntityMixin. The input can be the component's props, a ref or a getter, and
 * the entity follows it.
 *
 * `langcode` is the JSON:API language prefix. Pass a wrapper's `langcode` prop, which is the URL's language. Never
 * pass the entity's own langcode. On a monolingual site that is `en`, and the site has no prefix to match it.
 *
 * @param input - The entity's resource type, UUID, display mode and language prefix.
 * @returns The `entity`, which is undefined until it loads, and a `pending` flag.
 *
 * @example @lang ts
 * const props = defineProps(druxtRouterProps)
 * const { route } = useDruxtRouter(props)
 * const { entity } = useDruxtRouterEntity(() => ({
 *   type: route.value?.props?.type as string,
 *   uuid: route.value?.props?.uuid as string,
 *   langcode: props.langcode,
 * }))
 */
export const useDruxtRouterEntity = (input: MaybeRefOrGetter<DruxtRouterEntityInput>): { entity: Ref<JsonApiResource | undefined>, pending: Ref<boolean> } => {
  const store = useDruxtStore()
  const current = computed(() => toValue(input))

  // The payload holds null when there is no entity, because Nuxt fetches again at hydration when it holds undefined.
  // The returned ref gives undefined.
  const asyncData = useAsyncData(() => `druxt:router-entity:${current.value.langcode || ''}:${current.value.type}:${current.value.uuid}`, async (): Promise<JsonApiResource | null> => {
    const { type, uuid, langcode } = current.value
    if (!type || !uuid) return null
    const resource = await store.getResource({ id: uuid, type, prefix: langcode })
    return resource.data ?? null
  }, { watch: [() => current.value.type, () => current.value.uuid, () => current.value.langcode], default: () => undefined })

  return { entity: computed(() => asyncData.data.value ?? undefined), pending: asyncData.pending }
}
