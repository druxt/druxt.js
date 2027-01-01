import { createError, defineEventHandler, getRequestHeader, getResponseHeaders, getRouterParam, removeResponseHeader, sendProxy, setResponseHeader, setResponseStatus } from 'h3'
import { useStorage } from 'nitropack/runtime'
import { settingsAssetName } from '../../utils/decoupled-settings'
import { DRUXT_SETTINGS_ASSETS_KEY } from '../utils/decoupledSettings'
import { FILE_POLICY } from '../utils/proxy'
import { shownFetch } from '../utils/shownFetch'

/** The headers of the file's host that describe the file, or its redirect. No other of its headers is passed on. */
const FILE_HEADERS = ['content-type', 'etag', 'last-modified', 'location', 'vary', 'x-content-type-options']

/** A redirect's `Location` as a whole URL, or undefined when it names nothing a browser can load over HTTP. */
const redirectTarget = (location: string, from: string): string | undefined => {
  try {
    const url = new URL(location, from)
    return /^https?:$/.test(url.protocol) ? url.href : undefined
  } catch {
    return undefined
  }
}

/**
 * GET /api/_druxt/settings/assets/:name: the site's logo or favicon, from Drupal, such as `logo.svg`.
 *
 * The route knows those two files and nothing else. Each one's URL on Drupal comes from the decoupled settings the
 * server read, never from the request. Any other name, and a file the settings do not name, is a 404.
 *
 * The file is answered with a `Content-Security-Policy` of `sandbox`, in place of any the file's host sent. Of the
 * host's other headers, only those that describe the file are passed on, such as its type and its `ETag`.
 *
 * A redirect reaches the browser and is never followed here, as with the proxy's. So the server asks only for the URL
 * the settings name, and never for one that a redirect picked.
 */
export default defineEventHandler(async (event) => {
  // The path carries the file's extension, such as `logo.svg`. The name before it picks the file.
  const name = settingsAssetName(getRouterParam(event, 'name') || '')
  if (!name) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  const targets = (await useStorage('druxt').getItem<Record<string, string>>(DRUXT_SETTINGS_ASSETS_KEY)) || {}
  const target = targets[name]
  if (!target) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  // The file's host may be Drupal or another host the settings name, such as a CDN. It gets the file's URL and the
  // Accept header, and nothing else of the visitor's: no cookie and no token. `proxyRequest()` would forward both.
  // A copy, as some hosts of Nitro give the live headers.
  const own = { ...getResponseHeaders(event) }
  return sendProxy(event, target, {
    fetch: shownFetch as typeof fetch,
    headers: { accept: getRequestHeader(event, 'accept') || '*/*' },
    fetchOptions: { redirect: 'manual' },
    onResponse: (event, response) => {
      // The answer is on the site's own origin, so a header such as `Clear-Site-Data` would act on the whole site. The
      // site's own headers stay as the site set them.
      for (const name of response.headers.keys()) {
        if (FILE_HEADERS.includes(name)) continue
        if (own[name] === undefined) removeResponseHeader(event, name)
        else setResponseHeader(event, name, own[name])
      }
      // No cookie from the file's host reaches the visitor. The file is cached for an hour whatever the host says, and
      // an answer that failed is not cached at all.
      removeResponseHeader(event, 'set-cookie')
      setResponseHeader(event, 'cache-control', response.ok ? 'public, max-age=3600' : 'no-store')
      // The file is another host's, served from the site's own origin. An image in a page runs no script. A visitor
      // who opens the file's URL gets it in a sandbox, so a script in an SVG never runs with the site's cookies.
      setResponseHeader(event, 'content-security-policy', FILE_POLICY)
      const location = response.headers.get('location')
      if (location === null) return
      // A relative address is on the file's host. On the site's own origin it would name a page of the site.
      const whole = redirectTarget(location, target)
      if (whole) return setResponseHeader(event, 'location', whole)
      removeResponseHeader(event, 'location')
      setResponseStatus(event, 502)
    },
  })
})
