// cspell:ignore adminimal (a contributed admin theme)
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'
import { langcodeOf } from '@druxt/client'
import type { DruxtClient, JsonApiResource } from '@druxt/client'
import { DRUXT_E08001 } from '../errors'
import type { DruxtBlockPlacement } from '../types'

export { DRUXT_E08001 }

/** The JSON:API resource type of a block placement. */
export const DRUXT_BLOCK_TYPE = 'block--block'

/** The attributes every placement keeps. */
const ATTRIBUTES = ['drupal_internal__id', 'plugin', 'region', 'theme', 'weight', 'status', 'settings', 'visibility', 'dependencies']

/**
 * The admin themes Drupal ships or sites commonly use.
 *
 * The server does not serve their placements, unless a site lists them in `druxt.blocks.themes`.
 */
export const DRUXT_ADMIN_THEMES: readonly string[] = ['claro', 'default_admin', 'seven', 'gin', 'adminimal_theme']

/** What a build reads about the placements: the themes that have any, and the theme of each placement. */
export interface DruxtBlockIndex {
  /** The themes with placements, such as `umami` and `claro`. */
  themes: string[]
  /** Each placement's theme, by its `drupal_internal__id` and by its uuid. */
  blocks: Record<string, string>
}

/**
 * Trims a placement to what the browser receives: its type, its id and the attributes the blocks module keeps.
 *
 * The links and every other attribute are dropped. So no backend URL reaches the browser.
 *
 * @param resource - The `block--block` resource.
 * @param keep - More attributes to keep, from `druxt.blocks.query.fields`.
 * @returns The trimmed placement.
 */
export const trimPlacement = (resource: JsonApiResource | DruxtBlockPlacement, keep: readonly string[] = []): DruxtBlockPlacement => {
  const attributes = (resource.attributes || {}) as Record<string, unknown>
  const names = [...ATTRIBUTES, ...keep.filter((name) => !ATTRIBUTES.includes(name))]
  return {
    type: resource.type,
    id: resource.id as string,
    // An attribute is one the placement has as its own. Every object inherits a member for a name such as
    // `constructor`.
    attributes: Object.fromEntries(names.filter((name) => Object.hasOwn(attributes, name)).map((name) => [name, attributes[name]])) as DruxtBlockPlacement['attributes'],
  }
}

/**
 * Writes the message of `DRUXT_E08001`, for a read that Drupal refused.
 *
 * It names the permissions the read needs, and where the build's credentials are set.
 */
const refusal = (what: string, named: string[]): string => [
  `${DRUXT_E08001}: Drupal refused to list ${what}, so no block renders.`,
  `Grant the role the build signs in with 'access druxt resources', from the Druxt Drupal module, or 'administer blocks'${named.length ? `, and the permissions Drupal names: ${named.map((name) => `'${name}'`).join(', ')}` : ''}.`,
  'Set the build credentials in druxt.build.auth, or DRUXT_BUILD_CLIENT_ID and DRUXT_BUILD_CLIENT_SECRET, with a scope that grants that role.',
].join(' ')

/** Gets the permissions that a JSON:API response names for the resources it omitted. Each is quoted in a detail. */
const omittedPermissions = (meta: unknown): string[] => {
  const links = (meta as { omitted?: { links?: Record<string, { meta?: { detail?: string } }> } } | undefined)?.omitted?.links || {}
  return [...new Set(Object.entries(links).filter(([key]) => key !== 'help').map(([, link]) => link?.meta?.detail?.match(/'(.*?)'/)?.[1]).filter((name): name is string => !!name))]
}

/**
 * Reads every page of a placements collection.
 *
 * Two answers are a refusal: a 401 or a 403, and a response that omits every placement it lists. A refusal throws
 * `DRUXT_E08001`, which names the permissions and the build credentials.
 */
const readAll = async (client: DruxtClient, query: DrupalJsonApiParams, prefix: string, what: string): Promise<JsonApiResource[]> => {
  let pages
  try {
    pages = await client.getCollectionAll(DRUXT_BLOCK_TYPE, query, prefix)
  } catch (error) {
    const status = (error as { response?: { status?: number } }).response?.status
    if (status === 401 || status === 403) throw new Error(refusal(what, []), { cause: error })
    throw error
  }

  const data = pages.flatMap((page) => (page.data || []) as JsonApiResource[])
  const omitted = pages.filter((page) => (page.meta as { omitted?: unknown } | undefined)?.omitted)
  if (!data.length && omitted.length) throw new Error(refusal(what, omitted.flatMap((page) => omittedPermissions(page.meta))))
  return data
}

/**
 * Reads a theme's enabled block placements in a language, sorted by weight.
 *
 * Each placement has the attributes the blocks module keeps, and no links.
 *
 * The server reads them with the build's credentials. So a placement that Drupal shows only to a role that may read
 * the configuration is read too.
 *
 * @param client - The server's client.
 * @param theme - The theme, such as `umami`.
 * @param prefix - The language's langcode or its prefix. It is empty for the default language.
 * @param keep - More attributes to keep, from `druxt.blocks.query.fields`.
 * @returns The placements.
 * @throws A `TypeError` when `theme` is empty, and `DRUXT_E08001` when Drupal refuses the read.
 *
 * @example @lang ts
 * const placements = await readPlacements(await useDruxtServerClient(), 'umami', 'es')
 */
export const readPlacements = async (client: DruxtClient, theme: string, prefix: string, keep: readonly string[] = []): Promise<DruxtBlockPlacement[]> => {
  if (!theme) throw new TypeError('[druxt] readPlacements() needs a theme, such as \'umami\'.')
  const query = new DrupalJsonApiParams().addFilter('theme', theme).addSort('weight')
  const data = await readAll(client, query, prefix, `the '${theme}' theme's block placements${prefix ? ` in '${prefix}'` : ''}`)

  // A disabled placement never renders, so it is not served.
  return data.map((resource) => trimPlacement(resource, keep))
    .filter((placement) => placement.attributes.status !== false)
    .sort((a, b) => a.attributes.weight - b.attributes.weight)
}

/**
 * Reads the themes that have block placements, and the theme of each placement, by its machine name and by its uuid.
 *
 * The build reads this through its client. It is used in two ways:
 *
 * - The server's placements route answers for these themes only.
 * - A `DruxtBlock` that is given an id or a uuid reads the placements of that placement's theme.
 *
 * A site whose JSON:API does not list placements has none.
 *
 * @param client - The build's client.
 * @returns The themes and the placements' themes.
 * @throws `DRUXT_E08001` when Drupal refuses the read.
 *
 * @example @lang ts
 * const { themes, blocks } = await readBlockIndex(await createBuildClient(options))
 */
export const readBlockIndex = async (client: DruxtClient): Promise<DruxtBlockIndex> => {
  if (!await client.getIndex(DRUXT_BLOCK_TYPE)) return { themes: [], blocks: {} }
  const query = new DrupalJsonApiParams().addFields(DRUXT_BLOCK_TYPE, ['drupal_internal__id', 'theme'])
  const data = await readAll(client, query, '', 'the block placements')

  const found: Array<[string, string]> = []
  for (const resource of data) {
    const { drupal_internal__id: name, theme } = (resource.attributes || {}) as { drupal_internal__id?: string, theme?: string }
    if (!theme) continue
    if (name) found.push([name, theme])
    if (resource.id) found.push([resource.id, theme])
  }

  // `Object.fromEntries()` makes each name the index's own key, `__proto__` too.
  const blocks = Object.fromEntries(found)
  return { themes: [...new Set(Object.values(blocks))].sort(), blocks }
}

/**
 * Gets the part of a build's read that the server serves.
 *
 * The served themes are the themes a site lists in `druxt.blocks.themes`. Without that option, they are every theme
 * except the admin themes in `DRUXT_ADMIN_THEMES`. Only the placements of the served themes are kept.
 *
 * @param index - The build's read.
 * @param themes - The `druxt.blocks.themes` option, when the site sets it.
 * @returns The served themes and their placements' themes.
 *
 * @example @lang ts
 * servedIndex({ themes: ['claro', 'umami'], blocks: { claro_content: 'claro', umami_content: 'umami' } })
 * // { themes: ['umami'], blocks: { umami_content: 'umami' } }
 */
export const servedIndex = (index: DruxtBlockIndex, themes?: readonly string[]): DruxtBlockIndex => {
  const served = index.themes.filter((theme) => (themes ? themes.includes(theme) : !DRUXT_ADMIN_THEMES.includes(theme)))
  return { themes: served, blocks: Object.fromEntries(Object.entries(index.blocks).filter(([, theme]) => served.includes(theme))) }
}

/**
 * Gets the language the placements route reads, from the name in the route's path.
 *
 * The name is one of three things, in this order:
 *
 * - `-`, for no language, which is the default one.
 * - One of the site's langcodes.
 * - The URL prefix of one of its languages. A prefix that is also another language's langcode names that language.
 *
 * @param name - The name in the route's path.
 * @param languages - The site's languages, read at build.
 * @returns The langcode, empty for `-`, or undefined for a name the site has no language for.
 *
 * @example @lang ts
 * placementLangcode('spanish', [{ langcode: 'en', prefix: '' }, { langcode: 'es', prefix: 'spanish' }]) // 'es'
 */
export const placementLangcode = (name: string, languages: ReadonlyArray<{ langcode: string, prefix: string, default?: boolean }>): string | undefined => {
  if (name === '-') return ''
  if (languages.some((language) => language.langcode === name)) return name
  return langcodeOf(name, {
    prefixes: Object.fromEntries(languages.filter((language) => language.prefix).map((language) => [language.langcode, language.prefix])),
    defaultLangcode: languages.find((language) => language.default)?.langcode,
  })
}
