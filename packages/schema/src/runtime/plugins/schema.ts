import { defineNuxtPlugin, useNuxtApp, useRequestEvent, useState } from '#app'
import { useDruxtSettings } from '@druxt/core/settings'
import { registerDruxtStore } from '@druxt/core/registry'
import { DRUXT_API_BASE } from '@druxt/core/routes'
import chunks, { excluded, localized } from '#build/druxt/schemas.mjs'
import { MISSING } from '../missing'
import { createSchemaService } from '../service'
import { refreshOff } from '../utils/refresh'
import { useDruxtSchemaStore } from '../store'
import type { DruxtSchemaService, Schema } from '../types'

registerDruxtStore('druxtSchema', useDruxtSchemaStore)

/** Tells whether the schema route's answer is a schema: an object with an id and a list of fields. */
const isSchema = (data: unknown): data is Schema =>
  typeof data === 'object' && data !== null && typeof (data as Schema).id === 'string' && Array.isArray((data as Schema).fields)

/**
 * Provides `$druxtSchema`, whose `import(id)` gets a schema.
 *
 * With refresh on, the site's own schema route is asked first, through the global `$fetch`. In the server render that
 * is Nitro's in-process fetch. In the browser it is a request to the same origin.
 *
 * A 200 from the route counts only when its body is a schema. The built chunk is used for any other answer but the
 * route's own mark of a display Drupal no longer has.
 *
 * Nothing asks the route until the server has seen a Druxt cache clear for this build. The server tells the browser
 * of the clear through the payload. A host without the route, such as a static site, never sets that, and the built
 * chunks are used.
 */
export default defineNuxtPlugin({
  name: 'druxt-schema',
  async setup() {
    const settings = useDruxtSettings() as { schema?: { refresh?: boolean } }

    // The clear count of this build, which is 0 until the first clear. It is read on the server, and carried to the
    // browser.
    const epoch = useState<number>('druxt:schema:epoch', () => 0)
    if (import.meta.server && !refreshOff(settings.schema?.refresh)) {
      const read = useRequestEvent()?.context.druxtSchemaEpoch
      try {
        if (read) epoch.value = await read()
      } catch {
        // A storage failure leaves the epoch at 0, so the render uses the built chunks instead of failing.
      }
    }

    // Asks the schema route for a regenerated schema. Any failure gives undefined, so the built chunk is used.
    // The route with no prefix is the language served with none. The default language is asked under its own prefix,
    // which is empty on most sites.
    const nuxtApp = useNuxtApp()
    const defaultPrefix = (): string | undefined => nuxtApp.$druxt?.urlPrefix?.()
    const refreshed = async (id: string, prefix?: string): Promise<Schema | typeof MISSING | undefined> => {
      if (refreshOff(settings.schema?.refresh) || !epoch.value) return undefined
      try {
        const path = [prefix ?? defaultPrefix() ?? '', id].filter(Boolean).map((part) => encodeURIComponent(part!)).join('/')
        const res = await $fetch.raw<Schema>(`${DRUXT_API_BASE}/schema/${path}`, { ignoreResponseError: true })
        // A host or a CDN that answers the path itself can give its own page with a 200. Only a schema is taken, and
        // anything else leaves the built chunk in use.
        if (res.ok) return isSchema(res._data) ? res._data : undefined

        // In development, a wrong Consumer or an unreachable Drupal is warned about, so it does not fail silently.
        if (import.meta.dev && res.status === 502) console.warn(`Druxt schema ${id} could not be regenerated on the server, so the built schema is used. See the server log.`)
        return res.headers.get('X-Druxt-Schema') === 'missing' ? MISSING : undefined
      } catch {
        return undefined
      }
    }

    const druxtSchema: DruxtSchemaService = createSchemaService({ chunks, localized, excluded, defaultPrefix, refreshed })
    return { provide: { druxtSchema } }
  },
})

declare module '#app' {
  interface NuxtApp {
    $druxtSchema: DruxtSchemaService
  }
}

declare module 'vue' {
  interface ComponentCustomProperties {
    $druxtSchema: DruxtSchemaService
  }
}
