# wrong-types

Fields of the wrong type in every file: each is read as absent and reported under the step that reads it.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the manifest's `schemaVersion` is 1; the character and the scenario are readable.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: the first scenario.
5. BYAF step 5: neither name is a string: `name` `""`, no `nickname`, both reported.
6. BYAF step 6: `persona` reported.
7. BYAF step 7: `narrative` reported.
8. BYAF step 8: `firstMessages` reported.
9. BYAF step 9: `exampleMessages` reported.
10. BYAF step 10: `loreItems` reported.
11. BYAF step 11: `images` reported.
12. BYAF step 12: `backgroundImage` reported.
13. BYAF step 13: `author.name` reported; `creator` `""`.
14. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Reported: `/characters~1c1~1character.json/displayName` (step 5), `/characters~1c1~1character.json/images` (step 11),
`/characters~1c1~1character.json/loreItems` (step 10), `/characters~1c1~1character.json/name` (step 5),
`/characters~1c1~1character.json/persona` (step 6), `/manifest.json/author/name` (step 13),
`/scenarios~1scenario1.json/backgroundImage` (step 12), `/scenarios~1scenario1.json/exampleMessages` (step 9),
`/scenarios~1scenario1.json/firstMessages` (step 8), `/scenarios~1scenario1.json/narrative` (step 7).
