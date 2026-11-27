# icon-main-none

<!-- sections: ../../../specs/v4/SPEC.md -->

A V3 card with two or more icons, variants counted, holds exactly one named `main` (3.0 schema; 3.1, Language variants; RESULT.audit5 M6).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 10: every icon is a variant (of an asset of another type), so none is the main icon and none is named `main`: the first icon, `p-fr`, is written `main`, reported `changed`; its `variant_of` is kept; asset_info uses the written names
6. V3X step 15: a 3.1 key is written: spec_version 3.1
