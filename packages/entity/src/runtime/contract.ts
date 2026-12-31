import { computed, getCurrentInstance, h, inject, provide, ref, resolveDynamicComponent, shallowRef, toRaw, useId, watch } from 'vue'
import type { Component, ComputedRef, InjectionKey, Ref } from 'vue'
import { createDefu } from 'defu'
import { NuxtLink } from '#components'
import { createError, useNuxtApp } from '#imports'
import type { JsonApiError } from '@druxt/client'
import { resolveEntityFields } from '@druxt/core/fields'
import type { DruxtWrapperFields } from '@druxt/core/fields'
import { getModuleComponents, useDruxtAnchors, useDruxtClasses, useDruxtDevtools, useDruxtPageTitle } from '@druxt/core/runtime'
import type { DruxtModuleContext, DruxtModuleContract, DruxtModuleProps, DruxtModuleRun } from '@druxt/core/runtime'
import { getDruxtStores } from '@druxt/core/registry'
import { ownValue } from '@druxt/core/routes'
import { useDruxtSettings, useDruxtStaticBuild } from '@druxt/core/settings'
import { flushGeneration, useDruxtStore } from '@druxt/core/store'
import type { DruxtModuleSettings, DruxtSlots } from '@druxt/core/types'
import { useDruxtSchemaStore } from '@druxt/schema/runtime'
import type { Schema } from '@druxt/schema/types'
import type { DruxtEntityField, DruxtEntityModel, DruxtEntityQuerySettings, DruxtEntitySettings } from './types'
import { DRUXT_LABEL_FORMATTERS, labelKeyFor } from './field'
import { buildFields } from './fields'
import { useRouteEntityTest } from './utils/route-entity'
import { entityHeadings, headingDisplays, headingSubtree, treeHeadings } from './utils/headings'
import type { DruxtEntityHeadings, DruxtHeadingEntry, DruxtHeadingTree } from './utils/headings'
import { entityPath, localPath } from './utils/items'
import { displayInclude } from './utils/include'
import { getQuery, isEmpty } from './query'

/** The props `entityContract()` reads. They are DruxtEntity's, and DruxtEntityForm shares them. */
export interface DruxtEntityContractProps extends DruxtModuleProps {
  type: string
  uuid?: string
  mode: string
  schemaType?: string
  settings?: Partial<DruxtEntitySettings>
  /** `true` claims the page's title even when the view is not the route's entity. `false` never claims it. */
  pageTitle?: boolean
  /** Whether an entity other than the route's gives its headings ids, each with a prefix from its uuid. */
  headingIds?: boolean
}

/** What `entityContract()` takes. */
export interface EntityContractOptions {
  /** The module's props. */
  props: DruxtEntityContractProps
  /** The schema type when the `schemaType` prop is not set: `view` for DruxtEntity, `form` for DruxtEntityForm. */
  schemaType?: string
  /** JSON:API errors to match to the fields, such as a form's failed save. */
  errors?: () => JsonApiError[] | undefined
}

/**
 * What the payload holds for a module's entity.
 *
 * - A loaded entity is held by reference: its type, id, language prefix and the included resources. The core store
 *   holds the entity itself.
 * - A given entity, or a form's, is held as a copy, because the store does not hold its edits.
 * - A prerender holds the copy too, because a prerendered page's own payload carries no store.
 */
export interface DruxtEntityHeld {
  type?: string
  id?: string
  prefix?: string
  /** The fields the server's render had: the attribute names, and the relationship names or null for none. */
  fields?: DruxtHeldFields
  /** The included resources, as `[type, id, fields]`. */
  included?: Array<[string, string, DruxtHeldFields]>
  /** The entity itself, when the store does not hold it. */
  copy?: DruxtEntityModel
  /** What Drupal denied in the entity's request. It is held beside a copy, because the store holds it otherwise. */
  omitted?: Array<{ type: string, id?: string }>
}

/** A resource's fields as a render had them: its attribute names, and its relationship names or null for none. */
export type DruxtHeldFields = [string[], string[] | null]

/**
 * What the payload holds for a module's schema.
 *
 * It holds the display's schema id and language prefix, because the schema store holds the schema itself. `fields` is
 * the id of the display whose fields the module renders, when that is another display, as for a Layout Builder
 * fallback.
 */
export interface DruxtEntityDisplayHeld {
  id: string
  prefix: string
  fields?: string
  /** The schema itself, on a prerender, whose own payload carries no store. */
  copy?: Schema
}

/** The entity contract, with its model and schema typed, so a module built on it can read them. */
export interface DruxtEntityContract extends DruxtModuleContract {
  /** The entity, as the module renders it. */
  model: Ref<DruxtEntityModel>
  /** The display's schema, or undefined when the resource type has none. */
  schema: Ref<Schema | undefined>
  /** Why the module renders other than its display's schema, or null when it renders it. */
  notice: Ref<DruxtEntitySchemaNotice | null>
  /**
   * Whether the entity holds unsaved edits: its fields differ from the entity as it was loaded or last set from the
   * store. It is `false` for an entity the parent gives, whose edits are the parent's.
   */
  dirty: ComputedRef<boolean>
  /**
   * Reads the entity again, as after a cache clear. A form otherwise keeps its model while its type, uuid and
   * language stay the same. This read replaces the model, and the form puts its draft's edits back on it.
   */
  reread: (ctx: DruxtModuleContext) => Promise<void>
  /** Whether the model is being set to the entity Drupal answered. A form then knows the change is not an edit. */
  settingLoaded: () => boolean
  /** What the payload holds: the entity and the schema by reference, the notice, and the heading subtree's order. */
  state: {
    entity: Ref<DruxtEntityHeld | null>
    display: Ref<DruxtEntityDisplayHeld | null>
    notice: Ref<DruxtEntitySchemaNotice | null>
    headings: Ref<DruxtHeldHeadings | null>
  }
  /**
   * Sets the entity as this module's own: on the model, and on the module's v-model. The module does not read it back
   * as a given entity.
   *
   * DruxtEntityForm sets a saved entity with it.
   */
  commit: (ctx: DruxtModuleContext, entity: DruxtEntityModel) => void
}

/**
 * The entity a DruxtField belongs to. DruxtEntity and DruxtEntityForm provide it to their fields.
 *
 * It is for a formatter that links to the entity, such as `string` with `link_to_entity`.
 */
export const DRUXT_FIELD_ENTITY: InjectionKey<ComputedRef<DruxtEntityModel>> = Symbol.for('druxt.entity.field-entity')

/**
 * The entity's headings, and each text item's HTML with their ids, for the fields inside the entity.
 *
 * With it, a field renders the ids the entity's headings list names.
 */
export const DRUXT_ENTITY_HEADINGS: InjectionKey<ComputedRef<DruxtEntityHeadings>> = Symbol.for('druxt.entity.headings')

/**
 * The heading subtree an entity renders in.
 *
 * The root of a subtree is the route's entity, or an entity with the `headingIds` prop. The root walks the entities
 * rendered inside it, and gives their headings ids from one counter. An entity inside reads its own ids from the
 * subtree.
 *
 * It is undefined where the subtree's root adds no ids.
 */
export const DRUXT_HEADING_SCOPE: InjectionKey<ComputedRef<DruxtHeadingTree | undefined>> = Symbol.for('druxt.entity.heading-scope')

/** What the payload holds of an entity's heading subtree: the language and the entities in document order. */
export interface DruxtHeldHeadings {
  lang: string
  /** The URL prefix the schema store keeps the language's schemas under, when it is not `lang`. */
  prefix?: string
  entries: DruxtHeadingEntry[]
  /** The nested entities' displays by schema id, on a prerender, whose own payload carries no schema store. */
  displays?: Record<string, Schema>
}

/**
 * The URL prefix the schema store keeps a module's language's schemas under.
 *
 * A site can serve a language under a prefix that is not its langcode, such as `spanish` for `es`. A module without a
 * language reads the default language's schemas, under its prefix, which is empty on most sites.
 *
 * @param ctx - The module's context, with its language and its client.
 * @returns The prefix, or `''` for the language served with none.
 */
const schemaPrefix = (ctx: DruxtModuleContext): string => ctx.client.urlPrefix(ctx.lang.value)

/**
 * What Drupal denied in the request an entity's resources arrived in, for the entities nested in it.
 *
 * A referenced entity included at depth reads its own references' denials from its ancestor's document.
 */
const DRUXT_OMITTED: InjectionKey<() => Array<{ type: string, id?: string }>> = Symbol.for('druxt.entity.omitted')

// The status text a failed request gets. With it, neither the response's own text nor a URL reaches the page or a
// note.
const STATUS_TEXT: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  406: 'Not Acceptable',
  408: 'Request Timeout',
  409: 'Conflict',
  410: 'Gone',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  501: 'Not Implemented',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
  504: 'Gateway Timeout',
}

/**
 * Gets the text a failed request shows.
 *
 * It is the status text this module keeps for the status code. So neither the response's own text nor the backend URL
 * reaches the page. It is `Request failed` when no response came back, or when the status has no text here.
 *
 * @param failure - The failure.
 * @param failure.statusCode - The HTTP status.
 * @param failure.network - Whether no response came back.
 */
export const failureText = ({ statusCode, network }: { statusCode?: number, network?: boolean }): string =>
  (!network && statusCode && STATUS_TEXT[statusCode]) || 'Request failed'

/**
 * Makes the error a module throws for a failed resource request.
 *
 * It has the status code, with the status text this module keeps for it. So neither the response's own text nor the
 * backend URL reaches the page.
 *
 * @param error - The failure `getResource()` reports.
 * @param error.statusCode - The HTTP status, 500 when no response came back.
 * @param error.network - Whether no response came back.
 */
export const resourceError = ({ statusCode, network }: { statusCode: number, network?: boolean }) =>
  createError({ statusCode, statusMessage: failureText({ statusCode, network }) })

// The entity types whose label links to the entity outside a full view, as Drupal's node and term templates print it.
// Each has the attribute core's path is built from when the entity has no alias.
const TEASER_IDS: Record<string, string> = { node: 'drupal_internal__nid', taxonomy_term: 'drupal_internal__tid' }
const entityTypeOf = (type: string): string => type.split('--')[0]!
// The attribute an entity's core path is built from when it has no alias, by entity type.
const INTERNAL_IDS: Record<string, string> = { ...TEASER_IDS, user: 'drupal_internal__uid', media: 'drupal_internal__mid' }
// The id attribute a table lists for a resource type's entity type. An entity type is a site's own name, and one
// every object inherits a member for, such as `constructor`, is in neither table.
const idOf = (table: Record<string, string>, type: string): string | undefined => ownValue(table, entityTypeOf(type))

/**
 * Why the module renders other than its display's schema.
 *
 * - `schema-excluded`: the display was excluded.
 * - `layout-builder-fallback`: Layout Builder manages the display.
 * - `display-synthesized`: Drupal stores no display, so the schema was built from the bundle's fields.
 */
export interface DruxtEntitySchemaNotice {
  kind: 'schema-excluded' | 'layout-builder-fallback' | 'display-synthesized'
  /** The display's schema id. */
  id: string
}

// The excluded display ids already warned about. Each is warned about once for each process.
const warnedExcluded = new Set<string>()

/** The code development logs for a wrapper's read of a field the request did not fetch. */
const DRUXT_E_FIELD_NOT_FETCHED = 'DRUXT_E04003'

/** The code logged for a request Drupal refused for its includes. */
const DRUXT_E_REJECTED_INCLUDE = 'DRUXT_E04004'

// The refused request shapes already logged. Each is logged once for each process.
const loggedRejections = new Set<string>()

// The include lists Drupal answered 400 for, each with its resource type. Each has an include no display confirms, and
// the read without that include was answered. Later reads of the type leave it out at once. When Drupal refused the
// display's references too, the list has them as well, because the include may not be the one to blame.
//
// They are kept for the process: a server's renders share them, and a page keeps its own until it is reloaded. An entry
// holds a type and field names alone, and which fields a bundle has is the same for every visitor. A cache clear keeps
// them, because each sign-in, sign-out and save clears a cache, and none of those adds a field to a bundle.
const refusedIncludes = new Set<string>()

/** The code development logs for a display the schema filter excluded. */
const DRUXT_E_SCHEMA_EXCLUDED = 'DRUXT_E02001'

/**
 * The development tools' note for a notice.
 *
 * @param notice - The notice.
 */
const noticeNote = ({ kind, id }: DruxtEntitySchemaNotice) => kind === 'schema-excluded'
  ? { kind, title: `Rendered nothing: druxt.schema.filter excluded the ${id} display.`, detail: 'Drupal has the display, but the build generated no schema for it. Add the id, or a pattern matching it, to druxt.schema.filter.' }
  : kind === 'display-synthesized'
    ? { kind, title: `Rendered a synthesized display: Drupal stores no ${id} display, so Druxt built one from the bundle's fields.`, detail: 'Drupal renders such an entity through an implicit default display, each field with its type\'s default formatter. Save the display in Drupal\'s Manage display to choose the fields and formatters.' }
    : { kind, title: `Rendered the default display's fields: Layout Builder manages the ${id} display, and no Layout Builder renderer is installed.`, detail: 'A Layout Builder module for Druxt registers DruxtLayoutBuilder and renders the layout instead.' }

/**
 * Whether a schema's display is one Layout Builder manages.
 *
 * @param schema - The display's schema.
 */
const managedByLayoutBuilder = (schema: Schema): boolean =>
  !!(schema.config.thirdPartySettings?.layout_builder as { enabled?: boolean } | undefined)?.enabled

// Later settings replace an array, as in 1.x's merge. They do not join it.
const mergeSettings = createDefu((target, key, value) => {
  if (Array.isArray(value)) {
    (target as Record<PropertyKey, unknown>)[key] = value
    return true
  }
  return false
})

// DruxtField's standalone props. An embedded field is given its schema, so these are removed from a slot's
// attributes. A wrapper's `v-bind="$props"` would otherwise name an entity, which DruxtField refuses beside a schema.
const STANDALONE_PROPS = new Set(['type', 'uuid', 'field', 'mode', 'display'])
const fieldAttrs = (attrs?: Record<string, unknown>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(attrs || {}).filter(([key]) => !STANDALONE_PROPS.has(key)))

/**
 * Makes the hooks DruxtEntity and DruxtEntityForm share, for `useDruxtModule()`.
 *
 * `fetchConfig` loads the display's schema through the schema store. A resource type with no schema renders with
 * `schema` undefined.
 *
 * `fetchData` loads the entity through the core store, under the URL's language prefix, unless a v-model value gives
 * it.
 *
 * Both are held in `state`. So a hydrated page, and a second instance with the same inputs, render without a request.
 *
 * Call it in `setup`.
 *
 * @param options - The module's props, its default schema type, and the errors to show.
 *
 * @example @lang ts
 * export default defineComponent({
 *   name: 'DruxtEntity',
 *   props: { ...druxtModuleProps, type: { type: String, required: true } },
 *   emits: [...druxtModuleEmits],
 *   setup: (props) => useDruxtModule(props, entityContract({ props })),
 * })
 */
export function entityContract({ props, schemaType: defaultSchemaType = 'view', errors }: EntityContractOptions): DruxtEntityContract {
  // Read in setup, because the stores and the Nuxt app are not reachable after the pipeline's first await.
  const nuxtApp = useNuxtApp()
  const store = useDruxtStore()
  const schemaStore = useDruxtSchemaStore()
  const druxtSettings = useDruxtSettings()
  const staticBuild = useDruxtStaticBuild()
  const classes = useDruxtClasses()
  const devtools = useDruxtDevtools()
  const instance = getCurrentInstance()
  // Whether the module renders through its default slot, as a reference label, an image or a file renders its target.
  // The module then reads its entity for the slot and never renders the display. So a display the filter excluded
  // does not apply to it.
  const slotted = !!instance?.slots.default
  // Whether a component is registered by name, as the module's own or the app's. The pipeline resolves its wrapper
  // the same way.
  const registered = (name: string): boolean => !!((instance?.type as { components?: Record<string, unknown> } | undefined)?.components?.[name] || instance?.appContext.components[name])
  // Whether a Layout Builder renderer is installed: a `DruxtLayoutBuilder` component, the module's own or the app's.
  const layoutRenderer = !!((instance?.type as { components?: Record<string, unknown> } | undefined)?.components?.DruxtLayoutBuilder || instance?.appContext.components.DruxtLayoutBuilder)

  const blank = (): DruxtEntityModel => ({ attributes: {}, relationships: {}, type: props.type })
  /** The entity. */
  const model = ref<DruxtEntityModel>(blank()) as Ref<DruxtEntityModel>
  /** The display's schema. */
  const schema = ref<Schema | undefined>()
  /** Why the module renders other than its display's schema, for the development tools. */
  const notice = ref<DruxtEntitySchemaNotice | null>(null)
  /** What the payload holds of the entity and the schema. They are references into the stores, so neither is copied. */
  const held = ref<DruxtEntityHeld | null>(null)
  const display = ref<DruxtEntityDisplayHeld | null>(null)
  // The schema ids last loaded, and whether the model is the store's loaded entity. Both decide what the payload
  // holds.
  let loadedSchema: { id: string, prefix: string, fields?: string } | undefined
  let fromStore = false
  // Whether Drupal refused the last read of the entity.
  let refused = false
  // Shows the notice on the module in the development tools, or clears the last one.
  let noted: DruxtEntitySchemaNotice['kind'] | undefined
  const showNotice = (ctx: DruxtModuleContext) => {
    if (noted && noted !== notice.value?.kind) devtools.removeNote(ctx, noted)
    noted = notice.value?.kind
    if (notice.value) devtools.note(ctx, noticeNote(notice.value))
  }

  const schemaTypeOf = () => props.schemaType || defaultSchemaType
  // An entity rendered inside another's field, such as a referenced entity in the full view mode, is not the page's
  // entity, so it renders no title. This is read before this entity provides its own.
  const nested = !!inject(DRUXT_FIELD_ENTITY, undefined)
  provide(DRUXT_FIELD_ENTITY, computed(() => model.value))
  // The headings of a view's text fields.
  //
  // The route's own entity, or an entity with the `headingIds` prop, is the root of a heading subtree. It walks the
  // entities rendered inside it once, in the pipeline, and keeps their order in the payload. The server and the
  // browser compute the same ids from that order and the stores.
  //
  // - The route's subtree gets plain ids from one counter.
  // - The ids of any other root start with the first part of its uuid, so two roots on a page never share an id.
  // - An entity inside a subtree takes its ids from it, and the root lists every heading.
  // - Every entity provides its tree, which is undefined when it adds no ids. An entity inside such an ancestor can
  //   still root a subtree of its own.
  const isRouteEntity = useRouteEntityTest()
  const scope = inject(DRUXT_HEADING_SCOPE, undefined)
  const inherited = () => !!scope?.value
  const heldHeadings = ref<DruxtHeldHeadings | null>(null)
  const entitySettingsNow = () => ({ ...(druxtSettings.entity as Partial<DruxtEntitySettings> | undefined), ...props.settings })
  /**
   * Walks the subtree this entity would root, and keeps the order for the payload. Only a view outside any active
   * subtree is walked.
   *
   * Whether it adds ids is decided when it renders, from the route and its `headingIds` prop. So the module's data
   * identity does not depend on them.
   *
   * An entity inside another is walked only when it could be a root as it loads: it has the `headingIds` prop, or it
   * is the route's entity. Any other is a field's target that roots no subtree, such as a tag or an image. It walks
   * nothing, and the payload has no order for it.
   *
   * @param ctx - The module context.
   * @param absent - Gets each target that neither the model nor the store has.
   * @param displays - The displays of the plan before, for one the schema store can't read.
   */
  const headingPlan = async (ctx: DruxtModuleContext, absent: Array<{ type: string, id: string }> = [], displays?: Record<string, Schema>): Promise<DruxtHeldHeadings | null> => {
    if (inherited() || schemaTypeOf() !== 'view' || entitySettingsNow().headingIds === false || !model.value.id) return null
    if (scope && !props.headingIds && !isRouteEntity(props.type, props.uuid || model.value.id)) return null
    // The language as the core store keys it, and the prefix the schema store keeps its schemas under: empty for the
    // default.
    const lang = ctx.lang.value || ''
    const prefix = schemaPrefix(ctx)
    const entries = await headingSubtree(model.value, schema.value, {
      find: (type, id) => {
        // The store's copy first: it can be newer than the one the entity arrived with, and it is the one rendered.
        const found = store.peekResource({ type, id, prefix: ctx.lang.value }) ?? model.value.included?.find((item) => item.type === type && item.id === id)
        if (!found) absent.push({ type, id })
        return found
      },
      read: (resourceType, mode) => schemaStore.get({ resourceType, mode, schemaType: 'view', prefix }).catch(() => undefined)
        .then((display) => display ?? ownValue(displays, `${resourceType}--${mode}--view`)),
    })
    const kept = import.meta.prerender ? headingDisplays(entries, (id) => ownValue(ownValue(schemaStore.schemas, prefix || ''), id)) : displays
    return { lang, ...(prefix !== lang ? { prefix } : {}), entries, ...(kept ? { displays: kept } : {}) }
  }
  // The targets that a plan made after the entity changed did not find. The plan is made again once a target's own
  // component has read it.
  const awaited = shallowRef<Array<{ type: string, id: string }>>([])
  // Counts the plans, so a plan that a newer one overtook is dropped.
  let plans = 0
  const planHeadings = async (ctx: DruxtModuleContext): Promise<void> => {
    const turn = ++plans
    heldHeadings.value = null
    awaited.value = []
    const plan = await headingPlan(ctx)
    if (turn === plans) heldHeadings.value = plan
  }
  // The references of the planned entities can change while the page is open, as when an editor saves the page with
  // another paragraph. The subtree is then planned again. The list stays until the new plan is ready.
  //
  // This runs in the browser only.
  if (import.meta.client) {
    watch(() => {
      const held = heldHeadings.value
      if (!held || inherited()) return undefined
      const prefix = held.lang || undefined
      const references = held.entries.map(({ type, id }, index) => {
        const entity = index === 0 ? model.value : store.peekResource({ type, id, prefix }) ?? model.value.included?.find((item) => item.type === type && item.id === id)
        return Object.entries(entity?.relationships || {}).map(([name, value]) => [name, (value as { data?: unknown } | undefined)?.data])
      })
      return JSON.stringify([references, awaited.value.map(({ type, id }) => !!store.peekResource({ type, id, prefix }))])
    }, async (next, before) => {
      const held = heldHeadings.value
      if (next === undefined || before === undefined || !held || !lastContext) return
      const turn = ++plans
      const absent: Array<{ type: string, id: string }> = []
      const plan = await headingPlan(lastContext, absent, held.displays)
      if (turn !== plans) return
      awaited.value = absent
      if (JSON.stringify(plan?.entries) !== JSON.stringify(held.entries)) heldHeadings.value = plan
    })
  }
  const tree = computed<DruxtHeadingTree | undefined>(() => {
    if (inherited()) return scope!.value
    const held = heldHeadings.value
    if (!held) return undefined
    const onRoute = isRouteEntity(props.type, props.uuid || model.value.id)
    if (!onRoute && !props.headingIds) return undefined
    const prefix = onRoute ? '' : `${String(props.uuid || model.value.id || '').split('-')[0]}-`
    // The schema store's state is read by its own keys alone, as the store reads it. A prefix can be any path segment.
    const byPrefix = ownValue(schemaStore.schemas, held.prefix ?? held.lang)
    const entries = held.entries.flatMap((entry, index) => {
      const entity = index === 0 ? model.value : store.peekResource({ type: entry.type, id: entry.id, prefix: held.lang || undefined }) ?? model.value.included?.find((item) => item.type === entry.type && item.id === entry.id)
      const display = index === 0 ? schema.value : ownValue(byPrefix, entry.schema) ?? ownValue(held.displays, entry.schema)
      return entity && display ? [{ type: entry.type, id: entry.id, parent: entry.parent, field: entry.field, model: entity, schema: display }] : []
    })
    return treeHeadings(entries, { prefix, formatters: entitySettingsNow().formatters })
  })
  provide(DRUXT_HEADING_SCOPE, tree)
  const headings = computed<DruxtEntityHeadings>(() => {
    const entitySettings = entitySettingsNow()
    if (schemaTypeOf() !== 'view' || entitySettings.headingIds === false) return { headings: [], markup: {} }
    const key = `${model.value.type}:${model.value.id}`
    const current = tree.value
    if (current?.markup[key]) {
      return { headings: inherited() ? current.headings.filter((heading) => heading.entity?.type === model.value.type && heading.entity.id === model.value.id) : current.headings, markup: current.markup[key] }
    }
    // The entity is inside a subtree, but the walk did not reach it, such as a target fetched on its own. It takes
    // the subtree's prefix, and no id the subtree gave. Two such entities can still repeat an id between them.
    if (inherited() && current) return entityHeadings(model.value, schema.value, { prefix: current.prefix, formatters: entitySettings.formatters, used: new Set(current.headings.map((heading) => heading.id)) })
    return { headings: [], markup: {} }
  })
  provide(DRUXT_ENTITY_HEADINGS, headings)
  // The denials of the documents this entity and its ancestors arrived in. A nested entity reads them when it builds
  // its fields.
  const inheritedOmitted = inject(DRUXT_OMITTED, () => [])
  let omittedLang: string | undefined
  const allOmitted = () => [...inheritedOmitted(), ...(omittedOf(model.value, omittedLang) || [])]
  provide(DRUXT_OMITTED, allOmitted)

  // The entity this module last set on its v-model, so its own update is not read back as a given entity.
  //
  // A parent that hands back a copy of it, such as a JSON round trip or a structured clone, gives an entity. A uuid
  // change then stops refetching. A bound parent whose own value is a separate deserialized copy does the same, such
  // as useState() restored from the payload.
  let fetched: unknown
  // The model behind each guarded entity a wrapper was handed in development, by that guarded entity.
  const guardedModels = new WeakMap<object, unknown>()
  /**
   * Whether a value is the module's own entity.
   *
   * A wrapper can write the entity it was handed to the model. In development that is the guarded one, which stands
   * for the model it guards.
   */
  const isOwn = (value: object): boolean => {
    const given = toRaw(value)
    return toRaw(guardedModels.get(given) ?? given) === toRaw(fetched)
  }
  // A counter that moves on when the parent sets an entity through v-model. The pipeline then runs again and renders
  // the entity.
  const given = ref(0)
  // Whether a given entity drives the render. Its data is this instance's own, so the key carries the instance's id.
  // So two instances given different entities, or one given and one loading that uuid, never share an entry.
  const owned = ref(!!props.modelValue)
  // Read in setup, so the server and the browser agree on it.
  const id = useId()
  // The entity the model was last loaded, started or restored for, by type, uuid and language. While they stay the
  // same, a form keeps its model, edits included. Another language is another translation: it is loaded, and an edit
  // made in one language is never sent to another.
  let loadedFor: string | undefined
  const identity = () => JSON.stringify([props.type, props.uuid || null, lastContext?.lang.value || null])
  watch(() => props.modelValue, (value) => {
    if (value && !isOwn(value)) {
      owned.value = true
      given.value++
    } else if (!value && owned.value) {
      // The parent stopped giving an entity. The module loads its own by the uuid, as 1.x did with `null` or
      // `undefined`, and follows the store from then on.
      owned.value = false
      // What is on screen is the parent's, not an edit of this module's entity, so the next load replaces it.
      loadedFor = undefined
      pristine.value = undefined
      given.value++
    }
  })

  // The fields of the entity as it was last set from Drupal or the store. A model that differs from it holds edits.
  const pristine = shallowRef<string>()
  const fieldsJson = (entity: { attributes?: unknown, relationships?: unknown }): string => JSON.stringify([entity.attributes, entity.relationships])

  /** Sets the entity, and hands it to the module's v-model. A field's edit leaves the pristine copy as it was. */
  const commit = (ctx: DruxtModuleContext, entity: DruxtEntityModel, edit = false) => {
    model.value = entity
    fetched = entity
    if (!edit) pristine.value = fieldsJson(entity)
    ctx.model.value = entity
  }
  // The module context, kept from the hooks. A refresh from the store uses it outside them.
  let lastContext: DruxtModuleContext | undefined

  /**
   * Gets what Drupal left out of the entity's request as denied.
   *
   * It comes from the document's `meta.omitted`, which the core store keeps with the resource.
   */
  const omittedOf = (entity: DruxtEntityModel, prefix?: string): Array<{ type: string, id?: string }> | undefined => {
    if (!entity.id) return undefined
    const meta = store.peekMeta({ type: entity.type, id: entity.id, prefix }) as { omitted?: { resources?: Array<{ type: string, id?: string }> } } | undefined
    // A prerender's copy holds them itself, because its page's payload carries no store.
    const fromCopy = (held.value?.id ?? held.value?.copy?.id) === entity.id ? held.value?.omitted : undefined
    return meta?.omitted?.resources ?? fromCopy
  }

  /** A resource's fields, as the payload records them. */
  const fieldsOf = (resource: { attributes?: Record<string, unknown>, relationships?: Record<string, unknown> }): DruxtHeldFields =>
    [Object.keys(resource.attributes || {}), resource.relationships ? Object.keys(resource.relationships) : null]

  /** A resource with only the fields the payload records, or as it is without a record. */
  const narrow = <T extends { attributes?: Record<string, unknown>, relationships?: Record<string, unknown> }>(resource: T | undefined, fields?: DruxtHeldFields): T | undefined => {
    if (!resource || !fields) return resource
    const [attributes, relationships] = fields
    // A field is the resource's own. Every object inherits a member for a name such as `constructor`.
    const pick = (values: Record<string, unknown> | undefined, names: string[]) => Object.fromEntries(names.filter((name) => values && name in values && Object.hasOwn(values, name)).map((name) => [name, values![name]]))
    const { relationships: _relationships, ...rest } = resource
    return { ...rest, attributes: pick(resource.attributes, attributes), ...(relationships ? { relationships: pick(resource.relationships, relationships) } : {}) } as T
  }

  /** Whether a stored resource has every attribute and relationship the model has. */
  const hasFieldsOf = (stored: { attributes?: Record<string, unknown>, relationships?: Record<string, unknown> }, current: DruxtEntityModel): boolean =>
    (['attributes', 'relationships'] as const).every((kind) => Object.keys(current[kind] || {}).every((name) => name in (stored[kind] || {}) && Object.hasOwn(stored[kind] || {}, name)))

  // A view's loaded entity follows the store. When an editor's save publishes the saved resource there, the view
  // renders it, narrowed to the fields it already holds.
  //
  // - This runs in the browser only.
  // - It never applies to a given entity, which is the parent's.
  // - A form follows the store itself, because its edits are its draft's.
  if (import.meta.client && schemaTypeOf() === 'view') {
    watch(() => {
      const entity = held.value
      if (schemaTypeOf() !== 'view' || !entity?.type || !entity.id) return undefined
      return store.peekResource({ type: entity.type, id: entity.id, prefix: entity.prefix })
    }, (resource, before) => {
      const current = model.value
      if (!resource || !before || resource === before || !lastContext || current.id !== resource.id) return
      // A copy with fewer fields than the model is not the whole entity, as a collection read with a sparse fieldset
      // stores after a cache clear. The model keeps its content until the store holds every field it has.
      if (!hasFieldsOf(resource, current)) return
      // Unsaved edits win over the store, as they did in 1.x.
      if (pristine.value !== undefined && fieldsJson(current) !== pristine.value) return
      const next = narrow(resource as DruxtEntityModel, fieldsOf(current))!
      const same = fieldsJson(next) === fieldsJson(current)
      // A copy is committed, so editing a field never writes into the store.
      if (!same) commit(lastContext, { ...current, ...JSON.parse(JSON.stringify({ attributes: next.attributes, relationships: next.relationships })) })
    })
  }

  // A flush, such as the one a sign-in or a sign-out makes, empties the store under an entity that is on the page. The
  // entity is then read again as the next visitor, and keeps its content until the answer arrives.
  //
  // - This runs in the browser only.
  // - An entity the parent gave is the parent's, and is left alone.
  // - A form keeps its model here. DruxtEntityForm reads it again itself, with `reread()`, and keeps its draft's edits.
  if (import.meta.client) {
    watch(() => {
      const entity = held.value
      if (!entity?.type || !entity.id) return undefined
      return !!store.peekResource({ type: entity.type, id: entity.id, prefix: entity.prefix })
    }, (stored, was) => {
      if (was && stored === false && lastContext && !owned.value) void lastContext.refresh()
    })
    // An entity Drupal refused has nothing in the store to follow. When the whole store is cleared, as it is after a
    // sign-in, Drupal is asked again.
    watch(() => store.resources, () => {
      if (refused && lastContext && !owned.value) void lastContext.refresh()
    })
  }

  // The denials the fields are built with, as text. The store sets a resource again on every read of it, and text
  // that stays the same leaves the fields, and the render that reads them, as they were.
  const omittedText = computed(() => JSON.stringify([...inheritedOmitted(), ...(omittedOf(model.value, lastContext?.lang.value) || [])]))

  // The last fields built, and what they were built from, so propsData and slots build them once for each render.
  // It is not a computed, because the language comes from the module context, which only the hooks receive.
  //
  // The inputs include each field's value. A parent's reactive entity can change a field in place, and keep the
  // model's identity. A list, or a relationship's `data`, can also be filled or emptied in place, so its members are
  // inputs too, and so is whether each value is empty.
  let memo: { inputs: unknown[], fields: Record<string, DruxtEntityField> | undefined } | undefined
  const contents = (value: unknown): unknown[] => {
    const data = value && typeof value === 'object' && !Array.isArray(value) ? (value as { data?: unknown }).data : undefined
    return [
      value,
      isEmpty(value),
      ...(Array.isArray(value) ? [value.length, ...value] : []),
      ...(Array.isArray(data) ? [data, data.length, ...data] : [data]),
    ]
  }
  const fields = (ctx: DruxtModuleContext): Record<string, DruxtEntityField> | undefined => {
    const values = [model.value.attributes, model.value.relationships].flatMap((group) => group ? Object.entries(group).flatMap(([id, value]) => [id, ...contents(value)]) : [undefined])
    // Read on every call, so a render follows the denials also when the fields come from the memo.
    const inputs = [model.value, schema.value, schemaTypeOf(), errors?.(), ctx.lang.value, omittedText.value, ...values]
    if (memo && inputs.length === memo.inputs.length && inputs.every((input, i) => input === memo!.inputs[i])) return memo.fields
    const [entity, display, schemaType, matched, langcode] = inputs as [DruxtEntityModel, Schema | undefined, string, JsonApiError[] | undefined, string | undefined]
    omittedLang = langcode
    memo = { inputs, fields: buildFields({ model: entity, schema: display, schemaType, errors: matched, langcode, omitted: JSON.parse(omittedText.value) as ReturnType<typeof allOmitted> }) }
    return memo.fields
  }

  // The label a view renders above its fields. It is on unless `druxt.entity.label`, or the settings prop, is `false`.
  //
  // - A full view's label is the page title, which a nested entity leaves out.
  // - In any other mode, a node's or a term's label links to the entity, as Drupal's templates print it outside a
  //   page.
  //
  // It is read at render from the settings, not from the pipeline's, so a hydrated page decides as the server did.
  const full = () => props.mode === 'full'
  // A full view's h1 is the page's title, which the page title block may hold. The owner is named by the entity and by
  // this instance, so an entity rendered twice has one h1. The server and the browser agree on both.
  const pageTitle = useDruxtPageTitle()
  const titleOwner = () => `druxt-entity:${props.type}:${props.uuid || ''}:${id}`
  // Which entity claims the page's title:
  //
  // - When the route names an entity, only that entity claims it. So a listing in the full mode never takes the h1.
  // - When the route names none, such as a site's own page or a views page, or with no router at all, the first full
  //   entity claims it.
  // - `pageTitle` overrides both. `false`, as block content passes, never claims it. `true` always does.
  //
  // The router's store is read through core's store registry, so entity needs no router module at runtime.
  const useRouterStore = getDruxtStores().druxtRouter
  const routerStore = useRouterStore ? useRouterStore(nuxtApp.$pinia) as { route?: { entity?: { uuid?: string } } } : undefined
  const isPageEntity = (): boolean => {
    if (props.pageTitle !== undefined) return props.pageTitle
    const uuid = routerStore?.route?.entity?.uuid
    return !uuid || uuid === (props.uuid || model.value.id)
  }
  const labelKey = (): string | undefined => {
    if (schemaTypeOf() !== 'view' || (full() ? nested : !idOf(TEASER_IDS, props.type))) return undefined
    const entitySettings = druxtSettings.entity as Partial<DruxtEntitySettings> | undefined
    const setting = props.settings?.label ?? entitySettings?.label
    if (setting === false) return undefined
    const key = labelKeyFor(props.type, schema.value)
    // The display renders the label itself when it shows the label field, or any field through a formatter that
    // renders the label, such as a title field through `title_value_field_formatter`. No value is compared, because a
    // subtitle can equal the title.
    const formatters = new Set([...DRUXT_LABEL_FORMATTERS, ...(entitySettings?.labelFormatters || []), ...(props.settings?.labelFormatters || [])])
    if (schema.value?.fields.some((field) => field.id === key || (!!field.type && formatters.has(field.type)))) return undefined
    return key
  }
  // What the label needs from the entity: the label, and outside a full view, the path it links to.
  const labelFields = (): string[] => {
    const key = labelKey()
    if (!key) return []
    return full() ? [key] : [key, 'path', idOf(TEASER_IDS, props.type)!]
  }
  const label = (ctx: DruxtModuleContext) => {
    const key = labelKey()
    const text = key ? model.value.attributes?.[key] : undefined
    if (typeof text !== 'string' || !text) return undefined
    const names = classes({ element: 'label', part: 'entity', type: props.type, mode: props.mode })
    const attrs = names.length ? { class: names } : {}
    // The page has one h1. None is rendered while another component, such as the page title block, holds the title.
    if (full()) return isPageEntity() && pageTitle.claim(titleOwner()) ? h('h1', attrs, text) : undefined
    const path = entityPath(model.value)
    return path ? h('h2', attrs, [h(NuxtLink, { to: localPath(path, ctx.lang.value ? ctx.client.urlPrefix(ctx.lang.value) : undefined) }, () => text)]) : undefined
  }

  /**
   * The wrapper component naming options.
   *
   * The mode and schema type come from the schema. So a mode that fell back to `default` names its wrappers from
   * `default`.
   *
   * In a language, each name also has a form with the langcode at its end. That form is tried first.
   *
   * @example <caption>The order, with no langcode</caption> @lang js
   * [
   *   'DruxtEntity[ResourceType][DisplayMode][SchemaType]',
   *   'DruxtEntity[EntityType][DisplayMode][SchemaType]',
   *   'DruxtEntity[ResourceType][DisplayMode]',
   *   'DruxtEntity[EntityType][DisplayMode]',
   *   'DruxtEntity[ResourceType]',
   *   'DruxtEntity[EntityType]',
   *   'DruxtEntity[DisplayMode]',
   * ]
   *
   * @example <caption>Article node, default mode</caption> @lang js
   * [
   *   'DruxtEntityNodeArticleDefaultView',
   *   'DruxtEntityNodeDefaultView',
   *   'DruxtEntityNodeArticleDefault',
   *   'DruxtEntityNodeDefault',
   *   'DruxtEntityNodeArticle',
   *   'DruxtEntityNode',
   *   'DruxtEntityDefault',
   * ]
   */
  const componentOptions = () => {
    const resourceType = schema.value?.resourceType || props.type
    const mode = schema.value?.config.mode || props.mode
    const type = schema.value?.config.schemaType || schemaTypeOf()
    return [
      [resourceType, mode, type],
      [(resourceType || '').split('--')[0], mode, type],
      [mode],
    ]
  }

  // The fields the last request limited the entity to, or undefined for every field, and the wrapper it renders with.
  // Both are for the development safety net.
  let fetchedFields: Set<string> | undefined
  let wrapperName = ''
  const anchors = useDruxtAnchors()

  /**
   * Decides what the request asks for, by `query.schema`, which is `auto` when not set.
   *
   * - `auto` asks a view for the display's fields and every field a wrapper candidate reads, by the build's scan of
   *   the site's components. It asks for every field when a candidate reads fields its source does not name.
   * - `true` asks for the display's fields.
   * - `false`, or a form, asks for every field.
   *
   * Fields the settings name for the entity itself, in `query.fields`, join the display's, and never filter them. With
   * `false`, there is no display's fieldset, and they are the whole fieldset, with the required fields.
   *
   * The label, and a teaser's path, are asked for whenever the fields are limited, because the module renders them.
   */
  const requestedFields = (ctx: DruxtModuleContext, entitySettings: DruxtEntitySettings): { settings: DruxtEntitySettings, required: string[] } => {
    const required = labelFields()
    const mode = entitySettings.query?.schema ?? 'auto'
    const names = getModuleComponents(ctx.name, componentOptions(), ctx.lang.value, registered).map((candidate) => candidate.name)
    wrapperName = names.find((name) => registered(name)) || ctx.name
    if (mode !== 'auto') return { settings: entitySettings, required }
    if (schemaTypeOf() !== 'view' || !schema.value) return { settings: { ...entitySettings, query: { ...entitySettings.query, schema: false } }, required }
    const map = ((nuxtApp as unknown as { $druxtWrapperFields?: Record<string, DruxtWrapperFields> }).$druxtWrapperFields) || {}
    // A registered candidate the build did not scan, such as a component registered at runtime, reads every field.
    const read = names.filter((name) => name in map || registered(name)).map((name): DruxtWrapperFields => map[name] ?? '*')
    // A display component with no field, such as Content Moderation's control or `links`, is not a field of the
    // resource. It is never asked for, because Drupal would never return it, and the entity would never look complete.
    const resolved = resolveEntityFields(schema.value.fields.filter((field) => field.type !== null).map((field) => field.id), read, 'auto')
    // A wrapper reads fields its source does not name, so every field is asked for: the root's own fieldset in
    // `query.fields` is left out, flat or as a map for its type. The included types' maps stay.
    if (!resolved) {
      const given = entitySettings.query?.fields
      const others = Array.isArray(given) && Array.isArray(given[0])
        ? (given as Array<string[] | [string, string[]]>).filter((set) => set.length === 2 && typeof set[0] === 'string' && Array.isArray(set[1]) && set[0] !== props.type)
        : []
      return { settings: { ...entitySettings, query: { ...entitySettings.query, schema: false, fields: others.length ? others : undefined } }, required }
    }
    // What the default output reads beside the fields: the langcode the anchors name, and the path a field links to.
    const links = schema.value.fields.some((field) => !!field.settings?.display?.link_to_entity || field.settings?.display?.image_link === 'content')
    const internal = idOf(INTERNAL_IDS, props.type)
    return {
      settings: { ...entitySettings, query: { ...entitySettings.query, schema: true } },
      required: [...new Set([...required, ...resolved, ...(anchors.enabled ? ['langcode'] : []), ...(links ? ['path', ...(internal ? [internal] : [])] : [])])],
    }
  }

  // The reads development has noted, by wrapper and field, so each warns once.
  const warnedReads = new Set<string>()
  // The guarded entity a wrapper receives in development, by the model it guards.
  const guarded = new WeakMap<object, DruxtEntityModel>()
  /**
   * Gets the entity a wrapper receives.
   *
   * In development, when the request limited its fields, the entity is guarded. Reading an attribute or a
   * relationship the request did not fetch adds a development tools note that names the wrapper, the field and the
   * fix, and warns once.
   *
   * Production hands the plain entity.
   */
  const handed = (ctx: DruxtModuleContext): DruxtEntityModel => {
    const entity = model.value
    const fetched = fetchedFields
    if (!import.meta.dev || !fetched) return entity
    if (guarded.has(entity)) return guarded.get(entity)!
    const guard = <T extends object>(values: T): T => new Proxy(values, {
      get(target, key, receiver) {
        if (typeof key === 'string' && /^[a-z][a-z0-9_]*$/.test(key) && !(key in target) && !fetched.has(key)) {
          const id = `${wrapperName}:${key}`
          const title = `${wrapperName} read ${key}, which the request for ${props.type} did not fetch.`
          const detail = `query.schema limits the request to the display's fields and the fields the build found in your wrappers. Name ${key} in the wrapper's source, add it to query.fields, or set query.schema: false.`
          devtools.note(ctx, { kind: `field-not-fetched:${key}`, title, detail })
          if (!warnedReads.has(id)) {
            warnedReads.add(id)
            console.warn(`[druxt] ${DRUXT_E_FIELD_NOT_FETCHED}: ${title} ${detail}`)
          }
        }
        return Reflect.get(target, key, receiver)
      },
    })
    const wrapped = { ...entity, attributes: guard(entity.attributes || {}), ...(entity.relationships ? { relationships: guard(entity.relationships) } : {}) } as DruxtEntityModel
    guarded.set(entity, wrapped)
    guardedModels.set(wrapped, entity)
    return wrapped
  }

  /**
   * Finds the fields a resource type serves, by the JSON:API index.
   *
   * It gives the fields JSON:API Extras disables, and every field the index lists, when it lists them. Without
   * JSON:API Extras, nothing is known to be disabled and no list is known.
   *
   * The same is true in the browser on a static build that is not `hybrid`. Such a build sends Drupal nothing at run
   * time, so the index is not read.
   */
  const servedFields = async (ctx: DruxtModuleContext, type: string): Promise<{ disabled: Set<string>, listed?: Set<string> }> => {
    if (import.meta.client && staticBuild.enabled && !staticBuild.hybrid) return { disabled: new Set() }
    const entry = await ctx.client.getIndex(type).catch(() => undefined) as { resourceFields?: Record<string, { publicName?: string, disabled?: boolean }> } | undefined
    const fields = Object.entries(entry?.resourceFields || {}).map(([name, field]) => ({ name: field.publicName || name, disabled: !!field.disabled }))
    return { disabled: new Set(fields.filter((field) => field.disabled).map((field) => field.name)), ...(fields.length ? { listed: new Set(fields.map((field) => field.name)) } : {}) }
  }

  /**
   * Sorts the settings' includes by whether this bundle can answer them.
   *
   * A wrapper's `druxt.query.include` applies to every bundle the wrapper matches, so it can name a field this bundle
   * lacks. An include is left out when it names:
   *
   * - A field the index disables.
   * - A field the index does not list, when it lists fields.
   *
   * Without such a list, a configurable field, `field_*`, is unconfirmed when neither the display the entity renders
   * nor the bundle's `default` view and form displays show it. Nothing at run time lists the bundle's other displays,
   * so the field can still exist. A base field, such as `uid`, is taken as confirmed, because the displays do not show
   * every one.
   *
   * In the browser on a static build that is not `hybrid`, an unconfirmed include is left out when the store's copy of
   * the entity lacks it. There is no Drupal to ask.
   *
   * @returns The includes to ask for, `asked`, and those of them a display confirms, `confirmed`.
   */
  const sortIncludes = async (ctx: DruxtModuleContext, include: unknown): Promise<{ asked: string[], confirmed: string[] }> => {
    if (!Array.isArray(include) || !include.length) return { asked: [], confirmed: [] }
    const nameOf = (path: string) => path.split('.')[0]!
    const { disabled, listed } = await servedFields(ctx, props.type)
    const asked = (include as string[]).filter((path) => !disabled.has(nameOf(path)) && (!listed || listed.has(nameOf(path))))
    if (listed) return { asked, confirmed: asked }
    const prefix = schemaPrefix(ctx)
    const displays = (await Promise.all([
      schema.value,
      schemaStore.get({ resourceType: props.type, mode: 'default', schemaType: 'view', prefix }).catch(() => undefined),
      schemaStore.get({ resourceType: props.type, mode: 'default', schemaType: 'form', prefix }).catch(() => undefined),
    ])).filter((display): display is Schema => !!display)
    const shown = new Set(displays.flatMap((display) => display.fields.map((field) => field.id)))
    const confirmed = asked.filter((path) => !nameOf(path).startsWith('field_') || shown.has(nameOf(path)))
    if (import.meta.client && staticBuild.enabled && !staticBuild.hybrid) {
      const held = store.peekResource({ type: props.type, id: props.uuid!, prefix: ctx.lang.value })?.relationships || {}
      return { asked: asked.filter((path) => confirmed.includes(path) || Object.hasOwn(held, nameOf(path))), confirmed }
    }
    return { asked, confirmed }
  }

  /**
   * The error a load ends with when its type or uuid changed while it ran.
   *
   * It is an `AbortError`, which Nuxt's async data reads as a cancelled run. So the run sets neither data nor an
   * error under the key of the entity it read, which another instance may share. The status code lets it through
   * the module's error handling as it is.
   */
  const superseded = (): Error => Object.assign(new DOMException('The entity changed while it loaded.', 'AbortError'), { statusCode: 499 })

  // Whether the next load reads the entity although a form keeps its model, as `reread()` asks after a cache clear.
  let rereading = false
  // Whether the model is being set to the entity Drupal answered.
  let settingLoaded = false

  /** Loads the entity, unless a v-model value gives it. A form with neither starts a new entity. */
  const load = async (ctx: DruxtModuleContext, settings: DruxtModuleSettings, run: DruxtModuleRun): Promise<void> => {
    const fresh = rereading
    rereading = false
    if (!props.type) return
    const value = ctx.model.value as Partial<DruxtEntityModel> | undefined
    if (value && !isOwn(value)) {
      model.value = { ...blank(), ...value }
      loadedFor = identity()
      return
    }
    // A form run again for the same entity, such as for a new mode or settings, keeps the model and the edits in it.
    // A new type or uuid starts afresh. `loadedFor` is set only once the entity is in the model, so a failed load is
    // tried again.
    //
    // So does a form component that shows its view display, and a view whose entity has unsaved edits, as in 1.x. A
    // read that follows a change of schema type, or a cache clear, never replaces them. So a flip between `form` and
    // `view` previews the edits.
    const edited = () => pristine.value !== undefined && fieldsJson(model.value) !== pristine.value
    if (!fresh && loadedFor === identity() && (schemaTypeOf() === 'form' || defaultSchemaType === 'form' || edited())) return
    // A display the schema filter excluded renders nothing, so its entity is not read.
    if (notice.value?.kind === 'schema-excluded') {
      model.value = blank()
      return
    }
    if (!props.uuid) {
      if (schemaTypeOf() === 'view') throw createError({ statusCode: 400, statusMessage: 'DruxtEntity needs a uuid or a modelValue' })
      model.value = blank()
      loadedFor = identity()
      return
    }

    // The entity this run reads. An answer that arrives after the type or the uuid changed is for another entity.
    const asked = identity()
    const prefix = ctx.lang.value
    const entitySettings = settings as unknown as DruxtEntitySettings
    const { asked: askedIncludes, confirmed } = await sortIncludes(ctx, entitySettings.query?.include)
    // A view's references arrive with the entity, as deep as `query.depth`, so each nested entity reads the store.
    const references = schemaTypeOf() === 'view'
      ? await displayInclude(schema.value, {
          depth: entitySettings.query?.depth ?? 2,
          read: (resourceType, mode) => schemaStore.get({ resourceType, mode, schemaType: 'view', prefix: schemaPrefix(ctx) }).catch(() => undefined),
          rootType: props.type,
          disabled: async (type) => (await servedFields(ctx, type)).disabled,
        })
      : undefined
    // Drupal refuses a request as a whole, so a refusal is remembered for the whole list of includes:
    //
    // - For the settings' own list, when the read without the unconfirmed ones succeeds. They are to blame.
    // - With the display's references too, when that read is refused as well. Another list may then have no include
    //   that Drupal refuses.
    const includeKey = JSON.stringify([props.type, askedIncludes])
    const requestKey = JSON.stringify([props.type, askedIncludes, references?.include || []])
    // Whether the request has an include no display confirms, which Drupal may refuse.
    let unconfirmed = askedIncludes.length > confirmed.length && !refusedIncludes.has(includeKey) && !refusedIncludes.has(requestKey)
    const { settings: querySettings, required } = requestedFields(ctx, entitySettings)
    // The entity's own fieldset leaves out a field its resource type does not serve, such as one JSON:API Extras
    // disables, whether the display, a wrapper or the settings name it. Drupal drops such a field from the answer,
    // and the store would ask for it again on every later read.
    const { disabled: unserved } = await servedFields(ctx, props.type)
    const served = (built: ReturnType<typeof getQuery>): ReturnType<typeof getQuery> => {
      const own = ownValue((built.getQueryObject() as { fields?: Record<string, string> }).fields, props.type)?.split(',') || []
      const kept = own.filter((name) => !unserved.has(name))
      if (kept.length && kept.length < own.length) built.addFields(props.type, kept)
      return built
    }
    /** Builds a read's query: the settings with these includes, and the display's references. */
    const plan = (include: string[]): ReturnType<typeof getQuery> => {
      // A label of the entity's own type needs its label fields in the entity's own fieldset.
      const all = [...new Set([...required, ...(references?.rootFields || [])])]
      const query = served(getQuery({ ...querySettings, query: { ...querySettings.query, include } }, schema.value, props.type, all, references))
      // The root's fields when they are limited, with the relationships the store adds. They are for the development
      // safety net, which stays quiet about a field the resource type does not serve: asking for it changes nothing.
      const limited = ownValue((query.getQueryObject() as { fields?: Record<string, string> }).fields, props.type)
      fetchedFields = limited ? new Set([...limited.split(','), ...unserved, ...[...include, ...(references?.include || [])].map((path) => path.split('.')[0]!)]) : undefined
      return query
    }
    let lastQuery = plan(unconfirmed ? askedIncludes : confirmed)
    const read = () => store.getResource({ type: props.type, id: props.uuid!, query: lastQuery, prefix, bypassCache: settings.query?.bypassCache === true })
    const includesOf = (): string | undefined => {
      const { include } = lastQuery.getQueryObject() as { include?: string[] | string }
      return Array.isArray(include) ? include.join(',') : include
    }
    const ask = async (): Promise<Awaited<ReturnType<typeof read>>> => {
      let answer = await read()
      let refusal: string | undefined
      // Drupal refused the request, such as for an include it cannot answer. The refusal is logged, on the server in
      // production too. The read is tried again without the includes no display confirms, then without any, so the
      // entity still renders.
      for (let includes = includesOf(); answer.error?.statusCode === 400 && includes; includes = includesOf()) {
        const shape = JSON.stringify([props.type, includes])
        if ((import.meta.server || import.meta.dev) && !loggedRejections.has(shape)) {
          loggedRejections.add(shape)
          const without = unconfirmed ? askedIncludes.filter((path) => !confirmed.includes(path)).join(',') : 'its includes'
          const log = (nuxtApp.$druxt as { log?: { warn: (...args: unknown[]) => void } } | undefined)?.log
          ;(log?.warn ?? console.warn)(`[druxt] ${DRUXT_E_REJECTED_INCLUDE}: Drupal answered 400 for ${props.type} with include=${includes}, so it was read again without ${without}. Check each include names a relationship the bundle serves, such as a wrapper's druxt.query.include.`)
        }
        if (unconfirmed) {
          unconfirmed = false
          refusal = includeKey
          lastQuery = plan(confirmed)
        } else {
          if (refusal) refusal = requestKey
          lastQuery = served(getQuery({ ...querySettings, query: { ...querySettings.query, include: [] } }, schema.value, props.type, required))
          fetchedFields = undefined
        }
        answer = await read()
      }
      // Remembered only when the entity was then read: a 400 with some other cause says nothing about the includes.
      if (refusal && !answer.error && identity() === asked) refusedIncludes.add(refusal)
      return answer
    }
    // Read before the request, to tell afterwards whether a cache clear overtook it.
    let since = flushGeneration(store)
    let result = await ask()
    // A cache clear overtook the read. The store kept none of the answer, which may be from before the clear, such as
    // a signed-in copy after a sign-out, or a refusal after a sign-in. The entity is read once more, as 1.x read it.
    // The store then holds it, or answers with a newer copy stored meanwhile, and the entity follows the store from
    // there. A clear can overtake that read too, so there is one more read for each.
    while (since !== flushGeneration(store) && identity() === asked && run.current()) {
      since = flushGeneration(store)
      result = await ask()
    }
    // A refused read, with no includes or after the retry, is logged with its status and the request's shape. It is
    // logged on the server in production too, so a page never renders its comment for it without a trace.
    const status = result.error?.statusCode
    if (status && status >= 400 && status < 500 && (import.meta.server || import.meta.dev)) {
      const params = [...new URLSearchParams(lastQuery.getQueryString()).keys()]
      const url = `${prefix ? `/${prefix}` : ''}/jsonapi/${props.type.split('--').join('/')}/{id}${params.length ? `?${params.join('&')}` : ''}`
      const shape = JSON.stringify([status, url])
      if (!loggedRejections.has(shape)) {
        loggedRejections.add(shape)
        const log = (nuxtApp.$druxt as { log?: { warn: (...args: unknown[]) => void } } | undefined)?.log
        ;(log?.warn ?? console.warn)(`[druxt] ${DRUXT_E_REJECTED_INCLUDE}: Drupal answered ${status} for ${url}, so ${props.type} renders nothing.`)
      }
    }
    // The module moved to another entity while this one loaded, so the answer is dropped. The run for the new type
    // or uuid sets the model. So is the answer of a run that a newer one overtook, as when the language or the mode
    // changed, or the parent gave an entity of its own meanwhile: 1.x's `isFetchCurrent()` dropped it too.
    if (identity() !== asked || !run.current()) throw superseded()
    refused = !!result.error
    if (result.error) throw resourceError(result.error)
    // An edit made while the same entity was read again is unsaved too, so the answer does not replace it. The
    // payload still names the store's copy, for another instance that shows the entity.
    if (!fresh && loadedFor === asked && edited()) {
      fromStore = true
      return
    }
    // A copy is committed, so editing a field never writes into the store.
    settingLoaded = true
    try {
      commit(ctx, JSON.parse(JSON.stringify({ ...result.data, included: result.included })))
    } finally {
      settingLoaded = false
    }
    fromStore = true
    loadedFor = identity()
  }

  /** Sets what the payload holds: a loaded view entity and the schema by reference, and anything else as a copy. */
  const hold = (ctx: DruxtModuleContext) => {
    const entity = model.value
    const prerender = !!import.meta.prerender
    const copy = { copy: entity, ...(entity.id ? { omitted: omittedOf(entity, ctx.lang.value) } : {}) }
    held.value = fromStore && schemaTypeOf() === 'view' && entity.id
      ? {
          type: entity.type,
          id: entity.id,
          prefix: ctx.lang.value,
          fields: fieldsOf(entity),
          included: (entity.included || []).map((item) => [item.type, item.id, fieldsOf(item)] as [string, string, DruxtHeldFields]),
          ...(prerender ? copy : {}),
        }
      : copy
    display.value = loadedSchema && schema.value ? { ...loadedSchema, ...(prerender ? { copy: schema.value } : {}) } : null
  }

  /**
   * Sets the model and the schema from what the payload holds.
   *
   * They come from the stores, narrowed to the fields the server's render had, because the store may hold more by
   * then. Else they come from a copy.
   *
   * @returns Whether it missed: the payload names an entity or a display that the stores lack, with no copy to fall
   *   back on. A resource type with no display has none in the payload, so it does not miss.
   */
  const restoreHeld = (): boolean => {
    const entity = held.value
    const resource = entity?.type && entity.id ? store.peekResource({ type: entity.type, id: entity.id, prefix: entity.prefix }) : undefined
    let missed = false
    // An entity with unsaved edits keeps them when the data it shares with another instance is set again, as it is
    // after a cache clear.
    const kept = pristine.value !== undefined && loadedFor === identity() && !!model.value.id && model.value.id === (entity?.id ?? entity?.copy?.id) && fieldsJson(model.value) !== pristine.value
    if (resource && !kept) {
      const included = (entity!.included || [])
        .map(([type, id, fields]) => narrow(store.peekResource({ type, id, prefix: entity!.prefix }), fields))
        .filter((item) => !!item)
      // A copy is set, so editing a field never writes into the store.
      model.value = JSON.parse(JSON.stringify({ ...narrow(resource, entity!.fields), included }))
      pristine.value = fieldsJson(model.value)
    } else if (entity?.copy && !kept) {
      // Every instance of the entity restores the same payload, so each edits a copy of its own. A given entity's data
      // is this instance's alone, and stays the parent's.
      model.value = owned.value ? entity.copy : JSON.parse(JSON.stringify(entity.copy)) as DruxtEntityModel
      // A loaded entity's copy is what Drupal answered, so an edit is told from it. A given one, or a form's, has no
      // type here, and is not followed.
      if (entity.type) pristine.value = fieldsJson(entity.copy)
    } else if (!kept) missed = !!(entity?.type && entity.id)
    const ref = display.value
    if (!ref) {
      schema.value = undefined
      return missed
    }
    const byPrefix = ownValue(schemaStore.schemas, ref.prefix)
    const loaded = ownValue(byPrefix, ref.id)
    const fallback = ref.fields ? ownValue(byPrefix, ref.fields) : undefined
    schema.value = loaded && (!ref.fields || fallback) ? (fallback ? { ...loaded, fields: fallback.fields } : loaded) : ref.copy
    return missed || !schema.value
  }

  return {
    /**
     * Loads the display's schema.
     *
     * - A resource type with none, such as `file--file`, has `schema` undefined.
     * - A mode Drupal has no display for falls back to `default`, as Drupal does.
     * - A display the schema filter excluded does not fall back. It renders nothing. Development warns once for each
     *   display and notes it on the module.
     * - A module that renders through its default slot, as a reference label does, is the exception. It reads its
     *   entity silently.
     * - A view display Layout Builder manages renders the `default` display's fields when no Layout Builder renderer,
     *   a `DruxtLayoutBuilder` component, is installed. Development notes it on the module.
     */
    async fetchConfig(ctx, run) {
      notice.value = null
      // A run that a newer one overtook sets nothing once its read ends: the newer run may be building its request
      // from the schema it read.
      const overtaken = () => !!run && !run.current()
      try {
        // The language's own schema, with Drupal's translated labels and settings, under the prefix the site serves
        // the language at.
        const prefix = schemaPrefix(ctx)
        const loaded = await schemaStore.get({ resourceType: props.type, mode: props.mode, schemaType: schemaTypeOf(), prefix })
        if (overtaken()) return
        schema.value = loaded
        // Keyed as the schema store holds it, by the id asked for. A mode with no display answers that id with
        // `default`'s schema.
        loadedSchema = loaded ? { id: [props.type, props.mode, schemaTypeOf()].join('--'), prefix: prefix || '' } : undefined
        if (loaded && schemaTypeOf() === 'view' && !layoutRenderer && loaded.config.mode !== 'default' && managedByLayoutBuilder(loaded)) {
          const fallback = await schemaStore.get({ resourceType: props.type, mode: 'default', schemaType: 'view', prefix }).catch(() => undefined)
          if (overtaken()) return
          if (fallback) {
            // The display's own id, mode and settings stay, so its wrapper and Layout Builder's signal stay too.
            schema.value = { ...loaded, fields: fallback.fields }
            loadedSchema = { ...loadedSchema!, fields: [props.type, 'default', 'view'].join('--') }
            notice.value = { kind: 'layout-builder-fallback', id: loaded.id }
          }
        }
      } catch (err) {
        const failure = err as { absent?: boolean, excluded?: boolean, id?: string }
        if (!failure.absent && !failure.excluded) throw err
        if (overtaken()) return
        schema.value = undefined
        loadedSchema = undefined
        if (failure.excluded && !slotted) {
          const id = failure.id || `${props.type}--${props.mode}--${schemaTypeOf()}`
          notice.value = { kind: 'schema-excluded', id }
          if (import.meta.dev && !warnedExcluded.has(id)) {
            warnedExcluded.add(id)
            console.warn(`[druxt] ${DRUXT_E_SCHEMA_EXCLUDED}: druxt.schema.filter excluded the ${id} display, so ${props.type} renders nothing in that mode. Drupal has the display, but the build generated no schema for it. Add the id, or a pattern matching it, to druxt.schema.filter.`)
          }
        }
      }
      if (!notice.value && schema.value?.synthesized) notice.value = { kind: 'display-synthesized', id: schema.value.id }
      showNotice(ctx)
    },

    componentOptions,

    /**
     * The settings: `druxt.entity` from the Nuxt config, then the wrapper's `druxt` settings, then the `settings`
     * prop. Each replaces the arrays of the one before.
     *
     * A `bypassCache` function is called with the Nuxt app.
     *
     * @param _ctx - The module context, which the settings do not read.
     * @param wrapperSettings - The wrapper component's `druxt` settings, such as `{ query: { include: ['uid'] } }`.
     */
    settings: (_ctx, wrapperSettings) => {
      const merged = mergeSettings({}, props.settings || {}, wrapperSettings || {}, (druxtSettings.entity as Partial<DruxtEntitySettings> | undefined) || {}) as Partial<DruxtEntitySettings>
      // It has an index signature too, because DruxtModuleSettings types `query` as a record.
      const query: DruxtEntityQuerySettings & Record<string, unknown> = { ...merged.query }
      if (typeof query.bypassCache === 'function') query.bypassCache = !!query.bypassCache(nuxtApp)
      return { ...merged, query }
    },

    /**
     * Loads the entity, unless a v-model value gives it. A form with neither starts a new entity.
     *
     * Then it sets what the payload holds of the entity and its schema.
     *
     * @param ctx - The module context: the language, the client and the model.
     * @param settings - The merged settings, whose `query` names the fields and includes to ask for.
     * @param run - This run of the module, which tells whether a newer one has started.
     */
    async fetchData(ctx, settings, run) {
      lastContext = ctx
      fromStore = false
      await load(ctx, settings, run)
      hold(ctx)
      await planHeadings(ctx)
    },

    /**
     * The wrapper component's props: the entity, its fields and the schema.
     *
     * `mode` is the view mode the entity was asked for. The schema's `config.mode` is the mode of the display found,
     * which is `default` when the asked mode has no display of its own. A wrapper that declares a `mode` prop can tell
     * a routed page from a listed one with it.
     *
     * @param ctx - The module context: the language, the client and the model.
     *
     * @example @lang js
     * {
     *   entity: { type: 'node--page', id: 'd8dfd355-7f2f-4fc3-a149-288e4e293bdd', attributes: {}, relationships: {} },
     *   fields: { body: { id: 'body', errors: [], relationship: false, schema: {}, value: {} } },
     *   schema: { id: 'node--page--default--view', resourceType: 'node--page', fields: [], groups: [], config: {} },
     *   headings: [{ id: 'method', text: 'Method', level: 2, field: 'body' }],
     *   mode: 'full',
     * }
     */
    propsData: (ctx) => ({ entity: handed(ctx), fields: fields(ctx), schema: schema.value, headings: headings.value.headings, mode: props.mode }),

    /**
     * The wrapper component's scoped slots.
     *
     * - One slot per field in the display, which renders DruxtField.
     * - `default`, which renders them all in the display's order. Without a schema, `default` renders nothing.
     *
     * In the `full` view mode, `default` first renders the entity's label as an `<h1 class="druxt-entity__label">`.
     * It does not when:
     *
     * - The display shows the label, through the label field or a formatter in `druxt.entity.labelFormatters`.
     * - `druxt.entity.label` is `false`.
     * - Another component holds the page's title through `useDruxtPageTitle()`.
     *
     * In any other view mode, a node's or a term's label renders as an `<h2 class="druxt-entity__label">` holding a
     * link to the entity's path.
     *
     * @param ctx - The module context: the language, the client and the model.
     *
     * @example <caption>A wrapper rendering the title above the other fields</caption> @lang vue
     * <template>
     *   <article>
     *     <slot name="title" />
     *     <slot name="body" />
     *   </article>
     * </template>
     */
    slots: (ctx) => {
      const slots: DruxtSlots = {}
      const built = fields(ctx)
      if (!built) {
        slots.default = () => []
        return slots
      }

      for (const [id, field] of Object.entries(built)) {
        const update = (value: unknown) => {
          const key = field.relationship ? 'relationships' : 'attributes'
          const values: Record<string, unknown> = { ...model.value[key] }
          // An emptied field is `null`, which a form sends, so Drupal validates it. `undefined` removes the field.
          if (value === undefined) delete values[id]
          else values[id] = value
          // A new object, so the v-model update reaches the parent.
          commit(ctx, { ...model.value, [key]: values }, true)
        }
        slots[id] = (attrs) => h(resolveDynamicComponent('DruxtField') as Component, {
          ...fieldAttrs(attrs),
          key: id,
          schema: field.schema,
          relationship: field.relationship,
          errors: field.errors,
          langcode: field.langcode,
          modelValue: field.value,
          'onUpdate:modelValue': update,
        })
      }
      slots.default = (attrs) => {
        const fieldSlots = Object.keys(built).map((id) => slots[id]!(attrs))
        const title = label(ctx)
        return title ? [title, ...fieldSlots] : fieldSlots
      }
      return slots
    },

    /** What a wrapper created by the development template tool starts with. */
    template: {
      debug: '{ entity, schema }',
      from: '@druxt/entity/runtime',
      props: 'druxtEntityProps',
      composable: { name: 'useDruxtEntity', use: ['classes'] },
      druxt: {
        'query.//fields': ['name', 'path', 'title'],
        'query.//include': [],
        'query.//schema': true,
      },
    },

    /**
     * The entity and its schema by reference, and any notice about the schema. They are sent in the payload.
     *
     * So the browser renders what the server did from the stores, which the payload carries once. Its development
     * tools show the same note.
     */
    state: { entity: held, display, notice, headings: heldHeadings },
    /**
     * Sets a restored loaded entity on the model, as fetchData did on the server, unless the parent gave one.
     *
     * - The entity is recorded as fetched, never as given. So it neither moves the key nor stops a uuid change from
     *   fetching.
     * - It runs on hydration, and in the browser whenever the data is already held, as on a generated site.
     * - A new form's blank entity has no id and was never set on the model, so it is left off here too.
     */
    restore(ctx) {
      lastContext = ctx
      // A miss is an entity or a display the stores lack, with no copy. It answers false, and core reads again. Core
      // does so once for each instance and key, and never for data this instance produced itself. A flush lets it try
      // again.
      const missed = restoreHeld()
      // Decided before `fetched` moves. The model is this module's own when it is empty, or when it is the entity the
      // module last set.
      const own = !ctx.model.value || isOwn(ctx.model.value)
      fetched = model.value
      loadedFor = identity()
      if (own && model.value.id) ctx.model.value = model.value
      showNotice(ctx)
      return missed ? false : undefined
    },
    /**
     * Runs the pipeline again when an input changes, or when the parent sets an entity through v-model.
     *
     * A given entity adds the instance's id, so only loaded entities share data. So does a new entity in a form,
     * which has no uuid. So two blank forms of one type never share an entry.
     */
    watch: () => [props.type, props.uuid, props.mode, props.schemaType, props.settings, given.value, ...(owned.value || (!props.uuid && schemaTypeOf() === 'form') ? [id] : [])],

    commit,
    model,
    schema,
    notice,
    // As 1.x's `dirty`: a parent that gives a value holds the data, so its entity is never dirty.
    dirty: computed(() => (props.modelValue === undefined || props.modelValue === null) && pristine.value !== undefined && fieldsJson(model.value) !== pristine.value),
    reread: (ctx) => {
      rereading = true
      return ctx.refresh()
    },
    settingLoaded: () => settingLoaded,
  }
}
