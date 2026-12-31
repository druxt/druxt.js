import { describe, expect, it } from 'vitest'
import { exposedFilterKeys, exposedFilters, exposedSorts, pagerLabels } from '../../packages/views/src/runtime/exposed'
import type { DruxtViewConfig } from '../../packages/views/src/runtime/types'

/** A view whose default display has the given options, and a page display that sets `overrides`. */
const view = (options: Record<string, unknown>, overrides: Record<string, unknown> = {}): DruxtViewConfig => ({
  display: {
    default: { id: 'default', display_plugin: 'default', display_options: options },
    page_1: { id: 'page_1', display_plugin: 'page', display_options: overrides },
  },
} as never)

describe('exposedFilters()', () => {
  it('lists the exposed filters in the display\'s order, by identifier, and leaves the others out', () => {
    const config = view({
      filters: {
        status: { id: 'status' },
        title: { id: 'title', exposed: true, expose: { identifier: 'keys', label: 'Search' } },
        type: { id: 'type', exposed: true, expose: {} },
      },
    })
    expect(exposedFilters(config, 'page_1')).toEqual([
      { id: 'title', identifier: 'keys', label: 'Search' },
      { id: 'type', identifier: 'type', label: '' },
    ])
  })

  // Drupal reads a grouped filter's choice under the group's identifier, and labels its control with the group's label.
  it('gives a grouped filter its group\'s identifier and label', () => {
    const grouped = (group_info: Record<string, string>) => view({
      filters: { status: { id: 'status', exposed: true, is_grouped: true, expose: { identifier: 'status', label: 'Status' }, group_info } },
    })
    expect(exposedFilters(grouped({ identifier: 'published', label: 'Published' }), 'page_1')).toEqual([{ id: 'status', identifier: 'published', label: 'Published' }])
    expect(exposedFilters(grouped({}), 'page_1')).toEqual([{ id: 'status', identifier: 'status', label: 'Status' }])
  })

  it('reads the display\'s own filters where it overrides the default', () => {
    const config = view(
      { filters: { title: { id: 'title', exposed: true, expose: { identifier: 'title' } } } },
      { filters: { body: { id: 'body', exposed: true, expose: { identifier: 'body', label: 'Body' } } } },
    )
    expect(exposedFilters(config, 'page_1').map((filter) => filter.id)).toEqual(['body'])
    expect(exposedFilters(undefined, 'page_1')).toEqual([])
  })
})

// 0.26.0: an exposed operator and a grouped filter each take a value of their own, as Drupal's exposed form sends them.
describe('exposedFilterKeys()', () => {
  it('lists each exposed filter\'s identifier, with its exposed operator\'s and its group\'s', () => {
    const config = view({
      filters: {
        title: { id: 'title', exposed: true, expose: { identifier: 'title', operator_id: 'title_op', use_operator: true } },
        type: { id: 'type', exposed: true, expose: { identifier: 'type', operator_id: 'type_op', use_operator: false } },
        status: { id: 'status', exposed: true, expose: { identifier: 'status' }, is_grouped: true, group_info: { identifier: 'published' } },
        sticky: { id: 'sticky', expose: { identifier: 'sticky', operator_id: 'sticky_op', use_operator: true } },
      },
    })
    expect(exposedFilterKeys(config, 'page_1')).toEqual(['title', 'title_op', 'type', 'status', 'published'])
    expect(exposedFilterKeys(undefined, 'page_1')).toEqual([])
  })
})

describe('exposedSorts()', () => {
  it('lists the exposed sorts, with the value sort_by takes', () => {
    const config = view({
      sorts: {
        sticky: { id: 'sticky' },
        created: { id: 'created', exposed: true, expose: { label: 'Newest', field_identifier: 'date' } },
        title: { id: 'title', exposed: true, expose: { label: 'Title' } },
      },
    })
    expect(exposedSorts(config, 'page_1')).toEqual([
      { id: 'created', value: 'date', label: 'Newest' },
      { id: 'title', value: 'title', label: 'Title' },
    ])
  })
})

describe('pagerLabels()', () => {
  it('takes the labels the view sets, and Views\' defaults for the rest', () => {
    expect(pagerLabels(view({ pager: { type: 'mini', options: { tags: { previous: 'Back' } } } }), 'page_1')).toEqual({ previous: 'Back', next: 'Next ›' })
    expect(pagerLabels(undefined, 'page_1')).toEqual({ previous: '‹ Previous', next: 'Next ›' })
  })
})
