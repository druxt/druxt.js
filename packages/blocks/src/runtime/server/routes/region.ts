import { createError, defineEventHandler, getRouterParam } from 'h3'
import { answerHeld, placementKey, usePlacementHold } from '../plugins/blocks'

/**
 * `GET /api/_druxt/blocks/<theme>/<prefix>` serves a theme's enabled block placements for a language prefix.
 *
 * The placements come from the ones the process holds. The route is for a page the browser reaches by client
 * navigation.
 *
 * - `-` names the default language, and a langcode names its own language, whatever its prefix.
 * - A theme or a language the build did not see is not found, with no read.
 * - The browser reads placements here, and never from Drupal. So it sees what the server read with the build's
 *   credentials.
 * - Each placement is its type, its id and the kept attributes only. So no backend URL reaches the browser.
 * - The response is revalidated each time by its ETag. So a cache clear shows at once.
 */
export default defineEventHandler(async (event) => {
  const key = placementKey(getRouterParam(event, 'theme') || '', getRouterParam(event, 'prefix') || '-')
  if (!key) throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  return answerHeld(event, async () => (await usePlacementHold().get(key)).map(({ type, id, attributes }) => ({ type, id, attributes })))
})
