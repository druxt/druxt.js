import { describe, expect, it } from 'vitest'
import type { DruxtClient } from '../../packages/client/src'
import { loadTransitions } from '../../packages/entity/src/runtime/utils/choices'

const workflow = (more: Record<string, unknown> = {}) => ({
  states: { draft: { label: 'Draft' }, review: { label: 'In review' }, published: { label: 'Published' } },
  transitions: {
    create_new_draft: { from: ['draft'], to: 'draft', weight: 0 },
    review: { from: ['draft'], to: 'review', weight: 1 },
    publish: { from: ['draft', 'review'], to: 'published', weight: 2 },
  },
  entity_types: { node: ['article'] },
  default_moderation_state: 'draft',
  ...more,
})
const field = (settings: Record<string, unknown>) => ({ config: { entityType: 'node', bundle: 'article', mode: 'default', schemaType: 'form', filter: [] }, settings: { config: {}, display: {}, workflow: settings } })
// A reader who may not read the workflow: the schema's copy answers.
const client = { getCollection: async () => ({ data: [] }) } as unknown as DruxtClient

describe('loadTransitions()', () => {
  it('lists the current state, then each transition target from it', async () => {
    const { choices, filtered } = await loadTransitions(client, field(workflow()), 'draft')
    expect(choices!.map((choice) => choice.label)).toEqual(['Draft', 'In review', 'Published'])
    expect(filtered).toBe(false)
  })

  it('keeps only the transitions the user may use, when the workflow names them', async () => {
    const { choices, filtered } = await loadTransitions(client, field(workflow({ permitted_transitions: ['create_new_draft', 'review'] })), 'draft')
    expect(choices!.map((choice) => choice.value)).toEqual(['draft', 'review'])
    expect(filtered).toBe(true)
  })

  it('prefers the workflow the reader may read, with its own permitted transitions, over the build\'s copy', async () => {
    const readable = { data: [{ type: 'workflow--workflow', id: 'w1', attributes: { type_settings: workflow({ permitted_transitions: ['review'] }) } }] }
    const reader = { getCollection: async () => readable } as unknown as DruxtClient
    const { choices, filtered } = await loadTransitions(reader, field({ ...workflow(), states: { draft: { label: 'Old draft' } } }), 'draft')
    expect(choices!.map((choice) => choice.label)).toEqual(['Draft', 'In review'])
    expect(filtered).toBe(true)
  })

  it('falls back to the build\'s copy when the reader may not read the workflow', async () => {
    const refused = { getCollection: async () => ({ data: [] }) } as unknown as DruxtClient
    const { choices } = await loadTransitions(refused, field(workflow()), 'draft')
    expect(choices!.map((choice) => choice.label)).toEqual(['Draft', 'In review', 'Published'])
  })
})
