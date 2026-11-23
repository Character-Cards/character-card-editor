# Character Card Editor — Phase 5 (Card Folders, Diff and --image) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Write a V4 card or lorebook as a folder of files and rebuild it exactly (core `unpackCard` / `packFolder`, CLI `--format folder`, `unpack`, `pack`), compare two cards or folders (`ccedit diff`), and set a card's picture from the command line (`--image`).

**Architecture:** Core gains a pure `folder/` module mapping a V4 document plus binaries to a map of relative paths to bytes and back, with one `FolderError` listing every problem. The CLI gains a folder output format on `upgrade`/`export` (written to a temporary sibling and renamed into place, never replacing a non-empty folder), `unpack` as `export --format folder`, `pack` (folders in, the existing never-overwrite output pipeline out), `diff` (read-only), and `--image` on `upgrade`/`export`/`pack`.

**Tech Stack:** unchanged from phase 4 (Node 26, TypeScript 7.0.2, pnpm 10.33.0, Vitest 5.1.1, fast-check 4.11.0, esbuild 0.28.0 for the CLI bundle). No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-23-ccedit-phase5-design.md` ("§" below). It builds on `2026-11-22-character-card-editor-design.md` ("main §") and the phase 2–4 specs.

## Global Constraints

- **Originals are never overwritten.** The CLI never writes, replaces, renames or deletes an input. Inputs include card files, `--decisions` and `--image` files, and every folder given to `pack` / `diff`. The whole guard in `packages/cli/src/safety.ts` applies to every written path (realpath + dev/ino, exclusive temp + link/rename, never through a link). `--force` replaces only an earlier output whose provenance `fileName` matches the input (for `pack`: the folder's name), and never applies to folder outputs. Every CLI test runs through `cliKeeping` (inputs keep sha256 and mtime).
- **Folder outputs never replace anything.** A folder target that exists and isn't empty is refused for that card; the batch continues. A folder is written to a temporary sibling in the same directory and renamed into place only when complete.
- **Nothing lost silently.** Unpack writes every field, picture and binary; pack rebuilds them exactly. `packFolder(unpackCard(doc, kind, binaries, meta))` is deep-equal to `doc` with the same key order and byte-identical binaries. A folder with any problem builds nothing and lists every problem.
- **Purity.** `packages/core/src` (including `folder/`) has no `node:`, `process`, `Buffer`, `document`, `window`, `localStorage`; the purity test covers it. File-system walking lives in `packages/cli`.
- **`__proto__` safety.** Input-keyed assignments in core use `own()` (defineProperty).
- **Exit codes and reports** follow `export` for `pack` and folder output; `diff` exits 0 same / 1 different / 2 error and writes nothing.
- **Tooling:** ESM, TypeScript 7.0.2 strict, `.ts` relative imports, exact pins, no new dependency. CLI tests resolve `@ccedit/core` through its built output (`pnpm typecheck` / `tsc -b` before focused CLI runs).
- **Commits** are the user's own: no `Co-Authored-By`, no generated-by footer, no session links.

**User decisions (already made):**
- Phase 5 = card-forge comparison items 1–3: card folders, `ccedit diff`, `--image`.
- unpack/pack are pure functions in core; the CLI only walks folders.
- Each lorebook entry is a folder: `entries/<folder>/entry.json` + `content.md`.
- A folder is one more output format of `upgrade` and `export` (`--format folder`); upgrading an old card into a folder is one step; `unpack` is the short name for `export --format folder`.
- Unpack keeps every picture and embedded file, so pack never needs `--image` to rebuild what unpack wrote.
- Out of scope: localizations/scripts/variables as separate files, web "download as folder", configurable layouts, YAML.

---

## Tasks and owners

| Task | Name | Writer |
|---|---|---|
| 0 | Core `folder/`: `unpackCard`, `packFolder`, `FolderError`, round-trip properties | core5 |
| 1 | CLI `--image` on `upgrade` and `export` (shared helper for `pack`) | image5 |
| 2 | CLI folder output: `--format folder` on `upgrade`/`export`, `unpack` | cli5 |
| 3 | CLI `pack` | cli5 |
| 4 | CLI `diff` | cli5 |
| 5 | README "Card folders", main §13, pack-smoke additions, final verification | cli5 |

## Shared interfaces (binding)

```ts
// packages/core/src/folder/index.ts (Task 0) — exported from @ccedit/core
export type FolderFiles = Map<string, Uint8Array>;            // relative POSIX paths, no leading "/", no ".."
export type FolderContainer = "json" | "png" | "charx";
export interface FolderMeta { container: FolderContainer; source?: { fileName: string; sha256: string } }
export function unpackCard(doc: JsonObject, kind: "card" | "lorebook", binaries: Binaries, meta: FolderMeta): FolderFiles;
export function packFolder(files: FolderFiles): { doc: JsonObject; kind: "card" | "lorebook"; binaries: Binaries; meta: FolderMeta };
export type FolderProblemCode =
  | "bad-meta" | "stray-file" | "missing-file" | "bad-marker" | "not-json" | "not-utf8"
  | "entry-not-in-order" | "order-without-entry" | "duplicate-id" | "entry-id-mismatch";
export interface FolderProblem { path: string; code: FolderProblemCode; message: string }
export class FolderError extends Error { readonly problems: FolderProblem[] }
export const FOLDER_META = "ccedit-folder.json";
/** sha256 (hex) over the folder's sorted paths and contents — pack's provenance sha256 (Task 3). */
export function folderDigest(files: FolderFiles): Promise<string>;
// Binary keys: "embeded://<p>" ↔ "assets/<p>"; legacy "__asset:<p>" ↔ "assets/__asset/<p>"; binaries.image ↔ "picture.png".

// packages/cli/src/image.ts (Task 1)
/** Reads and checks an --image file (PNG signature). Returns its bytes, or a string saying why it can't be used. */
export async function readImageOption(path: string): Promise<Uint8Array | string>;
/** The card's binaries with the picture set, and the info Change recording it
 * ("picture added from <name>" / "picture replaced from <name>", step "cli.image", kind "info"). */
export function withImage(binaries: Binaries, bytes: Uint8Array, fileName: string): { binaries: Binaries; change: Change };
// --image with more than one card to write is refused before anything is written:
//   "--image sets one card's picture; give one input"

// packages/cli (Tasks 2-4)
// args: --format accepts "folder" on upgrade/export; new commands "unpack", "pack", "diff" in main.ts.
// Folder output name: `<base>.v4` directory, <base> as outputName computes it (outputName(..., "json", "v4") minus ".json").
// pack output: outputName(folderName + ".x", kind, format, target) — the folder's name is its base.
// pack provenance: { sha256: await folderDigest(files), fileName: folderName, form: "v4", converter: CORE_VERSION }.
```

## Cross-task agreements (binding)

- Task 1 is written from master (`8ff0f47`) in parallel with Task 0; Tasks 2–5 build on both.
- Task 3 uses Task 1's `readImageOption` / `withImage` for `pack --image` exactly as `upgrade`/`export` do.
- Task 5 owns every README edit (the "Card folders" section with the layout, `--image`, `diff`, `unpack`/`pack`) and the main §13 phase 5 entry; earlier tasks leave the README alone.

## Contract additions from Tasks 0-1 (accepted)

- Task 0: `card.json` holds `"character_book": {"$file": "lorebook/book.json"}` — the one marker in a non-string place.
  Every file under `assets/` is a binary and never `stray-file` (CHARX keeps unreferenced embedded files). `unpackCard`
  throws `FolderError` (existing codes) for a document a folder can't hold exactly — a `"$file"` key anywhere, a book
  with its own `order` key, entries without an id or with duplicate ids/folders, an `embeded://` URI with no file,
  unsafe/ambiguous asset keys — so the CLI catches it per card. Lone-surrogate strings stay inline; empty prose strings
  get files; empty greeting arrays get no folder; greetings are `greetings/{alternate,group}/NNN.md`.
- Task 0 (controller rulings): `packFolder` and `folderDigest` ignore every path with a segment starting with "."
  (`.git/`, `.DS_Store`, swap files); `unpackCard` never writes one (asset keys with a dot segment → `bad-marker`).
  Entry ids equal ignoring case both use the hashed `e-<16 hex>` folder; unpack refuses paths equal ignoring case
  (`bad-marker`); pack reports them as `duplicate-id` inside `entries/<folder>/`, `stray-file` elsewhere.
- Task 1: `image.ts` also exports `pictureRefusal(doc, kind, binaries, format, target)`: `--image` fails that card
  before planning when the output can't hold the picture (JSON output, a lorebook, `--format same` on a JSON card, CHARX
  without a `ccdefault:` icon), telling the user to use `--format png`. Card count for the one-card rule = card files
  found after skipping earlier ccedit outputs (directories and `-r` included), checked before any input is read.
  "replaced" = the card already had `binaries.image`. Task 2 skips `pictureRefusal` for `--format folder` and passes the
  pictured binaries to `unpackCard`; Task 3 calls `pictureRefusal` for `pack --image`.
