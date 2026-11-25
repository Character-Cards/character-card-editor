# no-scenario

Every scenario path is unreadable, so there is no scenario.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the only scenario is not a JSON object: reported; the list is empty.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: no scenario.
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF steps 7 to 9: `""`; step 12: nothing.
7. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Reported: `/manifest.json/scenarios/0` (step 2).
