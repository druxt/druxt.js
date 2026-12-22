<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/entity/banner.svg" alt="DruxtEntity renders Display Mode powered Entity, Form and Field components">

# DruxtEntity

[![npm](https://badgen.net/npm/v/druxt-entity)](https://www.npmjs.com/package/druxt-entity)
[![dev](https://badgen.net/npm/v/druxt-entity/dev)](https://www.npmjs.com/package/druxt-entity/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> Drupal Display Mode-powered Entity, Form and Field Druxt components.

DruxtEntity renders Drupal content in Vue. Point the `DruxtEntity` component
at a resource type and UUID and it renders the entity's fields exactly as the
Drupal display mode configures them. `DruxtEntityForm` does the same for
forms, with submission and validation handled for you. Drupal keeps deciding
what shows where. Your Nuxt components decide how it looks.

![Example DruxtEntity component](https://druxtjs.org/images/druxt-entity.png)

## Features

- Vue.js components:
  - **DruxtEntity** renders a Drupal Content Entity by UUID
  - **DruxtEntityForm** renders the form of a Drupal content entity
- **Druxt settings** include and filter resource fields
- **Druxt Router** integration
- **@nuxtjs/Storybook** integration

## Installation

> Included with [`druxt-site`](https://druxtjs.org/modules/site). Install it separately only when composing modules yourself.

1. Install the package:

   ```sh
   npm i druxt-entity
   ```

2. Add the module to `nuxt.config.js`:

   ```js
   export default {
     modules: ['druxt-entity'],
     druxt: {
       baseUrl: 'https://api.umami.demo.druxtjs.org',
     },
   }
   ```

   Drupal needs the Druxt module too: see the [Druxt install steps](https://druxtjs.org/modules/druxt).

### Development releases

A merge to `1.0.x` that adds or changes a changeset publishes a development release under the `dev` tag:

```sh
npm i druxt-entity@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## Vue.js components

### DruxtEntity

Renders a Drupal Content Entity by JSON:API resource type, UUID, view mode and schema type.

Fields render as [DruxtField](https://druxtjs.org/api/packages/entity/components/DruxtField) components, as the Drupal display mode configures them.

```vue
<DruxtEntity :type="resourceType" :uuid="uuid" :mode="displayMode" />
```

An entity renders from the Vuex store, so a newer copy stored anywhere, such as a save, shows everywhere it renders, the rows of a view included. Unsaved edits stay on the component that holds them, and each language keeps its own. For an entity loaded by its `uuid`, the `entity` property is a copy of the stored entity without edits, with the `included` data of `model`. With `v-model`, or with nothing stored, it is a copy of `model`, edits included. Read `model` for the edited one.

API: [DruxtEntity](https://druxtjs.org/api/packages/entity/components/DruxtEntity)

### DruxtEntityForm

Renders the form of a Drupal content entity, with submission and validation.

```vue
<DruxtEntityForm
  :type="resourceType"
  :mode="displayMode"
  @error="onError"
  @submit="onSubmit"
  v-model="entity"
/>
```

![Example DruxtEntityForm component](https://druxtjs.org/images/druxt-entity-form.png)

Flip `schemaType` between `form` and `view` to preview unsaved edits on the form itself. The component's `dirty` property, read through a `ref`, says whether there are any:

```vue
<DruxtEntityForm ref="form" :type="resourceType" :uuid="uuid" :schema-type="schemaType" />
```

`dirty` is for a form loaded by its `uuid`. It stays `false` for a form bound with `v-model`, whose parent holds the data, and for a new entity before its first save.

`v-model` works through the `Druxt` component too: `<Druxt v-model="entity" module="entity-form" :props-data="{ type, uuid }" />`.

API: [DruxtEntityForm](https://druxtjs.org/api/packages/entity/components/DruxtEntityForm)

## Entity queries

The `query` setting includes related resources and filters the returned fields.

- **fields** is an array of strings, or an array of arrays. Formatted for the Drupal JSON:API Params `addFields` method, used to filter the returned resource fields.
- **include** is an array of relationship id's to include in the returned resources.
- **schema** is a Boolean. If `true`, fields will be populated by the Drupal Display schema information.

_Example: wrapper component with Query settings:_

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

_Example: DruxtEntity with settings property:_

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

The default behaviour can be set via `nuxt.config.js`:

```js
druxt: {
  entity: {
    query: {
      fields: ['path', 'title'], // Apply filter to all Entity queries.
      schema: true, // Filter by display mode field settings.
    },
  },
}
```

## Router support

The [Druxt Router module](https://druxtjs.org/modules/router) renders a content entity's route with the **DruxtRouterEntity** component, which this module provides.

## Storybook

DruxtEntity adds its stories to Storybook without configuration, with live data from your Drupal backend. See the [Storybook guide](https://druxtjs.org/how-to/storybook).

## Deprecations

The default DruxtField components are deprecated. See the
[deprecations page](https://druxtjs.org/modules/entity/deprecations) for what replaces them.

## Options

| Option                     | Type                     | Required | Default | Description                                                                    |
| -------------------------- | ------------------------ | -------- | ------- | ------------------------------------------------------------------------------ |
| `entity.components.fields` | `boolean`                | No       | `false` | Whether to import deprecated default Field components.                         |
| `entity.query.fields`      | `string[] \| string[][]` | No       | `[]`    | An array of fields, or of field arrays, to filter all Entity JSON:API queries. |
| `entity.query.schema`      | `boolean`                | No       | `false` | Whether to automatically filter fields based on Display schema.                |

`baseUrl` is required. It and the other base options are in the [Druxt module's options](https://druxtjs.org/modules/druxt).

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/entity
- Community Discord server: https://discord.druxtjs.org
