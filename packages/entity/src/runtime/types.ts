import type { NuxtApp } from 'nuxt/app'
import type { JsonApiError, JsonApiRelationship, JsonApiResource } from '@druxt/client'
import type { DruxtFieldSchema } from '@druxt/schema/types'
import type { DruxtFieldDisplay } from './formatters'

/** The entity DruxtEntity renders: a JSON:API resource, with its included resources under `included`. */
export interface DruxtEntityModel extends Partial<Omit<JsonApiResource, 'attributes' | 'relationships'>> {
  attributes: Record<string, any>
  relationships: Record<string, JsonApiRelationship>
  included?: JsonApiResource[]
  type: string
}

/**
 * `query.fields`: the root resource's fields, or sets of them, with `[type, fields]` maps for included resources.
 */
export type DruxtEntityQueryFields = Array<string | undefined> | Array<string[] | [string, string[]]>

/** Entity query settings: what DruxtEntity requests from the JSON:API. */
export interface DruxtEntityQuerySettings {
  /** Whether to skip the store, or a function of the Nuxt app that decides. */
  bypassCache?: boolean | ((nuxtApp: NuxtApp) => boolean)
  /** An array or arrays of fields to filter from the JSON:API resources. */
  fields?: DruxtEntityQueryFields
  /** Relationships to include alongside the JSON:API resource. */
  include?: string[]
  /**
   * Which fields a view requests.
   *
   * - `auto`, the default, asks for the display's fields and every field the site's wrapper components read. The
   *   build finds those in the wrappers' source. When a wrapper reads fields its source does not name, `auto` asks
   *   for every field.
   * - `true` asks for the display's fields alone.
   * - `false` asks for every field.
   *
   * A form asks for every field unless this is `true`.
   */
  schema?: boolean | 'auto'
  /**
   * How many levels of the display's references the request includes.
   *
   * With them, the entity and what it renders arrive in one request.
   *
   * - `1` includes the display's own references.
   * - `2` also includes those of each entity it renders in a view mode, such as a media's file.
   * - `0` includes none.
   *
   * `2` when not set.
   */
  depth?: number
}

/**
 * DruxtEntity's settings: `druxt.entity`, a wrapper's, and the `settings` prop.
 *
 * @example <caption>nuxt.config.ts</caption> @lang ts
 * export default defineNuxtConfig({
 *   druxt: {
 *     entity: {
 *       query: {
 *         fields: [['title'], ['user--user', ['display_name']]],
 *         include: ['uid'],
 *         schema: true,
 *       },
 *     },
 *   },
 * })
 *
 * @example <caption>A wrapper component's settings</caption> @lang vue
 * <script setup lang="ts">
 * defineOptions({ druxt: { query: { fields: ['title', 'path'], include: ['uid'] } } })
 * defineProps(druxtEntityProps)
 * </script>
 */
export interface DruxtEntitySettings {
  /** Entity query settings. */
  query: DruxtEntityQuerySettings
  /**
   * Whether a `full` view renders the entity's label as an `<h1 class="druxt-entity__label">` above its fields.
   *
   * The label is not rendered when the display shows the label field, or when another component holds the page's
   * title through `useDruxtPageTitle()`.
   *
   * `true` when not set. Set `false` for a site whose layout renders the page title another way.
   */
  label?: boolean
  /**
   * Formatters that render the entity's label through another field. One is `title_value_field_formatter`, which a
   * display uses to show a title field in place of the label.
   *
   * A display that shows a field with one of them skips the label, as a display that shows the label field does.
   *
   * A site's list adds to the built-in one.
   *
   * @example @lang js
   * { labelFormatters: ['my_title_formatter'] }
   */
  labelFormatters?: string[]
  /**
   * The site's default formatter settings, by formatter id.
   *
   * A default fills only a setting that is missing or `null`. Drupal stores every setting of a configured display,
   * and its empty values are values, so its settings win. A field's `display` wins over both.
   *
   * Defaults are for what a display lacks: a contrib formatter's settings, and the settings a standalone field's
   * `display` leaves out.
   *
   * @example @lang js
   * { smart_trim: { trim_length: 300 }, link: { rel: 'nofollow', target: '_blank' } }
   */
  formatters?: DruxtFormatterDefaults
  /**
   * Whether headings get ids, for on-page navigation.
   *
   * With it, the route's entity, and every entity rendered inside it in a view mode, gives each `h2` to `h6` in its
   * text fields' rendered HTML an `id` made from its text. A heading that has an `id` keeps it.
   *
   * - `true` when not set. `false` turns ids off for every entity.
   * - The ids are deduplicated across the subtree with one numeric counter.
   * - `useDruxtEntity()` on the route's entity lists every heading.
   * - Another entity adds ids only with its `headingIds` prop.
   */
  headingIds?: boolean
}

/** Default formatter settings, by formatter id, such as `link` or `number_decimal`. */
export type DruxtFormatterDefaults = Record<string, Record<string, unknown>>

/** A field of the entity, as DruxtEntity hands it to DruxtField. */
export interface DruxtEntityField {
  id: string
  errors: JsonApiError[]
  langcode?: string
  relationship: boolean
  schema: DruxtFieldSchema
  value: unknown
}

declare module 'h3' {
  interface H3EventContext {
    /** Drupal's date formats for a language prefix, from the process's hold, for a server render. */
    druxtDateFormats?: (prefix?: string) => Promise<JsonApiResource[]>
  }
}

/** A heading in an entity's rendered text, for on-page navigation. */
export interface DruxtHeading {
  /** Its `id`, its own or one Druxt added. */
  id: string
  /** Its text. */
  text: string
  /** Its level, 2 to 6. */
  level: number
  /** The field it is in. */
  field: string
  /**
   * The entity it is in: the route's entity, or one rendered inside it. Set when the heading comes from a subtree
   * walk.
   */
  entity?: { type: string, id: string }
}

/** The entity and field a standalone DruxtField renders, and the display it renders it with. */
export interface DruxtStandaloneField {
  /** The entity's JSON:API resource type, such as `node--recipe`. */
  type?: string
  /** The entity's uuid. */
  uuid?: string
  /** The field's id, such as `field_media_image`. */
  field?: string
  /** The display mode the field's schema is read from. Defaults to `default`. */
  mode?: string
  /** The schema type. Only `view` renders standalone. Defaults to `view`. */
  schemaType?: string
  /** A formatter given in place of the display's, such as a view's fields row configures. */
  display?: DruxtFieldDisplay
}
