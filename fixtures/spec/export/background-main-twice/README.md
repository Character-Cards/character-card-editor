# background-main-twice

<!-- sections: ../../../specs/v4/SPEC.md -->

A V3 card holds at most one background named `main`, variants counted (3.1, Language variants; RESULT.audit6 M1).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 10: three backgrounds are named `main`: the first that isn't a variant keeps the name; the others are written `main3` and `main4`, the first free names (`main2` is taken), each reported `changed`; asset_info uses the written names
6. V3X step 15: a 3.1 key is written: spec_version 3.1
