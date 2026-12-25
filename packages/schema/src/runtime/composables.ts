import { computed, ref, toValue } from 'vue'
import type { MaybeRefOrGetter, Ref } from 'vue'
import { useAsyncData, useRoute } from '#imports'
import { useDruxtLanguages } from '@druxt/core/runtime'
import { schemaIdFor } from './utils/schemaId'
import { useDruxtSchemaStore } from './store'
import type { Schema, SchemaContext } from './types'

/**
 * Loads a schema for a component that is not a Druxt module, such as a site's own form.
 *
 * It takes the place of 1.x's DruxtSchemaMixin. The schema loads through the store, so a schema the server rendered
 * with reaches the browser in the payload.
 *
 * @param context - The resource type, or the entity type and bundle, with the mode and the schema type. It can also
 *   have the language prefix, which defaults to the URL's.
 * @returns The `schema`, a `pending` flag, and a `refresh` function that loads the schema again. The schema stays
 *   until the new one arrives. When the load fails, `refresh` rejects and the schema stays.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const { schema } = useDruxtSchema({ resourceType: 'node--article' })
 * </script>
 */
export const useDruxtSchema = (context: MaybeRefOrGetter<SchemaContext>): { schema: Ref<Schema | undefined>, pending: Ref<boolean>, refresh: () => Promise<void> } => {
  const route = useRoute()
  const id = computed(() => schemaIdFor(toValue(context)) || '')
  const { languages } = useDruxtLanguages()

  // The schema is the language's own, under the context's prefix or the URL's.
  //
  // Schemas are keyed by URL prefix, and Drupal may set a prefix that is not the langcode. So the route's langcode is
  // mapped to its language's prefix.
  const prefix = computed(() => {
    const given = toValue(context).prefix
    if (given !== undefined) return given
    const langcode = route.meta.langcode as string | undefined
    if (!langcode) return ''
    return languages.value.find((language) => language.langcode === langcode)?.prefix ?? langcode
  })

  const store = useDruxtSchemaStore()

  // The payload holds null when there is no schema, because Nuxt fetches again at hydration when it holds undefined.
  // The returned ref gives undefined.
  const key = () => `druxt:schema:${prefix.value ? `${prefix.value}:` : ''}${id.value}`
  const asyncData = useAsyncData(key, async () => (id.value ? (await store.get({ id: id.value, prefix: prefix.value })) ?? null : null), { watch: [id, prefix], default: () => undefined })

  // The store loads the schema first, and the components that share the key then read it from there. A failed load
  // therefore never empties their schema, as a failed `asyncData.refresh()` does.
  const reloads = ref(0)
  const refresh = async (): Promise<void> => {
    if (id.value) {
      reloads.value += 1
      try {
        await store.get({ id: id.value, prefix: prefix.value }, { reload: true })
      } finally {
        reloads.value -= 1
      }
    }
    await asyncData.refresh()
  }

  return {
    schema: computed(() => asyncData.data.value ?? undefined),
    pending: computed(() => asyncData.pending.value || reloads.value > 0),
    refresh,
  }
}
