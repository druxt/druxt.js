<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/menu/banner.svg" alt="DruxtMenu renders Drupal menus as Vue components">

# DruxtMenu

[![npm](https://badgen.net/npm/v/druxt-menu)](https://www.npmjs.com/package/druxt-menu)
[![dev](https://badgen.net/npm/v/druxt-menu/dev)](https://www.npmjs.com/package/druxt-menu/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> Drupal Menu and Menu item Druxt components, with support for the JSON:API Menu Items module.

DruxtMenu renders Drupal menus in Nuxt. Ask for a menu by name and you get
the tree Drupal manages. With the JSON:API Menu Items module, the tree
includes the links that modules define as well as content links. Every menu
and menu item themes through the Druxt component suggestion system.

![Example DruxtMenu component](https://druxtjs.org/images/druxt-menu.png)

## Features

- Vue.js components:
  - **DruxtMenu** renders a Drupal menu by name
- **Druxt settings** filter JSON:API fields
- **Drupal Menu blocks**
- **@nuxtjs/Storybook** integration

## Installation

> Included with [`druxt-site`](https://druxtjs.org/modules/site). Install it separately only when composing modules yourself.

1. Install the package:

   ```sh
   npm i druxt-menu
   ```

2. Add the module to `nuxt.config.js`:

   ```js
   export default {
     modules: ['druxt-menu'],
     druxt: {
       baseUrl: 'https://api.umami.demo.druxtjs.org',
     },
   }
   ```

   `druxt.baseUrl` is required.

### Development releases

A merge to `1.0.x` that adds or changes a changeset publishes a development release under the `dev` tag:

```sh
npm i druxt-menu@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## Drupal requirements

Rendering a menu needs data from the Drupal side, and where it comes from
depends on what you want:

- **Menu blocks** (the typical site case): rendered by the
  [Blocks module](https://druxtjs.org/modules/blocks): no extra Drupal setup.
- **Full menus by name** (`<DruxtMenu name="main">`): requires the
  [JSON:API Menu Items](https://www.drupal.org/project/jsonapi_menu_items)
  Drupal module:

  ```sh
  composer require drupal/jsonapi_menu_items
  drush pm:enable jsonapi_menu_items
  ```

  The Nuxt module fetches menus through the `jsonapi_menu_items` resource by
  default. Set `druxt.menu.jsonApiMenuItems: false` to use
  `menu_link_content`. Multilingual menus need `jsonapi_menu_items` `1.2.4`
  or later.

## DruxtMenu component

Renders a Drupal menu using either the default Drupal content menus, or the full menu via the [JSON:API Menu Items](https://www.drupal.org/project/jsonapi_menu_items) module.

```vue
<DruxtMenu name="main" :depth="1" />
```

A menu fetches again when a visitor signs in or out.

API: [DruxtMenu](https://druxtjs.org/api/packages/menu/components/DruxtMenu)

## Menu links

Each menu item links by its URL, not by its Drupal route name:

| Menu item URL                                               | Renders as                                          |
| ----------------------------------------------------------- | --------------------------------------------------- |
| A path, such as `/api`                                      | A `<nuxt-link>`, even if Drupal has no route for it |
| An absolute URL on the Drupal host or the frontend host     | A `<nuxt-link>` to its path, query and hash         |
| A Drupal file, under `/sites/*/files/` or `/system/files/`  | A plain `<a>` to the file on Drupal                 |
| Any other absolute URL                                      | A plain `<a>`                                       |
| No URL, from a `<nolink>`, `<none>` or `<button>` menu link | A `<span>` with the menu item title                 |

A path that only the Nuxt frontend serves, such as `/api`, opens without a
full page reload. The scheme of an absolute URL does not matter, so `http:`
and `https:` links to the same host both use the frontend router. A file
that `druxt.proxy.files` serves from the frontend keeps its frontend path.

With `menu.jsonApiMenuItems: false`, menus come from core JSON:API
`menu_link_content` resources. Drupal 11.4 and later include the aliased path
as `link.resolvable_uri`, and the menu item links to it. Older cores give only
the link URI, so an `entity:node/33` link goes to the Drupal system path,
`/node/33`, not its alias.

A custom menu wrapper can apply the same rules with `getMenuLinkUrl` from
`druxt-menu` and `resolveLink` from `druxt`. Link fields follow them too.

## Reducing JSON:API data

A menu fetches every field by default. The `query` option limits them to the ones in `fields`, or with `requiredOnly` to the fields the module needs. Set the default in `nuxt.config.js`:

```js
druxt: {
  menu: {
    query: {
      fields: [],
      requiredOnly: true,
    },
  },
}
```

Or set it on a menu's wrapper component:

```vue
<script>
export default {
  druxt: {
    query: {
      fields: ['description', 'options'],
      requiredOnly: false,
    },
  },
}
</script>
```

## Menu blocks

The [Druxt Blocks module](https://druxtjs.org/modules/blocks) renders Drupal menu blocks with the **DruxtBlockSystemMenuBlock** component, which this module provides.

## Storybook

DruxtMenu adds its stories to Storybook without configuration, with live data from your Drupal backend. See the [Storybook guide](https://druxtjs.org/how-to/storybook).

## Deprecations

The `items` computed property is deprecated in favour of `model`. See the
[deprecations page](https://druxtjs.org/modules/menu/deprecations) for what replaces it, and what
is unaffected.

## Options

| Option                    | Type       | Required | Default | Description                                                                                                                                                |
| ------------------------- | ---------- | -------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `menu.jsonApiMenuItems`   | `boolean`  | No       | `true`  | Use the Drupal [JSON:API Menu Items](https://www.drupal.org/project/jsonapi_menu_items) resource. The `DruxtMenu` class used directly defaults to `false`. |
| `menu.query.fields`       | `string[]` | No       | `false` | An array of fields to filter all JSON:API Menu queries.                                                                                                    |
| `menu.query.requiredOnly` | `boolean`  | No       | `false` | Whether to automatically filter to module-defined minimum required fields.                                                                                 |

`baseUrl` is required. It and the other base options are in the [Druxt module's options](https://druxtjs.org/modules/druxt).

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/menu
- Community Discord server: https://discord.druxtjs.org
