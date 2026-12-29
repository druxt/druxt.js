import { getCurrentInstance } from 'vue'
import type { ComponentInternalInstance, ComponentOptionsMixin, Ref } from 'vue'
import { useDruxtStore } from '@druxt/core/store'
import { druxtRouterEntityProps, druxtRouterProps, useDruxtRouterEntity } from '@druxt/router/runtime'
import type { JsonApiResource } from '@druxt/client'
import { legacyFetchState } from '../options'
import type { LegacyFetchState } from '../options'

/**
 * The 1.x `DruxtRouterMixin`, on top of `druxtRouterProps`.
 *
 * It gives a router wrapper its `route`, `path` and `langcode` props.
 */
export const DruxtRouterMixin: ComponentOptionsMixin = {
  props: { ...druxtRouterProps },
}

/** What `useDruxtRouterEntity()` returned for each instance. */
const loaded = new WeakMap<ComponentInternalInstance, { entity: Ref<JsonApiResource | undefined>, pending: Ref<boolean> }>()

/** What 1.x's `getResource()` and `getEntity()` took: the payload of the Druxt store's `getResource()`. */
type ResourceQuery = Parameters<ReturnType<typeof useDruxtStore>['getResource']>[0]

type Host = { $: ComponentInternalInstance, type: string, uuid: string, mode?: string, langcode?: string }

/**
 * The 1.x `DruxtRouterEntityMixin`, on top of `druxtRouterEntityProps` and `useDruxtRouterEntity()`.
 *
 * It has the `type`, `uuid` and `mode` props. `entity` and `loading` read what the composable loads. `getResource()`
 * and `getEntity()` read the Druxt store, and `entities` is the store's resources.
 *
 * `entity` and `loading` are computed, not data that a watcher copies. The server renderer runs a watcher once,
 * before the server prefetch resolves, so copied data would be empty on the server.
 *
 * 1.x's mixin loaded the entity in `fetch()`. So `$fetchState.pending` follows `loading`, for a component with no
 * `fetch()` of its own.
 */
export const DruxtRouterEntityMixin: ComponentOptionsMixin = {
  props: { ...druxtRouterEntityProps },
  beforeCreate() {
    const instance = getCurrentInstance()!
    const props = instance.props as { type: string, uuid: string, mode?: string, langcode?: string }
    loaded.set(instance, useDruxtRouterEntity(() => ({ type: props.type, uuid: props.uuid, mode: props.mode, langcode: props.langcode })))
  },
  computed: {
    /** The entity. It is `false` while the entity loads, as 1.x's data was. */
    entity(this: Host): unknown {
      return loaded.get(this.$)?.entity.value ?? false
    },
    /** Whether the entity is loading. */
    loading(this: Host): boolean {
      return loaded.get(this.$)?.pending.value ?? true
    },
    /** The Druxt store's resources, by type and id, as 1.x mapped them from the store's state. */
    entities(): unknown {
      return useDruxtStore().resources
    },
    /** Nuxt 2's `$fetchState`. Its `pending` follows `loading`. */
    $fetchState(this: Host): LegacyFetchState {
      return legacyFetchState(this.$, () => ({ pending: loaded.get(this.$)?.pending.value ?? true }))
    },
  },
  methods: {
    /** The 1.x method that gets a resource's JSON:API document. The prefix is the wrapper's `langcode` unless given. */
    getResource(this: Host, query: ResourceQuery) {
      return useDruxtStore().getResource({ ...query, prefix: query.prefix ?? this.langcode })
    },
    /** The 1.x method that gets an entity. 1.x returned the entity, not the document. */
    async getEntity(this: Host, query: ResourceQuery) {
      return (await useDruxtStore().getResource({ ...query, prefix: query.prefix ?? this.langcode })).data
    },
  },
}
