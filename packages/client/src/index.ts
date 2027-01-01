// The client.
export { DruxtClient } from './client'

// Auth: OAuth against Drupal's Simple OAuth.
export {
  DruxtAuth,
  KEYS as AUTH_STORAGE_KEYS,
  createPkce,
  memoryStorage,
} from './auth'
export type { TokenResponse, UserInfo } from './auth'

// Errors, and the resources Drupal omitted from a response.
export { DruxtPermissionsError, failureSummary, isSuperseded, reasonPhrase } from './errors'
export type { DruxtSupersededError } from './errors'
export { omittedResources } from './omitted'
export type { DruxtOmitted } from './omitted'

// Types: the options, the JSON:API shapes, and requests and responses.
export type * from './types'

// Site config: the module settings, and the client options and connections read from them.
export {
  DRUXT_CLIENT_KEYS,
  clientOptions,
  connectionsFrom,
  mergeDeep,
  resolveDruxtSettings,
} from './settings'
export type { DruxtConfig, DruxtSettings } from './settings'

// URL helpers: slash trimming, and the endpoint's one spelling.
export { normalEndpoint, trimEndSlashes, trimStartSlashes } from './paths'

// A URL as it is logged or shown, with no user name or password.
export { shownError, shownMessage, shownUrl } from './shownUrl'

// Maps keyed by a site's data: an own read, and the keys a map can keep a value under.
export { isMapKey, ownValue } from './keys'

// Languages: the conversions between a langcode, its URL prefix and a path.
export {
  decodePrefix,
  encodePrefix,
  langcodeOf,
  pathPrefix,
  servedLangcode,
  prefixOf,
  prefixPath,
  prefixSpellings,
  samePrefix,
  underPrefix,
  withoutPrefix,
} from './languages'
export type { DruxtLanguageOptions } from './languages'

// The JSON:API index cache.
export { JsonApiIndexCache } from './jsonApiIndex'
export type { FetchedIndex } from './jsonApiIndex'

// How long a response may be cached, and whether a request carries credentials.
export { headersHaveCredentials, lifetimeLeft, parseCacheLifetime, rememberLifetime } from './cacheHeaders'

// The server cache.
export {
  MAX_VARIANTS,
  byteSize,
  cachedRequest,
  clearHttpCache,
  derive,
  dumpHttpCache,
  forgetHttpCache,
  hasCredentials,
  httpCacheGeneration,
  httpCacheRuntime,
  lifetimeOf,
} from './httpCache'
export type { HttpCacheEntry, HttpCacheHeaders, HttpCacheOptions, HttpCacheRequest, HttpCacheResponse } from './httpCache'

// Deprecations: the record a package keeps of each one, and the warning it prints.
export { createDeprecator, deprecationId, deprecationUrl, deprecationWarning, isDeprecationCode } from './deprecations'
export type { DruxtDeprecation, DruxtDeprecationKind, DruxtDeprecationMode } from './deprecations'
