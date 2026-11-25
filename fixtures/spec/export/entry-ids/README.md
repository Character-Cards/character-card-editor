# entry-ids

<!-- sections: ../../../specs/v4/SPEC.md -->

Ruling R6: `1` and `"1"` are the same id as text (§8.2). The card validates; reading it back gives the second a new id (difference 9).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 11: three entries
6. V3X step 12: `id` copied as it is: 1, "1" and 2
7. V3X step 15: nothing 3.1 has is written: spec_version 3.0
