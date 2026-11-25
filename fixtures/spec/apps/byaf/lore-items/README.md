# lore-items

Lore items: `null` and unusable items, insertion order from the index in `loreItems`, a key with commas kept whole,
placeholders in content but not in keys.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the manifest's `schemaVersion` is 1; the character and the scenario are readable.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: the first scenario.
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF step 10: items 1 and 5 make entries with `insertion_order` 1 and 5; items 2, 3 and 4 reported; the key
   `{user}, barge` is one key.
7. BYAF step 14: `{user}` in the content becomes `{{user}}`; the key is left as it is.
8. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Reported: `/characters~1c1~1character.json/loreItems/2` (step 10), `/characters~1c1~1character.json/loreItems/3` (step
10), `/characters~1c1~1character.json/loreItems/4` (step 10).
