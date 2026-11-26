# schema-drops-locales

<!-- sections: ../../../specs/v4/SPEC.md -->

Locales V4's schema refuses (packages/CHOICES.md, "Step 3, schema"): each is dropped and reported, and the others
are kept, so the output is a valid V4 card.

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 4: `creator_notes_multilingual` `fr` becomes the locale `fr` with its `creator_notes`. (A key that is
   no language tag can't be in a valid V3 input; the unit tests cover it.)
3. §13.4 step 7, the entry's `extensions.localizations`:
   - `de` has content that starts with `@@`, which V4 refuses in a locale's content: dropped and reported;
   - `it` is `5`, not an object: dropped and reported;
   - `fr` moves to the entry's `localizations`.

Reported: the entry's `extensions/localizations/de` and `extensions/localizations/it` (§13.4 step 7), both
`dropped`.
