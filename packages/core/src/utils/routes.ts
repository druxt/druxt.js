import { DRUXT_API_BASE, trimEndSlashes } from '../routes'

/** Whether `path` is `base` or a path below it, segment by segment. */
const within = (path: string, base: string): boolean => {
  const trim = (value: string) => trimEndSlashes(value) || '/'
  const [inner, outer] = [trim(path), trim(base)]
  return inner === outer || inner.startsWith(`${outer === '/' ? '' : outer}/`)
}

/**
 * Says why the site's Drupal paths clash with Druxt's own routes, under {@link DRUXT_API_BASE}.
 *
 * There are two clashes:
 *
 * - A JSON:API endpoint, under a language's prefix or none, is at or below the base path.
 * - The base path is at or below a proxied files directory, or the directory is at or below the base path.
 *
 * A JSON:API endpoint above the base path, such as `/api`, is not a clash, because Druxt's routes answer before the
 * proxy.
 *
 * @param paths - The JSON:API endpoint under each language prefix, and the proxied files directories, without `/**`.
 * @param paths.endpoints - The JSON:API endpoint, with and without each language's prefix, such as `/es/jsonapi`.
 * @param paths.files - The files directories the proxy serves, such as `/sites/default/files`.
 * @returns The build error's message, with its code, or undefined when nothing clashes.
 */
export const druxtApiConflict = (paths: { endpoints: string[], files?: string[] }): string | undefined => {
  const endpoint = paths.endpoints.find((path) => within(path, DRUXT_API_BASE))
  if (endpoint) {
    return `DRUXT_E01006: Drupal's JSON:API is at ${endpoint}, which is at or under ${DRUXT_API_BASE}, where Druxt's own server routes are, so the two cannot share it. Set druxt.endpoint to the path Drupal serves JSON:API at, such as /jsonapi or /api, outside ${DRUXT_API_BASE}.`
  }
  const files = (paths.files || []).find((path) => within(DRUXT_API_BASE, path) || within(path, DRUXT_API_BASE))
  if (files) {
    return `DRUXT_E01006: druxt.proxy.files serves ${files}, which overlaps ${DRUXT_API_BASE}, where Druxt's own server routes are, so the proxy would answer for them. Name the site directory Drupal serves its files from in druxt.proxy.files.`
  }
  return undefined
}

/**
 * Gets a proxied path as h3 looks a request up.
 *
 * h3 decodes a request's path before it looks its route up, so a route is found only in that spelling. A request for
 * `/fran%C3%A7ais/jsonapi` is looked up as `/français/jsonapi`. As in h3, an encoded percent sign and an encoded slash
 * stay as written, and so does a path that is not valid percent-encoding.
 *
 * @param route - The proxied path, as a module registered it.
 * @returns The path to mount the proxy at.
 *
 * @example @lang ts
 * h3Path('/fran%C3%A7ais/jsonapi/**') // '/français/jsonapi/**'
 */
export const h3Path = (route: string): string => {
  const guarded = route.replace(/%25/g, '%2525').replace(/%2f/gi, '%252F')
  try {
    return decodeURIComponent(guarded)
  } catch {
    return guarded
  }
}

/**
 * Plans where the proxy is mounted on the server, for the proxied paths.
 *
 * Each path is mounted as a route, in the spelling h3 looks up, once.
 *
 * h3's router cannot hold every path. It ends a path at a `?`, and reads a segment that starts with `:` or `*` as a
 * parameter. The proxy is mounted below such a path as a middleware, which passes on a request the proxy does not
 * take.
 *
 * @param paths - The proxied paths. One that ends in `/**` stands for everything below it.
 * @returns The paths to mount the proxy at as a route, and the paths to mount it below as a middleware.
 */
export const proxyMounts = (paths: string[]): { routes: string[], below: string[] } => {
  const routes = new Set<string>()
  const below = new Set<string>()
  for (const path of paths) {
    const mount = h3Path(path)
    const base = mount.endsWith('/**') ? mount.slice(0, -3) : mount
    if (base.includes('?') || base.split('/').some((segment) => segment.startsWith(':') || segment.startsWith('*'))) below.add(base)
    else routes.add(mount)
  }
  return { routes: [...routes], below: [...below] }
}

