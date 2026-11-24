# v3-missing-fields

<!-- sections: ../../../specs/v4/SPEC.md -->

A V3 card with a required field missing and `null` values in fields V4 defines (§13.2 step 2). The input fails the
V3 schema on purpose; `input-tolerated.md` says why.

Steps, in order:
1. §13.2 step 1: the label.
2. §13.2 step 2:
   - `group_only_greetings` is missing and gets its default, `[]`;
   - `creator_notes: null` is read as absent (§2.3) and gets its default, `""`;
   - the `null` item of `tags` is left out;
   - the `null` item of `alternate_greetings`, a list that the greeting translations follow by index, becomes `""`
     (§2.3).

Lossless: a `null` is read as absent, and a missing field has nothing to lose.
