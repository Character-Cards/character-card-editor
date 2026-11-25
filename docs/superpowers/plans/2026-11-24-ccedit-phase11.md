# ccedit phase 11: the reference libraries' choices and a cross-check, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ccedit makes the reference libraries' choices (character-card-specs `packages/CHOICES.md` at `b98b4bd`)
except for the spec's deliberate exceptions, held there by a cross-check test against the vendored TypeScript
reference library.

**Architecture:** `pnpm vendor-specs` also vendors the built TS libraries (core and app-readers) into
`vendor/character-card-specs/`. A data-driven cross-check test compares ccedit and the library on every input across
six aspects, with a strict known-differences list. Tasks 2–5 change ccedit row by row and shrink that list.

**Tech Stack:** TypeScript 7 strict ESM, pnpm workspace, Vitest 5, Ajv 8.20 and fflate (already present), Node 26.

**Spec:** `docs/superpowers/specs/2026-11-24-ccedit-phase11-design.md`. Row-by-row evidence (what ccedit does today,
with file:line and probes): `docs/superpowers/plans/2026-11-24-ccedit-phase11-choices.md` (its `#` column is that
table's own numbering; CHOICES.md has no row numbers, so match rows by their Area title). CHOICES.md itself:
`/home/ramccor/repos/character-card-specs/packages/CHOICES.md` (read only).

## Global Constraints

- CHOICES.md at the vendored commit is the authority for every aligned row; the spec's §1.2 lists the exceptions
  ccedit keeps. Never edit vendored files (`fixtures/spec/`, `schemas/v*/`, `vendor/`).
- The cross-check compares ccedit with `liftJson(x, { extras: false })` / `liftFile(bytes, name, { extras: false })`
  and every `ccedit` key removed (`withoutOwn`). Deep equality with `toStrictEqual` semantics; loss reports exact and
  in order.
- `cross-check-known.ts` is strict both ways: an unlisted difference fails, and a listed entry that no longer differs
  fails. Each task removes exactly the entries it fixes; no task adds entries except Task 0 (and a re-vendor, with a
  ledger note).
- Spec losses for the rows the reference adopts in its E2a round use: kind `dropped`, the value's own source pointer,
  rules `§2.3` (wrong-typed card fields), `Appendix D` (V2 `group_only_greetings`), `§13.4 step 1` (wrong-typed entry
  fields), and for non-object `entries` items the rule CHOICES gives for that row.
- Nothing lost silently: anything changed or dropped is also kept under `extensions.ccedit.original` as today.
- With `extras` on (the default), behaviour changes only where an aligned row or the spec says.
- Zip safety: the existing limits in `packages/core/src/container/safe.ts` (expanded size, member count, depth) apply
  to every new reading path; no unbounded scan.
- core purity (`packages/core/src`: no `node:`, `process`, `Buffer`, DOM); no network; tests read only vendored
  copies, never `../character-card-specs`.
- Commands: `pnpm typecheck`, `pnpm test`; Task 5 also `CI=1 pnpm release-check`. Git commands simple and separate
  (no `&&` chains with git, no `git -C`); never bare `git stash`. Plain commit messages, no attribution trailers.
- Read only: `/home/ramccor/repos/chatbot`, `/home/ramccor/repos/SillyTavern`, `~/Downloads/Chub`,
  `/home/ramccor/repos/character-card-specs` (read through `pnpm vendor-specs`, or for reference text).

**User decisions (already made):**
- Align all four groups: reading and conversion; opening more files; loss-report detail; deterministic CHARX.
- `fixtures/apps/`: World Info and Agnai only; no Backyard importer.
- The cross-check uses the TS library, vendored as a test-only build.
- The spec (sections 1–2) approved; "looks good" on the written spec.

**Plan rulings:**
- A sixth task (docs and final verification) is folded into Task 5, which already touches docs.
- The vendored library's JavaScript is imported by relative path from tests only; it is not a workspace package and
  is not bundled into the web app or the CLI.

---

### Task 0: Vendor the libraries and add the cross-check

**Goal:** `pnpm vendor-specs` vendors character-card-specs at `b98b4bd` including both TS libraries; the cross-check
test runs on every input with today's differences listed.

**Files:**
- Modify: `tools/vendor-specs.mjs`
- Create: `vendor/character-card-specs/core/` (dist, package.json, LICENSE), `vendor/character-card-specs/app-readers/`
  (same), `vendor/character-card-specs/SOURCE.md`; re-vendored `fixtures/spec/` (now with `apps/`), `schemas/`
- Create: `packages/core/test/cross-check.test.ts`, `packages/core/test/cross-check-known.ts`,
  `packages/core/test/helpers/reference.ts`
- Modify: `packages/core/tsconfig.test.json` (exclude `vendor/` JS from checking if needed), `.gitignore` if needed

**Acceptance Criteria:**
- [ ] `node tools/vendor-specs.mjs --specs /home/ramccor/repos/character-card-specs` then `git status --short` shows
      nothing; every SOURCE.md names `b98b4bd`.
- [ ] `helpers/reference.ts` imports the vendored `core/dist/index.js` (`detect`, `read`, `accepts`, `toV4`) and the
      app-readers entry, typed from their `.d.ts`; `pnpm typecheck` passes.
- [ ] `cross-check.test.ts` has one test per (input, aspect) over: vendored `fixtures/spec/**` inputs (convert inputs,
      valid/invalid cards, containers), `fixtures/spec/apps/st-world-info/**` and `agnai/**`, and ccedit's
      `fixtures/golden/inputs/`, `fixtures/apps/`, `fixtures/world-info/`. Aspects: `read`, `convert`, `losses`,
      `validity`, `write`, `apps` (spec §2 table).
- [ ] Every current difference is in `cross-check-known.ts` as `{ input, aspect, row, reason }` with the CHOICES
      Area title as `row` (or "ccedit extra"); the test is strict both ways; failures print input, aspect, first
      differing pointer and both values.
- [ ] Existing suites (spec-convert, spec-validate, spec-containers, golden-down) still pass after the re-vendor; new
      or changed spec cases they report are fixed or listed with a ledger note.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/cross-check.test.ts` → pass; `pnpm test` → pass.

**Steps:**

- [ ] **Step 1: Extend `vendor-specs.mjs`.** After the fixtures and schemas, for each of `ts/core` and
  `ts/app-readers` under `<specs>/packages/`: copy `dist/` recursively, `package.json` and the repository `LICENSE`
  into `vendor/character-card-specs/<name>/`. If a `dist/` is missing, fail with "run `npm run build` in
  <specs>/packages/ts/<name> first" (do not build it; the specs repo is read only). Write
  `vendor/character-card-specs/SOURCE.md` with the commit, in the same form as `schemas/SOURCE.md`. Check how the
  library loads its schemas (JSON import attributes, README "Requirements"): if `dist/` imports schema files outside
  `dist/`, copy those too, keeping relative paths.
- [ ] **Step 2: `helpers/reference.ts`.**

```ts
// The character-card-specs reference library, vendored as a test-only build (phase 11 §2).
export { detect, read, accepts, toV4, validate as refValidate } from "../../../../vendor/character-card-specs/core/dist/index.js";
export * as apps from "../../../../vendor/character-card-specs/app-readers/dist/index.js";
```

  (Adapt the app-readers export names to its `dist/index.d.ts`; note it in the report.)
- [ ] **Step 3: `cross-check.test.ts`.** For each input file: bytes = the file; for JSON also the parsed object.
  - `read`: `liftFile(bytes, name, { extras: false })` vs `read(bytes)`: both find a card or neither; the chosen
    source (ccedit: the chosen payload's location suffix; library: `source`) and the card read (ccedit: the unpacked
    card JSON before lifting, from `lift.source`; library: `card`) are equal.
  - `convert`: for a card: `withoutOwn(liftJson(card, { extras: false }).doc)` vs `toV4(card).card`.
  - `losses`: `liftJson(...).report.specLosses` vs `toV4(card).losses`.
  - `validity`: for each V4 document in the inputs: `validate(doc, kind)` has a schema error vs `!accepts(doc)`.
  - `write`: for each converted V4 card: `writeV4(doc, binaries, fmt)` for `json`, `png`, `charx`; `read` of the
    bytes gives back a card equal to `withoutOwn(doc)`; for png, `detect` lists at most one chunk per keyword.
  - `apps`: World Info and Agnai inputs: `withoutOwn(liftJson(file, { extras: false }).doc)` vs `toV4(<app reader
    result>).card`.
  Lorebook inputs: `read` gives `card: null`; compare `convert`/`losses` through the library's lorebook path if it
  has one (README); otherwise list them as "n/a" in the report.
  Structure: build a `Map<string, Difference>` of actual differences, then three tests per aspect-input pair are not
  needed — instead one `test.each` over all pairs asserting `known.has(key) === differs`, with the diff printed.
- [ ] **Step 4: Fill `cross-check-known.ts`.** Run, collect every difference, and list each with its CHOICES Area
  title (from `docs/superpowers/plans/2026-11-24-ccedit-phase11-choices.md` and CHOICES.md) or "ccedit extra", and a
  one-line reason. Group entries by row with a comment per group. Globs allowed (`fixtures/spec/convert/*`) when one
  row explains many inputs.
- [ ] **Step 5: Run and commit.** `pnpm typecheck`; `pnpm test`. Commit:
  `test: vendor character-card-specs b98b4bd with its reference libraries; cross-check with known differences`.

```json:metadata
{"files": ["tools/vendor-specs.mjs", "vendor/character-card-specs/", "fixtures/spec/", "schemas/", "packages/core/test/cross-check.test.ts", "packages/core/test/cross-check-known.ts", "packages/core/test/helpers/reference.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["vendor-specs reproduces committed files; SOURCE.md names b98b4bd", "reference helper typed and imports vendored dist", "one check per input and aspect over all listed inputs", "known-differences list strict both ways, failures print the diff", "existing spec suites still pass after re-vendor"], "modelTier": "frontier"}
```

---

### Task 1: Reading and conversion fixes

**Goal:** The reading and conversion rows of spec §1.1 item 2 follow CHOICES; their known-difference entries are gone.

**Files:**
- Modify: `packages/core/src/lift/entry.ts`, `packages/core/src/validate/pattern.ts`, `packages/core/src/lift/card.ts`,
  `packages/core/src/decorators.ts`, `packages/core/src/decorator-run.ts`, `packages/core/src/lift/book.ts`,
  `packages/core/src/write/write.ts` (PNG asset chunks)
- Test: `packages/core/test/choices-conversion.test.ts` (new), `packages/core/test/cross-check-known.ts`

**Acceptance Criteria:**
- [ ] One focused test per row, titled with the CHOICES Area title, for: regex key form (`/usr/bin`, `//`, `/a/x` are
      not regex; `/a/i` is); wrong-typed 3.1 keys (`narration:7`, `rating:"xxx"`, `license:7`,
      `user_pov.genders:"male"` dropped, kept, reported `dropped`); locale second keys (both kinds present; a string
      `secondary_keys`); non-object locales copied and unknown locale fields untouched; `extensions.localizations`
      other keys left in place; §13.4 step 7 with an existing `localizations` (replace, keep the old one, report
      `dropped` when different); space-only lines are text and only `\r` removed; id `5.5` floored and null items not
      shifting new ids; RisuAI `@@priority` / `@@end`; decorator list items (tabs, empty items) as CHOICES.
- [ ] PNG output with a V3 companion (`v4+v31`, `v31`) writes the `chara-ext-asset_` chunks its `__asset:` URIs name;
      a test lifts a PNG with such chunks, writes `v4+v31`, and finds each chunk again (and none in a `v4`-only PNG,
      §4.2).
- [ ] The rows' entries are removed from `cross-check-known.ts`; the cross-check and all spec suites pass.
- [ ] Changes with `extras` on are limited to these rows; frozen down files that move are regenerated with
      `CCEDIT_UPDATE_DOWN=1` and named in the report.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/choices-conversion.test.ts test/cross-check.test.ts` →
pass; `pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** For each row, read its CHOICES text and the evidence line in the choices table; write the focused
  test first (input, expected output and specLosses taken from the library: run `toV4` from `helpers/reference.ts` on
  the input to get the expected values, and assert ccedit equals them); run and record the failures.
- [ ] **Step 2:** Implement each row at the file the choices table names. Regex form: `/^\/[\s\S]+\/[dgimsuvy]*$/`.
- [ ] **Step 3:** Remove the fixed entries from `cross-check-known.ts`; run `pnpm typecheck`, `pnpm test`.
  Commit: `fix(core): reading and conversion follow the reference libraries' choices`.

```json:metadata
{"files": ["packages/core/src/lift/entry.ts", "packages/core/src/validate/pattern.ts", "packages/core/src/lift/card.ts", "packages/core/src/decorators.ts", "packages/core/src/lift/book.ts", "packages/core/src/write/write.ts", "packages/core/test/choices-conversion.test.ts", "packages/core/test/cross-check-known.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["one focused test per row with library-derived expectations", "PNG asset chunks written for V3 companions only", "rows removed from known list; suites pass", "extras-on changes limited to these rows; frozen files named"], "modelTier": "frontier"}
```

---

### Task 2: Opening more files

**Goal:** The reading rows of spec §1.1 item 3 follow CHOICES; their known-difference entries are gone; zip safety
limits still hold.

**Files:**
- Modify: `packages/core/src/container/unpack.ts`, `packages/core/src/container/safe.ts`,
  `packages/core/src/container/png.ts` (base64), `packages/core/src/detect.ts`
- Test: `packages/core/test/choices-reading.test.ts` (new), `packages/core/test/unpack.test.ts`,
  `packages/core/test/cross-check-known.ts`

**Acceptance Criteria:**
- [ ] CHARX located from the end-of-central-directory record: tests for a non-JPEG prefix, a JPEG with a stray
      `PK\3\4` in its data, `zip -A` adjusted offsets, a ZIP64 archive (each built in the test with fflate or by hand);
      each reads the card. The EOCD search scans at most the last 65,557 bytes (22 + 65,535 comment), and every
      existing limit (`maxExpanded`, member count, depth) applies; a test for an archive over `maxExpanded` still
      gives `too-large`.
- [ ] A duplicate member name keeps its first place and the last bytes, `__proto__` is an ordinary path, entries are
      held in a Map; tests for both.
- [ ] Base64 as CHOICES ("Base64" row): whitespace and trailing `=` ignored, a length not a multiple of four read for
      its whole bytes, any other character refuses the chunk; tests.
- [ ] `chara-ext-asset_{path}` without a colon reads as `__asset:{path}`; `spec: null` with a top-level `name` is V1;
      tests.
- [ ] A skipped `zTXt` / `iTXt` card chunk (`chara`, `ccv3`, `ccv4`) is named: when the PNG holds no other card, the
      ReadError message says "a zTXt chara chunk was skipped" (or iTXt); when another card is read, an `info` change
      says so. Tests.
- [ ] Invalid UTF-8 (JSON, PNG chunk text, CHARX card file) still opens with U+FFFD and now adds an `info` change
      "Some bytes were not valid UTF-8 and were replaced with U+FFFD." Tests for all three.
- [ ] The rows' entries are removed from `cross-check-known.ts`; the cross-check and all suites pass.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/choices-reading.test.ts test/unpack.test.ts test/cross-check.test.ts` → pass; `pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion (read the CHOICES rows "CHARX, locating", "CHARX, entries", "Base64",
  "Assets in PNG", "Versions", "PNG chunks", "JSON bytes").
- [ ] **Step 2:** Implement: an `eocdOffset(bytes)` that scans backwards from the end over at most 65,557 bytes for
  `PK\5\6` (and the ZIP64 locator `PK\6\7` before it), computes the prefix as (archive size − central directory
  offset − central directory size) as CHOICES says, and hands `bytes.subarray(prefix)` to the existing `unzipMembers`;
  replace the phase 10 first-`PK\3\4` JPEG path with it. Keep duplicate handling inside `unzipMembers` (Map, last
  bytes win, first place kept).
- [ ] **Step 3:** Remove the fixed entries; `pnpm typecheck`; `pnpm test`. Commit:
  `feat(core): open the files the reference libraries open (CHARX from its end record, duplicates, base64, V1 by name)`.

```json:metadata
{"files": ["packages/core/src/container/unpack.ts", "packages/core/src/container/safe.ts", "packages/core/src/container/png.ts", "packages/core/src/detect.ts", "packages/core/test/choices-reading.test.ts", "packages/core/test/unpack.test.ts", "packages/core/test/cross-check-known.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["CHARX from EOCD with bounded scan; limits still apply", "duplicate members last-bytes-win in a Map", "base64 per CHOICES", "asset chunk without colon; spec null with name is V1", "skipped zTXt/iTXt card chunk named", "invalid UTF-8 reported as info", "rows removed from known list; suites pass"], "modelTier": "standard"}
```

---

### Task 3: Loss-report detail and deterministic CHARX

**Goal:** `specLosses` equals the library's `losses` for every input the cross-check runs (apart from §1.2's
exceptions), sorted as CHOICES says; CHARX output is byte-identical across writes.

**Files:**
- Modify: `packages/core/src/recorder.ts` (sort), `packages/core/src/lift/card.ts`, `packages/core/src/lift/entry.ts`,
  `packages/core/src/lift/book.ts`, `packages/core/src/write/write.ts` (CHARX)
- Test: `packages/core/test/choices-losses.test.ts` (new), `packages/core/test/charx-deterministic.test.ts` (new),
  `packages/core/test/cross-check-known.ts`

**Acceptance Criteria:**
- [ ] `sortedSpecLosses` orders by pointer in code-point order (compare `Array.from(a)` code points, not UTF-16 `<`),
      then kind, then rule; a test with an astral character and a U+E000–U+FFFF character, and a kind/rule tie.
- [ ] The missing `dropped` entries are recorded (V3/V4/lorebook top-level keys, a V1 wrong-typed field, coerced
      wrong types per the Global Constraints' rules, a non-array `asset_info`, a non-object
      `extensions.localizations`), and the ones the reference doesn't give are removed (`position: null`, a
      wrong-typed `secondary_keys`, an array `creator_notes_multilingual`), each as CHOICES' "Losses" rows say; one
      test per case comparing with `toV4(...).losses` from the vendored library.
- [ ] `writeV4(doc, b, "charx")` twice gives identical bytes: entries stored (level 0), mtime 1980-01-01 00:00, the
      card file first then assets in their existing order; the library's `read` reads it; test.
- [ ] Entries removed from `cross-check-known.ts`; only §1.2 exceptions (and app-format loss reports, which are not
      compared) remain for the `losses` aspect.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/choices-losses.test.ts test/charx-deterministic.test.ts test/cross-check.test.ts` → pass; `pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Implement; for each loss added, also keep the value under `extensions.ccedit.original` if it is not
  kept already.
- [ ] **Step 3:** Remove the fixed entries; `pnpm typecheck`; `pnpm test`. Commit:
  `feat(core): loss reports as the reference gives them; deterministic CHARX`.

```json:metadata
{"files": ["packages/core/src/recorder.ts", "packages/core/src/lift/card.ts", "packages/core/src/lift/entry.ts", "packages/core/src/lift/book.ts", "packages/core/src/write/write.ts", "packages/core/test/choices-losses.test.ts", "packages/core/test/charx-deterministic.test.ts", "packages/core/test/cross-check-known.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["code-point sort then kind then rule", "missing dropped entries added, extra ones removed, each tested against the library", "CHARX byte-identical across writes and readable by the library", "losses entries removed except §1.2"], "modelTier": "standard"}
```

---

### Task 4: World Info and Agnai app cases

**Goal:** ccedit's World Info and Agnai importers give the same V4 card as the reference app readers followed by
`toV4` on every vendored `fixtures/spec/apps/{st-world-info,agnai}` case, and refuse what they refuse.

**Files:**
- Modify: `packages/core/src/lift/world-info.ts`, `packages/core/src/lift/agnai.ts`, `packages/core/src/detect.ts`
- Test: `packages/core/test/spec-apps.test.ts` (new), `packages/core/test/cross-check-known.ts`

**Acceptance Criteria:**
- [ ] `spec-apps.test.ts` runs every World Info and Agnai case of `fixtures/spec/apps/` and the matching rows of
      `detect.json`: a case whose expected result is `{"error": …}` is refused by ccedit (a ReadError), others give
      the expected V4 card (`withoutOwn(liftJson(input, { extras: false }).doc)` equals `toV4(expected).card`, or the
      case's own V4 expectation if it has one; read `fixtures/spec/apps/README.md` for the case layout).
- [ ] Byte-level detection rows for these two formats (`detect.json`) give the same form ccedit detects.
- [ ] Backyard (`byaf`) cases are not run (a test asserts they are skipped by name, so a later re-vendor is noticed).
- [ ] The `apps` entries are removed from `cross-check-known.ts` except those with a §1.2 reason.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/spec-apps.test.ts test/cross-check.test.ts test/world-info.test.ts test/agnai.test.ts` → pass; `pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Read `fixtures/spec/apps/README.md` and the reference text it points to
  (`/home/ramccor/repos/character-card-specs/references/app-readers.md`, read only, "ST-WI step N" and the Agnai
  steps). Write `spec-apps.test.ts`; run; list failures in the report.
- [ ] **Step 2:** Fix each in the importer; keep ccedit's extras (Appendix F judgements) on by default.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`. Commit:
  `fix(core): World Info and Agnai imports follow the reference app readers`.

```json:metadata
{"files": ["packages/core/src/lift/world-info.ts", "packages/core/src/lift/agnai.ts", "packages/core/src/detect.ts", "packages/core/test/spec-apps.test.ts", "packages/core/test/cross-check-known.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["spec-apps runs every WI and Agnai case and detect row; refusals refused", "detection rows match", "byaf cases skipped by name", "apps entries removed except §1.2"], "modelTier": "standard"}
```

---

### Task 5: Docs and final verification

**Goal:** The docs describe the cross-check, the vendored libraries and ccedit's remaining exceptions; the known
list holds only §1.2's exceptions; the release check passes.

**Files:**
- Modify: `README.md`, `docs/BEYOND-SPEC.md`, `docs/superpowers/specs/2026-11-22-character-card-editor-design.md`
  (§13 phase 11 entry), `docs/superpowers/specs/2026-11-24-ccedit-phase11-design.md` (append §6 "Plan rulings")
- Test: `packages/core/test/cross-check-known.ts` (final check)

**Acceptance Criteria:**
- [ ] Every remaining `cross-check-known.ts` entry's reason names a §1.2 exception; a comment at the top lists them.
- [ ] README: the cross-check, `vendor/character-card-specs/`, the known-differences list, how a re-vendor shows
      what moved. No README line over 120 characters.
- [ ] `docs/BEYOND-SPEC.md` lists §1.2's exceptions, including the UTF-8 info note and the CHARX write path checks.
- [ ] Main spec §13 gets a phase 11 entry; the phase 11 spec gets §6 with the plan's rulings and any execution
      rulings the controller supplies.
- [ ] `CI=1 pnpm release-check` passes.

**Verify:** `CI=1 pnpm release-check` → exit 0.

**Steps:**

- [ ] **Step 1:** Docs as listed.
- [ ] **Step 2:** `pnpm typecheck`; `pnpm test`; `CI=1 pnpm release-check`. Commit:
  `docs: phase 11, the cross-check and ccedit's remaining exceptions`.

```json:metadata
{"files": ["README.md", "docs/BEYOND-SPEC.md", "docs/superpowers/specs/2026-11-22-character-card-editor-design.md", "docs/superpowers/specs/2026-11-24-ccedit-phase11-design.md", "packages/core/test/cross-check-known.ts"], "verifyCommand": "CI=1 pnpm release-check", "acceptanceCriteria": ["known list holds only §1.2 exceptions", "README describes the cross-check, lines <=120", "BEYOND-SPEC lists §1.2", "main spec §13 and phase 11 §6 updated", "release-check passes"], "modelTier": "standard"}
```
