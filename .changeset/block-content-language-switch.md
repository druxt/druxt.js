---
'druxt-blocks': patch
---

fix(#1152): after the page changes language in the browser, `DruxtBlockBlockContent` renders its block in the new language.

Before, the block didn't render after a switch such as `/en/recipes` to `/es/recipes`, on a site that runs Nuxt as a server or in `nuxt dev`, until the page was reloaded.
