---
'@druxt/entity': patch
---

fix(#982): a `DruxtEntityForm` save that waits on a field, such as a picker creating a term, no longer replaces newer edits.

When the form leaves the page meanwhile, it saves only if its draft is as it left it. Edits made in a newer form of the same entity stay in place. A sign-in or a sign-out meanwhile stops the save.
