import type { Nuxt } from '@nuxt/schema'
import { normalEndpoint, trimEndSlashes } from '../routes'

/** The backend a read of the decoupled settings asks. */
interface SettingsBackend {
  baseUrl: string
  endpoint?: string
}

// The backends whose decoupled settings did not answer in time, for each build whose modules are being set up. A build
// has an entry only while that lasts.
const settingUp = new WeakMap<object, Set<string>>()

const keyOf = ({ baseUrl, endpoint }: SettingsBackend): string => JSON.stringify([trimEndSlashes(baseUrl), normalEndpoint(endpoint)])

/**
 * Starts a build's record of the decoupled settings reads that timed out. It ends at `modules:done`.
 *
 * While the modules are set up, one read that Drupal leaves unanswered is enough: the next would wait as long again. A
 * read after that, such as the static build's copy of the logo and favicon, asks Drupal afresh, because Drupal may have
 * recovered by then.
 *
 * @param nuxt - The build's Nuxt.
 */
export const recordSettingsTimeouts = (nuxt: Pick<Nuxt, 'hook'>): void => {
  settingUp.set(nuxt, new Set())
  nuxt.hook('modules:done', () => { settingUp.delete(nuxt) })
}

/**
 * Records that Drupal did not answer for its decoupled settings in time. It does nothing once the modules are set up.
 *
 * @param nuxt - The build's Nuxt, or nothing outside a build.
 * @param backend - The options that name the backend.
 */
export const settingsTimedOut = (nuxt: object | null | undefined, backend: SettingsBackend): void => {
  if (nuxt) settingUp.get(nuxt)?.add(keyOf(backend))
}

/**
 * Whether a read of the decoupled settings has timed out while this build's modules are set up.
 *
 * The record is for the backend, whichever Consumer the read named.
 *
 * @param nuxt - The build's Nuxt, or nothing outside a build.
 * @param backend - The options that name the backend.
 */
export const haveSettingsTimedOut = (nuxt: object | null | undefined, backend: SettingsBackend): boolean =>
  !!nuxt && !!settingUp.get(nuxt)?.has(keyOf(backend))
