---
'@druxt/core': minor
---

feat(#980): a claimant claims for its own page's route, so a page that is leaving, or kept alive, never takes the new page's title.

The claim is let go when its owner unmounts or is deactivated. A claimant needs a setup scope, and development warns when the composable is called without one.
