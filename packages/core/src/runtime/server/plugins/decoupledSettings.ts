import { defineNitroPlugin, useStorage } from 'nitropack/runtime'
import { useRuntimeConfig } from '#imports'
import { normalEndpoint } from '@druxt/client'
import type { DruxtDecoupledSettingsOptions } from '../../utils/decoupled-settings'
import { DRUXT_SETTINGS_ASSET_NAMES, DRUXT_SETTINGS_ASSETS_PATH, druxtSettingsFromDecoupled } from '../../utils/decoupled-settings'
import { drupalSettingsStorageKey } from '../../utils/drupal-settings'
import type { DrupalSettingsTiers } from '../../utils/drupal-settings'
import { useDruxtServerClient } from '../client'
import { serverAuthConfig } from '../signIn'
import type { DruxtPrivateConfig } from '../../types'
import { DRUXT_SETTINGS_ASSETS_KEY, readDecoupledSettings, settingsConsumerId } from '../utils/decoupledSettings'
import { dropDrupalSettings, storeDrupalSettings, waitForSettings } from '../storage'
import { isPrerender } from '../utils/prerender'

// How long the pages of a prerender wait for the first read, in milliseconds.
const FIRST_READ_LIMIT = 30_000

/**
 * Reads Drupal's decoupled settings into Druxt's settings.
 *
 * It reads when the server starts, while `nuxt generate` builds the pages, and again on a Druxt cache clear. It never
 * reads on a request. The site's own config stays above what it stores.
 *
 * A prerender holds its pages until the first read ends, for 30 seconds at most, with the build's credentials or
 * without. After that the read is aborted, so it doesn't keep the build's process open. A page's file keeps what it was
 * rendered with, and Nitro doesn't wait for a plugin. A running server takes requests meanwhile.
 *
 * The `decoupled_settings` Drupal module is optional. Without it there is one info line, and the settings stay as the
 * site's config has them. A refused reader and a Drupal that does not answer are warnings. Nothing stops the server.
 *
 * When a later read finds no settings, or is refused, what an earlier read stored is dropped. When Drupal does not
 * answer, the last values stay. A logo or favicon stored on the asset route goes back to its URL on Drupal first when
 * this build serves no asset route, so a storage that outlives a restart never links a route that is gone.
 *
 * An object an earlier run published that `public` no longer names is taken out of the public tier before each read,
 * whether or not Drupal answers. So when the storage fails as the server starts, the next read does it.
 *
 * With `decoupledSettings` set to `false` as the server starts, it reads nothing, and drops what an earlier run stored.
 */
export default defineNitroPlugin(async (nitroApp) => {
  const config = useRuntimeConfig()
  const druxt = config.public.druxt as { baseUrl?: string, endpoint?: string, staticBuild?: boolean, staticFiles?: boolean, auth?: object, decoupledSettings?: DruxtDecoupledSettingsOptions | boolean } | undefined
  const options = typeof druxt?.decoupledSettings === 'object' ? druxt.decoupledSettings : {}
  const consumerId = settingsConsumerId(druxt, serverAuthConfig((config.druxt as Partial<DruxtPrivateConfig> | undefined)?.build?.auth || {}))
  // Each message is logged once, however many cache clears read again.
  const said = new Set<string>()
  const log = (level: 'info' | 'warn', message: string) => {
    if (said.has(message)) return
    said.add(message)
    console[level](`[druxt] ${message}`)
  }

  // Warns of a read that failed. In a prerender it says what the pages have in place of Drupal's values, once: a read
  // that fails after its time limit has been warned about already.
  const prerender = isPrerender()
  let late = false
  const failed = (message: string) => {
    if (!late) log('warn', prerender ? `${message.replace(/\.$/, '')}. A page rendered without them has the site name, logo, theme and regions that \`druxt.site\` sets.` : message)
  }

  // Drops what an earlier read stored: both tiers, then the files' URLs. Every read that stored set the files' key.
  // Without that key nothing in the tiers is this plugin's, and another fetcher's settings are left alone.
  const forget = (): Promise<void> => dropDrupalSettings('default', DRUXT_SETTINGS_ASSETS_KEY)

  // A build that sets the option can be started with the read off, as `NUXT_PUBLIC_DRUXT_DECOUPLED_SETTINGS=false` does.
  if (druxt?.decoupledSettings === false) {
    await forget().catch((error: unknown) => {
      log('warn', `The stored decoupled settings could not be dropped: ${(error as Error)?.message || error}`)
    })
    return
  }

  // A static build has no server for the asset route. With `static.files` the build copies the two files to the
  // route's paths. Without it, their URLs point at Drupal.
  const proxyAssets = options.assets !== false && (!druxt?.staticBuild || !!druxt.staticFiles)

  // Points a logo or favicon an earlier run stored on the asset route back at Drupal, from the files' URLs stored with
  // it. One with no URL is dropped. The other settings stay.
  const pointAssetsAtDrupal = async (): Promise<void> => {
    const storage = useStorage('druxt')
    const assets = await storage.getItem<Record<string, string>>(DRUXT_SETTINGS_ASSETS_KEY)
    if (!assets || typeof assets !== 'object' || !Object.keys(assets).length) return
    const stored = await storage.getItem<DrupalSettingsTiers>(drupalSettingsStorageKey('default'))
    const site = stored?.public?.site
    if (site && typeof site === 'object') {
      const next: Record<string, unknown> = { ...site }
      for (const name of DRUXT_SETTINGS_ASSET_NAMES) {
        const value = next[name]
        if (typeof value !== 'string' || !value.startsWith(`${DRUXT_SETTINGS_ASSETS_PATH}/`)) continue
        const url = Object.hasOwn(assets, name) ? assets[name] : undefined
        if (typeof url === 'string' && url) next[name] = url
        else delete next[name]
      }
      await storeDrupalSettings('default', { public: { ...stored!.public, site: next } })
    }
    // The key stays, so the tiers are still known to be this plugin's.
    await storage.setItem(DRUXT_SETTINGS_ASSETS_KEY, {})
  }

  // Takes out of the public tier each object an earlier run published that `public` no longer names. An answer
  // from Drupal would do it too, and Drupal may not answer.
  const dropWithdrawn = async (): Promise<void> => {
    const storage = useStorage('druxt')
    if ((await storage.getItem(DRUXT_SETTINGS_ASSETS_KEY)) === null) return
    const stored = await storage.getItem<DrupalSettingsTiers>(drupalSettingsStorageKey('default'))
    const { decoupled, ...rest } = (stored?.public || {}) as { decoupled?: { settings?: Record<string, unknown> } }
    const published = Object.entries(decoupled?.settings || {})
    const kept = published.filter(([object]) => options.public?.includes(object))
    if (kept.length === published.length) return
    await storeDrupalSettings('default', { public: { ...rest, ...(kept.length ? { decoupled: { settings: Object.fromEntries(kept) } } : {}) } })
  }

  // Brings what an earlier run stored in line with this build's options, before Drupal is asked. Each read does it, so a
  // storage that failed at one read is tried again at the next.
  const settle = async (): Promise<void> => {
    await dropWithdrawn().catch((error: unknown) => {
      log('warn', `The stored settings that are no longer published could not be dropped: ${(error as Error)?.message || error}`)
    })
    if (proxyAssets) return
    await pointAssetsAtDrupal().catch((error: unknown) => {
      log('warn', `The stored logo and favicon could not be pointed back at Drupal: ${(error as Error)?.message || error}`)
    })
  }

  const read = async (signal?: AbortSignal): Promise<void> => {
    await settle()
    try {
      const client = await useDruxtServerClient(undefined, signal)
      // The endpoint can be set at runtime, as it is typed. It is read in the one spelling the build writes.
      const answer = await readDecoupledSettings(client as never, { consumerId, endpoint: normalEndpoint(druxt?.endpoint) })
      if (answer.status !== 'read') {
        if (answer.status === 'missing') log('info', 'Drupal publishes no decoupled settings, so the site\'s settings come from nuxt.config alone. The decoupled_settings Drupal module publishes them. Set `druxt.decoupledSettings: false` to skip the read.')
        else if (answer.status === 'refused') failed('Drupal refused the reader the decoupled settings, so the site\'s settings come from nuxt.config alone. Grant the role of the build\'s credentials, or the anonymous role, the "read decoupled settings" permission.')
        else failed(`Drupal did not answer for the decoupled settings, so the settings stay as they were: ${answer.message || 'no answer'}`)
        // Drupal answered that there are none for this reader. What an earlier read stored is no longer the site's.
        if (answer.status !== 'unreachable') await forget()
        return
      }
      const tiers = druxtSettingsFromDecoupled(answer.document, { baseUrl: druxt?.baseUrl || '', proxyAssets, publish: options.public })
      const storage = useStorage('druxt')
      const assets = await storage.getItem(DRUXT_SETTINGS_ASSETS_KEY)
      await storage.setItem(DRUXT_SETTINGS_ASSETS_KEY, tiers.assets)
      try {
        await storeDrupalSettings('default', { public: tiers.public as Record<string, unknown>, server: tiers.server as Record<string, unknown> })
      } catch (error) {
        // The settings stay as they were, and so do the files they came with.
        await (assets === null ? storage.removeItem(DRUXT_SETTINGS_ASSETS_KEY) : storage.setItem(DRUXT_SETTINGS_ASSETS_KEY, assets))
        throw error
      }
    } catch (error) {
      failed(`The decoupled settings could not be read, so the settings stay as they were: ${(error as Error)?.message || error}`)
    }
  }

  // One read at a time. A read stores in several steps, and two that overlap could leave the settings of one with the
  // files of the other. A clear that arrives while a read runs is answered by one more read after it, so what is
  // stored is what the last read to ask Drupal found.
  let running: Promise<void> | undefined
  let next: Promise<void> | undefined
  const run = (job: () => Promise<void>): Promise<void> => {
    running = job().finally(() => { running = undefined })
    return running
  }
  const refresh = (): Promise<void> => {
    if (!running) return run(() => read())
    next ||= running.then(() => {
      next = undefined
      return refresh()
    })
    return next
  }

  // A request left open would hold the build's process until Drupal closed it, long after the pages are written.
  const limit = prerender ? new AbortController() : undefined
  const started = run(() => read(limit?.signal))
  waitForSettings(prerender ? started : undefined, FIRST_READ_LIMIT, () => {
    failed(`Drupal did not answer for the decoupled settings within ${FIRST_READ_LIMIT / 1000} seconds, so the build goes on without them.`)
    late = true
    limit?.abort()
  })
  // A Druxt cache clear reads them again, so a change in Drupal reaches the site without a restart. Nitro takes
  // requests while a plugin runs, so the hook is there before the first read ends.
  nitroApp.hooks.hook('druxt:cache:clear', refresh)
  await started
})
