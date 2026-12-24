---
'@druxt/core': minor
---

feat(#980): `druxt.static.files` keeps a public file's path on the site and copies each such file a page names into the output.

A static site then shows those images with no Drupal at run time. An absolute URL to a file stays as it is, and that file is not copied. The option warns with `DRUXT_E01005` about a file Drupal did not answer.
