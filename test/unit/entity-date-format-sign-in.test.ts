import { afterEach, describe, expect, it, vi } from 'vitest'
import { createStorage } from 'unstorage'
import { BASE_URL } from './fake-drupal'

const runtime = vi.hoisted(() => ({ signIn: vi.fn(), anonymous: vi.fn(), storage: undefined as unknown }))
vi.mock('nitropack/runtime', () => ({ useStorage: () => runtime.storage }))
vi.mock('#imports', () => ({ useRuntimeConfig: () => ({ app: { buildId: 'b1' }, public: { druxt: { baseUrl: BASE_URL, endpoint: '/jsonapi' } } }) }))
// The real hold, which core's server entry exports, with the clients mocked.
vi.mock('@druxt/core/server', async () => ({
  createDruxtConfigHold: (await import('../../packages/core/src/runtime/server/hold')).createDruxtConfigHold,
  useDruxtServerClient: runtime.signIn,
  useDruxtAnonymousClient: runtime.anonymous,
}))

const LABELS = { data: [{ type: 'date_format--date_format', id: 'f1', attributes: { label: 'Default medium date' } }] }
const PATTERNS = [{ type: 'date_format--date_format', id: 'f1', attributes: { label: 'Default medium date', drupal_internal__id: 'medium', pattern: 'D, m/d/Y - H:i' } }]

afterEach(() => {
  vi.useRealTimers()
})

describe('the date format hold after a failed sign-in', () => {
  it('reads as a visitor, holds that for a minute without signing in again, then signs in afresh', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date('2026-10-18T00:00:00Z'))
    runtime.storage = createStorage()
    // A visitor sees the labels only.
    const visitor = { getIndex: vi.fn(async () => ({ href: '' })), getCollectionAll: vi.fn(async () => [LABELS]) }
    runtime.anonymous.mockResolvedValue(visitor)
    // The build's sign-in fails, then works, with a client that sees the patterns.
    const signedIn = { getIndex: vi.fn(async () => ({ href: '' })), getCollectionAll: vi.fn(async () => [{ data: PATTERNS }]) }
    runtime.signIn.mockRejectedValueOnce(new Error('invalid_client')).mockResolvedValue(signedIn)
    const { SIGN_IN_RETRY, useDateFormatHold } = await import('../../packages/entity/src/runtime/server/utils/dateFormats')

    // The hold keeps a format's machine name and its pattern, and a visitor's read has neither.
    expect(await useDateFormatHold().get('')).toEqual([{ type: 'date_format--date_format', id: 'f1', attributes: {} }])
    expect(visitor.getCollectionAll).toHaveBeenCalledTimes(1)
    vi.setSystemTime(new Date(Date.parse('2026-10-18T00:00:00Z') + (SIGN_IN_RETRY - 1) * 1000))
    await useDateFormatHold().get('')
    expect(runtime.signIn).toHaveBeenCalledTimes(1)

    vi.setSystemTime(new Date(Date.parse('2026-10-18T00:00:00Z') + (SIGN_IN_RETRY + 1) * 1000))
    expect(await useDateFormatHold().get('')).toEqual([{ type: 'date_format--date_format', id: 'f1', attributes: { drupal_internal__id: 'medium', pattern: 'D, m/d/Y - H:i' } }])
    expect(runtime.signIn).toHaveBeenCalledTimes(2)
    // A signed-in read is held until a clear.
    vi.setSystemTime(new Date('2026-10-19T00:00:00Z'))
    await useDateFormatHold().get('')
    expect(runtime.signIn).toHaveBeenCalledTimes(2)
  })
})
