# ccedit phase 16: the fourth audit and the third audit's lows, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ccedit re-copies character-card-specs at 6db1481 and adopts the rules its fourth audit (fc93362) and the
third audit's lows (6db1481) add, held there by the cross-check, plus three phase 15 follow-ups.

**Architecture:** Re-vendor first and list today's differences in the strict known lists; then one task per rule group
(asset paths, reading limits, conversion and writers), each removing the entries it fixes; a last task for the
follow-ups, docs and the release check.

**Tech Stack:** TypeScript 7 strict ESM, pnpm workspace, Vitest 5, Ajv 8.20, fflate, Node 26.

**Spec:** `docs/superpowers/specs/2026-11-27-ccedit-phase16-design.md`. Rule text: character-card-specs
`packages/CHOICES.md` at the vendored commit (read only at /home/ramccor/repos/character-card-specs); match rows by
Area title; match messages to the vendored TS libraries under `vendor/character-card-specs/`.

## Global Constraints

- The vendored CHOICES.md, fixtures and libraries decide results. Never edit vendored files (`fixtures/spec/`,
  `schemas/v*/`, `vendor/`) or generated validators by hand.
- Permissive reading, strict writing, as far as practical (user principle).
- Nothing lost silently: anything dropped is kept under `extensions.ccedit.original` (on import, with
  `keepOriginalOnce` where a repair may already have kept it) or reported (on export).
- extras off equals the reference; extras on applies ccedit's repairs first and keeps converted output schema-valid;
  a V4 input is read as it is (phase 15 ruling).
- Known lists stay strict both ways; each task removes what it fixes; a new known entry needs a ledger ruling and a
  `[§1.2 …]` tag.
- No algorithm quadratic in input size; zip limits on every path; core purity; no network.
- Commands: `pnpm typecheck`, `pnpm test`, and `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` for Task 4 (port 4173
  may be another session's preview; never stop it). Simple separate git commands; never bare `git stash`; plain
  commit messages, no attribution trailers. Read only: chatbot, SillyTavern, character-card-specs, ~/Downloads/Chub.

**User decisions (already made):**
- "Start phase 16 now (Recommended)": design, plan, reviewed tasks, ask before merging; the phase 15 follow-ups join.
- Copy 6db1481 in place of fc93362 (the specs session holds main there until told the copy is done).
- Standing: permissive read / strict write; extras on by default; cross-check strict; V4 input read as is.

---

### Task 0: Re-vendor 6db1481 and list the differences

**Goal:** `node tools/vendor-specs.mjs --specs /home/ramccor/repos/character-card-specs` copies 6db1481; every new
difference is listed in the strict known lists tagged `[§ phase 16 T1]`…`[§ phase 16 T4]` with its CHOICES row.

**Files:**
- Re-vendored: `fixtures/spec/`, `schemas/`, `vendor/character-card-specs/`, generated validators
- Modify: `packages/core/test/cross-check-known.ts` (and `REASON_TAGS`), the spec suites' known lists
  (`spec-convert`, `spec-containers`, `spec-export`, `charx-paths`, `lossless-corpus` tests), case counts

**Acceptance Criteria:**
- [ ] SOURCE.md names 6db1481; a second vendor run leaves `git status` clean.
- [ ] `pnpm test` passes with every new difference listed by task: T1 asset paths, T2 reading limits, T3 conversion
      and writers, T4 follow-ups; counts per tag in the report.
- [ ] A difference fitting no task is tagged `T?` and listed in the report for a ruling.
- [ ] Existing entries the reference now agrees with are removed and listed.

**Verify:** `pnpm typecheck && pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Check `git -C /home/ramccor/repos/character-card-specs rev-parse --short HEAD` is 6db1481; run the
  vendor command twice.
- [ ] **Step 2:** For each failure add a known entry (narrow: one input, aspect, pointer; `test.fails` only on the
  narrow assertion, not a whole test).
- [ ] **Step 3:** Commit `test: vendor character-card-specs 6db1481 (fourth audit, third-audit lows); differences listed`.

```json:metadata
{"files": ["fixtures/spec/", "schemas/", "vendor/character-card-specs/", "packages/core/test/cross-check-known.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["vendored at 6db1481, reproducible", "every difference listed with row and task", "uncovered differences reported", "agreed entries removed"], "modelTier": "standard"}
```

---

### Task 1: Asset paths, round two

**Goal:** ccedit's asset-path rule matches the reference's 6db1481 rule everywhere it is used: writers, the card
folder writer, read notes and export step 10.

**Files:**
- Modify: `packages/core/src/asset-path.ts` (device names CONIN$/CONOUT$, characters `<>"|?*;`, `assetPathKey` as
  `NFC(lower(upper(NFC(path))))`, new `folderClash(paths)`, `unsafeEmbeddedUri` on the uri as given and trimmed),
  `packages/core/src/write/write.ts`, `packages/core/src/folder/index.ts`, `packages/core/src/container/unpack.ts`,
  `packages/core/src/down/down.ts`
- Test: `packages/core/test/asset-path.test.ts`, `packages/core/test/charx-paths.test.ts`,
  `packages/core/test/folder.test.ts`

**Acceptance Criteria:**
- [ ] Every row of the vendored `fixtures/spec/write/charx-paths.json` agrees through `unsafeAssetPath` and a CHARX
      write.
- [ ] `folderClash` refuses `a` with `a/b.png` and `card.json/x.png` in CHARX and folder writes; read marks them with a
      note; collisions use the new key (é/É, ς/σ).
- [ ] `unsafeEmbeddedUri(" embeded://a:b ")` is non-null; the folder writer refuses the new cases with the path named.
- [ ] Task-1 known entries removed; nothing quadratic (folderClash over a sorted list or a set of prefixes).

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/asset-path.test.ts test/charx-paths.test.ts test/folder.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion (port the reference's new rows).
- [ ] **Step 2:** Implement following the vendored `v3-export` paths code exactly.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): asset paths as the reference's 6db1481 rule (devices, characters, case folding, folder clashes)`.

```json:metadata
{"files": ["packages/core/src/asset-path.ts", "packages/core/src/write/write.ts", "packages/core/src/folder/index.ts", "packages/core/src/container/unpack.ts", "packages/core/src/down/down.ts", "packages/core/test/asset-path.test.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["charx-paths rows agree", "folderClash refused on write, noted on read", "trimmed uri checked; folder writer refuses", "entries removed; linear"], "modelTier": "standard"}
```

---

### Task 2: Reading limits

**Goal:** World Info and Agnai imports refuse more than 50,000 entries, CHARX refuses more than 1,000,000 directory
entries, damaged ZIP64 fields and deflate streams with no final block are refused, and an over-long PNG text chunk is
skipped, all as the reference does.

**Files:**
- Modify: the app readers for World Info and Agnai (find them under `packages/core/src/lift/` by their `readWorldInfo`
  / Agnai import names), `packages/core/src/container/safe.ts`, `packages/core/src/container/png.ts`,
  `packages/core/src/container/unpack.ts`
- Test: `packages/core/test/reading-limits.test.ts`

**Acceptance Criteria:**
- [ ] A World Info file and an Agnai book with 50,001 entries are refused with ReadError naming "more than 50000
      lorebook entries"; 50,000 still reads; the check runs before per-entry work (timing under 1 s).
- [ ] A CHARX whose directory declares 1,000,001 entries is refused "bad ZIP: more than 1000000 entries" without
      reading them.
- [ ] The container fixtures `charx-zip64-short-field` and `charx-deflate-no-final-block` pass.
- [ ] A PNG tEXt chunk longer than the longest JS string is skipped (unit test on the length guard with a stub length,
      not a real allocation).
- [ ] Task-2 known entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/reading-limits.test.ts test/spec-containers.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Implement with the reference's messages.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): entry limits on lorebook imports and CHARX directories; damaged ZIP64 and deflate refused`.

```json:metadata
{"files": ["packages/core/src/container/safe.ts", "packages/core/src/container/png.ts", "packages/core/src/container/unpack.ts", "packages/core/test/reading-limits.test.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["50000-entry limit on WI and Agnai", "1000000-entry CHARX limit", "damaged-archive fixtures pass", "over-long PNG text skipped", "entries removed"], "modelTier": "standard"}
```

---

### Task 3: Conversion and writers

**Goal:** Conversion drops a non-list `assets` and non-object asset items, coerces a non-boolean `use_regex` in the V3
export, fills V1-with-data defaults; writers refuse a non-object card, any BigInt and boxed numbers; all as the
reference reports them.

**Files:**
- Modify: `packages/core/src/lift/schema-drops.ts` and/or `packages/core/src/lift/card.ts` (assets), the V1 reading in
  `packages/core/src/lift/`, `packages/core/src/down/down.ts` (use_regex), `packages/core/src/write/write.ts` and
  `packages/core/src/finite.ts` (BigInt, boxed numbers, non-object)
- Test: `packages/core/test/conversion-16.test.ts` (new), `packages/core/test/finite.test.ts`

**Acceptance Criteria:**
- [ ] `assets: "x"` on a converted card is dropped and reported at `/data/assets`; `assets: [1, {…}]` drops item 0 at
      `/data/assets/0`; originals kept.
- [ ] A V4 entry with `use_regex: "yes"` exported to V3 becomes `false`, reported dropped, rule "Appendix D".
- [ ] A V1 card with `data` missing or wrong-typed required fields gets the defaults; the wrong-typed ones are reported
      dropped at `/data/<field>`.
- [ ] Every writer throws WriteError for a non-object card ("a card is a JSON object"), a BigInt anywhere, and a boxed
      number, with the reference's messages.
- [ ] Task-3 known entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/conversion-16.test.ts test/finite.test.ts test/spec-convert.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion, expected values from the vendored `toV4` / `toV3` / `writeJson`.
- [ ] **Step 2:** Implement; extras-on repairs stay first.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): non-list assets dropped, use_regex coerced, V1 data defaults; writers refuse non-objects and BigInt`.

```json:metadata
{"files": ["packages/core/src/lift/schema-drops.ts", "packages/core/src/lift/card.ts", "packages/core/src/down/down.ts", "packages/core/src/write/write.ts", "packages/core/src/finite.ts", "packages/core/test/conversion-16.test.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["non-list assets dropped and reported", "use_regex coerced in export", "V1 data defaults", "writers refuse non-object, BigInt, boxed numbers", "entries removed"], "modelTier": "frontier"}
```

---

### Task 4: Follow-ups, docs and release check

**Goal:** The v4-parts validators can't go stale unnoticed and generate only used parts, the `fr_FR` tag is repaired
before step 4 drops it (extras on), the docs are updated, and the release check passes.

**Files:**
- Modify: `tools/gen-validators.mjs`, `packages/core/src/validate/v4-parts.generated.ts` (regenerated),
  `packages/core/test/validators.test.ts`, `packages/core/src/lift/card.ts`, `README.md`, `docs/BEYOND-SPEC.md`,
  `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (§13 phase 16),
  `docs/superpowers/specs/2026-11-27-ccedit-phase16-design.md` (§6 "Plan rulings")
- Test: `packages/core/test/validators.test.ts`, `packages/core/test/choices-conversion.test.ts`

**Acceptance Criteria:**
- [ ] A test compares several v4 parts with a runtime Ajv compile of the same pointer on sample values; editing the
      schema without regenerating fails it.
- [ ] Only the parts the code uses are generated; the file shrinks or the report says why not.
- [ ] With extras on, `creator_notes_multilingual: {"fr_FR": "x"}` becomes `fr-FR` (or stays listed with a ruling if
      the reference result requires otherwise).
- [ ] Docs list the new user-visible refusals; main §13 phase 16 item; §6 rulings.
- [ ] `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` passes.

**Verify:** `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` → exit 0.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Implement; regenerate with the tool, never by hand; docs.
- [ ] **Step 3:** `pnpm typecheck`; `pnpm test`; release check; commit
  `feat(core): v4-parts staleness test and used parts only; fr_FR repaired first; phase 16 docs`.

```json:metadata
{"files": ["tools/gen-validators.mjs", "packages/core/src/validate/v4-parts.generated.ts", "packages/core/test/validators.test.ts", "packages/core/src/lift/card.ts", "README.md", "docs/BEYOND-SPEC.md"], "verifyCommand": "CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check", "acceptanceCriteria": ["staleness test", "used parts only", "fr_FR repaired first", "docs and rulings", "release-check passes"], "modelTier": "standard"}
```
