// Where a link field's item points. A wrapper that links an item itself reads it from `@druxt/entity/runtime`.

import { isFilePath } from '@druxt/core/files'
import { localPath } from './utils/items'

/** Where a link item points: a route for a path on the site, or an `href` for anything else. */
export type DruxtLinkTarget = { to: string } | { href: string }

/**
 * Finds where a link field's URI points.
 *
 * - `internal:`, `entity:` and `base:` URIs and plain paths are routes on the site, under the URL's language prefix.
 * - A fragment or a query alone, such as `internal:#details`, is a route on the current page.
 * - A path to a Drupal file is an `href`, under no prefix: Drupal serves it, never the site's router.
 * - `http`, `https`, `ftp`, `mailto` and `tel` URIs, and protocol-relative ones, are `href`s.
 * - Anything else, such as `route:<nolink>` or a `javascript:` URI, points nowhere.
 *
 * The site's own rule is asked first, for a path and for an absolute URL. `useDruxtSiteLink()` gives it: it knows
 * where the site serves Drupal's files, and which hosts are the site's.
 *
 * @param uri - The link item's `uri`.
 * @param lang - The URL prefix of the page's language, which is not always its langcode, such as `spanish` for `es`.
 *   A path already under it is left as it is, compared decoded.
 * @param site - The site's rule for a URL, or none.
 * @returns The target, or `undefined` for none.
 */
export function linkTarget(uri: unknown, lang?: string, site?: (url: string) => DruxtLinkTarget | undefined): DruxtLinkTarget | undefined {
  if (typeof uri !== 'string' || !uri) return undefined
  if (/^(?:(?:https?|ftp):)?\/\//i.test(uri)) return site?.(uri) ?? { href: uri }
  if (/^(?:mailto|tel):/i.test(uri)) return { href: uri }
  if (uri === 'route:<front>') return { to: localPath('/', lang) }
  const path = uri.startsWith('internal:')
    ? uri.slice('internal:'.length)
    : uri.startsWith('entity:')
      ? `/${uri.slice('entity:'.length)}`
      : uri.startsWith('base:') ? `/${uri.slice('base:'.length).replace(/^\/+/, '')}` : uri
  // A fragment or a query alone is on the current page, so the router resolves it against the current route.
  if (/^[?#]/.test(path)) return { to: path }
  // A path on the site, never one that starts another scheme.
  if (!path.startsWith('/') || path.startsWith('//')) return undefined
  const own = site?.(path)
  if (own) return own
  return isFilePath(path.split(/[?#]/)[0]!) ? { href: path } : { to: localPath(path, lang) }
}
