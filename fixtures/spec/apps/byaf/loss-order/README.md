# loss-order

The loss report's order (Convention 7): by pointer in code-point order, so `images/10` comes between `images/1` and
`images/2`, and U+E000 before U+1F600 (JavaScript's default sort, by UTF-16 code units, would put U+1F600 first).

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the manifest's `schemaVersion` is 1; the character and the scenario are readable.
3. BYAF step 3: the two keys are reported.
4. BYAF step 4: the first scenario.
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF step 11: the eleven strings in `images` are reported.
7. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Reported: `/characters~1c1~1character.json/images/0` (step 11), `/characters~1c1~1character.json/images/1` (step 11),
`/characters~1c1~1character.json/images/10` (step 11), `/characters~1c1~1character.json/images/2` (step 11),
`/characters~1c1~1character.json/images/3` (step 11), `/characters~1c1~1character.json/images/4` (step 11),
`/characters~1c1~1character.json/images/5` (step 11), `/characters~1c1~1character.json/images/6` (step 11),
`/characters~1c1~1character.json/images/7` (step 11), `/characters~1c1~1character.json/images/8` (step 11),
`/characters~1c1~1character.json/images/9` (step 11), `/characters~1c1~1character.json/` (step 3),
`/characters~1c1~1character.json/😀` (step 3).
