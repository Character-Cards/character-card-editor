# icon-main-twice-variant-of

<!-- sections: ../../../specs/v4/SPEC.md -->

A second icon named `main` is not given a name that a `variant_of` uses: the `variant_of` named no asset, and must not come to name one (RESULT.audit6 L1).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 10: two icons are named `main`: the first keeps the name; `main2` is what the third icon's `variant_of` names, so the second is written `main3`, reported `changed`
6. V3X step 15: a 3.1 key is written: spec_version 3.1
