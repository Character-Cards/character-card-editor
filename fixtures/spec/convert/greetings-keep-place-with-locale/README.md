# greetings-keep-place-with-locale

<!-- sections: ../../../specs/v4/SPEC.md -->

A wrong-typed greeting keeps its place, so that a locale's greetings still match by index (§6.2; packages/CHOICES.md,
"Wrong types").

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 2 with §2.3: `alternate_greetings` is `["One.", 5, "Three."]`. The `5` is not a string, and becomes
   `""`, not removed: the greeting list has a partner, the French list in the locale, and the two match by index.
   The result is `["One.", "", "Three."]`, and the French `["Un.", "Deux.", "Trois."]` still has "Three." and
   "Trois." in the same place.
3. §13.3: `language` and `localizations` move out of `extensions`.

Reported: `/data/alternate_greetings/1`, `dropped`, rule `§2.3`.

The input fails the 3.1 schema on purpose; `input-tolerated.md` says why.
