# @druxt/compat

The Druxt 1.x API on the 2.x modules, so a 1.x site upgrades in steps. A site adds `@druxt/compat` in place of 1.x's `druxt: { compat: true }`. The 1.x options API keeps working while the site moves its wrappers and modules to the composition API, one at a time.

## Install

```sh
npm i @druxt/compat
```

The module installs `@druxt/core` itself.

It needs Node `^22.19.0`, `^24.11.0` or `>=26.0.0`, and Nuxt `^4.4.4`.

## Quick start

```ts
export default defineNuxtConfig({
  modules: ['@druxt/compat', '@druxt/site'],
  druxt: {
    baseUrl: 'https://api.umami.demo.druxtjs.org',
  },
})
```

A 1.x custom module then runs unchanged:

```js
import { DruxtModule } from 'druxt'

export default {
  name: 'DruxtCustom',
  extends: DruxtModule,
  druxt: {
    componentOptions: ({ type }) => [[type], ['default']],
    async fetchData() {
      this.items = await this.$druxt.getCollection('node--page')
    },
    propsData: ({ items }) => ({ items }),
  },
}
```

## Options

The options go under `compat` in `nuxt.config`.

| Option | Type      | Default | Description                                                                                    |
| ------ | --------- | ------- | ---------------------------------------------------------------------------------------------- |
| `warn` | `boolean` | `true`  | Warns about each 1.x shim in use, and about each `druxt.axios` key. See [Warnings](#warnings). |

## Entry points

| Import                    | What it has                                                                                                                                   |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| `@druxt/compat`           | The Nuxt module.                                                                                                                              |
| `@druxt/compat/runtime`   | `DruxtModule`, the mixins, `createLegacyH`, `createLegacyStore`, `createLegacyAuth`, `addLegacySettings`, `legacyOptionsMixin`, `warnCompat`. |
| `@druxt/compat/types`     | The types of the 1.x `druxt` option and the 1.x `h`.                                                                                          |
| `@druxt/compat/vuex`      | `mapState`, `mapGetters`, `mapActions`, `mapMutations` and `createNamespacedHelpers`.                                                         |
| `@druxt/compat/transform` | `createCompatTransform` and `rewriteVText`, the template rewrites.                                                                            |
| `@druxt/compat/removed`   | `DRUXT_REMOVED`, the list of what 2.x removed from 1.x, each with its code and its 2.x replacement.                                           |

## What it keeps

### The options API `DruxtModule`

A custom module written as `extends: DruxtModule` with a `druxt` option keeps working. It runs on the 2.x contract.

| `druxt` hook       | Called with                                                                  |
| ------------------ | ---------------------------------------------------------------------------- |
| `componentOptions` | The component as `this` and as the argument.                                 |
| `fetchConfig`      | The component as `this`.                                                     |
| `settings`         | The `druxt` option as `this`, then the component and the wrapper's settings. |
| `fetchData`        | The component as `this`, and the settings.                                   |
| `propsData`        | The component as `this` and as the argument.                                 |
| `slots`            | The component as `this`, and the 1.x `h`.                                    |
| `template`         | It is not called, and is passed to the 2.x contract as it is.                |

The component also keeps:

- `value` and `input`, beside `modelValue` and `update:modelValue`. `input` is emitted once for each update of the wrapper, and for a value the module sets itself. It is never emitted for a value the parent set. A parent that sets the value to `undefined` clears `this.model`.
- `this.model`, `this.lang`, `this.$fetch()`, `this.fetchState` and `this.$fetchState`.
- `this.component`, once a fetch has ended. `is` is the wrapper's name, and `options` lists its candidates. `settings` and `slots` are the module's. `propsData` is split into the `props` the wrapper declares and the `$attrs` it does not.
- `getModuleComponents()`, `getModulePropsData()`, `getScopedSlots()`, `getWrapperData()` and `error()`.
- `isFetchCurrent(lang)`, and the `stored` setting of the `druxt` option, from 0.26.0. With `stored`, a module says what it shows and whether the store holds it. It fetches again when a cache clear removes that, and shows what it has until the answer arrives.

`DruxtModule` is registered globally, and can be imported by name.

What `fetchData` wrote to `data()`, and a `model` it set, is sent in the payload, as Nuxt 2's `fetch()` sent it. A hydrating page restores it without a fetch.

### The 1.x `h`

A module's `slots(h)` keeps its `h(tag, { props, attrs, on, nativeOn, key, ref, scopedSlots }, children)` calls.

- A name resolves against the components of the module and of those it extends, then the app's, as 1.x resolved it.
- On a Druxt tag, given by name or by component, `value` and `input` become the 2.x model.
- `h('Nuxt')` renders `NuxtPage`.
- `staticClass` and `staticStyle` join `class` and `style`.
- Vue 3 has no `slot` data attribute, so a slot named from the child is not translated. `refInFor` is not translated either.

### The wrapper mixins

The package has sixteen 1.x mixins. Each is built on the 2.x props object that replaced it. Import them from the 1.x package name, or from `@druxt/compat/runtime`.

| Mixin                     | 1.x package        | What the wrapper gets                                                                                        |
| ------------------------- | ------------------ | ------------------------------------------------------------------------------------------------------------ |
| `DruxtEntityMixin`        | `druxt-entity`     | `entity`, `fields`, `schema`, `langcode`, `context`, `value`, `model` and `classes`.                         |
| `DruxtFieldMixin`         | `druxt-entity`     | `schema`, `relationship`, `errors`, `langcode`, `inner`, `wrapper`, `context`, `value`, `model` and `items`. |
| `DruxtEntityContextMixin` | `druxt-entity`     | `context`.                                                                                                   |
| `DruxtBlocksBlockMixin`   | `druxt-blocks`     | `block`, `langcode` and `settings`.                                                                          |
| `DruxtBlocksRegionMixin`  | `druxt-blocks`     | `blocks`, `name`, `theme` and `langcode`.                                                                    |
| `DruxtBreadcrumbMixin`    | `druxt-breadcrumb` | `crumbs` and `langcode`.                                                                                     |
| `DruxtMenuMixin`          | `druxt-menu`       | `items`, `parentId`, `langcode` and `value`.                                                                 |
| `DruxtRouterMixin`        | `druxt-router`     | `route`, `path` and `langcode`.                                                                              |
| `DruxtRouterEntityMixin`  | `druxt-router`     | `type`, `uuid`, `mode`, `entity`, `entities`, `loading`, `getResource()` and `getEntity()`.                  |
| `DruxtSchemaMixin`        | `druxt-schema`     | `type`, `mode`, `schemaType`, `schema` and `getSchema()`. The schema is in the component's `lang`.           |
| `DruxtSiteMixin`          | `druxt-site`       | `regions`, `theme`, `props` and `langcode`.                                                                  |
| `DruxtViewsViewMixin`     | `druxt-views`      | `view`, `count`, `pager`, `mode`, `langcode`, `context`, `value`, `model`, `results` and `display`.          |
| `DruxtViewsFilterMixin`   | `druxt-views`      | `filter`, `value` and `model`.                                                                               |
| `DruxtViewsFiltersMixin`  | `druxt-views`      | `filters`, `options`, `type`, `value` and `model`.                                                           |
| `DruxtViewsPagerMixin`    | `druxt-views`      | `count`, `options`, `resource`, `type`, `value` and `model`.                                                 |
| `DruxtViewsSortsMixin`    | `druxt-views`      | `options`, `sorts`, `type`, `value` and `model`.                                                             |

- A wrapper keeps its `value`, `model` and `input`. The module's `modelValue` and `update:modelValue` pass through them. A mixin's default for `value` is for a wrapper given neither, and a parent that sets the value to `undefined` clears the `model`.
- A 1.x wrapper read its parent's `context` by default. A Vue 3 wrapper does not, so pass `context` on.
- The schema mixin's `schema` and the router entity mixin's `entity` are `false` while they load, as in 1.x. `$fetchState.pending` follows the loading.
- For a component on the schema mixin with no `fetch()` of its own, `$fetchState.error` is what the load failed with, and `$fetch()` loads the schema again.
- The router entity mixin's `getResource()` and `getEntity()` pass on a `query` and `bypassCache`.
- The schema mixin's `getSchema()` takes what 1.x's `druxtSchema/get` took. A schema is asked for by its `id`, by its `resourceType`, or by its `entityType` and `bundle`. A `mode` and a `schemaType` can go with each.
- The router entity mixin's `entities` is the Druxt store's resources, by type and id, as 1.x mapped them.
- The view mixin reads `results` and `display` from what 2.x passes. `display` is the display the view renders, merged over the default display.
- The view mixin's `pager` is that display's pager option, with its `type` and `options`, or `false`. `mode` is the view mode of the display's entity row, or `default`, and `count` is a number, 0 when Drupal sent none.
- The view mixin's `view` is the view's configuration, read as `view.label`. 1.x passed Drupal's document, read as `view.data.attributes.label`.
- The filters mixin does not emit a change to its `model`, as on 1.x. Its wrapper emits `input` itself.
- A change to the view mixin's `model.page`, `model.sort` or `model.filter` reaches the view's parent as the 2.x `update:page`, `update:sort` and `update:filters`. The parent binds them to paginate, and the page, the sort and the filters it sets are in the `model`. In a view whose parent binds none, a change to the `model` requests nothing.

### The Vuex-like `$store`

`this.$store.state.druxt`, `dispatch('druxt/getResource', …)` and `commit('druxtRouter/setRoute', …)` work on the Pinia stores that core registers under their 1.x namespaces.

- A 2.x store has actions where 1.x had mutations. A commit calls the action of that name.
- 2.x stores have no getters. A read of a getter on `$store.getters` gives `undefined`, and warns.
- A site that has its own `$store` keeps it.
- `$store.state.druxtSchema.schemas` is keyed by the language's URL prefix and then by schema id, as `schemas[prefix][id]`. The prefix of a language served with no prefix is empty, and that is the default language on most sites. 1.x had `schemas[id]`.
- `state.druxtRouter.entities` is gone. 1.x filled it through `addEntity` and `getEntity`, which are the Druxt store's calls on 2.x. Read `state.druxt.resources`, which has each resource by its type and id.
- Vuex's `mapState`, `mapActions`, `mapMutations` and `mapGetters` come from `@druxt/compat/vuex`. An import of `vuex` resolves to it. In `mapActions` and `mapMutations`, a function is given the store's `dispatch` or `commit`, then the method's arguments.

The calls that moved map onto their 2.x home:

| 1.x call                   | 2.x action                | What is translated                                                                                                      |
| -------------------------- | ------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `druxtRouter/addEntity`    | `druxt/addResource`       | The entity is passed as the resource's `data`.                                                                          |
| `druxtRouter/getEntity`    | `druxt/getResource`       | The entity is returned, not the document.                                                                               |
| `druxtRouter/getResources` | `druxt/getCollection`     | `resource` is passed as `type`. The collection's data is returned, or `false`.                                          |
| `druxtMenu/flushEntities`  | `druxtMenu/flush`         | Nothing.                                                                                                                |
| `druxt/views/getResults`   | `druxtViews/getResults`   | A query string is read as a query, with every value of a repeated parameter. Drupal's document is returned, or `false`. |
| `druxt/views/flushResults` | `druxtViews/flushResults` | Nothing. A `hash` is not read: the query's whole language is emptied.                                                   |

`this.$store.state['druxt/views'].results` reads the views store as 1.x kept it. A state that a component keeps follows the store. Each of Drupal's documents is under its view and display, then its language and its query: `results.frontpage.page_1.en`. A site with no language prefix has its results under `undefined`.

Two 1.x keys are ignored, and a call that passes one warns in development:

- The `hash` argument of `druxt/addResource`, deprecated in 0.6.0. The store has one record for each resource.
- An md5 `hash` in `druxt/flushCollection`. A collection's key is no longer the md5 of its query, and such a flush doesn't remove it. Pass the `query` the collection was fetched with.

`druxtMenu/get` keeps its name, and takes what 1.x's took: a menu's name alone, or an object with the menu's query as `settings`. It answers the menu's links, where 1.x answered the entities. Each link has its `title`, `url` and `parent`, and its `entity` when the source is a JSON:API one.

A call that 2.x has no action for throws, and the error says what to do:

| 1.x call                 | What to do instead                                            |
| ------------------------ | ------------------------------------------------------------- |
| `druxtSchema/addSchema`  | Nothing. The schema store reads schemas on `get()`.           |
| `druxt/views/addResults` | Nothing. The views store fills its results on `getResults()`. |
| `druxtMenu/addEntities`  | Nothing. The menu store fills its links on `get()`.           |

### `$druxt.settings`

1.x's plugin set `$druxt.settings` to the module's options. It still answers, with the client's own options and each module's settings as `useDruxtSettings()` resolves them, so `this.$druxt.settings.baseUrl` and `this.$druxt.settings.router` read as they did. It warns in development, as the `$store` does.

### druxt-auth's `$auth` and `auth` middleware

druxt-auth 0.x signed a site in through nuxt/auth. On 2.x the sign-in is in `@druxt/core`, under `druxt.auth`, and its README has the options a 0.x site moves. On a site with `druxt.auth`, compat keeps two of the 0.x names working:

- `this.$auth` and `this.$nuxt.$auth` have what 0.x documented: `loggedIn`, `user`, `loginWith()`, `logout()`, `fetchUser()` and `strategy.resetPassword()`. Each calls `useDruxtAuth()`.
- `loginWith('drupal-password', { data: { username, password } })` signs in with the password grant. `loginWith('drupal-authorization_code')` sends the visitor to Drupal's own sign-in page. With `{ credentials: { name, pass } }`, it signs in through `druxt.auth.credentials`.
- `loginWith()` rejects for a strategy of the site's own, which 2.x does not have.
- A site that has its own `$auth` keeps it.
- A page's `middleware: 'auth'` runs core's `druxt-auth` guard. A site that has its own `auth` middleware keeps it.
  - Nuxt 4 reads a page's middleware from `definePageMeta()` alone. The build reads the option of the page's `export default`, given as a string or in a list, and adds `auth` to the page's meta.
  - The build warns about a page whose option has another value, such as a variable. A layout's option is not read, and neither is a mixin's.
  - On 2.x, write `definePageMeta({ middleware: 'druxt-auth' })`, or set `druxt.auth.guard: true` for every page.
- nuxt/auth's `router: { middleware: ['auth'] }` has a setting in place of a shim: `druxt.auth.guard: true` keeps every page behind sign-in. The build warns while `router.middleware` still has `auth`. A page's `auth: false` or `auth: 'guest'` moves into `definePageMeta()`.

Without compat, the option does nothing, and the page renders for everyone. Move it into `definePageMeta()` before you remove compat. A page whose meta names a middleware that the site does not have fails with `Unknown route middleware`, and is not rendered.

### Nuxt 2's `fetch()` and `head()`

- `fetch()` runs on the server before the render. Its data is sent in the payload, and the client restores it at hydration. For a `fetch()` that failed, it restores the error in `$fetchState.error`.
- `this.$fetch()` runs it again, once for calls that overlap, and `this.$fetchState` holds `pending`, `error` and `timestamp`.
- `fetchOnServer: false` runs it on the client only. A function is called with the component as `this`.
- `fetchKey` names the payload entry. Components that share a name are counted, and a function is given the counter, as in `fetchKey: (getCounter) => getCounter('card')`. Without it, the route and the component's place in creation order name the entry.
- `head()` becomes `useHead()`, with each item's `hid` as its `key`.

### The 1.x imports

These imports resolve to compat's aliases, which export each 1.x name as 2.x provides it:

- The 1.x package names: `druxt`, `druxt-blocks`, `druxt-breadcrumb`, `druxt-entity`, `druxt-menu`, `druxt-router`, `druxt-schema`, `druxt-site` and `druxt-views`.
- Their deep component paths, such as `druxt-entity/dist/components/DruxtEntity.vue` and `druxt-menu/dist/components/DruxtMenuItem.vue`. A block's default is in the `blocks` folder below, as in `druxt-blocks/dist/components/blocks/DruxtBlockBlockContent.vue`. Each is the module's own component, so a site's component of the same name can render it or have it in `extends`. The 1.x `value` and `input` work on it under any name.
- The router package's component index, `druxt-router/dist/components`, which exports `DruxtRouterComponent`.
- `vuex`.

`DruxtRouterStore({ store })`, the 1.x call that registered the router's Vuex module on a store, does nothing: the router's plugin registers its Pinia store. Called any other way, `DruxtRouterStore` is `useDruxtRouterStore`.

A 1.x plugin or server middleware path fails the build with a message, because 2.x builds those into the modules. An import inside `node_modules` is left alone, so a dependency that uses Vuex keeps it. `DruxtClass` is gone in 2.x, and constructing it throws.

`DruxtSchema` from `druxt-schema` is the class that generates schemas, as it was in 1.x. On 2.x, import it from `@druxt/schema/generator`. `DruxtSchemaStore` is `useDruxtSchemaStore`, the Pinia store definition. The 1.x call `DruxtSchemaStore({ store })` is gone, as the schema module registers its store itself.

### The template rewrite

- `:value` and `@input` on a Druxt tag compile as `:modelValue` and `@update:modelValue`.
- `v-model` is not rewritten, because Vue 3 compiles it to that pair.
- `v-text` on a component compiles as the component's default slot. Vue 2 rendered it as the component's text, and Vue 3 does not.

### `axios.headers`

2.x has no Axios instance, so 1.x's `druxt.axios` leaves the options:

- `druxt.axios.headers` is sent as `druxt.headers`. A header that `druxt.headers` already names wins.
- Any other `druxt.axios` key is ignored.
- The options move before any Druxt module reads them, whatever order `modules` lists them in.

### `extends` on the server

Take a theme file that only `extends` another, such as a `Card.vue` over a `CardCommon.vue`. On the server it renders with the parent's template, as it did on Vue 2. Vue 3's server renderer reads the template from the component itself.

## Warnings

- In development, the Vuex-like `$store`, `$auth` and the `fetch()` and `head()` options warn once for each page load, and state the 2.x replacement. From these warnings, a site sees what is left to migrate.
- The mixins and the 1.x imports do not warn as they run. The build counts them, and the server's line at start reports the count.
- Each warning's words come from `DRUXT_REMOVED`, the list the upgrade table is made from, so the two say the same thing.
- The build warns once for each `druxt.axios` key. `axios.headers` is deprecated and belongs in `druxt.headers`. Any other key is ignored.
- The build warns about a page whose `middleware` option it cannot read.
- `compat: { warn: false }` in `nuxt.config` turns off all of these. The headers still move.
- In production, the server logs one line as it starts. It counts the 1.x imports and the template rewrites the build still used.

## Development

See [druxtjs.org/how-to/contributing](https://druxtjs.org/how-to/contributing).
