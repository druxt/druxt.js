<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/views/banner.svg" alt="DruxtViews renders Drupal Views with filters, pagination and sorting">

# DruxtViews

[![npm](https://badgen.net/npm/v/@druxt/views)](https://www.npmjs.com/package/@druxt/views)
[![dev](https://badgen.net/npm/v/@druxt/views/dev)](https://www.npmjs.com/package/@druxt/views/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> Drupal Views components for Druxt with support for filters, pagination and sorting.

DruxtViews renders a Drupal View in Nuxt. It reads the view's results through Drupal's [JSON:API Views](https://www.drupal.org/project/jsonapi_views) module, with its contextual filters, exposed filters, sort and pager. Each row renders through `@druxt/entity` when that module is installed, and a wrapper component of the site's can render the whole view.

![Example DruxtView page component](https://druxtjs.org/images/druxt-views-page.png)

## Install

> Included with [`@druxt/site`](https://druxtjs.org/modules/site). Install it separately only when composing modules yourself.

```sh
npm i @druxt/views @druxt/entity
```

`@druxt/entity` renders the rows. A site whose wrappers render the rows of every view can leave it out. See [the default row output](#the-default-row-output).

It needs Nuxt `^4.4.4`, and Node `^22.19.0`, `^24.11.0` or `>=26.0.0`. Drupal needs the [JSON:API Views](https://www.drupal.org/project/jsonapi_views) module.

### Development releases

Every change merged to a release line is published under the `dev` tag:

```sh
npm i @druxt/views@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## Quick start

Add the module to `nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  modules: ['@druxt/entity', '@druxt/views'],
  druxt: {
    baseUrl: 'https://api.umami.demo.druxtjs.org',
  },
})
```

The module installs `@druxt/core` itself, which requires `druxt.baseUrl`.

Then render a view by its machine name and its display:

```vue
<template>
  <DruxtView view-id="promoted_items" display-id="block_1" />
</template>
```

`DruxtView` reads the view's configuration entity, then its results from `/jsonapi/views/<view>/<display>`, under the URL's language.

- A signed-in visitor reads the configuration with their token. A token's scope can allow fewer reads than the anonymous role, and Drupal then answers with no view. The configuration is then read again as the anonymous visitor, and the view renders as it does signed out.
- A view whose configuration nobody can read still reads its results, as on 1.x. Its rows render in the default view mode, with no exposed controls. Filters and a sort aren't sent then, from the URL or from a parent, because nothing says which the display exposes. For a view placed on a page, the URL's page isn't sent either, because nothing says which pager is the view's. A `page` from a parent is sent. Development warns on each such read.

## DruxtView

| Prop           | Type                   | Default   | Description                                                                  |
| -------------- | ---------------------- | --------- | ---------------------------------------------------------------------------- |
| `viewId`       | `string`               | Required  | The view's machine name.                                                     |
| `displayId`    | `string`               | `default` | The display's machine name.                                                  |
| `uuid`         | `string`               |           | The view's uuid. The view is then read by uuid, not by machine name.         |
| `arguments`    | `(string \| number)[]` |           | Contextual filter values, in the order the display declares its arguments.   |
| `filters`      | `object`               |           | The exposed filter values, keyed by identifier. Bind with `v-model:filters`. |
| `sort`         | `string`               |           | The exposed sort's `sort_by` value. Bind with `v-model:sort`.                |
| `page`         | `number`               |           | The pager's zero-based page. Bind with `v-model:page`.                       |
| `itemsPerPage` | `number`               |           | The pager's page size, where the display lets a request set it.              |
| `pageUrl`      | `(page) => string`     |           | Gives a page's URL. With it the pager's controls are links. A route sets it. |
| `settings`     | `object`               |           | Settings for this view. See [Settings](#settings).                           |
| `langcode`     | `string`               |           | The language to read under. It is the route's langcode when not set.         |
| `wrapper`      | `boolean \| object`    |           | An element around the view, or `false` for no wrapper component.             |
| `v-model`      | `DruxtViewResults`     |           | The results: `{ resources, included, count, links }`.                        |

Only what is set is sent to Drupal, so a view with no props beside its ids requests its own defaults.

`v-model:filters`, `v-model:sort` and `v-model:page` each work unbound, so a view with no parent state keeps its own. A page that binds them can sync them to the URL. A change to any of them reads the results again. A change to the filters or the sort goes back to the first page, unless the page changes with it. Drupal gets only the filters and the sort the display exposes, as on 1.x.

A view with no rows renders no element, as Drupal hides an empty block display. It still renders when its display has an exposed filter, an exposed sort or an empty area. The custom text of an empty area renders where the rows would be, each in a `<div>`, as on 1.x. A text area with a text format is not rendered. A page past the last of a display with a pager still renders its pager, for a reader to go back with.

### Wrapper components

`DruxtView` renders the most specific wrapper component the site registers. For `view-id="frontpage"` and `display-id="page_1"` on an English page, it looks for these names, in order:

1. `DruxtViewFrontpagePage1En`
2. `DruxtView<Uuid>Page1En`
3. `DruxtViewFrontpageEn`
4. `DruxtViewFrontpagePage1`
5. `DruxtView<Uuid>En`
6. `DruxtView<Uuid>Page1`
7. `DruxtViewPage1En`
8. `DruxtViewFrontpage`
9. `DruxtView<Uuid>`
10. `DruxtViewPage1`

1.x looked for the same names. `<Uuid>` is the uuid of the view's configuration entity in Pascal case, with no hyphens, such as `C3b2c1a0000040008000000000000001`. A wrapper named for the display alone, such as `DruxtViewPage1`, renders every view's display of that name.

A wrapper declares `druxtViewProps`, which is auto-imported:

```vue
<script setup lang="ts">
const props = defineProps(druxtViewProps)
</script>

<template>
  <ul>
    <li v-for="resource in props.resources" :key="resource.id">
      {{ resource.attributes?.title }}
    </li>
  </ul>
</template>
```

| Wrapper prop | Type                | Description                                                                      |
| ------------ | ------------------- | -------------------------------------------------------------------------------- |
| `view`       | `DruxtViewConfig`   | The view's configuration entity.                                                 |
| `resources`  | `JsonApiResource[]` | The rows, as JSON:API resources.                                                 |
| `included`   | `JsonApiResource[]` | Everything the rows reference, when the request included any.                    |
| `count`      | `number`            | What JSON:API Views reported as `meta.count`. See [The pager](#the-pager).       |
| `links`      | `object`            | The result document's links, which a pager reads for its pages.                  |
| `model`      | `object`            | The exposed filter values.                                                       |
| `pager`      | `DruxtViewPager`    | The display's pager, with its `type`, `itemsPerPage`, `exposed` and `id` values. |
| `langcode`   | `string`            | The language the view was read under.                                            |

A template in `DruxtView`'s default slot renders in place of a wrapper component, with the same props as its scope. The scope also has the rows as `results`, their 1.x name:

```vue
<DruxtView view-id="promoted_items" display-id="block_1">
  <template #default="{ resources }">
    <ul>
      <li v-for="resource in resources" :key="resource.id">{{ resource.attributes?.title }}</li>
    </ul>
  </template>
</DruxtView>
```

### The default row output

A view with no wrapper component of its own renders its rows the way its display says to. The site doesn't need to write anything for a view to render.

The display's row plugin decides how:

| Row plugin             | Rendered as                                                | Props                                          |
| ---------------------- | ---------------------------------------------------------- | ---------------------------------------------- |
| `entity:<entity type>` | One `DruxtEntity` per row, in the display's row view mode  | `type`, `uuid`, `mode`, `langcode`             |
| `fields`               | One `DruxtField` per field the display lists, in its order | `type`, `uuid`, `field`, `display`, `langcode` |

Notes on the rows:

- `langcode` is the URL's language, not the row resource's langcode. A row arrives in the default language, so passing its own langcode loads the wrong translation.
- A fields row doesn't get a `mode`. It has no view mode, and its formatter is the one configured in the view, which arrives as `display`.
- A `type` field, which is the row's bundle, goes to `DruxtField` as `node_type` for a node, the name JSON:API gives it. The bundle's label is read from Drupal, for a reader who may see the content type.
- An excluded field doesn't render anything. The field order is the display's.
- A display inherits its row plugin and its field list from the `default` display when it does not override them.
- Each row with a self link is put in the Druxt store, so a `DruxtField` in a fields row doesn't request it again.

`DruxtEntity` and `DruxtField` come from `@druxt/entity`. This package does not depend on it or import it. It reads the component registry:

- With `@druxt/entity` installed, the rows render through it.
- Without it, the default output is empty when the display's row plugin is an entity row. A wrapper still gets the rows as `resources`, with their relationships, and the site renders them itself.
- Without it, a fields row renders each field's value as text when the value is a string, a number or a boolean.

The site's code doesn't need to change when `@druxt/entity` is installed. A site that renders its own rows keeps working, and installing the package switches the default rows to entity rendering.

A wrapper renders the whole view with `<slot />`: the default controls around the rows. Each part is a slot of its own too, under its 1.x name, for a wrapper that places them itself:

| Slot      | Renders                                                       |
| --------- | ------------------------------------------------------------- |
| `default` | Every part below, in this order: filters, sorts, rows, pager. |
| `results` | The rows alone, or the empty area's custom text with no rows. |
| `filters` | The form of the display's exposed filters.                    |
| `sorts`   | The list of the display's exposed sorts.                      |
| `pager`   | The display's pager.                                          |

Attributes on a slot go to what it renders, as on 1.x. `<slot name="results" class="card" />` puts the class on each row, and `<slot name="pager" class="card" />` puts it on the pager. The custom text of an empty area doesn't take them.

A wrapper that renders its own listing does not render the slot.

## Settings

A view takes its settings from `druxt.views` in `nuxt.config`, from a wrapper component's own `druxt` settings, and from the `settings` prop. The prop takes precedence over the wrapper, and the wrapper takes precedence over `druxt.views`. They are merged key by key, as on 1.x. A `query` key that one of them sets stays when another sets a different key. A list replaces the list before it.

| Setting               | Type                  | Default | Description                                                                  |
| --------------------- | --------------------- | ------- | ---------------------------------------------------------------------------- |
| `query.include`       | `string[]`            |         | The relationships to include with the rows, such as `field_tags`.            |
| `query.bypassCache`   | `boolean \| function` | `false` | Reads the results from Drupal even when the store or a cache has them.       |
| `query.resourceTypes` | `string[]`            |         | The rows' resource types to limit the fields of, such as `node--article`.    |
| `query.bundleFilter`  | `boolean`             | `false` | Adds the resource types of the display's bundle filter to that list.         |
| `query.fields`        | `string[]`            |         | The fields Drupal sends of each of those types, with the row's id.           |
| `route`               | `boolean`             | `true`  | Keeps the view's filters, sort and page in the URL. See [The URL](#the-url). |

```vue
<DruxtView
  view-id="promoted_items"
  display-id="block_1"
  :settings="{ query: { include: ['field_tags'] } }"
/>
```

The `druxt.views` options can also be given where the module is listed, as on 1.x. Each then takes precedence over the same key of `druxt.views`. A `baseUrl` given there is used when `druxt.baseUrl` is not set:

```ts
export default defineNuxtConfig({
  modules: [['@druxt/views', { route: false }]],
})
```

A listing often needs an include. A row's taxonomy terms and its referenced content are in the document only as includes, and the view's own parameters cannot ask for them. A wrapper gets the included resources as `included`.

`query.resourceTypes`, `query.bundleFilter` and `query.fields` are 1.x's field settings. With a resource type listed, a row of that type arrives with its id and the fields `query.fields` lists, and no others. The response is then smaller, which suits a wrapper that renders a few fields itself:

```vue
<DruxtView
  view-id="promoted_items"
  display-id="block_1"
  :settings="{ query: { resourceTypes: ['node--article'], fields: ['title'] } }"
/>
```

A row rendered through `DruxtEntity` or `DruxtField` reads the fields it lacks from Drupal. Leave these settings off for the default row output: each row is put in the Druxt store with the fields it arrives with.

`query.bypassCache` can be a function, in a wrapper's settings or in the `settings` prop. It is called with the Nuxt app for each read, and reads past the store when it answers `true`. 1.x called it with the component.

A page that `nuxt generate` made has the results the build read. With [`druxt.static.hybrid`](https://druxtjs.org/modules/core#static-builds), for a static site beside a live Drupal, a view that sets `query.bypassCache` reads its results again once the page has hydrated. The page's rows stay when that read fails, unless Drupal refuses it with a 401 or a 403. On any other static site the view shows what the build read, because the site is served with no Drupal at run time.

A wrapper sets its own with `defineOptions`:

```vue
<script setup lang="ts">
defineOptions({ druxt: { query: { include: ['field_tags'] } } })
const props = defineProps(druxtViewProps)
</script>
```

## Default controls

A view with no wrapper renders controls for the state its display exposes, as a Drupal view page does:

- **`DruxtViewFilters`** is a form with one text input for each exposed filter. It sends the values when it is submitted.
- **`DruxtViewSorts`** is a list with one button for each exposed sort. The one in use is marked pressed. The list's label is the one the display's exposed form gives its sorts, such as "Sort by".
- **`DruxtViewPager`** is a previous and a next control, with the labels the view sets. It renders for a `full` or a `mini` pager. Where the page is kept in the URL, each is a link to that page, which lets a crawler find it. That is so for a view on a page and for a view's own route. Elsewhere each is a button.

A control renders only when the display has what it controls. Each one writes the matching model, so a parent that binds `v-model:filters`, `v-model:sort` or `v-model:page` hears the change, and a [view page](#view-pages) puts it in the URL. A new filter or sort goes back to the first page.

They are plain defaults with no styles. A wrapper replaces any of them with its own markup and binds the model on `DruxtView`. Each component is registered, so a wrapper can also use one directly:

```vue
<DruxtViewFilters v-model="filters" :filters="exposedFilters(view, 'page_1')" />
```

`exposedFilters()`, `exposedSorts()` and `pagerLabels()` read a display's exposed handlers from the view's configuration. They are exported from `@druxt/views/runtime`.

A taxonomy filter exposed as a select renders as a text input here, because the view's configuration does not hold the terms. See [Exposed filters](#exposed-filters).

## Exposed filters

`v-model:filters` binds a display's exposed filter values, keyed by each filter's identifier. Drupal validates them as it would a submitted exposed form.

For a display that exposes a `title` filter:

```vue
<script setup lang="ts">
const filters = ref({ title: 'pasta' })
const page = ref(0)
</script>

<template>
  <DruxtView view-id="recipes" display-id="page_1" v-model:filters="filters" v-model:page="page" />
</template>
```

A filter with an exposed operator takes the operator under the operator's own identifier. A grouped filter takes its group under the group's identifier. Drupal's exposed form sends each the same way:

```ts
const filters = ref({ title: 'pasta', title_op: 'contains' })
```

The view sends these to Drupal with the filter's value, and keeps them in the URL. The default form has a text input for each filter. For a grouped filter it takes the number of a group, as Drupal's own form sends it. The form keeps an operator that the page set.

Most filters take text. A filter with named parts, such as a range, takes an object of them, and a filter with several values takes a list:

```ts
const filters = ref({ price: { min: '5', max: '20' }, tags: ['12', '15'] })
```

The default form shows an empty input for such a value, and keeps the value until text is typed over it.

A taxonomy filter can be exposed in two ways:

- As a **select**, it takes term ids. A decoupled site does not usually hold them. The only ids a listing has are those of the terms its current rows reference, and those shrink as the reader filters.
- As a **textfield**, it takes term **names**, comma separated, which Views validates and converts. This is usually the better choice for a decoupled site. It filters by the labels the site already displays, and doesn't need a second request to translate them.

A value that doesn't match anything is not an error. Views' exposed input validation raises a form error in Drupal, but over JSON:API it returns an empty result. A filter value that matches no term, and one that matches no row, both come back as zero rows.

## The pager

`count` is what JSON:API Views reports as `meta.count`. It is not always a total, so read it with the `pager` prop:

| `pager.type` | What `count` is                                                                     |
| ------------ | ----------------------------------------------------------------------------------- |
| `full`       | The total number of rows.                                                           |
| `mini`       | The offset plus the rows, plus one when a next page exists. It grows with the page. |

With a `mini` pager, nine articles at six per page report 7 on the first page and 9 on the second.

`pager.itemsPerPage` is the display's configured page size. `pager.exposed` says whether the display exposes the page size, so the `itemsPerPage` prop may set it.

Drupal reads each pager's page from its place in `page`, by the pager's ID. A view sends its page there: page 2 of a pager with the ID 1 is `page=0,2`. Give each view on a Drupal page its own pager ID in the view's pager settings.

## The store

`useDruxtViewsStore()`, from `@druxt/views/runtime`, stores each view's results. Two `DruxtView` instances that ask Drupal the same thing share one entry.

```ts
import { useDruxtViewsStore } from '@druxt/views/runtime'

const store = useDruxtViewsStore()
const results = await store.getResults({ viewId: 'promoted_items', displayId: 'block_1' })
```

| Action                                                             | What it does                                                           | Returns                                                                                  |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `getResults({ viewId, displayId, query?, prefix?, bypassCache? })` | Gets a view's results, from the store when it has them.                | `{ resources, included, count, links }`, or `undefined` when Drupal's answer has no data |
| `flushResults({ viewId?, displayId?, prefix? })`                   | Empties the results it names. With no `viewId`, it empties everything. | Nothing                                                                                  |

`getResults()` does not reject when its request fails, as on 1.x. It answers the results the store has, as after a read past them with `bypassCache`, and `undefined` when it has none. 1.x answered `false` there.

A `DruxtView` on the page reads again when its results are flushed, as a sign-out does through the Druxt store's `clearCache()`. It keeps its rows until the answer arrives. A view also shows the newer results that another view of the same query stores when it reads past the store with `query.bypassCache`.

A view given its results by `v-model` renders them, and doesn't read any results. It still reads the view's configuration, and renders an error when Drupal can't be reached for it. The results are for the view, display, arguments, language and exposed state they were given with. When one of those changes, such as the page, the view reads its own results and hands them to the `v-model`, unless the parent gives new ones with the change.

As on 1.x, a view whose results cannot be read renders as a view with no rows. Drupal may refuse the visitor, JSON:API Views may not serve the display, or Drupal may be away. In development the console shows the view and the status. The view reads again at the next flush, such as the one a sign-in makes.

Rows on the page go when Drupal refuses the next read. After a clear of every view's results, such as `clearCache()`, they go when that read fails for any reason, as on 1.x. They go in the same way when the view changes to another `view-id`, `display-id`, language or set of arguments, and its results cannot be read. Any other failure keeps them, such as one after a change of filter, sort or page.

`viewQuery(viewId, displayId, model)` builds the `query` from contextual filter values, exposed filters, a page, a page size and a sort. It is exported from `@druxt/views/runtime`, with the helpers that read a display's options: `displayOption()`, `viewRow()` and `viewFieldRows()`.

## The URL

A view placed on a page keeps its exposed filters, its sort and its page in the URL's query. A reload, or a link someone shares, then shows the same results.

```text
/recipes-and-more?filter[difficulty]=easy&sort=created&page=2
```

- An exposed filter is under `filter[<identifier>]`, the sort under `sort`, and the page under `page`.
- A filter's named parts and its several values are each under a key below the filter's own: `filter[price][min]=5` and `filter[tags][0]=12`. Parts are read up to five levels deep.
- A value back at its default is removed, and the rest of the query stays as it is.
- A filter change replaces the history entry. The pager's and the sorts' controls add one, and the back button then returns to the results before. The pager's controls are links to their pages.
- The view follows the URL when something else changes it, such as the back button. It leaves a URL it read as the link wrote it, and shows the page the URL names with a filter.
- A view whose `display-id` changes takes what the new display owns of the URL, such as its own pager's page. One whose `view-id` changes opens again, at the new view's filters, sort and page in the URL.
- The view opens with the values in the URL, on the server too.

On a page with more than one view, each view keeps to its own keys. Its page goes in its pager's place in `page`, as Drupal reads it: `?page=0,2` is page 2 of the pager with ID 1. Give each view's pager its own ID in the view's pager settings. Views share a filter only when their filters have the same identifier.

The `route` setting turns this off: `:settings="{ route: false }"` for one view, or `druxt.views.route: false` for every view. A view with it off still opens with the values of its own keys in the URL. After that it neither writes the URL nor follows it. When its `display-id` changes, it opens the new display at that display's page in the URL. When its `view-id` changes, it opens the new view with the values of that view's keys.

A parent that binds `v-model:filters`, `v-model:sort` or `v-model:page`, or passes one of them, keeps that state itself. The view then leaves the URL alone, for as long as the parent does so. A [view page](#view-pages) keeps its state in the URL under Drupal's own names, by its `query` option.

## View pages

`druxt.views.pages` gives a view a route of its own. Each key is a route pattern, and its value specifies the view to render there:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  druxt: {
    views: {
      pages: {
        '/recipes/:tag?': { viewId: 'recipes', displayId: 'page_1', arguments: ['tag'] },
      },
    },
  },
})
```

| Option      | Type       | Default   | Description                                                                             |
| ----------- | ---------- | --------- | --------------------------------------------------------------------------------------- |
| `viewId`    | `string`   |           | The view's machine name.                                                                |
| `displayId` | `string`   | `default` | The display's machine name.                                                             |
| `arguments` | `string[]` |           | The pattern's path parameters that feed the contextual filters, in the display's order. |
| `query`     | `boolean`  | `true`    | Keeps the exposed filters, the sort and the page in the URL's query.                    |

Because a view takes its arguments by position, the list ends at the first parameter the path leaves out. `/recipes` reads the view with no argument, and `/recipes/pasta` with one.

The query uses Drupal's own names: each exposed filter under its identifier, the sort under `sort_by` and the page under `page`. That makes `/recipes/pasta?title=soup&page=2` a link to that listing, and a reload renders it again. A filter's named parts and its several values are each under a key below it, as Drupal's exposed form sends them: `price[min]=5` and `tags[]=12`. A change to a filter or to the sort goes back to the first page. A change made while a navigation waits on a route middleware keeps the change before it.

Drupal is asked only for the filters the display exposes. Any other key in the query, such as a campaign's `utm_source` or a `?preview` flag with no value, is not sent. It stays in the URL as the link wrote it. The first page is asked for with no `page`, as Drupal's own links do, so it is read once whether the URL names page 0 or none.

Each pattern also gets a route under the prefix of each language Drupal serves prefixed, such as `/es/recipes/:tag?`. A prefix outside ASCII, such as `français`, is routed as written and as a browser sends it, `fran%C3%A7ais`. When the build can't read the languages from Drupal, the routes go under the prefixes `druxt.prefixes` sets.

The routes are built from `nuxt.config`. A page that Drupal's settings add is not routed. A view page that Drupal itself serves at a path does not need an entry here: the router resolves it. See [Routes and blocks](#routes-and-blocks).

## Routes and blocks

- With [`@druxt/router`](https://druxtjs.org/modules/router), a path that Drupal resolves to a View page renders through `DruxtView`. The module registers `DruxtRouterView` for it, which takes the view and the display from the route.
- That route keeps the exposed filters, the sort and the page in the URL's query, as a `druxt.views.pages` route does. On either route a filter change replaces the history entry, the pager and the sorts add one, and the URL's hash stays.
- A site's own `DruxtRouterView` component replaces it.
- With [`@druxt/blocks`](https://druxtjs.org/modules/blocks), a Views block renders through `DruxtView`, for the view and display the block's plugin names.

## Storybook

1.x generated Storybook stories for each view. 2.0 has no Storybook integration. The Druxt tab in Nuxt DevTools lists the page's views and their wrapper candidates in development. A site maintains its stories itself, as it does for any Vue component.

## Coming from 1.x

- `DruxtViewsViewMixin` is gone. A wrapper declares `druxtViewProps`, and gets the rows as `resources`. `@druxt/compat` keeps the mixin.
- `DruxtView`'s `v-model` is the results. The filters, the sort and the page are `v-model:filters`, `v-model:sort` and `v-model:page`, where 1.x's `v-model` was one object of them.
- `viewId` is required. A view given its `uuid` alone does not render, so pass `view-id` with it.
- A view's own route keeps its state under Drupal's names, such as `?difficulty=easy&sort_by=created&page=1`. 1.x kept it under `filter[difficulty]`, `sort` and the pager's place in `page`, as a view placed on a page still does.
- A view with no rows renders no element, unless its display has an exposed form, an empty area or a pager on a later page. 1.x rendered its wrapper.
- The default controls are `DruxtViewFilters`, `DruxtViewSorts` and `DruxtViewPager`, with no wrapper components of their own. The filters form applies when it is submitted, where 1.x's applied each change.
- The sorts render whenever the display exposes one, each as a button, and a new sort goes back to the first page. 1.x rendered them only with the exposed form's sort order option on, each as a link that kept the page.
- The `header`, `attachments_before` and `attachments_after` slots are gone. A wrapper renders that markup from the `view` it is handed.
- The store is `useDruxtViewsStore()`. `getResults()` returns `{ resources, included, count, links }`, where 1.x returned Drupal's document. `flushResults()` takes no `hash`, and empties the whole language of a display. `@druxt/compat` keeps `druxt/views/getResults` and `$store.state['druxt/views']` as they were.
- A `query.bypassCache` function is called with the Nuxt app, not the component.
- A view with `query.bypassCache` on a generated page reads its results again in the browser only with `druxt.static.hybrid`. 1.x did so on every static site.
- `DruxtView` has no `type` prop. 1.x's was the resource type of the view's configuration, which is always `view--view`.

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/views
- Community Discord server: https://discord.druxtjs.org
