# variant-of-variant-pair

<!-- sections: ../../../specs/v4/SPEC.md -->

Two icons named `x`, both variants, and the first names `x`: V4 ignores it (it names only variants, §7.6). The second doesn't claim its (type, name) pair and loses `lang` and `variant_of`, so it is no variant any more, and the first's `variant_of` would come to replace it: it is dropped too (RESULT.audit7 X4).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 10: one icon is named `main`, so no name changes; the second `x` doesn't claim its pair: its `lang` and `variant_of` are left out, reported `dropped`; it is now no variant, and the first icon's `variant_of: "x"` named only variants in the input, so it is left out, reported `dropped`; the first icon keeps its `lang` in asset_info
6. V3X step 15: a 3.1 key is written: spec_version 3.1
