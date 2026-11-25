# locale-wrong-types

<!-- sections: ../../../specs/v4/SPEC.md -->

A null greeting item becomes `""` with no report.

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 5: a locale that is not an object is skipped; wrong-typed fields, list items, nested keys and other keys are reported
6. V3X step 15: a 3.1 key is written: spec_version 3.1
