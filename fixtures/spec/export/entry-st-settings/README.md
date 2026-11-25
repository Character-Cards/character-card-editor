# entry-st-settings

<!-- sections: ../../../specs/v4/SPEC.md -->

Difference 8: reading it back adds the lines for SillyTavern's settings and sets `use_regex` to false for plain keys.

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 11: four entries
6. V3X step 12: `extensions` copied as it is; nothing is added to `content`
7. V3X step 15: nothing 3.1 has is written: spec_version 3.0
