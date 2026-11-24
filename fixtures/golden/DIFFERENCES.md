# Intentional differences between the TS converter and card_v4.py

The golden test compares the TS lift (with `appendixF: false`) to `v3_as_v4` after removing `ccedit` from every
`extensions` object. These are the only differences it allows:

1. **`extensions.ccedit`.** The TS converter keeps what it drops under `extensions.ccedit.original` of the object it
   came from (spec: "Nothing lost silently"). Python drops those values.
2. **Appendix F.** Python implements §13 only. The TS Appendix F steps are off in this suite and covered by their own
   unit tests.

Known edge cases, outside the corpus, where the two can't agree because of JSON number parsing: an entry `id`
written `5.0` is a float in Python (so not kept as an id) but the integer 5 in JavaScript (kept).

Other known divergences, kept out of the corpus. In both the TS side is deliberately stricter and records a loss:

3. **`talkativeness` written `"1_000"`.** Python's `float()` accepts underscores; the TS parser does not.
4. **`@@priority` with non-ASCII digits.** Python's `int()` accepts them; the TS parser accepts ASCII digits only.

V1 cards (a bare object with no `spec`) are not in the corpus: `v3_as_v4` does not reject them but reads none of their
fields and returns an empty card, so there is nothing meaningful to compare. Task 6 unit tests cover V1.

## Down-conversion (`v4AsV3`, phase 3)

The second golden test compares `v4AsV3(liftJson(input, { appendixF: false }).doc, "card").doc` to `v4_as_v3`'s
`.v31.json`, after removing `ccedit` from every `extensions` object on the TS side. `v4_as_v3` is the form Annwyl's
importer reads, which keeps V4's fields in place for a later `/ccv4`; the TS export writes V3 for other applications
as CHANGES_V4 §12 advises. The test applies these differences to the Python output (`asTs` in
`packages/core/test/golden-down.test.ts`), and everything else must match exactly:

5. **`spec_version`.** Python always writes `"3.1"`. The TS writes `"3.0"` unless the card has one of 3.1's keys
   (`localizations`, `asset_info`, `narration`, `user_pov`, `rating`, `license`, or an entry's
   `extensions.localizations`) or `{{lang}}` in a text (CHANGES_V4 §12).
6. **`inline`.** Python leaves the V4 asset type; the TS writes `x-risu-asset`, the name V3 knows, on the asset and
   in its `asset_info` item.
7. **What V3 has no place for.** Python leaves `content_warnings`, `characters_adult`, `appearance`,
   `picture_prompt`, `voice`, an asset's `alt` / `rating` / `credit` / `license` / `localizations` and the
   lorebook's own `localizations` where they are, and renames a translation's `additional_keys` to
   `secondary_keys`. The TS moves each under `extensions.ccedit.v4`, keyed by its V4 pointer (or leaves it out with
   `v4Only: "drop"`): V3 does not restore an entry's `secondary_keys`, so a translation of them would describe
   nothing.
8. **Fingerprints.** Python keeps `meta.base_hashes` and `base_hash`; the TS leaves them out (an emptied `meta` with
   them).

Outside the corpus (no lifted V3 card has them), covered by `packages/core/test/down.test.ts`:

9. **A V4 card's own `extensions` keys named like 3.1's** (`rating`, `localizations`, …): Python moves them to
   `extensions.ccv4_extensions` (and Annwyl's `extensions.v4` with them); the TS keeps them under
   `extensions.ccedit.v4` like any other value V3 can't hold, so a later upgrade puts them back. The same holds for
   a lorebook entry's own `extensions.localizations`: it is kept under its pointer, and the entry's V4
   `localizations` (if any) are then written there as 3.1's translations.
10. **Added tags.** `rating: "adult"` adds the `nsfw` tag and `user_pov` its point-of-view tags when missing;
    Python adds neither.
11. **`scripts` and `variables`.** Python leaves them in place; the TS writes each script SillyTavern's form carries
    exactly into `extensions.regex_scripts`, and each variable a `name=value` line can carry into
    `extensions.risuai.defaultVariables` (Appendix F); the rest go to `extensions.ccedit.v4`.
12. **Macro tidy (phase 9 §2.3).** ccedit writes `{{User}}`, `{{ CHAR }}` and the like as `{{user}}`/`{{char}}`
    (mechanical, `macro-tidy.case`) and rewrites broken spellings such as `{user}` or `{{char_name}}` as a judgement
    (`macro-tidy.broken`). The reference converter does neither; no golden input holds such a spelling.
