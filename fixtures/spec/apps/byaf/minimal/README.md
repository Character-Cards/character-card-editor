# minimal

The smallest archive the reader accepts: a manifest with one character path and no scenarios, and a character file
with only `schemaVersion`.

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: version 1; the character is readable; no `scenarios`, so the list is empty.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 4: no scenario.
5. BYAF step 5: no names: `name` `""`, no `nickname`.
6. BYAF step 6: no `persona`: `""`.
7. BYAF steps 7 to 9: no scenario: `""`.
8. BYAF step 10: no lore items: no `character_book`.
9. BYAF steps 11 and 12: no `assets`.
10. BYAF step 13: no author: `creator` `""`.
11. BYAF step 14: nothing to replace.
12. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.
13. BYAF step 16: no settings.

Nothing is reported.
