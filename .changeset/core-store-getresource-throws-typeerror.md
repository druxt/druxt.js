---
'@druxt/core': major
---

feat(#980)!: the store's `getResource()` throws a `TypeError` naming an empty type or id. 1.x returned an empty object.

A query takes its `include` and `sort` as a list too, such as `include: ['uid']` or `include[]=uid`. 1.x threw on both.

`getResource()` also reports a failed request for the resource as `error` on its result instead of hiding it. The error has the response's status code and status text, never Drupal's own detail. Without a response, it is a 500 with `network: true`. A related resource whose own request fails has no `error`. It is missing from `included`, or is there with only the fields already in the store. The development tools list each module once per candidate set, with a count.
