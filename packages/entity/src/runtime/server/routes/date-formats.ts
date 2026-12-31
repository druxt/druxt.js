import { createHash } from 'node:crypto'
import { createError, defineEventHandler, getRequestHeader, getRouterParam, setResponseHeader, setResponseStatus } from 'h3'
import prefixes, { langcodes } from '#druxt/date-format-prefixes'
import { useDateFormatHold } from '../utils/dateFormats'
import { dateFormatPrefix } from '../utils/prefixes'

/**
 * `GET /api/_druxt/date-formats/<prefix>`: Drupal's date formats for a language prefix.
 *
 * A page the browser reaches by client navigation reads its formats here. The browser never reads them from Drupal,
 * so it renders the patterns the server read with the build's credentials.
 *
 * The name in the path picks the prefix:
 *
 * - `-` names no prefix.
 * - A langcode names its language's prefix. So `en`, on a site that serves English unprefixed, reads the unprefixed
 *   formats.
 * - A name the site has no language for is not found, and nothing is read.
 *
 * The formats come from the process's hold, which reads them with the build's credentials. Each format is its type, id,
 * machine name and pattern only, what the formatters read. So no backend URL reaches the browser, and no other
 * attribute the build may read and a visitor may not.
 *
 * The response is revalidated by its ETag each time, so a cache clear shows at once.
 */
export default defineEventHandler(async (event) => {
  const param = getRouterParam(event, 'prefix') || '-'
  const prefix = dateFormatPrefix(param, prefixes, langcodes)
  if (prefix === undefined) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  let formats
  try {
    // Only what the formatters read goes: the format's machine name and its pattern.
    formats = (await useDateFormatHold().get(prefix)).map(({ type, id, attributes }) => {
      const { drupal_internal__id: name, pattern } = (attributes || {}) as { drupal_internal__id?: unknown, pattern?: unknown }
      return { type, id, attributes: { ...(name !== undefined ? { drupal_internal__id: name } : {}), ...(pattern !== undefined ? { pattern } : {}) } }
    })
  } catch {
    throw createError({ statusCode: 502, statusMessage: 'Bad Gateway' })
  }
  const etag = `"${createHash('sha1').update(JSON.stringify(formats)).digest('base64url')}"`
  setResponseHeader(event, 'Cache-Control', 'no-cache')
  setResponseHeader(event, 'ETag', etag)
  if (getRequestHeader(event, 'if-none-match') === etag) {
    setResponseStatus(event, 304)
    return ''
  }
  return formats
})
