// The example backend shows its date formats' patterns only to a user who may read the configuration, and has no
// build Consumer to sign in with. This gives each format the id and pattern such a credentialed read sees, so
// test/standalone/shared.test.ts can show the server's read reaching the render.
const PATTERNS: Record<string, [string, string]> = {
  'Default medium date': ['medium', 'D, m/d/Y - H:i'],
  'Default long date': ['long', 'l, F j, Y - H:i'],
}

export default defineNitroPlugin(() => {
  const original = globalThis.fetch
  globalThis.fetch = async (input, init) => {
    const response = await original(input, init)
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    if (!/\/jsonapi\/date_format\/date_format(?:\?|$)/.test(url) || !response.ok) return response
    const document = await response.json() as { data: Array<{ attributes: Record<string, unknown> }> }
    for (const { attributes } of document.data) {
      const known = PATTERNS[String(attributes.label)]
      if (known) Object.assign(attributes, { drupal_internal__id: known[0], pattern: known[1] })
    }
    return new Response(JSON.stringify(document), { status: response.status, headers: response.headers })
  }
})
