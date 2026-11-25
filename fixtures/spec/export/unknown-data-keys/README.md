# unknown-data-keys

<!-- sections: ../../../specs/v4/SPEC.md -->

An application's own key of `data` is kept (V4 §3.4, ruling R2) and not reported.

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: keys of `data` that no step reads are copied as they are, nulls and nested values too
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 15: nothing 3.1 has is written: spec_version 3.0
