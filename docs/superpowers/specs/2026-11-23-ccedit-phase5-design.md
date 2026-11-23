# Character Card Editor, phase 5: card folders, diff and pictures from the command line

Status: design, approved section by section on 2026-11-23.
Parent specs: `2026-11-22-character-card-editor-design.md` ("main §") and the phase 2–4 specs ("phase N §").
Everything there still holds unless this document changes it. "V4 §" refers to `SPEC_V4.md` in chatbot.

## 1. Goal and scope

Phase 5 closes the gaps a comparison with card-forge (a CLI that splits cards into files for git) showed:

- **Card folders.** A V4 card or lorebook written as a folder of files — prose as Markdown, one folder per lorebook
  entry, pictures and embedded files as themselves — and rebuilt from it exactly (§2–§4).
- **`ccedit diff`.** A field-by-field comparison of two cards or folders (§5).
- **`--image`.** A card's picture set from the command line (§6).

**Binding rules carried over unchanged:** originals are never overwritten; nothing is lost silently; no network use
with card data; core purity (no `node:`, no DOM in `packages/core/src`).

**User decisions (2026-11-23):** items 1–3 of the card-forge comparison; unpack/pack are pure functions in core and
the CLI only walks folders; each lorebook entry is a folder (`entry.json` + `content.md`); a folder is one more output
format of `upgrade` and `export` (`--format folder`), so upgrading an old card into a folder is one step, and `unpack`
is the short name for `export --format folder`; unpack keeps every picture and embedded file, so pack never needs
`--image` to rebuild what unpack wrote.

Out of scope: translations (`localizations`) as separate files, scripts and variables as separate files, a web
"download as folder", configurable layouts, YAML.

## 2. The folder format

```
kaylee.v4/
  ccedit-folder.json      {"format": 1, "kind": "card", "container": "png", "source": {"fileName", "sha256"}}
  card.json               the card, with each split-out field replaced by {"$file": "<path>"}
  text/description.md     and personality.md, scenario.md, first_mes.md, mes_example.md, system_prompt.md,
                          post_history_instructions.md, creator_notes.md, appearance.md — only fields present
  greetings/alternate/001.md 002.md …
  greetings/group/001.md …
  lorebook/book.json      the book, with "entries" replaced in place by "order": [entry ids] (pack puts
                          "entries" back at that key's position)
  lorebook/entries/<folder>/entry.json    the entry, with "content" as {"$file": "content.md"}; always its real "id"
  lorebook/entries/<folder>/content.md
  assets/<path>           each embedded asset (embeded://<path>), bytes unchanged
  picture.png             the PNG/APNG picture, bytes unchanged (animation kept)
```

- A standalone lorebook: `ccedit-folder.json` (`"kind": "lorebook"`), `book.json` and `entries/` at the root; no
  `card.json`.
- `container` is the source's container (`json`, `png`, `charx`); `source` is informational and absent for a folder
  written from a card made in the editor.
- **Markers.** `{"$file": "<path>"}` keeps the field's place, so key order survives. Markers appear only where V4
  requires a string (the prose fields, each greeting, an entry's `content`), so they can't be mistaken for data;
  greetings arrays become arrays of markers.
- **Text files.** UTF-8, the string written exactly plus one final `\n`; pack removes exactly one final `\n` if
  present. Line endings are never rewritten. A text file that isn't valid UTF-8 is refused.
- **Entry folder names.** The entry's `id` when it matches `[A-Za-z0-9_-]{1,64}`, otherwise
  `e-<first 16 hex digits of sha256(id)>`. `order` lists ids, not folder names.
- **Pictures and files.** A PNG/APNG card's picture is `picture.png`; a CHARX card's picture is its main icon, an
  embedded asset under `assets/`. `data:` URI assets of a JSON card stay inside `card.json` as they are. Unpack keeps
  every picture and embedded file, and pack rebuilds the card from them with no other input.
- **Exact round trip.** `packFolder(unpackCard(doc, kind, binaries))` returns a document deep-equal to `doc` with the
  same key order, and the same binaries byte for byte.

## 3. Core API

```ts
// packages/core/src/folder/ — pure; works on relative POSIX paths
export type FolderFiles = Map<string, Uint8Array>;
export interface FolderMeta { container: "json" | "png" | "charx"; source?: { fileName: string; sha256: string } }
export function unpackCard(doc: JsonObject, kind: "card" | "lorebook", binaries: Binaries, meta: FolderMeta): FolderFiles;
export function packFolder(files: FolderFiles): { doc: JsonObject; kind: "card" | "lorebook"; binaries: Binaries; meta: FolderMeta };
export interface FolderProblem { path: string; code: FolderProblemCode; message: string }
export class FolderError extends Error { problems: FolderProblem[] }
```

`packFolder` checks the whole folder first and throws one `FolderError` listing every problem; nothing is built when
any exists. Codes:

| Code | Problem |
|---|---|
| `bad-meta` | `ccedit-folder.json` missing, not JSON, or of an unknown `format` / `kind` / `container` |
| `stray-file` | a file nothing references (including an asset file no asset points to) |
| `missing-file` | a `{"$file"}` marker or an embedded asset whose file is absent |
| `bad-marker` | a marker where V4 doesn't require a string, or a malformed marker |
| `not-json` / `not-utf8` | a JSON file that doesn't parse, a text file that isn't UTF-8 |
| `entry-not-in-order` / `order-without-entry` / `duplicate-id` | entry folders and `order` disagree |
| `entry-id-mismatch` | an `entry.json` `id` whose folder name isn't what §2's rule gives |

Schema validation and lint run after a successful pack, as for `export`: reported, not blocking.

## 4. CLI: folder output and `pack`

```sh
ccedit upgrade <file|dir>… -o <dir> --format folder [--guesses …] [--decisions …] [--report …] [-r]
ccedit export  <file|dir>… -o <dir> --format folder [--report …] [-r]
ccedit unpack  <file|dir>… -o <dir> [--report …] [-r]                 # = export --format folder
ccedit pack    <folder>…   -o <dir> [--format same|json|png|charx] [--target v4|v4+v31|v31] [--v4-only keep|drop]
                           [--image pic.png] [--report …] [--no-provenance] [-r] [--force]
```

**Folder output** (`--format folder` on `upgrade` / `export`, and `unpack`):

- V4 only: with `--target v31` or `v4+v31` the run is refused before anything is written ("a folder holds V4; pack it
  with --target to write V3.1"). `upgrade`'s judgements, `--guesses`, `--decisions` and `--report` are unchanged;
  `export`/`unpack` refuse a non-V4 card ("not a V4 card; run ccedit upgrade") and the batch continues.
- Each card becomes `<out>/<base>.v4/` (`<base>` as in `outputName`). An existing non-empty folder target is refused
  and `--force` does not apply to folders: a folder may hold the user's edits.
- Written to a temporary sibling and renamed into place once complete. The `safety.ts` guard applies to every path:
  never through a link, never onto or into an input.

**`pack`:**

- Folders given directly, or with `-r` every folder under them holding a `ccedit-folder.json`.
- `--format same` (default) is the folder's recorded `container`. `--target`, `--v4-only`, `--no-provenance`,
  `--report` and exit codes as `export`.
- Output `<folder name>.<target>.<ext>` via `outputName`. Provenance: `fileName` = the folder's name, `sha256` = sha256
  over the folder's sorted paths and contents; `--force` replaces only an earlier output whose provenance matches, as
  phase 3 ruled for files.
- A packed folder is an input: never written. `-o` inside a folder being packed is refused.
- A folder with problems: all of its `FolderError` problems are listed, nothing is written for it, the batch continues.

## 5. `ccedit diff`

```sh
ccedit diff <a> <b> [--json]
```

- Each side is a V4 card file or a card folder (a directory holding `ccedit-folder.json`). A side that isn't V4, or a
  folder with `FolderError` problems, exits 2 with the problems.
- Documents are compared with core `diff` (lorebook entries matched by `id`); the picture and each embedded asset are
  compared by sha256.
- Text: one line per difference — `~ <pointer>: <before> → <after>`, `+ <pointer>: <value>`, `- <pointer>: <value>`,
  `~ assets/<path> (contents differ)`, `+ picture.png`, … — values over 80 characters cut with "…". A card compared
  with a lorebook is different, with one line saying so.
- `--json`: `{ "same": boolean, "entries": [{ "path", "before", "after" }], "files": [{ "path", "change" }] }`.
- Exit 0 same, 1 different, 2 error. `diff` writes nothing.

## 6. `--image`

On `upgrade`, `export` and `pack`:

- The file must be a PNG (signature bytes) or the run fails before anything is written. It is an input: never an
  output path (as `--decisions`).
- Refused when the run would write more than one card: "--image sets one card's picture; give one input".
- It becomes the card's picture exactly as one read from a PNG input; an `info` Change records "picture replaced from
  <name>" or "picture added from <name>"; with `--image` the writer's `no-image` error can't occur.
- Never needed to rebuild a folder unpack wrote (§2).

## 7. Error handling

| Situation | Behaviour |
|---|---|
| `--format folder` with a V3.1 target | refused before anything is written |
| Folder target exists and isn't empty | that card refused; the batch continues |
| Folder with problems (pack, diff) | every problem listed; nothing written for it; diff exits 2 |
| `-o` inside a folder being packed | refused before anything is written |
| `--image` not a PNG / with several cards | refused before anything is written |
| Non-V4 card for `export`/`unpack`/`diff` | that card fails with "not a V4 card; run ccedit upgrade" |

## 8. Testing

- Core: unpack → pack deep-equal with the same key order and identical binaries on all 19 golden cards (PNG, APNG and
  CHARX pictures byte-identical) and in a fast-check property; every `FolderProblemCode` has a test; an editor's
  added final newline changes nothing; non-UTF-8 refused; the purity test covers `folder/`.
- CLI (every test through `cliKeeping`: inputs, `--image` files and packed folders keep their sha256 and mtime):
  `upgrade --format folder` from a V2 PNG then `pack` back to PNG; folder targets never replaced; `pack` provenance and
  `--force`; `-o` inside a folder refused; `diff` text, JSON and all exit codes; `--image` refusals, Change and a JSON
  card written as PNG.
- `pack-smoke` additionally runs `unpack` and `pack` through the installed package.

## 9. Order of work

1. Core `folder/`: unpackCard, packFolder, FolderError, round-trip properties.
2. CLI folder output (`--format folder`, `unpack`).
3. CLI `pack`.
4. CLI `diff`.
5. `--image`.
6. README (a "Card folders" section with the layout), main §13 entry for phase 5, pack-smoke additions, final
   verification.

## 10. Open questions

None blocking.
