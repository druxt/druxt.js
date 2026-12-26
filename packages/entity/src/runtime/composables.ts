import { computed, inject, ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import { useAsyncData, useRoute } from '#imports'
import type { JsonApiError, JsonApiResource, JsonApiResourceIdentifier } from '@druxt/client'
import { useDruxtModuleContext } from '@druxt/core/runtime'
import { useDruxtSettings } from '@druxt/core/settings'
import { useDruxtStore } from '@druxt/core/store'
import { useDruxtSchemaStore } from '@druxt/schema/runtime'
import type { DruxtFieldSchema, Schema } from '@druxt/schema/types'
import { isStandalone, linksToEntity, loadFieldSchema, loadFieldValue } from './utils/standalone'
import type { DruxtStandaloneFieldData } from './utils/standalone'
import type { DruxtEntityField, DruxtEntityModel, DruxtEntitySettings, DruxtHeading, DruxtStandaloneField } from './types'
import { classesFor, isMultiple, itemsFor, kindOf, labelFor } from './field'
import type { DruxtFieldKind, DruxtFieldLabel } from './field'
import { applyDisplay, resolveFormatterSettings } from './formatters'
import { DRUXT_FIELD_ENTITY } from './contract'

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
   * The headings in the entity's rendered text fields, in the display's order, for on-page navigation. Each is
   * `{ id, text, level, field }`.
   *
   * They are listed for the route's entity, or for another entity given the `headingIds` prop. Any other entity has
   * an empty list.
   *
   * They are built from the processed HTML, so a server render lists them before hydration.
   */
  headings: ComputedRef<DruxtHeading[]>
  /** The module's v-model. Writing it updates the module and its parent. */
  model: Ref<unknown>
  /**
   * Gets a relationship's targets that the document or the store holds, with no request.
   *
   * Each target may point at any type. They keep the relationship's order. A target neither holds is left out.
   */
  related: (field: string) => JsonApiResource[]
  /**
   * Loads a relationship's targets, whatever type each points at. It fetches only what the document and the store
   * lack.
   *
   * With `fields`, a target held with only some of its fields, such as a label's, is fetched for those it lacks. A
   * missing target is fetched with just those fields.
   */
  loadRelated: (field: string, fields?: string[]) => Promise<JsonApiResource[]>
}

// The ids Drupal gives a reference with no entity behind it: a deleted target, and a root such as a term's parent.
const NO_TARGET = new Set(['missing', 'virtual'])

/**
 * Gets a DruxtEntity wrapper's entity, fields, schema and classes.
 *
 * They come from the wrapper's props when it declared them, else from the module rendering it. It takes the place of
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
  // Read in setup, because the store is not reachable after an await.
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
    // Without a module, the model is an empty ref, so `model.value` reads undefined and does not throw.
    model: module?.model ?? ref(undefined),
    related: (field) => targets(field).map(held).filter((item): item is JsonApiResource => !!item),
    loadRelated: async (field, fields) => {
      const prefix = langcode.value
      const resources = await Promise.all(targets(field).map(async (target) => {
        const found = held(target)
        // A held target that has every field asked for answers first, with no request. A prerender's copy answers
        // this way when the store is empty.
        // The target has a field only as its own: every object inherits a member for a name such as `constructor`.
        const holds = (name: string) => [found?.attributes, found?.relationships].some((values) => !!values && Object.hasOwn(values, name))
        if (found && (!fields || fields.every(holds))) return found
        if (!fields) return (await store.getResource({ type: target.type, id: target.id, prefix })).data
        return (await store.getResource({ type: target.type, id: target.id, prefix, query: { fields: { [target.type]: fields.join(',') } } })).data
      }))
      return resources.filter((item): item is JsonApiResource => !!item)
    },
  }
}

/** The props a DruxtField wrapper may declare, or the entity and field `useDruxtField()` loads standalone. */
export interface DruxtFieldWrapperProps extends DruxtStandaloneField {
  errors?: JsonApiError[]
  langcode?: string
  relationship?: boolean
  schema?: DruxtFieldSchema
}

/** What `useDruxtField()` returns. */
export interface UseDruxtField {
  /** The field's schema. */
  schema: ComputedRef<DruxtFieldSchema | undefined>
  /** The field's JSON:API errors, empty without any. */
  errors: ComputedRef<JsonApiError[]>
  /** Whether the field is a relationship. */
  relationship: ComputedRef<boolean>
  /** The module's language, the URL's prefix. */
  langcode: ComputedRef<string | undefined>
  /** The module's v-model, the field's value. Writing it updates the module and its parent. */
  model: Ref<unknown>
  /** The value as items: a relationship's as `{ type, uuid, mode }`, empty without a value. */
  items: ComputedRef<unknown[]>
  /** The label's text and position. */
  label: ComputedRef<DruxtFieldLabel>
  /** The kind of output the formatter or widget gives, such as `text` or `image`. */
  kind: ComputedRef<DruxtFieldKind>
  /** Whether the field holds several values. */
  isMultiple: ComputedRef<boolean>
  /** A standalone load's failure, such as a denied entity, without the backend URL. Undefined otherwise. */
  error: ComputedRef<Error | undefined>
}

/**
 * Loads one field of a named entity, as a standalone DruxtField loads it.
 *
 * The schema comes from the display schema, and the value comes through the store. The field is read only.
 *
 * @param props - The entity, the field and the display.
 * @throws A `TypeError` for a `schemaType` other than `view`, as a standalone DruxtField throws.
 */
const useStandaloneField = (props: DruxtFieldWrapperProps): UseDruxtField => {
  // These are the checks a standalone DruxtField makes of the same props. A field loaded this way renders in a view
  // only.
  isStandalone(props)
  const route = useRoute()
  const settings = useDruxtSettings()
  const schemaStore = useDruxtSchemaStore()
  const store = useDruxtStore()
  const lang = computed(() => props.langcode || (route.meta.langcode as string | undefined))
  // Keyed by every input, so two fields of one entity keep their own data while they share the store.
  const key = () => `druxt:useDruxtField:${lang.value ?? ''}:${JSON.stringify([props.type, props.uuid, props.field, props.mode, props.schemaType, props.display])}`
  const formatters = () => (settings.entity as Partial<DruxtEntitySettings> | undefined)?.formatters
  /** The field's schema with the given formatter, label and settings. */
  const resolve = (field: DruxtFieldSchema): DruxtFieldSchema =>
    ({ ...applyDisplay(field, props.display), settings: { ...field.settings, display: resolveFormatterSettings(field, formatters(), props.display) } })
  const { data, error } = useAsyncData(key, async (): Promise<DruxtStandaloneFieldData> => {
    if (!props.type || !props.uuid || !props.field) return { relationship: false }
    const loaded = await loadFieldSchema(schemaStore, props, lang.value)
    if (!loaded.schema || loaded.missing) return loaded
    const resolved = resolve(loaded.schema)
    if (!resolved.type) return loaded
    return loadFieldValue(store, { ...props, schema: loaded.schema, link: linksToEntity(resolved.settings.display) }, lang.value)
  })
  const schema = computed<DruxtFieldSchema | undefined>(() => (data.value?.schema ? resolve(data.value.schema) : undefined))
  const relationship = computed(() => !!data.value?.relationship)
  // Read only. A write is not kept.
  const model = computed<unknown>({ get: () => data.value?.value, set: () => {} })
  return {
    schema,
    errors: computed(() => props.errors ?? []),
    error: computed(() => error.value ?? undefined),
    relationship,
    langcode: lang,
    model,
    items: computed(() => itemsFor(model.value, relationship.value, schema.value)),
    // The entity type and the entity's language, as a standalone DruxtField gives them, for a base field's built-in
    // label.
    label: computed(() => {
      if (!schema.value) return { position: 'hidden' }
      const langcode = data.value?.entity?.attributes?.langcode
      return labelFor(schema.value, 'view', { entityType: schema.value.config?.entityType, langcode: typeof langcode === 'string' ? langcode : undefined })
    }),
    kind: computed(() => schema.value ? kindOf(schema.value) : 'unknown'),
    isMultiple: computed(() => isMultiple(schema.value, model.value)),
  }
}

/**
 * Gets a DruxtField wrapper's schema, value and items.
 *
 * They come from the wrapper's props when it declared them, else from the module rendering it. It takes the place of
 * 1.x's DruxtFieldMixin.
 *
 * Given `type`, `uuid` and `field` without a `schema`, outside a DruxtField, it loads that field of the named entity
 * as a standalone DruxtField does. It gives the same schema, items, label and kind.
 *
 * A field loaded this way is read only, and renders in a view only. A `schemaType` of `form` throws a `TypeError`, as
 * the component does.
 *
 * @param props - The wrapper's props, when it declares `druxtFieldProps`, or the entity and field to load.
 *
 * @example <caption>One field of a named entity, in any component</caption> @lang ts
 * const { items, label } = useDruxtField({ type: 'node--recipe', uuid, field: 'field_tags', mode: 'full' })
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtFieldProps)
 * const { items, label } = useDruxtField(props)
 * </script>
 *
 * <template>
 *   <ul>
 *     <li v-for="(item, delta) in items" :key="delta">{{ item }}</li>
 *   </ul>
 * </template>
 */
export const useDruxtField = (props?: DruxtFieldWrapperProps): UseDruxtField => {
  const module = useDruxtModuleContext()
  // Standalone means an entity and field are named, no schema is given, and this is not inside a DruxtField. A
  // wrapper inside a DruxtField reads its module.
  if (props?.type && props.uuid && props.field && !props.schema && module?.name !== 'DruxtField') return useStandaloneField(props)
  const fromModule = <T>(key: string): T | undefined => module?.propsData.value[key] as T | undefined
  const schema = computed(() => props?.schema ?? fromModule<DruxtFieldSchema>('schema'))
  const relationship = computed(() => props?.relationship ?? fromModule<boolean>('relationship') ?? false)
  // Without a module, the model is an empty ref, so `model.value` reads undefined and does not throw.
  const model = module?.model ?? ref(undefined)
  // The entity the field is rendered in. Its language decides a base field's built-in label, as it does for the
  // component. A standalone field's module names its own entity.
  const owner = inject(DRUXT_FIELD_ENTITY, undefined)
  const ownerLangcode = (): string | undefined => {
    const langcode = fromModule<string>('uuid') ? undefined : owner?.value?.attributes?.langcode
    return typeof langcode === 'string' ? langcode : undefined
  }
  return {
    schema,
    errors: computed(() => props?.errors ?? fromModule<JsonApiError[]>('errors') ?? []),
    relationship,
    langcode: computed(() => props?.langcode ?? fromModule<string>('langcode')),
    model,
    items: computed(() => itemsFor(model.value, relationship.value, schema.value)),
    label: computed(() => schema.value ? labelFor(schema.value, schema.value.config?.schemaType, { entityType: schema.value.config?.entityType, langcode: ownerLangcode() }) : { position: 'hidden' }),
    kind: computed(() => schema.value ? kindOf(schema.value) : 'unknown'),
    isMultiple: computed(() => isMultiple(schema.value, model.value)),
    error: computed(() => undefined),
  }
}
