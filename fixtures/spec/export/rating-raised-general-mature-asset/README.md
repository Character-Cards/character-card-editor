# rating-raised-general-mature-asset

<!-- sections: ../../../specs/v4/SPEC.md -->

V4 reads this card as `mature` (§5.4, §7.8): no `nsfw` tag is added. The rating is written as `mature`, the highest of the card's and its asset's, and reported `changed` (ruling R20).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 8: the card's rating is `general`, an asset's is `mature`: `mature` is written and reported `changed` at `/data/rating`
6. V3X step 9: no `nsfw` tag is added
7. V3X step 10: the asset's rating is reported `dropped`
8. V3X step 15: a 3.1 key is written: spec_version 3.1
