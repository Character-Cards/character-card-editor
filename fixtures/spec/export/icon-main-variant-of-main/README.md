# icon-main-variant-of-main

<!-- sections: ../../../specs/v4/SPEC.md -->

No icon is named `main`, and a variant's `variant_of` names `main`: it named no asset, and must not come to name the icon that is written `main`, so it is dropped (RESULT.audit6, review R3).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 10: no icon is named `main`: the third icon's `variant_of: "main"` named no asset, so it is left out, reported `dropped`; the first icon that isn't a variant, `a`, is written `main`, reported `changed`; the third icon keeps its `lang` in asset_info
6. V3X step 15: a 3.1 key is written: spec_version 3.1
