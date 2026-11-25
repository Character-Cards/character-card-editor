# rating-raised-absent-adult-asset

<!-- sections: ../../../specs/v4/SPEC.md -->

V4 reads a card with no rating and a rated asset as that rating (§7.8). The rating is written as `adult`, the highest of the card's and its asset's, and reported `changed` (ruling R20).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 8: the card's rating is absent, an asset's is `adult`: `adult` is written and reported `changed` at `/data/rating`
6. V3X step 9: the `nsfw` tag is added
7. V3X step 10: the asset's rating is reported `dropped`
8. V3X step 15: a 3.1 key is written: spec_version 3.1

Round trip: the `nsfw` tag added for `adult` comes back as a tag, and the asset's rating is gone (`roundtrip.json`).
