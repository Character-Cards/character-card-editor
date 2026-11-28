# variant-of-variant-main

<!-- sections: ../../../specs/v4/SPEC.md -->

Two icons, each a variant of the other's name: V4 ignores both `variant_of` (a variant of a variant, §7.6). The second names `main`, which no icon has, so it is dropped before the first icon is written `main`; the second icon is then no variant, and the first's `variant_of`, which names it, would come to replace it, so it is dropped too (RESULT.audit7 X4).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 10: no icon is named `main`: the second icon's `variant_of: "main"` named no asset, so it is left out, reported `dropped`; the first icon (no icon isn't a variant) is written `main`, reported `changed`; the second icon is now no variant, and the first's `variant_of: "main3"` named only a variant in the input, so it is left out, reported `dropped`; both keep their `lang` in asset_info
6. V3X step 15: a 3.1 key is written: spec_version 3.1
