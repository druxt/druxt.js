---
'@druxt/core': patch
---

fix(#980): the sign-in's callback page says that Drupal refused the sign-in, when Drupal sends the visitor back with an error in place of a code.

Drupal does that when the visitor's role may not grant codes, among other reasons. `useDruxtAuth().handleCallback()` rejects with an error whose `name` is `DRUXT_AUTH_SIGN_IN_REFUSED`, which `@druxt/core/runtime` exports. A callback page of the site's own can then tell a refusal from another failure:

```ts
if (error.name === DRUXT_AUTH_SIGN_IN_REFUSED) failed.value = 'Drupal refused the sign-in.'
```
