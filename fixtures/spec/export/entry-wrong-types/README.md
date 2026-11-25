# entry-wrong-types

<!-- sections: ../../../specs/v4/SPEC.md -->



Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 11: one entry
6. V3X step 12: every field of the wrong type is reported and takes its default or stays absent; a key that is not a string is skipped, a null too
7. V3X step 15: nothing 3.1 has is written: spec_version 3.0
