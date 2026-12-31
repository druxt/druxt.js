// cspell:ignore Inicio (Spanish, in a home label example)
// Builds the crumbs of a breadcrumb trail, from the routes of a path or from a menu's active trail.
//
// This file is pure, so the server and the browser build the same crumbs. Hydration rebuilds them from the stores,
// with no request.
import type { DruxtMenuLink } from '@druxt/menu/tree'
import type { DruxtBreadcrumbLevel, DruxtCrumb } from './types'
import { ownValue, trimEndSlashes } from '@druxt/core/routes'

/** The code for a page whose route Drupal failed to give. The breadcrumb then has nothing to build the trail from. */
export const DRUXT_E10001 = 'DRUXT_E10001'

/** The code for a `menu` prop in an app without `@druxt/menu`. That module is what reads the menu. */
export const DRUXT_E10002 = 'DRUXT_E10002'

/** The home crumb's text, when the settings give none for the language. */
export const DRUXT_BREADCRUMB_HOME_LABEL = 'Home'

/** What a crumb reads from a stored route: Decoupled Router's label, home flag and resolved path. */
export interface DruxtCrumbRoute {
  label?: string
  isHomePath?: boolean
  resolvedPath?: string
  error?: unknown
}

/** Removes a path's query, its fragment and its trailing slashes. A path with nothing left becomes `/`. */
export const normalPath = (path: string): string => trimEndSlashes(path.split(/[?#]/, 1)[0]!) || '/'

/**
 * Gives the front page's path under the URL language's prefix.
 *
 * @param lang - The prefix, such as `es`.
 * @returns `/es`, or `/` without a prefix.
 */
export const homePath = (lang?: string): string => (lang ? `/${lang}` : '/')

/**
 * Gives the home crumb's text, from `druxt.breadcrumb.homeLabel`.
 *
 * @param setting - One label, or a map with one for each langcode. A map keyed by a URL prefix is read too.
 * @param lang - The page's langcode. It picks a label from a map.
 * @param prefix - The page's URL prefix. It is read from a map that names no label for the langcode.
 * @returns The label, such as `Inicio`. It is `Home` when the setting gives none.
 *
 * @example @lang ts
 * homeLabel({ en: 'Home', es: 'Inicio' }, 'es')
 * // 'Inicio'
 */
export const homeLabel = (setting: string | Record<string, string> | undefined, lang?: string, prefix?: string): string =>
  // A langcode and a prefix are the site's own. One every object inherits a member for, such as `constructor`, has a
  // label only when the map gives it one.
  (typeof setting === 'string' ? setting : (lang && ownValue(setting, lang)) || (prefix && ownValue(setting, prefix))) || DRUXT_BREADCRUMB_HOME_LABEL

/**
 * Whether a path is the front page's. The front page is `/`, or the URL language's prefix alone, such as `/es`.
 *
 * @param path - A path, from `normalPath()`.
 * @param lang - The prefix, such as `es`.
 */
export const isFrontPath = (path: string, lang?: string): boolean => path === '/' || path === homePath(lang)

/**
 * Lists the paths above a path, from the top down. The front page's path is left out.
 *
 * @param path - The path, such as `/es/recipes/pasta/baked`.
 * @param lang - The URL language's prefix, such as `es`.
 * @returns The paths, such as `['/es/recipes', '/es/recipes/pasta']`.
 */
export const parentPaths = (path: string, lang?: string): string[] => {
  const segments = normalPath(path).split('/').filter(Boolean)
  return segments.slice(0, -1).map((_, index) => `/${segments.slice(0, index + 1).join('/')}`).filter((to) => !isFrontPath(to, lang))
}

/** What `buildCrumbs()` takes: everything it builds the crumbs from. */
export interface DruxtBuildCrumbsOptions {
  /** The page's path, such as `/es/recipes/pasta`. */
  path: string
  /** The stored routes, by path, as the router store holds them. */
  routes: Readonly<Record<string, DruxtCrumbRoute | undefined>>
  /** Whether the trail starts with the home crumb. */
  home?: boolean
  /** `druxt.breadcrumb.homeLabel`. */
  homeLabel?: string | Record<string, string>
  /** The URL language's prefix, such as `es`. The home crumb links under it. */
  lang?: string
  /** The page's langcode. It picks the home label from a map. It is the prefix when not given. */
  langcode?: string
}

/**
 * Builds the crumbs of a path, from its route and the routes of the paths above it, as 1.x walked them.
 *
 * - The home crumb comes first, unless `home` is false. It links to the front page under the prefix.
 * - Each path above the page comes next, when its route has a label. A path that is the front page, or that
 *   resolves to the page itself, is left out.
 * - The page comes last, without a link, when its route has a label.
 * - On the front page, the trail is the home crumb alone, as the current page. Without `home`, it is empty.
 *
 * A route with an error gives no crumb.
 *
 * @param options - The path, the routes, and the home crumb's options.
 * @returns The crumbs, from the top down.
 *
 * @example @lang ts
 * buildCrumbs({ path: '/es/recetas/pasta', routes, lang: 'es', homeLabel: { es: 'Inicio' } })
 * // [{ text: 'Inicio', to: '/es' }, { text: 'Recetas', to: '/es/recetas' }, { text: 'Pasta', current: true }]
 */
export const buildCrumbs = ({ path, routes, home = true, homeLabel: label, lang, langcode }: DruxtBuildCrumbsOptions): DruxtCrumb[] => {
  const page = normalPath(path)
  // A path with no leading slash can be any text. Its route is one the routes hold as their own.
  const route = ownValue(routes, page)
  const text = homeLabel(label, langcode ?? lang, lang)

  if (isFrontPath(page, lang) || route?.isHomePath) return home ? [{ text, current: true }] : []

  const crumbs: DruxtCrumb[] = []
  for (const to of parentPaths(page, lang)) {
    const parent = ownValue(routes, to)
    if (!parent?.label || parent.error || parent.isHomePath || normalPath(parent.resolvedPath || to) === page) continue
    crumbs.push({ text: parent.label, to })
  }

  if (route?.label && !route.error) crumbs.push({ text: route.label, current: true })

  return home ? [{ text, to: homePath(lang) }, ...crumbs] : crumbs
}

/** What `trailLevels()` takes: everything it builds the levels from, beside the trail. */
export interface DruxtTrailLevelsOptions {
  /** The page's path, such as `/es/recipes/pasta`. */
  path: string
  /** Gives the links at a link's level, in order, as `siblingsOf()` gives them. The link itself is included. */
  siblings: (id: string) => DruxtMenuLink[]
  /** Whether the trail starts with the home crumb. */
  home?: boolean
  /** `druxt.breadcrumb.homeLabel`. */
  homeLabel?: string | Record<string, string>
  /**
   * The home crumb's text from the menu's own link to the front page, such as `Inicio`.
   *
   * It is used while `homeLabel` is unset, or names no label for the language. A `homeLabel` that the site or Drupal
   * sets for the language wins.
   */
  homeTitle?: string
  /** The URL language's prefix, such as `es`. The home crumb links under it. */
  lang?: string
  /** The page's langcode. It picks the home label from a map. It is the prefix when not given. */
  langcode?: string
  /** The page's own title, such as its route's label. It is the last crumb when no link of the trail is the page. */
  currentTitle?: string
}

/**
 * Finds the title of a menu's link to the front page, at any level, for the home crumb.
 *
 * @param tree - The menu's tree.
 * @param lang - The URL language's prefix.
 * @returns The title, such as `Inicio`, or undefined when the menu has no such link.
 */
export const frontPageTitle = (tree: DruxtMenuLink[], lang?: string): string | undefined => {
  for (const link of tree) {
    if (!link.external && link.url && isFrontPath(normalPath(link.url), lang) && link.title) return link.title
    const below = frontPageTitle(link.children, lang)
    if (below) return below
  }
  return undefined
}

/**
 * Builds the levels of a breadcrumb from a menu's active trail. Each level has its crumb and the links beside it.
 *
 * - The home crumb comes first, unless `home` is false. A `homeLabel` set for the language labels it. Otherwise the
 *   title of the menu's own link to the front page labels it, such as `Inicio`. Without either, it is `Home`.
 * - A link to the front page in the trail is left out, because the home crumb stands for it.
 * - The last active link is the current crumb, without a link. It is the only current crumb.
 * - When no link is active, every crumb links. That is the case for a page that is under a menu link but not in the
 *   menu. The page's own title, when given, is then the current crumb after them.
 * - On the front page, the trail is the home crumb alone.
 *
 * @param trail - The trail's links, from the top down, as `trailLinks()` gives them.
 * @param options - The path, the siblings, and the home crumb's options.
 * @returns The levels, from the top down.
 */
export const trailLevels = (trail: DruxtMenuLink[], { path, siblings, home = true, homeLabel: label, homeTitle, lang, langcode, currentTitle }: DruxtTrailLevelsOptions): DruxtBreadcrumbLevel[] => {
  // The menu's title stands in for an unset `homeLabel`, and for a map with no label for the language.
  const code = langcode ?? lang
  const explicit = typeof label === 'string' || (!!label && ((!!code && Object.hasOwn(label, code)) || (!!lang && Object.hasOwn(label, lang))))
  const text = (!explicit && homeTitle) || homeLabel(label, langcode ?? lang, lang)

  if (isFrontPath(normalPath(path), lang)) return home ? [{ crumb: { text, current: true }, siblings: [] }] : []

  const links = trail.filter((link) => link.external || !link.url || !isFrontPath(normalPath(link.url), lang))
  // The current page is one crumb: the last active link. A trail may mark more than one link active.
  const current = links.findLastIndex((link) => link.active)
  const levels = links.map((link, index): DruxtBreadcrumbLevel => ({
    crumb: index === current ? { text: link.title, current: true } : { text: link.title, ...(link.url ? { to: link.url } : {}) },
    siblings: siblings(link.id),
  }))

  if (current < 0 && currentTitle) levels.push({ crumb: { text: currentTitle, current: true }, siblings: [] })
  return home ? [{ crumb: { text, to: homePath(lang) }, siblings: [] }, ...levels] : levels
}
