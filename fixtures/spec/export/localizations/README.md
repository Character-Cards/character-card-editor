# localizations

<!-- sections: ../../../specs/v4/SPEC.md -->



Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 5: language; each locale rebuilt from its fields; `appearance`, `voice` and `meta.base_hashes` reported; a locale with nothing left is written as `{}`; keys keep their case
6. V3X step 15: a 3.1 key is written: spec_version 3.1
