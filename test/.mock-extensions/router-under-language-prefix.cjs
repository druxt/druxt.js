// An extension for the Decoupled Drupal mock's server, used by `yarn example:mock`.
//
// Drupal answers Decoupled Router under a language's URL prefix, as it does
// any route: `/es/router/translate-path?path=/es/recipes`. The mock answers
// the route without a prefix alone, so a router that asks under the prefix
// found no page in any language. This answers the prefixed route with what
// the mock gives for the same path without one.
//
// That is the answer Drupal gives when the path is in the prefix's language,
// which is every request the router sends. It is not Drupal's for a path in
// another language than the prefix: Drupal finds nothing for a Spanish prefix
// with an English alias, and this finds the page.
//
// Remove it when the mock answers the route under a prefix itself.
// `test/mockExtensions.test.js` fails when it does.
// CommonJS, so the test can load it: Jest here does not run an `.mjs` file. The
// mock's server imports either kind.
module.exports = {
  name: 'router-under-language-prefix',
  answer: (request, next) => {
    const answered = next()
    if (answered.status !== 404 || request.method !== 'GET' || !request.prefix || request.route !== '/router/translate-path') {
      return answered
    }

    const url = new URL(request.url)
    url.pathname = request.route
    return request.drupal.handle('GET', url.toString(), request.headers)
  },
}
