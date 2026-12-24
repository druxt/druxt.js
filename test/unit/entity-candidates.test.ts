import { describe, expect, it } from 'vitest'
import type { DruxtClient } from '@druxt/client'
import type { SchemaField } from '@druxt/schema/types'
import { loadCandidates } from '../../packages/entity/src/runtime/utils/candidates'

/** A reference field over taxonomy terms of these bundles, sorted by the handler's `sort` field when given. */
const reference = (bundles: string[], sort?: string): Pick<SchemaField, 'settings'> => ({
  settings: {
    storage: { target_type: 'taxonomy_term' },
    config: { handler_settings: { target_bundles: Object.fromEntries(bundles.map((bundle) => [bundle, bundle])), ...(sort ? { sort: { field: sort } } : {}) } },
    display: {},
  },
} as unknown as Pick<SchemaField, 'settings'>)

/** A client over these terms' names by resource type, paged as JSON:API pages a collection, and the pages it was asked. */
const drupal = (names: Record<string, string[]>) => {
  const asked: Array<{ type: string, offset: number, limit: number }> = []
  const client = {
    getCollection: async (type: string, params: Record<string, string>) => {
      const offset = Number(params['page[offset]'])
      const limit = Number(params['page[limit]'])
      asked.push({ type, offset, limit })
      const all = names[type] || []
      const data = all.slice(offset, offset + limit).map((name) => ({ type, id: `${type}:${name}`, attributes: { name } }))
      return { data, links: offset + limit < all.length ? { next: { href: 'next' } } : {} }
    },
  } as unknown as DruxtClient
  return { client, asked }
}

const TAGS = 'taxonomy_term--tags'
const CATEGORIES = 'taxonomy_term--categories'
const named = (prefix: string, count: number) => Array.from({ length: count }, (_, i) => `${prefix} ${String(i + 1).padStart(2, '0')}`)

describe('loadCandidates()', () => {
  it('reads one target type up to the limit, and says when Drupal holds more', async () => {
    const few = drupal({ [TAGS]: named('Tag', 3) })
    expect(await loadCandidates(few.client, reference(['tags']), { limit: 5 })).toEqual({ items: named('Tag', 3).map((label) => ({ type: TAGS, id: `${TAGS}:${label}`, label })), more: false })
    const many = drupal({ [TAGS]: named('Tag', 9) })
    const found = await loadCandidates(many.client, reference(['tags']), { limit: 5 })
    expect(found.items.map((item) => item.label)).toEqual(named('Tag', 5))
    expect(found.more).toBe(true)
    expect(many.asked).toEqual([{ type: TAGS, offset: 0, limit: 6 }])
  })

  it('offers every target type its share when the first alone holds more than the limit', async () => {
    const { client, asked } = drupal({ [TAGS]: named('Tag', 9), [CATEGORIES]: named('Category', 2) })
    const found = await loadCandidates(client, reference(['tags', 'categories'], 'name'), { limit: 5 })
    // Sorted by name across the types, so the categories come first.
    expect(found.items.map((item) => item.label)).toEqual(['Category 01', 'Category 02', 'Tag 01', 'Tag 02', 'Tag 03'])
    expect(found.more).toBe(true)
    // Each type is read on a budget of its own, one more than the limit.
    expect(asked).toEqual([{ type: TAGS, offset: 0, limit: 6 }, { type: CATEGORIES, offset: 0, limit: 6 }])
  })

  it('takes from each target type in turn when the handler sorts by no label', async () => {
    const { client } = drupal({ [TAGS]: named('Tag', 9), [CATEGORIES]: named('Category', 2) })
    const found = await loadCandidates(client, reference(['tags', 'categories']), { limit: 5 })
    expect(found.items.map((item) => item.label)).toEqual(['Tag 01', 'Category 01', 'Tag 02', 'Category 02', 'Tag 03'])
    expect(found.more).toBe(true)
  })

  it('says there are more when the types together hold more than the limit, though none does alone', async () => {
    const { client } = drupal({ [TAGS]: named('Tag', 3), [CATEGORIES]: named('Category', 3) })
    const found = await loadCandidates(client, reference(['tags', 'categories'], 'name'), { limit: 5 })
    expect(found.items).toHaveLength(5)
    expect(found.more).toBe(true)
    const all = await loadCandidates(client, reference(['tags', 'categories'], 'name'), { limit: 6 })
    expect(all.items).toHaveLength(6)
    expect(all.more).toBe(false)
  })

  it('reads every page of every type for a limit of Infinity', async () => {
    const { client, asked } = drupal({ [TAGS]: named('Tag', 120), [CATEGORIES]: named('Category', 2) })
    const found = await loadCandidates(client, reference(['tags', 'categories']), { limit: Infinity })
    expect(found.items).toHaveLength(122)
    expect(found.more).toBe(false)
    expect(asked.map(({ type, offset }) => `${type}@${offset}`)).toEqual([`${TAGS}@0`, `${TAGS}@50`, `${TAGS}@100`, `${CATEGORIES}@0`])
  })
})
