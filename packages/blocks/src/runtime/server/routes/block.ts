import { createError, defineEventHandler, getRouterParam } from 'h3'
import { answerHeld, heldPlacement } from '../plugins/blocks'

/**
 * `GET /api/_druxt/blocks/-/<prefix>/<block>` serves one enabled placement for a language prefix, with its theme.
 *
 * The placement is named by its machine name or its uuid. It comes from the placements held for its theme. The route
 * is for a `DruxtBlock` that names no region.
 *
 * - A placement or a language the build did not see is not found, with no read.
 * - The placement is its type, its id and the kept attributes only.
 * - The response is revalidated each time by its ETag.
 */
export default defineEventHandler(async (event) => {
  let name: string
  try {
    name = decodeURIComponent(getRouterParam(event, 'block') || '')
  } catch {
    // A name with a malformed escape names no placement.
    throw createError({ statusCode: 404, statusMessage: 'Not Found' })
  }

  const prefix = getRouterParam(event, 'prefix') || '-'
  return answerHeld(event, async () => {
    const { theme, placement } = await heldPlacement(name, prefix)
    return { theme, placement: { type: placement.type, id: placement.id, attributes: placement.attributes } }
  })
})
