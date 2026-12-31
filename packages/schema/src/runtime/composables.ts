import { computed, ref, toValue } from 'vue'
import type { MaybeRefOrGetter, Ref } from 'vue'
import { createError, useAsyncData, useNuxtApp } from '#imports'
import { useDruxtLanguages, useDruxtPageLangcode } from '@druxt/core/runtime'
import { schemaIdFor } from './utils/schemaId'
import { useDruxtSchemaStore } from './store'
import type { Schema, SchemaContext } from './types'

// How many refreshes have put a schema on the page, for each app and key. A first load that fails after one of them
// leaves its schema in place.
const landed = new WeakMap<object, Map<string, number>>()

/**
 * Loads a schema for a component that is not a Druxt module, such as a site's own form.
 *
 * It takes the place of 1.x's DruxtSchemaMixin. The schema loads through the store, so a schema the server rendered
 * with reaches the browser in the payload.
 *
 * @param context - The resource type, or the entity type and bundle, with the mode and the schema type. It can also
 *   have a language, as its `langcode` or its URL `prefix`. The language defaults to the URL's.
 * @returns The `schema`, a `pending` flag, the `error` the last load failed with, and a `refresh` function that loads
 *   the schema again. The schema stays until the new one arrives. When the load fails, `refresh` rejects and the
 *   schema stays.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const { schema } = useDruxtSchema({ resourceType: 'node--article' })
 * </script>
 */
export const useDruxtSchema = (context: MaybeRefOrGetter<SchemaContext>): { schema: Ref<Schema | undefined>, pending: Ref<boolean>, error: Ref<Error | undefined>, refresh: () => Promise<void> } => {
  const id = computed(() => schemaIdFor(toValue(context)) || '')
  const { languages, defaultLangcode } = useDruxtLanguages()

  // The schema is the language's own, under the context's prefix, the context's langcode or the URL's. With none, it
  // is the default language's.
  //
  // Schemas are keyed by URL prefix, and Drupal may set a prefix that is not the langcode. So a langcode, the
  // context's, the route's or the default one, is mapped to its language's prefix. The empty prefix is the language
  // served with none.
  const page = useDruxtPageLangcode()
  const prefix = computed(() => {
    const given = toValue(context).prefix
    if (given !== undefined && given !== null) return given
    const langcode = toValue(context).langcode || page.value || defaultLangcode.value
    if (!langcode) return ''
    return languages.value.find((language) => language.langcode === langcode)?.prefix ?? langcode
  })

  const store = useDruxtSchemaStore()
  const nuxtApp = useNuxtApp()

  // The payload holds null when there is no schema, because Nuxt fetches again at hydration when it holds undefined.
  // The returned ref gives undefined.
  const key = () => `druxt:schema:${prefix.value ? `${prefix.value}:` : ''}${id.value}`
  if (!landed.has(nuxtApp)) landed.set(nuxtApp, new Map())
  const refreshed = landed.get(nuxtApp)!
  const load = async (): Promise<Schema | null> => {
    if (!id.value) return null
    const asked = key()
    const since = refreshed.get(asked)
    try {
      return (await store.get({ id: id.value, prefix: prefix.value })) ?? null
    } catch (err) {
      // A cache clear came between this load and a refresh that has answered since. The refresh's answer is newer.
      if (refreshed.get(asked) !== since) return (nuxtApp.payload.data[asked] as Schema | null | undefined) ?? null
      throw err
    }
  }
  const asyncData = useAsyncData(key, load, { watch: [id, prefix], default: () => undefined })

  // The store loads the schema, and its answer goes to the components that share the key. A failed load therefore
  // never empties their schema, as a failed `asyncData.refresh()` does.
  //
  // The handler above is not run for it. For a display Drupal has removed, the store holds nothing, so the handler
  // would import a second time, and that import can give the build's schema again.
  const reloads = ref(0)
  const refresh = async (): Promise<void> => {
    if (!id.value) {
      await asyncData.refresh()
      return
    }
    const asked = key()
    reloads.value += 1
    try {
      const schema = await store.get({ id: id.value, prefix: prefix.value }, { reload: true })
      // The context may have changed since. The watch loads the new one's schema itself.
      //
      // The payload's copy is set too, as a refresh of the async data sets it.
      if (key() === asked) {
        nuxtApp.payload.data[asked] = asyncData.data.value = schema ?? null
        refreshed.set(asked, (refreshed.get(asked) || 0) + 1)
        asyncData.error.value = undefined
      }
    } catch (err) {
      // As a first load's failure is kept, beside the schema on the page.
      if (key() === asked) asyncData.error.value = createError(err as Error)
      throw err
    } finally {
      reloads.value -= 1
    }
  }

  return {
    schema: computed(() => asyncData.data.value ?? undefined),
    pending: computed(() => asyncData.pending.value || reloads.value > 0),
    error: computed(() => asyncData.error.value ?? undefined),
    refresh,
  }
}
