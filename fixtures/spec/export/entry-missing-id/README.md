# entry-missing-id

<!-- sections: ../../../specs/v4/SPEC.md -->

Difference 9: the entry gets a new id when read back, nothing is reported.

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 11: two entries
6. V3X step 12: an entry without an `id` gets none
7. V3X step 15: nothing 3.1 has is written: spec_version 3.0
