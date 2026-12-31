import { describe, expect, it, vi } from 'vitest'
import { createDeprecator, deprecationId, deprecationUrl, deprecationWarning, isDeprecationCode } from '../../packages/client/src'
import type { DruxtDeprecation } from '../../packages/client/src'

/** A deprecation as a package's registry holds it. */
const entry: DruxtDeprecation = {
  code: 'DRUXT_D04001',
  kind: 'prop',
  subject: 'DruxtEntity `options` prop',
  since: '2.1.0',
  removal: '3.0.0',
  message: 'The DruxtEntity `options` prop is deprecated in 2.1.0 and is removed from 3.0.0. Use `settings`.',
  replacement: 'Use the `settings` prop.',
}

describe('a deprecation\'s code, id and link', () => {
  it('takes DRUXT_D and five digits, the first two the package\'s code space', () => {
    expect(isDeprecationCode('DRUXT_D04001')).toBe(true)
    for (const code of ['DRUXT_E04001', 'DRUXT_D4001', 'druxt_d04001', 'DRUXT_D040011']) expect(isDeprecationCode(code)).toBe(false)
  })

  // The id is the docs page's anchor, so it holds only what a slug may: lower-case letters, digits and hyphens.
  it('makes the id from the code, as a slug', () => {
    expect(deprecationId('DRUXT_D04001')).toBe('druxt-d04001')
  })

  it('links the module\'s deprecations page, whatever the package\'s scope', () => {
    expect(deprecationUrl('@druxt/entity', 'druxt-d04001')).toBe('https://druxtjs.org/modules/entity/deprecations#druxt-d04001')
    expect(deprecationUrl('druxt-router', 'druxtrouter-getresource')).toBe('https://druxtjs.org/modules/router/deprecations#druxtrouter-getresource')
    expect(deprecationUrl('druxt', 'druxtclass')).toBe('https://druxtjs.org/modules/druxt/deprecations#druxtclass')
  })

  // The docs print `message`. The console prints the same sentence, with the package before it and the link after.
  it('builds the warning from the entry\'s own message, with nothing reworded', () => {
    expect(deprecationWarning('@druxt/entity', entry)).toBe(`[@druxt/entity] ${entry.message} See https://druxtjs.org/modules/entity/deprecations#druxt-d04001`)
    expect(deprecationWarning('@druxt/entity', { ...entry, message: null })).toBeUndefined()
  })
})

describe('createDeprecator()', () => {
  it('warns once for each code, however often it is called', () => {
    const warn = vi.fn()
    const deprecate = createDeprecator({ warn })
    deprecate('@druxt/entity', entry)
    deprecate('@druxt/entity', entry)
    deprecate('@druxt/entity', { ...entry, code: 'DRUXT_D04002' })
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn.mock.calls[0]![0]).toBe(deprecationWarning('@druxt/entity', entry))
  })

  it('says where it was used, and warns again for another place', () => {
    const warn = vi.fn()
    const deprecate = createDeprecator({ warn })
    deprecate('@druxt/entity', entry, 'RecipeCard.vue')
    deprecate('@druxt/entity', entry, 'RecipeCard.vue')
    deprecate('@druxt/entity', entry, 'ArticleCard.vue')
    expect(warn.mock.calls.map((call) => call[0])).toEqual([`${deprecationWarning('@druxt/entity', entry)} Used in RecipeCard.vue.`, `${deprecationWarning('@druxt/entity', entry)} Used in ArticleCard.vue.`])
  })

  // A site turns deprecations into errors in its own CI, so none is added unseen.
  it('throws in error mode, and says nothing when off', () => {
    const warn = vi.fn()
    expect(() => createDeprecator({ warn, mode: 'error' })('@druxt/entity', entry)).toThrow(deprecationWarning('@druxt/entity', entry))
    createDeprecator({ warn, mode: 'off' })('@druxt/entity', entry)
    expect(warn).not.toHaveBeenCalled()
  })

  it('reads the mode each time, so a setting that arrives late applies', () => {
    const warn = vi.fn()
    let mode: 'warn' | 'off' = 'off'
    const deprecate = createDeprecator({ warn, mode: () => mode })
    deprecate('@druxt/entity', entry)
    mode = 'warn'
    deprecate('@druxt/entity', entry)
    expect(warn).toHaveBeenCalledTimes(1)
  })

  it('prints nothing for an entry that is documented only', () => {
    const warn = vi.fn()
    createDeprecator({ warn })('@druxt/entity', { ...entry, message: null })
    expect(warn).not.toHaveBeenCalled()
  })
})
