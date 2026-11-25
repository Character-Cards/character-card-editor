# entry-decorators-diff

<!-- sections: ../../../specs/v4/SPEC.md -->

Difference 7: reading it back removes the empty line, turns `@@end` into `@@depth 0` and moves `@@priority 5` to `priority`.

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 11: one entry
6. V3X step 12: `content` is copied exactly, `@@priority`, `@@end` and the empty line included
7. V3X step 15: nothing 3.1 has is written: spec_version 3.0
