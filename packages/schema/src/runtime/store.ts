import { defineStore } from 'pinia'
import { schemaIdFor } from './utils/schemaId'
import type { DruxtSchemaService, Schema, SchemaContext } from './types'

// Each store's generation. A flush moves it on, so a schema whose load started before the flush is not stored. It is
// kept per store, and so per request.
const generations = new WeakMap<object, number>()
const generation = (store: object): number => generations.get(store) || 0

// The schemas being loaded, by prefix and id. Instances that ask for one schema at once share its load. They are kept
// per store, and so per request.
const loading = new WeakMap<object, Map<string, Promise<Schema | undefined>>>()
const loads = (store: object): Map<string, Promise<Schema | undefined>> => {
  if (!loading.has(store)) loading.set(store, new Map())
  return loading.get(store)!
}

/**
 * The druxtSchema Pinia store, ported from 1.x's Vuex module.
 *
 * It keeps Druxt schemas in `schemas`, and `get` loads them. They are keyed by the URL prefix of their language,
 * which is empty for the default language, and then by schema id.
 *
 * @example @lang ts
 * import { useDruxtSchemaStore } from '@druxt/schema/runtime'
 *
 * const schema = await useDruxtSchemaStore().get({ resourceType: 'node--page' })
 */
export const useDruxtSchemaStore = defineStore('druxtSchema', {
  state: () => ({
    /** The loaded schemas, by the URL prefix of their language and then by id. The default language's is empty. */
    schemas: {} as Record<string, Record<string, Schema>>,
  }),

  actions: {
    /**
     * Gets a schema, and loads it into the store on first use.
     *
     * A schema loaded across a flush may be stale, so it is loaded again, up to three times. Instances that ask for a
     * schema while it loads share the load.
     *
     * @param context - The resource type, or the entity type and bundle, with the mode and the schema type.
     * @returns The schema, or undefined when the context has no id, resource type or bundle.
     *
     * @example @lang ts
     * const schema = await useDruxtSchemaStore().get({ resourceType: 'node--page', mode: 'teaser' })
     */
    async get(context: SchemaContext = {}): Promise<Schema | undefined> {
      const id = schemaIdFor(context)
      if (!id) return undefined
      const prefix = context.prefix || ''
      const held = this.schemas[prefix]?.[id]
      if (held) return held

      // Another instance may be loading it, such as a field beside its entity. Share that load.
      const pending = loads(this)
      const key = JSON.stringify([prefix, id])
      const shared = pending.get(key)
      if (shared) return shared

      const load = (async () => {
        let schema: Schema | undefined
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const since = generation(this)
          schema = await this.$druxtSchema.import(id, prefix || undefined)
          if (since === generation(this)) {
            const byPrefix = this.schemas[prefix] || (this.schemas[prefix] = {})
            byPrefix[id] = schema
            return byPrefix[id]!
          }
        }

        // Every attempt was flushed. The last schema is used but not stored.
        return schema as Schema
      })()

      pending.set(key, load)
      const clear = () => { if (pending.get(key) === load) pending.delete(key) }
      load.then(clear, clear)
      return load
    },

    /** Removes the stored schemas, so each is loaded again, as a cache clear does. */
    flushSchemas(): void {
      generations.set(this, generation(this) + 1)
      loads(this).clear()
      this.schemas = {}
    },
  },
})

declare module 'pinia' {
  export interface PiniaCustomProperties {
    $druxtSchema: DruxtSchemaService
  }
}
