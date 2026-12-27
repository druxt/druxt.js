import { describe, expect, it } from 'vitest'
import { resultsKey } from '../../packages/views/src/runtime/resultsKey'
import { viewQuery } from '../../packages/views/src/runtime/query'

describe('resultsKey()', () => {
  it('gives one key for the same inputs', () => {
    const query = viewQuery('frontpage', 'page_1', { page: 1 })
    expect(resultsKey('frontpage', 'page_1', '', query)).toBe(resultsKey('frontpage', 'page_1', '', query))
  })

  it('keeps 1.x\'s _default sentinel for a request with no query', () => {
    expect(resultsKey('frontpage', 'page_1')).toContain('_default')
    expect(resultsKey('frontpage', 'page_1', '', {})).toBe(resultsKey('frontpage', 'page_1'))
  })

  it('changes with the view, the display and the language prefix', () => {
    const q = viewQuery('frontpage', 'page_1', { page: 1 })
    const base = resultsKey('frontpage', 'page_1', '', q)
    expect(resultsKey('other', 'page_1', '', q)).not.toBe(base)
    expect(resultsKey('frontpage', 'page_2', '', q)).not.toBe(base)
    expect(resultsKey('frontpage', 'page_1', '/es', q)).not.toBe(base)
  })

  it('changes with any query value', () => {
    const base = resultsKey('frontpage', 'page_1', '', viewQuery('frontpage', 'page_1', { page: 1 }))
    for (const model of [{ page: 2 }, { page: 1, sort: 'created' }, { page: 1, itemsPerPage: 5 }, { page: 1, filters: { title: 'x' } }]) {
      expect(resultsKey('frontpage', 'page_1', '', viewQuery('frontpage', 'page_1', model))).not.toBe(base)
    }
  })

  it('does not depend on the order the query was built in', () => {
    // Two models asking Drupal the same thing share one entry, which is what
    // keying by the query rather than the model is for.
    const a = resultsKey('frontpage', 'page_1', '', { page: 1, 'views-sort[sort_by]': 'created' })
    const b = resultsKey('frontpage', 'page_1', '', { 'views-sort[sort_by]': 'created', page: 1 })
    expect(a).toBe(b)
  })

  it('throws a TypeError naming the argument for an empty id', () => {
    expect(() => resultsKey('', 'page_1')).toThrow(/view id/)
    expect(() => resultsKey('frontpage', '')).toThrow(/display id/)
  })
})
