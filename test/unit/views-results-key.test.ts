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

  // 1.x kept each language's results apart. A language can be served at any prefix.
  it('gives no prefix a key of its own, whatever a prefix is', () => {
    const prefixes = ['', '_none', '/es', '%2Fes', 'es:419', 'es', 'undefined']
    expect(new Set(prefixes.map((prefix) => resultsKey('frontpage', 'page_1', prefix))).size).toBe(prefixes.length)
    // The key keeps its four parts, which a flush compares one by one.
    for (const prefix of prefixes) expect(resultsKey('frontpage', 'page_1', prefix).split(':')).toHaveLength(4)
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

  it('does not depend on the order the filters or a filter\'s parts were set in, and keeps the order of a list', () => {
    const key = (filters: Record<string, string | string[] | Record<string, string>>) => resultsKey('v', 'd', '', viewQuery('v', 'd', { filters }))
    expect(key({ b: '2', a: '1' })).toBe(key({ a: '1', b: '2' }))
    expect(key({ price: { max: '20', min: '5' } })).toBe(key({ price: { min: '5', max: '20' } }))
    // The places in a list are what is asked for.
    expect(key({ tags: ['7', '8'] })).not.toBe(key({ tags: ['8', '7'] }))
  })

  it('throws a TypeError naming the argument for an empty id', () => {
    expect(() => resultsKey('', 'page_1')).toThrow(/view id/)
    expect(() => resultsKey('frontpage', '')).toThrow(/display id/)
  })
})
