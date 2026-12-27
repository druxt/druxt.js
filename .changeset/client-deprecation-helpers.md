---
'@druxt/client': minor
---

feat(#979): `createDeprecator()` gives a module the function it warns about its own deprecations with, once for each deprecation and place.

A deprecation is one `DruxtDeprecation` record, and the warning prints its `message` with a link to the package's deprecations page on druxtjs.org. The `error` mode throws in place of the warning, and `off` turns the warning off. `deprecationWarning()`, `deprecationUrl()`, `deprecationId()` and `isDeprecationCode()` give the parts. This replaces `deprecate()` from 1.x's `druxt`.

```js
import { createDeprecator } from '@druxt/client'

const deprecate = createDeprecator()
deprecate('druxt-gallery', {
  code: 'DRUXT_D90001',
  message: 'The `items` prop is deprecated. Use `images`.',
})
```
