---
'@druxt/client': minor
---

feat(#979): `prefixOf()`, `langcodeOf()`, `pathPrefix()`, `underPrefix()` and `withoutPrefix()` convert between a langcode, the URL prefix Drupal serves it under, and a path.

A site whose Spanish is served under `/spanish` links and matches paths with them, as Druxt's own components do. `samePrefix()`, `decodePrefix()`, `encodePrefix()` and `prefixSpellings()` compare and write a prefix that has characters outside ASCII, such as `français`. `prefixPath()` writes a prefix as the start of a request's path, `/a%23b` for `a#b`.

```js
import { prefixOf, underPrefix } from '@druxt/client'

underPrefix('/recipes', prefixOf('es', { prefixes: { en: '', es: 'spanish' } })) // '/spanish/recipes'
```
