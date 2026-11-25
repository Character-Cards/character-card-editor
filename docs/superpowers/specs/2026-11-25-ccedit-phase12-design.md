# Character Card Editor, phase 12: V3 export as the reference writes it

Status: design, approved 2026-11-25.
Parent specs: `2026-11-22-character-card-editor-design.md` ("main §") and the phase 2–11 specs. Everything there still
holds unless this document changes it.

## 1. Goal and scope

ccedit's V4 → V3 export (`v4AsV3`, and PNG/CHARX output with a V3 card beside the V4 one) follows character-card-specs'
`references/v3-export.md` (steps V3X 1–15) and its `fixtures/export/` cases, at commit `6cabd10`, and a cross-check
`export` aspect against the reference `v3-export` library holds it there, as phases 10 and 11 did for import.

**Evidence (probe, 2026-11-25).** Of the 113 JSON export cases, 41 match ccedit today and 72 differ (28 with valid V4
input, 44 with tolerated input). Of the 9 file cases, 3 pass; the chunk layout and CHARX member order already match.
Differences touch most steps: no refusals (step 1); unreported or copied top-level keys and wrong types (2–4); locales
copied whole (5, 13); extra keys and no clamping in 3.1 keys and `depth_prompt` (6, 7); the rating rule (8); tags only
ever added (9); `asset_info` and the main icon name (10); book and entries copied (11, 12); scripts and variables
written into app extensions (14); the `{{lang}}` count that picks 3.0 or 3.1 (15).

**A correctness bug this fixes.** ccedit's export ignores asset ratings: a card rated `general` with an adult asset
exports as a V3 card that reads less restricted than the V4 card, with no `nsfw` tag and no report.

**User decisions (2026-11-25):**
- Scripts and variables: keep ccedit's writing of them into `extensions.regex_scripts` and
  `extensions.risuai.defaultVariables` as a ccedit extra (extras on); with extras off, drop them as the reference does.
- Design section 1 approved as written below.

**Binding rules carried over unchanged:** originals are never overwritten; nothing is lost silently; no network; core
purity; `--force` replaces only ccedit's own outputs; zip limits apply; with extras on, behaviour changes only where
the reference export or this document says.

## 2. Design

### 2.1 Vendoring

`pnpm vendor-specs` takes character-card-specs `6cabd10`: `fixtures/export/`, `references/v3-export.md` (for the
docs), the CHOICES row "PNG, both cards", and the built `packages/ts/v3-export/dist` into
`vendor/character-card-specs/v3-export/` with its sha256 list. Specs and schemas are unchanged since `7344f8e`; the
import suites must stay green.

### 2.2 The extras split

`v4AsV3(doc, kind, { extras })` (default `true`, as `liftJson`):

- **extras off** — exactly the reference export: the same V3 card, the same loss report, the same refusals.
- **extras on** — the same, except scripts and variables, which ccedit writes into `extensions.regex_scripts` and
  `extensions.risuai.defaultVariables` (Appendix F) instead of dropping them; documented in `docs/BEYOND-SPEC.md`.

The web app and the CLI keep extras on. Every other step, including the rating rule, tags, clamping and the 3.0/3.1
choice, follows the reference on both paths.

### 2.3 Reports

The export report gains `specLosses` in the reference's shape (`{ pointer, kind, rule }`, pointer into the V4 input,
kind `dropped` | `kept` | `changed`, rule `V3X step N` or as the reference writes it), sorted and de-duplicated as
phase 11's import losses. ccedit's own `changes` stay; changes the reference does not report (tags added, `inline` →
`x-risu-asset`) stay in `changes` as `info` and add no spec loss.

### 2.4 Tests

- `spec-export.test.ts`: every JSON case (card, losses, `roundtrip.json` where present) and every file case (chunk
  layout, CHARX members and bytes, refusals with the expected error).
- Cross-check `export` aspect: for each V4 document the cross-check builds, ccedit's export with extras off against
  `exportV3`, `writePngWithV3`, `writeCharxWithV3` from the vendored library; strict known-differences list, starting
  from today's differences, shrinking task by task, ending with only ccedit-only formats.
- Frozen down corpus (`fixtures/golden/expected/*.v31.json`) regenerated where it moves, each file named with its step.

## 3. Order of work

1. Vendoring, the export suite and the cross-check `export` aspect, with today's differences listed.
2. V3X steps 1–7.
3. Steps 8–10 (rating, tags, assets and `asset_info`).
4. Steps 11–15, the scripts and variables extras split, and the 3.0/3.1 choice.
5. PNG and CHARX: removing card and asset chunks of every text kind from the picture, refusing a non-V4 card with the
   error the cases expect; docs (README, BEYOND-SPEC, main spec §13, `fixtures/golden/README.md`); release check.

**Out of scope:** the Python library; any change to import.

## 4. Open questions

None blocking.

## 5. Plan rulings

Decisions made while planning and building phase 12; each says what it costs if wrong.

- round trip for the 75 cases without roundtrip.json (toV4(expected) vs input less losses, spec_version 4.0, fixtures README) moves to Task 1, which has real specLosses — plan wording said "one per roundtrip.json"; the fixtures contract decides — cost if wrong: Task 1 grows
- ccedit refuses an export by throwing (ccedit API convention: ReadError/WriteError the CLI and web already report), not by returning {error}; tests assert the reason text, that the input document is unchanged, and no losses; file cases also check the reason — reference Convention 9 returns instead, a shape difference only — cost if wrong: an API reshape later
- the lift difference localizations {"locales":{}} read as none stays a known round-trip entry, out of phase 12 scope (spec: no import change); listed for a follow-up — cost if wrong: one known entry lives on
- keep-mode export keeps the original of a clamped talkativeness or floored/zeroed depth under ccedit.v4 (noPlace) — keeps the V4→V3.1→V4 keep-mode promise; V3 output unchanged — carried into Task 2 — cost if wrong: small extra code
- keep-mode V4→V3.1→V4 does not restore a raised rating or a renamed main icon (reported changed, as the reference round-trip documents); removed tags and skipped assets return as reported ccedit.original losses — the safety raise is intended; nothing silent — cost if wrong: a later keep-mode restore marker
- `writeCard` and `planCard` take `extras` (default on, passed to `v4AsV3`); the cross-check and the export suite write
  with `extras: false`, which is the reference's file. A PNG removes `chara-ext-asset_` chunks of the given picture for
  every target, so a V3.1-only PNG gets only the chunks `companionAssetChunks` writes - cost if wrong: none for V4/V3
  output, which has no such chunks.
