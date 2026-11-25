# scenarios

Two scenarios: the second is reported as a whole (its own unknown key is not reported separately); the first's unknown
key is reported.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the manifest's `schemaVersion` is 1; the character and the scenario are readable.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: `scenario1.json` is the first scenario; its `mood` is reported; `scenario2.json` is reported at its
   entry.
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF step 7: `scenario`.
7. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Reported: `/scenarios~1scenario1.json/mood` (step 4), `/scenarios~1scenario2.json` (step 4).
