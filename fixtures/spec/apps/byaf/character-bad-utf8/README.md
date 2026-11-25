# character-bad-utf8

The character's JSON entry has one byte that is not UTF-8 (0xFF, at the end of `name`). It is decoded as U+FFFD and
the entry is read (packages/CHOICES.md, "JSON bytes" and "Warnings").

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the manifest's `schemaVersion` is 1 and the character is readable.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` followed by U+FFFD from `name`.
5. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Nothing is reported. `warnings.json`: `invalid UTF-8 replaced in characters/c1/character.json`.
