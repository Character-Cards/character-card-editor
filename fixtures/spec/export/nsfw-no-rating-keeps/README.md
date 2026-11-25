# nsfw-no-rating-keeps

<!-- sections: ../../../specs/v4/SPEC.md -->

A V3 application that filters on the tag stays safe. Reading the card back gives it `rating: "adult"` (difference 2).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 9: no rating as written: the `nsfw` tag stays (ruling R1)
6. V3X step 15: nothing 3.1 has is written: spec_version 3.0
