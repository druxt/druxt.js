<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/site/banner.svg" alt="DruxtSite: a decoupled Drupal site out of the box">

# DruxtSite

[![npm](https://badgen.net/npm/v/@druxt/site)](https://www.npmjs.com/package/@druxt/site)
[![dev](https://badgen.net/npm/v/@druxt/site/dev)](https://www.npmjs.com/package/@druxt/site/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

DruxtSite is the whole Druxt framework in one Nuxt module. Install it, and the site has routing, entities, views, menus, breadcrumbs and blocks. Its layout renders the Drupal theme's block regions around each page, with the page's content where the theme's main block sits. Start here for a decoupled Drupal site. Compose the modules yourself only when you want less than that.

![Drupal Umami Parity demo](https://druxtjs.org/images/umami.png)

## Install

```sh
npm i @druxt/site
```

The module installs `@druxt/core`, `@druxt/schema`, `@druxt/router`, `@druxt/entity`, `@druxt/views`, `@druxt/menu`, `@druxt/breadcrumb` and `@druxt/blocks` itself.

## Quick start

Add the module to `nuxt.config.ts`, with the address of the Drupal site:

```ts
export default defineNuxtConfig({
  modules: ['@druxt/site'],
  druxt: {
    baseUrl: 'https://api.umami.demo.druxtjs.org',
  },
})
```

A site with pages, and no `app.vue` or layout of its own, now renders the theme's regions on every page.

The module does three more things:

- It adds a default layout, which renders the whole site from `DruxtSite`. It is added when the site has no layouts directory.
- It turns the file proxy on. With the proxy on, the site's images come through its own host. Set `druxt.proxy.files` to change that.
- At build, it checks what Drupal offers. It logs a line and falls back for anything missing. See [The build's checks](#the-builds-checks).

## Options

The settings go under `druxt.site` in `nuxt.config.ts`. A decoupled settings source fills the same keys from Drupal, and the config takes precedence. Options given inline in the `modules` list, as in `['@druxt/site', { layout: false }]`, go over those under `druxt.site`, as they did in 1.x. An inline `baseUrl` is used only when `druxt.baseUrl` is not set.

| Option                     | Type       | Default                       | Description                                                            |
| -------------------------- | ---------- | ----------------------------- | ---------------------------------------------------------------------- |
| `druxt.site.theme`         | `string`   | Read at build                 | The Drupal theme whose block layout the site renders, such as `umami`. |
| `druxt.site.regions`       | `string[]` | The regions of the placements | The regions, in the order the site renders them.                       |
| `druxt.site.regionsHidden` | `string[]` | None                          | The regions the site leaves out, by name.                              |
| `druxt.site.name`          | `string`   | None                          | The site's name, for the head's title template and the branding block. |
| `druxt.site.slogan`        | `string`   | None                          | The site's slogan, for the branding block.                             |
| `druxt.site.logo`          | `string`   | None                          | The URL of the site's logo, for the branding block.                    |
| `druxt.site.favicon`       | `string`   | None                          | The URL of the site's favicon, for the head's icon.                    |
| `druxt.site.layout`        | `boolean`  | `true`                        | Adds the default layout when the site has no layouts directory.        |

Notes on the options:

- Without `theme`, the build reads the themes that have block placements. It takes the first theme of `druxt.blocks.themes` that has placements. Without one, it takes the first theme by name, and the admin themes are not counted.
- Without `regions`, the site renders the distinct regions of the theme's placements, in the placements' weight order. That is not the theme's order. Set this list for a real layout, as Drupal's theme info lists the regions, or write a wrapper.
- An empty `regions` list renders no region, and the page alone.
- A name in `regionsHidden` that the theme does not have is harmless.

### The build's checks

The build asks Drupal for the theme and the branding. When either is missing, it falls back and doesn't stop.

| Log line       | What was missing                                                                          | The fallback                                                                     |
| -------------- | ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `DRUXT_E11002` | The build could not sign in to or reach Drupal.                                           | No default theme, and the decoupled settings are not checked.                    |
| `DRUXT_E11002` | The block placements could not be read, or Drupal doesn't place any.                      | No default theme. Set `druxt.site.theme`, or `DruxtSite` renders the page alone. |
| `DRUXT_E11003` | Drupal doesn't publish decoupled settings, refused the build's reader, or did not answer. | The branding from `druxt.site`, the theme and regions from the placements.       |

- Drupal's `decoupled_settings` module publishes the decoupled settings. When Drupal refuses the build's reader, grant the build's role the `read decoupled settings` permission.
- `@druxt/core` reads the decoupled settings into Druxt's settings, when the server starts and on a Druxt cache clear. The site module needs them, so it warns at build when Drupal publishes none. See [Settings from Drupal](https://druxtjs.org/modules/core#settings-from-drupal).
- The theme is not read when `druxt.site.theme` is set.
- `nuxt prepare` runs none of the checks.

## Vue.js components

### DruxtSite

```vue
<DruxtSite theme="umami" />
```

`DruxtSite` renders the theme's regions in order. Each region is a `DruxtBlockRegion`.

| Prop         | Type                | Default              | Description                                                        |
| ------------ | ------------------- | -------------------- | ------------------------------------------------------------------ |
| `theme`      | `string`            | `druxt.site.theme`   | The machine name of the Drupal theme, such as `umami`.             |
| `langcode`   | `string`            | The route's langcode | The language the regions render in.                                |
| `wrapper`    | `boolean \| object` | None                 | An element around the module, or `false` for no wrapper component. |
| `modelValue` | `string[]`          | None                 | The module's `v-model`, which is the regions.                      |

| Slot       | Slot props                                          | What it renders                                                     |
| ---------- | --------------------------------------------------- | ------------------------------------------------------------------- |
| `default`  | `{ regions, theme, langcode, pageUnplaced, props }` | Every region in order, or the template given in place of a wrapper. |
| `[region]` | None                                                | One region, by its machine name, such as `header`.                  |

- The regions are `druxt.site.regions`. Without that setting, they are the regions the theme's placements name. The regions in `druxt.site.regionsHidden` are left out.
- A list given through `v-model` renders in place of those regions, in its order, until the parent takes it away. A parent that binds `v-model` without a list gets the regions the site renders.
- `props` is 1.x's map of each region's `DruxtBlockRegion` props, for a 1.x wrapper that binds `props[region]`.
- Attributes a wrapper gives a region's slot, such as `<slot name="header" class="top" />`, go to its `DruxtBlockRegion`. Each region has a ref on `DruxtSite`, named for the region.
- The page renders where the theme's main block is placed.
- When no rendered region holds the main block, the page renders after the regions, and development logs `DRUXT_E11004`. This happens when the theme has no regions, or when the site hid the content region. This way, a site never loses its page.
- When the main block's visibility conditions hide it on a page, that page renders after the regions too. Drupal adds the page's content itself in that case.
- A theme the site doesn't serve placements for has no regions, whatever `druxt.site.regions` lists. That is a theme Drupal doesn't place blocks in, or an admin theme that `druxt.blocks.themes` doesn't list. For such a theme the page renders alone, and development logs `DRUXT_E11004` with the theme's name.
- A failed read of the placements is a different case. `DruxtSite` renders its error in development, and nothing in production.
- Without a theme, `DruxtSite` renders the page alone, and logs `DRUXT_E11001` once.

Drupal places blocks in regions, and says nothing about where a region is on the page. A wrapper named for the theme lays the regions out, each in a slot of its name. `DruxtSite` looks for `DruxtSite<Theme>`, such as `DruxtSiteUmami`, then `DruxtSiteDefault`.

```vue
<!-- components/druxt/DruxtSiteUmami.vue -->
<script setup lang="ts">
const props = defineProps(druxtSiteProps)
const { pageUnplaced } = useDruxtSite(props)
</script>

<template>
  <div class="site">
    <header><slot name="pre_header" /><slot name="header" /></header>
    <main><slot name="content" /><NuxtPage v-if="pageUnplaced" /></main>
    <footer><slot name="footer" /></footer>
  </div>
</template>
```

The default slot renders every region, and a template can take it over:

```vue
<DruxtSite>
  <template #default="{ regions, theme, langcode, pageUnplaced }">
    <DruxtBlockRegion v-for="region in regions" :key="region" :name="region" :theme="theme" :langcode="langcode" />
    <NuxtPage v-if="pageUnplaced" />
  </template>
</DruxtSite>
```

With `druxt.site.name` set, the head's title reads `Page title | Site name`. The front page's title is the site's name and slogan, as Drupal titles it. The favicon follows `druxt.site.favicon`.

## Composables

### useDruxtSite()

A wrapper declares `druxtSiteProps`, and passes its props to `useDruxtSite(props)`. Both are auto-imported.

| `druxtSiteProps` | Type       | Description                                                                                  |
| ---------------- | ---------- | -------------------------------------------------------------------------------------------- |
| `regions`        | `string[]` | The theme's regions the site renders, in order.                                              |
| `theme`          | `string`   | The theme, such as `umami`.                                                                  |
| `pageUnplaced`   | `boolean`  | Whether the page renders after the regions, because no rendered region shows the main block. |

| `useDruxtSite()` returns | Type                               | Description                                                              |
| ------------------------ | ---------------------------------- | ------------------------------------------------------------------------ |
| `regions`                | `ComputedRef<string[]>`            | The regions the site renders, in order.                                  |
| `theme`                  | `ComputedRef<string \| undefined>` | The theme whose block layout the site renders.                           |
| `pageUnplaced`           | `ComputedRef<boolean>`             | Whether the page renders after the regions.                              |
| `regionProps(region)`    | `{ name, theme, langcode }`        | The props for the `DruxtBlockRegion` of one region.                      |
| `model`                  | `Ref`                              | The module's `v-model`. Writing to it updates the module and its parent. |

- Without props, the values come from the `DruxtSite` that renders the wrapper.
- When `pageUnplaced` is true, a wrapper that lays out its own regions renders `<NuxtPage />` itself.

## Error codes

| Code           | What it means                                                                                               |
| -------------- | ----------------------------------------------------------------------------------------------------------- |
| `DRUXT_E11001` | `DruxtSite` has no theme. The site set none, in `druxt.site.theme` or as the prop, and the build read none. |
| `DRUXT_E11002` | The build could not read the block placements, so `DruxtSite` has no default theme.                         |
| `DRUXT_E11003` | Drupal doesn't publish decoupled settings, refused the build's reader, or did not answer.                   |
| `DRUXT_E11004` | No region `DruxtSite` renders holds the theme's main block. The page renders after the regions.             |

## Static sites

A generated site's pages hold their regions in the payload, and the placements with them. A client navigation doesn't read anything for them.

## Coming from 1.x

- `DruxtSite` doesn't render an element until its regions arrive, like every Druxt module with its data. 1.x rendered an empty `div` in the meantime. A server render and a generated page have the regions already.
- 1.x generated Storybook stories for the site. 2.x has no Storybook integration.

## Development

See [druxtjs.org/how-to/contributing](https://druxtjs.org/how-to/contributing).
