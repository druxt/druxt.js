// Deprecations: what a Druxt package records about each one, and how its warning is printed.
//
// A package keeps its deprecations in a registry. The runtime warning, the `@deprecated` tag and the generated docs
// page all read that registry, so they never say different things.
//
// Nothing here imports Vue, Nuxt or h3.

/** What a deprecation is of. */
export type DruxtDeprecationKind =
  | 'class' | 'component' | 'mixin' | 'method' | 'prop' | 'store-action' | 'store-mutation' | 'argument' | 'option'
  | 'function' | 'composable' | 'wrapper' | 'behaviour'

/** A deprecation, as a package's registry holds it. */
export interface DruxtDeprecation {
  /** The code: `DRUXT_D` and five digits, the first two the package's code space. It is permanent and never reused. */
  code: string
  /** What is deprecated. `behaviour` is for a change with no symbol, such as a default. */
  kind: DruxtDeprecationKind
  /** The thing as a user writes it, such as `DruxtRouter.getResource()` or ``DruxtMenu `items` prop``. */
  subject: string
  /** The package version it was deprecated in. */
  since: string
  /** The package version it is removed in, or null when that is not decided. */
  removal: string | null
  /** The sentence the runtime warning prints, or null when nothing is printed. */
  message: string | null
  /** What to use in its place, as one sentence of Markdown, or null when there is nothing. */
  replacement: string | null
  /** Prose and code samples for the docs page, as Markdown. */
  description?: string | null
}

/** How a deprecation is reported: a warning, a thrown error, or nothing. */
export type DruxtDeprecationMode = 'warn' | 'error' | 'off'

const CODE = /^DRUXT_D\d{5}$/

/**
 * Checks that a string is a deprecation code.
 *
 * @param code - The string.
 * @returns Whether it is `DRUXT_D` and five digits.
 */
export const isDeprecationCode = (code: string): boolean => CODE.test(code)

/**
 * Gets a deprecation's id from its code.
 *
 * The id is the anchor of the entry on the docs page, and the fragment of the link a warning prints. It is a slug:
 * lower-case letters, digits and hyphens.
 *
 * @param code - The code, such as `DRUXT_D04001`.
 * @returns The id, such as `druxt-d04001`.
 */
export const deprecationId = (code: string): string => code.toLowerCase().replace(/[^a-z0-9]+/g, '-')

/**
 * Gets the link to a deprecation on druxtjs.org.
 *
 * The page is the module's, which is the package's name without its scope and without a `druxt-` prefix: `entity` for
 * `@druxt/entity` and for `druxt-entity`.
 *
 * @param pkg - The package's npm name.
 * @param id - The deprecation's id.
 * @returns The URL.
 */
export const deprecationUrl = (pkg: string, id: string): string => {
  const name = pkg.split('/').pop()!
  return `https://druxtjs.org/modules/${name.replace(/^druxt-/, '')}/deprecations#${id}`
}

/**
 * Builds the warning a deprecation prints.
 *
 * It is the entry's own `message`, with the package before it and the link to the docs after. The docs page prints
 * the same `message`, so the two never differ.
 *
 * @param pkg - The package's npm name.
 * @param entry - The deprecation.
 * @returns The warning, or undefined for an entry that prints nothing.
 */
export const deprecationWarning = (pkg: string, entry: Pick<DruxtDeprecation, 'code' | 'message'>): string | undefined =>
  entry.message === null ? undefined : `[${pkg}] ${entry.message} See ${deprecationUrl(pkg, deprecationId(entry.code))}`

/**
 * Creates the function a package reports its deprecations with.
 *
 * It warns once for each deprecation and place. In `error` mode it throws in place of the warning, so a site's own
 * checks fail on a deprecation. In `off` mode it does nothing.
 *
 * @param options - How to report.
 * @param options.warn - What prints a warning. The default is `console.warn`.
 * @param options.mode - The mode, or a function that reads it. The default is `warn`.
 * @returns A function that takes the package, the deprecation and, when known, where it was used.
 *
 * @example @lang ts
 * const deprecate = createDeprecator()
 * deprecate('@druxt/entity', DRUXT_D04001, 'RecipeCard.vue')
 */
export const createDeprecator = ({ warn = console.warn, mode = 'warn' }: { warn?: (message: string) => void, mode?: DruxtDeprecationMode | (() => DruxtDeprecationMode) } = {}) => {
  const seen = new Set<string>()
  return (pkg: string, entry: Pick<DruxtDeprecation, 'code' | 'message'>, where?: string): void => {
    const current = typeof mode === 'function' ? mode() : mode
    const warning = deprecationWarning(pkg, entry)
    if (current === 'off' || warning === undefined) return
    const text = where ? `${warning} Used in ${where}.` : warning
    if (current === 'error') throw new Error(text)
    const key = `${entry.code}:${where || ''}`
    if (seen.has(key)) return
    seen.add(key)
    warn(text)
  }
}
