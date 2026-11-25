# assets-legacy-type

<!-- sections: ../../../specs/v4/SPEC.md -->

The V4 schema refuses the legacy name, but a reader accepts it (§7.3). It comes back as `inline` (difference 5).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 10: a legacy `x-risu-asset` stays as it is
6. V3X step 15: nothing 3.1 has is written: spec_version 3.0
