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
// pack provenance: { sha256: await folderDigest(files), fileName: folderName, form: "v4" (card) / "lorebook-v4" (lorebook), converter: CORE_VERSION }; output base = folder name minus one trailing ".v4".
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

---

### Task 0: Core `folder/`: `unpackCard`, `packFolder`, `FolderError`, `folderDigest`

**Goal:** A pure core module that writes a V4 card or lorebook plus its binaries as a map of relative paths to bytes (§2) and rebuilds it exactly, reporting every problem of a folder in one `FolderError` (§3); folders are git- and case-insensitive-file-system safe (dot entries ignored, no two paths equal ignoring case).

**Rulings applied (controller, 2026-11-23):** the lorebook is the one non-string marker place (`"character_book": {"$file": "lorebook/book.json"}`); every file under `assets/` is a binary, never `stray-file`; `unpackCard` throws `FolderError` for documents a folder can't hold exactly; lone-surrogate strings stay in the JSON, empty prose fields get a file, empty greeting arrays get no folder; the property's generators live in the test file; paths with a segment starting with "." are ignored by pack and never written by unpack; entry folder names are unique ignoring case.

**Depends on:** nothing (master `8ff0f47` + plan head). Tasks 2–5 use its exports from `@ccedit/core`.

**Files:**
- Create: `packages/core/src/folder/index.ts` (`FolderFiles`, `FolderContainer`, `FolderMeta`, `FolderProblemCode`, `FolderProblem`, `FolderError`, `FOLDER_META`, `unpackCard`, `packFolder`, `folderDigest`)
- Modify: `packages/core/src/index.ts` (export them)
- Modify: `packages/core/test/purity.test.ts` (asserts `folder/index.ts` is among the files checked)
- Test: `packages/core/test/folder.test.ts`

**Acceptance Criteria:**
- [ ] For all 19 golden inputs (lifted with `liftJson`, every `embeded://` asset given a file), `packFolder(unpackCard(doc, "card", binaries, meta))` gives `JSON.stringify`-identical `doc` (same key order), the same `kind` and `meta`, and byte-identical binaries — as JSON, with an APNG `picture.png`, and re-read from a CHARX written by `writeV4` (main icon under `assets/assets/icon/images/main.png`).
- [ ] The same holds in fast-check properties over generated V4 cards (prose with CRLF, BOM, lone surrogates, trailing newlines; greetings; entries with string, odd and whole-number ids; extra JSON; picture; embedded assets) and standalone lorebooks.
- [ ] Layout: `ccedit-folder.json` `{"format":1,"kind","container","source"?}`; `card.json` with `{"$file"}` markers for each string prose field (`text/<field>.md`, empty strings too), each string greeting (`greetings/alternate/001.md`, `greetings/group/001.md`, …; an empty array stays `[]` with no folder) and `data.character_book` (`lorebook/book.json`); `book.json` with `order` (entry ids) where `entries` was; `entries/<folder>/entry.json` with its real `id` and `content` as `{"$file": "content.md"}`; folder = id when `[A-Za-z0-9_-]{1,64}` matches `String(id)` and no other id of the book equals it ignoring case, else `e-` + 16 hex of sha256 (so "A" and "a" both hash); `picture.png`; `embeded://p` → `assets/p`, `__asset:p` → `assets/__asset/p`; `data:` URIs stay in `card.json`; a standalone lorebook has `book.json` + `entries/` at the root and no `card.json`.
- [ ] Text files are the string plus one `\n`; pack removes one final `\n` if present; CRLF and a BOM are kept; a file without a final newline is taken as is; a non-UTF-8 file is `not-utf8`.
- [ ] Every `FolderProblemCode` has a test; several problems in one folder are all reported in one `FolderError` and nothing is returned.
- [ ] `unpackCard` throws `FolderError` for a document a folder can't hold exactly (an object with a `"$file"` key, a book with its own `order` key, an entry without a string/whole-number id, two entries with one id or folder, an `embeded://` asset with no file, a binary key with no safe path).
- [ ] Dot entries: a folder with `.git/config`, `.DS_Store`, `lorebook/entries/x/.content.md.swp` and `assets/.hidden` packs identically (ignored, not read); unpack refuses an asset key with a segment starting with "." (`FolderError`, `bad-marker`); a marker to a dot file is `bad-marker`.
- [ ] Case: ids "A" and "a" get two hashed folders and round-trip; asset paths equal ignoring case (or a file equal to a folder ignoring case) are refused on unpack (`bad-marker`); pack reports two paths equal ignoring case as `duplicate-id` under `entries/<folder>/`, `stray-file` elsewhere.
- [ ] `folderDigest` is a sha256 hex independent of Map insertion order, leaves out dot paths, and changes with any path or content.
- [ ] The purity test checks `folder/index.ts`.

**Verify:** `pnpm vitest run packages/core/test/folder.test.ts packages/core/test/purity.test.ts` → 2 files, 166 tests pass (folder 107); `pnpm typecheck` exits 0; `pnpm test` → 110 files, 1542 passed, 8 skipped.

**Steps:**

- [ ] **Step 1: Write the failing tests**

Create `packages/core/test/folder.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { readFileSync, readdirSync } from "node:fs";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { liftJson } from "../src/lift/lift.ts";
import { liftFile } from "../src/lift/file.ts";
import { writeV4 } from "../src/write/write.ts";
import type { Json, JsonObject } from "../src/json.ts";
import type { Binaries } from "../src/model.ts";
import {
  FOLDER_META, FolderError, folderDigest, packFolder, unpackCard,
  type FolderFiles, type FolderMeta, type FolderProblemCode,
} from "../src/folder/index.ts";
import { makePng } from "./helpers/png.ts";
import { book, card, entry } from "./helpers/lint.ts";

const root = new URL("../../../fixtures/golden/inputs/", import.meta.url);
const inputs = readdirSync(root).filter((f) => f.endsWith(".json")).sort();
const lifted = (file: string): JsonObject => liftJson(JSON.parse(readFileSync(new URL(file, root), "utf8"))).doc;
const enc = new TextEncoder();
const dec = new TextDecoder();
const text = (files: FolderFiles, path: string): string => dec.decode(files.get(path));
const json = (files: FolderFiles, path: string): JsonObject => JSON.parse(text(files, path)) as JsonObject;
const ICON = "embeded://assets/icon/images/main.png";

/** The card's binaries with a small file for every embedded asset it points to. */
function filesFor(doc: JsonObject, image?: Uint8Array): Binaries {
  const assets: Record<string, Uint8Array> = {};
  const list = (doc.data as JsonObject).assets;
  if (Array.isArray(list)) {
    list.forEach((a, i) => {
      const uri = (a as JsonObject).uri;
      if (typeof uri === "string" && uri.startsWith("embeded://")) assets[uri] = new Uint8Array([i, 1, 2, 3]);
    });
  }
  return image ? { image, assets } : { assets };
}

/** unpack → pack gives the same document (same key order), kind, meta and byte-identical binaries. */
function roundTrip(doc: JsonObject, kind: "card" | "lorebook", binaries: Binaries, meta: FolderMeta): FolderFiles {
  const files = unpackCard(doc, kind, binaries, meta);
  const back = packFolder(files);
  expect(JSON.stringify(back.doc)).toBe(JSON.stringify(doc));
  expect(back.kind).toBe(kind);
  expect(back.meta).toEqual(meta);
  expect(back.binaries.image).toEqual(binaries.image);
  expect(back.binaries.assets).toEqual(binaries.assets);
  return files;
}

/** The problem codes packFolder reports for `files`. */
function codes(files: FolderFiles): FolderProblemCode[] {
  try {
    packFolder(files);
  } catch (e) {
    if (e instanceof FolderError) return e.problems.map((p) => p.code);
    throw e;
  }
  return [];
}

const hashed = (id: string | number): string => `e-${bytesToHex(sha256(enc.encode(String(id)))).slice(0, 16)}`;
/** §2's folder name for an id with no other id of its book equal to it ignoring case. */
const folderOf = (id: string | number): string => (/^[A-Za-z0-9_-]{1,64}$/.test(String(id)) ? String(id) : hashed(id));

describe("golden cards: unpack → pack is exact", () => {
  test("corpus is complete", () => expect(inputs).toHaveLength(19));
  for (const file of inputs) {
    test(`${file} as JSON`, () => {
      const doc = lifted(file);
      roundTrip(doc, "card", filesFor(doc), { container: "json" });
    });
    test(`${file} with an APNG picture`, () => {
      const doc = lifted(file);
      const image = makePng([], { apng: true });
      const files = roundTrip(doc, "card", filesFor(doc, image), { container: "png", source: { fileName: `${file}.png`, sha256: "ab".repeat(32) } });
      expect(files.get("picture.png")).toBe(image);
    });
    test(`${file} as CHARX`, () => {
      const doc = lifted(file);
      const written = writeV4(doc, filesFor(doc, makePng()), "charx");
      const again = liftFile(written.bytes, "x.charx");
      const files = roundTrip(again.doc, "card", again.binaries, { container: "charx" });
      for (const [uri, bytes] of Object.entries(again.binaries.assets)) expect(files.get(`assets/${uri.slice("embeded://".length)}`)).toEqual(bytes);
    });
  }
});

describe("layout (§2)", () => {
  const doc = card({
    description: "Kaylee.", first_mes: "Hi!\n", alternate_greetings: ["One", "Two"], group_only_greetings: [],
    character_book: { name: "Book", extensions: {}, entries: [entry({ id: "ship", content: "Serenity" }), entry({ id: "a b", content: "x" })], scan_depth: 2 },
  });
  const files = unpackCard(doc, "card", { image: makePng(), assets: {} }, { container: "png", source: { fileName: "kaylee.png", sha256: "00" } });

  test("the files", () => {
    const hashed = folderOf("a b");
    expect([...files.keys()].sort()).toEqual([
      FOLDER_META, "card.json", "greetings/alternate/001.md", "greetings/alternate/002.md",
      `lorebook/entries/${hashed}/content.md`, `lorebook/entries/${hashed}/entry.json`,
      "lorebook/entries/ship/content.md", "lorebook/entries/ship/entry.json", "lorebook/book.json", "picture.png",
      ...["creator_notes", "description", "first_mes", "mes_example", "personality", "post_history_instructions", "scenario", "system_prompt"].map((f) => `text/${f}.md`),
    ].sort());
    expect(hashed).toMatch(/^e-[0-9a-f]{16}$/);
  });

  test("ccedit-folder.json", () => {
    expect(json(files, FOLDER_META)).toEqual({ format: 1, kind: "card", container: "png", source: { fileName: "kaylee.png", sha256: "00" } });
  });

  test("card.json keeps every key in place, with markers for prose, greetings and the lorebook", () => {
    const data = json(files, "card.json").data as JsonObject;
    expect(Object.keys(data)).toEqual(Object.keys(doc.data as JsonObject));
    expect(data.description).toEqual({ $file: "text/description.md" });
    expect(data.alternate_greetings).toEqual([{ $file: "greetings/alternate/001.md" }, { $file: "greetings/alternate/002.md" }]);
    expect(data.group_only_greetings).toEqual([]);
    expect(data.character_book).toEqual({ $file: "lorebook/book.json" });
    expect(data.name).toBe("M");
  });

  test("text files are the string plus one final newline", () => {
    expect(text(files, "text/description.md")).toBe("Kaylee.\n");
    expect(text(files, "text/first_mes.md")).toBe("Hi!\n\n");
    expect(text(files, "greetings/alternate/002.md")).toBe("Two\n");
    expect(text(files, "text/scenario.md")).toBe("\n");
  });

  test("book.json has order where entries was; entry.json has its id and a content marker", () => {
    const b = json(files, "lorebook/book.json");
    expect(Object.keys(b)).toEqual(["name", "extensions", "order", "scan_depth"]);
    expect(b.order).toEqual(["ship", "a b"]);
    const e = json(files, "lorebook/entries/ship/entry.json");
    expect(e.id).toBe("ship");
    expect(e.content).toEqual({ $file: "content.md" });
    expect(text(files, "lorebook/entries/ship/content.md")).toBe("Serenity\n");
  });

  test("__proto__ keys survive as data", () => {
    const doc = JSON.parse('{"spec":"chara_card_v4","spec_version":"4.0","data":{"__proto__":{"a":1},"description":"d","extensions":{"__proto__":2},'
      + '"character_book":{"__proto__":3,"entries":[{"id":"__proto__","content":"c","__proto__":{"b":2}}]}}}') as JsonObject;
    roundTrip(doc, "card", { assets: {} }, { container: "json" });
  });

  test("a folder written for a card made in the editor has no source", () => {
    expect(json(unpackCard(card(), "card", { assets: {} }, { container: "json" }), FOLDER_META)).toEqual({ format: 1, kind: "card", container: "json" });
  });

  test("whole-number ids name their folder; odd ids are hashed", () => {
    const f = unpackCard(card({ character_book: { extensions: {}, entries: [entry({ id: 7 }), entry({ id: "x/y" }), entry({ id: "z".repeat(65) })] } }), "card", { assets: {} }, { container: "json" });
    expect(json(f, "lorebook/book.json").order).toEqual([7, "x/y", "z".repeat(65)]);
    expect(f.has("lorebook/entries/7/entry.json")).toBe(true);
    expect(f.has(`lorebook/entries/${folderOf("x/y")}/entry.json`)).toBe(true);
    expect(f.has(`lorebook/entries/${folderOf("z".repeat(65))}/entry.json`)).toBe(true);
    roundTrip(card({ character_book: { extensions: {}, entries: [entry({ id: 7 }), entry({ id: "x/y" })] } }), "card", { assets: {} }, { container: "json" });
  });
});

describe("pictures and files", () => {
  test("embedded assets go under assets/, legacy __asset: keys under assets/__asset/", () => {
    const doc = card({ assets: [{ type: "emotion", uri: "embeded://assets/emotion/images/a.png", name: "a", ext: "png" }, { type: "x", uri: "__asset:old", name: "old", ext: "png" }] });
    const binaries = { assets: { "embeded://assets/emotion/images/a.png": new Uint8Array([1]), "__asset:old": new Uint8Array([2]), "embeded://module.risum": new Uint8Array([3]) } };
    const files = roundTrip(doc, "card", binaries, { container: "charx" });
    expect(files.get("assets/assets/emotion/images/a.png")).toEqual(new Uint8Array([1]));
    expect(files.get("assets/__asset/old")).toEqual(new Uint8Array([2]));
    expect(files.get("assets/module.risum")).toEqual(new Uint8Array([3]));
  });

  test("a CHARX card's main icon is an asset file, byte for byte", () => {
    const doc = liftJson({ spec: "chara_card_v3", data: { name: "C", assets: [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }] } }).doc;
    const icon = makePng([], { apng: true });
    const again = liftFile(writeV4(doc, { image: icon, assets: {} }, "charx").bytes, "c.charx");
    expect(again.binaries.assets[ICON]).toEqual(icon);
    const files = roundTrip(again.doc, "card", again.binaries, { container: "charx" });
    expect(files.get("assets/assets/icon/images/main.png")).toEqual(icon);
    expect(files.has("picture.png")).toBe(false);
  });

  test("data: URI assets stay in card.json", () => {
    const uri = "data:image/png;base64,AAAA";
    const doc = card({ assets: [{ type: "icon", uri, name: "main", ext: "png" }] });
    const files = roundTrip(doc, "card", { assets: {} }, { container: "json" });
    expect(((json(files, "card.json").data as JsonObject).assets as JsonObject[])[0]!.uri).toBe(uri);
    expect([...files.keys()].some((p) => p.startsWith("assets/"))).toBe(false);
  });
});

describe("standalone lorebooks", () => {
  const lore = book(entry({ id: "a", content: "A" }), entry({ id: "b", content: "B" }));

  test("ccedit-folder.json, book.json and entries/ at the root; no card.json", () => {
    const files = roundTrip(lore, "lorebook", { assets: {} }, { container: "json" });
    expect([...files.keys()].sort()).toEqual([FOLDER_META, "book.json", "entries/a/content.md", "entries/a/entry.json", "entries/b/content.md", "entries/b/entry.json"].sort());
    expect(json(files, FOLDER_META).kind).toBe("lorebook");
    const b = json(files, "book.json");
    expect(Object.keys(b)).toEqual(["spec", "spec_version", "data"]);
    expect(b.data).toEqual({ extensions: {}, order: ["a", "b"] });
  });

  test("the order in book.json is the order pack gives", () => {
    const files = unpackCard(lore, "lorebook", { assets: {} }, { container: "json" });
    files.set("book.json", enc.encode(JSON.stringify({ ...json(files, "book.json"), data: { extensions: {}, order: ["b", "a"] } })));
    const entries = ((packFolder(files).doc.data as JsonObject).entries as JsonObject[]).map((e) => e.id);
    expect(entries).toEqual(["b", "a"]);
  });
});

describe("text files", () => {
  const doc = card({ description: "line one\r\nline two" });
  const unpacked = () => unpackCard(doc, "card", { assets: {} }, { container: "json" });
  const description = (files: FolderFiles) => (packFolder(files).doc.data as JsonObject).description;

  test("an editor's added final newline changes nothing", () => {
    const files = unpacked();
    expect(text(files, "text/description.md")).toBe("line one\r\nline two\n");
    const edited = text(files, "text/description.md");
    files.set("text/description.md", enc.encode(edited.endsWith("\n") ? edited : `${edited}\n`));
    expect(description(files)).toBe("line one\r\nline two");
  });

  test("a missing final newline is kept as is", () => {
    const files = unpacked();
    files.set("text/description.md", enc.encode("no newline"));
    expect(description(files)).toBe("no newline");
  });

  test("CRLF line endings are kept; only one final \\n is removed", () => {
    const files = unpacked();
    files.set("text/description.md", enc.encode("a\r\nb\r\n\n"));
    expect(description(files)).toBe("a\r\nb\r\n");
  });

  test("a byte order mark is part of the string", () => {
    roundTrip(card({ description: "﻿BOM" }), "card", { assets: {} }, { container: "json" });
  });

  test("a string with a lone surrogate stays in card.json", () => {
    const files = roundTrip(card({ description: "x\ud800y" }), "card", { assets: {} }, { container: "json" });
    expect(files.has("text/description.md")).toBe(false);
  });

  test("a plain string instead of a marker is accepted", () => {
    const files = unpacked();
    const c = json(files, "card.json");
    (c.data as JsonObject).description = "inline";
    files.set("card.json", enc.encode(JSON.stringify(c)));
    files.delete("text/description.md");
    expect(description(files)).toBe("inline");
  });
});

describe("fast-check: unpack → pack is exact for generated V4 cards and lorebooks", () => {
  const prose = fc.oneof(
    fc.string({ unit: "binary", maxLength: 12 }),
    fc.constantFrom("", "\n", "a\r\nb\r\n", "﻿bom", "lone \ud800", "x\n\n", '{"$file":"no"}'),
  );
  const anyJson = fc.jsonValue({ maxDepth: 2 }) as fc.Arbitrary<Json>;
  const id = fc.oneof(fc.constantFrom("A", "a", "Ab", "aB", "x.y"), fc.stringMatching(/^[A-Za-z0-9_-]{1,8}$/), fc.string({ unit: "binary", maxLength: 8 }), fc.integer({ min: -5, max: 99 }));
  const entries = fc.uniqueArray(id, { maxLength: 4, selector: folderOf }).chain((ids) =>
    fc.tuple(...ids.map((i) => fc.record({ content: prose, extra: anyJson }).map(({ content, extra }) => entry({ id: i, content, x_extra: extra })))));
  const extras = fc.dictionary(fc.string({ maxLength: 6 }).filter((k) => k !== "$file"), anyJson, { maxKeys: 3 });
  const bytes = fc.uint8Array({ maxLength: 8 });
  const assetPaths = fc.uniqueArray(fc.stringMatching(/^[a-z]{1,4}(\/[a-z]{1,4}){0,2}\.png$/), { maxLength: 3 });

  test("cards", () => {
    fc.assert(fc.property(
      fc.record({ description: prose, first_mes: prose, creator_notes: prose, alternate_greetings: fc.array(prose, { maxLength: 3 }), group_only_greetings: fc.array(prose, { maxLength: 2 }) }),
      fc.option(entries, { nil: undefined }), extras, fc.option(bytes, { nil: undefined }), assetPaths, fc.constantFrom<FolderMeta["container"]>("json", "png", "charx"),
      (fields, list, extensions, image, paths, container) => {
        const filtered = paths.filter((p) => !paths.some((q) => q.startsWith(`${p.slice(0, -4)}/`)));
        const assets = Object.fromEntries(filtered.map((p, i) => [`embeded://${p}`, new Uint8Array([i])]));
        const doc = card({
          ...fields, extensions: { ...extensions },
          ...(list ? { character_book: { extensions: {}, entries: list } } : {}),
          assets: filtered.map((p) => ({ type: "emotion", uri: `embeded://${p}`, name: p, ext: "png" })),
        });
        roundTrip(doc, "card", image ? { image, assets } : { assets }, { container });
      },
    ));
  });

  test("lorebooks", () => {
    fc.assert(fc.property(entries, extras, (list, extensions) => {
      roundTrip({ spec: "lorebook_v4", spec_version: "4.0", data: { name: "B", extensions, entries: list } }, "lorebook", { assets: {} }, { container: "json" });
    }));
  });
});

describe("packFolder problems", () => {
  const base = (): FolderFiles => unpackCard(
    card({ description: "D", alternate_greetings: ["G"], character_book: { extensions: {}, entries: [entry({ id: "a", content: "A" }), entry({ id: "b", content: "B" })] } }),
    "card", { image: makePng(), assets: { "embeded://x/y.png": new Uint8Array([1]) } }, { container: "png" },
  );
  const setJson = (files: FolderFiles, path: string, v: Json): FolderFiles => {
    files.set(path, enc.encode(JSON.stringify(v)));
    return files;
  };
  const withCardData = (fn: (data: JsonObject) => void): FolderFiles => {
    const files = base();
    const c = json(files, "card.json");
    fn(c.data as JsonObject);
    return setJson(files, "card.json", c);
  };
  const withBook = (fn: (b: JsonObject) => void): FolderFiles => {
    const files = base();
    const b = json(files, "lorebook/book.json");
    fn(b);
    return setJson(files, "lorebook/book.json", b);
  };

  test("an untouched folder packs", () => expect(codes(base())).toEqual([]));

  test("bad-meta: missing, not JSON, unknown format / kind / container", () => {
    const missing = base();
    missing.delete(FOLDER_META);
    expect(codes(missing)).toEqual(["bad-meta"]);
    expect(codes(base().set(FOLDER_META, enc.encode("{")))).toEqual(["bad-meta"]);
    expect(codes(setJson(base(), FOLDER_META, { format: 2, kind: "card", container: "png" }))).toEqual(["bad-meta"]);
    expect(codes(setJson(base(), FOLDER_META, { format: 1, kind: "deck", container: "png" }))).toEqual(["bad-meta"]);
    expect(codes(setJson(base(), FOLDER_META, { format: 1, kind: "card", container: "zip" }))).toEqual(["bad-meta"]);
  });

  test("stray-file: an unreferenced file, a text file no marker points to, entries/ junk", () => {
    expect(codes(base().set("notes.txt", enc.encode("x")))).toEqual(["stray-file"]);
    expect(codes(base().set("text/extra.md", enc.encode("x")))).toEqual(["stray-file"]);
    expect(codes(base().set("lorebook/entries/a/notes.md", enc.encode("x")))).toEqual(["stray-file"]);
    expect(codes(base().set("lorebook/entries/loose.json", enc.encode("{}")))).toEqual(["stray-file"]);
  });

  test("stray-file: a lorebook folder with card.json", () => {
    const files = unpackCard(book(entry({ id: "a" })), "lorebook", { assets: {} }, { container: "json" });
    expect(codes(files.set("card.json", enc.encode("{}")))).toEqual(["stray-file"]);
  });

  test("missing-file: a marker's file, an entry's content, an embedded asset", () => {
    const a = base();
    a.delete("text/description.md");
    expect(codes(a)).toEqual(["missing-file"]);
    const b = base();
    b.delete("lorebook/entries/a/content.md");
    expect(codes(b)).toEqual(["missing-file"]);
    const c = withCardData((d) => void (d.assets = [{ type: "emotion", uri: "embeded://gone.png", name: "g", ext: "png" }]));
    expect(codes(c)).toEqual(["missing-file"]);
    const d = base();
    d.delete("lorebook/book.json");
    expect(codes(d)).toEqual(expect.arrayContaining(["missing-file"]));
  });

  test("bad-marker: in a place V4 doesn't require a string, malformed, or leaving the folder", () => {
    expect(codes(withCardData((d) => void (d.name = { $file: "text/description.md" })))).toContain("bad-marker");
    expect(codes(withCardData((d) => void (d.tags = [{ $file: "x.md" }])))).toEqual(["bad-marker"]);
    expect(codes(withCardData((d) => void (d.description = { $file: "text/description.md", x: 1 })))).toEqual(["bad-marker", "stray-file"]);
    expect(codes(withCardData((d) => void (d.description = { $file: 3 })))).toEqual(["bad-marker", "stray-file"]);
    expect(codes(withCardData((d) => void (d.description = { $file: "../x.md" })))).toEqual(["bad-marker", "stray-file"]);
    expect(codes(withBook((b) => void (b.extensions = { $file: "x" })))).toEqual(["bad-marker"]);
  });

  test("not-json and not-utf8", () => {
    expect(codes(base().set("card.json", enc.encode("{ nope")))).toEqual(expect.arrayContaining(["not-json"]));
    expect(codes(base().set("lorebook/entries/a/entry.json", enc.encode("[")))).toEqual(expect.arrayContaining(["not-json"]));
    expect(codes(base().set("text/description.md", new Uint8Array([0x66, 0xff, 0xfe])))).toEqual(["not-utf8"]);
    expect(codes(base().set("greetings/alternate/001.md", new Uint8Array([0xc3])))).toEqual(["not-utf8"]);
  });

  test("entry-not-in-order", () => {
    expect(codes(withBook((b) => void (b.order = ["a"])))).toEqual(["entry-not-in-order"]);
  });

  test("order-without-entry", () => {
    expect(codes(withBook((b) => void (b.order = ["a", "b", "c"])))).toEqual(["order-without-entry"]);
    const files = base();
    files.delete("lorebook/entries/b/entry.json");
    files.delete("lorebook/entries/b/content.md");
    expect(codes(files)).toEqual(["order-without-entry"]);
  });

  test("duplicate-id: twice in order, or two entry folders with one id", () => {
    expect(codes(withBook((b) => void (b.order = ["a", "b", "a"])))).toEqual(["duplicate-id"]);
    const files = base();
    const b = json(files, "lorebook/entries/b/entry.json");
    files.set("lorebook/entries/b/entry.json", enc.encode(JSON.stringify({ ...b, id: "a" })));
    expect(codes(files)).toEqual(expect.arrayContaining(["duplicate-id"]));
  });

  test("entry-id-mismatch: an id whose folder isn't §2's, or no id", () => {
    const files = base();
    files.set("lorebook/entries/zz/entry.json", files.get("lorebook/entries/b/entry.json")!);
    files.set("lorebook/entries/zz/content.md", files.get("lorebook/entries/b/content.md")!);
    files.delete("lorebook/entries/b/entry.json");
    files.delete("lorebook/entries/b/content.md");
    expect(codes(files)).toEqual(["entry-id-mismatch"]);
    const noId = base();
    const { id: _id, ...rest } = json(noId, "lorebook/entries/b/entry.json");
    noId.set("lorebook/entries/b/entry.json", enc.encode(JSON.stringify(rest)));
    expect(codes(noId)).toEqual(expect.arrayContaining(["entry-id-mismatch"]));
  });

  test("two paths equal ignoring case: duplicate-id for entry folders, stray-file otherwise", () => {
    const problemsOf = (files: FolderFiles) => {
      try {
        packFolder(files);
      } catch (e) {
        return (e as FolderError).problems;
      }
      return [];
    };
    const entries = base();
    entries.set("lorebook/entries/A/entry.json", entries.get("lorebook/entries/a/entry.json")!);
    const caseProblem = problemsOf(entries).find((p) => p.message.includes("ignores case"));
    expect(caseProblem).toMatchObject({ code: "duplicate-id", path: "lorebook/entries/a/entry.json" });
    const text = base();
    text.set("TEXT/description.md", text.get("text/description.md")!);
    expect(problemsOf(text).find((p) => p.message.includes("ignores case"))).toMatchObject({ code: "stray-file", path: "text/description.md" });
  });

  test("every problem is reported together, and nothing is built", () => {
    const files = withBook((b) => void (b.order = ["a", "c"]));
    files.delete("text/description.md");
    files.set("stray.txt", enc.encode("x"));
    files.set("greetings/alternate/001.md", new Uint8Array([0xff]));
    let caught: unknown;
    try {
      packFolder(files);
    } catch (e) {
      caught = e;
    }
    expect(caught).toBeInstanceOf(FolderError);
    const problems = (caught as FolderError).problems;
    expect(problems.map((p) => p.code).sort()).toEqual(["entry-not-in-order", "missing-file", "not-utf8", "order-without-entry", "stray-file"]);
    expect(problems.find((p) => p.code === "stray-file")!.path).toBe("stray.txt");
    expect((caught as FolderError).message).toContain("stray.txt");
  });
});

describe("dot entries (.git/, .DS_Store, swap files)", () => {
  test("are ignored by pack: the folder packs identically", () => {
    const doc = card({ description: "D", character_book: { extensions: {}, entries: [entry({ id: "x", content: "X" })] } });
    const binaries = { image: makePng(), assets: { "embeded://a/b.png": new Uint8Array([1]) } };
    const files = unpackCard(doc, "card", binaries, { container: "png" });
    files.set(".git/config", enc.encode("[core]"));
    files.set(".DS_Store", new Uint8Array([0, 0, 0, 1]));
    files.set("lorebook/entries/x/.content.md.swp", new Uint8Array([0xff, 0xfe]));
    files.set("assets/.hidden", new Uint8Array([9]));
    const back = packFolder(files);
    expect(JSON.stringify(back.doc)).toBe(JSON.stringify(doc));
    expect(back.binaries).toEqual(binaries);
  });

  test("are never written by unpack: an asset path with a dot segment is refused", () => {
    for (const key of ["embeded://.hidden/x.png", "embeded://a/.x", "__asset:.x"]) {
      expect(() => unpackCard(card(), "card", { assets: { [key]: new Uint8Array() } }, { container: "charx" })).toThrow(FolderError);
    }
  });

  test("a marker pointing at a dot file is malformed", () => {
    const files = unpackCard(card({ description: "D" }), "card", { assets: {} }, { container: "json" });
    const c = json(files, "card.json");
    (c.data as JsonObject).description = { $file: "text/.description.md" };
    files.set("card.json", enc.encode(JSON.stringify(c)));
    expect(codes(files)).toEqual(["bad-marker", "stray-file"]);
  });
});

describe("case-insensitive file systems", () => {
  test("ids equal ignoring case both get hashed folders, and round-trip", () => {
    const doc = card({ character_book: { extensions: {}, entries: [entry({ id: "A", content: "1" }), entry({ id: "a", content: "2" }), entry({ id: "b" })] } });
    const files = roundTrip(doc, "card", { assets: {} }, { container: "json" });
    const folders = [...files.keys()].filter((p) => p.endsWith("/entry.json")).map((p) => p.split("/")[2]).sort();
    expect(folders).toEqual([hashed("A"), hashed("a"), "b"].sort());
    expect(folders.filter((f) => f!.startsWith("e-"))).toHaveLength(2);
  });

  test("asset paths equal ignoring case are refused on unpack", () => {
    const binaries = { assets: { "embeded://img/X.png": new Uint8Array([1]), "embeded://img/x.png": new Uint8Array([2]) } };
    expect(() => unpackCard(card(), "card", binaries, { container: "charx" })).toThrow(/ignores case/);
    expect(() => unpackCard(card(), "card", { assets: { "embeded://IMG": new Uint8Array(), "embeded://img/a": new Uint8Array() } }, { container: "charx" })).toThrow(FolderError);
  });
});

describe("unpackCard refuses what a folder can't hold exactly", () => {
  const refused = (doc: JsonObject, kind: "card" | "lorebook" = "card", binaries: Binaries = { assets: {} }): FolderProblemCode[] => {
    try {
      unpackCard(doc, kind, binaries, { container: "json" });
    } catch (e) {
      if (e instanceof FolderError) return e.problems.map((p) => p.code);
      throw e;
    }
    return [];
  };

  test("an object with a $file key", () => expect(refused(card({ extensions: { x: { $file: "a" } } }))).toEqual(["bad-marker"]));
  test("a lorebook with its own order key", () => expect(refused({ ...book(entry()), data: { entries: [entry()], order: 1 } }, "lorebook")).toEqual(["bad-marker"]));
  test("an entry with no usable id", () => expect(refused(card({ character_book: { extensions: {}, entries: [entry({ id: true })] } }))).toEqual(["entry-id-mismatch"]));
  test("two entries with one id or one folder", () => {
    expect(refused(card({ character_book: { extensions: {}, entries: [entry({ id: "a" }), entry({ id: "a" })] } }))).toEqual(["duplicate-id"]);
    expect(refused(card({ character_book: { extensions: {}, entries: [entry({ id: 7 }), entry({ id: "7" })] } }))).toEqual(["duplicate-id"]);
  });
  test("an embedded asset with no file", () => {
    expect(refused(card({ assets: [{ type: "icon", uri: "embeded://gone.png", name: "main", ext: "png" }] }))).toEqual(["missing-file"]);
  });
  test("a binary with no safe path", () => {
    expect(refused(card(), "card", { assets: { "embeded://../x": new Uint8Array() } })).toEqual(["bad-marker"]);
    expect(refused(card(), "card", { assets: { "embeded://__asset/x": new Uint8Array() } })).toEqual(["bad-marker"]);
    expect(refused(card(), "card", { assets: { "other:x": new Uint8Array() } })).toEqual(["bad-marker"]);
    expect(refused(card(), "card", { assets: { "embeded://a": new Uint8Array(), "embeded://a/b": new Uint8Array() } })).toEqual(["bad-marker"]);
  });
  test("a book whose entries aren't a list stays whole in book.json", () => {
    const doc = { spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries: "none" } };
    const files = roundTrip(doc, "lorebook", { assets: {} }, { container: "json" });
    expect([...files.keys()].sort()).toEqual([FOLDER_META, "book.json"].sort());
  });
});

describe("folderDigest", () => {
  const files = (): FolderFiles => new Map([["b.md", enc.encode("b")], ["a.md", enc.encode("a")]]);
  test("is sha256 hex, independent of insertion order", async () => {
    const d = await folderDigest(files());
    expect(d).toMatch(/^[0-9a-f]{64}$/);
    expect(await folderDigest(new Map([...files()].reverse()))).toBe(d);
  });
  test("leaves out dot paths, as pack does", async () => {
    expect(await folderDigest(files().set(".git/HEAD", enc.encode("ref")).set("x/.swp", enc.encode("")))).toBe(await folderDigest(files()));
  });
  test("changes with a path or a content", async () => {
    const d = await folderDigest(files());
    expect(await folderDigest(files().set("a.md", enc.encode("A")))).not.toBe(d);
    const renamed = files();
    renamed.set("c.md", renamed.get("a.md")!);
    renamed.delete("a.md");
    expect(await folderDigest(renamed)).not.toBe(d);
    expect(await folderDigest(new Map([["ab", enc.encode("")]]))).not.toBe(await folderDigest(new Map([["a", enc.encode("b")]])));
  });
});
```

In `packages/core/test/purity.test.ts`, add the "covers folder/" test:

```diff
diff --git a/packages/core/test/purity.test.ts b/packages/core/test/purity.test.ts
index c7ad5c1..6f53782 100644
--- a/packages/core/test/purity.test.ts
+++ b/packages/core/test/purity.test.ts
@@ -27,6 +27,10 @@ describe("core purity", () => {
     });
   }
 
+  test("covers folder/", () => {
+    expect(files(src).map((f) => f.slice(src.length).replaceAll("\\", "/"))).toContain("folder/index.ts");
+  });
+
   test("a comment mention passes", () => {
     expect(violations("// V4 document. uses process. and Buffer\n/* window.x */\nconst a = 1;")).toEqual([]);
   });
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run packages/core/test/folder.test.ts packages/core/test/purity.test.ts`
Expected: FAIL — `folder.test.ts`: "Cannot find module '../src/folder/index.ts'"; `purity.test.ts`: "covers folder/" fails (`folder/index.ts` not in the list).

- [ ] **Step 3: Implement `folder/`**

Create `packages/core/src/folder/index.ts`:

```ts
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { isIdLike, isObject, own, type Json, type JsonObject } from "../json.ts";
import type { Binaries } from "../model.ts";
import { pointer } from "../patch.ts";

/** A card folder (phase 5 §2): relative POSIX paths (no leading "/", no "..") to file contents. */
export type FolderFiles = Map<string, Uint8Array>;
export type FolderContainer = "json" | "png" | "charx";
export interface FolderMeta { container: FolderContainer; source?: { fileName: string; sha256: string } }
export type FolderProblemCode =
  | "bad-meta" | "stray-file" | "missing-file" | "bad-marker" | "not-json" | "not-utf8"
  | "entry-not-in-order" | "order-without-entry" | "duplicate-id" | "entry-id-mismatch";
/** `path` is the folder file at fault (pack) or a JSON Pointer / binary key into the card (unpack). */
export interface FolderProblem { path: string; code: FolderProblemCode; message: string }

/** Every problem of a folder (pack) or of a card that can't be written as one (unpack). */
export class FolderError extends Error {
  readonly problems: FolderProblem[];
  constructor(problems: FolderProblem[]) {
    super(problems.map((p) => `${p.path}: ${p.message}`).join("\n"));
    this.name = "FolderError";
    this.problems = problems;
  }
}

export const FOLDER_META = "ccedit-folder.json";
const FORMAT = 1;
const KINDS = ["card", "lorebook"] as const;
const CONTAINERS: readonly string[] = ["json", "png", "charx"];
const MARK = "$file";
const PROSE: readonly string[] = [
  "description", "personality", "scenario", "first_mes", "mes_example", "system_prompt",
  "post_history_instructions", "creator_notes", "appearance",
];
const GREETINGS: Record<string, string> = { alternate_greetings: "greetings/alternate", group_only_greetings: "greetings/group" };
const CARD_FILE = "card.json";
const CARD_BOOK = "lorebook/book.json";
const BOOK_FILE = "book.json";
const PICTURE = "picture.png";
const ASSETS = "assets/";
const EMBEDDED = "embeded://";
const LEGACY = "__asset:";
const LEGACY_DIR = "__asset/";

const encoder = new TextEncoder();
/** fatal: a text file that isn't UTF-8 is refused; ignoreBOM: a leading U+FEFF is part of the string. */
const decoder = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const textFile = (s: string): Uint8Array => encoder.encode(`${s}\n`);
const jsonFile = (v: Json): Uint8Array => encoder.encode(`${JSON.stringify(v, null, 2)}\n`);
const marker = (path: string): JsonObject => ({ [MARK]: path });
/** A string a text file can hold exactly: well-formed UTF-16 (no lone surrogate). Others stay inside the JSON. */
const asText = (v: Json | undefined): v is string => typeof v === "string" && v.isWellFormed();
const isMarkerLike = (v: Json): boolean => isObject(v) && Object.hasOwn(v, MARK);

const PLAIN = /^[A-Za-z0-9_-]{1,64}$/;
/**
 * §2's folder names for the entries of one book: an entry's id when it is a plain name that no other id of the book
 * equals ignoring case, else `e-` and the first 16 hex digits of sha256(id) — so "A" and "a" don't share a folder on a
 * case-insensitive file system.
 */
function entryFolders(ids: Iterable<string | number>): (id: string | number) => string {
  const spellings = new Map<string, Set<string>>();
  for (const id of ids) {
    const text = String(id);
    if (!PLAIN.test(text)) continue;
    const lower = text.toLowerCase();
    spellings.set(lower, (spellings.get(lower) ?? new Set()).add(text));
  }
  return (id) => {
    const text = String(id);
    return PLAIN.test(text) && spellings.get(text.toLowerCase())?.size === 1 ? text : `e-${bytesToHex(sha256(encoder.encode(text))).slice(0, 16)}`;
  };
}

/** A path segment starting with "." (`.git`, `.DS_Store`, editor swap files): never written, never read. */
const hidden = (p: string): boolean => p.split("/").some((s) => s.startsWith("."));

/** A relative POSIX path with no empty segment, no segment starting with "." (so no "." or "..") and no backslash. */
const safeRelative = (p: string): boolean => p !== "" && !p.includes("\\") && !hidden(p) && p.split("/").every((s) => s !== "");

/** `obj` with `key` renamed to `as` and given `value`, every other key in place (own(): `__proto__` safe). */
function replaceKey(obj: JsonObject, key: string, as: string, value: Json): JsonObject {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(obj)) own(out, k === key ? as : k, k === key ? value : v);
  return out;
}

/** Folder path of a binary key: `embeded://p` → `assets/p`, `__asset:p` → `assets/__asset/p`. */
function assetPath(key: string): string | undefined {
  if (key.startsWith(EMBEDDED)) {
    const rel = key.slice(EMBEDDED.length);
    return safeRelative(rel) && !rel.startsWith(LEGACY_DIR) ? ASSETS + rel : undefined;
  }
  if (key.startsWith(LEGACY)) {
    const rel = key.slice(LEGACY.length);
    return safeRelative(rel) ? ASSETS + LEGACY_DIR + rel : undefined;
  }
  return undefined;
}

/** Binary key of a file under assets/ (the inverse of assetPath). */
const assetKey = (path: string): string => {
  const rel = path.slice(ASSETS.length);
  return rel.startsWith(LEGACY_DIR) ? LEGACY + rel.slice(LEGACY_DIR.length) : EMBEDDED + rel;
};

/** Embedded asset URIs (`embeded://…`) of a card's `data.assets`, with their pointers. */
function embeddedUris(doc: JsonObject): { uri: string; at: string }[] {
  const data = doc.data;
  if (!isObject(data) || !Array.isArray(data.assets)) return [];
  return data.assets.flatMap((a, i) =>
    isObject(a) && typeof a.uri === "string" && a.uri.startsWith(EMBEDDED) ? [{ uri: a.uri, at: pointer("data", "assets", i, "uri") }] : []);
}

/**
 * A V4 card or lorebook and its binaries as a folder (§2). Throws FolderError when the document can't be written as
 * one exactly: an object with a "$file" key, a lorebook with its own "order" key, an entry without a string or
 * whole-number id, two entries in one folder, an asset key that isn't a safe path, an embedded asset with no file.
 */
export function unpackCard(doc: JsonObject, kind: "card" | "lorebook", binaries: Binaries, meta: FolderMeta): FolderFiles {
  const problems: FolderProblem[] = [];
  const files: FolderFiles = new Map();
  const problem = (path: string, code: FolderProblemCode, message: string): void => void problems.push({ path, code, message });

  const findMarkers = (v: Json, at: string): void => {
    if (Array.isArray(v)) v.forEach((x, i) => findMarkers(x, at + pointer(i)));
    else if (isObject(v)) {
      if (Object.hasOwn(v, MARK)) problem(at, "bad-marker", `An object with a "${MARK}" key would read as a file marker in a folder.`);
      for (const [k, x] of Object.entries(v)) findMarkers(x, at + pointer(k));
    }
  };
  findMarkers(doc, "");

  /** The book with "entries" replaced in place by "order", each entry written to `<dir>entries/<folder>/`. */
  const splitBook = (book: JsonObject, dir: string, at: string): JsonObject => {
    const entries = book.entries as Json[];
    if (Object.hasOwn(book, "order")) problem(at + pointer("order"), "bad-marker", 'The lorebook has its own "order" key; a folder uses that key for the entry order.');
    const ids: Json[] = [];
    const seenIds = new Set<string>();
    const seenFolders = new Set<string>();
    const entryFolder = entryFolders(entries.flatMap((e) => (isObject(e) && isIdLike(e.id) ? [e.id] : [])));
    entries.forEach((entry, i) => {
      const where = at + pointer("entries", i);
      if (!isObject(entry) || !isIdLike(entry.id)) {
        problem(where, "entry-id-mismatch", "The entry has no string or whole-number id, so it has no folder name.");
        return;
      }
      const id = entry.id;
      const folder = entryFolder(id);
      if (seenIds.has(JSON.stringify(id)) || seenFolders.has(folder.toLowerCase())) {
        problem(where, "duplicate-id", `Another entry already has the id ${JSON.stringify(id)} or the folder entries/${folder}/.`);
        return;
      }
      seenIds.add(JSON.stringify(id));
      seenFolders.add(folder.toLowerCase());
      ids.push(id);
      const base = `${dir}entries/${folder}/`;
      let out = entry;
      if (asText(entry.content)) {
        files.set(`${base}content.md`, textFile(entry.content));
        out = replaceKey(entry, "content", "content", marker("content.md"));
      }
      files.set(`${base}entry.json`, jsonFile(out));
    });
    return replaceKey(book, "entries", "order", ids);
  };
  const splittable = (book: Json | undefined): book is JsonObject => isObject(book) && Array.isArray(book.entries);

  const metaJson: JsonObject = { format: FORMAT, kind, container: meta.container };
  if (meta.source) metaJson.source = { fileName: meta.source.fileName, sha256: meta.source.sha256 };
  files.set(FOLDER_META, jsonFile(metaJson));

  if (kind === "lorebook") {
    const data = doc.data;
    files.set(BOOK_FILE, jsonFile(splittable(data) ? replaceKey(doc, "data", "data", splitBook(data, "", "/data")) : doc));
  } else {
    let card = doc;
    const data = doc.data;
    if (isObject(data)) {
      const out: JsonObject = {};
      for (const [k, v] of Object.entries(data)) {
        if (PROSE.includes(k) && asText(v)) {
          const path = `text/${k}.md`;
          files.set(path, textFile(v));
          own(out, k, marker(path));
        } else if (Object.hasOwn(GREETINGS, k) && Array.isArray(v)) {
          own(out, k, v.map((g, i) => {
            if (!asText(g)) return g;
            const path = `${GREETINGS[k]}/${String(i + 1).padStart(3, "0")}.md`;
            files.set(path, textFile(g));
            return marker(path);
          }));
        } else if (k === "character_book" && splittable(v)) {
          files.set(CARD_BOOK, jsonFile(splitBook(v, "lorebook/", "/data/character_book")));
          own(out, k, marker(CARD_BOOK));
        } else own(out, k, v);
      }
      card = replaceKey(doc, "data", "data", out);
    }
    files.set(CARD_FILE, jsonFile(card));
    for (const { uri, at } of embeddedUris(doc)) {
      if (!Object.hasOwn(binaries.assets, uri)) problem(at, "missing-file", `The card has no file for its asset ${uri}, so a folder can't hold it.`);
    }
  }

  if (binaries.image) files.set(PICTURE, binaries.image);
  for (const [key, bytes] of Object.entries(binaries.assets)) {
    const path = assetPath(key);
    if (path === undefined) problem(key, "bad-marker", `The binary ${key} has no safe path under assets/ (embeded://… or __asset:…, no empty segment, none starting with ".").`);
    else files.set(path, bytes);
  }
  // Case-insensitive file systems: no two paths, and no file and folder, may be equal ignoring case.
  const lower = (p: string): string => p.toLowerCase();
  const dirs = new Set([...files.keys()].flatMap((p) => p.split("/").slice(0, -1).map((_, i, segs) => lower(segs.slice(0, i + 1).join("/")))));
  const seenPaths = new Map<string, string>();
  for (const path of files.keys()) {
    const earlier = seenPaths.get(lower(path));
    if (earlier !== undefined) problem(path, "bad-marker", `${path} and ${earlier} are one file on a file system that ignores case.`);
    else seenPaths.set(lower(path), path);
    if (dirs.has(lower(path))) problem(path, "bad-marker", `${path} would be both a file and a folder.`);
  }

  if (problems.length) throw new FolderError(problems);
  return files;
}

type Place = "text" | "book";
/** Where card.json may hold a marker: the prose fields, each greeting, and the lorebook (§2). */
const cardPlace = (at: string): Place | undefined => {
  const m = /^\/data\/([^/]+)(?:\/(\d+))?$/.exec(at);
  if (!m) return undefined;
  const [, key = "", index] = m;
  if (index === undefined) return PROSE.includes(key) ? "text" : key === "character_book" ? "book" : undefined;
  return Object.hasOwn(GREETINGS, key) ? "text" : undefined;
};
const entryPlace = (at: string): Place | undefined => (at === "/content" ? "text" : undefined);
const nowhere = (): Place | undefined => undefined;

/** The marker's path when it is exactly {"$file": "<safe relative path>"}. */
function markerTarget(v: JsonObject): string | undefined {
  const keys = Object.keys(v);
  const target = v[MARK];
  return keys.length === 1 && typeof target === "string" && safeRelative(target) ? target : undefined;
}

/**
 * The card or lorebook a folder holds (§2). Checks the whole folder first and throws one FolderError listing every
 * problem; nothing is returned when any exists.
 */
export function packFolder(input: FolderFiles): { doc: JsonObject; kind: "card" | "lorebook"; binaries: Binaries; meta: FolderMeta } {
  const problems: FolderProblem[] = [];
  const used = new Set<string>();
  const problem = (path: string, code: FolderProblemCode, message: string): void => void problems.push({ path, code, message });
  /** Dot entries (`.git/`, `.DS_Store`, swap files) are not part of the card: ignored, not read. */
  const files: FolderFiles = new Map([...input].filter(([path]) => !hidden(path)));
  const byLowerCase = new Map<string, string>();
  for (const path of [...files.keys()].sort()) {
    const earlier = byLowerCase.get(path.toLowerCase());
    if (earlier === undefined) byLowerCase.set(path.toLowerCase(), path);
    else {
      const entryFile = /(?:^|\/)entries\/[^/]+\//.test(path);
      problem(path, entryFile ? "duplicate-id" : "stray-file", `${path} and ${earlier} are one file on a file system that ignores case.`);
    }
  }

  const decode = (path: string, bytes: Uint8Array, code: FolderProblemCode = "not-utf8"): string | undefined => {
    try {
      return decoder.decode(bytes);
    } catch {
      problem(path, code, `${path} is not UTF-8 text.`);
      return undefined;
    }
  };
  const readText = (path: string, from: string): string | undefined => {
    used.add(path);
    const bytes = files.get(path);
    if (!bytes) return void problem(from, "missing-file", `${from} points to ${path}, which is missing.`);
    const text = decode(path, bytes);
    return text?.endsWith("\n") ? text.slice(0, -1) : text;
  };
  /** A JSON file's value; every failure is reported with `code` when given (ccedit-folder.json: bad-meta). */
  const readJson = (path: string, from: string, code?: FolderProblemCode): Json | undefined => {
    used.add(path);
    const bytes = files.get(path);
    if (!bytes) return void problem(code ? path : from, code ?? "missing-file", from === path ? `${path} is missing.` : `${from} points to ${path}, which is missing.`);
    const text = decode(path, bytes, code);
    if (text === undefined) return undefined;
    try {
      return JSON.parse(text) as Json;
    } catch {
      return void problem(path, code ?? "not-json", `${path} is not valid JSON.`);
    }
  };

  /** `v` with each marker at a place `place` allows replaced by its file; markers elsewhere are problems. */
  const resolve = (v: Json, at: string, file: string, dir: string, place: (at: string) => Place | undefined): Json => {
    if (Array.isArray(v)) return v.map((x, i) => resolve(x, at + pointer(i), file, dir, place));
    if (!isObject(v)) return v;
    if (Object.hasOwn(v, MARK)) {
      const kind = place(at);
      if (!kind) {
        problem(file, "bad-marker", `${at}: a {"${MARK}"} marker can stand only for a prose field, a greeting, an entry's content or the card's lorebook.`);
        return v;
      }
      const target = markerTarget(v);
      if (target === undefined) {
        problem(file, "bad-marker", `${at}: a marker is {"${MARK}": "<relative path>"} with no other key and no empty, "." or ".." segment.`);
        return v;
      }
      return kind === "text" ? (readText(dir + target, file) ?? "") : (readBook(dir + target, "card", file) ?? {});
    }
    const out: JsonObject = {};
    for (const [k, x] of Object.entries(v)) own(out, k, resolve(x, at + pointer(k), file, dir, place));
    return out;
  };

  /** The entries `order` lists, read from `<entriesDir><folder>/entry.json`. */
  const readEntries = (entriesDir: string, order: Json | undefined, bookPath: string): Json[] => {
    const read: { entry: JsonObject & { id: string | number }; path: string; folder: string }[] = [];
    for (const path of [...files.keys()].sort()) {
      const m = path.startsWith(entriesDir) ? /^([^/]+)\/entry\.json$/.exec(path.slice(entriesDir.length)) : null;
      if (!m) continue;
      const folder = m[1]!;
      const value = readJson(path, path);
      if (value === undefined) continue;
      const entry = resolve(value, "", path, `${entriesDir}${folder}/`, entryPlace);
      if (!isObject(entry) || !isIdLike(entry.id)) {
        problem(path, "entry-id-mismatch", 'entry.json needs an "id" that is a string or a whole number.');
        continue;
      }
      read.push({ entry: entry as JsonObject & { id: string | number }, path, folder });
    }
    const entryFolder = entryFolders(read.map((r) => r.entry.id));
    const found = new Map<string, { entry: JsonObject; path: string }>();
    for (const { entry, path, folder } of read) {
      const want = entryFolder(entry.id);
      if (want !== folder) problem(path, "entry-id-mismatch", `The id ${JSON.stringify(entry.id)} belongs in the folder ${want}, not ${folder}.`);
      const key = JSON.stringify(entry.id);
      const earlier = found.get(key);
      if (earlier) problem(path, "duplicate-id", `${earlier.path} already has the id ${key}.`);
      else found.set(key, { entry, path });
    }
    if (!Array.isArray(order)) {
      problem(bookPath, "bad-marker", '"order" must be an array of entry ids.');
      return [];
    }
    const listed = new Set<string>();
    const entries: Json[] = [];
    for (const id of order) {
      const key = JSON.stringify(id);
      if (listed.has(key)) {
        problem(bookPath, "duplicate-id", `"order" lists ${key} more than once.`);
        continue;
      }
      listed.add(key);
      const hit = isIdLike(id) ? found.get(key) : undefined;
      if (hit) entries.push(hit.entry);
      else problem(bookPath, "order-without-entry", `"order" lists ${key}, but no entry folder has that id.`);
    }
    for (const [key, { path }] of found) {
      if (!listed.has(key)) problem(path, "entry-not-in-order", `The entry ${key} is not listed in ${bookPath}'s "order".`);
    }
    return entries;
  };

  /** A lorebook file: the book (card) or the lorebook document (standalone), entries rebuilt when it has "order". */
  function readBook(path: string, kind: "card" | "lorebook", from: string): Json | undefined {
    const value = readJson(path, from);
    if (value === undefined) return undefined;
    const doc = resolve(value, "", path, "", nowhere);
    const book = kind === "card" ? doc : isObject(doc) ? doc.data : undefined;
    if (!isObject(book) || !Object.hasOwn(book, "order")) return doc;
    if (Object.hasOwn(book, "entries")) problem(path, "bad-marker", 'The book has both "order" and "entries"; a folder holds its entries as folders.');
    const dir = path.slice(0, path.lastIndexOf("/") + 1);
    const rebuilt = replaceKey(book, "order", "entries", readEntries(`${dir}entries/`, book.order, path));
    return kind === "card" ? rebuilt : replaceKey(doc as JsonObject, "data", "data", rebuilt);
  }

  // ccedit-folder.json
  let kind: "card" | "lorebook" = files.has(CARD_FILE) ? "card" : "lorebook";
  let meta: FolderMeta = { container: "json" };
  const rawMeta = readJson(FOLDER_META, FOLDER_META, "bad-meta");
  if (rawMeta !== undefined) {
    const m = isObject(rawMeta) ? rawMeta : {};
    const source = m.source;
    const sourceOk = source === undefined || (isObject(source) && typeof source.fileName === "string" && typeof source.sha256 === "string");
    if (m.format !== FORMAT || !KINDS.includes(m.kind as never) || !CONTAINERS.includes(m.container as never) || !sourceOk) {
      problem(FOLDER_META, "bad-meta", `${FOLDER_META} must be {"format": 1, "kind": "card"|"lorebook", "container": "json"|"png"|"charx"} with an optional "source": {"fileName", "sha256"}.`);
    } else {
      kind = m.kind as "card" | "lorebook";
      meta = { container: m.container as FolderContainer };
      if (isObject(source)) meta.source = { fileName: source.fileName as string, sha256: source.sha256 as string };
    }
  }

  // The document
  const root = kind === "card" ? resolveCard() : readBook(BOOK_FILE, "lorebook", BOOK_FILE);
  function resolveCard(): Json | undefined {
    const value = readJson(CARD_FILE, CARD_FILE);
    return value === undefined ? undefined : resolve(value, "", CARD_FILE, "", cardPlace);
  }
  const file = kind === "card" ? CARD_FILE : BOOK_FILE;
  if (root !== undefined && !isObject(root)) problem(file, "not-json", `${file} must hold a JSON object.`);
  const doc: JsonObject = isObject(root) ? root : {};

  // Binaries: picture.png and everything under assets/
  const binaries: Binaries = { assets: {} };
  for (const path of [...files.keys()].sort()) {
    if (path === PICTURE) binaries.image = files.get(path)!;
    else if (path.startsWith(ASSETS)) binaries.assets[assetKey(path)] = files.get(path)!;
    else continue;
    used.add(path);
  }
  if (kind === "card") {
    for (const { uri, at } of embeddedUris(doc)) {
      if (!Object.hasOwn(binaries.assets, uri)) problem(CARD_FILE, "missing-file", `${at}: the asset ${uri} has no file ${ASSETS}${uri.slice(EMBEDDED.length)}.`);
    }
  }

  for (const path of [...files.keys()].sort()) {
    if (!used.has(path)) problem(path, "stray-file", `Nothing in the folder refers to ${path}.`);
  }
  if (problems.length) throw new FolderError(problems);
  return { doc, kind, binaries, meta };
}

/**
 * sha256 (hex) over the folder: for each path in sorted order (JS string order), its UTF-8 bytes, a 0 byte, its
 * content's length as 8 bytes big-endian, then the content; dot paths are left out, as pack ignores them. Pack's
 * provenance sha256 (§4).
 */
export async function folderDigest(files: FolderFiles): Promise<string> {
  const hash = sha256.create();
  for (const path of [...files.keys()].filter((p) => !hidden(p)).sort()) {
    const bytes = files.get(path)!;
    const length = new Uint8Array(8);
    new DataView(length.buffer).setBigUint64(0, BigInt(bytes.length));
    hash.update(encoder.encode(path)).update(new Uint8Array([0])).update(length).update(bytes);
  }
  return bytesToHex(hash.digest());
}
```

Export it from `packages/core/src/index.ts` (append at the end):

```diff
diff --git a/packages/core/src/index.ts b/packages/core/src/index.ts
index e11ebd2..4928bc7 100644
--- a/packages/core/src/index.ts
+++ b/packages/core/src/index.ts
@@ -28,3 +28,7 @@ export {
 } from "./write/write.ts";
 export { splitPattern, patternProblem } from "./validate/pattern.ts";
 export { entryBaseText, entryBaseHash, baseField, cardBaseHash } from "./base-hash.ts";
+export {
+  FOLDER_META, FolderError, folderDigest, packFolder, unpackCard,
+  type FolderContainer, type FolderFiles, type FolderMeta, type FolderProblem, type FolderProblemCode,
+} from "./folder/index.ts";
```

- [ ] **Step 4: Run the tests green**

Run: `pnpm vitest run packages/core/test/folder.test.ts packages/core/test/purity.test.ts`
Expected: 2 files, 166 tests pass.
Run: `pnpm typecheck` → exits 0. Run: `pnpm test` → 110 files pass (1542 passed, 8 skipped).

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/folder/index.ts packages/core/src/index.ts packages/core/test/folder.test.ts packages/core/test/purity.test.ts
git commit -m "Core folder/: unpackCard, packFolder, FolderError, folderDigest"
```

### Task 1: CLI `--image` on `upgrade` and `export`

**Goal:** `--image <file.png>` on `upgrade` and `export` sets the one card's picture, recorded as an `info` Change, with the file guarded as an input, and gives `pack` (Task 3) the shared helpers.

**Files:**
- Create: `packages/cli/src/image.ts` (`readImageOption`, `withImage`, and `pictureRefusal`, which Task 3 also uses)
- Modify: `packages/cli/src/args.ts`, `packages/cli/src/commands/convert.ts`, `packages/cli/src/commands/upgrade.ts` (help), `packages/cli/src/commands/export.ts` (help)
- Test: `packages/cli/test/image.test.ts`

**Acceptance Criteria:**
- [ ] `readImageOption` returns `"not a PNG picture"` for a file without the PNG signature, the core `ReadError` message for a damaged PNG, and the system error message for a file it can't read. A good PNG comes back without `ccv4`/`ccv3`/`chara`/`chara-ext-asset_:*` chunks and without bytes after IEND, the same as a PNG input's picture.
- [ ] `withImage` returns new binaries holding the picture (the binaries passed in are not changed) and the Change `{ id: "cli.image:image", step: "cli.image", kind: "info", path: "image", message: "picture added from <name>" | "picture replaced from <name>" }`. "replaced" means the card already had `binaries.image`.
- [ ] `export four.json --format png --image face.png` exits 0, writes a PNG whose chunks are the picture's plus `ccv4`,`ccv3`, and the report holds the `cli.image` Change. A PNG card upgraded with `--image` gets "picture replaced from face.png" in the `--report` Markdown table.
- [ ] A non-PNG or missing `--image` file prints `<cmd>: --image <path>: <why>; nothing was written` and exits 1. Nothing is written: `-o` is not created and no report is written.
- [ ] Two operands, or a directory operand holding more than one card file, print `<cmd>: --image sets one card's picture; give one input` and exit 1 before anything is written. A directory with one card file (plus earlier ccedit outputs, which are skipped) is accepted.
- [ ] An `--image` file that would be an output (the `--report` path, or a card output name, even with `--force`) is refused with "is an input" before anything is written.
- [ ] A card whose output can't hold the picture fails in pass 1, and nothing is written for it. That covers a lorebook ("--image: a lorebook has no picture"), JSON output ("--image: json output has no place for the picture; use --format png") and CHARX without a `ccdefault:` icon ("--image: CHARX keeps a picture only as …; use --format png"). CHARX with a `ccdefault:` icon carries the picture as `assets/icon/images/main.png`.
- [ ] `upgrade --help` and `export --help` list `--image <file.png>`.
- [ ] Every test runs through `cliKeeping`: inputs, including the `--image` file, keep their sha256 and mtime.

**Verify:** `pnpm typecheck && npx vitest run packages/cli/test/image.test.ts` → 10 passed. Then `pnpm test` → all pass (1443 passed, 8 skipped at 975f8fb + this task).

**Steps:**

- [ ] **Step 1: Write the failing tests.** Create `packages/cli/test/image.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { liftFile, readChunks, readText, textChunk, type Change, type JsonObject } from "@ccedit/core";
import { cardChunk, makePng } from "../../core/test/helpers/png.ts";
import { readImageOption, withImage } from "../src/image.ts";
import { cliKeeping, v3, v4File, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const bytesOf = async (p: string) => new Uint8Array(await readFile(p));
const keywords = (png: Uint8Array) => readChunks(png).flatMap((c) => readText(c)?.keyword ?? []);
const exists = async (p: string) => readdir(p).then(() => true, () => false);

/** A picture told apart from makePng()'s by a "Comment" text chunk. */
const face = () => makePng([textChunk("Comment", "face")]);

async function setup() {
  const w = await workspace();
  const image = join(w.root, "face.png");
  await writeFile(image, face());
  const four = join(w.inDir, "four.json");
  await v4File(four);
  return { w, image, four, inputs: [...all(w), image, four] };
}

describe("readImageOption and withImage", () => {
  test("a PNG is read as a picture without its card and legacy asset chunks; anything else says why", async () => {
    const { w, image } = await setup();
    expect(keywords((await readImageOption(image)) as Uint8Array)).toEqual(["Comment"]);
    const card = join(w.root, "card.png");
    await writeFile(card, makePng([cardChunk("ccv3", v3({})), textChunk("chara-ext-asset_:x", "AAAA"), textChunk("Comment", "kept")]));
    expect(keywords((await readImageOption(card)) as Uint8Array)).toEqual(["Comment"]);
    expect(await readImageOption(w.files.plain)).toBe("not a PNG picture");
    const cut = join(w.root, "cut.png");
    await writeFile(cut, face().subarray(0, 20));
    expect(await readImageOption(cut)).toBe("The PNG picture is cut short.");
    expect(await readImageOption(join(w.root, "missing.png"))).toMatch(/ENOENT/);
  });

  test("withImage sets the picture, keeps the assets, and records an info Change", () => {
    const pic = face();
    const asset = { "embeded://x.png": new Uint8Array([1]) };
    const added = withImage({ assets: asset }, pic, "face.png");
    expect(added.binaries).toEqual({ image: pic, assets: asset });
    expect(added.change).toMatchObject({ id: "cli.image:image", step: "cli.image", kind: "info", path: "image", message: "picture added from face.png" });
    const old = { image: new Uint8Array([9]), assets: {} };
    const replaced = withImage(old, pic, "face.png");
    expect(replaced.change.message).toBe("picture replaced from face.png");
    expect(old.image).toEqual(new Uint8Array([9])); // the binaries passed in are not changed
  });
});

describe("--image on upgrade and export", () => {
  test("a JSON V4 card exports as PNG with the picture; the Change shows in the report", async () => {
    const { w, image, four, inputs } = await setup();
    const report = join(w.root, "r.json");
    const r = await cliKeeping(inputs, "export", four, "-o", w.outDir, "--format", "png", "--image", image, "--report", report);
    expect(r.code).toBe(0);
    const png = await bytesOf(join(w.outDir, "four.v4+v31.png"));
    expect(keywords(png)).toEqual(["Comment", "ccv4", "ccv3"]);
    expect(liftFile(png, "four.v4+v31.png").report.form).toBe("v4");
    const items = (JSON.parse(await readFile(report, "utf8")) as { items: { changes: Change[] }[] }).items;
    expect(items[0]!.changes.filter((c) => c.step === "cli.image")).toEqual([
      expect.objectContaining({ kind: "info", message: "picture added from face.png" }),
    ]);
  });

  test("a card with a picture gets it replaced (upgrade, Markdown report)", async () => {
    const { w, image, inputs } = await setup();
    const report = join(w.root, "r.md");
    const r = await cliKeeping(inputs, "upgrade", w.files.pic, "-o", w.outDir, "--image", image, "--report", report);
    expect(r.code).toBe(0);
    expect(keywords(await bytesOf(join(w.outDir, "pic.v4+v31.png")))).toEqual(["Comment", "ccv4", "ccv3"]);
    expect(await readFile(report, "utf8")).toContain("| info | cli.image | image | picture replaced from face.png |");
  });

  test("not a PNG, or missing: the run fails before anything is written", async () => {
    const { w, four, inputs } = await setup();
    const report = join(w.root, "r.json");
    const notPng = await cliKeeping(inputs, "export", four, "-o", w.outDir, "--format", "png", "--image", w.files.plain, "--report", report);
    expect(notPng.code).toBe(1);
    expect(notPng.err).toBe(`export: --image ${w.files.plain}: not a PNG picture; nothing was written\n`);
    const missing = join(w.root, "gone.png");
    const gone = await cliKeeping(inputs, "upgrade", w.files.pic, "-o", w.outDir, "--image", missing);
    expect(gone.code).toBe(1);
    expect(gone.err).toMatch(/^upgrade: --image .*gone\.png: ENOENT.*; nothing was written\n$/);
    expect(await exists(w.outDir)).toBe(false);
    expect(await readdir(w.root)).not.toContain("r.json");
  });

  test("more than one card to write is refused: two operands, or a directory holding two cards", async () => {
    const { w, image, four, inputs } = await setup();
    const two = await cliKeeping(inputs, "upgrade", w.files.pic, w.files.plain, "-o", w.outDir, "--image", image);
    expect(two.code).toBe(1);
    expect(two.err).toBe("upgrade: --image sets one card's picture; give one input\n");
    const dir = await cliKeeping(inputs, "export", w.inDir, "-o", w.outDir, "--format", "png", "--image", image);
    expect(dir.err).toBe("export: --image sets one card's picture; give one input\n");
    expect(await exists(w.outDir)).toBe(false);
    // A directory holding one card is one card; earlier ccedit outputs skipped there don't count.
    const one = join(w.root, "one");
    await mkdir(one);
    const only = join(one, "four.json");
    await writeFile(only, await readFile(four));
    expect((await cliKeeping([...inputs, only], "export", one, "-o", one, "--format", "png", "--image", image)).code).toBe(0);
    const again = await cliKeeping([...inputs, only], "export", one, "-o", w.outDir, "--format", "png", "--image", image);
    expect(again.out).toContain("four.v4+v31.png: skipped, an earlier ccedit output");
    expect(again.code).toBe(0);
  });

  test("the --image file is an input: no output may be it, not even with --force", async () => {
    const { w, inputs } = await setup();
    const md = join(w.root, "face.md"); // a PNG, whatever its name
    await writeFile(md, face());
    const asReport = await cliKeeping([...inputs, md], "upgrade", w.files.pic, "-o", w.outDir, "--image", md, "--report", md);
    expect(asReport.code).toBe(1);
    expect(asReport.err).toMatch(/refusing to run, nothing was written:\n.*face\.md: is an input/);
    const named = join(w.inDir, "pic.v4+v31.png");
    await writeFile(named, face());
    const asCard = await cliKeeping([...inputs, named], "upgrade", w.files.pic, "-o", w.inDir, "--image", named, "--force");
    expect(asCard.code).toBe(1);
    expect(asCard.err).toMatch(/pic\.v4\+v31\.png: is an input/);
    expect(asCard.err).not.toMatch(/earlier ccedit outputs/);
  });

  test("an output that can't hold the picture fails the card: JSON, a lorebook, CHARX without a ccdefault: icon", async () => {
    const { w, image, four, inputs } = await setup();
    const json = await cliKeeping(inputs, "export", four, "-o", w.outDir, "--image", image);
    expect(json.code).toBe(1);
    expect(json.out).toContain("four.json: failed: --image: json output has no place for the picture; use --format png");
    const book = join(w.inDir, "book.json");
    await writeFile(book, JSON.stringify({ spec: "lorebook_v3", data: { entries: [] } }));
    const lore = await cliKeeping([...inputs, book], "upgrade", book, "-o", w.outDir, "--image", image);
    expect(lore.out).toContain("book.json: failed: --image: a lorebook has no picture");
    const charx = await cliKeeping(inputs, "export", four, "-o", w.outDir, "--format", "charx", "--image", image);
    expect(charx.code).toBe(1);
    expect(charx.out).toContain("four.json: failed: --image: CHARX keeps a picture only as the file of an icon whose uri is ccdefault:, and this card has none; use --format png");
    expect(await exists(w.outDir)).toBe(false);
  });

  test("CHARX with a ccdefault: icon carries the picture as that icon's file", async () => {
    const { w, image, inputs } = await setup();
    const icon = join(w.inDir, "icon.json");
    await v4File(icon, (d) => void (d.assets = [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }]));
    const r = await cliKeeping([...inputs, icon], "export", icon, "-o", w.outDir, "--format", "charx", "--image", image);
    expect(r.code).toBe(0);
    const again = liftFile(await bytesOf(join(w.outDir, "icon.v4+v31.charx")), "icon.v4+v31.charx");
    const file = again.binaries.assets["embeded://assets/icon/images/main.png"]!;
    expect(keywords(file)).toEqual(["Comment"]);
    expect(((again.doc.data as JsonObject).assets as JsonObject[])[0]!.uri).toBe("embeded://assets/icon/images/main.png");
  });

  test("--help names --image", async () => {
    for (const command of ["upgrade", "export"]) {
      expect((await cliKeeping([], command, "--help")).out).toMatch(/--image <file\.png>/);
    }
  });
});
```

- [ ] **Step 2: Run them and see them fail.**

Run: `pnpm typecheck; npx vitest run packages/cli/test/image.test.ts`
Expected: FAIL. `Error: Cannot find module '../src/image.ts'` (no tests run; typecheck also fails on the missing module).

- [ ] **Step 3: Create `packages/cli/src/image.ts`:**

```ts
import { readFile } from "node:fs/promises";
import {
  isPng, planCard, readPng, readText, writeChunks, type Binaries, type Change, type JsonObject, type OutputFormat, type Target,
} from "@ccedit/core";
import { readFailure } from "./inputs.ts";

/** Text chunks a PNG input's picture doesn't keep (unpack takes them out): card data and legacy asset files. */
const CARD_DATA = (keyword: string) => ["ccv4", "ccv3", "chara"].includes(keyword) || keyword.startsWith("chara-ext-asset_:");

/** Reads and checks an --image file (PNG signature). Returns its bytes, or a string saying why it can't be used.
 * The picture is kept as a PNG input's is: card and legacy asset chunks, and bytes after IEND, are left out. */
export async function readImageOption(path: string): Promise<Uint8Array | string> {
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await readFile(path));
  } catch (e) {
    const message = readFailure(e);
    if (message === null) throw e;
    return message;
  }
  if (!isPng(bytes)) return "not a PNG picture";
  try {
    return writeChunks(readPng(bytes).chunks.filter((c) => !CARD_DATA(readText(c)?.keyword ?? "")));
  } catch (e) {
    const message = readFailure(e);
    if (message === null) throw e;
    return message;
  }
}

/** The card's binaries with the picture set, and the info Change recording it
 * ("picture added from <name>" / "picture replaced from <name>", step "cli.image", kind "info"). */
export function withImage(binaries: Binaries, bytes: Uint8Array, fileName: string): { binaries: Binaries; change: Change } {
  const had = binaries.image !== undefined;
  return {
    binaries: { ...binaries, image: bytes },
    change: {
      id: "cli.image:image", step: "cli.image", kind: "info", path: "image",
      before: had ? `${binaries.image!.length} bytes` : undefined, after: `${fileName} (${bytes.length} bytes)`, specRef: "phase 5 §6",
      message: `picture ${had ? "replaced" : "added"} from ${fileName}`,
    },
  };
}

/** Why the --image picture can't go into this card as written in `format`, or undefined. A lorebook has no picture;
 * JSON, and a CHARX without a ccdefault: icon, have no place for one (the writer would record it as a loss).
 * Throws what planCard throws (WriteError). */
export function pictureRefusal(doc: JsonObject, kind: "card" | "lorebook", binaries: Binaries, format: OutputFormat, target: Target): string | undefined {
  if (kind === "lorebook") return "--image: a lorebook has no picture";
  const { changes } = planCard(doc, binaries, format, { target });
  if (!changes.some((c) => c.step === "write.binaries" && c.path === "image")) return undefined;
  return format === "charx"
    ? "--image: CHARX keeps a picture only as the file of an icon whose uri is ccdefault:, and this card has none; use --format png"
    : `--image: ${format} output has no place for the picture; use --format png`;
}
```

- [ ] **Step 4: Add the option to `packages/cli/src/args.ts`.** It applies to both commands, so `pack` (Task 3) parses its own:

```diff
diff --git a/packages/cli/src/args.ts b/packages/cli/src/args.ts
index d0d81c6..89b065b 100644
--- a/packages/cli/src/args.ts
+++ b/packages/cli/src/args.ts
@@ -27,4 +27,6 @@ export interface ConvertArgs {
   guesses: string;
   decisions: string | undefined;
+  /** --image: a PNG whose picture the one card written gets. */
+  image: string | undefined;
   report: string | undefined;
   provenance: boolean;
@@ -47,4 +49,5 @@ export function parseConvertArgs(args: readonly string[], command: "upgrade" | "
       "v4-only": { type: "string", default: "keep" },
       ...(command === "upgrade" ? { guesses: { type: "string", default: "fail" }, decisions: { type: "string" } } as const : {}),
+      image: { type: "string" },
       report: { type: "string" },
       "no-provenance": { type: "boolean" },
@@ -56,5 +59,5 @@ export function parseConvertArgs(args: readonly string[], command: "upgrade" | "
   const v = values as typeof values & { guesses?: string; decisions?: string };
   return {
-    out: v.out, target: v.target, format: v.format, v4Only: v["v4-only"], guesses: v.guesses ?? "accept", decisions: v.decisions,
+    out: v.out, target: v.target, format: v.format, v4Only: v["v4-only"], guesses: v.guesses ?? "accept", decisions: v.decisions, image: v.image,
     report: v.report, provenance: !v["no-provenance"], recursive: v.recursive ?? false, force: v.force ?? false,
     help: v.help ?? false, positionals,
```

- [ ] **Step 5: Wire it into `packages/cli/src/commands/convert.ts`.** The file is read and checked right after `--decisions`. The one-card check comes after earlier outputs are skipped and before the guard. The file joins the guarded inputs. Pass 1 refuses a card that can't hold the picture, and the write pass writes with the picture and records the Change:

```diff
diff --git a/packages/cli/src/commands/convert.ts b/packages/cli/src/commands/convert.ts
index 66f9b8f..d315ac3 100644
--- a/packages/cli/src/commands/convert.ts
+++ b/packages/cli/src/commands/convert.ts
@@ -4,10 +4,11 @@ import { basename, extname, join } from "node:path";
 import {
   applyDecisions, applyGuesses, checkTarget, DecisionsFileError, defaultTarget, liftFile, provenanceOf, OUTPUT_TARGETS,
   outputName, parseDecisionsFile, PatchError, validate, writeCard, WriteError,
-  type Decision, type LiftedFile, type OutputFormat, type Target as CardTarget,
+  type Binaries, type Decision, type LiftedFile, type OutputFormat, type Target as CardTarget,
 } from "@ccedit/core";
 import type { Io } from "../io.ts";
 import { parseConvertArgs, type ConvertArgs } from "../args.ts";
+import { pictureRefusal, readImageOption, withImage } from "../image.ts";
 import { gatherInputs, readBytes, readFailure, type InputFile } from "../inputs.ts";
 import { reportJson, reportMarkdown, type ReportItem } from "../report.ts";
 import { guardInputs, isEarlierOutput, planOutputs, SafetyError, writeOutput, type Planned, type Target } from "../safety.ts";
@@ -109,7 +110,19 @@ export async function convert(command: ConvertCommand, args: readonly string[],
     if (typeof read === "string") return fail(`--decisions ${opts.decisions}: ${read}; nothing was written`);
     decisions = read;
   }
+  let image: Uint8Array | undefined;
+  if (opts.image !== undefined) {
+    const read = await readImageOption(opts.image);
+    if (typeof read === "string") return fail(`--image ${opts.image}: ${read}; nothing was written`);
+    image = read;
+  }
   const replay = (lifted: LiftedFile) => applyDecisions(lifted.doc, lifted.report, decisions);
+  /** The card's binaries, with the --image picture when one is given. */
+  const pictured = (lifted: LiftedFile): { binaries: Binaries; changes: LiftedFile["report"]["changes"] } => {
+    if (image === undefined) return { binaries: lifted.binaries, changes: lifted.report.changes };
+    const set = withImage(lifted.binaries, image, basename(opts.image!));
+    return { binaries: set.binaries, changes: [...lifted.report.changes, set.change] };
+  };
 
   const gathered = await gatherInputs(command.name, opts.positionals, opts.recursive, io);
   if (!gathered) return 1;
@@ -129,9 +142,13 @@ export async function convert(command: ConvertCommand, args: readonly string[],
       io.out(`${entry.path}: skipped, an earlier ccedit output\n`);
     } else entries.push(entry);
   }
+  // --image is one card's picture: every card file found counts (a directory's too, read or not); the earlier
+  // ccedit outputs skipped above don't.
+  if (image !== undefined && entries.length > 1) return fail("--image sets one card's picture; give one input");
   const files = entries.map((e) => e.path);
-  // The decisions file is guarded as an input too: no output (the report included) may be, replace or link to it.
-  const guard = await guardInputs([...files, ...(opts.decisions === undefined ? [] : [opts.decisions])]);
+  // The decisions and --image files are guarded as inputs too: no output (the report included) may be, replace or
+  // link to them.
+  const guard = await guardInputs([...files, ...(opts.decisions === undefined ? [] : [opts.decisions]), ...(opts.image === undefined ? [] : [opts.image])]);
   problems.push(...guard.problems);
   const gone = new Set(guard.problems.map((p) => p.path));
   let failed = problems.length > 0;
@@ -153,6 +170,14 @@ export async function convert(command: ConvertCommand, args: readonly string[],
       const format = chooseFormat(opts.format, lifted.kind, lifted.source.container);
       const target = (opts.target as CardTarget | undefined) ?? defaultTarget(format);
       checkTarget(lifted.kind, format, target);
+      if (image !== undefined) {
+        // A failure, never "skipped": a CardError here would read as "not a V4 card" for a directory-found file.
+        const refused = pictureRefusal(lifted.doc, lifted.kind, pictured(lifted).binaries, format, target);
+        if (refused) {
+          items.push({ ...base, status: "failed", error: refused, changes: [] });
+          continue;
+        }
+      }
       items.push({ ...base, status: "written", changes: [], format, target, kind: lifted.kind, sha256: lifted.source.sha256, open, ...(under === undefined ? {} : { under }) });
     } catch (e) {
       if (e instanceof CardError && under !== undefined) {
@@ -177,7 +202,8 @@ export async function convert(command: ConvertCommand, args: readonly string[],
     planned = await planOutputs(guard, targets, opts.force);
   } catch (e) {
     if (e instanceof SafetyError) {
-      // Only card inputs count: the decisions file is guarded as an input too, but it is never a card to leave out.
+      // Only card inputs count: the decisions and --image files are guarded as inputs too, but are never cards to
+      // leave out.
       const earlier = e.message.includes("is an input") && files.some((f) => OUTPUT_NAME.test(basename(f)));
       return fail(`refusing to run, nothing was written:\n${e.message}${earlier ? "\nSome inputs are earlier ccedit outputs (named <name>.<target>.<ext>); leave them out of the inputs or use another -o folder." : ""}`);
     }
@@ -193,13 +219,14 @@ export async function convert(command: ConvertCommand, args: readonly string[],
       const bytes = await readBytes(item.input);
       if (sha256(bytes) !== item.sha256) throw new SafetyError("input changed during the run; not written");
       const lifted = command.read(bytes, basename(item.input));
-      item.changes = lifted.report.changes;
+      const { binaries, changes } = pictured(lifted);
+      item.changes = changes;
       const replayed = replay(lifted);
       const doc = applyGuesses(replayed.doc, lifted.report, opts.guesses === "reject" ? "reject" : "accept", new Set(replayed.decided));
       const provenance = opts.provenance
         ? { provenance: provenanceOf({ sha256: lifted.source.sha256, fileName: lifted.source.fileName, form: lifted.report.form }) }
         : {};
-      const written = writeCard(doc, lifted.binaries, item.format!, { target: item.target!, v4Only: opts.v4Only as "keep" | "drop", ...provenance });
+      const written = writeCard(doc, binaries, item.format!, { target: item.target!, v4Only: opts.v4Only as "keep" | "drop", ...provenance });
       await writeOutput(guard, plan, written.bytes);
       item.output = plan.path;
       item.changes = [...item.changes, ...written.changes];
```

- [ ] **Step 6: Help text.** In `packages/cli/src/commands/upgrade.ts`:

```diff
diff --git a/packages/cli/src/commands/upgrade.ts b/packages/cli/src/commands/upgrade.ts
index 2815df4..1d6d616 100644
--- a/packages/cli/src/commands/upgrade.ts
+++ b/packages/cli/src/commands/upgrade.ts
@@ -18,6 +18,8 @@ written, replaced, renamed or deleted.
                                    extensions.ccedit.v4 (default) or dropped (listed as a loss)
   --format same|json|png|charx     container to write (default same; lorebooks are always json)
   --decisions <file.json>          replay a decisions file from the web app before --guesses
+  --image <file.png>               the picture of the one card written (a PNG; read only, never written).
+                                   A lorebook, JSON output or a CHARX without a ccdefault: icon can't take it
   --guesses fail|accept|reject     cards with judgement changes left: skip them (default), keep the readings, or undo them
   --report <file.json|file.md>     write the report
   --no-provenance                  leave out extensions.ccedit.source
```

In `packages/cli/src/commands/export.ts`:

```diff
diff --git a/packages/cli/src/commands/export.ts b/packages/cli/src/commands/export.ts
index 3d22d8e..c507f6b 100644
--- a/packages/cli/src/commands/export.ts
+++ b/packages/cli/src/commands/export.ts
@@ -18,6 +18,8 @@ does. The input files are never written, replaced, renamed or deleted.
   --v4-only keep|drop              for v4+v31 and v31: what V3.1 has no place for is kept under
                                    extensions.ccedit.v4 (default) or dropped (listed as a loss)
   --format same|json|png|charx     container to write (default same; lorebooks are always json)
+  --image <file.png>               the picture of the one card written (a PNG; read only, never written).
+                                   A lorebook, JSON output or a CHARX without a ccdefault: icon can't take it
   --report <file.json|file.md>     write the report
   --no-provenance                  leave out extensions.ccedit.source
   -r, --recursive                  read directories recursively
```

- [ ] **Step 7: Run green.**

Run: `pnpm typecheck && npx vitest run packages/cli/test/image.test.ts`
Expected: `Tests  10 passed (10)`. Then `pnpm test` → `Test Files  110 passed (110)`, `Tests  1443 passed | 8 skipped (1451)` (on 975f8fb plus this task alone). Then `pnpm build && pnpm pack-smoke` → `pack-smoke: OK`.

- [ ] **Step 8: Commit.**

```bash
git add packages/cli/src/image.ts packages/cli/src/args.ts packages/cli/src/commands/convert.ts packages/cli/src/commands/upgrade.ts packages/cli/src/commands/export.ts packages/cli/test/image.test.ts
git commit -m "CLI: --image on upgrade and export"
```

### Task 2: CLI folder output (`--format folder` on upgrade/export, `unpack`)

**Goal:** `upgrade` and `export` write a V4 card as a card folder `<base>.v4/` with `--format folder` (and `unpack` is `export --format folder`), never replacing a non-empty folder (an existing empty one is filled — ruling (b)), always through a temporary sibling renamed into place, with no provenance inside `card.json` (`ccedit-folder.json`'s `source` is the record — ruling (a)).

**Files:**
- Create: `packages/cli/src/commands/unpack.ts`, `packages/cli/test/folder-output.test.ts`
- Modify: `packages/cli/src/safety.ts` (folder targets, `Guard.folders`, `writeFolder`), `packages/cli/src/commands/convert.ts` (folder branch, `folderName`, `problemCount`, FolderError per card), `packages/cli/src/args.ts` (`unpack` options), `packages/cli/src/report.ts` (`ReportCommand`, `problems`), `packages/cli/src/inputs.ts` (`isCardFolder`; `-r` doesn't enter card folders), `packages/cli/src/commands/export.ts` (exports `EXPORT`; no earlier outputs for folder), `packages/cli/src/commands/upgrade.ts` (help), `packages/cli/src/main.ts` (`unpack`)
- Test: `packages/cli/test/folder-output.test.ts`, `packages/cli/test/helpers.ts` (adds `treeFiles`, `readTree`)

**Acceptance Criteria:**
- [ ] `upgrade pic.png -o out --format folder` writes only `out/pic.v4/`; `packFolder` of it deep-equals the lifted document and its `picture.png` is the source picture; `ccedit-folder.json` is `{format: 1, kind: "card", container: "png", source: {fileName, sha256}}` (APNG recorded as `png`).
- [ ] `export --format folder` and `unpack` write identical folders; `--no-provenance` leaves `source` out of `ccedit-folder.json`; folder output never puts provenance into `card.json`.
- [ ] `unpack` fails a non-V4 card ("not a V4 card; run ccedit upgrade") and goes on; `unpack --format …` is an unknown option.
- [ ] `--format folder` with `--target v31` or `v4+v31` exits 1 with `<cmd>: a folder holds V4; pack it with --target to write V3.1` and writes nothing (no `-o`, no report).
- [ ] A non-empty existing folder target fails that card ("exists and is not empty; a folder is never replaced (--force does not apply)") even with `--force`, its contents untouched; an empty existing folder is filled; other cards are written.
- [ ] A folder target that is a link fails that card and nothing is written through it; a folder target that is (or holds) an input, and any output inside a folder this run writes (e.g. `--report out/x.v4/r.json`), refuse the whole run.
- [ ] A card `unpackCard` refuses fails with `can't be written as a folder (N problems)` and each problem on its own line `  <path>: <message> [<code>]`; the report item carries `problems`; the batch goes on; no temporary folder is left.
- [ ] `--image` with `--format folder` becomes `picture.png`.
- [ ] `-r` never enters a card folder (a directory holding `ccedit-folder.json`) for any command, so its `card.json` / `picture.png` are never read as cards (ruling (d)).

**Verify:** `pnpm typecheck && npx vitest run packages/cli` → 12 files, 122 tests passed.

**Steps:**

- [ ] **Step 1: test helpers.** Apply to `packages/cli/test/helpers.ts` (`git apply`):

```diff
diff --git a/packages/cli/test/helpers.ts b/packages/cli/test/helpers.ts
index 708adcf..befa616 100644
--- a/packages/cli/test/helpers.ts
+++ b/packages/cli/test/helpers.ts
@@ -1,7 +1,7 @@
 import { createHash } from "node:crypto";
-import { mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
+import { mkdir, mkdtemp, readdir, readFile, stat, writeFile } from "node:fs/promises";
 import { tmpdir } from "node:os";
-import { join } from "node:path";
+import { join, relative, sep } from "node:path";
 import { expect } from "vitest";
 import { liftJson, writeV4 } from "@ccedit/core";
 import { cardChunk, makePng } from "../../core/test/helpers/png.ts";
@@ -53,3 +53,16 @@ export async function cliKeeping(inputs: string[], ...argv: string[]) {
   await expectUnchanged(before);
   return result;
 }
+
+/** Every regular file under `dir` (recursively), as paths: a folder's files, for cliKeeping. */
+export async function treeFiles(dir: string): Promise<string[]> {
+  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
+  return entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort();
+}
+
+/** A folder as FolderFiles (relative POSIX paths to bytes), for comparing with core's packFolder/unpackCard. */
+export async function readTree(dir: string): Promise<Map<string, Uint8Array>> {
+  const files = new Map<string, Uint8Array>();
+  for (const p of await treeFiles(dir)) files.set(relative(dir, p).split(sep).join("/"), new Uint8Array(await readFile(p)));
+  return files;
+}
```

- [ ] **Step 2: failing tests.** Create `packages/cli/test/folder-output.test.ts` with exactly:

```ts
import { describe, expect, test } from "vitest";
import { mkdir, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { FOLDER_META, liftFile, packFolder, textChunk, type JsonObject } from "@ccedit/core";
import { makePng } from "../../core/test/helpers/png.ts";
import { cliKeeping, readTree, treeFiles, v4File, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const bytesOf = async (p: string) => new Uint8Array(await readFile(p));
const ls = (p: string) => readdir(p).then((n) => n.sort(), () => []);

describe("--format folder and unpack", () => {
  test("upgrade --format folder writes <base>.v4/ that packs back to the upgraded card, picture included", async () => {
    const w = await workspace();
    const r = await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir, "--format", "folder");
    expect(r.code).toBe(0);
    expect(r.out).toContain(`${w.files.pic} → ${join(w.outDir, "pic.v4")}`);
    expect(await ls(w.outDir)).toEqual(["pic.v4"]); // no temporary folder left behind
    const dir = join(w.outDir, "pic.v4");
    const lifted = liftFile(await bytesOf(w.files.pic), "pic.png");
    const meta = JSON.parse(await readFile(join(dir, FOLDER_META), "utf8")) as JsonObject;
    expect(meta).toEqual({ format: 1, kind: "card", container: "png", source: { fileName: "pic.png", sha256: lifted.source.sha256 } });
    const packed = packFolder(await readTree(dir));
    expect(packed.doc).toEqual(lifted.doc);
    expect(packed.binaries.image).toEqual(lifted.binaries.image);
  });

  test("export --format folder and unpack write the same folder; --no-provenance leaves out source", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four, (d) => void (d.description = "line one\nline two"));
    const inputs = [...all(w), four];
    expect((await cliKeeping(inputs, "export", four, "-o", join(w.root, "a"), "--format", "folder")).code).toBe(0);
    expect((await cliKeeping(inputs, "unpack", four, "-o", join(w.root, "b"))).code).toBe(0);
    const a = await readTree(join(w.root, "a", "four.v4"));
    expect(a).toEqual(await readTree(join(w.root, "b", "four.v4")));
    expect(new TextDecoder().decode(a.get("text/description.md"))).toBe("line one\nline two\n");
    expect(JSON.parse(new TextDecoder().decode(a.get(FOLDER_META))).container).toBe("json");
    expect((await cliKeeping(inputs, "unpack", four, "-o", join(w.root, "c"), "--no-provenance")).code).toBe(0);
    expect(JSON.parse(await readFile(join(w.root, "c", "four.v4", FOLDER_META), "utf8"))).toEqual({ format: 1, kind: "card", container: "json" });
  });

  test("unpack refuses a card that isn't V4 and goes on; unpack has no --format", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const r = await cliKeeping([...all(w), four], "unpack", w.files.plain, four, "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/plain\.json: failed: not a V4 card; run ccedit upgrade/);
    expect(await ls(w.outDir)).toEqual(["four.v4"]);
    const bad = await cliKeeping([...all(w), four], "unpack", four, "-o", w.outDir, "--format", "png");
    expect(bad.code).toBe(1);
    expect(bad.err).toMatch(/unpack: .*--format/);
  });

  test("a V3.1 target is refused before anything is written", async () => {
    const w = await workspace();
    for (const target of ["v31", "v4+v31"]) {
      const r = await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir, "--format", "folder", "--target", target, "--report", join(w.outDir, "r.json"));
      expect(r.code).toBe(1);
      expect(r.err).toBe("upgrade: a folder holds V4; pack it with --target to write V3.1\n");
    }
    expect(await ls(w.outDir)).toEqual([]);
    expect((await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir, "--format", "folder", "--target", "v4")).code).toBe(0);
  });

  test("a non-empty folder target is refused for that card, even with --force; an empty one is filled", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const inputs = [...all(w), four];
    await mkdir(join(w.outDir, "pic.v4"), { recursive: true });
    await writeFile(join(w.outDir, "pic.v4", "notes.txt"), "mine");
    await mkdir(join(w.outDir, "four.v4"));
    const r = await cliKeeping(inputs, "export", four, "-o", w.outDir, "--format", "folder", "--force");
    expect(r.code).toBe(0);
    expect(await ls(join(w.outDir, "four.v4"))).toContain("card.json");
    const up = await cliKeeping(inputs, "upgrade", w.files.pic, w.files.plain, "-o", w.outDir, "--format", "folder", "--force");
    expect(up.code).toBe(1);
    expect(up.out).toMatch(/pic\.png: failed: .*pic\.v4: exists and is not empty; a folder is never replaced/);
    expect(up.out).toContain(`${w.files.plain} → ${join(w.outDir, "plain.v4")}`);
    expect(await ls(join(w.outDir, "pic.v4"))).toEqual(["notes.txt"]);
    expect(await readFile(join(w.outDir, "pic.v4", "notes.txt"), "utf8")).toBe("mine");
  });

  test("never through a link, never onto an input, nothing written inside a folder output", async () => {
    const w = await workspace();
    const elsewhere = join(w.root, "elsewhere");
    await mkdir(elsewhere);
    await mkdir(w.outDir);
    await symlink(elsewhere, join(w.outDir, "pic.v4"));
    const linked = await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir, "--format", "folder");
    expect(linked.code).toBe(1);
    expect(linked.out).toMatch(/pic\.v4: is a link; a folder is never written through a link/);
    expect(await ls(elsewhere)).toEqual([]);
    // An input named so that its folder output would be the input itself.
    const named = join(w.inDir, "odd.v4");
    await v4File(named);
    const onto = await cliKeeping([...all(w), named], "export", named, "-o", w.inDir, "--format", "folder");
    expect(onto.code).toBe(1);
    expect(onto.err).toMatch(/refusing to run, nothing was written:\n.*odd\.v4: is an input/);
    const inside = await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--format", "folder", "--report", join(w.outDir, "plain.v4", "r.json"));
    expect(inside.code).toBe(1);
    expect(inside.err).toMatch(/r\.json: is inside the folder .*plain\.v4 that this run writes/);
    expect(await ls(w.outDir)).toEqual(["pic.v4"]);
  });

  test("a card a folder can't hold exactly fails with every problem listed; the batch goes on", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four, (d) => void (d.extensions = { x: { $file: "a" }, y: { $file: "b" } }));
    const good = join(w.inDir, "good.json");
    await v4File(good);
    const report = join(w.root, "r.json");
    const r = await cliKeeping([...all(w), four, good], "unpack", four, good, "-o", w.outDir, "--report", report);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/four\.json: failed: can't be written as a folder \(2 problems\)\n  \/data\/extensions\/x: .* \[bad-marker\]\n  \/data\/extensions\/y: /);
    expect(await ls(w.outDir)).toEqual(["good.v4"]);
    const items = (JSON.parse(await readFile(report, "utf8")) as { items: { problems?: { code: string }[] }[] }).items;
    expect(items[0]!.problems?.map((p) => p.code)).toEqual(["bad-marker", "bad-marker"]);
  });

  test("--image goes into picture.png", async () => {
    const w = await workspace();
    const image = join(w.root, "face.png");
    const face = makePng([textChunk("Comment", "face")]);
    await writeFile(image, face);
    const r = await cliKeeping([...all(w), image], "upgrade", w.files.plain, "-o", w.outDir, "--format", "folder", "--image", image);
    expect(r.code).toBe(0);
    expect(await bytesOf(join(w.outDir, "plain.v4", "picture.png"))).toEqual(face);
  });

  test("-r does not read the files of a card folder as cards", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.inDir, "--format", "folder")).code).toBe(0);
    const folder = await treeFiles(join(w.inDir, "pic.v4"));
    const r = await cliKeeping([...all(w), ...folder], "upgrade", w.inDir, "-r", "-o", w.outDir, "--guesses", "accept");
    expect(r.code).toBe(0);
    expect(await ls(w.outDir)).toEqual(["adult.v4.json", "pic.v4+v31.png", "plain.v4.json"]);
  });
});
```

- [ ] **Step 3: run them red.** `pnpm typecheck && npx vitest run packages/cli/test/folder-output.test.ts` → 9 failed: `expected 1 to be +0` (five tests), `expected 'upgrade: --format folder is not one of same, json, png, charx\n' to be 'upgrade: a folder holds V4; …'`, and three `expected '' to match …`.

- [ ] **Step 4: safety.ts — folder targets and writeFolder.** Apply to `packages/cli/src/safety.ts` (`git apply`):

```diff
diff --git a/packages/cli/src/safety.ts b/packages/cli/src/safety.ts
index e8275ee..abfd9f9 100644
--- a/packages/cli/src/safety.ts
+++ b/packages/cli/src/safety.ts
@@ -1,9 +1,9 @@
 import type { Stats } from "node:fs";
 import { constants } from "node:fs";
-import { copyFile, link, lstat, mkdir, readFile, realpath, rename, stat, unlink, writeFile } from "node:fs/promises";
+import { copyFile, link, lstat, mkdir, readdir, readFile, realpath, rename, rm, stat, unlink, writeFile } from "node:fs/promises";
 import { randomBytes } from "node:crypto";
-import { basename, dirname, join, resolve } from "node:path";
-import { isObject, unpack } from "@ccedit/core";
+import { basename, dirname, join, resolve, sep } from "node:path";
+import { isObject, unpack, type FolderFiles } from "@ccedit/core";
 
 /** Spec goal 8: no output may be, replace or write through to an input. */
 export class SafetyError extends Error {
@@ -24,15 +24,18 @@ export interface Guard {
   inputs: readonly Identity[];
   /** Inputs that could not be examined (for example, vanished after expansion). */
   problems: { path: string; message: string }[];
+  /** Folders read as inputs (pack): nothing may be written onto or inside them. */
+  folders?: readonly Identity[];
 }
 
-/** Identify every input. One that can't be examined goes to `problems` instead of aborting the run. */
-export async function guardInputs(inputs: readonly string[]): Promise<Guard> {
-  const guard: { inputs: Identity[]; problems: { path: string; message: string }[] } = { inputs: [], problems: [] };
-  for (const path of inputs) {
+/** Identify every input (files, and the folders pack reads). One that can't be examined goes to `problems` instead
+ * of aborting the run. */
+export async function guardInputs(inputs: readonly string[], folders: readonly string[] = []): Promise<Guard> {
+  const guard: { inputs: Identity[]; problems: { path: string; message: string }[]; folders: Identity[] } = { inputs: [], problems: [], folders: [] };
+  for (const [path, list] of [...inputs.map((p) => [p, guard.inputs] as const), ...folders.map((p) => [p, guard.folders] as const)]) {
     try {
       const s = await stat(path);
-      guard.inputs.push({ dev: s.dev, ino: s.ino, real: await realpath(path), path });
+      list.push({ dev: s.dev, ino: s.ino, real: await realpath(path), path });
     } catch (e) {
       const err = e as NodeJS.ErrnoException;
       if (typeof err.code !== "string") throw e;
@@ -46,8 +49,9 @@ const sameFile = (g: Guard, s: Stats | undefined) => (s ? g.inputs.find((i) => i
 
 export interface Target {
   path: string;
-  /** A card or lorebook file, or the upgrade report. Decides what counts as "an earlier ccedit output". */
-  kind: "card" | "report";
+  /** A card or lorebook file, the report, or a card folder (phase 5 §4: never replaced when not empty; no --force).
+   * Decides what counts as "an earlier ccedit output". */
+  kind: "card" | "report" | "folder";
   /** What would be written here (the input, or "the report"); names both sides of a collision. */
   from?: string;
   /** Cards: the input's file name. --force replaces an existing file only when its provenance names this file. */
@@ -65,13 +69,13 @@ export interface Planned {
 const decoder = new TextDecoder();
 
 /** Whether the file at `path` is something an earlier run of ccedit wrote (so --force may replace it). */
-export async function isEarlierOutput(path: string, kind: Target["kind"], source?: string | ((fileName: unknown) => boolean)): Promise<boolean> {
+export async function isEarlierOutput(path: string, kind: "card" | "report", source?: string | ((fileName: unknown) => boolean)): Promise<boolean> {
   try {
     if (!(await stat(path)).isFile()) return false;
     const bytes = new Uint8Array(await readFile(path));
     if (kind === "report") {
       const text = decoder.decode(bytes);
-      if (/^# ccedit (?:upgrade|export) report\n/.test(text)) return true;
+      if (/^# ccedit (?:upgrade|export|unpack|pack) report\n/.test(text)) return true;
       const parsed: unknown = JSON.parse(text);
       return isObject(parsed) && parsed.tool === "ccedit" && Array.isArray(parsed.items);
     }
@@ -111,8 +115,10 @@ async function resolveTarget(p: string): Promise<string> {
 }
 
 /** Resolve every output path and check it against the inputs. Writes and creates nothing (directories are made at
- * write time). Throws SafetyError listing every problem that refuses the whole run. Two targets that resolve to
- * one path don't refuse the run: each of them is blocked, naming what would have been written there. */
+ * write time). Throws SafetyError listing every problem that refuses the whole run: an output that is an input, links
+ * to one or holds one, or that lies inside a folder being packed or a folder this run writes. Two targets that
+ * resolve to one path don't refuse the run: each of them is blocked, naming what would have been written there.
+ * A folder target that is a link, not a folder, or a folder that isn't empty is blocked (--force never applies). */
 export async function planOutputs(guard: Guard, targets: readonly (Target | string)[], force: boolean): Promise<Planned[]> {
   const problems: string[] = [];
   const planned: Planned[] = [];
@@ -138,8 +144,26 @@ export async function planOutputs(guard: Guard, targets: readonly (Target | stri
       problems.push(`${full}: is an input (${asInput.path})`);
       continue;
     }
+    const packed = guard.folders?.find((f) => full === f.real || full.startsWith(f.real + sep));
+    if (packed) {
+      problems.push(`${full}: is inside a folder being packed (${packed.path})`);
+      continue;
+    }
+    if (kind === "folder") {
+      const held = guard.inputs.find((i) => i.real.startsWith(full + sep));
+      if (held) {
+        problems.push(`${full}: holds an input (${held.path})`);
+        continue;
+      }
+    }
     const entry = await lstat(full).catch(() => undefined);
     if (!entry) continue;
+    if (kind === "folder") {
+      if (entry.isSymbolicLink()) plan.blocked = `${full}: is a link; a folder is never written through a link`;
+      else if (!entry.isDirectory()) plan.blocked = `${full}: exists and is not a folder; not replaced`;
+      else if ((await readdir(full)).length) plan.blocked = `${full}: exists and is not empty; a folder is never replaced (--force does not apply)`;
+      continue;
+    }
     if (entry.isSymbolicLink()) {
       const target = await realpath(full).catch(() => undefined);
       const hit = guard.inputs.find((i) => i.real === target) ?? sameFile(guard, await stat(full).catch(() => undefined));
@@ -157,9 +181,14 @@ export async function planOutputs(guard: Guard, targets: readonly (Target | stri
       problems.push(`${full}: exists (use --force to replace an earlier output)`);
       continue;
     }
-    if (await isEarlierOutput(full, kind, source)) plan.replaces = { dev: entry.dev, ino: entry.ino };
+    if (await isEarlierOutput(full, kind as "card" | "report", source)) plan.replaces = { dev: entry.dev, ino: entry.ino };
     else plan.blocked = `${full} exists and is not an earlier ccedit output${source === undefined ? "" : ` of ${source}`}; not replaced`;
   }
+  const folders = targets.flatMap((t, n) => (typeof t !== "string" && t.kind === "folder" ? [planned[n]!.path] : []));
+  for (const p of planned) {
+    const outer = folders.find((f) => p.path.startsWith(f + sep));
+    if (outer) problems.push(`${p.path}: is inside the folder ${outer} that this run writes`);
+  }
   if (problems.length) throw new SafetyError(problems.join("\n"));
   for (const [full, sharing] of seen) {
     if (sharing.length < 2) continue;
@@ -235,3 +264,43 @@ export async function writeOutput(guard: Guard, plan: Planned, bytes: Uint8Array
     await unlink(tmp).catch(() => undefined);
   }
 }
+
+/** Folder-file paths writeFolder accepts: relative POSIX, no empty, "." or ".." segment, no backslash. */
+const plainRelative = (p: string) => !p.includes("\\") && p.split("/").every((s) => s !== "" && s !== "." && s !== "..");
+
+/**
+ * Write a card folder at a planned path (phase 5 §4). Every file goes into a new temporary folder beside the target
+ * (exclusive creation throughout); the folder is renamed into place only when complete, and only while the target is
+ * still absent or an empty folder (rename fails on a folder that isn't empty, and on a link or file). The temporary
+ * folder is removed when anything fails.
+ */
+export async function writeFolder(plan: Planned, files: FolderFiles): Promise<void> {
+  if (plan.blocked) throw new SafetyError(plan.blocked);
+  const full = plan.path;
+  const dir = dirname(full);
+  await mkdir(dir, { recursive: true });
+  const tmp = join(dir, `.${basename(full)}.${randomBytes(6).toString("hex")}.tmp`);
+  await mkdir(tmp);
+  let placed = false;
+  const appeared = () => new SafetyError(`${full}: appeared after the run was checked; not replaced`);
+  try {
+    for (const path of [...files.keys()].sort()) {
+      if (!plainRelative(path)) throw new SafetyError(`${full}: ${path} is not a plain relative path; nothing was written`);
+      const at = join(tmp, ...path.split("/"));
+      await mkdir(dirname(at), { recursive: true });
+      await writeFile(at, files.get(path)!, { flag: "wx" });
+    }
+    const entry = await lstat(full).catch(() => undefined);
+    if (entry && (entry.isSymbolicLink() || !entry.isDirectory() || (await readdir(full)).length)) throw appeared();
+    try {
+      await rename(tmp, full);
+    } catch (e) {
+      const code = (e as NodeJS.ErrnoException).code;
+      if (code === "ENOTEMPTY" || code === "EEXIST" || code === "ENOTDIR" || code === "EISDIR") throw appeared();
+      throw e;
+    }
+    placed = true;
+  } finally {
+    if (!placed) await rm(tmp, { recursive: true, force: true });
+  }
+}
```

- [ ] **Step 5: args.ts — unpack's options.** Apply to `packages/cli/src/args.ts` (`git apply`):

```diff
diff --git a/packages/cli/src/args.ts b/packages/cli/src/args.ts
index 89b065b..955eb7b 100644
--- a/packages/cli/src/args.ts
+++ b/packages/cli/src/args.ts
@@ -36,17 +36,16 @@ export interface ConvertArgs {
   positionals: string[];
 }
 
-/** upgrade's and export's options; export doesn't take --guesses or --decisions (an unknown option there).
+/** upgrade's, export's and unpack's options; export and unpack don't take --guesses or --decisions, and unpack (always
+ * `--format folder`, V4) doesn't take --format, --target or --v4-only (unknown options there).
  * Value checks live in the command, which words each refusal. */
-export function parseConvertArgs(args: readonly string[], command: "upgrade" | "export"): ConvertArgs {
+export function parseConvertArgs(args: readonly string[], command: "upgrade" | "export" | "unpack"): ConvertArgs {
   const { values, positionals } = parseArgs({
     args: [...args],
     allowPositionals: true,
     options: {
       out: { type: "string", short: "o" },
-      target: { type: "string" },
-      format: { type: "string", default: "same" },
-      "v4-only": { type: "string", default: "keep" },
+      ...(command === "unpack" ? {} : { target: { type: "string" }, format: { type: "string", default: "same" }, "v4-only": { type: "string", default: "keep" } } as const),
       ...(command === "upgrade" ? { guesses: { type: "string", default: "fail" }, decisions: { type: "string" } } as const : {}),
       image: { type: "string" },
       report: { type: "string" },
@@ -56,9 +55,9 @@ export function parseConvertArgs(args: readonly string[], command: "upgrade" | "
       help: { type: "boolean", short: "h" },
     },
   });
-  const v = values as typeof values & { guesses?: string; decisions?: string };
+  const v = values as typeof values & { target?: string; format?: string; "v4-only"?: string; guesses?: string; decisions?: string };
   return {
-    out: v.out, target: v.target, format: v.format, v4Only: v["v4-only"], guesses: v.guesses ?? "accept", decisions: v.decisions, image: v.image,
+    out: v.out, target: v.target, format: v.format ?? "folder", v4Only: v["v4-only"] ?? "keep", guesses: v.guesses ?? "accept", decisions: v.decisions, image: v.image,
     report: v.report, provenance: !v["no-provenance"], recursive: v.recursive ?? false, force: v.force ?? false,
     help: v.help ?? false, positionals,
   };
```

- [ ] **Step 6: report.ts — commands and problems.** Apply to `packages/cli/src/report.ts` (`git apply`):

```diff
diff --git a/packages/cli/src/report.ts b/packages/cli/src/report.ts
index f35dcf9..db8ed00 100644
--- a/packages/cli/src/report.ts
+++ b/packages/cli/src/report.ts
@@ -1,10 +1,16 @@
-import { CORE_VERSION, type Change, type Diagnostic, type SourceForm } from "@ccedit/core";
+import { CORE_VERSION, type Change, type Diagnostic, type FolderProblem, type SourceForm } from "@ccedit/core";
+
+/** The commands that write a report. */
+export type ReportCommand = "upgrade" | "export" | "unpack" | "pack";
+const DONE: Record<ReportCommand, string> = { upgrade: "upgraded", export: "exported", unpack: "unpacked", pack: "packed" };
 
 export interface ReportItem {
   input: string;
   status: "written" | "skipped" | "failed";
   output?: string;
   error?: string;
+  /** A card folder that can't be packed, or a card that can't be written as a folder: every problem (phase 5 §3). */
+  problems?: FolderProblem[];
   /** --decisions: keys of decisions that matched no judgement of this card (main §10.1). */
   notApplied?: string[];
   form?: SourceForm;
@@ -21,9 +27,9 @@ export function reportJson(items: readonly ReportItem[], earlierOutputs: readonl
 
 const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
 
-export function reportMarkdown(items: readonly ReportItem[], earlierOutputs: readonly string[] = [], command: "upgrade" | "export" = "upgrade", notV4: readonly string[] = []): string {
+export function reportMarkdown(items: readonly ReportItem[], earlierOutputs: readonly string[] = [], command: ReportCommand = "upgrade", notV4: readonly string[] = []): string {
   const parts = [`# ccedit ${command} report\n\nccedit ${CORE_VERSION}\n`];
-  if (!items.length) parts.push(`Nothing was ${command === "upgrade" ? "upgraded" : "exported"}.\n`);
+  if (!items.length) parts.push(`Nothing was ${DONE[command]}.\n`);
   if (earlierOutputs.length) {
     parts.push("## Skipped: earlier ccedit outputs\n", ...earlierOutputs.map((p) => `- ${p}`), "");
   }
@@ -34,6 +40,7 @@ export function reportMarkdown(items: readonly ReportItem[], earlierOutputs: rea
     parts.push(`## ${item.input}\n`);
     parts.push(`- status: ${item.status}${item.output ? ` → ${item.output}` : ""}${item.error ? ` (${item.error})` : ""}`);
     if (item.form) parts.push(`- source form: ${item.form}`);
+    for (const p of item.problems ?? []) parts.push(`- problem ${p.path}: ${p.message} [${p.code}]`);
     if (item.notApplied?.length) parts.push(`- decisions not applied: ${item.notApplied.map((k) => `\`${k}\``).join(", ")}`);
     parts.push("");
     if (item.changes.length) {
```

- [ ] **Step 7: inputs.ts — card folders aren't walked.** Apply to `packages/cli/src/inputs.ts` (`git apply`):

```diff
diff --git a/packages/cli/src/inputs.ts b/packages/cli/src/inputs.ts
index 2ef063c..b38c43a 100644
--- a/packages/cli/src/inputs.ts
+++ b/packages/cli/src/inputs.ts
@@ -1,6 +1,6 @@
-import { readdir, readFile, realpath, stat } from "node:fs/promises";
+import { lstat, readdir, readFile, realpath, stat } from "node:fs/promises";
 import { dirname, extname, join, relative } from "node:path";
-import { ReadError } from "@ccedit/core";
+import { FOLDER_META, ReadError } from "@ccedit/core";
 import type { Io } from "./io.ts";
 
 export const CARD_EXTENSIONS = new Set([".png", ".apng", ".json", ".charx"]);
@@ -17,6 +17,9 @@ export interface InputFile {
   under?: string;
 }
 
+/** Whether `dir` is a card folder (phase 5 §2): it holds a ccedit-folder.json (any kind of entry). */
+export const isCardFolder = (dir: string): Promise<boolean> => lstat(join(dir, FOLDER_META)).then(() => true, () => false);
+
 /** Why a per-file read or lift failed, or null for a programmer error (which must propagate). */
 export function readFailure(e: unknown): string | null {
   if (e instanceof ReadError) return e.message;
@@ -26,8 +29,8 @@ export function readFailure(e: unknown): string | null {
 }
 
 /**
- * Files as given; a directory's card files (sorted; subdirectories only when recursive; symlinked files followed,
- * symlinked directories not); each real file once. An operand or entry that can't be examined goes to `problems`
+ * Files as given; a directory's card files (sorted; subdirectories only when recursive, and never a card folder's,
+ * whose files are a folder's parts, not cards; symlinked files followed, symlinked directories not); each real file once. An operand or entry that can't be examined goes to `problems`
  * and the rest carry on.
  */
 export async function expandInputs(paths: readonly string[], recursive: boolean, problems?: ExpandProblem[]): Promise<string[]> {
@@ -62,7 +65,7 @@ export async function expandInputFiles(paths: readonly string[], recursive: bool
       const p = join(dir, e.name);
       try {
         if (e.isDirectory()) {
-          if (recursive) await walk(p, operand);
+          if (recursive && !(await isCardFolder(p))) await walk(p, operand);
         } else if (CARD_EXTENSIONS.has(extname(e.name).toLowerCase()) && (e.isFile() || (e.isSymbolicLink() && (await stat(p)).isFile()))) await add(p, operand);
       } catch (err) {
         fail(p, err);
```

- [ ] **Step 8: convert.ts — the folder branch.** Apply to `packages/cli/src/commands/convert.ts` (`git apply`):

```diff
diff --git a/packages/cli/src/commands/convert.ts b/packages/cli/src/commands/convert.ts
index d315ac3..2f454d7 100644
--- a/packages/cli/src/commands/convert.ts
+++ b/packages/cli/src/commands/convert.ts
@@ -2,21 +2,21 @@ import { createHash } from "node:crypto";
 import { readFile } from "node:fs/promises";
 import { basename, extname, join } from "node:path";
 import {
-  applyDecisions, applyGuesses, checkTarget, DecisionsFileError, defaultTarget, liftFile, provenanceOf, OUTPUT_TARGETS,
-  outputName, parseDecisionsFile, PatchError, validate, writeCard, WriteError,
-  type Binaries, type Decision, type LiftedFile, type OutputFormat, type Target as CardTarget,
+  applyDecisions, applyGuesses, checkTarget, DecisionsFileError, defaultTarget, FolderError, liftFile, provenanceOf, OUTPUT_TARGETS,
+  outputName, parseDecisionsFile, PatchError, unpackCard, validate, writeCard, WriteError,
+  type Binaries, type Decision, type FolderMeta, type LiftedFile, type OutputFormat, type Target as CardTarget,
 } from "@ccedit/core";
 import type { Io } from "../io.ts";
 import { parseConvertArgs, type ConvertArgs } from "../args.ts";
 import { pictureRefusal, readImageOption, withImage } from "../image.ts";
 import { gatherInputs, readBytes, readFailure, type InputFile } from "../inputs.ts";
 import { reportJson, reportMarkdown, type ReportItem } from "../report.ts";
-import { guardInputs, isEarlierOutput, planOutputs, SafetyError, writeOutput, type Planned, type Target } from "../safety.ts";
+import { guardInputs, isEarlierOutput, planOutputs, SafetyError, writeFolder, writeOutput, type Planned, type Target } from "../safety.ts";
 
 /** What upgrade and export do differently; everything else (guard, two passes, expansion, collisions, report) is
  * this one pipeline. */
 export interface ConvertCommand {
-  name: "upgrade" | "export";
+  name: "upgrade" | "export" | "unpack";
   help: string;
   /** Pass-1 and pass-2 reading. Throws CardError (or ReadError) to fail that card only; a CardError for a file
    * found by expanding a directory skips it instead (one line, not a failure). */
@@ -37,7 +37,8 @@ export class CardError extends Error {
 interface Item extends ReportItem {
   under?: string;
   sha256?: string;
-  format?: OutputFormat;
+  /** "folder": written as a card folder (phase 5 §4), always V4. */
+  format?: OutputFormat | "folder";
   target?: CardTarget;
   kind?: "card" | "lorebook";
   /** Judgements the decisions file didn't decide (left to --guesses). */
@@ -63,6 +64,15 @@ const stem = (name: string) => basename(name, extname(name));
 /** An output's name without `.<target>.<ext>`: the stem of the input it was made from. */
 const stemOf = (outputFile: string) => outputFile.replace(outputNamePattern(OUTPUT_TARGETS), "");
 
+/** A card folder's name (phase 5 §4): `<base>.v4`, <base> as outputName computes it. */
+export const folderName = (fileName: string): string => outputName(fileName, "card", "json", "v4").slice(0, -".json".length);
+
+/** The container a folder records: the source's, an APNG being a PNG. */
+const folderContainer = (container: LiftedFile["source"]["container"]): FolderMeta["container"] => (container === "apng" ? "png" : container);
+
+/** The summary line of a FolderError, whose problems are listed one per line under it. */
+export const problemCount = (e: FolderError): string => `${e.problems.length} problem${e.problems.length === 1 ? "" : "s"}`;
+
 const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
 
 /** --decisions: read and check the file before anything else happens. A string is why it can't be used. */
@@ -89,7 +99,8 @@ function checkOptions(opts: ConvertArgs, command: ConvertCommand["name"]): strin
   if (!opts.out) return "-o <dir> is required";
   if (opts.target !== undefined && !(OUTPUT_TARGETS as readonly string[]).includes(opts.target)) return `--target ${opts.target} is not one of ${OUTPUT_TARGETS.join(", ")}`;
   if (!["keep", "drop"].includes(opts.v4Only)) return `--v4-only ${opts.v4Only} is not one of keep, drop`;
-  if (!["same", "json", "png", "charx"].includes(opts.format)) return `--format ${opts.format} is not one of same, json, png, charx`;
+  if (!["same", "json", "png", "charx", "folder"].includes(opts.format)) return `--format ${opts.format} is not one of same, json, png, charx, folder`;
+  if (opts.format === "folder" && opts.target !== undefined && opts.target !== "v4") return "a folder holds V4; pack it with --target to write V3.1";
   if (command === "upgrade" && !["fail", "accept", "reject"].includes(opts.guesses)) return `--guesses ${opts.guesses} is not one of fail, accept, reject`;
   if (opts.report && ![".json", ".md"].includes(extname(opts.report))) return "--report must end in .json or .md";
   return undefined;
@@ -135,7 +146,8 @@ export async function convert(command: ConvertCommand, args: readonly string[],
   const earlierOutputs: string[] = [];
   const notV4: string[] = [];
   for (const entry of gathered.entries) {
-    const earlier = entry.under !== undefined && outputNamePattern(await command.earlierTargets(entry.path, opts)).test(basename(entry.path))
+    const earlierTargets = entry.under === undefined ? [] : await command.earlierTargets(entry.path, opts);
+    const earlier = earlierTargets.length > 0 && outputNamePattern(earlierTargets).test(basename(entry.path))
       && (await isEarlierOutput(entry.path, "card", (name) => typeof name === "string" && stemOf(basename(entry.path)) === stem(name)));
     if (earlier) {
       earlierOutputs.push(entry.path);
@@ -167,12 +179,15 @@ export async function convert(command: ConvertCommand, args: readonly string[],
         items.push({ ...base, status: "skipped", changes: lifted.report.changes, open });
         continue;
       }
-      const format = chooseFormat(opts.format, lifted.kind, lifted.source.container);
-      const target = (opts.target as CardTarget | undefined) ?? defaultTarget(format);
-      checkTarget(lifted.kind, format, target);
+      const folder = opts.format === "folder";
+      const format = folder ? "folder" : chooseFormat(opts.format, lifted.kind, lifted.source.container);
+      const target = format === "folder" ? "v4" : (opts.target as CardTarget | undefined) ?? defaultTarget(format);
+      if (format !== "folder") checkTarget(lifted.kind, format, target);
       if (image !== undefined) {
         // A failure, never "skipped": a CardError here would read as "not a V4 card" for a directory-found file.
-        const refused = pictureRefusal(lifted.doc, lifted.kind, pictured(lifted).binaries, format, target);
+        // A folder keeps any picture (picture.png); only a lorebook has none.
+        const refused = format !== "folder" ? pictureRefusal(lifted.doc, lifted.kind, pictured(lifted).binaries, format, target)
+          : lifted.kind === "lorebook" ? "--image: a lorebook has no picture" : undefined;
         if (refused) {
           items.push({ ...base, status: "failed", error: refused, changes: [] });
           continue;
@@ -195,7 +210,9 @@ export async function convert(command: ConvertCommand, args: readonly string[],
 
   // 2. Check every output before writing any (names only). A directory's files keep their folders under -o.
   const ready = items.filter((i) => i.status === "written");
-  const targets: Target[] = ready.map((i) => ({ path: join(opts.out!, i.under ?? "", outputName(basename(i.input), i.kind!, i.format!, i.target!)), kind: "card", from: i.input, source: basename(i.input) }));
+  const targets: Target[] = ready.map((i) => i.format === "folder"
+    ? { path: join(opts.out!, i.under ?? "", folderName(basename(i.input))), kind: "folder", from: i.input }
+    : { path: join(opts.out!, i.under ?? "", outputName(basename(i.input), i.kind!, i.format!, i.target!)), kind: "card", from: i.input, source: basename(i.input) });
   if (opts.report) targets.push({ path: opts.report, kind: "report", from: "the report" });
   let planned: Planned[];
   try {
@@ -223,15 +240,32 @@ export async function convert(command: ConvertCommand, args: readonly string[],
       item.changes = changes;
       const replayed = replay(lifted);
       const doc = applyGuesses(replayed.doc, lifted.report, opts.guesses === "reject" ? "reject" : "accept", new Set(replayed.decided));
+      if (item.format === "folder") {
+        // The document as upgraded or read, without provenance in it: ccedit-folder.json's source records the input.
+        const meta: FolderMeta = {
+          container: folderContainer(lifted.source.container),
+          ...(opts.provenance ? { source: { fileName: lifted.source.fileName, sha256: lifted.source.sha256 } } : {}),
+        };
+        await writeFolder(plan, unpackCard(doc, lifted.kind, binaries, meta));
+        item.output = plan.path;
+        item.diagnostics = validate(doc, lifted.kind);
+        continue;
+      }
       const provenance = opts.provenance
         ? { provenance: provenanceOf({ sha256: lifted.source.sha256, fileName: lifted.source.fileName, form: lifted.report.form }) }
         : {};
-      const written = writeCard(doc, binaries, item.format!, { target: item.target!, v4Only: opts.v4Only as "keep" | "drop", ...provenance });
+      const written = writeCard(doc, binaries, item.format as OutputFormat, { target: item.target!, v4Only: opts.v4Only as "keep" | "drop", ...provenance });
       await writeOutput(guard, plan, written.bytes);
       item.output = plan.path;
       item.changes = [...item.changes, ...written.changes];
       item.diagnostics = validate(written.doc, lifted.kind);
     } catch (e) {
+      if (e instanceof FolderError) {
+        item.status = "failed";
+        item.error = `can't be written as a folder (${problemCount(e)})`;
+        item.problems = e.problems;
+        continue;
+      }
       const message = e instanceof WriteError || e instanceof SafetyError || e instanceof CardError || e instanceof PatchError ? e.message : readFailure(e);
       if (message === null) throw e;
       item.status = "failed";
@@ -270,7 +304,10 @@ export async function convert(command: ConvertCommand, args: readonly string[],
     } else if (item.status === "skipped") {
       lines.push(`${item.input}: skipped, ${open.length} judgement${open.length === 1 ? "" : "s"} need review${item.notApplied?.length ? `, ${item.notApplied.length} decision${item.notApplied.length === 1 ? "" : "s"} not applied` : ""} (use --guesses accept or reject):`);
       for (const j of open) lines.push(`  ${j.path}: ${j.message}`);
-    } else lines.push(`${item.input}: failed: ${item.error}`);
+    } else {
+      lines.push(`${item.input}: failed: ${item.error}`);
+      for (const p of item.problems ?? []) lines.push(`  ${p.path}: ${p.message} [${p.code}]`);
+    }
   }
   io.out(`${lines.join("\n")}\n`);
   failed ||= items.some((i) => i.status === "failed" || i.diagnostics.some((d) => d.severity === "error"));
```

- [ ] **Step 9: export.ts and upgrade.ts.** Apply to `packages/cli/src/commands/export.ts` (`git apply`):

```diff
diff --git a/packages/cli/src/commands/export.ts b/packages/cli/src/commands/export.ts
index c507f6b..8ccd0fe 100644
--- a/packages/cli/src/commands/export.ts
+++ b/packages/cli/src/commands/export.ts
@@ -17,16 +17,19 @@ does. The input files are never written, replaced, renamed or deleted.
   --target v4|v4+v31|v31           what to write (default: v4+v31 for PNG and CHARX, v4 for JSON)
   --v4-only keep|drop              for v4+v31 and v31: what V3.1 has no place for is kept under
                                    extensions.ccedit.v4 (default) or dropped (listed as a loss)
-  --format same|json|png|charx     container to write (default same; lorebooks are always json)
+  --format same|json|png|charx|folder
+                                   container to write (default same; lorebooks are always json). folder writes
+                                   <name>.v4/, a card folder (as ccedit unpack); never into a folder that exists
+                                   and isn't empty, whatever --force says; V4 only (no --target v31 or v4+v31)
   --image <file.png>               the picture of the one card written (a PNG; read only, never written).
                                    A lorebook, JSON output or a CHARX without a ccdefault: icon can't take it
   --report <file.json|file.md>     write the report
   --no-provenance                  leave out extensions.ccedit.source
-  -r, --recursive                  read directories recursively
+  -r, --recursive                  read directories recursively (card folders found there are not read)
   --force                          replace earlier outputs (never inputs)
 `;
 
-const EXPORT: ConvertCommand = {
+export const EXPORT: ConvertCommand = {
   name: "export",
   help: HELP,
   read(bytes, fileName) {
@@ -36,6 +39,7 @@ const EXPORT: ConvertCommand = {
   },
   // Only the target this file would be written as: an upgrade's .v4. or .v4+v31. outputs are what export reads.
   async earlierTargets(path, opts): Promise<readonly Target[]> {
+    if (opts.format === "folder") return []; // a folder export writes no card files
     try {
       const unpacked = unpack(await readBytes(path));
       const format = chooseFormat(opts.format, detect(unpacked.chosen.json).kind, unpacked.container);
```

Apply to `packages/cli/src/commands/upgrade.ts` (`git apply`):

```diff
diff --git a/packages/cli/src/commands/upgrade.ts b/packages/cli/src/commands/upgrade.ts
index 1d6d616..608f1a2 100644
--- a/packages/cli/src/commands/upgrade.ts
+++ b/packages/cli/src/commands/upgrade.ts
@@ -16,14 +16,17 @@ written, replaced, renamed or deleted.
                                    v31 writes V3.1 only. No chara (V2) chunk is ever written
   --v4-only keep|drop              for v4+v31 and v31: what V3.1 has no place for is kept under
                                    extensions.ccedit.v4 (default) or dropped (listed as a loss)
-  --format same|json|png|charx     container to write (default same; lorebooks are always json)
+  --format same|json|png|charx|folder
+                                   container to write (default same; lorebooks are always json). folder writes
+                                   <name>.v4/, a card folder; never into a folder that exists and isn't empty,
+                                   whatever --force says; V4 only (no --target v31 or v4+v31)
   --decisions <file.json>          replay a decisions file from the web app before --guesses
   --image <file.png>               the picture of the one card written (a PNG; read only, never written).
                                    A lorebook, JSON output or a CHARX without a ccdefault: icon can't take it
   --guesses fail|accept|reject     cards with judgement changes left: skip them (default), keep the readings, or undo them
   --report <file.json|file.md>     write the report
   --no-provenance                  leave out extensions.ccedit.source
-  -r, --recursive                  read directories recursively
+  -r, --recursive                  read directories recursively (card folders found there are not read)
   --force                          replace earlier outputs (never inputs)
 `;
 
```

- [ ] **Step 10: the unpack command.** Create `packages/cli/src/commands/unpack.ts` with exactly:

```ts
import type { Io } from "../io.ts";
import { convert } from "./convert.ts";
import { EXPORT } from "./export.ts";

const HELP = `ccedit unpack <file|dir>… -o <dir> [options]

Writes each V4 card or lorebook as a card folder <name>.v4/ (export --format folder): prose as Markdown, one folder
per lorebook entry, the picture and embedded files as themselves. "ccedit pack" rebuilds the card from it exactly.
Reads V4 only: a card that isn't V4 fails ("run ccedit upgrade"). The input files are never written, replaced,
renamed or deleted, and a folder that exists and isn't empty is never replaced.

  -o, --out <dir>                  where to write (required; created if missing; may be the inputs' folder)
  --image <file.png>               the picture of the one card written (a PNG; read only, never written)
  --report <file.json|file.md>     write the report
  --no-provenance                  leave out the source file's name and sha256 from ccedit-folder.json
  -r, --recursive                  read directories recursively (card folders found there are not read)
  --force                          replace an earlier report (never a folder, never an input)
`;

export const unpack = (args: readonly string[], io: Io): Promise<number> => convert({ ...EXPORT, name: "unpack", help: HELP }, args, io);
```

Apply to `packages/cli/src/main.ts` (`git apply`):

```diff
diff --git a/packages/cli/src/main.ts b/packages/cli/src/main.ts
index e93a97c..4629ddf 100644
--- a/packages/cli/src/main.ts
+++ b/packages/cli/src/main.ts
@@ -2,11 +2,12 @@
 import type { Io } from "./io.ts";
 import { inspect } from "./commands/inspect.ts";
 import { exportCommand } from "./commands/export.ts";
+import { unpack } from "./commands/unpack.ts";
 import { upgrade } from "./commands/upgrade.ts";
 import { validate } from "./commands/validate.ts";
 import { CLI_VERSION } from "./version.ts";
 
-const COMMANDS: Record<string, (args: readonly string[], io: Io) => Promise<number>> = { inspect, validate, upgrade, export: exportCommand };
+const COMMANDS: Record<string, (args: readonly string[], io: Io) => Promise<number>> = { inspect, validate, upgrade, export: exportCommand, unpack };
 
 export const USAGE = `ccedit <command> [options]
 
@@ -15,6 +16,7 @@ Commands:
   validate <file…> [--json]       check V4 files against the schema and lint rules
   upgrade <in…> -o <dir>          convert cards to V4 (never touches the inputs)
   export <in…> -o <dir>           write V4 cards as V4 + V3.1 or V3.1 (never touches the inputs)
+  unpack <in…> -o <dir>           write V4 cards as card folders (export --format folder)
 
 Run "ccedit <command> --help" for a command's options.`;
 
```

- [ ] **Step 11: green.** `pnpm typecheck && npx vitest run packages/cli` → 12 files, 122 tests passed (folder-output.test.ts 9/9). Then `pnpm test` → all pass.

- [ ] **Step 12: commit.** `git add -A packages/cli && git commit -m "CLI: --format folder on upgrade and export, and unpack"`

---

### Task 3: CLI `pack`

**Goal:** `ccedit pack` rebuilds cards from card folders through the existing never-overwrite output pipeline, named as a direct export would name them (the folder's name less one trailing `.v4`), never reading through a link and never writing inside a folder being packed.

**Files:**
- Create: `packages/cli/src/folder.ts` (`readFolder`, `findFolders`, `folderBase`), `packages/cli/src/commands/pack.ts`, `packages/cli/test/pack.test.ts`
- Modify: `packages/cli/src/report.ts` (`problems` codes widened to strings for the CLI's `link` / `not-a-file`), `packages/cli/src/main.ts` (`pack`)
- Test: `packages/cli/test/pack.test.ts`

**Acceptance Criteria:**
- [ ] `pack <folder> -o out --no-provenance` of a folder written by `upgrade --format folder` equals a direct `upgrade --no-provenance` byte for byte, under the same name; with provenance `extensions.ccedit.source` is `{sha256: folderDigest(files), fileName: <whole folder name>, form: "v4", converter: CORE_VERSION}` (`"lorebook-v4"` for a lorebook — ruling (c)).
- [ ] Output name `outputName(packBase(folderName) + ".x", kind, format, target)`, `packBase` removing one trailing `.v4`: `four.v4/` → `four.v4.json`, the name `export four.json` gives; a hand-made `mycard/` → `mycard.v31.json`. A later `export -r` over the output folder skips the packed file ("skipped, an earlier ccedit output"), since its provenance `fileName` `four.v4` has the output's stem.
- [ ] `--format same` is the recorded container; `--format folder` is refused (`pack: --format folder is not one of same, json, png, charx`).
- [ ] An existing output stops the run without `--force`; `--force` replaces an earlier output of the same folder and refuses (per card, "not an earlier ccedit output of <folder name>") one whose provenance names another.
- [ ] `-o` (or `--report`) inside a folder being packed refuses the run: `refusing to run, nothing was written: … is inside a folder being packed`.
- [ ] A folder with problems fails with `the folder has N problems` and every problem as `  <path>: <message> [<code>]` (report: `- problem …`); nothing is written for it; other folders are packed.
- [ ] `-r` packs every folder holding `ccedit-folder.json` under the operands (not entering card folders, dot folders or links), keeping sub-folders under `-o`; an operand with none fails `no card folder (holding ccedit-folder.json) found under it`. Dot entries (`.git/`, `.DS_Store`) change neither the pack nor the digest.
- [ ] Links: a link inside a folder is a `[link]` problem (never read, opened with `O_NOFOLLOW`); a link given as the folder fails `a link; give the folder itself`; a linked folder under `-r` is not entered. The CLI's own codes `link` / `not-a-file` live in `ReportItem.problems` (codes are strings); core's `FolderProblemCode` is unchanged (ruling (e)).
- [ ] `--image` with two folders exits 1 `pack: --image sets one card's picture; give one input` before reading; `pictureRefusal` fails a JSON output; `--format png --image` writes the picture and records "picture added from face.png".
- [ ] Every test keeps the folders' files (sha256 and mtime) through `cliKeeping`.

**Verify:** `pnpm typecheck && npx vitest run packages/cli` → 13 files, 131 tests passed.

**Steps:**

- [ ] **Step 1: failing tests.** Create `packages/cli/test/pack.test.ts` with exactly:

```ts
import { describe, expect, test } from "vitest";
import { cp, mkdir, readdir, readFile, rename, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { CORE_VERSION, folderDigest, liftFile, textChunk, unpack, type Change, type JsonObject } from "@ccedit/core";
import { makePng } from "../../core/test/helpers/png.ts";
import { cliKeeping, readTree, treeFiles, v4File, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const bytesOf = async (p: string) => new Uint8Array(await readFile(p));
const ls = (p: string) => readdir(p).then((n) => n.sort(), () => []);
const sourceOf = (bytes: Uint8Array) => {
  const doc = unpack(bytes).chosen.json as JsonObject;
  return (((doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject).source;
};

/** A workspace with folders/pic.v4 (a PNG card) and folders/four.v4 (a JSON card), both unpacked by the CLI. */
async function folders() {
  const w = await workspace();
  const four = join(w.inDir, "four.json");
  await v4File(four, (d) => void (d.description = "Four's description"));
  const dir = join(w.root, "folders");
  expect((await cliKeeping(all(w), "upgrade", w.files.pic, "-o", dir, "--format", "folder")).code).toBe(0);
  expect((await cliKeeping([four], "unpack", four, "-o", dir)).code).toBe(0);
  const pic = join(dir, "pic.v4");
  const json = join(dir, "four.v4");
  const inputs = async () => [...all(w), four, ...(await treeFiles(dir))];
  return { w, four, dir, pic, json, inputs };
}

describe("pack", () => {
  test("a folder packs back to what a direct upgrade writes; provenance names the folder and its digest", async () => {
    const { w, pic, inputs } = await folders();
    const direct = join(w.root, "direct");
    expect((await cliKeeping(all(w), "upgrade", w.files.pic, "-o", direct, "--no-provenance")).code).toBe(0);
    const r = await cliKeeping(await inputs(), "pack", pic, "-o", w.outDir, "--no-provenance");
    expect(r.code).toBe(0);
    expect(r.out).toContain(`${pic} → ${join(w.outDir, "pic.v4+v31.png")}`);
    expect(await bytesOf(join(w.outDir, "pic.v4+v31.png"))).toEqual(await bytesOf(join(direct, "pic.v4+v31.png")));
    const again = await cliKeeping(await inputs(), "pack", pic, "-o", join(w.root, "prov"));
    expect(again.code).toBe(0);
    expect(sourceOf(await bytesOf(join(w.root, "prov", "pic.v4+v31.png")))).toEqual({ sha256: await folderDigest(await readTree(pic)), fileName: "pic.v4", form: "v4", converter: CORE_VERSION });
  });

  test("the output is named as a direct export: one trailing .v4 left out; a later export -r skips it as an earlier output", async () => {
    const { w, four, json, inputs } = await folders();
    const direct = join(w.root, "direct");
    expect((await cliKeeping(await inputs(), "export", four, "-o", direct)).code).toBe(0);
    expect((await cliKeeping(await inputs(), "pack", json, "-o", w.outDir)).code).toBe(0);
    expect(await ls(w.outDir)).toEqual(await ls(direct));
    expect(await ls(w.outDir)).toEqual(["four.v4.json"]);
    // The provenance names the folder (four.v4), whose stem is the output's: an earlier output to export.
    const again = await cliKeeping([...(await inputs()), join(w.outDir, "four.v4.json")], "export", w.outDir, "-r", "-o", w.outDir);
    expect(again.code).toBe(0);
    expect(again.out).toContain(`${join(w.outDir, "four.v4.json")}: skipped, an earlier ccedit output`);
    expect(await ls(w.outDir)).toEqual(["four.v4.json"]);
    // A hand-made folder without .v4 keeps its whole name.
    const mine = join(w.root, "mycard");
    await cp(json, mine, { recursive: true });
    expect((await cliKeeping([...(await inputs()), ...(await treeFiles(mine))], "pack", mine, "-o", w.outDir, "--target", "v31")).code).toBe(0);
    expect(await ls(w.outDir)).toEqual(["four.v4.json", "mycard.v31.json"]);
    expect(sourceOf(await bytesOf(join(w.outDir, "four.v4.json")))).toMatchObject({ fileName: "four.v4" });
  });

  test("--format same is the recorded container; --format and --target choose another", async () => {
    const { w, json, inputs } = await folders();
    expect((await cliKeeping(await inputs(), "pack", json, "-o", w.outDir)).code).toBe(0);
    expect((await cliKeeping(await inputs(), "pack", json, "-o", w.outDir, "--format", "charx", "--target", "v31")).code).toBe(0);
    expect(await ls(w.outDir)).toEqual(["four.v31.charx", "four.v4.json"]);
    expect(liftFile(await bytesOf(join(w.outDir, "four.v4.json")), "x.json").doc.data).toMatchObject({ description: "Four's description" });
    const bad = await cliKeeping(await inputs(), "pack", json, "-o", w.outDir, "--format", "folder");
    expect(bad.code).toBe(1);
    expect(bad.err).toBe("pack: --format folder is not one of same, json, png, charx\n");
  });

  test("--force replaces only an earlier output of the same folder", async () => {
    const { w, json, inputs } = await folders();
    expect((await cliKeeping(await inputs(), "pack", json, "-o", w.outDir)).code).toBe(0);
    const out = join(w.outDir, "four.v4.json");
    const exists = await cliKeeping(await inputs(), "pack", json, "-o", w.outDir);
    expect(exists.code).toBe(1);
    expect(exists.err).toMatch(/four\.v4\.json: exists \(use --force/);
    await writeFile(join(json, "text", "description.md"), "Changed\n");
    expect((await cliKeeping(await inputs(), "pack", json, "-o", w.outDir, "--force")).code).toBe(0);
    expect(liftFile(await bytesOf(out), "x.json").doc.data).toMatchObject({ description: "Changed" });
    // Folder x.v4's output name holds an earlier output whose provenance names four.v4: not replaced.
    const x = join(w.root, "other", "x.v4");
    await cp(json, x, { recursive: true });
    await writeFile(join(w.outDir, "x.v4.json"), await readFile(out));
    const refused = await cliKeeping([...(await inputs()), ...(await treeFiles(x))], "pack", x, "-o", w.outDir, "--force");
    expect(refused.code).toBe(1);
    expect(refused.out).toMatch(/x\.v4\.json exists and is not an earlier ccedit output of x\.v4; not replaced/);
    expect(await readFile(join(w.outDir, "x.v4.json"))).toEqual(await readFile(out));
  });

  test("-o inside a folder being packed is refused before anything is written", async () => {
    const { w, pic, json, inputs } = await folders();
    for (const out of [join(pic, "out"), pic]) {
      const r = await cliKeeping(await inputs(), "pack", pic, json, "-o", out);
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/refusing to run, nothing was written:\n.*is inside a folder being packed/);
    }
    const report = await cliKeeping(await inputs(), "pack", json, "-o", w.outDir, "--report", join(json, "r.json"));
    expect(report.code).toBe(1);
    expect(await ls(join(pic, "out"))).toEqual([]);
    expect(await ls(w.outDir)).toEqual([]);
  });

  test("a folder with problems lists every one, writes nothing for it, and the batch goes on", async () => {
    const { w, pic, json, inputs } = await folders();
    await writeFile(join(json, "notes.txt"), "stray");
    await rm(join(json, "text", "description.md"));
    const report = join(w.root, "r.md");
    const r = await cliKeeping(await inputs(), "pack", json, pic, "-o", w.outDir, "--report", report);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`${json}: failed: the folder has 2 problems`);
    expect(r.out).toMatch(/ {2}card\.json: .*text\/description\.md, which is missing\. \[missing-file\]/);
    expect(r.out).toMatch(/ {2}notes\.txt: .* \[stray-file\]/);
    expect(await ls(w.outDir)).toEqual(["pic.v4+v31.png"]);
    expect(await readFile(report, "utf8")).toContain("- problem notes.txt:");
  });

  test("-r packs every card folder under a directory, keeping sub-folders; dot entries change nothing", async () => {
    const { w, dir, pic, inputs } = await folders();
    await mkdir(join(dir, "deeper"));
    await rename(join(dir, "four.v4"), join(dir, "deeper", "four.v4"));
    const before = await folderDigest(await readTree(pic));
    await mkdir(join(pic, ".git"));
    await writeFile(join(pic, ".git", "HEAD"), "ref");
    await writeFile(join(pic, ".DS_Store"), "x");
    const r = await cliKeeping(await inputs(), "pack", dir, "-r", "-o", w.outDir);
    expect(r.code).toBe(0);
    expect(await treeFiles(w.outDir)).toEqual([join(w.outDir, "deeper", "four.v4.json"), join(w.outDir, "pic.v4+v31.png")]);
    expect((sourceOf(await bytesOf(join(w.outDir, "pic.v4+v31.png"))) as JsonObject).sha256).toBe(before);
    const none = await cliKeeping(await inputs(), "pack", w.inDir, "-r", "-o", w.outDir);
    expect(none.code).toBe(1);
    expect(none.out).toMatch(/in: failed: no card folder \(holding ccedit-folder\.json\) found under it/);
  });

  test("links are never followed: a linked file inside, a linked folder given, a linked folder under -r", async () => {
    const { w, dir, pic, json, inputs } = await folders();
    const outside = join(w.root, "outside.md");
    await writeFile(outside, "secret\n");
    await rm(join(json, "text", "description.md"));
    await symlink(outside, join(json, "text", "description.md"));
    const linkedFolder = join(w.root, "linked.v4");
    await symlink(pic, linkedFolder);
    const r = await cliKeeping([...(await inputs()), outside], "pack", json, linkedFolder, "-o", w.outDir);
    expect(r.code).toBe(1);
    // The link is not read, so card.json also points to a missing file: both are listed.
    expect(r.out).toMatch(/four\.v4: failed: the folder has 2 problems\n {2}text\/description\.md: .*a link; links in a card folder are not followed .*\[link\]\n {2}card\.json: .*\[missing-file\]/);
    expect(r.out).toMatch(/linked\.v4: failed: a link; give the folder itself/);
    expect(await ls(w.outDir)).toEqual([]);
    await symlink(pic, join(dir, "also.v4"));
    const walked = await cliKeeping([...(await inputs()), outside], "pack", dir, "-r", "-o", w.outDir);
    expect(walked.out).not.toContain("also.v4");
    expect(await ls(w.outDir)).toEqual(["pic.v4+v31.png"]);
  });

  test("--image: the picture is set or replaced; refused with two folders or where the output can't hold it", async () => {
    const { w, pic, json, inputs } = await folders();
    const image = join(w.root, "face.png");
    const face = makePng([textChunk("Comment", "face")]);
    await writeFile(image, face);
    const keep = async () => [...(await inputs()), image];
    const two = await cliKeeping(await keep(), "pack", pic, json, "-o", w.outDir, "--image", image);
    expect(two.code).toBe(1);
    expect(two.err).toBe("pack: --image sets one card's picture; give one input\n");
    const noPlace = await cliKeeping(await keep(), "pack", json, "-o", w.outDir, "--image", image);
    expect(noPlace.out).toMatch(/four\.v4: failed: --image: json output has no place for the picture; use --format png/);
    const report = join(w.root, "r.json");
    expect((await cliKeeping(await keep(), "pack", json, "-o", w.outDir, "--image", image, "--format", "png", "--report", report)).code).toBe(0);
    const items = (JSON.parse(await readFile(report, "utf8")) as { items: { changes: Change[] }[] }).items;
    expect(items[0]!.changes.filter((c) => c.step === "cli.image").map((c) => c.message)).toEqual(["picture added from face.png"]);
    expect(liftFile(await bytesOf(join(w.outDir, "four.v4+v31.png")), "x.png").binaries.image).toEqual(face);
    expect((await cliKeeping(await keep(), "pack", pic, "-o", w.outDir, "--image", image)).out).toContain("pic.v4+v31.png");
    expect(await ls(w.outDir)).toEqual(["four.v4+v31.png", "pic.v4+v31.png"]);
  });
});
```

- [ ] **Step 2: run them red.** `pnpm typecheck && npx vitest run packages/cli/test/pack.test.ts` → 9 failed, each `AssertionError: expected 1 to be +0` (`Unknown command: pack`).

- [ ] **Step 3: the folder reader.** Create `packages/cli/src/folder.ts` with exactly:

```ts
import { constants } from "node:fs";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { basename, dirname, join, relative, resolve } from "node:path";
import type { FolderFiles } from "@ccedit/core";
import { isCardFolder, readFailure } from "./inputs.ts";

/** A part of a card folder the CLI doesn't read: a link (never followed) or something that is neither file nor folder. */
export interface ReadProblem {
  path: string;
  code: "link" | "not-a-file";
  message: string;
}

/** A card folder to read, and (for one found under a directory operand with -r) its folder relative to that operand. */
export interface FoundFolder {
  path: string;
  under?: string;
}

/** O_NOFOLLOW where the platform has it: the file read is the one the walk saw, never a link put there since. */
const NO_FOLLOW = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);

async function readNoFollow(path: string): Promise<Uint8Array> {
  const handle = await open(path, NO_FOLLOW);
  try {
    return new Uint8Array(await handle.readFile());
  } finally {
    await handle.close();
  }
}

/**
 * A card folder's files as FolderFiles (relative POSIX paths). Entries whose name starts with "." (`.git/`,
 * `.DS_Store`, swap files) are not read: core ignores them anyway. A link is never followed, inside or out of the
 * folder: it is a problem, as is anything that is neither a file nor a folder.
 */
export async function readFolder(dir: string): Promise<{ files: FolderFiles; problems: ReadProblem[] }> {
  const files: FolderFiles = new Map();
  const problems: ReadProblem[] = [];
  const walk = async (at: string, rel: string): Promise<void> => {
    const entries = (await readdir(at, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const e of entries) {
      if (e.name.startsWith(".")) continue;
      const path = rel === "" ? e.name : `${rel}/${e.name}`;
      const full = join(at, e.name);
      if (e.isSymbolicLink()) problems.push({ path, code: "link", message: `${path} is a link; links in a card folder are not followed (put the file itself there)` });
      else if (e.isDirectory()) await walk(full, path);
      else if (e.isFile()) files.set(path, await readNoFollow(full));
      else problems.push({ path, code: "not-a-file", message: `${path} is neither a file nor a folder` });
    }
  };
  await walk(dir, "");
  return { files, problems };
}

/** A folder's own name (phase 5 §4: pack's output base and provenance fileName), also for "." or a trailing "/". */
export const folderBase = (dir: string): string => basename(resolve(dir));

/**
 * pack's operands: each folder given (not a link), or with `recursive` the operand when it is a card folder, else
 * every card folder under it (dot folders and links not entered; a card folder's own sub-folders not searched).
 * Each real folder once. An operand that can't be used goes to `problems`, and the rest carry on.
 */
export async function findFolders(operands: readonly string[], recursive: boolean): Promise<{ folders: FoundFolder[]; problems: { path: string; message: string }[] }> {
  const folders: FoundFolder[] = [];
  const problems: { path: string; message: string }[] = [];
  const seen = new Set<string>();
  const add = async (path: string, under?: string) => {
    const real = await realpath(path);
    if (seen.has(real)) return;
    seen.add(real);
    folders.push(under === undefined ? { path } : { path, under });
  };
  const walk = async (dir: string, operand: string): Promise<number> => {
    let found = 0;
    const entries = (await readdir(dir, { withFileTypes: true })).sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      if (e.name.startsWith(".") || !e.isDirectory()) continue;
      const p = join(dir, e.name);
      if (await isCardFolder(p)) {
        await add(p, relative(operand, dirname(p)));
        found++;
      } else found += await walk(p, operand);
    }
    return found;
  };
  for (const operand of operands) {
    try {
      const entry = await lstat(operand.replace(/(?<=.)[\\/]+$/, ""));
      if (entry.isSymbolicLink()) problems.push({ path: operand, message: "a link; give the folder itself" });
      else if (!entry.isDirectory()) problems.push({ path: operand, message: "not a folder (pack reads card folders; ccedit export reads card files)" });
      else if (!recursive || (await isCardFolder(operand))) await add(operand);
      else if (!(await walk(operand, operand))) problems.push({ path: operand, message: "no card folder (holding ccedit-folder.json) found under it" });
    } catch (e) {
      const message = readFailure(e);
      if (message === null) throw e;
      problems.push({ path: operand, message });
    }
  }
  return { folders, problems };
}
```

- [ ] **Step 4: report problems codes.** Apply to `packages/cli/src/report.ts` (`git apply`):

```diff
diff --git a/packages/cli/src/report.ts b/packages/cli/src/report.ts
index db8ed00..1a4490e 100644
--- a/packages/cli/src/report.ts
+++ b/packages/cli/src/report.ts
@@ -1,4 +1,4 @@
-import { CORE_VERSION, type Change, type Diagnostic, type FolderProblem, type SourceForm } from "@ccedit/core";
+import { CORE_VERSION, type Change, type Diagnostic, type SourceForm } from "@ccedit/core";
 
 /** The commands that write a report. */
 export type ReportCommand = "upgrade" | "export" | "unpack" | "pack";
@@ -9,8 +9,9 @@ export interface ReportItem {
   status: "written" | "skipped" | "failed";
   output?: string;
   error?: string;
-  /** A card folder that can't be packed, or a card that can't be written as a folder: every problem (phase 5 §3). */
-  problems?: FolderProblem[];
+  /** A card folder that can't be packed, or a card that can't be written as a folder: every problem (phase 5 §3);
+   * `code` a FolderProblemCode, or the CLI's own "link" / "not-a-file" for what it doesn't read. */
+  problems?: { path: string; code: string; message: string }[];
   /** --decisions: keys of decisions that matched no judgement of this card (main §10.1). */
   notApplied?: string[];
   form?: SourceForm;
```

- [ ] **Step 5: the pack command.** Create `packages/cli/src/commands/pack.ts` with exactly:

```ts
import { basename, extname, join } from "node:path";
import {
  checkTarget, defaultTarget, FolderError, folderDigest, OUTPUT_TARGETS, outputName, packFolder, PatchError, provenanceOf, validate,
  writeCard, WriteError, type Binaries, type Change, type FolderFiles, type OutputFormat, type Target as CardTarget,
} from "@ccedit/core";
import type { Io } from "../io.ts";
import { parseConvertArgs, type ConvertArgs } from "../args.ts";
import { findFolders, folderBase, readFolder, type FoundFolder } from "../folder.ts";
import { pictureRefusal, readImageOption, withImage } from "../image.ts";
import { readFailure } from "../inputs.ts";
import { reportJson, reportMarkdown, type ReportItem } from "../report.ts";
import { guardInputs, planOutputs, SafetyError, writeOutput, type Planned, type Target } from "../safety.ts";
import { chooseFormat } from "./convert.ts";

const HELP = `ccedit pack <folder>… -o <dir> [options]

Rebuilds cards from card folders (written by ccedit unpack or --format folder) as new files named
<name>.<target>.<ext>, <name> being the folder's name without a trailing ".v4" (kaylee.v4/ → kaylee.v4+v31.png,
the name export gives kaylee.png). The folders are never written, renamed or deleted, and nothing is written inside them.
A folder with problems (a stray or missing file, a bad marker, …) is not packed; every problem is listed.

  -o, --out <dir>                  where to write (required; created if missing; never inside a folder being packed)
  --format same|json|png|charx     container to write (default same: the one the folder records; lorebooks are json)
  --target v4|v4+v31|v31           what to write (default: v4+v31 for PNG and CHARX, v4 for JSON)
  --v4-only keep|drop              for v4+v31 and v31: what V3.1 has no place for is kept under
                                   extensions.ccedit.v4 (default) or dropped (listed as a loss)
  --image <file.png>               the picture of the one card written (a PNG; read only, never written)
  --report <file.json|file.md>     write the report
  --no-provenance                  leave out extensions.ccedit.source (the folder's name and digest)
  -r, --recursive                  pack every card folder (holding ccedit-folder.json) under the folders given
  --force                          replace earlier outputs of the same folder (never inputs)
`;

/** A folder's read and pack: the card, or every problem. Links and dot entries are never read (folder.ts). */
async function packAt(path: string): Promise<{ files: FolderFiles; packed: ReturnType<typeof packFolder> } | { problems: NonNullable<ReportItem["problems"]> }> {
  const { files, problems } = await readFolder(path);
  try {
    const packed = packFolder(files);
    return problems.length ? { problems } : { files, packed };
  } catch (e) {
    if (e instanceof FolderError) return { problems: [...problems, ...e.problems] };
    throw e;
  }
}

/** pack's output base (phase 5 §4 as ruled): the folder's name with one trailing ".v4" left out, so a folder unpack
 * wrote packs to the name a direct export gives. Provenance keeps the whole folder name. */
export const packBase = (folderName: string): string => folderName.replace(/(?<=.)\.v4$/, "");

/** Pass 1 keeps only what planning needs; the folder is read again in the write pass. */
interface Item extends ReportItem {
  under?: string;
  name: string;
  sha256?: string;
  format?: OutputFormat;
  target?: CardTarget;
  kind?: "card" | "lorebook";
}

function checkOptions(opts: ConvertArgs): string | undefined {
  if (!opts.positionals.length) return "give at least one folder";
  if (!opts.out) return "-o <dir> is required";
  if (opts.target !== undefined && !(OUTPUT_TARGETS as readonly string[]).includes(opts.target)) return `--target ${opts.target} is not one of ${OUTPUT_TARGETS.join(", ")}`;
  if (!["keep", "drop"].includes(opts.v4Only)) return `--v4-only ${opts.v4Only} is not one of keep, drop`;
  if (!["same", "json", "png", "charx"].includes(opts.format)) return `--format ${opts.format} is not one of same, json, png, charx`;
  if (opts.report && ![".json", ".md"].includes(extname(opts.report))) return "--report must end in .json or .md";
  return undefined;
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;

export async function pack(args: readonly string[], io: Io): Promise<number> {
  const opts = parseConvertArgs(args, "export"); // pack takes export's options
  if (opts.help) {
    io.out(HELP);
    return 0;
  }
  const fail = (m: string) => (io.err(`pack: ${m}\n`), 1);
  const wrong = checkOptions(opts);
  if (wrong) return fail(wrong);
  let image: Uint8Array | undefined;
  if (opts.image !== undefined) {
    const read = await readImageOption(opts.image);
    if (typeof read === "string") return fail(`--image ${opts.image}: ${read}; nothing was written`);
    image = read;
  }
  const pictured = (binaries: Binaries): { binaries: Binaries; changes: Change[] } => {
    if (image === undefined) return { binaries, changes: [] };
    const set = withImage(binaries, image, basename(opts.image!));
    return { binaries: set.binaries, changes: [set.change] };
  };

  const found = await findFolders(opts.positionals, opts.recursive);
  if (image !== undefined && found.folders.length > 1) return fail("--image sets one card's picture; give one input");

  // 1. Read and pack every folder (reading only) to learn its kind, format, target and digest; nothing is held.
  const items: Item[] = found.problems.map((p) => ({ input: p.path, name: folderBase(p.path), status: "failed", error: p.message, changes: [], diagnostics: [] }));
  /** Every file pass 1 read: guarded as inputs, with the folders themselves. */
  const read: string[] = [];
  const at = new Map<Item, FoundFolder>();
  for (const folder of found.folders) {
    const item: Item = { input: folder.path, name: folderBase(folder.path), status: "failed", changes: [], diagnostics: [], ...(folder.under === undefined ? {} : { under: folder.under }) };
    items.push(item);
    at.set(item, folder);
    try {
      const result = await packAt(folder.path);
      if ("problems" in result) {
        item.error = `the folder has ${plural(result.problems.length, "problem")}`;
        item.problems = result.problems;
        continue;
      }
      const { doc, kind, binaries, meta } = result.packed;
      read.push(...[...result.files.keys()].map((p) => join(folder.path, ...p.split("/"))));
      const format = chooseFormat(opts.format, kind, meta.container);
      const target = (opts.target as CardTarget | undefined) ?? defaultTarget(format);
      checkTarget(kind, format, target);
      if (image !== undefined) {
        const refused = pictureRefusal(doc, kind, pictured(binaries).binaries, format, target);
        if (refused) {
          item.error = refused;
          continue;
        }
      }
      Object.assign(item, { status: "written", form: kind === "lorebook" ? "lorebook-v4" : "v4", format, target, kind, sha256: await folderDigest(result.files) });
    } catch (e) {
      const message = e instanceof WriteError ? e.message : readFailure(e);
      if (message === null) throw e;
      item.error = message;
    }
  }

  // 2. Check every output before writing any: never an input, never inside a folder being packed.
  const guard = await guardInputs([...read, ...(opts.image === undefined ? [] : [opts.image])], found.folders.map((f) => f.path));
  const ready = items.filter((i) => i.status === "written");
  const targets: Target[] = ready.map((i) => ({ path: join(opts.out!, i.under ?? "", outputName(`${packBase(i.name)}.x`, i.kind!, i.format!, i.target!)), kind: "card", from: i.input, source: i.name }));
  if (opts.report) targets.push({ path: opts.report, kind: "report", from: "the report" });
  let planned: Planned[];
  try {
    planned = await planOutputs(guard, targets, opts.force);
  } catch (e) {
    if (e instanceof SafetyError) return fail(`refusing to run, nothing was written:\n${e.message}`);
    const message = readFailure(e);
    if (message === null) throw e;
    return fail(`refusing to run, nothing was written:\n${message}`);
  }

  // 3. Write, one card at a time: read and pack the folder again, check it is the folder pass 1 saw, write, let go.
  for (const [n, item] of ready.entries()) {
    const plan = planned[n]!;
    try {
      const result = await packAt(at.get(item)!.path);
      if ("problems" in result || (await folderDigest(result.files)) !== item.sha256) throw new SafetyError("folder changed during the run; not written");
      const { doc, kind } = result.packed;
      const { binaries, changes } = pictured(result.packed.binaries);
      const provenance = opts.provenance ? { provenance: provenanceOf({ sha256: item.sha256!, fileName: item.name, form: item.form! }) } : {};
      const written = writeCard(doc, binaries, item.format!, { target: item.target!, v4Only: opts.v4Only as "keep" | "drop", ...provenance });
      await writeOutput(guard, plan, written.bytes);
      item.output = plan.path;
      item.changes = [...changes, ...written.changes];
      item.diagnostics = validate(written.doc, kind);
    } catch (e) {
      const message = e instanceof WriteError || e instanceof SafetyError || e instanceof PatchError ? e.message : readFailure(e);
      if (message === null) throw e;
      item.status = "failed";
      item.error = message;
    }
  }

  // 4. Report and summary.
  let failed = false;
  const plain: ReportItem[] = items.map(({ under: _u, name: _n, sha256: _s, format: _f, target: _t, kind: _k, ...rest }) => rest);
  if (opts.report) {
    const text = opts.report.endsWith(".md") ? reportMarkdown(plain, [], "pack") : reportJson(plain);
    try {
      await writeOutput(guard, planned.at(-1)!, new TextEncoder().encode(text));
    } catch (e) {
      const message = e instanceof SafetyError ? e.message : readFailure(e);
      if (message === null) throw e;
      failed = true;
      io.err(`pack: the report was not written: ${message}\n`);
    }
  }
  const lines: string[] = [];
  for (const item of items) {
    if (item.status === "written") {
      lines.push(`${item.input} → ${item.output} (${plural(item.changes.length, "change")})`);
      for (const d of item.diagnostics) lines.push(`  ${d.severity} ${d.path} ${d.message} [${d.rule}]`);
    } else {
      lines.push(`${item.input}: failed: ${item.error}`);
      for (const p of item.problems ?? []) lines.push(`  ${p.path}: ${p.message} [${p.code}]`);
    }
  }
  io.out(`${lines.join("\n")}\n`);
  failed ||= items.some((i) => i.status === "failed" || i.diagnostics.some((d) => d.severity === "error"));
  return failed ? 1 : 0;
}
```

Apply to `packages/cli/src/main.ts` (`git apply`):

```diff
diff --git a/packages/cli/src/main.ts b/packages/cli/src/main.ts
index 4629ddf..10f1e7c 100644
--- a/packages/cli/src/main.ts
+++ b/packages/cli/src/main.ts
@@ -1,13 +1,14 @@
 #!/usr/bin/env node
 import type { Io } from "./io.ts";
 import { inspect } from "./commands/inspect.ts";
+import { pack } from "./commands/pack.ts";
 import { exportCommand } from "./commands/export.ts";
 import { unpack } from "./commands/unpack.ts";
 import { upgrade } from "./commands/upgrade.ts";
 import { validate } from "./commands/validate.ts";
 import { CLI_VERSION } from "./version.ts";
 
-const COMMANDS: Record<string, (args: readonly string[], io: Io) => Promise<number>> = { inspect, validate, upgrade, export: exportCommand, unpack };
+const COMMANDS: Record<string, (args: readonly string[], io: Io) => Promise<number>> = { inspect, validate, upgrade, export: exportCommand, unpack, pack };
 
 export const USAGE = `ccedit <command> [options]
 
@@ -17,6 +18,7 @@ Commands:
   upgrade <in…> -o <dir>          convert cards to V4 (never touches the inputs)
   export <in…> -o <dir>           write V4 cards as V4 + V3.1 or V3.1 (never touches the inputs)
   unpack <in…> -o <dir>           write V4 cards as card folders (export --format folder)
+  pack <folder…> -o <dir>         rebuild cards from card folders (never touches the folders)
 
 Run "ccedit <command> --help" for a command's options.`;
 
```

- [ ] **Step 6: green.** `pnpm typecheck && npx vitest run packages/cli` → 13 files, 131 tests passed (pack.test.ts 9/9).

- [ ] **Step 7: commit.** `git add -A packages/cli && git commit -m "CLI: pack"`

---

### Task 4: CLI `diff`

**Goal:** `ccedit diff <a> <b> [--json]` compares two V4 cards or card folders field by field and file by file (sha256), writes nothing, and exits 0 same / 1 different / 2 error.

**Files:**
- Create: `packages/cli/src/commands/diff.ts`, `packages/cli/test/diff.test.ts`
- Modify: `packages/cli/src/main.ts` (`diff`)
- Test: `packages/cli/test/diff.test.ts`

**Acceptance Criteria:**
- [ ] A card and the folder unpacked from it: exit 0, nothing on stdout or stderr; `--json` prints `{"same": true, "entries": [], "files": []}`; no file is created.
- [ ] Field differences print `~ <pointer>: <before> → <after>`, `+ <pointer>: <value>`, `- <pointer>: <value>` (values as JSON, cut to 80 code points ending in "…"); files print `~ picture.png (contents differ)`, `+ picture.png`, `- picture.png` (assets as `assets/<path>`); exit 1.
- [ ] `--json` lists `entries` (`path`, `before`/`after`, absent side left out) and `files` (`path`, `change`: added/removed/changed).
- [ ] A card against a lorebook prints the one line `~ kind: card → lorebook` (JSON: one entry `{path: "", before: "card", after: "lorebook"}`), exit 1.
- [ ] Exit 2 with `diff: <side>: <why>` on stderr for: a non-V4 card ("not a V4 card; run ccedit upgrade"), a missing file, a folder with problems (each `diff: <folder>: <path>: <message> [<code>]`), a directory without `ccedit-folder.json`, not exactly two operands, an unknown option. `--help` exits 0.

**Verify:** `pnpm typecheck && npx vitest run packages/cli` → 14 files, 136 tests passed.

**Steps:**

- [ ] **Step 1: failing tests.** Create `packages/cli/test/diff.test.ts` with exactly:

```ts
import { describe, expect, test } from "vitest";
import { readdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { blankLorebook, textChunk, writeV4 } from "@ccedit/core";
import { makePng } from "../../core/test/helpers/png.ts";
import { cliKeeping, treeFiles, v4File, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);

/** A V4 JSON card (description "Old"), a V4 PNG card upgraded from pic.png, and both unpacked under folders/. */
async function setup() {
  const w = await workspace();
  const four = join(w.inDir, "four.json");
  await v4File(four, (d) => void (d.description = "Old"));
  expect((await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.root)).code).toBe(0);
  const png = join(w.root, "pic.v4+v31.png");
  const dir = join(w.root, "folders");
  expect((await cliKeeping([four, png], "unpack", four, png, "-o", dir)).code).toBe(0);
  const inputs = async () => [...all(w), four, png, ...(await treeFiles(dir))];
  return { w, four, png, json: join(dir, "four.v4"), pic: join(dir, "pic.v4+v31.v4"), inputs };
}

describe("diff", () => {
  test("a card and the folder unpacked from it are the same: exit 0, nothing printed; --json says so", async () => {
    const { w, four, json, png, pic, inputs } = await setup();
    const before = await readdir(w.root);
    const r = await cliKeeping(await inputs(), "diff", four, json);
    expect(r).toEqual({ code: 0, out: "", err: "" });
    expect((await cliKeeping(await inputs(), "diff", pic, png)).code).toBe(0);
    const j = await cliKeeping(await inputs(), "diff", four, four, "--json");
    expect(JSON.parse(j.out)).toEqual({ same: true, entries: [], files: [] });
    expect(await readdir(w.root)).toEqual(before); // diff writes nothing
  });

  test("differences in fields and in files, one line each; exit 1", async () => {
    const { four, json, png, pic, inputs } = await setup();
    await writeFile(join(json, "text", "description.md"), "New\n");
    await writeFile(join(json, "text", "scenario.md"), `${"x".repeat(100)}\n`);
    const r = await cliKeeping(await inputs(), "diff", four, json);
    expect(r.code).toBe(1);
    expect(r.out).toBe(`~ /data/description: "Old" → "New"\n~ /data/scenario: "" → "${"x".repeat(78)}…\n`);
    await writeFile(join(pic, "picture.png"), makePng([textChunk("Comment", "other")]));
    const pictures = await cliKeeping(await inputs(), "diff", png, pic);
    expect(pictures.out).toBe("~ picture.png (contents differ)\n");
    await rm(join(pic, "picture.png"));
    expect((await cliKeeping(await inputs(), "diff", png, pic)).out).toBe("- picture.png\n");
    expect((await cliKeeping(await inputs(), "diff", pic, png)).out).toBe("+ picture.png\n");
  });

  test("--json lists entries and files; added and removed keys", async () => {
    const { four, json, inputs } = await setup();
    const card = JSON.parse(await readFile(join(json, "card.json"), "utf8")) as { data: Record<string, unknown> };
    card.data.nickname = "Kay";
    delete card.data.tags;
    await writeFile(join(json, "card.json"), JSON.stringify(card));
    const r = await cliKeeping(await inputs(), "diff", four, json, "--json");
    expect(r.code).toBe(1);
    expect(JSON.parse(r.out)).toEqual({
      same: false,
      entries: [{ path: "/data/tags", before: [] }, { path: "/data/nickname", after: "Kay" }],
      files: [],
    });
    const text = await cliKeeping(await inputs(), "diff", four, json);
    expect(text.out).toBe(`- /data/tags: []\n+ /data/nickname: "Kay"\n`);
  });

  test("a card and a lorebook are different, in one line", async () => {
    const { w, four, inputs } = await setup();
    const book = join(w.root, "book.json");
    await writeFile(book, writeV4(blankLorebook(), { assets: {} }, "json").bytes);
    const r = await cliKeeping([...(await inputs()), book], "diff", four, book);
    expect(r).toEqual({ code: 1, out: "~ kind: card → lorebook\n", err: "" });
    expect(JSON.parse((await cliKeeping([...(await inputs()), book], "diff", book, four, "--json")).out)).toEqual({
      same: false, entries: [{ path: "", before: "lorebook", after: "card" }], files: [],
    });
  });

  test("errors exit 2 with every problem: not V4, missing, folder problems, wrong operands", async () => {
    const { w, four, json, inputs } = await setup();
    const notV4 = await cliKeeping(await inputs(), "diff", w.files.plain, four);
    expect(notV4).toEqual({ code: 2, out: "", err: `diff: ${w.files.plain}: not a V4 card; run ccedit upgrade\n` });
    expect((await cliKeeping(await inputs(), "diff", four, join(w.root, "missing.json"))).code).toBe(2);
    await writeFile(join(json, "stray.txt"), "x");
    const folder = await cliKeeping(await inputs(), "diff", four, json, "--json");
    expect(folder.code).toBe(2);
    expect(folder.out).toBe("");
    expect(folder.err).toMatch(/four\.v4: stray\.txt: .*\[stray-file\]/);
    expect((await cliKeeping(await inputs(), "diff", w.inDir, four)).err).toMatch(/in: not a card folder \(no ccedit-folder\.json\)/);
    expect((await cliKeeping(await inputs(), "diff", four)).code).toBe(2);
    expect((await cliKeeping(await inputs(), "diff", four, four, "--nope")).code).toBe(2);
    expect((await cliKeeping(await inputs(), "diff", "--help")).code).toBe(0);
  });
});
```

- [ ] **Step 2: run them red.** `pnpm typecheck && npx vitest run packages/cli/test/diff.test.ts` → 5 failed: every `ccedit diff` call exits 1 with `Unknown command: diff` on stderr, so the first assertion on `code`, `out` or `err` of each test fails.

- [ ] **Step 3: the diff command.** Create `packages/cli/src/commands/diff.ts` with exactly:

```ts
import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { basename } from "node:path";
import { parseArgs } from "node:util";
import { diff, FolderError, liftFile, packFolder, type Binaries, type DiffEntry, type Json, type JsonObject } from "@ccedit/core";
import type { Io } from "../io.ts";
import { readFolder } from "../folder.ts";
import { isCardFolder, readBytes, readFailure } from "../inputs.ts";

const HELP = `ccedit diff <a> <b> [--json]

Compares two V4 cards or lorebooks, each a card file or a card folder (a folder holding ccedit-folder.json):
field by field (lorebook entries matched by id), and the picture and embedded files by their sha256. Writes nothing.
Exit status: 0 the same, 1 different, 2 an error (a side that isn't V4, or a folder with problems).

  --json                           { "same", "entries": [{ "path", "before", "after" }], "files": [{ "path", "change" }] }
`;

/** One side: the document, its kind, and the sha256 of each binary under its folder path (picture.png, assets/…). */
interface Side {
  doc: JsonObject;
  kind: "card" | "lorebook";
  files: Map<string, string>;
}

export interface FileChange {
  path: string;
  change: "added" | "removed" | "changed";
}

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** A binary's path in a card folder (phase 5 §2): the picture, `embeded://p` → `assets/p`, `__asset:p` → `assets/__asset/p`. */
const filePath = (key: string): string =>
  key.startsWith("embeded://") ? `assets/${key.slice("embeded://".length)}` : key.startsWith("__asset:") ? `assets/__asset/${key.slice("__asset:".length)}` : key;

function hashes(binaries: Binaries): Map<string, string> {
  const files = new Map<string, string>();
  if (binaries.image) files.set("picture.png", sha256(binaries.image));
  for (const [key, bytes] of Object.entries(binaries.assets)) files.set(filePath(key), sha256(bytes));
  return files;
}

/** Reads one side (read only), or says why it can't be compared: every problem of a folder, one line each. */
async function readSide(path: string): Promise<Side | string[]> {
  try {
    if ((await stat(path)).isDirectory()) {
      if (!(await isCardFolder(path))) return [`${path}: not a card folder (no ccedit-folder.json)`];
      const { files, problems } = await readFolder(path);
      try {
        const packed = packFolder(files);
        if (problems.length) return problems.map((p) => `${path}: ${p.path}: ${p.message} [${p.code}]`);
        return { doc: packed.doc, kind: packed.kind, files: hashes(packed.binaries) };
      } catch (e) {
        if (!(e instanceof FolderError)) throw e;
        return [...problems, ...e.problems].map((p) => `${path}: ${p.path}: ${p.message} [${p.code}]`);
      }
    }
    const lifted = liftFile(await readBytes(path), basename(path));
    if (lifted.report.form !== "v4" && lifted.report.form !== "lorebook-v4") return [`${path}: not a V4 card; run ccedit upgrade`];
    return { doc: lifted.doc, kind: lifted.kind, files: hashes(lifted.binaries) };
  } catch (e) {
    const message = readFailure(e);
    if (message === null) throw e;
    return [`${path}: ${message}`];
  }
}

/** Every file of either side that is added, removed or has other contents, sorted by path. */
function fileChanges(a: Map<string, string>, b: Map<string, string>): FileChange[] {
  const paths = [...new Set([...a.keys(), ...b.keys()])].sort();
  return paths.flatMap((path): FileChange[] => {
    const before = a.get(path);
    const after = b.get(path);
    if (before === after) return [];
    return [{ path, change: before === undefined ? "added" : after === undefined ? "removed" : "changed" }];
  });
}

const MAX = 80;
/** A value as one line of JSON, cut to 80 characters (code points) with "…". */
const show = (v: Json): string => {
  const text = [...JSON.stringify(v)];
  return text.length > MAX ? `${text.slice(0, MAX - 1).join("")}…` : text.join("");
};

function line(e: DiffEntry): string {
  if (e.before === undefined) return `+ ${e.path}: ${show(e.after!)}`;
  if (e.after === undefined) return `- ${e.path}: ${show(e.before)}`;
  return `~ ${e.path}: ${show(e.before)} → ${show(e.after)}`;
}

const FILE_LINE: Record<FileChange["change"], (p: string) => string> = {
  added: (p) => `+ ${p}`,
  removed: (p) => `- ${p}`,
  changed: (p) => `~ ${p} (contents differ)`,
};

export async function diffCommand(args: readonly string[], io: Io): Promise<number> {
  let values: { json?: boolean; help?: boolean };
  let positionals: string[];
  try {
    ({ values, positionals } = parseArgs({ args: [...args], allowPositionals: true, options: { json: { type: "boolean" }, help: { type: "boolean", short: "h" } } }));
  } catch (e) {
    io.err(`diff: ${(e as Error).message}\n`);
    return 2;
  }
  if (values.help) {
    io.out(HELP);
    return 0;
  }
  if (positionals.length !== 2) {
    io.err(`diff: give two cards or card folders\n${HELP}`);
    return 2;
  }
  const [a, b] = await Promise.all(positionals.map(readSide));
  const errors = [a, b].flatMap((s) => (Array.isArray(s) ? s : []));
  if (errors.length) {
    io.err(errors.map((m) => `diff: ${m}\n`).join(""));
    return 2;
  }
  const left = a as Side;
  const right = b as Side;
  // A card and a lorebook: different, in one line (their fields have nothing to match).
  const entries: DiffEntry[] = left.kind !== right.kind ? [{ path: "", before: left.kind, after: right.kind }] : diff(left.doc, right.doc);
  const files = left.kind !== right.kind ? [] : fileChanges(left.files, right.files);
  const same = !entries.length && !files.length;
  if (values.json) io.out(`${JSON.stringify({ same, entries, files }, null, 2)}\n`);
  else {
    const lines = left.kind !== right.kind ? [`~ kind: ${left.kind} → ${right.kind}`] : [...entries.map(line), ...files.map((f) => FILE_LINE[f.change](f.path))];
    if (lines.length) io.out(`${lines.join("\n")}\n`);
  }
  return same ? 0 : 1;
}
```

Apply to `packages/cli/src/main.ts` (`git apply`):

```diff
diff --git a/packages/cli/src/main.ts b/packages/cli/src/main.ts
index 10f1e7c..c867ee2 100644
--- a/packages/cli/src/main.ts
+++ b/packages/cli/src/main.ts
@@ -1,5 +1,6 @@
 #!/usr/bin/env node
 import type { Io } from "./io.ts";
+import { diffCommand } from "./commands/diff.ts";
 import { inspect } from "./commands/inspect.ts";
 import { pack } from "./commands/pack.ts";
 import { exportCommand } from "./commands/export.ts";
@@ -8,7 +9,7 @@ import { upgrade } from "./commands/upgrade.ts";
 import { validate } from "./commands/validate.ts";
 import { CLI_VERSION } from "./version.ts";
 
-const COMMANDS: Record<string, (args: readonly string[], io: Io) => Promise<number>> = { inspect, validate, upgrade, export: exportCommand, unpack, pack };
+const COMMANDS: Record<string, (args: readonly string[], io: Io) => Promise<number>> = { inspect, validate, upgrade, export: exportCommand, unpack, pack, diff: diffCommand };
 
 export const USAGE = `ccedit <command> [options]
 
@@ -19,6 +20,7 @@ Commands:
   export <in…> -o <dir>           write V4 cards as V4 + V3.1 or V3.1 (never touches the inputs)
   unpack <in…> -o <dir>           write V4 cards as card folders (export --format folder)
   pack <folder…> -o <dir>         rebuild cards from card folders (never touches the folders)
+  diff <a> <b> [--json]           compare two V4 cards or card folders (exit 0 same, 1 different, 2 error)
 
 Run "ccedit <command> --help" for a command's options.`;
 
```

- [ ] **Step 4: green.** `pnpm typecheck && npx vitest run packages/cli` → 14 files, 136 tests passed (diff.test.ts 5/5).

- [ ] **Step 5: commit.** `git add -A packages/cli && git commit -m "CLI: diff"`

---

### Task 5: README "Card folders", main §13, pack-smoke additions, final verification

**Goal:** Document card folders, `--image`, `diff`, `unpack` and `pack`; record phase 5 in the main spec; have `pack-smoke` run `unpack`, `diff` and `pack` through the installed package; pass `release-check`.

**Files:**
- Modify: `README.md`, `packages/cli/README.md` (the npm page's command list — ruling (f)), `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (§13 item 5), `tools/pack-smoke.mjs`

**Acceptance Criteria:**
- [ ] README has a `## Card folders` section with the layout, the rules (text files, entry folder names, dot files, links, folders never replaced, temporary sibling, pack provenance and `--force`, `-o` inside a packed folder, problems) and a git workflow; the command list and usage show `--format …|folder`, `--image`, `unpack`, `pack`, `diff`; the exit-code text covers `diff`; Layout, Releasing and Specs mention phase 5.
- [ ] Main spec §13 has item 5 for phase 5.
- [ ] `pnpm pack-smoke` runs the installed `ccedit unpack`, `diff` (exit 0) and `pack --no-provenance`, checks the unpacked card and every folder file keep sha256 and mtime, checks the repacked card has the name `export` gives (`two.v4+v31.v4+v31.png`) and equals `export --no-provenance` of the same card **byte for byte**, validates it, and prints `pack-smoke: OK`.
- [ ] `CI=1 pnpm release-check` exits 0.

**Verify:** `CI=1 pnpm release-check` → exit 0 (vitest 114 files / 1583 tests passed, `pack-smoke: OK`, Playwright 56 passed).

**Steps:**

- [ ] **Step 1: pack-smoke.** Apply to `tools/pack-smoke.mjs` (`git apply`):

```diff
diff --git a/tools/pack-smoke.mjs b/tools/pack-smoke.mjs
index 03fb97d..906814f 100644
--- a/tools/pack-smoke.mjs
+++ b/tools/pack-smoke.mjs
@@ -1,5 +1,5 @@
-// `pnpm pack-smoke` (phase 4 §5.4): pack the CLI as npm would publish it, install the tarball offline into a fresh
-// project, and run the installed `ccedit` on a fixture PNG. Exits non-zero with a reason on the first failure and
+// `pnpm pack-smoke` (phase 4 §5.4, phase 5 §8): pack the CLI as npm would publish it, install the tarball offline into
+// a fresh project, and run the installed `ccedit` on a fixture PNG: inspect, upgrade, export, then unpack, diff and pack. Exits non-zero with a reason on the first failure and
 // keeps the temp folder for a look; removes it on success. Uses no network: the package has no dependencies.
 import { spawnSync } from "node:child_process";
 import { createHash } from "node:crypto";
@@ -51,6 +51,12 @@ async function fixturePng() {
 async function fingerprint(path) {
   return { sha256: createHash("sha256").update(await readFile(path)).digest("hex"), mtimeMs: (await stat(path)).mtimeMs };
 }
+/** Every file under `dir` with its fingerprint, sorted by path. */
+async function fingerprints(dir) {
+  const entries = await readdir(dir, { withFileTypes: true, recursive: true });
+  const files = entries.filter((e) => e.isFile()).map((e) => join(e.parentPath, e.name)).sort();
+  return Promise.all(files.map(async (f) => ({ f, ...(await fingerprint(f)) })));
+}
 
 // 1. Pack (prepack bundles dist/ccedit.js); the tarball holds exactly the published files.
 const packDir = join(tmp, "pack");
@@ -98,5 +104,28 @@ if (JSON.stringify(after) !== JSON.stringify(before)) fail(`the input changed: $
 run(ccedit, ["validate", upgraded, exported], work);
 step("input unchanged (sha256 and mtime); outputs validate");
 
+// 5. Card folders: unpack the upgraded card, compare, pack it back. Both sides leave out new provenance, so the
+// repacked card must equal a direct export byte for byte (with provenance they differ only in extensions.ccedit.source:
+// the folder's name and digest instead of the file's).
+const upgradedBefore = await fingerprint(upgraded);
+const folders = join(tmp, "folders");
+run(ccedit, ["unpack", upgraded, "-o", folders], work);
+const folder = join(folders, "two.v4+v31.v4");
+if (JSON.stringify(await fingerprint(upgraded)) !== JSON.stringify(upgradedBefore)) fail("unpack changed its input");
+run(ccedit, ["diff", upgraded, folder], work);
+const folderBefore = await fingerprints(folder);
+const repacked = join(tmp, "repacked");
+run(ccedit, ["pack", folder, "-o", repacked, "--no-provenance"], work);
+if (JSON.stringify(await fingerprints(folder)) !== JSON.stringify(folderBefore)) fail("pack changed the folder it read");
+const direct = join(tmp, "direct");
+run(ccedit, ["export", upgraded, "-o", direct, "--no-provenance"], work);
+// pack leaves the folder's trailing ".v4" out of the name, so both outputs have the name export gives.
+const name = "two.v4+v31.v4+v31.png";
+const packedNames = (await readdir(repacked)).join(", ");
+if (packedNames !== name) fail(`pack wrote ${packedNames}, expected ${name} (the name a direct export gives)`);
+if (!(await readFile(join(repacked, name))).equals(await readFile(join(direct, name)))) fail("the repacked card differs from a direct export");
+run(ccedit, ["validate", join(repacked, name)], work);
+step("unpack, diff and pack ran; inputs unchanged; the repacked card has a direct export's name and bytes");
+
 await rm(tmp, { recursive: true, force: true });
 step("OK");
```

- [ ] **Step 2: run it.** `pnpm build && pnpm pack-smoke` → ends with `pack-smoke: unpack, diff and pack ran; inputs unchanged; the repacked card has a direct export's name and bytes` and `pack-smoke: OK`. (Byte equality holds because neither side adds new provenance; with provenance the two differ only in `extensions.ccedit.source`.)

- [ ] **Step 3: README.** Apply to `README.md` (`git apply`):

````diff
diff --git a/README.md b/README.md
index 6859529..4f30d99 100644
--- a/README.md
+++ b/README.md
@@ -11,7 +11,8 @@ and refuses the whole run if one would be, replace, or write through a link to a
 Phase 1 is the core library and the command line; phase 2 adds a browser editor over the same core (see Web editor);
 phase 3 adds V3.1 output, `ccedit export`, decisions replay, the remaining editor tabs and the full lint set; phase 4
 adds blank cards and lorebooks and lorebook extraction in the editor, decisions-file import there, an installable
-offline web app and an npm-ready CLI.
+offline web app and an npm-ready CLI; phase 5 adds card folders (`unpack`, `pack`, `--format folder`), `ccedit diff`
+and `--image` on the command line.
 
 ## Install
 
@@ -41,11 +42,15 @@ file, `packages/cli/dist/ccedit.js`: esbuild bundles the CLI and the core into i
 ```sh
 ccedit inspect  <file|dir>… [--json] [-r]
 ccedit validate <file|dir>… [--json] [-r]
-ccedit upgrade  <file|dir>… -o <dir> [--format same|json|png|charx] [--target v4|v4+v31|v31]
-                [--v4-only keep|drop] [--decisions file.json] [--guesses fail|accept|reject]
+ccedit upgrade  <file|dir>… -o <dir> [--format same|json|png|charx|folder] [--target v4|v4+v31|v31]
+                [--v4-only keep|drop] [--decisions file.json] [--guesses fail|accept|reject] [--image pic.png]
                 [--report out.json|out.md] [--no-provenance] [-r] [--force]
-ccedit export   <file|dir>… -o <dir> [--target v4|v4+v31|v31] [--format same|json|png|charx]
-                [--v4-only keep|drop] [--report out.json|out.md] [--no-provenance] [-r] [--force]
+ccedit export   <file|dir>… -o <dir> [--target v4|v4+v31|v31] [--format same|json|png|charx|folder]
+                [--v4-only keep|drop] [--image pic.png] [--report out.json|out.md] [--no-provenance] [-r] [--force]
+ccedit unpack   <file|dir>… -o <dir> [--image pic.png] [--report out.json|out.md] [--no-provenance] [-r] [--force]
+ccedit pack     <folder>… -o <dir> [--format same|json|png|charx] [--target v4|v4+v31|v31] [--v4-only keep|drop]
+                [--image pic.png] [--report out.json|out.md] [--no-provenance] [-r] [--force]
+ccedit diff     <a> <b> [--json]
 ```
 
 - **inspect** shows each file's container, the card payloads inside (and which one is read), its form, and how
@@ -76,6 +81,20 @@ ccedit export   <file|dir>… -o <dir> [--target v4|v4+v31|v31] [--format same|j
   and listed in the report. When expanding directories, export skips earlier ccedit outputs only of the target it
   is writing (so `export lib -o lib` can turn `kaylee.v4.png` into `kaylee.v4+v31.png`). It shares `upgrade`'s
   never-overwrite checks, collision handling and report.
+- **unpack**, **pack** and `--format folder` write a V4 card as a folder of files and rebuild it exactly; see
+  [Card folders](#card-folders).
+- **diff** compares two V4 cards or card folders field by field (lorebook entries matched by `id`), and the picture
+  and embedded files by sha256. One line per difference: `~ /data/description: "Old" → "New"`, `+ <pointer>: <value>`,
+  `- <pointer>: <value>`, `~ assets/<path> (contents differ)`, `+ picture.png`; values longer than 80 characters are
+  cut with "…". `--json` prints `{ "same", "entries": [{ "path", "before", "after" }], "files": [{ "path", "change" }] }`
+  (`change` is `added`, `removed` or `changed`; a missing `before` or `after` means absent on that side). A card
+  compared with a lorebook is one line, `~ kind: card → lorebook`. `diff` writes nothing.
+- **`--image <pic.png>`** (`upgrade`, `export`, `unpack`, `pack`) makes a PNG the picture of the one card written: a
+  JSON card can be written as PNG (`export kaylee.json --format png --image kaylee.png`), or a picture replaced. The
+  file must be a PNG (checked by its signature), and the run must write exactly one card; otherwise nothing is
+  written. Its card data chunks (`ccv4`, `ccv3`, `chara`, legacy assets) are not carried. Output that can't hold a
+  picture (JSON, a lorebook, a CHARX without a `ccdefault:` icon) fails that card and says to use `--format png`. The
+  report records "picture added from …" or "picture replaced from …". The `--image` file is guarded as an input.
 - **`--decisions <file.json>`** (`upgrade`) replays a decisions file, the one the web editor's **Export decisions**
   writes (`{ "tool": "ccedit", "version": 1, "decisions": … }`), before `--guesses` handles whatever is left. A
   decision that matches no change on a card is listed as "not applied" in the report. A missing or malformed file
@@ -104,7 +123,8 @@ Exit codes:
 | `1` | an error: an unreadable file, a failed write, a schema error, a refused run, or "no card files found" |
 | `2` | `upgrade` only: one or more cards were skipped because they need review (judgements) |
 
-`export` never exits 2: it decides nothing.
+`export`, `unpack` and `pack` never exit 2: they decide nothing. `diff` has its own codes: `0` the same, `1`
+different, `2` an error (a side that can't be read, isn't V4, or is a folder with problems; each problem is listed).
 
 A problem with one file is reported and the run continues with the others; the exit code reflects the worst
 outcome.
@@ -147,6 +167,79 @@ converter version), unless you pass `--no-provenance`.
 - Differences between this converter and the Python reference that were accepted on purpose are listed in
   `fixtures/golden/DIFFERENCES.md`.
 
+## Card folders
+
+A card folder is a V4 card or lorebook written as files, so it can be edited in any text editor and kept in git with
+readable diffs: prose as Markdown, one folder per lorebook entry, and the picture and embedded files as themselves.
+`ccedit pack` rebuilds the card from it exactly: the same document, with the same key order, and the same picture
+and files byte for byte. Nothing else (no `--image`) is needed.
+
+```
+kaylee.v4/
+  ccedit-folder.json      {"format": 1, "kind": "card", "container": "png", "source": {"fileName", "sha256"}}
+  card.json               the card, each split-out field replaced by {"$file": "<path>"}
+  text/description.md     and personality.md, scenario.md, first_mes.md, mes_example.md, system_prompt.md,
+                          post_history_instructions.md, creator_notes.md, appearance.md (fields present only)
+  greetings/alternate/001.md 002.md …
+  greetings/group/001.md …
+  lorebook/book.json      the lorebook, its "entries" replaced by "order": [entry ids]
+  lorebook/entries/<id>/entry.json    the entry, its "content" as {"$file": "content.md"}
+  lorebook/entries/<id>/content.md
+  assets/<path>           each embedded file (embeded://<path>), unchanged
+  picture.png             the PNG/APNG picture, unchanged (animation kept)
+```
+
+- A standalone lorebook has `ccedit-folder.json` (`"kind": "lorebook"`), `book.json` and `entries/` at the top.
+- `container` is the container the card came from (`json`, `png`, `charx`): `pack --format same` (the default)
+  writes that one again. `source` names the file it was unpacked from; `--no-provenance` leaves it out.
+- **Text files** hold the text exactly, plus one final newline, which pack removes again (so an editor that adds
+  one changes nothing). Line endings are never rewritten. A text file that isn't UTF-8 is refused.
+- **Entry folders** are named by the entry's `id` when it is made of letters, digits, `_` and `-` (at most 64, and
+  no other id of the book equal to it ignoring case), else `e-` and 16 hex digits of the id's sha256. `order` lists
+  ids, so entries are reordered there, not by renaming folders.
+- Files and folders whose name starts with `.` (`.git/`, `.DS_Store`, editor swap files) are ignored. **Links are
+  never followed**: a link inside a folder, or a link given as the folder to pack, is refused with a problem.
+- A CHARX card's picture is its main icon, kept under `assets/`; the `data:` URIs of a JSON card stay in
+  `card.json`. A few cards can't be written as a folder exactly (an object with a `"$file"` key, entries without an
+  id or with repeated ids, an embedded asset whose file is missing); those fail with every reason listed.
+
+Writing folders:
+
+- `ccedit unpack kaylee.png -o cards` (the same as `export --format folder`) reads V4 cards;
+  `ccedit upgrade kaylee-v2.png -o cards --format folder` upgrades an older card into a folder in one step.
+- Each card becomes `<out>/<name>.v4/`. A folder is V4 only: `--format folder` with `--target v31` or `v4+v31` is
+  refused before anything is written (pack the folder with `--target` instead).
+- **A folder that exists and isn't empty is never replaced**, with or without `--force`: it may hold your edits. That
+  card fails and the rest go on. An empty folder is filled.
+- Each folder is written to a temporary folder beside it and renamed into place only when complete, so a half-written
+  folder never sits under the real name. As for files, no output may be, contain, or write through a link to an input.
+- `-r` never reads a card folder's files as cards.
+
+Packing folders:
+
+- `ccedit pack cards/kaylee.v4 -o out` writes `out/kaylee.v4+v31.png`: `<name>.<target>.<ext>`, where `<name>` is the
+  folder's name without one trailing `.v4`, so a packed folder gets the name `export kaylee.png` gives (a folder you
+  made yourself, such as `mycard/`, keeps its whole name: `mycard.v4+v31.png`). A later `export -r` or `upgrade -r`
+  over the output folder skips it as an earlier ccedit output. With
+  `-r`, every folder holding `ccedit-folder.json` under the folders given is packed, keeping sub-folders under `-o`.
+- `--format`, `--target`, `--v4-only`, `--report` and exit codes are those of `export`. Provenance records the
+  folder's whole name (`kaylee.v4`) as `fileName` and a sha256 over its files (paths and contents; dot files left out) as `sha256`, so
+  `--force` replaces an earlier output of the same folder only.
+- A folder being packed is an input: `-o` (or `--report`) inside it is refused before anything is written.
+- A folder with problems (a stray file, a missing file, a malformed marker, entries and `order` that disagree, an
+  `entry.json` id that doesn't match its folder's name, …) is not packed: every problem is listed with its code, and
+  the other folders are packed.
+
+A git workflow:
+
+```sh
+ccedit upgrade kaylee.png -o cards --format folder --guesses accept   # once: the card as a folder
+cd cards && git init && git add kaylee.v4 && git commit -m "Kaylee as imported"
+# edit kaylee.v4/text/description.md, lorebook entries, … in any editor; review with git diff
+ccedit diff ../backup/kaylee.v4 kaylee.v4      # field by field against an older copy (a folder or a V4 card)
+ccedit pack kaylee.v4 -o ../out                 # ../out/kaylee.v4+v31.png
+```
+
 ## Web editor
 
 `apps/web` is a browser editor over the same core. Import cards (drop them anywhere, use **Import**, or paste
@@ -299,7 +392,8 @@ packages/core/src/
   assets.ts                    asset helpers
   decorator-table.ts           the known decorators of V4 §9.3 (argument shapes, values, order rule)
   decorator-run.ts             parseRun / serializeRun: a content's leading @@ run, raw lines kept byte for byte
-  diff.ts                      diff / takeDiff (re-upgrade)
+  diff.ts                      diff / takeDiff (re-upgrade, ccedit diff)
+  folder/                      index.ts: unpackCard / packFolder / folderDigest (card folders, pure: no file system)
   names.ts                     output names <base>.<target>.<ext>, OUTPUT_TARGETS (CLI and web)
   down/                        down.ts (v4AsV3: V4 → V3.1, CHANGES_V4 §12), appendix-f.ts (scripts back to
                                SillyTavern's form)
@@ -311,8 +405,9 @@ packages/core/src/
   write/write.ts               writeV4, writeCard (targets v4, v4+v31, v31), defaultTarget
   index.ts                     the public API; the core has no DOM and no Node APIs
 packages/core/test/            unit, golden and property tests; helpers/ holds shared test builders
-packages/cli/src/              main.ts, args.ts, io.ts, inputs.ts, safety.ts, report.ts,
-                               commands/{inspect,validate,upgrade,export}.ts
+packages/cli/src/              main.ts, args.ts, io.ts, inputs.ts, safety.ts (also writeFolder), report.ts, image.ts
+                               (--image), folder.ts (reads card folders, never through a link),
+                               commands/{inspect,validate,convert,upgrade,export,unpack,pack,diff}.ts
 packages/cli/test/             end-to-end tests on temp directories; helpers.ts
 packages/workspace/src/        the editor's behaviour without a DOM: stores (IndexedDB, memory), import, edits and
                                undo, review, original operations, export, backup/restore, the editing-tab lock
@@ -347,8 +442,9 @@ Nothing in the repository publishes on its own; publishing is a manual step.
    `version` of every `package.json` under `packages/` and `apps/`. A test fails if `CLI_VERSION`, the CLI's
    package.json and `CORE_VERSION` disagree.
 2. Run `pnpm release-check`: build, type-check, both web builds, the tests, `pnpm pack-smoke` (packs the CLI, installs
-   the tarball offline into a temporary project, runs `inspect`, `upgrade` and `export` on a test PNG, and checks the
-   input is unchanged) and the Playwright suite.
+   the tarball offline into a temporary project, runs `inspect`, `upgrade` and `export` on a test PNG, then `unpack`,
+   `diff` and `pack`, checks every input is unchanged and that the repacked card equals a direct export byte for byte)
+   and the Playwright suite.
 3. From `packages/cli`: `npm publish --access public`. `prepack` builds `dist/ccedit.js` first.
 
 Before the first publish, add a `repository` (and `homepage`) URL to `packages/cli/package.json` and a link to this
@@ -360,4 +456,5 @@ README in `packages/cli/README.md`. Neither exists yet, because the repository h
 - Web editor (phase 2): `docs/superpowers/specs/2026-11-22-ccedit-phase2-web-design.md`
 - V3.1 output and editor completeness (phase 3): `docs/superpowers/specs/2026-11-23-ccedit-phase3-design.md`
 - Authoring, hardening and distribution (phase 4): `docs/superpowers/specs/2026-11-23-ccedit-phase4-design.md`
+- Card folders, diff and `--image` (phase 5): `docs/superpowers/specs/2026-11-23-ccedit-phase5-design.md`
 - Card V4: `../chatbot/docs/reference/character-card-spec-v3/SPEC_V4.md`
````

- [ ] **Step 4: the CLI package README.** Apply to `packages/cli/README.md` (`git apply`):

````diff
diff --git a/packages/cli/README.md b/packages/cli/README.md
index 52786db..a46759b 100644
--- a/packages/cli/README.md
+++ b/packages/cli/README.md
@@ -23,11 +23,15 @@ ccedit --help
 ```sh
 ccedit inspect  <file|dir>… [--json] [-r]
 ccedit validate <file|dir>… [--json] [-r]
-ccedit upgrade  <file|dir>… -o <dir> [--format same|json|png|charx] [--target v4|v4+v31|v31]
-                [--v4-only keep|drop] [--decisions file.json] [--guesses fail|accept|reject]
+ccedit upgrade  <file|dir>… -o <dir> [--format same|json|png|charx|folder] [--target v4|v4+v31|v31]
+                [--v4-only keep|drop] [--decisions file.json] [--guesses fail|accept|reject] [--image pic.png]
                 [--report out.json|out.md] [--no-provenance] [-r] [--force]
-ccedit export   <file|dir>… -o <dir> [--target v4|v4+v31|v31] [--format same|json|png|charx]
-                [--v4-only keep|drop] [--report out.json|out.md] [--no-provenance] [-r] [--force]
+ccedit export   <file|dir>… -o <dir> [--target v4|v4+v31|v31] [--format same|json|png|charx|folder]
+                [--v4-only keep|drop] [--image pic.png] [--report out.json|out.md] [--no-provenance] [-r] [--force]
+ccedit unpack   <file|dir>… -o <dir> [--image pic.png] [--report out.json|out.md] [--no-provenance] [-r] [--force]
+ccedit pack     <folder>… -o <dir> [--format same|json|png|charx] [--target v4|v4+v31|v31] [--v4-only keep|drop]
+                [--image pic.png] [--report out.json|out.md] [--no-provenance] [-r] [--force]
+ccedit diff     <a> <b> [--json]
 ccedit --version
 ```
 
@@ -37,6 +41,11 @@ ccedit --version
 - **upgrade** lifts each card to V4 and writes it to `-o <dir>`. Where the upgrade has to guess (a judgement), the
   card is skipped unless `--guesses accept|reject` or a `--decisions` file settles it.
 - **export** writes V4 cards as another target (`v4`, `v4+v31`, `v31`) or container without lifting anything.
+- **unpack** (or `--format folder`) writes a V4 card as a card folder `<name>.v4/`: prose as Markdown, one folder per
+  lorebook entry, the picture and embedded files as themselves. A folder that exists and isn't empty is never
+  replaced. **pack** rebuilds the card from the folder exactly; the folder is never written.
+- **diff** compares two V4 cards or card folders (exit 0 the same, 1 different, 2 an error); it writes nothing.
+- **`--image pic.png`** makes a PNG the picture of the one card written.
 
 `ccedit <command> --help` lists every option. The full documentation, including the web editor, is the
 `README.md` at the root of the ccedit source repository.
````

- [ ] **Step 5: main spec §13.** Apply to `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (`git apply`):

```diff
diff --git a/docs/superpowers/specs/2026-11-22-character-card-editor-design.md b/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
index 8c51b53..3d835e1 100644
--- a/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
+++ b/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
@@ -520,6 +520,13 @@ one, and `--decisions` replays it, before `--guesses` handles whatever is left.
    offline-capable PWA (hand-written service worker); the CLI bundled with esbuild as the publishable npm package
    `@ccedit/cli` (GPL-3.0-or-later; publishing stays a manual step). Bulk editing and duplicating a card were left
    out. Detailed in `2026-11-23-ccedit-phase4-design.md`.
+5. **Card folders, diff and pictures from the command line.** Core `unpackCard` / `packFolder` (pure): a V4 card or
+   lorebook as a folder of files (prose as Markdown, one folder per lorebook entry, the picture and embedded files as
+   themselves) rebuilt exactly; the CLI's `--format folder` on `upgrade` / `export`, `unpack` and `pack` (folders are
+   never replaced when not empty, written to a temporary sibling and renamed into place, read without following
+   links); `ccedit diff` (read-only, exit 0 / 1 / 2); `--image` on `upgrade`, `export` and `pack`. Translations,
+   scripts and variables as separate files, a web "download as folder", configurable layouts and YAML were left out.
+   Detailed in `2026-11-23-ccedit-phase5-design.md`.
 
 Each phase gets its own implementation plan.
 
```

- [ ] **Step 6: final verification.** `CI=1 pnpm release-check` → exit 0: build, typecheck, both web builds, `vitest` 114 files / 1583 passed, `pack-smoke: OK`, Playwright 56 passed.

- [ ] **Step 7: commit.** `git add -A && git commit -m "Card folders in the README, phase 5 in the main spec, unpack/diff/pack in pack-smoke"`

## Appendix: what the plan writers ran

**Full stack.** Task 0 (S/plan5/try-core ee4f5b9), Task 1 cherry-picked on it (try-stack; 1552 passed), Tasks 2-5 on that (try-cli 6bb7e63..1771715). Final `CI=1 pnpm release-check` in try-cli: exit 0, 114 files, 1583 tests, pack-smoke OK (unpack/diff/pack through the installed package; the repacked card has a direct export's name and bytes), Playwright 56 passed, 4 skipped.

### Writer: core

Clone: `S/try-core`, base 975f8fb; Task 0 committed as ee4f5b9 "Core folder/: unpackCard, packFolder, FolderError, folderDigest".
## What ran
- Red: `npx vitest run packages/core/test/folder.test.ts packages/core/test/purity.test.ts` → folder.test.ts "Cannot find module
  '../src/folder/index.ts'"; purity "covers folder/" failed.
- Green: same command → 2 files, 166 tests (folder.test.ts 107). `pnpm typecheck` exit 0. `pnpm test` → 110 files, 1542 passed, 8 skipped.
- Mutation spot checks (each made tests fail): not stripping the final `\n` (68 fail), `ignoreBOM: false` (3), writing lone-surrogate
  strings to files (3), plain assignment instead of `own()` in pack (the `__proto__` test); after the rulings: no case rule for
  entry folders, no dot filter in pack, no case check on unpack paths (1 fail each).
- No stubs. No new dependency (sha256 from `@noble/hashes`, as text.ts/decisions.ts/lift/file.ts already do).
## Decisions (controller accepted 1–10 on 2026-11-23; 11–12 are the controller's rulings)
1. **Lorebook marker.** §2 shows `lorebook/book.json` but says markers appear only where V4 requires a string. card.json holds
   `"character_book": {"$file": "lorebook/book.json"}` so the key keeps its place; `/data/character_book` is the one non-string
   marker place. A book whose `entries` isn't an array stays inline (card.json / book.json) and pack keeps it as is.
2. **Marker places:** card.json `/data/<9 prose fields>`, `/data/alternate_greetings/N`, `/data/group_only_greetings/N`,
   `/data/character_book`; entry.json `/content`; none in book.json. Marker paths are relative to the JSON file's folder
   (entries: `content.md`); a plain string is accepted wherever a marker is (so hand-inlining works).
3. **Every string prose field gets a file, empty ones too** (`text/scenario.md` = `"\n"`). Non-string values stay in JSON.
   Empty greetings arrays stay `[]` with no folder. Greeting files are 1-based, 3-digit (`001.md`; 1000+ just longer).
4. **Strings with a lone surrogate** (not `isWellFormed()`) can't be UTF-8 exactly, so they stay inline in the JSON.
   UTF-8 decoding is `fatal` with `ignoreBOM: true` (a leading U+FEFF is data). Only one final `\n` is removed; `"x\r\n"` → `"x\r"`.
5. **Every file under `assets/` is a binary** (never `stray-file`): CHARX carries embedded files no asset points to (e.g.
   RisuAI modules), unpack keeps every one, and writeV4 already reports any it can't carry as a loss. This narrows §3's
   "an asset file no asset points to" — the smallest change that keeps the exact round trip. `picture.png`/`assets/` are mapped
   the same way for both kinds.
6. **unpackCard throws `FolderError`** (reusing codes) for documents a folder can't hold exactly: any object with a `"$file"` key
   (`bad-marker`), a book with its own `order` key (`bad-marker`), an entry that isn't an object or has no string/whole-number id
   (`entry-id-mismatch`), two entries with one id or one folder name — e.g. `7` and `"7"` (`duplicate-id`), an `embeded://` asset
   URI with no file in binaries (`missing-file`, since pack would report it), a binary key that isn't `embeded://<safe path>` /
   `__asset:<safe path>`, an `embeded://__asset/…` key (ambiguous with legacy), or a path that would be both file and folder
   (`bad-marker`). Problem `path` on unpack is a JSON Pointer into the doc or the binary key; on pack it is the folder file.
7. **Pack structural problems** with no exact code use the nearest: `"order"` not an array, or both `order` and `entries`
   (`bad-marker`); card.json/book.json holding a non-object (`not-json`); ccedit-folder.json not UTF-8/not JSON/missing →
   `bad-meta` (not `not-json`). With a bad meta, pack still checks the rest, taking kind from whether `card.json` exists.
   Extra keys in ccedit-folder.json are ignored; `source` must be `{fileName: string, sha256: string}` if present.
8. **JSON files** are `JSON.stringify(v, null, 2) + "\n"`. Ids are compared by `JSON.stringify(id)` (7 ≠ "7").
9. **folderDigest** = sha256 over, for each path in JS-sorted order: UTF-8 path, a 0 byte, content length (8 bytes BE), content.
   Dot paths are left out. It is `async` per the interface though noble is sync.
10. **No V4 generators exist in `packages/core/test/helpers`** (only lint's `card()`/`entry()`/`book()` builders, which the
    property reuses); the property's arbitraries live in folder.test.ts.
11. **Dot entries.** packFolder ignores (doesn't read, doesn't report) every path with a segment starting with "." (`.git/`,
    `.DS_Store`, swap files). unpackCard never writes one: `safeRelative` refuses such segments, so an asset key like
    `embeded://.x/a.png` throws `FolderError` (`bad-marker`), and a marker to a dot file is `bad-marker`.
12. **Case.** Entry folder name = the id only when it is plain and no other id of the same book equals it ignoring case; else
    the hashed form (so "A"/"a" both hash; pack applies the same rule over the ids it finds). unpackCard refuses
    (`bad-marker`) two output paths, or a file and a folder, equal ignoring case (in practice only asset paths can collide).
    packFolder reports two paths equal ignoring case as **`duplicate-id`** when the path is inside `entries/<folder>/`, else
    **`stray-file`** (one of the two can't exist on such a file system); no new code.
## For the CLI writers (Tasks 2–5)
- `unpackCard` can throw `FolderError` (decision 6): `--format folder`/`unpack` must catch it and fail that card, listing
  `problems`, batch continues. Notably a CHARX card with a dangling `embeded://` reference can't be unpacked.
- FolderFiles keys are POSIX relative paths; the CLI must refuse to write/read anything else. Unpack output has no two paths
  equal ignoring case and no dot segments. Asset paths may still hold characters Windows forbids (exclusive-create surfaces it).
- `packFolder` returns the same Uint8Array objects it was given (no copies). `meta.source` absent ⇒ no `source` key.
- The CLI may pass every regular file; core ignores dot paths itself, `folderDigest` included (a `.git/` doesn't change pack
  provenance). The CLI should still not descend into `.git/`, for speed.
## Files later tasks touch
- `packages/core/src/index.ts` (new export block at the end). Nothing else in core is changed.

### Writer: image


**Clone:** `S/try-image`, base master `975f8fb`. The task is commit `2ce362e` ("CLI: --image on upgrade and export").

## What ran
- Red: `npx vitest run packages/cli/test/image.test.ts` failed with `Cannot find module '../src/image.ts'`.
- Green: `pnpm typecheck` exit 0. `image.test.ts` 10/10 passed. `npx vitest run packages/cli`: 11 files, 113 tests passed.
- Full suite: `pnpm test` gave 110 files, 1443 passed and 8 skipped.
- `pnpm build && pnpm pack-smoke` printed `pack-smoke: OK`.
- I checked the plan's diff blocks with `git apply --check` against a fresh 975f8fb checkout, and they apply. The full-file blocks are byte-equal to the commit.
- No stubs: Task 1 doesn't depend on Task 0.

## Decisions
- **Extra export (shared-interface addition).** `image.ts` also exports `pictureRefusal(doc, kind, binaries, format, target): string | undefined`. It wraps `planCard` and returns why the picture can't go in, or undefined. It throws what `planCard` throws. Task 3 (`pack --image`) should call it the same way convert does in pass 1, so `pack` refuses the same cases with the same words.
- **Counting cards for the one-card rule.** The count is the card files found after expanding operands (a directory's files, or with `-r` its subdirectories' too). Earlier ccedit outputs that are skipped don't count. Files that would later fail or be skipped do count, since the check runs before anything is read: a non-V4 card in a directory under `export`, a card held back by `--guesses fail`, or a card-extension file that isn't a card. One consequence: `export dir --image dir/pic.png` counts `pic.png` itself as a card file, so it is refused when `dir` holds another card. The check sits after the earlier-output skip and before `guardInputs`. On refusal nothing is read or written: no `-o` and no report.
- **Order of checks.** Option checks run first, then `--decisions`, then `--image` (signature and parse). Then the one-card count, the guard and pass 1. A bad `--image` fails with `<cmd>: --image <path>: <why>; nothing was written`.
- **What the picture is.** It is the PNG without the `ccv4`/`ccv3`/`chara` and `chara-ext-asset_:*` text chunks, and without bytes after IEND, which is what `unpack` keeps from a PNG input. So a card PNG used as `--image` brings no old card data or legacy assets along. The core `ReadError` messages cover a damaged PNG (bad CRC, cut short, no IEND).
- **Change shape.** `{ id: "cli.image:image", step: "cli.image", kind: "info", path: "image", before: "<n> bytes" | undefined, after: "<name> (<n> bytes)", specRef: "phase 5 §6", message }`. `path: "image"` follows `write.binaries`' convention for the source picture. `<name>` is the `--image` file's basename. "replaced" means the card already had `binaries.image`, which only PNG and APNG inputs have. A CHARX card's icon file is not "a picture", so a CHARX gets "added". In both the report and the summary count, the Change comes right after the lift's changes and before the writer's.
- **Formats that can't hold the picture fail that card in pass 1.** This applies to JSON, to a lorebook, and to a CHARX without a `ccdefault:` icon. It is a `failed` item with no output, exit 1, and the report is still written if asked. The test is whether `planCard` would record a `write.binaries` loss at path `"image"`.
  - Today the CHARX writer keeps `binaries.image` only as the file of an asset whose uri is `ccdefault:`, written to `assets/icon/images/main.png` unless that file already exists. Otherwise it records the loss "The source picture … has no place in charx output and was left out". Without this check, `--image --format charx` on a typical card would just show "+1 change".
  - With a `ccdefault:` icon the picture is carried, and the uri becomes `embeded://assets/icon/images/main.png`.
  - It is a pushed `failed` item, not a `CardError`, because a `CardError` on a directory-found file reads as "skipped, not a V4 card".
- **JSON input with `--format same` is not switched to PNG.** It fails with "use --format png". The alternative is for `--image` to imply PNG when `--format same`; I didn't pick that because the spec doesn't say so.
- **Guarding.** The `--image` path joins `guardInputs` next to `--decisions`, so no output, the report or a `--force` replacement can be it or link to it. The "earlier ccedit outputs" hint still looks only at card inputs.

## Files later tasks touch
- `packages/cli/src/args.ts`: `ConvertArgs.image`. Task 2 adds `folder` to `--format`. With folder output, `binaries.image` should become `picture.png`, so `pictureRefusal` must not run for `format === "folder"`, since `planCard` has no folder format. Task 2 should skip the call for folder and record the Change only.
- `packages/cli/src/commands/convert.ts`: the `pictured()` closure, `pictureRefusal` in pass 1, `binaries` in the write pass. Task 2's folder branch should pass `pictured(lifted).binaries` to `unpackCard` so `--image` works with `--format folder`.
- `README.md` is untouched; Task 5 owns it.

## Risks
- `pictureRefusal` runs `planCard` on the pass-1 document, before guesses and decisions are applied. Judgements don't touch `data.assets`, so the answer is the same in the write pass. If a later change lets judgements rewrite assets, re-check in the write pass.

### Writer: cli

Clone `S/try-cli` from `S/try-stack` (975f8fb + Task 0 ee4f5b9 + Task 1 400fb91). Commits: Task 2 `6bb7e63`, Task 3 `35e5db1`,
Task 4 `163396a`, Task 5 `1771715` (after the lead's rulings; the earlier set is branch `keep-before-rulings`). `S/tasks-cli.md` is generated from them (`S/gen-cli.py`); `S/apply-check.py` applied all 23
blocks to a fresh try-stack clone and the resulting tree equals try-cli HEAD's tree.
## What ran
- T2 red: `npx vitest run packages/cli/test/folder-output.test.ts` → 9 failed. Green: `npx vitest run packages/cli` 12 files, 122 passed.
- T3 red: pack.test.ts 9 failed (Unknown command: pack). Green: 13 files, 131 passed.
- T4 red: diff.test.ts 5 failed (Unknown command: diff). Green: 14 files, 136 passed.
- `pnpm typecheck` exit 0 after each task. T5: `pnpm build && pnpm pack-smoke` → OK. `CI=1 pnpm release-check` → exit 0
  (vitest 114 files, 1583 passed; pack-smoke OK; Playwright 56 passed). Log: `S/cli-release-check.log`.
- Mutation spot checks (each failed a test): `-r` entering card folders; no "inside a folder this run writes" check; no
  "inside a folder being packed" check; links inside a folder not refused.
## Decisions (1, 3 "empty folder", 6, 7 codes, 9, 13 = lead's rulings (a)–(f), accepted 2026-11-23)
1. **Folder output carries no provenance in card.json.** `ccedit-folder.json`'s `source` is the record; `--no-provenance` leaves
   `source` out. A `extensions.ccedit.source` already in the card stays as it is (exact round trip).
2. **APNG** is recorded as `container: "png"` (FolderContainer has no apng); the picture bytes keep the animation.
3. **Folder targets in planOutputs:** `Target.kind` gains `"folder"`. Whole-run refusal (like files): target is an input, holds
   an input, or any output lies inside a folder target of the run (`--report out/x.v4/r.json`; nested `-r` sub-folders named
   `*.v4`). Per-card `blocked`: link, not a folder, non-empty folder. `--force` ignored for folders (still applies to the report).
   An existing **empty** folder is filled (rename over it; spec says only non-empty is refused).
4. **writeFolder** (safety.ts): exclusive `mkdir` of `.<name>.<hex>.tmp` beside the target, files created `wx`, then `rename`;
   ENOTEMPTY/EEXIST/ENOTDIR/EISDIR → "appeared after the run was checked"; the temp folder is `rm`-ed on any failure.
   On Windows renaming onto an existing empty folder may fail (EPERM) → that card fails with the OS message. Risk only.
5. **unpack** = `convert({...EXPORT, name: "unpack"})` with `--format`, `--target`, `--v4-only` not accepted (unknown option, exit 1).
   It takes `--image`, `--report`, `--no-provenance`, `-r`, `--force` (report only).
6. **`-r` never enters a card folder** (`isCardFolder` in inputs.ts, used by every command's walk), so an in-place
   `upgrade -r lib -o lib --format folder` re-run doesn't read card.json / picture.png as cards. Export with `--format folder`
   has no earlier-output names (`earlierTargets` → `[]`; convert treats `[]` as "none", since an empty alternation matched `x..json`).
7. **Links (lead's question).** The reader (`folder.ts readFolder`) never follows a link: a link inside a folder (file or dir)
   is a problem `code: "link"` (other non-regular entries `"not-a-file"`); files are opened with `O_NOFOLLOW`. The linked file
   is not read, so core also reports the marker's `missing-file`: both are listed. A link given to `pack` as an operand fails
   "a link; give the folder itself"; `-r` does not enter linked or dot directories. **`diff` follows a link given as an operand**
   (read-only; nothing to protect) but never a link inside a folder. CLI problem codes are strings in `ReportItem.problems`
   (`FolderProblemCode | "link" | "not-a-file"`), not added to core's union.
8. **pack** reuses `parseConvertArgs(args, "export")` (same option set) with its own checks (`folder` not a format). Two passes
   like convert: pass 1 reads, packs and digests; pass 3 re-reads and compares the digest ("folder changed during the run").
   Guard = every file read + the folders (`guardInputs(files, folders)` → `Guard.folders`); planOutputs refuses any output equal
   to or inside a packed folder. `-r` keeps sub-folders under `-o` (as convert's `under`). Exit 0/1 (never 2).
9. **Pack output name (ruling):** base = folder name with one trailing `.v4` removed (`packBase`), so `kaylee.v4/` →
   `kaylee.v4+v31.png`, the name `export kaylee.png` gives; a hand-made `mycard/` → `mycard.<target>.<ext>`. Provenance
   `fileName` stays the whole folder name (`--force` matching); since its stem equals the output's stem, a later
   `export -r` / `upgrade -r` over the output folder skips the packed file as an earlier output (tested).
   **Pack provenance form** is `"lorebook-v4"` for a lorebook, `"v4"` for a card (the plan head said `form: "v4"`; smallest change).
10. **diff details:** text prints nothing when the same. A card vs a lorebook: text `~ kind: card → lorebook`, JSON one entry
    `{path: "", before: "card", after: "lorebook"}`, `files: []`. Values are `JSON.stringify` cut to 80 code points (79 + "…").
    Absent `before`/`after` are left out of JSON. Files compared: `picture.png` and binaries mapped as core does
    (`embeded://p` → `assets/p`, `__asset:p` → `assets/__asset/p`). Card files are compared as `liftFile` reads them. Option
    errors and wrong operand counts exit 2 (handled in diff, not main's exit-1 path).
11. **Report:** `ReportCommand = upgrade|export|unpack|pack`; Markdown lists `- problem <path>: <message> [<code>]`;
    `isEarlierOutput` recognises `# ccedit (upgrade|export|unpack|pack) report`.
12. **pack-smoke** checks `pack --no-provenance` of the unpacked upgraded card has export's name and is **byte-identical** to
    `export --no-provenance` of the same card. With provenance they would differ only in `extensions.ccedit.source`.
13. `packages/cli/README.md` (npm page) also got the new commands; not named in the brief, but it lists commands.
## Risks / for the executor
- A pack output and an export of the same card share a name; in one `-o` `--force` won't swap one for the other (intended).
- CLI tests need `pnpm typecheck` (builds core) before focused vitest runs.
## Files touched
packages/cli/src: safety.ts, args.ts, report.ts, inputs.ts, main.ts, folder.ts (new), commands/{convert,export,upgrade}.ts,
commands/{unpack,pack,diff}.ts (new). Tests: helpers.ts (treeFiles, readTree), folder-output/pack/diff.test.ts (new).
README.md, packages/cli/README.md, main spec §13, tools/pack-smoke.mjs.

