# character-keys

Keys the character spec doesn't define are reported; `id` (here not the folder's name) and `$schema` are not read.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the manifest's `schemaVersion` is 1; the character and the scenario are readable.
3. BYAF step 3: `tags` and `greeting` are reported; the `null` `blank` is not; `id` is not compared with the folder.
4. BYAF step 4: the first scenario.
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Reported: `/characters~1c1~1character.json/greeting` (step 3), `/characters~1c1~1character.json/tags` (step 3).
