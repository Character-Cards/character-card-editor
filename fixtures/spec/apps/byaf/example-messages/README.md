# example-messages

`exampleMessages` joined with one newline, skipping `null` and reporting items that can't be read.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the manifest's `schemaVersion` is 1; the character and the scenario are readable.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: the first scenario.
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF step 9: items 0, 3 (empty text) and 4 joined with `\n`; `null` skipped; item 2 reported.
7. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Reported: `/scenarios~1scenario1.json/exampleMessages/2` (step 9).
