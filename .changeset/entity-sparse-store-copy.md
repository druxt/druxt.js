---
'druxt-entity': patch
---

fix(#1149): a rendered entity keeps its content when a collection fetched with fewer fields stores it during the fetch that follows a cache clear.

Rendering from the store is new in this release, and this completes it. A module that fetches a collection of IDs and renders a `DruxtEntity` for each one keeps its entities after `druxt/clearCache`.
