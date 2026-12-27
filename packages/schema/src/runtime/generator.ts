import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import { DruxtClient } from '@druxt/client'
import type { DruxtClientOptions, DruxtError, JsonApiCollection, JsonApiIndex } from '@druxt/client'

import { Schema } from './utils/schema'
import type { SchemaConfiguration } from './utils/schema'
import type { Schema as SchemaData } from './types'
import { parseSchemaId } from './utils/schemaId'

/** The DruxtSchema options: the client's options, the schema options and an optional client. */
export interface DruxtSchemaOptions extends DruxtClientOptions {
  /** The schema filter, and the entity types with no page of their own. A filter of one pattern is read as a list. */
  schema?: { filter?: Array<string | RegExp>, withoutPages?: string[] }

  /**
   * The URL prefix of the language to read Drupal's configuration under, such as `es`.
   *
   * The schemas then carry Drupal's translation of the labels and settings. Without a prefix, the default language is
   * read, unprefixed.
   */
  prefix?: string

  /** A client to use, such as the signed-in build client. */
  druxtClient?: DruxtClient
}

/**
 * Rebuilds a filter that the server route received as a string.
 *
 * A RegExp serialized as `/pattern/flags` is rebuilt. Any other string stays a pattern string.
 *
 * @param filter - A filter pattern.
 * @returns The RegExp, or the filter as it was given.
 */
export const revive = (filter: string | RegExp): string | RegExp => {
  const match = typeof filter === 'string' ? /^\/(.*)\/([dgimsuvy]*)$/.exec(filter) : null
  return match ? new RegExp(match[1]!, match[2]) : filter
}

/**
 * Core and common contrib content entity types with no page of their own.
 *
 * Such a type has no canonical route, and Drupal never renders it through a display. So no display is synthesized for
 * it.
 *
 * The JSON:API index does not say which types have pages, so a site adds its own with `druxt.schema.withoutPages`.
 */
export const WITHOUT_PAGES = ['consumer', 'content_moderation_state', 'crop', 'menu_link_content', 'oauth2_token', 'path_alias', 'redirect', 'shortcut']

// The display types that Drupal omitted some of. Each is warned about once per process, not once per language.
const warnedDisplays = new Set<string>()

/** The parts of an enabled display. */
interface DisplayParts {
  entityType: string
  bundle: string
  mode: string
  schemaType: 'view' | 'form'
  /** Set for a default display that Drupal does not store. The generator builds it from the bundle's fields. */
  synthesized?: boolean
}

// Each generator's generators for other languages, by prefix. They are kept apart, so an instance has the same own
// properties as in 1.x.
const languageGenerators = new WeakMap<DruxtSchema, Map<string, DruxtSchema>>()

/**
 * The DruxtSchema class.
 *
 * It builds Druxt Schema objects from the Entity Form Display and Entity View Display data in Drupal's JSON:API.
 *
 * The schema Nuxt module runs it at build time. 2.x does not export it from a package entry.
 *
 * @example @lang js
 * const druxtSchema = new DruxtSchema('https://example.com', {})
 * const { schemas } = await druxtSchema.get()
 */
class DruxtSchema {
  // The properties are declared, not initialized, so an instance has the same own properties as in 1.x.

  /** The options, with the defaults applied and each filter rebuilt. */
  declare options: DruxtSchemaOptions & { schema: { filter?: Array<string | RegExp>, withoutPages?: string[] } }

  /**
   * The Druxt Client instance.
   *
   * @see {@link https://druxtjs.org/api/packages/druxt/client|DruxtClient}
   */
  declare druxt: DruxtClient

  /** The read of the enabled displays, shared by every caller. Null after a read that failed. */
  declare displays?: Promise<DisplayParts[]> | null

  /**
   * Creates a schema generator for one Drupal site.
   *
   * It sets up the options, and a DruxtClient when none is given.
   *
   * @example @lang js
   * const schema = new DruxtSchema('https://example.com', {})
   *
   * @param baseUrl - The Drupal base URL.
   * @param options - The DruxtSchema options.
   * @param options.headers - Headers sent with every request.
   * @param options.endpoint - The JSON:API endpoint, `jsonapi` by default.
   * @throws When `baseUrl` is empty.
   *
   * @todo Document DruxtSchema authentication options.
   * @todo Document DruxtSchema filter options.
   */
  constructor(baseUrl: string, options: DruxtSchemaOptions = {}) {
    if (!baseUrl) throw new Error('The \'baseUrl\' parameter is required.')

    this.options = {
      auth: {
        type: false
      },
      schema: {
        filter: [],
      },

      ...options
    }

    // The server route gets its filter as strings, with a RegExp serialized as `/pattern/flags`. Each is rebuilt here.
    // An environment variable gives a filter as one string, which is then a list of that pattern.
    this.options.schema = {
      ...this.options.schema,
      filter: [this.options.schema.filter || []].flat().map((f) => revive(f)),
    }

    // Use the client that was given, such as the signed-in build client. 1.x always made its own.
    this.druxt = options.druxtClient || new DruxtClient(baseUrl, this.options)
  }

  /**
   * Gets every available schema, for the entity view displays and the entity form displays.
   *
   * @returns The JSON:API resource index, the generated schemas by id, and the ids of the displays the filter excluded.
   *
   * @example @lang js
   * const { schemas } = await schema.get()
   *
   * @todo Rename the `get()` method to `getAll()`.
   */
  async get(): Promise<{ index: JsonApiIndex, schemas: Record<string, SchemaData | undefined>, excluded: string[] }> {
    const index = await this.druxt.getIndex(null, this.prefix)

    const displays: SchemaConfiguration[] = (await this.getDisplays()).map((display) => ({
      ...display,
      filter: this.options.schema.filter,
      ...index[[display.entityType, display.bundle].join('--')]
    }))

    // Each display's schema is generated, unless the filter excludes it. The excluded ids are recorded, so the runtime
    // can tell a display the filter left out from a display Drupal does not have.
    const configured = displays.map((config) => new Schema(config, { druxtSchema: this }))
    const excluded = configured.filter((schema) => !schema.isValid).map((schema) => schema.id)
    const schemas = Object.fromEntries(
      (await Promise.all(configured.filter((schema) => schema.isValid).map(async (schema) => {
        await schema.generate()
        return schema
      })))
        // A display that could not be generated has no schema. It is left out, so every id listed has a schema.
        .filter((schema) => !!schema.schema)
        .map((schema) => ([schema.id, schema.schema]))
    )

    return { index, schemas, excluded }
  }

  /**
   * Gets the enabled view and form displays, as the build reads them.
   *
   * They are checked for permissions, and read once for the life of this instance.
   */
  private getDisplays(): Promise<DisplayParts[]> {
    if (!this.displays) {
      this.displays = this.readDisplays()
      // A failed read is not kept, so the next call tries again.
      this.displays.catch(() => { this.displays = null })
    }
    return this.displays
  }

  /** The URL prefix of the language this generator reads under. It is empty for the default language. */
  get prefix(): string {
    return this.options.prefix || ''
  }

  /**
   * Reads every display of one kind, entity view displays or entity form displays, page by page.
   *
   * A first page that fails throws, so a permission the site has not granted is still reported.
   *
   * When a page after the first fails, the displays are read again in requests that each ask for a first page:
   *
   * - The displays are filtered by entity type, with the entity types taken from the index.
   * - An entity type with more than a page of displays is filtered by bundle too.
   * - A bundle with more than a page of its own is read to its last page. That read fails on such a site, so the
   *   build fails and never leaves displays out.
   *
   * Drupal Canvas 1.12.0 answers 500 to any page of a configuration collection after the first.
   *
   * @param resourceType - The display resource type, such as `entity_view_display--entity_view_display`.
   * @param index - The JSON:API index, for the entity types and their bundles.
   * @returns The collections, one for each page read.
   */
  private async readDisplayCollections(resourceType: string, index: JsonApiIndex): Promise<JsonApiCollection[]> {
    const query = () => new DrupalJsonApiParams().addSort('drupal_internal__id')
    try {
      return await this.druxt.getCollectionAll(resourceType, query(), this.prefix)
    } catch {
      // This read of the first page throws when the first page is the one that fails.
      await this.druxt.getCollection(resourceType, query(), this.prefix)
    }

    // The bundles of each entity type. An entity type is Drupal's own name, and a Map reads none of them as a member
    // every object inherits.
    const bundles = new Map<string, string[]>()
    for (const key of Object.keys(index)) {
      const [entityType, bundle] = key.split('--')
      if (entityType && bundle) bundles.set(entityType, [...(bundles.get(entityType) || []), bundle])
    }
    return (await Promise.all([...bundles].map(async ([entityType, names]) => {
      const byType = await this.druxt.getCollection(resourceType, query().addFilter('targetEntityType', entityType), this.prefix)
      if (!byType.links?.next?.href) return [byType]

      // Each bundle is read to its last page. A bundle with more than a page of displays then fails the build, and
      // never loses some of them.
      return (await Promise.all(names.map((bundle) => this.druxt.getCollectionAll(resourceType, query().addFilter('targetEntityType', entityType).addFilter('bundle', bundle), this.prefix)))).flat()
    }))).flat()
  }

  /**
   * Reads the enabled displays from Drupal, and adds a default display for each bundle that stores none.
   *
   * @returns The enabled displays, then the synthesized ones.
   * @throws When Drupal omitted displays for lack of permissions.
   */
  private async readDisplays(): Promise<DisplayParts[]> {
    const index = await this.druxt.getIndex(null, this.prefix)

    // The id of every stored display, enabled or not. It shows which bundles have no stored default display.
    const stored = new Set<string>()
    const entityTypes = new Set<string>()
    // The kinds of display that Drupal omitted some of.
    const omitted = new Set<'view' | 'form'>()
    const read = (await Promise.all((['view', 'form'] as const).map(async (schemaType) => {
      const resourceType = `entity_${schemaType}_display--entity_${schemaType}_display`
      if (!index[resourceType]) return []
      const result = await this.readDisplayCollections(resourceType, index)

      // Throw when Drupal omitted displays for lack of permissions.
      try {
        result.forEach((collection) => this.druxt.checkPermissions({ data: collection }))
      } catch(err) {
        // `checkPermissions` throws an error in the client's shape.
        this.druxt.error(err as DruxtError)
      }

      // Drupal can omit a display and name no permission, as an access module's refusal does.
      if (result.some((collection) => !!collection.meta?.omitted)) {
        omitted.add(schemaType)
        if (!warnedDisplays.has(resourceType)) this.druxt.log?.warn(`DRUXT_E02003: Drupal omitted some of the ${schemaType} displays (${resourceType}) for the build's reader, without naming a permission. A bundle whose default ${schemaType} display was omitted looks like a bundle that stores none, so Druxt doesn't build default ${schemaType} displays. Give the role of the build's credentials (DRUXT_BUILD_CLIENT_ID and DRUXT_BUILD_CLIENT_SECRET, or druxt.build.auth) access to every display, and rebuild.`)
        warnedDisplays.add(resourceType)
      }

      for (const data of result.flatMap((collection) => collection.data)) {
        // Display config entities always carry their attributes.
        stored.add([schemaType, data.attributes!.targetEntityType, data.attributes!.bundle, data.attributes!.mode].join('.'))
        entityTypes.add(data.attributes!.targetEntityType as string)
      }

      return result.flatMap((collection) =>
        collection.data
          .filter((data) => !!data.attributes!.status)
          .map((data) => ({
            entityType: data.attributes!.targetEntityType as string,
            bundle: data.attributes!.bundle as string,
            mode: data.attributes!.mode as string,
            schemaType,
          })))
    }))).flat()

    // The types no display is synthesized for: Druxt's list, and the site's.
    const withoutPages = new Set([...WITHOUT_PAGES, ...(this.options.schema.withoutPages || [])])

    // A display is synthesized for a content entity bundle that the index lists, and that has no stored default view
    // or form display. A vocabulary made in the UI is such a bundle. Drupal renders and edits it through an implicit
    // default display, and so does Druxt.
    //
    // A bundle's type differs from its entity type. A type with no bundles repeats its entity type's name, and a
    // configuration entity type repeats its name too. So such a type counts only when its entity type has stored
    // displays.
    //
    // None is synthesized of a kind that Drupal omitted displays of. The bundle may store a display the build can't see.
    const bundles = Object.keys(index)
      .map((type) => type.split('--'))
      .filter((parts): parts is [string, string] => parts.length === 2 && !withoutPages.has(parts[0]!) && (parts[0] !== parts[1] || entityTypes.has(parts[0]!)))
    const synthesized: DisplayParts[] = (['view', 'form'] as const)
      .filter((schemaType) => !omitted.has(schemaType) && !!index[`entity_${schemaType}_display--entity_${schemaType}_display`])
      .flatMap((schemaType) => bundles
        .filter(([entityType, bundle]) => !stored.has([schemaType, entityType, bundle, 'default'].join('.')))
        .map(([entityType, bundle]) => ({ entityType, bundle, mode: 'default', schemaType, synthesized: true })))

    return [...read, ...synthesized]
  }

  /** Gets the id of every enabled display, as the build reads them. */
  async getDisplayIds(): Promise<Set<string>> {
    return new Set((await this.getDisplays()).map((d) => [d.entityType, d.bundle, d.mode, d.schemaType].join('--')))
  }

  /**
   * Generates one schema by its id.
   *
   * Only a schema the build could have generated is generated, so an invented id never reaches Drupal's
   * configuration:
   *
   * - The id's entity type and bundle must be a resource type in the JSON:API index.
   * - Its display must exist and be enabled.
   *
   * With a `langcode`, the schema is read under the prefix the site serves that language at, as `{ es: 'spanish' }`
   * gives `spanish`. It then carries Drupal's translation of the labels and settings, as on druxt-schema 0.13.0.
   *
   * @param id - The schema id, `<entity type>--<bundle>--<mode>--<view|form>`.
   * @param options - Optional. The language to read the schema in.
   * @param options.langcode - The langcode. Without one, the generator's own prefix is read.
   * @returns The schema, or undefined when the id or its display is unavailable.
   *
   * @example @lang js
   * const schema = await druxtSchema.getSchemaById('node--recipe--default--view', { langcode: 'es' })
   */
  async getSchemaById(id: string, options: { langcode?: string } = {}): Promise<SchemaData | undefined> {
    if (options.langcode) {
      // Both are compared as the client reads them. This generator's empty prefix is the default language's, and a
      // language served with no prefix reads at the empty prefix too, though it is not the default language.
      const prefix = this.druxt.urlPrefix(options.langcode)
      if (prefix !== this.druxt.urlPrefix(this.prefix)) {
        // One generator for each prefix, so its displays are read once. It is given the langcode, which the client
        // reads under the language's prefix, the empty one included.
        const generators = languageGenerators.get(this) || new Map<string, DruxtSchema>()
        languageGenerators.set(this, generators)
        let other = generators.get(prefix)
        if (!other) {
          other = new DruxtSchema(this.druxt.options.baseUrl!, { ...this.options, druxtClient: this.druxt, prefix: options.langcode })
          generators.set(prefix, other)
        }
        return other.getSchemaById(id)
      }
    }

    const parts = parseSchemaId(id)
    if (!parts) return undefined

    const index = await this.druxt.getIndex(null, this.prefix)
    const resource = index[[parts.entityType, parts.bundle].join('--')]
    if (!resource) return undefined

    const display = (await this.getDisplays()).find((d) => [d.entityType, d.bundle, d.mode, d.schemaType].join('--') === id)
    if (!display) return undefined

    const schema = await this.getSchema({ ...parts, filter: this.options.schema.filter, ...resource, ...(display.synthesized ? { synthesized: true } : {}) })
    return schema?.schema
  }

  /**
   * Generates the schema that a configuration names.
   *
   * @param config - The Schema configuration object.
   * @param config.entityType - The Drupal entity type.
   * @param config.bundle - The entity bundle.
   * @param options - Optional. More schema generation options, such as preloaded JSON:API resource data.
   *
   * @returns The generated Schema, or undefined when the filter excludes the configuration or the bundle has no display
   *   for the mode.
   *
   * @example @lang js
   * const config = {
   *   entityType: 'node',
   *   bundle: 'page'
   * }
   * const schema = await schema.getSchema(config)
   *
   * @see {@link ./typedefs/schema|Schema}
   */
  async getSchema(config: SchemaConfiguration, options: Partial<ConstructorParameters<typeof Schema>[1]> = {}): Promise<Schema | undefined> {
    const schema = new Schema(config, { druxtSchema: this, ...options })

    if (!schema.isValid) {
      return undefined
    }

    // A bundle with no display for the mode has no schema. 1.x answered `false` here.
    if (!(await schema.generate())) return undefined
    return schema
  }
}

export { DruxtSchema }
