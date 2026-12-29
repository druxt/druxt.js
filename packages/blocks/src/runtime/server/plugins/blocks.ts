import { createHash } from 'node:crypto'
import { createError, getRequestHeader, setResponseHeader, setResponseStatus } from 'h3'
import type { H3Event } from 'h3'
import { defineNitroPlugin, useStorage } from 'nitropack/runtime'
import { useRuntimeConfig } from '#imports'
import { blocks, themes } from '#druxt/blocks'
import { languages } from '#druxt/languages'
import type { DruxtClient } from '@druxt/client'
import { createDruxtConfigHold, druxtSettingsFrom, useDruxtAnonymousClient, useDruxtServerClient } from '@druxt/core/server'
import type { DruxtConfigHold } from '@druxt/core/server'
import { DRUXT_E08001 } from '../../errors'
import type { DruxtBlockPlacement, DruxtBlocksSettings, DruxtHeldPlacement } from '../../types'
import { placementPrefix, readPlacements } from '../placements'

// The site's prefixes, and the prefix of each langcode. They come from core's read of the languages at build, which
// every module shares.
const prefixes = languages.map((language) => language.prefix).filter(Boolean)
const langcodes = Object.fromEntries(languages.map((language) => [language.langcode, language.prefix]))

/** The block placements the process holds, by `<theme>:<language>`. `-` stands for no language. */
type PlacementHold = DruxtConfigHold<DruxtBlockPlacement[]>

// A process has one hold. The runtime config gives one `baseUrl`, and the storage keys carry the build's id.
let hold: PlacementHold | undefined

/**
 * How long a failed sign-in stands, in seconds.
 *
 * The anonymous read that takes its place is held that long. Then the sign-in is tried again.
 */
export const SIGN_IN_RETRY = 60

/**
 * Gets the key the placements are held under, for a theme and the name of a language in a path.
 *
 * A language is named by its prefix. One served with no prefix is named by its langcode, because no prefix would ask
 * for the default language, which can be another one.
 *
 * @param theme - The theme, such as `umami`.
 * @param name - `-` for the default language, a prefix, or a langcode.
 * @returns The key. Undefined for a theme or a language the build did not see, which is never read.
 */
export const placementKey = (theme: string, name = '-'): string | undefined => {
  const prefix = placementPrefix(name || '-', prefixes, langcodes)
  if (prefix === undefined || !themes.includes(theme)) return undefined
  return `${theme}:${prefix || name || '-'}`
}

/**
 * Gets the process's hold of placements. It is made on first use.
 *
 * - It reads through the server's client. The client signs in as the build does, when the build credentials are set.
 * - When the sign-in fails, it reads as an anonymous visitor. It holds that read for `SIGN_IN_RETRY` seconds, then
 *   signs in again.
 * - A read that Drupal refuses throws `DRUXT_E08001`, and is not held.
 *
 * @returns The hold.
 */
export const usePlacementHold = (): PlacementHold => {
  if (!hold) {
    const config = useRuntimeConfig()
    hold = createDruxtConfigHold<DruxtBlockPlacement[]>({
      storage: useStorage('druxt'),
      name: 'blocks',
      buildId: (config.app as { buildId?: string }).buildId || 'dev',
      failureMaxAge: SIGN_IN_RETRY,
      read: async (key) => {
        // The key is `<theme>:<language>`, and `-` stands for no language. The client gives a langcode its prefix, and
        // reads the default language when there is none.
        const at = key.lastIndexOf(':')
        const theme = key.slice(0, at)
        const language = key.slice(at + 1) === '-' ? '' : key.slice(at + 1)
        const settings = (await druxtSettingsFrom(config)).blocks as Partial<DruxtBlocksSettings> | undefined
        const keep = Array.isArray(settings?.query?.fields) ? settings.query.fields : []

        let client: DruxtClient
        try {
          client = await useDruxtServerClient()
        } catch {
          return { value: await readPlacements(await useDruxtAnonymousClient(), theme, language, keep), maxAge: SIGN_IN_RETRY }
        }
        return { value: await readPlacements(client, theme, language, keep) }
      },
    })
  }
  return hold
}

/** Makes a not-found error. It is thrown before any read. */
const notFound = (message: string) => createError({ statusCode: 404, statusMessage: 'Not Found', message })

/**
 * Gets a theme's placements for a language, from the hold.
 *
 * @param theme - The theme.
 * @param name - `-` for the default language, a prefix, or a langcode.
 * @returns The placements.
 * @throws A 404, with no read, for a theme or a language the build did not see.
 */
export const heldPlacements = async (theme: string, name?: string): Promise<DruxtBlockPlacement[]> => {
  if (!theme) throw new TypeError('[druxt] heldPlacements() needs a theme, such as \'umami\'.')
  const key = placementKey(theme, name)
  if (!key) throw notFound(`No block placements for the theme '${theme}'${name && name !== '-' ? ` in '${name}'` : ''}.`)
  return usePlacementHold().get(key)
}

/**
 * Gets one placement for a language, by its machine name or uuid, with its theme.
 *
 * It comes from the placements held for its theme.
 *
 * @param block - The placement's machine name, such as `umami_branding`, or its uuid.
 * @param name - `-` for the default language, a prefix, or a langcode.
 * @returns The theme and the placement.
 * @throws A 404, with no read, for a placement or a language the build did not see. Also a 404 when the theme's held
 * placements do not have the placement.
 */
export const heldPlacement = async (block: string, name?: string): Promise<DruxtHeldPlacement> => {
  const theme = Object.hasOwn(blocks, block) ? blocks[block] : undefined
  const key = theme ? placementKey(theme, name) : undefined
  if (!theme || !key) throw notFound(`No block placement '${block}'${name && name !== '-' ? ` in '${name}'` : ''}.`)

  const placement = (await usePlacementHold().get(key)).find((held) => held.id === block || held.attributes.drupal_internal__id === block)
  if (!placement) throw notFound(`No block placement '${block}'.`)
  return { theme, placement }
}

/**
 * Answers a route with held placements.
 *
 * - A 404 from the read is passed on as it is.
 * - Any other failed read is a 502. For a refusal, the 502 names the permissions.
 * - Otherwise the body is sent with `Cache-Control: no-cache` and its ETag. A request that has that ETag gets a 304.
 *
 * @param event - The request.
 * @param read - Reads the body from the hold.
 * @returns The body, or an empty string with a 304.
 */
export const answerHeld = async <T>(event: H3Event, read: () => Promise<T>): Promise<T | ''> => {
  let body: T
  try {
    body = await read()
  } catch (error) {
    // A not-found is the answer to the request itself. It was thrown before any read.
    if ((error as { statusCode?: number }).statusCode === 404) throw error

    const message = (error as Error)?.message || ''

    // A refusal names the permissions to grant, which is no secret. The message is sent in the error's data, because
    // h3 sends no message. Any other failure says nothing about the backend.
    if (message.startsWith(DRUXT_E08001)) throw createError({ statusCode: 502, statusMessage: 'Bad Gateway', message, data: { code: DRUXT_E08001, message } })
    throw createError({ statusCode: 502, statusMessage: 'Bad Gateway' })
  }

  const etag = `"${createHash('sha1').update(JSON.stringify(body)).digest('base64url')}"`
  setResponseHeader(event, 'Cache-Control', 'no-cache')
  setResponseHeader(event, 'ETag', etag)
  if (getRequestHeader(event, 'if-none-match') === etag) {
    setResponseStatus(event, 304)
    return ''
  }
  return body
}

// The Nitro plugin. It clears the held placements with the Druxt caches, and it gives a server render the placements
// through the request's context.
export default defineNitroPlugin((nitroApp) => {
  nitroApp.hooks.hook('druxt:cache:clear', () => usePlacementHold().clear())
  nitroApp.hooks.hook('request', (event) => {
    event.context.druxtBlocks = (theme, lang) => heldPlacements(theme, lang)
    event.context.druxtBlock = (block, lang) => heldPlacement(block, lang)
  })
})
