import type { ComponentOptionsMixin, PropType } from 'vue'
import { druxtEntityProps, druxtFieldProps } from '@druxt/entity/runtime'
import { langcode, legacyModelMixin } from './model'

/**
 * The 1.x `DruxtEntityContextMixin`. It has a `context` prop that a wrapper passes down.
 *
 * 1.x read the parent's context by default. A Vue 3 wrapper does not, so the wrapper must pass the context on.
 */
export const DruxtEntityContextMixin: ComponentOptionsMixin = {
  props: {
    context: { type: Object as PropType<Record<string, unknown>>, default: () => ({}) },
  },
}

type Schema = { id?: string, resourceType?: string, config?: { entityType?: string, bundle?: string, mode?: string, schemaType?: string } } | undefined

/**
 * The 1.x `DruxtEntityMixin`, on top of `druxtEntityProps`.
 *
 * It gives an entity wrapper its `entity`, `fields`, `schema`, `langcode` and `value` props, its `model`, and a
 * `classes` computed from the schema.
 *
 * @example @lang vue
 * <script>
 * import { DruxtEntityMixin } from '@druxt/compat/runtime'
 * export default { mixins: [DruxtEntityMixin] }
 * </script>
 */
export const DruxtEntityMixin: ComponentOptionsMixin = {
  mixins: [DruxtEntityContextMixin, legacyModelMixin(Object as PropType<unknown>)],
  props: { ...druxtEntityProps, langcode },
  computed: {
    classes(this: { schema?: Schema }): string | undefined {
      const schema = this.schema
      return schema ? [schema.id, schema.resourceType, schema.config?.entityType, schema.config?.bundle, schema.config?.mode, schema.config?.schemaType].join(' ') : undefined
    },
  },
}

type Item = { type?: string, id?: string, data?: { type?: string, id?: string } }
type FieldSchema = { settings?: { display?: { view_mode?: string } } } | undefined

/**
 * The 1.x `DruxtFieldMixin`, on top of `druxtFieldProps`.
 *
 * It gives a field wrapper its `schema`, `relationship`, `errors`, `langcode`, `inner`, `wrapper` and `value` props,
 * its `model`, and an `items` computed.
 *
 * `items` is the model as a list. For a relationship, each item has the `type` and `uuid` of the related resource, and
 * the view `mode` from the field's display settings, or `default`.
 */
export const DruxtFieldMixin: ComponentOptionsMixin = {
  mixins: [DruxtEntityContextMixin, legacyModelMixin([Array, String, Boolean, Number, Object] as unknown as PropType<unknown>)],
  props: {
    ...druxtFieldProps,
    inner: { type: Object as PropType<{ component?: string, props?: Record<string, unknown> }>, default: () => ({ component: 'div', props: {} }) },
    wrapper: { type: Object as PropType<{ component?: string, props?: Record<string, unknown> }>, default: () => ({ component: 'div', props: {} }) },
  },
  computed: {
    items(this: { model: unknown, relationship?: boolean, schema?: FieldSchema }): unknown[] {
      const model = this.model
      if (model === undefined || model === null) return []
      if (this.relationship) {
        const data = (model as { data?: Item | Item[] }).data
        const items = Array.isArray(data) ? [...data] : [{ ...data }]
        return items.map((item) => ({
          type: item.type || item.data?.type,
          uuid: item.id || item.data?.id,
          mode: this.schema?.settings?.display?.view_mode || 'default',
        }))
      }
      return Array.isArray(model) ? [...model] : [model]
    },
  },
}
