# Character Card Editor, phase 10: conform to character-card-specs

Status: design, approved section by section on 2026-11-24.
Parent specs: `2026-11-22-character-card-editor-design.md` ("main §") and the phase 2–9 specs. Everything there still
holds unless this document changes it.

## 1. Goal and scope

ccedit's core follows character-card-specs (`../character-card-specs`, commit `6574236`; "spec §" below means its
`specs/v4/SPEC.md`), and that repository's `fixtures/` are the test of it.

*The spec moved during the phase.* Planning began at `21e7efe`; the phase's own work (Task 2, on the way) re-vendored at
`6574236`, which adds the cases `entry-probability-below-zero`, `entry-null-key-pointers` and
`v31-genders-without-tags`. Every doc and `SOURCE.md` names `6574236`.

**User decisions (2026-11-24):**
- The spec fixtures are the only reference. The chatbot comparison (`card_v4.py`, `pnpm golden`) is retired.
- ccedit conforms its own core now. The character-card-specs TypeScript reference library (announced, not yet
  written) may later be added as a test-only cross-check; it is not adopted.
- Loss reports match the spec's `losses.json` exactly, through a public part of ccedit's report, and the CLI can
  write them.

**Evidence (probe, 2026-11-24).** With Appendix F off, ccedit's lift matches 19 of the 39 conversion cases. Of the 20
others, 16 are rule differences (ccedit's `lift/entry.ts` follows an older §13.4 with fewer steps; one bug, a blank
line always added after the decorator run, breaks about 12), 3 are Appendix D–only cases whose output is V3, and 1 is
an optional reading ccedit adds (point-of-view tags).

**In scope:** conversion (§2), loss reports (§2.3), validation, containers and the V3/3.1 export against the spec's
schemas (§3), retiring the chatbot reference (§3.3), docs (§3.4).

**Out of scope:** the `formats/` pages; changing V4→V3 export to a spec (the spec has no export cases yet); adopting
the reference library.

**Binding rules carried over unchanged:** originals are never overwritten; nothing is lost silently (what a step
drops is still kept under `extensions.ccedit`); no network; core purity; the phase 2 editing rules.

## 2. The converter

### 2.1 Base path and extras

The spec's conversion cases follow its base path. ccedit adds three readings the spec permits (MAY) and the base
path leaves out:

- the Appendix F steps that remain judgements after §2.2 (whatever of `lift/appendix-f-entries.ts` §13.4 step 6
  does not now cover);
- reading point-of-view tags into a new `user_pov` (spec §13.3; `lift/pov.ts`), a judgement;
- macro tidy (phase 9).

`LiftOptions` gets `extras?: boolean` (default `true`), replacing `appendixF`. `extras: false` turns all three off.
The web app and the CLI keep the default; the spec tests use `false`.

### 2.2 Rule changes

All are `mechanical` changes recorded as today, with `specRef` naming the current section and step.

**§13.4, lorebook entries (V3 → V4), the nine steps in order** (`lift/entry.ts`, `lift/book.ts`, `decorators.ts`):

1. As today.
2. An entry with no usable `id` gets the first whole number not already used, counting up from its index (the spec
   case `entry-ids`: 2 and 3, not `"entry-2"`).
3. `@@position` from `extensions.position` / `position`, not added when the content already has `@@depth` or `@@end`,
   and not for `extensions.position` 4 (step 6 places it).
4. New: `use_regex` becomes `false` when any counted key is not of the form `/pattern/flags`; each such key is then
   plain text (reported `changed`).
5. `selective` / `selectiveLogic` and `secondary_keys` as the spec's table: 0 → `@@additional_keys`, 1 →
   `@@exclude_keys_all`, 2 → `@@exclude_keys`, 3 → one `@@additional_keys` line per key; other values read as absent.
   An author's own `@@exclude_keys` line merges with the converted keys; an author's own `@@exclude_keys_all` wins.
6. SillyTavern's settings move from Appendix F into the base path: `extensions.position` 4 with `depth`/`role` →
   `@@depth`/`@@role`; `probability` → `@@probability`; `match_whole_words` → `@@match_*`. A depth that is not a whole
   number is rounded down; a role outside the valid range adds nothing. An author's own placement line wins, and
   the setting is then reported `kept`. Settings with no V4 form (`extensions.position` 2, 3, 5, 6, 7; `delay`,
   `exclude_recursion`, `prevent_recursion`) stay in `extensions`, reported `kept`.
7. A translation's second keys are dropped under logic 1–3 (reported `dropped`).
8. The text after the last decorator line is kept exactly as written: no blank line is added (fixes
   `joinContent`).
9. When an entry has both `@@depth` and `@@end`, the later line decides and the other becomes as the spec says
   (`@@depth 0` where it stands).

**§13.2 / §13.3, card fields** (`lift/card.ts`): a `null` is read as absent before defaults apply
(`depth_prompt.prompt` → `""`); `talkativeness` is clamped to 0..1; `depth_prompt.depth` is rounded down to a whole
number ≥ 0.

**Appendix D** (V1/V2 → V3): a V2 entry gets `use_regex: false` only when it has none. Appendix D becomes its own
exported core function, `appendixD(input) → { doc, report }` (V3 output), which the lift calls as its first step.

### 2.3 Loss reports

Translating ccedit's report after the fact does not work: some spec losses (a rounded depth, a regex key read as
text, a kept SillyTavern setting) have no ccedit record, and ccedit records whole entries where the spec names
fields. So each step records, where it decides, a spec-shaped entry `{ pointer, kind, rule }`: `pointer` into the
INPUT, `kind` `dropped` | `kept` | `changed`, `rule` such as `§13.4 step 5` or `Appendix D`, following the listing
convention in the spec's `fixtures/README.md`.

- `UpgradeReport` gains `specLosses: SpecLoss[]`, sorted by `pointer` (as the spec's files are). ccedit's `changes`
  are unchanged.
- `specLosses` reflects the base path only: the extras record their own changes as today and add no spec loss.
- CLI: `ccedit upgrade --loss-report <file>` writes `specLosses` as JSON (one file per input; with several inputs,
  `<file>` is a folder and each report is named after its output).

## 3. Tests, schemas and docs

### 3.1 Vendoring

`pnpm vendor-schemas` becomes `pnpm vendor-specs` (`tools/vendor-specs.mjs`; same `--specs <dir>`, `CCEDIT_SPECS`,
`../character-card-specs` lookup). It copies:

- every schema, `schemas/v1` … `schemas/v4`, keeping the folder layout (the phase 9 follow-up's flat V4 files move
  to `schemas/v4/`);
- `fixtures/` to `fixtures/spec/`;
- the repository's `LICENSE` (MIT) beside both;

and records the commit in `schemas/SOURCE.md` and `fixtures/spec/SOURCE.md`. Core's generated validators stay V4
only; the V1–3.1 schemas are used in tests (Ajv, already a dev dependency). Tests never read the sibling repo.

### 3.2 Tests (`packages/core/test/`)

- `spec-convert.test.ts`, one test per case: cards with `liftJson(input, { extras: false })`, the `appd-*` cases with
  `appendixD`. Output with every `ccedit` key removed equals `expected.json`; `report.specLosses` equals
  `losses.json`. A case with `input-tolerated.md` is converted all the same.
- `spec-validate.test.ts`: V4 and lorebook-V4 files in `valid/` pass ccedit's validator and those in `invalid/` fail
  it (pass or fail only; message wording is not compared). `reader_accepts: true` files import. Every valid V1–3.1
  file imports with no error.
- `spec-containers.test.ts`: every PNG and CHARX case yields the expected card through the expected chunk (or none),
  `spec`, `inferred` and `convention` cases alike. A writer test: a V4 PNG ccedit writes, including one re-exported
  from a source with two chunks of one kind, holds exactly one chunk of each kind (spec §4.2).
- `export-schemas.test.ts`: ccedit's V3 / 3.1 export (`v4AsV3`) of each valid V4 fixture and of each conversion
  case's V4 output passes the V3 or 3.1 schema, chosen by its `spec_version`.
- Extras on by default: a core test, a CLI test and a web test show that point-of-view tags are still a judgement
  and the remaining Appendix F steps still run in the app and CLI.
- While the work proceeds, cases not yet passing are listed in one expected-failure list in the test file; each task
  removes its cases; the phase ends with the list empty.

### 3.3 Retiring the chatbot reference

- Removed: `pnpm golden`, `tools/golden/`, `packages/core/test/golden.test.ts`, the lift comparison and its
  differences in `fixtures/golden/DIFFERENCES.md`.
- Kept as ccedit's own: `golden-down.test.ts` compares against its current expected files, moved to
  `fixtures/down/`. Files whose V4 input changes under §2.2 are regenerated from ccedit once and checked by hand. Its
  documented intentional differences (`spec_version`, kept keys) move to `fixtures/down/README.md`.
- Existing unit tests that assert old behaviour (the blank line after decorators, `"entry-N"` ids, Appendix F
  judgements now mechanical) are updated, each against the spec text.

### 3.4 Docs

- Main spec: format references point at character-card-specs (done in the phase 9 follow-up); a phase 10 entry in
  §13; §13.4's step list replaced by a pointer to spec §13.4.
- A new `docs/BEYOND-SPEC.md` lists what ccedit does beyond the base path: the extras, `extensions.ccedit`, stricter
  parsing (`talkativeness` `"1_000"`, `@@priority` with non-ASCII digits).
- README: `--loss-report`, `pnpm vendor-specs`, the spec tests, the base path and the extras.

## 4. Order of work

1. Vendoring and the test files, with every failing case in the expected-failure list.
2. `extras: false`, `appendixD`, `specLosses` recording.
3. §13.4 steps 1–9.
4. §13.2 / §13.3 and Appendix D.
5. Containers and the writer check.
6. V3 / 3.1 export against the schemas.
7. Retire golden, `--loss-report`, docs, final verification.

## 5. Open questions

None blocking. When the spec changes, its author's session messages this one; a re-vendor and the spec tests show
what moved.

## 6. Plan rulings

Where the spec left a detail open, the plan ruled (header of `docs/superpowers/plans/2026-11-24-ccedit-phase10.md`):

- `fixtures/golden/` stays where it is as ccedit's own frozen corpus (12 test files read `inputs/`; validators.test
  reads `expected/*.v4.json`). Removed: `tools/golden/`, `pnpm golden`, `MANIFEST.json`, and `golden.test.ts`'s lift
  comparison (its fingerprint check moves to `fingerprint.test.ts`). `golden-down.test.ts` compares against frozen
  ccedit output. §3.3's "move to fixtures/down/" is replaced by this, to avoid touching 12 tests for a rename.
- The golden lift comparison is removed in Task 0 (not last), because Tasks 2-3 change the lift on purpose.
- "Extras on by default" (§3.2) is shown in core (Task 1) and the CLI (Task 6). The web app calls `liftFile` with no
  options, so no separate web test is added.
- Frozen down outputs that change because of Tasks 2-3 are regenerated with `CCEDIT_UPDATE_DOWN=1` and each changed
  file's diff is checked by hand against the spec and named in the task report.

Rulings made during execution:

- Invalid v1-3.1 files with no `reader_accepts` get no test: the plan gives no assertion for them (ccedit validates V4
  only), and "one test per file" means files with an assertion. Cost if wrong: one trivial test per file.
- Frozen v31 files are accepted as the old `asTs` value: the old test passed on that exact value at `ca9252f`, then
  was rewritten from the same output. Cost if wrong: a frozen file hides a pre-existing difference.
- The frozen golden-down file `v3-tags-no-key.v31.json` is regenerated: the frozen down corpus runs the base path
  (`extras: false`), and the spec base path adds no `user_pov` from tags (fixture `v31-pov-tags-without-user-pov`).
  Cost if wrong: the frozen file stops covering the pov-derived `user_pov` export (still covered by extras-on unit
  tests).
- `extras: false` still compares an existing `user_pov` with the tags: that comparison is §13.3 base path (fixtures
  `v31-pov-tags-differ`, `-nonbinary-stays`, `-any-alone`); only reading tags into a missing `user_pov` is the MAY
  extra. Cost if wrong: the base path does one reading too many.
- The re-vendor to character-card-specs `6574236` happened inside Task 2 (`p10-impl-2` was told mid-task);
  `entry-probability-below-zero` and `entry-null-key-pointers` join Task 2, `v31-genders-without-tags` joins Task 3.
  Spec authority moved and the new cases fit the same steps. Cost if wrong: Task 2 grows by two cases.
- `--loss-report` writes `report.specLosses`, which always describes the spec base path (§13) even when extras
  convert more; the README and `docs/BEYOND-SPEC.md` say so in one sentence each. Loss reports stay comparable with
  the spec fixtures and the reference library. Cost if wrong: a user reads `kept` for a setting an accepted extra
  converted.
- `--force` may replace a `--loss-report` (or `--report`) target whose bytes are exactly `[]` or `[]\n`: replacing an
  empty array destroys no data. Every other file that isn't an earlier ccedit output is still refused (`[ ]`, `["a"]`,
  an object, an array of malformed losses). This supersedes the earlier ruling that `[]` is never replaced. Cost if
  wrong: a user's own empty-array file is replaced by a loss report.
