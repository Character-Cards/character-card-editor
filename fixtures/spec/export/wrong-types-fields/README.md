# wrong-types-fields

<!-- sections: ../../../specs/v4/SPEC.md -->

Every kind of copied field with a wrong type.

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: each field of the wrong type is read as absent and reported; a `null` is absent and not reported
4. V3X step 4: the card's extensions
5. V3X step 15: nothing 3.1 has is written: spec_version 3.0
