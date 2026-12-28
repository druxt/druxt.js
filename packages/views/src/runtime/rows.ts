import { h } from 'vue'
import type { Component, ComponentInternalInstance, VNodeChild } from 'vue'
import type { JsonApiResource } from '@druxt/client'
import { ownValue } from '@druxt/core/routes'
import { displayOption } from './display'
import type { DruxtViewConfig, DruxtViewFieldRow, DruxtViewRow } from './types'

/**
 * Reads a component from the registry.
 *
 * It reads as core's own `registered()` does: the instance's local components first, then the app's global ones.
 *
 * It returns the component object, not its name. A caller renders that object with `h()`, and never resolves a name
 * it has not checked.
 *
 * `resolveDynamicComponent()` does not fail cleanly on an unregistered name. Vue warns "Failed to resolve component"
 * in development, and returns the name as a string. That string renders an unknown `<druxtentity>` element where the
 * fallback should be. Deciding and rendering from one registry read cannot take that path.
 *
 * @param instance - The component instance, from `getCurrentInstance()` in setup.
 * @param name - The component's registered name, such as `DruxtEntity`.
 * @returns The component, or undefined when nothing is registered under that name.
 */
export const registeredComponent = (instance: ComponentInternalInstance | null, name: string): Component | undefined => {
  if (!instance) return undefined
  const local = (instance.type as { components?: Record<string, Component> }).components?.[name]
  return local || instance.appContext.components[name]
}

/**
 * Reads the display's row plugin, with Views' inheritance applied.
 *
 * Views names an entity row `entity:<entity type>`, and a fields row `fields`. A display that overrides neither
 * inherits the `default` display's row plugin. That is the common case: a `page` display usually overrides only its
 * path.
 *
 * @param view - The view's configuration entity.
 * @param displayId - The display's machine name.
 * @returns The row plugin, its view mode, and whether it renders fields.
 */
export const viewRow = (view: DruxtViewConfig | undefined, displayId: string): DruxtViewRow => {
  const row = displayOption<{ type?: string, options?: { view_mode?: string } }>(view, displayId, 'row')
  return {
    type: row?.type,
    // `default` when the plugin names no view mode. Drupal falls back to it too.
    viewMode: row?.options?.view_mode || 'default',
    fields: row?.type === 'fields',
  }
}

/**
 * Lists the fields a fields row renders, in the display's order.
 *
 * Three rules apply. A naive read gets each of them wrong.
 *
 * - **The object order of `display_options.fields` is authoritative.** Views stores the handler order as the
 *   object's order, and the Rearrange dialog rewrites it. A field handler carries no weight of its own.
 *   `style.options.columns` is only the table style's grouping, and never reorders a row.
 * - **A field with `exclude: true` produces no output.** It exists only so that another field's rewrite can
 *   reference it.
 * - **The list inherits from the `default` display.** The row plugin and the pager follow the same rule.
 *
 * The field rendered is the handler's `field`, not its key. A display may list one field twice, as `title` and
 * `title_1`, to render it through two formatters. Both handlers name the same field.
 *
 * @param view - The view's configuration entity.
 * @param displayId - The display's machine name.
 * @returns One entry for each rendered field, in the display's order.
 */
export const viewFieldRows = (view: DruxtViewConfig | undefined, displayId: string): DruxtViewFieldRow[] => {
  const fields = displayOption<Record<string, {
    field?: string
    type?: string
    settings?: Record<string, unknown>
    label?: string
    exclude?: boolean
  }>>(view, displayId, 'fields') || {}

  return Object.entries(fields)
    .filter(([, handler]) => !handler?.exclude)
    .map(([id, handler]) => ({
      id,
      field: handler?.field || id,
      display: {
        type: handler?.type,
        settings: handler?.settings,
        // Views stores a field's label as a string, and an empty string means no label. It has no separate display
        // toggle. So a non-empty label passes through, and an empty or absent one becomes `false`, which means
        // hidden. `element_label_colon` is not carried, because it is presentation that the wrapper owns.
        label: typeof handler?.label === 'string' && handler.label !== '' ? handler.label : false,
      },
    }))
}

/**
 * Reads a field's value straight from the row resource.
 *
 * It is used for a fields row rendered without `@druxt/entity`.
 *
 * Only a primitive renders. A structured field, such as a text field with a format, or a reference, is a formatter's
 * work, and a formatter is what `DruxtField` brings. Anything else renders nothing, never a stringified object.
 *
 * @param resource - The row resource.
 * @param field - The field's machine name.
 * @returns The value as a string, or undefined when it is not a primitive.
 */
const rawValue = (resource: JsonApiResource, field: string): string | undefined => {
  const value = (resource.attributes as Record<string, unknown> | undefined)?.[field]
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return String(value)
  return undefined
}

// The field an entity type keeps its own numeric ID in. Drupal's JSON:API has it as `drupal_internal__<field>`.
const ID_FIELDS: Record<string, string> = { node: 'nid', taxonomy_term: 'tid', user: 'uid', media: 'mid', file: 'fid' }

/**
 * Gets the name JSON:API gives a handler's field in a row.
 *
 * A view names an ID handler by Drupal's field, such as `nid`, and the row has it as `drupal_internal__nid`. The name
 * is changed only for the entity type whose ID it is: the `uid` of a node is its author.
 *
 * A bundle handler is `type`, which is a JSON:API resource's own key. The row has the bundle's reference under the
 * entity type's name: `node_type` for a node.
 *
 * A row that has the field under Drupal's name, as a site can configure, keeps it.
 *
 * @param resource - The row resource.
 * @param field - The handler's field.
 * @returns The field's name in the row.
 */
const rowField = (resource: JsonApiResource, field: string): string => {
  const entityType = resource.type.split('--')[0]!
  const name = field === 'type' ? `${entityType}_type` : ownValue(ID_FIELDS, entityType) === field ? `drupal_internal__${field}` : field
  return Object.hasOwn({ ...resource.attributes, ...resource.relationships }, field) ? field : name
}

/** What `renderRows()` takes: everything the default row output renders from. */
export interface DruxtViewRowsContext {
  /** The DruxtView instance, for the registry read. */
  instance: ComponentInternalInstance | null
  /** The view's configuration entity. */
  view?: DruxtViewConfig
  /** The display's machine name. */
  displayId: string
  /** The rows, as JSON:API resources. */
  resources: JsonApiResource[]
  /** The URL's language. Every row is rendered under it. */
  langcode?: string
  /** What the wrapper wrote on the slot, such as a class. Each row or field gets it. */
  attrs?: Record<string, unknown>
}

/**
 * Renders the rows as the display says to render them.
 *
 * - An entity row renders each row through `DruxtEntity`, in the display's row view mode.
 * - A fields row renders each listed field through `DruxtField`, with the view's own formatter.
 *
 * Both components come from `@druxt/entity`, which this package never imports. It reads the registry. So a view
 * renders its rows when entity is installed, and hands them to a wrapper when it is not. Installing entity later is
 * a rebuild, which runs setup again.
 *
 * The props of each row:
 *
 * - An entity row gets four: `type`, `uuid`, `mode` and `langcode`.
 * - A fields row gets `type`, `uuid`, `field`, `display` and `langcode`. It gets no `mode` at all, because a fields
 *   row has no view mode and its formatter is in the view. The `field` of an ID or a bundle handler is the name
 *   JSON:API gives it, such as `drupal_internal__nid` or `node_type`.
 * - The attributes on a wrapper's slot go to each `DruxtEntity` or `DruxtField` too, as on 1.x.
 *
 * `langcode` is the URL's language, never the row resource's own. A row's langcode is the default language, so
 * passing it loads the wrong translation. A field needs the URL's language too. Without it, the field would read the
 * store under the route's language, while the view seeded the rows under its own.
 *
 * @param ctx - The instance, the view configuration, the display, the rows, the language and the slot's attributes.
 * @returns The rows' vnodes, or undefined when there is nothing to render.
 */
export const renderRows = (ctx: DruxtViewRowsContext): VNodeChild => {
  const { instance, view, displayId, resources, langcode, attrs } = ctx
  if (!resources.length) return undefined

  const row = viewRow(view, displayId)

  if (row.fields) {
    const field = registeredComponent(instance, 'DruxtField')
    const fields = viewFieldRows(view, displayId)
    if (!fields.length) return undefined
    return resources.map((resource) => fields.map((one) => (field
      ? h(field, { ...attrs, key: `${resource.id}:${one.id}`, type: resource.type, uuid: resource.id, field: rowField(resource, one.field), display: one.display, langcode })
      : rawValue(resource, rowField(resource, one.field)))))
  }

  // No DruxtEntity is registered. The rows reach the wrapper as `resources` either way, so a consumer renders them
  // itself. That is a supported mode, not a fault, so nothing is warned here.
  //
  // A view that resolves no wrapper *and* renders nothing is one case of a module that renders nothing and warns
  // nowhere. That belongs to core's wrapper resolution, not to a row plugin.
  const entity = registeredComponent(instance, 'DruxtEntity')
  if (!entity) return undefined

  return resources.map((resource) => h(entity, {
    ...attrs,
    key: resource.id,
    type: resource.type,
    uuid: resource.id,
    mode: row.viewMode,
    langcode,
  }))
}
