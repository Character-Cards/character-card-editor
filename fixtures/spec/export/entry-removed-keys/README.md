# entry-removed-keys

<!-- sections: ../../../specs/v4/SPEC.md -->

V4's schema refuses the three, and V3 would read them back as placement and second keys.

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 11: one entry
6. V3X step 12: `position`, `secondary_keys`, `selective` and another key are reported, not written
7. V3X step 15: nothing 3.1 has is written: spec_version 3.0
