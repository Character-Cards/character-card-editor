# settings-none

Settings that mean "none" are not reported: `promptTemplate` and `grammar` `null`, an empty `messages`.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the manifest's `schemaVersion` is 1; the character and the scenario are readable.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: the first scenario.
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF step 16: `promptTemplate` and `grammar` are `null`, `messages` is empty: nothing.
7. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Nothing is reported.
