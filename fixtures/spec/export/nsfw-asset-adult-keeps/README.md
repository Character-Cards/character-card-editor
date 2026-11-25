# nsfw-asset-adult-keeps

<!-- sections: ../../../specs/v4/SPEC.md -->

V4 reads such a card as `adult` (§7.8).

Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 8: the card's rating is `general`, an asset's is `adult`: `adult` is written and reported `changed` at `/data/rating` (ruling R20)
6. V3X step 9: the written rating is `adult` and the card has the tag: the `nsfw` tag stays
7. V3X step 10: the asset's rating is reported
8. V3X step 15: a 3.1 key is written: spec_version 3.1
