import { joinURL, withoutBase, withoutTrailingSlash } from 'ufo'
import { DRUXT_API_BASE } from '@druxt/core/routes'

/** The prerender manifest that a static build writes: the pages the build generated, and its redirect pages by source. */
export interface DruxtPrerenderManifest {
  routes: string[]
  redirects: Record<string, string>
}

/** Where a static build writes the manifest, under the app's base URL. `@druxt/core` writes it there. */
export const DRUXT_PRERENDER_MANIFEST = `${DRUXT_API_BASE.slice(1)}/prerender.json`

// The read of the manifest, shared by every caller.
let loading: Promise<DruxtPrerenderManifest | null> | undefined

/** A path without a trailing slash, which a link or a static host may add. The root stays `/`. */
const listed = (path: string): string => withoutTrailingSlash(path) || '/'

/**
 * Gets the manifest from what the site answered.
 *
 * A host can answer the manifest's URL with JSON of its own, so the two collections and their members are checked. The build lists a
 * page as it was linked, which may be with a trailing slash, and the middleware looks a path up without one.
 *
 * The build writes a redirect page's target, and lists a page it reached by a link, under the app's base URL. Vue Router
 * gives and takes a path without it, so it is removed from each.
 *
 * @param body - The parsed answer.
 * @param baseURL - The app's base URL.
 * @returns The manifest with each path as `manifestPath()` gives one, or null when the answer is not a manifest.
 */
const manifestFrom = (body: unknown, baseURL: string): DruxtPrerenderManifest | null => {
  const { routes, redirects } = (body || {}) as Partial<DruxtPrerenderManifest>
  if (!Array.isArray(routes) || !redirects || typeof redirects !== 'object' || Array.isArray(redirects)) return null

  // A member of another type is not read as text: a `null` target would be followed as the path `null`.
  const targets = Object.entries(redirects)
  if (!routes.every((route) => typeof route === 'string') || !targets.every(([, to]) => typeof to === 'string')) return null

  return {
    routes: routes.map((route) => listed(withoutBase(route, baseURL))),
    // A redirect to the same page would be one from a path to itself here, as the middleware looks a target up as it
    // looks up a source: with no trailing slash, and decoded. A target that only adds or removes a slash, or that
    // spells the source percent-encoded, is such a redirect.
    redirects: Object.fromEntries(targets.map(([from, to]) => [listed(withoutBase(from, baseURL)), withoutBase(to, baseURL)] as const).filter(([from, to]) => manifestPath(to.split(/[?#]/)[0]!) !== from)),
  }
}

/**
 * Loads the static build's prerender manifest.
 *
 * It is read once, from the site, which serves it as a file. It is never read from Drupal.
 *
 * @param baseURL - The app's base URL.
 * @returns The manifest, or null when the site has none or answers something else. After a null, the next call reads
 *   again.
 */
export const loadPrerenderManifest = (baseURL: string): Promise<DruxtPrerenderManifest | null> => {
  loading ||= globalThis.fetch(joinURL(baseURL, DRUXT_PRERENDER_MANIFEST))
    .then(async (response) => (response.ok ? manifestFrom(await response.json(), baseURL) : null))
    .catch(() => null)
    .then((manifest) => {
      if (!manifest) loading = undefined
      return manifest
    })
  return loading
}

/**
 * Gets a path as the manifest lists it.
 *
 * It has no trailing slash, which a static host may add. The root stays `/`. It is decoded, as the build lists its
 * pages, where Vue Router gives a path percent-encoded.
 *
 * @param path - The route's path.
 * @returns The path.
 */
export const manifestPath = (path: string): string => {
  try {
    return decodeURI(listed(path))
  } catch {
    // Not valid percent-encoding, so it is used as written.
    return listed(path)
  }
}
