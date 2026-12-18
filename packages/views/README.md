<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/views/banner.svg" alt="DruxtViews renders Drupal Views with filters, pagination and sorting">

# DruxtViews

[![npm](https://badgen.net/npm/v/druxt-views)](https://www.npmjs.com/package/druxt-views)
[![dev](https://badgen.net/npm/v/druxt-views/dev)](https://www.npmjs.com/package/druxt-views/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> Drupal Views components for Druxt with support for filters, pagination and sorting.

DruxtViews renders Drupal Views in Nuxt through the
[JSON:API Views](https://www.drupal.org/project/jsonapi_views) module. It
fetches a view's results, exposed filters, sorts and pagers. Results render
as DruxtEntity components, and every part themes through the Druxt component
suggestion system.

![Example DruxtView page component](https://druxtjs.org/images/druxt-views-page.png)

## Features

- Vue.js components:
  - **DruxtView** renders a Drupal View by display as DruxtEntity components
- **View page routing and Blocks** with Druxt module integrations
- **Druxt settings** filter JSON:API fields
- **@nuxtjs/Storybook** integration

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
     druxt: {
       baseUrl: 'https://api.umami.demo.druxtjs.org',
     },
   };
   ```

   Drupal needs the Druxt module too: see the [Druxt install steps](https://druxtjs.org/modules/druxt).

### Development releases

A merge to `0.x` that adds or changes a changeset publishes a development release under the `dev` tag:

```sh
npm i druxt-views@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## DruxtView component

Renders a Drupal view as DruxtEntity components.

```vue
<DruxtView :display-id="displayId" :view-id="viewId" />
```

A view keeps its exposed filters, page and sort in the URL query, so a reload or a shared link shows the same results. Changing a filter returns to the first page. A value back at its default is removed from the URL. Pager and sort links add a history entry, and a filter change doesn't. Views on one page share the query, so give each pager its own pager ID in Drupal.

To keep one view out of the URL, turn its `route` setting off. Set `views.route: false` in `nuxt.config.js` to do so for all views. A view with the setting off still opens with any filter, page or sort that is in the URL.

```vue
<DruxtView view-id="recipes" display-id="block_1" :settings="{ route: false }" />
```

Filters read as `?filter[difficulty]=easy`. For that the module sets `router.stringifyQuery`, unless the site sets its own or `views.route` is `false`.

API: [DruxtView](https://druxtjs.org/api/packages/views/components/DruxtView)

## Reducing Views data

A view fetches every field of every result by default. The `query` option limits them to `fields`, for the resource types in `resourceTypes`. With `bundleFilter`, the module reads the resource types from the view's bundle filter.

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

## Router support

The [Druxt Router module](https://druxtjs.org/modules/router) renders a view's page route with the **DruxtRouterView** component, which this module provides.

## Storybook

DruxtViews adds its stories to Storybook without configuration, with live data from your Drupal backend. See the [Storybook guide](https://druxtjs.org/how-to/storybook).

## Options

| Option                      | Type       | Required | Default | Description                                                                                  |
| --------------------------- | ---------- | -------- | ------- | -------------------------------------------------------------------------------------------- |
| `views.query.bundleFilter`  | `boolean`  | No       | `false` | Whether to automatically detect Resource types to filter, based on the View `bundle` filter. |
| `views.query.fields`        | `string[]` | No       | `[]`    | An array of fields to filter from the JSON:API Views Resource types.                         |
| `views.query.resourceTypes` | `string[]` | No       | `[]`    | An array of Resource types to be used by the Fields filter.                                  |
| `views.route`               | `boolean`  | No       | `true`  | Whether views write their filter, page and sort to the URL query as they change.             |

`baseUrl` is required. It and the other base options are in the [Druxt module's options](https://druxtjs.org/modules/druxt).

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/views
- Community Discord server: https://discord.druxtjs.org
