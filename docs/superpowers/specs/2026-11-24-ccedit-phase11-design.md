# Character Card Editor, phase 11: the reference libraries' choices and a cross-check

Status: design, approved section by section on 2026-11-24.
Parent specs: `2026-11-22-character-card-editor-design.md` ("main §") and the phase 2–10 specs. Everything there still
holds unless this document changes it.

## 1. Goal and scope

Where character-card-specs' text and fixtures are silent, ccedit makes the same choices as the reference libraries
(`packages/CHOICES.md` at `7344f8e`), except for a short list of deliberate exceptions (§1.2). A test cross-checks ccedit
against the TypeScript reference library on every input ccedit has, and keeps it there.

**Evidence (comparison, 2026-11-24).** Of CHOICES.md's 71 rows (at 6ccf5b5): 27 the same, 39 different, 2 different
by design, 3 not applicable (the libraries' own API). No row causes a crash or hang in ccedit. The table is the basis
for Tasks 2–4.

**User decisions (2026-11-24):**
- Align all four groups: reading and conversion fixes; opening more files; loss-report detail; deterministic CHARX
  bytes.
- `fixtures/apps/`: World Info and Agnai cases only; no Backyard importer.
- The cross-check uses the TypeScript library, copied into the repo as a test-only build (not the Python library, not
  a sibling-repo script).

**Binding rules carried over unchanged:** originals are never overwritten; nothing is lost silently (anything changed
or dropped is kept under `extensions.ccedit.original`); no network; core purity; `--force` replaces only ccedit's own
earlier outputs; with `extras` on (the default) behaviour changes only where the spec or this document says. With extras on, ccedit's output is schema-valid wherever a repair loses nothing; a card that arrives invalid in other ways keeps its errors, which validation lists.

### 1.1 Work

1. **Vendoring and the cross-check** (§2): `pnpm vendor-specs` takes character-card-specs at `7344f8e` (fixtures,
   schemas, `fixtures/apps/`), and the built TypeScript libraries `packages/ts/core/dist` and
   `packages/ts/app-readers/dist` into `vendor/character-card-specs/`, with the MIT licence. The cross-check test runs
   with every current difference on its known-differences list.
2. **Reading and conversion** (CHOICES rows 27, 29, 37, 41, 43, 45, 56, 57, 59–61, 68):
   - a key counts as `/pattern/flags` only when it matches `^/[\s\S]+/[dgimsuvy]*$` (§13.4 step 4);
   - wrong-typed 3.1 keys (`narration`, `rating`, `license`, `user_pov.genders`, …) are checked, dropped and reported,
     not copied;
   - a translation's second keys are read as step 5 reads them and added to `additional_keys`, also when it has both;
   - non-object locales are copied; unknown locale fields are left alone; `extensions.localizations` keeps keys other
     than `language` and `locales` in place;
   - §13.4 step 7 with an existing top-level `localizations` follows CHOICES ("Step 7, an existing `localizations`"):
     the moved value takes its place, the old one is kept under `extensions.ccedit.original` and reported `dropped`
     when they differ (today a clashing locale's other fields are lost silently);
   - lines of only spaces are text, and only `\r` is removed from run lines;
   - an entry id like `5.5` is floored, not replaced; null items don't shift new ids;
   - RisuAI `@@priority` / `@@end` and decorator list items as CHOICES says;
   - PNG output with a V3 companion (`v4+v31`, `v31`) writes the `chara-ext-asset_` chunks the V3 card's `__asset:`
     URIs name.
3. **Opening more files** (rows 6, 9, 10, 11, 13, 15): a CHARX is located from its end-of-central-directory record
   (other bytes in front, a stray `PK\3\4` in a JPEG, `zip -A` offsets, ZIP64); a duplicate member keeps its first
   place and the last bytes (`__proto__` included, entries kept in a Map); base64 as CHOICES says; `chara-ext-asset_`
   with or without the colon; `spec: null` with a top-level `name` is V1; a skipped `zTXt`/`iTXt` card chunk is named
   in the report or error. The existing zip safety limits (expanded size, depth) still apply.
4. **Loss-report detail and deterministic CHARX** (rows 18, 23, 26, 28, 30, 34, 38, 40, 44, 50, 55, 65, 69, 70): the
   missing `dropped` entries are recorded, the ones the reference doesn't give are removed, losses sort by code point,
   then kind, then rule; CHARX is written with no compression (level 0), a fixed 1980-01-01 timestamp and the card file
   first.
5. **App cases**: the World Info and Agnai cases of `fixtures/apps/` (and its `detect.json` rows for those formats) run
   against ccedit's importers; differences are fixed. Backyard `.byaf` cases are not run.

Each task removes its rows from the known-differences list; the phase ends with only §1.2 left.

### 1.2 Deliberate exceptions

*Commit note.* The vendored character-card-specs is `7344f8e`, not `b98b4bd` as first planned: the reference adopted
ccedit's choices in its round "E2a" (rows 20, 23, 38 and 40, invalid UTF-8 opened with a warning, CHARX path checks on
write). Those rows and the UTF-8 choice are now aligned, not exceptions. Row 58 was withdrawn earlier: ccedit adopts the
reference's rule (§1.1 item 2).

ccedit keeps its own choice here and lists each input where one shows in the known-differences list with its reason:

- ccedit's extras: Appendix F judgements (including numeric-text SillyTavern settings and Agnai book settings),
  point-of-view tags read into a missing `user_pov`, macro tidy, `extensions.ccedit` (the cross-check runs ccedit with
  `extras: false` and removes `ccedit` keys, so only what remains differs);
- with extras on, output kept schema-valid where the reference copies invalid input (translation content decorators,
  a non-object entry locale, a `creator_notes_multilingual` key that is not a tag, an untrimmed `language`, a book's
  `entries` that is not a list, the card's own `talkativeness` and `depth_prompt`): the original is kept under
  `extensions.ccedit.original` and a loss recorded; with extras off ccedit follows the reference;
- ccedit repairs invalid V4 input (defaults, originals kept, a legacy `x-risu-asset` rewritten to `inline`); the
  reference returns it unchanged. ccedit's `validate` is a writer-side check;
- formats the reference does not read: a RisuAI module, an Agnai memory book and text-generation export, Voxta;
- one entry point: an app file the reference hands to an app reader (World Info) is read directly;
- CHARX asset paths with `..`, `\`, empty segments or a root `card.json`/`card_v4.json` are refused when writing
  (names fold A to Z only);
- a PNG holding a V4 card writes no `chara-ext-asset_` chunks (§4.2: a V4 file never has them), and its V3.1 companion
  uses `data:` URIs; and invalid UTF-8 gets an `info` note on top of the reference's U+FFFD reading.

**Out of scope:** Backyard `.byaf`; RisuAI `.risum` (the reference has no reader); the Python library; app-format loss
reports (phase 10 ruling: none for other applications' formats).

## 2. The cross-check

`packages/core/test/cross-check.test.ts`, run by `pnpm test`. It imports the vendored library
(`vendor/character-card-specs/core/dist/index.js`) and app readers (`vendor/character-card-specs/app-readers/dist/`);
vendored JavaScript is excluded from type-checking (its `.d.ts` give the types). ccedit already has `ajv` 8.20.0 and
`fflate`, which the library uses.

**Inputs:** every file of the vendored `fixtures/spec/` and `fixtures/spec/apps/` (World Info and Agnai), and ccedit's
own `fixtures/golden/inputs/`, `fixtures/apps/`, `fixtures/world-info/`.

**Compared, per input:**

| Aspect | ccedit | Library | Compared |
|---|---|---|---|
| Card read | `liftFile` → chosen payload and its card | `read(bytes)` → `source`, `card` | chunk keyword / card file, and the card |
| Conversion | `liftJson(card, { extras: false })` without `ccedit` keys | `toV4(card)` | V4 card, deep equal |
| Loss report | `report.specLosses` | `toV4(card).losses` | exact, in order |
| Validity | `validate(doc)` has a schema error | `accepts(doc)` | same verdict, V4 only |
| Written output | `writeV4(doc)` as json, png, charx | `read` of ccedit's bytes; `detect` | same card back; one chunk per keyword |
| Apps | `liftJson(file, { extras: false })` | app reader, then `toV4` | V4 card |

**Known differences:** `packages/core/test/cross-check-known.ts`, entries `{ input, aspect, row, reason }` (`input` a
path or glob; `row` the CHOICES row or "ccedit extra"). A difference not listed fails; a listed entry that no longer
differs fails. A failure prints the input, the aspect, the first differing pointer and both values.

**Updates:** a change note from the character-card-specs session → `pnpm vendor-specs` → the cross-check shows what
moved.

## 3. Docs

README: the cross-check, `vendor/character-card-specs/`, the known-differences list. `docs/BEYOND-SPEC.md`: §1.2's
exceptions. Main spec §13: a phase 11 entry.

## 4. Order of work

As §1.1, 1 → 5. Task 1 first, so every later task is measured by the cross-check.

## 5. Open questions

None blocking.

## 6. Plan rulings

Where the spec left a detail open, the plan and the controller ruled (plan header
`docs/superpowers/plans/2026-11-24-ccedit-phase11.md`):

- A sixth task (docs and final verification) is folded into Task 5, which already touches docs.
- The vendored library's JavaScript is imported by relative path from tests only; it is not a workspace package and
  is not bundled into the web app or the CLI.

Execution rulings:

- Vendor character-card-specs `7344f8e` (E2a merged), not `b98b4bd`: the reference adopted rows 20/23/38/40 and
  UTF-8 with a warning, so vendoring the older commit would align ccedit to choices already superseded.
- Rows 20, 23, 38, 40 and invalid UTF-8 are aligned rows, not exceptions (Task 1 for the card, entry and greetings
  items, including a greetings item becoming "" in its place and tags keeping strings; Task 2 for the UTF-8 warning
  wording; Task 3 for their spec losses: non-object entries `dropped` rule §2.3, null removed unreported).
- The CHARX write path check folds A to Z only (reference E2a), replacing JS `toLowerCase`; it matches
  `fixtures/write/charx-paths.json`.
- The "Versions" differences (a no-spec card read by shape, `chara_card_v4` with 3.1, V1 name null) are fixed in
  Task 2 with the other reading rows.
- Two more exceptions: (a) ccedit repairs invalid V4 input and the reference returns it unchanged; (b) formats the
  reference does not read (RisuAI module, Agnai memory book and text-gen, Voxta) are listed with reason "ccedit-only
  format".
- `creator_notes_multilingual` with a bad tag and a V2 "data is not an object" join Task 1.
- Task 2 adds a read-aspect warnings check to the cross-check: ccedit's info "not valid UTF-8" is present iff the
  library's `read()` warnings is non-empty.
- With extras on, the lift keeps V4 output schema-valid where CHOICES copies invalid input (translation content
  decorators, a non-object entry locale, a bad-tag `creator_notes_multilingual` key, an untrimmed `language`): it
  repairs, keeps the removed value in `extensions.ccedit.original` and records a loss; with extras off it follows the
  reference. The cross-check (extras off) stays reference-exact.
- §4.2 decides over the plan: a PNG holding `ccv4` (v4, v4+v31) writes no `chara-ext-asset_` chunks; its V3.1 companion
  uses the V4 card's `data:` URIs; only a v31-only PNG writes asset chunks.
- Step 5 reading, Step 6 kept, a non-object card locale, and the card's `talkativeness` / `depth_prompt` join Task 3,
  each with a focused test against the library; the card ones follow the extras-on valid-output ruling.
- The three re-filed entries stand (agnai and st-world-info spec-null as "App readers", Task 4;
  `invalid/v3.1/wrong-spec` as an exception: ccedit repairs invalid V4 input).
- Phase 11 stays at `7344f8e`. E2b (`6cabd10`: V3 export reference, `fixtures/export`, the v3-export library, CHOICES
  "PNG, both cards") is a phase 12 candidate, offered after merge; vendoring it mid-phase would add an export
  comparison outside this spec.
- Standalone `appendixD()` follows the reference `toV3` for a labelled V2 card's top-level keys (copied, no spec
  loss); the full lift keeps reporting them as §13.2 step 1.
- Task 5: a book's `entries` that is not a list is read as `[]` with extras on (the original kept under
  `extensions.ccedit.original`, a loss recorded) and copied as the reference does with extras off; the known entry for
  `invalid/v3-lorebook/entries-not-array` is removed.
- Task 5: `st-world-info/top-level-keys` [read] stays listed as the one-entry-point exception. The reference's core
  `read` gives a card only because the file has a top-level `name` and no `spec`; World Info files without a name give
  no card on both sides, so no other input differs.
- Task 5: `invalid/v4/asset-type-legacy` [validity] cites the legacy `x-risu-asset` exception: ccedit's `validate` is a
  writer-side check, while its reader accepts the type and rewrites it.

Final review rulings:

- The 105 extras-on schema-invalid items that predate phase 11 are out of its scope; a follow-up pass is offered.
- "A JSON file with two byte order marks no longer opens" is added to the user-visible changes.
- The Agnai `kind` marker is a format marker and stays unkept; a falsy `characterBook` (`false`, `""`, `0`) is kept in
  `extensions.ccedit.original` with a loss.
- A list decorator is a `decorator-bad-value` error only when no item has text; empty items beside others (CHOICES
  "Lists" keeps them, so a trailing comma and ccedit's own step 5 merge give them) are the warning
  `decorator-empty-list-item`, whose quick fix removes them.
- Zip reading: central records whose local entries overlap are refused (`bad-zip`); a deflate stream is inflated in
  steps and refused (`bad-zip`) once it passes its declared size; a ZIP64 size or offset read from past the end of the
  file is refused. A member name keeps a leading U+FEFF (the reference library drops it).
- A zTXt or iTXt card chunk that is skipped is a loss, not info: it stays in the picture, but a PNG export drops it.
