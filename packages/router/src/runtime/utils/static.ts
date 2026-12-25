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

/**
 * Loads the static build's prerender manifest.
 *
 * It is read once, from the site, which serves it as a file. It is never read from Drupal.
 *
 * @param baseURL - The app's base URL.
 * @returns The manifest, or null when the site has none. After a null, the next call reads again.
 */
export const loadPrerenderManifest = (baseURL: string): Promise<DruxtPrerenderManifest | null> => {
  loading ||= globalThis.fetch(joinURL(baseURL, DRUXT_PRERENDER_MANIFEST))
    .then(async (response) => (response.ok ? await response.json() as DruxtPrerenderManifest : null))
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
  const listed = withoutTrailingSlash(path) || '/'
  try {
    return decodeURI(listed)
  } catch {
    // Not valid percent-encoding, so it is used as written.
    return listed
  }
}
