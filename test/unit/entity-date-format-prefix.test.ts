// cspell:ignore deutsch (a language prefix)
import { describe, expect, it } from 'vitest'
import { dateFormatPrefix } from '../../packages/entity/src/runtime/server/utils/prefixes'

describe('dateFormatPrefix()', () => {
  const langcodes = { en: '', es: 'es', de: 'deutsch' }
  const prefixes = ['es', 'deutsch']

  it('maps a langcode to its prefix, empty for a language served unprefixed', () => {
    expect(dateFormatPrefix('en', prefixes, langcodes)).toBe('')
    expect(dateFormatPrefix('de', prefixes, langcodes)).toBe('deutsch')
    expect(dateFormatPrefix('deutsch', prefixes, langcodes)).toBe('deutsch')
    expect(dateFormatPrefix('-', prefixes, langcodes)).toBe('')
  })

  it('finds nothing for a name the site has no language for', () => {
    for (const name of ['xx', 'constructor', '__proto__', '']) expect(dateFormatPrefix(name, prefixes, langcodes), name).toBeUndefined()
  })
})
