# assets-bad-items

<!-- sections: ../../../specs/v4/SPEC.md -->

The output keeps the valid asset. A `null` item is skipped without a report (Convention 1).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 10: a non-object, a missing `ext` and a `uri` of the wrong type are skipped and reported; a null is skipped
6. V3X step 15: nothing 3.1 has is written: spec_version 3.0
