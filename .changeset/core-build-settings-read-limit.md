---
'@druxt/core': patch
---

fix(#980): a build waits 30 seconds at most for Drupal's decoupled settings while the modules are set up.

When Drupal doesn't answer in that time, the build goes on as it does when it cannot connect to Drupal. The modules set up after that don't wait for the settings again. A later step that needs them, such as a static build's copy of the logo and favicon, asks again, with a limit of its own.
