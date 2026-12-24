---
'@druxt/entity': minor
---

feat(#982): composite reference widgets keep the nested form.

Until 2.1.0, `file_generic`, `image_image` and the date lists render the JSON textarea with `DRUXT_E04005`, and a display component that lacks both a widget and a field is skipped with `DRUXT_E04006`.
