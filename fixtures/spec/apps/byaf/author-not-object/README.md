# author-not-object

`author` is a string: reported, and `creator` is `""`.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: `author` is not an object: reported.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: the first scenario.
5. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
6. BYAF step 13: no author name: `""`.
7. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Reported: `/manifest.json/author` (step 2).
