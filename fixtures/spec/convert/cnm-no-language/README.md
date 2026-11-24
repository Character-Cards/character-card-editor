# cnm-no-language

<!-- sections: ../../../specs/v4/SPEC.md -->

`creator_notes_multilingual` on a V3 card with no locales and no `language` (§13.2 step 4).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 4: the map is removed. With no `language` there is no key to leave out, so every key, `en` included,
   becomes a locale holding `creator_notes`. `creator_notes` is kept as it is.

Lossless.
