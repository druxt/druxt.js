import { isMapKey, ownValue } from '@druxt/client'
import type { DruxtClientQuery, JsonApiDocument, JsonApiResource, ResourceField } from '@druxt/client'
import type { DruxtSchema } from '../generator'
import type { Schema as SchemaData, SchemaConfig, SchemaField } from '../types'

/** A config entity resource. Drupal always sends its attributes. */
interface ConfigResource extends JsonApiResource {
  attributes: Record<string, any>
}

/** A collection of config entity resources. */
type ConfigCollection = JsonApiDocument<ConfigResource[]>

/**
 * Tells whether a field is translatable.
 *
 * It is the field config's flag, or else a base field override's flag, or else `true`. A base field definition's flag
 * is not in the JSON:API, and most base fields are translatable.
 *
 * @param field - The field name.
 * @param fieldConfig - The bundle's field config.
 * @param overrides - The bundle's base field overrides, when Drupal lists them to the reader.
 */
const translatableOf = (field: string, fieldConfig: ConfigCollection, overrides?: ConfigCollection): boolean => {
  const flag = (collection?: ConfigCollection) => collection?.data.find((element) => element.attributes.field_name === field)?.attributes.translatable
  const own = flag(fieldConfig)
  if (typeof own === 'boolean') return own
  const base = flag(overrides)
  return typeof base === 'boolean' ? base : true
}

/**
 * Gets the name a field has in the resource, which the JSON:API resource config can change.
 *
 * A field is Drupal's own name, and can be one every object inherits a member for, such as `constructor`. The
 * resource config has a name for it only when it lists the field.
 *
 * @param field - The field's name in Drupal.
 * @param resourceFields - The resource type's fields, from the JSON:API resource config.
 * @returns The public name, or the field's own name when the resource config gives no other.
 */
const publicNameOf = (field: string, resourceFields?: Record<string, ResourceField>): string => {
  const listed = ownValue(resourceFields, field)
  return listed && listed.publicName !== field ? listed.publicName : field
}

/**
 * The Druxt Schema configuration object.
 *
 * It has the display's parts, and the JSON:API index entry that the DruxtSchema class spreads in.
 *
 * @example @lang js
 * {
 *   bundle: 'page',
 *   entityType: 'node',
 *   filter: [],
 *   mode: 'default',
 *   schemaType: 'view'
 * }
 */
export interface SchemaConfiguration extends Partial<Omit<SchemaConfig, 'bundle'>> {
  bundle?: string | null
  resourceFields?: Record<string, ResourceField>
}

// The resource collections each generator has read. They are cached per generator, so a new generator reads fresh
// configuration over a shared client. Each entry holds the request's promise, so concurrent callers share one fetch.
const resourceCache = new WeakMap<DruxtSchema, Map<string, Promise<ConfigCollection | undefined>>>()

/**
 * The Schema generator utility.
 *
 * It generates a Druxt Schema object for one Drupal entity display mode. It reads the Entity Form Display and Entity
 * View Display configuration from Drupal's JSON:API.
 *
 * The DruxtSchema class uses it to build the schema files that the DruxtEntity module consumes. It is not typically
 * used directly.
 *
 * @see {@link https://druxtjs.org/modules/schema|Schema module guide}
 */
class Schema {
  // The properties are declared, not initialized, so an instance has the same own properties as in 1.x.

  /** The resource type's fields from the JSON:API resource config, which can give a field another public name. */
  declare resourceFields?: Record<string, ResourceField>

  /** The configuration, with the defaults applied. */
  declare config: SchemaConfig

  /** The schema id. It is set from the resource type or the bundle, which DruxtSchema's configurations always carry. */
  declare id: string

  /** False when the configuration has a filter and the id matches none of its patterns. */
  declare isValid: boolean

  /** The display's id in Drupal: `<entity type>.<bundle>.<mode>`. */
  declare displayId: string

  /** The JSON:API resource type: `<entity type>--<bundle>`. */
  declare resourceType: string

  /** The preloaded JSON:API resources, by resource type. */
  declare data: Record<string, ConfigResource>

  /** The schema's fields as they are generated, by field name. */
  declare fields: Record<string, SchemaField>

  /** The DruxtSchema instance that the configuration is read through. */
  declare druxtSchema: DruxtSchema

  /** The generated schema. It is set by `generate()`. */
  declare schema?: SchemaData

  /**
   * Creates the generator of one display's schema.
   *
   * @example @lang js
   * const schema = new Schema({ entityType: 'node', bundle: 'page' }, { druxtSchema })
   * const data = await schema.generate()
   *
   * @param config - The Schema configuration object.
   * @param context - Additional Schema generation context.
   * @param context.druxtSchema - A DruxtSchema instance, used to fetch the display and field configuration.
   * @param context.data - Preloaded JSON:API resource data.
   */
  constructor(config: SchemaConfiguration, { druxtSchema, data }: { druxtSchema: DruxtSchema, data?: ConfigResource }) {
    if (config.resourceFields) {
      this.resourceFields = config.resourceFields
      delete config.resourceFields
    }

    this.config = {
      entityType: 'node',
      bundle: null,
      mode: 'default',
      schemaType: 'view',
      filter: [],

      ...config
    }

    // Build the id from the resource type.
    if (!this.id && this.config.resourceType) {
      this.id = [this.config.resourceType, this.config.mode, this.config.schemaType].join('--')
    }

    // Build the id from the entity type and the bundle.
    if (!this.id && this.config.bundle) {
      this.id = [this.config.entityType, this.config.bundle, this.config.mode, this.config.schemaType].join('--')
    }

    // With a filter, the schema is valid only when its id matches one of the patterns.
    this.isValid = true
    if ((this.config.filter || []).length > 0) {
      this.isValid = false

      for (const filter of this.config.filter) {
        const match = this.id.match(filter)
        if (match) {
          this.isValid = true
          break
        }
      }
    }

    this.displayId = [this.config.entityType, this.config.bundle, this.config.mode].join('.')
    this.resourceType = [this.config.entityType, this.config.bundle].join('--')

    // A resource type is Drupal's own name. One a map can keep nothing under, such as `__proto__`, is not preloaded.
    this.data = {}
    if (typeof data !== 'undefined' && isMapKey(data.type)) {
      this.data[data.type] = data
    }

    this.fields = {}

    this.druxtSchema = druxtSchema
  }

  /**
   * Generates the schema for the configured schema type, `view` or `form`.
   *
   * @example @lang js
   * const data = await schema.generate()
   *
   * @returns The generated schema, or false if the display configuration is unavailable.
   */
  async generate(): Promise<SchemaData | false> {
    // Call the method that the schema type names, as 1.x did.
    return this[this.config.schemaType as 'form' | 'view']()
  }

  /**
   * Gets a collection of JSON:API resources. Preloaded data is used where there is some.
   *
   * @param resource - The JSON:API resource type.
   * @param query - The JSON:API query's parameters.
   *
   * @returns The whole JSON:API collection, the preloaded resource, or undefined when the index does not list the type.
   */
  async getResources(resource: string, query: Record<string, unknown>): Promise<ConfigCollection | ConfigResource | undefined> {
    const preloaded = ownValue(this.data, resource)
    if (preloaded) return preloaded

    const client = this.druxtSchema.druxt
    if (!resourceCache.has(this.druxtSchema)) resourceCache.set(this.druxtSchema, new Map())
    const cache = resourceCache.get(this.druxtSchema)!

    // Read under the generator's prefix for its language, so a translated label or setting is the language's own.
    const prefix = this.druxtSchema.prefix
    const cacheKey = JSON.stringify([prefix, resource, query])
    if (!cache.has(cacheKey)) {
      // A type the index does not list is not exposed, so it is not read. Config entities always carry their
      // attributes.
      const request = client.getIndex(resource, prefix).then((entry): Promise<ConfigCollection> | undefined => entry ? this.readCollection(resource, query, prefix) : undefined)
      cache.set(cacheKey, request)

      // A failed request is dropped, so the next call tries again.
      request.catch(() => cache.delete(cacheKey))
    }

    return cache.get(cacheKey)!
  }

  /**
   * Reads a collection of config entities to its end.
   *
   * Drupal sends 50 resources to a page. A collection with more is read again in id order, and each page is asked for
   * by the id it starts after. Drupal Canvas 1.12.0 answers 500 to any page of a configuration collection that is
   * asked for by its offset, as the `next` link asks.
   *
   * Drupal can omit every resource of a page for the reader, and still link the next page. Such a page has no id to
   * go on from, so the page after it is asked for by the offset in its `next` link, and the read fails where Drupal
   * refuses that.
   *
   * @param resource - The JSON:API resource type.
   * @param query - The JSON:API query's parameters.
   * @param prefix - The URL prefix of the language.
   * @returns The collection, with every page's resources in its `data`.
   * @throws When a page fails, so a schema is never generated from part of the configuration.
   */
  private async readCollection(resource: string, query: Record<string, unknown>, prefix: string): Promise<ConfigCollection> {
    const read = (more: Record<string, unknown> = {}) => this.druxtSchema.druxt.getCollection(resource, { ...query, ...more } as DruxtClientQuery, prefix) as Promise<ConfigCollection>
    const first = await read()
    if (!first.links?.next) return first

    const data: ConfigResource[] = []
    let after: string | undefined
    // How many resources to pass over from `after`, while Drupal omits whole pages for the reader.
    let offset = 0
    for (;;) {
      const page = await read({
        sort: 'drupal_internal__id',
        ...(after ? { 'filter[after][condition][path]': 'drupal_internal__id', 'filter[after][condition][operator]': '>', 'filter[after][condition][value]': after } : {}),
        ...(offset ? { 'page[offset]': offset } : {}),
      })
      data.push(...page.data)
      if (!page.links?.next) return { ...first, data }

      const last = page.data[page.data.length - 1]?.attributes.drupal_internal__id as string | undefined
      if (last === undefined) {
        // Readable resources may follow a page with none, so the collection is not returned as if it ended here.
        const next = Number(new URL(page.links.next.href, 'http://localhost').searchParams.get('page[offset]'))
        if (!(next > offset)) throw new Error(`Drupal omitted a page of ${resource} and gave no offset for the next, so the rest of it could not be read.`)
        offset = next
        continue
      }
      if (last === after) throw new Error(`Drupal answered the same page of ${resource} twice, so the rest of it could not be read.`)
      after = last
      offset = 0
    }
  }

  /**
   * Warns when Drupal lists the base field overrides but omits them for the reader.
   *
   * A bundle's own label for a base field, such as a recipe's "Recipe Name", then stays Drupal's default on the site.
   * It warns once for each resource type.
   *
   * @param overrides - The override collection, as Drupal answered it.
   */
  private warnOmittedOverrides(overrides: ConfigCollection | undefined): void {
    const omitted = (overrides?.meta as { omitted?: unknown } | undefined)?.omitted
    if (!omitted || overrides?.data.length || warnedOverrides.has(this.resourceType)) return
    warnedOverrides.add(this.resourceType)
    this.druxtSchema.druxt.log?.warn(`DRUXT_E02002: The build could not read the base field overrides of ${this.resourceType}, so its base fields keep Drupal's default labels, such as Title where the bundle says otherwise. Give the role of the build's credentials (DRUXT_BUILD_AUTH_CLIENT_ID and DRUXT_BUILD_AUTH_CLIENT_SECRET, or druxt.build.auth) the "administer ${this.config.entityType} fields" permission, or the Druxt Drupal module's "access druxt resources" once it grants the overrides, and rebuild.`)
  }

  /**
   * Generates the form schema's fields.
   *
   * It reads the Entity Form Display, Field Config and Field Storage Config resources. The display's third-party
   * settings are put on the schema's `config.thirdPartySettings`.
   *
   * @returns The generated schema, or false if the display configuration is unavailable.
   */
  async form(): Promise<SchemaData | false> {
    // A bundle that Drupal stores no default form display for is edited through an implicit one, built from its fields.
    if (this.config.synthesized && this.config.mode === 'default' && !this.data['entity_form_display--entity_form_display']) return this.synthesize()

    // Take a collection's first display, or the preloaded display resource.
    const entityFormDisplay = await this.getResources('entity_form_display--entity_form_display', { 'filter[drupal_internal__id]': this.displayId }).then(res => res && 'data' in res && Array.isArray(res.data) ? res.data[0] : res as ConfigResource | undefined)

    // A disabled display has no schema. The build skips it too.
    if (!entityFormDisplay || entityFormDisplay.attributes?.status === false) return false

    // Only displays are preloaded, so the field configuration is always a collection.
    const fieldConfig = await this.getResources('field_config--field_config', { 'filter[entity_type]': this.config.entityType, 'filter[bundle]': this.config.bundle }) as ConfigCollection | undefined
    if (!fieldConfig) return false

    // The overrides give a base field's translatable flag and label, where the site overrides them. They are read
    // when Drupal lists the overrides to the reader.
    const baseFieldOverrides = await this.getResources('base_field_override--base_field_override', { 'filter[entity_type]': this.config.entityType, 'filter[bundle]': this.config.bundle }) as ConfigCollection | undefined
    this.warnOmittedOverrides(baseFieldOverrides)

    const fieldStorageConfig = await this.getResources('field_storage_config--field_storage_config', { 'filter[entity_type]': this.config.entityType }) as ConfigCollection | undefined
    if (!fieldStorageConfig) return false
    this.config.thirdPartySettings = entityFormDisplay.attributes.third_party_settings || {}

    for (const field in entityFormDisplay.attributes.content) {
      const display = {
        id: null,
        label: null,
        type: null,
        weight: null,
        settings: {},
        third_party_settings: {},

        ...entityFormDisplay.attributes.content[field]
      }

      const configResource = { attributes: {}, ...fieldConfig.data.find(element => element.attributes.field_name === field) }
      // A base field has no field config. The bundle's override of it gives its label, description and required flag,
      // where Drupal lists the overrides to the reader. An example is a recipe's title labelled "Recipe Name".
      const override = baseFieldOverrides?.data.find(element => element.attributes.field_name === field)?.attributes || {}
      const config = {
        description: null,
        label: null,
        required: false,
        settings: {},

        ...(override.label !== undefined ? { label: override.label } : {}),
        ...(override.description !== undefined ? { description: override.description } : {}),
        ...(override.required !== undefined ? { required: override.required } : {}),
        ...configResource.attributes
      }

      const storageResource = { attributes: {}, ...fieldStorageConfig.data.find(element => element.attributes.field_name === field) }
      const storage = {
        cardinality: null,
        settings: {},

        ...storageResource.attributes
      }

      // The JSON:API resource config can give the field another public name.
      const fieldName = publicNameOf(field, this.resourceFields)
      // A field a map can keep nothing under, such as one named `__proto__`, is in no schema.
      if (!isMapKey(fieldName)) continue

      this.fields[fieldName] = {
        id: fieldName,
        description: config.description,
        label: {
          text: config.label,
          position: display.label,
        },
        cardinality: storage.cardinality,
        required: config.required,
        type: display.type,
        weight: display.weight,
        settings: {
          config: config.settings,
          display: display.settings,
          storage: storage.settings,
          translatable: translatableOf(field, fieldConfig, baseFieldOverrides),
        },
        thirdPartySettings: display.third_party_settings
      }
    }

    // A moderation state widget needs its workflow. It is read with the build's credentials, which an editor often
    // lacks.
    const moderated = Object.values(this.fields).filter((field) => field.type === 'moderation_state_default')
    if (moderated.length) {
      const workflows = await this.getResources('workflow--workflow', {}).catch(() => undefined) as ConfigCollection | undefined
      const settings = (workflows?.data || []).map((item) => item.attributes?.type_settings as { entity_types?: Record<string, string[]> } | undefined)
        .find((item) => !!this.config.bundle && !!ownValue(item?.entity_types, this.config.entityType)?.includes(this.config.bundle))

      // The build user's own permitted transitions are left out. They say nothing of the editor's.
      const { permitted_transitions: _own, ...shared } = (settings || {}) as Record<string, unknown>
      if (settings) for (const field of moderated) field.settings.workflow = shared
      else if (!warnedWorkflows.has(this.resourceType)) {
        warnedWorkflows.add(this.resourceType)
        this.druxtSchema.druxt.log?.warn(`DRUXT_E04007: The build could not read the workflow that moderates ${this.resourceType}, so its moderation state widget is a text input for an editor who can't read it either. Give the role of the build's credentials (DRUXT_BUILD_AUTH_CLIENT_ID and DRUXT_BUILD_AUTH_CLIENT_SECRET, or druxt.build.auth) the "administer workflows" permission, and rebuild.`)
      }
    }

    this.schema = {
      id: this.id,
      resourceType: this.resourceType,
      // `Number()` makes a null weight sort as 0, as subtracting the raw weights does.
      fields: Object.values(this.fields).sort((a, b) => Number(a.weight) - Number(b.weight)),
      groups: [],
      config: this.config
    }

    return this.schema
  }

  /**
   * Generates the view schema's fields.
   *
   * It reads the Entity View Display, Field Config and Field Storage Config resources. The display's third-party
   * settings, such as Layout Builder's, are put on the schema's `config.thirdPartySettings`.
   *
   * @returns The generated schema, or false if the display configuration is unavailable.
   */
  async view(): Promise<SchemaData | false> {
    // A bundle that Drupal stores no default display for, as the display list showed, is rendered through an implicit
    // one, built from its fields.
    if (this.config.synthesized && this.config.mode === 'default' && !this.data['entity_view_display--entity_view_display']) return this.synthesize()

    // Take a collection's first display, or the preloaded display resource.
    const entityViewDisplay = await this.getResources('entity_view_display--entity_view_display', { 'filter[drupal_internal__id]': this.displayId }).then(res => res && 'data' in res && Array.isArray(res.data) ? res.data[0] : res as ConfigResource | undefined)

    // A disabled display has no schema. The build skips it too.
    if (!entityViewDisplay || entityViewDisplay.attributes?.status === false) return false

    // Only displays are preloaded, so the field configuration is always a collection.
    const fieldConfig = await this.getResources('field_config--field_config', { 'filter[entity_type]': this.config.entityType, 'filter[bundle]': this.config.bundle }) as ConfigCollection | undefined
    if (!fieldConfig) return false

    // The overrides give a base field's translatable flag and label, where the site overrides them. They are read
    // when Drupal lists the overrides to the reader.
    const baseFieldOverrides = await this.getResources('base_field_override--base_field_override', { 'filter[entity_type]': this.config.entityType, 'filter[bundle]': this.config.bundle }) as ConfigCollection | undefined
    this.warnOmittedOverrides(baseFieldOverrides)

    // The entity type's field storage is read once for all its bundles, as the form reads it. A Drupal that does not
    // list field storage still gives a view schema, without the storage settings and the cardinality.
    const fieldStorageConfig = await this.getResources('field_storage_config--field_storage_config', { 'filter[entity_type]': this.config.entityType }) as ConfigCollection | undefined
    this.config.thirdPartySettings = entityViewDisplay.attributes.third_party_settings || {}

    for (const field in entityViewDisplay.attributes.content) {
      const display = {
        id: null,
        label: null,
        type: null,
        weight: null,
        settings: {},
        third_party_settings: {},

        ...entityViewDisplay.attributes.content[field]
      }

      const configResource = { attributes: {}, ...fieldConfig.data.find(element => element.attributes.field_name === field) }
      // A base field has no field config. The bundle's override of it gives its label, description and required flag,
      // where Drupal lists the overrides to the reader. An example is a recipe's title labelled "Recipe Name".
      const override = baseFieldOverrides?.data.find(element => element.attributes.field_name === field)?.attributes || {}
      const config = {
        description: null,
        label: null,
        required: false,
        settings: {},

        ...(override.label !== undefined ? { label: override.label } : {}),
        ...(override.description !== undefined ? { description: override.description } : {}),
        ...(override.required !== undefined ? { required: override.required } : {}),
        ...configResource.attributes
      }

      // The storage gives its settings and its cardinality, when Drupal lists the field storage. Its settings are such
      // as a reference's target type, a list's allowed values, a date's type or a decimal's scale.
      const storageResource = fieldStorageConfig?.data.find(element => element.attributes.field_name === field)
      const storage = fieldStorageConfig ? { cardinality: null, settings: {}, ...storageResource?.attributes } : undefined

      // The JSON:API resource config can give the field another public name.
      const fieldName = publicNameOf(field, this.resourceFields)
      // A field a map can keep nothing under, such as one named `__proto__`, is in no schema.
      if (!isMapKey(fieldName)) continue

      this.fields[fieldName] = {
        id: fieldName,
        description: config.description,
        label: {
          text: config.label,
          position: display.label,
        },
        ...(storage ? { cardinality: storage.cardinality } : {}),
        required: config.required,
        type: display.type,
        weight: display.weight,
        settings: {
          config: config.settings,
          display: display.settings,
          ...(storage ? { storage: storage.settings } : {}),
          translatable: translatableOf(field, fieldConfig, baseFieldOverrides),
        },
        thirdPartySettings: display.third_party_settings
      }
    }

    this.schema = {
      id: this.id,
      resourceType: this.resourceType,
      // `Number()` makes a null weight sort as 0, as subtracting the raw weights does.
      fields: Object.values(this.fields).sort((a, b) => Number(a.weight) - Number(b.weight)),
      groups: [],
      config: this.config
    }

    return this.schema
  }

  /**
   * Builds the default view or form display that Drupal renders or edits a bundle with when it stores none.
   *
   * A vocabulary made in the UI is such a bundle. The schema has:
   *
   * - The base fields Drupal shows by default.
   * - Then each of the bundle's fields, in the order the field config lists them, which is by config id. A view field
   *   has its field type's default formatter and the label above. A form field has its field type's default widget.
   *
   * A field type with no default that Druxt knows is left out. The schema is marked `synthesized`.
   *
   * @returns The generated schema, or false when the bundle's field configuration is unavailable.
   */
  async synthesize(): Promise<SchemaData | false> {
    const fieldConfig = await this.getResources('field_config--field_config', { 'filter[entity_type]': this.config.entityType, 'filter[bundle]': this.config.bundle }) as ConfigCollection | undefined
    if (!fieldConfig) return false
    const fieldStorageConfig = await this.getResources('field_storage_config--field_storage_config', { 'filter[entity_type]': this.config.entityType }) as ConfigCollection | undefined

    // The bundle's overrides of its base fields, as a stored display's schema has them.
    const baseFieldOverrides = await this.getResources('base_field_override--base_field_override', { 'filter[entity_type]': this.config.entityType, 'filter[bundle]': this.config.bundle }) as ConfigCollection | undefined
    this.warnOmittedOverrides(baseFieldOverrides)

    const form = this.config.schemaType === 'form'
    const defaults = form ? DEFAULT_WIDGETS : DEFAULT_FORMATTERS

    // The base fields Drupal shows by default, in their listed order.
    const base = (ownValue(form ? BASE_FORM_DEFAULTS : BASE_DEFAULTS, this.config.entityType) || []).map((field, weight): SchemaField => {
      const override = baseFieldOverrides?.data.find((element) => element.attributes.field_name === field.id)?.attributes || {}
      return {
        id: this.resourceFields?.[field.id]?.publicName || field.id,
        description: override.description ?? null,
        label: { text: override.label ?? field.label, position: field.position },
        required: override.required ?? !!field.required,
        type: field.type,
        weight,
        settings: { config: {}, display: {}, translatable: translatableOf(field.id, fieldConfig, baseFieldOverrides) },
        thirdPartySettings: {},
      }
    })

    // The bundle's own fields, after the base fields. A field type with no default is left out.
    const own = fieldConfig.data
      .filter((element) => !!ownValue(defaults, element.attributes.field_type))
      .map((element, index): SchemaField => {
        const storage = fieldStorageConfig?.data.find((item) => item.attributes.field_name === element.attributes.field_name)?.attributes
        const name = this.resourceFields?.[element.attributes.field_name]?.publicName || element.attributes.field_name
        return {
          id: name,
          description: element.attributes.description ?? null,
          label: { text: element.attributes.label ?? null, position: form ? null : 'above' },
          ...(fieldStorageConfig ? { cardinality: storage?.cardinality ?? null } : {}),
          required: !!element.attributes.required,
          type: defaults[element.attributes.field_type]!,
          weight: base.length + index,
          settings: {
            config: element.attributes.settings || {},
            display: {},
            ...(fieldStorageConfig ? { storage: storage?.settings || {} } : {}),
            translatable: typeof element.attributes.translatable === 'boolean' ? element.attributes.translatable : true,
          },
          thirdPartySettings: {},
        }
      })

    this.config.thirdPartySettings = {}
    this.schema = { id: this.id, resourceType: this.resourceType, fields: [...base, ...own], groups: [], config: this.config, synthesized: true }
    return this.schema
  }
}

// The resource types whose unreadable workflow the build has warned about. Each is warned about once per process.
const warnedWorkflows = new Set<string>()

// The resource types whose base field overrides Drupal omitted. Each is warned about once per process.
const warnedOverrides = new Set<string>()

/** The default formatter of each core field type, as Drupal's field type plugins name it. */
const DEFAULT_FORMATTERS: Record<string, string> = {
  boolean: 'boolean',
  changed: 'timestamp',
  created: 'timestamp',
  datetime: 'datetime_default',
  daterange: 'daterange_default',
  decimal: 'number_decimal',
  email: 'basic_string',
  entity_reference: 'entity_reference_label',
  file: 'file_default',
  float: 'number_decimal',
  image: 'image',
  integer: 'number_integer',
  link: 'link',
  list_float: 'list_default',
  list_integer: 'list_default',
  list_string: 'list_default',
  string: 'string',
  string_long: 'basic_string',
  telephone: 'basic_string',
  text: 'text_default',
  text_long: 'text_default',
  text_with_summary: 'text_default',
  timestamp: 'timestamp',
  uri: 'uri_link',
}

/** The default widget of each core field type, as Drupal's field type plugins name it. */
const DEFAULT_WIDGETS: Record<string, string> = {
  boolean: 'boolean_checkbox',
  datetime: 'datetime_default',
  daterange: 'daterange_default',
  decimal: 'number',
  email: 'email_default',
  entity_reference: 'entity_reference_autocomplete',
  file: 'file_generic',
  float: 'number',
  image: 'image_image',
  integer: 'number',
  link: 'link_default',
  list_float: 'options_select',
  list_integer: 'options_select',
  list_string: 'options_select',
  string: 'string_textfield',
  string_long: 'string_textarea',
  telephone: 'telephone_default',
  text: 'text_textfield',
  text_long: 'text_textarea',
  text_with_summary: 'text_textarea_with_summary',
  timestamp: 'datetime_timestamp',
  uri: 'uri',
}

/** A base field that an implicit default display shows, with its formatter or widget and its label. */
interface BaseDefault {
  id: string
  type: string
  label: string
  position: string | null
  required?: boolean
}

/** The base fields Drupal's implicit default view display shows, by entity type. */
const BASE_DEFAULTS: Record<string, BaseDefault[]> = {
  taxonomy_term: [{ id: 'description', type: 'text_default', label: 'Description', position: 'hidden' }],
}

/** The base fields Drupal's implicit default form display shows, by entity type. */
const BASE_FORM_DEFAULTS: Record<string, BaseDefault[]> = {
  taxonomy_term: [
    { id: 'name', type: 'string_textfield', label: 'Name', position: null, required: true },
    { id: 'description', type: 'text_textarea', label: 'Description', position: null },
  ],
}

export { Schema }
