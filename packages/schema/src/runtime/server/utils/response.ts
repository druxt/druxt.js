import { samePrefix } from '@druxt/client'
import { parseSchemaId } from '../../utils/schemaId'
import { MISSING } from '../../missing'
import type { Schema as SchemaData } from '../../types'

/** The schema route's answer: a status, the headers, and a body when there is a schema. */
export interface SchemaRouteResponse {
  status: number
  headers: Record<string, string>
  body?: string
}

/**
 * Finds the site's own spelling of a prefix a URL named.
 *
 * A URL writes a prefix such as `français` as `fran%C3%A7ais`, so the two are compared decoded.
 *
 * @param prefix - The prefix as the URL carried it.
 * @param prefixes - The site's prefixes, read at build.
 * @returns The prefix as the site writes it, or undefined when the site has no such prefix.
 */
export const sitePrefix = (prefix: string, prefixes: readonly string[]): string | undefined =>
  prefix ? prefixes.find((own) => samePrefix(own, prefix)) : undefined

/**
 * Builds the schema route's answer for an id.
 *
 * Every answer can change with the next clear, a missing schema's included. So none is cacheable.
 *
 * The route serves only what the build already puts in the browser bundle as schema chunks.
 *
 * @param rawId - The id as the URL carried it, percent-encoded or not.
 * @param getSchema - The hold's `get`. It gives a schema, MISSING when Drupal has none, or undefined when nothing is
 *   held.
 * @param method - The request method. Only GET is answered.
 * @param language - The language the URL named. Leave it out for the default language.
 * @param language.prefix - The prefix the URL named. It must be one of the site's prefixes.
 * @param language.prefixes - The site's prefixes, read at build.
 * @returns The answer. It is a 200 with the schema, a 404, a 405 for another method, or a 502 when the read failed.
 */
export const schemaResponse = async (rawId: string, getSchema: (id: string) => Promise<SchemaData | typeof MISSING | undefined>, method = 'GET', language?: { prefix: string, prefixes: readonly string[] }): Promise<SchemaRouteResponse> => {
  const headers: Record<string, string> = { 'Cache-Control': 'no-store' }
  if (method !== 'GET') return { status: 405, headers: { Allow: 'GET', ...headers } }

  // A prefix the site has no language for is never read.
  if (language && sitePrefix(language.prefix, language.prefixes) === undefined) return { status: 404, headers }

  let id: string
  try {
    id = decodeURIComponent(rawId)
  } catch {
    return { status: 404, headers }
  }
  if (!parseSchemaId(id)) return { status: 404, headers }

  let schema: SchemaData | typeof MISSING | undefined
  try {
    schema = await getSchema(id)
  } catch {
    return { status: 502, headers }
  }

  // No clear has happened since this build, so the browser's built chunk stands.
  if (schema === undefined) return { status: 404, headers }

  // The header tells the browser that Drupal has no such schema. A host without this route answers 404 without it.
  if (schema === MISSING) return { status: 404, headers: { ...headers, 'X-Druxt-Schema': 'missing' } }

  return { status: 200, headers: { ...headers, 'Content-Type': 'application/json' }, body: JSON.stringify(schema) }
}
