# first-messages

`firstMessages` with `null`, items that can't be read, and a second usable item.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the manifest's `schemaVersion` is 1; the character and the scenario are readable.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: the first scenario.
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF step 8: `null` skipped; items 1 and 2 reported; item 3 is used (its `characterID` is not checked); item 4, a
   second usable item, reported.
7. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Reported: `/scenarios~1scenario1.json/firstMessages/1` (step 8), `/scenarios~1scenario1.json/firstMessages/2` (step
8), `/scenarios~1scenario1.json/firstMessages/4` (step 8).
