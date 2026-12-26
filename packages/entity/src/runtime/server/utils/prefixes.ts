/**
 * Finds the language prefix the date format route reads under, from the name in its path.
 *
 * - `-` means no prefix.
 * - One of the site's prefixes is used as it is.
 * - A langcode gives its language's prefix. That prefix is empty for a language served unprefixed.
 *
 * @param name - The name in the route's path.
 * @param prefixes - The site's prefixes, read at build.
 * @param langcodes - Each langcode's prefix, read at build.
 * @returns The prefix, or undefined for a name the site has no language for.
 *
 * @example @lang ts
 * dateFormatPrefix('en', ['es'], { en: '', es: 'es' })
 * // ''
 */
export const dateFormatPrefix = (name: string, prefixes: readonly string[], langcodes: Readonly<Record<string, string>>): string | undefined => {
  if (name === '-') return ''
  if (prefixes.includes(name)) return name
  return Object.hasOwn(langcodes, name) ? langcodes[name] : undefined
}
