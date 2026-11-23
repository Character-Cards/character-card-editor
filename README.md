# ccedit: character card editor and upgrader

Reads character cards in every form in use (V1, V2, V3, V3 with 3.1's keys, V4; JSON, PNG/APNG, CHARX), upgrades
them to Card V4 with a record of every change, validates them, and writes V4 JSON, PNG or CHARX.

**Your original files are never changed.** Every output is a new file named `<name>.v4.<ext>`. Before writing
anything, ccedit checks every output path and refuses the whole run if one would be, replace, or write through a
link to an input. No option turns this off.

Phase 1 is the core library and the command line; phase 2 adds a browser editor over the same core (see Web editor).

## Build

Needs Node 26 and pnpm 10.

```sh
pnpm install
pnpm build
node packages/cli/dist/main.js --help
```

The build is plain `tsc`: the CLI and the core ship tsc-emitted JavaScript. The `ccedit` bin is
`packages/cli/dist/main.js`. In this README, `ccedit` means `node packages/cli/dist/main.js`; to have a `ccedit`
command, define a shell alias such as `alias ccedit="node $PWD/packages/cli/dist/main.js"` from the repository root.

## Commands

```sh
ccedit inspect  <file|dir>… [--json] [-r]
ccedit validate <file|dir>… [--json] [-r]
ccedit upgrade  <file|dir>… -o <dir> [--format same|json|png|charx] [--guesses fail|accept|reject]
                [--report out.json|out.md] [--no-provenance] [-r] [--force]
```

- **inspect** shows each file's container, the card payloads inside (and which one is read), its form, and how
  many changes an upgrade would make.
- **validate** checks V4 files, as they are, against the Card V4 schema and the lint rules.
- **upgrade** lifts each card to V4 and writes it to `-o <dir>` (created if missing, and may be the inputs' own
  folder, since outputs never share a name with their source). `--format same` (the default) keeps the input's
  container, except that an `.apng` input is written as `.v4.png`; lorebooks are always written as JSON.
  `--target v4` is the only target in phase 1 (`--target` is refused for anything else), and `--decisions` is
  refused in phase 1.
- `-r` reads directories recursively; without it, only the files directly inside are read.
- Inputs are files and directories. There is no built-in glob: patterns such as `cards/*.png` are expanded by your
  shell. On Windows `cmd`, which doesn't expand them, pass directories instead.
- Files found in a directory keep their sub-folders under `-o` (`upgrade -r lib -o out` writes
  `lib/a/Alice.json` as `out/a/Alice.v4.json`), so cards with the same name in different folders don't collide;
  files named directly go straight into `-o`. If two cards would still be written to one name (for example
  `Alice.png` and `Alice.json` with `--format json`), those two fail, naming both, and the rest are written.
- Earlier ccedit outputs found in a directory are skipped, not upgraded again (one line each), so
  `upgrade lib -o lib` can be re-run with `--force` to replace its earlier outputs. A file counts as one only when
  it is named like an output (`<name>.v4.json`, `.v4.png`, `.v4.charx`) and carries `extensions.ccedit.source`; a
  renamed earlier output is upgraded like any other card. A file you name directly is always treated as an input,
  and protected as one.

Exit codes:

| Code | Meaning |
| --- | --- |
| `0` | success |
| `1` | an error: an unreadable file, a failed write, a schema error, a refused run, or "no card files found" |
| `2` | `upgrade` only: one or more cards were skipped because they need review (judgements) |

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
  reports. Outputs written with `--no-provenance` therefore can't be force-replaced later. `--force` never
  applies to inputs.
- Without `--force`, an existing output stops the run, and outputs are created by linking an exclusive temporary
  file into place, never by a replacing write. On a filesystem without hard links an exclusive copy is used
  instead; where neither works, that card fails with a message saying so.
- **PNG output carries only the `ccv4` chunk.** Readers that know only V2/V3 (for example SillyTavern) will not
  import an upgraded PNG until the V4 + V3.1 companion target ships in phase 3. Keep the originals for them.
- **Most real SillyTavern regex scripts stay unconverted.** A script with `runOnEdit: true` has no V4 equivalent
  (Appendix F.3 of the spec) and is left as it is, and most real SillyTavern scripts have it set.
- Differences between this converter and the Python reference that were accepted on purpose are listed in
  `fixtures/golden/DIFFERENCES.md`.

## Web editor

`apps/web` is a browser editor over the same core. Import cards (drop them anywhere, use **Import**, or paste
JSON), review each upgrade's judgements and losses, edit the card as V4 (Character, Greetings, Lorebook with
decorator controls, Raw JSON, Original), see validation problems as you type, and export V4 JSON, PNG or CHARX.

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

### Your data stays in the browser

- Cards, their review state, their pictures and the exact bytes of every imported file are kept in the browser's
  IndexedDB on your machine. Nothing is uploaded anywhere: the page's Content Security Policy lets it load only its
  own files (the offline file needs inline scripts but blocks every network request), so even a stray request would be refused by the browser.
- Edits save automatically (a few hundred milliseconds after you stop). Undo and redo (Ctrl/Cmd+Z,
  Ctrl/Cmd+Shift+Z) work per card for the session.
- **Finish review** clears that card's undo history, and asks first. **Reset** discards the edits made since import
  and clears undo, and asks first. The imported original is kept and never changed.
- Browsers keep one shared storage area for all pages opened from `file://`, so another local HTML file could read
  it. If that matters, use the static folder from a server instead.
- **Memory mode:** if the browser won't let the editor store data (some private windows, some `file://` setups), it
  says so in a banner that stays up: "This browser won't let the editor keep data here. Nothing survives a reload —
  use Back up workspace." Everything works, but only until the tab closes.
- Browsers may clear stored data under storage pressure even outside memory mode. Back up.

### Back up and restore

- **Back up workspace** downloads `ccedit-backup-<yyyy-mm-dd>.zip`: every card, its review state, its pictures and
  files, and the original files byte for byte.
- **Restore…** adds the cards of such a zip to the workspace. A card whose id is already there asks: **Replace** it,
  or **Keep both** (the restored copy gets a new id). Dismissing that question skips the card, and the result
  reports it as cancelled. A backup from a newer version of the editor is refused with a message.

### Never write-back

The editor never asks for write access to any file, so it cannot change an imported original. Every export is an
ordinary browser download under a new name: `<name>.v4.<ext>` (a lorebook is always `.v4.json`; an `.apng` becomes
`.v4.png`), and several cards at once download as one `ccedit-export.zip`. **Download original** on the Original tab
gives back the imported bytes unchanged. A test scans the built app and the sources for file-writing browser APIs
(`showSaveFilePicker`, `createWritable`, `showDirectoryPicker`, `showOpenFilePicker`) and fails if any appears.

PNG output carries only the V4 chunk, so apps that read only V2 or V3 cards will not read it until phase 3.

### One editing tab

Only one tab edits at a time. Another tab of the editor is read-only and shows a **Take over** button. A normal
hand-over blocks typing in the first tab, saves its pending typing, then gives the other tab the lock. A tab that
was busy or suspended for a few seconds (a large backup, a sleeping laptop) does not give up at once: it blocks
typing, writes nothing, and checks whether another tab took over meanwhile. If none did, it goes on editing with
nothing lost; if one did, it discards its unsaved typing (the other tab's edits are newer) and reloads. A read-only
tab exports and backs up what is stored, so it includes the editing tab's saved changes. Closing or reloading the
page while typing or a save is still pending asks first.

### Browsers

Current and previous Chrome/Edge and Firefox, desktop. The Playwright suite runs both browsers against both builds
(`pnpm e2e`, after `pnpm exec playwright install chromium firefox` once). Safari is not
tested, and not blocked.

### Not in the editor yet (phase 3)

V3.1 down-conversion and companion export, reading a decisions file back (writing one works: **Export decisions**
in the Review panel), and the Assets, Scripts, Variables, Locales and Meta & rating tabs.

## Layout

```
packages/core/src/
  json.ts patch.ts model.ts recorder.ts text.ts decorators.ts errors.ts detect.ts version.ts
  assets.ts                    asset helpers
  decorator-table.ts           the known decorators of V4 §9.3 (argument shapes, values, order rule)
  decorator-run.ts             parseRun / serializeRun: a content's leading @@ run, raw lines kept byte for byte
  diff.ts                      diff / takeDiff (re-upgrade)
  names.ts                     output names <base>.v4.<ext> (CLI and web)
  container/                   png.ts (tEXt, APNG-safe), unpack.ts (JSON, PNG/APNG, CHARX)
  lift/                        lift.ts runs the steps; namespace.ts, card.ts, book.ts, entry.ts, pov.ts,
                               appendix-f-card.ts, appendix-f-entries.ts; file.ts (liftFile, applyGuesses)
  validate/                    index.ts (validate), schema.ts, lint.ts, schemas.generated.ts and
                               validators.generated.ts (generated)
  write/write.ts               writeV4
  index.ts                     the public API; the core has no DOM and no Node APIs
packages/core/test/            unit, golden and property tests; helpers/ holds shared test builders
packages/cli/src/              main.ts, args.ts, io.ts, inputs.ts, safety.ts, report.ts, commands/{inspect,validate,upgrade}.ts
packages/cli/test/             end-to-end tests on temp directories; helpers.ts
packages/workspace/src/        the editor's behaviour without a DOM: stores (IndexedDB, memory), import, edits and
                               undo, review, original operations, export, backup/restore, the editing-tab lock
apps/web/                      React UI: src/ (components), test/ (jsdom component tests, no-write-back and CSP
                               checks), e2e/ (Playwright), vite.config.ts and vite.offline.config.ts
fixtures/golden/               inputs/, expected/ (from the Python converter), MANIFEST.json, DIFFERENCES.md,
                               fingerprint-texts.json
schemas/                       vendored V4 JSON Schemas
tools/                         golden/gen_golden.py, vendor-schemas.mjs
```

## Maintenance

Both scripts read the chatbot repository, found with `--chatbot <dir>`, else the `CCEDIT_CHATBOT` environment
variable, else `../chatbot`. Nothing in chatbot is ever written.

- `pnpm golden` regenerates `fixtures/golden/expected/` by running `companion/card_v4.py` from chatbot over
  `fixtures/golden/inputs/`. The TypeScript converter must match it (`packages/core/test/golden.test.ts`).
- `pnpm vendor-schemas` copies the V4 JSON Schemas from chatbot into `schemas/` and regenerates
  `packages/core/src/validate/schemas.generated.ts`.

Checks: `pnpm build`, `pnpm typecheck`, `pnpm test`; for the editor, `pnpm release-check` (both web builds and the
Playwright suite too).

## Later phases

- **Phase 3, completeness:** V3.1 down-conversion and companion output, `ccedit export`, `--decisions` replay and
  reading a decisions file back in the editor, the remaining editor tabs (Assets, Scripts, Variables, Locales,
  Meta & rating), the full lint set, and the script pattern tester.

## Specs

- Design: `docs/superpowers/specs/2026-11-22-character-card-editor-design.md`
- Card V4: `../chatbot/docs/reference/character-card-spec-v3/SPEC_V4.md`
