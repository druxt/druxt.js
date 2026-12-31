# DruxtEntity example

A small Umami site on `@druxt/entity` and Nuxt 4. It has a layout, a front page, a recipe page and an article page, in plain CSS.

The entity module installs `@druxt/core`, `@druxt/schema` and `@druxt/router` itself. The router adds the page route, so the site has no `pages/` directory. Every page is a Drupal path.

## Quick start

From the monorepo root:

```sh
yarn install
yarn build
yarn dev:example
```

`yarn dev:example` starts a mock Drupal with Umami's content, then `nuxt dev` on this example. Ctrl-C stops both. Open the URL that Nuxt prints.

To read your own Drupal, with no mock:

```sh
DRUXT_BASE_URL=https://drupal.example.com yarn dev:example
```

Only then does the example get build credentials, such as `DRUXT_BUILD_*` and `NUXT_DRUXT_BUILD_AUTH_*`, from your shell or from a `.env` file in this directory. With the mock, the script leaves them out, as they may belong to another site.

## Wrappers

Druxt renders each route and entity from Drupal's configuration. A wrapper is a component in `app/components/` that Druxt finds by its name, and that decides the markup.

| Component                    | Wraps                                                       |
| ---------------------------- | ----------------------------------------------------------- |
| `DruxtRouterViewFront`       | The front page, which Drupal routes to a view.              |
| `DruxtEntityNodeCard`        | A recipe or an article in the `card` view mode.             |
| `DruxtEntityNodeRecipeFull`  | A recipe's page. It places each field by name.              |
| `DruxtEntityNodeArticleFull` | An article's page. It adds the date above the default slot. |

A page with no wrapper, such as `/en/about-umami`, renders from Drupal's display alone.

Comments in the source mark where `@druxt/menu`, `@druxt/blocks`, `@druxt/views` and `@druxt/site` plug in.
