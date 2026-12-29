<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/entity/banner.svg" alt="DruxtEntity renders Display Mode powered Entity, Form and Field components">

# DruxtEntity

[![npm](https://badgen.net/npm/v/@druxt/entity)](https://www.npmjs.com/package/@druxt/entity)
[![dev](https://badgen.net/npm/v/@druxt/entity/dev)](https://www.npmjs.com/package/@druxt/entity/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> Drupal Display Mode-powered Entity, Form and Field Druxt components.

DruxtEntity renders Drupal content in Vue. Point the `DruxtEntity` component at a resource type and UUID, and it renders the entity's fields as the Drupal display mode configures them. `DruxtEntityForm` does the same for a form display, and saves the entity to Drupal. Drupal keeps deciding what shows where. Your Nuxt components decide how it looks.

![Example DruxtEntity component](https://druxtjs.org/images/druxt-entity.png)

## Install

```sh
npm i @druxt/entity
```

It is included with [`@druxt/site`](https://druxtjs.org/modules/site). Install it separately only when you compose modules yourself.

The module installs `@druxt/core`, `@druxt/schema` and `@druxt/router` itself.

### Development releases

Every change merged to a release line is published under the `dev` tag:

```sh
npm i @druxt/entity@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## Quick start

Add the module to `nuxt.config.ts`, with the URL of your Drupal site:

```ts
export default defineNuxtConfig({
  modules: ['@druxt/entity'],
  druxt: {
    baseUrl: 'https://api.umami.demo.druxtjs.org',
  },
})
```

Start the app and open the path of a Drupal entity. The router resolves the path, and `DruxtRouterEntity` renders the entity in its `full` view mode.

To render an entity yourself, give `DruxtEntity` its resource type, UUID and display mode. Here `uuid` holds the entity's UUID:

```vue
<template>
  <DruxtEntity type="node--recipe" :uuid="uuid" mode="teaser" />
</template>
```

## Components

| Component                | What it renders                                                              |
| ------------------------ | ---------------------------------------------------------------------------- |
| `DruxtEntity`            | An entity, by its display schema.                                            |
| `DruxtField`             | One field, with the formatter or widget its display names.                   |
| `DruxtEntityForm`        | An entity's form display. It saves the entity to Drupal.                     |
| `DruxtEntityFormButtons` | A form's Submit and Reset buttons.                                           |
| `DruxtRouterEntity`      | The entity of a router route, through `DruxtEntity` in the `full` view mode. |

`DruxtEntity`, `DruxtField`, `DruxtEntityForm` and `DruxtEntityFormButtons` also take the props all Druxt modules share: `langcode`, `v-model` and `wrapper`. `langcode` is the route's langcode when not set. `wrapper` is an element around the module, or `false` for no wrapper component at all.

### DruxtEntity

Renders a Drupal content entity by JSON:API resource type, UUID, display mode and schema type. Each field renders as a `DruxtField`, in the display's order.

```vue
<DruxtEntity :type="resourceType" :uuid="uuid" :mode="displayMode" />
```

| Prop         | Type      | Default   | Description                                                                         |
| ------------ | --------- | --------- | ----------------------------------------------------------------------------------- |
| `type`       | `string`  | Required  | The JSON:API resource type, such as `node--recipe`.                                 |
| `uuid`       | `string`  | None      | The entity's UUID. Without one, a view needs a `v-model` value.                     |
| `mode`       | `string`  | `default` | The Drupal display mode, such as `teaser`.                                          |
| `schemaType` | `string`  | `view`    | The display schema type, `view` or `form`.                                          |
| `settings`   | `object`  | None      | Settings merged over `druxt.entity` and the wrapper's `druxt` settings.             |
| `pageTitle`  | `boolean` | None      | Whether a full view claims the page's title. See [The page title](#the-page-title). |
| `headingIds` | `boolean` | `false`   | Adds heading ids on an entity other than the route's. See [Headings](#headings).    |
| `editing`    | `boolean` | `false`   | Renders `DruxtEditControls` before the output. See [Editing](#editing).             |

| Slot      | What it renders                                                                                |
| --------- | ---------------------------------------------------------------------------------------------- |
| `default` | Every field in the display's order, or your template in place of a wrapper component.          |
| `[field]` | One slot for each field in the display, named by its id, such as `body`. It renders the field. |

- A `v-model` value renders without a request.
- An entity Drupal denies or does not have renders the module's error.
- A resource type with no schema, such as `file--file`, doesn't render anything of its own. Its wrapper or template renders it.
- A loaded entity follows the core store in the browser. A save by `DruxtEntityForm` or another editor puts the saved resource in the store. A `DruxtEntity` of it on the page then renders it, with the fields it already had.
- Unsaved edits stay on the entity until its `uuid` changes. A newer stored copy, a cache clear and a change of `schemaType` leave them in place.
- `dirty`, read through a template ref, says whether the entity has unsaved edits. It is `false` for an entity given through `v-model`, whose edits are the parent's.
- An entity given through `v-model` is the parent's, and stays as given. When the parent stops giving one, the entity is loaded by its `uuid` and follows the store.
- The author and the date are not rendered. Drupal adds them outside the display, so the schema does not include them. A wrapper renders them from `entity`.

For more details, see the [DruxtEntity component API documentation](https://druxtjs.org/api/packages/entity/runtime/components/DruxtEntity).

### DruxtField

Renders one field with the formatter Drupal's Manage display names, or with the widget its form display names. `DruxtEntity` renders it for each field. The value is its `v-model`, and a form control writes it back.

| Prop           | Type      | Default   | Description                                                                 |
| -------------- | --------- | --------- | --------------------------------------------------------------------------- |
| `schema`       | `object`  | None      | The field's schema, with the display's `config`, as `DruxtEntity` hands it. |
| `errors`       | `array`   | None      | JSON:API errors for the field, such as from a form's failed save.           |
| `relationship` | `boolean` | None      | Whether the field is a JSON:API relationship.                               |
| `type`         | `string`  | None      | Standalone: the entity's resource type, such as `node--recipe`.             |
| `uuid`         | `string`  | None      | Standalone: the entity's UUID.                                              |
| `field`        | `string`  | None      | Standalone: the field's id, such as `field_media_image`.                    |
| `mode`         | `string`  | `default` | Standalone: the display mode the field's schema is read from.               |
| `schemaType`   | `string`  | `view`    | Standalone: the schema type. Only `view` renders standalone in 2.0.         |
| `display`      | `object`  | None      | A formatter in place of the display's: `{ type, settings, label }`.         |
| `editing`      | `boolean` | `false`   | Renders `DruxtEditControls` before the output. See [Editing](#editing).     |

| Slot            | What it renders                                                              |
| --------------- | ---------------------------------------------------------------------------- |
| `default`       | The label, then each item, or your template in place of a wrapper component. |
| `label`         | The label, unless a view hides it.                                           |
| `label-above`   | The label, when it is above the items.                                       |
| `label-inline`  | The label, when it is inline with the items.                                 |
| `field-[delta]` | One slot for each item, named by its delta, such as `field-0`.               |

See [Field output](#field-output) for what each formatter renders, and [One field, outside its entity](#one-field-outside-its-entity) for the standalone props.

For more details, see the [DruxtField component API documentation](https://druxtjs.org/api/packages/entity/runtime/components/DruxtField).

### DruxtEntityForm

Renders a Drupal entity's form display, and saves the entity to Drupal as the signed-in user.

```vue
<DruxtEntityForm
  v-model="entity"
  v-model:errors="errors"
  type="node--article"
  :uuid="uuid"
  @error="onError"
  @submit="onSubmit"
/>
```

| Prop         | Type     | Default   | Description                                                                             |
| ------------ | -------- | --------- | --------------------------------------------------------------------------------------- |
| `type`       | `string` | Required  | The JSON:API resource type. The form saves to this type's endpoint.                     |
| `uuid`       | `string` | None      | The entity's UUID. Without one, or a `v-model` value, the form starts a new entity.     |
| `mode`       | `string` | `default` | The Drupal form mode. A mode with no form display uses `default`.                       |
| `schemaType` | `string` | `form`    | The display schema type. `view` previews the unsaved edits in the view display.         |
| `settings`   | `object` | None      | Settings merged over `druxt.entity` and the wrapper's `druxt` settings.                 |
| `errors`     | `array`  | None      | The JSON:API errors of the last save, as `v-model:errors`. A new array after each save. |

| Event    | When                | Payload                           |
| -------- | ------------------- | --------------------------------- |
| `submit` | A save succeeded.   | The saved entity, or `undefined`  |
| `error`  | A save failed.      | Drupal's response, or `undefined` |
| `reset`  | The form was reset. | Nothing                           |

| Slot      | What it renders                                                                          |
| --------- | ---------------------------------------------------------------------------------------- |
| `default` | The form error, every field's widget in the display's order, the buttons and the status. |
| `[field]` | One slot for each field in the display, named by its id. It renders the field's widget.  |
| `buttons` | The buttons, `DruxtEntityFormButtons`.                                                   |

`submit` has `undefined` when the destination staged the change elsewhere. `error` has `undefined` when no response came back. For an empty required field, which stops the save before anything is sent, it has a document of those fields' errors. It has the same for a field's own step that fails before the save, such as creating a tag.

`dirty`, read through a template ref, says whether the form has unsaved edits, such as for a page's own notice:

```vue
<DruxtEntityForm ref="form" type="node--article" :uuid="uuid" />
```

It is for a form that loads its entity by `uuid`. It stays `false` for a form bound with `v-model`, whose parent has the data, and for a new entity before its first save. `useDruxtEditStore().dirty` lists the drafts with changes for any form.

See [Forms](#forms) for what the form renders and how it saves.

For more details, see the [DruxtEntityForm component API documentation](https://druxtjs.org/api/packages/entity/runtime/components/DruxtEntityForm).

### DruxtEntityFormButtons

Renders a form's Submit and Reset buttons. `DruxtEntityForm` renders it with the form display's schema, and whether the form is saving.

| Prop         | Type      | Default  | Description                                                |
| ------------ | --------- | -------- | ---------------------------------------------------------- |
| `schema`     | `object`  | Required | The form display's schema. The wrapper names come from it. |
| `submitting` | `boolean` | `false`  | Whether the form is saving. Both buttons are disabled.     |

Its slots are `submit`, `reset`, and `default`, which renders both.

- Inside a `<form>`, the buttons submit and reset it as any button does.
- Outside one, as in a wrapper's own layout, they call `submit()` and `reset()` from `useDruxtEntityForm()`.
- Each button has its action as its `id`, `submit` or `reset`. A press emits `submit` or `reset` with the component's own `v-model` value, for a site's own form layout to listen for.

### DruxtRouterEntity

See [Router support](#router-support).

## Composables

The composables and the prop objects are auto-imported.

| Composable               | For                                          | Returns                                                                                                  |
| ------------------------ | -------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `useDruxtEntity(props?)` | A `DruxtEntity` or `DruxtEntityForm` wrapper | `entity`, `fields`, `schema`, `langcode`, `classes`, `headings`, `model`, `related`, `loadRelated`       |
| `useDruxtField(props?)`  | A `DruxtField` wrapper, or any component     | `schema`, `errors`, `relationship`, `langcode`, `model`, `items`, `label`, `kind`, `isMultiple`, `error` |
| `useDruxtEntityForm()`   | A component inside a `DruxtEntityForm`       | `submit`, `reset`, `submitting`, `errors`, `response`, `status`, `model`                                 |

| Prop object                   | A wrapper of             | Props                                                                                      |
| ----------------------------- | ------------------------ | ------------------------------------------------------------------------------------------ |
| `druxtEntityProps`            | `DruxtEntity`            | `entity`, `fields`, `langcode`, `schema`, `headings`                                       |
| `druxtFieldProps`             | `DruxtField`             | `errors`, `langcode`, `relationship`, `schema`, `type`, `uuid`, `field`, `mode`, `display` |
| `druxtEntityFormButtonsProps` | `DruxtEntityFormButtons` | `schema`, `submitting`                                                                     |

Notes on the composables:

- Each composable reads the wrapper's props when it declared them, else the module rendering it.
- `model` is the module's `v-model`. Writing it updates the module and its parent.
- `useDruxtEntity()`'s `classes` are the entity's classes from its schema. The id, resource type, entity type, bundle, mode and schema type each have one.
- `useDruxtField()`'s `items` is the value as an array. A relationship's items are `{ type, uuid, mode }`.
- `useDruxtField({ type, uuid, field, mode, display })` loads one field of an entity, by type and UUID, in any component. See [One field, outside its entity](#one-field-outside-its-entity).
- Outside a form, `useDruxtEntityForm()`'s actions do nothing and its refs are empty.
- `linkTarget(uri, prefix)`, imported from `@druxt/entity/runtime`, gives where a link field's item points, as the default output links it: `{ to }` for a page of the site, `{ href }` for anything else, or `undefined` for none. A wrapper passes it the item's `resolvable_uri`, else its `uri`, and the URL prefix of the page's language, `useDruxtClient().urlPrefix(langcode)`, such as `spanish` for `es`.

## Options

Set these under `druxt.entity` in `nuxt.config.ts`. `druxt.baseUrl`, the Drupal base URL, is required. Core's README has the options all Druxt modules share.

Options given with the module entry, as `['@druxt/entity', { query }]`, are the same options. As in 1.x, one given there replaces the same key under `druxt.entity`. A `baseUrl` given there is used only when `druxt.baseUrl` isn't set.

| Option                     | Type                     | Default                           | Description                                                                                        |
| -------------------------- | ------------------------ | --------------------------------- | -------------------------------------------------------------------------------------------------- |
| `entity.formatters`        | `object`                 | `{}`                              | Default formatter settings, by formatter id. See [Formatter settings](#formatter-settings).        |
| `entity.headingIds`        | `boolean`                | `true`                            | Whether each heading in a text field's HTML gets an `id` from its text. See [Headings](#headings). |
| `entity.label`             | `boolean`                | `true`                            | Whether a view renders the entity's label. See [The page title](#the-page-title).                  |
| `entity.labelFormatters`   | `string[]`               | `['title_value_field_formatter']` | Formatters that render the label through another field. A site's list adds to it.                  |
| `entity.query.depth`       | `number`                 | `2`                               | How many levels of a view display's references the entity's request includes. `0` includes none.   |
| `entity.query.fields`      | `string[] \| string[][]` | None                              | Fields added to every entity request. See [Entity queries](#entity-queries).                       |
| `entity.query.include`     | `string[]`               | None                              | Relationships to include with every entity request.                                                |
| `entity.query.schema`      | `boolean \| 'auto'`      | `'auto'`                          | Which fields a view requests. See [Entity queries](#entity-queries).                               |
| `entity.query.bypassCache` | `boolean \| function`    | None                              | Whether to skip the store, or a function of the Nuxt app that decides.                             |

A wrapper component takes the same settings as its `druxt` settings. One entity takes them through the `settings` prop. The prop takes precedence over the wrapper, and the wrapper takes precedence over `druxt.entity`. A later array replaces an earlier one.

## Development codes

Druxt logs these codes, each with a message that says what happened.

| Code           | Logged when                                                                                       | In             |
| -------------- | ------------------------------------------------------------------------------------------------- | -------------- |
| `DRUXT_E02001` | `druxt.schema.filter` excluded the display, so the entity doesn't render anything in that mode.   | Development    |
| `DRUXT_E04001` | A `DruxtEntityForm`'s `v-model` is of another type than the form's, so it did not save.           | Development    |
| `DRUXT_E04002` | `DruxtRouterEntity` rendered a route with no entity type and UUID, so it doesn't render anything. | Development    |
| `DRUXT_E04003` | A wrapper read a field the request did not fetch.                                                 | Development    |
| `DRUXT_E04004` | Drupal refused an entity's request, such as for an include it cannot answer.                      | Server as well |
| `DRUXT_E04005` | A widget falls back to the JSON textarea until a later release.                                   | Development    |
| `DRUXT_E04006` | The form skips a form display component that has neither a widget nor a field.                    | Development    |
| `DRUXT_E04007` | A moderation state widget is a text input, because nobody could read its workflow.                | Development    |
| `DRUXT_E04008` | A component renders with `editing` set. In-place editing comes in 2.1.0.                          | Development    |
| `DRUXT_E04009` | A reference widget's candidates could not be read, for a reason other than a refusal.             | Development    |

`DRUXT_E04004` is logged on the server in production too, for every 4xx. That way, an entity that Drupal refuses always has a log entry. A 5xx, or no answer, is the module's error instead.

## Wrapper components

A wrapper component themes one entity, field or form. Druxt picks the most specific wrapper your site has, by name.

For an article node in the `default` view mode, `DruxtEntity` looks for these, in order:

```text
DruxtEntityNodeArticleDefaultView
DruxtEntityNodeDefaultView
DruxtEntityNodeArticleDefault
DruxtEntityNodeDefault
DruxtEntityNodeArticle
DruxtEntityNode
DruxtEntityDefault
```

`DruxtEntityForm` uses the same names with its own prefix, such as `DruxtEntityFormNodeArticle`. A mode that fell back to `default` names its wrappers from `default`.

For a `body` field with the `text_default` formatter in a view, `DruxtField` looks for these, in order:

```text
DruxtFieldTextDefaultBodyView
DruxtFieldTextDefaultBody
DruxtFieldTextDefaultView
DruxtFieldDefaultView
DruxtFieldTextDefault
DruxtFieldDefault
```

A wrapper declares the props it needs, and places the slots:

```vue
<script setup lang="ts">
const props = defineProps(druxtEntityProps)
const { classes } = useDruxtEntity(props)
</script>

<template>
  <article :class="classes">
    <slot name="title" />
    <slot name="body" />
  </article>
</template>
```

`title` is a slot only when the display shows the title field. In the `full` view mode, the label the module renders when the display doesn't show it is part of `default`. A wrapper that leaves `default` out renders the title from `entity`, as [Base fields are the wrapper's](#base-fields-are-the-wrappers) shows.

The module delivers only the props a wrapper declares. A wrapper that needs only the entity can declare `entity` alone.

A wrapper that declares a `mode` prop receives the mode the entity was asked for, such as `full` for a router page. Its schema's `config.mode` is the mode of the display found, which is `default` after a fallback.

### Base fields are the wrapper's

A wrapper reads the entity's base fields from the entity itself, because a display rarely shows them: `entity.attributes.title`, `entity.attributes.created`, `entity.attributes.path.alias`. The build reads a wrapper's direct reads and adds them to the request, so a base field a wrapper names arrives with the entity. See `query.schema` under [Entity queries](#entity-queries).

```vue
<script setup lang="ts">
const props = defineProps(druxtEntityProps)
const { entity } = useDruxtEntity(props)
</script>

<template>
  <article>
    <time :datetime="entity.attributes.created">{{ entity.attributes.created }}</time>
    <slot />
  </article>
</template>
```

The slot renders the title already. To render your own, set `druxt.entity.label` to `false`.

### A wrapper's references

A wrapper sees what the entity's request fetched. That includes the references its display renders. `useDruxtEntity()` gives it two ways to read a relationship's targets, whatever type each points at:

- `related(field)` returns the targets that are in the document or the store, with no request.
- `loadRelated(field)` returns the same targets, and fetches only those neither holds, such as a reference the display doesn't render.
- `loadRelated(field, fields)` asks for those fields of each target. A label's target is held with its label and path only, so it's fetched for the rest. A missing target is fetched with only those fields.

```ts
const props = defineProps(druxtEntityProps)
const { related, loadRelated } = useDruxtEntity(props)
const cards = computed(() => related('field_related'))
```

## Which display renders

`DruxtEntity` renders the display its `mode` names. A mode Drupal has no display for renders the `default` display, as Drupal does, with no warning.

### A display the schema filter excluded

A display `druxt.schema.filter` excluded is different. Drupal has it, but the build didn't generate a schema for it.

- `DruxtEntity` renders nothing for it. It does not render the `default` display in its place, and it doesn't read the entity.
- In development it warns once for each display with `DRUXT_E02001`, naming the filter and the display. It also notes it on the module in the Druxt DevTools tab.
- To fix it, add the display's id, or a pattern matching it, to the filter.
- A standalone `DruxtField` of an excluded display doesn't render anything either, and names the filter in development.

The rule applies only where the display would render. A reference label, an image or a file reads its target through a nested `DruxtEntity`'s slot and renders no display. It still reads the entity and renders as before, with no warning.

### A display Layout Builder manages

A view display Layout Builder manages, with `layout_builder.enabled` in its third-party settings, doesn't hold a useful field order or labels of its own.

- Unless a Layout Builder renderer is installed, a `DruxtLayoutBuilder` component, `DruxtEntity` renders the `default` display's fields for it. It notes the fallback on the module in the Druxt DevTools tab.
- Because the schema keeps the display's own id, mode and `config.thirdPartySettings`, the display's wrapper still resolves, and a wrapper can switch on the setting.
- A `default` display Layout Builder manages renders as it is.

## Entity queries

The query settings include related resources and choose the fields a request returns. Set them under `druxt.entity.query`, on a wrapper, or on one entity.

| Setting   | Default  | What it does                                                           |
| --------- | -------- | ---------------------------------------------------------------------- |
| `fields`  | None     | Adds fields to the request.                                            |
| `include` | None     | Includes relationships with the entity.                                |
| `schema`  | `'auto'` | Picks the fields a view requests.                                      |
| `depth`   | `2`      | Sets how many levels of the display's references the request includes. |

### `fields`

`fields` is an array of strings, or an array of arrays, formatted for the Drupal JSON:API Params `addFields` method.

- A flat list of the entity's own fields adds them to the display's fieldset. It doesn't filter it.
- With `schema: false`, the request has no display's fieldset. A flat list is then the whole fieldset, with the fields the module renders, such as the label. To request every field, leave the entity's own fields out of `fields`.
- A `[type, fields]` pair sets an included type's fields. It is sent only with a request that can return that type.
- A pair for the entity's own type is read as a flat list.

### `include`

`include` is an array of relationship ids to include in the returned resources.

- A wrapper's include applies to every bundle the wrapper matches.
- With JSON:API Extras, an include the bundle can't answer is left out before the request. That is a field JSON:API Extras disables, or one it doesn't list.
- Without JSON:API Extras, every include is sent, as 1.x sent it. A `field_*` is unconfirmed when none of these shows it: the display the entity renders, and the bundle's `default` view and form displays.
- If Drupal answers 400 to a request with an unconfirmed include, the entity is read again without the unconfirmed ones.
- That refusal is remembered for the resource type and its list of includes. Later reads leave the unconfirmed ones out at once. A wrapper's include then costs about one refused request for each type that lacks the field.
- When Drupal refuses the read without the unconfirmed ones too, the refusal is remembered for that request's whole list, with the display's references. A request with other references asks for the unconfirmed ones again.
- The server remembers it until it restarts, and a browser until the page is reloaded. A cache clear doesn't reset it. Restart the server after you add the field to the bundle.
- If Drupal answers 400 to any other request with includes, the entity is read again without any include.
- The server logs each refused list of includes once, with `DRUXT_E04004`.
- A field JSON:API Extras disables is left out of the entity's own `fields` too. Drupal drops such a field from its answer, and each later read of the entity would then send another request for it.

### `schema`

`schema` picks the fields a view requests.

- `auto`, the default, requests the display's fields and every field the site's own wrapper components read.
- `true` requests the display's fields alone.
- `false` requests every field, unless `fields` lists the entity's own.
- A form requests every field unless this is `true`.

With `auto`, the build reads each `Druxt*` component in the site. A wrapper names fields only when every mention of its entity is a direct read:

- `entity.attributes.<name>` or `relationships.<name>`, with or without optional chaining, such as `entity.value?.attributes?.<name>`.
- A quoted bracket read.
- `<DruxtField field="<name>">`.
- A slot named by a field.
- `fields.<name>`.
- `related()` with a quoted name.

The props can have a name of their own, as in `const p = defineProps(druxtEntityProps)`: `p.entity` is read as `props.entity` is.

Any other mention makes its entity request every field. Examples are `:entity` handed to a child, `entity?.attributes` with no field after it, a cast, a computed or function holding the entity, or `{{ entity }}`. A registered wrapper the build didn't read, such as a layer's, does the same. Either one requests every field even when `fields` lists the entity's own. A map in `fields` for an included type still applies.

A use of `useDruxtEntity()` that the build doesn't follow requests every field too:

- A call not bound straight to plain keys or to one name, as in `reactive(useDruxtEntity(props))`.
- A renamed or `...rest` key, or the bound result handed on whole.
- `related()` or `loadRelated()` with a name that isn't one quoted string.
- `related` or `loadRelated` used in any way but a call, as in `const targets = related`.

A comment, a string, the template's own text and the value of an attribute with no directive are not a use. Where a script has JSX, or a slash that could open a regular expression, the build reads what follows as code.

In development, a wrapper that reads a field its request didn't fetch warns with `DRUXT_E04003`, and the Druxt DevTools tab notes the read.

### `depth`

`depth` is how many levels of the display's references the entity's request includes. A view display's references arrive with the entity in one request. An `include` Drupal refuses adds a request, as `include` describes under [Entity queries](#entity-queries).

- A label's target comes with only its label and path.
- A referenced entity rendered in a view mode comes whole, as does an image's or a file's file.
- At `2`, the default, a referenced entity's own display's references come too, such as a media's image file.
- `0` includes none.

Each nested entity then reads the store, with no request of its own.

### Examples

A wrapper component with query settings:

```vue
<script>
export default {
  druxt: {
    query: {
      fields: ['title', 'path'],
      schema: true,
    },
  },
}
</script>
```

A `DruxtEntity` with the `settings` prop:

```vue
<template>
  <DruxtEntity
    :settings="{
      query: {
        include: ['field_media_image', 'field_media_image.field_media_image'],
        fields: [
          ['file--file', ['uri']],
          ['media--image', []],
        ],
      },
    }"
    type="node--recipe"
    :uuid="uuid"
  />
</template>
```

The default for every entity, in `nuxt.config.ts`:

```ts
export default defineNuxtConfig({
  druxt: {
    entity: {
      query: {
        fields: ['path', 'title'], // Add these fields to all entity queries.
        schema: true, // Request the display's fields alone.
      },
    },
  },
})
```

## The page title

In the `full` view mode, which a router page uses, `DruxtEntity` renders the entity's label above its fields as `<h1 class="druxt-entity__label">`.

- The label is the entity type's label key, such as a node's `title`, a term's `name` or a user's `display_name`.
- When the display shows the label itself, the title renders once, through the display. A display shows it through the label field, or through any field whose formatter renders the label, such as a display title field with `title_value_field_formatter`.
- An entity nested in another entity's field, such as a referenced node in the `full` view mode, renders no title. A page then has one `<h1>`.
- No `<h1>` renders while another component, such as the page title block, holds the page's title through `useDruxtPageTitle()`.

Which entity claims the page's title:

- When the route specifies an entity, only that entity claims it.
- On a route that specifies none, or with no router, the first full entity claims it.
- The `pageTitle` prop overrides both. `false` never claims it, as block content passes. `true` always claims it, such as for an entity a page renders by path on a route that specifies another.

In any other view mode, such as `teaser`, a node's or a term's label renders as `<h2 class="druxt-entity__label">` holding a link to the entity's path. Drupal's node and term templates print it that way outside a page.

- Only nodes (`node`) and taxonomy terms (`taxonomy_term`) render this title. They are the two entity types whose Drupal templates print one outside a page. Other entity types, such as media and users, render none.
- The teaser title requests the entity's `path`, and the internal id core's path is built from (`drupal_internal__nid` or `drupal_internal__tid`), even when the query limits the fields.

A site whose layout already renders the page title turns it off, and the teaser title with it:

```ts
export default defineNuxtConfig({
  druxt: {
    entity: {
      label: false,
    },
  },
})
```

One entity turns it off with `:settings="{ label: false }"`.

`druxt.entity.labelFormatters` lists the formatters that render the label through another field. It starts with `title_value_field_formatter`. A site's list adds to it, so a contrib or custom formatter joins it:

```ts
export default defineNuxtConfig({
  druxt: {
    entity: {
      labelFormatters: ['my_title_formatter'],
    },
  },
})
```

No value is compared. A subtitle field with the same text as the title is a subtitle, and the title still renders.

The decision reads the `settings` prop's `label`, then `druxt.entity.label` as `useDruxtSettings()` resolves it. That is the site's `nuxt.config.ts`, over an `entity.label` Drupal publishes through decoupled settings, over the module's default. A wrapper's `druxt` settings are not read, so the server and the browser make the same decision when the browser hydrates.

## Headings

The route's entity, the one a router page renders, gives each `h2` to `h6` in its text fields' rendered HTML an `id` made from its text when it has none. A link or an on-page navigation can then jump to it.

- The id is transliterated to ASCII as Drupal does, such as `id="cafe-menu"` for "Café menu".
- A heading's own `id` stays.
- The entities rendered inside the route's entity in a view mode, such as a page's paragraphs, get the same treatment.
- One counter runs across the whole subtree in document order. A repeat takes a numeric suffix, `method-1`, whichever entity it is in.
- The route's entity walks that subtree once, when it loads, and keeps the order in the payload. The server and the browser compute the same ids from it.
- `druxt.entity.headingIds: false` turns the ids off.

Any other entity, such as a teaser in a list, doesn't add ids unless its `headingIds` prop is set.

- It is then the root of a subtree of its own. Each id in it starts with the first part of the root's uuid, `e1e1e1e1-method`. That prefix keeps the subtrees of most entities on one page apart. The same entity rendered again with `headingIds`, or an entity whose uuid starts with the same part as another's, shares their added ids. A link to one of those ids can then jump to the other.
- An entity inside a subtree that loads on its own, such as a reference below `query.depth`, takes the subtree's prefix but not its counter. The root's `headings` leave its headings out. To list them, raise `query.depth` so they arrive with the root.
- An entity rendered inside another that doesn't add ids reads its own `headingIds` prop when it loads. A later change to the prop takes effect when the entity next loads.

`useDruxtEntity()` returns `headings`: every heading in the subtree the entity roots, in document order.

- Each is `{ id, text, level, field, entity }`, where `entity` is the type and id of the entity the heading is in.
- An entity inside the subtree lists its own.
- A wrapper declaring `druxtEntityProps` receives them as its `headings` prop.
- They're read from the processed HTML, so a table of contents built from them is in the server's HTML.

```vue
<script setup lang="ts">
const props = defineProps(druxtEntityProps)
const { headings } = useDruxtEntity(props)
</script>

<template>
  <nav>
    <a v-for="heading in headings" :key="heading.id" :href="`#${heading.id}`">{{ heading.text }}</a>
  </nav>
  <slot />
</template>
```

## Field output

`DruxtField` follows the formatter's settings from Drupal's Manage display. The [tables below](#what-renders-and-edits-out-of-the-box) list what every formatter and widget renders.

### Formatter settings

These settings are honoured:

| Formatter                                                  | Settings                                                                                                                 |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `string`, `language`                                       | `link_to_entity`, and for `language`, `native_language`                                                                  |
| `basic_string`                                             | Line breaks as `<br>`                                                                                                    |
| `number_integer`, `number_decimal`                         | `thousand_separator`, `decimal_separator`, `scale`, `prefix_suffix`                                                      |
| `list_default`, `list_key`                                 | The allowed value's label, or the key                                                                                    |
| `boolean`                                                  | `format`, `format_custom_true`, `format_custom_false`                                                                    |
| `text_trimmed`, `text_summary_or_trimmed`                  | `trim_length`                                                                                                            |
| `timestamp`                                                | `date_format`, `custom_date_format`, `timezone`, `tooltip`, `time_diff`                                                  |
| `timestamp_ago`, `datetime_time_ago`                       | `future_format`, `past_format`, `granularity`                                                                            |
| `datetime_default`, `datetime_custom`, `datetime_plain`    | `format_type` or `date_format`, `timezone_override`                                                                      |
| `daterange_default`, `daterange_custom`, `daterange_plain` | As the dates, with `separator` and `from_to`                                                                             |
| `link`, `link_separate`                                    | `trim_length`, `url_only`, `url_plain`, `rel`, `target` (`_blank` adds `rel="noopener"`)                                 |
| `image`, `responsive_image`                                | `image_link` (`content` or `file`), `image_loading`. The original file renders, as JSON:API doesn't serve an image style |
| `file_default`, `file_url_plain`, `file_table`             | `use_description_as_link_text`. `file_table` renders a table of names and sizes                                          |
| `entity_reference_label`                                   | `link`                                                                                                                   |
| `entity_reference_entity_id`                               | The target's id                                                                                                          |
| `entity_reference_entity_view`                             | `view_mode`                                                                                                              |
| `email_mailto`, `telephone_link`                           | A `mailto:` link, and a `tel:` link with `title`                                                                         |

The site sets its own defaults for any formatter in `druxt.entity.formatters`:

```ts
export default defineNuxtConfig({
  druxt: {
    entity: {
      formatters: {
        // A contrib formatter's settings, read by the site's wrapper.
        smart_trim: { trim_length: 300, more_link: true },
        // Settings a standalone field's display leaves out.
        link: { rel: 'nofollow', target: '_blank' },
      },
    },
  },
})
```

- A default fills only a setting that is missing or `null`.
- Drupal's own settings take precedence, because Drupal stores every setting of a display it has configured. An empty value such as `thousand_separator: ''` is a value, meaning none.
- Defaults are for the settings a display lacks. A wrapper gets a contrib formatter's settings through `DruxtField`, and a standalone field's `display` may give only some settings.

### Links on the site

A link field's target is the path Drupal resolved for it, its `resolvable_uri`. A menu link reads the same value.

- A path with no language prefix goes under the prefix the site serves the URL's language at, such as `/spanish` for `es`.
- A path already under that prefix is left as Drupal wrote it. The prefix is compared decoded, so `/fran%C3%A7ais/` is under `français`.

### Files and images

An image's `src` and a file's link are Drupal's file URL, resolved for the site.

- With `proxy.files` on, the URL of a file in the proxied files directory stays on the site.
- Otherwise, as for a private file under `/system/files`, it's absolute on `druxt.filesUrl` or `druxt.baseUrl`.
- A static build has no server to proxy the files, so the URL is absolute there too. With `druxt.static.files`, a public file keeps a URL on the site.
- A text field's processed HTML gets the same treatment for each `src` and `href` under the files path, such as an inline image.

Core's README has the rules.

A file's link opens in the same tab, as Drupal's own file formatters render it. A wrapper for the field's formatter can render the link itself, such as `DruxtFieldFileDefault.vue` for a new tab:

```vue
<script setup lang="ts">
const props = defineProps(druxtFieldProps)
const { items } = useDruxtField(props)
const fileUrl = useDruxtFileUrl()
</script>

<template>
  <div>
    <DruxtEntity
      v-for="item in items"
      :key="item.uuid"
      :type="item.type"
      :uuid="item.uuid"
      v-slot="{ entity }"
    >
      <a :href="fileUrl(entity.attributes.uri.url).url" target="_blank" rel="noopener">{{
        entity.attributes.filename
      }}</a>
    </DruxtEntity>
  </div>
</template>
```

### Dates

A date's time zone is the formatter's, else UTC, so the server and the browser render the same text. Drupal's empty time zone setting, which in Drupal means the site's or the user's, renders in UTC.

A date format given by name, such as `medium`, is written with Drupal's pattern when Drupal serves its date formats over JSON:API (`date_format--date_format`) with their patterns. Only a user who may read the configuration sees the patterns.

- The server reads them with the build credentials (`DRUXT_BUILD_*`) when they are set. It holds them for the process until a Druxt cache clear.
- The browser reads that hold through the site's `/api/_druxt/date-formats/<prefix>` route, and never reads Drupal. That way, a page reached by client navigation renders the same patterns.
- The route is public. It gives each format's machine name and pattern alone, and no other attribute the build's account may read.
- The route answers for the site's languages, read at build, and `-` for no prefix.
- When the build's sign-in fails, the server reads as a visitor and tries to sign in again after a minute. A failed read is retried after a minute too.
- Without the patterns, `short`, `medium` and `long` use `Intl` styles in the URL's language: a short, medium or full date with a short time. Development logs a note.
- Core's `html_*` formats always use their own patterns.

"Time ago" text is measured from the server's time and sent in the payload. The browser renders the same text when it hydrates. It does not count on in the browser. On a prerendered or generated page, it is frozen at the time of the build.

A date range is one item holding a `<time>` for each end, joined by the formatter's separator, or by an en dash when it sets none.

### Labels

- A view renders a label `above` or `inline` as a `<span>`.
- Drupal's `visually_hidden` label renders too, with `druxt-field__label--hidden`, so screen readers still read it. It hides itself with an inline `style`, because a production build doesn't load Druxt CSS.
- A site whose Content Security Policy blocks inline styles, with no `'unsafe-inline'` for style attributes, styles `druxt-field__label--hidden` itself.
- Drupal's `hidden` label doesn't render anything.
- A form keeps every label for its control. It labels each value of a field that allows several values, such as `Tags (value 1)`, visually hidden with the same inline `style`.

A base field has no label in JSON:API. For that reason, Drupal's labels for the core base fields are built in, by entity type, such as `Authored by` for a node's `uid` and `User status` for a user's `status`. In a form, any other field without a label takes its id as words. The built-in labels are English, so a view of an entity in another language shows none until 2.1.0.

### Items and lists

In a view, each item is a block element with the item's classes, as Drupal's field items are, so two values never run together.

- A field with one value renders it in a `<div>`. Inside it, without the classes, is the item's output: its text, or an element such as `<a>`, `<time>` or an image.
- A field that allows several values renders a `<ul>`. Each item is an `<li>` holding the output the same way.
- Without a cardinality in the schema, as for a standalone field that neither display shows, a value that is an array decides.
- A `file_table` field renders one `<table class="druxt-field__table">`, with each item a row.

A field's output is block level, a `<div>` or a `<ul>`, so a wrapper must not put it inside a `<p>`. The browser's HTML parser closes the `<p>` before the field's first block element. The page the server sent then differs from the one Vue renders, and Vue reports a hydration mismatch with no obvious cause. Use a `<div>` or another block element.

### Empty and denied values

- An empty field doesn't render in a view, and neither does its label. That holds standalone or inside an entity, and for a reference or not. Drupal answers an empty reference with `data: null`, so the emptiness is known before the field renders.
- A value of `false` or `0` is not empty, as in Drupal. An unchecked boolean renders its off label, and a zero renders `0`.
- A field with no formatter or widget, such as `links`, doesn't render anything.
- An item that doesn't render anything isn't given an `<li>`. A reference, image or file whose entity Drupal denies or doesn't have is one such item. When no item renders, the field renders no `<ul>`.
- Inside a `DruxtEntity`, the entity's request includes the references its display renders. Drupal then lists the denied ones in `meta.omitted`, and gives a deleted one the id `missing`. The field leaves those out before it renders: no element for a denied item, and no label when every item is denied or missing.
- A reference the request didn't include, such as one below `query.depth`, is found denied only when its own request fails. For that reason, its field can still render an empty `<ul>`.

## Classes

The default output uses these classes. Each modifier is lower case, with each run of other characters, such as `_`, written as `-`.

| Class                            | On                                                                                                          | Policy part, modifier |
| -------------------------------- | ----------------------------------------------------------------------------------------------------------- | --------------------- |
| `druxt-entity`                   | A `DruxtEntity`'s root: its wrapper's root element, or a `<div>` without a wrapper when it renders children | `entity`              |
| `druxt-entity--<mode>`           | The same root, for the display mode, such as `druxt-entity--teaser`                                         | `entity`, `mode`      |
| `druxt-entity--<type>`           | The same root, for the resource type, such as `druxt-entity--node--recipe`                                  | `entity`, `type`      |
| `druxt-entity__label`            | The entity's title: an `<h1>` in the `full` view mode, else an `<h2>` holding a link                        | `label`               |
| `druxt-field`                    | A standalone `DruxtField`'s root, a `<div>` around its label and items                                      | `field`               |
| `druxt-field--standalone`        | The same root                                                                                               | `field`               |
| `druxt-field--<type>`            | The same root, for its entity's resource type, such as `druxt-field--node--recipe`                          | `field`, `type`       |
| `druxt-field--<field>`           | The same root, for the field id, such as `druxt-field--field-tags`                                          | `field`, `field`      |
| `druxt-field__label`             | A field's label: a `<span>` in a view, a `<label>` in a form                                                | `label`               |
| `druxt-field__label--<position>` | The label, for its position: `above`, `inline` or `hidden`. Drupal's `visually_hidden` label is `hidden`    | `label`               |
| `druxt-field__label--<field>`    | The label, for the field id, such as `druxt-field__label--field-tags`                                       | `label`, `field`      |
| `druxt-field__items`             | The `<ul>` a field that allows several values renders its items in, in a view                               | `items`               |
| `druxt-field__items--<field>`    | The list, for the field id                                                                                  | `items`, `field`      |
| `druxt-field__item`              | Each item in a view: a block `<div>`, or an `<li>` in a list                                                | `items`               |
| `druxt-field__item--<kind>`      | The item, for the kind of output, such as `text`, `image` or `reference-label`                              | `items`, `kind`       |
| `druxt-field__item--<formatter>` | The item, for the formatter or widget, such as `basic-string`                                               | `items`, `formatter`  |
| `druxt-field__item--<field>`     | The item, for the field id                                                                                  | `items`, `field`      |
| `druxt-field__item--multiple`    | Each item of a field whose cardinality allows several values, even when it holds one                        | `items`, `multiple`   |
| `druxt-field__table`             | A `file_table` field's `<table>`                                                                            | `items`               |
| `druxt-field__file`              | A `file_table` row's link                                                                                   | `items`               |
| `druxt-field__link-title`        | A `link_separate` item's title                                                                              | `items`               |
| `druxt-field__link-url`          | A `link_separate` item's link                                                                               | `items`               |
| `druxt-entity-form`              | A `DruxtEntityForm`'s root: a `<form>`, or a `<div>` for a reference's nested form                          | `form`                |
| `druxt-form__widget`             | Each field in a form: a `<div>`, or a `<fieldset>` when it has several controls                             | `form`                |
| `druxt-form__widget--<kind>`     | The widget, for its kind: `checkbox`, `reference`, `json`, or the field's kind, such as `string` or `link`  | `form`, `kind`        |
| `druxt-form__description`        | A form field's description, a `<p>`                                                                         | `form`                |
| `druxt-form__error`              | A form field's errors, a `<p>`                                                                              | `form`                |
| `druxt-form__alert`              | A form's error, a failure that doesn't specify a field, first in the form                                   | `form`                |
| `druxt-form__status`             | A form's status, a `<span>` after the buttons, with `druxt-form__status--saved` once saved                  | `form`                |

The type modifier has two halves. The `type` modifier keeps the entity type, and `bundle` keeps the bundle. With both, the class is `druxt-entity--node--recipe`. With `type` alone it is `druxt-entity--node`, and with `bundle` alone, `druxt-entity--recipe`.

A class is listed once, so an `image` formatter of the `image` kind gives one `druxt-field__item--image`. Any class the site sets on a component joins these.

### The element the classes are on

- A wrapper with one root element receives the classes as attributes.
- Without a wrapper, the classes go on a `<div>` when the entity renders children.
- A type with no schema renders no children, so it has no `<div>`.
- When none of an entity's fields renders anything, the entity still renders the `<div>`, around their comment anchors.
- A template in the default slot renders in place of a wrapper, so it receives none.

A wrapper with several roots doesn't receive fallthrough attributes, and Vue warns about them. Such a wrapper sets `inheritAttrs: false` and binds `$attrs.class` where it wants the classes. Using `v-bind="$attrs"` there binds the anchors too:

```vue
<script setup lang="ts">
defineOptions({ inheritAttrs: false })
defineProps(druxtEntityProps)
</script>

<template>
  <h2 v-bind="$attrs"><slot name="title" /></h2>
  <slot name="body" />
</template>
```

### Development styles

In development, core's stylesheet gives these classes readable defaults, in the `druxt` cascade layer. Any rule the site writes outside a layer takes precedence over them.

- Because a production build doesn't load any of it, a list shows the browser's bullets.
- The defaults are light on a light page even when the reader's system prefers dark. They turn dark with `color-scheme: dark` on the page, or with a `data-theme="dark"` ancestor.
- The form's required mark comes from that stylesheet only.

### Changing the classes

`druxt.classes` decides which of these classes the output has.

- `true`, the default, keeps every class.
- `false` gives bare semantic markup with no Druxt class at all.
- An object keeps some. By part: `entity`, `field`, `label`, `items` and `form`, each `true` unless set `false`. By modifier: `modifiers` lists the ones to keep from `kind`, `formatter`, `field`, `multiple`, `mode`, `type` and `bundle`.

```ts
export default defineNuxtConfig({
  druxt: {
    // The base classes, and the field id on each.
    classes: { modifiers: ['field'] },
  },
})
```

- A base class, a label's position and a standalone root's `druxt-field--standalone` stay whatever `modifiers` lists.
- The classes a site sets on `DruxtEntity` or `DruxtField`, and the anchors, are unaffected.
- With `false` the roots stay. An entity's and a standalone field's root render around their content as a `<div>` with no class, so the structure is the same whatever the policy.
- Like other settings, Drupal can publish `classes` through decoupled settings, and the site's config takes precedence over it.

To rewrite the classes, such as to a utility framework's, register a hook in a plugin:

```ts
// plugins/druxt-classes.ts
export default defineNuxtPlugin(() => {
  defineDruxtClasses((classes, ctx) => {
    if (ctx.element === 'label') return [...classes, 'font-semibold']
    if (ctx.element === 'item' && ctx.multiple) return [...classes, 'inline-block']
    return classes
  })
})
```

- The hook receives Druxt's classes for an element, after `druxt.classes`, and what they are for. That is the `element` (`entity`, `field`, `label`, `items`, `item`, `form` or `widget`), with the `type`, `bundle`, `mode`, `field`, `kind`, `formatter`, `delta`, `multiple`, `standalone` and a label's `position` where they apply.
- It returns the classes to output.
- It runs on the server and in the browser alike. It must return the same classes for the same input, or the page won't hydrate.
- With `druxt.classes: false` it receives an empty list, and may add the site's own.
- Several hooks run in the order they were registered.

The naming rules and `resolveDruxtClasses(policy, ctx, hook)` live in `@druxt/core/classes`, which doesn't import a framework.

## Anchors

The default output also identifies what it renders, for an inline editor, a diff view or the site's own tests to find:

- `data-druxt-entity`, `data-druxt-type` and `data-druxt-langcode` on an entity's root.
- `data-druxt-field` on each field item, with `data-druxt-delta` on each item of a field that allows several values.
- `data-druxt-field` on each form widget, with the field and the delta on each control of a field that allows several values.
- The entity's anchors, its langcode included, and the field's, on a standalone field's root.

They are on in development, and in production when a module requires them. Core's README covers `druxt.anchors`. `findAnchor()` from `@druxt/core/anchors` finds an element by them. Every anchor it's given is on that one element. An entity's root and the items inside it have different anchors, so find the entity first:

```ts
import { findAnchor } from '@druxt/core/anchors'

const recipe = findAnchor(document, { entity: uuid })
const tag = findAnchor(recipe, { field: 'field_tags', delta: 1 })
```

## One field, outside its entity

`DruxtField` also renders one field on its own, outside a `DruxtEntity`, as a Layout Builder field block or a view's fields row needs. Specify the entity and the field in place of `schema`:

```vue
<DruxtField type="node--recipe" :uuid="uuid" field="field_media_image" mode="full" />
```

- The field's schema comes from the display schema of `mode`, which is `default` when not set.
- Its value comes from one request for that field alone, under the URL's language.
- Standalone fields of one entity that render together, such as a views fields row's, share one request for all their fields.
- Beside a `DruxtEntity` of the same entity, the store already holds it, so the field doesn't need a request.
- In the browser, the field follows the store's copy of its own value. When a view reads its rows again, or an editor saves the entity, the field renders the new value. It keeps its value while the store has no copy.
- A relationship field, known by its storage's target type, includes its entity and renders it in the display's view mode.
- A formatter that links to the entity, such as `link_to_entity`, requests the entity's path too. The link follows the store's copy of the path.
- The field renders as it does inside the entity, with the same wrapper names and default output. Its `v-model` holds the value.
- Standalone fields are read only in 2.0.

A standalone field renders one root around its label and items. The root is a `<div>` with `druxt-field`, `druxt-field--standalone`, `druxt-field--<type>` and `druxt-field--<field>`. They give the origin that an entity's root gives the fields inside it.

- A field inside an entity has no root of its own.
- A field with nothing to render renders no root either.
- With `druxt.classes: false` the root stays, with no class.

`display` gives a formatter in place of the display's, as a view's fields row configures each field:

```vue
<DruxtField
  type="node--recipe"
  :uuid="uuid"
  field="title"
  :display="{ type: 'string', settings: { link_to_entity: true }, label: false }"
/>
```

- `type` names the formatter. `settings` replace the display's. `label` replaces the label, or `false` hides it.
- The wrapper names follow that formatter.
- With `display`, a field the view display doesn't show still renders. Its storage facts, such as its cardinality, come from the default form display.

What doesn't render, and what fails:

- A field doesn't render, and neither does its label, when Drupal doesn't return it, or when the display doesn't show it and `display` isn't set. The development tools name it.
- A denied entity renders the error, as `DruxtEntity` does.
- Passing `schema` together with `type`, `uuid` or `field` throws a `TypeError`.

`useDruxtField({ type, uuid, field, mode, display })` loads the same field in any component. It returns the same `schema`, `items`, `label` and `kind`, with `error` set when the load fails, such as for a denied entity. Like the component, it loads a field for a view only, and a `schemaType` of `form` throws a `TypeError`.

## Forms

`DruxtEntityForm` renders a form display and saves the entity. The form keeps its edits in the entity's draft in the edit store, `useDruxtEditStore()`. That way, an inline editor's change to a field shows in the form, and the form's change shows in the editor. See [Editing](#editing).

A loaded form follows the core store in the browser, as `DruxtEntity` does:

- A newer copy the store gets, such as from another reader, shows while the form has no unsaved edits. An unsaved edit stays over it.
- After a cache clear, such as a sign-in's, the form reads the entity again as the visitor now is. It keeps its draft's edits, and renders the error when Drupal refuses the read.
- A form the parent gives a `v-model` value is left alone.

### The request a save sends

Without a `uuid` or a `v-model` value, the form starts a new entity. Submitting saves it through the Druxt client.

- A new entity is a POST with every value in the form's model. An entity with an id is a PATCH with only the values that changed since it was loaded or last saved.
- Both include a field the form display doesn't show, once the site sets it. Set one through `v-model`, such as a new page's parent or its `status`, or through `useDruxtEntityForm().model` in a wrapper.
- An emptied field is sent as `null`, or an empty list, so Drupal validates it.
- The client sends the token the visitor signed in with, through the site's proxy when `proxy.api` is on. Drupal then saves as that user, and no token is ever in the markup or the payload.
- A field nobody changed is never in a PATCH, so it stays as Drupal has it.
- The first copy of a saved entity that `v-model` gives the form is where its changes are counted from. Set a value once the form has it, and not before. A save of the entity by another editor, such as a save-all button, moves that on to what it saved.
- It saves to its `type`'s endpoint. A `v-model` of another type is never saved, and development logs `DRUXT_E04001` naming both types.
- Without a form display, it renders no buttons and saves nothing.

The form sets `novalidate` and checks required fields itself when it's submitted. That way, a required control the browser can't show, such as one in a closed `<details>`, never stops the save without a message. An empty required field gets Drupal's message, such as `Title field is required.`, at its widget, and nothing is sent. The form emits `error` with those errors in a document, `{ errors }`, as a refused save does.

### After a save

The save goes through the draft's destination, with the form's own client, and fires the `druxt:edit:save` app hook. The destination is Drupal's JSON:API unless the site or the draft names another.

- A save that succeeds puts the saved entity in the store, so a `DruxtEntity` of it on the page renders the saved values. It sets the entity on the `v-model` and emits `submit` with it.
- An edit made while the save ran stays in the draft. The form shows it over the saved entity, and the next save sends it.
- Until its first save answers, a new entity has no id, and a value the parent gives through `v-model` is an edit of that entity. To start another new entity meanwhile, give each form its own `key`.
- A destination that stages the change elsewhere answers no entity. The edits stay in place, the status reads `Staged`, and the form emits `submit` with `undefined`.
- A save that fails emits `error` with Drupal's response, or with `undefined` when no response came back.
- Its JSON:API errors are the form's `v-model:errors`, a new array for each save. Each reaches the field it names.
- A failure that doesn't specify a field shows as the form error. That is the standard text for the response's status, such as `Forbidden`, or `Request failed`. It is never Drupal's own detail.
- Once another entity or translation loads, the errors, the form error and the status are cleared.

Reset restores the entity as it was loaded or last saved. It discards the draft's edits and fires `druxt:edit:cancel`.
A save by another editor of the entity's draft counts as its last save.

### Drafts

- A new entity's draft closes with its form, because nothing can find it again.
- A navigation doesn't close a saved entity's draft. A form that comes back to it with unsaved edits shows them, and its status reads `Unsaved changes`. That lasts until a reset, a save, or a sign-in or sign-out, which close the drafts.
- A sign-in or sign-out ends the edits of a form that loads its entity by `uuid`. The form shows the entity without them. The form of a new entity, or one bound with `v-model`, keeps the values on screen. Its draft opens again on the next edit or submit, never by itself.
- A sign-in or sign-out while a save of a saved entity runs doesn't stop the save. The form leaves its answer out, and doesn't emit `submit` or `error`. The form of a new entity takes the answer, and with it the id that the next save updates.
- With `druxt.editing.persistDrafts: false`, the draft closes when the last form that shows it unmounts.

### The form's markup

Without a wrapper, the form renders, in order:

- `<form class="druxt-entity-form">`, with `aria-busy="true"` while it saves.
- `div.druxt-form__alert`, the form error, with `role="alert"`, focused when it appears.
- One widget for each field, `druxt-form__widget druxt-form__widget--<kind>`.
- The Submit and Reset buttons, `DruxtEntityFormButtons`, both disabled while the form saves.
- `span.druxt-form__status`, with `role="status"`. It is empty, then `Unsaved changes` while the draft holds edits, `Saving…`, `Saved`, `Staged` when the destination took the change elsewhere, `Not saved` or `Reset`.

A widget contains the label, the control, the field's description, `p.druxt-form__description`, and its errors, `p.druxt-form__error`.

- The description's markup is filtered by `filterFieldMarkup()` from `@druxt/core/markup`, as Drupal filters it. A description holding a block element is a `<div>`, as in Drupal, because a `<p>` around a list breaks hydration.
- Each control has a `name`, the field id with its delta, such as `title[0]`. It references the description and the errors with `aria-describedby`.
- A control has `aria-invalid="true"` with an error, and `required` and `aria-required="true"` for a required field.
- A checkbox comes before its label.
- A widget with several controls is a `<fieldset>` with a `<legend>`. That is a link's URL and text, a reference's form, or one control for each value of a field that allows several.

A field that allows several values renders one control for each value, and one more while its cardinality allows another. Adding, removing and reordering values, and editing one field on its own, come in 2.1.

### Widgets in short

Each widget follows the one Drupal's form display configures. The [tables below](#what-renders-and-edits-out-of-the-box) list them all.

Lists:

- A list's `options_select` is a `<select>`, multiple when the field allows several values.
- A list's `options_buttons` are radios, or checkboxes for several values.
- Both show the allowed values' labels, not their keys.

Languages and moderation states:

- `language_select` is a `<select>` of the site's languages, read with the form's credentials.
- `moderation_state_default` is a `<select>` of the states the workflow allows from the current one, by their labels.
- The form reads the workflow with its own credentials first. For the editor who can't, the form schema keeps a copy of its states and transitions from the build, without the build user's permitted transitions. The schema route serves that copy to anyone who may read schemas.
- With neither, the widget is a text input, and development notes it with `DRUXT_E04007`.
- Because JSON:API doesn't say which transitions the signed-in user may use, every transition from the current state is listed, unless the workflow names `permitted_transitions`. Drupal refuses one the user lacks permission for when the form saves.

Text and other inputs:

- `path` edits the URL alias in a text input.
- `text_textarea_with_summary` has a summary textarea before the body when the field shows a summary.
- `email_default`, `uri` and `telephone_default` are `email`, `url` and `tel` inputs.

Reference pickers:

- A reference's `entity_reference_autocomplete`, its tags variant and `media_library_widget` show the current values as removable labels, then a search box.
- Typing searches the target bundles by label, with the widget's `match_operator` and `match_limit`. It gives 10 matches when the widget doesn't set a limit, and every match for `0`.
- The arrow keys and Enter pick a match, named with `aria-activedescendant`.
- A media item shows its thumbnail, drawn 64 pixels wide.
- With the field's `auto_create`, text no match has offers an `Add` entry, though a media library never does. The term is created before the save. A failed create is the field's error, and the form doesn't save.

References in a select or buttons:

- A reference's `options_select` shows the current value with no request, and lists the candidates when it first takes the focus.
- Its `options_buttons` list them as the form renders.
- Beyond 200 candidates, the select or the buttons search instead.
- Labels sorted by name are sorted in the language with `Intl.Collator`.
- A reader who may not list the target sees the current labels, read only.
- When the list fails any other way, the widget has no candidates. After a failed search it still shows the matches of the search before. Development notes both with `DRUXT_E04009`.

Fallbacks:

- A widget whose default comes in 2.1.0, such as `file_generic` and `image_image`, renders the JSON textarea, and development notes it with `DRUXT_E04005`.
- Layout Builder's widget doesn't render anything.
- A display component that has neither a widget nor a field, such as a module's extra field, is skipped, and development notes it with `DRUXT_E04006`.
- A reference field whose widget Druxt has no picker for, such as a composite widget for paragraphs, renders the referenced entity's own form. It is in a `<details>` titled by the entity's label, as a `<div>` and never a second `<form>`. The outer form saves its own entity only.

### A form wrapper

A wrapper, such as `DruxtEntityFormNodeArticle`, receives the form's attributes on its root: the classes, `aria-busy` and the `submit` and `reset` listeners. For that reason, a wrapper makes its root a `<form>`.

`useDruxtEntityForm()` gives any component inside the form its `submit()`, `reset()`, `submitting`, `errors`, `response`, `status` and `model`:

```vue
<script setup lang="ts">
const { submit, submitting } = useDruxtEntityForm()
</script>

<template>
  <button type="button" :disabled="submitting" @click="submit()">Save</button>
</template>
```

## Editing

Editing is core: a site edits entities out of the box, and an editing module layers its own experience on top. This section records what core and this module provide, the parts of the contract an editing module builds on, and what 2.1.0 adds. An inline editor, a frontend editing module or an admin screen can be planned against it.

With `:editing="true"`, a `DruxtEntity` or a `DruxtField` renders `DruxtEditControls` before its output, where an editing module renders its controls. Its wrapper gets an `editControls` slot to place them itself. A field's controls are given its entity and its id. Until 2.1.0 the output is otherwise the same, and development notes it with `DRUXT_E04008`.

### What core and this module provide

- **The edit store.** One draft for each entity and language, in `@druxt/core/edit`, which doesn't import a framework, and `useDruxtEditStore()` over it. The draft contains the pristine resource, the edits as a field-level patch, the changed fields, the errors keyed by their pointer, the status and the write in flight. Drafts survive navigation and never reach the payload. Core's README describes it.
- **Destinations.** A save goes where its destination sends it, `defineDruxtEditDestination({ name, save, canSave })`. Drupal's JSON:API is the default, and writes the changed fields through the editor's client. A save publishes the saved resource into the core store, so every reader of the entity renders it.
- **Entity editing.** `DruxtEntityForm` and `useDruxtEntityForm()` are one consumer of the store, with `v-model` and `v-model:errors` as their public surface over the draft.
- **The extension points.** They are:
  - The `druxt:edit:start`, `druxt:edit:save` and `druxt:edit:cancel` app hooks, which the store calls for every editor and destination.
  - The `editing` prop on `DruxtEntity` and `DruxtField`.
  - `DruxtEditControls`, where a module renders its controls.
  - `useDruxtEditing()`, with its `unknown` state.
  - The `druxt.editing` settings.
  - The anchors, from `@druxt/core/anchors`, which an overlay finds elements by.
  - `findDraft()` and `anchorOf()`, which take an element to its draft.

### Editing modules built on it

- **An inline editor** renders its in-place UI from the anchors and `DruxtEditControls`. It reads and writes the drafts with `fromElement()` and `edit()`, and saves one draft or all of them.
- **A frontend editing module** turns `editing` on and off for entities and renders its toolbar in `DruxtEditControls`. It listens to the hooks for its own messages.
- **An admin screen** uses `DruxtEntityForm` and `useDruxtEditing()`.
- **A diff view** marks a staged change in rendered markup from a draft's pristine and edited values, `draftField()`, with no backend.
- **A destination of its own,** such as one that opens a change for review on a site with no live Drupal, with `defineDruxtEditDestination()`.
- **CKEditor** stays in its own module, which reads a text field's format from its value to pick the toolbar.

### The contract

| Shape                                 | Where                    | 2.0                                                                                                          |
| ------------------------------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `DruxtDraft`, `draftKey()`, the model | `@druxt/core/edit`       | Built                                                                                                        |
| `useDruxtEditStore()`                 | `@druxt/core/edit-store` | Built: `open`, `edit`, `update`, `discard`, `close`, `save`, `saveAll`, `fromAnchor`, `fromElement`, `dirty` |
| `defineDruxtEditDestination()`        | `@druxt/core/edit`       | Built, with `jsonapi` as the default                                                                         |
| `druxt:edit:start`, `save`, `cancel`  | App hooks                | Built                                                                                                        |
| `findDraft()`, `anchorOf()`           | `@druxt/core/edit`       | Built                                                                                                        |
| `useDruxtEditing()`                   | Auto-imported            | Built: `denied` or `unknown`, `allowed` on an update link an editor reads                                    |
| `druxt.editing`                       | Settings                 | Built: `enabled`, `destination`                                                                              |
| `DruxtEditControls`                   | Core component           | Built: a slot host, rendered by `editing`                                                                    |
| `editing` on `DruxtEntity`            | Prop                     | Renders the controls. The form display in place comes in 2.1.0                                               |
| `editing` on `DruxtField`             | Prop                     | Renders the controls. The widget in place, which saves the field alone, comes in 2.1.0                       |

### What comes in 2.1.0

Each arrives behind the contract above, so adding it doesn't change the public surface:

- A `DruxtField` with `editing` renders its widget and saves that field alone, with a PATCH of one attribute or relationship through the same draft. It reads the entity as the view does.
- The in-place editing toggle on `DruxtEntity`: `editing` renders the form display in place of the view display, with the same `v-model`.
- The permission probe's Drupal-side signal, so `useDruxtEditing()` answers `allowed` or `denied` for an entity without the editor reading its links.
- A Drafts section in the development tools, listing the changed drafts and their fields, with a discard action.
- The field value helpers an inline editor needs, such as a field's text, a type's label field and view modes, and date input conversions.
- A worked destination that opens a change for review in place of writing to Drupal.

## What renders and edits out of the box

Every field formatter and widget in Drupal core has a basic default: native controls and plain markup. The Standard profile's article and page, and Umami's content types, render and edit with no site code.

- A plugin whose default arrives in 2.1.0 falls back to the nearest one of its kind until then.
- A widget that falls back renders the JSON textarea. In development the Druxt DevTools tab names the widget with `DRUXT_E04005`.
- A contrib plugin renders by its kind.

The tables are checked against core's plugin list and Umami's, so a plugin missing from them fails the build's tests.

### Formatters

| Formatter                       | Kind            | Out of the box                                           | Default in |
| ------------------------------- | --------------- | -------------------------------------------------------- | ---------- |
| `author`                        | reference_label | The user's name, linked to the user                      | 2.0.0      |
| `basic_string`                  | string          | Plain text, its line breaks kept                         | 2.0.0      |
| `boolean`                       | boolean         | The format's on or off label                             | 2.0.0      |
| `comment_default`               | none            | Falls back to nothing: nothing                           | 2.1.0      |
| `comment_permalink`             | string          | Falls back to `string`: the subject as text              | 2.1.0      |
| `comment_username`              | string          | Falls back to `string`: the name as text                 | 2.1.0      |
| `content_moderation_state`      | string          | Falls back to `string`: the state's machine name as text | 2.1.0      |
| `cp_entity_reference_label`     | reference_label | Contrib: a reference label                               | 2.0.0      |
| `daterange_custom`              | datetime        | Both dates in the custom format                          | 2.0.0      |
| `daterange_default`             | datetime        | Both dates in the display's date format                  | 2.0.0      |
| `daterange_plain`               | datetime        | Both dates as ISO 8601                                   | 2.0.0      |
| `datetime_custom`               | datetime        | `<time>` in the custom format                            | 2.0.0      |
| `datetime_default`              | datetime        | `<time>` in the display's date format                    | 2.0.0      |
| `datetime_plain`                | datetime        | `<time>` as ISO 8601                                     | 2.0.0      |
| `datetime_time_ago`             | datetime        | `<time>` with plain relative text                        | 2.0.0      |
| `email_mailto`                  | email           | A `mailto:` link                                         | 2.0.0      |
| `entity_reference_entity_id`    | reference_id    | The target's id                                          | 2.0.0      |
| `entity_reference_entity_view`  | reference       | The target in its view mode                              | 2.0.0      |
| `entity_reference_label`        | reference_label | The target's label, linked                               | 2.0.0      |
| `entity_reference_rss_category` | none            | Falls back to nothing: nothing: feed only                | 2.1.0      |
| `file_audio`                    | file            | Falls back to `file_default`: a link to the file         | 2.1.0      |
| `file_default`                  | file            | A link to the file                                       | 2.0.0      |
| `file_extension`                | string          | Falls back to `string`: the value as text                | 2.1.0      |
| `file_filemime`                 | string          | Falls back to `string`: the value as text                | 2.1.0      |
| `file_link`                     | string          | Falls back to `string`: the value as text                | 2.1.0      |
| `file_rss_enclosure`            | none            | Falls back to nothing: nothing: feed only                | 2.1.0      |
| `file_size`                     | string          | Falls back to `string`: the value as text                | 2.1.0      |
| `file_table`                    | file            | A table of files and sizes                               | 2.0.0      |
| `file_uri`                      | string          | Falls back to `string`: the URI as text                  | 2.1.0      |
| `file_url_plain`                | file            | The file's URL as text                                   | 2.0.0      |
| `file_video`                    | file            | Falls back to `file_default`: a link to the file         | 2.1.0      |
| `image`                         | image           | The original file as an image                            | 2.0.0      |
| `image_url`                     | image           | Falls back to `image`: the original file as an image     | 2.1.0      |
| `language`                      | string          | The language's name                                      | 2.0.0      |
| `link`                          | link            | A link                                                   | 2.0.0      |
| `link_separate`                 | link            | The title, then the URL as a link                        | 2.0.0      |
| `list_default`                  | list            | The allowed value's label                                | 2.0.0      |
| `list_key`                      | list            | The stored key                                           | 2.0.0      |
| `media_thumbnail`               | image           | The media's thumbnail as an image                        | 2.0.0      |
| `number_decimal`                | number          | The number, with its scale and separators                | 2.0.0      |
| `number_integer`                | number          | The number, with its separators                          | 2.0.0      |
| `number_unformatted`            | number          | The number as stored                                     | 2.0.0      |
| `oauth2_scope_reference_label`  | unknown         | Contrib: the value as text                               | 2.0.0      |
| `oembed`                        | string          | Falls back to `string`: the URL as text                  | 2.1.0      |
| `responsive_image`              | image           | Falls back to `image`: the original file as an image     | 2.1.0      |
| `string`                        | string          | Plain text, or a link to the entity                      | 2.0.0      |
| `telephone_link`                | telephone       | A `tel:` link                                            | 2.0.0      |
| `text_default`                  | text            | Drupal's filtered HTML                                   | 2.0.0      |
| `text_summary_or_trimmed`       | text            | The summary, or the HTML trimmed                         | 2.0.0      |
| `text_trimmed`                  | text            | The HTML trimmed                                         | 2.0.0      |
| `timestamp`                     | datetime        | `<time>` in the display's date format                    | 2.0.0      |
| `timestamp_ago`                 | datetime        | `<time>` with plain relative text                        | 2.0.0      |
| `uri_link`                      | string          | Falls back to `string`: the URI as text                  | 2.1.0      |
| `user_name`                     | string          | Falls back to `string`: the name as text                 | 2.1.0      |

### Widgets

| Widget                               | Kind         | Out of the box                                          | Default in |
| ------------------------------------ | ------------ | ------------------------------------------------------- | ---------- |
| `boolean_checkbox`                   | checkbox     | A checkbox                                              | 2.0.0      |
| `comment_default`                    | json         | Falls back to the JSON textarea: the JSON textarea      | 2.1.0      |
| `daterange_datelist`                 | json         | Falls back to the JSON textarea: the JSON textarea      | 2.1.0      |
| `daterange_default`                  | daterange    | A start and an end date input                           | 2.0.0      |
| `datetime_datelist`                  | json         | Falls back to the JSON textarea: the JSON textarea      | 2.1.0      |
| `datetime_default`                   | datetime     | A date or date and time input                           | 2.0.0      |
| `datetime_timestamp`                 | datetime     | A date and time input                                   | 2.0.0      |
| `email_default`                      | email        | An email input                                          | 2.0.0      |
| `entity_reference_autocomplete`      | autocomplete | Removable labels and a search box                       | 2.0.0      |
| `entity_reference_autocomplete_tags` | autocomplete | Removable labels and a search box                       | 2.0.0      |
| `file_generic`                       | json         | Falls back to the JSON textarea: the JSON textarea      | 2.1.0      |
| `image_image`                        | json         | Falls back to the JSON textarea: the JSON textarea      | 2.1.0      |
| `language_select`                    | language     | A select of the site's languages                        | 2.0.0      |
| `layout_builder_widget`              | none         | Falls back to nothing: nothing, with a development note | 2.1.0      |
| `link_default`                       | link         | A URL input and a link text input                       | 2.0.0      |
| `media_library_widget`               | media        | Removable media with thumbnails and a search box        | 2.0.0      |
| `moderation_state_default`           | moderation   | A select of the allowed transitions                     | 2.0.0      |
| `number`                             | number       | A number input                                          | 2.0.0      |
| `oauth2_scope_reference`             | json         | Contrib: the JSON textarea                              | 2.0.0      |
| `oembed_textfield`                   | string       | A URL text input                                        | 2.0.0      |
| `options_buttons`                    | buttons      | Radios, or checkboxes for several values                | 2.0.0      |
| `options_select`                     | select       | A select, multiple for several values                   | 2.0.0      |
| `path`                               | path         | The alias in a text input                               | 2.0.0      |
| `string_textarea`                    | string       | A textarea                                              | 2.0.0      |
| `string_textfield`                   | string       | A text input                                            | 2.0.0      |
| `telephone_default`                  | telephone    | A telephone input                                       | 2.0.0      |
| `text_textarea`                      | text         | A textarea, its format kept                             | 2.0.0      |
| `text_textarea_with_summary`         | text         | A summary textarea and a body textarea                  | 2.0.0      |
| `text_textfield`                     | text         | A text input, its format kept                           | 2.0.0      |
| `uri`                                | url          | A URL input                                             | 2.0.0      |

## The payload

The server sends each resource once, in the core store's state.

- A `DruxtEntity`'s own state holds its entity by type, id and language prefix, and its schema by id. The schema is the language's own, kept under the URL prefix the site serves the language at, such as `spanish` for `es`. The browser reads both from the stores when it hydrates.
- An entity from `v-model` goes as a copy, because the store doesn't hold it. So does a form's entity, with its edits.
- A prerendered page sends the copies too, because the payload a static site loads on client navigation has no store in it.

## Router support

The entity module installs the Druxt Router module, and registers `DruxtRouterEntity`, the wrapper the router renders an entity route with.

- It renders the route's entity through `DruxtEntity` in the `full` view mode, under the URL's language prefix.
- The prefix is the wrapper's `langcode`. It is never the entity's own langcode, which Drupal reports as `en` on a site with no prefix.
- A route with no entity doesn't render anything, and development warns once with `DRUXT_E04002`.

A site's own `DruxtRouterEntity` component, such as `components/DruxtRouterEntity.vue`, replaces it. The router passes it `{ path, route, langcode }`, and the entity's type and UUID are under `route.props`:

```vue
<script setup lang="ts">
const props = defineProps(druxtRouterProps)
const { route } = useDruxtRouter(props)
</script>

<template>
  <DruxtEntity
    v-if="route?.props?.uuid"
    :type="route.props.type"
    :uuid="route.props.uuid"
    mode="full"
    :langcode="props.langcode"
  />
</template>
```

For more details, see the [Druxt Router module](https://druxtjs.org/modules/router).

## Storybook

1.x generated Storybook stories for each display. 2.0 has no Storybook integration. The Druxt tab in Nuxt DevTools lists the page's entities, fields and their wrapper candidates in development. A site maintains its stories itself, as it does for any Vue component.

## Coming from 1.x

- The `DruxtField*` formatter components, deprecated in 0.16.0, are gone, and the `entity.components.fields` option with them. The default output renders each formatter natively. A wrapper component chosen by name replaces a formatter component a site customized.
- The mixins are gone. `DruxtEntityMixin`, `DruxtFieldMixin`, `DruxtEntityComponentSuggestionMixin` and `DruxtEntityContextMixin` are replaced by `useDruxtEntity()`, `useDruxtField()` and `useDruxtEntityForm()`, with the `druxtEntityProps`, `druxtFieldProps` and `druxtEntityFormButtonsProps` prop objects a wrapper declares.
- The model is `modelValue`, with `update:modelValue`, where 1.x took `value` and emitted `input`. `v-model="entity"` on `DruxtEntity` and `DruxtEntityForm` works as it did.
- A field's `fields[id].data` is gone. `fields[id].value` holds the value.
- A `query.bypassCache` function is called with the Nuxt app, not the Nuxt context.
- The display's schema comes from the schema store, which the build fills. It never comes from a fetch of the module's own.
- An entity Drupal denies renders the error. In 1.x a quiet empty component hid the cause.
- A link field's external URL and a file's link open in the same tab, unless Drupal's formatter sets a target. 1.x always opened them in a new tab. To keep that for a link field, tick "Open link in new window" on its formatter in Drupal's Manage display. For a file, render the link in a field wrapper, as [Files and images](#files-and-images) shows.
- A field whose value is `false` or `0` renders in a view, as in Drupal. 1.x left it out as empty. To hide one, set the field to hidden in Drupal's Manage display, or leave it out in a wrapper.
- `DruxtField`'s `options` prop, deprecated in 0.5.0 with no effect, is gone. A site that still passes one gets it as an attribute on the field's element, so drop it.
- A template ref to a `DruxtEntityForm` has `dirty` alone. `onSubmit()` and `onReset()` are `submit()` and `reset()` from `useDruxtEntityForm()` in a component inside the form, and `storedEntity` is the store's copy, `useDruxtStore().peekResource({ type, id })`, with `prefix` for a language.
- A routed entity whose bundle has no `full` display renders the `default` display, and names its wrappers from `default`, such as `DruxtEntityNodePageDefault`. 1.x named them from the mode asked for, and its 0.23.0 release told sites to name the wrapper `DruxtEntityNodePageFull`. Rename such a wrapper, and declare a `mode` prop in it to tell a router page from a listed one.
- On a static build, an entity is not read again in the browser when the page mounts, with `query.bypassCache` or without. 1.x read each one again, so a generated page beside a live Drupal could show Drupal's current copy. A static build renders the entity the build read, with `druxt.static.hybrid` too. For content newer than the build, serve the site with Nuxt's server.
- A resource type with no schema doesn't render anything of its own, in development too. 1.x showed the resource in a development panel. Its wrapper or template renders it.
- A plain string, a number and a raw `value` render as text, where 1.x wrote them into the page as HTML. A text field's processed HTML still renders as HTML.
- A view's label is `<span>Label</span>`, where 1.x wrote `<strong>Label:</strong>`. A field wrapper can render the label another way.
- A form's save of an entity with an id sends only the values that changed. 1.x sent the whole model, unchanged values and all. A value changed before `v-model` first gives the form the entity counts as Drupal's own, so change it once the form has the entity.
- Reset on a form given a value puts the value back as it was given. 1.x left the parent's edits in it.

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/entity
- Community Discord server: https://discord.druxtjs.org
