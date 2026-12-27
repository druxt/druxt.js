import { defineStore } from 'pinia'
import { isMapKey, ownValue } from '@druxt/core/routes'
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
 * It keeps Druxt schemas in `schemas`, and `get` loads them. They are keyed by the URL prefix of their language, and
 * then by schema id. The prefix is empty for the language served with none, which is the default language on most
 * sites.
 *
 * @example @lang ts
 * import { useDruxtSchemaStore } from '@druxt/schema/runtime'
 *
 * const schema = await useDruxtSchemaStore().get({ resourceType: 'node--page' })
 */
export const useDruxtSchemaStore = defineStore('druxtSchema', {
  state: () => ({
    /** The loaded schemas, by the URL prefix of their language and then by id. A language served with none is at ''. */
    schemas: {} as Record<string, Record<string, Schema>>,
  }),

  actions: {
    /**
     * Gets a schema, and loads it into the store on first use.
     *
     * A schema loaded across a flush may be stale, so it is loaded again, up to three times. Instances that ask for a
     * schema while it loads share the load.
     *
     * The state can keep no value under `__proto__`, `hasOwnProperty` or a key Vue keeps for itself, such as
     * `__v_raw`. A schema with such a key as its prefix or its id is loaded on each call, and is not stored.
     *
     * A `langcode` in the context gives that language's schema. The store keeps schemas by URL prefix, so it turns
     * the langcode into the prefix the site serves the language under. A `prefix` in the context is used as it is.
     * Without either, the schema is the default language's, under its own prefix. The empty prefix is the language
     * served with no prefix, which is the default language on most sites.
     *
     * @param context - The resource type, or the entity type and bundle, with the mode and the schema type. It can
     *   name a language, by its `langcode` or by its URL `prefix`.
     * @param options - How to get it.
     * @param options.reload - Loads the schema again when the store has it. The stored one stays until the new one
     *   arrives, and when the load fails.
     * @returns The schema. It is undefined when Drupal has no such display, and when the context has no id, resource
     *   type or bundle.
     * @throws When the load fails, and when `druxt.schema.filter` excluded the display. That error has `excluded`.
     *
     * @example @lang ts
     * const schema = await useDruxtSchemaStore().get({ resourceType: 'node--page', mode: 'teaser' })
     */
    async get(context: SchemaContext = {}, { reload = false }: { reload?: boolean } = {}): Promise<Schema | undefined> {
      const id = schemaIdFor(context)
      if (!id) return undefined
      // A caller that speaks langcode names the language, and the client knows its prefix. A store with no client
      // takes the langcode for the prefix. With neither, it is the default language's prefix, which the client gives
      // for no langcode.
      const defaultPrefix = this.$druxt?.urlPrefix?.() ?? ''
      const prefix = context.prefix ?? (context.langcode ? this.$druxt?.urlPrefix?.(context.langcode) ?? context.langcode : defaultPrefix)
      // A prefix and an id are a site's data, and either can be named after a member every object inherits, such as
      // `constructor`. So the state is read by its own keys alone.
      const held = ownValue(ownValue(this.schemas, prefix), id)
      if (held && !reload) return held

      // Another instance may be loading it, such as a field beside its entity. Share that load.
      const pending = loads(this)
      const key = JSON.stringify([prefix, id])
      const shared = pending.get(key)
      if (shared) return shared

      const load = (async () => {
        let schema: Schema | undefined
        for (let attempt = 0; attempt < 3; attempt += 1) {
          const since = generation(this)
          try {
            // The service gives the built schemas, the default language's, for no prefix. Any other prefix, the empty
            // one of a language served with none included, has its own where Drupal translates the config.
            schema = await this.$druxtSchema.import(id, prefix === defaultPrefix ? undefined : prefix)
          } catch (err) {
            // A display Drupal does not have is an answer. Any other error is the caller's.
            if (!(err as { absent?: boolean } | undefined)?.absent) throw err
            schema = undefined
          }
          if (since === generation(this)) {
            const stored = ownValue(this.schemas, prefix)
            if (!schema) {
              // A reload can find that the display is gone.
              if (stored) delete stored[id]
              return undefined
            }
            // The state can keep no value under some keys, such as `__proto__`. The schema is used but not stored.
            if (!isMapKey(prefix) || !isMapKey(id)) return schema
            const byPrefix = stored || (this.schemas[prefix] = {})
            byPrefix[id] = schema
            return byPrefix[id]!
          }
        }

        // Every attempt was flushed. The last schema is used but not stored.
        return schema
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
