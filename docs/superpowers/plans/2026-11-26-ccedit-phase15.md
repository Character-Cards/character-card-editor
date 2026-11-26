# ccedit phase 15: the reference's audit rounds, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ccedit re-copies character-card-specs at its head when Task 0 runs and adopts every rule of the reference's
three audit rounds it does not already make, held there by the cross-check.

**Architecture:** Re-vendor first and list today's differences in the strict known lists; then one task per rule group
(asset paths, numbers, schema drops, reading limits), each removing the entries it fixes. Extras off follows the
reference exactly; extras on keeps ccedit's repairs first and stays schema-valid.

**Tech Stack:** TypeScript 7 strict ESM, pnpm workspace, Vitest 5, Ajv 8.20, fflate, Node 26.

**Spec:** `docs/superpowers/specs/2026-11-26-ccedit-phase15-design.md`. The rule text is character-card-specs
`packages/CHOICES.md` at the vendored commit (read only at /home/ramccor/repos/character-card-specs); match rows by
Area title.

## Global Constraints

- The vendored CHOICES.md, fixtures and libraries decide results. Never edit vendored files (`fixtures/spec/`,
  `schemas/v*/`, `vendor/`).
- Permissive reading, strict writing, as far as practical (user principle): an odd input that can be read without
  guessing is read with a note; writers refuse what the reference's writers refuse.
- Nothing lost silently: anything dropped is kept under `extensions.ccedit.original` (on import) or reported (on export).
- extras off (`liftJson(x, { extras: false })`, `v4AsV3(..., { extras: false })`) equals the reference; extras on
  (default) applies ccedit's repairs first and keeps output schema-valid.
- Known lists (cross-check, spec suites, lossless corpus) stay strict both ways; each task removes what it fixes; a new
  known entry needs a ledger ruling and a `[§1.2 …]` tag.
- Zip limits apply on every path; no algorithm quadratic in input size (timing tests for any new walk over input).
- core purity; no network; tests read only vendored copies.
- Commands: `pnpm typecheck`, `pnpm test`, and `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` for Task 4 (port 4173 may
  be another session's preview). Simple separate git commands; never bare `git stash`; plain commit messages, no
  attribution trailers. Read only: chatbot, SillyTavern, character-card-specs, ~/Downloads/Chub.

**User decisions (already made):**
- "Start the design now", tasks after the 7-day reset; the design approved; "write the plan".
- Target the reference's head when tasks start (user: "yes").
- Earlier standing decisions: permissive read / strict write; extras on by default; cross-check strict.

---

### Task 0: Re-vendor at the reference's head and list the differences

**Goal:** `pnpm vendor-specs` copies character-card-specs at its current head with all three TS dists; every new
difference is listed in the strict known lists with its CHOICES row.

**Files:**
- Re-vendored: `fixtures/spec/`, `schemas/`, `vendor/character-card-specs/`, generated validators
- Modify: `packages/core/test/cross-check-known.ts`, `packages/core/test/spec-convert.test.ts`,
  `packages/core/test/spec-containers.test.ts`, `packages/core/test/spec-export.test.ts`,
  `packages/core/test/charx-paths.test.ts`, `packages/core/test/lossless-corpus.test.ts` (known lists only)

**Acceptance Criteria:**
- [ ] SOURCE.md files name the head commit; a re-run of vendor-specs leaves `git status` clean.
- [ ] `pnpm test` passes with every new difference listed; each new entry names its CHOICES Area and the task (1–4)
      that will fix it; the report gives counts per task.
- [ ] Any difference no task covers is listed in the report for a ruling (not silently tagged).

**Verify:** `pnpm typecheck && pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Ask the character-card-specs session (message `character-card-specs-70`) to confirm its dist is built
  from its head, then run `node tools/vendor-specs.mjs --specs /home/ramccor/repos/character-card-specs`.
- [ ] **Step 2:** Run `pnpm test`; for each failure add a known entry (cross-check: `{ input, aspect, row, pointer,
  reason }` with tag `[§ phase 15 Tn]`, adding that tag form to `REASON_TAGS`; suites: their known-failure lists).
- [ ] **Step 3:** Commit `test: vendor character-card-specs <head> (three audit rounds); differences listed`.

```json:metadata
{"files": ["fixtures/spec/", "schemas/", "vendor/character-card-specs/", "packages/core/test/cross-check-known.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["vendored at head, reproducible", "every new difference listed with its row and task", "uncovered differences reported for a ruling"], "modelTier": "standard"}
```

---

### Task 1: Asset paths

**Goal:** Every ccedit writer refuses the asset paths and `embeded:` URIs the reference refuses; reading keeps such
assets and notes them; V3 export step 10 skips and reports them.

**Files:**
- Create: `packages/core/src/asset-path.ts` (`unsafeAssetPath(path): string | null` reason, `assetPathKey(path)`,
  `unsafeEmbeddedUri(uri): string | null`)
- Modify: `packages/core/src/write/write.ts` (all formats), `packages/core/src/down/down.ts` (step 10),
  `packages/core/src/container/unpack.ts` (read note)
- Test: `packages/core/test/asset-path.test.ts` (new), `packages/core/test/charx-paths.test.ts`

**Acceptance Criteria:**
- [ ] `unsafeAssetPath` agrees with every row of `fixtures/spec/write/charx-paths.json` (all accepted and refused rows).
- [ ] JSON, PNG and CHARX writes of a card with an unsafe asset path or `embeded:` URI throw `WriteError` naming the
      path; two paths equal after NFC and A–Z folding are refused.
- [ ] Reading a CHARX/PNG with such an asset keeps it and adds an `info` note naming it (nothing dropped).
- [ ] Export step 10 skips such an asset and reports it dropped at `/data/assets/<i>`; the `assets-unsafe-embeded`
      case passes.
- [ ] Task-1 known entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/asset-path.test.ts test/charx-paths.test.ts test/spec-export.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests: every charx-paths row through `unsafeAssetPath` and through a CHARX write; one per
  writer format; a read note; export step 10.
- [ ] **Step 2:** Implement following CHOICES "CHARX, asset paths" exactly (`:` anywhere; Cc/Cf incl. U+FEFF; lone
  surrogate; segment ending `.` or space; device names CON PRN AUX NUL COM1-9 LPT1-9 with any extension; NFKC form;
  NFC + A–Z fold collisions; `embeded:` any case must be `//` + accepted path without `%`). Replace the old CHARX-only
  check in write.ts with it.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): asset path rule on every writer, noted on read, skipped on export`.

```json:metadata
{"files": ["packages/core/src/asset-path.ts", "packages/core/src/write/write.ts", "packages/core/src/down/down.ts", "packages/core/src/container/unpack.ts", "packages/core/test/asset-path.test.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["agrees with every charx-paths row", "all writers refuse; collisions refused", "read keeps and notes", "export step 10 skips and reports", "entries removed"], "modelTier": "standard"}
```

---

### Task 2: Non-finite numbers

**Goal:** Non-finite numbers are read as absent and reported in conversion, export and app imports, more than 1,000
refuse the input, validation reports them, writers refuse them, and a huge depth is written as digits.

**Files:**
- Create: `packages/core/src/finite.ts` (`finiteCopy(value, report)`: parent-link walk, paths built only for bad
  numbers, returns the input itself when nothing changes; `MAX_NON_FINITE = 1000`)
- Modify: `packages/core/src/lift/lift.ts`, `packages/core/src/down/down.ts`, `packages/core/src/validate/index.ts`,
  `packages/core/src/write/write.ts`, `packages/core/src/lift/appendix-f-entries.ts` (depth digits)
- Test: `packages/core/test/finite.test.ts` (new)

**Acceptance Criteria:**
- [ ] `numbers-not-finite` passes; each non-finite number is `null`-as-absent, reported dropped at its own pointer with
      the CHOICES rule, array places kept, the original kept under `extensions.ccedit.original`.
- [ ] More than 1,000 refuse the input (ReadError for import, WriteError for export) with the reference's message.
- [ ] `validate` reports each as an error at its pointer, code-point sorted, with no schema errors beside them.
- [ ] Writers throw `WriteError` "cannot write a number that is not finite".
- [ ] A depth of 1e21 or more is written `@@depth` with plain digits.
- [ ] A timing test: a 2 KB input with 1,000,000 nested array leaves runs `finiteCopy` in under 500 ms and allocates no
      per-node path (the reference's b2a980f regression).
- [ ] Task-2 known entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/finite.test.ts test/spec-convert.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion, expected values from the vendored `toV4` / `exportV3` / `validate`.
- [ ] **Step 2:** Implement `finiteCopy` once and call it at the start of lift, export and validate; writers check
  before serialising.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): non-finite numbers read as absent, refused past 1,000, rejected by validate and writers`.

```json:metadata
{"files": ["packages/core/src/finite.ts", "packages/core/src/lift/lift.ts", "packages/core/src/down/down.ts", "packages/core/src/validate/index.ts", "packages/core/src/write/write.ts", "packages/core/test/finite.test.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["numbers-not-finite passes, reported and kept", "past 1000 refused", "validate reports", "writers refuse", "huge depth as digits", "linear-time walk test", "entries removed"], "modelTier": "frontier"}
```

---

### Task 3: Schema drops on the extras-off path

**Goal:** With extras off, values the V4 schema refuses are dropped and reported exactly as the reference's `toV4`
does; with extras on, ccedit's repairs run first and whatever they can't fix is dropped the same way.

**Files:**
- Modify: `packages/core/src/lift/card.ts`, `packages/core/src/lift/entry.ts`, `packages/core/src/lift/book.ts`,
  `packages/core/src/lift/lossless.ts` (order), `packages/core/src/validate/schema.ts` (a `v4Valid(pointer, value)`
  helper on the generated validators)
- Test: `packages/core/test/schema-drops.test.ts` (new), `packages/core/test/lossless-corpus.test.ts`

**Acceptance Criteria:**
- [ ] `v31-schema-drops` and `schema-drops-locales` pass; the CHOICES "Step 3, schema" cases (3.1 keys, locales,
      `creator_notes_multilingual` tags, entry locales, a card's own V4-named keys, assets/entries whose required
      field is refused, entry id `""`) each have a focused test against `toV4`.
- [ ] With extras on, every lifted fixture is schema-valid; the lossless corpus list shrinks or stays, never grows.
- [ ] `[§1.2 V4 repair]` entries the reference now agrees with are removed; any that remain have a reason.
- [ ] Task-3 known entries removed.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/schema-drops.test.ts test/spec-convert.test.ts test/lossless-corpus.test.ts test/cross-check.test.ts` → pass.

**Steps:**

- [ ] **Step 1:** Failing tests per case.
- [ ] **Step 2:** Implement a single post-build schema pass for extras off (drop what `v4Valid` refuses, report, keep
  the original); with extras on, run the existing repairs before it.
- [ ] **Step 3:** Remove fixed entries; `pnpm typecheck`; `pnpm test`; commit
  `feat(core): values the V4 schema refuses are dropped and reported, as the reference's toV4`.

```json:metadata
{"files": ["packages/core/src/lift/card.ts", "packages/core/src/lift/entry.ts", "packages/core/src/lift/book.ts", "packages/core/src/validate/schema.ts", "packages/core/test/schema-drops.test.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["schema-drop cases pass with focused tests", "extras-on output schema-valid; corpus never grows", "V4-repair entries removed where agreed", "entries removed"], "modelTier": "frontier"}
```

---

### Task 4: Reading limits, docs and release check

**Goal:** A CHARX card file over the cap is never inflated, only the first tEXt chunk of each PNG card keyword is
parsed, validation stops collecting errors past 20,000 values; docs updated; the release check passes.

**Files:**
- Modify: `packages/core/src/container/safe.ts` (per-name cap before inflate), `packages/core/src/container/unpack.ts`,
  `packages/core/src/validate/index.ts`, `README.md`, `docs/BEYOND-SPEC.md`,
  `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (§13 phase 15),
  `docs/superpowers/specs/2026-11-26-ccedit-phase15-design.md` (append §6 "Plan rulings")
- Test: `packages/core/test/reading-limits.test.ts` (new)

**Acceptance Criteria:**
- [ ] A CHARX whose `card.json` declares more than `MAX_CARD_BYTES` reads no card and never inflates it (a test with a
      declared size over the cap and a stream that would expand to 512 MiB finishes in under 200 ms).
- [ ] A PNG with two `ccv3` tEXt chunks parses only the first; the second is listed in the report.
- [ ] `validate` on a card of more than 20,000 values returns the first error plus the reference's "more errors are
      not listed" note.
- [ ] All known lists hold only `[§1.2 …]` exceptions; docs list the user-visible refusals; main §13 entry; §6 rulings.
- [ ] `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` passes.

**Verify:** `CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check` → exit 0.

**Steps:**

- [ ] **Step 1:** Failing tests per criterion.
- [ ] **Step 2:** Implement; docs.
- [ ] **Step 3:** `pnpm typecheck`; `pnpm test`; release check; commit
  `feat(core): card files over the cap never inflated; first PNG chunk only; validation error cap; phase 15 docs`.

```json:metadata
{"files": ["packages/core/src/container/safe.ts", "packages/core/src/container/unpack.ts", "packages/core/src/validate/index.ts", "README.md", "docs/BEYOND-SPEC.md", "packages/core/test/reading-limits.test.ts"], "verifyCommand": "CI=1 CCEDIT_E2E_PORT=4174 pnpm release-check", "acceptanceCriteria": ["over-cap card file never inflated", "first PNG chunk only", "validation error cap", "known lists only §1.2; docs", "release-check passes"], "modelTier": "standard"}
```
