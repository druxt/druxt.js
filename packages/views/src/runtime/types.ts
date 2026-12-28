import type { JsonApiLinks, JsonApiResource } from '@druxt/client'

export type { DruxtViewModel, DruxtViewQuery } from './query'

/**
 * A view's configuration entity, as Drupal's JSON:API sends it.
 *
 * The display tree is Drupal's own shape. A display's options are whatever its plugins put there, so this is the one
 * place the package allows `Record<string, any>`.
 */
export interface DruxtViewConfig {
  id: string
  label?: string
  base_table?: string
  display: Record<string, {
    id: string
    display_plugin?: string
    /** The display's options. `defaults` names the ones it overrides, each as `false`. */
    display_options?: Record<string, any> & { defaults?: Record<string, boolean> }
  }>
}

/** A display's row plugin, as the default row output reads it. */
export interface DruxtViewRow {
  /** Views' row plugin id: `entity:<entity type>`, or `fields`. */
  type?: string
  /** The entity row's view mode. It is `default` when the plugin names none. */
  viewMode?: string
  /** Whether the plugin renders the display's fields, and not whole entities. */
  fields: boolean
}

/** One field of a fields row, as the display lists it. */
export interface DruxtViewFieldRow {
  /** The handler's key in the display. It may have a suffix: `title`, `title_1`. */
  id: string
  /** The field the handler renders. Two handlers may name one field, to render it through two formatters. */
  field: string
  /** What replaces the field's schema entry, so that the view's own formatter renders the field. */
  display: {
    /** The view's formatter plugin id. */
    type?: string
    /** The formatter's settings, as the view stores them. */
    settings?: Record<string, unknown>
    /** The label to show, or `false` for none. Views stores it as a string, and an empty string means hidden. */
    label: string | false
  }
}

/** A display's pager. A wrapper needs it to read `count`. */
export interface DruxtViewPager {
  /** Views' pager plugin id, such as `full`, `mini`, `some` or `none`. */
  type?: string
  /** The display's configured page size. */
  itemsPerPage?: number
  /** Whether the display exposes the page size, so a request may set it. */
  exposed?: boolean
  /** The pager's ID, 0 unless the display's pager settings give another. Its page is sent in that place of `page`. */
  id?: number
}

/** A view's results, as the store holds them. */
export interface DruxtViewResults {
  /** The rows, as JSON:API resources. */
  resources: JsonApiResource[]
  /** Everything the rows reference, when the request included any. */
  included?: JsonApiResource[]
  /**
   * What `jsonapi_views` reported as `meta.count`. It is **not always a total**.
   *
   * - For a `full` pager, it is the total.
   * - For a `mini` pager, it is the offset plus the rows, plus one when a next page exists. So it grows with the
   *   page: nine articles at six per page report 7, then 9, then 12.
   *
   * Read it with the display's pager type. DruxtView passes that to a wrapper as `pager`.
   */
  count?: number
  /** The document's links. The pager reads its pages from them. */
  links?: JsonApiLinks
}

/**
 * A route that renders a view: one entry of `druxt.views.pages`, keyed by its route pattern.
 *
 * @example @lang js
 * // `nuxt.config.ts`
 * druxt: {
 *   views: {
 *     pages: {
 *       '/recipes/:tag?': { viewId: 'recipes', displayId: 'page_1', arguments: ['tag'] },
 *     },
 *   },
 * }
 */
export interface DruxtViewPage {
  /** The view's machine name. */
  viewId: string
  /** The display's machine name. `default` when not set. */
  displayId?: string
  /** The pattern's path parameters that feed the view's contextual filters, in the order the display declares them. */
  arguments?: string[]
  /**
   * Whether the exposed filters, the sort and the page are kept in the URL's query. It is on unless set to `false`.
   *
   * The names are Drupal's own: each filter under its identifier, the sort under `sort_by` and the page under `page`.
   */
  query?: boolean
}

/**
 * An exposed filter's value.
 *
 * Most filters take text. A filter with named parts, such as a range's `min` and `max`, takes an object of them, and
 * a filter with several values takes a list.
 */
export type DruxtViewFilterValue = string | number | boolean | null | undefined | DruxtViewFilterValue[] | { [part: string]: DruxtViewFilterValue }

/** The state a view page reads from its route. */
export interface DruxtViewPageState {
  /** The contextual filter values, from the path. Trailing parameters the path left out are dropped. */
  arguments: string[]
  /** The exposed filter values, from the query. */
  filters: Record<string, DruxtViewFilterValue>
  /** The exposed sort, from `sort_by`. */
  sort: string | undefined
  /** The zero-based page, from `page`. */
  page: number
}

/** A filter a display exposes. */
export interface DruxtViewExposedFilter {
  /** The filter's id in the display. */
  id: string
  /** The name its value is sent under, and the key of `v-model:filters`. A grouped filter has its group's. */
  identifier: string
  /** The label the view gives it. It is empty when the view gives none. */
  label: string
}

/** A sort a display exposes. */
export interface DruxtViewExposedSort {
  /** The sort's id in the display. */
  id: string
  /** The value `sort_by` takes for it, and the value of `v-model:sort`. */
  value: string
  /** The label the view gives it. */
  label: string
}

/** The labels of a pager's two links. */
export interface DruxtViewPagerLabels {
  previous: string
  next: string
}
