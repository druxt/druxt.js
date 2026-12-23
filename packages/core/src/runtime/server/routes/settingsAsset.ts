import { createError, defineEventHandler, getRouterParam, proxyRequest } from 'h3'
import { useStorage } from 'nitropack/runtime'
import { settingsAssetName } from '../../utils/decoupled-settings'
import { DRUXT_SETTINGS_ASSETS_KEY } from '../utils/decoupledSettings'

/**
 * GET /api/_druxt/settings/assets/:name: the site's logo or favicon, from Drupal, such as `logo.svg`.
 *
 * The route knows those two files and nothing else. Each one's URL on Drupal comes from the decoupled settings the
 * server read, never from the request. Any other name, and a file the settings do not name, is a 404.
 */
export default defineEventHandler(async (event) => {
  // The path carries the file's extension, such as `logo.svg`. The name before it picks the file.
  const name = settingsAssetName(getRouterParam(event, 'name') || '')
  if (!name) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  const targets = (await useStorage('druxt').getItem<Record<string, string>>(DRUXT_SETTINGS_ASSETS_KEY)) || {}
  const target = targets[name]
  if (!target) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  // A file answer carries no cookie, and the proxy sends none of the visitor's: the request is the file's URL alone.
  return proxyRequest(event, target, {
    headers: { 'cache-control': 'public, max-age=3600' },
    fetchOptions: { headers: { accept: event.headers.get('accept') || '*/*' } },
  })
})
