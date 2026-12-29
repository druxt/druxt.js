<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/schema/banner.svg" alt="DruxtSchema: content entity schema generation for displays and forms">

# DruxtSchema

[![npm](https://badgen.net/npm/v/@druxt/schema)](https://www.npmjs.com/package/@druxt/schema)
[![dev](https://badgen.net/npm/v/@druxt/schema/dev)](https://www.npmjs.com/package/@druxt/schema/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

The Druxt schema module for Nuxt. At build time it reads Drupal's display configuration and writes one schema for each entity type, bundle and display mode, for view and form displays. A schema records which fields a display shows, in what order and with which settings. The Entity module renders from these schemas. The frontend follows Drupal's display configuration without reading it on every request.

## Install

> Included with [`@druxt/site`](https://druxtjs.org/modules/site). Install it separately only when composing modules yourself.

```sh
npm i @druxt/schema
```

It needs Node `^22.19.0`, `^24.11.0` or `>=26.0.0`, and Nuxt `^4.4.4`.

### Development releases

Every change merged to a release line is published under the `dev` tag:

```sh
npm i @druxt/schema@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## Quick start

Add the module to `nuxt.config.ts`, with the Drupal base URL:

```ts
export default defineNuxtConfig({
  modules: ['@druxt/schema'],
  druxt: {
    baseUrl: 'https://api.umami.demo.druxtjs.org',
  },
})
```

Then load a schema in a component:

```vue
<script setup lang="ts">
const { schema } = useDruxtSchema({ resourceType: 'node--recipe' })
</script>

<template>
  <ul v-if="schema">
    <li v-for="field of schema.fields" :key="field.id">{{ field.id }}: {{ field.type }}</li>
  </ul>
</template>
```

The build writes the schemas into the build directory, and the runtime imports each one when it is first needed. `nuxt start` never runs modules, so a production start does not need Drupal.

## Options

Set these under `druxt.schema` in `nuxt.config.ts`. Options given inline in the `modules` list, as in `['@druxt/schema', { filter: ['node--page'] }]`, go over those under `druxt.schema`, as they did in 1.x.

| Option                | Type                      | Default | Description                                                                                                                              |
| --------------------- | ------------------------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `schema.filter`       | `Array<string \| RegExp>` | `[]`    | Patterns a schema id must match for its schema to be generated. See [Filter schemas](#filter-schemas).                                   |
| `schema.refresh`      | `boolean`                 | `true`  | Regenerates schemas on the Nuxt server after a cache clear. See [Refresh schemas without a rebuild](#refresh-schemas-without-a-rebuild). |
| `schema.withoutPages` | `string[]`                | None    | More entity types with no page of their own. See [A bundle with no stored display](#a-bundle-with-no-stored-display).                    |

The module installs [`@druxt/core`](https://druxtjs.org/modules/core), and uses its options:

| Option     | Type     | Default    | Description                                      |
| ---------- | -------- | ---------- | ------------------------------------------------ |
| `baseUrl`  | `string` | Required   | The base URL of the Drupal site.                 |
| `endpoint` | `string` | `/jsonapi` | The JSON:API endpoint's path on the Drupal site. |

Read the module's settings at runtime with `useDruxtSettings().schema`. `$druxt.settings` is gone.

## Composables and store

`useDruxtSchema()` and `useDruxtSchemaStore()` are auto-imported.

| Call                                   | What it does                                                         | Returns                                                    |
| -------------------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------- |
| `useDruxtSchema(context)`              | Loads a schema in a component. The context can be a ref or a getter. | `{ schema, pending, error, refresh }`                      |
| `useDruxtSchemaStore().get(context)`   | Loads a schema outside a component, and keeps it in the store.       | The schema, or `undefined` when Drupal has no such display |
| `useDruxtSchemaStore().flushSchemas()` | Removes the stored schemas, so each is loaded again.                 | Nothing                                                    |
| `$druxtSchema.import(id, prefix?)`     | Gets a schema by id. The store loads through it.                     | The schema                                                 |

Both `refresh()` and `get(context, { reload: true })` load a schema again. The stored schema stays until the new one arrives. When the load fails, they reject and it stays.

`$druxtSchema.import()` rejects when it has no schema to give:

- When neither Drupal nor the build has the display, the error has `code: 'DRUXT_SCHEMA_MISSING'`, as in 1.x, and `absent: true`. The store's `get()` answers `undefined` for it.
- When `druxt.schema.filter` left the display out, the error has `excluded: true` and the `id`.
- Any other error is a load that failed.

A context identifies one schema:

| Key            | Default   | Description                                                                   |
| -------------- | --------- | ----------------------------------------------------------------------------- |
| `id`           | None      | A schema id, such as `node--page--default--view`, in place of the keys below. |
| `resourceType` | None      | The JSON:API resource type, such as `node--page`.                             |
| `entityType`   | `node`    | The entity type, with `bundle`, in place of `resourceType`.                   |
| `bundle`       | None      | The bundle, with `entityType`.                                                |
| `mode`         | `default` | The display mode.                                                             |
| `schemaType`   | `view`    | The schema type, `view` or `form`.                                            |
| `prefix`       | See below | The URL prefix of a language, such as `es`.                                   |
| `langcode`     | None      | A langcode, such as `es`, in place of `prefix`.                               |

A schema id is `<entity type>--<bundle>--<mode>--<view|form>`.

`useDruxtSchema()` is for a component that is not a Druxt module, such as a site's own form:

```vue
<script setup lang="ts">
const { schema, pending, error, refresh } = useDruxtSchema({
  resourceType: 'node--article',
  mode: 'default',
  schemaType: 'view',
})
</script>
```

- `schema` is `undefined` until it loads.
- `error` is what the last load failed with, and `undefined` once a load succeeds.
- The schema is sent to the browser in the payload when the server rendered with it.
- A mode that Drupal has no display for, or whose schema fails to load, falls back to the `default` mode's schema.
- Its `prefix` defaults to the URL's language. The store's `get()` reads the default language without one.

## Schema fields and settings

A schema is `{ id, resourceType, fields, groups, config }`. Its `fields` are sorted by weight. Each field has:

| Key                     | Description                                                     |
| ----------------------- | --------------------------------------------------------------- |
| `id`                    | The field's name, as the JSON:API names it.                     |
| `label`                 | `{ text, position }`: the label, and where the display puts it. |
| `description`           | The field's description.                                        |
| `required`              | Whether the field is required.                                  |
| `type`                  | The formatter of a view schema, or the widget of a form schema. |
| `weight`                | The field's place in the display.                               |
| `cardinality`           | The field storage's cardinality, or `-1` for unlimited.         |
| `settings.display`      | The formatter's or the widget's settings.                       |
| `settings.config`       | The field's settings.                                           |
| `settings.storage`      | The field storage's settings.                                   |
| `settings.translatable` | Whether the field is translatable.                              |
| `settings.workflow`     | The workflow of a form schema's moderation state field.         |
| `thirdPartySettings`    | The third-party settings of the field in the display.           |

Field storage:

- `settings.storage` holds a reference's `target_type`, a list's `allowed_values`, a date's `datetime_type` and a decimal's `scale`. With them, the Entity module's default output renders a list's label, and renders a multi-value field as a list.
- A Drupal that doesn't list `field_storage_config` still gives view schemas, without `settings.storage` and `cardinality`.

Translatable fields:

- `settings.translatable` comes from the field config, or for a base field from its base field override.
- It is `true` when Drupal gives neither, because a base field definition's own flag isn't in the JSON:API.
- A base field override is read only where Drupal lists it to the build. The override also gives a base field its label, description and required flag.

Third-party settings and workflows:

- The schema's `config.thirdPartySettings` holds the display's own third-party settings, such as `layout_builder: { enabled: true }` on a display that Layout Builder manages.
- A form schema's moderation state field has the workflow that moderates the bundle in `settings.workflow`, when the build's credentials can read it. The Entity module then lists the transitions for an editor who can't read workflow config.
- The copy leaves out the build user's permitted transitions.
- The schema route serves the workflow's states and transitions to anyone who may read schemas.

## Warnings

The build logs each warning once for each resource type.

| Code           | What happened                                                                                                                               | What to do                                                                                              |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `DRUXT_E02002` | The build could not read a bundle's base field overrides. Its base fields keep Drupal's default labels, such as Title.                      | Give the role of the build's credentials the `administer <entity type> fields` permission, and rebuild. |
| `DRUXT_E02003` | Drupal omitted some view or form displays without naming a permission. Druxt doesn't build default displays of that kind.                   | Give the role of the build's credentials access to every display, and rebuild.                          |
| `DRUXT_E04007` | The build could not read the workflow that moderates a bundle. Its moderation state widget is a text input for an editor who can't read it. | Give the role of the build's credentials the `administer workflows` permission, and rebuild.            |

## A bundle with no stored display

A vocabulary made in the UI has no saved display, so Drupal renders and edits its terms through implicit default displays. Druxt's build makes those displays too.

Which bundles get one:

- Every content entity bundle that the JSON:API index lists, and that lacks a stored `default` view or form display.
- A bundle's resource type differs from its entity type. A type with no bundles, such as `user--user`, counts only when its entity type has stored displays.
- An entity type with no page of its own, such as `oauth2_token`, `path_alias` or `menu_link_content`, gets none.
- When the build's read is missing some view displays because Drupal omitted them, Druxt doesn't build default view displays, as an omitted one may be the bundle's own. Form displays work alike. The build logs `DRUXT_E02003`.
- The JSON:API index doesn't say which types have pages. List the site's own such types in `druxt.schema.withoutPages`, such as a contrib type rendered only inside another.

The display holds:

- Both displays start with the base fields Drupal shows by default, such as a term's name and description.
- Then come the bundle's fields, in the order the field config lists them, which is by config id.
- The view display gives each field its field type's default formatter, such as `string`, `text_default`, `entity_reference_label` or `image`, with the label above.
- The form display gives each field its field type's default widget, such as `string_textfield` or `entity_reference_autocomplete`.
- A field whose type has no default formatter or widget that Druxt knows is left out. Store a display in Drupal for the bundle to show such a field.

The schema is marked `synthesized: true`, and the Entity module notes it in the Druxt DevTools tab. A stored display always takes precedence. A mode with no display of its own falls back to the synthesized display, as it does to any `default` display.

## Schemas per language

Drupal translates display and field config, such as a field's label or a number's suffix. The build reads each language's config under its URL prefix. A Spanish page then renders "Etiquetas" and " minutos" where an English one renders "Tags" and " minutes".

- The default language is read under its own prefix, such as `/en`, so its labels are that language's whatever Drupal answers an unprefixed request in. A default language with no prefix, as on a site with one language, is read unprefixed. The refresh route reads it the same way.
- Another language's schema is kept only where Drupal translates something in it. The default language's schema serves it otherwise.
- A language's own schema that fails to load gives the default language's, as the labels did on 1.x.
- When the build can't read the languages from Drupal, it builds the schemas of the languages `druxt.prefixes` sets.
- The refresh route compares a prefix decoded, so `/api/_druxt/schema/fran%C3%A7ais/<id>` answers for the prefix `français`.
- 1.x overlaid a schema's labels by langcode. Its `DruxtSchema.getLabels()`, `getAllLabels()`, `getPrefixes()`, `$druxtSchema.labels()` and the labels route are gone. Call `getSchemaById(id, { langcode })`, or the store's `get({ resourceType, langcode })`, for a display's schema with that language's labels.
- The store keys schemas by the URL prefix of their language, then by id. The empty prefix is the language served with no prefix, which is the default language on most sites. A read without a language gets the default language's, under its own prefix.
- A language served with no prefix has schemas of its own when it is not the default language. When `druxt.defaultLangcode` chooses a language under a prefix, as `es` at `/es`, a language served with no prefix is read unprefixed and kept under the empty prefix.
- `get()` and `useDruxtSchema()` take a `langcode`, or a `prefix`. A langcode is turned into the prefix the site serves that language under, such as `spanish` for `es`. `useDruxtSchema()` defaults to the URL's language, and the Entity module passes the URL's.

## Filter schemas

The module generates a schema for every content entity type's bundles, display modes and schema types. To generate fewer, set `druxt.schema.filter`. A schema is generated only when its id matches one of the patterns.

```ts
export default defineNuxtConfig({
  modules: ['@druxt/schema'],
  druxt: {
    schema: {
      filter: [
        // List specific schemas to generate.
        'node--page--default--view',
        'media--image--square--view',
        // Or use a regular expression.
        /.*?--form/,
      ],
    },
  },
})
```

- The filter takes strings and RegExps at build.
- One pattern alone, which is how an environment variable gives a filter, is read as a list of that pattern.
- The server route uses the same list. There, a string shaped `/.../flags` is read as a RegExp.
- The build records the ids of the displays the filter excluded.
- An excluded display never falls back to the `default` display, as a mode that Drupal has no display for does. For such a display, the Entity module doesn't render anything, and warns in development.
- That record is the build's. A server can be given another filter at runtime, by Drupal's settings or by the environment. After a cache clear, a display that filter leaves out is treated as one Drupal doesn't have, and its mode falls back to `default`. Rebuild after a change to the filter, so the pages and the server agree.
- Keep every display a page renders in the filter, the referenced entities' displays included.
- A filter that matches no display leaves the build with no schema. The build then stops, and its error lists the filter among the causes.

## Refresh schemas without a rebuild

The schemas generated at build are the default and the starting point. With `druxt.schema.refresh`, which is on by default, the Nuxt server regenerates them after a Druxt cache clear. A change to a display in Drupal then reaches the site with no build. Set `druxt.schema.refresh: false` to turn it off.

With `false` in the site's own config, the build leaves the schema route out. A settings source at runtime, such as [Drupal's settings](https://druxtjs.org/modules/core), can turn it off for a build that has the route. The route then answers 404 and reads nothing from Drupal. A value of `0` turns it off as `false` does, which is what `NUXT_PUBLIC_DRUXT_SCHEMA_REFRESH=0` gives.

Before and after a clear:

- Until the first `POST /api/_druxt/cache/clear` for a build, every page uses the schemas generated at build, and nothing is regenerated.
- After a clear, the Nuxt server regenerates a schema through the build Consumer the first time a page needs it. The server stores the schema until the next clear.
- Have Drupal call the clear when configuration changes, as for content.
- `nuxt dev` follows the same rule, where 1.x regenerated on every request. A display changed in Drupal shows after a cache clear, or after a restart, which builds the schemas again.
- A clear made in the site's own server code counts too, as it did in 1.x: `$druxt.clearCache()`, or the Druxt store's `clearCache()`, which 1.x dispatched as `druxt/clearCache`. The next render regenerates the schemas it needs. In the browser, the same calls empty the browser's own caches alone.

The schema route:

- The server serves a regenerated schema at `GET /api/_druxt/schema/:id`, or at `GET /api/_druxt/schema/:prefix/:id` for another language.
- Until the first clear the route answers 404 for every id, as the pages use the schemas from the build.
- The route serves what the next build would bundle. It reads through the build Consumer, and `druxt.schema.filter` applies to it. A display added in Drupal since the build is served after a clear, when the filter allows it.
- A display the build's filter left out stays out until a rebuild, even when the server's filter allows it. The pages refuse it before they ask the route, so widen the filter and rebuild.
- A prefix the site has no language for gets a 404, with no read of Drupal.
- The page payload tells the browser that this build has been cleared. The browser requests the route only from then on.
- A browser tab opened before the first clear keeps using the built schemas until its next full load.
- The browser takes a 200 from the route only when its body is a schema. When a host serves a page of its own at that path, the built schema stays in use.
- A route rendered with `ssr: false` has no server payload to say the build was cleared. It uses the built schemas until its next server render.

Failures:

- A regeneration that fails, such as while Drupal is unreachable, keeps the schema held before it. The server waits 60 seconds before it tries that schema again.
- A server that starts with another `baseUrl` than its build, such as a container with `NUXT_PUBLIC_DRUXT_BASE_URL` set, clears the schemas at start, with a line in the log. It regenerates each one when a page first needs it. With refresh turned off in its settings, it clears nothing at start. While it can't read Drupal, it serves the schemas from the build, which describe the Drupal the build read.
- A failure is kept for one schema at a time, 500 of them at most.
- The server stores each schema with the `baseUrl` it was read from. A server that starts with another `baseUrl` on the same storage reads its own, and never serves one read from the other Drupal.

Storage:

- The server keeps the regenerated schemas in the Nitro storage mount `druxt`, which is memory per process by default. Mount shared storage there, and a clear sent to one instance applies to every instance of that build.
- Memory storage is empty after a restart, and on a new instance. Such a server has seen no clear, so it serves the schemas from its build until the next one, though it regenerated them before the restart. 1.x regenerated on first use. Mount persistent storage to keep the clear count and the regenerated schemas across restarts.
- Every `nuxt dev` run has the build id `dev`. With persistent storage, a restarted `nuxt dev` serves the schemas stored before the restart over the ones it built, so clear the cache after the restart.
- Give instances that read different Drupals a storage mount each. On a shared mount, each replaces the schema the other stored, and neither has one to fall back on while it can't read its Drupal.
- A clear removes the schemas held for other builds, so a persistent driver does not keep them. During a rolling deploy, an earlier build that was cleared before regenerates its schemas on its next request.
- A clear sent to one build does not move on another build that was never cleared. That build keeps the schemas it was built with until a clear arrives at one of its own instances. Send the clear again once a deploy has finished.
- A held schema was generated with the filter and the Consumer the server had at that time. The server serves it until the next clear, so clear the cache after changing either.
- A static site (`nuxt generate`) has no server, and uses the schemas generated at build. Refreshing them needs a rebuild.

Credentials:

- The server signs in with `NUXT_DRUXT_BUILD_AUTH_CLIENT_ID` and `NUXT_DRUXT_BUILD_AUTH_CLIENT_SECRET`, or with `DRUXT_BUILD_CLIENT_ID` and `DRUXT_BUILD_CLIENT_SECRET` when they are present at runtime.
- A secret given only to the build is never included in the server bundle. Because of this, the server needs its own `NUXT_DRUXT_BUILD_AUTH_*` variables even when the build had credentials.
- Give the server the scope too, in `NUXT_DRUXT_BUILD_AUTH_SCOPE` or `DRUXT_BUILD_SCOPE`. A Simple OAuth token has no roles without a scope, and a regeneration then can't read restricted displays.

## Restricted display configuration

When Drupal restricts display configuration, the build signs in with the credentials in `druxt.build.auth` or the `DRUXT_BUILD_*` variables.

- Give a client id and its secret, or a client id, a username and a password.
- Set `DRUXT_BUILD_SCOPE` too. A Simple OAuth token has no roles unless a scope is requested. With no scope, Drupal omits the displays. The build fails when Drupal names the permission it needs. When Drupal names none, the build goes on with the displays it can read, and logs `DRUXT_E02003`.
- The build's error keeps the permissions Drupal names, and says whether the credentials or the scope is missing.

## Schemas from a Node script

`@druxt/schema/generator` exports `DruxtSchema`, the generator the build uses. It doesn't import a framework, so a plain Node script can build a schema with it. An example is a content script that checks a field's settings before it writes.

```js
import { DruxtSchema } from '@druxt/schema/generator'

const generator = new DruxtSchema('https://api.umami.demo.druxtjs.org')
const schema = await generator.getSchemaById('node--article--default--view')
```

`getSchemaById(id, { langcode })` reads the schema in that language, under the prefix the client's `prefixes` give it, such as `spanish` for `es`. Its labels are Drupal's translation. Without a `langcode`, the default language's schema is read.

`getSchemaById()` returns `undefined` when the id is not a schema id, when its resource type is not in the JSON:API index, or when Drupal has no enabled display for it.

## Coming from 1.x

- `useDruxtSchema()` takes the place of `DruxtSchemaMixin`, and `useDruxtSchemaStore()` of the `druxtSchema` Vuex module. [`@druxt/compat`](https://druxtjs.org/modules/compat) keeps the mixin and `$store.dispatch('druxtSchema/get', …)` working.
- `DruxtSchemaStore({ store })` is gone, as the module registers its Pinia store itself. The `druxtSchema/addSchema` mutation is gone too: `get()` fills the store.
- The store's state is `schemas[prefix][id]`, with an empty prefix for the language served with no prefix. 1.x had `schemas[id]`.
- The store's `get()`, and the generator's `getSchema()` and `getSchemaById()`, answer `undefined` where 1.x answered `false`.
- `DruxtSchema`, the generator class, is imported from `@druxt/schema/generator`.
- A display that `druxt.schema.filter` left out never falls back to the `default` display. In 1.x it fell back, as a mode with no display does.
- The schema route is `/api/_druxt/schema/<id>`. In 1.x it was `/_druxt/schema/<id>`.
- Refresh is on by default. 1.x regenerated schemas only with `druxt.schema.refresh: true`.
- The server regenerates nothing until the first cache clear for a build. 1.x regenerated a schema on its first use, and on every request under `nuxt dev`. See [Refresh schemas without a rebuild](#refresh-schemas-without-a-rebuild) for what that means after a restart.
- `createSchemaRefresh()` is gone. 1.x gave it to a static site's own Node server, to serve the schema route there. On 2.x the browser requests that route only once a Nuxt server render reports a cache clear. A static site has no such render: it uses the schemas from its build, and a rebuild refreshes them. For a server of your own, `@druxt/schema/server` exports `createSchemaHold()`. It stores what a `DruxtSchema` generator, from `@druxt/schema/generator`, regenerates after each clear.

## API

For the full class and store reference, see the [DruxtSchema API documentation](https://druxtjs.org/api/packages/schema).

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/schema
- Community Discord server: https://discord.druxtjs.org
