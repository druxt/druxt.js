# DruxtJS Examples

The directories below cover the main ways to build with Druxt. They
range from the all-in-one site module and three themed showcases built
on bespoke modules to a plain-Node CLI over the framework-agnostic
clients. They also include the test infrastructure the examples share.

| Directory            | What it is                                                                                                                                                                                                                                                                                                                 | Stack                 |
| -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- |
| `druxt-entity`       | A small Umami site on `@druxt/entity` alone, with a layout, three pages and four wrapper components in plain CSS. Run it with `yarn dev:example`.                                                                                                                                                                          | Nuxt 4 + DruxtEntity  |
| `druxt-site`         | A full site on the `@druxt/site` all-in-one module, with the 1.x example's theme and pages through `@druxt/compat`, and the suite's canonical reference. Its `pages/examples/` demo pages consolidate every framework pattern (debug, wrappers, schema, router modes, entity queries/forms, menu editing, custom modules). | Nuxt 4 + DruxtSite    |
| `druxt-daisyui`      | Recipe Box: swipe through recipes one at a time and save the ones you like to a persistent collection. Open any recipe in an in-page detail panel. DaisyUI 4 / Tailwind 3.                                                                                                                                                 | Nuxt 2 + DaisyUI      |
| `druxt-tailwind`     | Meal Planner: drag recipes onto a 7-day grid. Totals and a shopping list are derived live. Tailwind CSS utilities only, and **no Nuxt**: plain Vue 2 + Vite 4, with each Nuxt module's wiring done by hand.                                                                                                                | Vue 2 + Vite 4        |
| `druxt-bootstrapvue` | Content Ops Console: a dense, sortable/filterable content + taxonomy table with authenticated inline write-back to Drupal's JSON:API over real OAuth2. BootstrapVue 2.                                                                                                                                                     | Nuxt 2 + BootstrapVue |
| `node-client`        | `druxt-inspect`: a CLI (`types`, `schema`, `stubs`, `sample`, `views`) proving `DruxtClient`/`DruxtSchema` run anywhere Node does, with no Vue/Nuxt. Backend-free Jest suite via recorded fixtures.                                                                                                                        | Node                  |
| `shared`             | Cypress commands and Umami content fixtures used by the app examples above, imported not copied.                                                                                                                                                                                                                           | Cypress               |

`druxt-entity` and `druxt-site` run on 2.x. The other app examples, and `node-client`, are the 1.x ones.

Only `druxt-site` represents Drupal's "Site" model (menu, breadcrumb,
generic content browsing via the wildcard router). That's deliberate, and
it's the one app in the suite meant to be read that way.

Recipe Box, Meal Planner, and Content Ops Console are each a distinct,
purpose-built application drawn from the same Umami demo content. They are
not three reskins of one brochure site: none of them provide a site-wide
menu or breadcrumb, and none resolve arbitrary Drupal paths.

Design briefs (mood board, palette, typography, component specs) for the
three themed apps are in the project's internal workspace wiki, not in this
repo.

## Backend

Every example targets the minimal Umami demo Drupal backend at
`examples/drupal` (the full druxtjs.org site backend is in
[druxt/druxtjs.org](https://github.com/druxt/druxtjs.org)):

```bash
cd examples/drupal
.devtools/assemble && .devtools/provision && .devtools/start
# prints the URL it's serving on, default http://127.0.0.1:8888
```

You need PHP 8.3, Composer, and SQLite. Docker is not required. See
`examples/drupal/.devtools/README.md` for details.

## Quick start

`yarn dev:example` runs the `druxt-entity` example against a mock Drupal
with Umami's content, so it doesn't need a backend. Set `DRUXT_BASE_URL` to read
your own Drupal.

`druxt-site` runs on 2.x too, against the backend above. Its README has the
command.

The other examples are not ported to the 2.x line yet, so the root `example:*`
scripts that ran them are gone. They return with the examples' port.

```bash
# From the monorepo root:
yarn install
yarn build

# The 2.x example, with its mock backend:
yarn dev:example
```

The `node-client` CLI loads the 1.x `druxt` and `druxt-schema` packages, which
this line doesn't build. It runs again once it is ported.

## Tests

`test/standalone/compat-example.test.ts` checks four of
`druxt-site`'s pages against the example backend.

Each 1.x app example includes Cypress specs, written for a live backend. Until
those examples are ported, no script or CI job runs them, or the
`node-client` suite.

## Docs

- `druxt-site`'s example pages map to framework features; see the app's
  README for the page table.
- Guides for the `custom-module` and `node-client` patterns are on the docs
  site under `/guides`.
