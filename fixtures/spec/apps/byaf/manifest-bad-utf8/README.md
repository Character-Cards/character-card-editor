# manifest-bad-utf8

`manifest.json` has one byte that is not UTF-8 (0xFF, in the value of an unknown key `note`). The entry is read with
the byte decoded as U+FFFD, and the reader says so in `warnings` (packages/CHOICES.md, "JSON bytes" and "Warnings";
this case was `refuse-manifest-bad-utf8`, which refused the archive).

Steps, in order:
1. BYAF step 1: a ZIP archive without `card.json` or `card_v4.json`.
2. BYAF step 2: the manifest is read, its invalid byte replaced; `schemaVersion` is 1 and the character is readable.
   The key `note` is not one the reader uses: reported.
3. BYAF step 3: the character's `schemaVersion` is 1.
4. BYAF step 5: `name` `Tamsin Reed` from `displayName`, `nickname` `Tam` from `name`.
5. BYAF step 15: the card, with V3's defaults for the fields nothing maps to.

Reported: `/manifest.json/note` (step 2).

`warnings.json`: `invalid UTF-8 replaced in manifest.json`.
