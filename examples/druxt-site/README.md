# DruxtSite Example

The DruxtSite module provides an out-of-the-box decoupled Druxt site experience for Nuxt.

This example is the 1.x druxt-site example on Nuxt 4, through `@druxt/compat`: its theme under `components/druxt`
and its example pages are the 1.x files, except the menu editing page. That one takes the menu's items through
`v-model`. The example demonstrates a full DruxtSite integration with the Druxt demonstration backend, including consolidated example pages
that were previously standalone projects. It is the proof that a 1.x site runs on 2.x with compat in place.

## Quick start

From the monorepo root, with the example backend running (see `examples/drupal`):

```bash
yarn install
yarn build          # build all packages
cd examples/druxt-site
DRUXT_BASE_URL=http://127.0.0.1:8888 npx nuxt dev --port 3004
```

Set `DRUXT_BASE_URL` to the URL that the backend prints as it starts. It is `http://127.0.0.1:8888`, or another port
when that one is taken.

Open the example at `http://localhost:3004`. The backend's OAuth consumer returns a visitor there after a sign-in, and
to no other address.

The four-page check against the 1.x suite is `test/standalone/compat-example.test.ts`.

## Example pages

| Page                           | Pattern                                                                                 | Backend required |
| ------------------------------ | --------------------------------------------------------------------------------------- | ---------------- |
| `/examples/debug`              | DruxtDebug component                                                                    | No               |
| `/examples/entity-queries`     | DruxtEntity query settings                                                              | Yes              |
| `/examples/entity-explorer`    | Interactive entity browser                                                              | Yes              |
| `/examples/entity-form`        | DruxtEntityForm                                                                         | Yes              |
| `/examples/menu-edit`          | DruxtMenu frontend editing                                                              | Yes              |
| `/examples/router-modes`       | DruxtRouter modes                                                                       | Yes              |
| `/examples/schema`             | DruxtSchemaMixin on custom data                                                         | Yes              |
| `/examples/wrappers`           | DruxtWrapper theming                                                                    | Yes              |
| `/examples/views`              | DruxtView default results slot versus template injection                                | Yes              |
| `/examples/custom-module`      | Custom module (`DruxtCardGrid`)                                                         | Yes              |
| `/examples/reactive-filtering` | Live ingredient-matching recipe search (computed re-rank + debounced free-text watcher) | Yes              |

## DruxtSite theme overrides

A few small wrapper components fix real gaps in the plain
`druxt-site` render, modeled on `sites/umami.demo.druxtjs.org`'s own
(much larger) theme and kept as minimal as each block needs:

- `components/druxt/site/Umami.vue` pins the region order. Drupal's
  block-placement API gives regions with no visual order (see
  `DruxtSite.vue`'s own docblock). Without
  this override, `page_title` and a couple of other regions render in
  whatever order the JSON:API happens to return, not the order a themed
  page would use. This wrapper renders the same regions in a fixed,
  sensible order instead, and adds the one bit of app-level chrome this
  example needs: a persistent link to `/examples`.
- `components/druxt/entity/taxonomy_term/Default.vue` supplies a missing
  display mode. The Umami demo
  content has no "default" view mode configured for `taxonomy_term`
  entities (recipe categories, tags), so `DruxtEntity` falls back to its
  "missing display settings" debug box wherever a term renders. The cause
  of the missing display config is not known, and it is not fixed here. It
  may be a real gap in the demo profile, since taxonomy terms aren't
  normally rendered as standalone pages. This wrapper is a minimal
  stand-in: it renders only the term's name.
- `components/druxt/block/SystemBrandingBlockUmami.vue` and
  `SearchFormBlockUmami.vue` provide the Umami theme's real logo and a
  plain `GET /en/search/node` form (Drupal core search, already enabled
  on this backend). Both work end to end.
- `components/druxt/block/SystemMessagesBlockUmami.vue`,
  `HelpBlockUmami.vue`, and `LocalTasksBlockUmami.vue` all
  render nothing on purpose. Drupal's session flash messages, admin help
  text for a route, and local-task tabs (`/node/X/edit`) don't have a
  clean decoupled-frontend equivalent. A themed no-op takes the place of
  a fake version of something this app can't do.

## Configuration

The backend URL is the `DRUXT_BASE_URL` environment variable. Without it, the example reads `http://127.0.0.1:8888`,
the port that `examples/drupal/.devtools/start` takes when it is free.

```bash
# In examples/druxt-site, with another backend
DRUXT_BASE_URL=https://cms.example.com npx nuxt dev --port 3004
```

The example is not a workspace of the repository, so `yarn dev` does not run in its directory. `npx nuxt dev` runs the
repository's Nuxt.

`druxt.auth` in `nuxt.config.ts` has the client id and the scope of the example backend's consumer. Another backend
needs its own.
