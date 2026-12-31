<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/blocks/banner.svg" alt="DruxtBlocks renders Drupal blocks and block regions in Nuxt">

# DruxtBlocks

[![npm](https://badgen.net/npm/v/@druxt/blocks)](https://www.npmjs.com/package/@druxt/blocks)
[![dev](https://badgen.net/npm/v/@druxt/blocks/dev)](https://www.npmjs.com/package/@druxt/blocks/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

DruxtBlocks renders Drupal's block layout in Nuxt. `DruxtBlockRegion` renders the blocks Drupal places in a theme's region, in their order, each where its visibility conditions show it. `DruxtBlock` renders one block anywhere in a layout. Each of Drupal core's block plugins has a bundled default. A site themes any block with a component named for its plugin, region and theme.

![Example DruxtBlockRegion component](https://druxtjs.org/images/druxt-block-region.png)

## Install

> Included with [`@druxt/site`](https://druxtjs.org/modules/site). Install it separately only when composing modules yourself.

```sh
npm i @druxt/blocks
```

The module installs `@druxt/core` itself. The bundled defaults hand off to `@druxt/entity`, `@druxt/menu`, `@druxt/breadcrumb` and `@druxt/views`, so install the ones whose blocks the site places.

## Quick start

Add the module to `nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  modules: ['@druxt/blocks'],
  druxt: {
    baseUrl: 'https://api.umami.demo.druxtjs.org',
    blocks: { themes: ['umami'] },
  },
})
```

Then render a region of the theme in a layout or a page:

```vue
<template>
  <DruxtBlockRegion name="header" theme="umami" />
</template>
```

## Options

The options go under `druxt` in `nuxt.config.ts`. Options given inline in the `modules` list, as in `['@druxt/blocks', { themes: ['umami'] }]`, go over those under `druxt.blocks`, as they did in 1.x. An inline `baseUrl` is used only when `druxt.baseUrl` is not set.

| Option                      | Type               | Default                                        | Description                                                         |
| --------------------------- | ------------------ | ---------------------------------------------- | ------------------------------------------------------------------- |
| `blocks.themes`             | `string[]`         | Every theme with placements, less admin themes | The themes the server serves.                                       |
| `blocks.query.fields`       | `string[]`         | None                                           | More placement attributes to keep.                                  |
| `blocks.visibility.unknown` | `'hide' \| 'show'` | `hide`                                         | `hide` or `show` a block whose condition the frontend cannot check. |

The admin themes are `claro`, `default_admin`, `seven`, `gin` and `adminimal_theme`.

<!-- cspell:ignore adminimal (a contributed admin theme) -->

### Reducing Block data

Each placement keeps its plugin, region, theme, weight, status, settings, visibility and dependencies. `query.fields` keeps more of its attributes:

```ts
export default defineNuxtConfig({
  druxt: { blocks: { query: { fields: ['langcode'] } } },
})
```

## Vue.js components

### DruxtBlockRegion

```vue
<DruxtBlockRegion name="header" theme="umami" />
```

| Prop       | Type     | Default              | Description                                               |
| ---------- | -------- | -------------------- | --------------------------------------------------------- |
| `name`     | `string` | `content`            | The region's machine name, from the theme's block layout. |
| `theme`    | `string` | Required             | The machine name of the Drupal theme, such as `umami`.    |
| `langcode` | `string` | The route's langcode | The language the placements are read in.                  |

| Slot                    | Slot props                | What it renders                                                               |
| ----------------------- | ------------------------- | ----------------------------------------------------------------------------- |
| `default`               | `{ blocks, name, theme }` | Every visible block, or the template given in place of a wrapper.             |
| `[drupal_internal__id]` | None                      | One visible block, by its placement's machine name, such as `umami_branding`. |

- The region renders no element of its own. Its blocks render in place, in weight order.
- A region with no visible block doesn't render anything.
- A wrapper gets the visible placements as `blocks`, and a slot for each block, by its machine name.
- A block takes the attributes its slot is rendered with, such as `<slot name="umami_branding" class="top" />`. The default slot gives its attributes to every block.
- Each block has a ref on the region, named by its machine name.
- The wrapper candidates are the region and theme, then `Default`, such as `DruxtBlockRegionHeaderUmami`, `DruxtBlockRegionHeader` and `DruxtBlockRegionDefault`.

### DruxtBlock

```vue
<DruxtBlock id="umami_branding" />
```

| Prop       | Type     | Default              | Description                                                                         |
| ---------- | -------- | -------------------- | ----------------------------------------------------------------------------------- |
| `id`       | `string` | None                 | The placement's machine name, from Drupal's block layout, such as `umami_branding`. |
| `uuid`     | `string` | None                 | The placement's uuid. It is used before `id`.                                       |
| `block`    | `object` | None                 | The placement itself, as a region gives it. It is used before `uuid` and `id`.      |
| `langcode` | `string` | The route's langcode | The language the placement is read in.                                              |

- A block renders a `div.druxt-block.druxt-block--<plugin>`, such as `druxt-block--system-branding-block`, around what its wrapper renders.
- With `block`, it doesn't make a request.
- With `id` or `uuid`, it reads its theme's placements, or the one placement alone.
- With none of the three, development renders `DRUXT_E08002`.
- A block with no wrapper doesn't render anything, and the development tools list it with the wrappers it looked for.
- A placement whose `label_display` is visible renders its label as `h2.druxt-block__label` before its content, for each bundled default.

Its wrapper candidates are 1.x's. The plugin with its derivative comes before the plugin alone. Each is named by region and theme as well, and `Default` comes last:

```js
;[
  'DruxtBlockSystemBrandingBlockHeaderUmami',
  'DruxtBlockSystemBrandingBlockHeader',
  'DruxtBlockSystemBrandingBlockUmami',
  'DruxtBlockSystemBrandingBlock',
  'DruxtBlockDefault',
]
```

### The bundled defaults

Each bundled default has no root element of its own, and renders inside the block's element.

| Plugin                    | Default                           | Renders                                                                                                                                                                                                                   |
| ------------------------- | --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `block_content`           | `DruxtBlockBlockContent`          | The block content entity, through `DruxtEntity`, with no request for the placement. Nothing for a placement with no content dependency.                                                                                   |
| `page_title_block`        | `DruxtBlockPageTitleBlock`        | The route's label in `h1.druxt-block__page-title`, when it owns the page's title.                                                                                                                                         |
| `system_main_block`       | `DruxtBlockSystemMainBlock`       | The page, `NuxtPage`.                                                                                                                                                                                                     |
| `system_powered_by_block` | `DruxtBlockSystemPoweredByBlock`  | `Powered by Drupal`, linked to drupal.org.                                                                                                                                                                                |
| `system_menu_block`       | `DruxtBlockSystemMenuBlock`       | `DruxtMenu` for the block's menu and levels, with the block's label as its name. A block that expands only the active trail makes it collapsible. Nothing, label included, for a menu with no link at the block's levels. |
| `system_breadcrumb_block` | `DruxtBlockSystemBreadcrumbBlock` | `DruxtBreadcrumb`.                                                                                                                                                                                                        |
| `views_block`             | `DruxtBlockViewsBlock`            | `DruxtView` for the view and display the plugin names.                                                                                                                                                                    |
| `system_branding_block`   | `DruxtBlockSystemBrandingBlock`   | `img.druxt-branding__logo`, `a.druxt-branding__name` linking to the front page, and `p.druxt-branding__slogan`, each as the block's settings turn it on.                                                                  |
| `language_block`          | `DruxtBlockLanguageBlock`         | `ul.druxt-language-switcher` of `li.druxt-language-switcher__item`, each with an `a.druxt-language-switcher__link` to the page in that language.                                                                          |
| `help_block`              | `DruxtBlockHelpBlock`             | Nothing.                                                                                                                                                                                                                  |
| `local_actions_block`     | `DruxtBlockLocalActionsBlock`     | Nothing.                                                                                                                                                                                                                  |
| `local_tasks_block`       | `DruxtBlockLocalTasksBlock`       | Nothing.                                                                                                                                                                                                                  |
| `system_messages_block`   | `DruxtBlockSystemMessagesBlock`   | Nothing.                                                                                                                                                                                                                  |

A default that hands off to a module the site does not install doesn't render anything, with `DRUXT_E08004` in development.

#### The silent four

- Help, local actions, local tasks and status messages show Drupal's own pages and messages. A decoupled page doesn't have those. That is why their defaults render no element.
- A site that has something to show for one gives it a wrapper of its own, such as `DruxtBlockSystemMessagesBlock.vue`. The wrapper renders as it decides.
- A site's component under a bundled default's name always replaces the default, and none of the default's rules apply to it.

#### The page title

- `useDruxtPageTitle()` gives the page one owner of its `h1`.
- The bundled page title claims it, and so does a full-mode `DruxtEntity` for the route's entity. Whichever renders first owns it, and the other renders no title.

#### The language switcher

- Each link goes to the entity's translation in that language, by its alias, else its own path.
- A language the entity has no translation in links to its canonical path, with `--untranslated`.
- The page's own language has `aria-current="true"`.
- On a page with no entity, each link swaps the language prefix.
- On a page of the site's own, a language gets a link only when the site has that page under the language's prefix. With no such page in any language, the block doesn't render anything.

#### Branding

- The name, slogan and logo come from `site.name`, `site.slogan` and `site.logo` in Druxt's settings. `@druxt/core` fills them from Drupal's decoupled settings, and `nuxt.config.ts` wins over those.
- With the name turned on and no `site.name`, the block's label is the name.
- With nothing to show, as on a backend that doesn't publish site settings, the block renders no element.

#### Views

- The block's own page size, `items_per_page`, is not sent yet, because Drupal answers a size outside the display's exposed options with no rows.
- The view shows its own page size, and development notes `DRUXT_E08005`.
- A wrapper inside the block reads the size from `useDruxtBlockContext()`, as `settings.itemsPerPage`, to apply where the display allows it. Import `useDruxtBlockContext` from `@druxt/blocks/runtime`.

### Theming a block

A site's wrapper for a plugin takes precedence over the bundled default, such as `DruxtBlockSystemBrandingBlockUmami.vue` for Umami's branding block:

```vue
<script setup lang="ts">
const props = defineProps(druxtBlockProps)
const { label } = useDruxtBlock(props)
</script>

<template>
  <NuxtLink to="/" class="site-name">{{ label }}</NuxtLink>
</template>
```

A site's wrapper with no root element of its own declares `druxtRootless`. It then renders inside the block's element, which holds the block's classes and the site's attributes:

```vue
<script setup lang="ts">
defineOptions({ druxtRootless: true })
defineProps(druxtBlockProps)
</script>

<template>
  <h2>{{ block?.attributes.settings.label }}</h2>
  <p>Content</p>
</template>
```

A site's `DruxtBlockDefault` no longer catches the plugins that have a [bundled default](#the-bundled-defaults), because each resolves that first. Theme such a plugin with a wrapper named for it. Any other plugin, such as core's `search_form_block`, still gets `DruxtBlockDefault`.

## Composables

A wrapper declares its props, and passes them to its composable. Nuxt auto-imports the props objects and the composables in this table.

| Composable                   | Props                   | What it returns                                                                |
| ---------------------------- | ----------------------- | ------------------------------------------------------------------------------ |
| `useDruxtBlock(props)`       | `druxtBlockProps`       | The `block`, its `settings`, `plugin`, `pluginId`, `label` and `labelVisible`. |
| `useDruxtBlockRegion(props)` | `druxtBlockRegionProps` | The region's visible `blocks`, its `name` and its `theme`.                     |

- `druxtBlockProps` is `block`, the placement.
- `druxtBlockRegionProps` is `blocks`, `name` and `theme`.
- `pluginId` is the plugin's derivative, such as the menu `main` of `system_menu_block:main`.
- `labelVisible` is true when the placement's `label_display` is `visible`.
- Without props, the values come from the `DruxtBlock` or the `DruxtBlockRegion` that renders the wrapper.

`@druxt/blocks/runtime` also exports `useDruxtBlockContext()`, for a component inside a block, and `useDruxtPlacements()`, for the page's placements. Its `useDruxtBlockVisibility()` checks a placement against the current page, as a region does. `@druxt/blocks/visibility` exports `isVisible()`, `pagePath()` and `pluginParts()`, which don't use Vue or Nuxt.

## Placements

The Nuxt server reads a theme's block placements from Drupal's `/jsonapi/block/block`, once for each language. It holds them until a Druxt cache clear, `POST /api/_druxt/cache/clear`.

- The browser reads them from the site, at `/api/_druxt/blocks/<theme>/<lang>`, and never from Drupal.
- The browser's bundle doesn't include any placement.
- A generated site's pages hold their placements, so a client navigation doesn't need a server.
- The server serves the themes in `druxt.blocks.themes`. When that is not set, it serves every theme in which Drupal places blocks, less the admin themes.
- A disabled placement is not served.
- After a cache clear in the browser, as a sign-in or a sign-out makes, a region reads its placements again, and so does a block named by `id` or `uuid`. Each shows what it had until they arrive.

Drupal lists placements only to a role that may see them:

- Grant the role the build signs in with **access druxt resources**, from the [Druxt module](https://www.drupal.org/project/druxt), or **administer blocks**.
- Set the build credentials in `druxt.build.auth`, or in `DRUXT_BUILD_CLIENT_ID` and `DRUXT_BUILD_CLIENT_SECRET`, with a scope that grants that role.
- When Drupal refuses the read, the build stops with `DRUXT_E08001`, which lists the permissions.
- When the placements cannot be read for another reason, the build warns, and every region renders nothing until the next build.

### Visibility

A region checks each placement's conditions against the page:

| Condition       | Checked against                              |
| --------------- | -------------------------------------------- |
| `request_path`  | The page's path, without its language prefix |
| `language`      | The page's language                          |
| `entity_bundle` | The bundle of the route's entity             |
| `node_type`     | The type of the route's node                 |

A `request_path` pattern also matches the path Drupal gives the page's entity, such as `/node/1` or `/taxonomy/term/5`.

The language prefix is the one the site serves the page's language at, which isn't always the langcode, such as `/spanish` for `es`. A block limited to some pages shows on those pages under it.

Any other condition cannot be checked in the frontend, such as `user_role`, `current_theme` or a contributed module's. Such a block is hidden from every visitor, and development notes `DRUXT_E08003` on it. A `DruxtBlock` named by `id` or `uuid` leaves such a placement out too.

### Blocks for some visitors only

The placements are the same for each visitor. The server reads them once for each language, with the build's credentials, and keeps them for the pages it renders. A cached page and a static page have them the same way.

1.x read the placements with each visitor's own access, so Drupal listed a block limited to a role to that role alone. In 2.x, such a block does this:

- By default it shows to nobody, the visitors with the role included.
- With `druxt.blocks.visibility.unknown: 'show'` it shows to every visitor, an anonymous one too. Set it only on a site where no block is limited by who the visitor is.
- Drupal lists a placement to the build only when the build's own account passes its conditions and the block's own access. A block for anonymous visitors only, such as the user login block, is missing when the build signs in, whatever the setting.

```ts
export default defineNuxtConfig({
  druxt: { blocks: { visibility: { unknown: 'show' } } },
})
```

To show a block to some visitors only, leave the setting at `hide`. Render the block from the site's own code, where the site knows its visitor. A `DruxtBlock` renders the placement it is given through `block`, whatever its conditions:

```vue
<script setup lang="ts">
import { useDruxtPlacements } from '@druxt/blocks/runtime'

const { loggedIn } = useDruxtAuth()
const { placement } = await useDruxtPlacements().one('editor_tools')
</script>

<template>
  <DruxtBlock v-if="loggedIn" :block="placement" />
</template>
```

- The build's account needs to pass the block's conditions too. Otherwise the server doesn't have the placement to give, and the read fails with a 404.
- A placement's own settings are public, because the site serves the placements to every visitor.
- What a block reads from Drupal, such as its content, is read with the visitor's own access.

## Error codes

| Code           | What it means                                                                                                        |
| -------------- | -------------------------------------------------------------------------------------------------------------------- |
| `DRUXT_E08001` | Drupal refused the read of a theme's block placements, at build or on the server. The message lists the permissions. |
| `DRUXT_E08002` | A `DruxtBlock` has none of `id`, `uuid` and `block`, so it has no placement to render.                               |
| `DRUXT_E08003` | A placement has a visibility condition the frontend cannot check, such as `user_role`, so it is hidden.              |
| `DRUXT_E08004` | A bundled block wrapper hands off to a module the site does not install, such as `DruxtMenu` without `@druxt/menu`.  |
| `DRUXT_E08005` | A Views block has its own page size, `items_per_page`, which is not sent yet. The view shows its own page size.      |

## Known limitations

- Drupal's JSON:API listing leaves out a placement whose visibility has a context-dependent condition, such as an entity bundle, a node type or a role, and no `request_path`. Drupal checks block access against the JSON:API request itself. A placements resource in the Druxt Drupal module is the planned answer.
- A Views block renders its own display. An attachment display attached to it is left out.
- A menu block reads the menu as `@druxt/menu` does, and Drupal core has the linkset endpoint off by default.
- Links the bundled defaults render go through a custom `NuxtLink`. A link prefetches its page when the visitor points at it or focuses it, and never as it scrolls into view.

## Coming from 1.x

- The placements are the same for each visitor, where 1.x read them with each visitor's own access. A block limited to a role is hidden from every visitor by default. See [Blocks for some visitors only](#blocks-for-some-visitors-only).
- An empty Pages setting passes, and its negation fails, as in Drupal. 1.x hid a block whose `request_path` condition was empty, and showed it when the condition was negated.
- A region's wrapper gets `blocks` and a slot for each visible block only. 1.x gave it every placement of the region, hidden ones too. A hidden block may be one limited to a role, which every visitor would then see. A wrapper that showed a block on some pages only lists those pages in the block's Pages setting.
- A placement keeps only the attributes a block renders from, and `query.fields` adds to them. 1.x kept every attribute unless `query.fields` limited them. A wrapper that reads another attribute, such as `langcode` or `provider`, lists it in `query.fields`.
- 1.x generated Storybook stories for each block. 2.x has no Storybook integration. In development, the development tools list each block with no wrapper, with the wrappers it looked for.

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/blocks
- Community Discord server: https://discord.druxtjs.org
