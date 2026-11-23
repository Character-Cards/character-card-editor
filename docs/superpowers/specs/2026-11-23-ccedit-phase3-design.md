# Character Card Editor, phase 3: V3.1 output and editor completeness

Status: design, approved section by section on 2026-11-23.
Parent specs: `2026-11-22-character-card-editor-design.md` ("main §") and `2026-11-22-ccedit-phase2-web-design.md`
("phase 2 §"). Everything there still holds unless this document changes it. "V4 §" refers to `SPEC_V4.md` in
chatbot, "CHANGES_V4 §" to `CHANGES_V4.md` beside it.

## 1. Goal and scope

Phase 3 finishes what main §13 lists for it, as one spec and one plan:

- **V3.1 output.** Down-conversion from V4, V4 + V3.1 companion PNG/CHARX, `ccedit export`, `upgrade --target
  v4+v31|v31 --v4-only`, `--decisions` replay, and the web export dialog's target choice.
- **Editor completeness.** Assets, Scripts, Variables, Locales and Meta & rating tabs; the full lint set (main §8);
  validation in a Worker; the script pattern tester.
- **Phase 2 follow-ups** triaged as safe to defer before the phase 2 merge (§6).

**Binding rules carried over unchanged:** originals are never overwritten (no write-back API in the web app; the CLI
never writes, replaces, renames or deletes an input and refuses any run that would); nothing is lost silently (every
value an output can't carry is a recorded change, kept unless the user chose to drop it); no network; one editing
tab at a time; every phase 2 editing rule (buffered fields register flush and discard, structural edits flush first
and build from the fresh card, everything disabled read-only, failures shown).

**User decisions (2026-11-23):** one spec for both halves; PNG and CHARX outputs default to V4 + V3.1 companion;
JSON stays V4 by default.

## 2. Down-conversion (core)

`packages/core/src/down/` ports `v4_as_v3` / `entry_as_v3` from `../chatbot/companion/card_v4.py`, following
CHANGES_V4 §12 and main §7.2: `down.ts` holds `v4AsV3`, `appendix-f.ts` writes scripts back in SillyTavern's
form. Upgrading a V3.1 file again restores what `extensions.ccedit.v4` kept (`lift/kept-v4.ts`).

```ts
export interface DownOptions { v4Only?: "keep" | "drop" }          // default "keep"
export interface DownResult { doc: JsonObject; changes: Change[] }  // kinds "info" and "loss" only
export function v4AsV3(card: JsonObject, kind: "card" | "lorebook", options?: DownOptions): DownResult;
```

- V4 fields with a 3.1 key go back to `extensions`. `rating: "adult"` also adds the `nsfw` tag, `user_pov` adds the
  point-of-view tags, `inline` becomes `x-risu-asset`, and asset `lang` / `variant_of` become `extensions.asset_info`.
- Fields with no place in V3 (`content_warnings`, `characters_adult`, `appearance`, `picture_prompt`, `voice`, asset
  `alt` / `rating` / `credit` / `license`, lorebook `localizations`, a locale's `additional_keys`): with
  `v4Only: "keep"` they are kept under `extensions.ccedit.v4` (keyed by their V4 JSON Pointer) and recorded as `info`;
  with `"drop"` they are removed and recorded as `loss`.
- `scripts` are written in SillyTavern's form only, and only when the lift's Appendix F.3 reads that form back as
  exactly the same script (writing RisuAI's form too would bring each script back twice); any other script stays
  in `extensions.ccedit.v4` (or is a `loss` with drop). `variables` become RisuAI `defaultVariables`.
- Fingerprints are dropped (`info`). Decorators stay as they are; `position`, `secondary_keys` and `selective` are not
  restored.
- `spec_version` is `"3.1"` when a 3.1 key or `{{lang}}` is present, `"3.0"` otherwise.
- `extensions.ccedit.source` (provenance) is carried into the V3 document unchanged.
- It never throws on a valid V4 card.

**Golden parity:** for every corpus input, `v4AsV3(liftJson(input, { appendixF: false }).doc)` with `ccedit` keys
removed from every `extensions` deep-equals Python `v4_as_v3(v3_as_v4(input))` — the `fixtures/golden/*.v31.json`
files phase 1 already generates. Accepted divergences go in `fixtures/golden/DIFFERENCES.md`, as in phase 1.

## 3. Writers and targets (core)

In `packages/core/src/write/write.ts`, beside `writeV4`:

```ts
export type Target = "v4" | "v4+v31" | "v31";
export interface WriteCardOptions extends WriteOptions { target: Target; v4Only?: "keep" | "drop" }
export function writeCard(card: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteCardOptions): Written;
export function defaultTarget(format: OutputFormat): Target;       // png, charx → "v4+v31"; json → "v4"
```

- `v4` is today's `writeV4`.
- `v4+v31`: PNG gets a `ccv4` and a `ccv3` chunk; CHARX gets `card_v4.json` and `card.json`. The companion is
  regenerated from the current V4 card by `v4AsV3` on every write, never copied from a source file. JSON has no
  companion form: `v4+v31` with `json` is a `WriteError` `bad-format` whose message points to `v4` or `v31`.
- `v31`: PNG with a `ccv3` chunk only; CHARX with `card.json` only; JSON is the V3 document.
- No V2 backfill: no `chara` chunk is ever written (CHANGES_V4 §2). SillyTavern builds that read only `chara` will not
  see these cards; the README says so.
- `Written.changes` includes the down-conversion's changes for `v4+v31` and `v31`.
- Lorebooks: `v31` writes a V3 lorebook JSON; `v4+v31` is not offered (JSON only), as with V4.

## 4. CLI

- `ccedit upgrade … --target v4|v4+v31|v31` (default: `defaultTarget(format)` per card), `--v4-only keep|drop`
  (default keep; only meaningful with a v31 target), `--decisions <file.json>`.
- `--decisions` replays a decisions file (main §10.1; the file the web app exports, `{ tool: "ccedit", version: 1,
  decisions }`) before `--guesses` handles what is left. A decision whose key matches no change on a card is listed
  as "not applied" in the report. A missing or malformed file fails the run before anything is written.
- `ccedit export <in…> -o <dir> --target … [--format json|png|charx|same] [--v4-only …] [--report …] [--force]
  [--no-provenance] [-r]`: reads V4 cards only (a non-V4 input fails that card: "not a V4 card; run ccedit upgrade"),
  applies reader duties but no lift, and writes the chosen target. It uses the same never-overwrite guard, two-pass
  read, input expansion, collision handling and report as `upgrade`.
- The CLI's `upgrade` and `export` share one pipeline (`packages/cli/src/commands/convert.ts`; `export.ts` is the
  V4-only reader). Decisions files are read and replayed by the core (`packages/core/src/decisions.ts`).
- Output names stay `<base>.<target>.<ext>` (`kaylee.v4+v31.png`, `kaylee.v31.json`). The earlier-output rule widens
  from `.v4.` to any target name: a file found by expanding a directory is skipped when it is named
  `<base>.(v4|v4+v31|v31).<ext>` and carries `extensions.ccedit.source` (in its V4 payload, or its V3 payload for a
  pure V3.1 file). `--force` replaces only such files, and only when the earlier output's provenance names the same input file as the
  run's; a directory scan skips a file only when its name matches its provenance file name. The `--decisions` file is
  guarded as an input. A file named as an operand is always an input.
- `export` narrows both rules for directories: it skips earlier outputs only of the target it writes for that file
  (from `--target`, else `defaultTarget` of the format it would be written as), and a non-V4 file found in a
  directory is skipped with one line and listed in the report (exit 0); a non-V4 operand still fails. Skipped files
  stay inside the never-overwrite guard.

## 5. Editor completeness (web, core lint)

All new UI follows the phase 2 editing rules (§1).

### 5.1 Tabs

- **Assets** (`data.assets`): per asset a preview for images (blob URL from the card's binaries), type, URI, name,
  ext, `lang` / `variant_of`, `alt`, `rating`, `credit`, `license`, `inline`. Add (pick a file → an
  `embeded://assets/<type>/<folder>/<name>` binary, names made safe with core `safePath`), replace a file, remove,
  reorder, set main icon. Removing an asset removes its entry; its binary stays in the workspace until the next
  export or backup, which lists it as a `loss`. The original card file is untouched. Files over the existing 512 MiB
  limit are refused.
- **Scripts** (V4 `scripts`): pattern, replacement, placement / mode, flags, enabled, order; a Test panel per script
  (§5.3).
- **Variables** (V4 `variables`): name/value table; add, rename, delete; duplicate names are an error shown inline.
- **Locales**: card-level `localizations` per language tag, and per-entry translations in the Lorebook entry pane.
  A translated field shows a stale marker when its `base_hash` / `meta.base_hashes` no longer matches the
  fingerprint of the base text (core `fingerprint`). "Mark as up to date" re-hashes that field. Add / remove a locale;
  tags validated with core `languageTag`.
- **Meta & rating**: `rating`; `content_warnings` (chips from the V4 list, custom `x_` values allowed); `characters_adult`;
  `license`; `user_pov`; narration; voice; `appearance` / `picture_prompt`; a read-only view of `extensions.ccedit`
  (provenance, kept originals) with "remove kept original" per key (confirms first, undoable).

### 5.2 Lint and validation

The 14 rules of main §8 beyond `entry-id-missing-or-duplicate` are added in core, one file per rule named by its
id, `packages/core/src/validate/rules/<rule-id>.ts` (each exporting a `LintRule`), registered in `RULES` in
`packages/core/src/validate/lint.ts`, each with an optional `fix`. `entry-id-missing-or-duplicate` moves to
`rules/` too, so every rule has its own file:
`decorator-after-body`, `decorator-unescaped-comma`, `decorator-unknown-no-fallback`, `decorator-bad-value`,
`decorator-in-translation`, `stale-translation`, `legacy-placeholder`, `duplicate-standard-extension`,
`main-icon-count`, `asset-rating-exceeds-card`, `inline-missing-alt`, `script-pattern-invalid`, `regex-key-invalid`,
`unresolved-judgement` (this one needs the sidecar: `validate(doc, kind, { pending })`). The CLI's `validate` and
the web Problems panel use them unchanged. In the web app, validation runs in a Worker (main §8), debounced 300 ms:
`apps/web/src/validate/validate.worker.ts`, driven by `client.ts` and `useValidation.ts` beside it.

### 5.3 Pattern tester

User-supplied patterns run only in a dedicated Worker with a 250 ms limit; on timeout the Worker is terminated and
the panel says "pattern too slow". The sample is capped at 100,000 characters and the whole reply at 200,000
(output, match text and groups; at most 20 groups per match). Invalid patterns and runtime errors show their message. The core only compiles
patterns (for `script-pattern-invalid` / `regex-key-invalid`); it never runs one against text during conversion or
validation. The offline build creates its Workers from inlined blobs, so its CSP adds `worker-src blob:` and nothing
else; the static build loads them as its own files (`worker-src 'self'`). Network stays blocked (tested). Files:
`apps/web/src/scripts/pattern.worker.ts` and `PatternTester.tsx` (the Test panel), and the Worker factories
`apps/web/src/workers/spawn.ts` (static) and `spawn.offline.ts` (offline build).

### 5.4 Where the tabs live

`apps/web/src/editor/`: `AssetsTab.tsx` (binaries through `packages/workspace/src/asset-files.ts`), `ScriptsTab.tsx`,
`VariablesTab.tsx`, `locales/LocalesTab.tsx` (with `locales/translations.ts`; entry translations in
`lorebook/EntryTranslations.tsx`), `MetaTab.tsx` (Meta & rating). Tab order: Character, Greetings, Lorebook, Assets,
Scripts, Variables, Locales, Meta & rating, Raw JSON, Original.

### 5.5 Decisions made in review

- A newly typed licence URL must be https and needs an id; non-text variable values are read-only in the Variables
  tab.
- Stale translations follow V4 §6.5: stale whenever a differing fingerprint exists, even on an empty translation.
  Book-level localizations (the lorebook's own name and description) get no stale markers and no lint.
- The validation Worker is created once and lives for the page.

## 6. Phase 2 follow-ups

- `openStore` reports why it fell back to memory (no IndexedDB, probe failed, open failed, migration failed), and the
  storage banner shows the reason. Required before any schema v2. The MemoryStore it returns carries
  `fallback: StoreFallback` (`{ reason, detail }`, `packages/workspace/src/store.ts`), mirrored by
  `Workspace.fallback`; a failed migration is a `MigrationError` from `IdbStore.open`.
- Restore re-checks each card's summary (recomputed) and sidecar shape instead of trusting the backup
  (`checkSidecar` and `readBackup` in `packages/workspace/src/backup.ts`).
- Undo history is bounded by size as well as count (`HISTORY_BYTES`, 64 MiB per card by `entryBytes`: 2 bytes per
  UTF-16 unit of the entry's ops, inverse, decisions and label as JSON, plus the bytes of pictures kept for undo, each picture counted once; the
  newest entry always stays); idle working copies are evicted from memory (`Workspace.evictIdle(keep)`, called
  after a card switch has been flushed: every open card but the shown one with nothing in `Workspace.unsaved()`;
  their histories stay).
- The read-only acceptance tests the phase 2 Task 13 review found missing (Original and Raw JSON controls disabled,
  Download original still enabled).
- Playwright covers the confirm dialogs phase 2 tested only in components: Finish review, Reset, a restore conflict.
- From the phase 2 fix-wave review:
  - Restore and reset check the editing lock before each store write and stop with a clear message if this tab is
    no longer the editor (a long restore can stall the tab so another takes over; a "replace" answered afterwards must
    not overwrite the other tab's edits). Open conflict dialogs close when the tab goes read-only. They ask the
    check given to `Workspace.setWriteCheck`, wait while writes are paused for a lock check, and throw
    `NotEditorError` when the answer is no.
  - When a stall check ends in read-only and the tab had unsaved edits or drafts, say that those changes were not
    kept (today the drop is silent beyond the generic notice).
  - `#detectGap` treats exactly `timeoutMs` as a gap (`>=`), matching the read-only tab's promotion test.
  - On pagehide, save drafts and autosaves before posting the lock's goodbye.
  - Backup and export while the lock is "checking" wait for the check to end (`useLock().settled()`; backups go
    through `apps/web/src/backup/useBackUp.ts`).

## 7. Error handling

| Situation | Behaviour |
|---|---|
| A field V3.1 can't carry | `info` change, kept under `extensions.ccedit.v4`; `loss` if `--v4-only drop` / "Drop" chosen |
| `v4+v31` asked for JSON | `WriteError` `bad-format` for that card, pointing to `v4` / `v31` |
| `export` given a non-V4 card | that card fails: "not a V4 card; run ccedit upgrade"; the run continues |
| `--decisions` file missing or malformed | the run fails before anything is written |
| A decision that matches nothing | listed "not applied" in the report |
| Pattern times out / invalid / throws | message in the Test panel; nothing else changes |
| Asset file too large or unreadable | refused with a message; the card is unchanged |

The web export dialog shows every down-conversion change per card before the user confirms; the CLI report lists
them.

## 8. Testing

- Golden parity for `v4AsV3` (§2) on all 19 corpus cards.
- Properties: V4 → V3.1 (keep) → upgrade → V4 restores every V4 field (kept fields come back from
  `extensions.ccedit.v4`); `v4+v31` PNG and CHARX read back as V4 with no loss, and their `ccv3` / `card.json`
  payload equals `v4AsV3` of the card; `validate` of every `v31` output against the V3 shape the core reads has no
  errors.
- CLI: every new path through `cliKeeping` (inputs' sha256 and mtime unchanged); never-overwrite tests for `export`
  and the widened earlier-output rule; `--decisions` replay and "not applied".
- Lint: per rule a positive, a negative and a quick-fix case; Worker validation equals inline validation.
- Web: component tests per new tab including the phase 2 editing rules; pattern tester timeout and termination.
- Playwright (Chromium, Firefox, both builds, network guard): export `v4+v31` PNG and check its `ccv3` chunk with the
  core; run a pattern test; the three confirm dialogs (§6).

## 9. Order of work

1. Core `v4AsV3` with golden parity.
2. `writeCard`: `v4+v31` and `v31` targets, round-trip properties.
3. CLI: `--target`, `--v4-only`, `--decisions`, `ccedit export`, widened earlier-output rule.
4. Web export dialog: target choice and down-conversion change preview.
5. Full lint set (core).
6. Validation in a Worker (web).
7. Pattern tester.
8. Tabs: Meta & rating, Variables, Scripts, Assets, Locales.
9. Phase 2 follow-ups (§6).
10. Playwright additions, README, final verification.

## 10. Open questions

None blocking.
