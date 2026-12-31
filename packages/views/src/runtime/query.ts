import type { DruxtViewFilterValue } from './types'

/** The exposed state that a view request carries. A wrapper and the URL hold it in this shape. */
export interface DruxtViewModel {
  /** Contextual filter values, in the order the display declares them. */
  arguments?: Array<string | number>
  /** Exposed filter values, keyed by the filter's identifier. */
  filters?: Record<string, DruxtViewFilterValue>
  /** The pager's zero-based page. */
  page?: number
  /**
   * The pager's ID, from the display's pager settings. 0 when not set.
   *
   * Drupal reads each pager's page from its place in `page`, so the page of a pager with another ID is sent there.
   */
  pagerId?: number
  /** The pager's page size, when the display lets a request set it. */
  itemsPerPage?: number
  /** The exposed sort's `sort_by` value. */
  sort?: string
}

/** A query as the client's `buildQueryUrl()` reads it. */
export type DruxtViewQuery = Record<string, unknown>

/**
 * Builds the `jsonapi_views` query for a view request.
 *
 * `jsonapi_views` serves a view at `/jsonapi/views/<view>/<display>`. Its parameters are `views-argument[<index>]`,
 * `views-filter[<id>]`, `views-sort[sort_by]`, `page` and `items_per_page`.
 *
 * Only what the model sets is sent, so an untouched view asks for its own defaults.
 *
 * @param viewId - The view's machine name.
 * @param displayId - The display's machine name.
 * @param model - The exposed state.
 * @returns The query. It is empty when the model sets nothing.
 * @throws When `viewId` or `displayId` is empty.
 *
 * @example @lang ts
 * viewQuery('frontpage', 'page_1', { page: 2, filters: { title: 'druxt' } })
 */
export const viewQuery = (viewId: string, displayId: string, model: DruxtViewModel = {}): DruxtViewQuery => {
  if (!viewId) throw new TypeError('viewQuery() needs a view id')
  if (!displayId) throw new TypeError('viewQuery() needs a display id')

  const query: DruxtViewQuery = {}

  // Contextual filters are positional. The index is the display's argument slot. An argument that is not set yet,
  // as while the entity it comes from loads, is left out: Views reads a missing argument as none, and an empty one as
  // a value.
  for (const [index, value] of (model.arguments || []).entries()) {
    if (value !== undefined) query[`views-argument[${index}]`] = value
  }

  // Exposed filters go as one object. The query builder serializes it to `views-filter[<id>]`. An empty set is left
  // out, not sent empty.
  //
  // An empty value is no filter, as "- Any -" is on a view Drupal renders. So a filter control can hand back `''`.
  const filters = Object.fromEntries(Object.entries(model.filters || {}).filter(([, value]) => value !== undefined && value !== null && value !== ''))
  if (Object.keys(filters).length) query['views-filter'] = filters

  if (model.sort) query['views-sort[sort_by]'] = model.sort
  // The first page is asked for with no page, as Drupal's own links do. So it is read and stored once, whether a
  // caller names page 0 or none.
  //
  // Drupal reads each pager's page from its place in `page`: `page=0,2` is page 2 of pager 1. Pager 0's page is the
  // number alone, as it always was.
  if (model.page) query.page = model.pagerId ? `${'0,'.repeat(model.pagerId)}${model.page}` : model.page
  if (model.itemsPerPage !== undefined) query.items_per_page = model.itemsPerPage

  return query
}
