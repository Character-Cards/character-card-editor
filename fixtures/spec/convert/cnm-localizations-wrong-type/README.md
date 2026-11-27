# cnm-localizations-wrong-type

<!-- sections: ../../../specs/v4/SPEC.md -->

A V3 card with `creator_notes_multilingual` and a `localizations` key of its own that is a string. V3 doesn't define
`localizations`, so the input is valid; V4 does, as an object (§6).

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 4: the card has no locales, so each key of `creator_notes_multilingual` becomes a locale holding that
   text as `creator_notes`. They take the place of the string `localizations`, which is of the wrong type and so read
   as absent (§2.3).

Reported: `/data/localizations`, `dropped` by §2.3, as it is when nothing takes its place. The notes are carried
over, so they are not reported.
