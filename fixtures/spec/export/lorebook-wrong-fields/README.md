# lorebook-wrong-fields

<!-- sections: ../../../specs/v4/SPEC.md -->

A null `description` is absent and not reported.

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 11: fields of the wrong type, `entries` that is not a list and another key are reported; `extensions` becomes `{}`, `entries` `[]`
6. V3X step 15: nothing 3.1 has is written: spec_version 3.0
