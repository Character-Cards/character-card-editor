# ccedit phase 10: conform to character-card-specs, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** ccedit's core passes character-card-specs' own fixtures (conversion with exact loss reports, validation,
containers) and its V3/3.1 export passes the spec's schemas; the chatbot reference is retired.

**Architecture:** A vendoring script copies the spec's schemas and fixtures into the repo; data-driven Vitest suites
run every fixture, with one expected-failure list per suite that each task shrinks. The lift gains `extras: false`
(the spec's base path), a standalone `appendixD`, and a second, spec-shaped record stream (`specLosses`) written where
each step decides. §13.4's entry steps are rewritten to the current nine.

**Tech Stack:** TypeScript 7 strict ESM, pnpm workspace, Vitest 5, Ajv 2020 (dev), Node 26.

**Spec:** `docs/superpowers/specs/2026-11-24-ccedit-phase10-design.md` (and character-card-specs `specs/v4/SPEC.md`
at `21e7efe`, the normative text: §13.2, §13.3, §13.4 steps 1–9, Appendix D, §4.2; `fixtures/README.md` for the
loss-report convention).

## Global Constraints

- The spec text and the vendored fixtures are the authority for conversion results. Where a fixture and ccedit
  disagree, ccedit changes; never edit a vendored fixture (`fixtures/spec/`, `schemas/v*/`).
- Fixtures are compared with every `ccedit` key removed (`packages/core/test/helpers/without-own.ts`'s `withoutOwn`)
  and with `toStrictEqual`. Loss reports compare with `toStrictEqual` against `losses.json` as parsed.
- `SpecLoss` is exactly `{ pointer: string; kind: "dropped" | "kept" | "changed"; rule: string }`; `specLosses` is
  sorted by `pointer` with plain string comparison (`a < b`), duplicates (same pointer+kind+rule) removed.
- `rule` strings are the spec's exact forms: `§13.4 step N`, `§13.2 step N`, `§13.3`, `Appendix D`, as `losses.json`
  writes them.
- `extras` defaults to `true`. With `extras: false`: no Appendix F judgements, no point-of-view reading, no macro tidy.
  The web app and CLI never pass `extras: false`.
- Nothing lost silently still holds: anything a step drops is also kept under `extensions.ccedit.original` as today.
- core purity (`packages/core/src`: no `node:`, `process`, `Buffer`, DOM); no network; tests never read
  `../character-card-specs` (only the vendored copy).
- Commands: `pnpm typecheck`, `pnpm test`; web-touching tasks also `CI=1 pnpm release-check`. Git commands simple
  and separate (no `&&` chains with git, no `git -C`); never bare `git stash`. Plain commit messages, no
  attribution trailers.
- Read only: `/home/ramccor/repos/chatbot`, `/home/ramccor/repos/SillyTavern`, `~/Downloads/Chub`,
  `/home/ramccor/repos/character-card-specs` (read it only through `pnpm vendor-specs`).

**User decisions (already made):**
- "Spec fixtures only": the spec's fixtures are the only reference; the chatbot comparison is retired.
- "Conform ccedit's own core now": no adoption of the coming reference library.
- "Exact, via a public function": loss reports equal `losses.json` exactly, are public (`report.specLosses`), and the
  CLI writes them (`upgrade --loss-report`).
- Design sections 1–3 approved as written in the spec.

**Plan rulings (where the spec left a detail open):**
- `fixtures/golden/` stays where it is as ccedit's own frozen corpus (12 test files read `inputs/`; validators.test
  reads `expected/*.v4.json`). Removed: `tools/golden/`, `pnpm golden`, `MANIFEST.json`, and `golden.test.ts`'s lift
  comparison (its fingerprint check moves to `fingerprint.test.ts`). `golden-down.test.ts` compares against frozen
  ccedit output. Spec §3.3's "move to fixtures/down/" is replaced by this, to avoid touching 12 tests for a rename.
- The golden lift comparison is removed in Task 0 (not last), because Tasks 2–3 change the lift on purpose.
- "Extras on by default" (spec §3.2) is shown in core (Task 1) and the CLI (Task 6). The web app calls `liftFile`
  with no options, so no separate web test is added.
- Frozen down outputs that change because of Tasks 2–3 are regenerated with `CCEDIT_UPDATE_DOWN=1` and each changed
  file's diff is checked by hand against the spec and named in the task report.

---

### Task 0: Vendor the spec, data-driven suites, retire the golden lift comparison

**Goal:** `pnpm vendor-specs` copies schemas v1–v4, `fixtures/` and the licence; three spec suites run every fixture
with today's failures listed as expected; the chatbot lift comparison is gone and the down test is frozen.

**Files:**
- Create: `tools/vendor-specs.mjs` (from `tools/vendor-schemas.mjs`, which is deleted)
- Create: `schemas/v1/`, `schemas/v2/`, `schemas/v3/`, `schemas/v3.1/`, `schemas/v4/` (vendored), `schemas/LICENSE`,
  `fixtures/spec/` (vendored, with `LICENSE` and `SOURCE.md`)
- Delete: `schemas/card.schema.json`, `schemas/lorebook.schema.json` (moved under `schemas/v4/`)
- Create: `packages/core/test/helpers/spec-fixtures.ts`, `packages/core/test/spec-convert.test.ts`,
  `packages/core/test/spec-validate.test.ts`, `packages/core/test/spec-containers.test.ts`,
  `packages/core/test/fingerprint.test.ts`
- Modify: `packages/core/test/golden-down.test.ts` (frozen), `fixtures/golden/expected/*.v31.json` (rewritten as
  ccedit's current output), `fixtures/golden/DIFFERENCES.md` → `fixtures/golden/README.md`
- Delete: `packages/core/test/golden.test.ts`, `tools/golden/`, `fixtures/golden/MANIFEST.json`
- Modify: `package.json` (scripts `vendor-specs`, drop `golden`, `vendor-schemas`)

**Acceptance Criteria:**
- [ ] `node tools/vendor-specs.mjs --specs ../character-card-specs` from the main checkout reproduces the committed
      files byte for byte (re-running gives no git diff); `schemas/SOURCE.md` and `fixtures/spec/SOURCE.md` name `21e7efe`.
- [ ] The generated validators are unchanged apart from the header comment (they still build from `schemas/v4/`).
- [ ] `spec-convert.test.ts` has one test per case directory (39); `spec-validate.test.ts` one per file in `valid/`
      and `invalid/` (`.expect.json` excluded); `spec-containers.test.ts` one per `containers/*.expect.json`.
- [ ] Each suite's expected-failure list names exactly the cases failing today; listed cases run as `test.fails`
      (so a case that starts passing makes the suite fail until it is removed from the list).
- [ ] `pnpm test` passes; `golden-down.test.ts` compares `v4AsV3(liftJson(input, { appendixF: false }))` (renamed to
      `extras: false` in Task 1) to the frozen file with no transform; `CCEDIT_UPDATE_DOWN=1` rewrites the frozen files.

**Verify:** `pnpm vendor-specs --specs ../character-card-specs` then `git status --short schemas fixtures` → nothing;
`pnpm test` → all pass.

**Steps:**

- [ ] **Step 1: Write `tools/vendor-specs.mjs`.** Same lookup as today (`--specs <dir>` | positional |
  `CCEDIT_SPECS` | `../character-card-specs`). It:
  1. deletes and re-creates `schemas/v1 … schemas/v4` and `fixtures/spec/`, copying `<specs>/schemas/<v>/*.json` and
     `<specs>/fixtures/**` recursively (skip `__pycache__`);
  2. copies `<specs>/LICENSE` to `schemas/LICENSE` and `fixtures/spec/LICENSE`;
  3. writes `schemas/SOURCE.md` and `fixtures/spec/SOURCE.md`:
     `# Source\n\nCopied from \`<schemas|fixtures>/\` in the character-card-specs repository at commit \`<sha>\` by \`pnpm vendor-specs\`. MIT (LICENSE here). Do not edit by hand; run the script again.\n`;
  4. generates `schemas.generated.ts` and `validators.generated.ts` exactly as `vendor-schemas.mjs` does today, reading
     `schemas/v4/card.schema.json` and `schemas/v4/lorebook.schema.json` (ids unchanged:
     `https://ccedit.invalid/schemas/v4/card.schema.json`, `…/lorebook.schema.json`).
  Run it from the worktree with `--specs /home/ramccor/repos/character-card-specs`.

- [ ] **Step 2: `packages/core/test/helpers/spec-fixtures.ts`.**

```ts
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const SPEC = fileURLToPath(new URL("../../../../fixtures/spec/", import.meta.url));
export const SCHEMAS = fileURLToPath(new URL("../../../../schemas/", import.meta.url));
export const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
export const dirs = (path: string): string[] =>
  readdirSync(path, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort();

export interface ConvertCase { name: string; input: unknown; expected: unknown; losses: unknown; tolerated: boolean }
export function convertCases(): ConvertCase[] {
  const root = join(SPEC, "convert");
  return dirs(root).map((name) => ({
    name,
    input: readJson(join(root, name, "input.json")),
    expected: readJson(join(root, name, "expected.json")),
    losses: readJson(join(root, name, "losses.json")),
    tolerated: existsSync(join(root, name, "input-tolerated.md")),
  }));
}

export interface ValidityCase { version: string; file: string; valid: boolean; doc: unknown; readerAccepts: boolean }
export function validityCases(): ValidityCase[] {
  const out: ValidityCase[] = [];
  for (const valid of [true, false]) {
    const root = join(SPEC, valid ? "valid" : "invalid");
    for (const version of dirs(root)) {
      for (const file of readdirSync(join(root, version)).filter((f) => f.endsWith(".json") && !f.endsWith(".expect.json")).sort()) {
        const expectPath = join(root, version, file.replace(/\.json$/, ".expect.json"));
        const readerAccepts = !valid && existsSync(expectPath) && (readJson(expectPath) as { reader_accepts?: boolean }).reader_accepts === true;
        out.push({ version, file, valid, doc: readJson(join(root, version, file)), readerAccepts });
      }
    }
  }
  return out;
}

export interface ContainerCase { name: string; bytes: Uint8Array; file: string; reads: string | null; via: string | null; cards: Record<string, unknown>; basis: string }
export function containerCases(): ContainerCase[] {
  const root = join(SPEC, "containers");
  return readdirSync(root).filter((f) => f.endsWith(".expect.json")).sort().map((f) => {
    const name = f.replace(/\.expect\.json$/, "");
    const file = readdirSync(root).find((g) => g.startsWith(`${name}.`) && !g.endsWith(".json"))!;
    const exp = readJson(join(root, f)) as { reads: string | null; via: string | null; basis: string };
    const recipe = readJson(join(root, "sources", `${name}.json`)) as { cards: Record<string, unknown> };
    return { name, file, bytes: new Uint8Array(readFileSync(join(root, file))), reads: exp.reads, via: exp.via, cards: recipe.cards, basis: exp.basis };
  });
}
```

- [ ] **Step 3: `spec-convert.test.ts`.** For each case: `appd-*` cases are skipped in this task with
  `test.skip` and the note "appendixD lands in Task 1"; every other case lifts with
  `liftJson(c.input, { appendixF: false })` and asserts `withoutOwn(doc)` `toStrictEqual(c.expected)`. (Loss reports
  join in Task 1.) Keep the failing ones in `const KNOWN_OUTPUT_FAILURES = new Set([...])`, run via
  `(KNOWN_OUTPUT_FAILURES.has(c.name) ? test.fails : test)(c.name, …)`. Today's list (from the design probe; confirm
  by running): `entry-decorator-run, entry-end-priority, entry-ids, entry-locales, entry-position,
  entry-regex-plain-keys, entry-selective-author-lines, entry-selective-logic, entry-st-author-wins, entry-st-settings,
  lorebook-v3-file, st-shaped-card, v31-depth-prompt-fraction, v31-depth-prompt-negative, v31-nulls-in-keys,
  v31-pov-tags-without-user-pov, v31-talkativeness-clamp`.

- [ ] **Step 4: `spec-validate.test.ts`.** For `version` `v4` / `v4-lorebook`: valid → `validate(doc, kind)` has no
  `error` diagnostic from the schema (rule id of schema diagnostics: read `validate/schema.ts`); invalid → at least
  one. For every invalid file with `readerAccepts`: `liftJson(doc)` does not throw. For every valid file of `v1`, `v2`,
  `v3`, `v3-lorebook`, `v3.1`: `liftJson(doc)` does not throw. Expected-failure list `KNOWN_VALIDITY_FAILURES` (keys
  `version/file`) holds whatever fails today.

- [ ] **Step 5: `spec-containers.test.ts`.** For each case: `liftFile(bytes, file)`; when `reads` is null, expect the
  read to throw a ReadError (or yield no card); otherwise `withoutOwn(lift.doc)` equals
  `withoutOwn(liftJson(cards[reads]).doc)`. `via` is checked through the report: the `container` step's records
  (read `lift/file.ts` / `container/unpack.ts` for how the chosen chunk is reported; if the chunk keyword is not
  reported anywhere, assert only the card and note it in the report). Expected-failure list `KNOWN_CONTAINER_FAILURES`.

- [ ] **Step 6: Retire the lift comparison and freeze the down test.**
  - Move the fingerprint loop of `golden.test.ts` into `fingerprint.test.ts` unchanged; delete `golden.test.ts`.
  - In `golden-down.test.ts`, delete `asTs` and its constants; compare
    `withoutOwn(v4AsV3(liftJson(input, { appendixF: false }).doc, "card").doc)` to `read(\`expected/${name}.v31.json\`)`.
    When `process.env.CCEDIT_UPDATE_DOWN === "1"`, write the actual value (`JSON.stringify(v, null, 2) + "\n"`)
    instead of asserting. Run once with it set; the rewritten files must equal `asTs(expected)` of before (they are
    today's passing output); confirm with `git diff --stat` that only formatting or nothing changed, and say so.
  - Delete `tools/golden/`, `fixtures/golden/MANIFEST.json`, the `golden` script; rename `DIFFERENCES.md` to
    `README.md` and rewrite it: what the corpus is (ccedit's own inputs; `expected/*.v31.json` frozen ccedit V3.1
    output; `expected/*.v4.json` frozen V4 documents used by `validators.test.ts`), how to regenerate the frozen down
    files, and the down-conversion items 5–8 kept as "what ccedit's V3.1 export does" notes.

- [ ] **Step 7: Run and commit.** `pnpm typecheck`; `pnpm test` (all green with the lists). Commit:
  `git add -A schemas fixtures tools packages/core/test package.json` then
  `git commit -m "test: vendor character-card-specs schemas and fixtures; spec suites with known failures; golden lift comparison retired"`.

```json:metadata
{"files": ["tools/vendor-specs.mjs", "schemas/", "fixtures/spec/", "packages/core/test/helpers/spec-fixtures.ts", "packages/core/test/spec-convert.test.ts", "packages/core/test/spec-validate.test.ts", "packages/core/test/spec-containers.test.ts", "packages/core/test/fingerprint.test.ts", "packages/core/test/golden-down.test.ts", "fixtures/golden/README.md", "package.json"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["vendor-specs reproduces committed files; SOURCE.md names 21e7efe", "generated validators unchanged but header", "one test per fixture in three suites", "expected-failure lists exact, run as test.fails", "pnpm test green; golden-down frozen with CCEDIT_UPDATE_DOWN"], "modelTier": "standard"}
```

---

### Task 1: `extras`, `appendixD`, and the `specLosses` stream

**Goal:** `liftJson(json, { extras: false })` is the spec's base path; `appendixD(input)` returns the V3 card;
reports carry `specLosses`; the convert suite also compares loss reports.

**Files:**
- Modify: `packages/core/src/model.ts` (`SpecLoss`, `UpgradeReport.specLosses`)
- Modify: `packages/core/src/recorder.ts` (`specLoss()`, `sortedSpecLosses()`)
- Modify: `packages/core/src/lift/lift.ts` (`extras` replaces `appendixF`; macro tidy and pov behind it; `appendixD`
  exported and used)
- Modify: `packages/core/src/lift/card.ts` (extract Appendix D: V1 → V3 and V2 → V3 into `appendixD`), `lift/pov.ts`
- Modify: every caller of `appendixF:` (tests listed by `grep -rln appendixF packages apps`)
- Modify: `packages/core/src/index.ts` (export `appendixD`, `SpecLoss`)
- Test: `packages/core/test/spec-convert.test.ts`, `packages/core/test/extras.test.ts` (new)

**Acceptance Criteria:**
- [ ] `LiftOptions.extras?: boolean` (default true) replaces `appendixF`; `extras: false` skips Appendix F entries and
      card steps, the point-of-view reading (`lift/pov.ts`) and both macro-tidy passes. No `appendixF` remains in
      `packages/` or `apps/`.
- [ ] `appendixD(json: unknown): { doc: JsonObject; report: UpgradeReport }` returns a V1/V2 card as the V3 card
      Appendix D describes (`chara_card_v3`, `"3.0"`); the lift uses it for V1/V2 input. The 4 `appd-*` cases' outputs
      pass (they are run with `appendixD`, not skipped).
- [ ] `UpgradeReport.specLosses: SpecLoss[]` exists on every report (empty when nothing is lost), sorted and
      de-duplicated as the Global Constraints say. Appendix D's own losses (a V1 card's other top-level fields:
      `dropped`, `Appendix D`) are recorded.
- [ ] The convert suite asserts `report.specLosses` `toStrictEqual(c.losses)` in a second test per case, with its own
      `KNOWN_LOSS_FAILURES` list (exactly today's failures).
- [ ] `extras.test.ts`: a V3 card with a `male pov` tag and no `user_pov` gives a pov judgement by default and none
      with `extras: false`; a SillyTavern entry with `extensions.delay` gives its Appendix F judgement by default and
      none with `extras: false`; `{{User}}` is tidied by default and left with `extras: false`.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/spec-convert.test.ts test/extras.test.ts` → pass (known
failures as `test.fails`); `pnpm test` → pass.

**Steps:**

- [ ] **Step 1: Types and recorder.**

```ts
// model.ts
/** One entry of the spec's loss report (character-card-specs fixtures/README.md): a pointer into the INPUT. */
export interface SpecLoss { pointer: string; kind: "dropped" | "kept" | "changed"; rule: string }
export interface UpgradeReport { form: SourceForm; specVersion: [number, number] | null; changes: Change[]; specLosses: SpecLoss[] }

// recorder.ts, inside Recorder
readonly #specLosses: SpecLoss[] = [];
/** A spec-shaped loss, recorded where the step decides (phase 10 §2.3). `pointer` is into the source document. */
specLoss(pointer: string, kind: SpecLoss["kind"], rule: string): void {
  this.#specLosses.push({ pointer, kind, rule });
}
/** Sorted by pointer (plain string order), duplicates removed. */
sortedSpecLosses(): SpecLoss[] {
  const seen = new Set<string>();
  return this.#specLosses
    .filter((l) => { const k = `${l.pointer}\u0000${l.kind}\u0000${l.rule}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => (a.pointer < b.pointer ? -1 : a.pointer > b.pointer ? 1 : 0));
}
```

  Every place that builds an `UpgradeReport` (`grep -rn "changes: rec.changes" packages/core/src`) adds
  `specLosses: rec.sortedSpecLosses()`. Pointers come from the SOURCE: steps receive or build source pointers
  (`pointer()` from `json.ts`); for a first-step form (World Info, Agnai, …) the pointer is into the form the steps
  read; that is fine (no spec case covers them).

- [ ] **Step 2: Failing tests.** Add the loss comparison to `spec-convert.test.ts`, un-skip the `appd-*` cases (run
  via `appendixD`), and write `extras.test.ts`. Run; record the failures.

- [ ] **Step 3: `extras`.** In `lift.ts` replace each `options.appendixF !== false` with `options.extras !== false`;
  put both `tidyDocMacros(...)` and `tidyBrokenMacros(...)` under it; pass `extras` into `v3AsV4` (or read it there)
  so the pov reading in `card.ts` (around lines 306–315) runs only when extras are on. Update every caller and test
  using `appendixF`.

- [ ] **Step 4: `appendixD`.** Move the V1 → V3 (`v1AsV3`) and V2 → V3 handling into
  `export function appendixD(json: unknown): { doc: JsonObject; report: UpgradeReport }` in `lift/card.ts` (or a new
  `lift/appendix-d.ts`), following spec Appendix D: label `chara_card_v3` / `"3.0"`, the V1 six fields into `data`,
  defaults for the other required fields, `group_only_greetings: []`; a V2 lorebook's entries keep `selective`,
  `secondary_keys` and `position` as fields (`appd-v2-card`); `<BOT>`/`<USER>` stay (§13.2 step 7 replaces them, not
  Appendix D). The lift calls it first for `v1` and `v2` and continues with V3 → V4 on its output. Record spec losses
  for a V1 card's other top-level fields (`dropped`, `Appendix D`), as `appd-v1-with-data`'s `losses.json` shows.

- [ ] **Step 5: Run, shrink lists, commit.** Remove from each list every case that now passes; `pnpm typecheck`;
  `pnpm test`. Commit: `feat(core): extras option, appendixD, spec-shaped loss records`.

```json:metadata
{"files": ["packages/core/src/model.ts", "packages/core/src/recorder.ts", "packages/core/src/lift/lift.ts", "packages/core/src/lift/card.ts", "packages/core/src/lift/pov.ts", "packages/core/src/index.ts", "packages/core/test/spec-convert.test.ts", "packages/core/test/extras.test.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["extras replaces appendixF and gates Appendix F, pov and macro tidy", "appendixD exported; appd-* outputs pass", "specLosses on every report, sorted, de-duplicated; Appendix D losses recorded", "convert suite compares losses with KNOWN_LOSS_FAILURES", "extras.test covers default on / false off"], "modelTier": "standard"}
```

---

### Task 2: §13.4, the nine entry steps

**Goal:** Lorebook entry conversion follows spec §13.4 steps 1–9 exactly, including step 6 in the base path, with
its spec losses; every `entry-*`, `lorebook-v3-file` and `st-shaped-card` case passes output and losses.

**Files:**
- Modify: `packages/core/src/lift/entry.ts` (steps 2–9 in spec order), `packages/core/src/lift/book.ts` (step 2 ids),
  `packages/core/src/decorators.ts` (`joinContent`: step 8)
- Modify: `packages/core/src/lift/appendix-f-entries.ts` (remove what step 6 now covers; what remains stays a
  judgement under `extras`)
- Modify: `packages/core/test/appendix-f-entries.test.ts` and other unit tests asserting the old behaviour
- Modify: `fixtures/golden/expected/*.v31.json` only via `CCEDIT_UPDATE_DOWN=1`, hand-checked
- Test: `packages/core/test/spec-convert.test.ts`, `packages/core/test/entry-steps.test.ts` (new)

**Acceptance Criteria:**
- [ ] Cases `entry-decorator-run, entry-end-priority, entry-ids, entry-locales, entry-position,
      entry-regex-plain-keys, entry-selective-author-lines, entry-selective-logic, entry-st-author-wins,
      entry-st-settings, lorebook-v3-file, st-shaped-card` pass output AND losses (removed from both lists).
- [ ] `entry-steps.test.ts` has one focused test per step 2–9 with a hand-written entry, asserting content, fields
      and `specLosses`, each naming its spec sentence in the test title.
- [ ] With extras on (default), SillyTavern depth/role/probability/match settings are `mechanical` changes (step 6),
      not judgements; the remaining Appendix F readings are still judgements (shown by an updated
      `appendix-f-entries.test.ts`).
- [ ] `specRef`s in entry changes use the current step numbers (`§13.4 step 5` for second keys).
- [ ] Every frozen down file that changed is named in the task report with a one-line reason tied to a step.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/spec-convert.test.ts test/entry-steps.test.ts test/appendix-f-entries.test.ts` → pass; `pnpm test` → pass.

**Steps:**

- [ ] **Step 1: Read the authority.** Read spec `specs/v4/SPEC.md` §13.4 (vendored copy is not included; read it at
  `/home/ramccor/repos/character-card-specs/specs/v4/SPEC.md`, read only), the 12 cases' `README.md` and
  `losses.json` under `fixtures/spec/convert/`, and `fixtures/spec/README.md` "Conversion cases". The case READMEs
  list the steps each applies, in order.

- [ ] **Step 2: Failing focused tests** in `entry-steps.test.ts`, one per step, each lifting
  `{ spec: "chara_card_v3", spec_version: "3.0", data: { name: "C", …required fields…, character_book: { entries: [E] } } }`
  with `extras: false` and asserting the converted entry and `specLosses`. The behaviours (from the design, spec §2.2):
  - step 2: an entry without a usable id gets the first whole number not already used, counting up from its index;
  - step 3: `@@position` from `extensions.position`/`position`, not when the content already has `@@depth` or
    `@@end`, not for `extensions.position` 4;
  - step 4: `use_regex` true but a counted key not `/pattern/flags` → `use_regex: false`, each regex-shaped key
    reported `changed` `§13.4 step 4` (exact pointers as `entry-regex-plain-keys/losses.json`);
  - step 5: `selectiveLogic` 0 → `@@additional_keys`, 1 → `@@exclude_keys_all`, 2 → `@@exclude_keys`, 3 → one
    `@@additional_keys` line per key; other values read as absent; merges into an author's `@@exclude_keys`; an
    author's `@@exclude_keys_all` wins; dropped second keys reported `dropped` `§13.4 step 5`;
  - step 6: `extensions.position` 4 with `depth`/`role` → `@@depth`/`@@role` (depth rounded down; out-of-range role
    adds nothing); `probability` → `@@probability`; `match_whole_words` → `@@match_*` (the exact line forms are in
    `entry-st-settings/expected.json`); the author's own placement line wins → the setting reported `kept`
    `§13.4 step 6`; settings with no V4 form (`extensions.position` 2, 3, 5, 6, 7; `delay`, `exclude_recursion`,
    `prevent_recursion`) stay in `extensions`, reported `kept` `§13.4 step 6`;
  - step 7: a translation's second keys dropped under logic 1–3, reported `dropped` `§13.4 step 7`;
  - step 8: text after the last decorator line kept exactly (no blank line added);
  - step 9: `@@depth` and `@@end` together: the later decides, as `entry-end-priority/expected.json` shows.

- [ ] **Step 3: Implement** in `entry.ts` as one function per step called in spec order, each taking the entry being
  built, the source entry, the source pointer, and the recorder (mechanical `rec.add` as today with `specRef:
  "§13.4 step N"`, plus `rec.specLoss(...)`); ids in `book.ts`; `joinContent` in `decorators.ts`; move step 6 out of
  `appendix-f-entries.ts` (keep `keepOriginal` for anything dropped).

- [ ] **Step 4: Update old tests.** Each assertion of old behaviour (blank line, `"entry-N"`, step-6 judgements,
  `§13.4 step 4` for second keys) is changed to the spec's; list each changed test in the report with the spec
  sentence that decides it. Regenerate frozen down files with `CCEDIT_UPDATE_DOWN=1 pnpm --filter @ccedit/core exec
  vitest run test/golden-down.test.ts` and review `git diff fixtures/golden/expected`.

- [ ] **Step 5: Shrink lists, run, commit.** `pnpm typecheck`; `pnpm test`. Commit:
  `feat(core): §13.4 entry conversion follows the spec's nine steps, with spec losses`.

```json:metadata
{"files": ["packages/core/src/lift/entry.ts", "packages/core/src/lift/book.ts", "packages/core/src/decorators.ts", "packages/core/src/lift/appendix-f-entries.ts", "packages/core/test/entry-steps.test.ts", "packages/core/test/spec-convert.test.ts", "packages/core/test/appendix-f-entries.test.ts", "fixtures/golden/expected/"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["12 entry/lorebook/st cases pass output and losses", "entry-steps.test one test per step 2-9", "step 6 mechanical by default; rest of Appendix F still judgements", "specRefs use current step numbers", "changed frozen down files named with reasons"], "modelTier": "frontier"}
```

---

### Task 3: §13.2 / §13.3 card fields and Appendix D `use_regex`

**Goal:** Nulls read as absent, `talkativeness` clamped, `depth_prompt.depth` rounded down, V2 `use_regex` default
as Appendix D says, with spec losses; every remaining convert case passes output and losses.

**Files:**
- Modify: `packages/core/src/lift/card.ts`, Appendix D function from Task 1
- Test: `packages/core/test/spec-convert.test.ts`, `packages/core/test/card-fields.test.ts` (new)
- Modify: frozen down files via `CCEDIT_UPDATE_DOWN=1`, hand-checked

**Acceptance Criteria:**
- [ ] Both `KNOWN_OUTPUT_FAILURES` and `KNOWN_LOSS_FAILURES` in `spec-convert.test.ts` are empty and removed.
- [ ] `card-fields.test.ts`: `talkativeness` 1.5 → 1 and -0.5 → 0 (no spec loss: "made valid" is not listed);
      `depth_prompt.depth` 2.7 → 2 reported `changed` per `v31-depth-prompt-fraction/losses.json`, -2 → 0 per its
      case; a null `depth_prompt.prompt` → `""`; a V2 entry with `use_regex` present keeps it, one without gets
      `false`.
- [ ] `v31-pov-tags-without-user-pov` passes with `extras: false` and still gives the pov judgement by default.

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/spec-convert.test.ts test/card-fields.test.ts` → pass;
`pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Read spec §13.2, §13.3 (table and paragraph after it) and Appendix D, and the six `v31-*` and
  `appd-v2-use-regex-kept` cases.
- [ ] **Step 2:** Failing tests in `card-fields.test.ts` as the criteria list.
- [ ] **Step 3:** Implement in `card.ts` (after the V4_STANDARD loop, around line 255, and the talkativeness block
  around 283–291) and in the Appendix D function. Record spec losses only where the case `losses.json` lists them.
- [ ] **Step 4:** Regenerate and review frozen down files as in Task 2 Step 4; `pnpm typecheck`; `pnpm test`.
  Commit: `feat(core): §13.2/§13.3 nulls, clamps and rounding; Appendix D use_regex default`.

```json:metadata
{"files": ["packages/core/src/lift/card.ts", "packages/core/test/card-fields.test.ts", "packages/core/test/spec-convert.test.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["convert known-failure lists empty and removed", "card-fields.test covers clamp, rounding, null default, use_regex", "pov case passes base path, judgement by default"], "modelTier": "standard"}
```

---

### Task 4: Validation, containers, and the PNG writer

**Goal:** Every validity and container case passes, and a written V4 PNG never holds two chunks of one kind.

**Files:**
- Modify: as the failures require (likely `packages/core/src/validate/*`, `packages/core/src/container/unpack.ts`,
  `packages/core/src/write/*`)
- Test: `packages/core/test/spec-validate.test.ts`, `packages/core/test/spec-containers.test.ts`,
  `packages/core/test/png-single-chunks.test.ts` (new)

**Acceptance Criteria:**
- [ ] `KNOWN_VALIDITY_FAILURES` and `KNOWN_CONTAINER_FAILURES` are empty and removed.
- [ ] `png-single-chunks.test.ts`: lifting the vendored `png-two-ccv3.png` and `png-two-chara.png` and writing PNG
      (default target and `v4+v31`) gives output whose `readChunks` has at most one chunk per keyword among `chara`,
      `ccv3`, `ccv4` (assert by counting).
- [ ] Any validator change keeps `validators.test.ts` passing (the generated validators come only from the
      vendored schemas; do not hand-edit them).

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/spec-validate.test.ts test/spec-containers.test.ts test/png-single-chunks.test.ts` → pass; `pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Run the two suites; for each listed failure write one line in the report: case, cause, file.
- [ ] **Step 2:** Write `png-single-chunks.test.ts` (failing if the writer duplicates).
- [ ] **Step 3:** Fix each cause. If a validity failure is a schema behaviour ccedit cannot change (the vendored
  schema decides), stop and report it (NEEDS_CONTEXT) instead of special-casing the test.
- [ ] **Step 4:** Remove the lists; `pnpm typecheck`; `pnpm test`. Commit:
  `fix(core): spec validity and container cases pass; PNG output holds one chunk per kind`.

```json:metadata
{"files": ["packages/core/test/spec-validate.test.ts", "packages/core/test/spec-containers.test.ts", "packages/core/test/png-single-chunks.test.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["validity and container known-failure lists empty and removed", "PNG writer test counts at most one chunk per keyword", "validators.test still passes"], "modelTier": "standard"}
```

---

### Task 5: V3 / 3.1 export against the spec's schemas

**Goal:** `v4AsV3` output for every valid V4 fixture and every conversion case's V4 output passes the V3 or 3.1
schema chosen by its `spec_version`.

**Files:**
- Create: `packages/core/test/export-schemas.test.ts`
- Modify: `packages/core/src/down/down.ts` as failures require

**Acceptance Criteria:**
- [ ] The test compiles `schemas/v3/card.schema.json` and `schemas/v3.1/card.schema.json` with Ajv 2020
      (`strict: false`, `allErrors: true`) and checks `v4AsV3(doc, "card").doc` for each valid `v4` fixture and each
      convert case whose `expected.json` is a V4 card; `"3.0"` → V3 schema, `"3.1"` → 3.1 schema. Lorebooks:
      `v4-lorebook` valid fixtures through `v4AsV3(doc, "lorebook")` against `schemas/v3/lorebook.schema.json`.
- [ ] All pass with no expected-failure list; any `down.ts` change is named in the report with the schema rule.
- [ ] Frozen down files still pass (regenerate only if `down.ts` changed, hand-checked).

**Verify:** `pnpm --filter @ccedit/core exec vitest run test/export-schemas.test.ts test/golden-down.test.ts` → pass;
`pnpm test` → pass.

**Steps:**

- [ ] **Step 1:** Write the test; run; list failures.
- [ ] **Step 2:** Fix `down.ts` per failure (the schemas describe what a writer writes: required fields,
  `spec_version` values, types).
- [ ] **Step 3:** `pnpm typecheck`; `pnpm test`. Commit: `test(core): V3/3.1 export checked against the spec's schemas`.

```json:metadata
{"files": ["packages/core/test/export-schemas.test.ts", "packages/core/src/down/down.ts"], "verifyCommand": "pnpm typecheck && pnpm test", "acceptanceCriteria": ["export-schemas.test checks cards and lorebooks against V3/3.1 schemas by spec_version", "all pass, no known-failure list", "golden-down still passes"], "modelTier": "standard"}
```

---

### Task 6: `upgrade --loss-report`, docs, final verification

**Goal:** The CLI writes spec loss reports; the docs describe the spec reference, the base path and the extras; the
release check passes.

**Files:**
- Modify: CLI argument parsing and the upgrade command (`packages/cli/src/args.ts`, the upgrade implementation it
  calls), `packages/cli/README.md` if it lists flags
- Test: `packages/cli/test/loss-report.test.ts` (new)
- Create: `docs/BEYOND-SPEC.md`
- Modify: `README.md`, `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (§13 phase 10 entry;
  §13.4 step list → pointer to spec §13.4), `docs/superpowers/specs/2026-11-24-ccedit-phase10-design.md` (append §6
  "Plan rulings" with this plan's rulings)

**Acceptance Criteria:**
- [ ] `ccedit upgrade in.json -o out --loss-report losses.json` writes `report.specLosses` as
      `JSON.stringify(x, null, 2) + "\n"`; with several inputs `--loss-report` names a folder and each report is
      `<output file stem>.losses.json` in it. The written file for `fixtures/spec/convert/entry-selective-logic/input.json`
      equals that case's `losses.json`.
- [ ] Without `--loss-report` nothing extra is written; `--help` lists the flag.
- [ ] A CLI test shows the extras are on: `ccedit upgrade` of a V3 card with a `male pov` tag and no `user_pov`
      under the default `--guesses fail` skips it with exit 2 and names the point-of-view judgement.
- [ ] `docs/BEYOND-SPEC.md` lists: the extras (remaining Appendix F judgements, point-of-view reading, macro tidy)
      with `extras: false` as the way to turn them off in the core; `extensions.ccedit`; the stricter parsing
      (`talkativeness` `"1_000"`, `@@priority` with non-ASCII digits).
- [ ] README: `--loss-report`, `pnpm vendor-specs` (replacing `vendor-schemas` and `golden` in Maintenance), the spec
      suites, the frozen `fixtures/golden` corpus. No README line over 120 characters (`readme.test`).
- [ ] `CI=1 pnpm release-check` passes.

**Verify:** `CI=1 pnpm release-check` → exit 0.

**Steps:**

- [ ] **Step 1:** Failing `loss-report.test.ts` (single input; two inputs into a folder; the `entry-selective-logic`
  equality; no flag → no file).
- [ ] **Step 2:** Implement the flag (string option, upgrade only; validate that the target is writable as today's
  `-o` is).
- [ ] **Step 3:** Docs as the criteria list.
- [ ] **Step 4:** `pnpm typecheck`; `pnpm test`; `CI=1 pnpm release-check`. Commit:
  `feat(cli): upgrade --loss-report; docs for the spec reference and ccedit's extras`.

```json:metadata
{"files": ["packages/cli/src/args.ts", "packages/cli/test/loss-report.test.ts", "docs/BEYOND-SPEC.md", "README.md", "docs/superpowers/specs/2026-11-22-character-card-editor-design.md", "docs/superpowers/specs/2026-11-24-ccedit-phase10-design.md"], "verifyCommand": "CI=1 pnpm release-check", "acceptanceCriteria": ["--loss-report writes specLosses; folder for several inputs; equals entry-selective-logic losses.json", "no flag no file; --help lists it", "BEYOND-SPEC.md lists extras, extensions.ccedit, stricter parsing", "README updated, lines <=120", "release-check passes"], "modelTier": "standard"}
```
