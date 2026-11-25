# nsfw-asset-adult-skipped

<!-- sections: ../../../specs/v4/SPEC.md -->



Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 8: the card's rating is `mature`, an asset's is `adult`, even the one Step 10 skips (ruling R9): `adult` is written and reported `changed` at `/data/rating` (ruling R20)
6. V3X step 9: the written rating is `adult` and the card has the tag: the `nsfw` tag stays
7. V3X step 10: the asset has no `ext`: skipped and reported; the input has an `assets` list, so `assets: []` is written (R12)
8. V3X step 15: a 3.1 key is written: spec_version 3.1
