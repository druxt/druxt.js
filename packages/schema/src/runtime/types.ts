/** A schema's configuration: the display it was generated from. */
export interface SchemaConfig {
  entityType: string
  bundle: string | null
  mode: string
  schemaType: string
  /** Patterns a schema id must match for the schema to be generated. */
  filter: Array<string | RegExp>
  resourceType?: string
  /** The display's third-party settings, by module, such as `layout_builder: { enabled: true }`. */
  thirdPartySettings?: Record<string, unknown>
  // The generator also spreads in the JSON:API index entry, such as its `href`.
  [key: string]: unknown
}

/** A field's label: its text, and where the display puts it. */
export interface SchemaFieldLabel {
  text?: string | null
  position?: string | null
}

/** One field of a schema. It is built from the display, the field config and the field storage config. */
export interface SchemaField {
  id: string
  description: string | null
  label: SchemaFieldLabel
  /** The field storage's cardinality, or `-1` for unlimited. Absent when Drupal does not list the field storage. */
  cardinality?: number | null
  required: boolean
  type: string | null
  weight: number | null
  /** Drupal's widget, formatter and field settings. They vary by plugin. */
  settings: {
    config: Record<string, any>
    display: Record<string, any>
    /**
     * The field storage's settings, such as `target_type`, `allowed_values`, `datetime_type` or `scale`.
     *
     * Absent when Drupal does not list the field storage.
     */
    storage?: Record<string, any>
    /**
     * Whether the field is translatable.
     *
     * It is the field config's flag, or else the base field override's flag, or else `true`. A base field definition's
     * flag is not in the JSON:API.
     */
    translatable?: boolean
    /**
     * A moderation state widget's workflow settings: its states, its transitions and its default state.
     *
     * They are read at build with the build's credentials. They are set only when the build can read the workflow.
     */
    workflow?: Record<string, any>
  }
  thirdPartySettings: Record<string, unknown>
}

/**
 * A Druxt schema: one entity display, as the generator writes it.
 *
 * @example @lang js
 * {
 *   config: {
 *     bundle: 'page',
 *     entityType: 'node',
 *     filter: [],
 *     mode: 'default',
 *     schemaType: 'view',
 *   },
 *   fields: [
 *     {
 *       description: '',
 *       id: 'body',
 *       label: {
 *         position: 'hidden',
 *         text: 'Body',
 *       },
 *       required: false,
 *       settings: {
 *         config: {
 *           display_summary: true,
 *         },
 *         display: [],
 *       },
 *       thirdPartySettings: [],
 *       type: 'text_default',
 *       weight: 100,
 *     },
 *     ...
 *   ],
 *   groups: [],
 *   id: 'node--page--default--view',
 *   resourceType: 'node--page',
 * }
 */
export interface Schema {
  id: string
  resourceType: string
  fields: SchemaField[]
  groups: unknown[]
  config: SchemaConfig
  /**
   * `true` for a default display that Druxt built because Drupal stores none for the bundle.
   *
   * A vocabulary made in the UI is such a bundle. A view schema has each of the bundle's fields with its type's
   * default formatter, as Drupal renders such an entity. A form schema has each with its type's default widget.
   */
  synthesized?: boolean
}

/** A schema field as DruxtEntity hands it to DruxtField. It also has the schema's config. */
export type DruxtFieldSchema = SchemaField & { config: SchemaConfig }

/** What `druxtSchema.get()` takes: a schema id, a resource type, or an entity type and bundle. */
export interface SchemaContext {
  /** A schema id, such as `node--page--default--view`, in place of the parts below. */
  id?: string | null
  /** The JSON:API resource type, such as `node--page`. */
  resourceType?: string | null
  /** The entity type, with `bundle`, in place of `resourceType`. Defaults to `node`. */
  entityType?: string
  /** The bundle, with `entityType`. */
  bundle?: string | null
  /** The display mode. Defaults to `default`. */
  mode?: string
  /** The schema type: `view` or `form`. Defaults to `view`. */
  schemaType?: string
  /**
   * The URL prefix of a language, such as `es`. The schema then has the language's own labels and settings.
   *
   * Leave it out for the default language.
   */
  prefix?: string | null
  /**
   * The langcode of a language, such as `es`, in place of `prefix`. It is turned into the prefix the site serves the
   * language under, which is not always the langcode.
   */
  langcode?: string | null
}

/** The `$druxtSchema` service the schema plugin provides. */
export interface DruxtSchemaService {
  /**
   * Gets a schema by id.
   *
   * With a prefix, the schema is in that prefix's language. The empty prefix is the language served with no prefix.
   * Without one, it is the default language's.
   *
   * @param id - The schema id.
   * @param prefix - The URL prefix of the language, or none for the default language.
   * @throws An error with `code: 'DRUXT_SCHEMA_MISSING'` and `absent` when neither Drupal nor the build has the
   *   display, one with `excluded` when `druxt.schema.filter` left it out, and the load's own error when it failed.
   */
  import(id: string, prefix?: string): Promise<Schema>
}

declare module 'h3' {
  interface H3EventContext {
    /** Reads the schema hold's clear count for this build. The schema plugin's server render calls it on demand. */
    druxtSchemaEpoch?: () => Promise<number>
  }
}
