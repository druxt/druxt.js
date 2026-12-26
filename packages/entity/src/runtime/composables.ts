import { computed, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type { JsonApiResource, JsonApiResourceIdentifier } from '@druxt/client'
import { useDruxtModuleContext } from '@druxt/core/runtime'
import { useDruxtStore } from '@druxt/core/store'
import type { Schema } from '@druxt/schema/types'
import type { DruxtEntityField, DruxtEntityModel, DruxtHeading } from './types'
import { classesFor } from './field'

/** The props a DruxtEntity wrapper may declare. */
export interface DruxtEntityWrapperProps {
  entity?: DruxtEntityModel
  fields?: Record<string, DruxtEntityField>
  langcode?: string
  schema?: Schema
  headings?: DruxtHeading[]
}

/** What `useDruxtEntity()` returns. */
export interface UseDruxtEntity {
  /** The entity. */
  entity: ComputedRef<DruxtEntityModel | undefined>
  /** The entity's fields in the display, keyed by field id. */
  fields: ComputedRef<Record<string, DruxtEntityField> | undefined>
  /** The display's schema. */
  schema: ComputedRef<Schema | undefined>
  /** The module's language, the URL's prefix. */
  langcode: ComputedRef<string | undefined>
  /** The entity's CSS classes from its schema: id, resource type, entity type, bundle, mode and schema type. */
  classes: ComputedRef<string | undefined>
  /**
   * The headings in the entity's rendered text fields, in the display's order, each `{ id, text, level, field }`, for
   * on-page navigation: the route's entity's, or another's given the `headingIds` prop. Built from the processed HTML,
   * so a server render lists them before hydration. Empty for any other entity.
   */
  headings: ComputedRef<DruxtHeading[]>
  /** The module's v-model. Writing it updates the module and its parent. */
  model: Ref<unknown>
  /**
   * A relationship's targets the document or the store holds, whatever type each points at, in the relationship's
   * order, with no request. A target neither holds is left out.
   */
  related: (field: string) => JsonApiResource[]
  /**
   * A relationship's targets, whatever type each points at, fetching only what the document and the store lack. With
   * `fields`, a target held with only some of its fields, such as a label's, is fetched for those it lacks, and a
   * missing one is fetched with just those.
   */
  loadRelated: (field: string, fields?: string[]) => Promise<JsonApiResource[]>
}

// The ids Drupal gives a reference with no entity behind it: a deleted target, and a root such as a term's parent.
const NO_TARGET = new Set(['missing', 'virtual'])

/**
 * A DruxtEntity wrapper's entity, fields, schema and classes, from its props
 * when it declared them, else from the module rendering it. In place of
 * 1.x's DruxtEntityMixin.
 *
 * @param props - The wrapper's props, when it declares `druxtEntityProps`.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtEntityProps)
 * const { classes } = useDruxtEntity(props)
 * </script>
 *
 * <template>
 *   <article :class="classes">
 *     <slot />
 *   </article>
 * </template>
 */
export const useDruxtEntity = (props?: DruxtEntityWrapperProps): UseDruxtEntity => {
  const module = useDruxtModuleContext()
  const fromModule = <T>(key: string): T | undefined => module?.propsData.value[key] as T | undefined
  const schema = computed(() => props?.schema ?? fromModule<Schema>('schema'))
  const entity = computed(() => props?.entity ?? fromModule<DruxtEntityModel>('entity'))
  const langcode = computed(() => props?.langcode ?? fromModule<string>('langcode'))
  // Read in setup: the store is not reachable after an await.
  const store = useDruxtStore()
  /** A relationship's identifiers, without those Drupal gives no entity. */
  const targets = (field: string): JsonApiResourceIdentifier[] => {
    const data = entity.value?.relationships?.[field]?.data
    return (Array.isArray(data) ? data : data ? [data] : [])
      .filter((item): item is JsonApiResourceIdentifier => !!item?.type && !!item.id && !NO_TARGET.has(item.id))
  }
  /** A target from the document's includes, else the store. */
  const held = ({ type, id }: JsonApiResourceIdentifier): JsonApiResource | undefined =>
    entity.value?.included?.find((item) => item.type === type && item.id === id) ?? store.peekResource({ type, id, prefix: langcode.value })
  return {
    entity,
    fields: computed(() => props?.fields ?? fromModule<Record<string, DruxtEntityField>>('fields')),
    schema,
    langcode,
    classes: computed(() => classesFor(schema.value)),
    headings: computed(() => props?.headings ?? fromModule<DruxtHeading[]>('headings') ?? []),
    // Without a module, an empty model, so `model.value` reads undefined rather than throwing.
    model: module?.model ?? ref(undefined),
    related: (field) => targets(field).map(held).filter((item): item is JsonApiResource => !!item),
    loadRelated: async (field, fields) => {
      const prefix = langcode.value
      const resources = await Promise.all(targets(field).map(async (target) => {
        const found = held(target)
        // A target the document or the store holds with every field asked for answers first, as a prerender's copy does
        // with an empty store.
        const holds = (name: string) => name in (found?.attributes || {}) || name in (found?.relationships || {})
        if (found && (!fields || fields.every(holds))) return found
        if (!fields) return (await store.getResource({ type: target.type, id: target.id, prefix })).data
        return (await store.getResource({ type: target.type, id: target.id, prefix, query: { fields: { [target.type]: fields.join(',') } } })).data
      }))
      return resources.filter((item): item is JsonApiResource => !!item)
    },
  }
}
