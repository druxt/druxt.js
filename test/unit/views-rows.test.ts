import { describe, expect, it } from 'vitest'
import { displayOption } from '../../packages/views/src/runtime/display'
import { viewFieldRows, viewRow } from '../../packages/views/src/runtime/rows'
import type { DruxtViewConfig } from '../../packages/views/src/runtime/types'
import { viewConfig, viewConfigFields } from './fake-drupal'

/** The view configuration as the module holds it: the resource's attributes. */
const entityRowView = viewConfig().data.attributes as unknown as DruxtViewConfig
const fieldsRowView = viewConfigFields().data.attributes as unknown as DruxtViewConfig

describe('displayOption()', () => {
  it('reads the default display\'s option for a display that overrides nothing', () => {
    // `page_1` sets only a path, so the pager in force is the default display's.
    expect(displayOption(entityRowView, 'page_1', 'pager')).toMatchObject({ type: 'full' })
  })

  it('reads the display\'s own option when it has one', () => {
    const view = {
      display: {
        default: { id: 'default', display_options: { pager: { type: 'full' } } },
        page_1: { id: 'page_1', display_options: { pager: { type: 'mini' } } },
      },
    } as unknown as DruxtViewConfig

    expect(displayOption(view, 'page_1', 'pager')).toMatchObject({ type: 'mini' })
  })

  it('treats defaults[key] === false as an override, even with nothing in its place', () => {
    // A display that overrode the pager and then set it to none records the
    // override in `defaults`. Falling back to the default display here would
    // give it a pager it has switched off.
    const view = {
      display: {
        default: { id: 'default', display_options: { pager: { type: 'full' } } },
        page_1: { id: 'page_1', defaults: { pager: false }, display_options: {} },
      },
    } as unknown as DruxtViewConfig

    expect(displayOption(view, 'page_1', 'pager')).toBeUndefined()
  })

  it('returns undefined when neither display sets the option, and when there is no view', () => {
    expect(displayOption(entityRowView, 'page_1', 'style')).toBeUndefined()
    expect(displayOption(undefined, 'page_1', 'pager')).toBeUndefined()
  })
})

describe('viewRow()', () => {
  it('reads an entity row and its view mode through inheritance', () => {
    expect(viewRow(entityRowView, 'page_1')).toEqual({ type: 'entity:node', viewMode: 'teaser', fields: false })
  })

  it('falls back to the default view mode when the plugin names none', () => {
    const view = {
      display: { default: { id: 'default', display_options: { row: { type: 'entity:node' } } } },
    } as unknown as DruxtViewConfig

    expect(viewRow(view, 'default').viewMode).toBe('default')
  })

  it('reads a fields row', () => {
    expect(viewRow(fieldsRowView, 'default')).toMatchObject({ type: 'fields', fields: true })
  })

  it('reports no row plugin when the view has none', () => {
    expect(viewRow(undefined, 'default')).toEqual({ type: undefined, viewMode: 'default', fields: false })
  })
})

describe('viewFieldRows()', () => {
  it('keeps the display\'s object order and skips an excluded field', () => {
    // `nid` sits between the two rendered fields and is `exclude: true`, so it
    // exists only to be referenced by another field's rewrite.
    expect(viewFieldRows(fieldsRowView, 'default').map((one) => one.id)).toEqual(['title', 'created'])
  })

  it('inherits the field list from the default display', () => {
    // `page_1` has no `fields` key at all, which is the common case.
    expect(viewFieldRows(fieldsRowView, 'page_1').map((one) => one.id)).toEqual(['title', 'created'])
  })

  it('maps a label string through and an empty label to false', () => {
    const [title, created] = viewFieldRows(fieldsRowView, 'default')

    expect(title?.display.label).toBe('Title')
    expect(created?.display.label).toBe(false)
  })

  it('carries the view\'s own formatter and settings as the display', () => {
    const [title] = viewFieldRows(fieldsRowView, 'default')

    expect(title?.display).toEqual({ type: 'string', settings: { link_to_entity: true }, label: 'Title' })
  })

  it('names the handler\'s field, not its key, so one field listed twice renders twice', () => {
    const view = {
      display: {
        default: {
          id: 'default',
          display_options: {
            row: { type: 'fields' },
            fields: {
              title: { id: 'title', field: 'title', type: 'string', label: 'Linked' },
              title_1: { id: 'title_1', field: 'title', type: 'string', label: '' },
            },
          },
        },
      },
    } as unknown as DruxtViewConfig

    expect(viewFieldRows(view, 'default')).toEqual([
      { id: 'title', field: 'title', display: { type: 'string', settings: undefined, label: 'Linked' } },
      { id: 'title_1', field: 'title', display: { type: 'string', settings: undefined, label: false } },
    ])
  })

  it('falls back to the handler key when it names no field', () => {
    const view = {
      display: { default: { id: 'default', display_options: { fields: { title: { id: 'title', label: '' } } } } },
    } as unknown as DruxtViewConfig

    expect(viewFieldRows(view, 'default')[0]?.field).toBe('title')
  })

  it('returns nothing for a display with no fields, and for no view', () => {
    expect(viewFieldRows(entityRowView, 'page_1')).toEqual([])
    expect(viewFieldRows(undefined, 'default')).toEqual([])
  })
})
