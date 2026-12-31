import { describe, expect, it } from 'vitest'
import { systemPathOf as blocks } from '../../packages/blocks/src/runtime/utils/system-path'
import { systemPathOf as breadcrumb } from '../../packages/breadcrumb/src/runtime/utils/system-path'
import { systemPathOf as menu } from '../../packages/menu/src/runtime/utils/system-path'
import { INHERITED_KEYS } from '../inherited'

// Three packages each have the helper, and none of them depends on another.
describe.each([['blocks', blocks], ['breadcrumb', breadcrumb], ['menu', menu]])('systemPathOf() in @druxt/%s', (_name, systemPathOf) => {
  it('gives the path Drupal routes each entity type at', () => {
    expect(systemPathOf({ type: 'node', id: '1' })).toBe('/node/1')
    expect(systemPathOf({ type: 'taxonomy_term', id: '5' })).toBe('/taxonomy/term/5')
    expect(systemPathOf({ type: 'media', id: '3' })).toBe('/media/3')
    for (const type of INHERITED_KEYS) expect(systemPathOf({ type, id: '7' })).toBe(`/${type}/7`)
  })

  it('gives none without a type or an id', () => {
    expect(systemPathOf()).toBeUndefined()
    expect(systemPathOf({ type: 'node' })).toBeUndefined()
    expect(systemPathOf({ id: '1' })).toBeUndefined()
  })
})
