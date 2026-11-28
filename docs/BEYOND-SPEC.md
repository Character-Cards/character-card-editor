# What ccedit does beyond the spec

ccedit's core follows character-card-specs (commit `7344f8e`; "spec §" means its `specs/v4/SPEC.md`). The spec's
conversion rules (§13) are the base path: what every converter must do. This page lists what ccedit adds to it or
does differently. The spec's `fixtures/` (vendored in `fixtures/spec/`) test the base path.

`report.specLosses`, and so `ccedit upgrade --loss-report`, always describes the base path, even where the extras
below convert more, so the reports stay comparable with the spec's `losses.json` files. It covers V1–V4 cards and
lorebooks only: for another application's format (World Info, Agnaistic, RisuAI, Voxta) it is `[]`, since its pointers
would point into the V2 or V3 shape ccedit first reads that file as, not into the input.

## The extras

With `extras` on, which is the default for `liftFile`, `liftJson`, the command line and the web editor, ccedit makes
these readings. Passing `extras: false` to the core runs the base path alone. Each extra that changes a value is
recorded as a change in ccedit's own report (a judgement where the reading may be wrong), never in `specLosses`.

- **SillyTavern settings written as numeric text.** The spec's step 6 reads SillyTavern's settings when they are
  numbers. With extras on, ccedit also reads them written as text (`selectiveLogic`, `extensions.position` `"4"`,
  depth, role, probability) as Appendix F judgements.
- **The remaining Appendix F judgements.** The SillyTavern and RisuAI settings that Appendix F lets a converter read
  but the spec does not require, each shown as a judgement you can reject.
- **Point-of-view tags.** A tag such as `male pov` read into a missing `user_pov` (a judgement). An existing
  `user_pov` is still compared with the tags, as §13.3 says, with extras off too.
- **Scripts and variables in the V3 card (export).** V3 has no place for a card's `scripts` or `variables`, so the
  reference's V4 to V3 export drops them. With extras on, ccedit writes scripts as SillyTavern regex scripts in
  `extensions.regex_scripts` and variables as RisuAI's `extensions.risuai.defaultVariables` (Appendix F), after the
  card's own items. What those forms cannot hold exactly (a language, a translation target, a `$&` pattern) is left
  out and reported as dropped, as is a variable that is not a string. With extras off, or `extras: false` in
  `writeCard`, both are dropped and reported, as in the reference.
- **Macro tidy.** Case spellings of macros (`{{User}}`) written in their usual form, and broken spellings
  (`{user}`, `{{user}`, `[[char]]`) rewritten as a judgement.

## `extensions.ccedit`

ccedit keeps its own records under `extensions.ccedit`, which the spec leaves to extension authors: the provenance
of a converted card (`source`: the original's sha256, file name, form and converter version), the originals of
values a step dropped (`original`, so nothing is lost silently), the V4 fields a V3.1 copy has no place for (`v4`),
and the lists that stop a deleted field coming back through V3.1 (`derived`). The spec fixtures are compared with
every `ccedit` key removed. `--no-provenance` leaves out `source`.

## Stricter parsing

Where the spec's text is looser than ccedit's reader, ccedit refuses the odd spelling rather than guess:

- `talkativeness` as text must be a plain number: `"1_000"` is not read as `1000`.
- `@@priority` takes ASCII digits only: a number written in other scripts' digits is not read as a priority.

## CHARX after JPEG data

A CHARX archive that follows JPEG data (a picture with the archive appended) is read from the first `PK` signature
after the picture. That is the spec fixtures' convention.

## Where ccedit differs from the reference libraries

Since phase 11 ccedit makes the choices character-card-specs' reference libraries make where the spec is silent
(`packages/CHOICES.md`, vendored as `vendor/character-card-specs/` and run against ccedit by `cross-check.test.ts`).
These are the deliberate exceptions; `packages/core/test/cross-check-known.ts` lists each input where one shows.

- **ccedit's extras**: the Appendix F judgements (including numeric-text SillyTavern settings and Agnai book
  settings), point-of-view tags read into a missing `user_pov`, macro tidy and `extensions.ccedit`. The cross-check
  runs with extras off, so these do not show there.
- **Output kept schema-valid where a repair loses nothing.** With extras on, ccedit's output is schema-valid wherever a repair loses nothing; a card that arrives invalid in other ways keeps its errors, which validation lists. Where the reference copies invalid input
  into the V4 card, ccedit keeps the output valid: translation decorators in entry locales, a locale that is not an object, a
  `creator_notes_multilingual` key that is not a language tag, an untrimmed `language`, a book's `entries` that is not
  a list, and the card's own `talkativeness` and `depth_prompt` when they are the wrong type. The original is kept
  under `extensions.ccedit.original` and a loss is recorded. Phase 14 adds the repairs that lose nothing, each recorded
  as a mechanical change with the original kept: numeric text read as a number (a book's `scan_depth` and
  `token_budget`, the dates, a V4 card's `talkativeness`), a fraction floored where a whole number is required, an
  asset `ext` lowercased and without its leading dot, a locale tag the schema rejects written `en-US` (`en_US`) (card and entry locale keys,
  `language`), repeated `user_pov.genders` and script `targets` removed, a text `source` made a list, an entry id of
  empty text given a new one, and a V4 card's `talkativeness` and `depth_prompt` read as a V3 card's are. Nothing else
  is repaired (bad scripts, assets without a uri or type, unknown tags, a license without an id, dates that are not
  numbers); validation lists it. With extras off ccedit follows the reference.
- **Invalid V4 input is repaired.** A V4 card or lorebook that breaks the schema (missing required fields, wrong
  types, settings that read as decorators, a legacy `x-risu-asset`, which becomes `inline`) is repaired with defaults
  and the originals kept; the reference returns it unchanged. ccedit's `validate` is a writer-side check, so it still
  rejects the legacy type that its reader accepts and rewrites.
- **Formats the reference does not read**: a RisuAI module, an Agnai memory book and text-generation export, and
  Voxta packages.
- **One entry point.** ccedit reads an app file the reference hands to an app reader (a SillyTavern World Info file)
  directly. A World Info file that also has a top-level `name` and no `spec` is a lorebook here; the reference's core
  `read` takes it for a V1 card.
- **Unsafe asset paths** (phase 15, as the reference): a path with `..`, `\`, an empty segment, a leading `/`, a drive
  letter, a control character, or the names `card.json` / `card_v4.json` at the root (names fold A to Z only), or two
  paths that are one file up to case and form, is refused by every writer (CHARX, PNG chunks, folder). Reading keeps
  the asset and adds a note naming it; an export skips it. A V4 card's asset uris are checked the same way.
- **Values the V4 schema refuses are dropped** (phase 15). On a converted card (V1, V2, V3, apps) with extras off, ccedit
  drops a value V4 would refuse, as the reference's `toV4` does, and the loss report names it; the original is kept.
  With extras on the repair (above) comes first, so only what has no lossless repair is dropped. A V4 input is read as
  it is, not passed through this step.
- **Numbers that are not finite** (phase 15): NaN and the infinities in input are read as absent and reported, more than
  1,000 of them refuse the input, `validate` reports an error at each pointer, and the writers refuse with
  `WriteError` "not-finite".
- **Writers' refusal text** (phase 16): every ccedit writer refuses a BigInt with "cannot write a BigInt" (the CHOICES
  row's message); the reference's v3-export writers say "the card holds a value JSON cannot hold" for it.
- **Reading limits** (phase 15): JSON text over 8 MiB is refused ("too-large"); a PNG card chunk or CHARX card file over
  it is read as one that does not parse, so another keyword or card file is used. A CHARX card file declared over the
  cap is never inflated. Only the first tEXt chunk of a card keyword is read, and the second is reported. `validate`
  lists every schema error for a card of up to 20,000 values, and past that the first and a note.
- **Fifth audit refusals** (phase 17, as the reference at `dcf1632`): the pointers to non-finite numbers are refused past
  1,000,000 characters of text; validation error text (pointer and message) is capped at 1,000,000 characters; a writer
  refuses an asset whose bytes aren't a `Uint8Array` ("an asset is {path, bytes}"); each asset's bytes are read once.
- **Code-point order** (phase 17): ccedit's `compareCodePoints` orders strings with lone surrogates by code point, as
  CHOICES says; the reference's `dcf1632` function returns 0 for some of them (reported upstream; a test pins its
  current result).
- **Root diagnostics use `/`** (phase 17): every diagnostic at the document root has the pointer `/`, including the
  too-many-non-finite error, which phase 15 gave `""`.
- **Removed picture chunks are reported** (phase 18): writing a PNG removes the picture's asset chunks and its card
  chunks in any letter case, as the reference does; ccedit records each removed asset chunk, and each card chunk whose
  keyword is in another letter case (`CCV3`), as a `write.png` loss.
- **Repair notes have their own budget** (phase 18): the loss budget (1,000,000 losses, 16,000,000 characters of
  pointers) counts the spec losses, with the reference's limits and message. With extras on, the repair notes are
  counted apart, under twice those limits: a change that records the original of a value already counted as a loss
  is not counted again, so only the repairs the extras steps add on their own count. Extras on accepts every file
  extras off accepts. The one exception is a value given in code, past the 8 MiB card cap, with more than 2,000,000
  repair-only changes; it is refused with ccedit's own message, "more than 2000000 repair notes, or more than 32000000
  characters of their pointers". A World Info file's and an Agnai character's dropped values are counted as the
  reference's losses, at their pointers into the file, extras on or off, though the report of an app's file lists no
  spec losses.
- **A bare V2 lorebook is held to 50,000 entries** (phase 18), as a World Info file is; so are an Agnai memory book, a
  RisuAI lorebook or module, a Voxta memory book, a Voxta character's linked books together, and an AICC card's
  worldbook and embedded original, each counted before anything is built for an entry. The reference reads none of
  them. An Agnai text-generation card carries no entries.
- **A too-deep payload is skipped** (phase 18): in a PNG or CHARX, a card chunk or file nested too deeply is read as
  one that doesn't parse, as the reference reads it, and the item limits hold only the card read, so a V4 file is read
  as V4 whatever its ignored V3 companion holds. When no payload parses and one is too deep, ccedit refuses the file
  as too deep, where the reference finds no card.
- **A backup is restored with the zip limits** (phase 18): the workspace reads a backup with the core's zip reader (at
  most 1,000,000 entries, declared sizes up to 2 GiB in all, checked before anything is inflated, and a member that
  inflates past its declared size refused as damage). An id the manifest lists more than once is read once; the later
  listings are ignored.
- **The standalone lorebook export** (phase 18), which the reference export doesn't cover, refuses more than 50,000
  entries with the reference's text and counts its changes under the change counter's limits (2,000,000 changes and
  32,000,000 characters of change paths, with ccedit's repair-notes message), extras on or off alike.
- **Folder orphan keys** (phase 18): the folder writer holds a binary that a card URI names to the URI's rule (which
  refuses `%` and `#` too, as every writer refuses that card); a binary no URI names keeps the asset-path rule, as the
  CHARX writer holds it, so the folder never refuses what the CHARX writer writes.
- **`CardPlan.files` is a `ReadonlyMap`** (phase 18) of archive path to bytes, in the order written, where it was a
  `Map`: the writer keeps the names in a name map (the reference's `NameMap`), which a caller reads but doesn't change.
- **A V4 PNG writes no asset chunks** (spec §4.2: a V4 file never has them). Its V3.1 companion uses the `data:` URIs
  the V4 card uses; only a V3.1-only PNG writes `chara-ext-asset_` chunks. Every card chunk and `chara-ext-asset_`
  chunk of the given picture, in any text form, is removed first, as the reference does.
- **The V3 export** follows the reference (`references/v3-export.md`, steps 1 to 15; phase 12) with extras off, card,
  loss report and refusals alike; the cross-check's `export` aspect holds no difference. With extras on, the one
  difference is the scripts and variables above. A refusal is a thrown `WriteError` instead of a returned `{ error }`.
  One round-trip difference outside export remains: `extensions.localizations` of `{"locales": {}}` is read as none.
- **Invalid UTF-8** in JSON, PNG chunk text or a CHARX `card.json` opens with U+FFFD, as in the reference, and ccedit
  adds an `info` note that the bytes were not valid UTF-8 and were replaced.

## Known limits

- **Very long asset names are slow in `Binaries.assets`** (phase 18). `Binaries.assets` is a plain object keyed on the
  asset URIs, and V8 hashes a long key by its length alone: a CHARX of 3,000 asset names of 16,400 characters each
  takes about 6.5 s to read. The archive, the writers and the folder keep names in name maps that cost a name's length;
  moving `Binaries.assets` to one needs a change to a public type and is deferred.
- **The depth walk doesn't see an array's non-index keys** (phase 18), as the reference's doesn't: in a value built in
  code, an object hung on an array under a non-index key is not counted toward the 1,000-level limit. A value parsed
  from JSON has no such keys, and JSON text is measured on the text.
