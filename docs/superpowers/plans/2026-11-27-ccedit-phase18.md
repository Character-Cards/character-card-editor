# ccedit phase 18: fifth-audit lows and sixth audit, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ccedit re-copies character-card-specs at cbab27a and adopts the rules b6ebf74 and the sixth audit add, held
there by the cross-check.

**Architecture:** Re-vendor and list differences by task tag; one task each for containers, conversion, the V3 export
with paths and validation, and the walks; a last task for whatever remains, the docs and the release check.

**Tech Stack:** TypeScript 7 strict ESM, pnpm workspace, Vitest 5, Ajv 8.20, fflate, Node 26.

**Spec:** `docs/superpowers/specs/2026-11-27-ccedit-phase18-design.md`. Rule text: character-card-specs
`packages/CHOICES.md` and `CHANGELOG.md` ("Fifth audit … mediums and lows", "Sixth audit") at cbab27a (read only);
match messages to the vendored TS libraries under `vendor/character-card-specs/`.

## Global Constraints

- The vendored CHOICES.md, fixtures and libraries decide results. Never edit vendored or generated files by hand.
- Permissive reading, strict writing, as far as practical.
- Nothing lost silently (`keepOriginalOnce` where a repair may already have kept a value).
- extras off equals the reference; extras on applies repairs first and keeps converted output schema-valid; a V4
  input is read as it is.
- Known lists strict both ways; each task removes what it fixes; `test.fails` only on the narrowest assertion; a new
  known entry needs a ruling and a `[§1.2 …]` tag.
- No algorithm quadratic in input size (time or memory); zip limits on every path; core purity; no network.
- Code ported from the reference keeps an MIT attribution comment naming the source file and commit cbab27a.
- Commands: `pnpm typecheck`, `pnpm test`, `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` (never stop port 4173).
  Simple separate git commands; never bare `git stash`; plain commit messages, no attribution trailers.

**User decisions (already made):**
- "Wait for the sixth audit": one phase copies b6ebf74 and the sixth audit together, at the clean commit the specs
  session names (cbab27a; it holds main until told the copy is committed).
- Standing: design, plan, reviewed tasks, ask before merging; permissive read / strict write; extras on by default;
  cross-check strict; V4 input read as is.

---

### Task 0: Re-vendor and list the differences

**Goal:** `node tools/vendor-specs.mjs --specs /home/ramccor/repos/character-card-specs` copies cbab27a; every new
difference is listed in the strict known lists tagged `[§ phase 18 T1]`…`[§ phase 18 T5]`.

**Files:**
- Re-vendored: `fixtures/spec/`, `schemas/`, `vendor/character-card-specs/`, generated validators
- Modify: `packages/core/test/cross-check-known.ts` (and `REASON_TAGS`), spec-suite known lists, case counts

**Acceptance Criteria:**
- [ ] The specs repo is at cbab27a with only untracked `RESULT.*` and `.idea/` files; SOURCE.md names cbab27a; a
      second vendor run leaves `git status` clean.
- [ ] `pnpm test` passes with every difference listed: T1 containers, T2 conversion, T3 V3 export/paths/validation,
      T4 walks, T5 anything else; the report gives counts per tag.
- [ ] The compareCodePoints pinned-reference test is changed to expect agreement (phase 17 ruling 1 closed).
- [ ] Entries the new commit makes agree are removed and listed in the report.

**Verify:** `pnpm typecheck && pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Check `git -C /home/ramccor/repos/character-card-specs rev-parse --short HEAD` is cbab27a and
  `status --short` lists only `RESULT.*` and `.idea/`; run the vendor command twice.
- [ ] **Step 2:** List each failure narrowly under its task tag.
- [ ] **Step 3:** Commit `test: vendor character-card-specs cbab27a (sixth audit); differences listed`.

```json:metadata
{"files": ["fixtures/spec/", "schemas/", "vendor/character-card-specs/", "packages/core/test/cross-check-known.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["clean source at cbab27a, reproducible copy", "every difference listed by task tag", "compareCodePoints test expects agreement", "agreed entries removed"], "modelTier": "standard"}
```

---

### Task 1: Containers

**Goal:** CHARX inflation refuses what zlib refuses, PNG chunk limits and writer checks match the reference, and an
asset under an over-long card file is marked.

**Files:**
- Create: `packages/core/src/container/inflate.ts` (port of the reference decoder in `packages/ts/core/src/charx.ts`)
- Modify: `packages/core/src/container/safe.ts`, `packages/core/src/container/png.ts`,
  `packages/core/src/container/unpack.ts`, `packages/core/src/write/write.ts`
- Test: `packages/core/test/inflate.test.ts` (new), `packages/core/test/png-chunks.test.ts` (new or existing PNG tests)

**Acceptance Criteria:**
- [ ] The read path inflates with the ported decoder; it refuses a bad stored-block length, an incomplete code and
      length symbol 286 with the reference's messages; it equals the vendored decoder's output or error on ≥ 2,000
      seeded fuzzed streams; zip size limits still stop it mid-stream; 96 MB of empty dynamic blocks under 15 s.
- [ ] PNG reading keeps at most 1,000,000 card chunks and 100,000 asset chunks, counted apart, checked before a chunk's
      text is built; an over-long keyword is no keyword; results equal the vendored reader.
- [ ] PNG writing removes card chunks in any letter case; refuses > 1,000,000 chunks and a first chunk that is not a
      13-byte IHDR, with the reference's messages.
- [ ] Reading notes an asset under a card file past `maxCardBytes`, as the reference marks it.
- [ ] The three damaged-archive fixtures and the PNG cases pass; T1 known entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/inflate.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Port the decoder (attribution comment); wire it into safe.ts; PNG limits and writer checks.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): strict inflate, PNG chunk limits and writer checks, as the reference`.

```json:metadata
{"files": ["packages/core/src/container/inflate.ts", "packages/core/src/container/safe.ts", "packages/core/src/container/png.ts", "packages/core/src/container/unpack.ts", "packages/core/src/write/write.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["strict decoder equal to vendored on fuzzed streams", "PNG read chunk limits", "PNG write checks", "over-long card file asset marked", "T1 entries removed"], "modelTier": "frontier"}
```

---

### Task 2: Conversion

**Goal:** Lifting and toV4 make the reference's V3 schema pass, item limits, loss budget, long-tag rule and report
pointers.

**Files:**
- Modify: `packages/core/src/lift/card.ts`, `packages/core/src/lift/schema-drops.ts`, `packages/core/src/lift/book.ts`,
  `packages/core/src/lift/entry.ts`, `packages/core/src/lift/world-info.ts`, `packages/core/src/lift/agnai.ts`,
  `packages/core/src/recorder.ts`, `packages/core/src/validate/pattern.ts`, `packages/core/src/container/safe.ts`
  (shared item checks)
- Test: `packages/core/test/appendix-d-schema.test.ts` (new), `packages/core/test/item-limits.test.ts` (new)

**Acceptance Criteria:**
- [ ] V1/V2 → V3 with extras off equals the vendored `toV3` on the new `convert/appd-*` fixtures and on generated
      cards: item-by-item lists, §13.4 step 1 defaults for incomplete entries, lorebook `extensions`/`entries` added
      unreported, `creator_notes_multilingual` key by key, `source` dropped whole for a bad non-null item, null as
      absent and unreported, `variant_of: "main"` naming no asset dropped.
- [ ] toV4 drops a wrong-type lorebook and defaults `entries`/`extensions`; reports assets at input index, `asset_info`
      lang at `/data/extensions/asset_info/N/lang`, wrong-type `localizations` at `/data/localizations`.
- [ ] A language tag longer than 255 characters is no tag in validate, accepts and conversion.
- [ ] Conversion, World Info and Agnai import refuse > 50,000 lorebook entries or > 50,000 assets before depth and
      non-finite checks, with the reference's messages; under 1 s just over the cap.
- [ ] > 1,000,000 losses or > 16,000,000 characters of loss pointers refuses with the reference's message; the
      recorder counts while recording, keys nothing on pointer text, and extras-on repair notes count too.
- [ ] With extras on, output stays schema-valid and originals are kept; T2 known entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/appendix-d-schema.test.ts test/item-limits.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Implement following the vendored `v3.ts`, `v4.ts`, `losses.ts`.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): V3 schema pass, item limits and loss budget, as the reference's sixth audit`.

```json:metadata
{"files": ["packages/core/src/lift/card.ts", "packages/core/src/lift/schema-drops.ts", "packages/core/src/recorder.ts", "packages/core/src/validate/pattern.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["V3 schema pass equal to vendored", "toV4 lorebook and report pointers", "long tags", "item limits", "loss budget", "extras on valid; entries removed"], "modelTier": "frontier"}
```

---

### Task 3: V3 export, paths and validation

**Goal:** The V3 export's main names, its check order, the new path refusals and validate's uniqueItems threshold
match the reference.

**Files:**
- Modify: `packages/core/src/down/down.ts`, `packages/core/src/write/write.ts`, `packages/core/src/asset-path.ts`,
  `packages/core/src/folder/index.ts`, `packages/core/src/validate/schema.ts`, `packages/core/src/validate/index.ts`
- Test: `packages/core/test/main-names.test.ts` (new), `packages/core/test/asset-path.test.ts`,
  `packages/core/test/validate.test.ts`

**Acceptance Criteria:**
- [ ] The V3 export writes exactly one `main` icon; extra `main` backgrounds become `main2`, `main3`, … reported
      changed, skipping names a `variant_of` uses; a `variant_of: "main"` naming no asset is dropped; the four
      `export/*main*` fixtures pass.
- [ ] The export checks the card before its URIs; the CHARX writer checks asset paths before the card's URIs.
- [ ] 8.3 names of the card files and `#` in an `embeded://` path are refused in writers, folder writer and read notes;
      path trims are index loops (a 400 KB adversarial path checks in under 100 ms).
- [ ] validate's uniqueItems short path for `genders`/`targets` starts past 100 items; a 4-item list gets every error.
- [ ] Writers accept the byte views the reference's `bytesView` accepts, keeping phase 17's brand check.
- [ ] T3 known entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/main-names.test.ts test/asset-path.test.ts test/validate.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Implement following the vendored `export.ts`, `paths.ts`, `files.ts`, `validate.ts`, `write.ts`.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): one main icon, main names, new path refusals, as the reference`.

```json:metadata
{"files": ["packages/core/src/down/down.ts", "packages/core/src/write/write.ts", "packages/core/src/asset-path.ts", "packages/core/src/folder/index.ts", "packages/core/src/validate/schema.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["main names", "check order", "8.3 and # refused; index-loop trims", "uniqueItems past 100", "bytesView", "T3 entries removed"], "modelTier": "standard"}
```

---

### Task 4: Walks and name maps

**Goal:** ccedit's depth, non-finite, clone and deep-equal walks keep one frame per level with no per-object entries,
and maps keyed on file-supplied names avoid quadratic hashing, with results unchanged.

**Files:**
- Modify: `packages/core/src/finite.ts`, `packages/core/src/json.ts`, the depth check (found by grep for the 1,000
  depth limit), the maps keyed on file names in `container/unpack.ts`, `container/safe.ts`, `write/write.ts`,
  `folder/index.ts` (only where names come from the input)
- Create: `packages/core/src/name-map.ts` (port of the reference's `names.ts`) if a map needs it
- Test: `packages/core/test/walks.test.ts` (new)

**Acceptance Criteria:**
- [ ] Each new walk equals the walk it replaces on ≥ 3,000 generated values, including shared and cyclic values built
      in code (fallback as the reference: past 4,194,304 values looked at, deeper than 1,000, or a shared object above
      a non-finite number).
- [ ] No `Map`/`Set`/array entry per object for a tree: a walk of 20,000 nested and 20,000 wide objects allocates only
      per-level frames (test by spying on `Map.prototype.set`/`Set.prototype.add` or counting).
- [ ] clone builds arrays at their length; 20,000 places of one 20,000-key object walk in under 2 s.
- [ ] Maps keyed on long file-supplied names stay linear: 10,000 names of 10,000 characters sharing a prefix in < 2 s.
- [ ] T4 known entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/walks.test.ts test/finite.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Implement following the vendored `json.ts` and `names.ts`.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `perf(core): walks keep one frame per level; linear name maps, as the reference`.

```json:metadata
{"files": ["packages/core/src/finite.ts", "packages/core/src/json.ts", "packages/core/test/walks.test.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["walks equal on generated values incl. shared", "no per-object entries", "clone at length; shared wide object fast", "linear name maps", "T4 entries removed"], "modelTier": "frontier"}
```

---

### Task 5: Remaining differences, docs and release check

**Goal:** Every T5 difference is fixed or ruled, the docs are updated, and the release check passes.

**Files:**
- Modify: as the T5 entries require; `README.md`, `docs/BEYOND-SPEC.md`,
  `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (§13 phase 18),
  `docs/superpowers/specs/2026-11-27-ccedit-phase18-design.md` (§6 "Plan rulings")

**Acceptance Criteria:**
- [ ] No `[§ phase 18 T…]` tag remains; any entry left has a `[§1.2 …]` reason and a ruling; no temporary tag in
      `REASON_TAGS`.
- [ ] README lists the new refusals (item limits, loss budget, damaged deflate, PNG chunk limits, 8.3 names, `#`);
      BEYOND-SPEC updated; main §13 phase 18 item; §6 rulings.
- [ ] `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` passes.

**Verify:** `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` → exit 0.

**Steps:**

- [ ] **Step 1:** Failing tests per remaining entry.
- [ ] **Step 2:** Implement; docs.
- [ ] **Step 3:** `pnpm typecheck`; `pnpm test`; release check; commit `feat(core): sixth-audit remainder; phase 18 docs`.

```json:metadata
{"files": ["README.md", "docs/BEYOND-SPEC.md", "docs/superpowers/specs/2026-11-22-character-card-editor-design.md"], "verifyCommand": "CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check", "acceptanceCriteria": ["no phase 18 tags left", "docs and rulings", "release-check passes"], "modelTier": "standard"}
```
