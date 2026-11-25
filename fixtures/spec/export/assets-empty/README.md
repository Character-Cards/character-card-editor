# assets-empty

<!-- sections: ../../../specs/v4/SPEC.md -->

Absent `assets` means the default `ccdefault:` icon; an empty list means none.

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 10: an empty `assets` list is written as `[]` (R12): no assets, not the default icon
6. V3X step 15: nothing 3.1 has is written: spec_version 3.0
