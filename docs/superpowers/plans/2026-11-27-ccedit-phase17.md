# ccedit phase 17: the fifth audit, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ccedit re-copies character-card-specs at the clean commit the specs session names (dcf1632 or later) and
adopts the fifth audit's rules, held there by the cross-check, plus small phase 16 follow-ups.

**Architecture:** Re-vendor and list differences; one task for the length caps, one for the asset checks; a last task
for whatever remains, the docs and the release check.

**Tech Stack:** TypeScript 7 strict ESM, pnpm workspace, Vitest 5, Ajv 8.20, fflate, Node 26.

**Spec:** `docs/superpowers/specs/2026-11-27-ccedit-phase17-design.md`. Rule text: character-card-specs
`packages/CHOICES.md` at the vendored commit (read only); match messages to the vendored TS libraries.

## Global Constraints

- The vendored CHOICES.md, fixtures and libraries decide results. Never edit vendored or generated files by hand.
- Permissive reading, strict writing, as far as practical.
- Nothing lost silently (`keepOriginalOnce` where a repair may already have kept a value).
- extras off equals the reference; extras on applies repairs first and keeps converted output schema-valid; a V4
  input is read as it is.
- Known lists strict both ways; each task removes what it fixes; `test.fails` only on the narrowest assertion; a new
  known entry needs a ruling and a `[§1.2 …]` tag.
- No algorithm quadratic in input size; zip limits on every path; core purity; no network.
- Commands: `pnpm typecheck`, `pnpm test`, `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` (never stop port 4173).
  Simple separate git commands; never bare `git stash`; plain commit messages, no attribution trailers.

**User decisions (already made):**
- "yes, start phase 17": design, plan, reviewed tasks, ask before merging.
- Copy the clean commit the specs session names (it holds main until told the copy is done).
- Standing: permissive read / strict write; extras on by default; cross-check strict; V4 input read as is.

---

### Task 0: Re-vendor and list the differences

**Goal:** `node tools/vendor-specs.mjs --specs /home/ramccor/repos/character-card-specs` copies the named commit;
every new difference is listed in the strict known lists tagged `[§ phase 17 T1]`…`[§ phase 17 T3]`.

**Files:**
- Re-vendored: `fixtures/spec/`, `schemas/`, `vendor/character-card-specs/`, generated validators
- Modify: `packages/core/test/cross-check-known.ts` (and `REASON_TAGS`), spec-suite known lists, case counts

**Acceptance Criteria:**
- [ ] The specs repo is clean at the named commit; SOURCE.md names it; a second vendor run leaves `git status` clean.
- [ ] `pnpm test` passes with every difference listed: T1 length caps, T2 asset checks, T3 anything else; counts per tag.
- [ ] Agreed entries removed and listed.

**Verify:** `pnpm typecheck && pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Check `git -C /home/ramccor/repos/character-card-specs status --short` lists only untracked
  `RESULT.*` files and HEAD is the named commit; run the vendor command twice.
- [ ] **Step 2:** List each failure narrowly.
- [ ] **Step 3:** Commit `test: vendor character-card-specs <commit> (fifth audit); differences listed`.

```json:metadata
{"files": ["fixtures/spec/", "schemas/", "vendor/character-card-specs/", "packages/core/test/cross-check-known.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["clean source, reproducible copy", "every difference listed by task", "agreed entries removed"], "modelTier": "standard"}
```

---

### Task 1: Length caps

**Goal:** Non-finite pointers past 1,000,000 characters refuse the input, validation error text past 1,000,000
characters is cut with the reference's note, and code points are compared without copying, all as the reference does.

**Files:**
- Modify: `packages/core/src/finite.ts`, `packages/core/src/validate/index.ts`, `packages/core/src/validate/schema.ts`,
  the loss sort (`sortedSpecLosses` and `byCodePoints`, found by grep)
- Test: `packages/core/test/length-caps.test.ts` (new)

**Acceptance Criteria:**
- [ ] An input with 500 non-finite numbers whose pointers total just over 1,000,000 characters is refused in import,
      export, validate and writers with the reference's new message; just under is accepted; under 1 s; no pointer
      string built past the cap.
- [ ] validate full mode stops listing at 1,000,000 characters of pointer plus message, adds the reference's final
      item; a single pointer longer than that gives the reference's root error.
- [ ] Code-point comparison allocates no copies (unit test against a reference ordering incl. surrogates).
- [ ] Results equal the vendored functions on the same inputs; Task-1 known entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/length-caps.test.ts test/finite.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Implement; count lengths while walking, before building strings.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): non-finite paths and validation text capped by length, as the reference`.

```json:metadata
{"files": ["packages/core/src/finite.ts", "packages/core/src/validate/index.ts", "packages/core/src/validate/schema.ts", "packages/core/test/length-caps.test.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["non-finite path-length cap", "validation text cap", "copy-free code-point compare", "equal to vendored; entries removed"], "modelTier": "frontier"}
```

---

### Task 2: Asset checks and phase 16 follow-ups

**Goal:** ccedit's folder-clash check and per-asset checks match the reference's `folderClashes` and `checkedAssets`
(order of reported problems included), and the phase 16 asset follow-ups are done.

**Files:**
- Modify: `packages/core/src/asset-path.ts`, `packages/core/src/write/write.ts`, `packages/core/src/folder/index.ts`,
  `packages/core/src/container/unpack.ts`, `tools/gen-validators.mjs` (header text) and the regenerated files
- Test: `packages/core/test/asset-path.test.ts`, `packages/core/test/charx-paths.test.ts`,
  `packages/core/test/folder.test.ts`

**Acceptance Criteria:**
- [ ] `folderClashes(paths)` returns the same booleans as the vendored function on ≥ 10 sequences; sort-based.
- [ ] Each asset is read once in the writers; the first problem a writer reports matches the reference for a card with
      both a bad path and a folder clash.
- [ ] The folder writer names every clash (no group suppression); the folder refusal test checks the path is named.
- [ ] charx-paths `refuses()` asserts the plain mismatch under any known entry.
- [ ] Generated headers name `tools/gen-validators.mjs` (regenerated by the tool); Task-2 entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/asset-path.test.ts test/charx-paths.test.ts test/folder.test.ts test/validators.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Implement following the vendored code.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): folder clashes and asset checks as the reference's fifth audit`.

```json:metadata
{"files": ["packages/core/src/asset-path.ts", "packages/core/src/write/write.ts", "packages/core/src/folder/index.ts", "packages/core/src/container/unpack.ts", "tools/gen-validators.mjs"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["folderClashes equal to vendored", "assets read once; first problem matches", "folder writer names every clash", "refuses() strict", "headers; entries removed"], "modelTier": "standard"}
```

---

### Task 3: Remaining differences, docs and release check

**Goal:** Every T3 difference is fixed or ruled, converters are pinned not to change their input, the docs are
updated, and the release check passes.

**Files:**
- Modify: as the T3 entries require; `README.md`, `docs/BEYOND-SPEC.md`,
  `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (§13 phase 17),
  `docs/superpowers/specs/2026-11-27-ccedit-phase17-design.md` (§6 "Plan rulings")
- Test: `packages/core/test/no-input-mutation.test.ts` (new)

**Acceptance Criteria:**
- [ ] No `[§ phase 17 T…]` tag remains; any entry left has a `[§1.2 …]` reason and a ruling.
- [ ] liftJson, liftFile, v4AsV3, the World Info and Agnai imports and validate leave a deep-frozen input unchanged
      (V1 with data, V2, V3, V4 inputs).
- [ ] Docs list the new refusals; main §13 phase 17 item; §6 rulings.
- [ ] `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` passes.

**Verify:** `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` → exit 0.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Implement; docs.
- [ ] **Step 3:** `pnpm typecheck`; `pnpm test`; release check; commit `feat(core): fifth-audit remainder; inputs never changed; phase 17 docs`.

```json:metadata
{"files": ["README.md", "docs/BEYOND-SPEC.md", "packages/core/test/no-input-mutation.test.ts"], "verifyCommand": "CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check", "acceptanceCriteria": ["no phase 17 tags left", "inputs never changed", "docs and rulings", "release-check passes"], "modelTier": "standard"}
```
