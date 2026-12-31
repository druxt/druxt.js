---
'@druxt/core': minor
---

feat(#980): `DruxtWrapper`'s element leaves off an empty `class`, `id` or `style`, and any other attribute that the module itself gives as empty.

A server render then does not write `style=""`. Another attribute that the site sets stays, even when it is empty, such as `hidden`.

An attribute the site sets on a module is on that element once, as in 1.x. An `aria-label` or a `data-*` attribute alone adds the element.

A listener set on a module, such as `@click`, is on that element too, in place of 1.x's `@click.native`. A listener alone adds the element around content.
