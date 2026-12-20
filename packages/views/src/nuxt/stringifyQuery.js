/**
 * Writes a URL query string as Vue Router 3 does, but leaves `[` and `]`
 * readable, as Vue Router 4 does. A view's filter then shows in the address
 * bar as `?filter[difficulty]=easy`, not with the brackets as `%5B` and `%5D`.
 *
 * Nuxt copies the function into the app's router by its source, so it uses
 * nothing from outside itself.
 *
 * @param {object} [query] - The route query.
 * @return {string} The query string, with its leading `?`, or an empty string.
 */
export function stringifyQuery(query) {
  var encode = function (str) {
    return encodeURIComponent(str)
      .replace(/[!'()*]/g, function (c) {
        return '%' + c.charCodeAt(0).toString(16)
      })
      .replace(/%2C/g, ',')
      .replace(/%5B/g, '[')
      .replace(/%5D/g, ']')
  }
  var pairs = Object.keys(query || {})
    .map(function (key) {
      var value = query[key]
      if (value === undefined) return ''
      if (value === null) return encode(key)
      if (Array.isArray(value)) {
        return value
          .filter(function (item) {
            return item !== undefined
          })
          .map(function (item) {
            return item === null
              ? encode(key)
              : encode(key) + '=' + encode(item)
          })
          .join('&')
      }
      return encode(key) + '=' + encode(value)
    })
    .filter(function (pair) {
      return pair.length > 0
    })
  return pairs.length ? '?' + pairs.join('&') : ''
}
