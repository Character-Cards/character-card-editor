# ccedit phase 12: V3 export as the reference writes it, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ccedit's V4 → V3 export follows character-card-specs' `references/v3-export.md` (V3X steps 1–15) and passes
every `fixtures/export/` case at `6cabd10`, held there by a cross-check `export` aspect against the vendored
`v3-export` library.

**Architecture:** Re-vendor at `6cabd10` with the `v3-export` dist. `v4AsV3` gains `{ extras }` (default true) and a
spec-shaped `specLosses`; with extras off it is the reference export exactly, with extras on it differs only by
writing scripts and variables into app extensions. A data-driven export suite and a new cross-check aspect, each with a
strict known list that tasks shrink.

**Tech Stack:** TypeScript 7 strict ESM, pnpm workspace, Vitest 5, Node 26.

**Spec:** `docs/superpowers/specs/2026-11-25-ccedit-phase12-design.md`. Case-by-case evidence (what ccedit does today,
by V3X step, with file:function): `docs/superpowers/plans/2026-11-25-ccedit-phase12-export-compare.md`. Reference text:
`/home/ramccor/repos/character-card-specs/references/v3-export.md` (read only).

## Global Constraints

- The reference export (`references/v3-export.md`, the vendored `fixtures/export/` cases and `v3-export` library at
  `6cabd10`) decides V3 export results. Never edit vendored files (`fixtures/spec/`, `schemas/v*/`, `vendor/`).
- `v4AsV3(doc, kind, options?)`, `options.extras` default `true`. Extras off = the reference exactly (card, losses,
  refusals). Extras on = the same except scripts → `extensions.regex_scripts` and variables →
  `extensions.risuai.defaultVariables` (Appendix F, as today) instead of dropped.
- Export `specLosses`: `{ pointer, kind: "dropped" | "kept" | "changed", rule }`, pointer into the V4 INPUT, rule as the
  case `losses.json` writes it; sorted by code point then kind then rule, de-duplicated (reuse the phase 11 recorder
  sort). ccedit-only `info` changes (tags added, `inline` → `x-risu-asset`) stay in `changes`, with no spec loss.
- Cases compared with every `ccedit` key removed (`withoutOwn`), `toStrictEqual`; losses exact and in order.
- Known lists (export suite and cross-check) are strict both ways and pin the first differing pointer; each task removes
  exactly what it fixes.
- Nothing lost silently (what export drops is reported, and ccedit's own V4 document is never changed by export);
  core purity; no network; tests read only vendored copies.
- Commands: `pnpm typecheck`, `pnpm test`; Task 4 also `CI=1 pnpm release-check`. Simple separate git commands; never
  bare `git stash`; plain commit messages, no attribution trailers. Read only: chatbot, SillyTavern,
  character-card-specs, ~/Downloads/Chub.

**User decisions (already made):**
- Scripts and variables: "Keep as a ccedit extra" — app extensions with extras on, dropped as the reference with extras
  off.
- The design section (vendoring, extras split, reports, tests, order of work) approved: "looks good".

---

### Task 0: Vendor 6cabd10, the export suite and the cross-check export aspect

**Goal:** The spec at `6cabd10` with the `v3-export` dist is vendored; `spec-export.test.ts` runs every export case and
the cross-check gains an `export` aspect, both with today's differences listed.

**Files:**
- Modify: `tools/vendor-specs.mjs` (add `packages/ts/v3-export`), `packages/core/test/helpers/reference.ts` (export
  `exportV3`, `writePngWithV3`, `writeCharxWithV3`), `packages/core/test/cross-check.test.ts`,
  `packages/core/test/cross-check-known.ts`, `packages/core/test/helpers/spec-fixtures.ts` (`exportCases()`)
- Create: `packages/core/test/spec-export.test.ts`, `vendor/character-card-specs/v3-export/`
- Re-vendored: `fixtures/spec/`, `schemas/`, `vendor/character-card-specs/*/SOURCE.md`

**Acceptance Criteria:**
- [ ] `node tools/vendor-specs.mjs --specs /home/ramccor/repos/character-card-specs` then `git status --short` is
      clean; SOURCE.md files name `6cabd10` and list sha256 for the v3-export dist.
- [ ] `spec-export.test.ts`: one test per JSON case (113) comparing `withoutOwn(v4AsV3(input, kind, { extras: false
      }).doc)` with `expected.json`, one per case comparing `specLosses` with `losses.json` (export `specLosses` may be
      `[]` everywhere at this task; their failures are listed), one per `roundtrip.json`, and one per file case (9) as
      its README says (chunk layout, CHARX members and bytes, refusal and its error). Strict known-failure lists.
- [ ] The cross-check `export` aspect: for each V4 document it already builds, `v4AsV3(doc, kind, { extras: false })`
      against `exportV3(doc)` (card and losses), and `writeCard(doc, …, { target: "v4+v31" })` for png and charx
      against `writePngWithV3` / `writeCharxWithV3` read back; strict known entries tagged `[§ export]` with the V3X
      step.
- [ ] Import suites unchanged and green after the re-vendor.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/spec-export.test.ts test/cross-check.test.ts` → pass;
`pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Extend `vendor-specs.mjs` for `packages/ts/v3-export` exactly as for core and app-readers (dist,
  package.json, LICENSE, sha256 list; fail if dist is missing, never build). Run it.
- [ ] **Step 2:** `exportCases()` in spec-fixtures.ts reads `fixtures/spec/export/<case>/` (`input.json`,
  `expected.json`, `losses.json`, optional `roundtrip.json`, `input-tolerated.md`) and `fixtures/spec/export/files/`.
  Read each case README and the vendored `fixtures/spec/README.md` for the shapes.
- [ ] **Step 3:** Write `spec-export.test.ts` and the cross-check aspect; add `specLosses: []` to the export report if
  it has none, so the tests compile; list today's differences.
- [ ] **Step 4:** `pnpm typecheck`; `pnpm test`; commit
  `test: vendor character-card-specs 6cabd10 with v3-export; export suite and cross-check export aspect`.

```json:metadata
{"files": ["tools/vendor-specs.mjs", "vendor/character-card-specs/v3-export/", "packages/core/test/spec-export.test.ts", "packages/core/test/cross-check.test.ts", "packages/core/test/cross-check-known.ts", "packages/core/test/helpers/reference.ts", "packages/core/test/helpers/spec-fixtures.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["vendor reproducible at 6cabd10 with v3-export dist", "export suite covers every JSON and file case with strict lists", "cross-check export aspect with strict known entries", "import suites green"], "modelTier": "frontier"}
```

---

### Task 1: The extras option, specLosses, and V3X steps 1–7

**Goal:** `v4AsV3(doc, kind, { extras })` exists with export `specLosses`, and steps 1–7 (refusals, top-level keys,
field types and defaults, extensions, locales, 3.1 keys, `depth_prompt`) follow the reference.

**Files:**
- Modify: `packages/core/src/down/down.ts` (`v4AsV3`, `card()`, `locales()`), `packages/core/src/model.ts` (export
  report type if separate), every caller of `v4AsV3` (`grep -rn "v4AsV3(" packages apps`)
- Test: `packages/core/test/export-steps.test.ts` (new), `spec-export.test.ts`, `cross-check-known.ts`

**Acceptance Criteria:**
- [ ] `v4AsV3(doc, kind, options?: { extras?: boolean })`; all callers keep the default (extras on).
- [ ] Step 1: a non-V4 input or one nested past the reference's depth limit is refused as the reference refuses it (a
      typed error the CLI and web report; match the case's expectation).
- [ ] Steps 2–7 as `references/v3-export.md` says, with their spec losses; one focused test per step in
      `export-steps.test.ts` titled with the step, expected values from the vendored `exportV3`.
- [ ] The cases these steps decide are removed from both known lists; frozen down files that move are regenerated with
      `CCEDIT_UPDATE_DOWN=1` and named with their step in the report.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/export-steps.test.ts test/spec-export.test.ts test/cross-check.test.ts test/golden-down.test.ts` → pass; `pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Read V3X steps 1–7 and the cases the comparison table assigns to them. Failing tests first.
- [ ] **Step 2:** Implement in `down.ts`, one function per step called in step order; record spec losses with
  `rec.specLoss` (pointer into the V4 input).
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): V3 export steps 1–7 as the reference writes them, with spec losses`.

```json:metadata
{"files": ["packages/core/src/down/down.ts", "packages/core/test/export-steps.test.ts", "packages/core/test/spec-export.test.ts", "packages/core/test/cross-check-known.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["v4AsV3 extras option, callers default", "step 1 refusals as the reference", "steps 2-7 with spec losses and focused tests", "fixed cases removed; frozen files named"], "modelTier": "frontier"}
```

---

### Task 2: V3X steps 8–10 (rating, tags, assets)

**Goal:** The rating rule (highest of card and assets, raise reported `changed`), tags (`nsfw` added for adult and
removed only for an explicit general or mature rating; point-of-view tags as the reference), and assets with
`asset_info` (first claims the pair, main icon `main` with 2+ icons, invalid items skipped) follow the reference.

**Files:**
- Modify: `packages/core/src/down/down.ts`
- Test: `packages/core/test/export-steps.test.ts`, `spec-export.test.ts`, `cross-check-known.ts`

**Acceptance Criteria:**
- [ ] A V4 card rated `general` with an asset rated `adult` exports with V3 rating `adult`, the `nsfw` tag, a
      `changed` spec loss at `/data/rating`, and spec_version `3.1`; a focused test pins this (the correctness bug in
      spec §1).
- [ ] Each of steps 8, 9, 10 has focused tests against `exportV3`; tag comparison folds ASCII case only, as the
      reference.
- [ ] The cases these steps decide are removed from both known lists; frozen down files named.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/export-steps.test.ts test/spec-export.test.ts test/cross-check.test.ts` → pass; `pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests (rating, tags, assets) from the cases the comparison table assigns to steps 8–10.
- [ ] **Step 2:** Implement; the info change for tags added stays in `changes` with no spec loss.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `fix(core): V3 export rating from card and assets, tags and assets as the reference writes them`.

```json:metadata
{"files": ["packages/core/src/down/down.ts", "packages/core/test/export-steps.test.ts", "packages/core/test/spec-export.test.ts", "packages/core/test/cross-check-known.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["asset-adult rating raise test with nsfw and changed loss", "steps 8-10 focused tests", "fixed cases removed; frozen files named"], "modelTier": "standard"}
```

---

### Task 3: V3X steps 11–15 and the scripts/variables split

**Goal:** Book and entries (11–13), scripts and variables (14: dropped with extras off, app extensions with extras on),
and the `{{lang}}` count that picks 3.0 or 3.1 (15) follow the reference.

**Files:**
- Modify: `packages/core/src/down/down.ts` (`book()`, `hasLangMacro()`), `packages/core/src/down/appendix-f.ts` if the
  scripts writer lives there
- Test: `packages/core/test/export-steps.test.ts`, `spec-export.test.ts`, `cross-check-known.ts`

**Acceptance Criteria:**
- [ ] Steps 11–13 and 15 with focused tests against `exportV3`.
- [ ] Step 14: with `extras: false`, scripts and variables are dropped and reported as the case's `losses.json` says;
      with extras on (default) they are written to `extensions.regex_scripts` and
      `extensions.risuai.defaultVariables` as today, with no spec loss for them; tests for both.
- [ ] The export suite's known lists are empty and removed (except cases that need Task 4's file writing); the
      cross-check export entries left are only Task 4's.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/export-steps.test.ts test/spec-export.test.ts test/cross-check.test.ts test/golden-down.test.ts` → pass; `pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per step.
- [ ] **Step 2:** Implement.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): V3 export book, entries and version as the reference writes them; scripts and variables as a ccedit extra`.

```json:metadata
{"files": ["packages/core/src/down/down.ts", "packages/core/test/export-steps.test.ts", "packages/core/test/spec-export.test.ts", "packages/core/test/cross-check-known.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["steps 11-13 and 15 focused tests", "step 14 extras split tested both ways", "JSON-case lists empty; only file-case entries left"], "modelTier": "standard"}
```

---

### Task 4: PNG and CHARX with both cards, docs, release check

**Goal:** PNG and CHARX output with a V3 card follows the file cases (card and asset chunks of every text kind removed
from the picture, a non-V4 card refused with the error the case expects); docs describe the export and its extra; the
release check passes.

**Files:**
- Modify: `packages/core/src/write/write.ts` (`writeCard`, `planCard`), `README.md`, `docs/BEYOND-SPEC.md`,
  `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (§13 phase 12 entry),
  `docs/superpowers/specs/2026-11-25-ccedit-phase12-design.md` (append §5 "Plan rulings"), `fixtures/golden/README.md`
- Test: `spec-export.test.ts`, `cross-check-known.ts`

**Acceptance Criteria:**
- [ ] Every file case passes; both known lists hold no export entries except ccedit-only formats.
- [ ] `docs/BEYOND-SPEC.md` and `fixtures/golden/README.md` describe the scripts/variables extra; README and main spec
      §13 describe the export changes users see (rating from assets, `nsfw` and point-of-view tags removed as the
      reference does, main icon named `main`, refusals). README lines ≤ 120 characters.
- [ ] `CI=1 pnpm release-check` passes.

**Verify:** `CI=1 pnpm release-check` → exit 0.

**Steps:**

- [ ] **Step 1:** Failing tests: the file cases still listed.
- [ ] **Step 2:** Implement in write.ts; keep phase 11's rules (no asset chunks beside ccv4, byte-identical CHARX).
- [ ] **Step 3:** Docs; `pnpm typecheck`; `pnpm test`; `CI=1 pnpm release-check`; commit
  `feat(core): PNG and CHARX with a V3 card as the reference writes them; phase 12 docs`.

```json:metadata
{"files": ["packages/core/src/write/write.ts", "README.md", "docs/BEYOND-SPEC.md", "docs/superpowers/specs/2026-11-22-character-card-editor-design.md", "docs/superpowers/specs/2026-11-25-ccedit-phase12-design.md", "fixtures/golden/README.md"], "verifyCommand": "CI=1 pnpm release-check", "acceptanceCriteria": ["every file case passes; no export entries left but ccedit-only", "docs describe the extra and the user-visible export changes", "release-check passes"], "modelTier": "standard"}
```
