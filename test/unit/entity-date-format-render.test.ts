import { afterEach, expect, it, vi } from 'vitest'
import { createStorage } from 'unstorage'
import { BASE_URL } from './fake-drupal'

const runtime = vi.hoisted(() => ({ storage: undefined as unknown, read: [] as unknown[] }))
vi.mock('nitropack/runtime', () => ({ useStorage: () => runtime.storage, defineNitroPlugin: (plugin: unknown) => plugin }))
vi.mock('#imports', () => ({ useRuntimeConfig: () => ({ app: { buildId: 'b1' }, public: { druxt: { baseUrl: BASE_URL, endpoint: '/jsonapi' } } }) }))
vi.mock('@druxt/core/server', async () => ({
  createDruxtConfigHold: (await import('../../packages/core/src/runtime/server/hold')).createDruxtConfigHold,
  useDruxtServerClient: async () => ({ getIndex: async () => ({ href: '' }), getCollectionAll: async () => [{ data: runtime.read }] }),
  useDruxtAnonymousClient: async () => { throw new Error('unused') },
}))
afterEach(() => vi.resetModules())

it('gives a server render a date format\'s name and pattern alone, as the route answers', async () => {
  runtime.storage = createStorage()
  runtime.read = [{ type: 'date_format--date_format', id: 'f1', attributes: { drupal_internal__id: 'medium', pattern: 'D', dependencies: { module: ['datetime'] } } }]
  const { default: plugin } = await import('../../packages/entity/src/runtime/server/plugins/entity')
  const { loadDateFormats } = await import('../../packages/entity/src/runtime/utils/date-formats')
  const hooks: Record<string, (event: object) => void> = {}
  ;(plugin as unknown as (app: object) => void)({ hooks: { hook: (name: string, fn: (event: object) => void) => { hooks[name] = fn } } })
  const event = { context: {} as { druxtDateFormats?: never } }
  hooks.request!(event)
  // What the core store is given is what the page's payload carries.
  const added: unknown[] = []
  await loadDateFormats({ peekResources: () => [], peekResource: () => undefined, addResource: ({ resource }: { resource: { data: unknown } }) => { added.push(resource.data) } } as never, '', event.context.druxtDateFormats)
  expect(added).toEqual([{ type: 'date_format--date_format', id: 'f1', attributes: { drupal_internal__id: 'medium', pattern: 'D' } }])
})
