// cspell:ignore recettes (French, in a path)
import { describe, expect, it } from 'vitest'
import {
  decodePrefix,
  encodePrefix,
  langcodeOf,
  pathPrefix,
  prefixOf,
  prefixSpellings,
  samePrefix,
  servedLangcode,
  underPrefix,
  withoutPrefix,
} from '../../packages/client/src'

describe('prefixOf(), the URL prefix a langcode is served under', () => {
  it('gives a langcode its configured prefix, an empty one too, and a langcode the map lacks itself', () => {
    const options = { prefixes: { en: '', es: 'spanish' } }
    expect(prefixOf('es', options)).toBe('spanish')
    expect(prefixOf('en', options)).toBe('')
    expect(prefixOf('fr', options)).toBe('fr')
    expect(prefixOf(undefined, options)).toBe('')
  })

  it('gives the default language\'s prefix for no langcode, an empty one or null', () => {
    const options = { prefixes: { en: 'en', es: 'es' }, defaultLangcode: 'en' }
    expect(prefixOf(undefined, options)).toBe('en')
    expect(prefixOf('', options)).toBe('en')
    expect(prefixOf(null, options)).toBe('en')
    expect(prefixOf('es', options)).toBe('es')
  })

  it('reaches a default language the map lacks under its langcode, as any langcode the map lacks', () => {
    const options = { prefixes: { es: 'spanish' }, defaultLangcode: 'en' }
    expect(prefixOf(undefined, options)).toBe('en')
    expect(prefixOf('en', options)).toBe('en')
  })

  it('gives no prefix for no langcode without a default language, or without a map', () => {
    expect(prefixOf(undefined, { prefixes: { en: 'en', es: 'es' } })).toBe('')
    expect(prefixOf(undefined, { defaultLangcode: 'en' })).toBe('')
    expect(prefixOf('es', { defaultLangcode: 'en' })).toBe('es')
    expect(prefixOf(null, {})).toBe('')
  })

  it('reads the map\'s own keys alone, and a string value alone', () => {
    expect(prefixOf('constructor', { prefixes: { en: '' } })).toBe('constructor')
    expect(prefixOf('es', { prefixes: { en: '', es: 1 as unknown as string } })).toBe('es')
  })

  it('gives a prefix that is no langcode of the map back as it is', () => {
    expect(prefixOf('spanish', { prefixes: { en: '', es: 'spanish' } })).toBe('spanish')
  })
})

describe('langcodeOf(), the langcode served under a URL prefix', () => {
  const options = { prefixes: { en: '', es: 'spanish', fr: 'français' } }

  it('finds the langcode of a prefix, compared decoded', () => {
    expect(langcodeOf('spanish', options)).toBe('es')
    expect(langcodeOf('fran%C3%A7ais', options)).toBe('fr')
    expect(langcodeOf('français', options)).toBe('fr')
  })

  it('gives the language served with no prefix for an empty prefix', () => {
    expect(langcodeOf('', options)).toBe('en')
  })

  it('gives none for a langcode that is no prefix, and none without a map', () => {
    expect(langcodeOf('es', options)).toBeUndefined()
    expect(langcodeOf('es', {})).toBeUndefined()
    expect(langcodeOf('constructor', options)).toBeUndefined()
  })

  it('prefers the default language when two languages share a prefix', () => {
    expect(langcodeOf('', { prefixes: { en: '', de: '' }, defaultLangcode: 'de' })).toBe('de')
    expect(langcodeOf('', { prefixes: { en: '', de: '' } })).toBe('en')
  })
})

describe('pathPrefix(), the known prefix a path starts with', () => {
  it('gives the prefix as a whole first segment, and none for any other path', () => {
    const prefixes = { en: '', es: 'spanish' }
    expect(pathPrefix('/spanish/recipes', prefixes)).toBe('spanish')
    expect(pathPrefix('/spanish', prefixes)).toBe('spanish')
    expect(pathPrefix('/spanish/', prefixes)).toBe('spanish')
    expect(pathPrefix('/spanish?page=2', prefixes)).toBe('spanish')
    expect(pathPrefix('/recipes', prefixes)).toBe('')
    expect(pathPrefix('/', prefixes)).toBe('')
    expect(pathPrefix('/spanish-rice', prefixes)).toBe('')
    expect(pathPrefix('/es/recipes', prefixes)).toBe('')
    expect(pathPrefix('/?spanish', prefixes)).toBe('')
  })

  it('compares decoded, and gives the prefix as the path writes it', () => {
    const prefixes = { en: '', fr: 'français' }
    expect(pathPrefix('/fran%C3%A7ais/recipes', prefixes)).toBe('fran%C3%A7ais')
    expect(pathPrefix('/fran%c3%a7ais/recipes', prefixes)).toBe('fran%c3%a7ais')
    expect(pathPrefix('/français/recipes', prefixes)).toBe('français')
    expect(pathPrefix('/fran%E7ais/recipes', prefixes)).toBe('')
  })

  it('gives none without a map, and never a member every object inherits', () => {
    expect(pathPrefix('/es/recipes')).toBe('')
    expect(pathPrefix('/constructor/recipes', { en: '' })).toBe('')
  })
})

describe('a prefix in each of its spellings', () => {
  it('decodes a prefix, and leaves one that is no valid percent-encoding as written', () => {
    expect(decodePrefix('fran%C3%A7ais')).toBe('français')
    expect(decodePrefix('50%')).toBe('50%')
  })

  it('writes a prefix as one path segment of a URL', () => {
    expect(encodePrefix('français')).toBe('fran%C3%A7ais')
    expect(encodePrefix('français-%C3%A9')).toBe('fran%C3%A7ais-%C3%A9')
    expect(encodePrefix('50%')).toBe('50%25')
    expect(encodePrefix('a%23b')).toBe('a%23b')
    expect(encodePrefix('a#b')).toBe('a%23b')
    expect(encodePrefix('es')).toBe('es')
  })

  it('compares two prefixes decoded', () => {
    expect(samePrefix('fran%C3%A7ais', 'français')).toBe(true)
    expect(samePrefix('fran%c3%a7ais', 'fran%C3%A7ais')).toBe(true)
    expect(samePrefix('fran%E7ais', 'français')).toBe(false)
    expect(samePrefix('es', 'spanish')).toBe(false)
  })

  it('lists each spelling once, as written first', () => {
    expect(prefixSpellings('es')).toEqual(['es'])
    expect(prefixSpellings('français')).toEqual(['français', 'fran%C3%A7ais'])
    expect(prefixSpellings('français-%C3%A9')).toEqual(['français-%C3%A9', 'français-é', 'fran%C3%A7ais-%C3%A9'])
    expect(prefixSpellings('a%23b')).toEqual(['a%23b', 'a#b'])
    expect(prefixSpellings('50%')).toEqual(['50%', '50%25'])
  })
})

describe('underPrefix(), a site path under a language\'s prefix', () => {
  it('leaves a path that is under the prefix already, as Drupal wrote it', () => {
    expect(underPrefix('/spanish/acerca-de-umami', 'spanish')).toBe('/spanish/acerca-de-umami')
    expect(underPrefix('/spanish', 'spanish')).toBe('/spanish')
    expect(underPrefix('/spanish?page=1', 'spanish')).toBe('/spanish?page=1')
    expect(underPrefix('/fran%C3%A7ais/x', 'français')).toBe('/fran%C3%A7ais/x')
  })

  it('puts any other path under the prefix, the front page at the prefix itself', () => {
    expect(underPrefix('/acerca-de-umami', 'spanish')).toBe('/spanish/acerca-de-umami')
    expect(underPrefix('/', 'spanish')).toBe('/spanish')
    expect(underPrefix('/?page=2', 'spanish')).toBe('/spanish?page=2')
    expect(underPrefix('/spanish-food', 'spanish')).toBe('/spanish/spanish-food')
    expect(underPrefix('recipes', 'es')).toBe('/es/recipes')
  })

  // As the client writes a prefix into a request, so a `#` or a `?` in it cannot end the path.
  it('writes the prefix percent-encoded, as one path segment, and never twice', () => {
    expect(underPrefix('/recipes', 'a#b')).toBe('/a%23b/recipes')
    expect(underPrefix('/', 'a?b')).toBe('/a%3Fb')
    expect(underPrefix('recipes', 'a#b')).toBe('/a%23b/recipes')
    expect(underPrefix('/recettes', 'français')).toBe('/fran%C3%A7ais/recettes')
    expect(underPrefix('/recettes', 'fran%C3%A7ais')).toBe('/fran%C3%A7ais/recettes')
  })

  it('leaves a fragment or a query alone on the current page', () => {
    expect(underPrefix('#details', 'es')).toBe('#details')
    expect(underPrefix('?tab=2', 'es')).toBe('?tab=2')
  })

  it('leaves every path as it is without a prefix', () => {
    expect(underPrefix('/acerca-de-umami')).toBe('/acerca-de-umami')
    expect(underPrefix('/', '')).toBe('/')
    expect(underPrefix('', 'es')).toBe('')
  })
})

describe('withoutPrefix(), a path without the prefix it starts with', () => {
  it('takes the prefix off as a whole segment, compared decoded', () => {
    expect(withoutPrefix('/spanish/recipes', 'spanish')).toBe('/recipes')
    expect(withoutPrefix('/fran%C3%A7ais/recettes', 'français')).toBe('/recettes')
    expect(withoutPrefix('/spanish/recipes?page=2', 'spanish')).toBe('/recipes?page=2')
  })

  it('gives the root for the prefix alone', () => {
    expect(withoutPrefix('/spanish', 'spanish')).toBe('/')
    expect(withoutPrefix('/spanish/', 'spanish')).toBe('/')
    expect(withoutPrefix('/spanish?page=2', 'spanish')).toBe('/?page=2')
  })

  it('leaves a path that only starts like the prefix, and any path without a prefix', () => {
    expect(withoutPrefix('/spanish-food', 'spanish')).toBe('/spanish-food')
    expect(withoutPrefix('/es/recipes', 'spanish')).toBe('/es/recipes')
    expect(withoutPrefix('/recipes')).toBe('/recipes')
  })
})

// The language of a page is the one served at its URL. A read with no page, and a page in the default language, take
// no langcode, and go to the default language.
describe('servedLangcode(), the language served at a path when it is not the default language', () => {
  const site = { prefixes: { en: '', es: 'spanish', fr: 'fr' }, defaultLangcode: 'es' }

  it('gives the language served with no prefix for an unprefixed path, when the default language has a prefix', () => {
    expect(servedLangcode('/how-to/troubleshooting', site)).toBe('en')
    expect(servedLangcode('/', site)).toBe('en')
    expect(servedLangcode('/fr/node/48', site)).toBe('fr')
  })

  it('gives none for a path in the default language', () => {
    expect(servedLangcode('/spanish/node/48', site)).toBeUndefined()
    expect(servedLangcode('/spanish', site)).toBeUndefined()
  })

  it('gives none for an unprefixed path when every language has a prefix, which is then the default language\'s', () => {
    expect(servedLangcode('/how-to', { prefixes: { en: 'english', es: 'spanish' }, defaultLangcode: 'en' })).toBeUndefined()
    expect(servedLangcode('/english/how-to', { prefixes: { en: 'english', es: 'spanish' }, defaultLangcode: 'en' })).toBeUndefined()
    expect(servedLangcode('/spanish/how-to', { prefixes: { en: 'english', es: 'spanish' }, defaultLangcode: 'en' })).toBe('es')
  })

  it('gives none for an unprefixed path when the default language is the one served with no prefix', () => {
    expect(servedLangcode('/how-to', { prefixes: { en: '', es: 'spanish' }, defaultLangcode: 'en' })).toBeUndefined()
    expect(servedLangcode('/how-to', { prefixes: { en: '', es: 'spanish' } })).toBeUndefined()
    expect(servedLangcode('/spanish/how-to', { prefixes: { en: '', es: 'spanish' } })).toBe('es')
  })

  // A langcode the map lacks is its own prefix, so a read with no langcode goes under it.
  it('gives none for a path under the default langcode itself, when the map lacks it', () => {
    const partial = { prefixes: { fr: '', es: 'spanish' }, defaultLangcode: 'en' }
    for (const path of ['/en/how-to', '/en', '/en?page=2', '/%65n/how-to']) expect(servedLangcode(path, partial), path).toBeUndefined()
    // Any other path is read as before.
    expect(servedLangcode('/how-to', partial)).toBe('fr')
    expect(servedLangcode('/english/how-to', partial)).toBe('fr')
    expect(servedLangcode('/spanish/how-to', partial)).toBe('es')
    // The map's own prefix for the default language is the one it is served under.
    expect(servedLangcode('/en/how-to', { prefixes: { fr: '', en: 'english' }, defaultLangcode: 'en' })).toBe('fr')
  })

  it('gives none without a map', () => {
    expect(servedLangcode('/es/how-to', {})).toBeUndefined()
  })
})

