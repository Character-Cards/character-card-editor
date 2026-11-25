# assets-dropped-keys

<!-- sections: ../../../specs/v4/SPEC.md -->



Steps, in order:
1. V3X step 1: the input is a V4 card: accepted
2. V3X step 2: the frame
3. V3X step 3: the copied fields
4. V3X step 4: the card's extensions
5. V3X step 8: the card has no rating, an asset's is `general`: `general` is written and reported `changed` at `/data/rating` (ruling R20)
6. V3X step 10: `alt`, `rating`, `credit`, `license`, `localizations` and another key are reported; the asset has four keys
7. V3X step 15: the rating is a 3.1 key: spec_version 3.1
