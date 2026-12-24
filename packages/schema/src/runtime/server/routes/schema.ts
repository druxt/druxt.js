import { parseLabelsPath, parseSchemaId } from '../utils/hold'

/**
 * Server middleware that serves a schema regenerated from Drupal.
 *
 * Mounted at `/_druxt/schema`, it answers `GET /_druxt/schema/<id>` for a
 * schema ID, and `GET /_druxt/schema/labels/<langcode>` with a language's
 * translated field labels. It serves only what the build already puts in the
 * browser bundle as schema files.
 *
 * @param {Function} getSchema - Returns a promise of the schema for an ID, or of false when there is none.
 * @param {Function} [getLabels] - Returns a promise of the labels for a langcode, or of false when Drupal has no
 *   such language. Without it, the labels path is not served.
 *
 * @returns {Function} A Connect handler.
 */
export const schemaHandler = (getSchema, getLabels) => async (req, res) => {
  // Every answer, a missing schema included, can change with the next clear, so
  // none is cached.
  res.setHeader('Cache-Control', 'no-store')

  if (req.method !== 'GET') {
    res.statusCode = 405
    res.setHeader('Allow', 'GET')
    return res.end()
  }

  let id
  try {
    id = decodeURIComponent(
      String(req.url || '')
        .split('?')[0]
        .replace(/^\/+/, ''),
    )
  } catch (err) {
    id = ''
  }
  const langcode = getLabels && parseLabelsPath(id)
  if (!parseSchemaId(id) && !langcode) {
    res.statusCode = 404
    return res.end()
  }

  let schema
  try {
    schema = await (langcode ? getLabels(langcode) : getSchema(id))
  } catch (err) {
    res.statusCode = 502
    return res.end()
  }

  if (!schema) {
    // Tells a browser that Drupal has no such schema, as against a host without
    // this route.
    res.statusCode = 404
    res.setHeader('X-Druxt-Schema', 'missing')
    return res.end()
  }

  res.statusCode = 200
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify(schema))
}
