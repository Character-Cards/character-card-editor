# Golden corpus

ccedit's own inputs and the output it froze for them. Conversion against the specification is tested separately,
against the vendored `fixtures/spec/` (see `spec-convert.test.ts`); nothing here is compared with another converter.

- `inputs/*.json`: ccedit's own cards and lorebooks (V1 cards are covered by unit tests, not here).
- `expected/*.v31.json`: ccedit's V3.1 export of each input, frozen. `golden-down.test.ts` lifts the input
  (`liftJson(input, { extras: false })`), writes it down with `v4AsV3(…, "card")`,
  removes `extensions.ccedit` from every `extensions` object and compares the result with the file, with no transform.
- `expected/*.v4.json`: frozen V4 documents `validators.test.ts` checks against the schemas.
- `expected/fingerprints.json` and `fingerprint-texts.json`: text fingerprints `fingerprint.test.ts` checks.

## Regenerating the frozen down files

A deliberate change to the V3.1 export changes these files. Run

    CCEDIT_UPDATE_DOWN=1 pnpm vitest run packages/core/test/golden-down.test.ts

review `git diff fixtures/golden/expected`, and commit it with the change that caused it. The `.v4.json` files are
not rewritten by this.

## What ccedit's V3.1 export does

The frozen files show these choices of `v4AsV3` (CHANGES_V4 §12):

- **`spec_version`.** `"3.0"` unless the card has one of 3.1's keys (`localizations`, `asset_info`, `narration`,
  `user_pov`, `rating`, `license`, or an entry's `extensions.localizations`) or `{{lang}}` in a text, then `"3.1"`.
- **`inline`.** An asset of type `inline` is written as `x-risu-asset`, the name V3 knows, on the asset and in its
  `asset_info` item.
- **What V3 has no place for.** `content_warnings`, `characters_adult`, `appearance`, `picture_prompt`, `voice`, an
  asset's `alt` / `rating` / `credit` / `license` / `localizations` and the lorebook's own `localizations` move under
  `extensions.ccedit.v4`, keyed by their V4 pointer (or are left out with `v4Only: "drop"`). A translation's
  `additional_keys` are not written: V3 does not restore an entry's `secondary_keys`, so a translation of them would
  describe nothing.
- **Scripts and variables.** V3 has no place for them, so the reference export drops them. With extras on (the
  default), scripts are written as SillyTavern regex scripts in `extensions.regex_scripts` and variables as
  `extensions.risuai.defaultVariables`; what those forms can't hold is reported as dropped. The frozen files are
  made with extras on, so a card with scripts or variables shows them there. The export suite and the cross-check
  run with extras off, where both are dropped as in the reference.
- **Fingerprints.** `meta.base_hashes` and `base_hash` are left out (an emptied `meta` with them).

Down-conversion behaviour outside the corpus is covered by `packages/core/test/down.test.ts`.
