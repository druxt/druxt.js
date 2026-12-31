type Plain = Record<string, unknown>
const isPlain = (value: unknown): value is Plain => !!value && typeof value === 'object' && !Array.isArray(value)

/**
 * Moves a 1.x site's `druxt.axios` out of its `druxt` options. The options are changed in place.
 *
 * - `axios.headers` joins `headers`. When both name a header, the site's own `headers` win.
 * - Every other `axios` key is dropped, because 2.x has no Axios instance.
 *
 * A second call finds nothing to move.
 *
 * @param druxt - The site's `druxt` options, or the copy of them in the public runtime config.
 * @returns The build warnings, one for each `axios` key. No warning has a header's value in it.
 */
export const moveLegacyAxios = (druxt: Plain | undefined): string[] => {
  if (!druxt || !('axios' in druxt)) return []
  const axios = druxt.axios
  delete druxt.axios

  // An `axios` that is not an object has no keys to name, so it gets one warning.
  if (!isPlain(axios)) return ['druxt.axios is 1.x, and ignored, as 2.x has no Axios instance. On 2.x, remove it, and set request headers in druxt.headers.']
  const warnings: string[] = []
  const { headers, ...rest } = axios
  if (isPlain(headers)) {
    // A header's name is the same in any case, and the client sends the last one it is given.
    const site = isPlain(druxt.headers) ? druxt.headers : {}
    const named = new Set(Object.keys(site).map((name) => name.toLowerCase()))
    druxt.headers = { ...Object.fromEntries(Object.entries(headers).filter(([name]) => !named.has(name.toLowerCase()))), ...site }
    warnings.push('druxt.axios.headers is 1.x, and deprecated: compat sends its headers as druxt.headers, where a header druxt.headers names already wins. On 2.x, move them to druxt.headers.')
  } else if (headers !== undefined) {
    // Headers that are not an object cannot be moved. They are warned about as an ignored key.
    rest.headers = headers
  }
  for (const key of Object.keys(rest)) {
    warnings.push(`druxt.axios.${key} is 1.x, and ignored, as 2.x sends requests with the Fetch API and has no Axios instance. On 2.x, remove it.`)
  }
  return warnings
}
