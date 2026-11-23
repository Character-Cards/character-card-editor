# ccedit: character card editor and upgrader

Reads character cards in every form in use (V1, V2, V3, V3 with 3.1's keys, V4; JSON, PNG/APNG, CHARX), upgrades
them to Card V4 with a record of every change, validates them, and writes V4 JSON, PNG or CHARX.

**Your original files are never changed.** Every output is a new file named `<name>.v4.<ext>`. Before writing
anything, ccedit checks every output path and refuses the whole run if one would be, replace, or write through a
link to an input. No option turns this off.

Phase 1 (this repository state) is the core library and the command line.

## Build

Needs Node 26 and pnpm 10.

```sh
pnpm install
pnpm build
node packages/cli/dist/main.js --help
```

The build is plain `tsc`: the CLI and the core ship tsc-emitted JavaScript. The `ccedit` bin is
`packages/cli/dist/main.js`.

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
  container; lorebooks are always written as JSON. `--target v4` is the only target in phase 1 (`--target`
  and `--decisions` are accepted but refused for anything else).
- `-r` reads directories recursively; without it, only the files directly inside are read.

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
  `extensions.ccedit.original` in the output;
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
- Without `--force`, an existing output stops the run. Outputs are created by linking an exclusive temporary file
  into place, never by a replacing write, so writing needs a filesystem with hard links.
- SillyTavern scripts with `runOnEdit: true` stay unconverted (Appendix F.3 of the spec).
- Differences between this converter and the Python reference that were accepted on purpose are listed in
  `fixtures/golden/DIFFERENCES.md`.

## Layout

```
packages/core/src/
  json.ts patch.ts model.ts recorder.ts text.ts decorators.ts errors.ts detect.ts version.ts
  assets.ts                    asset helpers
  container/                   png.ts (tEXt, APNG-safe), unpack.ts (JSON, PNG/APNG, CHARX)
  lift/                        lift.ts runs the steps; card.ts, book.ts, entry.ts, pov.ts,
                               appendix-f-card.ts, appendix-f-entries.ts; file.ts (liftFile, applyGuesses)
  validate/                    schema.ts (Ajv), lint.ts, schemas.generated.ts (generated)
  write/write.ts               writeV4
  index.ts                     the public API; the core has no DOM and no Node APIs
packages/core/test/            unit, golden and property tests; helpers/ holds shared test builders
packages/cli/src/              main.ts, args.ts, io.ts, inputs.ts, safety.ts, report.ts, commands/{inspect,validate,upgrade}.ts
packages/cli/test/             end-to-end tests on temp directories; helpers.ts
fixtures/golden/               inputs/, expected/ (from the Python converter), MANIFEST.json, DIFFERENCES.md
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

Checks: `pnpm build`, `pnpm typecheck`, `pnpm test`.

## Later phases

- **Phase 2, web editor:** a browser workspace with a card list, a review panel for judgements, Character,
  Greetings and Lorebook tabs, a problems panel, and V4 export.
- **Phase 3, completeness:** V3.1 down-conversion and companion output, `ccedit export`, `--decisions` replay,
  the remaining editor tabs (Assets, Scripts, Variables, Locales, Meta), the full lint set, the script pattern
  tester, and batch export.

## Specs

- Design: `docs/superpowers/specs/2026-11-22-character-card-editor-design.md`
- Card V4: `../chatbot/docs/reference/character-card-spec-v3/SPEC_V4.md`
