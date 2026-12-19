<img src="https://raw.githubusercontent.com/druxt/druxt.js/HEAD/packages/blocks/banner.svg" alt="DruxtBlocks renders Drupal blocks and block regions in Nuxt">

# DruxtBlocks

[![npm](https://badgen.net/npm/v/druxt-blocks)](https://www.npmjs.com/package/druxt-blocks)
[![dev](https://badgen.net/npm/v/druxt-blocks/dev)](https://www.npmjs.com/package/druxt-blocks/v/dev)
[![CI](https://github.com/druxt/druxt.js/actions/workflows/ci.yml/badge.svg)](https://github.com/druxt/druxt.js/actions/workflows/ci.yml)
[![Known Vulnerabilities](https://snyk.io/test/github/druxt/druxt.js/badge.svg?targetFile=package.json)](https://snyk.io/test/github/druxt/druxt.js?targetFile=package.json)
[![codecov](https://codecov.io/gh/druxt/druxt.js/graph/badge.svg)](https://codecov.io/gh/druxt/druxt.js)

> Render Drupal blocks and block regions in Nuxt with the druxt-blocks components, themed through the Druxt component suggestion system.

DruxtBlocks brings Drupal's block layout to Nuxt. `DruxtBlockRegion` renders
every visible block Drupal places in a theme region, and `DruxtBlock` renders
one block anywhere in your layout. Both resolve through the Druxt
component suggestion system, so overriding one block's markup takes one Vue
component.

![Example DruxtBlockRegion component](https://druxtjs.org/images/druxt-block-region.png)

## Features

- Vue.js components:
  - **DruxtBlock** renders Drupal blocks by UUID or internal ID
  - **DruxtBlockRegion** renders all blocks within a region
- **Druxt settings** filter JSON:API fields
- **@nuxtjs/Storybook** integration

## Installation

> Included with [`druxt-site`](https://druxtjs.org/modules/site). Install it separately only when composing modules yourself.

1. Install the package:

   ```sh
   npm i druxt-blocks
   ```

2. Add the module to `nuxt.config.js`:

   ```js
   export default {
     modules: ['druxt-blocks'],
     druxt: {
       baseUrl: 'https://api.umami.demo.druxtjs.org',
     },
   };
   ```

   Drupal needs the Druxt module too: see the [Druxt install steps](https://druxtjs.org/modules/druxt).

### Development releases

A merge to `0.x` that adds or changes a changeset publishes a development release under the `dev` tag:

```sh
npm i druxt-blocks@dev
```

These are unreleased builds. See [development releases](https://druxtjs.org/how-to/use-development-releases) before using one.

## Vue.js components

### DruxtBlock

Renders a Drupal Block by UUID or Drupal's internal ID.

```vue
<DruxtBlock :id="drupal_internal__id" />
```

```vue
<DruxtBlock :uuid="uuid" />
```

API: [DruxtBlock](https://druxtjs.org/api/packages/blocks/components/DruxtBlock)

### DruxtBlockRegion

Renders all visible blocks by theme and region name.

```vue
<DruxtBlockRegion :name="name" :theme="theme" />
```

API: [DruxtBlockRegion](https://druxtjs.org/api/packages/blocks/components/DruxtBlockRegion)

## Reducing block data

A block fetches every field by default. The `query.fields` option limits them, in `nuxt.config.js`:

```js
export default {
  druxt: {
    blocks: {
      query: {
        fields: ['status'],
      },
    },
  },
};
```

## Storybook

DruxtBlocks adds its stories to Storybook without configuration, with live data from your Drupal backend. See the [Storybook guide](https://druxtjs.org/how-to/storybook).

![DruxtBlocks Storybook integration](https://druxtjs.org/images/druxt-block-storybook.png)

## Options

| Option                | Type       | Required | Default | Description                                                                                                                                    |
| --------------------- | ---------- | -------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `blocks.query.fields` | `string[]` | No       | `[]`    | An array of fields to request for all Block JSON:API queries. `dependencies`, `plugin`, `region`, `settings`, and `theme` are always included. |

`baseUrl` is required. It and the other base options are in the [Druxt module's options](https://druxtjs.org/modules/druxt).

## Links

- DruxtJS: https://druxtjs.org
- Documentation: https://druxtjs.org/modules/blocks
- Community Discord server: https://discord.druxtjs.org
