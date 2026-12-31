---
'@druxt/core': minor
---

feat(#980): the build reads the prefixes without signing in, once for every module, and a failed probe falls back to the langcode with a warning.

A read Drupal refuses, such as with the wrong build credentials, stops a production build with `DRUXT_E01008`. A Drupal that does not answer warns once, as any failure does in development. The build then goes on with the languages `druxt.prefixes` sets, or with none. The index is read first. The only credentials that read and the prefix probes can send are those in `druxt.headers`. A site without the language module then costs one request and no sign-in.
