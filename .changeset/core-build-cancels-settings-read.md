---
'@druxt/core': patch
---

fix(#980): a build cancels its read of Drupal's decoupled settings when it gives up on it after 30 seconds.

The unanswered request used to hold the process open after the build, until Drupal answered or closed the connection. When a static build gives up on the read, every page rendered after that keeps what `druxt.site` sets, even if Drupal would have answered later. `useDruxtServerClient()` takes an `AbortSignal` as its second argument, which ends the client's requests and its sign-in.
