import { defineComponent } from 'vue'
import type { PropType } from 'vue'
import { entityAnchors } from '@druxt/core/anchors'
import { druxtModuleEmits, druxtModuleProps, useDruxtAnchors, useDruxtClasses, useDruxtModule } from '@druxt/core/runtime'
import type { DruxtModuleContract } from '@druxt/core/runtime'
import { entityContract } from '../contract'
import { withEditControls } from '../utils/editing'
import type { DruxtEntitySettings } from '../types'

/**
 * The DruxtEntity component renders a Drupal entity by its display schema.
 *
 * It loads the display's schema and the entity, under the URL's language prefix. Then it renders the most specific
 * wrapper component, or each field in the display's order through DruxtField.
 *
 * - A v-model value renders without a request. When the parent stops giving one, the entity is loaded by its `uuid`.
 * - An entity Drupal denies or does not have renders the module's error.
 * - A resource type with no schema, such as `file--file`, renders nothing of its own. Its wrapper or template renders
 *   it.
 *
 * In the `full` view mode, the default output renders the entity's label above its fields, as
 * `<h1 class="druxt-entity__label">`. The label is left out when:
 *
 * - The display shows the label.
 * - The entity is nested in another entity's field.
 * - Another component, such as the page title block, holds the page's title through `useDruxtPageTitle()`.
 *
 * The entity claims the page's title when it renders the `h1`:
 *
 * - When the route names an entity, only that entity claims it.
 * - On a route that names none, or with no router, the first full entity claims it. It does not when its `pageTitle`
 *   prop is `false`, as block content passes.
 *
 * A display shows the label through the label field, or through any field whose formatter is in
 * `druxt.entity.labelFormatters`, such as `title_value_field_formatter`.
 *
 * The label is the entity type's label key, such as a node's `title`, a term's `name` or a user's `display_name`.
 *
 * A site whose layout renders the page title sets `druxt.entity.label: false`, or the `settings` prop's
 * `label: false` for one entity.
 *
 * In any other view mode, such as `teaser`, a node's or a term's label renders as `<h2 class="druxt-entity__label">`
 * holding a link to the entity's path. Drupal's templates print it that way outside a page. The same setting turns
 * it off.
 *
 * The author and the date are not rendered. Drupal adds them outside the display, so the schema does not carry them.
 * A wrapper renders them from `entity`.
 *
 * A template ref to the component has `dirty`, which says whether the entity holds unsaved edits. It is `false` for
 * an entity given through v-model, whose edits are the parent's.
 *
 * The wrapper's root carries `druxt-entity`, with `druxt-entity--<mode>` and `druxt-entity--<type>` in kebab case,
 * such as `druxt-entity--teaser` and `druxt-entity--node--recipe`.
 *
 * - A wrapper component with one root element receives them as attributes.
 * - Without a wrapper, they go on a `<div>`.
 * - An entity that renders no children, such as a type with no schema, renders no `<div>`.
 * - An entity whose fields each render nothing still renders the `<div>`, around their comment anchors.
 * - A template in the default slot renders in place of a wrapper, so it receives none.
 *
 * A wrapper with several root elements gets no fallthrough attributes, and Vue warns about them. Such a wrapper sets
 * `inheritAttrs: false` and binds `$attrs.class` on the element that should carry the classes.
 *
 * @example <caption>A wrapper with several roots, putting the classes on one</caption> @lang vue
 * <script setup lang="ts">
 * defineOptions({ inheritAttrs: false })
 * defineProps(druxtEntityProps)
 * </script>
 *
 * <template>
 *   <h2 :class="$attrs.class">
 *     <slot name="title" />
 *   </h2>
 *   <slot name="body" />
 * </template>
 *
 * @slot default { entity, fields, schema, langcode, modelValue } - Every field in the display's order, or the template used in place of a wrapper component. A template receives the wrapper's props.
 * @slot [field] - One slot per field in the display, named by its id, such as `body`, rendering DruxtField with the field's schema, value and errors.
 *
 * @see https://druxtjs.org/modules/entity
 *
 * @example @lang vue
 * <DruxtEntity type="node--article" :uuid="uuid" mode="teaser" />
 *
 * @example <caption>Render the result of the model, bypasses Drupal backend</caption> @lang vue
 * <DruxtEntity v-model="entity" type="node--article" />
 *
 * @example <caption>DruxtEntity wrapper component boilerplate</caption> @lang vue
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
 *
 * @example <caption>DruxtEntity default slot (template injection)</caption> @lang vue
 * <DruxtEntity type="node--article" :uuid="uuid">
 *   <template #default="{ entity }">
 *     <DruxtDebug :json="entity" />
 *   </template>
 * </DruxtEntity>
 */
export default defineComponent({
  name: 'DruxtEntity',

  props: {
    ...druxtModuleProps,
    /**
     * The JSON:API resource type.
     *
     * @example @lang vue
     * <DruxtEntity type="node--page" :uuid="uuid" />
     */
    type: { type: String, required: true },
    /** The entity's UUID. Without one, a view needs a v-model value. */
    uuid: { type: String, default: undefined },
    /** The Drupal display mode, such as `teaser`. A mode with no display uses `default`. */
    mode: { type: String, default: 'default' },
    /**
     * The Drupal display schema type, `view` or `form`. `view` when not set.
     *
     * An edit made in one stays when the type changes, so a flip to `view` previews the unsaved edits.
     */
    schemaType: { type: String, default: undefined },
    /**
     * Settings merged over `druxt.entity` and the wrapper's `druxt` settings.
     *
     * @example @lang vue
     * <DruxtEntity type="node--page" :uuid="uuid" :settings="{ query: { include: ['uid'] } }" />
     */
    settings: { type: Object as PropType<Partial<DruxtEntitySettings>>, default: undefined },
    /**
     * Whether a full view claims the page's title.
     *
     * - Unset: the route's entity claims it. On a route that names no entity, the first full entity does.
     * - `false`: it never claims it, as block content passes.
     * - `true`: it always claims it, such as for an entity a page renders by path on a route that names another.
     *
     * @example @lang vue
     * <DruxtEntity type="block_content--basic" :uuid="uuid" mode="full" :page-title="false" />
     */
    pageTitle: { type: Boolean, default: undefined },
    /**
     * Whether the headings in the entity's text get ids. It is for an entity other than the route's, which gets them
     * anyway.
     *
     * Each id then starts with the first part of the entity's uuid, such as `e1e1e1e1-method`. So two entities on a
     * page never share one.
     */
    headingIds: { type: Boolean, default: false },
    /**
     * Whether the entity is being edited.
     *
     * Its output then starts with DruxtEditControls, where an editing module renders its controls. A wrapper gets an
     * `editControls` slot to place them itself.
     *
     * Rendering the form display in place of the view display, with the same v-model, comes in 2.1.0.
     *
     * @example @lang vue
     * <DruxtEntity v-model="entity" type="node--page" :uuid="uuid" mode="full" :editing="editing" />
     */
    editing: { type: Boolean, default: false },
  },

  // Spread into a new array, because Vue types `emits` as a mutable array.
  emits: [...druxtModuleEmits],

  setup: (props, { expose }) => {
    const classes = useDruxtClasses()
    const anchors = useDruxtAnchors()
    const contract = entityContract({ props })
    // What a template ref reads: `dirty`, for a page's unsaved changes notice, as in 1.x.
    expose({ dirty: contract.dirty })
    const editable = withEditControls(contract, {
      editing: () => props.editing,
      target: () => {
        const entity = contract.model.value
        const langcode = entity.attributes?.langcode
        return { type: entity.type || props.type, id: entity.id, ...(typeof langcode === 'string' ? { langcode } : {}) }
      },
      module: 'DruxtEntity',
    })
    /**
     * The hooks DruxtEntity gives `useDruxtModule()`: `entityContract()`'s, with the edit controls, and the entity's
     * classes and anchors on the wrapper's root.
     */
    const module: DruxtModuleContract = {
      ...editable,
      wrapperAttrs: () => {
        const names = classes({ element: 'entity', type: props.type, mode: props.mode })
        const entity = contract.model.value
        const langcode = entity.attributes?.langcode
        return {
          ...(names.length ? { class: names } : {}),
          ...(anchors.enabled ? entityAnchors(entity.type || props.type, entity.id, typeof langcode === 'string' ? langcode : undefined) : {}),
        }
      },
    }

    return useDruxtModule(props, module)
  },
})
