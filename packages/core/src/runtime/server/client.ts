import type { H3Event } from 'h3'
import { clientOptions } from '@druxt/client'
import type { DruxtClient, DruxtConfig, DruxtFetch } from '@druxt/client'
import { useRuntimeConfig } from '#imports'
import { languages } from '#druxt/languages'
import type { DruxtPrivateConfig, DruxtServerAuthConfig } from '../types'
import { siteLanguages } from '../utils/client-options'
import { serverAuthConfig, serverClients, signedInClient } from './signIn'

/**
 * The server clients' options, from the public config.
 *
 * In development, a read that Drupal omits resources from warns once per resource type. The schema hold, the date
 * format hold and config reads all run through these clients.
 *
 * @param config - The public `druxt` config.
 */
const serverOptions = (config: unknown) => {
  const options = clientOptions(config as DruxtConfig)
  options.warnOmitted ??= import.meta.dev
  // Each langcode's URL prefix, as the build read them, and the site's default language. The app's client has the
  // same.
  return Object.assign(options, siteLanguages(languages, config as DruxtConfig))
}

/**
 * Gets the client a server route talks to Drupal with.
 *
 * It signs in as the build Consumer when one is named, by the `NUXT_DRUXT_BUILD_AUTH_*` variables or by the
 * `DRUXT_BUILD_*` variables present at runtime. The server can then read what a visitor cannot, such as restricted
 * display configuration.
 *
 * The client goes direct to Drupal, with no server cache. A route that holds what it generates decides its own
 * lifetime.
 *
 * @param event - The request, used only for its runtime config. Without one, the process config is used.
 * @param signal - Aborts the client's requests, its sign-in among them. The client is then the caller's own, so no other
 * caller's requests end with it.
 */
export const useDruxtServerClient = (event?: H3Event, signal?: AbortSignal): Promise<DruxtClient> => {
  const config = useRuntimeConfig(event)
  const options = serverOptions(config.public.druxt)
  const auth: DruxtServerAuthConfig = (config.druxt as Partial<DruxtPrivateConfig> | undefined)?.build?.auth || {}
  if (!signal) return signedInClient(serverClients, options.baseUrl, options, serverAuthConfig(auth))
  const fetch: DruxtFetch = (input, init) => globalThis.fetch(input, { ...init, signal })
  return signedInClient(new Map(), options.baseUrl, { ...options, fetch }, serverAuthConfig(auth))
}

/**
 * Gets the client a server route reads Drupal with as a visitor would, with no credentials.
 *
 * It signs in as nobody. It still sends `druxt.headers`, as a visitor's browser does: those are a client option.
 *
 * It is used when the build's sign-in has failed, for example. Like `useDruxtServerClient()`, it goes direct to
 * Drupal, with no server cache.
 *
 * @param event - The request, used only for its runtime config. Without one, the process config is used.
 */
export const useDruxtAnonymousClient = (event?: H3Event): Promise<DruxtClient> => {
  const options = serverOptions(useRuntimeConfig(event).public.druxt)
  return signedInClient(serverClients, options.baseUrl, options, {})
}
