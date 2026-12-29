import type { DruxtBlockCondition, DruxtBlockPlacement, DruxtBlockUnknownVisibility, DruxtBlockVisibility, DruxtBlockVisibilityContext } from '../types'
import { ownValue, trimEndSlashes } from '@druxt/core/routes'

/**
 * Gets the selected keys of a condition's setting.
 *
 * A condition stores a setting such as `langcodes` or `bundles` as a map. The selected keys are the keys whose value
 * is set.
 */
const selected = (value: unknown): string[] => (value && typeof value === 'object' ? Object.entries(value as Record<string, unknown>).filter(([, v]) => !!v).map(([key]) => key) : [])

/**
 * Tells whether a path matches one page pattern, as 1.x did.
 *
 * Only `*` is a wildcard. The literal parts between are looked for in order, each once, so a pattern with several
 * wildcards takes no longer than one read of the path for each part.
 */
const matchPage = (pattern: string, path: string): boolean => {
  const [first = '', ...rest] = pattern.split('*')
  const last = rest.pop()
  if (last === undefined) return path === pattern
  if (!path.startsWith(first)) return false

  let offset = first.length
  for (const part of rest) {
    const at = path.indexOf(part, offset)
    if (at === -1) return false
    offset = at + part.length
  }
  return path.slice(offset).endsWith(last)
}

/**
 * Tells whether a path matches Drupal's page patterns, as Drupal's path matcher does.
 *
 * - There is one pattern on each line.
 * - `*` matches any run of characters.
 * - `<front>` matches the front page.
 * - The patterns and the path are compared in lower case.
 * - A pattern must match the whole path.
 */
const matchPages = (pages: string, path: string, front: boolean): boolean => {
  const patterns = pages.toLowerCase().split(/\r?\n|\r/).map((line) => line.trim()).filter(Boolean)
  const lowered = path.toLowerCase()
  return patterns.some((pattern) => (pattern === '<front>' ? front : matchPage(pattern, lowered)))
}

/**
 * A condition's check.
 *
 * It returns true when the page meets the condition, before `negate` is applied. It returns undefined when the page
 * does not have what the condition needs.
 */
type Check = (condition: DruxtBlockCondition, context: DruxtBlockVisibilityContext) => boolean | undefined

/**
 * Makes the bundle check for an entity type.
 *
 * A page without an entity of that type gives Drupal no context, and Drupal then denies the block. So the check
 * returns undefined for such a page.
 */
const bundleCheck = (type: string): Check => (condition, { entity }) => {
  if (!entity?.type || entity.type !== type) return undefined
  const bundles = selected(condition.bundles)
  return !bundles.length || bundles.includes(entity.bundle || '')
}

/** The checks, by condition id. Drupal checks these conditions too. */
const CHECKS: Record<string, Check> = {
  // Drupal matches the path alias, then the system path when the two differ.
  request_path: (condition, { path, systemPath, front }) => {
    const pages = typeof condition.pages === 'string' ? condition.pages : ''
    if (!pages.trim()) return true
    return matchPages(pages, path, front) || (!!systemPath && systemPath !== path && matchPages(pages, systemPath, front))
  },
  language: (condition, { lang }) => {
    const langcodes = selected(condition.langcodes)
    if (!langcodes.length) return true
    return lang ? langcodes.includes(lang) : undefined
  },
  node_type: bundleCheck('node'),
}

/**
 * Gets the check for a condition.
 *
 * The condition's `id` names the check. Without an `id`, its key does, such as `entity_bundle:node`.
 *
 * @returns The check, or undefined for a condition the frontend cannot check.
 */
const checkFor = (key: string, condition: DruxtBlockCondition): Check | undefined => {
  const id = typeof condition.id === 'string' ? condition.id : key
  if (id.startsWith('entity_bundle:')) return bundleCheck(id.slice('entity_bundle:'.length))
  // A condition's id is Drupal's own name. One every object inherits a member for, such as `constructor`, has a
  // check only when the table lists it.
  return ownValue(CHECKS, id)
}

/**
 * Tells whether a block placement shows on a page, from its visibility conditions, as Drupal decides it.
 *
 * Every condition must pass. These conditions are checked:
 *
 * - `request_path`: its page patterns, one on each line, with `*` and `<front>`. They are matched against the path
 *   without its language prefix, then against the system path of the route's entity, such as `/node/1`.
 * - `language`: the page's langcode. A page whose language is not known hides a block limited by language.
 * - `entity_bundle:<type>` and the legacy `node_type`: the type and bundle of the route's entity. A page without an
 *   entity of that type hides the block, because Drupal denies a block whose context is missing.
 *
 * Each check honours `negate`.
 *
 * Any other condition cannot be checked in the frontend, such as `user_role`, `current_theme`, `response_status` or a
 * contributed module's condition. It is named in `unchecked`, and it hides the block unless `unknown` is `show`.
 *
 * The function is pure. It uses no Vue or Nuxt.
 *
 * @param block - The placement. Only its `visibility` is read.
 * @param context - The page.
 * @param unknown - What happens to a block with a condition the frontend cannot check. It is the
 * `druxt.blocks.visibility.unknown` setting.
 * @returns Whether the block shows, with the conditions that were not checked and the conditions that failed.
 *
 * @example @lang js
 * isVisible(block, { path: '/recipes/borscht', systemPath: '/node/1', front: false, lang: 'en' }, 'hide')
 * // { visible: false, unchecked: ['user_role'] }
 */
export const isVisible = (block: { attributes: Pick<DruxtBlockPlacement['attributes'], 'visibility'> }, context: DruxtBlockVisibilityContext, unknown: DruxtBlockUnknownVisibility): DruxtBlockVisibility => {
  const visibility = block.attributes.visibility
  const conditions = visibility && typeof visibility === 'object' && !Array.isArray(visibility) ? Object.entries(visibility) : []
  const unchecked: string[] = []
  const failed: string[] = []

  for (const [key, condition] of conditions) {
    const check = checkFor(key, condition || {})
    if (!check) {
      unchecked.push(key)
      continue
    }
    const met = check(condition || {}, context)

    // A check with missing context fails, whatever `negate` says.
    if (met === undefined || met === !!condition?.negate) failed.push(key)
  }

  const visible = !failed.length && (!unchecked.length || unknown === 'show')
  return { visible, ...(unchecked.length ? { unchecked } : {}), ...(failed.length ? { failed } : {}) }
}

/**
 * Gets a page's path as Drupal's visibility conditions see it.
 *
 * The path is decoded, a reserved character such as `%2B` too, and has no language prefix and no trailing slash. The
 * prefix alone gives `/`.
 *
 * @param path - The URL's path, such as `/es/recetas`. It is encoded, as a route's path is.
 * @param prefix - The language prefix the path starts with, such as `es`, when it has one. Encoded or decoded.
 * @returns The path.
 *
 * @example @lang js
 * pagePath('/es/recetas', 'es') // '/recetas'
 * pagePath('/es', 'es') // '/'
 */
export const pagePath = (path: string, prefix?: string): string => {
  // Every escape is decoded, as 1.x decoded it. Drupal writes a plus, an ampersand and a comma encoded in the URLs it
  // generates, and a pattern has them as they are. A path or a prefix with a malformed escape is left as it is.
  const decode = (value: string): string => {
    try {
      return decodeURIComponent(value)
    } catch {
      return value
    }
  }
  const decoded = decode(path)
  // The prefix is compared decoded too. A caller takes it from the route's path, where a prefix that is not ASCII is
  // encoded, and it would otherwise never match the decoded path.
  const start = prefix ? decode(prefix) : undefined

  let stripped = decoded
  if (start && (decoded === `/${start}` || decoded.startsWith(`/${start}/`))) stripped = decoded.slice(start.length + 1)
  stripped = trimEndSlashes(stripped)
  return stripped || '/'
}
