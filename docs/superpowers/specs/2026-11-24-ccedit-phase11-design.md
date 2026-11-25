# Character Card Editor, phase 11: the reference libraries' choices and a cross-check

Status: design, approved section by section on 2026-11-24.
Parent specs: `2026-11-22-character-card-editor-design.md` ("main §") and the phase 2–10 specs. Everything there still
holds unless this document changes it.

## 1. Goal and scope

Where character-card-specs' text and fixtures are silent, ccedit makes the same choices as the reference libraries
(`packages/CHOICES.md` at `b98b4bd`), except for a short list of deliberate exceptions (§1.2). A test cross-checks ccedit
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
earlier outputs; with `extras` on (the default) behaviour changes only where the spec or this document says.

### 1.1 Work

1. **Vendoring and the cross-check** (§2): `pnpm vendor-specs` takes character-card-specs at `b98b4bd` (fixtures,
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

ccedit keeps its own choice here, records the spec loss where the reference reports one, and lists each in the
known-differences list with its reason:

- ccedit's extras: Appendix F judgements, point-of-view tags read into a missing `user_pov`, macro tidy,
  `extensions.ccedit` (the cross-check runs ccedit with `extras: false` and removes `ccedit` keys, so only what
  remains differs);
- wrong-typed required fields and entry `use_regex` / `enabled` / `insertion_order` / `keys` coerced to valid defaults
  (rows 23, 40);
- a non-list V2 `group_only_greetings` becomes `[]` (row 20);
- non-object `entries` items removed (row 38);
- invalid UTF-8 in JSON, PNG chunk text and CHARX `card.json` opens with U+FFFD (row 5), now with an `info` record
  saying the bytes were not valid UTF-8 and were replaced (today it is silent);
- CHARX asset paths with `..`, `\`, empty segments or a root `card.json`/`card_v4.json` are refused when writing
  (row 69);
- a V4 card's legacy `x-risu-asset` is rewritten to `inline`.

The character-card-specs session is adopting rows 20, 23, 38 and 40 (and possibly 5, with a report) in the reference
libraries (their round "E2a": each a default plus `dropped` at the value's own pointer, rules `§2.3`, `Appendix D`,
`§13.4 step 1`; invalid UTF-8 opened with a warning; CHARX path checks on write; exactly one BOM removed). ccedit
records its spec losses for these with those same pointers and rule strings from Task 4 on. When E2a lands it arrives
as a change note, is re-vendored, and these rows leave this list. Row 58 was withdrawn:
ccedit's own behaviour there was a silent loss, so ccedit adopts the reference's rule (§1.1 item 2).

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
