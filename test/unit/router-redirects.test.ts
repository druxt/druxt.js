import { describe, expect, it } from 'vitest'
import { isExternal } from '../../packages/router/src/runtime/utils/redirects'

describe('isExternal', () => {
  it('is true for a target with a scheme or a protocol-relative host', () => {
    expect(isExternal('https://example.com/recipes')).toBe(true)
    expect(isExternal('HTTP://example.com')).toBe(true)
    expect(isExternal('mailto:chef@example.com')).toBe(true)
    expect(isExternal('//example.com/recipes')).toBe(true)
  })

  it('is false for a path of this site', () => {
    expect(isExternal('/en/recipes/borscht')).toBe(false)
    expect(isExternal('/recipes?page=1#top')).toBe(false)
    expect(isExternal('recipes/borscht')).toBe(false)
  })
})
