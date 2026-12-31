import { describe, expect, it } from 'vitest'
import { viewQuery } from '../../packages/views/src/runtime/query'

describe('viewQuery()', () => {
  it('sends nothing for a model that sets nothing, so the display keeps its defaults', () => {
    expect(viewQuery('frontpage', 'page_1')).toEqual({})
    expect(viewQuery('frontpage', 'page_1', {})).toEqual({})
  })

  it('sends contextual filters by their argument slot', () => {
    expect(viewQuery('frontpage', 'page_1', { arguments: ['42', 7] })).toEqual({
      'views-argument[0]': '42',
      'views-argument[1]': 7,
    })
  })

  // As 1.x did: `:arguments="[entity.attributes.drupal_internal__nid]"` sends nothing while the entity loads. Views
  // reads a missing argument as none, and an empty one as a value.
  it('leaves an argument that is undefined out, and keeps its place for the ones after it', () => {
    // Strictly: a key with no value is still a key, which the request writes as an empty argument.
    expect(viewQuery('frontpage', 'page_1', { arguments: [undefined as never] })).toStrictEqual({})
    expect(viewQuery('frontpage', 'page_1', { arguments: [undefined as never, 'pasta'] })).toStrictEqual({ 'views-argument[1]': 'pasta' })
    // A value is sent as it is, an empty one and 0 included.
    expect(viewQuery('frontpage', 'page_1', { arguments: ['', 0] })).toEqual({ 'views-argument[0]': '', 'views-argument[1]': 0 })
  })

  it('sends exposed filters as one object, keyed by identifier', () => {
    expect(viewQuery('frontpage', 'page_1', { filters: { title: 'druxt', promote: true } })).toEqual({
      'views-filter': { title: 'druxt', promote: true },
    })
  })

  it('leaves out a filter with no value, and the whole set when none has one', () => {
    expect(viewQuery('frontpage', 'page_1', { filters: { title: 'druxt', type: undefined } })).toEqual({
      'views-filter': { title: 'druxt' },
    })
    expect(viewQuery('frontpage', 'page_1', { filters: { title: undefined } })).toEqual({})
  })

  // An empty value is no filter, as "- Any -" is on a view Drupal renders. Sent as `views-filter[difficulty]=`, Drupal
  // would filter by the empty string and find nothing.
  it('leaves an empty exposed filter value out', () => {
    expect(viewQuery('recipes', 'page_1', { filters: { difficulty: '' } })).toEqual({})
    expect(viewQuery('recipes', 'page_1', { filters: { difficulty: '', title: 'soup' } })).toEqual({ 'views-filter': { title: 'soup' } })
    expect(viewQuery('recipes', 'page_1', { filters: { difficulty: null as unknown as undefined } })).toEqual({})
    // 0 and false are values.
    expect(viewQuery('recipes', 'page_1', { filters: { rating: 0, promote: false } })).toEqual({ 'views-filter': { rating: 0, promote: false } })
  })

  it('sends the exposed sort as views-sort[sort_by]', () => {
    expect(viewQuery('frontpage', 'page_1', { sort: 'created' })).toEqual({ 'views-sort[sort_by]': 'created' })
  })

  it('sends the page and the page size, and leaves the first page out', () => {
    expect(viewQuery('frontpage', 'page_1', { page: 2, itemsPerPage: 25 })).toEqual({ page: 2, items_per_page: 25 })
    // Page 0 is the first page, which Drupal serves with no page named. Asked for both ways, it would be read and
    // stored twice.
    expect(viewQuery('frontpage', 'page_1', { page: 0 })).toEqual({})
    expect(viewQuery('frontpage', 'page_1', { page: 0, filters: { title: 'soup' } })).toEqual({ 'views-filter': { title: 'soup' } })
  })

  // Drupal reads each pager's page from its place in `page`: `page=0,2` is page 2 of pager 1. A bare `page=2` is
  // pager 0's, so a view whose pager has another ID would never leave its first page.
  it('sends the page in its pager\'s place when the pager\'s ID is not 0', () => {
    expect(viewQuery('recipes', 'block_1', { page: 2, pagerId: 1 })).toEqual({ page: '0,2' })
    expect(viewQuery('recipes', 'block_1', { page: 3, pagerId: 2 })).toEqual({ page: '0,0,3' })
    // Pager 0 keeps the number it always sent, so its requests and their stored results are unchanged.
    expect(viewQuery('recipes', 'block_1', { page: 2, pagerId: 0 })).toEqual({ page: 2 })
    expect(viewQuery('recipes', 'block_1', { page: 0, pagerId: 1 })).toEqual({})
  })

  it('builds a full query with every part at once', () => {
    expect(viewQuery('frontpage', 'page_1', {
      arguments: ['1'],
      filters: { title: 'druxt' },
      sort: 'created',
      page: 1,
      itemsPerPage: 10,
    })).toEqual({
      'views-argument[0]': '1',
      'views-filter': { title: 'druxt' },
      'views-sort[sort_by]': 'created',
      page: 1,
      items_per_page: 10,
    })
  })

  it('throws a TypeError naming the argument for an empty id', () => {
    expect(() => viewQuery('', 'page_1')).toThrow(TypeError)
    expect(() => viewQuery('', 'page_1')).toThrow(/view id/)
    expect(() => viewQuery('frontpage', '')).toThrow(TypeError)
    expect(() => viewQuery('frontpage', '')).toThrow(/display id/)
  })
})
