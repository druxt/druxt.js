---
'@druxt/core': minor
---

feat(#980): the build reads the prefixes without signing in, once for every module, and a failed probe falls back to the langcode with a warning.

A read Drupal refuses, such as with the wrong build credentials, stops a production build with `DRUXT_E01008`. A Drupal that does not answer warns once, as any failure does in development, and the proxy then serves only the unprefixed endpoint. It reads the index first, with no credentials except any in `druxt.headers`. A site without the language module then costs one request and no sign-in.
