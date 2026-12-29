<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/breadcrumb/banner.svg" alt="DruxtBreadcrumb: breadcrumb trails from the Drupal Decoupled Router">

# DruxtBreadcrumb

[![npm](https://badgen.net/npm/v/@druxt/breadcrumb)](https://www.npmjs.com/package/@druxt/breadcrumb)
[![dev](https://badgen.net/npm/v/@druxt/breadcrumb/dev)](https://www.npmjs.com/package/@druxt/breadcrumb/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> A page's breadcrumb trail in Nuxt, from the Drupal Decoupled Router or a Drupal menu.

DruxtBreadcrumb builds the breadcrumb trail of the current page. It has two sources. From Drupal's Decoupled Router, it looks up the page and every path above it. The trail follows the site's path aliases without configuration. From a menu, it follows the menu's active trail.

![Example DruxtBreadcrumb component](https://druxtjs.org/images/druxt-breadcrumb.png)

## Install

> Included with [`@druxt/site`](https://druxtjs.org/modules/site). Install it separately only when composing modules yourself.

```sh
npm i @druxt/breadcrumb
```

It needs Nuxt `^4.4.4`, and Node `^22.19.0`, `^24.11.0` or `>=26.0.0`.

## Quick start

Add the module to `nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  modules: ['@druxt/breadcrumb'],
  druxt: {
    baseUrl: 'https://api.umami.demo.druxtjs.org',
  },
})
```

The module installs `@druxt/core` and `@druxt/router` itself. Core requires `druxt.baseUrl`. A trail from a menu is an optional integration: it needs `@druxt/menu` installed and in the modules. The breadcrumb does not install it, and a trail from the router works without it. The package's types import a type from `@druxt/menu`. A project that turns TypeScript's `skipLibCheck` off needs it installed for a type check. Nuxt turns `skipLibCheck` on.

Then render the trail of the current page:

```vue
<template>
  <DruxtBreadcrumb />
</template>
```

## Options

Set these under `druxt.breadcrumb`. Options given inline in the `modules` list, as in `['@druxt/breadcrumb', { homeLabel: 'Start' }]`, go over those under `druxt.breadcrumb`, as they did in 1.x. An inline `baseUrl` is used only when `druxt.baseUrl` is not set.

| Option      | Type                          | Default | Description                                                   |
| ----------- | ----------------------------- | ------- | ------------------------------------------------------------- |
| `homeLabel` | `string` or a map by langcode |         | The home crumb's text. See [The home crumb](#the-home-crumb). |

## DruxtBreadcrumb

```vue
<DruxtBreadcrumb path="/recipes/pasta" :home="false" />
```

| Prop       | Type           | Default | Description                                                                      |
| ---------- | -------------- | ------- | -------------------------------------------------------------------------------- |
| `path`     | `string`       |         | The path to build the trail for. The current route's path when not set or empty. |
| `home`     | `boolean`      | `true`  | Starts the trail with the home crumb.                                            |
| `menu`     | `string`       |         | A menu's machine name, such as `main`, whose active trail gives the crumbs.      |
| `langcode` | `string`       |         | The language to build the trail in. The route's langcode when not set.           |
| `v-model`  | `DruxtCrumb[]` |         | The crumbs. Crumbs from the parent render in place of the trail it builds.       |

### Sources

**The router** is the default.

- The page and each path above it are looked up through the Decoupled Router, such as `/en/recipes/borscht` and then `/en/recipes`.
- The lookups run at once, and go through the router store. A page the router has already resolved costs no request.
- A path above the page that Drupal does not know, or whose lookup fails, is left out.
- Druxt's own sign-in pages, its login page and its callback, are no path of Drupal's and are not looked up. Their trail is the home crumb.

**A menu** is the source with `menu="main"`.

- The trail is the links from the top of the menu down to the page's link.
- A page that is not a link of the menu, such as a recipe under Recipes, ends the trail with its route's title.
- The breadcrumb and a `DruxtMenu` of the same menu share one read.

### Markup

Without a wrapper of the site's, a trail renders:

```html
<nav class="druxt-breadcrumb" aria-label="Breadcrumb">
  <ol class="druxt-breadcrumb__items">
    <li class="druxt-breadcrumb__item"><a href="/en" class="druxt-breadcrumb__link">Home</a></li>
    <li class="druxt-breadcrumb__item">
      <a href="/en/recipes" class="druxt-breadcrumb__link">Recipes</a>
    </li>
    <li class="druxt-breadcrumb__item" aria-current="page">Borscht with pork ribs</li>
  </ol>
</nav>
```

- The current page is the last item. It renders as text, with `aria-current="page"`.
- A trail with no crumbs renders no element. The front page with `:home="false"` is one.
- `druxt.classes.breadcrumb: false` drops the classes.

### The home crumb

<!-- cspell:ignore Inicio (Spanish, in a home label) -->

The home crumb links to the front page, under the page's language prefix. `druxt.breadcrumb.homeLabel` labels it.

- A site with one language sets a string.
- A multilingual site sets a map by langcode, because one string labels every language.
- The breadcrumb maps the page's URL prefix, such as `uk`, to its langcode, such as `en-gb`. A map keyed by the prefix is read too.

```ts
export default defineNuxtConfig({
  druxt: { breadcrumb: { homeLabel: { en: 'Home', es: 'Inicio' } } },
})
```

Without a `homeLabel` for the language:

- A menu trail takes the title of the menu's own link to the front page, such as a Spanish menu's `Inicio` on `/es` pages.
- A router trail says `Home`. So does a menu trail whose menu has no link to the front page.

### Wrapper components

`DruxtBreadcrumb` renders a wrapper component when the site registers one. On an English page it looks for `DruxtBreadcrumbDefaultEn`, then `DruxtBreadcrumbDefault`.

A wrapper declares `druxtBreadcrumbProps` and calls `useDruxtBreadcrumb()`. Both are auto-imported. A wrapper gets one prop, `crumbs`.

`useDruxtBreadcrumb()` returns:

| Name      | What it is                                                                        |
| --------- | --------------------------------------------------------------------------------- |
| `crumbs`  | The crumbs, from the top down.                                                    |
| `current` | The current page's crumb, when the trail has one.                                 |
| `levels`  | The levels of the trail. Each is a `crumb` with its `siblings`.                   |
| `model`   | The module's `v-model`, the crumbs. Writing it updates the module and its parent. |

Crumbs a wrapper writes to `model` render in place of the breadcrumb's own, in the browser. A change of the path, the menu, `home` or the language replaces them, and so does a flush of its routes or its menu, unless a parent binds `v-model`.

A level's `siblings` are the menu links beside its crumb, with the crumb's own link. With them, a menu trail can render a dropdown at each level. The siblings are empty for the home crumb, and for every crumb of a router trail.

```vue
<script setup lang="ts">
const props = defineProps(druxtBreadcrumbProps)
const { levels } = useDruxtBreadcrumb(props)
</script>

<template>
  <ol>
    <li v-for="level in levels" :key="level.crumb.text">
      <select v-if="level.siblings.length">
        <option v-for="link in level.siblings" :key="link.id" :selected="link.activeTrail">
          {{ link.title }}
        </option>
      </select>
      <NuxtLink v-else-if="level.crumb.to" :to="level.crumb.to">{{ level.crumb.text }}</NuxtLink>
      <span v-else>{{ level.crumb.text }}</span>
    </li>
  </ol>
</template>
```

## The crumb model

Each crumb is a `DruxtCrumb`:

| Field     | Type      | Description                                                                              |
| --------- | --------- | ---------------------------------------------------------------------------------------- |
| `text`    | `string`  | The crumb's text. It is the route's label, or the menu link's title.                     |
| `to`      | `string`  | The path it links to. It is not set for the current page, or for a menu link to nowhere. |
| `current` | `boolean` | Whether it is the current page's crumb.                                                  |

## Errors

| Code           | Meaning                                                                                             |
| -------------- | --------------------------------------------------------------------------------------------------- |
| `DRUXT_E10001` | Drupal gave no route for the page, so the breadcrumb has nothing to build its trail from.           |
| `DRUXT_E10002` | The breadcrumb has a `menu` prop, but `@druxt/menu` is not installed. Add it to the site's modules. |

## Known limitations

- A menu trail reads the menu as `@druxt/menu` does. Drupal core's linkset endpoint, which is off by default, is used once a site turns it on.
- Crumb links render through a custom `NuxtLink`. A link prefetches its page when the visitor points at it or focuses it, and never as it scrolls into view.

## Coming from 1.x

- A router trail's home crumb says `Home`, or the language's `homeLabel`, and the front page is not looked up for it. 1.x labelled it with the front page route's label, as Drupal gave it in each language. A multilingual site sets `homeLabel` as a map by langcode.
- 1.x generated Storybook stories for the breadcrumb. 2.x has no Storybook integration.

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/breadcrumb
- Community Discord server: https://discord.druxtjs.org
