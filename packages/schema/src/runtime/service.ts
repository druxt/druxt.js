import { ownValue } from '@druxt/core/routes'
import type { DruxtSchemaService, Schema } from './types'
import { MISSING } from './missing'

/** What `createSchemaService()` takes. */
export interface SchemaServiceOptions {
  /** The built schemas. Each is one lazy chunk. */
  chunks: Record<string, () => Promise<Schema>>

  /**
   * Each other language's built schemas, by prefix, where Drupal translates the config. The rest are in `chunks`. The
   * empty prefix is a language served with no prefix, when the default language has one.
   */
  localized?: Record<string, Record<string, () => Promise<Schema>>>

  /** The ids of the displays that Drupal has but the build's `druxt.schema.filter` excluded. */
  excluded?: readonly string[]

  /**
   * Gives the URL prefix of the site's default language, which is the language of a request for no prefix.
   *
   * It can be another language than the build's default, as `defaultLangcode` can be set when the site starts. Its
   * schema is then the language's own in `localized`. Unset, no prefix gives the built schemas in `chunks`.
   */
  defaultPrefix?: () => string | undefined

  /**
   * Gets a schema regenerated since the last cache clear.
   *
   * It resolves to MISSING when Drupal has none, and to undefined when the built chunk is to be used.
   */
  refreshed: (id: string, prefix?: string) => Promise<Schema | typeof MISSING | undefined>
}

/**
 * Creates the `$druxtSchema` service, which gets a schema by id.
 *
 * It gives the regenerated schema where there is one, and the built schema otherwise. When Drupal has no display for
 * the mode, or the mode's schema fails to load, it falls back to the `default` mode.
 *
 * When neither Drupal nor the build has the display, `import()` throws an error with `absent` and the code
 * `DRUXT_SCHEMA_MISSING`. A load that failed, with no `default` mode to give, throws its own error, with neither.
 *
 * A display that the build's filter excluded is not missing. For it, `import()` throws an error with `excluded` and
 * the `id`, and never falls back.
 *
 * @param options - The built chunks, the excluded ids and the refresh.
 * @returns The service.
 */
export const createSchemaService = ({ chunks, localized = {}, excluded = [], defaultPrefix, refreshed }: SchemaServiceOptions): DruxtSchemaService => {
  // The error for a schema that does not exist, as opposed to one that failed to load. It has the code 1.x gave it.
  const absent = (id: string) => Object.assign(new Error(`No Druxt schema: ${id}`), { absent: true, code: 'DRUXT_SCHEMA_MISSING' })

  const filtered = new Set(excluded)

  // The error for a display that Drupal has, but that the filter left out of the build.
  const excludedError = (id: string) => Object.assign(new Error(`Druxt schema excluded by druxt.schema.filter: ${id}`), { excluded: true, id })

  const load = async (id: string, prefix?: string): Promise<Schema> => {
    if (filtered.has(id)) throw excludedError(id)
    const schema = await refreshed(id, prefix)
    if (schema === MISSING) throw absent(id)
    if (schema) return schema

    // Use the language's own schema where Drupal translates its config, and the default language's otherwise. A
    // language's own chunk that fails to load gives the default language's, as 0.26.0 kept the built schema when its
    // labels failed to load.
    //
    // An id and a prefix are a site's data, and either can be named after a member every object inherits, such as
    // `constructor`. So a chunk is one the build has under that very key.
    // No prefix is the default language's, which has chunks of its own when it isn't the default the build had. The
    // empty prefix is the language served with none, which has some only when the build's default has a prefix.
    const language = prefix ?? defaultPrefix?.()
    const own = language !== undefined ? ownValue(ownValue(localized, language), id) : undefined
    const chunk = ownValue(chunks, id)
    if (own) {
      try {
        return await own()
      } catch (error) {
        if (!chunk) throw error
      }
    }
    if (!chunk) throw absent(id)
    return chunk()
  }

  return {
    async import(id: string, prefix?: string): Promise<Schema> {
      try {
        return await load(id, prefix)
      } catch (err) {
        const parts = id.split('--')
        if ((err as { excluded?: boolean }).excluded || parts[parts.length - 2] === 'default') throw err
        parts[parts.length - 2] = 'default'
        try {
          return await load(parts.join('--'), prefix)
        } catch (fallback) {
          // A load that failed is the error, so its caller can tell it from a schema that does not exist.
          if (!(err as { absent?: boolean }).absent) throw err
          // Neither schema exists, so the error names the one that was asked for.
          throw (fallback as { absent?: boolean }).absent ? absent(id) : fallback
        }
      }
    },
  }
}
