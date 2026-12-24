import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, markRaw } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { useDruxtStore } from '../../packages/core/src/runtime/store'
import { DATE_FORMAT_TYPE, loadDateFormats } from '../../packages/entity/src/runtime/utils/date-formats'

const format = (id: string, pattern: string) => ({ type: DATE_FORMAT_TYPE, id, attributes: { drupal_internal__id: id, pattern } })

beforeEach(() => {
  const pinia = createPinia()
  pinia.use(() => ({ $druxt: markRaw<object>({}) as never }))
  createApp({}).use(pinia)
  setActivePinia(pinia)
})

describe('loadDateFormats()', () => {
  it('reads a language once', async () => {
    const store = useDruxtStore()
    const read = vi.fn(async () => [format('medium', 'D, j M Y')])
    await loadDateFormats(store, 'en', read)
    await loadDateFormats(store, 'en', read)
    expect(read).toHaveBeenCalledTimes(1)
  })

  // The store answers a read for a language it does not hold with another language's copy, for rendering. The guard
  // must not take that copy for this language's own.
  it('reads a second language though the store holds the first', async () => {
    const store = useDruxtStore()
    await loadDateFormats(store, 'en', async () => [format('medium', 'D, j M Y')])
    const spanish = vi.fn(async () => [format('medium', 'D, j \\d\\e M \\d\\e Y')])
    await loadDateFormats(store, 'es', spanish)

    expect(spanish).toHaveBeenCalledTimes(1)
    expect(store.peekResource({ type: DATE_FORMAT_TYPE, id: 'medium', prefix: 'es' })?.attributes?.pattern).toBe('D, j \\d\\e M \\d\\e Y')
  })
})
