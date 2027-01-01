---
'@druxt/core': patch
---

fix(#980): a build waits 30 seconds at most for each read of Drupal's decoupled settings while the modules are set up.

When Drupal doesn't answer in that time, the build goes on as it does when it cannot connect to Drupal. The next step that needs the settings asks again, with a limit of its own.
