# ccedit: character card editor and upgrader

Reads character cards in every form in use (V1, V2, V3, V3 with 3.1's keys, V4; JSON, PNG/APNG, CHARX), upgrades
them to Card V4 with a record of every change, validates them, and writes them as V4, as V3.1, or as V4 with a V3.1
companion, in JSON, PNG or CHARX.

**Your original files are never changed.** Every output is a new file named `<name>.<target>.<ext>`
(`kaylee.v4.json`, `kaylee.v4+v31.png`, `kaylee.v31.json`). Before writing anything, ccedit checks every output path
and refuses the whole run if one would be, replace, or write through a link to an input. No option turns this off.

Phase 1 is the core library and the command line; phase 2 adds a browser editor over the same core (see Web editor);
phase 3 adds V3.1 output, `ccedit export`, decisions replay, the remaining editor tabs and the full lint set; phase 4
adds blank cards and lorebooks and lorebook extraction in the editor, decisions-file import there, an installable
offline web app and an npm-ready CLI; phase 5 adds card folders (`unpack`, `pack`, `--format folder`), `ccedit diff`
and `--image` on the command line; phase 6 adds SillyTavern World Info and library comforts in the editor; phase 7
reads the native files of Agnai, RisuAI, Voxta and AICC (see Imports from other apps); phase 8 keeps a field you deleted
deleted through V4 → V3.1 → V4 (no variable or entry decorator you removed comes back, except in an entry whose own
decorator lines conflict with its SillyTavern settings, which keeps the old behaviour), makes autosave count errors
only (the Problems panel still shows everything), and tightens the command line's folder checks (see Card folders).
Phase 11 makes the choices of character-card-specs' reference libraries where the spec is silent. What you may
notice: a file with no `spec`, a `data` object and no top-level name is refused, saying so; a JSON file with two byte
order marks no longer opens; World Info entries are read in key order and the book is named from the file name; an
Agnai persona with no kind gives "[Character not fully loaded]"; CHARX output is byte-identical across writes; the
CHARX inside a JPEG is found from the zip's end record; invalid UTF-8 gives a note; a zTXt or iTXt card chunk that
isn't read is reported as a loss, since a PNG export drops it.
Phase 12 makes the V3 card that V3.1 output, PNG and CHARX carry follow the reference export in
character-card-specs. What you may notice: the V3 card's rating is the highest of the card's and its assets', and an
`nsfw` tag is added for `adult` and removed for any other rating; point-of-view tags are made to match
`user_pov.genders` (a tag it doesn't want is removed, and the removal is reported); a single icon that isn't named
`main` is written as `main`; `depth_prompt` always has a depth (default 4) and a role (default `system`); V3 entries
no longer carry `position`, `secondary_keys` or `selective`; a card that isn't a V4 card, or is nested deeper than
1,000 levels, is refused with that reason; and a PNG export removes card and `chara-ext-asset_` chunks of any text
kind from the picture. Scripts and variables are still written as ccedit extras (`extensions.regex_scripts`,
`extensions.risuai.defaultVariables`) and a script or variable that can't be written is reported as dropped. One
import difference is a known follow-up: a V3 card with `extensions.localizations` of `{"locales": {}}` is read as
having none.

## Install

Needs Node 26 or later. The CLI is the npm package `@ccedit/cli`, one file with no dependencies:

```sh
npm install --global @ccedit/cli
ccedit --help
npx @ccedit/cli --help      # or run it once without installing
```

From source (Node 26, pnpm 10):

```sh
pnpm install
pnpm build
node packages/cli/dist/main.js --help
```

The source build is plain `tsc`. In this README, `ccedit` means the installed command, or
`node packages/cli/dist/main.js` from a checkout; to have a `ccedit` command there, define a shell alias such as
`alias ccedit="node $PWD/packages/cli/dist/main.js"` from the repository root. The published package is a different
file, `packages/cli/dist/ccedit.js`: esbuild bundles the CLI and the core into it when the package is packed.

## Commands

```sh
ccedit inspect  <file|dir>… [--json] [-r]
ccedit validate <file|dir>… [--json] [-r]
ccedit upgrade  <file|dir>… -o <dir> [--format same|json|png|charx|folder] [--target v4|v4+v31|v31]
                [--v4-only keep|drop] [--decisions file.json] [--guesses fail|accept|reject] [--image pic.png]
                [--report out.json|out.md] [--loss-report file.json|dir] [--no-provenance] [-r] [--force]
ccedit export   <file|dir>… -o <dir> [--target v4|v4+v31|v31] [--format same|json|png|charx|folder]
                [--v4-only keep|drop] [--tidy-macros yes|no] [--image pic.png] [--report out.json|out.md]
                [--no-provenance] [-r] [--force]
ccedit unpack   <file|dir>… -o <dir> [--image pic.png] [--report out.json|out.md] [--no-provenance] [-r] [--force]
ccedit pack     <folder>… -o <dir> [--format same|json|png|charx] [--target v4|v4+v31|v31] [--v4-only keep|drop]
                [--image pic.png] [--report out.json|out.md] [--no-provenance] [-r] [--force]
ccedit diff     <a> <b> [--json]
```

- **inspect** shows each file's container, the card payloads inside (and which one is read), its form, and how
  many changes an upgrade would make.
- **validate** checks V4 files, as they are, against the Card V4 schema and the lint rules.
- **upgrade** lifts each card to V4 and writes it to `-o <dir>` (created if missing, and may be the inputs' own
  folder, since outputs never share a name with their source). `--format same` (the default) keeps the input's
  container, except that an `.apng` input is written as PNG; lorebooks are always written as JSON. The upgrade
  writes `{{User}}`-style macros as `{{user}}`, and rewrites broken spellings such as `{user}` as a judgement you can
  reject.
- **`--loss-report <file.json|dir>`** (upgrade only) also writes what the spec's conversion rules (§13 of
  character-card-specs) drop, keep or change, as a JSON list of `{ pointer, kind, rule }` (the form of the spec
  fixtures' `losses.json`). With one input the name is the file; with several it is a folder, and each report is
  `<output name>.losses.json` in it, in the same sub-folder as the card under `-o`. It always describes the spec's
  base path, even where ccedit's extras convert more (see `docs/BEYOND-SPEC.md`). Without the flag nothing extra is
  written. Loss reports cover V1–V4 cards and lorebooks only: another application's format (World Info, Agnaistic,
  RisuAI, Voxta) gets no loss report and one note on stderr.
  `--force` replaces an earlier loss report, or a file that is exactly `[]`; it refuses any other file.
- **Targets** (`--target`, for `upgrade` and `export`):
  - `v4`: Card V4 only (a PNG gets a `ccv4` chunk; a CHARX gets `card_v4.json`).
  - `v4+v31`: V4 with a V3.1 companion for readers that know only V3 (a PNG gets a `ccv4` and a `ccv3` chunk; a
    CHARX gets `card_v4.json` and `card.json`). The companion is made afresh from the V4 card on every write. JSON
    has no companion form: `v4+v31` with JSON fails that card and says to use `v4` or `v31`.
  - `v31`: V3.1 only (a PNG gets a `ccv3` chunk; a CHARX gets `card.json`; JSON is the V3 document).
  - The default is `v4+v31` for PNG and CHARX and `v4` for JSON, chosen per card from the format it is written in.
    Lorebooks are written as V4 or V3.1 JSON.
- **What V3.1 can't carry** (`--v4-only`, with `v4+v31` and `v31`): V4 fields with a 3.1 key go back to
  `extensions`; fields with no place in V3 (`content_warnings`, `appearance`, `voice`, asset `alt` and `license`,
  lorebook translations, scripts that SillyTavern's form can't hold exactly, …) are kept under
  `extensions.ccedit.v4`, keyed by their V4 JSON Pointer, with `keep` (the default), and are listed as `info`
  changes; upgrading such a file again restores them. With `drop` they are left out and listed as losses.
- **Scripts are written in SillyTavern's form only** (`extensions.regex_scripts`), and only when reading that form
  back gives exactly the same script; anything else (translation targets, a `lang`, replacements SillyTavern reads
  differently, unknown keys) is kept under `extensions.ccedit.v4`. They are never written in RisuAI's form as well,
  because reading both forms would bring each script back twice. `variables` become RisuAI `defaultVariables`.
- **export** reads V4 cards only and writes the chosen target without lifting anything. A non-V4 file named as an
  operand fails ("not a V4 card; run ccedit upgrade"); one found by expanding a directory is skipped with one line
  and listed in the report. When expanding directories, export skips earlier ccedit outputs only of the target it
  is writing (so `export lib -o lib` can turn `kaylee.v4.png` into `kaylee.v4+v31.png`). It shares `upgrade`'s
  never-overwrite checks, collision handling and report. `--tidy-macros yes` (the default) writes case spellings such
  as `{{User}}` as `{{user}}` in the written files only; `no` writes them as they are.
- **unpack**, **pack** and `--format folder` write a V4 card as a folder of files and rebuild it exactly; see
  [Card folders](#card-folders).
- **diff** compares two V4 cards or card folders field by field (lorebook entries matched by `id`), and the picture
  and embedded files by sha256. One line per difference: `~ /data/description: "Old" → "New"`, `+ <pointer>: <value>`,
  `- <pointer>: <value>`, `~ assets/<path> (contents differ)`, `+ picture.png`; values longer than 80 characters are
  cut with "…". `--json` prints
  `{ "same", "entries": [{ "path", "before", "after" }], "files": [{ "path", "change" }] }`
  (`change` is `added`, `removed` or `changed`; a missing `before` or `after` means absent on that side). A card
  compared with a lorebook is one line, `~ kind: card → lorebook`. `diff` writes nothing.
- **`--image <pic.png>`** (`upgrade`, `export`, `unpack`, `pack`) makes a PNG the picture of the one card written: a
  JSON card can be written as PNG (`export kaylee.json --format png --image kaylee.png`), or a picture replaced. The
  file must be a PNG (checked by its signature), and the run must write exactly one card; otherwise nothing is
  written. Its card data chunks (`ccv4`, `ccv3`, `chara`, legacy assets) are not carried. Output that can't hold a
  picture (JSON, or a CHARX without a `ccdefault:` icon; a card with no `assets` list at all counts as having one, as
  the spec says, so its picture becomes the CHARX's main icon) fails that card and says to use `--format png`; a
  lorebook
  fails with "a lorebook has no picture". For `unpack` (and `--format folder`) the rule applies to the container the
  folder records, and `pack` fails a folder whose `picture.png` its output can't hold, so a picture is never dropped
  silently. The report records "picture added from …" or "picture replaced from …". The `--image` file is guarded
  as an input.
- **`--decisions <file.json>`** (`upgrade`) replays a decisions file, the one the web editor's **Export decisions**
  writes (`{ "tool": "ccedit", "version": 1, "decisions": … }`), before `--guesses` handles whatever is left. A
  decision that matches no change on a card is listed as "not applied" in the report. A missing or malformed file
  fails the run before anything is written.
- `-r` reads directories recursively; without it, only the files directly inside are read.
- Inputs are files and directories. There is no built-in glob: patterns such as `cards/*.png` are expanded by your
  shell. On Windows `cmd`, which doesn't expand them, pass directories instead.
- Files found in a directory keep their sub-folders under `-o` (`upgrade -r lib -o out` writes
  `lib/a/Alice.json` as `out/a/Alice.v4.json`), so cards with the same name in different folders don't collide;
  files named directly go straight into `-o`. If two cards would still be written to one name (for example
  `Alice.png` and `Alice.json` with `--format json`), those two fail, naming both, and the rest are written.
- Earlier ccedit outputs found in a directory are skipped, not upgraded again (one line each), so
  `upgrade lib -o lib` can be re-run with `--force` to replace its earlier outputs. A file counts as one only when
  it is named like an output of any target (`<name>.v4.<ext>`, `<name>.v4+v31.<ext>`, `<name>.v31.<ext>`) and
  carries `extensions.ccedit.source` (in its V4 payload, or its V3 payload for a pure V3.1 file); a renamed earlier
  output is upgraded like any other card. A file you name directly is always treated as an input,
  and protected as one. A directory scan skips a file only when its name matches the file name its provenance
  records (a copy renamed to look like an output is upgraded). The `--decisions` file is guarded as an input too:
  no output may be, replace or write through it.

Exit codes:

| Code | Meaning |
| --- | --- |
| `0` | success |
| `1` | an error: an unreadable file, a failed write, a schema error, a refused run, or "no card files found" |
| `2` | `upgrade` only: one or more cards were skipped because they need review (judgements) |

`export`, `unpack` and `pack` never exit 2: they decide nothing. `diff` has its own codes: `0` the same, `1`
different, `2` an error (a side that can't be read, isn't V4, or is a folder with problems; each problem is listed).

A problem with one file is reported and the run continues with the others; the exit code reflects the worst
outcome.

### Changes and judgements

Every change an upgrade makes is recorded with its kind:

- **mechanical:** the specification gives one right answer (for example `x-risu-asset` becomes `inline`);
- **judgement:** the converter read something one of several ways (the `nsfw` tag as `rating: "adult"`,
  SillyTavern's own lorebook settings, RisuAI scripts). By default `upgrade` skips such cards and exits 2. Use
  `--guesses accept` to keep the readings, or `--guesses reject` to undo them;
- **loss:** something that cannot be carried, such as a value of the wrong type. It is kept under
  `extensions.ccedit.original` in the output. A file the output format has no place for (a CHARX's extra files
  written as JSON, the picture of a PNG written as JSON, bytes after a PNG's end) is recorded as a loss too; the
  original file still has it;
- **info:** anything else worth knowing.

Keys under `extensions.ccedit.original`: on the card, they are JSON Pointers from the root of the source file
(`/data/name`, or `/name` for a top-level field); inside a lorebook or an entry, they are relative to that source
lorebook or entry.

Each output records where it came from in `extensions.ccedit.source` (the original's sha256, file name, form and
converter version), unless you pass `--no-provenance`.

### Behaviours to know

- `--force` replaces only earlier ccedit outputs: files carrying `extensions.ccedit.source`, and ccedit
  reports. Outputs written with `--no-provenance` therefore can't be force-replaced later. `--force` replaces an
  earlier output only when its provenance names the same input file as this run's; an output of another input is
  refused. For an item of a file that holds several (a Voxta package), the provenance must also name the same item
  id. `--force` never applies to inputs.
- Without `--force`, an existing output stops the run, and outputs are created by linking an exclusive temporary
  file into place, never by a replacing write. On a filesystem without hard links an exclusive copy is used
  instead; where neither works, that card fails with a message saying so.
- **No `chara` backfill.** ccedit never writes a V2 `chara` chunk. A PNG written as `v4+v31` or `v31` carries
  `ccv3`, which current SillyTavern and RisuAI read; SillyTavern builds that read only `chara` will not see the card
  at all. Keep the originals for them.
- **Most real SillyTavern regex scripts stay unconverted.** A script with `runOnEdit: true` has no V4 equivalent
  (Appendix F.3 of the spec) and is left as it is, and most real SillyTavern scripts have it set.
- **What ccedit refuses.** Writing a card is refused when an asset path is unsafe (`..`, a backslash, an empty segment,
  a leading `/`, a drive letter, `card.json` at the root, or two paths that are one file); the asset is kept on
  reading, with a note, until you rename or remove it. A number that is not finite (NaN, infinity) is read as absent
  and reported, and writing one is refused, as is writing a card that isn't an object and any BigInt. Card JSON over
  8 MiB is not read. A lorebook with more than 50,000 entries, a CHARX with more than 100,000 entries, a ZIP whose
  ZIP64 records are damaged, and a ZIP member with more compressed data than its declared size allows (past the size
  plus a quarter plus 1,024 bytes) are refused. Asset paths also refuse the Windows device names `CONIN$` and `CONOUT$`,
  the characters `<`, `>`, `"`, `|`, `?` and `*`, two names that differ only by case folding, and a path used both as a
  file and as a folder. Text for non-finite numbers that would pass 1,000,000 characters in all is refused, validation
  error text is capped at 1,000,000 characters (the rest is counted in a note), and writing an asset that isn't bytes
  is refused ("an asset is {path, bytes}"). Converting, importing and exporting refuse a card or lorebook with more
  than 50,000 lorebook entries or more than 50,000 assets (a V4 card or lorebook that is read is read as it is, as
  the reference reads it; the V3 export counts it), and an input whose report would pass the loss budget (1,000,000
  losses, or 16,000,000 characters of loss pointers; with extras on, a value given in code may also pass 2,000,000
  repair notes or 32,000,000 characters of their pointers). A CHARX whose deflate data is damaged is refused as
  zlib refuses it. A PNG with more than 100,000 card chunks or more than 100,000 asset chunks is refused, and a
  picture given to the PNG writer must start with a 13-byte IHDR chunk and hold at most 1,000,000 chunks. Writing a
  CHARX of more than 65,535 files (the card files and its assets), or one that would reach 4 GiB, is refused, as the
  reference refuses it: neither writes ZIP64, though ccedit reads a CHARX of up to 100,000 entries. Asset paths
  also refuse the 8.3 names of the card files (`card~1.jso` and the like), and an `embeded://` path refuses `#`. A
  language tag longer than 255 characters is no tag. JSON nested more than 1,000 levels deep is measured on the text
  before it is parsed, so a key given twice whose first value nests too deeply is refused too.
- What ccedit does beyond the spec's conversion rules (the extras, `extensions.ccedit`, stricter parsing) is listed in
  `docs/BEYOND-SPEC.md`.

## Imports from other apps

`inspect`, `upgrade` and the web editor also read the native files of three more apps. Each is read as
the V2 or V3 card (or lorebook) the app itself would export and then upgraded as any card is: every change is
recorded, the first one naming what the file was read as ("Read as an Agnai character", "Read as a RisuAI module",
…). Fields that have no place on a V4 card are kept, so nothing is lost: an Agnai character's in
`extensions.ccedit.original` (and the persona, voice and appearance in `extensions.agnai`, as Agnai's export writes
them); an Agnai textgen file's or memory book's under `extensions.agnai`, and RisuAI's and Voxta's under
`extensions.risuai` or `extensions.voxta`. Chats are not imported.

- **Agnai:** a native character JSON, read as the character-card-specs reference app reader reads it
  (`references/app-readers.md`, AGNAI steps): the V3 card Agnai's Tavern export makes. The description is the persona
  rendered as Agnai renders it (each persona kind: plain text, W++, SBF, Boostyle, attributes; a persona with no kind
  gives Agnai's `[Character not fully loaded]`), the structured persona, voice and appearance are kept in
  `extensions.agnai`, and fields Agnai's export leaves out are kept in `extensions.ccedit.original`. ccedit also
  sets `appearance`, `language` (from a `culture` that is a language tag) and the main icon (only an `image/*` `data:`
  avatar). An avatar at a web address or an Agnai server path is **never downloaded** (ccedit makes no network
  requests): the change list says so and the address is kept. Also the older textgen JSON (`char_name`, …) and a
  memory book (a lorebook).
- **RisuAI:** a lorebook file (`{"type": "risu", …}`) and a module, as a `.risum` file, a JSON module or a module
  CHARX, each read as a V4 lorebook. RisuAI folders have no V4 equivalent: each entry keeps its folder's name in
  `extensions.risu_folder`. A module's regex scripts, triggers, toggles and other settings are kept in
  `extensions.risuai`, and its asset files as `data:` URIs there. A `.risum` that fails any step is "That RisuAI module
  is damaged", and so is a module CHARX that holds a nested zip. `.risum` files are found in directories like cards.
  A card CHARX that carries a `module.risum` imports as a card, keeping the module as a file of the card; import the
  `.risum` on its own to edit its lorebook. The RPack byte table that `.risum` files need
  (`packages/core/src/container/rpack-table.json`) is a clean-room table released into ccedit under
  GPL-3.0-or-later; `rpack-table.md` beside it records where it came from.
- **Voxta:** a `.voxpkg` package and Voxta's loose `.zip` export, holding characters and memory books. Each
  character becomes a card (its thumbnail the main icon, its `Assets/` files embedded files, its linked memory books
  its lorebook) and each memory book a lorebook of its own; the package's details, scenarios and collections are kept
  under `extensions.voxta`. Colliding asset names get `-2`, `-3` suffixes, each recorded. `{{ char }}` and
  `{{ user }}` become `{{char}}` and `{{user}}`; other Scriban expressions are left as they are and listed. **This
  mapping is unverified against real Voxta exports**: no public sample exists, so the fixtures are built by hand from
  Voxta's published field list. **`.voxpak` and `.vxz` files are refused** ("Voxta's .voxpak format isn't documented;
  export as .zip from Voxta instead"). A `.voxpkg` is found in directories like a card; a `.zip` is read only when
  named on the command line.
- **AICC:** PNG cards from aicharactercards.com (spec `aicc_card`), mapped as V3. Its background, its behaviour rules
  and speech style, and its display name are folded in as judgements you can reject (they then stay in
  `extensions.aicc`). A card that embeds its original V2/V3 card is built from that original, with a judgement for each
  field AICC's copy changed. Everything else is kept in `extensions.aicc`. Read only; ccedit never writes this format.
- **V1 cards** that carry old text-generation keys still read as V1.

**Files that hold several items.** A Voxta package holds several characters and books; every other file holds one.
`inspect` lists the items (`items 4`, then `item 1 Mira (<id>)` and its details, and `"item": {"id", "label"}` in
`--json`). `upgrade` writes one output per item, named `<file base>.<item name>.<target>.<ext>` (the item name made
safe as for an untitled card: `harbour.Mira.v4+v31.charx`, `harbour.Mira-s-memories.v4.json`; with `--format
folder`, `harbour.Mira.v4/`), prints and reports each as `harbour.voxpkg (Mira)`, and records the item id as
`extensions.ccedit.source.item`. `--image` sets one card's picture, so it refuses a file of several items. Two items
with the same name would get the same output name: neither is written, and the run says so. In code, `liftFile`
refuses such a file (`ReadError("multiple")`); `liftFileItems` returns one lifted item per character or book.

## Card folders

A card folder is a V4 card or lorebook written as files, so it can be edited in any text editor and kept in git with
readable diffs: prose as Markdown, one folder per lorebook entry, and the picture and embedded files as themselves.
`ccedit pack` rebuilds the card from it exactly: the same document, with the same key order, and the same picture
and files byte for byte. Nothing else (no `--image`) is needed.

```
kaylee.v4/
  ccedit-folder.json      {"format": 1, "kind": "card", "container": "png", "source": {"fileName", "sha256"}}
  card.json               the card, each split-out field replaced by {"$file": "<path>"}
  text/description.md     and personality.md, scenario.md, first_mes.md, mes_example.md, system_prompt.md,
                          post_history_instructions.md, creator_notes.md, appearance.md (fields present only)
  greetings/alternate/001.md 002.md …
  greetings/group/001.md …
  lorebook/book.json      the lorebook, its "entries" replaced by "order": [entry ids]
  lorebook/entries/<id>/entry.json    the entry, its "content" as {"$file": "content.md"}
  lorebook/entries/<id>/content.md
  assets/<path>           each embedded file (embeded://<path>), unchanged
  picture.png             the PNG/APNG picture, unchanged (animation kept)
```

- A standalone lorebook has `ccedit-folder.json` (`"kind": "lorebook"`), `book.json` and `entries/` at the top.
- `container` is the container the card came from (`json`, `png`, `charx`): `pack --format same` (the default)
  writes that one again. `source` names the file it was unpacked from; `--no-provenance` leaves it out.
- `ccedit-folder.json` also records the asset order. A hand-edited asset list that names a path outside `assets/` or
  repeats one is reported.
- **Text files** hold the text exactly, plus one final newline, which pack removes again (so an editor that adds
  one changes nothing). Line endings are never rewritten. A text file that isn't UTF-8 is refused.
- **Entry folders** are named by the entry's `id` when it is made of letters, digits, `_` and `-` (at most 64, and
  no other id of the book equal to it ignoring case), else `e-` and 16 hex digits of the id's sha256. `order` lists
  ids, so entries are reordered there, not by renaming folders.
- Files and folders whose name starts with `.` (`.git/`, `.DS_Store`, editor swap files) are ignored. **Links are
  never followed**: a link inside a folder, or a link given as the folder to pack (`pack <link>` or `pack <link>/.`),
  is refused with a problem.
- A CHARX card's picture is its main icon, kept under `assets/`; the `data:` URIs of a JSON card stay in
  `card.json`. A few cards can't be written as a folder exactly (an object with a `"$file"` key, entries without an
  id or with repeated ids, an embedded asset whose file is missing); those fail with every reason listed.
- `unpack` also refuses a lorebook that has its own `order` key (the folder's `order` would clash with it).
- `unpack` refuses control characters in the paths it would write.
- `unpack` refuses names that collide after NFC normalization, ignoring case (they would clash on some systems).
- `unpack` refuses an asset path with a segment starting with "." (pack ignores dot entries).

Writing folders:

- `ccedit unpack kaylee.png -o cards` (the same as `export --format folder`) reads V4 cards;
  `ccedit upgrade kaylee-v2.png -o cards --format folder` upgrades an older card into a folder in one step.
- Each card becomes `<out>/<name>.v4/`. A folder is V4 only: `--format folder` with `--target v31` or `v4+v31` is
  refused before anything is written (pack the folder with `--target` instead).
- **A folder that exists and isn't empty is never replaced**, with or without `--force`: it may hold your edits. That
  card fails and the rest go on. An existing empty folder is replaced.
- Each folder is written to a temporary folder beside it and renamed into place only when complete, so a half-written
  folder never sits under the real name. As for files, no output may be, contain, or write through a link to an input.
  A folder path that is a link to a folder holding an input refuses the whole run; any other link there blocks only
  that card. A `..` in an `-o` or folder operand goes where the system takes it, also through a link.
- `-r` never reads a card folder's files as cards.

Packing folders:

- `ccedit pack cards/kaylee.v4 -o out` writes `out/kaylee.v4+v31.png`: `<name>.<target>.<ext>`, where `<name>` is the
  folder's name without one trailing `.v4`, so a packed folder gets the name `export kaylee.png` gives (a folder you
  made yourself, such as `mycard/`, keeps its whole name: `mycard.v4+v31.png`). A later `export -r` or `upgrade -r`
  over the output folder skips it as an earlier ccedit output. With
  `-r`, every folder holding `ccedit-folder.json` under the folders given is packed, keeping sub-folders under `-o`.
- `--format`, `--target`, `--v4-only`, `--report` and exit codes are those of `export`. Provenance records the
  folder's whole name (`kaylee.v4`) as `fileName` and a sha256 over its files (paths and contents; dot files left
  out) as `sha256`; `--force` replaces an earlier output of a folder with the same name.
- A folder being packed is an input: `-o` (or `--report`) inside it is refused before anything is written.
- A folder with problems (a stray file, a missing file, a malformed marker, entries and `order` that disagree, an
  `entry.json` id that doesn't match its folder's name, …) is not packed: every problem is listed with its code, and
  the other folders are packed.

A git workflow:

```sh
ccedit upgrade kaylee.png -o cards --format folder --guesses accept   # once: the card as a folder
cd cards && git init && git add kaylee.v4 && git commit -m "Kaylee as imported"
# edit kaylee.v4/text/description.md, lorebook entries, … in any editor; review with git diff
ccedit diff ../backup/kaylee.v4 kaylee.v4      # field by field against an older copy (a folder or a V4 card)
ccedit pack kaylee.v4 -o ../out                 # ../out/kaylee.v4+v31.png
```

## Web editor

`apps/web` is a browser editor over the same core. Import cards (drop files or folders anywhere, use **Import** or
**Import folder…**, or paste JSON) or start one with **New**, review each upgrade's judgements and losses, edit the
card as V4, see validation problems as you type, and export it as V4, V4 + V3.1 or V3.1, in JSON, PNG or CHARX.

The editor's tabs: **Character**, **Greetings**, **Lorebook** (decorator controls, per-entry translations), **Assets**
(previews, add, replace, remove, reorder, main icon), **Scripts** (each with a **Test** panel), **Variables**,
**Locales** (translations, with a marker when a translation is older than its base text, and **Mark as up to date**),
**Meta & rating** (rating, content warnings, license, point of view, narration, and the kept originals under
`extensions.ccedit`), **Picture** (appearance; the picture prompt for any model, with an expression text for each of
the eight expressions; an entry per family of picture models, Appendix G, with its own prompts, model file, LoRAs,
seed and settings; and a preview of which prompt an application would choose for a family, a file's hash and an
expression), **Voice** (the voice in words, and each speech engine's own settings), **Raw JSON** and **Original**.

- **Sort** (beside the search box) orders the card list by **Name** (the default), **Last edited** (newest first),
  **Creator** (cards with no creator last), **Problems** (most errors first, then most judgements to review) or
  **Source form**. Ties go by name. The choice is remembered in this browser; where storage is blocked (a private
  window) the list falls back to Name.
- **Import folder…** reads a folder (it never writes to the folder): every `.json`, `.png`, `.apng`, `.charx`, `.risum`
  and `.voxpkg` file at any depth.
  Dropping a folder anywhere does the same. Other files, hidden ones (any name starting with ".", such as `.git/` or
  `.DS_Store`) and card folders (a folder holding `ccedit-folder.json`, listed as "a card folder — pack it with
  `ccedit pack`") are skipped and counted. Cards are imported 20 at a time with a progress line and **Cancel**
  (cards already imported stay), and it ends with a summary such as "Imported 271 cards; 30 already in the
  workspace; 11 failed; 41 other files skipped". Duplicates and pictures that hold no card (artwork, or SillyTavern's
  expression sprites in `characters/<name>/`) are counted there, not listed one by one ("28 pictures with no card
  skipped"); card-less pictures are also listed once per folder ("characters/Seraphina: 28 pictures with no card,
  skipped"), and every other failure is listed. When the cards may not fit in the browser's storage it asks first.
  A second drop while an import runs is ignored ("An import is already running"). If the tab loses the edit lock it
  stops with "Stopped: this tab became read-only after N of M files."
- Picking or dropping three or more loose files with **Import** works the same way (storage check, 20 at a time,
  **Cancel**, a summary), except that nothing is skipped: a file that isn't a card fails with its reason. One or two
  files import at once, with no summary.
- **View a picture full size:** click a card's thumbnail in the list, or a picture in the Assets tab. **Fit** shows
  the whole picture, **100%** its natural size; the pixel and file size are shown below, and animated PNGs play.
  Escape closes it. It changes nothing, so it works in a read-only tab, as Sort does.
- **SillyTavern World Info** exports (a lorebook whose `entries` is an object keyed by uid) are read as lorebooks,
  here and in the CLI (`inspect`, `validate`, `upgrade`), as the character-card-specs reference app reader reads them
  (`references/app-readers.md`, ST-WI steps): the book SillyTavern makes when it puts a world into a card, entries in
  the file's key order, SillyTavern's settings in each entry's `extensions`, so they become decorators as for a
  SillyTavern character book. Fields the conversion leaves out are kept in `extensions.ccedit.original`. The book is
  named from the file's name without its extension. The list shows them as "st-world-info → V4 · lorebook".
- **Agnai, RisuAI and Voxta files** (see Imports from other apps) import as cards do; **Import** also offers
  `.risum`, `.voxpkg` and `.zip`. Each character and book of a Voxta package is a card of its own in the list, shown
  "from harbour.voxpkg"; its Original is the whole package, and **Reset** and **Re-upgrade** take that item out of it
  again (**Download original** gives the whole package). Importing the package again lists each item already in the
  workspace; a removed item is imported again on its own. Backups keep which item each card is.
- A newly typed licence URL must be `https` and needs an id. Variables whose value is not text are shown read-only
  in the Variables tab (edit them in Raw JSON).
- A translation is **stale** whenever a fingerprint that differs from its base text exists (V4 §6.5), even when the
  translation is empty. The book-level localizations (the lorebook's own name and description) get no stale markers
  and no lint.
- **New** (above the card list) makes a **Blank card** or a **Blank lorebook** and opens it on its Character (or
  Lorebook) tab. Empty required fields, the name first, show as ordinary warnings in Problems.
- **Extract as standalone lorebook** (Lorebook tab) copies the card's lorebook into a new lorebook: entries, their
  ids, decorators, the book's translations and every extension unchanged, named after the book or "‹card name›
  lorebook". The card itself is not changed. It is disabled, with the reason, when the card has no lorebook or the
  lorebook has no entries.
- A card made with New or Extract is marked **new** or **extracted** in the list where an imported card shows its
  source form. It has no original file, so it has no Original tab, Download original, Reset, Re-upgrade or Review
  panel. Undo and redo, backup and restore, remove and export work as for any card; its export is named after the
  card (`Sir-Reginald-the-3rd.v4.json`, or `untitled.v4.json` while it has no name), and its provenance records
  that it was made in the editor instead of a source file name.
- **Export** offers the target as well as the format. PNG and CHARX default to V4 + V3.1; JSON to V4. Before you
  confirm, the dialog lists each card's down-conversion changes (what V3.1 keeps under `extensions.ccedit.v4`, or
  drops when you choose **Drop it**). PNG needs a main picture or an embedded main icon: a card with neither (a new
  card, an imported JSON card) has PNG disabled with "Add a main picture in Assets to export as PNG", and JSON
  (V4) is chosen; CHARX stays available. To add one, use **Replace file…** on the main icon in Assets.
  **Tidy macros** (on by default) writes `{{User}}` as `{{user}}` in the exported file only; the card isn't changed.
- **Apply decisions file…** (Review panel) reads a decisions file, the one **Export decisions** writes and
  `ccedit upgrade --decisions` takes, and applies it to this card or to every imported card. Only judgements still
  pending are decided, and only where the same step met the same value at the same place; each changed card gets
  one undo step. It then says, for example, "Applied 12 of 40 decisions to 3 cards; 28 didn't match." A file that
  isn't a decisions file, or has another version, is refused with the reason and nothing changes. The summary also
  names any card that couldn't be changed.
- **Problems** runs the full lint set (decorators, including a trailing or doubled comma in a list decorator
  (`decorator-empty-list-item`, a warning whose fix removes the empty items), stale translations, legacy placeholders,
  duplicate extensions, icon count, asset ratings, missing alt text, invalid script patterns and regex keys,
  unresolved judgements, the same sentence in two places (`repeated-text`), pictures loaded from the web
  (`remote-image-link`, which also catches `//host` links and doesn't report lazy-loading `data-src`), weights,
  quality tags or LoRA tags in the picture prompt meant for any model (`picture-top-level-syntax`), engine keys that
  aren't lowercase or name a file (`picture-engine-key`), expression names outside the eight (`expression-name`),
  LoRAs with a weight but no file named (`lora-without-file`), all advice only, greetings that read like a character
  sheet or run past 6,000 characters (`greeting-holds-definitions`, advice only), misspelt or oddly written macros
  (`macro-spelling`), lorebook entries that never fire (`entry-never-triggers`) or fire on nearly every message
  (`entry-key-too-common`), example dialogue without `<START>` (`examples-without-start`), cards with no greeting
  (`greeting-empty`) and empty entries (`entry-empty`)) in a background Worker, a moment after you stop typing. Many
  problems offer a quick fix. The Worker lives for the page.
- **Pattern tester:** a script's Test panel runs its pattern on sample text in a separate Worker with a 250 ms limit;
  a pattern that takes longer is stopped and reported as "pattern too slow". The sample is capped at 100,000
  characters and the whole reply at 200,000 (output, match text and groups, at most 20 groups per match). Patterns
  are never run anywhere else: the core only compiles them to report invalid ones.

### Build and open

```sh
pnpm install
pnpm build:web       # static folder: apps/web/dist/
pnpm build:offline   # one self-contained file: apps/web/dist-offline/ccedit.html
```

- **Static folder:** serve `apps/web/dist/` over http, for example with
  `pnpm --filter @ccedit/web run preview` (then open http://127.0.0.1:4173/), or put it on any static host;
  all its paths are relative. Chromium refuses to run this folder from `file://` (module scripts are blocked there),
  so serve it.
- **Offline file:** open `apps/web/dist-offline/ccedit.html` straight from disk (double-click it, or a `file://`
  URL). Everything is inside that one file; copy it wherever you like. No server, no install.

### Install as an app, and offline use

The static folder is an installable app. Served over https (or from `localhost`), it installs a service worker
that keeps a copy of the editor's own files, so the page also opens and works with no network. Chrome and Edge show
**Install** in the toolbar when they offer to install it, and also have their own install button in the address
bar; in other browsers use the browser's own install or "add to home screen" menu, where it has one. The installed
app is the same page with the same IndexedDB data.

- The worker only stores and serves the editor's own files. Cards never go over the network, so it never sees any.
- When a new version of the static folder is on the server, a banner says "A new version of the editor is ready."
  Nothing reloads on its own. **Reload** saves your pending typing and edits first, then switches to the new version.
  If something couldn't be saved, it says so and doesn't reload; back up first. A read-only tab just reloads.
- When another tab installs an update, an older tab keeps running the old version, and while offline it may not be
  able to start its background checks until it reloads, which its own update banner offers.
- The offline file (`ccedit.html`) has no service worker and doesn't install: browsers don't run service workers
  from `file://`. It still opens from disk as before, with no server and no network.

### Your data stays in the browser

- Cards, their review state, their pictures and the exact bytes of every imported file are kept in the browser's
  IndexedDB on your machine. Nothing is uploaded anywhere: the page's Content Security Policy lets it load only its
  own files (the offline file needs inline scripts, and starts its Workers from `blob:` URLs, but blocks every
  network request), so even a stray request would be refused by the browser.
- Edits save automatically (a few hundred milliseconds after you stop). Undo and redo (Ctrl/Cmd+Z,
  Ctrl/Cmd+Shift+Z) work per card for the session, up to 500 steps per card and 64 MiB of history for the whole
  workspace (text and pictures, each picture counted once). Over that, the oldest steps of the card you used
  longest ago go first. Cards you are not looking at are dropped from memory once saved and read back when you open
  them again; their undo history stays. A refused undo shows in the status bar for 8 seconds.
- **Finish review** clears that card's undo history, and asks first. **Reset** discards the edits made since import
  and clears undo, and asks first. The imported original is kept and never changed.
- Browsers keep one shared storage area for all pages opened from `file://`, so another local HTML file could read
  it. If that matters, use the static folder from a server instead.
- **Memory mode:** if the browser won't let the editor store data (some private windows, some `file://` setups), it
  says so in a banner that stays up: "This browser won't let the editor keep data here. Nothing survives a reload —
  use Back up workspace." The banner also says why: no IndexedDB, a refused test write, a database that wouldn't
  open, or one that couldn't be upgraded to this version (it is left as it was). Everything works, but only until
  the tab closes.
- Browsers may clear stored data under storage pressure even outside memory mode. Back up.

### Back up and restore

- **Back up workspace** downloads `ccedit-backup-<yyyy-mm-dd>.zip`: every card, its review state, its pictures and
  files, and the original files byte for byte (a card made in the editor has none). Backups made before phase 4
  still restore.
- **Restore…** adds the cards of such a zip to the workspace. A card whose id is already there asks: **Replace** it,
  or **Keep both** (the restored copy gets a new id). Dismissing that question skips the card, and the result
  reports it as cancelled. A backup from a newer version of the editor is refused with a message.
- A backup holds at most 100,000 files and 2 GiB of them in all, the most a backup is restored with; a larger one is
  refused when it is made, with a message to back up fewer cards at a time, not written and found unreadable later.
  A card that passes a limit on its own (about 99,997 asset files or more beside its card, original and review files,
  or 2 GiB of them) can't be backed up in any set, and the message names it. So does an asset or original name that
  takes more than 65,535 bytes as a backup's member name (a key is percent-encoded there: `/` takes 3 bytes, and a
  character of 3 UTF-8 bytes takes 9).
- Restore checks what it reads instead of trusting it: each card's list entry (name, error and pending counts,
  picture) is worked out again from the card, and a card whose review data has the wrong shape fails on its own
  with the reason.

### Never write-back

The editor never asks for write access to any file, so it cannot change an imported original. Every export is an
ordinary browser download under a new name: `<name>.<target>.<ext>` (`.v4.`, `.v4+v31.` or `.v31.`; a lorebook is
always JSON; an `.apng` is written as PNG), and several cards at once download as one `ccedit-export.zip`. Removing
an asset on the Assets tab never touches the imported file. **Download original** on the Original tab gives back the
imported bytes unchanged. A test scans the built app and the sources for file-writing browser APIs
(`showSaveFilePicker`, `createWritable`, `showDirectoryPicker`, `showOpenFilePicker`) and fails if any appears.

As on the command line, no V2 `chara` chunk is written: SillyTavern builds that read only `chara` won't see an
exported PNG.

### One editing tab

Only one tab edits at a time. Another tab of the editor is read-only and shows a **Take over** button. A normal
hand-over blocks typing in the first tab, saves its pending typing, then gives the other tab the lock. A tab that
was busy or suspended for a few seconds (a large backup, a sleeping laptop) does not give up at once: it blocks
typing, writes nothing, and checks whether another tab took over meanwhile. If none did, it goes on editing with
nothing lost; if one did, it discards its unsaved typing (the other tab's edits are newer), says "Unsaved changes
from before the pause were not kept", and reloads. Backup and export started during that check wait for it to end.
A restore or reset checks before each write that this tab is still the editor; if another tab took over meanwhile
(a long restore can stall the tab), it stops with a message saying how far it got, and an open "This card is already
here" question closes. A read-only tab exports and backs up what is stored, so it includes the editing tab's saved
changes. Closing or reloading the page saves pending typing and autosaves first, then hands the lock on; leaving
while typing or a save is still pending asks first.

### Browsers

Current and previous Chrome/Edge and Firefox, desktop. The Playwright suite runs both browsers against both builds
(`pnpm e2e`, after `pnpm exec playwright install chromium firefox` once). Safari is not tested, and not blocked.

## Layout

```
packages/core/src/
  json.ts patch.ts model.ts recorder.ts text.ts decorators.ts errors.ts detect.ts version.ts
  assets.ts                    asset helpers
  decorator-table.ts           the known decorators of V4 §9.3 (argument shapes, values, order rule)
  decorator-run.ts             parseRun / serializeRun: a content's leading @@ run, raw lines kept byte for byte
  diff.ts                      diff / takeDiff (re-upgrade, ccedit diff)
  folder/                      index.ts: unpackCard / packFolder / folderDigest (card folders, pure: no file system)
  names.ts                     output names <base>.<target>.<ext>, OUTPUT_TARGETS (CLI and web)
  down/                        down.ts (v4AsV3: V4 → V3.1, CHANGES_V4 §12), appendix-f.ts (scripts back to
                               SillyTavern's form)
  container/                   png.ts (tEXt, APNG-safe), unpack.ts (JSON, PNG/APNG, CHARX)
  lift/                        lift.ts runs the steps; namespace.ts, card.ts, book.ts, entry.ts, pov.ts,
                               appendix-f-card.ts, appendix-f-entries.ts; file.ts (liftFile, applyGuesses)
  validate/                    index.ts (validate), schema.ts, lint.ts (RULES), rules/<rule-id>.ts (one file per lint
                               rule), schemas.generated.ts and validators.generated.ts (generated)
  write/write.ts               writeV4, writeCard (targets v4, v4+v31, v31), defaultTarget
  index.ts                     the public API; the core has no DOM and no Node APIs
packages/core/test/            unit, spec-suite and property tests; helpers/ holds shared test builders
packages/cli/src/              main.ts, args.ts, io.ts, inputs.ts, safety.ts (also writeFolder), report.ts, image.ts
                               (--image), folder.ts (reads card folders, never through a link),
                               commands/{inspect,validate,convert,upgrade,export,unpack,pack,diff}.ts
packages/cli/test/             end-to-end tests on temp directories; helpers.ts
packages/workspace/src/        the editor's behaviour without a DOM: stores (IndexedDB, memory), import, edits and
                               undo, review, original operations, export, backup/restore, the editing-tab lock
apps/web/                      React UI: src/ (components; the validation and pattern-tester Workers), test/ (jsdom
                               component tests, no-write-back and CSP checks), e2e/ (Playwright),
                               vite.config.ts and vite.offline.config.ts
fixtures/spec/                 the spec's fixtures, vendored (convert/, valid/, invalid/, containers/, apps/)
vendor/character-card-specs/   the reference TypeScript libraries (built), vendored for the cross-check test
fixtures/golden/               ccedit's own frozen corpus: inputs/, expected/ (its own output), fingerprint-texts.json
schemas/                       vendored JSON Schemas, v1 to v4
tools/                         vendor-specs.mjs
```

## Maintenance

`pnpm vendor-specs` reads the character-card-specs repository and writes nothing to it.

- `pnpm vendor-specs` copies `schemas/` (v1 to v4), `fixtures/` (to `fixtures/spec/`) and the licence from the
  character-card-specs repository (`--specs <dir>`, else `CCEDIT_SPECS`, else `../character-card-specs`), records its
  commit (`7344f8e`) in `schemas/SOURCE.md` and `fixtures/spec/SOURCE.md`, and regenerates
  `packages/core/src/validate/schemas.generated.ts` and `validators.generated.ts` from the V4 schemas. It also copies
  the built TypeScript reference libraries (`packages/ts/core/dist`, `packages/ts/app-readers/dist`) into
  `vendor/character-card-specs/` (test-only: tests import them by relative path; they are not bundled).
- Three spec suites run every vendored fixture: `spec-convert.test.ts` (each conversion case: the V4 output and its
  loss report), `spec-validate.test.ts` (each valid file, and each invalid file with an expected result, against the
  schema) and `spec-containers.test.ts` (each container case).
- `cross-check.test.ts` runs every input ccedit has (the vendored `fixtures/spec/`, `fixtures/golden/inputs/`,
  `fixtures/apps/`, `fixtures/world-info/`) through ccedit (extras off, `ccedit` keys removed) and through the
  vendored reference library, and compares what each reads, converts, reports as losses, accepts and writes, and the
  app readers' results. The known-differences list, `packages/core/test/cross-check-known.ts`, holds what is meant to
  differ, each with its reason (the exceptions in `docs/BEYOND-SPEC.md`). An unlisted difference fails the test, and
  so does a listed one that no longer differs. After a re-vendor the test shows what moved: a changed choice in the
  reference fails as a new difference, a choice ccedit now shares fails as a stale entry.
- `fixtures/golden/` is ccedit's own frozen corpus: inputs and the output ccedit gave them, which tests compare with
  no other converter. A deliberate change to the V3.1 export is frozen again with `CCEDIT_UPDATE_DOWN=1` (see
  `fixtures/golden/README.md`).

Checks: `pnpm build`, `pnpm typecheck`, `pnpm test`; for the editor, `pnpm release-check` (both web builds and the
Playwright suite too). The Playwright run serves the app on port 4173; set `CCEDIT_E2E_PORT` to use another port when
4173 is taken, for example by a `pnpm --filter @ccedit/web run preview` you are using.

Test temp folders go under the repo's git-ignored `.tmp/`, on disk rather than in a RAM-backed `/tmp`; set
`CCEDIT_TMPDIR` to use another folder. Each test removes its own, and `pnpm test` fails if one is left behind.

### Releasing

Nothing in the repository publishes on its own; publishing is a manual step.

1. Bump the version in every place that names it: `packages/core/src/version.ts` (`CORE_VERSION`, recorded as the
   converter in provenance) and the `version` of every `package.json` under `packages/` and `apps/`. The CLI's
   `--version` is taken from `packages/cli/package.json` when the bundle is built (`packages/cli/src/version.ts` holds
   no number). A test fails if the CLI's package.json and `CORE_VERSION` disagree.
2. Run `pnpm release-check`: build, type-check, both web builds, the tests, `pnpm pack-smoke` (packs the CLI, installs
   the tarball offline into a temporary project, runs `inspect`, `upgrade` and `export` on a test PNG, then `unpack`,
   `diff` and `pack`, checks every input is unchanged and that the repacked card equals a direct export byte for byte)
   and the Playwright suite.
3. From `packages/cli`: `npm publish --access public`. `prepack` builds `dist/ccedit.js` first.

Before the first publish, add a `repository` (and `homepage`) URL to `packages/cli/package.json` and a link to this
README in `packages/cli/README.md`. Neither exists yet, because the repository has no public URL yet.

## Specs

- Design: `docs/superpowers/specs/2026-11-22-character-card-editor-design.md`
- Web editor (phase 2): `docs/superpowers/specs/2026-11-22-ccedit-phase2-web-design.md`
- V3.1 output and editor completeness (phase 3): `docs/superpowers/specs/2026-11-23-ccedit-phase3-design.md`
- Authoring, hardening and distribution (phase 4): `docs/superpowers/specs/2026-11-23-ccedit-phase4-design.md`
- Card folders, diff and `--image` (phase 5): `docs/superpowers/specs/2026-11-23-ccedit-phase5-design.md`
- Library comforts, World Info and two lint rules (phase 6): `docs/superpowers/specs/2026-11-23-ccedit-phase6-design.md`
- Imports from Agnai, RisuAI and Voxta (phase 7): `docs/superpowers/specs/2026-11-23-ccedit-phase7-design.md`
- V3.1 round trip, lint off the autosave path and the backlog (phase 8):
  `docs/superpowers/specs/2026-11-23-ccedit-phase8-design.md`
- Conforming to character-card-specs, `--loss-report`, and what ccedit does beyond the spec (phase 10):
  `docs/superpowers/specs/2026-11-24-ccedit-phase10-design.md`, `docs/BEYOND-SPEC.md`
- The reference libraries' choices and a cross-check against them (phase 11):
  `docs/superpowers/specs/2026-11-24-ccedit-phase11-design.md`
- V3 export as the reference writes it (phase 12): `docs/superpowers/specs/2026-11-25-ccedit-phase12-design.md`
- Card V4: `specs/v4/SPEC.md` in character-card-specs (`../character-card-specs`); V3.1: `specs/v3.1/SPEC.md` there
