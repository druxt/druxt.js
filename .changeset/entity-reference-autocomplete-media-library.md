---
'@druxt/entity': minor
---

feat(#982): a reference's autocomplete and media library widgets show removable labels and a search by label.

The autocomplete can create a term before the save, but the media library does not create a media item. A term added to the field while another is being created is created too. A reference's select and buttons list the candidates, read with the form's credentials. A read of them that fails without a refusal leaves the widget with none, and development notes it with `DRUXT_E04009`.
