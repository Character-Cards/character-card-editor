# variant-of-follows-rename

<!-- sections: ../../../specs/v4/SPEC.md -->

No icon is named `main`, and the first icon that isn't a variant, `b`, is written `main`. The third icon has a `variant_of` and no `lang`, so it is no variant, and its `variant_of` names `b`: it follows the rename as a variant's does, and is not left naming nothing (RESULT.audit7 E5).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 10: no icon is named `main`: the first icon that isn't a variant, `b`, is written `main`, reported `changed`; the third icon's `variant_of: "b"` is written `main`, reported `changed`; the other two `variant_of` name `a`, which only a variant has, before and after, and are kept
6. V3X step 15: a 3.1 key is written: spec_version 3.1
