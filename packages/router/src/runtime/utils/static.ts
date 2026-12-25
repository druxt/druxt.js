import { joinURL, withoutTrailingSlash } from 'ufo'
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
 * A host can answer the manifest's URL with JSON of its own, so the two collections are checked. The build lists a
 * page as it was linked, which may be with a trailing slash, and the middleware looks a path up without one.
 *
 * @param body - The parsed answer.
 * @returns The manifest with each path as `manifestPath()` gives one, or null when the answer is not a manifest.
 */
const manifestFrom = (body: unknown): DruxtPrerenderManifest | null => {
  const { routes, redirects } = (body || {}) as Partial<DruxtPrerenderManifest>
  if (!Array.isArray(routes) || !redirects || typeof redirects !== 'object' || Array.isArray(redirects)) return null
  return {
    routes: routes.map((route) => listed(String(route))),
    redirects: Object.fromEntries(Object.entries(redirects).map(([from, to]) => [listed(from), String(to)])),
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
    .then(async (response) => (response.ok ? manifestFrom(await response.json()) : null))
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
