import type { PropType } from 'vue'
import type { JsonApiError } from '@druxt/client'
import type { DruxtFieldSchema, Schema } from '@druxt/schema/types'
import type { DruxtEntityField, DruxtEntityModel, DruxtHeading } from './types'
import type { DruxtFieldDisplay } from './formatters'

/**
 * The props a DruxtEntity wrapper declares. They take the place of 1.x's DruxtEntityMixin.
 *
 * The module delivers only the props a wrapper declares. A wrapper that needs just the entity can declare `entity`
 * alone.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtEntityProps)
 * const { classes } = useDruxtEntity(props)
 * </script>
 */
export const druxtEntityProps = {
  /** The entity: the JSON:API resource, with its included resources under `included`. */
  entity: { type: Object as PropType<DruxtEntityModel>, default: undefined },
  /** The entity's fields in the display, keyed by field id, in the display's order. Undefined without a schema. */
  fields: { type: Object as PropType<Record<string, DruxtEntityField>>, default: undefined },
  /** The module's language: the language prefix of the URL, not the entity's langcode. */
  langcode: { type: String, default: undefined },
  /** The display's Druxt schema. Undefined for a resource type with none, such as `file--file`. */
  schema: { type: Object as PropType<Schema>, default: undefined },
  /** The headings in the entity's rendered text fields, in order, with their ids, for on-page navigation. */
  headings: { type: Array as PropType<DruxtHeading[]>, default: undefined },
} as const

/**
 * The props a DruxtField wrapper declares. They take the place of 1.x's DruxtFieldMixin.
 *
 * The value is the module's v-model. To receive it, declare `modelValue` beside these, or read `model` from
 * `useDruxtField()`.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtFieldProps)
 * const { items, label } = useDruxtField(props)
 * </script>
 */
export const druxtFieldProps = {
  /** JSON:API errors for the field, such as from a form's failed save. */
  errors: { type: Array as PropType<JsonApiError[]>, default: undefined },
  /** The module's language: the language prefix of the URL. */
  langcode: { type: String, default: undefined },
  /** Whether the field is a JSON:API relationship. */
  relationship: { type: Boolean, default: undefined },
  /** The field's schema, with the display's `config`. */
  schema: { type: Object as PropType<DruxtFieldSchema>, default: undefined },
  /** Standalone: the entity's JSON:API resource type. Undefined in an entity. */
  type: { type: String, default: undefined },
  /** Standalone: the entity's uuid. Undefined in an entity. */
  uuid: { type: String, default: undefined },
  /** Standalone: the field's id. Undefined in an entity. */
  field: { type: String, default: undefined },
  /** Standalone: the display mode the field's schema was read from, as given. Undefined in an entity. */
  mode: { type: String, default: undefined },
  /** Standalone: the formatter given in place of the display's. Undefined in an entity. */
  display: { type: Object as PropType<DruxtFieldDisplay>, default: undefined },
} as const

/**
 * The props a DruxtEntityFormButtons wrapper declares. The buttons act through `useDruxtEntityForm()`.
 *
 * @example @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtEntityFormButtonsProps)
 * const { submit } = useDruxtEntityForm()
 * </script>
 *
 * <template>
 *   <button type="button" :disabled="props.submitting" @click="submit()">Save</button>
 * </template>
 */
export const druxtEntityFormButtonsProps = {
  /** The form display's schema. */
  schema: { type: Object as PropType<Schema>, default: undefined },
  /** Whether the form is saving. */
  submitting: { type: Boolean, default: false },
} as const
