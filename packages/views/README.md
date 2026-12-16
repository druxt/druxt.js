<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/views/banner.svg" alt="DruxtViews renders Drupal Views with filters, pagination and sorting">

# DruxtViews

[![npm](https://badgen.net/npm/v/druxt-views)](https://www.npmjs.com/package/druxt-views)
[![dev](https://badgen.net/npm/v/druxt-views/dev)](https://www.npmjs.com/package/druxt-views/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> Drupal Views components for Druxt with support for filters, pagination and sorting.

DruxtViews renders Drupal Views in Nuxt through the
[JSON:API Views](https://www.drupal.org/project/jsonapi_views) module. A
View's results, exposed filters, sorts and pagers all come across; results
render as DruxtEntity components, and every part themes through the Druxt
component suggestion system.

![Example DruxtView page component](https://druxtjs.org/images/druxt-views-page.png)

## Features

- Vue.js components:
  - **DruxtView** renders a Drupal View by display as DruxtEntity components
- **View page routing and Blocks** with Druxt module integrations
- **Druxt settings** filter JSON:API fields
- **@nuxtjs/Storybook** integration

---

## Installation

> Included with [`druxt-site`](https://druxtjs.org/modules/site). Install it separately only when composing modules yourself.

1. Install the package:

   ```sh
   npm i druxt-views
   ```

2. Add the module to `nuxt.config.js`:

   ```js
   export default {
     modules: ['druxt-views'],
   };
   ```

---

### Development releases

Every change merged to `develop` is published under the `dev` tag:

```sh
npm i druxt-views@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## Vue.js components

### DruxtView

Renders a Drupal View using DruxtEntity components, using data provided by the Drupal JSON:API Views module.

```vue
<DruxtView :display-id="displayId" :view-id="viewId" />
```

Changing an exposed filter goes back to the first page. A view keeps its exposed filters, its page and its sort in the URL query, so a reload or a copied link shows the same results. A filter change doesn't add a history entry, while the pager's and the sorts' links do. Views on one page share the query as they do in Drupal, so give each view's pager its own pager ID. To keep a view out of the URL:

```vue
<DruxtView view-id="recipes" display-id="block_1" :settings="{ route: false }" />
```

A view with the setting off still opens with the values its own keys hold in the URL, and a new display opens at its pager's page there. Otherwise it neither writes to the URL nor follows a change to it.

Filters show in the address bar as `?filter[difficulty]=easy`, as they do on Nuxt 3. Vue Router 3 encodes the brackets as `%5B` and `%5D`, so the module sets the router's `stringifyQuery` to one that leaves them readable and encodes the rest as Vue Router 3 does. A site that sets its own `router.stringifyQuery` in `nuxt.config.js` keeps it, and with `views.route: false` the module leaves the router alone.

- For more details, refer to the [DruxtView API documentation](https://druxtjs.org/api/packages/views/components/DruxtView).

---

## Settings

### Reducing Views data

The default behaviour of the Views module is to retrieve all available fields from the JSON:API, for all results.

This behaviour is configurable using the modules `query` option, allowing for manually filtered `fields`, as well as automatic filtering with the `bundleFilter` option.

The default behaviour can be set via `nuxt.config.js`:

```js
export default {
  druxt: {
    views: {
      query: {
        bundleFilter: true,
      },
    },
  },
};
```

| Option                | Type       | Required | Default | Description                                                                                  |
| --------------------- | ---------- | -------- | ------- | -------------------------------------------------------------------------------------------- |
| `query.bundleFilter`  | `boolean`  | No       | `false` | Whether to automatically detect Resource types to filter, based on the View `bundle` filter. |
| `query.fields`        | `string[]` | No       | `[]`    | An array of fields to filter from the JSON:API Views Resource types.                         |
| `query.resourceTypes` | `string[]` | No       | `[]`    | An array of Resource types to be used by the Fields filter.                                  |

---

## Router support

The DruxtViews module provides a **DruxtRouterView** component that is used by the Druxt Router module to render View page routes.

- For more details, see the [Druxt Router module](https://druxtjs.org/modules/router).

---

## Storybook

DruxtViews provides zero-config, auto-generated Storybook integration with a live data connection to your Druxt backend.

- For more details, see the [Storybook guide](https://druxtjs.org/how-to/storybook).

---

## Options

### Druxt Views options

These options are specific to this module.

| Option                      | Type       | Required | Default | Description                                                                                  |
| --------------------------- | ---------- | -------- | ------- | -------------------------------------------------------------------------------------------- |
| `views.query.bundleFilter`  | `boolean`  | No       | `false` | Whether to automatically detect Resource types to filter, based on the View `bundle` filter. |
| `views.query.fields`        | `string[]` | No       | `[]`    | An array of fields to filter from the JSON:API Views Resource types.                         |
| `views.query.resourceTypes` | `string[]` | No       | `[]`    | An array of Resource types to be used by the Fields filter.                                  |
| `views.route`               | `boolean`  | No       | `true`  | Whether views write their filter, page and sort to the URL query as they change.             |

### Base Druxt options

These options are available to all Druxt modules.

| Option    | Type     | Required | Default | Description                                                                  |
| --------- | -------- | -------- | ------- | ---------------------------------------------------------------------------- |
| `axios`   | `object` | No       | `{}`    | [Axios instance settings](https://github.com/axios/axios#axioscreateconfig). |
| `baseUrl` | `string` | Yes      | `null`  | Base URL for the Drupal installation.                                        |

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/views
- Community Discord server: https://discord.druxtjs.org
