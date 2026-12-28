---
'@druxt/core': patch
---

fix(#980): the build stops for a `druxt.auth.drupalLogout` that is not a path on Drupal. A sign-out answers 204 with one set at runtime.

A value without its first slash let the first sign-in through. The sign-out then answered 500, and so did the next sign-in in that browser. On a site with `auth.passwordSession` or `auth.credentials`, the build now stops with the option's name and its value. With such a value set at runtime, the sign-out signs the visitor out and the server logs the option's name.

The server also logs a sign-out whose Drupal session it could not close, such as when Drupal does not answer.
