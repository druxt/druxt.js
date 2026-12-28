import { displayOption } from './display'
import type { DruxtViewConfig, DruxtViewExposedFilter, DruxtViewExposedSort, DruxtViewPagerLabels } from './types'

type Handler = {
  id?: string
  exposed?: boolean
  expose?: { identifier?: string, label?: string, field_identifier?: string, use_operator?: boolean, operator_id?: string }
  is_grouped?: boolean
  group_info?: { identifier?: string, label?: string }
}

/**
 * Gets the filters a display exposes, in the display's order.
 *
 * A grouped filter takes the number of one of its groups, under the group's identifier. It has that identifier here,
 * and the group's label.
 *
 * @param view - The view's configuration.
 * @param displayId - The display's machine name.
 * @returns Each exposed filter, with the identifier its value is sent under and its label.
 */
export const exposedFilters = (view: DruxtViewConfig | undefined, displayId: string): DruxtViewExposedFilter[] =>
  Object.entries(displayOption<Record<string, Handler>>(view, displayId, 'filters') || {})
    .filter(([, filter]) => filter?.exposed)
    .map(([id, filter]) => {
      const group = filter.is_grouped ? filter.group_info : undefined
      return { id, identifier: group?.identifier || filter.expose?.identifier || id, label: group?.label || filter.expose?.label || '' }
    })

/**
 * Gets every name a display's exposed filters take a value under, in the display's order.
 *
 * Each exposed filter takes its value under its identifier. A filter with an exposed operator takes the operator
 * under the operator's own identifier, and a grouped filter takes its group under the group's. A view sends Drupal
 * these names and no others, and keeps them in the URL.
 *
 * @param view - The view's configuration.
 * @param displayId - The display's machine name.
 * @returns The names, each filter's identifier first.
 */
export const exposedFilterKeys = (view: DruxtViewConfig | undefined, displayId: string): string[] =>
  Object.entries(displayOption<Record<string, Handler>>(view, displayId, 'filters') || {})
    .filter(([, filter]) => filter?.exposed)
    .flatMap(([id, filter]) => [
      filter.expose?.identifier || id,
      filter.expose?.use_operator && filter.expose.operator_id,
      filter.is_grouped && filter.group_info?.identifier,
    ].filter((key): key is string => !!key))

/**
 * Gets the sorts a display exposes, in the display's order.
 *
 * @param view - The view's configuration.
 * @param displayId - The display's machine name.
 * @returns Each exposed sort, with the value `sort_by` takes for it and its label.
 */
export const exposedSorts = (view: DruxtViewConfig | undefined, displayId: string): DruxtViewExposedSort[] =>
  Object.entries(displayOption<Record<string, Handler>>(view, displayId, 'sorts') || {})
    .filter(([, sort]) => sort?.exposed)
    .map(([id, sort]) => ({ id, value: sort.expose?.field_identifier || id, label: sort.expose?.label || id }))

/**
 * Gets the labels of a display's pager links, as the view configures them.
 *
 * @param view - The view's configuration.
 * @param displayId - The display's machine name.
 * @returns The previous and next labels. Views' own defaults stand in for a label the display does not set.
 */
export const pagerLabels = (view: DruxtViewConfig | undefined, displayId: string): DruxtViewPagerLabels => {
  const tags = displayOption<{ options?: { tags?: { previous?: string, next?: string } } }>(view, displayId, 'pager')?.options?.tags
  return { previous: tags?.previous || '‹ Previous', next: tags?.next || 'Next ›' }
}
