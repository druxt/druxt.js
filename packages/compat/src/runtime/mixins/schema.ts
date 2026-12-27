import { getCurrentInstance } from 'vue'
import type { ComponentInternalInstance, ComponentOptionsMixin, Ref } from 'vue'
import { useDruxtSchema, useDruxtSchemaStore } from '@druxt/schema/runtime'
import type { Schema, SchemaContext } from '@druxt/schema/types'
import { legacyFetchState } from '../options'
import type { LegacyFetchState } from '../options'

/** What `useDruxtSchema()` returned for each instance. */
const loaded = new WeakMap<ComponentInternalInstance, { schema: Ref<Schema | undefined>, pending: Ref<boolean> }>()

type Host = { $: ComponentInternalInstance, type: string, mode?: string, schemaType?: string }

/**
 * The 1.x `DruxtSchemaMixin`, on top of `useDruxtSchema()`.
 *
 * It has the `type`, `mode` and `schemaType` props. `schema` reads what the composable loads, in the component's
 * `lang` when it has one, and `getSchema()` reads the schema store.
 *
 * `schema` is a computed, not data that a watcher copies. The server renderer runs a watcher once, before the server
 * prefetch resolves, so copied data would be empty on the server.
 *
 * 1.x's mixin loaded the schema in `fetch()`. So `$fetchState.pending` follows the schema's loading, for a component
 * with no `fetch()` of its own.
 */
export const DruxtSchemaMixin: ComponentOptionsMixin = {
  props: {
    mode: { type: String, default: 'default' },
    schemaType: { type: String, default: undefined },
    type: { type: String, required: true },
  },
  // In `created`, a component's own computed `lang` is set up, and the context reads it.
  created() {
    const instance = getCurrentInstance()!
    const props = instance.props as { type: string, mode?: string, schemaType?: string }
    // The component's `lang`, as 1.x's mixin read it, names the language of the labels. Without one, the URL's.
    const lang = () => (instance.proxy as { lang?: unknown } | null)?.lang
    loaded.set(instance, useDruxtSchema(() => ({ resourceType: props.type, mode: props.mode, schemaType: (props.schemaType || 'view') as 'view' | 'form', langcode: typeof lang() === 'string' ? lang() as string : undefined })))
  },
  computed: {
    /** The schema. It is `false` while the schema loads, as 1.x's data was. */
    schema(this: Host): unknown {
      return loaded.get(this.$)?.schema.value ?? false
    },
    /** Nuxt 2's `$fetchState`. Its `pending` follows the schema's loading. */
    $fetchState(this: Host): LegacyFetchState {
      return legacyFetchState(this.$, () => loaded.get(this.$)?.pending.value ?? true)
    },
  },
  methods: {
    /**
     * The 1.x method that gets a schema from the schema store, as `druxtSchema/get` did.
     *
     * It takes a schema `id`, a `resourceType`, or an `entityType` and `bundle`. The default mode is `default`, and
     * the schema type `view`. A `langcode` gives that language's schema, under the prefix the site serves it at.
     */
    getSchema(query: SchemaContext = {}) {
      return useDruxtSchemaStore().get(query)
    },
  },
}
