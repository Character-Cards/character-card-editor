# ccedit phase 19: the seventh audit, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ccedit re-copies character-card-specs at 70658ea and adopts the seventh audit's rules, held there by the
cross-check, and removes the phase 18 known limit on `Binaries.assets`.

**Architecture:** Re-vendor and list differences by task tag; one task each for containers, conversion, the V3 export
with validation, and `Binaries.assets`; a last task for whatever remains, the docs and the release check.

**Tech Stack:** TypeScript 7 strict ESM, pnpm workspace, Vitest 5, Ajv 8.20, Node 26.

**Spec:** `docs/superpowers/specs/2026-11-28-ccedit-phase19-design.md`. Rule text: character-card-specs
`packages/CHOICES.md` and `CHANGELOG.md` ("Seventh audit") at 70658ea, read with
`git -C /home/ramccor/repos/character-card-specs show 70658ea:<path>` (read only); match messages to the vendored TS
libraries under `vendor/character-card-specs/`.

## Global Constraints

- The vendored CHOICES.md, fixtures and libraries decide results. Never edit vendored or generated files by hand.
- Permissive reading, strict writing, as far as practical.
- Nothing lost silently (`keepOriginalOnce` where a repair may already have kept a value).
- extras off equals the reference; extras on applies repairs first, keeps converted output schema-valid and never
  refuses what extras off accepts; a V4 input is read as it is.
- Known lists strict both ways; each task removes what it fixes; `test.fails` only on the narrowest assertion; a new
  known entry needs a ruling and a `[§1.2 …]` tag.
- No algorithm quadratic in input size (time or memory); zip limits on every path; core purity; no network.
- Commands: `pnpm typecheck`, `pnpm test`, `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` (never stop port 4173).
  Simple separate git commands; never bare `git stash`; plain commit messages, no attribution trailers.

**User decisions (already made):**
- "Phase 19 after 18": copy the seventh audit at the clean commit the specs session names (70658ea; it holds main until
  told the copy is committed).
- Standing: design, plan, reviewed tasks, ask before merging; permissive read / strict write; extras on by default;
  cross-check strict; V4 input read as is; "once per path is fine" for folder clashes.

---

### Task 0: Re-vendor and list the differences

**Goal:** `node tools/vendor-specs.mjs --specs /home/ramccor/repos/character-card-specs` copies 70658ea; every new
difference is listed in the strict known lists tagged `[§ phase 19 T1]`…`[§ phase 19 T5]`.

**Files:**
- Re-vendored: `fixtures/spec/`, `schemas/`, `vendor/character-card-specs/`, generated validators
- Modify: `packages/core/test/cross-check-known.ts` (and `REASON_TAGS`), spec-suite known lists, case counts

**Acceptance Criteria:**
- [ ] The specs repo is at 70658ea with only untracked `RESULT.*` and `.idea/` files; SOURCE.md names 70658ea; a
      second vendor run leaves `git status` clean.
- [ ] `pnpm test` passes with every difference listed: T1 containers, T2 conversion, T3 export/validation/API,
      T4 Binaries.assets, T5 anything else; the report gives counts per tag; BYAF fixtures skipped as before.
- [ ] Entries the new commit makes agree are removed and listed in the report.

**Verify:** `pnpm typecheck && pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Check the specs HEAD is 70658ea and `status --short` lists only `RESULT.*` and `.idea/`; run the
  vendor command twice.
- [ ] **Step 2:** List each failure narrowly under its task tag.
- [ ] **Step 3:** Commit `test: vendor character-card-specs 70658ea (seventh audit); differences listed`.

```json:metadata
{"files": ["fixtures/spec/", "schemas/", "vendor/character-card-specs/", "packages/core/test/cross-check-known.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["clean source at 70658ea, reproducible copy", "every difference listed by task tag", "agreed entries removed"], "modelTier": "standard"}
```

---

### Task 1: Containers and writer order

**Goal:** The new CHARX and PNG caps, the packed-size check and the writers' order match the reference.

**Files:**
- Modify: `packages/core/src/container/safe.ts`, `packages/core/src/container/png.ts`,
  `packages/core/src/container/unpack.ts`, `packages/core/src/write/write.ts`
- Test: `packages/core/test/reading-limits.test.ts`, `packages/core/test/png-chunks.test.ts`,
  `packages/core/test/write-order.test.ts` (new)

**Acceptance Criteria:**
- [ ] A CHARX with 100,001 entries is refused with "bad ZIP: more than 100000 entries" (through onError, so a .risum
      still reports damaged); 100,000 is read; under 1 s.
- [ ] A PNG with 100,001 card chunks is refused with "bad PNG: more than 100000 card chunks"; asset chunks stay capped
      at 100,000, counted apart.
- [ ] A deflated entry whose packed size passes declared + ⌊declared/4⌋ + 1,024 bytes (exact formula from the
      reference) is refused with the reference's message; at the bound it is read.
- [ ] The writers build both card texts before reading the picture: a BigInt gives "cannot write a BigInt" and a
      non-finite number its error before "not a PNG"; the loss budget still comes first.
- [ ] Results equal the vendored functions; T1 known entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/reading-limits.test.ts test/png-chunks.test.ts test/write-order.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Implement following the vendored `charx.ts`, `png.ts`, `write.ts`.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): seventh-audit container caps and writer order, as the reference`.

```json:metadata
{"files": ["packages/core/src/container/safe.ts", "packages/core/src/container/png.ts", "packages/core/src/container/unpack.ts", "packages/core/src/write/write.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["100,000 ZIP entries", "100,000 card chunks", "packed-size check", "card texts before picture", "T1 entries removed"], "modelTier": "standard"}
```

---

### Task 2: Conversion

**Goal:** toV3's missing-field defaults and asset-name rules, toV4's new reports and the early string-list budget
match the reference.

**Files:**
- Modify: `packages/core/src/lift/card.ts`, `packages/core/src/lift/schema-drops.ts`, `packages/core/src/recorder.ts`,
  and the toV3 rename code (found by grep for `variant_of` in `packages/core/src/lift/`)
- Test: `packages/core/test/appendix-d-schema.test.ts`, `packages/core/test/asset-names.test.ts` (new)

**Acceptance Criteria:**
- [ ] V1/V2 → V3 (extras off) fills missing required `data` fields unreported in toV4's order; equals the vendored
      `toV3` on `convert/appd-v2-missing-fields` and generated cards.
- [ ] toV3's main renames: `asset_info` items follow a renamed asset (changed); a `variant_of` naming the icon written
      `main` follows it; an item named `main` that described no icon is dropped; the icon written `main` is the first
      non-variant; equal to the vendored `toV3` on `convert/appd-v2-asset-names`.
- [ ] toV4 reports a non-object V3 or `lorebook_v3` `data` at `/data` (dropped, §2.3), and an `asset_info` value
      replacing an asset's own `lang` or `variant_of` (dropped, §13.3); fixtures `v3-data-wrong-type`,
      `lorebook-v3-data-wrong-type`, `assets-info-replaces` pass.
- [ ] A string list with more than 1,000,000 bad items is refused with the budget's error before any loss is built
      (no per-item allocation past the cap; under 1 s).
- [ ] Extras on: repairs first, originals kept once, output schema-valid, never refuses what extras off accepts;
      T2 known entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/appendix-d-schema.test.ts test/asset-names.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Implement following the vendored `v3.ts`, `v4.ts`, `losses.ts`.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): toV3 defaults and asset names, toV4 reports, early list budget, as the reference`.

```json:metadata
{"files": ["packages/core/src/lift/card.ts", "packages/core/src/lift/schema-drops.ts", "packages/core/src/recorder.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["toV3 missing-field defaults", "toV3 asset names", "toV4 new reports", "early string-list budget", "extras on rules; entries removed"], "modelTier": "frontier"}
```

---

### Task 3: V3 export step 10, validation and API

**Goal:** The export's `variant_of` rules, validation's first error under a map past 20,000 values, null options and
revoked-Proxy safety match the reference.

**Files:**
- Modify: `packages/core/src/down/down.ts`, `packages/core/src/validate/index.ts`, `packages/core/src/validate/schema.ts`,
  the public entry points that take options (found by grep in `packages/core/src/index.ts`)
- Test: `packages/core/test/main-names.test.ts`, `packages/core/test/validate.test.ts`,
  `packages/core/test/api-robustness.test.ts` (new)

**Acceptance Criteria:**
- [ ] Export step 10: a `variant_of` that would name another asset than in the input is dropped and reported; when an
      icon is written `main`, every icon's `variant_of` naming its old name becomes `main` (changed); the fixtures
      `variant-of-variant-main`, `variant-of-variant-pair`, `variant-of-follows-rename` pass; the export refusal
      fixtures pass.
- [ ] validate: for a card past 20,000 values, the first error under a map is the map's first refused key, as the
      reference; results otherwise unchanged.
- [ ] ccedit's public read/detect/lift entry points take `null` options as no options; a revoked-Proxy getter never
      makes a never-throw function throw (one test per such function).
- [ ] T3 known entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/main-names.test.ts test/validate.test.ts test/api-robustness.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Implement following the vendored `export.ts`, `validate.ts`, `read.ts`, `detect.ts`.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): export variant_of rules, first error under a map, null options, as the reference`.

```json:metadata
{"files": ["packages/core/src/down/down.ts", "packages/core/src/validate/index.ts", "packages/core/src/validate/schema.ts", "packages/core/src/index.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["export variant_of rules", "first error under a map", "null options; revoked proxy", "T3 entries removed"], "modelTier": "standard"}
```

---

### Task 4: Binaries.assets stays linear

**Goal:** Reading a CHARX or folder with many long asset names is linear; the phase 18 known limit is removed.

**Files:**
- Modify: `packages/core/src/container/unpack.ts` (`Binaries.assets` construction, near :198 and :313),
  `packages/core/src/folder/index.ts` (near :514), and any consumer in `packages/web`, `packages/cli`,
  `packages/workspace` if the public shape changes
- Test: `packages/core/test/name-map.test.ts` or `packages/core/test/binaries-assets.test.ts` (new)

**Acceptance Criteria:**
- [ ] A CHARX with 3,000 assets named with 16,400-character names reads in under 1 s (was 6.5 s); a folder of the same
      reads in under 1 s.
- [ ] If the public type of `Binaries.assets` is unchanged, every consumer still works; if it changes, every consumer
      in core, web, cli and workspace is updated in this commit, typecheck passes, and BEYOND-SPEC names the change.
- [ ] Results unchanged (cross-check and full suite green); T4 known entries removed.

**Verify:** `pnpm typecheck && pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Failing timing test.
- [ ] **Step 2:** Implement; prefer keeping the public shape (e.g. build the object in an order or form V8 hashes
      linearly, or keep a NameMap internally and expose a view); change the shape only if no internal fix works.
- [ ] **Step 3:** `pnpm typecheck`; `pnpm test`; commit `perf(core): Binaries.assets linear in name length`.

```json:metadata
{"files": ["packages/core/src/container/unpack.ts", "packages/core/src/folder/index.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["long names read in under 1 s", "consumers work or updated", "results unchanged"], "modelTier": "frontier"}
```

---

### Task 5: Remaining differences, docs and release check

**Goal:** Every T5 difference is fixed or ruled, the docs are updated, and the release check passes.

**Files:**
- Modify: as the T5 entries require; `README.md`, `docs/BEYOND-SPEC.md`,
  `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (§13 phase 19),
  `docs/superpowers/specs/2026-11-28-ccedit-phase19-design.md` (§6 "Plan rulings")

**Acceptance Criteria:**
- [ ] No `[§ phase 19 T…]` tag remains; any entry left has a `[§1.2 …]` reason and a ruling; no temporary tag in
      `REASON_TAGS`.
- [ ] README lists the new refusals (100,000 ZIP entries, 100,000 card chunks, packed-size check); BEYOND-SPEC updated
      (Binaries.assets known limit removed or restated); main §13 phase 19 item; §6 rulings from the ledger.
- [ ] `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` passes.

**Verify:** `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` → exit 0.

**Steps:**

- [ ] **Step 1:** Failing tests per remaining entry.
- [ ] **Step 2:** Implement; docs.
- [ ] **Step 3:** `pnpm typecheck`; `pnpm test`; release check; commit `feat(core): seventh-audit remainder; phase 19 docs`.

```json:metadata
{"files": ["README.md", "docs/BEYOND-SPEC.md", "docs/superpowers/specs/2026-11-22-character-card-editor-design.md"], "verifyCommand": "CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check", "acceptanceCriteria": ["no phase 19 tags left", "docs and rulings", "release-check passes"], "modelTier": "standard"}
```
