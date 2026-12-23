// An extension for the Decoupled Drupal mock's server, used by `yarn example:mock`.
//
// The mock records each View's results without a query, so it has no answer
// for the recipes view filtered, paged or sorted. The build that recorded the
// views-recipes-difficulty overlay asked Drupal those queries and kept its
// answers in the overlay's oracle, and this answers them from there. They are
// Drupal's own answers, and test/.mock-overlays/README.md says how they were
// recorded. A query the oracle doesn't hold is left to the mock.
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'

// The address the build writes in place of the recorded site's.
const recordedOrigin = 'https://drupal.invalid'

// A sparse fieldset only narrows what Drupal sends, so a query is looked up
// without one, as views-without-fields.mjs answers a View with no other query.
const lookup = (url) => {
  const params = [...url.searchParams].filter(
    ([key]) => !key.startsWith('fields['),
  )
  return params.length
    ? `${url.pathname}?${params
        .map(([key, value]) => `${key}=${value}`)
        .sort()
        .join('&')}`
    : undefined
}

const oracle = JSON.parse(
  gunzipSync(
    readFileSync(
      new URL(
        '../.mock-overlays/oracle/views-recipes-difficulty.json.gz',
        import.meta.url,
      ),
    ),
  ),
)
const recorded = new Map(
  oracle
    .filter(({ request }) => request.includes('/jsonapi/views/recipes/'))
    .map((entry) => [lookup(new URL(entry.request, recordedOrigin)), entry])
    .filter(([key]) => key),
)

export default {
  name: 'recorded-views-queries',
  answer: (request, next) => {
    const url = new URL(request.url)
    const entry = request.method === 'GET' && recorded.get(lookup(url))
    if (!entry) return next()

    const body = JSON.parse(
      JSON.stringify(entry.body).split(recordedOrigin).join(url.origin),
    )
    return { status: entry.status, headers: entry.headers, body }
  },
}
