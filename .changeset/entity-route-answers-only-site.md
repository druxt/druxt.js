---
'@druxt/entity': minor
---

feat(#982): the `/api/_druxt/date-formats/<prefix>` route answers only for the site's languages, read at build with Drupal's configured prefixes.

It answers by prefix or by langcode, so `en` on a site that serves English unprefixed reads the unprefixed formats. It sends each format's type, id and attributes, revalidated by an ETag. After a failed sign-in, the server reads as a visitor and signs in again a minute later, and a failed read stands for a minute. Without patterns, a documented `Intl` style is used.
