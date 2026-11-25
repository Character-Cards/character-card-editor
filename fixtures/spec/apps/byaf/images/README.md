# images

Pictures: usable items in order with numbered names; items that can't be read, that don't match the pattern (which is
case-sensitive) or aren't in the archive; a picture in the folder that `images` doesn't list.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the manifest's `schemaVersion` is 1; the character and the scenario are readable.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: the first scenario.
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF step 11: items 1, 6 and 7 are `main`, `image2` and `image3`; item 1's label is reported, item 7's `null` label
   is not; items 2 (not under `images/`), 3 (upper-case extension), 4 (missing), 5 (a string) and 8 (no path) are
   reported once each; `unlisted.png` is not read.
7. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Reported: `/characters~1c1~1character.json/images/1/label` (step 11), `/characters~1c1~1character.json/images/2` (step
11), `/characters~1c1~1character.json/images/3` (step 11), `/characters~1c1~1character.json/images/4` (step 11),
`/characters~1c1~1character.json/images/5` (step 11), `/characters~1c1~1character.json/images/8` (step 11).
