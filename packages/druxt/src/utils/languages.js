import consola from 'consola'
import { DrupalJsonApiParams } from 'drupal-jsonapi-params'

const languageType = 'configurable_language--configurable_language'

// How long each request of the read waits for Drupal, in milliseconds. A Drupal
// that accepts a connection and never answers would hold the build forever. It
// is long enough for a Drupal with cold caches.
const timeout = 30000

// One read per build, by backend and endpoint, as the Druxt and router modules
// each read the languages. A build is known by its Nuxt instance. A new build
// reads again.
const builds = new WeakMap()

/**
 * Drupal's languages and the URL prefix Drupal serves each one under, read at
 * build.
 *
 * Drupal keeps the prefixes in `language.negotiation`, which no JSON:API
 * resource holds, so they are read from Drupal's own answers:
 *
 * - An unprefixed request is answered in the default language, which Drupal
 *   names in its `Content-Language` header,
 *   and the index's `self` link carries that language's prefix, empty when it
 *   has none.
 * - A language's configured prefix comes from decoupled settings, when the
 *   Decoupled Settings module publishes
 *   `language.negotiation` to a visitor. That's the one way to read a prefix
 *   that is neither the langcode nor the default language's.
 * - Any other language is asked for under its langcode, and Drupal answers with
 *   its index at that prefix when the
 *   langcode is its prefix.
 *
 * A language whose prefix can't be read is taken to be served under its
 * langcode, with a warning. A failed or slow read of decoupled settings, or of
 * a language's own index, keeps the languages and falls back that way. When the
 * JSON:API index or the language list can't be read, or takes more than 30
 * seconds, no languages are returned.
 *
 * The `prefixes` option overrides what is read, language by language. A
 * language it names is not asked for, a language only it names is added, and it
 * is used alone when Drupal can't be reached.
 *
 * @example @lang js
 * const languages = await getLanguages(druxt, { endpoint: '/jsonapi' })
 * // [
 * //   { langcode: 'en', prefix: '', default: true },
 * //   { langcode: 'es', prefix: 'es' },
 * // ]
 *
 * @param {DruxtClient} druxt - A Druxt client, without the API proxy.
 * @param {object} [options] - The options.
 * @param {string} [options.endpoint=/jsonapi] - The JSON:API endpoint.
 * @param {object} [options.build] - The build reading them, such as a Nuxt module's `this.nuxt`. Its modules share
 *   one read and its warnings show once. Without it, each call reads again.
 * @param {object} [options.prefixes] - The URL prefixes to use whatever Drupal gives, by langcode, such as
 *   `{ es: 'spanish' }`.
 *
 * @returns {Promise<object[]>} Each language's `langcode` and `prefix`, and `default` on the default language. Without
 *   `und` and `zxx`.
 */
export const getLanguages = (
  druxt,
  { endpoint = '/jsonapi', build, prefixes } = {},
) => {
  const given = Object.fromEntries(
    Object.entries(prefixes || {}).filter(
      ([, prefix]) => typeof prefix === 'string',
    ),
  )
  if (!build)
    return readLanguages(druxt, endpoint, new Set(), given).then((languages) =>
      withGiven(languages, given),
    )
  if (!builds.has(build))
    builds.set(build, { reads: new Map(), warned: new Set() })
  const { reads, warned } = builds.get(build)
  // A read leaves out the languages its caller gives, so callers share one only
  // when they give the same prefixes.
  const key = JSON.stringify([
    druxt.options.baseUrl,
    endpoint,
    Object.entries(given).sort(),
  ])
  if (!reads.has(key)) {
    const read = readLanguages(druxt, endpoint, warned, given)
    reads.set(key, read)
    read.catch(() => reads.delete(key))
  }
  // Without prefixes to apply, each caller in the build that gives none gets
  // the one list.
  return Object.keys(given).length
    ? reads.get(key).then((languages) => withGiven(languages, given))
    : reads.get(key)
}

// The languages with the prefixes the options give: each one's own replaced,
// and a language only they name added.
const withGiven = (languages, given) => [
  ...languages.map((language) =>
    Object.prototype.hasOwnProperty.call(given, language.langcode)
      ? { ...language, prefix: given[language.langcode] }
      : language,
  ),
  ...Object.keys(given)
    .filter(
      (langcode) =>
        !languages.some((language) => language.langcode === langcode),
    )
    .map((langcode) => ({ langcode, prefix: given[langcode] })),
]

const readLanguages = async (druxt, endpoint, warned, given = {}) => {
  const baseUrl = druxt.options.baseUrl
  // Each warning once in a build.
  const warnOnce = (message) => {
    if (warned.has(message)) return
    warned.add(message)
    consola.warn(`[druxt] ${message}`)
  }

  // A link's path and query on the base URL. Drupal builds its links on the
  // scheme and host it saw, which behind TLS or a proxy is not the base URL, so
  // a link is cut by path.
  const basePath = new URL(`${baseUrl}/`).pathname
  const pathOf = (href) => {
    const url = new URL(href, `${baseUrl}/`)
    return `${url.pathname.slice(basePath.length - 1)}${url.search}`
  }

  // Requests `path` and returns the language of Drupal's response, with the
  // path its index names itself at and the resource types it lists. Nothing,
  // for a failed request.
  const answer = async (path) => {
    try {
      const response = await druxt.axios.get(path, {
        timeout,
        validateStatus: () => true,
      })
      if (response.status < 200 || response.status >= 300) return {}
      const links = (response.data || {}).links || {}
      const href = (links.self || {}).href
      return {
        languages: (links[languageType] || {}).href,
        langcode: (response.headers || {})['content-language'] || undefined,
        self: href ? pathOf(href).split('?')[0] : undefined,
        types: Object.keys(links),
      }
    } catch (err) {
      return {}
    }
  }

  // The prefix of an index at `/<prefix><endpoint>`, or empty at the endpoint
  // itself. Any other path isn't trusted.
  const prefixOf = (self) => {
    if (!self || !self.endsWith(endpoint)) return undefined
    const prefix = self.slice(0, -endpoint.length)
    if (!prefix) return ''
    return /^\/[^/]+$/.test(prefix) ? prefix.slice(1) : undefined
  }

  // Without the language type in its index, the site has one language and no
  // prefixes.
  const unprefixed = await answer(endpoint)
  if (!unprefixed.types) {
    warnOnce(
      `Drupal's languages couldn't be read from ${baseUrl}${endpoint}, so each langcode is taken to be its URL prefix.`,
    )
    return []
  }
  if (!unprefixed.types.includes(languageType)) return []

  // The language list is read where the unprefixed index says it is, which was
  // just found to answer. The client's own collection request goes under the
  // default language's prefix. When the options set a default language and
  // leave its prefix out, that prefix is taken to be the langcode, which Drupal
  // needn't serve.
  let langcodes
  try {
    const query = new DrupalJsonApiParams()
      .addFields(languageType, ['drupal_internal__id'])
      .getQueryString()
    const pages = []
    const first = pathOf(unprefixed.languages)
    let url = `${first}${first.includes('?') ? '&' : '?'}${query}`
    while (url) {
      const { data } = await druxt.axios.get(url, { timeout })
      pages.push(data || {})
      const next = (((data || {}).links || {}).next || {}).href
      url = next && pathOf(next)
    }
    langcodes = pages
      .map((o) => o.data || [])
      .flat()
      .map((o) => ((o || {}).attributes || {}).drupal_internal__id)
      .filter((langcode) => langcode && !['und', 'zxx'].includes(langcode))
  } catch (err) {
    warnOnce(
      `Drupal's languages couldn't be read from ${baseUrl}${endpoint}, so each langcode is taken to be its URL prefix.`,
    )
    return []
  }

  // The prefixes Decoupled Settings publishes, when it does.
  let configured
  try {
    const response = await druxt.axios.get(`${endpoint}/decoupled/settings`, {
      timeout,
      validateStatus: () => true,
    })
    const settings =
      response.status === 200
        ? (((response.data || {}).data || {}).attributes || {}).settings || {}
        : {}
    const prefixes = ((settings['language.negotiation'] || {}).url || {})
      .prefixes
    if (prefixes && typeof prefixes === 'object') configured = prefixes
  } catch (err) {
    configured = undefined
  }

  // Whether Drupal answers at the prefix in the language. Drupal names the
  // language of each answer, and an index's own links can't be trusted: with a
  // default language that has no prefix, Drupal's Dynamic Page Cache gives
  // `/es/jsonapi` the links of `/jsonapi`. Without the header, the index's link
  // to itself decides.
  const answersIn = async (prefix, langcode) => {
    const answered = await answer(`/${prefix}${endpoint}`)
    if (answered.langcode) return answered.langcode === langcode
    return prefixOf(answered.self) === prefix
  }

  // The default language has a prefix of its own when Drupal answers there in
  // it, and none otherwise.
  const defaultLangcode = unprefixed.langcode
  const named = prefixOf(unprefixed.self)
  const defaultPrefix = defaultLangcode
    ? named && (await answersIn(named, defaultLangcode))
      ? named
      : ''
    : undefined

  const prefixes = await Promise.all(
    langcodes.map(async (langcode) => {
      // A prefix the options give is used as it is, so Drupal isn't asked for
      // it.
      if (Object.prototype.hasOwnProperty.call(given, langcode))
        return given[langcode]
      if (configured && typeof configured[langcode] === 'string')
        return configured[langcode]
      if (langcode === defaultLangcode && defaultPrefix !== undefined)
        return defaultPrefix
      if (await answersIn(langcode, langcode)) return langcode
      warnOnce(
        `The URL prefix of the language '${langcode}' on ${baseUrl} couldn't be read, so '/${langcode}' is assumed. Set it in the \`prefixes\` option if Drupal serves it under another prefix.`,
      )
      return langcode
    }),
  )

  return langcodes.map((langcode, index) => ({
    langcode,
    prefix: prefixes[index],
    ...(langcode === defaultLangcode ? { default: true } : {}),
  }))
}
