# cnm-card-with-locales

<!-- sections: ../../../specs/v4/SPEC.md -->

`creator_notes_multilingual` on a card that has locales after step 3 (§13.2 step 4).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 3: `language` `en` and the `fr` locale move to `data`.
3. §13.2 step 4: the card has locales, so `creator_notes_multilingual` is removed and nothing more is done with it.
   The `fr` locale keeps its own `creator_notes`; the map's `fr` and `es` texts are not used.

Reported: `creator_notes_multilingual` dropped.
