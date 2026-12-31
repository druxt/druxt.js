<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/menu/banner.svg" alt="DruxtMenu renders Drupal menus as Vue components">

# DruxtMenu

[![npm](https://badgen.net/npm/v/@druxt/menu)](https://www.npmjs.com/package/@druxt/menu)
[![dev](https://badgen.net/npm/v/@druxt/menu/dev)](https://www.npmjs.com/package/@druxt/menu/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> Drupal menus in Nuxt, read from Drupal core's linkset endpoint, JSON:API Menu Items or menu link content.

DruxtMenu renders a Drupal menu by its name. It reads the whole menu once for each language, and marks the active trail from the current page. Every level renders as plain HTML. A menu works without JavaScript.

## Install

> Included with [`@druxt/site`](https://druxtjs.org/modules/site). Install it separately only when composing modules yourself.

```sh
npm i @druxt/menu
```

It needs Nuxt `^4.4.4`, and Node `^22.19.0`, `^24.11.0` or `>=26.0.0`. Drupal needs one of the [menu sources](#menu-sources).

## Quick start

Add the module to `nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  modules: ['@druxt/menu'],
  druxt: {
    baseUrl: 'https://api.umami.demo.druxtjs.org',
  },
})
```

The module installs `@druxt/core` itself, which requires `druxt.baseUrl`.

Then render a menu by its machine name:

```vue
<template>
  <DruxtMenu name="main" />
</template>
```

## Options

Set these under `druxt.menu`. Options given inline in the `modules` list, as in `['@druxt/menu', { source: 'linkset' }]`, go over those under `druxt.menu`, as they did in 1.x. An inline `baseUrl` is used only when `druxt.baseUrl` is not set.

| Option               | Type                          | Default               | Description                                                                |
| -------------------- | ----------------------------- | --------------------- | -------------------------------------------------------------------------- |
| `source`             | `string`                      | `auto`                | `auto`, `linkset`, `jsonapi_menu_items` or `menu_link_content`.            |
| `query.fields`       | `string[]`                    |                       | Fields the JSON:API sources request. The ones a menu needs are added.      |
| `query.requiredOnly` | `boolean`                     | `false`               | Requests only the fields a menu needs.                                     |
| `toggleLabel`        | `string` or a map by langcode | `Show %title submenu` | The name of a disclosure button. `%title` is replaced by the link's title. |

A wrapper component's own `druxt` settings apply over `source` and `query`, for its menu only.

## Menu sources

`druxt.menu.source` names where a menu's links come from:

| Source               | Drupal side                                                                              | Links                                                              |
| -------------------- | ---------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `linkset`            | Drupal core's linkset endpoint, `/<prefix>/system/menu/<name>/linkset`, from Drupal 10.1 | Every link the visitor may see, system links such as Home included |
| `jsonapi_menu_items` | The [JSON:API Menu Items](https://www.drupal.org/project/jsonapi_menu_items) module      | Every link                                                         |
| `menu_link_content`  | Core's JSON:API collection of menu links an editor added                                 | Only the links an editor added in the menu UI                      |
| `auto`, the default  | Each of them in that order                                                               | The first source that answers for the first menu read              |

How `auto` finds the source:

- It asks once for each backend, for the first menu read, and keeps the answer for the process until a Druxt cache clear. Every menu is then read from that source.
- A 403 or a 404 moves on to the next source.
- The answer is sent to the browser in the payload, and the browser does not ask again.
- A signed-in visitor's menus are read from the same source. When the process has found none, `auto` asks again for that visitor, because they may read a source others cannot.

Linkset is preferred, for three reasons:

- It is part of Drupal core, so it doesn't need a contributed module.
- It checks each link's access for the visitor, as Drupal's own menu block does.
- It answers with the whole menu in one small response, with no JSON:API overhead.

### Enabling linkset

Drupal core has the linkset endpoint turned off by default. Turn it on at **Configuration > Web services > Linkset** (`/admin/config/services/linkset`), or with Drush:

```sh
drush config:set system.feature_flags linkset_endpoint true -y
```

### The Druxt module

Install the [Druxt module](https://www.drupal.org/project/druxt) on Drupal, as for every Druxt site. `drupal/druxt` 1.3.1 requires JSON:API Menu Items, so that module is installed with it. `auto` falls back to it when linkset is off.

### The proxy and static sites

With `druxt.proxy.api` on, the module proxies the linkset endpoint, `/system/menu/**`, on the site. It is proxied unprefixed, and under each language prefix Drupal serves. When the build can't read the languages from Drupal, it uses the prefixes `druxt.prefixes` sets. The browser then reads menus from the site.

A static build, as `nuxt generate` makes it, has no server to proxy:

- Its pages contain their menus, as an anonymous visitor may see them.
- A visitor who arrives signed in gets the page's menus read again once the page has hydrated, with their own access. A page that a server build prerenders does the same.
- That takes a browser that has the visitor's token. With `druxt.proxy.api` on and `druxt.auth.exposeToken` off, only a server has it, so on a static build the page keeps its menus.
- When the browser has to read a menu, for such a visitor, after a sign-in or on a language it has not seen, it asks Drupal.
- For that request, Drupal needs CORS headers for the site's origin on the linkset path and on `/jsonapi`. Set them in `cors.config` of Drupal's `services.yml`.

### Reducing JSON:API data

The two JSON:API sources take a query. Linkset takes none.

```ts
export default defineNuxtConfig({
  druxt: { menu: { query: { requiredOnly: true } } },
})
```

How many requests a menu costs in a cold process:

| Source                                | Requests | Why                                                              |
| ------------------------------------- | -------- | ---------------------------------------------------------------- |
| Linkset                               | One      | The read takes the answer the detection got.                     |
| JSON:API Menu Items, with no query    | One      | The same.                                                        |
| JSON:API Menu Items, with a query set | Two      | Detection asks with no query, then the read requests the fields. |
| Menu link content                     | Two      | Detection requests one link, then the read requests the menu.    |

## DruxtMenu

```vue
<DruxtMenu name="main" :max-depth="2" label="Main navigation" />
```

| Prop                                                         | Type              | Default          | Description                                                                                       |
| ------------------------------------------------------------ | ----------------- | ---------------- | ------------------------------------------------------------------------------------------------- |
| `name`                                                       | `string`          | `main`           | The menu's machine name.                                                                          |
| `depth`                                                      | `number`          | `0`              | How many levels to render below the top, whatever level that is. `0` renders every level.         |
| `minDepth`                                                   | `number`          | `0`              | The first level to render, as Drupal counts levels, `1` for the top. Its children take its place. |
| `maxDepth`                                                   | `number`          |                  | The last level to render. Every level when not set.                                               |
| `parentId`                                                   | `string`          |                  | The link the tree starts below, such as `views_view:views.recipes.page_1`.                        |
| `label`                                                      | `string`          |                  | The navigation's accessible name, its `aria-label`. Left out when not set.                        |
| `collapsible`                                                | `boolean`         | `false`          | Renders a disclosure button on each link with children, which hides them until it is opened.      |
| `langcode`                                                   | `string`          |                  | The language to read the menu under. The route's langcode when not set.                           |
| `v-model`                                                    | `DruxtMenuLink[]` |                  | The menu's items as a tree. Items from the parent render with no request.                         |
| `v-model:open`                                               | `string[]`        |                  | The ids of the open items. Unbound, the menu keeps its own, starting at the active trail.         |
| `itemClass`, `parentClass`, `parentWrapperClass`             | class             |                  | Classes for a link, a link with children, and a list of children.                                 |
| `itemComponent`, `parentComponent`, `parentWrapperComponent` | `string`          | `li`, `li`, `ul` | The element or component of each.                                                                 |

Because each instance cuts the tree to the levels it shows, a header and a footer instance of `main` share one request. A hydrated page makes none.

### Markup

<!-- cspell:ignore vbscript (a URL scheme) -->

Without a wrapper of the site's, a menu renders:

```html
<nav class="druxt-menu druxt-menu--main">
  <ul class="druxt-menu__items">
    <li class="druxt-menu__item druxt-menu__item--active druxt-menu__item--active-trail">
      <a href="/en" class="druxt-menu__link druxt-menu__link--active" aria-current="page">Home</a>
    </li>
  </ul>
</nav>
```

- `druxt-menu__item--active-trail` marks the current page's link and each link above it.
- `--active` and `aria-current` mark the link to the page itself. When a depth cuts the active link off, the deepest link the menu renders on the trail gets `aria-current`.
- Links go through Druxt's own `a`, so no router active class reaches them. Druxt's classes show the state.
- A link with no URL renders as text. So does one with a `javascript:`, `data:`, `vbscript:` or `blob:` URL.
- `druxt.classes.menu: false` drops every menu class, as `druxt.classes` does for the other parts.
- A menu with no links renders no element, whatever the site set on it.
- Set `label` when a page has more than one navigation, so a screen reader can tell them apart. No menu source gives Drupal's own label for the menu, so Druxt adds none. A menu block passes its block's label.
- `<DruxtMenu :wrapper="false" />` renders the `ul` with no `nav` around it, for a site that has its own. It skips the site's wrapper components too.

With `collapsible`:

- A link with children has a `button.druxt-menu__toggle` with `aria-expanded`. Its children are `hidden` until it is opened.
- An open item has `druxt-menu__item--expanded`.
- The button's name is `druxt.menu.toggleLabel`, which is `Show %title submenu` by default. It is one string, or a map by langcode.

### Wrapper components

`DruxtMenu` renders the most specific wrapper component the site registers. For the `main` menu on an English page, it looks for these names, in order:

1. `DruxtMenuMainEn`
2. `DruxtMenuDefaultEn`
3. `DruxtMenuMain`
4. `DruxtMenuDefault`

A wrapper declares `druxtMenuProps` and calls `useDruxtMenu()`. Both are auto-imported:

```vue
<script setup lang="ts">
const props = defineProps(druxtMenuProps)
const { items, trail, isOpen, toggle } = useDruxtMenu(props)
</script>

<template>
  <ul>
    <DruxtMenuItem v-for="item in items" :key="item.id" :item="item" />
  </ul>
</template>
```

A wrapper gets three props: `items`, the menu's `name`, and the `parentId` when the instance sets one.

`useDruxtMenu()` returns:

| Name             | What it is                                                                       |
| ---------------- | -------------------------------------------------------------------------------- |
| `items`          | The menu's links as a tree, cut to the instance's depth and parent.              |
| `name`           | The menu's machine name.                                                         |
| `trail`          | The links of the active trail, from the top of the menu down to the active link. |
| `open`           | The ids of the open items. Writing it updates `v-model:open`.                    |
| `isOpen(id)`     | Whether an item is open.                                                         |
| `toggle(id)`     | Opens a closed item, or closes an open one.                                      |
| `siblingsOf(id)` | The links at a link's level, under the same parent. The link itself is included. |
| `find(term)`     | The links that match a search. See [Searching a menu](#searching-a-menu).        |
| `model`          | The module's `v-model`, the items. Writing it updates the module and its parent. |

`trail`, `siblingsOf()` and `find()` read the whole menu, whatever the instance's depth.

Items a wrapper writes to `model` render in place of Drupal's, in the browser. A change of the menu's name or language replaces them, and so does a flush of the menus, unless a parent binds `v-model`.

A wrapper can render Druxt's own items with `<slot />`. Attributes on the slot go to each item of the top level, as on 1.x: `<slot class="card" />` puts the class on each.

## DruxtMenuItem

`DruxtMenuItem` renders one link and its children inside a `DruxtMenu`. Outside one it doesn't render anything. Its one prop is `item`, a `DruxtMenuLink`.

A menu's `item` and `parent` slots render in place of its markup. `item` renders a link without children, and `parent` a link with children. Each gets `{ item, open, toggle }`:

```vue
<DruxtMenu name="main">
  <template #item="{ item }">
    <li><NuxtLink :to="item.url">{{ item.title }}</NuxtLink></li>
  </template>
</DruxtMenu>
```

## The item model

Each link is a `DruxtMenuLink`:

| Field         | Type              | Description                                                                                         |
| ------------- | ----------------- | --------------------------------------------------------------------------------------------------- |
| `id`          | `string`          | The link's id, such as `standard.front_page`. From a linkset, its place in the tree, such as `3.0`. |
| `parent`      | `string`          | The id of the link above it.                                                                        |
| `title`       | `string`          | The link's title, in the page's language.                                                           |
| `url`         | `string`          | A site path under the language prefix, or an external URL.                                          |
| `external`    | `boolean`         | Whether the URL leaves the site.                                                                    |
| `weight`      | `number`          | Its order among its siblings. Links of one weight are in the order of their titles, as in Drupal.   |
| `depth`       | `number`          | Its level, `1` for the top.                                                                         |
| `active`      | `boolean`         | Whether it links to the current page.                                                               |
| `activeTrail` | `boolean`         | Whether it is an ancestor of the current page's link, or that link.                                 |
| `current`     | `boolean`         | Whether it stands for the current page when a depth cuts the active link off.                       |
| `children`    | `DruxtMenuLink[]` | The links below it.                                                                                 |
| `entity`      | `JsonApiResource` | The JSON:API resource the link was read from. Only a JSON:API source sets it.                       |

A link's `entity` has the attributes 1.x added to it: `url` from menu link content, and `link.uri` and a `null` top-level `parent` from JSON:API Menu Items.

A link's `url` is under the prefix the site serves the language at, which needn't be the langcode, such as `/uk` for `en-gb`. A path already under it is left as Drupal wrote it. A fragment or a query alone, such as `#details`, stays on the current page. A menu asked without a langcode is the default language's, and is read once with the same menu asked by that langcode.

## Searching a menu

<!-- cspell:ignore Crème brûlée strasse Straße (accented titles) -->

`useDruxtMenu().find(term)` searches the whole menu with no request, because the menu is already held.

- A link matches when its title holds the term, or when the title of any link above it does. `find('mod')` returns the Modules section and every link below it.
- The match ignores case and accents in the page's language. `find('creme')` finds `Crème brûlée`, and `find('strasse')` finds `Straße`.
- Each result has `ancestors`: the titles above it, from the top down. They show where a link sits, such as `Docs › Modules`.

```vue
<script setup lang="ts">
const props = defineProps(druxtMenuProps)
const { find } = useDruxtMenu(props)
const term = ref('')
</script>

<template>
  <input v-model="term" type="search" />
  <ul>
    <li v-for="link in find(term)" :key="link.id">
      <NuxtLink :to="link.url">{{ link.title }}</NuxtLink>
      <small>{{ link.ancestors.join(' › ') }}</small>
    </li>
  </ul>
</template>
```

## The store

`useDruxtMenuStore()` is auto-imported. It stores each menu's links, flat, by language prefix.

| Action                                    | What it does                                                  | Returns         |
| ----------------------------------------- | ------------------------------------------------------------- | --------------- |
| `get({ name, prefix?, query?, source? })` | Gets a menu's links, from the store when it has them.         | The links, flat |
| `flush({ prefix? })`                      | Empties the menus of a prefix, or of every prefix.            | Nothing         |
| `resetSource()`                           | Forgets the source `auto` found. The next read detects again. | Nothing         |

The module flushes the store and resets the source when the visitor signs in or out in the browser. That way, a menu read for one visitor never shows to the next.

The tree helpers have no framework code. Import them from `@druxt/menu/tree`: `buildTree()`, `markTrail()`, `trailIds()`, `trailLinks()`, `siblingsOf()`, `flatten()` and `findLinks()`.

```ts
import { buildTree, markTrail } from '@druxt/menu/tree'

const links = await useDruxtMenuStore().get({ name: 'main', prefix: 'es' })
const tree = markTrail(buildTree(links || [], { maxDepth: 2 }), {
  path: '/es/recetas',
  prefix: 'es',
})
```

## Menu blocks

A Drupal menu block renders through `@druxt/blocks`. Its bundled `DruxtBlockSystemMenuBlock` renders a `DruxtMenu` for the block's menu, levels and label. See the [Blocks module](https://druxtjs.org/modules/blocks).

## Errors

Development warns in the console with these codes, and the development tools note them on the menu:

| Code           | Meaning                                                                                                                                                      |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `DRUXT_E09001` | The module can't read any menu source, so menus render empty. Turn on linkset, install JSON:API Menu Items, or give the visitor access to menu link content. |
| `DRUXT_E09002` | A source failed to answer the detection, other than with a 403 or a 404. The menu renders empty, and the next read asks again.                               |

## Known limitations

- Drupal core has the linkset endpoint off by default, so `auto` reads JSON:API Menu Items until a site turns it on.
- Links render through a custom `NuxtLink`. A link prefetches its page when the visitor points at it or focuses it, and never as it scrolls into view.

## Coming from 1.x

- An item is a `DruxtMenuLink`, where 1.x's was `{ entity, children }`. Read `item.title`, `item.url` and `item.parent` from every source. A link read from a linkset has no `entity`, because a linkset has no JSON:API resource. Set `druxt.menu.source: 'jsonapi_menu_items'` for a wrapper that reads `item.entity`.
- The default markup is a `nav` with a `ul` of `li`, where 1.x rendered each item in a `div`. An item in the active trail has the class `druxt-menu__item--active-trail`, where 1.x gave it `active-trail`. A theme's `.active-trail` rule needs the new name. A link with no URL renders as text with no element around it, where 1.x rendered a `span`.
- A menu read that fails is an error, unless Drupal answered a 403 or a 404. Development shows the error in place of the menu, and production renders no menu. 1.x rendered an empty menu when a read of JSON:API Menu Items failed, and gave no error.
- `getMenuLinkUrl()` is gone. Read a link's `url`, which each source sets.
- `druxt.menu.jsonApiMenuItems` is `druxt.menu.source`. The 1.x option still names its source, with a build warning: `false` reads `menu_link_content`, and `true` reads `jsonapi_menu_items`. Without either, `auto` asks linkset first.
- 1.x generated Storybook stories for each menu. 2.x has no Storybook integration. In development, the Druxt tab in Nuxt DevTools lists the page's menus, with each one's source and trail.

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/menu
- Community Discord server: https://discord.druxtjs.org
