# @ccedit/cli

`ccedit` reads character cards in every form in use (V1, V2, V3, V3 with 3.1's keys, V4; JSON, PNG/APNG, CHARX),
upgrades them to Card V4 with a record of every change, validates them, and writes them as V4, as V3.1, or as V4
with a V3.1 companion, in JSON, PNG or CHARX.

**Your original files are never changed.** Every output is a new file named `<name>.<target>.<ext>`
(`kaylee.v4.json`, `kaylee.v4+v31.png`, `kaylee.v31.json`). Before writing anything, ccedit checks every output path
and refuses the whole run if one would be, replace, or write through a link to an input. `--force` replaces only an
earlier ccedit output of the same input, never an input. No option turns this off.

## Install

Needs Node 26 or later. The package has no dependencies.

```sh
npm install --global @ccedit/cli
ccedit --help
```

## Commands

```sh
ccedit inspect  <file|dir>… [--json] [-r]
ccedit validate <file|dir>… [--json] [-r]
ccedit upgrade  <file|dir>… -o <dir> [--format same|json|png|charx|folder] [--target v4|v4+v31|v31]
                [--v4-only keep|drop] [--decisions file.json] [--guesses fail|accept|reject] [--image pic.png]
                [--report out.json|out.md] [--no-provenance] [-r] [--force]
ccedit export   <file|dir>… -o <dir> [--target v4|v4+v31|v31] [--format same|json|png|charx|folder]
                [--v4-only keep|drop] [--image pic.png] [--report out.json|out.md] [--no-provenance] [-r] [--force]
ccedit unpack   <file|dir>… -o <dir> [--image pic.png] [--report out.json|out.md] [--no-provenance] [-r] [--force]
ccedit pack     <folder>… -o <dir> [--format same|json|png|charx] [--target v4|v4+v31|v31] [--v4-only keep|drop]
                [--image pic.png] [--report out.json|out.md] [--no-provenance] [-r] [--force]
ccedit diff     <a> <b> [--json]
ccedit --version
```

- **inspect** shows each file's container, the card payloads inside (and which one is read), its form, and how many
  changes an upgrade would make.
- **validate** checks V4 files against the Card V4 schema and the lint rules.
- **upgrade** lifts each card to V4 and writes it to `-o <dir>`. Where the upgrade has to guess (a judgement), the
  card is skipped unless `--guesses accept|reject` or a `--decisions` file settles it.
- **export** writes V4 cards as another target (`v4`, `v4+v31`, `v31`) or container without lifting anything.
- **unpack** (or `--format folder`) writes a V4 card as a card folder `<name>.v4/`: prose as Markdown, one folder per
  lorebook entry, the picture and embedded files as themselves. A folder that exists and isn't empty is never
  replaced. **pack** rebuilds the card from the folder exactly; the folder is never written.
- **diff** compares two V4 cards or card folders (exit 0 the same, 1 different, 2 an error); it writes nothing.
- **`--image pic.png`** makes a PNG the picture of the one card written.

`ccedit <command> --help` lists every option. The full documentation, including the web editor, is the
`README.md` at the root of the ccedit source repository.

## Licence

GPL-3.0-or-later; see `LICENSE`.
