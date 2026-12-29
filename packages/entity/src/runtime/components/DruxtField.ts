import { computed, defineComponent, getCurrentInstance, h, inject, onBeforeUnmount, ref, shallowRef, toRaw, useId, watch } from 'vue'
import type { PropType } from 'vue'
import { NuxtLink } from '#components'
import { createError, useRequestEvent } from '#imports'
import type { JsonApiError, JsonApiResource } from '@druxt/client'
import { entityAnchors, fieldAnchors } from '@druxt/core/anchors'
import { druxtModuleEmits, druxtModuleProps, useDruxtAnchors, useDruxtClasses, useDruxtDevtools, useDruxtFileUrl, useDruxtModule, useDruxtSiteLink } from '@druxt/core/runtime'
import type { DruxtModuleContext, DruxtModuleContract, DruxtModuleProps, DruxtModuleRun } from '@druxt/core/runtime'
import { registerNote, unregisterNote } from '@druxt/core/devel'
import { useDruxtSettings } from '@druxt/core/settings'
import { useDruxtStore } from '@druxt/core/store'
import type { DruxtSlots } from '@druxt/core/types'
import type { DruxtClassContext } from '@druxt/core/classes'
import { DRUXT_API_BASE, ownValue } from '@druxt/core/routes'
import { useDruxtSchemaStore } from '@druxt/schema/runtime'
import type { DruxtFieldSchema } from '@druxt/schema/types'
import { DRUXT_ENTITY_HEADINGS, DRUXT_FIELD_ENTITY } from '../contract'
import { useRouteEntityTest } from '../utils/route-entity'
import { entityHeadings } from '../utils/headings'
import { heldDateFormats, loadDateFormats, namedFormats } from '../utils/date-formats'
import type { DateFormatReader } from '../utils/date-formats'
import { renderChoices, renderEntityLabel, renderItem, renderListItem, renderWidget, VISUALLY_HIDDEN, widgetDescribedBy, widgetKindOf } from '../render'
import type { DruxtChoice, RenderItemOptions } from '../render'
import { DRUXT_ENTITY_FORM } from '../form'
import { withEditControls } from '../utils/editing'
import { autoCreateType, loadCandidates } from '../utils/candidates'
import { allowedChoices, loadLanguages, loadTransitions } from '../utils/choices'
import { DRUXT_WIDGETS } from '../field-plugins'
import { isStandalone, linksToEntity, loadFieldSchema, loadFieldValue } from '../utils/standalone'
import type { DruxtEntityModel, DruxtEntitySettings, DruxtStandaloneField } from '../types'
import { hasBuiltInLabel, isMultiple, itemsFor, kindOf, labelFor, labelKeyFor } from '../field'
import { applyDisplay, resolveFormatterSettings } from '../formatters'
import type { DruxtFieldDisplay } from '../formatters'
import { dateOutput, textKey } from '../date-output'
import { languageName } from '../utils/items'
import { isEmpty } from '../query'

/** The props `fieldContract()` reads. */
interface DruxtFieldContractProps extends DruxtModuleProps, DruxtStandaloneField {
  errors: JsonApiError[]
  relationship: boolean
  schema?: DruxtFieldSchema
}

/**
 * Gets a field error's message: Drupal's detail, without the property path Drupal starts it with, such as `title: `.
 *
 * @param id - The field's id.
 */
const errorText = (id: string) => (error: JsonApiError): string =>
  (error.detail || error.title || 'This value is not valid.').replace(new RegExp(`^${id}(?:\\.[\\w.]+)?: `), '')

/** Whether a field's cardinality allows one more value than it holds: unlimited, or more than `count`. */
const allowsMore = (field: DruxtFieldSchema, count: number): boolean =>
  field.cardinality === -1 || (typeof field.cardinality === 'number' && field.cardinality > count)

// The resource type Drupal's configurable languages have, for the `language` formatter's labels.
const LANGUAGE_TYPE = 'configurable_language--configurable_language'

/** The code logged for a moderation state widget whose workflow neither the reader nor the build could read. */
const DRUXT_E_WORKFLOW_UNREADABLE = 'DRUXT_E04007'

/** The code development logs for a widget that falls back to the JSON textarea until a later release. */
const DRUXT_E_WIDGET_FALLBACK = 'DRUXT_E04005'

/**
 * The code development logs for a reference widget whose candidates could not be read, for any reason but a refusal.
 */
const DRUXT_E_CANDIDATES_UNREADABLE = 'DRUXT_E04009'

// The widgets that edit the whole field at once.
const WHOLE_FIELD = new Set(['select', 'buttons', 'autocomplete', 'media'])

// How many candidates a select or a set of buttons over a reference lists. With more, it searches instead.
const LISTED = 200

// The fallback widgets already warned about. Each is warned about once for each process.
const warnedWidgets = new Set<string>()

/**
 * Makes DruxtField's hooks for `useDruxtModule()`.
 *
 * Embedded in an entity, the field fetches nothing. The entity hands it the schema and, through v-model, the value.
 * So the pipeline only resolves the wrapper.
 *
 * Standalone, the field names its entity with `type`, `uuid` and `field`. `fetchConfig` reads the field's schema from
 * the display schema, and `fetchData` reads the field's value through the store. Both are held in `state`, and the
 * value is set on the v-model.
 *
 * @param props - The module's props.
 * @throws A `TypeError` when given a schema and an entity both.
 */
function fieldContract(props: DruxtFieldContractProps): DruxtModuleContract {
  // Decided once, in setup. The props pick the mode, and a module never changes mode.
  const standalone = isStandalone(props)
  // Read in setup, because the store is not reachable from a render function's later calls.
  const store = useDruxtStore()
  const schemaStore = standalone ? useDruxtSchemaStore() : undefined
  // The base of each form control's id, so its label can name it. It is read in setup, so the server and the browser
  // agree.
  const id = useId()

  const settings = useDruxtSettings()
  const classes = useDruxtClasses()
  // Whether the output names the field and each item, for an editor, a diff view or a test to find. It is settled at
  // build.
  const anchors = useDruxtAnchors()
  // Maps a file's URL to where it points from the site: on the site, through the files proxy, or on Drupal's origin
  // or `filesUrl`.
  const resolveFile = useDruxtFileUrl()
  // The site's rule for a link field's URL: a Drupal file, or a URL on one of the site's own hosts.
  const siteLink = useDruxtSiteLink()
  const devtools = useDruxtDevtools()
  // The last rewrite noted, so a render notes each URL once.
  let notedFile: string | undefined
  const fileUrl = (ctx: DruxtModuleContext) => (url: string): string => {
    const resolved = resolveFile(url)
    if (import.meta.dev && resolved.rewritten && notedFile !== resolved.url) {
      notedFile = resolved.url
      devtools.note(ctx, {
        kind: 'file-url',
        title: `Rewrote Drupal's file URL ${url} to ${resolved.url}.`,
        detail: 'druxt.proxy.files is off, or the build is static with no server to proxy files, so the browser reads the file from Drupal, or from druxt.filesUrl.',
      })
    }
    return resolved.url
  }
  // The entity the field belongs to, when an entity renders it.
  const entity = inject(DRUXT_FIELD_ENTITY, undefined)
  // The entity's text with its heading ids, so this field renders the ids the entity lists.
  const entityHeadingIds = inject(DRUXT_ENTITY_HEADINGS, undefined)
  const isRouteEntity = useRouteEntityTest()
  // The time "time ago" text is measured from. It is the server's, sent in the payload, so hydration gives the same
  // text.
  const now = ref<number | undefined>()
  // The text the pipeline computed for each date and language, sent in the payload. The text depends on the store and
  // on Intl data, which can differ between the server and the browser. So the browser renders the server's text.
  const texts = ref<Record<string, unknown>>({})
  // Reads Drupal's date formats.
  //
  // - On the server, it reads the held ones through the request. The request is read in setup, because it is not
  //   reachable later.
  // - In the browser, it reads the same hold through the site's own route, and never reads Drupal.
  const readFormats: DateFormatReader | undefined = import.meta.server
    ? useRequestEvent()?.context.druxtDateFormats
    : (prefix) => $fetch<JsonApiResource[]>(`${DRUXT_API_BASE}/date-formats/${prefix || '-'}`)

  // A standalone field's data: its schema from the display, its value, whether Drupal returned it as a relationship,
  // and why it renders nothing when it does not. The pipeline loads it, and it is sent in the payload.
  const loaded = ref<DruxtFieldSchema | undefined>()
  const value = ref<unknown>()
  const related = ref(false)
  const missing = ref<string | undefined>()
  // The entity's path and internal id, for a formatter that links to the entity, which no parent entity provides.
  const linked = ref<DruxtEntityModel | undefined>()
  // The entity's langcode, for the standalone root's anchors.
  const entityLangcode = ref<string | undefined>()
  // The value this module last set on its v-model, so a restore can tell it from a parent's own.
  let fetched: unknown
  // What the value was loaded for: the field, its display and the language. A read of the same again keeps the value
  // on the page until the answer arrives.
  let loadedFor: string | undefined
  // The resource in the store that the loaded value came from. It is empty while a read is out.
  const followed = shallowRef<{ type: string, id: string, prefix?: string }>()
  const inputs = (ctx: DruxtModuleContext): string => JSON.stringify([props.type, props.uuid, props.field, props.mode, props.display, ctx.lang.value])
  /** Follows the store's copy of the loaded value from here on. */
  const follow = (ctx: DruxtModuleContext) => {
    lastContext = ctx
    loadedFor = inputs(ctx)
    followed.value = { type: props.type!, id: props.uuid!, prefix: ctx.lang.value }
  }
  /** Drops the loaded value, and the model with it when it is this module's own. */
  const drop = (ctx: DruxtModuleContext) => {
    if (ctx.model.value !== undefined && toRaw(ctx.model.value) === toRaw(fetched)) ctx.model.value = undefined
    fetched = undefined
    loadedFor = undefined
    value.value = undefined
    related.value = false
    linked.value = undefined
    entityLangcode.value = undefined
  }

  // A form widget's choices: the site's languages, a workflow's states, or a reference's candidates. They are
  // undefined until known, and are sent in the payload when the pipeline loaded them.
  const choices = ref<DruxtChoice[] | undefined>()
  // Whether the reader may not list a reference's candidates. The widget then shows the selected labels alone.
  const denied = ref(false)
  // Whether a reference has more candidates than a select lists. The widget then searches instead.
  const searching = ref(false)
  // A picker's search, its matches, and the entities it will create before the form saves, by their temporary id.
  const search = ref('')
  const results = ref<DruxtChoice[]>([])
  // Every candidate seen, by value, so a picked one keeps its label after its search is cleared.
  const known = ref<Record<string, DruxtChoice>>({})
  const remember = (list: DruxtChoice[]) => {
    known.value = { ...known.value, ...Object.fromEntries(list.map((choice) => [choice.value, choice])) }
    return list
  }
  const pending = ref<Record<string, { type: string, label: string }>>({})
  // The picker's active match, which the arrow keys move.
  const active = ref(-1)
  let searches = 0
  // Counts the entries a picker offered to create. Each takes the next number, so it never names another, even after
  // a create of an earlier one failed.
  let creates = 0
  // The targets the candidates are being listed for, while they are.
  let listing: string | undefined
  // The last module context, for a save hook, which runs outside the hooks.
  let lastContext: DruxtModuleContext | undefined
  const formContext = inject(DRUXT_ENTITY_FORM, undefined)

  // In the browser, a standalone field follows the store's copy of its own value. When a view reads its rows again, or
  // an editor saves the entity, the field runs its pipeline again, which the store answers.
  //
  // - A copy without the field, or no copy, as after a cache clear, leaves the field as it is.
  // - A relationship is compared by its `data`, because its links differ between the documents Drupal sends.
  // - What the field renders of the entity beside its value counts too: the path and the internal id its link goes to,
  //   and the language.
  if (import.meta.client && standalone) {
    const text = (own: unknown, relationship: boolean): string | undefined => JSON.stringify(relationship ? (own as { data?: unknown } | undefined)?.data : own)
    watch(() => {
      const resource = followed.value && store.peekResource(followed.value)
      if (!resource || !props.field) return undefined
      const relation = ownValue(resource.relationships, props.field)
      const stored = text(relation ?? ownValue(resource.attributes, props.field), relation !== undefined)
      if (stored === undefined) return undefined
      const beside: Record<string, unknown> = { ...linked.value?.attributes, ...(entityLangcode.value === undefined ? {} : { langcode: entityLangcode.value }) }
      const names = Object.keys(beside).filter((name) => ownValue(resource.attributes, name) !== undefined)
      const values = (source: Record<string, unknown> | undefined) => JSON.stringify(names.map((name) => ownValue(source, name)))
      const fresh = values(resource.attributes)
      return stored === text(value.value, related.value) && fresh === values(beside) ? undefined : `${stored}${fresh}`
    }, (stored) => {
      if (stored !== undefined) void lastContext?.refresh()
    })
  }

  // The field's schema as given or loaded, before the formatter's settings are resolved.
  const raw = computed<DruxtFieldSchema | undefined>(() => (standalone ? loaded.value : props.schema))
  const schemaType = computed(() => raw.value?.config?.schemaType || 'view')
  // The schema with the formatter's settings resolved: Drupal's display settings, filled by the site's defaults. A
  // given display replaces the formatter, its settings and the label.
  const schema = computed<DruxtFieldSchema>(() => {
    const field = raw.value
    if (!field || schemaType.value === 'form') return field as DruxtFieldSchema
    const formatters = (settings.entity as Partial<DruxtEntitySettings> | undefined)?.formatters
    return { ...applyDisplay(field, props.display), settings: { ...field.settings, display: resolveFormatterSettings(field, formatters, props.display) } }
  })
  // Whether the field is a relationship: the parent says so, or Drupal returned it as one.
  const relationship = (): boolean => (standalone ? related.value : props.relationship)
  // The field's value: the loaded one standalone, else the parent's.
  const current = (ctx?: DruxtModuleContext): unknown => (standalone ? value.value : ctx ? ctx.model.value : props.modelValue)

  // In development, the development tools name a standalone field that renders nothing because its display does not
  // show it, or because Drupal did not return it. They name a module that failed quietly the same way.
  if (import.meta.dev && import.meta.client && standalone) {
    const uid = getCurrentInstance()!.uid
    watch(missing, (why) => (why ? registerNote({ uid, component: 'DruxtField', summary: why }) : unregisterNote(uid)), { immediate: true })
    onBeforeUnmount(() => unregisterNote(uid))
  }

  /** What every class list of the field is for: its entity, display, field and formatter. */
  const classContext = (field: DruxtFieldSchema): Omit<DruxtClassContext, 'element'> => {
    const config = (field.config || {}) as { entityType?: string, bundle?: string, mode?: string }
    return {
      type: standalone ? props.type : config.entityType && config.bundle ? `${config.entityType}--${config.bundle}` : undefined,
      bundle: config.bundle,
      mode: standalone ? props.mode || 'default' : config.mode,
      field: field.id,
      formatter: field.type || undefined,
      standalone,
    }
  }
  /** Druxt's classes for an element of the field, after the site's policy and hooks. */
  const classesFor = (field: DruxtFieldSchema) => (ctx: DruxtClassContext): string[] => classes({ ...classContext(field), ...ctx })
  /** A class attribute, none for no class. */
  const classAttr = (names: string[]): { class?: string[] } => (names.length ? { class: names } : {})

  /** The label of a language the store holds. */
  const language = (ctx: DruxtModuleContext) => (langcode: string): string | undefined => {
    const held = store.peekResources({ type: LANGUAGE_TYPE, prefix: ctx.lang.value })
      .find((item) => item.attributes?.drupal_internal__id === langcode)
    return held?.attributes?.label as string | undefined
  }

  /** What the pipeline computes text for: a view's dates and languages. */
  const carried = (): 'date' | 'language' | undefined => {
    const field = schema.value
    if (!field?.type || schemaType.value !== 'view') return undefined
    const kind = kindOf(field)
    if (kind === 'datetime') return 'date'
    return kind === 'string' && field.type.startsWith('language') ? 'language' : undefined
  }
  /** The values the pipeline computes text for: each date, both ends of a range, or each langcode. */
  const carriedValues = (): unknown[] => {
    if (!carried()) return []
    return itemsFor(current(), relationship(), schema.value).flatMap((item) => {
      if (typeof item !== 'object' || item === null) return [item]
      const { value, end_value: end } = item as { value?: unknown, end_value?: unknown }
      return 'end_value' in item ? [value, end] : [value]
    })
  }

  /** Writes one item back to the model, as a new value so the update reaches the parent. */
  const write = (ctx: DruxtModuleContext, delta: number, item: unknown) => {
    const current = ctx.model.value
    const multiple = isMultiple(schema.value, current)
    // An emptied control clears a single value. The value becomes `null`, which the save sends, so Drupal validates
    // it.
    const value = (item === '' || item === undefined) && !multiple ? null : item
    if (props.relationship) {
      const relationship = (current || {}) as { data?: unknown }
      const data = multiple && Array.isArray(relationship.data) ? relationship.data.map((old, i) => i === delta ? value : old) : value
      ctx.model.value = { ...relationship, data }
      return
    }
    if (!multiple) {
      ctx.model.value = value
      return
    }
    // For a field that allows several values, the empty control after the values adds one. Emptied values at the end
    // are removed, so an empty control never saves an empty value.
    const list = Array.isArray(current) ? [...current] : current === undefined || current === null ? [] : [current]
    list[delta] = value
    while (list.length && [undefined, null, ''].includes(list.at(-1) as string)) list.pop()
    ctx.model.value = list
  }

  /**
   * Gets a view text field's HTML for each item, with its headings given ids.
   *
   * The ids are the entity's, or the field's own when it renders standalone or with a `display` of its own.
   */
  const markup = (): Array<string | undefined> | undefined => {
    const field = schema.value
    if (!field) return undefined
    if (entityHeadingIds && !standalone && !props.display) return entityHeadingIds.value.markup[field.id]
    const entitySettings = settings.entity as Partial<DruxtEntitySettings> | undefined
    // A standalone field gets ids only when it is a field of the route's own entity, as an entity gives them.
    if (!standalone || entitySettings?.headingIds === false || !isRouteEntity(props.type, props.uuid)) return undefined
    // The settings are resolved already, so no defaults are passed again.
    return entityHeadings({ attributes: { [field.id]: current() } }, { fields: [field] }).markup[field.id]
  }

  /**
   * What a form field's choices depend on beyond its widget:
   *
   * - The bundle, because two bundles' fields of one id may point at other targets.
   * - The entity.
   * - For a moderation state, the state as it was loaded or last saved, never the edit.
   */
  const formInputs = (): unknown[] => {
    const field = schema.value
    const config = (field?.config || {}) as { entityType?: string, bundle?: string }
    const owner = entity?.value
    const moderation = field && widgetOf(field) === 'moderation' ? formContext?.saved?.value?.attributes?.[field.id] ?? null : null
    return [`${config.entityType}--${config.bundle}`, owner ? `${owner.type}:${owner.id ?? ''}` : null, moderation]
  }

  /** The kind of a form field's widget. */
  const widgetOf = (field: DruxtFieldSchema) => widgetKindOf(kindOf(field), relationship(), field.type)
  /** A relationship's targets as the model holds them. */
  const targets = (value: unknown): Array<{ type: string, id: string, meta?: Record<string, unknown> }> => {
    const data = (value as { data?: unknown } | undefined | null)?.data
    return (Array.isArray(data) ? data : data ? [data] : []) as Array<{ type: string, id: string }>
  }
  /** A list's or a boolean's own choices, which need no request. */
  const ownChoices = (field: DruxtFieldSchema) => relationship() ? undefined : allowedChoices(field, field.settings?.config?.on_label !== undefined || typeof current() === 'boolean')
  /** The values a whole-field widget holds, as strings. */
  const selectedOf = (field: DruxtFieldSchema, value: unknown): string[] => {
    if (relationship()) return targets(value).map((target) => target.id)
    const values = Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]
    const own = ownChoices(field)
    return values.map((item) => own?.find((choice) => choice.raw === item || choice.value === String(item))?.value ?? String(item))
  }
  /** Writes a whole-field widget's values to the model. It writes `null` or an empty array when none is left. */
  const writeSelected = (ctx: DruxtModuleContext, field: DruxtFieldSchema, keys: string[]) => {
    const multiple = isMultiple(field, ctx.model.value)
    if (relationship()) {
      const held = targets(ctx.model.value)
      const data = keys.map((key) => held.find((target) => target.id === key)
        // A candidate's type comes from the search, from the choices, which a hydrated page restores from the
        // payload, or from a create.
        || { type: ownValue(known.value, key)?.type || choices.value?.find((choice) => choice.value === key)?.type || ownValue(pending.value, key)?.type || '', id: key })
      ctx.model.value = { ...(ctx.model.value as object || {}), data: multiple ? data : data[0] ?? null }
      return
    }
    const own = ownChoices(field)
    const values = keys.map((key) => (own?.find((choice) => choice.value === key)?.raw ?? key))
    ctx.model.value = multiple ? values : values[0] ?? null
  }
  /** Reads a reference's candidates, with the form's credentials. */
  const candidates = (ctx: DruxtModuleContext, field: DruxtFieldSchema, query: { search?: string, limit: number }) =>
    loadCandidates(ctx.client, field, { ...query, lang: ctx.lang.value, langcode: ctx.lang.value || props.langcode })
  /**
   * Handles a failed read of the candidates.
   *
   * - After a refusal, the widget shows the selected labels alone.
   * - After any other failure, such as a 500 or no answer, the widget stays as it was, with no candidates.
   *   Development notes it.
   */
  const unreadable = (ctx: DruxtModuleContext, field: DruxtFieldSchema, err: unknown) => {
    const status = (err as { response?: { status?: number } }).response?.status
    if (status === 403) {
      denied.value = true
      return
    }
    if (!import.meta.dev) return
    const title = `${field.id} offers no candidates: ${status ? `Drupal answered ${status} for` : 'Drupal gave no answer to'} the read of the entities it may reference.`
    const detail = 'The widget keeps the values it holds, and reads again the next time it lists or searches. Check that Drupal is reachable, and its log for the request.'
    devtools.note(ctx, { kind: `candidates-unreadable:${field.id}`, title, detail })
    if (!warnedWidgets.has(`candidates:${field.id}`)) {
      warnedWidgets.add(`candidates:${field.id}`)
      console.warn(`[druxt] ${DRUXT_E_CANDIDATES_UNREADABLE}: ${title} ${detail}`)
    }
  }
  // What a reference's candidates depend on: the field, the targets its config allows and the language.
  const targeted = computed(() => {
    const field = schema.value
    return relationship() && field ? JSON.stringify([field.id, field.settings?.storage, field.settings?.config, props.langcode]) : ''
  })
  // The same field component can show another bundle's field of the same id. The candidates it listed, a refusal and
  // a search belong to the targets before, so a new list starts empty.
  watch(targeted, () => {
    choices.value = undefined
    denied.value = false
    searching.value = false
    searches++
    search.value = ''
    results.value = []
  }, { flush: 'sync' })
  /** Lists a select's or a set of buttons' candidates, or searches instead when there are too many. */
  const listChoices = async (ctx: DruxtModuleContext, field: DruxtFieldSchema) => {
    const asked = targeted.value
    if (choices.value || denied.value || searching.value || listing === asked) return
    listing = asked
    try {
      const found = await candidates(ctx, field, { limit: LISTED })
      // The targets changed while the list was out, so the answer is for other ones.
      if (targeted.value !== asked) return
      if (found.more) searching.value = true
      else choices.value = remember(found.items.map(({ id, label, thumbnail, type }) => ({ value: id, label, type, ...(thumbnail ? { thumbnail } : {}) })))
    } catch (err) {
      if (targeted.value === asked) unreadable(ctx, field, err)
    } finally {
      if (listing === asked) listing = undefined
    }
  }
  /** Searches a picker's candidates as the user types. The latest search wins. */
  const searchChoices = async (ctx: DruxtModuleContext, field: DruxtFieldSchema, text: string) => {
    search.value = text
    active.value = -1
    const turn = ++searches
    const asked = targeted.value
    if (!text.trim()) {
      results.value = []
      return
    }
    // Drupal's default of 10 matches, and every match for 0.
    const setting = field.settings?.display?.match_limit
    const limit = setting === 0 || setting === '0' ? Number.POSITIVE_INFINITY : Number(setting) || 10
    try {
      const found = await candidates(ctx, field, { search: text.trim(), limit })
      if (turn === searches) results.value = remember(found.items.map(({ id, label, thumbnail, type }) => ({ value: id, label, type, ...(thumbnail ? { thumbnail } : {}) })))
    } catch (err) {
      if (targeted.value === asked) unreadable(ctx, field, err)
    }
  }

  // Before the form saves, the entities a picker offered to create are created, and the field points at them. A
  // failed create is the field's error, and the form does not save.
  //
  // Once a sign-in or a sign-out closed the form's draft, no other is created. The one that was being created still
  // takes its id, so the next save doesn't create it again.
  if (formContext?.beforeSave) {
    const off = formContext.beforeSave(async (stopped, apply) => {
      const ctx = lastContext
      const field = schema.value
      if (!ctx || !field) return []
      const errors: JsonApiError[] = []
      // The field can still be edited while a create is out, so its targets are read again after each. A failed create
      // is tried once for each save.
      const tried = new Set<string>()
      // A target's id is Drupal's own. It is a term to create only when the picker has it as one, whatever its name.
      const next = () => targets(ctx.model.value).find(({ id }) => !tried.has(id) && !!ownValue(pending.value, id))
      for (let target = next(); target && !stopped(); target = next()) {
        const { id: temporary } = target
        tried.add(temporary)
        const create = ownValue(pending.value, temporary)!
        try {
          const result = await ctx.client.createResource({ type: create.type, attributes: { [labelKeyFor(create.type)]: create.label } }, ctx.lang.value)
          const id = result.data.data.id
          const data = targets(ctx.model.value).map((item) => (item.id === temporary ? { type: create.type, id } : item))
          apply(() => {
            ctx.model.value = { ...(ctx.model.value as object), data: isMultiple(field, ctx.model.value) ? data : data[0] ?? null }
          })
          const { [temporary]: _done, ...rest } = pending.value
          pending.value = rest
        } catch {
          errors.push({ status: '422', title: 'Unprocessable Content', detail: `\u201C${create.label}\u201D could not be created.`, source: { pointer: `/data/relationships/${field.id}` } })
        }
      }
      return errors
    })
    onBeforeUnmount(off)
  }

  return {
    /** Standalone, reads the field's schema from its entity's display schema. Embedded, the parent gave it. */
    ...(standalone
      ? {
          async fetchConfig(ctx: DruxtModuleContext, run: DruxtModuleRun) {
            followed.value = undefined
            // For a new entity or field, the last value is dropped. So is the model, when it is this module's own.
            if (loadedFor !== inputs(ctx)) drop(ctx)
            if (!props.type || !props.uuid || !props.field) throw createError({ statusCode: 400, statusMessage: 'DruxtField needs a schema, or a type, uuid and field' })
            const result = await loadFieldSchema(schemaStore!, props, ctx.lang.value)
            // A run that a newer one overtook, as when the field changed, leaves the field to the newer run.
            if (!run.current()) return
            loaded.value = result.schema
            missing.value = result.missing
            // The display no longer renders the field, so nothing reads a value for it.
            if (!schema.value?.type) drop(ctx)
          },
        }
      : {}),

    /**
     * Standalone, reads the field's value through the store and sets it on the v-model.
     *
     * Then it computes a view's date and language text before it renders, and holds the text in `state`. Drupal's
     * named date formats are put in the store first, on the server from the process's hold. "Time ago" text is
     * measured from now.
     */
    async fetchData(ctx, _settings, run) {
      // A field with no formatter renders nothing, so it reads nothing.
      if (standalone && loaded.value && schema.value?.type) {
        const link = linksToEntity(schema.value.settings?.display)
        const result = await loadFieldValue(ctx.store, { ...props, schema: loaded.value, link, readLangcode: anchors.enabled || hasBuiltInLabel(schema.value) }, ctx.lang.value)
        // The value of a field or an entity the module has moved on from is never set on the v-model.
        if (!run.current()) return
        value.value = result.value
        related.value = result.relationship
        missing.value = result.missing
        linked.value = result.entity
        entityLangcode.value = result.langcode
        fetched = result.value
        ctx.model.value = result.value
        follow(ctx)
      }
      const form = schema.value
      if (schemaType.value === 'form' && form?.type) {
        lastContext = ctx
        const widget = widgetOf(form)
        const coverage = Object.hasOwn(DRUXT_WIDGETS, form.type) ? DRUXT_WIDGETS[form.type] : undefined
        if (import.meta.dev && coverage?.support === 'fallback') {
          const title = `${form.id} uses the ${form.type} widget, which renders ${coverage.fallback === 'nothing' ? 'nothing' : 'the JSON textarea'} until Druxt ${coverage.release}.`
          const detail = 'Druxt has no default control for this widget yet. A DruxtField wrapper component for the widget renders your own control.'
          devtools.note(ctx, { kind: `widget-fallback:${form.id}`, title, detail })
          if (!warnedWidgets.has(form.type)) {
            warnedWidgets.add(form.type)
            console.warn(`[druxt] ${DRUXT_E_WIDGET_FALLBACK}: ${title} ${detail}`)
          }
        }
        const plain = (list?: Array<{ value: string, label: string }>) => list?.map(({ value, label }) => ({ value, label }))
        if (widget === 'language') choices.value = plain(await loadLanguages(ctx.client, ctx.lang.value))
        else if (widget === 'moderation') {
          const transitions = await loadTransitions(ctx.client, form, current(ctx), ctx.lang.value)
          choices.value = plain(transitions.choices)
          if (import.meta.dev && !transitions.choices) {
            const title = `${form.id} is a text input: neither the form's credentials nor the build could read the workflow that moderates it.`
            const detail = 'Give the role of the build\'s credentials (DRUXT_BUILD_CLIENT_ID and DRUXT_BUILD_CLIENT_SECRET, or druxt.build.auth) the "administer workflows" permission, and rebuild, so the form schema carries the workflow.'
            devtools.note(ctx, { kind: `moderation-workflow-unreadable:${form.id}`, title, detail })
            if (!warnedWidgets.has(`workflow:${form.id}`)) {
              warnedWidgets.add(`workflow:${form.id}`)
              console.warn(`[druxt] ${DRUXT_E_WORKFLOW_UNREADABLE}: ${title} ${detail}`)
            }
          }
          if (import.meta.dev && transitions.choices && !transitions.filtered) {
            devtools.note(ctx, {
              kind: `moderation-transitions:${form.id}`,
              title: `${form.id} lists every transition the workflow allows from the current state.`,
              detail: 'JSON:API does not say which transitions the signed-in user may use, so Drupal refuses one the user lacks permission for when the form saves.',
            })
          }
        }
        else if (widget === 'buttons' && relationship()) await listChoices(ctx, form)
        return
      }
      const kind = carried()
      if (!kind) return
      const field = schema.value
      const display = field.settings?.display || {}
      const lang = ctx.lang.value
      const out: Record<string, unknown> = {}
      if (kind === 'date') {
        now.value = Date.now()
        if (namedFormats(field.type, display).length) await loadDateFormats(ctx.store, lang, readFormats)
        const dateFormats = heldDateFormats(ctx.store, lang)
        const timeZone = (display.timezone_override || display.timezone) as string | undefined || undefined
        for (const value of carriedValues()) {
          out[textKey('date', value)] = dateOutput(value, { schema: field, settings: display, lang, timeZone, dateFormats, now: now.value })
        }
      } else {
        for (const value of carriedValues()) {
          const code = String(value ?? '')
          out[textKey('language', value)] = languageName(code, { native: !!display.native_language, label: language(ctx)(code), lang })
        }
      }
      texts.value = out
    },

    /**
     * The wrapper component naming options: the formatter or widget with the field id, then the formatter or widget,
     * then `default`, each with the schema type.
     *
     * A field with no formatter or widget, or a standalone field with nothing to render, names none.
     *
     * @example <caption>A body field in a view</caption> @lang js
     * [
     *   'DruxtFieldTextDefaultBodyView',
     *   'DruxtFieldTextDefaultBody',
     *   'DruxtFieldTextDefaultView',
     *   'DruxtFieldDefaultView',
     *   'DruxtFieldTextDefault',
     *   'DruxtFieldDefault',
     * ]
     */
    componentOptions: () => {
      const field = schema.value
      if (!field?.type || (standalone && missing.value)) return []
      return [
        [field.type, field.id, schemaType.value],
        [field.type, schemaType.value],
        ['default', schemaType.value],
      ]
    },

    /**
     * The wrapper component's props: the errors, the language, whether the field is a relationship, and the schema.
     *
     * @param ctx - The module context: the language, the client and the model.
     *
     * @example @lang js
     * {
     *   errors: [],
     *   langcode: 'en',
     *   relationship: false,
     *   schema: { id: 'body', type: 'text_default', label: { text: 'Body', position: 'hidden' }, settings: {}, config: {} },
     * }
     */
    propsData: (ctx) => ({
      errors: props.errors,
      langcode: ctx.lang.value,
      relationship: relationship(),
      schema: schema.value,
      ...(standalone ? { type: props.type, uuid: props.uuid, field: props.field, mode: props.mode, display: props.display } : {}),
    }),

    /**
     * The wrapper component's scoped slots.
     *
     * - `label`, with `label-above` or `label-inline` as the schema places it.
     * - One `field-<delta>` for each item.
     * - `default`, which renders the label, then the items.
     *
     * A field with no formatter or widget, or an empty field in a view, renders nothing.
     *
     * @param ctx - The module context: the language, the client and the model.
     *
     * @example <caption>A wrapper rendering the first item only</caption> @lang vue
     * <template>
     *   <div class="field">
     *     <slot name="label" />
     *     <slot name="field-0" />
     *   </div>
     * </template>
     */
    slots: (ctx) => {
      const slots: DruxtSlots = {}
      const field = schema.value
      // The attributes the site set on the field are on its root, which DruxtWrapper renders for them, and the
      // default output does not repeat them. A listener is on no element, so each item keeps it.
      const notOnRoot = (attrs?: Record<string, unknown>) => attrs && Object.fromEntries(Object.entries(attrs)
        .filter(([name, value]) => /^on[A-Z]/.test(name) || ctx.attrs[name] !== value))
      // A standalone field the display does not show, or Drupal did not return, renders nothing, and no label.
      if (!field?.type || (standalone && missing.value)) {
        slots.default = () => []
        return slots
      }

      const form = schemaType.value === 'form'
      // A formatter that renders nothing on a page, such as a feed's, renders no label either.
      if (!form && kindOf(field) === 'none') {
        slots.default = () => []
        return slots
      }
      const items = itemsFor(current(ctx), relationship(), field)
      // An empty field renders nothing in a view, and no label. That holds standalone or inside an entity, and for a
      // reference or not. Drupal answers an empty reference with `data: null`, so the emptiness is known before the
      // render. A value Drupal counts as empty, such as an empty string, is empty here too, as an entity's view
      // leaves it out.
      if (!form && (!items.length || isEmpty(current(ctx)))) {
        slots.default = () => []
        return slots
      }
      const langcode = standalone ? entityLangcode.value : entity?.value?.attributes?.langcode
      const label = labelFor(field, schemaType.value, { entityType: field.config?.entityType, langcode: typeof langcode === 'string' ? langcode : undefined })
      // A view leaves out a hidden label. It keeps a visually hidden one for screen readers, marked hidden. A form
      // keeps the label for its control, marked hidden for the site's styles.
      if (label.text && (form || label.position !== 'hidden' || label.visuallyHidden)) {
        const tag = form ? 'label' : 'span'
        slots.label = (attrs) => h(tag, {
          ...notOnRoot(attrs),
          // The site's class joins the label's own.
          ...classAttr([attrs?.class as string, ...classesFor(field)({ element: 'label', position: label.position })].filter(Boolean)),
          // A visually hidden label hides itself, because production loads no Druxt CSS. The site's style follows.
          ...(!form && label.visuallyHidden ? { style: [VISUALLY_HIDDEN, attrs?.style ?? ''] } : {}),
          ...(form ? { for: `${id}-0` } : {}),
        }, label.text)
        if (label.position !== 'hidden') slots[`label-${label.position}`] = slots.label
      }

      const kind = kindOf(field)
      const multiple = isMultiple(field, current(ctx))
      const widget = form ? widgetOf(field) : undefined
      if (form) lastContext = ctx
      // A widget Druxt does not render yet, such as Layout Builder's, renders nothing, and development notes it.
      if (widget === 'none') {
        slots.default = () => []
        return slots
      }
      // A form renders a control for an empty value, and one more for a field whose cardinality allows another value.
      // Adding, removing and reordering values come in 2.1.
      const whole = !!widget && WHOLE_FIELD.has(widget)
      if (form && !whole && !relationship() && (!items.length || (multiple && allowsMore(field, items.length)))) items.push(undefined)
      // A form field's errors, as its widget shows them, and what describes each control.
      const errors = form ? (props.errors || []).map(errorText(field.id)) : []
      const describedBy = form ? widgetDescribedBy(id, field.description, errors) : undefined
      const options = (delta: number, attrs?: Record<string, unknown>): RenderItemOptions => ({
        schema: field,
        schemaType: schemaType.value,
        lang: ctx.lang.value,
        prefix: ctx.lang.value ? ctx.client.urlPrefix(ctx.lang.value) : undefined,
        fileUrl: fileUrl(ctx),
        siteLink,
        relationship: relationship(),
        multiple,
        attrs: notOnRoot(attrs),
        delta,
        classNames: classesFor(field),
        // The field on each item, and its delta on each item of a field that allows several values. A form's widget
        // names the field, and each control of a field that allows several values names its delta too.
        anchors: anchors.enabled && (!form || multiple) ? fieldAnchors(field.id, multiple ? delta : undefined) : undefined,
        id: `${id}-${delta}`,
        name: form ? `${field.id}[${delta}]` : undefined,
        label: label.text,
        choices: choices.value,
        onInput: (value) => write(ctx, delta, value),
        describedBy,
        invalid: errors.length > 0,
        required: form && !!field.required && delta === 0,
        link: NuxtLink,
        language: language(ctx),
        entity: standalone ? linked.value : entity?.value,
        dateFormats: kind === 'datetime' ? heldDateFormats(store, ctx.lang.value) : undefined,
        markup: kind === 'text' && !form ? markup()?.[delta] : undefined,
        now: now.value,
        texts: texts.value,
      })
      // A whole-field widget is one control for every value: a select, a set of buttons or a picker.
      const control = (attrs?: Record<string, unknown>) => {
        const own = ownChoices(field)
        const lookup = (value: string) => own?.find((choice) => choice.value === value) || ownValue(known.value, value) || choices.value?.find((choice) => choice.value === value)
        const held = targets(current(ctx))
        // A select or a set of buttons over more candidates than it lists searches instead.
        const pickerKind = (widget === 'select' || widget === 'buttons') && searching.value ? 'autocomplete' : widget as 'select' | 'buttons' | 'autocomplete' | 'media'
        // A media library never creates a media item from typed text. An upload makes one, in 2.1.0.
        const createType = widget === 'media' ? undefined : autoCreateType(field)
        const text = search.value.trim()
        const offer = createType && text && !results.value.some((choice) => choice.label.toLowerCase() === text.toLowerCase()) ? text : undefined
        return renderChoices({
          kind: pickerKind,
          id: `${id}-0`,
          name: field.id,
          label: label.text || field.id,
          multiple,
          required: !!field.required,
          describedBy,
          invalid: errors.length > 0,
          attrs: notOnRoot(attrs),
          selected: selectedOf(field, current(ctx)),
          choices: own ? own.map(({ value, label }) => ({ value, label })) : choices.value,
          readOnly: denied.value,
          fileUrl: fileUrl(ctx),
          selectedLabel: (value, render) => {
            const known = lookup(value)
            if (known) return render(known)
            const created = ownValue(pending.value, value)
            if (created) return render({ label: created.label })
            const target = held.find((item) => item.id === value)
            return target ? renderEntityLabel({ type: target.type, uuid: target.id }, ctx.lang.value, render) : render({ label: value })
          },
          onChange: (keys) => {
            writeSelected(ctx, field, keys)
            if (pickerKind !== 'select' && pickerKind !== 'buttons') {
              // A search still out is for the text just cleared, so its answer is dropped.
              searches++
              search.value = ''
              results.value = []
            }
          },
          onFocus: relationship() && widget === 'select' ? () => listChoices(ctx, field) : undefined,
          search: search.value,
          onSearch: (value) => searchChoices(ctx, field, value),
          results: results.value,
          create: offer,
          active: active.value,
          onActive: (index) => {
            active.value = index
          },
          onCreate: (value) => {
            const temporary = `druxt-new-${++creates}`
            pending.value = { ...pending.value, [temporary]: { type: createType!, label: value } }
            writeSelected(ctx, field, [...(multiple ? selectedOf(field, current(ctx)) : []), temporary])
            searches++
            search.value = ''
            results.value = []
          },
        })
      }
      if (whole) slots['field-0'] = control
      // A reference whose widget falls back edits its targets as JSON, in one control.
      const raw = form && relationship() && widget === 'json'
      if (raw) {
        slots['field-0'] = (attrs) => {
          const linkage = (current(ctx) as { data?: unknown } | undefined)?.data ?? null
          // Whether the textarea shows targets as JSON. It then gives parsed JSON, and no text.
          const parsed = typeof linkage === 'object' && linkage !== null
          return renderItem(kind, linkage, {
            ...options(0, attrs),
            relationship: false,
            multiple: false,
            onInput: (input) => {
              // A reference with no targets gives its textarea's text, which is read as JSON, as linkage is. Blank
              // text is `null`, which leaves the reference empty. Text that is not JSON leaves the value as it was.
              //
              // A reference with targets gives parsed JSON when its textarea loses focus. Text that is not JSON
              // never arrives, so an emptied textarea leaves the targets as they were. JSON `null` clears them.
              let data = input
              if (!parsed && typeof input === 'string') {
                try {
                  data = input.trim() ? JSON.parse(input) : null
                } catch {
                  return
                }
              }
              // Linkage is `null`, an object or an array of objects. Any other JSON leaves the value as it was: a
              // number, a string such as `""`, or a list with a member that is not an object, such as `[null]`.
              if (data !== null && typeof data !== 'object') return
              if (Array.isArray(data) && data.some((member) => typeof member !== 'object' || member === null || Array.isArray(member))) return
              ctx.model.value = { ...((ctx.model.value as object | undefined) || {}), data }
            },
          })
        }
      }
      const deltas = whole || raw
        ? ['field-0']
        : items.map((item, delta) => {
            const name = `field-${delta}`
            slots[name] = (attrs) => renderItem(kind, item, options(delta, attrs))
            return name
          })

      const labelled = (attrs?: Record<string, unknown>) => (slots.label ? [slots.label(attrs)] : [])
      if (form) {
        // One widget around the field: its label, its controls, its description and its errors.
        slots.default = (attrs) => [renderWidget({
          schema: field,
          kind: widget!,
          id,
          label: label.text,
          labelNode: slots.label?.(attrs),
          labelClasses: classesFor(field)({ element: 'label', position: label.position }),
          controls: deltas.map((name) => slots[name]!(attrs)),
          multiple: multiple && !raw,
          errors,
          anchors: anchors.enabled ? fieldAnchors(field.id) : undefined,
          classNames: classesFor(field),
        })]
        return slots
      }
      if (!form && field.type === 'file_table') {
        // One table for the field, each item a row.
        slots.default = (attrs) => [...labelled(attrs), h('table', classAttr(classesFor(field)({ element: 'item', part: 'table' })), [
          h('thead', [h('tr', [h('th', 'Attachment'), h('th', 'Size')])]),
          h('tbody', deltas.map((name) => slots[name]!(attrs))),
        ])]
        return slots
      }
      if (!form && multiple && items.length) {
        // A field that allows several values renders a list. Each item is a list item that carries the item's
        // classes. An item that renders nothing has no list item, and with no item to list, there is no list.
        //
        // Without a cardinality in the schema, as for a standalone field neither display shows, the value's shape
        // decides.
        slots.default = (attrs) => {
          const listed = items.map((item, delta) => renderListItem(kind, item, options(delta, attrs))).filter((child) => child !== undefined)
          return [...labelled(attrs), ...(listed.length ? [h('ul', classAttr(classesFor(field)({ element: 'items', multiple })), listed)] : [])]
        }
        return slots
      }
      // No placeholder is rendered for a hidden label, because it would add an empty comment to the markup.
      slots.default = (attrs) => [...labelled(attrs), ...deltas.map((name) => slots[name]!(attrs))]
      return slots
    },

    /**
     * Standalone, the root's attributes: `druxt-field`, `druxt-field--standalone`, `druxt-field--<type>` and
     * `druxt-field--<field>`. They give the origin that an entity's root gives the fields inside it.
     *
     * A field inside an entity has no root.
     */
    ...(standalone
      ? {
          wrapperAttrs: () => ({
            ...classAttr(classes({ element: 'field', type: props.type, mode: props.mode || 'default', field: props.field, standalone: true })),
            ...(anchors.enabled ? { ...entityAnchors(props.type, props.uuid, entityLangcode.value), ...fieldAnchors(props.field) } : {}),
          }),
        }
      : {}),

    /** What a wrapper created by the development template tool starts with. */
    template: {
      debug: '{ schema, modelValue }',
      from: '@druxt/entity/runtime',
      props: 'druxtFieldProps',
      composable: { name: 'useDruxtField', use: ['items', 'label'] },
      // One slot per value, in a v-for. So a wrapper made for a field with two values renders one with twenty.
      repeat: { prefix: 'field-', over: 'items' },
    },

    /**
     * The time "time ago" text is measured from, and the text computed for each date and language. Both are sent in
     * the payload.
     *
     * Standalone, the field's schema and value are sent too, so a hydrated field renders without a request.
     */
    state: standalone ? { now, texts, loaded, value, related, missing, linked, entityLangcode } : { now, texts, choices, denied, searching },

    /**
     * Standalone, sets a restored value on the v-model, as fetchData did on the server, unless the parent gave its
     * own.
     *
     * It runs on hydration, and whenever another instance with the same inputs already holds the data.
     */
    ...(standalone
      ? {
          restore(ctx: DruxtModuleContext) {
            // Decided before `fetched` moves. The model is this module's own when it is empty, or when it is the
            // value the module last set.
            const own = !ctx.model.value || toRaw(ctx.model.value) === toRaw(fetched)
            fetched = value.value
            if (own && value.value !== undefined) ctx.model.value = value.value
            if (loaded.value && schema.value?.type) follow(ctx)
          },
        }
      : {}),

    /**
     * Runs the pipeline again when an input changes.
     *
     * - Standalone, the inputs are the entity, the field and the display. So two fields of one entity keep their own
     *   data while they share the store.
     * - Embedded, it runs again to resolve another wrapper when the formatter or widget changes. For a view's dates
     *   and languages, it also runs when the values or the formatter's settings change, because the pipeline computes
     *   their text from them.
     */
    watch: standalone
      ? () => [props.type, props.uuid, props.field, props.mode, props.schemaType, props.display]
      : () => [schema.value?.type, schema.value?.id, schemaType.value, ...(schemaType.value === 'form' ? formInputs() : carried() ? [carriedValues(), schema.value.settings?.display] : [])],
  }
}

/**
 * The DruxtField component renders one field of an entity, with the formatter or widget its display schema names.
 *
 * DruxtEntity renders it for each field in its display, with the field's schema, errors and value. The value is its
 * v-model, and a form control writes it back.
 *
 * Without a wrapper component, its default slots render each item with semantic markup:
 *
 * - `druxt-field__label`: the label. It is a `<span>` in a view and a `<label>` in a form. It has
 *   `druxt-field__label--<position>` (`above`, `inline` or `hidden`) and `druxt-field__label--<field>`. In a view,
 *   Drupal's `visually_hidden` label renders with `druxt-field__label--hidden`, for screen readers, and hides itself
 *   with an inline style. Drupal's `hidden` label renders nothing.
 * - `druxt-field__item`: in a view, each item's block element. It is a `<div>`, or an `<li>` in a list. It holds the
 *   item's output without the classes: text, `<time>`, `<a>` or `<img>`. It has:
 *   - `druxt-field__item--<kind>`: the kind of output, such as `text`, `image` or `reference-label`.
 *   - `druxt-field__item--<formatter>`: the formatter or widget, such as `text-default`.
 *   - `druxt-field__item--<field>`: the field id, such as `body` or `field-image`.
 *   - `druxt-field__item--multiple`: on each item of a field whose cardinality allows several values, even when it
 *     holds one. It reflects the field's storage, not how many values the item holds. Without a cardinality in the
 *     schema, as for a standalone field neither display shows, a value that is an array decides.
 * - `druxt-field__items`: in a view, the `<ul>` that holds the items of a field whose cardinality allows several
 *   values. It has `druxt-field__items--<field>`. Each item is an `<li>` that carries the item's classes. A
 *   single-value field renders its item as a `<div>`, with no list.
 *
 * In a form, the field renders one widget, `druxt-form__widget` with `druxt-form__widget--<kind>`. The widget goes
 * around its label, its controls, its description and its errors, as `renderWidget()` describes. A field that allows
 * several values renders a control per value, and one more while its cardinality allows another.
 *
 * Each modifier is lower case, with underscores as hyphens. A class is listed once, so an `image` formatter of the
 * `image` kind gives one `druxt-field__item--image`. A class the site sets joins these.
 *
 * The output follows the formatter's settings from Drupal's Manage display, such as a link's `target`, a number's
 * separators or a date's format. The site's defaults, `druxt.entity.formatters`, fill each setting the display leaves
 * unset.
 *
 * - A named date format, such as `medium`, uses Drupal's pattern when Drupal serves its date formats over JSON:API
 *   with their patterns. They are loaded once for each language. Otherwise it uses an `Intl` style in the URL's
 *   language.
 * - "Time ago" text is measured from the server's time, sent in the payload. So the browser renders the same text
 *   when it hydrates.
 * - A date range is one item that holds a `<time>` for each end, joined by the formatter's separator, or by an en
 *   dash when it sets none.
 * - A `file_table` field renders one `<table class="druxt-field__table">`, with each item a row.
 * - A field with no formatter or widget, such as `links`, renders nothing. So does an empty field in a view, with no
 *   label, such as a reference Drupal answers with `data: null`.
 *
 * Standalone, outside a DruxtEntity, it renders one field of a named entity in a view, as a Layout Builder field
 * block or a view's fields row does. `type`, `uuid` and `field` name the field, in place of `schema`.
 *
 * - The field's schema comes from the display schema of `mode`, which is `default` when not set.
 * - Its value comes from one request for that field alone, under the URL's language. The store answers without a
 *   request when it already holds the entity, as beside a DruxtEntity of the same entity.
 * - A relationship, by its storage's target type, includes its entity.
 * - A formatter that links to the entity, such as `link_to_entity`, requests the entity's path too.
 * - The value is the v-model, and it is read only.
 *
 * A standalone field renders one root around its label and items. The root is a `<div>` that carries `druxt-field`,
 * `druxt-field--standalone`, `druxt-field--<type>` and `druxt-field--<field>`, such as `druxt-field--node--recipe`
 * and `druxt-field--field-tags`. They give the origin that an entity's root gives the fields inside it.
 *
 * - A wrapper component with one root element receives them as attributes.
 * - With `druxt.classes: false` the root stays, with no class.
 * - A field inside an entity has no root of its own.
 *
 * `display` gives the formatter, its settings and the label in place of the display's.
 *
 * - With a `display`, a field the view display does not show still renders. Its storage facts are read from the
 *   default form display.
 * - A field Drupal does not return renders nothing, and no label. So does a field the display does not show, without
 *   a `display`. The development tools name it.
 * - Given both `schema` and an entity, it throws a `TypeError`.
 *
 * @slot default { errors, relationship, schema, langcode, modelValue } - The label, then each item. A template used in place of a wrapper component receives the wrapper's props.
 * @slot label - The label, unless a view hides it. Drupal's `visually_hidden` label renders, as `druxt-field__label--hidden`.
 * @slot label-above - The label, when it sits above the items.
 * @slot label-inline - The label, when it sits inline with the items.
 * @slot field-[delta] - One slot per item, named by its delta, such as `field-0`.
 *
 * @see https://druxtjs.org/modules/entity
 *
 * @example <caption>Standalone, one field of a named entity</caption> @lang vue
 * <DruxtField type="node--recipe" :uuid="uuid" field="field_media_image" mode="full" />
 *
 * @example <caption>Standalone, with a view's formatter</caption> @lang vue
 * <DruxtField type="node--recipe" :uuid="uuid" field="title" :display="{ type: 'string', settings: { link_to_entity: true }, label: false }" />
 *
 * @example @lang vue
 * <DruxtField
 *   v-model="value"
 *   :schema="{
 *     config: { schemaType: 'view' },
 *     id: 'field_summary',
 *     label: { position: 'above', text: 'Summary' },
 *     settings: { config: {}, display: {} },
 *     type: 'string',
 *   }"
 * />
 *
 * @example <caption>The default output of an image field, `field_image`, with the `image` formatter</caption> @lang html
 * <span class="druxt-field__label druxt-field__label--above druxt-field__label--field-image">Image</span>
 * <div class="druxt-field__item druxt-field__item--image druxt-field__item--field-image"><img src="/sites/default/files/druxt.png" alt="The Druxt logo"></div>
 *
 * @example <caption>The default output of a tags field, `field_tags`, which allows several values</caption> @lang html
 * <span class="druxt-field__label druxt-field__label--inline druxt-field__label--field-tags">Tags</span>
 * <ul class="druxt-field__items druxt-field__items--field-tags">
 *   <li class="druxt-field__item druxt-field__item--reference-label druxt-field__item--entity-reference-label druxt-field__item--field-tags druxt-field__item--multiple"><a href="/tags/pastry">Pastry</a></li>
 *   <li class="druxt-field__item druxt-field__item--reference-label druxt-field__item--entity-reference-label druxt-field__item--field-tags druxt-field__item--multiple"><a href="/tags/egg">Egg</a></li>
 * </ul>
 *
 * @example <caption>DruxtField wrapper component boilerplate</caption> @lang vue
 * <script setup lang="ts">
 * const props = defineProps(druxtFieldProps)
 * const { items, label } = useDruxtField(props)
 * </script>
 *
 * <template>
 *   <div class="field">
 *     <slot name="label" />
 *     <slot />
 *   </div>
 * </template>
 */
export default defineComponent({
  name: 'DruxtField',

  props: {
    ...druxtModuleProps,
    /** JSON:API errors for the field, such as from a form's failed save. */
    errors: { type: Array as PropType<JsonApiError[]>, default: () => [] },
    /** Whether the field is a JSON:API relationship. */
    relationship: { type: Boolean, default: false },
    /**
     * The field's schema, from the display schema, with the display's `config`, as DruxtEntity hands it.
     *
     * Without it, `type`, `uuid` and `field` name the field to load.
     *
     * @example @lang js
     * { id: 'body', type: 'text_default', label: { text: 'Body', position: 'hidden' }, settings: { config: {}, display: {} }, config: { schemaType: 'view' } }
     */
    schema: { type: Object as PropType<DruxtFieldSchema>, default: undefined },
    /** Standalone: the entity's JSON:API resource type, such as `node--recipe`. */
    type: { type: String, default: undefined },
    /** Standalone: the entity's uuid. */
    uuid: { type: String, default: undefined },
    /** Standalone: the field's id, such as `field_media_image`. */
    field: { type: String, default: undefined },
    /** Standalone: the display mode the field's schema is read from. Defaults to `default`. */
    mode: { type: String, default: undefined },
    /** Standalone: the schema type. Only `view`, the default, renders standalone in 2.0. */
    schemaType: { type: String, default: undefined },
    /**
     * A formatter in place of the display's, as a view's fields row or a Layout Builder field block configures one.
     *
     * `type` names the formatter. `settings` replace the display's. `label` replaces the label, or `false` hides it.
     *
     * @example @lang js
     * { type: 'string', settings: { link_to_entity: true }, label: false }
     */
    display: { type: Object as PropType<DruxtFieldDisplay>, default: undefined },
    /**
     * Whether the field is being edited.
     *
     * Its output then starts with DruxtEditControls, given the entity and the field, where an editing module renders
     * its controls. A wrapper gets an `editControls` slot to place them itself.
     *
     * The field's widget in place of its formatter, saving the field alone, comes in 2.1.0.
     *
     * @example @lang vue
     * <DruxtField type="node--page" :uuid="uuid" field="title" :editing="editing" />
     */
    editing: { type: Boolean, default: false },
  },

  // Spread into a new array, because Vue types `emits` as a mutable array.
  emits: [...druxtModuleEmits],

  setup: (props) => {
    // The entity an entity renders the field in, or the one a standalone field names.
    const entity = inject(DRUXT_FIELD_ENTITY, undefined)
    return useDruxtModule(props, withEditControls(fieldContract(props), {
      editing: () => props.editing,
      target: () => {
        if (!entity) return props.type ? { type: props.type, id: props.uuid, field: props.field } : undefined
        const { type, id, attributes } = entity.value
        const langcode = attributes?.langcode
        return { type, id, ...(typeof langcode === 'string' ? { langcode } : {}), field: props.schema?.id }
      },
      module: 'DruxtField',
    }))
  },
})
