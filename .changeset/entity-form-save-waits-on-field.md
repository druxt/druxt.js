---
'@druxt/entity': patch
---

fix(#982): a `DruxtEntityForm` save that waits on a field, such as a picker creating a term, no longer replaces newer edits.

When the form leaves the page meanwhile, it saves only if its draft is as it left it. Edits made in a newer form of the same entity stay in place. A sign-in or a sign-out meanwhile stops the save, and the field stops after the term it was creating. That term is on the form for the next save, and it doesn't open the form's draft again. What a person types meanwhile does.
