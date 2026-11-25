# user-pov-wrong-fields

<!-- sections: ../../../specs/v4/SPEC.md -->

A `null` genders item is skipped without a report (Convention 1).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 6: `role` of the wrong type, `genders` items that are not female, male or nonbinary, and another key are reported; a null item is skipped
6. V3X step 9: the genders as written, female and male, give the tags `female pov` and `male pov`
7. V3X step 15: a 3.1 key is written: spec_version 3.1
