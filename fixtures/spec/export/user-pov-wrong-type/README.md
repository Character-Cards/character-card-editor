# user-pov-wrong-type

<!-- sections: ../../../specs/v4/SPEC.md -->



Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 6: `user_pov` is not an object: reported, nothing written
6. V3X step 9: no `user_pov` was written: the tags stay as they are
7. V3X step 15: nothing 3.1 has is written: spec_version 3.0
