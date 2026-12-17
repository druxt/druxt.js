<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/schema/banner.svg" alt="DruxtSchema: content entity schema generation for displays and forms">

# DruxtSchema

[![npm](https://badgen.net/npm/v/druxt-schema)](https://www.npmjs.com/package/druxt-schema)
[![dev](https://badgen.net/npm/v/druxt-schema/dev)](https://www.npmjs.com/package/druxt-schema/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> Generate schemas for Drupal content entities in Druxt, with support for view and form displays.

DruxtSchema turns Drupal display configuration into build-time schemas. For
each entity type, bundle and display mode it records which fields render, in
what order and with which formatter settings, and stores the result in a Vuex
store. The Entity module renders from these schemas at runtime, so your
frontend follows Drupal's display configuration without querying it on every
request.

## Features

- **Generates schemas on build**
- **Configurable schema filter**
- **View and Form schemas**
- **Field labels in each language Drupal translates them into**

## Installation

> Included with [`druxt-site`](https://druxtjs.org/modules/site). Install it separately only when composing modules yourself.

1. Install the package:

   ```sh
   npm i druxt-schema
   ```

2. Add the module to `nuxt.config.js`:

   ```js
   export default {
     modules: ['druxt-schema'],
     druxt: {
       baseUrl: 'https://api.umami.demo.druxtjs.org',
     },
   };
   ```

   Drupal needs the Druxt module too: see the [Druxt install steps](https://druxtjs.org/modules/druxt).

### Development releases

A merge to `0.x` that adds or changes a changeset publishes a development release under the `dev` tag:

```sh
npm i druxt-schema@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## Settings

### Filter schemas

The module generates a schema for every content entity type, bundle, display mode and schema type. Limit them with `druxt.schema.filter` in `nuxt.config.js`:

```js
export default {
  modules: ['druxt-schema'],
  druxt: {
    schema: {
      filter: [
        // List specific schema files to generate.
        'node--page--default--view',
        'media--image--square--view',
        // Or use a regular expression.
        '.*?--form',
      ],
    },
  },
};
```

### Refresh schemas without a rebuild

Schemas are generated at build time, so a change to a display in Drupal needs a new build to show. Set `druxt.schema.refresh` to regenerate them on the Nuxt server instead:

```js
export default {
  modules: ['druxt-schema'],
  druxt: {
    cache: { secret: process.env.DRUXT_CACHE_SECRET },
    schema: { refresh: true },
  },
};
```

- The server regenerates a schema the first time a page needs it, and holds it until the next cache clear, `POST /_druxt/cache/clear` or `druxt/clearCache`. Have Drupal call the clear when configuration changes, as for content.
- The browser requests a schema from the server at `/_druxt/schema/<id>` and never reads Drupal's configuration itself. The server generates with the same access the build uses.
- Regeneration only covers schemas the build could generate. When it fails, the schema from the build is used.
- The hold is per server process, so a site with several instances needs each one cleared.
- A server started with a different base URL from its build still refreshes when it serves one site. A process serving several sites matches each by the base URL it was built with.
- `nuxt dev` has no cache to clear. Each request regenerates the schemas it uses.
- A static site (`nuxt generate`) has no server and keeps the schemas from its build.

#### On your own server

A static site served by its own Node server can offer the same refresh. Serve the route the browser asks, and clear the held schemas where the server handles Drupal's purge:

```js
const { createSchemaRefresh } = require('druxt-schema');

const schemas = createSchemaRefresh('https://example.com');

// In the request handler.
if (pathname.startsWith('/_druxt/schema/')) {
  req.url = pathname.slice('/_druxt/schema'.length);
  return schemas.handler(req, res);
}

// Where the server handles Drupal's purge.
schemas.clear();
```

Create the refresh once and keep it. A `DruxtSchema` instance keeps the configuration it has read for as long as it lives, so one held by your own code never shows a renamed field. The refresh starts a new instance on each clear.

### Translated field labels

Schemas are generated in Drupal's default language. For each other language, the build also reads the field labels and descriptions that Drupal's configuration translation gives. DruxtEntity shows a field's label in the entity's language. A label without a translation stays in the default language. With `schema.refresh`, the labels are read again after each cache clear.

API: [DruxtSchema](https://druxtjs.org/api/packages/schema)

## Options

| Option           | Type      | Required | Default | Description                                                                  |
| ---------------- | --------- | -------- | ------- | ---------------------------------------------------------------------------- |
| `schema.filter`  | `array`   | No       | `[]`    | Array of regular expression rules to filter generated schemas.               |
| `schema.refresh` | `boolean` | No       | `false` | Regenerate schemas on the Nuxt server after each cache clear, with no build. |

`baseUrl` is required. It and the other base options are in the [Druxt module's options](https://druxtjs.org/modules/druxt).

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/schema
- Community Discord server: https://discord.druxtjs.org
