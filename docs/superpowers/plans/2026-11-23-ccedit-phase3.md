# Character Card Editor — Phase 3 (V3.1 Output and Editor Completeness) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Write V3.1 (pure and as a V4 companion) from the V4 card in core, CLI and web; finish the editor with Assets, Scripts, Variables, Locales and Meta & rating tabs, the full lint set, validation in a Worker and a sandboxed pattern tester; and close the phase 2 follow-ups.

**Architecture:** Core gains `down/` (a line-for-line port of chatbot's `v4_as_v3`, pinned by the `.v31.json` golden files phase 1 already generates), `writeCard` with targets, and one file per lint rule. The CLI gains targets, `--decisions` and `ccedit export` on the existing never-overwrite pipeline. The workspace gains asset-binary operations and the phase 2 follow-ups. The web app gains the new tabs, a target-aware export dialog, a validation Worker and a pattern-tester Worker, built for both the static folder and the offline `ccedit.html`.

**Tech Stack:** unchanged from phase 2 (Node 26, TypeScript 7.0.2, pnpm 10.33.0, Vitest 5.1.1, fast-check 4.11.0, React 19.3.1, Vite 8.3.6, vite-plugin-singlefile 2.3.4, CodeMirror 6, radix-ui 1.8.1, idb 8.0.4, fake-indexeddb, Testing Library, jsdom 31.0.0, @playwright/test 1.65.0). No new runtime dependency unless a task says so and pins it exactly.

**Spec:** `docs/superpowers/specs/2026-11-23-ccedit-phase3-design.md` ("§" below). It builds on `2026-11-22-character-card-editor-design.md` ("main §") and `2026-11-22-ccedit-phase2-web-design.md` ("phase 2 §"). Card format: `../chatbot/docs/reference/character-card-spec-v3/SPEC_V4.md` ("V4 §") and `CHANGES_V4.md`. Python reference: `../chatbot/companion/card_v4.py` (`v4_as_v3` at line 360, `entry_as_v3` at 621).

## Global Constraints

- **Originals are never overwritten.** Web: no write-back API (`showSaveFilePicker`, `createWritable`, `showDirectoryPicker`, read-write `showOpenFilePicker`); files leave only through `apps/web/src/download.ts`; `OriginalRecord.bytes` written once at import, never changed. CLI: never writes, replaces, renames or deletes an input; every output is `<base>.<target>.<ext>`; the whole guard in `packages/cli/src/safety.ts` (realpath + dev/ino, exclusive temp + link, `--force` only over earlier ccedit outputs) applies to `export` and every new target. Tests enforce both (existing no-write-back test; `cliKeeping` in every CLI test).
- **Nothing lost silently.** A value an output can't carry is a recorded `Change` (`info` when kept under `extensions.ccedit.v4`, `loss` when dropped by the user's choice). One failing card never stops the others.
- **No network.** CSP unchanged except the Worker additions in §5.3 (`worker-src 'self'` static, `worker-src blob:` offline); every Playwright test runs under the network guard.
- **One editing tab** and every phase 2 editing rule: buffered fields register flush AND discard with the flush registry; structural edits `await flush()` then build ops from the fresh card (`await workspace.card(id)`); every control disabled when `useLock().readOnly`; failures shown (no unhandled rejections; `panels/useRun.ts`); card-editing fields sit inside an element with `data-path="<pointer>"`.
- **Purity.** `packages/core/src` and `packages/workspace/src`: no `node:`, `process`, `Buffer`, `document`, `window`, `localStorage` (purity tests). Workers live in `apps/web`.
- **Phase 1/2 conventions:** edits are core `PatchOp[]` via `applyPatch`; pointers via core `pointer()`; card-level `extensions.ccedit.original` keys are source-root pointers; lorebook entries at `/data/character_book/entries` (card) and `/data/entries` (lorebook).
- **Tooling:** ESM, TypeScript 7.0.2 with the repo's strict flags, `.ts`/`.tsx` relative imports, exact dependency pins.
- **Commits** are the user's own: no `Co-Authored-By`, no generated-by footer, no session links.

**User decisions (already made):**
- One spec and one plan for both halves of phase 3.
- PNG and CHARX outputs default to the V4 + V3.1 companion (`v4+v31`); JSON defaults to `v4`.
- "fix the thumbnail refresh too" — done in phase 2 (imageRev); not in this plan.
- Execute this plan subagent-driven after writing it (no execution-choice question).

---

## Tasks and owners

| Task | Name | Writer |
|---|---|---|
| 0 | Core down-conversion `v4AsV3` + golden parity | core |
| 1 | `writeCard` targets (`v4`, `v4+v31`, `v31`) + round-trip properties | core |
| 2 | CLI: `--target`, `--v4-only`, `--decisions`, `ccedit export`, widened earlier-output rule | core |
| 3 | Lint rules A: the five decorator rules | lint |
| 4 | Lint rules B: the other nine rules (+ `validate` options for `unresolved-judgement`) | lint |
| 5 | Web: validation in a Worker | lint |
| 6 | Web: pattern-tester Worker | lint |
| 7 | Web: export dialog target choice + down-conversion change preview | web |
| 8 | Web: Meta & rating tab, Variables tab | web |
| 9 | Web: Scripts tab (with Test panel from Task 6) | web |
| 10 | Workspace asset binaries + web Assets tab | web |
| 11 | Web: Locales tab + entry translations + stale markers | web |
| 12 | Phase 2 follow-ups (workspace + web) | follow |
| 13 | Playwright additions, README, spec alignment, final verification | follow |

## Shared interfaces (binding)

```ts
// packages/core/src/down/down.ts (Task 0)
export interface DownOptions { v4Only?: "keep" | "drop" }            // default "keep"
export interface DownResult { doc: JsonObject; changes: Change[] }    // change kinds "info" | "loss" only
export function v4AsV3(doc: JsonObject, kind: "card" | "lorebook", options?: DownOptions): DownResult;
// golden: v4AsV3(liftJson(input, {appendixF:false}).doc, kind).doc with ccedit stripped == fixtures/golden/expected/<name>.v31.json

// packages/core/src/write/write.ts (Task 1) — writeV4 stays as is
export type Target = "v4" | "v4+v31" | "v31";
export interface WriteCardOptions extends WriteOptions { target: Target; v4Only?: "keep" | "drop" }
export function writeCard(doc: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteCardOptions): Written; // Written.changes includes down changes
export function defaultTarget(format: OutputFormat): Target;          // png|charx → "v4+v31", json → "v4"
// v4+v31 with json → WriteError "bad-format". Lorebook: v4 / v31 JSON only.

// packages/core/src/names.ts (Task 2)
export function outputName(fileName: string, kind: "card" | "lorebook", format: OutputFormat, target?: Target): string; // "<base>.<target>.<ext>", target default "v4"
export const OUTPUT_TARGETS: readonly Target[];                       // for the earlier-output rule

// packages/core/src/validate (Tasks 3-4)
export interface ValidateOptions { pending?: readonly string[] }      // change ids still awaiting a decision
export function validate(doc: unknown, kind: "card" | "lorebook", options?: ValidateOptions): Diagnostic[];
// rules: packages/core/src/validate/rules/<rule-id>.ts each exporting a LintRule; registered in RULES (validate/lint.ts)

// packages/workspace (Task 7 / 10)
// Workspace.exportCards(ids, { format, target, provenance, v4Only }) → ExportResult (exportV4 kept as a thin wrapper)
// Workspace.previewExport(id, { format, target, v4Only }) → Change[]  (down-conversion changes, no bytes)
// Workspace.addAsset(id, file: { name; bytes; type }) / replaceAssetFile(id, index, bytes) / removeAsset(id, index): undoable edits + binary writes
```

Web workers (Tasks 5-6): built with Vite's `new Worker(new URL("./x.worker.ts", import.meta.url), { type: "module" })` for the static build and inlined for the offline build (verify which form vite-plugin-singlefile inlines; the offline CSP gains `worker-src blob:` only, the static CSP `worker-src 'self'`).

## Contract additions from Tasks 0-2 (accepted)
- core `write.ts`: `checkTarget(kind, format, target): void` (throws WriteError "bad-format"); `Written.doc` is the V4 document for every target (the V3.1 document is `v4AsV3(written.doc)`).
- core `decisions.ts` (moved from workspace; workspace re-exports, API unchanged): `Decision`, `DecisionsFile`, `canonicalJson`, `decisionKey`, `editPath`, `editOps`, `DecisionsFileError`, `parseDecisionsFile`, `applyDecisions`.
- `applyGuesses(doc, report, mode, decided?)` — optional set of already-decided change ids.
- `liftJson` of a non-V4 source restores `extensions.ccedit.v4` (step "kept-v4").
- A V3 lorebook output is `{ spec: "lorebook_v3", data }` (no spec_version).
- CLI: upgrade and export share `packages/cli/src/commands/convert.ts`. Export skips earlier outputs only for the target it writes; directory-found non-V4 files are skipped with a line, operands fail.

## Contract additions from Tasks 3-6 (accepted)
- `LintRule.check(doc, kind, options)`; rules under `packages/core/src/validate/rules/` (entry-id moved there).
- core exports `splitPattern`, `patternProblem` (Task 9), `entryBaseHash`, `entryBaseText`, `cardBaseHash`, `baseField` (Task 11).
- `PatternTester` props `{ pattern, flags, replacement, label? }`.
- Workers: `apps/web/src/workers/spawn.ts` (static) / `spawn.offline.ts` (offline, `?worker&inline`); CSP static `worker-src 'self'`, offline `worker-src blob:`.

## Contract additions from Tasks 7-11 (accepted)
- `Store.putBinary(id, key, bytes | undefined): Promise<void>` (write or delete one binary).
- `CardRecord.assetFiles?: string[]` (files the Assets tab wrote or released; export leaves out unreferenced ones as "write.released" losses; backups keep them).
- `HistoryEntry.image?: { before; after }` (picture bytes for undo/redo; count in history size bounds).
- `addAsset(id, { name, bytes, type })` — `type` is the V4 asset type; resolves void.
- PatternTester lives at `apps/web/src/scripts/PatternTester.tsx`.

## Cross-task agreements (binding)

Settled while the plan was written; each refines the shared interfaces above.

### Agreed in Tasks 0-2

1. **Addition, `packages/core/src/write/write.ts`:** `export function checkTarget(kind: "card" | "lorebook", format: OutputFormat, target: Target): void` — throws the `WriteError` `"bad-format"` that `writeCard` throws (lorebook not JSON; JSON with `v4+v31`). The CLI calls it in its planning pass. Exported from core's index.
2. **Addition, `packages/core/src/decisions.ts` (Task 2):** the decision key and replay move to core so the CLI doesn't depend on the workspace: `type Decision`, `interface DecisionsFile`, `canonicalJson`, `decisionKey`, `editPath(change)`, `editOps(card, change, value)`, `class DecisionsFileError`, `parseDecisionsFile(json: unknown): DecisionsFile`, `interface Replayed { doc; decided: string[]; notApplied: string[] }`, `applyDecisions(doc, report, decisions): Replayed`. `@ccedit/workspace` re-exports `canonicalJson`, `decisionKey`, `DecisionsFile`, `Decision`, `editPath` (and `editOps`) unchanged, so its API and the web's imports stay as they are.
3. **Signature extension, `applyGuesses`:** `applyGuesses(doc, report, mode, decided?: ReadonlySet<string>)` — judgements in `decided` are skipped. Existing calls unchanged.
4. **Clarification, `Written.doc`:** for every target it is the V4 document as written (provenance and asset rewrites applied); the V3.1 document is not returned separately (it is `v4AsV3(written.doc, kind, { v4Only }).doc`, which the tests assert). Task 7's `previewExport` can call `v4AsV3` directly for the change list.
5. **Behaviour the web writers should know:** `liftJson` of any non-V4 source now puts `data.extensions.ccedit.v4` back at its V4 pointers (`restoreKeptV4`, step `kept-v4`, `mechanical`; a value that can't go back is a `loss` kept in `extensions.ccedit.original`). Importing a ccedit V3.1 export in the web app therefore restores the kept fields too.
6. **Shape, V3 lorebook:** `v4AsV3(doc, "lorebook")` gives `{ spec: "lorebook_v3", data }` with no `spec_version` (SPEC_V3's lorebook export has none).

### Agreed in Tasks 3-6



### Agreed in Tasks 7-11

These are additions the contracts in `01-structure.md` do not name. Tasks 7-11 are written against them as given here:

1. **Store gains one method (Task 10).** Add it to the `Store` interface in `packages/workspace/src/store.ts`:
   `putBinary(id: CardId, key: string, bytes: Uint8Array | undefined): Promise<void>`. It writes one binary, or
   deletes it when `bytes` is undefined, and leaves the record, the original and every other binary alone. Without
   it, each asset operation would have to rewrite every binary of the card through `replaceCard`, together with a
   record that can bypass the autosave's write check. Any later Store implementer (Task 12 included) has to have it.
2. **CardRecord gains `assetFiles?: string[]` (Task 10).** These are the binary keys the Assets tab wrote or let go
   of. An export leaves out the keys that no asset refers to now and lists each one as a `loss` (step
   `"write.released"`). An imported CHARX file that no asset ever referred to is not in this list, so it is still
   carried. If Task 12 re-checks restored records, it has to keep the field when it is a string array.
3. **HistoryEntry gains `image?: { before: Uint8Array | undefined; after: Uint8Array | undefined }` (Task 10).**
   Undo and redo write the picture back. Task 12 bounds undo history by size, so it has to count these bytes.
4. **`Workspace.addAsset(id, file: { name; bytes; type })`: `type` is the V4 asset type** (`"icon"`,
   `"background"`, `"emotion"`, …). It is not the file's MIME type. The method resolves `void`.
Resolved since the first draft (now in the accepted contract additions): Task 9 uses Task 6's
`apps/web/src/scripts/PatternTester.tsx` (`{ pattern, flags, replacement, label? }`) and core `splitPattern` /
`patternProblem`, and Task 11 uses core `entryBaseHash` / `baseField` (Task 4). Tasks 7 and 10 call core `writeCard`
(Tasks 0-2) exactly as it exists.

### Agreed in Tasks 12-13

None open. (The PatternTester path / label mismatch between Tasks 6 and 9 reported earlier is resolved in the rebased Tasks 7-11.)

---

### Task 0: Core down-conversion `v4AsV3` + golden parity

**Goal:** Port card_v4.py's `v4_as_v3` (line 360) to `packages/core/src/down/`, extended as §2 says (CHANGES_V4 §12): 3.1's fields back to `extensions`, the older tag forms, `x-risu-asset`, `asset_info`, entry translations, the V4-only fields kept under `extensions.ccedit.v4` by V4 pointer (`info`) or dropped (`loss`), fingerprints dropped, scripts and variables in their Appendix F forms, `spec_version` 3.0/3.1, provenance carried. Pin it to the `.v31.json` golden files.

`entry_as_v3` (card_v4.py:621) is not ported: `v4_as_v3` does not call it. It is Annwyl's *reading* conversion (it turns `@@position before_char|after_char` back into the V3 `position` field and splits out an "extra" part), and §2 says `position`, `secondary_keys` and `selective` are not restored. The one entry step `v4_as_v3` has (translations into `extensions.localizations`) is ported inline (`Down.book`).

**Files:**
- Create: `packages/core/src/down/appendix-f.ts` (App. F.3 SillyTavern script form and F.2 variable line, both checked by reading them back with the lift's own `stScript` / `parseDefaultVariables`)
- Create: `packages/core/src/down/down.ts` (`v4AsV3`, `DownOptions`, `DownResult`)
- Modify: `packages/core/src/index.ts` (export `v4AsV3` and its types)
- Modify: `fixtures/golden/DIFFERENCES.md` (append the down-conversion section, items 5-11)
- Test: `packages/core/test/down.test.ts`, `packages/core/test/golden-down.test.ts`

**Acceptance Criteria:**
- [ ] For all 19 corpus inputs, `withoutOwn(v4AsV3(liftJson(input, { appendixF: false }).doc, "card").doc)` deep-equals `fixtures/golden/expected/<name>.v31.json` with exactly the divergences DIFFERENCES.md items 5-8 lists applied (`asTs` in the test); every change on the corpus is `info`; every value under `extensions.ccedit.v4` equals the V4 value at its pointer
- [ ] Each V4-only value (`content_warnings`, `characters_adult`, `appearance`, `picture_prompt`, `voice`, asset `alt`/`rating`/`credit`/`license`/`localizations`, the lorebook's own `localizations`, a translation's `additional_keys`, a V4 card's own `extensions` keys named like 3.1's, scripts SillyTavern's form can't carry exactly, variables a `name=value` line can't carry, an empty `scripts` / `variables`) is kept under `extensions.ccedit.v4[<V4 pointer>]` with an `info` change, or removed with a `loss` change under `v4Only: "drop"`
- [ ] `rating: "adult"` adds `nsfw`, `user_pov` adds its point-of-view tags (only when missing, any case); `inline` is written `x-risu-asset`; `lang` / `variant_of` become `extensions.asset_info`; fingerprints are left out (`info`); `spec_version` is `"3.1"` only with a 3.1 key or `{{lang}}` outside extensions, scripts and variables; `extensions.ccedit` (source, original) is carried unchanged; a lorebook becomes `{ spec: "lorebook_v3", data }`
- [ ] Changes are only `info` and `loss`; the input document is not mutated; `v4AsV3` never throws (fast-check over arbitrary JSON)

**Verify:** `pnpm exec vitest run packages/core/test/down.test.ts packages/core/test/golden-down.test.ts` → `Tests  36 passed (36)`; `pnpm typecheck` → exit 0; `pnpm test` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/core/test/golden-down.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { getAt, isObject, listed, liftJson, v4AsV3, type Json, type JsonObject } from "../src/index.ts";
import { withoutOwn } from "./helpers/without-own.ts";

const root = new URL("../../../fixtures/golden/", import.meta.url);
const read = (rel: string): unknown => JSON.parse(readFileSync(new URL(rel, root), "utf8"));
const inputs = readdirSync(new URL("inputs/", root)).filter((f) => f.endsWith(".json")).sort();

/** The corpus cards with none of 3.1's keys and no {{lang}}: "3.0" by CHANGES_V4 §12 (DIFFERENCES.md item 5). */
const V30 = new Set([
  "v2-card", "v3-book-fields", "v3-lorebook-decorators", "v3-lorebook-ids", "v3-lorebook-position", "v3-lorebook-secondary",
  "v3-minimal", "v3-nulls-and-types", "v3-placeholders", "v3-st-risu-extensions", "v3-talkativeness-bad",
]);
const CARD_V4_ONLY = ["content_warnings", "characters_adult", "appearance", "picture_prompt", "voice"];
const ASSET_V4_ONLY = ["alt", "rating", "credit", "license", "localizations"];

/** card_v4.py's v4_as_v3 output with the divergences fixtures/golden/DIFFERENCES.md lists (items 5-8) applied. */
function asTs(name: string, expected: JsonObject): JsonObject {
  const out = structuredClone(expected);
  const data = out.data as JsonObject;
  const ext = data.extensions as JsonObject;
  out.spec_version = V30.has(name) ? "3.0" : "3.1"; // 5
  for (const a of [...listed(data.assets), ...listed(ext.asset_info)]) if (isObject(a) && a.type === "inline") a.type = "x-risu-asset"; // 6
  for (const k of CARD_V4_ONLY) delete data[k]; // 7
  for (const a of listed(data.assets)) if (isObject(a)) for (const k of ASSET_V4_ONLY) delete a[k];
  const book = data.character_book;
  if (isObject(book)) {
    delete book.localizations;
    for (const e of listed(book.entries)) {
      const locs = isObject(e) && isObject(e.extensions) ? e.extensions.localizations : undefined;
      for (const loc of isObject(locs) ? Object.values(locs) : []) {
        if (!isObject(loc)) continue;
        delete loc.secondary_keys; // 7: V4's additional_keys, which card_v4.py renames
        delete loc.base_hash; // 8
      }
    }
  }
  const home = ext.localizations;
  for (const loc of isObject(home) && isObject(home.locales) ? Object.values(home.locales) : []) {
    if (!isObject(loc) || !isObject(loc.meta)) continue;
    delete loc.meta.base_hashes; // 8
    if (!Object.keys(loc.meta).length) delete loc.meta;
  }
  return out;
}

describe("golden: TS v4AsV3 equals card_v4.py v4_as_v3, with DIFFERENCES.md applied", () => {
  for (const file of inputs) {
    const name = file.replace(/\.json$/, "");
    test(file, () => {
      const v4 = liftJson(read(`inputs/${file}`), { appendixF: false }).doc;
      const { doc, changes } = v4AsV3(v4, "card");
      expect(withoutOwn(doc)).toStrictEqual(asTs(name, read(`expected/${name}.v31.json`) as JsonObject));
      expect(changes.every((c) => c.kind === "info")).toBe(true);
      // What was kept is exactly the V4 value at its pointer.
      const kept = (((doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject | undefined)?.v4;
      for (const [at, value] of Object.entries(isObject(kept) ? kept : {})) expect(getAt(v4, at)).toStrictEqual(value as Json);
    });
  }
});
```

`packages/core/test/down.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { v4AsV3, type JsonObject } from "../src/index.ts";
import { stForm } from "../src/down/appendix-f.ts";
import { stScript } from "../src/lift/appendix-f-card.ts";

const card = (data: JsonObject): JsonObject => ({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "A", tags: [], extensions: {}, ...data } });
const dataOf = (doc: JsonObject) => doc.data as JsonObject;
const extOf = (doc: JsonObject) => dataOf(doc).extensions as JsonObject;
const keptOf = (doc: JsonObject) => (extOf(doc).ccedit as JsonObject).v4 as JsonObject;

describe("v4AsV3: fields with a 3.1 key", () => {
  test("3.1's fields go back to extensions; language and localizations become extensions.localizations", () => {
    const { doc, changes } = v4AsV3(card({
      rating: "mature", license: { id: "CC-BY-4.0" }, narration: { person: "second" }, depth_prompt: { prompt: "p", depth: 4 },
      talkativeness: 0.5, language: "en-GB", localizations: { fr: { description: "d" } },
    }), "card");
    expect(doc.spec).toBe("chara_card_v3");
    expect(doc.spec_version).toBe("3.1");
    expect(extOf(doc)).toEqual({
      rating: "mature", license: { id: "CC-BY-4.0" }, narration: { person: "second" }, depth_prompt: { prompt: "p", depth: 4 },
      talkativeness: 0.5, localizations: { language: "en-GB", locales: { fr: { description: "d" } } },
    });
    expect(changes).toEqual([]);
  });

  test("rating adult adds the nsfw tag, user_pov its tags, unless already there in any case", () => {
    const { doc, changes } = v4AsV3(card({ tags: ["x", "Female POV"], rating: "adult", user_pov: { genders: ["female", "male"] } }), "card");
    expect(dataOf(doc).tags).toEqual(["x", "Female POV", "nsfw", "male pov"]);
    expect(changes.map((c) => [c.step, c.kind, c.path])).toEqual([["down.tags", "info", "/data/tags"]]);
    expect(dataOf(v4AsV3(card({ user_pov: { genders: [] } }), "card").doc).tags).toEqual(["any pov"]);
  });

  test("assets: inline is x-risu-asset; lang and variant_of become asset_info", () => {
    const { doc } = v4AsV3(card({ assets: [
      { type: "inline", uri: "embeded://a.png", name: "a", ext: "png", lang: "fr", variant_of: "b" },
      { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
    ] }), "card");
    expect(dataOf(doc).assets).toEqual([
      { type: "x-risu-asset", uri: "embeded://a.png", name: "a", ext: "png" },
      { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
    ]);
    expect(extOf(doc).asset_info).toEqual([{ type: "x-risu-asset", name: "a", lang: "fr", variant_of: "b" }]);
  });

  test("entry translations go to the entry's extensions; additional_keys kept, base_hash left out", () => {
    const { doc, changes } = v4AsV3(card({ character_book: { entries: [
      { id: "e", keys: ["k"], content: "c", enabled: true, insertion_order: 0, use_regex: false, extensions: {},
        localizations: { fr: { content: "fc", additional_keys: ["x"], base_hash: "0123456789abcdef" } } },
    ], extensions: {} } }), "card");
    const entry = ((dataOf(doc).character_book as JsonObject).entries as JsonObject[])[0]!;
    expect(entry.localizations).toBeUndefined();
    expect(entry.extensions).toEqual({ localizations: { fr: { content: "fc" } } });
    expect(keptOf(doc)).toEqual({ "/data/character_book/entries/0/localizations/fr/additional_keys": ["x"] });
    expect(changes.map((c) => [c.step, c.kind])).toEqual([["down.kept", "info"], ["down.fingerprints", "info"]]);
    expect(doc.spec_version).toBe("3.1");
  });
});

describe("v4AsV3: fields with no place in V3", () => {
  const rich = card({
    content_warnings: ["violence"], characters_adult: true, appearance: "tall", picture_prompt: { positive: "p" }, voice: { gender: "female" },
    assets: [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png", alt: "a face", rating: "general", credit: "me", license: { id: "CC0-1.0" } }],
    character_book: { entries: [], extensions: {}, localizations: { fr: { name: "Livre" } } },
    extensions: { rating: "theirs", other: 1 },
  });
  const pointers = [
    "/data/extensions/rating", "/data/assets/0/alt", "/data/assets/0/rating", "/data/assets/0/credit", "/data/assets/0/license",
    "/data/character_book/localizations", "/data/content_warnings", "/data/characters_adult", "/data/appearance",
    "/data/picture_prompt", "/data/voice",
  ];

  test("keep: under extensions.ccedit.v4 by V4 pointer, each an info change", () => {
    const { doc, changes } = v4AsV3(rich, "card");
    expect(Object.keys(keptOf(doc)).sort()).toEqual([...pointers].sort());
    expect(keptOf(doc)["/data/extensions/rating"]).toBe("theirs");
    expect(keptOf(doc)["/data/voice"]).toEqual({ gender: "female" });
    expect(extOf(doc).other).toBe(1);
    expect(extOf(doc).rating).toBeUndefined();
    expect(changes.filter((c) => c.step === "down.kept").map((c) => c.path).sort()).toEqual([...pointers].sort());
    expect(changes.every((c) => c.kind === "info")).toBe(true);
    for (const k of ["content_warnings", "characters_adult", "appearance", "picture_prompt", "voice"]) expect(dataOf(doc)[k]).toBeUndefined();
  });

  test("drop: left out, each a loss change", () => {
    const { doc, changes } = v4AsV3(rich, "card", { v4Only: "drop" });
    expect(extOf(doc).ccedit).toBeUndefined();
    expect(changes.filter((c) => c.kind === "loss").map((c) => c.path).sort()).toEqual([...pointers].sort());
    expect(changes.some((c) => c.step === "down.kept")).toBe(false);
  });

  test("the input is not changed", () => {
    const before = structuredClone(rich);
    v4AsV3(rich, "card");
    expect(rich).toEqual(before);
  });

  test("locale fingerprints are left out, and an emptied meta with them", () => {
    const { doc, changes } = v4AsV3(card({ localizations: {
      fr: { description: "d", meta: { base_hashes: { description: "0123456789abcdef" } } },
      de: { description: "e", meta: { origin: "author", base_hashes: {} } },
    } }), "card");
    expect((extOf(doc).localizations as JsonObject).locales).toEqual({ fr: { description: "d" }, de: { description: "e", meta: { origin: "author" } } });
    expect(changes.map((c) => [c.step, c.path])).toEqual([
      ["down.fingerprints", "/data/localizations/fr/meta/base_hashes"], ["down.fingerprints", "/data/localizations/de/meta/base_hashes"],
    ]);
  });
});

describe("v4AsV3: scripts and variables (Appendix F)", () => {
  const fits = { id: "s1", name: "Tidy", find: "/a(b)/g", replace: "[$&|$1|$$$]", targets: ["user_input", "ai_output"], mode: "display", enabled: false, min_depth: 1, trim: ["x"] };
  const lang = { find: "/a/", replace: "b", targets: ["ai_output"], mode: "save", lang: "fr" };
  const translation = { find: "/a/", replace: "b", targets: ["translation"], mode: "display" };

  test("a script SillyTavern's form carries becomes a regex_scripts item that reads back as itself", () => {
    const form = stForm(fits)!;
    expect(form).toEqual({ id: "s1", scriptName: "Tidy", findRegex: "/a(b)/g", replaceString: "[$0|$1|$$]", placement: [1, 2], disabled: true, markdownOnly: true, minDepth: 1, trimStrings: ["x"] });
    expect(stScript(form)).toEqual({ scripts: [fits] });
  });

  test("scripts ST can't carry exactly are kept; the others are written after the card's own regex_scripts", () => {
    const own = { scriptName: "theirs", findRegex: "/q/", runOnEdit: true, placement: [1] };
    const { doc, changes } = v4AsV3(card({ scripts: [fits, lang, translation, { ...fits, replace: "$&1" }], extensions: { regex_scripts: [own] } }), "card");
    expect(extOf(doc).regex_scripts).toEqual([own, stForm(fits)]);
    expect(keptOf(doc)).toEqual({ "/data/scripts/1": lang, "/data/scripts/2": translation, "/data/scripts/3": { ...fits, replace: "$&1" } });
    expect(dataOf(doc).scripts).toBeUndefined();
    expect(changes.filter((c) => c.step === "down.scripts")).toHaveLength(1);
  });

  test("variables become RisuAI's defaultVariables; one that can't be a line is kept", () => {
    const { doc } = v4AsV3(card({ variables: { hp: "10", "a=b": "1", empty: "", mood: "calm" }, extensions: { risuai: { other: true } } }), "card");
    expect(extOf(doc).risuai).toEqual({ other: true, defaultVariables: "hp=10\nmood=calm" });
    expect(keptOf(doc)).toEqual({ "/data/variables/a=b": "1", "/data/variables/empty": "" });
  });

  test("an empty scripts list and an empty variables object are kept, so nothing changes on the way back", () => {
    const { doc } = v4AsV3(card({ scripts: [], variables: {} }), "card");
    expect(keptOf(doc)).toEqual({ "/data/scripts": [], "/data/variables": {} });
    expect(extOf(doc).regex_scripts).toBeUndefined();
  });

  test("variables are all kept when the card already has defaultVariables of its own", () => {
    const { doc } = v4AsV3(card({ variables: { hp: "10" }, extensions: { risuai: { defaultVariables: "x=1" } } }), "card");
    expect((extOf(doc).risuai as JsonObject).defaultVariables).toBe("x=1");
    expect(keptOf(doc)).toEqual({ "/data/variables": { hp: "10" } });
  });
});

describe("v4AsV3: label, provenance, lorebooks", () => {
  test("spec_version is 3.0 without 3.1's keys; {{lang}} in a text makes it 3.1", () => {
    expect(v4AsV3(card({ depth_prompt: { prompt: "p", depth: 1 }, talkativeness: 0.5 }), "card").doc.spec_version).toBe("3.0");
    expect(v4AsV3(card({ description: "in {{lang}}" }), "card").doc.spec_version).toBe("3.1");
    expect(v4AsV3(card({ scripts: [{ find: "/a/", replace: "{{lang}}", targets: ["ai_output"], mode: "save" }] }), "card").doc.spec_version).toBe("3.0");
  });

  test("extensions.ccedit (provenance, kept originals) is carried unchanged", () => {
    const own = { source: { sha256: "ab", fileName: "a.png", form: "v3", converter: "0.1.0" }, original: { "/data/x": 1 } };
    const { doc } = v4AsV3(card({ appearance: "tall", extensions: { ccedit: own } }), "card");
    expect(extOf(doc).ccedit).toEqual({ ...own, v4: { "/data/appearance": "tall" } });
  });

  test("a lorebook: lorebook_v3, its own localizations kept, entries as on a card", () => {
    const { doc, changes } = v4AsV3({ spec: "lorebook_v4", spec_version: "4.0", data: {
      name: "B", localizations: { fr: { name: "L" } }, extensions: {},
      entries: [{ id: 1, keys: [], content: "c", enabled: true, insertion_order: 0, use_regex: false, extensions: {}, localizations: { fr: { content: "x" } } }],
    } }, "lorebook");
    expect(doc).toEqual({ spec: "lorebook_v3", data: {
      name: "B", extensions: { ccedit: { v4: { "/data/localizations": { fr: { name: "L" } } } } },
      entries: [{ id: 1, keys: [], content: "c", enabled: true, insertion_order: 0, use_regex: false, extensions: { localizations: { fr: { content: "x" } } } }],
    } });
    expect(changes.map((c) => c.path)).toEqual(["/data/localizations"]);
  });

  test("never throws, whatever the document holds", () => {
    fc.assert(fc.property(fc.jsonValue(), fc.jsonValue(), fc.constantFrom("card" as const, "lorebook" as const), (data, extra, kind) => {
      const doc = { spec: "chara_card_v4", data, extra } as JsonObject;
      const { changes } = v4AsV3(doc, kind);
      expect(changes.every((c) => c.kind === "info" || c.kind === "loss")).toBe(true);
    }));
  });
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm exec vitest run packages/core/test/down.test.ts packages/core/test/golden-down.test.ts`
Expected: FAIL — `v4AsV3` is not exported from `../src/index.ts` and `../src/down/appendix-f.ts` does not exist.

- [ ] **Step 3: Implement**

`packages/core/src/down/appendix-f.ts`:
```ts
import { deepEqual, isObject, type Json, type JsonObject } from "../json.ts";
import { parseDefaultVariables, stScript } from "../lift/appendix-f-card.ts";

/** App. F.3 read backwards: the SillyTavern placements of V4's targets, and the flags of its modes. */
const PLACEMENTS: Record<string, number> = { user_input: 1, ai_output: 2, lorebook: 5, reasoning: 6 };
const MODES: Record<string, JsonObject> = { save: {}, display: { markdownOnly: true }, prompt: { promptOnly: true } };
const SCRIPT_KEYS = new Set(["id", "name", "find", "replace", "targets", "mode", "enabled", "min_depth", "max_depth", "trim"]);
const DEPTHS: [string, string][] = [["min_depth", "minDepth"], ["max_depth", "maxDepth"], ["trim", "trimStrings"]];

/** A V4 replacement in SillyTavern's form: `$&` is its `$0`; a written `$$&`, `$$$`, `` $$` `` or `$$'` loses
 * the second `$` F.3 adds when reading. */
const stReplace = (replace: string): string => replace.replace(/\$\$([&$`'])|\$&/g, (_m, x: string | undefined) => (x === undefined ? "$0" : `$${x}`));

/**
 * One V4 script as a SillyTavern `regex_scripts` item (App. F.3), or undefined when that form can't carry it.
 * A form is only given when the lift's own F.3 reading (stScript) turns it back into exactly this script, so a
 * script never changes on its way through V3. `$&` before a digit is refused: SillyTavern would read `$0` and the
 * digit as a group number. `enabled: true` is the default and is not written.
 */
export function stForm(script: Json): JsonObject | undefined {
  if (!isObject(script)) return undefined;
  if (Object.keys(script).some((k) => !SCRIPT_KEYS.has(k))) return undefined;
  const { find, replace, targets, mode } = script;
  if (typeof find !== "string" || typeof replace !== "string" || typeof mode !== "string" || !Object.hasOwn(MODES, mode)) return undefined;
  if (!Array.isArray(targets) || /\$&\d/.test(replace)) return undefined;
  const placement: number[] = [];
  for (const t of targets) {
    if (typeof t !== "string" || !Object.hasOwn(PLACEMENTS, t)) return undefined;
    placement.push(PLACEMENTS[t]!);
  }
  const form: JsonObject = {};
  if (script.id !== undefined) form.id = script.id;
  if (script.name !== undefined) form.scriptName = script.name;
  Object.assign(form, { findRegex: find, replaceString: stReplace(replace), placement });
  if (script.enabled === false) form.disabled = true;
  Object.assign(form, MODES[mode]);
  for (const [v4, st] of DEPTHS) if (script[v4] !== undefined) form[st] = script[v4]!;
  const back = stScript(form);
  const { enabled, ...rest } = script;
  const want = enabled === true ? rest : script;
  return "scripts" in back && back.scripts.length === 1 && deepEqual(back.scripts[0], want) ? form : undefined;
}

/** Whether one variable can be a line of RisuAI's `defaultVariables` (App. F.2) and read back as itself. */
export function risuVariableFits(name: string, value: Json): value is string {
  if (typeof value !== "string") return false;
  return deepEqual(parseDefaultVariables(`${name}=${value}`), Object.fromEntries([[name, value]]));
}
```

`packages/core/src/down/down.ts`:
```ts
import { clone, dictOf, isObject, listed, type Json, type JsonObject } from "../json.ts";
import type { Change } from "../model.ts";
import { pointer } from "../patch.ts";
import { Recorder, ownNamespace } from "../recorder.ts";
import { V4_STANDARD } from "../lift/card.ts";
import { povTags } from "../lift/pov.ts";
import { risuVariableFits, stForm } from "./appendix-f.ts";

export interface DownOptions {
  /** What happens to a value V3.1 has no place for: kept under extensions.ccedit.v4 (info), or dropped (loss). */
  v4Only?: "keep" | "drop";
}

export interface DownResult {
  doc: JsonObject;
  /** Kinds "info" and "loss" only. Paths are V4 pointers. */
  changes: Change[];
}

/** 3.1's keys in extensions: a V4 card's own data under one of these names would be read as the field. */
const STANDARD_EXT = [...V4_STANDARD, "localizations", "asset_info"];
/** The keys whose presence makes a card 3.1 (CHANGES_V4 §12; depth_prompt and talkativeness don't count). */
const V31_KEYS = ["localizations", "asset_info", "narration", "user_pov", "rating", "license"];
const CARD_V4_ONLY = ["content_warnings", "characters_adult", "appearance", "picture_prompt", "voice"];
const ASSET_V4_ONLY = ["alt", "rating", "credit", "license", "localizations"];
const SPEC_REF = "CHANGES_V4 §12";

/** Whether a text outside extensions (and outside scripts and variables, the applications' own forms) holds {{lang}}. */
function hasLangMacro(value: Json, key = ""): boolean {
  if (key === "extensions" || key === "scripts" || key === "variables") return false;
  if (typeof value === "string") return /\{\{lang\}\}/i.test(value);
  if (Array.isArray(value)) return value.some((v) => hasLangMacro(v));
  if (isObject(value)) return Object.entries(value).some(([k, v]) => hasLangMacro(v, k));
  return false;
}

class Down {
  readonly rec = new Recorder();
  readonly kept: JsonObject = {};
  readonly mode: "keep" | "drop";
  constructor(mode: "keep" | "drop") {
    this.mode = mode;
  }

  /** A value V3.1 has no place for, at its V4 pointer: kept (info) or dropped (loss). */
  noPlace(at: string, value: Json, what: string): void {
    if (this.mode === "keep") {
      this.kept[at] = clone(value);
      this.rec.add({ step: "down.kept", kind: "info", path: at, before: value, after: undefined, specRef: SPEC_REF,
        message: `${what} has no place in V3; it is kept in extensions.ccedit.v4.` });
    } else {
      this.rec.add({ step: "down.dropped", kind: "loss", path: at, before: value, after: undefined, specRef: SPEC_REF,
        message: `${what} has no place in V3 and was left out.` });
    }
  }

  fingerprint(at: string, value: Json): void {
    this.rec.add({ step: "down.fingerprints", kind: "info", path: at, before: value, after: undefined, specRef: SPEC_REF,
      message: "Fingerprints of the base text have no place in V3 and were left out." });
  }

  /** The book's own localizations and each entry's translations (card_v4.py:388-392); `at` points at the book. */
  book(book: JsonObject, at: string): void {
    if (Object.hasOwn(book, "localizations")) {
      this.noPlace(`${at}/localizations`, book.localizations!, "The lorebook's own localizations");
      delete book.localizations;
    }
    listed(book.entries).forEach((entry, i) => {
      if (!isObject(entry)) return;
      const here = `${at}/entries/${i}`;
      const ext = dictOf(entry.extensions);
      if (Object.hasOwn(ext, "localizations")) {
        this.noPlace(`${here}/extensions/localizations`, ext.localizations!, "An application's own extensions.localizations on a lorebook entry");
        delete ext.localizations;
      }
      entry.extensions = ext;
      if (!isObject(entry.localizations)) return;
      const out: JsonObject = {};
      for (const [tag, found] of Object.entries(entry.localizations)) {
        const loc = { ...dictOf(found) };
        const where = `${here}/localizations${pointer(tag)}`;
        if (Object.hasOwn(loc, "additional_keys")) {
          this.noPlace(`${where}/additional_keys`, loc.additional_keys!, "A translation's additional_keys");
          delete loc.additional_keys;
        }
        if (Object.hasOwn(loc, "base_hash")) {
          this.fingerprint(`${where}/base_hash`, loc.base_hash!);
          delete loc.base_hash;
        }
        out[tag] = loc;
      }
      delete entry.localizations;
      ext.localizations = out;
    });
  }

  /** Card locales for extensions.localizations.locales, their fingerprints left out. */
  locales(locales: JsonObject): JsonObject {
    const out: JsonObject = {};
    for (const [tag, found] of Object.entries(locales)) {
      if (isObject(found) && isObject(found.meta) && Object.hasOwn(found.meta, "base_hashes")) {
        const { base_hashes: hashes, ...meta } = found.meta;
        this.fingerprint(pointer("data", "localizations", tag, "meta", "base_hashes"), hashes!);
        const { meta: _m, ...rest } = found;
        out[tag] = Object.keys(meta).length ? { ...rest, meta } : rest;
      } else out[tag] = found;
    }
    return out;
  }

  /** extensions.ccedit.v4 on the holder, when anything was kept. */
  place(holder: JsonObject): void {
    if (!Object.keys(this.kept).length) return;
    const own = ownNamespace(holder);
    own.v4 = { ...dictOf(own.v4), ...this.kept };
  }
}

function card(doc: JsonObject, down: Down): JsonObject {
  const data = clone(dictOf(doc.data));
  const ext: JsonObject = (data.extensions = dictOf(data.extensions));
  const lang = hasLangMacro(data);

  // card_v4.py:366-369: on a V4 card these are an application's own data, not the fields of that name.
  for (const k of STANDARD_EXT) {
    if (!Object.hasOwn(ext, k)) continue;
    down.noPlace(pointer("data", "extensions", k), ext[k]!, `The application data extensions.${k}`);
    delete ext[k];
  }
  const home: JsonObject = {};
  if (typeof data.language === "string") {
    home.language = data.language;
    delete data.language;
  }
  if (isObject(data.localizations)) {
    home.locales = down.locales(data.localizations);
    delete data.localizations;
  }
  if (Object.keys(home).length) ext.localizations = home;
  for (const key of V4_STANDARD) {
    if (data[key] === undefined || data[key] === null) continue;
    ext[key] = data[key]!;
    delete data[key];
  }

  // The older forms 3.1 keeps beside its keys: the nsfw tag for an adult rating, the point-of-view tags.
  if (Array.isArray(data.tags)) {
    const tags = data.tags;
    const low = new Set(tags.map((t) => (typeof t === "string" ? t.trim().toLowerCase() : "")));
    const added = [...(ext.rating === "adult" ? ["nsfw"] : []), ...povTags(ext.user_pov)].filter((t) => !low.has(t));
    if (added.length) {
      data.tags = [...tags, ...added];
      down.rec.add({ step: "down.tags", kind: "info", path: "/data/tags", before: tags, after: data.tags, specRef: SPEC_REF,
        message: `Tags were added so a 3.1 reader sees the rating and who the card is written for: ${added.join(", ")}.` });
    }
  }

  const info: Json[] = [];
  listed(data.assets).forEach((asset, i) => {
    if (!isObject(asset)) return;
    const at = pointer("data", "assets", i);
    if (asset.type === "inline") {
      asset.type = "x-risu-asset";
      down.rec.add({ step: "down.assets", kind: "info", path: `${at}/type`, before: "inline", after: "x-risu-asset", specRef: SPEC_REF,
        message: "The asset type inline is written x-risu-asset, its name in V3." });
    }
    for (const k of ASSET_V4_ONLY) {
      if (!Object.hasOwn(asset, k)) continue;
      down.noPlace(`${at}/${k}`, asset[k]!, `An asset's ${k}`);
      delete asset[k];
    }
    const about: JsonObject = { type: asset.type ?? null, name: asset.name ?? null };
    let any = false;
    for (const k of ["lang", "variant_of"]) {
      if (typeof asset[k] !== "string") continue;
      about[k] = asset[k];
      delete asset[k];
      any = true;
    }
    if (any) info.push(about);
  });
  if (info.length) ext.asset_info = info;

  if (isObject(data.character_book)) down.book(data.character_book, "/data/character_book");

  if (Array.isArray(data.scripts) && data.scripts.length) {
    const forms: Json[] = [];
    data.scripts.forEach((script, i) => {
      const form = Array.isArray(ext.regex_scripts) || ext.regex_scripts === undefined ? stForm(script) : undefined;
      if (form) forms.push(form);
      else down.noPlace(pointer("data", "scripts", i), script, `Script ${i + 1}, which SillyTavern's form can't carry exactly,`);
    });
    if (forms.length) {
      ext.regex_scripts = [...listed(ext.regex_scripts), ...forms];
      down.rec.add({ step: "down.scripts", kind: "info", path: "/data/scripts", before: undefined, after: undefined, specRef: "App. F.3",
        message: `${forms.length} script${forms.length === 1 ? " was" : "s were"} written in SillyTavern's form (extensions.regex_scripts).` });
    }
    delete data.scripts;
  } else if (data.scripts !== undefined) {
    down.noPlace("/data/scripts", data.scripts, Array.isArray(data.scripts) ? "An empty scripts list" : "scripts");
    delete data.scripts;
  }

  if (isObject(data.variables) && !Object.keys(data.variables).length) {
    down.noPlace("/data/variables", data.variables, "An empty variables object");
    delete data.variables;
  } else if (data.variables !== undefined) {
    const vars = data.variables;
    const risu = ext.risuai;
    const room = (risu === undefined || isObject(risu)) && dictOf(risu).defaultVariables === undefined;
    const lines: string[] = [];
    if (isObject(vars) && room) {
      for (const [name, value] of Object.entries(vars)) {
        if (risuVariableFits(name, value)) lines.push(`${name}=${value}`);
        else down.noPlace(pointer("data", "variables", name), value, `The variable ${JSON.stringify(name)}, which RisuAI's form can't carry,`);
      }
      if (lines.length) {
        ext.risuai = { ...dictOf(risu), defaultVariables: lines.join("\n") };
        down.rec.add({ step: "down.variables", kind: "info", path: "/data/variables", before: undefined, after: undefined, specRef: "App. F.2",
          message: `${lines.length} variable${lines.length === 1 ? " was" : "s were"} written as RisuAI's defaultVariables.` });
      }
    } else down.noPlace("/data/variables", vars, "variables (extensions.risuai.defaultVariables is taken)");
    delete data.variables;
  }

  for (const k of CARD_V4_ONLY) {
    if (!Object.hasOwn(data, k)) continue;
    down.noPlace(pointer("data", k), data[k]!, k);
    delete data[k];
  }
  down.place(data);
  const v31 = lang || V31_KEYS.some((k) => Object.hasOwn(ext, k))
    || listed(dictOf(data.character_book).entries).some((e) => isObject(e) && Object.hasOwn(dictOf(e.extensions), "localizations"));
  return { spec: "chara_card_v3", spec_version: v31 ? "3.1" : "3.0", data };
}

function lorebook(doc: JsonObject, down: Down): JsonObject {
  const data = clone(dictOf(doc.data));
  data.extensions = dictOf(data.extensions);
  down.book(data, "/data");
  down.place(data);
  return { spec: "lorebook_v3", data };
}

/**
 * A V4 card or lorebook as V3 with 3.1's keys (CHANGES_V4 §12; card_v4.py v4_as_v3 at line 360, extended as phase 3
 * §2 says). What V3 has no place for is kept under extensions.ccedit.v4, keyed by its V4 pointer (info), or left out
 * (loss) with `v4Only: "drop"`. Fingerprints are always left out (info). extensions.ccedit (provenance, kept
 * originals) rides along unchanged. The document passed in is not changed. Never throws.
 */
export function v4AsV3(doc: JsonObject, kind: "card" | "lorebook", options: DownOptions = {}): DownResult {
  const down = new Down(options.v4Only ?? "keep");
  const out = kind === "lorebook" ? lorebook(doc, down) : card(doc, down);
  return { doc: out, changes: down.rec.changes };
}
```

`packages/core/src/index.ts` — replace the `freshEntryId` export line with these two lines:
```ts
export { freshEntryId } from "./lift/entry.ts";
export { v4AsV3, type DownOptions, type DownResult } from "./down/down.ts";
```

`fixtures/golden/DIFFERENCES.md` — append at the end of the file, after one empty line:
```md

## Down-conversion (`v4AsV3`, phase 3)

The second golden test compares `v4AsV3(liftJson(input, { appendixF: false }).doc, "card").doc` to `v4_as_v3`'s
`.v31.json`, after removing `ccedit` from every `extensions` object on the TS side. `v4_as_v3` is the form Annwyl's
importer reads, which keeps V4's fields in place for a later `/ccv4`; the TS export writes V3 for other applications
as CHANGES_V4 §12 advises. The test applies these differences to the Python output (`asTs` in
`packages/core/test/golden-down.test.ts`), and everything else must match exactly:

5. **`spec_version`.** Python always writes `"3.1"`. The TS writes `"3.0"` unless the card has one of 3.1's keys
   (`localizations`, `asset_info`, `narration`, `user_pov`, `rating`, `license`, or an entry's
   `extensions.localizations`) or `{{lang}}` in a text (CHANGES_V4 §12).
6. **`inline`.** Python leaves the V4 asset type; the TS writes `x-risu-asset`, the name V3 knows, on the asset and
   in its `asset_info` item.
7. **What V3 has no place for.** Python leaves `content_warnings`, `characters_adult`, `appearance`,
   `picture_prompt`, `voice`, an asset's `alt` / `rating` / `credit` / `license` / `localizations` and the
   lorebook's own `localizations` where they are, and renames a translation's `additional_keys` to
   `secondary_keys`. The TS moves each under `extensions.ccedit.v4`, keyed by its V4 pointer (or leaves it out with
   `v4Only: "drop"`): V3 does not restore an entry's `secondary_keys`, so a translation of them would describe
   nothing.
8. **Fingerprints.** Python keeps `meta.base_hashes` and `base_hash`; the TS leaves them out (an emptied `meta` with
   them).

Outside the corpus (no lifted V3 card has them), covered by `packages/core/test/down.test.ts`:

9. **A V4 card's own `extensions` keys named like 3.1's** (`rating`, `localizations`, …): Python moves them to
   `extensions.ccv4_extensions` (and Annwyl's `extensions.v4` with them); the TS keeps them under
   `extensions.ccedit.v4` like any other value V3 can't hold, so a later upgrade puts them back.
10. **Added tags.** `rating: "adult"` adds the `nsfw` tag and `user_pov` its point-of-view tags when missing;
    Python adds neither.
11. **`scripts` and `variables`.** Python leaves them in place; the TS writes each script SillyTavern's form carries
    exactly into `extensions.regex_scripts`, and each variable a `name=value` line can carry into
    `extensions.risuai.defaultVariables` (Appendix F); the rest go to `extensions.ccedit.v4`.
```

- [ ] **Step 4: Run them, expect PASS**

Run: `pnpm exec vitest run packages/core/test/down.test.ts packages/core/test/golden-down.test.ts && pnpm typecheck && pnpm test`
Expected: `Tests  36 passed (36)`, typecheck exit 0, the whole suite passes (the core purity test now also covers `down/`).

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/down packages/core/src/index.ts packages/core/test/down.test.ts packages/core/test/golden-down.test.ts fixtures/golden/DIFFERENCES.md
git commit -m "Down-convert V4 cards to V3.1 (v4AsV3) with golden parity"
```

### Task 1: `writeCard` targets (`v4`, `v4+v31`, `v31`) + round-trip properties

**Goal:** `writeCard` writes a card for a target (§3): PNG `ccv4` + `ccv3`, CHARX `card_v4.json` + `card.json`, or V3.1 only; never a `chara` chunk; the companion regenerated by `v4AsV3` on every write. And the lift reads a V3 file's `extensions.ccedit.v4` back into V4, so V4 → V3.1 (keep) → upgrade → V4 restores every V4 field (§8).

How the readers choose (checked, unchanged): `unpack` takes the first readable payload in the order `ccv4`, `ccv3`, `chara` (PNG) and `card_v4.json`, `card.json` (CHARX), so a `v4+v31` file reads as V4 and its companion is only an `info` "container" note. `isEarlierOutput` reads the chosen payload, so a pure `v31` output's provenance is found in its V3 payload (`v4AsV3` carries `extensions.ccedit.source`).

**Files:**
- Create: `packages/core/src/lift/kept-v4.ts` (`restoreKeptV4`: put `data.extensions.ccedit.v4` values back at their V4 pointers, kept scripts inserted at their indexes; a value whose place is gone or taken → `extensions.ccedit.original`, `loss`)
- Modify: `packages/core/src/lift/lift.ts` (call `restoreKeptV4` last, for every non-V4 source)
- Modify: `packages/core/src/write/write.ts` (full new file below: `Target`, `WriteCardOptions`, `defaultTarget`, `checkTarget`, `writeCard`; `writeV4` becomes `writeCard(…, { target: "v4" })` with the same bytes)
- Modify: `packages/core/src/index.ts` (export the new write names)
- Test: `packages/core/test/write-targets.test.ts`, `packages/core/test/kept-v4.test.ts`, `packages/core/test/roundtrip-v31.test.ts`

`checkTarget(kind, format, target)` is exported beside `writeCard` (see CONTRACT ISSUES): the CLI calls it in its planning pass so a `json` + `v4+v31` card fails before an output name is reserved.

**Acceptance Criteria:**
- [ ] `defaultTarget`: `png`, `charx` → `"v4+v31"`; `json` → `"v4"`
- [ ] PNG `v4+v31` has exactly the text chunks `ccv4`, `ccv3` (an old `chara` in the source picture is removed); PNG `v31` only `ccv3`; CHARX `v4+v31` has `card_v4.json` and `card.json`, `v31` only `card.json`; JSON `v31` is the V3 document; the companion equals `v4AsV3(written.doc, kind, { v4Only })` and carries the provenance
- [ ] `json` + `v4+v31` (card or lorebook) and a lorebook as `png` / `charx` throw `WriteError` `bad-format`; the JSON message names `v4` and `v31`; a lorebook `v31` is `lorebook_v3` JSON
- [ ] `Written.changes` holds the down-conversion's changes (`down.kept` info, `down.dropped` loss with `v4Only: "drop"`); `Written.doc` is the V4 document as written for every target; `writeV4` bytes are unchanged (existing `roundtrip.test.ts`, `write.test.ts` pass)
- [ ] Properties (fast-check): V4 → `v31` JSON (keep) → `liftJson` gives back the V4 card (ignoring only the tags added for 3.1 readers and the `regex_scripts` / `risuai` forms left in `extensions`) with no `loss`; `v4+v31` PNG and CHARX read back as V4 equal to `written.doc` with only `info` changes, and their `ccv3` / `card.json` equals `v4AsV3(written.doc)`; validating a `v31` output read as V4 finds no error the V4 card didn't have

**Verify:** `pnpm exec vitest run packages/core/test/write-targets.test.ts packages/core/test/kept-v4.test.ts packages/core/test/roundtrip-v31.test.ts` → `Tests  21 passed (21)`; `pnpm typecheck` → exit 0; `pnpm test` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/core/test/write-targets.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { unzipSync } from "fflate";
import {
  defaultTarget, liftFile, liftJson, readChunks, readText, unpack, v4AsV3, writeCard, writeV4, WriteError,
  type JsonObject, type Target,
} from "../src/index.ts";
import { makePng } from "./helpers/png.ts";

const decoder = new TextDecoder();
const v4 = liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: {
  name: "Kaylee", appearance: "tall", rating: "adult", content_warnings: ["violence"],
  assets: [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }],
} }).doc;
const provenance = { sha256: "ab", fileName: "kaylee.png", form: "v4" as const, converter: "0.1.0" };
const image = makePng();
const keywords = (bytes: Uint8Array) => readChunks(bytes).flatMap((c) => readText(c)?.keyword ?? []);
const chunkJson = (bytes: Uint8Array, keyword: string): unknown => {
  const found = readChunks(bytes).map(readText).find((t) => t?.keyword === keyword);
  return JSON.parse(decoder.decode(Uint8Array.fromBase64(found!.text)));
};
const zipFiles = (bytes: Uint8Array) => unzipSync(bytes);

test("defaultTarget: PNG and CHARX carry the V3.1 companion, JSON is V4", () => {
  expect(defaultTarget("png")).toBe("v4+v31");
  expect(defaultTarget("charx")).toBe("v4+v31");
  expect(defaultTarget("json")).toBe("v4");
});

describe("png", () => {
  test("v4+v31: a ccv4 and a ccv3 chunk, never chara; the ccv3 card is v4AsV3 of the V4 card as written", () => {
    const written = writeCard(v4, { image, assets: {} }, "png", { target: "v4+v31", provenance });
    expect(keywords(written.bytes)).toEqual(["ccv4", "ccv3"]);
    expect(chunkJson(written.bytes, "ccv4")).toEqual(written.doc);
    const v3 = chunkJson(written.bytes, "ccv3") as JsonObject;
    expect(v3).toEqual(v4AsV3(written.doc, "card").doc);
    expect(((v3.data as JsonObject).extensions as JsonObject).ccedit).toMatchObject({ source: provenance, v4: { "/data/appearance": "tall" } });
    expect(written.changes.filter((c) => c.step === "down.kept").map((c) => c.path)).toEqual(["/data/content_warnings", "/data/appearance"]);
  });

  test("v4+v31 reads back as the V4 card, with no loss", () => {
    const written = writeCard(v4, { image, assets: {} }, "png", { target: "v4+v31" });
    const again = liftFile(written.bytes, "k.png");
    expect(again.report.form).toBe("v4");
    expect(again.doc).toEqual(written.doc);
    expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
  });

  test("v31: a ccv3 chunk only", () => {
    const written = writeCard(v4, { image, assets: {} }, "png", { target: "v31" });
    expect(keywords(written.bytes)).toEqual(["ccv3"]);
    expect(unpack(written.bytes).chosen.location).toEqual({ kind: "png-chunk", keyword: "ccv3" });
  });

  test("a source picture's old card chunks are replaced, chara included", () => {
    const old = makePng([{ type: "tEXt", data: new TextEncoder().encode("chara\0e30=") }]);
    expect(keywords(writeCard(v4, { image: old, assets: {} }, "png", { target: "v4+v31" }).bytes)).toEqual(["ccv4", "ccv3"]);
  });
});

describe("charx", () => {
  test("v4+v31: card_v4.json and card.json", () => {
    const written = writeCard(v4, { image, assets: {} }, "charx", { target: "v4+v31" });
    const files = zipFiles(written.bytes);
    expect(Object.keys(files).sort()).toEqual(["assets/icon/images/main.png", "card.json", "card_v4.json"]);
    expect(JSON.parse(decoder.decode(files["card_v4.json"]))).toEqual(written.doc);
    expect(JSON.parse(decoder.decode(files["card.json"]))).toEqual(v4AsV3(written.doc, "card").doc);
    expect(liftFile(written.bytes, "k.charx").doc).toEqual(written.doc);
  });

  test("v31: card.json only", () => {
    const files = zipFiles(writeCard(v4, { image, assets: {} }, "charx", { target: "v31" }).bytes);
    expect(Object.keys(files).sort()).toEqual(["assets/icon/images/main.png", "card.json"]);
  });
});

describe("json", () => {
  test("v31 is the V3 document; v4 is writeV4", () => {
    const written = writeCard(v4, { assets: {} }, "json", { target: "v31", v4Only: "drop" });
    const v3 = JSON.parse(decoder.decode(written.bytes)) as JsonObject;
    expect(v3).toEqual(v4AsV3(written.doc, "card", { v4Only: "drop" }).doc);
    expect(v3.spec).toBe("chara_card_v3");
    expect(written.changes.filter((c) => c.kind === "loss").map((c) => c.path)).toEqual(["/data/content_warnings", "/data/appearance"]);
    expect(writeCard(v4, { assets: {} }, "json", { target: "v4" }).bytes).toEqual(writeV4(v4, { assets: {} }, "json").bytes);
  });

  test("v4+v31 is refused, pointing to v4 and v31", () => {
    const attempt = () => writeCard(v4, { assets: {} }, "json", { target: "v4+v31" });
    expect(attempt).toThrow(WriteError);
    expect(attempt).toThrow(/v4 or v31/);
    try {
      attempt();
    } catch (e) {
      expect((e as WriteError).code).toBe("bad-format");
    }
  });
});

describe("lorebooks", () => {
  const book = liftJson({ spec: "lorebook_v4", spec_version: "4.0", data: { name: "B", localizations: { fr: { name: "L" } }, entries: [] } }).doc;

  test("v31 writes a V3 lorebook JSON; v4 a V4 one", () => {
    const v3 = JSON.parse(decoder.decode(writeCard(book, { assets: {} }, "json", { target: "v31" }).bytes)) as JsonObject;
    expect(v3.spec).toBe("lorebook_v3");
    expect(liftJson(v3).doc).toEqual(book);
    expect(JSON.parse(decoder.decode(writeCard(book, { assets: {} }, "json", { target: "v4" }).bytes)).spec).toBe("lorebook_v4");
  });

  test.each<[Target, "png" | "charx" | "json"]>([["v4+v31", "json"], ["v31", "png"], ["v4", "charx"]])("%s as %s is refused", (target, format) => {
    expect(() => writeCard(book, { image, assets: {} }, format, { target })).toThrow(WriteError);
  });
});
```

`packages/core/test/kept-v4.test.ts`:
```ts
import { expect, test } from "vitest";
import { liftJson, type JsonObject } from "../src/index.ts";

const v3 = (data: JsonObject): JsonObject => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "A", ...data } });
const dataOf = (doc: JsonObject) => doc.data as JsonObject;

test("a V3 card's extensions.ccedit.v4 goes back to its V4 pointers, and the map is removed", () => {
  const { doc, report } = liftJson(v3({
    assets: [{ type: "icon", uri: "ccdefault:", name: "main", ext: "png" }],
    extensions: { ccedit: { v4: { "/data/appearance": "tall", "/data/assets/0/alt": "a face", "/data/variables/hp": "10", "/data/extensions/rating": "theirs" } } },
  }));
  const data = dataOf(doc);
  expect(data.appearance).toBe("tall");
  expect((data.assets as JsonObject[])[0]!.alt).toBe("a face");
  expect(data.variables).toEqual({ hp: "10" });
  expect(data.extensions).toEqual({ rating: "theirs" });
  expect(report.changes.filter((c) => c.step === "kept-v4").map((c) => [c.kind, c.path])).toEqual([
    ["mechanical", "/data/appearance"], ["mechanical", "/data/assets/0/alt"], ["mechanical", "/data/extensions/rating"], ["mechanical", "/data/variables/hp"],
  ]);
});

test("kept scripts go back at their indexes, between the ones Appendix F read", () => {
  const s = (n: number) => ({ find: `/s${n}/`, replace: "x", targets: ["translation"], mode: "display" });
  const { doc } = liftJson(v3({ extensions: {
    regex_scripts: [{ scriptName: "one", findRegex: "/s1/", replaceString: "x", placement: [2] }],
    ccedit: { v4: { "/data/scripts/2": s(2), "/data/scripts/0": s(0) } },
  } }));
  expect((dataOf(doc).scripts as JsonObject[]).map((x) => x.find)).toEqual(["/s0/", "/s1/", "/s2/"]);
});

test("a value whose place is gone or taken is kept in extensions.ccedit.original as a loss", () => {
  const { doc, report } = liftJson(v3({ description: "edited", extensions: { ccedit: { v4: { "/data/assets/3/alt": "x", "/data/description": "old" } } } }));
  expect(dataOf(doc).description).toBe("edited");
  expect((dataOf(doc).extensions as JsonObject).ccedit).toEqual({ original: {
    "/data/extensions/ccedit/v4/~1data~1assets~13~1alt": "x", "/data/extensions/ccedit/v4/~1data~1description": "old",
  } });
  expect(report.changes.filter((c) => c.step === "kept-v4").map((c) => c.kind)).toEqual(["loss", "loss"]);
});

test("a V4 card's extensions.ccedit.v4 is left alone", () => {
  const { doc } = liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: { name: "A", extensions: { ccedit: { v4: { "/data/appearance": "x" } } } } });
  expect(dataOf(doc).appearance).toBeUndefined();
});
```

`packages/core/test/roundtrip-v31.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { unzipSync } from "fflate";
import {
  liftFile, liftJson, readChunks, readText, v4AsV3, validate, writeCard, type Json, type JsonObject, type OutputFormat,
} from "../src/index.ts";
import { makePng } from "./helpers/png.ts";

// Texts without <BOT>/<CHAR>/<USER> (the lift rewrites those), tags without nsfw and point-of-view tags (a 3.1
// reader reads those as a rating and a user_pov), and no fingerprints (V3 has no place for them; dropped by design).
const text = fc.stringMatching(/^[a-z ]{0,6}$/);
// A V3 entry's leading blank lines are not content (card_v4.py v4_entry), so entry texts start with a letter.
const content = fc.stringMatching(/^(?:[a-z][a-z ]{0,5})?$/);
const word = fc.stringMatching(/^[a-z]{1,5}$/).filter((w) => w !== "nsfw");
const maybe = <T>(arb: fc.Arbitrary<T>) => fc.option(arb, { nil: undefined });
const defined = (o: Record<string, unknown>): JsonObject =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as JsonObject;

const script = fc.record({
  name: maybe(text),
  find: fc.constantFrom("/a/g", "/b(c)/", "/x/i"),
  replace: fc.constantFrom("y", "[$&]", "$1", "$$", "$`", "$&1"),
  targets: fc.constantFrom(["user_input"], ["ai_output", "lorebook"], ["translation"], ["reasoning"]),
  mode: fc.constantFrom("save", "display", "prompt"),
  enabled: maybe(fc.constant(false)),
  lang: maybe(fc.constant("fr")),
}).map(defined);
const asset = fc.record({
  type: fc.constantFrom("icon", "inline", "emotion"),
  uri: fc.constant("ccdefault:"),
  name: word,
  ext: fc.constant("png"),
  lang: maybe(fc.constant("fr")),
  variant_of: maybe(word),
  alt: maybe(text),
  rating: maybe(fc.constantFrom("general", "adult")),
  credit: maybe(text),
  license: maybe(fc.constant({ id: "CC0-1.0" })),
}).map(defined);
const entry = (i: number) => fc.record({
  id: fc.constant(`e${i}`),
  keys: fc.array(word, { maxLength: 2 }),
  content,
  localizations: maybe(fc.record({ fr: fc.record({ content, additional_keys: maybe(fc.array(word, { maxLength: 2 })) }).map(defined) })),
}).map(defined);
const cardArb = fc.record({
  name: text,
  description: text,
  tags: fc.uniqueArray(word, { maxLength: 3 }),
  alternate_greetings: fc.array(text, { maxLength: 2 }),
  rating: maybe(fc.constantFrom("general", "mature", "adult")),
  user_pov: maybe(fc.record({ genders: fc.subarray(["female", "male", "nonbinary"]) })),
  narration: maybe(fc.record({ person: fc.constantFrom("second", "third") })),
  license: maybe(fc.constant({ id: "CC-BY-4.0" })),
  depth_prompt: maybe(fc.record({ prompt: text, depth: fc.nat(5) })),
  talkativeness: maybe(fc.double({ min: 0, max: 1, noNaN: true })),
  content_warnings: maybe(fc.uniqueArray(fc.constantFrom("violence", "x_custom"), { maxLength: 2 })),
  characters_adult: maybe(fc.boolean()),
  appearance: maybe(text),
  picture_prompt: maybe(fc.record({ positive: text })),
  voice: maybe(fc.record({ gender: fc.constantFrom("female", "male") })),
  language: maybe(fc.constantFrom("en", "de-AT")),
  localizations: maybe(fc.record({ fr: fc.record({ description: text, alternate_greetings: maybe(fc.array(text, { maxLength: 2 })) }).map(defined) })),
  assets: maybe(fc.uniqueArray(asset, { maxLength: 3, selector: (a) => `${String(a.type)}/${String(a.name)}` })),
  scripts: maybe(fc.array(script, { maxLength: 4 })),
  variables: maybe(fc.dictionary(fc.stringMatching(/^[a-z]{1,3}=?$/), fc.stringMatching(/^[a-z]{0,3}$/), { maxKeys: 3 })),
  book: maybe(fc.record({
    name: maybe(text),
    localizations: maybe(fc.constant({ fr: { name: "livre" } })),
    entries: fc.integer({ min: 0, max: 3 }).chain((n) => fc.tuple(...Array.from({ length: n }, (_, i) => entry(i)))),
  }).map(defined)),
  extensions: fc.record({ other: maybe(fc.integer()), rating: maybe(fc.constant("their own")) }).map(defined),
}).map(({ book, ...data }) => liftJson({ spec: "chara_card_v4", spec_version: "4.0", data: defined({ ...data, character_book: book }) }).doc);

const POV = new Set(["female pov", "male pov", "any pov", "nsfw"]);
/** The V4 card as the round trip must give it back: what V3 makes of extensions (regex_scripts, risuai) and the
 * tags 3.1 needs (nsfw, point-of-view) aside. */
function comparable(doc: JsonObject): JsonObject {
  const data = { ...(doc.data as JsonObject) };
  const { regex_scripts: _r, risuai: _x, ccedit: _c, ...ext } = data.extensions as JsonObject;
  data.extensions = ext;
  data.tags = (data.tags as string[]).filter((t) => !POV.has(t));
  return { ...doc, data };
}
const json = (bytes: Uint8Array): Json => JSON.parse(new TextDecoder().decode(bytes));

describe("V4 → V3.1 (keep) → upgrade → V4", () => {
  test("restores every V4 field", () => {
    fc.assert(fc.property(cardArb, (v4) => {
      const v3 = json(writeCard(v4, { assets: {} }, "json", { target: "v31" }).bytes);
      const back = liftJson(v3);
      expect(comparable(back.doc)).toEqual(comparable(v4));
      expect(back.report.changes.filter((c) => c.kind === "loss")).toEqual([]);
      // the tags put in for 3.1 readers are only ones the card's rating and user_pov give
      const added = ((back.doc.data as JsonObject).tags as string[]).filter((t) => !((v4.data as JsonObject).tags as string[]).includes(t));
      expect(added.every((t) => POV.has(t))).toBe(true);
    }), { numRuns: 300 });
  });

  test("validating a v31 output read as V4 finds no error the V4 card didn't have", () => {
    fc.assert(fc.property(cardArb, fc.constantFrom<"keep" | "drop">("keep", "drop"), (v4, v4Only) => {
      const v3 = json(writeCard(v4, { assets: {} }, "json", { target: "v31", v4Only }).bytes);
      const errors = (doc: JsonObject) => validate(doc, "card").filter((d) => d.severity === "error").map((d) => `${d.rule} ${d.path}`);
      const back = liftJson(v3).doc;
      expect(errors(back).filter((e) => !errors(v4).includes(e))).toEqual([]);
    }), { numRuns: 100 });
  });
});

describe("v4+v31 reads back as V4 with no loss; the companion is v4AsV3 of the card", () => {
  const FORMATS: OutputFormat[] = ["png", "charx"];
  for (const format of FORMATS) {
    test(format, () => {
      fc.assert(fc.property(cardArb, (v4) => {
        const written = writeCard(v4, { image: makePng(), assets: {} }, format, { target: "v4+v31" });
        const again = liftFile(written.bytes, `x.${format}`);
        expect(again.report.form).toBe("v4");
        expect(again.doc).toEqual(written.doc);
        expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
        const companion = format === "png"
          ? json(Uint8Array.fromBase64(readChunks(written.bytes).map(readText).find((t) => t?.keyword === "ccv3")!.text))
          : json(unzipSync(written.bytes)["card.json"]!);
        expect(companion).toEqual(v4AsV3(written.doc, "card").doc);
      }), { numRuns: 50 });
    });
  }
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm exec vitest run packages/core/test/write-targets.test.ts packages/core/test/kept-v4.test.ts packages/core/test/roundtrip-v31.test.ts`
Expected: FAIL — `writeCard` / `defaultTarget` are not exported; the kept-v4 tests find `appearance` undefined (nothing restores `extensions.ccedit.v4` yet).

- [ ] **Step 3: Implement**

`packages/core/src/lift/kept-v4.ts`:
```ts
import { deepEqual, isObject, type Json, type JsonObject } from "../json.ts";
import { getAt, parsePointer, pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";

/** Containers made as lists when a kept value's container is missing (any other is made as an object). */
const ARRAYS = new Set(["scripts"]);

/** Pointers in document order: array indexes compared as numbers, so kept script 1 goes in before kept script 3. */
function byPlace(a: string, b: string): number {
  const x = parsePointer(a);
  const y = parsePointer(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    if (x[i] === y[i]) continue;
    const m = Number(x[i]);
    const n = Number(y[i]);
    return /^\d+$/.test(x[i]!) && /^\d+$/.test(y[i]!) ? m - n : x[i]! < y[i]! ? -1 : 1;
  }
  return x.length - y.length;
}

/** Put `value` at `at` (a V4 pointer into `doc`), making its container when only that is missing.
 * An array item is inserted at its index. "same": the value is already there. */
function place(doc: JsonObject, at: string, value: Json): "placed" | "same" | "no" {
  const segs = parsePointer(at);
  if (segs[0] !== "data" || segs.length < 2) return "no";
  const last = segs.pop()!;
  let parent: Json = doc;
  for (const [i, seg] of segs.entries()) {
    const next: Json | undefined = Array.isArray(parent) ? parent[Number(seg)] : isObject(parent) ? (Object.hasOwn(parent, seg) ? parent[seg] : undefined) : undefined;
    if (next !== undefined) {
      parent = next;
      continue;
    }
    // Only the value's own container is made (a card whose variables or scripts all had to be kept has none).
    if (!isObject(parent) || seg === "__proto__" || i !== segs.length - 1) return "no";
    const made: Json = ARRAYS.has(seg) ? [] : {};
    parent[seg] = made;
    parent = made;
  }
  if (Array.isArray(parent)) {
    const index = Number(last);
    if (!/^\d+$/.test(last) || index > parent.length) return "no";
    parent.splice(index, 0, value);
    return "placed";
  }
  if (!isObject(parent) || last === "__proto__") return "no";
  if (Object.hasOwn(parent, last)) return deepEqual(parent[last], value) ? "same" : "no";
  parent[last] = value;
  return "placed";
}

/**
 * The values a V3 export kept under `data.extensions.ccedit.v4` (by V4 pointer; down/down.ts) put back into the
 * lifted document, and the map removed. A value that can't go back (its place is gone, or a V3 application wrote
 * something else there) is kept in extensions.ccedit.original as a loss. `kind` decides the key base of that map.
 */
export function restoreKeptV4(doc: JsonObject, kind: "card" | "lorebook", rec: Recorder): void {
  const data = doc.data;
  if (!isObject(data) || !isObject(data.extensions)) return;
  const own = data.extensions.ccedit;
  if (!isObject(own) || !Object.hasOwn(own, "v4")) return;
  const kept = own.v4!;
  delete own.v4;
  if (!Object.keys(own).length) delete data.extensions.ccedit;
  const base = `${kind === "card" ? "/data" : ""}${pointer("extensions", "ccedit", "v4")}`;
  if (!isObject(kept)) {
    keepOriginal(data, base, kept);
    rec.add({ step: "kept-v4", kind: "loss", path: "/data/extensions/ccedit/v4", before: kept, after: undefined, specRef: "§4.3",
      message: "extensions.ccedit.v4 wasn't an object; it is kept in extensions.ccedit.original." });
    return;
  }
  for (const at of Object.keys(kept).sort(byPlace)) {
    const value = kept[at]!;
    const done = place(doc, at, structuredClone(value));
    if (done === "no") {
      keepOriginal(data, `${base}${pointer(at)}`, value);
      rec.add({ step: "kept-v4", kind: "loss", path: at, before: value, after: getAt(doc, at),
        specRef: "§4.3", message: "A value a V3 export kept for V4 has no place to go back to (or something else is there now); it is kept in extensions.ccedit.original." });
    } else if (done === "placed") {
      rec.add({ step: "kept-v4", kind: "mechanical", path: at, before: undefined, after: value, specRef: "CHANGES_V4 §12",
        message: "A value V3 has no place for came back from extensions.ccedit.v4, where the V3 export kept it." });
    }
  }
}
```

`packages/core/src/lift/lift.ts` — replace the `tidyOwnNamespaces` import line with these two lines:
```ts
import { tidyOwnNamespaces } from "./namespace.ts";
import { restoreKeptV4 } from "./kept-v4.ts";
```
and call it last in `liftJson`, replacing:
```ts
  if (options.appendixF !== false && detected.kind === "card" && detected.form !== "v4") {
    applyAppendixFCard(doc.data as JsonObject, rec);
  }
  return {
```
with:
```ts
  if (options.appendixF !== false && detected.kind === "card" && detected.form !== "v4") {
    applyAppendixFCard(doc.data as JsonObject, rec);
  }
  // Last, so kept scripts go back between the ones Appendix F read from SillyTavern's form.
  if (detected.form !== "v4" && detected.form !== "lorebook-v4") restoreKeptV4(doc, detected.kind, rec);
  return {
```

`packages/core/src/write/write.ts` (full new file; everything above `export type Target` is unchanged apart from the `v4AsV3` import):
```ts
import { zipSync } from "fflate";
import { clone, isObject, type JsonObject } from "../json.ts";
import type { Binaries, Change, SourceForm } from "../model.ts";
import { Recorder, ownNamespace } from "../recorder.ts";
import { WriteError } from "../errors.ts";
import { isPng, readChunks, readText, textChunk, writeChunks } from "../container/png.ts";
import { mediaType } from "../assets.ts";
import { v4AsV3 } from "../down/down.ts";

export type OutputFormat = "json" | "png" | "charx";

export interface Provenance {
  sha256: string;
  fileName: string;
  form: SourceForm;
  converter: string;
}

export interface WriteOptions {
  provenance?: Provenance;
}

export interface Written {
  bytes: Uint8Array;
  /** The document as written (after provenance and asset rewrites). */
  doc: JsonObject;
  changes: Change[];
}

const encoder = new TextEncoder();
const CARD_CHUNKS = new Set(["ccv4", "ccv3", "chara"]);
const ICON_PATH = "assets/icon/images/main.png";
const EMBEDDED = "embeded://";
/** Archive entries that belong to the writer, not to assets (a V3-only reader would load card.json). */
const RESERVED = new Set(["card.json", "card_v4.json"]);

/** The object assets with their index in the raw `data.assets` array (change paths point at that index). */
const assetsOf = (doc: JsonObject): { asset: JsonObject; index: number }[] => {
  const data = doc.data;
  if (!isObject(data) || !Array.isArray(data.assets)) return [];
  const out: { asset: JsonObject; index: number }[] = [];
  data.assets.forEach((asset, index) => {
    if (isObject(asset)) out.push({ asset, index });
  });
  return out;
};

const missingFile = (name: unknown, uri: string, path: string): Omit<Change, "id"> => ({
  step: "write.assets", kind: "loss", path, before: uri, after: uri, specRef: "§7.2",
  message: `The file for asset ${JSON.stringify(name)} is missing, so its URI was left as it was.`,
});

function withProvenance(doc: JsonObject, provenance: Provenance): void {
  if (!isObject(doc.data)) doc.data = {};
  ownNamespace(doc.data as JsonObject).source = { ...provenance };
}

/** Binary keys the output carries: asset URIs, and IMAGE for the source picture. */
type Carried = Set<string>;
const IMAGE = "image";

/** A loss for every binary the chosen format has no place for (spec: nothing lost silently). The path names the
 * binary: its asset URI as `Binaries.assets` keys it, or "image" for the source picture. */
function leftOut(binaries: Binaries, carried: Carried, format: OutputFormat, rec: Recorder): void {
  const all: [string, Uint8Array][] = [...(binaries.image ? [[IMAGE, binaries.image] as [string, Uint8Array]] : []), ...Object.entries(binaries.assets)];
  for (const [key, file] of all) {
    if (carried.has(key)) continue;
    rec.add({ step: "write.binaries", kind: "loss", path: key, before: key, after: undefined, specRef: "§4.2, §7.2",
      message: key === IMAGE
        ? `The source picture (${file.length} bytes) has no place in ${format} output and was left out; the original file still has it.`
        : `The file ${key} (${file.length} bytes) has no place in ${format} output${key.startsWith(EMBEDDED) ? " (no asset refers to it)" : ""} and was left out; the original file still has it.` });
  }
}

/** JSON and PNG can't hold files, so embedded assets travel as data: URIs (§4.2, §7.2). */
function inlineAssets(doc: JsonObject, binaries: Binaries, rec: Recorder, carried: Carried): void {
  assetsOf(doc).forEach(({ asset, index: i }) => {
    if (typeof asset.uri !== "string" || !asset.uri.startsWith(EMBEDDED)) return;
    const file = binaries.assets[asset.uri];
    const path = `/data/assets/${i}/uri`;
    if (!file) {
      rec.add(missingFile(asset.name, asset.uri, path));
      return;
    }
    carried.add(asset.uri);
    const uri = `data:${mediaType(asset.ext)};base64,${file.toBase64()}`;
    rec.add({ step: "write.assets", kind: "info", path, before: asset.uri, after: "data:…", specRef: "§7.2",
      message: `Asset ${JSON.stringify(asset.name)} is written as a data: URI, since this format can't hold files.` });
    asset.uri = uri;
  });
}

function pngImage(doc: JsonObject, binaries: Binaries, rec: Recorder, carried: Carried): Uint8Array {
  if (binaries.image) {
    carried.add(IMAGE);
    return binaries.image;
  }
  const icon = assetsOf(doc).find(({ asset: a }) => a.type === "icon" && a.name === "main" && typeof a.uri === "string" && a.uri.startsWith(EMBEDDED))?.asset;
  const file = icon ? binaries.assets[icon.uri as string] : undefined;
  if (!icon || !file || !isPng(file)) {
    throw new WriteError("no-image", "PNG output needs a picture: the card has none, and its main icon isn't an embedded PNG.");
  }
  rec.add({ step: "write.image", kind: "info", path: "/data/assets", before: icon.uri as string, after: "ccdefault:", specRef: "§4.2, §7.2",
    message: "The card's main icon became the picture, and its asset now points at it (ccdefault:)." });
  carried.add(icon.uri as string);
  icon.uri = "ccdefault:";
  return file;
}

/** Asset URIs from a lifted card are untrusted: refuse any name a zip extractor could take outside its folder. */
function archivePath(uri: string): string {
  const path = uri.slice(EMBEDDED.length);
  const segments = path.split("/");
  if (path.includes("\\") || RESERVED.has(path.toLowerCase()) || segments.some((s) => s === "" || s === "." || s === "..")) {
    throw new WriteError("bad-path", `The asset ${JSON.stringify(uri)} has a path that is absolute or leaves the archive, so the CHARX can't hold it.`);
  }
  return path;
}

export type Target = "v4" | "v4+v31" | "v31";

export interface WriteCardOptions extends WriteOptions {
  /** v4: the V4 card; v4+v31: the V4 card and a V3.1 companion (PNG, CHARX); v31: V3.1 only. */
  target: Target;
  /** For v4+v31 and v31: what V3.1 has no place for is kept under extensions.ccedit.v4 (default) or dropped. */
  v4Only?: "keep" | "drop";
}

/** The target an output format gets when none is chosen (phase 3 §3): PNG and CHARX carry the V3.1 companion. */
export function defaultTarget(format: OutputFormat): Target {
  return format === "json" ? "v4" : "v4+v31";
}

/** Throws WriteError "bad-format" when `kind` can't be written as `format` with `target`: a lorebook is JSON only,
 * and JSON has no companion form. */
export function checkTarget(kind: "card" | "lorebook", format: OutputFormat, target: Target): void {
  if (kind === "lorebook" && format !== "json") throw new WriteError("bad-format", "A lorebook is written as JSON only.");
  if (format === "json" && target === "v4+v31") {
    throw new WriteError("bad-format", "JSON has no companion form: write the target v4 or v31 instead of v4+v31.");
  }
}

/** The V4 document with provenance and its assets laid out for the format, and the files the container holds. */
function layout(source: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteOptions, rec: Recorder): { doc: JsonObject; image?: Uint8Array; files?: Record<string, Uint8Array> } {
  const doc = clone(source);
  if (options.provenance) withProvenance(doc, options.provenance);
  const carried: Carried = new Set();

  if (format === "json") {
    inlineAssets(doc, binaries, rec, carried);
    leftOut(binaries, carried, format, rec);
    return { doc };
  }

  if (format === "png") {
    const image = pngImage(doc, binaries, rec, carried);
    inlineAssets(doc, binaries, rec, carried);
    leftOut(binaries, carried, format, rec);
    return { doc, image };
  }

  const files: Record<string, Uint8Array> = {};
  for (const [uri, file] of Object.entries(binaries.assets)) {
    if (!uri.startsWith(EMBEDDED)) continue;
    files[archivePath(uri)] = file;
    carried.add(uri);
  }
  for (const { asset, index } of assetsOf(doc)) {
    if (typeof asset.uri === "string" && asset.uri.startsWith(EMBEDDED) && !binaries.assets[asset.uri]) {
      rec.add(missingFile(asset.name, asset.uri, `/data/assets/${index}/uri`));
    }
  }
  const found = assetsOf(doc).find(({ asset }) => asset.uri === "ccdefault:");
  const icon = found?.asset;
  if (found && !binaries.image) {
    rec.add({ step: "write.image", kind: "loss", path: `/data/assets/${found.index}/uri`, before: "ccdefault:", after: "ccdefault:", specRef: "§4.3",
      message: "The default icon has no picture to take from, so its URI points at nothing." });
  }
  if (icon && binaries.image && !files[ICON_PATH]) {
    files[ICON_PATH] = binaries.image;
    carried.add(IMAGE);
    icon.uri = `${EMBEDDED}${ICON_PATH}`;
    rec.add({ step: "write.image", kind: "info", path: "/data/assets", before: "ccdefault:", after: icon.uri, specRef: "§4.3",
      message: "CHARX has no picture of its own, so the default icon was written as a file of the archive." });
  }
  leftOut(binaries, carried, format, rec);
  return { doc, files };
}

const pretty = (doc: JsonObject): Uint8Array => encoder.encode(`${JSON.stringify(doc, null, 2)}\n`);

/**
 * Bytes of a card (json, png, charx) or a lorebook (json) for a target (phase 3 §3). The V3.1 document is made
 * from the V4 one as written (provenance, asset rewrites) by v4AsV3 on every call, never copied from a source file;
 * its changes are part of `changes`. No `chara` chunk is ever written. `doc` is the V4 document as written, for
 * every target. The document passed in is not changed.
 */
export function writeCard(source: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteCardOptions): Written {
  const kind = source.spec === "lorebook_v4" ? "lorebook" : "card";
  checkTarget(kind, format, options.target);
  const rec = new Recorder();
  const { doc, image, files } = layout(source, binaries, format, options, rec);
  const v4 = options.target !== "v31";
  const down = options.target === "v4" ? undefined : v4AsV3(doc, kind, { v4Only: options.v4Only ?? "keep" });
  const changes = [...rec.changes, ...(down?.changes ?? [])];

  if (format === "json") return { bytes: pretty(down && !v4 ? down.doc : doc), doc, changes };

  if (format === "png") {
    const chunks = readChunks(image!).filter((c) => !CARD_CHUNKS.has(readText(c)?.keyword ?? ""));
    const cards = [
      ...(v4 ? [textChunk("ccv4", encoder.encode(JSON.stringify(doc)).toBase64())] : []),
      ...(down ? [textChunk("ccv3", encoder.encode(JSON.stringify(down.doc)).toBase64())] : []),
    ];
    const end = chunks.findIndex((c) => c.type === "IEND");
    chunks.splice(end < 0 ? chunks.length : end, 0, ...cards);
    return { bytes: writeChunks(chunks), doc, changes };
  }

  const archive = { ...files! };
  if (v4) archive["card_v4.json"] = pretty(doc);
  if (down) archive["card.json"] = pretty(down.doc);
  return { bytes: zipSync(archive), doc, changes };
}

/** Bytes of a V4 card (json, png, charx) or a V4 lorebook (json): writeCard with the target v4. */
export function writeV4(source: JsonObject, binaries: Binaries, format: OutputFormat, options: WriteOptions = {}): Written {
  return writeCard(source, binaries, format, { ...options, target: "v4" });
}
```

`packages/core/src/index.ts` — replace:
```ts
export { writeV4, type OutputFormat, type Provenance, type Written, type WriteOptions } from "./write/write.ts";
```
with:
```ts
export {
  checkTarget, defaultTarget, writeCard, writeV4,
  type OutputFormat, type Provenance, type Target, type WriteCardOptions, type Written, type WriteOptions,
} from "./write/write.ts";
```

- [ ] **Step 4: Run them, expect PASS**

Run: `pnpm exec vitest run packages/core/test/write-targets.test.ts packages/core/test/kept-v4.test.ts packages/core/test/roundtrip-v31.test.ts && pnpm typecheck && pnpm test`
Expected: `Tests  21 passed (21)`, typecheck exit 0, whole suite passes (the phase 1 golden lift test is unaffected: no corpus input carries `extensions.ccedit.v4`).

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/lift/kept-v4.ts packages/core/src/lift/lift.ts packages/core/src/write/write.ts packages/core/src/index.ts packages/core/test/write-targets.test.ts packages/core/test/kept-v4.test.ts packages/core/test/roundtrip-v31.test.ts
git commit -m "Write V4 + V3.1 companion and V3.1 targets (writeCard), restoring kept V4 values on upgrade"
```

### Task 2: CLI: `--target`, `--v4-only`, `--decisions`, `ccedit export`, widened earlier-output rule

**Goal:** §4. `upgrade --target v4|v4+v31|v31` (default `defaultTarget(format)` per card) and `--v4-only keep|drop`; `--decisions <file>` replays a web decisions file before `--guesses` ("not applied" per card in the report; a missing or malformed file fails the run before anything is written); `ccedit export` for V4 inputs on the same pipeline; output names `<base>.<target>.<ext>`; the earlier-output skip widened to every target name for upgrade, and to the target being written for export.

Export's input expansion (controller ruling on §4): (a) export skips, as an earlier output, only a directory-found file named for the target it is writing for that file (`<base>.<target>.<ext>` with `ccedit.source`; the target is `--target`, else `defaultTarget` of the format the file would be written as), so an upgrade's `.v4.` / `.v4+v31.` outputs in the folder are export's inputs; upgrade keeps skipping every target name. (b) A directory-found file that isn't V4 is skipped with one line ("not a V4 card; run ccedit upgrade"), listed in the report (`skippedNotV4` / a Markdown section), and does not fail the run; a non-V4 file named as an operand still fails that card. The never-overwrite guard is unchanged: a skipped non-V4 file is still guarded as an input.

Design: `upgrade.ts`'s body moves, unchanged in its guard / two-pass / expansion / collision / report logic, into `commands/convert.ts` (`convert(command, args, io)`); `upgrade` and `export` are two `ConvertCommand`s that differ only in help text, how a file is read (export refuses a non-V4 card with `CardError`) and `earlierTargets` (upgrade: every target; export: the one it would write). Decision keys and replay move to core (`packages/core/src/decisions.ts`: `canonicalJson`, `decisionKey`, `Decision`, `DecisionsFile`, `editPath`, `editOps`, `parseDecisionsFile`, `applyDecisions`) because the CLI must not depend on the workspace; `packages/workspace` re-exports them, so its public API is unchanged. `applyGuesses` gains an optional `decided` set.

Old rule (read in `upgrade.ts`): a directory-found file is skipped when its name matches `/\.v4\.(json|png|charx)$/` and `isEarlierOutput` finds `extensions.ccedit.source` in the chosen payload. New rule: the name matches `\.(<targets>)\.(json|png|charx)$` built by `outputNamePattern(command.earlierTargets(path))` (upgrade: all of `OUTPUT_TARGETS`; export: its one target for that file); the content check is unchanged (the chosen payload is the V4 one, or the V3 one in a pure V3.1 file). `--force` already replaces only such files. `isEarlierOutput` also accepts the new `# ccedit export report` header.

Behaviour change to existing tests: PNG and CHARX outputs now default to `v4+v31`, so `pic.png` → `pic.v4+v31.png`; the existing `upgrade.test.ts` / `upgrade-two-pass.test.ts` expectations are updated (Step 1).

**Files:**
- Modify: `packages/core/src/names.ts` (full new file: `OUTPUT_TARGETS`, `outputName(…, target = "v4")`)
- Create: `packages/core/src/decisions.ts`
- Modify: `packages/core/src/lift/file.ts` (`applyGuesses(doc, report, mode, decided?)`)
- Modify: `packages/core/src/index.ts` (`export * from "./decisions.ts"`)
- Modify: `packages/workspace/src/decisions.ts` (full new file: re-exports from core), `packages/workspace/src/review.ts` (full new file: `editPath` / `editOps` re-exported from core), `packages/workspace/src/types.ts` (`Decision` from core)
- Modify: `packages/cli/src/args.ts` (full new file: `parseConvertArgs` replaces `parseUpgradeArgs`)
- Create: `packages/cli/src/commands/convert.ts`, `packages/cli/src/commands/export.ts`
- Modify: `packages/cli/src/commands/upgrade.ts` (full new file), `packages/cli/src/main.ts` (register `export`), `packages/cli/src/report.ts` (full new file: `notApplied`, report header per command, `skippedNotV4`), `packages/cli/src/safety.ts` (export report header)
- Test: `packages/core/test/names.test.ts` (modify), `packages/core/test/decisions.test.ts`, `packages/cli/test/targets.test.ts`, `packages/cli/test/decisions.test.ts`, `packages/cli/test/export.test.ts`, `packages/cli/test/upgrade.test.ts` and `packages/cli/test/upgrade-two-pass.test.ts` (modify)

**Acceptance Criteria:**
- [ ] `outputName("kaylee.png", "card", "png", "v4+v31")` = `kaylee.v4+v31.png`; without a target it is `.v4.` as before (the web export is unchanged); `OUTPUT_TARGETS` = `["v4", "v4+v31", "v31"]`
- [ ] `upgrade` with no `--target` writes `x.v4+v31.png` (chunks `ccv4`, `ccv3`), `x.v4+v31.charx` (`card_v4.json`, `card.json`), `x.v4.json`; `--target v31` writes V3.1 only with the kept values under `extensions.ccedit.v4`, which a later `upgrade` restores; `--v4-only drop` lists `down.dropped` losses in the report; `json` + `v4+v31` fails only that card with the `checkTarget` message; bad `--target` / `--v4-only` values are refused before anything is read
- [ ] `--decisions`: reject / edit / accept are replayed by key, the summary says "N from --decisions", unmatched keys are "not applied" per card (summary count, report list); judgements no decision covers still follow `--guesses`; a missing, non-JSON, wrong-tool, wrong-version or bad-decision file exits 1 with "nothing was written" and creates nothing
- [ ] `export`: V4 cards and lorebooks only (a non-V4 operand fails that card with "not a V4 card; run ccedit upgrade", the run goes on; a non-V4 file found in a directory is skipped with that line, listed under `skippedNotV4` / "Skipped: not V4 cards", exit 0); in a folder an upgrade wrote into, the `.v4.` / `.v4+v31.` outputs are exported and only `.<target being written>.` earlier outputs are skipped; targets, formats, `--v4-only`, `--report` (`# ccedit export report`), `--force`, `-r`, `--no-provenance` as for upgrade; no `--guesses` / `--decisions` (unknown option, exit 1); an output that would be an input refuses the run; an existing non-ccedit file is never replaced, even with `--force`
- [ ] upgrade skips earlier outputs named `*.v4.*`, `*.v4+v31.*` or `*.v31.*` with provenance (in the V4 payload, or the V3 one of a pure V3.1 file) when found in a directory; such a name without provenance is an input; a file operand is always an input
- [ ] Every CLI test goes through `cliKeeping` (inputs' sha256 and mtime unchanged); workspace tests and typecheck still pass (the workspace re-exports keep its API)

**Verify:** `pnpm exec vitest run packages/core/test/decisions.test.ts packages/core/test/names.test.ts packages/cli` → `Tests  107 passed (107)`; `pnpm exec vitest run packages/workspace` → `Tests  181 passed (181)`; `pnpm build && pnpm typecheck` → exit 0; `pnpm test` → all pass

**Steps:**

- [ ] **Step 1: Write the failing tests, and update the existing CLI tests for the new defaults**

`packages/core/test/names.test.ts` — replace the import:
```ts
import { outputName } from "../src/names.ts";
```
with:
```ts
import { OUTPUT_TARGETS, outputName } from "../src/names.ts";
```
and add, before `test("the base is Node's basename(name, extname(name)), as the CLI had it"`:
```ts
  test("the target names the output: <base>.<target>.<ext>", () => {
    expect(OUTPUT_TARGETS).toEqual(["v4", "v4+v31", "v31"]);
    expect(outputName("kaylee.png", "card", "png", "v4+v31")).toBe("kaylee.v4+v31.png");
    expect(outputName("kaylee.charx", "card", "charx", "v31")).toBe("kaylee.v31.charx");
    expect(outputName("world.json", "lorebook", "png", "v31")).toBe("world.v31.json");
    expect(outputName("kaylee.png", "card", "png", "v4")).toBe(outputName("kaylee.png", "card", "png"));
  });
```

`packages/core/test/decisions.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import {
  applyDecisions, applyGuesses, decisionKey, DecisionsFileError, liftJson, parseDecisionsFile, type JsonObject,
} from "../src/index.ts";

// Two judgements: the NSFW tag read as rating: adult, and the point-of-view tag read into user_pov.
const lifted = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "A", tags: ["NSFW", "male pov"] } });
const [rating, pov] = lifted.report.changes.filter((c) => c.kind === "judgement");
const dataOf = (doc: JsonObject) => doc.data as JsonObject;

describe("applyDecisions", () => {
  test("accept keeps, reject applies alternatives[0], edit sets the value; unmatched keys are listed", () => {
    const out = applyDecisions(lifted.doc, lifted.report, {
      [decisionKey(rating!)]: { kind: "edit", value: "mature" },
      [decisionKey(pov!)]: { kind: "reject" },
      "nothing/here": { kind: "accept" },
    });
    expect(dataOf(out.doc).rating).toBe("mature");
    expect(dataOf(out.doc).user_pov).toBeUndefined();
    expect(out.decided).toEqual([rating!.id, pov!.id]);
    expect(out.notApplied).toEqual(["nothing/here"]);
    expect(dataOf(lifted.doc).rating).toBe("adult"); // the input is not changed
  });

  test("applyGuesses leaves the decided judgements alone", () => {
    const out = applyDecisions(lifted.doc, lifted.report, { [decisionKey(rating!)]: { kind: "accept" } });
    const doc = applyGuesses(out.doc, lifted.report, "reject", new Set(out.decided));
    expect(dataOf(doc).rating).toBe("adult");
    expect(dataOf(doc).user_pov).toBeUndefined();
  });
});

describe("parseDecisionsFile", () => {
  test("a file the web app exports is read as it is", () => {
    const file = { tool: "ccedit", version: 1, decisions: { k: { kind: "edit", value: { a: 1 } }, j: { kind: "accept" } } };
    expect(parseDecisionsFile(file)).toEqual(file);
  });
  test.each([
    [null, /not a ccedit decisions file/],
    [{ tool: "ccedit", version: "1", decisions: {} }, /version "1" is not 1/],
    [{ tool: "ccedit", version: 1, decisions: [] }, /"decisions" is not an object/],
    [{ tool: "ccedit", version: 1, decisions: { k: { kind: "edit" } } }, /the decision for k is not/],
  ])("%j is refused", (json, message) => {
    expect(() => parseDecisionsFile(json)).toThrow(DecisionsFileError);
    expect(() => parseDecisionsFile(json)).toThrow(message);
  });
});
```

`packages/cli/test/targets.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { liftFile, readChunks, readText, unpack, type JsonObject } from "@ccedit/core";
import { cardChunk, makePng } from "../../core/test/helpers/png.ts";
import { cliKeeping, v3, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const bytesOf = async (p: string) => new Uint8Array(await readFile(p));
const keywords = (bytes: Uint8Array) => readChunks(bytes).flatMap((c) => readText(c)?.keyword ?? []);
const v3Rich = v3({ name: "Rich", appearance: "tall" });

describe("upgrade --target", () => {
  test("default: v4+v31 for PNG and CHARX, v4 for JSON", async () => {
    const w = await workspace();
    const r = await cliKeeping(all(w), "upgrade", w.files.pic, w.files.plain, "-o", w.outDir);
    expect(r.code).toBe(0);
    expect((await readdir(w.outDir)).sort()).toEqual(["pic.v4+v31.png", "plain.v4.json"]);
    expect(keywords(await bytesOf(join(w.outDir, "pic.v4+v31.png")))).toEqual(["ccv4", "ccv3"]);
    const charx = await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.outDir, "--format", "charx");
    expect(charx.code).toBe(0);
    expect(unpack(await bytesOf(join(w.outDir, "pic.v4+v31.charx"))).payloads.map((p) => p.location)).toEqual([
      { kind: "charx-file", path: "card_v4.json" }, { kind: "charx-file", path: "card.json" },
    ]);
  });

  test("v31: a V3.1 file with the kept V4 values, which upgrade reads back", async () => {
    const w = await workspace();
    const rich = join(w.inDir, "rich.json");
    await writeFile(rich, JSON.stringify(v3Rich));
    const r = await cliKeeping([...all(w), rich], "upgrade", rich, w.files.pic, "-o", w.outDir, "--target", "v31");
    expect(r.code).toBe(0);
    expect((await readdir(w.outDir)).sort()).toEqual(["pic.v31.png", "rich.v31.json"]);
    expect(keywords(await bytesOf(join(w.outDir, "pic.v31.png")))).toEqual(["ccv3"]);
    const out = JSON.parse(await readFile(join(w.outDir, "rich.v31.json"), "utf8")) as JsonObject;
    expect(out.spec).toBe("chara_card_v3");
    const own = ((out.data as JsonObject).extensions as JsonObject).ccedit as JsonObject;
    expect(own.v4).toEqual({ "/data/appearance": "tall" });
    expect(own.source).toMatchObject({ fileName: "rich.json" });
    expect(liftFile(await bytesOf(join(w.outDir, "rich.v31.json")), "rich.v31.json").doc.data).toMatchObject({ appearance: "tall" });
  });

  test("--v4-only drop leaves out what V3.1 can't hold, and the report lists it as a loss", async () => {
    const w = await workspace();
    const rich = join(w.inDir, "rich.json");
    await writeFile(rich, JSON.stringify(v3Rich));
    const report = join(w.root, "r.json");
    const r = await cliKeeping([...all(w), rich], "upgrade", rich, "-o", w.outDir, "--target", "v31", "--v4-only", "drop", "--report", report);
    expect(r.code).toBe(0);
    const out = JSON.parse(await readFile(join(w.outDir, "rich.v31.json"), "utf8")) as JsonObject;
    expect(((out.data as JsonObject).extensions as JsonObject).ccedit).not.toHaveProperty("v4");
    const items = (JSON.parse(await readFile(report, "utf8")) as { items: { changes: { step: string; kind: string; path: string }[] }[] }).items;
    expect(items[0]!.changes.filter((c) => c.step === "down.dropped").map((c) => [c.kind, c.path])).toEqual([["loss", "/data/appearance"]]);
  });

  test("v4+v31 for a JSON output fails that card only, pointing to v4 and v31", async () => {
    const w = await workspace();
    const r = await cliKeeping(all(w), "upgrade", w.files.plain, w.files.pic, "-o", w.outDir, "--target", "v4+v31");
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/plain\.json: failed: JSON has no companion form: write the target v4 or v31/);
    expect(await readdir(w.outDir)).toEqual(["pic.v4+v31.png"]);
  });

  test("a lorebook takes v31 as V3 lorebook JSON, and refuses v4+v31", async () => {
    const w = await workspace();
    const book = join(w.inDir, "book.json");
    await writeFile(book, JSON.stringify({ spec: "lorebook_v3", data: { name: "B", entries: [] } }));
    expect((await cliKeeping([...all(w), book], "upgrade", book, "-o", w.outDir, "--target", "v31")).code).toBe(0);
    expect(JSON.parse(await readFile(join(w.outDir, "book.v31.json"), "utf8")).spec).toBe("lorebook_v3");
    const r = await cliKeeping([...all(w), book], "upgrade", book, "-o", w.outDir, "--target", "v4+v31");
    expect(r.out).toMatch(/book\.json: failed: JSON has no companion form/);
  });
});

describe("the earlier-output rule covers every target name", () => {
  test("in-place re-runs skip *.v4+v31.* and *.v31.* outputs, and --force replaces only them", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.files.pic, w.files.plain, "-o", w.inDir)).code).toBe(0);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.inDir, "--target", "v31")).code).toBe(0);
    // Without --force the outputs are skipped as inputs and nothing is replaced.
    const outputs = ["pic.v4+v31.png", "plain.v4.json", "plain.v31.json"].map((n) => join(w.inDir, n));
    const plain = await cliKeeping([...all(w), ...outputs], "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept");
    expect(plain.out.match(/skipped, an earlier ccedit output/g)).toHaveLength(3);
    expect(plain.code).toBe(1);
    expect(plain.err).toMatch(/exists \(use --force/);
    const again = await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept", "--force");
    expect(again.code).toBe(0);
    expect(again.out.match(/skipped, an earlier ccedit output/g)).toHaveLength(3);
    expect((await readdir(w.inDir)).sort()).toEqual(["adult.json", "adult.v4.json", "pic.png", "pic.v4+v31.png", "plain.json", "plain.v31.json", "plain.v4.json"]);
  });

  test("a pure V3.1 earlier output is recognised by the provenance in its V3 payload", async () => {
    const w = await workspace();
    await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.inDir, "--target", "v31");
    const r = await cliKeeping([...all(w), join(w.inDir, "pic.v31.png")], "upgrade", w.inDir, "-o", w.outDir, "--guesses", "accept");
    expect(r.out).toMatch(/pic\.v31\.png: skipped, an earlier ccedit output/);
  });

  test("a *.v31.* name without provenance found in a directory is an input", async () => {
    const w = await workspace();
    const look = join(w.inDir, "look.v31.png");
    await writeFile(look, makePng([cardChunk("ccv3", v3({ name: "Look" }))]));
    const r = await cliKeeping([...all(w), look], "upgrade", w.inDir, "-o", w.outDir, "--guesses", "accept");
    expect(r.code).toBe(0);
    expect(await readdir(w.outDir)).toContain("look.v31.v4+v31.png");
  });
});
```

`packages/cli/test/decisions.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { decisionKey, liftFile, type Decision, type JsonObject } from "@ccedit/core";
import { cliKeeping, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const read = async (p: string) => JSON.parse(await readFile(p, "utf8")) as JsonObject;

/** The decision key of adult.json's one judgement (the NSFW tag read as rating: adult). */
async function ratingKey(path: string): Promise<string> {
  const lifted = liftFile(new Uint8Array(await readFile(path)), "adult.json");
  return decisionKey(lifted.report.changes.find((c) => c.kind === "judgement")!);
}
async function decisionsFile(root: string, decisions: Record<string, Decision>): Promise<string> {
  const path = join(root, "decisions.json");
  await writeFile(path, JSON.stringify({ tool: "ccedit", version: 1, decisions }));
  return path;
}

describe("upgrade --decisions", () => {
  test("reject and edit are replayed; the card is then written without --guesses", async () => {
    const w = await workspace();
    const key = await ratingKey(w.files.adult);
    const rejected = await decisionsFile(w.root, { [key]: { kind: "reject" } });
    const r = await cliKeeping([...all(w), rejected], "upgrade", w.files.adult, "-o", w.outDir, "--decisions", rejected);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/1 judgements \(1 from --decisions\)/);
    expect("rating" in ((await read(join(w.outDir, "adult.v4.json"))).data as JsonObject)).toBe(false);
    const edited = await decisionsFile(w.root, { [key]: { kind: "edit", value: "mature" } });
    expect((await cliKeeping([...all(w), edited], "upgrade", w.files.adult, "-o", w.outDir, "--decisions", edited, "--force")).code).toBe(0);
    expect(((await read(join(w.outDir, "adult.v4.json"))).data as JsonObject).rating).toBe("mature");
  });

  test("a decision that matches nothing is listed as not applied; what is left goes to --guesses", async () => {
    const w = await workspace();
    const key = await ratingKey(w.files.adult);
    const file = await decisionsFile(w.root, { [key]: { kind: "accept" }, "tags-pov/data/user_pov0000": { kind: "reject" } });
    const report = join(w.root, "r.md");
    const r = await cliKeeping([...all(w), file], "upgrade", w.inDir, "-o", w.outDir, "--decisions", file, "--report", report);
    expect(r.code).toBe(0);
    expect(r.out).toMatch(/adult\.json → .*1 judgements \(1 from --decisions\), 1 decision not applied/);
    expect(r.out).toMatch(/plain\.json → .*2 decisions not applied/);
    const md = await readFile(report, "utf8");
    expect(md).toContain("- decisions not applied: `tags-pov/data/user_pov0000`");
    expect((await readdir(w.outDir)).sort()).toEqual(["adult.v4.json", "pic.v4+v31.png", "plain.v4.json"]);
  });

  test("judgements no decision covers still skip the card under --guesses fail", async () => {
    const w = await workspace();
    const file = await decisionsFile(w.root, {});
    const r = await cliKeeping([...all(w), file], "upgrade", w.files.adult, "-o", w.outDir, "--decisions", file);
    expect(r.code).toBe(2);
    expect(r.out).toMatch(/adult\.json: skipped, 1 judgement need review/);
  });

  test.each([
    ["not JSON", "{nope", /not JSON/],
    ["another tool's file", JSON.stringify({ tool: "other", version: 1, decisions: {} }), /not a ccedit decisions file/],
    ["a later version", JSON.stringify({ tool: "ccedit", version: 2, decisions: {} }), /version 2 is not 1/],
    ["a bad decision", JSON.stringify({ tool: "ccedit", version: 1, decisions: { k: { kind: "maybe" } } }), /the decision for k is not/],
  ])("a malformed file (%s) fails the run before anything is written", async (_name, text, message) => {
    const w = await workspace();
    const file = join(w.root, "decisions.json");
    await writeFile(file, text);
    const r = await cliKeeping([...all(w), file], "upgrade", w.inDir, "-o", w.outDir, "--decisions", file, "--guesses", "accept");
    expect(r.code).toBe(1);
    expect(r.err).toMatch(message);
    expect(r.err).toMatch(/nothing was written/);
    expect(await readdir(w.root)).toEqual(["decisions.json", "in"]);
  });
});
```

`packages/cli/test/export.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { liftFile, readChunks, readText, type JsonObject } from "@ccedit/core";
import { cliKeeping, v4File, workspace } from "./helpers.ts";

const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
const bytesOf = async (p: string) => new Uint8Array(await readFile(p));

describe("export", () => {
  test("writes a V4 card to another target and container; the input is untouched", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four, (d) => void (d.appearance = "tall"));
    const r = await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--target", "v31");
    expect(r.code).toBe(0);
    const out = JSON.parse(await readFile(join(w.outDir, "four.v31.json"), "utf8")) as JsonObject;
    expect(out.spec).toBe("chara_card_v3");
    expect((((out.data as JsonObject).extensions as JsonObject).ccedit as JsonObject).v4).toEqual({ "/data/appearance": "tall" });
    const png = await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--format", "png");
    expect(png.code).toBe(1); // a JSON card has no picture for PNG output
    expect(png.out).toMatch(/four\.json: failed: PNG output needs a picture/);
    expect((await cliKeeping([...all(w), four], "export", four, "-o", w.outDir, "--format", "charx")).code).toBe(0);
    const again = liftFile(await bytesOf(join(w.outDir, "four.v4+v31.charx")), "four.v4+v31.charx");
    expect(again.report.form).toBe("v4");
    expect((again.doc.data as JsonObject).appearance).toBe("tall");
  });

  test("a card that isn't V4 fails that card only; the run goes on", async () => {
    const w = await workspace();
    await cliKeeping(all(w), "upgrade", w.files.pic, "-o", w.root); // pic.v4+v31.png: a V4 picture
    const pic = join(w.root, "pic.v4+v31.png");
    const r = await cliKeeping([...all(w), pic], "export", w.files.plain, pic, "-o", w.outDir, "--target", "v31");
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/plain\.json: failed: not a V4 card; run ccedit upgrade/);
    expect(await readdir(w.outDir)).toEqual(["pic.v4+v31.v31.png"]);
    const v3 = readChunks(await bytesOf(join(w.outDir, "pic.v4+v31.v31.png"))).flatMap((c) => readText(c)?.keyword ?? []);
    expect(v3).toEqual(["ccv3"]);
  });

  test("never overwrites: an output that would be an input refuses the run; an existing output needs --force", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const twin = join(w.inDir, "four.v31.json");
    await writeFile(twin, "mine");
    const refused = await cliKeeping([...all(w), four, twin], "export", four, twin, "-o", w.inDir, "--target", "v31");
    expect(refused.code).toBe(1);
    expect(refused.err).toMatch(/refusing to run, nothing was written:\n.*four\.v31\.json: is an input/);
    const exists = await cliKeeping([...all(w), four, twin], "export", four, "-o", w.inDir, "--target", "v31");
    expect(exists.err).toMatch(/exists \(use --force/);
    const forced = await cliKeeping([...all(w), four, twin], "export", four, "-o", w.inDir, "--target", "v31", "--force");
    expect(forced.out).toMatch(/not an earlier ccedit output; not replaced/);
    expect(await readFile(twin, "utf8")).toBe("mine");
  });

  test("in a folder: an upgrade's outputs are inputs, cards that aren't V4 are skipped (one line, exit 0)", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept")).code).toBe(0);
    const upgraded = ["adult.v4.json", "pic.v4+v31.png", "plain.v4.json"].map((n) => join(w.inDir, n));
    const report = join(w.root, "r.json");
    const r = await cliKeeping([...all(w), ...upgraded], "export", w.inDir, "-o", w.outDir, "--target", "v31", "--report", report);
    expect(r.code).toBe(0);
    for (const f of all(w)) expect(r.out).toContain(`${f}: skipped, not a V4 card; run ccedit upgrade`);
    expect((await readdir(w.outDir)).sort()).toEqual(["adult.v4.v31.json", "pic.v4+v31.v31.png", "plain.v4.v31.json"]);
    const json = JSON.parse(await readFile(report, "utf8")) as { items: unknown[]; skippedNotV4: string[] };
    expect(json.items).toHaveLength(3);
    expect(json.skippedNotV4.sort()).toEqual([...all(w)].sort());
  });

  test("in place: only earlier outputs of the target being written are skipped; --force replaces only them", async () => {
    const w = await workspace();
    const four = join(w.inDir, "four.json");
    await v4File(four);
    const md = join(w.root, "r.md");
    expect((await cliKeeping([...all(w), four], "export", w.inDir, "-o", w.inDir, "--target", "v31", "--report", md)).code).toBe(0);
    expect(await readFile(md, "utf8")).toMatch(/^# ccedit export report\n[\s\S]*## Skipped: not V4 cards/);
    const earlier = join(w.inDir, "four.v31.json");
    // Without --force the earlier output is skipped as an input, and the run stops at the existing output.
    const again = await cliKeeping([...all(w), four, earlier], "export", w.inDir, "-o", w.inDir, "--target", "v31", "--report", md);
    expect(again.out).toMatch(/four\.v31\.json: skipped, an earlier ccedit output/);
    expect(again.err).toMatch(/exists \(use --force/);
    const forced = await cliKeeping([...all(w), four], "export", w.inDir, "-o", w.inDir, "--target", "v31", "--report", md, "--force");
    expect(forced.code).toBe(0);
    expect(forced.out).toMatch(/four\.v31\.json: skipped, an earlier ccedit output/);
    // Another target: four.v31.json is not V4, so it is skipped as such; four.json is written as four.v4.json.
    const v4 = await cliKeeping([...all(w), four, earlier], "export", w.inDir, "-o", w.outDir, "--target", "v4");
    expect(v4.out).toMatch(/four\.v31\.json: skipped, not a V4 card/);
    expect(await readdir(w.outDir)).toEqual(["four.v4.json"]);
  });

  test("export takes no --guesses or --decisions", async () => {
    const w = await workspace();
    const r = await cliKeeping(all(w), "export", w.files.plain, "-o", w.outDir, "--guesses", "accept");
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/export: Unknown option '--guesses'/);
  });
});
```

Existing CLI tests: PNG and CHARX outputs now default to `v4+v31`. Rename the expected output names (every occurrence is an output of a PNG or CHARX card written with the default target):

```bash
sed -i 's/pic\.v4\.png/pic.v4+v31.png/g; s/anim\.v4\.png/anim.v4+v31.png/g; s/box\.v4\.charx/box.v4+v31.charx/g; s/pic\.v4\.charx/pic.v4+v31.charx/g' packages/cli/test/upgrade.test.ts packages/cli/test/upgrade-two-pass.test.ts
```

In `packages/cli/test/upgrade.test.ts` replace the test `"not yet available options"`:
```ts
  test("not yet available options", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--target", "v31")).err).toMatch(/not available yet/);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--decisions", "d.json")).err).toMatch(/not available yet/);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain)).code).toBe(1);
    expect(await readdir(w.root)).toEqual(["in"]);
  });
```
with:
```ts
  test("option values are checked before anything is read or written", async () => {
    const w = await workspace();
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--target", "v5")).err).toMatch(/--target v5 is not one of v4, v4\+v31, v31/);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--v4-only", "lose")).err).toMatch(/--v4-only lose is not one of keep, drop/);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain, "-o", w.outDir, "--decisions", join(w.root, "d.json"))).err).toMatch(/--decisions .*d\.json: .*no such file.*nothing was written/);
    expect((await cliKeeping(all(w), "upgrade", w.files.plain)).code).toBe(1);
    expect(await readdir(w.root)).toEqual(["in"]);
  });
```
and in the test `"an earlier output named as a file operand stays an input and is protected"` replace:
```ts
    expect(r.err).toMatch(/earlier \.v4 outputs/);
```
with:
```ts
    expect(r.err).toMatch(/Some inputs are earlier ccedit outputs/);
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm exec vitest run packages/core/test/decisions.test.ts packages/core/test/names.test.ts packages/cli`
Expected: FAIL — `OUTPUT_TARGETS` is undefined and `outputName` ignores the target; `../src/index.ts` has no `applyDecisions` / `parseDecisionsFile`; `export` is an unknown command; `--target v31` still says "not available yet"; PNG outputs are still `*.v4.png`.

- [ ] **Step 3: Implement — core**

`packages/core/src/names.ts`:
```ts
import type { OutputFormat, Target } from "./write/write.ts";

/** Every target an output can be written for, in the order the CLI lists them. Output names carry one. */
export const OUTPUT_TARGETS: readonly Target[] = ["v4", "v4+v31", "v31"];

/** The name an export gets (main §4, §10; phase 3 §4): `<base>.<target>.<ext>`, where `<base>` is the file name
 * without folders (`/`) and without its last extension, as Node's `basename(name, extname(name))`.
 * Callers pass a bare file name (no folders): a Windows path (with `\`) must go through `basename` first.
 * A lorebook is always `.json`; a card takes the format's extension (an `.apng` input written as PNG becomes `.png`). */
export function outputName(fileName: string, kind: "card" | "lorebook", format: OutputFormat, target: Target = "v4"): string {
  const name = fileName.slice(fileName.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  // As extname: no extension when the last dot leads the name (".hidden", ".") or the name is "..".
  const base = dot > 0 && name !== ".." ? name.slice(0, dot) : name;
  return `${base}.${target}.${kind === "lorebook" ? "json" : format}`;
}
```

`packages/core/src/decisions.ts`:
```ts
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { isObject, type Json, type JsonObject } from "./json.ts";
import type { Change, UpgradeReport } from "./model.ts";
import { applyPatch, getAt, parsePointer, pointer, type PatchOp } from "./patch.ts";

/** A judgement's decision (main §4.2): keep the reading, apply alternatives[0], or set the value by hand. */
export type Decision = { kind: "accept" } | { kind: "reject" } | { kind: "edit"; value: Json };

/** A decisions file (main §10.1), as the web app exports it and `ccedit upgrade --decisions` replays it. */
export interface DecisionsFile {
  tool: "ccedit";
  version: 1;
  decisions: Record<string, Decision>;
}

/** Canonical JSON: object keys sorted (UTF-16 code unit order) at every depth, no whitespace, JSON.stringify scalars. */
export function canonicalJson(value: Json): string {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (isObject(value)) {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(value[k]!)}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

const encoder = new TextEncoder();

/**
 * Main §10.1: step + path + sha256 (hex) of the canonical JSON of `before`, concatenated. An absent `before`
 * hashes the empty string.
 */
export function decisionKey(change: Pick<Change, "step" | "path" | "before">): string {
  const text = change.before === undefined ? "" : canonicalJson(change.before);
  return change.step + change.path + bytesToHex(sha256(encoder.encode(text)));
}

/**
 * Where an edited value goes: the path of alternatives[0]'s op when it has exactly one (that is where the judged
 * value lives; for a SillyTavern entry judgement the change's path is the entry but the value is its content),
 * else the change's path.
 */
export function editPath(change: Change): string {
  const ops = change.alternatives?.[0]?.apply ?? [];
  return ops.length === 1 ? ops[0]!.path : change.path;
}

/** Ops that set the judged value to `value`: replace an array item in place, otherwise add (set) the key. */
export function editOps(card: JsonObject, change: Change, value: Json): PatchOp[] {
  const path = editPath(change);
  const segs = parsePointer(path);
  const last = segs.pop();
  const parent = getAt(card, pointer(...segs));
  if (Array.isArray(parent) && Number(last) < parent.length) return [{ op: "replace", path, value }];
  return [{ op: "add", path, value }];
}

/** A file that isn't a decisions file (main §10.1). */
export class DecisionsFileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DecisionsFileError";
  }
}

const isDecision = (d: unknown): d is Decision =>
  isObject(d) && (d.kind === "accept" || d.kind === "reject" || (d.kind === "edit" && Object.hasOwn(d, "value")));

/** A parsed decisions file, checked. Throws DecisionsFileError naming the first thing wrong. */
export function parseDecisionsFile(json: unknown): DecisionsFile {
  if (!isObject(json) || json.tool !== "ccedit") throw new DecisionsFileError('not a ccedit decisions file (no "tool": "ccedit")');
  if (json.version !== 1) throw new DecisionsFileError(`decisions file version ${JSON.stringify(json.version ?? null)} is not 1`);
  if (!isObject(json.decisions)) throw new DecisionsFileError('"decisions" is not an object');
  for (const [key, d] of Object.entries(json.decisions)) {
    if (!isDecision(d)) throw new DecisionsFileError(`the decision for ${key} is not {"kind":"accept"}, {"kind":"reject"} or {"kind":"edit","value":…}`);
  }
  return { tool: "ccedit", version: 1, decisions: json.decisions as Record<string, Decision> };
}

export interface Replayed {
  doc: JsonObject;
  /** Ids of the judgements a decision was found for, in report order. */
  decided: string[];
  /** Keys of the decisions that matched no judgement of this report. */
  notApplied: string[];
}

/** Replay decisions on a lifted card (main §10.1): each judgement whose key has a decision gets it (accept keeps
 * the reading, reject applies alternatives[0], edit sets the value). The document passed in is not changed. */
export function applyDecisions(doc: JsonObject, report: UpgradeReport, decisions: Readonly<Record<string, Decision>>): Replayed {
  let out = doc;
  const decided: string[] = [];
  const used = new Set<string>();
  for (const change of report.changes) {
    if (change.kind !== "judgement") continue;
    const key = decisionKey(change);
    if (!Object.hasOwn(decisions, key)) continue;
    const d = decisions[key]!;
    used.add(key);
    decided.push(change.id);
    if (d.kind === "reject") {
      const alt = change.alternatives?.[0];
      if (!alt) throw new Error(`Judgement ${change.id} has no alternatives; the lift should always give one.`);
      out = applyPatch(out, alt.apply);
    } else if (d.kind === "edit") out = applyPatch(out, editOps(out, change, d.value));
  }
  return { doc: out, decided, notApplied: Object.keys(decisions).filter((k) => !used.has(k)) };
}
```

`packages/core/src/lift/file.ts` — replace:
```ts
/** The CLI's --guesses: keep the provisional judgements, or apply each one's default alternative. */
export function applyGuesses(doc: JsonObject, report: UpgradeReport, mode: "accept" | "reject"): JsonObject {
  if (mode === "accept") return doc;
  return report.changes
    .filter((c) => c.kind === "judgement")
```
with:
```ts
/** The CLI's --guesses: keep the provisional judgements, or apply each one's default alternative. Judgements in
 * `decided` (replayed from a decisions file) are left alone. */
export function applyGuesses(doc: JsonObject, report: UpgradeReport, mode: "accept" | "reject", decided: ReadonlySet<string> = new Set()): JsonObject {
  if (mode === "accept") return doc;
  return report.changes
    .filter((c) => c.kind === "judgement" && !decided.has(c.id))
```

`packages/core/src/index.ts` — replace `export * from "./names.ts";` with:
```ts
export * from "./names.ts";
export * from "./decisions.ts";
```

- [ ] **Step 4: Implement — workspace re-exports**

`packages/workspace/src/decisions.ts`:
```ts
import { decisionKey, type DecisionsFile } from "@ccedit/core";
import type { UpgradeSidecar } from "./types.ts";

// The key, canonical JSON and the file's shape live in core, so the CLI's --decisions replays what this exports.
export { canonicalJson, decisionKey, type DecisionsFile } from "@ccedit/core";

const encoder = new TextEncoder();

/** The decisions made so far, keyed for replay on other cards, in report order. */
export function decisionsFileOf(sidecar: UpgradeSidecar | undefined): DecisionsFile {
  const decisions: DecisionsFile["decisions"] = {};
  for (const change of sidecar?.report.changes ?? []) {
    const d = sidecar?.decisions[change.id];
    if (d) decisions[decisionKey(change)] = d;
  }
  return { tool: "ccedit", version: 1, decisions };
}

export function encodeDecisions(file: DecisionsFile): Uint8Array {
  return encoder.encode(`${JSON.stringify(file, null, 2)}\n`);
}
```

`packages/workspace/src/review.ts`:
```ts
import type { Change, PatchOp } from "@ccedit/core";
import type { DecisionState, DecisionStep } from "./history.ts";
import type { Decision, UpgradeSidecar } from "./types.ts";

/** The judgement `changeId` of the sidecar. Throws when there is no review, no such change, or it isn't a judgement. */
export function judgementOf(sidecar: UpgradeSidecar | undefined, changeId: string): Change {
  if (!sidecar) throw new Error("This card has no upgrade review.");
  const change = sidecar.report.changes.find((c) => c.id === changeId);
  if (!change) throw new Error(`The upgrade report has no change ${changeId}.`);
  if (change.kind !== "judgement") throw new Error(`${changeId} is a ${change.kind} change; only judgements take a decision.`);
  return change;
}

/** Throws unless the judgement is still pending (a decision is changed by undoing it). */
export function requirePending(sidecar: UpgradeSidecar, changeId: string): void {
  if (!sidecar.pending.includes(changeId)) throw new Error(`${changeId} is already decided; undo the decision to change it.`);
}

export function stateOf(sidecar: UpgradeSidecar, changeId: string): DecisionState {
  return { pending: sidecar.pending.includes(changeId), decision: sidecar.decisions[changeId] };
}

/** The undo record of deciding `changeId` as `decision`. */
export function decisionStep(sidecar: UpgradeSidecar, changeId: string, decision: Decision): DecisionStep {
  return { changeId, before: stateOf(sidecar, changeId), after: { pending: false, decision } };
}

/** What Reject applies: the change's alternatives[0]. */
export function rejectOps(change: Change): PatchOp[] {
  const alt = change.alternatives?.[0];
  if (!alt) throw new Error(`Judgement ${change.id} has no alternative to reject to.`);
  return alt.apply;
}

// Where an edited value goes, and the ops that put it there, are core's (the CLI's --decisions replays edits too).
export { editOps, editPath } from "@ccedit/core";

/** The pending judgements of one step, in report order. */
export function pendingInStep(sidecar: UpgradeSidecar, step: string): string[] {
  return sidecar.report.changes.filter((c) => c.step === step && c.kind === "judgement" && sidecar.pending.includes(c.id)).map((c) => c.id);
}
```

`packages/workspace/src/types.ts` — replace the first line:
```ts
import type { Binaries, Json, JsonObject, PayloadSummary, SourceForm, UpgradeReport } from "@ccedit/core";
```
with:
```ts
import type { Binaries, Decision, Json, JsonObject, PayloadSummary, SourceForm, UpgradeReport } from "@ccedit/core";
```
and replace:
```ts
export type Decision = { kind: "accept" } | { kind: "reject" } | { kind: "edit"; value: Json };
```
with:
```ts
/** A judgement's decision; core's, so a decisions file means the same to the CLI. */
export type { Decision };
```

- [ ] **Step 5: Implement — CLI**

`packages/cli/src/args.ts`:
```ts
import { parseArgs } from "node:util";

export interface ReadOnlyArgs {
  json: boolean;
  recursive: boolean;
  help: boolean;
  positionals: string[];
}

/** The options inspect and validate share: `--json`, `-r`, `-h` and file/directory operands. */
export function parseReadOnlyArgs(args: readonly string[]): ReadOnlyArgs {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: { json: { type: "boolean" }, recursive: { type: "boolean", short: "r" }, help: { type: "boolean", short: "h" } },
  });
  return { json: values.json ?? false, recursive: values.recursive ?? false, help: values.help ?? false, positionals };
}

export interface ConvertArgs {
  out: string | undefined;
  /** Absent: each card gets defaultTarget(format). */
  target: string | undefined;
  format: string;
  v4Only: string;
  /** upgrade only (export has no judgements). */
  guesses: string;
  decisions: string | undefined;
  report: string | undefined;
  provenance: boolean;
  recursive: boolean;
  force: boolean;
  help: boolean;
  positionals: string[];
}

/** upgrade's and export's options; export doesn't take --guesses or --decisions (an unknown option there).
 * Value checks live in the command, which words each refusal. */
export function parseConvertArgs(args: readonly string[], command: "upgrade" | "export"): ConvertArgs {
  const { values, positionals } = parseArgs({
    args: [...args],
    allowPositionals: true,
    options: {
      out: { type: "string", short: "o" },
      target: { type: "string" },
      format: { type: "string", default: "same" },
      "v4-only": { type: "string", default: "keep" },
      ...(command === "upgrade" ? { guesses: { type: "string", default: "fail" }, decisions: { type: "string" } } as const : {}),
      report: { type: "string" },
      "no-provenance": { type: "boolean" },
      recursive: { type: "boolean", short: "r" },
      force: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  const v = values as typeof values & { guesses?: string; decisions?: string };
  return {
    out: v.out, target: v.target, format: v.format, v4Only: v["v4-only"], guesses: v.guesses ?? "accept", decisions: v.decisions,
    report: v.report, provenance: !v["no-provenance"], recursive: v.recursive ?? false, force: v.force ?? false,
    help: v.help ?? false, positionals,
  };
}
```

`packages/cli/src/commands/convert.ts`:
```ts
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import {
  applyDecisions, applyGuesses, checkTarget, CORE_VERSION, DecisionsFileError, defaultTarget, liftFile, OUTPUT_TARGETS,
  outputName, parseDecisionsFile, PatchError, validate, writeCard, WriteError,
  type Decision, type LiftedFile, type OutputFormat, type Target as CardTarget,
} from "@ccedit/core";
import type { Io } from "../io.ts";
import { parseConvertArgs, type ConvertArgs } from "../args.ts";
import { gatherInputs, readBytes, readFailure, type InputFile } from "../inputs.ts";
import { reportJson, reportMarkdown, type ReportItem } from "../report.ts";
import { guardInputs, isEarlierOutput, planOutputs, SafetyError, writeOutput, type Planned, type Target } from "../safety.ts";

/** What upgrade and export do differently; everything else (guard, two passes, expansion, collisions, report) is
 * this one pipeline. */
export interface ConvertCommand {
  name: "upgrade" | "export";
  help: string;
  /** Pass-1 and pass-2 reading. Throws CardError (or ReadError) to fail that card only; a CardError for a file
   * found by expanding a directory skips it instead (one line, not a failure). */
  read(bytes: Uint8Array, fileName: string): LiftedFile;
  /** The targets whose output names make a directory-found file an earlier output (with provenance) to skip. */
  earlierTargets(path: string, opts: ConvertArgs): Promise<readonly CardTarget[]>;
}

/** A per-card refusal that isn't a ReadError (export given a card that isn't V4). */
export class CardError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CardError";
  }
}

/** Pass 1 keeps only what planning needs; the document and binaries are dropped and re-made in the write pass. */
interface Item extends ReportItem {
  under?: string;
  sha256?: string;
  format?: OutputFormat;
  target?: CardTarget;
  kind?: "card" | "lorebook";
  /** Judgements the decisions file didn't decide (left to --guesses). */
  open?: string[];
}

/** The format a card is written in: lorebooks JSON, else --format, else its own container (APNG as PNG). */
export function chooseFormat(wanted: string, kind: "card" | "lorebook", container: LiftedFile["source"]["container"]): OutputFormat {
  if (kind === "lorebook") return "json";
  if (wanted !== "same") return wanted as OutputFormat;
  return container === "json" ? "json" : container === "charx" ? "charx" : "png";
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** The names ccedit gives outputs of these targets: `<base>.<target>.<ext>` (phase 3 §4). */
export const outputNamePattern = (targets: readonly CardTarget[]): RegExp =>
  new RegExp(`\\.(?:${targets.map(escape).join("|")})\\.(?:json|png|charx)$`);
/** Any name ccedit gives an output, of every target and format. */
export const OUTPUT_NAME = outputNamePattern(OUTPUT_TARGETS);

const sha256 = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

/** --decisions: read and check the file before anything else happens. A string is why it can't be used. */
async function readDecisions(path: string): Promise<Record<string, Decision> | string> {
  let text: string;
  try {
    text = await readFile(path, "utf8");
  } catch (e) {
    const message = readFailure(e);
    if (message === null) throw e;
    return message;
  }
  try {
    return parseDecisionsFile(JSON.parse(text)).decisions;
  } catch (e) {
    if (e instanceof SyntaxError) return "not JSON";
    if (e instanceof DecisionsFileError) return e.message;
    throw e;
  }
}

function checkOptions(opts: ConvertArgs, command: ConvertCommand["name"]): string | undefined {
  if (!opts.positionals.length) return "give at least one file or directory";
  if (!opts.out) return "-o <dir> is required";
  if (opts.target !== undefined && !(OUTPUT_TARGETS as readonly string[]).includes(opts.target)) return `--target ${opts.target} is not one of ${OUTPUT_TARGETS.join(", ")}`;
  if (!["keep", "drop"].includes(opts.v4Only)) return `--v4-only ${opts.v4Only} is not one of keep, drop`;
  if (!["same", "json", "png", "charx"].includes(opts.format)) return `--format ${opts.format} is not one of same, json, png, charx`;
  if (command === "upgrade" && !["fail", "accept", "reject"].includes(opts.guesses)) return `--guesses ${opts.guesses} is not one of fail, accept, reject`;
  if (opts.report && ![".json", ".md"].includes(extname(opts.report))) return "--report must end in .json or .md";
  return undefined;
}

export async function convert(command: ConvertCommand, args: readonly string[], io: Io): Promise<number> {
  const opts = parseConvertArgs(args, command.name);
  if (opts.help) {
    io.out(command.help);
    return 0;
  }
  const fail = (m: string) => (io.err(`${command.name}: ${m}\n`), 1);
  const wrong = checkOptions(opts, command.name);
  if (wrong) return fail(wrong);
  let decisions: Record<string, Decision> = {};
  if (opts.decisions !== undefined) {
    const read = await readDecisions(opts.decisions);
    if (typeof read === "string") return fail(`--decisions ${opts.decisions}: ${read}; nothing was written`);
    decisions = read;
  }
  const replay = (lifted: LiftedFile) => applyDecisions(lifted.doc, lifted.report, decisions);

  const gathered = await gatherInputs(command.name, opts.positionals, opts.recursive, io);
  if (!gathered) return 1;
  const { problems } = gathered;
  // A directory may hold earlier outputs (an in-place re-run): they are not inputs. Skipped only when the name is
  // one this command's earlier runs give (upgrade: any target; export: the target it writes now) AND the content
  // says ccedit wrote it; a renamed earlier output is a normal input. A file named as an operand always is one,
  // and is protected as one.
  const entries: InputFile[] = [];
  const earlierOutputs: string[] = [];
  const notV4: string[] = [];
  for (const entry of gathered.entries) {
    const earlier = entry.under !== undefined && outputNamePattern(await command.earlierTargets(entry.path, opts)).test(basename(entry.path))
      && (await isEarlierOutput(entry.path, "card"));
    if (earlier) {
      earlierOutputs.push(entry.path);
      io.out(`${entry.path}: skipped, an earlier ccedit output\n`);
    } else entries.push(entry);
  }
  const files = entries.map((e) => e.path);
  const guard = await guardInputs(files);
  problems.push(...guard.problems);
  const gone = new Set(guard.problems.map((p) => p.path));
  let failed = problems.length > 0;
  for (const p of problems) io.err(`${p.path}: error: ${p.message}\n`);

  // 1. Read every input (reading only) to learn its status, format, target and output name; nothing is held.
  const items: Item[] = problems.map((p) => ({ input: p.path, status: "failed", error: p.message, changes: [], diagnostics: [] }));
  for (const { path: file, under } of entries) {
    if (gone.has(file)) continue;
    try {
      const lifted = command.read(await readBytes(file), basename(file));
      const { decided, notApplied } = replay(lifted);
      const open = lifted.report.changes.filter((c) => c.kind === "judgement" && !decided.includes(c.id)).map((c) => c.id);
      const base = { input: file, form: lifted.report.form, diagnostics: [], ...(opts.decisions === undefined ? {} : { notApplied }) };
      if (open.length && opts.guesses === "fail") {
        items.push({ ...base, status: "skipped", changes: lifted.report.changes, open });
        continue;
      }
      const format = chooseFormat(opts.format, lifted.kind, lifted.source.container);
      const target = (opts.target as CardTarget | undefined) ?? defaultTarget(format);
      checkTarget(lifted.kind, format, target);
      items.push({ ...base, status: "written", changes: [], format, target, kind: lifted.kind, sha256: lifted.source.sha256, open, ...(under === undefined ? {} : { under }) });
    } catch (e) {
      if (e instanceof CardError && under !== undefined) {
        notV4.push(file);
        io.out(`${file}: skipped, ${e.message}\n`);
        continue;
      }
      const message = e instanceof CardError || e instanceof WriteError || e instanceof PatchError ? e.message : readFailure(e);
      if (message === null) throw e;
      items.push({ input: file, status: "failed", error: message, changes: [], diagnostics: [] });
    }
  }
  // Nothing left to convert still goes through planning, so a requested report is checked and written.
  const nothing = !items.length;

  // 2. Check every output before writing any (names only). A directory's files keep their folders under -o.
  const ready = items.filter((i) => i.status === "written");
  const targets: Target[] = ready.map((i) => ({ path: join(opts.out!, i.under ?? "", outputName(basename(i.input), i.kind!, i.format!, i.target!)), kind: "card", from: i.input }));
  if (opts.report) targets.push({ path: opts.report, kind: "report", from: "the report" });
  let planned: Planned[];
  try {
    planned = await planOutputs(guard, targets, opts.force);
  } catch (e) {
    if (e instanceof SafetyError) {
      const earlier = e.message.includes("is an input") && guard.inputs.some((i) => OUTPUT_NAME.test(basename(i.path)));
      return fail(`refusing to run, nothing was written:\n${e.message}${earlier ? "\nSome inputs are earlier ccedit outputs (named <name>.<target>.<ext>); leave them out of the inputs or use another -o folder." : ""}`);
    }
    const message = readFailure(e);
    if (message === null) throw e;
    return fail(`refusing to run, nothing was written:\n${message}`);
  }

  // 3. Write, one card at a time: re-read, check it is the file pass 1 saw, read again, write, let go.
  for (const [n, item] of ready.entries()) {
    const plan = planned[n]!;
    try {
      const bytes = await readBytes(item.input);
      if (sha256(bytes) !== item.sha256) throw new SafetyError("input changed during the run; not written");
      const lifted = command.read(bytes, basename(item.input));
      item.changes = lifted.report.changes;
      const replayed = replay(lifted);
      const doc = applyGuesses(replayed.doc, lifted.report, opts.guesses === "reject" ? "reject" : "accept", new Set(replayed.decided));
      const provenance = opts.provenance
        ? { provenance: { sha256: lifted.source.sha256, fileName: lifted.source.fileName, form: lifted.report.form, converter: CORE_VERSION } }
        : {};
      const written = writeCard(doc, lifted.binaries, item.format!, { target: item.target!, v4Only: opts.v4Only as "keep" | "drop", ...provenance });
      await writeOutput(guard, plan, written.bytes);
      item.output = plan.path;
      item.changes = [...item.changes, ...written.changes];
      item.diagnostics = validate(written.doc, lifted.kind);
    } catch (e) {
      const message = e instanceof WriteError || e instanceof SafetyError || e instanceof CardError || e instanceof PatchError ? e.message : readFailure(e);
      if (message === null) throw e;
      item.status = "failed";
      item.error = message;
    }
  }

  // 4. Report and summary.
  const plain: ReportItem[] = items.map(({ under: _u, sha256: _s, format: _f, target: _t, kind: _k, open: _o, ...rest }) => rest);
  if (opts.report) {
    const text = opts.report.endsWith(".md") ? reportMarkdown(plain, earlierOutputs, command.name, notV4) : reportJson(plain, earlierOutputs, notV4);
    try {
      await writeOutput(guard, planned.at(-1)!, new TextEncoder().encode(text));
    } catch (e) {
      const message = e instanceof SafetyError ? e.message : readFailure(e);
      if (message === null) throw e;
      failed = true;
      io.err(`${command.name}: the report was not written: ${message}\n`);
    }
  }
  const lines: string[] = nothing
    ? [`${command.name}: nothing to ${command.name} (every card found is an earlier ccedit output${notV4.length ? " or not a V4 card" : ""})`]
    : [];
  for (const item of items) {
    const judgements = item.changes.filter((c) => c.kind === "judgement");
    const open = judgements.filter((c) => item.open?.includes(c.id));
    const unmatched = item.notApplied?.length ? `, ${item.notApplied.length} decision${item.notApplied.length === 1 ? "" : "s"} not applied` : "";
    if (item.status === "written") {
      const decided = judgements.length - open.length;
      const how = [
        ...(decided ? [`${decided} from --decisions`] : []),
        ...(open.length ? [`${open.length} ${opts.guesses === "reject" ? "undone" : "kept"}`] : []),
      ].join(", ");
      lines.push(`${item.input} → ${item.output} (${item.changes.length} changes${judgements.length ? `, ${judgements.length} judgements ${decided ? `(${how})` : how}` : ""}${unmatched})`);
      for (const d of item.diagnostics) lines.push(`  ${d.severity} ${d.path} ${d.message} [${d.rule}]`);
    } else if (item.status === "skipped") {
      lines.push(`${item.input}: skipped, ${open.length} judgement${open.length === 1 ? "" : "s"} need review (use --guesses accept or reject):`);
      for (const j of open) lines.push(`  ${j.path}: ${j.message}`);
    } else lines.push(`${item.input}: failed: ${item.error}`);
  }
  io.out(`${lines.join("\n")}\n`);
  failed ||= items.some((i) => i.status === "failed" || i.diagnostics.some((d) => d.severity === "error"));
  return failed ? 1 : items.some((i) => i.status === "skipped") ? 2 : 0;
}
```

`packages/cli/src/commands/upgrade.ts`:
```ts
import { liftFile, OUTPUT_TARGETS } from "@ccedit/core";
import type { Io } from "../io.ts";
import { convert, type ConvertCommand } from "./convert.ts";

const HELP = `ccedit upgrade <file|dir>… -o <dir> [options]

Converts cards to Card V4 and writes them as new files named <name>.<target>.<ext>. The input files are never
written, replaced, renamed or deleted.

  -o, --out <dir>                  where to write (required; created if missing; may be the inputs' folder).
                                   Files found in a directory keep their sub-folders under <dir>; earlier
                                   ccedit outputs found there (named *.v4.*, *.v4+v31.* or *.v31.* and carrying
                                   provenance) are skipped, not read as inputs
  --target v4|v4+v31|v31           what to write (default: v4+v31 for PNG and CHARX, v4 for JSON). v4+v31 adds a
                                   V3.1 copy (a ccv3 chunk, or card.json) for applications that don't read V4;
                                   v31 writes V3.1 only. No chara (V2) chunk is ever written
  --v4-only keep|drop              for v4+v31 and v31: what V3.1 has no place for is kept under
                                   extensions.ccedit.v4 (default) or dropped (listed as a loss)
  --format same|json|png|charx     container to write (default same; lorebooks are always json)
  --decisions <file.json>          replay a decisions file from the web app before --guesses
  --guesses fail|accept|reject     cards with judgement changes left: skip them (default), keep the readings, or undo them
  --report <file.json|file.md>     write the report
  --no-provenance                  leave out extensions.ccedit.source
  -r, --recursive                  read directories recursively
  --force                          replace earlier outputs (never inputs)
`;

const UPGRADE: ConvertCommand = {
  name: "upgrade",
  help: HELP,
  read: (bytes, fileName) => liftFile(bytes, fileName),
  // Every target: an in-place re-run must never read any earlier output as a card to upgrade.
  earlierTargets: async () => OUTPUT_TARGETS,
};

export const upgrade = (args: readonly string[], io: Io): Promise<number> => convert(UPGRADE, args, io);
```

`packages/cli/src/commands/export.ts`:
```ts
import { defaultTarget, detect, liftFile, unpack, type Target } from "@ccedit/core";
import type { Io } from "../io.ts";
import { readBytes } from "../inputs.ts";
import { CardError, chooseFormat, convert, type ConvertCommand } from "./convert.ts";

const HELP = `ccedit export <file|dir>… -o <dir> [options]

Writes V4 cards (and V4 lorebooks) to another target or container, as new files named <name>.<target>.<ext>.
Reads V4 only: a card named as an operand that isn't V4 fails ("run ccedit upgrade"). Nothing is converted beyond what a V4 reader
does. The input files are never written, replaced, renamed or deleted.

  -o, --out <dir>                  where to write (required; created if missing; may be the inputs' folder).
                                   Files found in a directory keep their sub-folders under <dir>; earlier
                                   ccedit outputs of the target being written (named <name>.<target>.<ext> and
                                   carrying provenance) are skipped, and so are cards there that aren't V4
                                   (one line each); upgrade outputs of other targets are read as inputs
  --target v4|v4+v31|v31           what to write (default: v4+v31 for PNG and CHARX, v4 for JSON)
  --v4-only keep|drop              for v4+v31 and v31: what V3.1 has no place for is kept under
                                   extensions.ccedit.v4 (default) or dropped (listed as a loss)
  --format same|json|png|charx     container to write (default same; lorebooks are always json)
  --report <file.json|file.md>     write the report
  --no-provenance                  leave out extensions.ccedit.source
  -r, --recursive                  read directories recursively
  --force                          replace earlier outputs (never inputs)
`;

const EXPORT: ConvertCommand = {
  name: "export",
  help: HELP,
  read(bytes, fileName) {
    const lifted = liftFile(bytes, fileName);
    if (lifted.report.form !== "v4" && lifted.report.form !== "lorebook-v4") throw new CardError("not a V4 card; run ccedit upgrade");
    return lifted;
  },
  // Only the target this file would be written as: an upgrade's .v4. or .v4+v31. outputs are what export reads.
  async earlierTargets(path, opts): Promise<readonly Target[]> {
    try {
      const unpacked = unpack(await readBytes(path));
      const format = chooseFormat(opts.format, detect(unpacked.chosen.json).kind, unpacked.container);
      return [(opts.target as Target | undefined) ?? defaultTarget(format)];
    } catch {
      return []; // unreadable: not an earlier output; pass 1 reports it
    }
  },
};

export const exportCommand = (args: readonly string[], io: Io): Promise<number> => convert(EXPORT, args, io);
```

`packages/cli/src/main.ts` — add after `import { upgrade } from "./commands/upgrade.ts";`:
```ts
import { exportCommand } from "./commands/export.ts";
```
replace the command table:
```ts
const COMMANDS: Record<string, (args: readonly string[], io: Io) => Promise<number>> = { inspect, validate, upgrade };
```
with:
```ts
const COMMANDS: Record<string, (args: readonly string[], io: Io) => Promise<number>> = { inspect, validate, upgrade, export: exportCommand };
```
and in `USAGE`, after the `upgrade` line, add:
```text
  export <in…> -o <dir>           write V4 cards as V4 + V3.1 or V3.1 (never touches the inputs)
```

`packages/cli/src/report.ts`:
```ts
import { CORE_VERSION, type Change, type Diagnostic, type SourceForm } from "@ccedit/core";

export interface ReportItem {
  input: string;
  status: "written" | "skipped" | "failed";
  output?: string;
  error?: string;
  /** --decisions: keys of decisions that matched no judgement of this card (main §10.1). */
  notApplied?: string[];
  form?: SourceForm;
  changes: Change[];
  diagnostics: Diagnostic[];
}

/** `earlierOutputs`: files found in a directory that were skipped as earlier ccedit outputs; `notV4`: files found in
 * a directory that export skipped as not V4 (each listed only when any). */
export function reportJson(items: readonly ReportItem[], earlierOutputs: readonly string[] = [], notV4: readonly string[] = []): string {
  const skipped = { ...(earlierOutputs.length ? { skippedEarlierOutputs: earlierOutputs } : {}), ...(notV4.length ? { skippedNotV4: notV4 } : {}) };
  return `${JSON.stringify({ tool: "ccedit", version: CORE_VERSION, items, ...skipped }, null, 2)}\n`;
}

const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");

export function reportMarkdown(items: readonly ReportItem[], earlierOutputs: readonly string[] = [], command: "upgrade" | "export" = "upgrade", notV4: readonly string[] = []): string {
  const parts = [`# ccedit ${command} report\n\nccedit ${CORE_VERSION}\n`];
  if (!items.length) parts.push(`Nothing was ${command === "upgrade" ? "upgraded" : "exported"}.\n`);
  if (earlierOutputs.length) {
    parts.push("## Skipped: earlier ccedit outputs\n", ...earlierOutputs.map((p) => `- ${p}`), "");
  }
  if (notV4.length) {
    parts.push("## Skipped: not V4 cards (run ccedit upgrade)\n", ...notV4.map((p) => `- ${p}`), "");
  }
  for (const item of items) {
    parts.push(`## ${item.input}\n`);
    parts.push(`- status: ${item.status}${item.output ? ` → ${item.output}` : ""}${item.error ? ` (${item.error})` : ""}`);
    if (item.form) parts.push(`- source form: ${item.form}`);
    if (item.notApplied?.length) parts.push(`- decisions not applied: ${item.notApplied.map((k) => `\`${k}\``).join(", ")}`);
    parts.push("");
    if (item.changes.length) {
      parts.push("| kind | step | path | message |", "|---|---|---|---|");
      for (const c of item.changes) parts.push(`| ${c.kind} | ${c.step} | ${cell(c.path)} | ${cell(c.message)} |`);
      parts.push("");
    }
    for (const d of item.diagnostics) parts.push(`- ${d.severity} ${d.path}: ${d.message} [${d.rule}]`);
    if (item.diagnostics.length) parts.push("");
  }
  return `${parts.join("\n")}\n`;
}
```

`packages/cli/src/safety.ts` — in `isEarlierOutput` replace:
```ts
      if (text.startsWith("# ccedit upgrade report")) return true;
```
with:
```ts
      if (/^# ccedit (?:upgrade|export) report\n/.test(text)) return true;
```

- [ ] **Step 6: Run them, expect PASS**

Run: `pnpm exec vitest run packages/core/test/decisions.test.ts packages/core/test/names.test.ts packages/cli && pnpm exec vitest run packages/workspace && pnpm build && pnpm typecheck && pnpm test`
Expected: `Tests  107 passed (107)`, then `Tests  181 passed (181)`, build and typecheck exit 0, whole suite passes.

Smoke check: `node packages/cli/dist/main.js export --help` prints the export help; `node packages/cli/dist/main.js upgrade fixtures/golden/inputs/v31-keys.json -o <tmp>/out --target v31 --guesses accept` writes `<tmp>/out/v31-keys.v31.json`, and `export` of that file fails it with "not a V4 card; run ccedit upgrade".

- [ ] **Step 7: Commit**

```bash
git add packages/core/src/names.ts packages/core/src/decisions.ts packages/core/src/lift/file.ts packages/core/src/index.ts packages/core/test/names.test.ts packages/core/test/decisions.test.ts packages/workspace/src/decisions.ts packages/workspace/src/review.ts packages/workspace/src/types.ts packages/cli/src packages/cli/test
git commit -m "CLI: --target, --v4-only, --decisions and ccedit export"
```

---

### Task 3: Lint rules A — the five decorator rules

**Goal:** Core gains `decorator-after-body`, `decorator-unescaped-comma`, `decorator-unknown-no-fallback`, `decorator-bad-value` and `decorator-in-translation` (main §8 table; V4 §8.6, §9.1–§9.3), one file per rule under `packages/core/src/validate/rules/`, registered in `RULES`. The existing `entry-id-missing-or-duplicate` rule moves into `rules/` as well, so every rule lives the same way, and `LintRule.check` gains the `ValidateOptions` argument Task 4 needs.

**Files:**
- Create: `packages/core/src/validate/rule.ts` (`LintRule`, `ValidateOptions`), `packages/core/src/validate/walk.ts` (entry/book/data helpers shared by rules), `packages/core/src/validate/pattern.ts` (`splitPattern`, `patternProblem`: compile `/pattern/flags`, never run)
- Create: `packages/core/src/validate/rules/entry-id-missing-or-duplicate.ts` (moved out of lint.ts unchanged in behaviour), `rules/decorator-after-body.ts`, `rules/decorator-unescaped-comma.ts`, `rules/decorator-unknown-no-fallback.ts`, `rules/decorator-bad-value.ts`, `rules/decorator-in-translation.ts`
- Modify: `packages/core/src/validate/lint.ts` (now only `RULES` and `quickFix`; full new file), `packages/core/src/validate/index.ts` (`validate(doc, kind, options?)`; full new file), `packages/core/src/index.ts` (export `ValidateOptions`)
- Create (tests): `packages/core/test/helpers/lint.ts`, `packages/core/test/lint-decorators.test.ts`, `packages/core/test/lint-rules.test.ts`
- Modify (test): `packages/core/test/validate.test.ts` (the golden "lifted %s is valid" check becomes "no errors", plus one test pinning the corpus's warnings and notes)

**Acceptance Criteria:**
- [ ] Each rule reports its main §8 severity and spec ref: after-body warning §9.1, unescaped-comma warning §9.1, unknown-no-fallback info §9.2, bad-value error (the table's `specRef`, §9.3), in-translation warning §8.6; diagnostics point at the entry's `content` (or the translation's `content`)
- [ ] Quick fixes: after-body moves the late `@@name` lines (with their `@@@` fallbacks) to the end of the leading run and keeps the text; unescaped-comma rewrites the list with `\,`; in-translation removes the leading run from the translated content. unknown-no-fallback and bad-value have none. Fixing one diagnostic at a time ends with none of that rule
- [ ] unescaped-comma only flags a split the author clearly meant: the joined text is one of the entry's `keys`, or (with `use_regex`) the joined items form a valid `/pattern/flags` that the first piece alone is not
- [ ] One file per rule in `validate/rules/`, file name = rule id, each exporting exactly one `LintRule`, all registered in `RULES` (test enforces it); `entry-id-missing-or-duplicate` behaves as before (lint-fix.test.ts unchanged and green)
- [ ] Golden: every lifted corpus card has no **errors**; the only non-error diagnostic on the corpus is `v3-lorebook-decorators.json` `decorator-after-body` (its `@@scan_depth 3` comes after the text in the source card)
- [ ] Purity test stays green (rules use no `node:`/DOM)

**Verify:** `pnpm test && pnpm typecheck` → all pass, exit 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/core/test/helpers/lint.ts`:
```ts
import { liftJson } from "../../src/lift/lift.ts";
import { applyPatch } from "../../src/patch.ts";
import { quickFix, validate, type ValidateOptions } from "../../src/validate/index.ts";
import type { JsonObject } from "../../src/json.ts";
import type { Diagnostic } from "../../src/model.ts";

/** A lorebook entry with every required field; `fields` override them. */
export const entry = (fields: JsonObject = {}): JsonObject => ({
  id: "e", keys: [], use_regex: false, enabled: true, content: "", insertion_order: 0, extensions: {}, ...fields,
});

/** A valid V4 card (lifted from a minimal V3 one) with `data` fields set on top. */
export function card(data: JsonObject = {}): JsonObject {
  const doc = liftJson({ spec: "chara_card_v3", data: { name: "M" } }).doc;
  Object.assign(doc.data as JsonObject, data);
  return doc;
}

/** A card whose lorebook holds `entries`. */
export const withEntries = (...entries: JsonObject[]): JsonObject => card({ character_book: { extensions: {}, entries } });

/** A standalone V4 lorebook holding `entries`. */
export const book = (...entries: JsonObject[]): JsonObject => ({ spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries } });

/** The diagnostics of one rule. */
export const found = (doc: JsonObject, rule: string, kind: "card" | "lorebook" = "card", options: ValidateOptions = {}): Diagnostic[] =>
  validate(doc, kind, options).filter((d) => d.rule === rule);

/** Applies the quick fix of each diagnostic of `rule`, one at a time, until none is left (at most 10 rounds). */
export function fixAll(doc: JsonObject, rule: string, kind: "card" | "lorebook" = "card"): JsonObject {
  for (let round = 0; round < 10; round++) {
    const first = found(doc, rule, kind)[0];
    if (!first) return doc;
    const ops = quickFix(doc, kind, first);
    if (!ops) throw new Error(`no quick fix for ${JSON.stringify(first)}`);
    doc = applyPatch(doc, ops);
  }
  throw new Error(`${rule} still reported after 10 fixes`);
}

/** The content of entry `i` of a card's lorebook. */
export const contentOf = (doc: JsonObject, i = 0): unknown =>
  (((doc.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[i]!.content;
```

`packages/core/test/lint-decorators.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { quickFix, RULES, validate } from "../src/validate/index.ts";
import { parseRun, bodyText } from "../src/decorator-run.ts";
import type { JsonObject } from "../src/json.ts";
import { book, contentOf, entry, fixAll, found, withEntries } from "./helpers/lint.ts";

const rule = (id: string) => RULES.find((r) => r.id === id);

describe("decorator-after-body (warning, §9.1)", () => {
  const ID = "decorator-after-body";
  test("flags @@ lines after the text, one diagnostic per entry", () => {
    const doc = withEntries(entry({ content: "@@depth 2\n\nText\n@@role system\n@@@role user\nMore\n@@scan_depth 3" }));
    expect(found(doc, ID)).toEqual([{
      rule: ID, severity: "warning", path: "/data/character_book/entries/0/content", specRef: "§9.1",
      message: '2 lines starting with @@ come after the entry\'s text ("@@role system", …), so they are text and not decorators.',
    }]);
  });
  test("a run at the start, @@@ lines and plain text are fine", () => {
    expect(found(withEntries(entry({ content: "@@depth 2\n@@@depth 3\n\nText with @@ inside\n@@@ not a decorator" })), ID)).toEqual([]);
    expect(found(withEntries(entry({ content: "No decorators." })), ID)).toEqual([]);
  });
  test("quick fix moves the lines (and their fallbacks) to the end of the run and keeps the text", () => {
    const doc = withEntries(entry({ content: "@@depth 2\n\nText\n@@role system\n@@@role user\nMore" }));
    const fixed = fixAll(doc, ID);
    expect(contentOf(fixed)).toBe("@@depth 2\n@@role system\n@@@role user\n\nText\nMore");
    const run = parseRun(contentOf(fixed) as string);
    expect(run.lines.map((l) => l.name)).toEqual(["depth", "role"]);
    expect(run.lines[1]!.fallbacks.map((l) => l.args)).toEqual([["user"]]);
    expect(bodyText(run)).toBe("Text\nMore");
  });
  test("quick fix on an entry with no run starts one", () => {
    const fixed = fixAll(withEntries(entry({ content: "\nText\n@@activate" })), ID);
    expect(contentOf(fixed)).toBe("@@activate\n\nText");
  });
  test("quick fix in a standalone lorebook", () => {
    const fixed = fixAll(book(entry({ content: "Text\n@@depth 1" })), ID, "lorebook");
    expect(((fixed.data as JsonObject).entries as JsonObject[])[0]!.content).toBe("@@depth 1\n\nText");
  });
});

describe("decorator-unescaped-comma (warning, §9.1)", () => {
  const ID = "decorator-unescaped-comma";
  test("an item the entry's keys show was meant as one key", () => {
    const doc = withEntries(entry({ keys: ["the old, ruined tower"], content: "@@additional_keys castle,the old, ruined tower\nText" }));
    expect(found(doc, ID)).toEqual([{
      rule: ID, severity: "warning", path: "/data/character_book/entries/0/content", specRef: "§9.1",
      message: '@@additional_keys splits "the old, ruined tower" at a comma; write the comma as \\, to keep it one key.',
    }]);
  });
  test("a regular expression split at its comma, with use_regex", () => {
    const doc = withEntries(entry({ use_regex: true, keys: ["/x/"], content: "@@exclude_keys /a{1,3}/i,/b/\nText" }));
    expect(found(doc, ID).map((d) => d.message)).toEqual(['@@exclude_keys splits "/a{1,3}/i" at a comma; write the comma as \\, to keep it one key.']);
  });
  test("escaped commas, ordinary lists and non-list decorators are fine", () => {
    expect(found(withEntries(entry({ keys: ["the old, ruined tower"], content: "@@additional_keys castle,the old\\, ruined tower\nT" })), ID)).toEqual([]);
    expect(found(withEntries(entry({ keys: ["castle"], content: "@@additional_keys castle,keep,tower\nT" })), ID)).toEqual([]);
    expect(found(withEntries(entry({ keys: ["a, b"], content: "@@position a, b\nT" })), ID)).toEqual([]);
    // Without use_regex the items are plain keys, so a regex-looking pair is not joined.
    expect(found(withEntries(entry({ content: "@@exclude_keys /a{1,3}/i\nT" })), ID)).toEqual([]);
  });
  test("quick fix escapes the comma and leaves the other lines as written", () => {
    const doc = withEntries(entry({ keys: ["the old, ruined tower"], content: "@@depth  2\n@@additional_keys castle, the old, ruined tower\n\nText" }));
    const fixed = fixAll(doc, ID);
    expect(contentOf(fixed)).toBe("@@depth  2\n@@additional_keys castle,the old\\, ruined tower\n\nText");
    expect(parseRun(contentOf(fixed) as string).lines[1]!.args).toEqual(["castle", "the old, ruined tower"]);
  });
  test("quick fix of a regex item", () => {
    const doc = withEntries(entry({ use_regex: true, keys: ["/x/"], content: "@@exclude_keys /a{1,3}/i,/b/\nText" }));
    expect(contentOf(fixAll(doc, ID))).toBe("@@exclude_keys /a{1\\,3}/i,/b/\nText");
  });
});

describe("decorator-unknown-no-fallback (info, §9.2)", () => {
  const ID = "decorator-unknown-no-fallback";
  test("an unknown decorator with no fallback", () => {
    expect(found(withEntries(entry({ content: "@@myapp_delay 4\n@@depth 2\nT" })), ID)).toEqual([{
      rule: ID, severity: "info", path: "/data/character_book/entries/0/content", specRef: "§9.2",
      message: "@@myapp_delay is not a V4 decorator and has no @@@ fallback; applications that don't know it ignore it.",
    }]);
  });
  test("an unknown decorator with a fallback, and known decorators, are fine", () => {
    expect(found(withEntries(entry({ content: "@@myapp_delay 4\n@@@activate_only_after 4\nT" })), ID)).toEqual([]);
    expect(found(withEntries(entry({ content: "@@depth 2\n@@activate\nT" })), ID)).toEqual([]);
  });
  test("no quick fix", () => {
    const doc = withEntries(entry({ content: "@@x\nT" }));
    expect(rule(ID)?.fix).toBeUndefined();
    expect(quickFix(doc, "card", found(doc, ID)[0]!)).toBeUndefined();
  });
});

describe("decorator-bad-value (error, §9.3)", () => {
  const ID = "decorator-bad-value";
  test("wrong shapes, fallbacks included", () => {
    const doc = withEntries(entry({ content: "@@depth two\n@@@depth\n@@activate now\n@@role narrator\n@@additional_keys\nT" }));
    expect(found(doc, ID).map((d) => [d.severity, d.message])).toEqual([
      ["error", "@@depth takes a whole number."],
      ["error", "@@depth takes a whole number."],
      ["error", "@@activate takes no value."],
      ["error", "@@role takes one of system, user, assistant."],
      ["error", "@@additional_keys takes a list of keys."],
    ]);
  });
  test("good values, open enums and unknown decorators are fine", () => {
    const doc = withEntries(entry({ content: "@@depth -1\n@@role system\n@@position myapp_top\n@@probability 150\n@@additional_keys a,b\n@@whatever x y\nT" }));
    expect(found(doc, ID)).toEqual([]);
  });
  test("no quick fix", () => {
    expect(rule(ID)?.fix).toBeUndefined();
  });
});

describe("decorator-in-translation (warning, §8.6)", () => {
  const ID = "decorator-in-translation";
  const translated = (content: string) => withEntries(entry({ content: "@@depth 2\nBase", localizations: { fr: { content }, de: { content: "Gut" } } }));
  test("a translated content that begins with decorators", () => {
    expect(found(translated("@@depth 4\n\nTexte"), ID)).toEqual([{
      rule: ID, severity: "warning", path: "/data/character_book/entries/0/localizations/fr/content", specRef: "§8.6",
      message: "The fr translation begins with decorators; they are written in the entry's own content only, and readers ignore them here.",
    }]);
  });
  test("plain translations are fine", () => {
    expect(found(translated("Texte avec @@ dedans"), ID)).toEqual([]);
  });
  test("quick fix removes the run and the empty lines after it", () => {
    const fixed = fixAll(translated("@@depth 4\n@@role user\n\nTexte"), ID);
    const loc = (((fixed.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[0]!.localizations as JsonObject;
    expect(loc).toEqual({ fr: { content: "Texte" }, de: { content: "Gut" } });
    expect(validate(fixed, "card")).toEqual([]);
  });
});
```

`packages/core/test/lint-rules.test.ts`:
```ts
import { expect, test } from "vitest";
import { readdirSync } from "node:fs";
import { RULES } from "../src/validate/index.ts";
import type { LintRule } from "../src/validate/rule.ts";

const dir = new URL("../src/validate/rules/", import.meta.url);
const files = readdirSync(dir).filter((f) => f.endsWith(".ts")).sort();

test("one file per rule under validate/rules/, each registered in RULES", async () => {
  expect(files.map((f) => f.replace(/\.ts$/, ""))).toEqual(RULES.map((r) => r.id).sort());
  for (const file of files) {
    const mod = (await import(new URL(file, dir).href)) as Record<string, LintRule>;
    const rules = Object.values(mod);
    expect(rules.map((r) => r.id), file).toEqual([file.replace(/\.ts$/, "")]);
    expect(RULES).toContain(rules[0]);
  }
});

test("rule ids are unique", () => {
  expect(new Set(RULES.map((r) => r.id)).size).toBe(RULES.length);
});
```

`packages/core/test/validate.test.ts` (lifted golden cards must have no errors; their warnings and notes are pinned). Replace:
```ts

test.each(readdirSync(root).filter((f) => f.endsWith(".json")))("lifted %s is valid", (file) => {
  const { doc, kind } = liftJson(JSON.parse(readFileSync(new URL(file, root), "utf8")));
  expect(validate(doc, kind)).toEqual([]);
});
```
with:
```ts

const corpus = readdirSync(root).filter((f) => f.endsWith(".json")).sort();
const lifted = (file: string) => liftJson(JSON.parse(readFileSync(new URL(file, root), "utf8")));

test.each(corpus)("lifted %s has no errors", (file) => {
  const { doc, kind } = lifted(file);
  expect(validate(doc, kind).filter((d) => d.severity === "error")).toEqual([]);
});

// Warnings and notes are allowed on lifted cards: they point at what the source card itself says.
test("the lifted corpus's warnings and notes", () => {
  const notes = corpus.flatMap((file) => {
    const { doc, kind } = lifted(file);
    return validate(doc, kind).filter((d) => d.severity !== "error").map((d) => `${file} ${d.severity} ${d.rule} ${d.path}`);
  });
  expect(notes).toEqual([
    "v3-lorebook-decorators.json warning decorator-after-body /data/character_book/entries/0/content",
  ]);
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run packages/core/test/lint-decorators.test.ts packages/core/test/lint-rules.test.ts packages/core/test/validate.test.ts`
Expected: FAIL — `lint-rules.test.ts` can't read `src/validate/rules/` (ENOENT); the new rule ids report nothing (`expected [] to deeply equal …`) and `fixAll` changes nothing; the corpus test gets `[]` instead of the `decorator-after-body` line.

- [ ] **Step 3: Implement**

`packages/core/src/validate/rule.ts`:
```ts
import type { JsonObject } from "../json.ts";
import type { Diagnostic } from "../model.ts";
import type { PatchOp } from "../patch.ts";

/** What validate() knows beyond the document. `pending`: ids of the upgrade changes still awaiting a decision (the
 * sidecar's `pending`), for `unresolved-judgement`. */
export interface ValidateOptions {
  pending?: readonly string[];
}

/** A lint rule: one check over a V4 document, and optionally a quick fix for what it found. Add a rule by adding a
 * file under validate/rules/ and registering it in RULES (lint.ts). `fix` returns the ops that resolve diagnostic
 * `d` (one this rule reported for `doc`), or undefined when it has none for it. */
export interface LintRule {
  id: string;
  check(doc: JsonObject, kind: "card" | "lorebook", options: ValidateOptions): Diagnostic[];
  fix?(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined;
}
```

`packages/core/src/validate/walk.ts`:
```ts
import { dictOf, isObject, listed, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";

/** Where a document's lorebook entries are: `/data/character_book/entries` (card) or `/data/entries` (lorebook). */
export const entriesAt = (kind: "card" | "lorebook"): string[] =>
  kind === "lorebook" ? ["data", "entries"] : ["data", "character_book", "entries"];

/** The lorebook of a document: `data` (lorebook) or `data.character_book` (card), or a new empty object. */
export const bookOf = (doc: JsonObject, kind: "card" | "lorebook"): JsonObject =>
  kind === "lorebook" ? dictOf(doc.data) : dictOf(dictOf(doc.data).character_book);

export interface EntryAt {
  entry: JsonObject;
  index: number;
  /** The entry's JSON Pointer. */
  path: string;
}

/** Every lorebook entry that is an object, with its index and pointer. */
export function entriesOf(doc: JsonObject, kind: "card" | "lorebook"): EntryAt[] {
  const at = entriesAt(kind);
  return listed(bookOf(doc, kind).entries).flatMap((e, index) => (isObject(e) ? [{ entry: e, index, path: pointer(...at, index) }] : []));
}

/** The entry a diagnostic path points into (`<entries>/<i>/…`), or undefined. */
export function entryFor(doc: JsonObject, kind: "card" | "lorebook", path: string): EntryAt | undefined {
  const base = pointer(...entriesAt(kind));
  if (!path.startsWith(`${base}/`)) return undefined;
  const index = Number(path.slice(base.length + 1).split("/")[0]);
  if (!Number.isInteger(index)) return undefined;
  return entriesOf(doc, kind).find((e) => e.index === index);
}

/** The card's `data`, or undefined for a lorebook or a card without one. */
export const cardData = (doc: JsonObject, kind: "card" | "lorebook"): JsonObject | undefined =>
  kind === "card" && isObject(doc.data) ? doc.data : undefined;
```

`packages/core/src/validate/pattern.ts`:
```ts
/** A `/pattern/flags` text (V4 §8.3, §11.3) split into its parts, or undefined when it doesn't have that shape. */
export function splitPattern(text: string): { pattern: string; flags: string } | undefined {
  const last = text.lastIndexOf("/");
  if (!text.startsWith("/") || last < 1) return undefined;
  return { pattern: text.slice(1, last), flags: text.slice(last + 1) };
}

/** Why `text` is not a valid ECMAScript `/pattern/flags`, or undefined when it compiles. The pattern is compiled,
 * never run (main §9.3). */
export function patternProblem(text: string): string | undefined {
  const parts = splitPattern(text);
  if (!parts) return "It is not written as /pattern/flags.";
  try {
    new RegExp(parts.pattern, parts.flags);
    return undefined;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
```

`packages/core/src/validate/rules/entry-id-missing-or-duplicate.ts` (the rule that was in lint.ts, moved; it now uses walk.ts's `bookOf`/`entriesAt`):
```ts
import { clone, isIdLike, isObject, listed, type JsonObject } from "../../json.ts";
import { freshEntryId } from "../../lift/entry.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer, type PatchOp } from "../../patch.ts";
import { keepOriginal } from "../../recorder.ts";
import type { LintRule } from "../rule.ts";
import { bookOf, entriesAt } from "../walk.ts";

const ID = "entry-id-missing-or-duplicate";

/** §8.2: every entry has an id, and no two entries of a book share one (compared as text). */
export const entryIdMissingOrDuplicate: LintRule = {
  id: ID,
  check(doc, kind) {
    const base = pointer(...entriesAt(kind));
    const entries = listed(bookOf(doc, kind).entries);
    const seen = new Map<string, number[]>();
    const out: Diagnostic[] = [];
    entries.forEach((e, i) => {
      const id = isObject(e) ? e.id : undefined;
      if (!isIdLike(id)) {
        const message = id === undefined ? "This lorebook entry has no id." : `This lorebook entry has an invalid id (${JSON.stringify(id)}).`;
        out.push({ rule: ID, severity: "error", path: `${base}/${i}/id`, specRef: "§8.2", message });
        return;
      }
      seen.set(String(id), [...(seen.get(String(id)) ?? []), i]);
    });
    for (const [id, at] of seen) {
      if (at.length < 2) continue;
      for (const i of at) {
        out.push({ rule: ID, severity: "error", path: `${base}/${i}/id`, specRef: "§8.2", message: `The id ${JSON.stringify(id)} is used by ${at.length} entries.` });
      }
    }
    return out.sort((a, b) => a.path.localeCompare(b.path, "en", { numeric: true }));
  },
  /** Gives the entry a fresh id the way the lift does (§13.4 step 2): from its comment or name, else `entry-<n>`,
   * unique among the book's ids. */
  fix(doc, kind, d) {
    const at = entriesAt(kind);
    const match = new RegExp(`^${pointer(...at)}/(\\d+)/id$`).exec(d.path);
    if (!match) return undefined;
    const i = Number(match[1]);
    const entries = listed(bookOf(doc, kind).entries);
    const e = entries[i];
    if (!isObject(e)) return undefined;
    const taken = new Set(entries.flatMap((x) => (isObject(x) && isIdLike(x.id) ? [String(x.id)] : [])));
    const ops: PatchOp[] = [{ op: "add", path: pointer(...at, i, "id"), value: freshEntryId(e, i + 1, (c) => taken.has(c)) }];
    // An id that is present but not an id (1.5, {}, true) is kept under extensions.ccedit.original, as the lift does.
    if (e.id !== undefined && !isIdLike(e.id)) {
      const holder: JsonObject = { extensions: clone(e.extensions ?? {}) };
      keepOriginal(holder, "/id", e.id);
      ops.push({ op: "add", path: pointer(...at, i, "extensions"), value: holder.extensions! });
    }
    return ops;
  },
};
```

`packages/core/src/validate/rules/decorator-after-body.ts`:
```ts
import { bodyText, parseRun, serializeRun, withBodyText, withLines, type DecoratorLine } from "../../decorator-run.ts";
import { decoratorName } from "../../decorators.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf, entryFor } from "../walk.ts";

const ID = "decorator-after-body";
const noCr = (line: string) => (line.endsWith("\r") ? line.slice(0, -1) : line);
const isDecoratorLine = (line: string) => decoratorName(noCr(line)) !== null;

/** The `@@name` lines of the entry's text (after its leading run), each with the `@@@` lines right after it. */
function lateLines(content: string): { groups: string[][]; kept: string[] } {
  const lines = parseRun(content).body.split("\n");
  const groups: string[][] = [];
  const kept: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (!isDecoratorLine(line)) {
      kept.push(line);
      continue;
    }
    const group = [line];
    while (i + 1 < lines.length && lines[i + 1]!.startsWith("@@@")) group.push(lines[++i]!);
    groups.push(group);
  }
  return { groups, kept };
}

/** V4 §9.1: only the unbroken run of `@@` lines at the very start of `content` are decorators; an `@@name` line after
 * the text has begun is text. */
export const decoratorAfterBody: LintRule = {
  id: ID,
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (typeof entry.content !== "string") continue;
      const { groups } = lateLines(entry.content);
      if (groups.length === 0) continue;
      const first = JSON.stringify(noCr(groups[0]![0]!));
      const message = groups.length === 1
        ? `${first} comes after the entry's text, so it is text and not a decorator.`
        : `${groups.length} lines starting with @@ come after the entry's text (${first}, …), so they are text and not decorators.`;
      out.push({ rule: ID, severity: "warning", path: `${path}/content`, specRef: "§9.1", message });
    }
    return out;
  },
  /** Moves every such line (with its `@@@` fallbacks) to the end of the leading run. */
  fix(doc, kind, d) {
    const at = entryFor(doc, kind, d.path);
    if (!at || d.path !== `${at.path}/content` || typeof at.entry.content !== "string") return undefined;
    const run = parseRun(at.entry.content);
    const { groups, kept } = lateLines(at.entry.content);
    if (groups.length === 0) return undefined;
    const moved: DecoratorLine[] = groups.flatMap((g) => parseRun(g.join("\n")).lines);
    const rest = kept.join("\n");
    const text = run.lines.length > 0 ? bodyText({ lines: run.lines, body: rest }) : rest.replace(/^(?:[ \t]*\r?\n)+/, "");
    const lines = run.lines.length > 0 ? withLines(run, [...run.lines, ...moved]) : { lines: moved, body: "" };
    const value = serializeRun(withBodyText(lines, text));
    return [{ op: "replace", path: d.path, value }];
  },
};
```

`packages/core/src/validate/rules/decorator-unescaped-comma.ts`:
```ts
import { editLine, parseRun, serializeRun, type DecoratorLine } from "../../decorator-run.ts";
import { knownDecorator } from "../../decorator-table.ts";
import { decoratorValue } from "../../decorators.ts";
import { listed, type JsonObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { patternProblem, splitPattern } from "../pattern.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf, entryFor } from "../walk.ts";

const ID = "decorator-unescaped-comma";

/** The value's items as written, split at the commas §9.1 counts (not `\,`), escapes still in. */
function segments(value: string): string[] {
  const out: string[] = [];
  let cur = "";
  for (let i = 0; i < value.length; i++) {
    const c = value[i]!;
    if (c === "\\" && (value[i + 1] === "," || value[i + 1] === "\\")) {
      cur += c + value[++i]!;
    } else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out;
}
const unescape = (raw: string) => raw.replace(/\\([,\\])/g, "$1").trim();
const isRegexLiteral = (text: string) => splitPattern(text) !== undefined && patternProblem(text) === undefined;

/** The line's items with every run of items the author clearly meant as one key joined back into one item: the
 * joined text is one of the entry's `keys`, or (with `use_regex`) a valid `/pattern/flags` its first piece is not. */
function intended(line: DecoratorLine, keys: ReadonlySet<string>, regex: boolean): { args: string[]; joined: string[] } {
  const own = line.raw.replace(/\r$/, "").replace(/^@(?=@@)/, "");
  const segs = segments(decoratorValue(own) ?? "");
  const text = (i: number, j: number) => unescape(segs.slice(i, j + 1).join(","));
  /** The longest join that is a key; else, with use_regex, the shortest that completes a pattern. */
  const meant = (i: number): [number, string] | undefined => {
    for (let j = segs.length - 1; j > i; j--) if (keys.has(text(i, j))) return [j, text(i, j)];
    if (!regex || isRegexLiteral(unescape(segs[i]!))) return undefined;
    for (let j = i + 1; j < segs.length; j++) if (isRegexLiteral(text(i, j))) return [j, text(i, j)];
    return undefined;
  };
  const args: string[] = [];
  const joined: string[] = [];
  for (let i = 0; i < segs.length; ) {
    const found = meant(i);
    if (found) {
      args.push(found[1]);
      joined.push(found[1]);
      i = found[0] + 1;
    } else {
      const item = unescape(segs[i]!);
      if (item !== "") args.push(item);
      i++;
    }
  }
  return { args, joined };
}

const isList = (line: DecoratorLine) => line.kind === "known" && knownDecorator(line.name)?.shape === "list";
const allLines = (lines: DecoratorLine[]): DecoratorLine[] => lines.flatMap((l) => [l, ...allLines(l.fallbacks)]);
const context = (entry: JsonObject) => ({
  keys: new Set(listed(entry.keys).flatMap((k) => (typeof k === "string" && k.trim() !== "" ? [k.trim()] : []))),
  regex: entry.use_regex === true,
});

/** V4 §9.1: in a list value a comma separates items unless written `\,`. Flags an item split at a comma the author
 * plainly meant inside one key. */
export const decoratorUnescapedComma: LintRule = {
  id: ID,
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (typeof entry.content !== "string") continue;
      const { keys, regex } = context(entry);
      for (const line of allLines(parseRun(entry.content).lines).filter(isList)) {
        for (const key of intended(line, keys, regex).joined) {
          out.push({ rule: ID, severity: "warning", path: `${path}/content`, specRef: "§9.1",
            message: `@@${line.name} splits ${JSON.stringify(key)} at a comma; write the comma as \\, to keep it one key.` });
        }
      }
    }
    return out;
  },
  /** Escapes those commas in every list decorator of the entry. */
  fix(doc, kind, d) {
    const at = entryFor(doc, kind, d.path);
    if (!at || d.path !== `${at.path}/content` || typeof at.entry.content !== "string") return undefined;
    const { keys, regex } = context(at.entry);
    const run = parseRun(at.entry.content);
    let changed = false;
    const fixLine = (line: DecoratorLine): DecoratorLine => {
      const own = isList(line) ? editLine(line, intended(line, keys, regex).args) : line;
      const next = { ...own, fallbacks: own.fallbacks.map(fixLine) } as DecoratorLine;
      if (own !== line) changed = true;
      return next;
    };
    const lines = run.lines.map(fixLine);
    if (!changed) return undefined;
    return [{ op: "replace", path: d.path, value: serializeRun({ lines, body: run.body }) }];
  },
};
```

`packages/core/src/validate/rules/decorator-unknown-no-fallback.ts`:
```ts
import { parseRun } from "../../decorator-run.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf } from "../walk.ts";

const ID = "decorator-unknown-no-fallback";

/** V4 §9.2: an application that doesn't know a decorator treats the entry as if it weren't there, unless a `@@@`
 * fallback after it says what to do instead. */
export const decoratorUnknownNoFallback: LintRule = {
  id: ID,
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (typeof entry.content !== "string") continue;
      for (const line of parseRun(entry.content).lines) {
        if (line.kind !== "unknown" || line.fallbacks.length > 0) continue;
        out.push({ rule: ID, severity: "info", path: `${path}/content`, specRef: "§9.2",
          message: `@@${line.name} is not a V4 decorator and has no @@@ fallback; applications that don't know it ignore it.` });
      }
    }
    return out;
  },
};
```

`packages/core/src/validate/rules/decorator-bad-value.ts`:
```ts
import { parseRun, type DecoratorLine } from "../../decorator-run.ts";
import { argProblem, knownDecorator } from "../../decorator-table.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf } from "../walk.ts";

const ID = "decorator-bad-value";
const allLines = (lines: DecoratorLine[]): DecoratorLine[] => lines.flatMap((l) => [l, ...allLines(l.fallbacks)]);

/** V4 §9.3: a known decorator (or fallback) whose value has the wrong shape can't be applied. */
export const decoratorBadValue: LintRule = {
  id: ID,
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (typeof entry.content !== "string") continue;
      for (const line of allLines(parseRun(entry.content).lines)) {
        const known = line.kind === "known" ? knownDecorator(line.name) : undefined;
        const problem = known && argProblem(known, line.args);
        if (problem) out.push({ rule: ID, severity: "error", path: `${path}/content`, specRef: known.specRef, message: problem });
      }
    }
    return out;
  },
};
```

`packages/core/src/validate/rules/decorator-in-translation.ts`:
```ts
import { withoutDecorators } from "../../decorators.ts";
import { dictOf, isObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import type { LintRule } from "../rule.ts";
import { entryFor, entriesOf } from "../walk.ts";

const ID = "decorator-in-translation";

/** The entry's translated contents that begin with decorators: [tag, pointer, content]. */
function found(entryPath: string, locales: unknown): [string, string, string][] {
  return Object.entries(dictOf(locales)).flatMap(([tag, loc]) => {
    const content = isObject(loc) ? loc.content : undefined;
    return typeof content === "string" && withoutDecorators(content) !== content
      ? [[tag, `${entryPath}${pointer("localizations", tag, "content")}`, content] as [string, string, string]] : [];
  });
}

/** V4 §8.6: decorators are written in the entry's own content only; a translated content MUST NOT begin with them. */
export const decoratorInTranslation: LintRule = {
  id: ID,
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      for (const [tag, at] of found(path, entry.localizations)) {
        out.push({ rule: ID, severity: "warning", path: at, specRef: "§8.6",
          message: `The ${tag} translation begins with decorators; they are written in the entry's own content only, and readers ignore them here.` });
      }
    }
    return out;
  },
  /** Removes the leading run (and the empty lines after it) from that translation. */
  fix(doc, kind, d) {
    const at = entryFor(doc, kind, d.path);
    const hit = at && found(at.path, at.entry.localizations).find(([, p]) => p === d.path);
    return hit ? [{ op: "replace", path: d.path, value: withoutDecorators(hit[2]) }] : undefined;
  },
};
```

`packages/core/src/validate/lint.ts` (full new file):
```ts
import type { JsonObject } from "../json.ts";
import type { Diagnostic } from "../model.ts";
import type { PatchOp } from "../patch.ts";
import type { LintRule } from "./rule.ts";
import { decoratorAfterBody } from "./rules/decorator-after-body.ts";
import { decoratorBadValue } from "./rules/decorator-bad-value.ts";
import { decoratorInTranslation } from "./rules/decorator-in-translation.ts";
import { decoratorUnescapedComma } from "./rules/decorator-unescaped-comma.ts";
import { decoratorUnknownNoFallback } from "./rules/decorator-unknown-no-fallback.ts";
import { entryIdMissingOrDuplicate } from "./rules/entry-id-missing-or-duplicate.ts";

export type { LintRule, ValidateOptions } from "./rule.ts";

/** Every lint rule (main §8), one file each under rules/. */
export const RULES: readonly LintRule[] = [
  entryIdMissingOrDuplicate,
  decoratorAfterBody,
  decoratorUnescapedComma,
  decoratorUnknownNoFallback,
  decoratorBadValue,
  decoratorInTranslation,
];

/** The quick fix for diagnostic `d` of `doc`: the ops its rule's `fix` gives, or undefined when the rule has none. */
export function quickFix(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined {
  return RULES.find((r) => r.id === d.rule)?.fix?.(doc, kind, d);
}
```

`packages/core/src/validate/index.ts` (full new file):
```ts
import { isObject } from "../json.ts";
import type { Diagnostic } from "../model.ts";
import { RULES } from "./lint.ts";
import type { ValidateOptions } from "./rule.ts";
import { schemaDiagnostics } from "./schema.ts";

/** Schema errors, then lint diagnostics, for a V4 card or lorebook document. `options.pending` lists the upgrade
 * changes still awaiting a decision (for `unresolved-judgement`). */
export function validate(doc: unknown, kind: "card" | "lorebook", options: ValidateOptions = {}): Diagnostic[] {
  const lint = isObject(doc) ? RULES.flatMap((r) => r.check(doc, kind, options)) : [];
  return [...schemaDiagnostics(doc, kind), ...lint];
}
export { quickFix, RULES, type LintRule, type ValidateOptions } from "./lint.ts";
```

`packages/core/src/index.ts`: replace the line
```ts
export { quickFix, validate, RULES, type LintRule } from "./validate/index.ts";
```
with
```ts
export { quickFix, validate, RULES, type LintRule, type ValidateOptions } from "./validate/index.ts";
```

- [ ] **Step 4: Run the tests and see them pass**

Run: `pnpm vitest run packages/core/test`
Expected: PASS (lint-decorators 19 tests, lint-rules 2, validate, lint-fix and purity included).

Run: `pnpm test && pnpm typecheck`
Expected: all pass, exit 0 (the web Problems tests still see "No problems found." for their cards: none of the five rules fires on them).

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/validate packages/core/src/index.ts packages/core/test/helpers/lint.ts packages/core/test/lint-decorators.test.ts packages/core/test/lint-rules.test.ts packages/core/test/validate.test.ts
git commit -m "Lint: the five decorator rules, one file per rule"
```

### Task 4: Lint rules B — the other nine rules, and `validate`'s `pending` option

**Goal:** Core gains `stale-translation`, `legacy-placeholder`, `duplicate-standard-extension`, `main-icon-count`, `asset-rating-exceeds-card`, `inline-missing-alt`, `script-pattern-invalid`, `regex-key-invalid` and `unresolved-judgement` (main §8), the last fed by `validate(doc, kind, { pending })`. Core also exports the base-text fingerprints the Locales tab needs for "Mark as up to date" (`entryBaseHash`, `cardBaseHash`) and the pattern helpers the Scripts tab needs (`splitPattern`, `patternProblem`). The web Problems panel passes the card's pending judgements.

**Files:**
- Create: `packages/core/src/base-hash.ts` (`entryBaseText`, `entryBaseHash`, `baseField`, `cardBaseHash`, V4 §6.5/§8.6)
- Create: `packages/core/src/validate/rules/stale-translation.ts`, `legacy-placeholder.ts`, `duplicate-standard-extension.ts`, `main-icon-count.ts`, `asset-rating-exceeds-card.ts`, `inline-missing-alt.ts`, `script-pattern-invalid.ts`, `regex-key-invalid.ts`, `unresolved-judgement.ts`
- Modify: `packages/core/src/validate/lint.ts` (register the nine; full new file), `packages/core/src/lift/card.ts` (export `MACRO_TEXTS`, so legacy-placeholder checks exactly the texts the upgrade rewrites), `packages/core/src/index.ts` (append the helper exports)
- Modify: `apps/web/src/panels/ProblemsPanel.tsx` (pass `{ pending: record.upgrade?.pending }`; re-validate when the pending list changes)
- Create (test): `packages/core/test/lint-content.test.ts`
- Modify (tests): `packages/core/test/validate.test.ts` (two more pinned corpus notes), `apps/web/test/problems.test.tsx` and `apps/web/test/panel-actions.test.tsx` (cards without the `nsfw` judgement where a test expects "No problems found."; a new pending-judgement test)

**Acceptance Criteria:**
- [ ] Severities and refs per main §8: stale-translation warning §6.5/§8.6, legacy-placeholder warning §13.2, duplicate-standard-extension info §3.5, main-icon-count error §7.4, asset-rating-exceeds-card warning §7.8, inline-missing-alt info §7.8/§10.3, script-pattern-invalid error §11, regex-key-invalid error §8.3, unresolved-judgement warning §2.6
- [ ] Quick fixes: legacy-placeholder rewrites as the upgrade does (core `macros`); duplicate-standard-extension removes the `extensions` copy; asset-rating-exceeds-card raises the card's `rating` to its highest asset's. The other six have none. Applying every offered fix leaves a schema-valid document with no fixable diagnostic left
- [ ] stale-translation: entry translations compare `base_hash` with the fingerprint of (content without decorators + `\n` + each key); card locales compare `meta.base_hashes` per field (dotted keys like `user_pov.role`, greetings by index, `""` = not translated); a missing hash is never stale; changing only decorators doesn't make a translation stale
- [ ] script-pattern-invalid and regex-key-invalid only compile (`new RegExp`), never run: a catastrophic pattern validates in well under a second
- [ ] `validate(doc, kind, { pending })` adds one `unresolved-judgement` warning per pending change id, at the change's path (`step:path#n` → `path`); with no `pending` (CLI `validate` of files, CLI `upgrade` after `--guesses`) there is none; error counts (workspace summary, CLI exit code) are unchanged because the rule is a warning
- [ ] The Problems panel shows a pending judgement as a warning and drops it once the judgement is decided
- [ ] Golden corpus: no errors; non-error diagnostics are exactly `v3-assets.json` inline-missing-alt, `v3-lorebook-decorators.json` decorator-after-body, `v31-keys.json` stale-translation (its fixture hash is made up)

**Verify:** `pnpm test && pnpm typecheck` → all pass, exit 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/core/test/lint-content.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { applyPatch } from "../src/patch.ts";
import { quickFix, RULES, validate } from "../src/validate/index.ts";
import { cardBaseHash, entryBaseHash, entryBaseText } from "../src/base-hash.ts";
import { fingerprint } from "../src/text.ts";
import type { JsonObject } from "../src/json.ts";
import { book, card, entry, fixAll, found, withEntries } from "./helpers/lint.ts";

const rule = (id: string) => RULES.find((r) => r.id === id);
const icon = (name: string, extra: JsonObject = {}): JsonObject => ({ type: "icon", uri: "ccdefault:", name, ext: "png", ...extra });

describe("stale-translation (warning, §6.5, §8.6)", () => {
  const ID = "stale-translation";
  test("entry base text: content without its decorators, then each key on a line", () => {
    const e = entry({ content: "@@depth 2\n\nThe tower.", keys: ["tower", "keep"] });
    expect(entryBaseText(e)).toBe("The tower.\ntower\nkeep");
    expect(entryBaseHash(e)).toBe(fingerprint("The tower.\ntower\nkeep"));
  });
  test("an entry translation whose base_hash no longer matches", () => {
    const e = entry({ content: "The tower.", keys: ["tower"] });
    const doc = withEntries({ ...e, localizations: { fr: { content: "La tour.", base_hash: entryBaseHash({ ...e, content: "Old." }) } } });
    expect(found(doc, ID)).toEqual([{ rule: ID, severity: "warning", path: "/data/character_book/entries/0/localizations/fr", specRef: "§6.5, §8.6",
      message: "The fr translation of this entry was made from an older text." }]);
  });
  test("an up-to-date entry translation, one with no hash, and a decorator change are fine", () => {
    const e = entry({ content: "@@depth 2\nThe tower.", keys: ["tower"] });
    const hash = entryBaseHash(e);
    const doc = withEntries({ ...e, content: "@@depth 5\n@@role user\n\nThe tower.", localizations: { fr: { content: "La tour.", base_hash: hash }, de: { content: "Der Turm." } } });
    expect(found(doc, ID)).toEqual([]);
  });
  test("card locales: a field, a dotted field and one greeting by index", () => {
    const doc = card({
      description: "Now.", user_pov: { role: "A guard" }, alternate_greetings: ["Hi", "Hello"],
      localizations: { fr: {
        description: "Maintenant.", alternate_greetings: ["", "Salut"],
        meta: { origin: "author", base_hashes: {
          description: fingerprint("Before."), "user_pov.role": fingerprint("A thief"),
          alternate_greetings: ["", fingerprint("Hey")],
        } },
      } },
    });
    expect(found(doc, ID).map((d) => [d.path, d.message])).toEqual([
      ["/data/localizations/fr/description", "The fr translation of description was made from an older text."],
      ["/data/localizations/fr/user_pov/role", "The fr translation of user_pov.role was made from an older text."],
      ["/data/localizations/fr/alternate_greetings/1", "The fr translation of alternate_greetings[1] was made from an older text."],
    ]);
  });
  test("card locales that are up to date", () => {
    const data: JsonObject = { description: "Now.", alternate_greetings: ["Hi", "Hello"] };
    const doc = card({ ...data, localizations: { fr: { meta: { origin: "machine", base_hashes: {
      description: cardBaseHash(data, "description"), alternate_greetings: cardBaseHash(data, "alternate_greetings"),
    } } } } });
    expect(found(doc, ID)).toEqual([]);
  });
  test("no quick fix (mark as up to date is an editor action)", () => expect(rule(ID)?.fix).toBeUndefined());
});

describe("legacy-placeholder (warning, §13.2)", () => {
  const ID = "legacy-placeholder";
  const doc = () => card({
    description: "<BOT> waves at <user>.", first_mes: "Hi {{user}}", alternate_greetings: ["Hey", "<Char> nods"],
    depth_prompt: { prompt: "Stay <bot>.", depth: 4, role: "system" }, creator_notes: "<BOT> in notes is not a macro text",
    localizations: { fr: { description: "<BOT> salue" } },
    character_book: { extensions: {}, entries: [entry({ content: "<USER> enters", localizations: { de: { content: "<user> kommt" } } })] },
  });
  test("every macro text that still has <BOT>, <CHAR> or <USER>", () => {
    expect(found(doc(), ID).map((d) => d.path)).toEqual([
      "/data/description", "/data/alternate_greetings/1", "/data/depth_prompt/prompt", "/data/localizations/fr/description",
      "/data/character_book/entries/0/content", "/data/character_book/entries/0/localizations/de/content",
    ]);
  });
  test("other angle brackets and {{char}} are fine", () => {
    expect(found(card({ description: "<b>bold</b> {{char}} <botany>" }), ID)).toEqual([]);
  });
  test("quick fix rewrites them as the upgrade does", () => {
    const fixed = fixAll(doc(), ID);
    const data = fixed.data as JsonObject;
    expect(data.description).toBe("{{char}} waves at {{user}}.");
    expect(data.alternate_greetings).toEqual(["Hey", "{{char}} nods"]);
    expect((data.depth_prompt as JsonObject).prompt).toBe("Stay {{char}}.");
    expect(data.creator_notes).toBe("<BOT> in notes is not a macro text");
    expect(validate(fixed, "card")).toEqual([]);
  });
  test("lorebook entries", () => {
    expect(found(book(entry({ content: "<bot>" })), ID, "lorebook").map((d) => d.path)).toEqual(["/data/entries/0/content"]);
  });
});

describe("duplicate-standard-extension (info, §3.5)", () => {
  const ID = "duplicate-standard-extension";
  test("a standard value repeated in extensions", () => {
    const doc = card({ rating: "mature", talkativeness: 0.5, extensions: { rating: "mature", talkativeness: "0.5", depth_prompt: { prompt: "x", depth: 1 } } });
    expect(found(doc, ID)).toEqual([
      { rule: ID, severity: "info", path: "/data/extensions/rating", specRef: "§3.5",
        message: "extensions.rating repeats the card's rating field; only the field counts, and the two copies can come to disagree." },
      { rule: ID, severity: "info", path: "/data/extensions/talkativeness", specRef: "§3.5",
        message: "extensions.talkativeness repeats the card's talkativeness field; only the field counts, and the two copies can come to disagree." },
    ]);
  });
  test("a different value, or no field, is another application's data", () => {
    expect(found(card({ rating: "adult", extensions: { rating: "mature", narration: { person: "first" } } }), ID)).toEqual([]);
  });
  test("quick fix removes the copy from extensions", () => {
    const fixed = fixAll(card({ rating: "mature", extensions: { rating: "mature", keep: 1 } }), ID);
    expect((fixed.data as JsonObject).extensions).toEqual({ keep: 1 });
    expect((fixed.data as JsonObject).rating).toBe("mature");
  });
});

describe("main-icon-count (error, §7.4)", () => {
  const ID = "main-icon-count";
  test("two icons and none named main; two named main; two main backgrounds", () => {
    expect(found(card({ assets: [icon("a"), icon("b")] }), ID).map((d) => [d.severity, d.path, d.message])).toEqual([
      ["error", "/data/assets", 'The card has 2 icons and none is named "main"; exactly one must be.'],
    ]);
    expect(found(card({ assets: [icon("main"), icon("main")] }), ID).map((d) => d.message)).toEqual(['The card has 2 icons named "main"; exactly one must be.']);
    const bg = (name: string): JsonObject => ({ type: "background", uri: "ccdefault:", name, ext: "png" });
    expect(found(card({ assets: [bg("main"), bg("main")] }), ID).map((d) => d.message)).toEqual(['The card has 2 backgrounds named "main"; at most one may be.']);
  });
  test("one icon whatever its name, one main among several, and language variants not counted", () => {
    expect(found(card({ assets: [icon("portrait")] }), ID)).toEqual([]);
    expect(found(card({ assets: [icon("main"), icon("alt")] }), ID)).toEqual([]);
    expect(found(card({ assets: [icon("main"), icon("main", { lang: "fr", variant_of: "main" })] }), ID)).toEqual([]);
  });
  test("no quick fix", () => expect(rule(ID)?.fix).toBeUndefined());
});

describe("asset-rating-exceeds-card (warning, §7.8)", () => {
  const ID = "asset-rating-exceeds-card";
  test("an asset rated above the card, and a rated asset on an unrated card", () => {
    expect(found(card({ rating: "general", assets: [icon("main"), icon("x", { rating: "adult" })] }), ID)).toEqual([{
      rule: ID, severity: "warning", path: "/data/assets/1/rating", specRef: "§7.8",
      message: "This asset is rated adult, above the card's rating (general); readers treat the card as adult.",
    }]);
    expect(found(card({ assets: [icon("main", { rating: "general" })] }), ID).map((d) => d.message))
      .toEqual(["This asset is rated general, above the card, which has no rating; readers treat the card as general."]);
  });
  test("assets at or below the card's rating are fine", () => {
    expect(found(card({ rating: "mature", assets: [icon("main", { rating: "mature" }), icon("x", { rating: "general" })] }), ID)).toEqual([]);
  });
  test("quick fix raises the card's rating to its highest asset's", () => {
    const fixed = fixAll(card({ rating: "general", assets: [icon("main", { rating: "mature" }), icon("x", { rating: "adult" })] }), ID);
    expect((fixed.data as JsonObject).rating).toBe("adult");
  });
});

describe("inline-missing-alt (info, §7.8, §10.3)", () => {
  const ID = "inline-missing-alt";
  const inline = (extra: JsonObject = {}): JsonObject => ({ type: "inline", uri: "embeded://assets/other/image/smile.png", name: "smile", ext: "png", ...extra });
  test("an inline asset without alt text", () => {
    expect(found(card({ assets: [icon("main"), inline(), inline({ alt: "  " })] }), ID)).toEqual([
      { rule: ID, severity: "info", path: "/data/assets/1/alt", specRef: "§7.8, §10.3", message: 'The inline asset "smile" has no alt text, so {{asset::smile}} adds nothing to the prompt.' },
      { rule: ID, severity: "info", path: "/data/assets/2/alt", specRef: "§7.8, §10.3", message: 'The inline asset "smile" has no alt text, so {{asset::smile}} adds nothing to the prompt.' },
    ]);
  });
  test("an inline asset with alt text, and other types, are fine", () => {
    expect(found(card({ assets: [icon("main"), inline({ alt: "A smile" })] }), ID)).toEqual([]);
  });
  test("no quick fix", () => expect(rule(ID)?.fix).toBeUndefined());
});

describe("script-pattern-invalid (error, §11)", () => {
  const ID = "script-pattern-invalid";
  const script = (find: string): JsonObject => ({ find, replace: "", targets: ["ai_output"], mode: "display" });
  test("not /pattern/flags, a bad pattern, bad flags", () => {
    const doc = card({ scripts: [script("plain"), script("/a(/"), script("/a/q"), script("/ok/gi")] });
    expect(found(doc, ID).map((d) => [d.severity, d.path, d.message.split(":")[0]])).toEqual([
      ["error", "/data/scripts/0/find", "This script's find is not a valid /pattern/flags"],
      ["error", "/data/scripts/1/find", "This script's find is not a valid /pattern/flags"],
      ["error", "/data/scripts/2/find", "This script's find is not a valid /pattern/flags"],
    ]);
    expect(found(doc, ID)[0]!.message).toBe("This script's find is not a valid /pattern/flags: It is not written as /pattern/flags.");
  });
  test("valid patterns, slashes inside included", () => {
    expect(found(card({ scripts: [script("/\\[sold: \\d+\\]/g"), script("/a\\/b/u"), script("/(?<n>x)/v")] }), ID)).toEqual([]);
  });
  test("a catastrophic pattern compiles quickly: the core never runs it", () => {
    const started = performance.now();
    expect(found(card({ scripts: [script("/^(a+)+$/")] }), ID)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1000);
  });
  test("no quick fix", () => expect(rule(ID)?.fix).toBeUndefined());
});

describe("regex-key-invalid (error, §8.3)", () => {
  const ID = "regex-key-invalid";
  test("a regex entry's keys and its locales' keys must compile", () => {
    const doc = withEntries(entry({ use_regex: true, keys: ["/ok/i", "/bad(/", "plain"], localizations: { fr: { keys: ["/[/"] } } }));
    expect(found(doc, ID).map((d) => [d.severity, d.path])).toEqual([
      ["error", "/data/character_book/entries/0/keys/1"],
      ["error", "/data/character_book/entries/0/keys/2"],
      ["error", "/data/character_book/entries/0/localizations/fr/keys/0"],
    ]);
  });
  test("plain-key entries are not checked", () => {
    expect(found(withEntries(entry({ keys: ["/bad(/"] })), ID)).toEqual([]);
    expect(found(book(entry({ use_regex: true, keys: ["/dragon|wyrm/i"] })), ID, "lorebook")).toEqual([]);
  });
  test("no quick fix", () => expect(rule(ID)?.fix).toBeUndefined());
});

describe("unresolved-judgement (warning) and validate's pending option", () => {
  const ID = "unresolved-judgement";
  test("one warning per pending change, at the change's path", () => {
    const d = found(card(), ID, "card", { pending: ["tags-rating:/data/rating", "appendix-f.scripts:/data/scripts#2"] });
    expect(d).toEqual([
      { rule: ID, severity: "warning", path: "/data/rating", specRef: "§2.6", message: "An upgrade judgement still awaits a decision (tags-rating:/data/rating); accept, reject or edit it in Review." },
      { rule: ID, severity: "warning", path: "/data/scripts", specRef: "§2.6", message: "An upgrade judgement still awaits a decision (appendix-f.scripts:/data/scripts#2); accept, reject or edit it in Review." },
    ]);
  });
  test("without pending (the CLI, a finished review) there is none", () => {
    expect(found(card(), ID)).toEqual([]);
    expect(found(card(), ID, "card", { pending: [] })).toEqual([]);
  });
  test("pending changes add warnings only, so error counts are unchanged", () => {
    const doc = card();
    const errors = (pending: string[]) => validate(doc, "card", { pending }).filter((d) => d.severity === "error").length;
    expect(errors(["tags-rating:/data/rating"])).toBe(errors([]));
  });
  test("no quick fix", () => expect(rule(ID)?.fix).toBeUndefined());
});

test("every quick fix leaves a schema-valid document", () => {
  const doc = card({
    description: "<BOT>", rating: "general", extensions: { rating: "general" },
    assets: [icon("main", { rating: "mature" })],
    character_book: { extensions: {}, entries: [entry({ content: "Text\n@@depth 1", localizations: { fr: { content: "@@depth 1\nX" } } })] },
  });
  let next = doc;
  for (const d of validate(doc, "card")) {
    const ops = quickFix(next, "card", d);
    if (ops) next = applyPatch(next, ops);
  }
  expect(validate(next, "card").filter((d) => d.rule === "schema")).toEqual([]);
  expect(validate(next, "card").filter((d) => quickFix(next, "card", d))).toEqual([]);
});
```

`packages/core/test/validate.test.ts` (the corpus's notes now include two of the new rules). Replace:
```ts
  expect(notes).toEqual([
    "v3-lorebook-decorators.json warning decorator-after-body /data/character_book/entries/0/content",
  ]);
```
with:
```ts
  expect(notes).toEqual([
    "v3-assets.json info inline-missing-alt /data/assets/0/alt", // x-risu-asset "smile" has no alt
    "v3-lorebook-decorators.json warning decorator-after-body /data/character_book/entries/0/content", // "@@scan_depth 3" after the text
    "v31-keys.json warning stale-translation /data/localizations/fr/alternate_greetings/1", // a made-up base hash
  ]);
```

`apps/web/test/problems.test.tsx` (cards without a pending judgement where the test expects no problems; a new pending-judgement test). 3 replacements, in order.

1. Replace:
```tsx

function Shell({ id }: { id: CardId }) {
```
with:
```tsx

/** v2Card without its "nsfw" tag, so the import leaves no judgement pending. */
const settled = () => v2Card({ tags: ["fantasy"] });

function Shell({ id }: { id: CardId }) {
```

2. Replace:
```tsx
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card());
    await renderWithWorkspace(workspace, <Shell id={id} />);
```
with:
```tsx
    const workspace = await openWorkspace();
    const id = await importCard(workspace, settled());
    await renderWithWorkspace(workspace, <Shell id={id} />);
```

3. Replace:
```tsx

  test("a diagnostic links to its field", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card());
    await workspace.edit(id, [{ op: "replace", path: "/data/character_book/entries/1/id", value: 1 }], "Duplicate an id");
```
with:
```tsx

  test("a judgement awaiting a decision is a warning until it is decided", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card()); // "nsfw" leaves tags-rating pending
    await renderWithWorkspace(workspace, <Shell id={id} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "select" }));
    const list = await screen.findByRole("list", { name: "Problems" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      expect.stringContaining("An upgrade judgement still awaits a decision (tags-rating:/data/rating)"),
    ]);
    expect(screen.getByText("0 errors, 1 warning, 0 notes")).toBeTruthy();
    expect((await workspace.summaries())[0]!.errors).toBe(0);
    await workspace.accept(id, "tags-rating:/data/rating");
    await screen.findByText("No problems found.");
  });

  test("a diagnostic links to its field", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, settled());
    await workspace.edit(id, [{ op: "replace", path: "/data/character_book/entries/1/id", value: 1 }], "Duplicate an id");
```

`apps/web/test/panel-actions.test.tsx` (the Problems actions use a card without the nsfw judgement). 3 replacements, in order.

1. Replace:
```tsx
  test("Quick fix first commits pending typing and builds the fix from the fresh card", async () => {
    const { workspace, id, user } = await setup("problems");
    await screen.findByText("No problems found.");
```
with:
```tsx
  test("Quick fix first commits pending typing and builds the fix from the fresh card", async () => {
    const { workspace, id, user } = await setup("problems", v2Card({ tags: ["fantasy"] }));
    await screen.findByText("No problems found.");
```

2. Replace:
```tsx
  test("a failed Quick fix is shown", async () => {
    const { workspace, id, user } = await setup("problems");
    await workspace.edit(id, duplicate, "Duplicate an id");
```
with:
```tsx
  test("a failed Quick fix is shown", async () => {
    const { workspace, id, user } = await setup("problems", v2Card({ tags: ["fantasy"] }));
    await workspace.edit(id, duplicate, "Duplicate an id");
```

3. Replace:
```tsx
    const workspace = await openWorkspace();
    const a = await importCard(workspace, v2Card(), "a.json");
    const b = await importCard(workspace, v2Card({ name: "Bea" }), "b.json");
    await workspace.edit(a, duplicate, "Duplicate an id");
```
with:
```tsx
    const workspace = await openWorkspace();
    const a = await importCard(workspace, v2Card({ tags: ["fantasy"] }), "a.json");
    const b = await importCard(workspace, v2Card({ name: "Bea", tags: ["fantasy"] }), "b.json");
    await workspace.edit(a, duplicate, "Duplicate an id");
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run packages/core/test/lint-content.test.ts packages/core/test/validate.test.ts apps/web/test/problems.test.tsx`
Expected: FAIL — `../src/base-hash.ts` can't be resolved; the corpus test lacks the two new lines; the Problems panel shows "No problems found." instead of the pending-judgement warning.

- [ ] **Step 3: Implement**

`packages/core/src/base-hash.ts`:
```ts
import { bodyText, parseRun } from "./decorator-run.ts";
import { INDEXED_LISTS, isObject, listed, type Json, type JsonObject } from "./json.ts";
import { fingerprint } from "./text.ts";

/** The text an entry translation is made from (V4 §8.6): the entry's content with its decorators removed (§9.1),
 * then, for each of its keys in order, a line feed and the key. */
export function entryBaseText(entry: JsonObject): string {
  const content = typeof entry.content === "string" ? bodyText(parseRun(entry.content)) : "";
  return content + listed(entry.keys).map((k) => `\n${typeof k === "string" ? k : ""}`).join("");
}

/** The `base_hash` an entry translation made from the entry as it is now carries (§8.6, §6.5). */
export const entryBaseHash = (entry: JsonObject): string => fingerprint(entryBaseText(entry));

/** The base field a `meta.base_hashes` key names (§6.5): a field of `data`, or a dotted path into one
 * (`user_pov.role`). */
export function baseField(data: JsonObject, key: string): Json | undefined {
  let cur: Json | undefined = data;
  for (const part of key.split(".")) cur = isObject(cur) && Object.hasOwn(cur, part) ? cur[part] : undefined;
  return cur;
}

/** The `meta.base_hashes` value for `key` made from the card as it is now (§6.5): the fingerprint of the base field,
 * or for `alternate_greetings` / `group_only_greetings` one fingerprint per greeting. */
export function cardBaseHash(data: JsonObject, key: string): string | string[] {
  const value = baseField(data, key);
  if ((INDEXED_LISTS as readonly string[]).includes(key)) return listed(value).map((g) => fingerprint(g));
  return fingerprint(value);
}
```

`packages/core/src/validate/rules/stale-translation.ts`:
```ts
import { baseField, entryBaseHash } from "../../base-hash.ts";
import { dictOf, INDEXED_LISTS, isObject, listed, type JsonObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import { fingerprint } from "../../text.ts";
import type { LintRule } from "../rule.ts";
import { cardData, entriesOf } from "../walk.ts";

const ID = "stale-translation";
const stale = (path: string, message: string): Diagnostic => ({ rule: ID, severity: "warning", path, specRef: "§6.5, §8.6", message });

/** The card's locales whose `meta.base_hashes` no longer match their base fields (§6.5). */
function cardLocales(data: JsonObject): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const [tag, loc] of Object.entries(dictOf(data.localizations))) {
    const hashes = isObject(loc) && isObject(loc.meta) ? dictOf(loc.meta.base_hashes) : {};
    for (const [key, hash] of Object.entries(hashes)) {
      const at = pointer("data", "localizations", tag, ...key.split("."));
      if ((INDEXED_LISTS as readonly string[]).includes(key)) {
        const base = listed(baseField(data, key));
        listed(hash).forEach((h, i) => {
          if (typeof h === "string" && h !== "" && h !== fingerprint(base[i])) {
            out.push(stale(`${at}/${i}`, `The ${tag} translation of ${key}[${i}] was made from an older text.`));
          }
        });
      } else if (typeof hash === "string" && hash !== "" && hash !== fingerprint(baseField(data, key))) {
        out.push(stale(at, `The ${tag} translation of ${key} was made from an older text.`));
      }
    }
  }
  return out;
}

/** V4 §6.5, §8.6: a translation is out of date when its recorded fingerprint differs from the base text's now.
 * "Mark as up to date" (re-hashing) is an editor action, not a quick fix. */
export const staleTranslation: LintRule = {
  id: ID,
  check(doc, kind) {
    const data = cardData(doc, kind);
    const out = data ? cardLocales(data) : [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      const now = entryBaseHash(entry);
      for (const [tag, loc] of Object.entries(dictOf(entry.localizations))) {
        const hash = isObject(loc) ? loc.base_hash : undefined;
        if (typeof hash === "string" && hash !== "" && hash !== now) {
          out.push(stale(`${path}${pointer("localizations", tag)}`, `The ${tag} translation of this entry was made from an older text.`));
        }
      }
    }
    return out;
  },
};
```

`packages/core/src/validate/rules/legacy-placeholder.ts`:
```ts
import { dictOf, INDEXED_LISTS, isObject, type JsonObject } from "../../json.ts";
import { MACRO_TEXTS } from "../../lift/card.ts";
import type { Diagnostic } from "../../model.ts";
import { getAt, pointer } from "../../patch.ts";
import { macros } from "../../text.ts";
import type { LintRule } from "../rule.ts";
import { cardData, entriesOf } from "../walk.ts";

const ID = "legacy-placeholder";
const LEGACY = /<(?:bot|char|user)>/i;

/** Every text V4 replaces macros in (§10.2) that still holds `<BOT>`, `<CHAR>` or `<USER>`: [pointer, text]. */
function texts(doc: JsonObject, kind: "card" | "lorebook"): [string, string][] {
  const out: [string, string][] = [];
  const take = (path: string, v: unknown) => {
    if (typeof v === "string" && LEGACY.test(v)) out.push([path, v]);
  };
  const data = cardData(doc, kind);
  if (data) {
    const holders: [string[], JsonObject][] = [[["data"], data]];
    for (const [tag, loc] of Object.entries(dictOf(data.localizations))) if (isObject(loc)) holders.push([["data", "localizations", tag], loc]);
    for (const [at, holder] of holders) {
      for (const key of MACRO_TEXTS) take(pointer(...at, key), holder[key]);
      for (const key of INDEXED_LISTS) {
        const list = holder[key];
        if (Array.isArray(list)) list.forEach((g, i) => take(pointer(...at, key, i), g));
      }
      if (isObject(holder.depth_prompt)) take(pointer(...at, "depth_prompt", "prompt"), holder.depth_prompt.prompt);
    }
  }
  for (const { entry, path } of entriesOf(doc, kind)) {
    take(`${path}/content`, entry.content);
    for (const [tag, loc] of Object.entries(dictOf(entry.localizations))) {
      if (isObject(loc)) take(`${path}${pointer("localizations", tag, "content")}`, loc.content);
    }
  }
  return out;
}

/** V4 §13.2 step 7: `<BOT>`, `<CHAR>` and `<USER>` are V1/V3 placeholders; V4 writes `{{char}}` and `{{user}}`. */
export const legacyPlaceholder: LintRule = {
  id: ID,
  check(doc, kind) {
    return texts(doc, kind).map(([path]): Diagnostic => ({ rule: ID, severity: "warning", path, specRef: "§13.2",
      message: "This text uses <BOT>, <CHAR> or <USER>; V4 writes {{char}} and {{user}}." }));
  },
  /** Rewrites them as the upgrade does. */
  fix(doc, kind, d) {
    const text = getAt(doc, d.path);
    if (typeof text !== "string" || !texts(doc, kind).some(([p]) => p === d.path)) return undefined;
    return [{ op: "replace", path: d.path, value: macros(text) }];
  },
};
```

`packages/core/src/validate/rules/duplicate-standard-extension.ts`:
```ts
import { deepEqual, dictOf, type Json } from "../../json.ts";
import { V4_STANDARD } from "../../lift/card.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import { parseNumber } from "../../text.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "duplicate-standard-extension";

/** The same value, reading a number written as text as that number (V3.1's `talkativeness: "0.5"`). */
const same = (field: Json, ext: Json): boolean =>
  deepEqual(field, ext) || (typeof field === "number" && typeof ext === "string" && parseNumber(ext) === field);

/** The `data.extensions` keys that repeat the card's own field of that name (§3.5). */
function repeats(data: { [k: string]: Json }): string[] {
  const ext = dictOf(data.extensions);
  return V4_STANDARD.filter((k) => Object.hasOwn(ext, k) && data[k] !== undefined && same(data[k]!, ext[k]!));
}

/** V4 §3.5: a writer SHOULD NOT repeat in `extensions` a value that has a field; only the field counts. */
export const duplicateStandardExtension: LintRule = {
  id: ID,
  check(doc, kind) {
    const data = cardData(doc, kind);
    if (!data) return [];
    return repeats(data).map((k): Diagnostic => ({ rule: ID, severity: "info", path: pointer("data", "extensions", k), specRef: "§3.5",
      message: `extensions.${k} repeats the card's ${k} field; only the field counts, and the two copies can come to disagree.` }));
  },
  /** Removes the copy from `extensions`. */
  fix(doc, kind, d) {
    const data = cardData(doc, kind);
    const key = data && repeats(data).find((k) => pointer("data", "extensions", k) === d.path);
    return key ? [{ op: "remove", path: d.path }] : undefined;
  },
};
```

`packages/core/src/validate/rules/main-icon-count.ts`:
```ts
import { isObject, listed, type JsonObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "main-icon-count";
/** A language variant (§7.6) has both `lang` and `variant_of`; §7.4 does not count variants. */
const isVariant = (a: JsonObject) => a.lang !== undefined && a.variant_of !== undefined;

/** V4 §7.4: with more than one icon exactly one is named `main`; no more than one background is named `main`. */
export const mainIconCount: LintRule = {
  id: ID,
  check(doc, kind) {
    const data = cardData(doc, kind);
    if (!data) return [];
    const assets = listed(data.assets).filter(isObject).filter((a) => !isVariant(a));
    const of = (type: string) => assets.filter((a) => a.type === type);
    const mains = (list: JsonObject[]) => list.filter((a) => a.name === "main").length;
    const out: Diagnostic[] = [];
    const icons = of("icon");
    const iconMains = mains(icons);
    if (icons.length > 1 && iconMains !== 1) {
      out.push({ rule: ID, severity: "error", path: "/data/assets", specRef: "§7.4",
        message: iconMains === 0 ? `The card has ${icons.length} icons and none is named "main"; exactly one must be.`
        : `The card has ${iconMains} icons named "main"; exactly one must be.` });
    }
    const backgroundMains = mains(of("background"));
    if (backgroundMains > 1) {
      out.push({ rule: ID, severity: "error", path: "/data/assets", specRef: "§7.4",
        message: `The card has ${backgroundMains} backgrounds named "main"; at most one may be.` });
    }
    return out;
  },
};
```

`packages/core/src/validate/rules/asset-rating-exceeds-card.ts`:
```ts
import { isObject, listed, type JsonObject } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "asset-rating-exceeds-card";
const RATINGS = ["general", "mature", "adult"] as const;
const rank = (r: unknown): number => RATINGS.indexOf(r as (typeof RATINGS)[number]);

/** The assets rated above the card (an unrated card counts below `general`): [index, rating]. */
function above(data: JsonObject): [number, string][] {
  const card = rank(data.rating);
  return listed(data.assets).flatMap((a, i) => (isObject(a) && rank(a.rating) > card ? [[i, a.rating as string] as [number, string]] : []));
}

/** V4 §7.8: a writer SHOULD rate the card at least as high as each asset; readers read it that high anyway. */
export const assetRatingExceedsCard: LintRule = {
  id: ID,
  check(doc, kind) {
    const data = cardData(doc, kind);
    if (!data) return [];
    const card = typeof data.rating === "string" ? `the card's rating (${data.rating})` : "the card, which has no rating";
    return above(data).map(([i, r]): Diagnostic => ({ rule: ID, severity: "warning", path: `/data/assets/${i}/rating`, specRef: "§7.8",
      message: `This asset is rated ${r}, above ${card}; readers treat the card as ${r}.` }));
  },
  /** Raises the card's rating to its highest-rated asset's. */
  fix(doc, kind, d) {
    const data = cardData(doc, kind);
    const hits = data ? above(data) : [];
    if (!hits.some(([i]) => `/data/assets/${i}/rating` === d.path)) return undefined;
    const top = RATINGS[Math.max(...hits.map(([, r]) => rank(r)))]!;
    return [{ op: "add", path: "/data/rating", value: top }];
  },
};
```

`packages/core/src/validate/rules/inline-missing-alt.ts`:
```ts
import { isObject, listed } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "inline-missing-alt";

/** V4 §7.8, §10.3: in the prompt `{{asset::name}}` is the asset's `alt` text, and nothing when it has none. */
export const inlineMissingAlt: LintRule = {
  id: ID,
  check(doc, kind) {
    const data = cardData(doc, kind);
    if (!data) return [];
    return listed(data.assets).flatMap((a, i): Diagnostic[] => {
      if (!isObject(a) || (a.type !== "inline" && a.type !== "x-risu-asset")) return [];
      if (typeof a.alt === "string" && a.alt.trim() !== "") return [];
      const name = typeof a.name === "string" ? a.name : "";
      return [{ rule: ID, severity: "info", path: `/data/assets/${i}/alt`, specRef: "§7.8, §10.3",
        message: `The inline asset ${JSON.stringify(name)} has no alt text, so {{asset::${name}}} adds nothing to the prompt.` }];
    });
  },
};
```

`packages/core/src/validate/rules/script-pattern-invalid.ts`:
```ts
import { isObject, listed } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { patternProblem } from "../pattern.ts";
import type { LintRule } from "../rule.ts";
import { cardData } from "../walk.ts";

const ID = "script-pattern-invalid";

/** V4 §11.1, §11.3: a script's `find` is an ECMAScript `/pattern/flags`. Compiled here, never run. */
export const scriptPatternInvalid: LintRule = {
  id: ID,
  check(doc, kind) {
    const data = cardData(doc, kind);
    if (!data) return [];
    return listed(data.scripts).flatMap((s, i): Diagnostic[] => {
      if (!isObject(s) || typeof s.find !== "string") return [];
      const problem = patternProblem(s.find);
      return problem === undefined ? [] : [{ rule: ID, severity: "error", path: `/data/scripts/${i}/find`, specRef: "§11",
        message: `This script's find is not a valid /pattern/flags: ${problem}` }];
    });
  },
};
```

`packages/core/src/validate/rules/regex-key-invalid.ts`:
```ts
import { dictOf, isObject, listed } from "../../json.ts";
import type { Diagnostic } from "../../model.ts";
import { pointer } from "../../patch.ts";
import { patternProblem } from "../pattern.ts";
import type { LintRule } from "../rule.ts";
import { entriesOf } from "../walk.ts";

const ID = "regex-key-invalid";

/** V4 §8.3: with `use_regex` each key (the entry's and its locales') is a `/pattern/flags`; one that doesn't compile
 * never matches. Compiled here, never run. */
export const regexKeyInvalid: LintRule = {
  id: ID,
  check(doc, kind) {
    const out: Diagnostic[] = [];
    for (const { entry, path } of entriesOf(doc, kind)) {
      if (entry.use_regex !== true) continue;
      const lists: [string, unknown][] = [[`${path}/keys`, entry.keys]];
      for (const [tag, loc] of Object.entries(dictOf(entry.localizations))) {
        if (isObject(loc)) lists.push([`${path}${pointer("localizations", tag, "keys")}`, loc.keys]);
      }
      for (const [at, keys] of lists) {
        listed(keys).forEach((k, i) => {
          const problem = typeof k === "string" ? patternProblem(k) : undefined;
          if (problem !== undefined) {
            out.push({ rule: ID, severity: "error", path: `${at}/${i}`, specRef: "§8.3",
              message: `This key is not a valid regular expression, so it never matches: ${problem}` });
          }
        });
      }
    }
    return out;
  },
};
```

`packages/core/src/validate/rules/unresolved-judgement.ts`:
```ts
import type { Diagnostic } from "../../model.ts";
import type { LintRule } from "../rule.ts";

const ID = "unresolved-judgement";

/** The V4 pointer a change id names: ids are `step:path`, with `#n` added for repeats (core Recorder). */
function changePath(id: string): string {
  const path = id.slice(id.indexOf(":") + 1).replace(/#\d+$/, "");
  return path.startsWith("/") ? path : "/";
}

/** main §8 (V4 §2.6): an upgrade judgement still awaiting a decision (the sidecar's `pending`, passed as
 * `validate(doc, kind, { pending })`). */
export const unresolvedJudgement: LintRule = {
  id: ID,
  check(_doc, _kind, options) {
    return (options.pending ?? []).map((id): Diagnostic => ({ rule: ID, severity: "warning", path: changePath(id), specRef: "§2.6",
      message: `An upgrade judgement still awaits a decision (${id}); accept, reject or edit it in Review.` }));
  },
};
```

`packages/core/src/validate/lint.ts` (full new file):
```ts
import type { JsonObject } from "../json.ts";
import type { Diagnostic } from "../model.ts";
import type { PatchOp } from "../patch.ts";
import type { LintRule } from "./rule.ts";
import { assetRatingExceedsCard } from "./rules/asset-rating-exceeds-card.ts";
import { decoratorAfterBody } from "./rules/decorator-after-body.ts";
import { decoratorBadValue } from "./rules/decorator-bad-value.ts";
import { decoratorInTranslation } from "./rules/decorator-in-translation.ts";
import { decoratorUnescapedComma } from "./rules/decorator-unescaped-comma.ts";
import { decoratorUnknownNoFallback } from "./rules/decorator-unknown-no-fallback.ts";
import { duplicateStandardExtension } from "./rules/duplicate-standard-extension.ts";
import { entryIdMissingOrDuplicate } from "./rules/entry-id-missing-or-duplicate.ts";
import { inlineMissingAlt } from "./rules/inline-missing-alt.ts";
import { legacyPlaceholder } from "./rules/legacy-placeholder.ts";
import { mainIconCount } from "./rules/main-icon-count.ts";
import { regexKeyInvalid } from "./rules/regex-key-invalid.ts";
import { scriptPatternInvalid } from "./rules/script-pattern-invalid.ts";
import { staleTranslation } from "./rules/stale-translation.ts";
import { unresolvedJudgement } from "./rules/unresolved-judgement.ts";

export type { LintRule, ValidateOptions } from "./rule.ts";

/** Every lint rule (main §8), one file each under rules/. */
export const RULES: readonly LintRule[] = [
  entryIdMissingOrDuplicate,
  decoratorAfterBody,
  decoratorUnescapedComma,
  decoratorUnknownNoFallback,
  decoratorBadValue,
  decoratorInTranslation,
  staleTranslation,
  legacyPlaceholder,
  duplicateStandardExtension,
  mainIconCount,
  assetRatingExceedsCard,
  inlineMissingAlt,
  scriptPatternInvalid,
  regexKeyInvalid,
  unresolvedJudgement,
];

/** The quick fix for diagnostic `d` of `doc`: the ops its rule's `fix` gives, or undefined when the rule has none. */
export function quickFix(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined {
  return RULES.find((r) => r.id === d.rule)?.fix?.(doc, kind, d);
}
```

`packages/core/src/lift/card.ts` (export MACRO_TEXTS). Replace:
```ts
const LIST_DEFAULTS = ["tags", "alternate_greetings", "group_only_greetings"];
const MACRO_TEXTS = [
  "description", "personality", "scenario", "mes_example", "system_prompt", "post_history_instructions", "first_mes", "appearance",
```
with:
```ts
const LIST_DEFAULTS = ["tags", "alternate_greetings", "group_only_greetings"];
export const MACRO_TEXTS = [
  "description", "personality", "scenario", "mes_example", "system_prompt", "post_history_instructions", "first_mes", "appearance",
```

`packages/core/src/index.ts`: append these two lines at the end of the file:
```ts
export { splitPattern, patternProblem } from "./validate/pattern.ts";
export { entryBaseText, entryBaseHash, baseField, cardBaseHash } from "./base-hash.ts";
```

`apps/web/src/panels/ProblemsPanel.tsx` (pass the pending judgements; Task 5 replaces this effect with the Worker hook). 2 replacements, in order.

1. Replace:
```tsx
  const kind = record?.kind;
```
with:
```tsx
  const kind = record?.kind;
  // The judgements still awaiting a decision, as one string so an equal list doesn't re-run validation.
  const pendingKey = JSON.stringify(record?.upgrade?.pending ?? []);
```

2. Replace:
```tsx
    if (cardId === undefined) return;
    const t = setTimeout(() => setResult({ id: cardId, card, list: sortDiagnostics(validate(card, kind)) }), 300);
    return () => clearTimeout(t);
  }, [card, kind, cardId]);
  useEffect(() => { clear(); }, [cardId, clear]);
```
with:
```tsx
    if (cardId === undefined) return;
    const pending = JSON.parse(pendingKey) as string[];
    const t = setTimeout(() => setResult({ id: cardId, card, list: sortDiagnostics(validate(card, kind, { pending })) }), 300);
    return () => clearTimeout(t);
  }, [card, kind, cardId, pendingKey]);
  useEffect(() => { clear(); }, [cardId, clear]);
```

- [ ] **Step 4: Run the tests and see them pass**

Run: `pnpm vitest run packages/core/test/lint-content.test.ts packages/core/test/validate.test.ts packages/core/test/lint-rules.test.ts apps/web/test/problems.test.tsx apps/web/test/panel-actions.test.tsx`
Expected: PASS (lint-content 34 tests; lint-rules sees 15 files and 15 rules).

Run: `pnpm test && pnpm typecheck`
Expected: all pass, exit 0.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src packages/core/test apps/web/src/panels/ProblemsPanel.tsx apps/web/test/problems.test.tsx apps/web/test/panel-actions.test.tsx
git commit -m "Lint: the other nine rules, and validate's pending option for unresolved judgements"
```

### Task 5: Web — validation in a Worker

**Goal:** The Problems panel's `validate()` runs in a dedicated Worker (main §8, phase 3 §5.2), debounced 300 ms, with results equal to inline validation. The static build loads the Worker as its own file (`worker-src 'self'`); the offline `ccedit.html` inlines it and starts it from a `blob:` URL (`worker-src blob:` is the only CSP addition).

**Files:**
- Create: `apps/web/src/validate/protocol.ts` (request/response types, `handleValidate`), `apps/web/src/validate/validate.worker.ts` (`attach(port)`; attaches to `self` only inside a Worker), `apps/web/src/validate/client.ts` (`workerValidator`, `inlineValidator` for jsdom, `sharedValidator`), `apps/web/src/validate/useValidation.ts` (`useValidation`, `ValidatorContext`)
- Create: `apps/web/src/workers/spawn.ts` (static: `new Worker(new URL(...), { type: "module" })`), `apps/web/src/workers/spawn.offline.ts` (offline: `?worker&inline`)
- Modify: `apps/web/src/panels/ProblemsPanel.tsx` (use `useValidation`; show a failure), `apps/web/csp.ts` (`worker-src` per build), `apps/web/vite.offline.config.ts` (a `resolveId` plugin that swaps `spawn.ts` for `spawn.offline.ts`)
- Create (test): `apps/web/test/validate-worker.test.ts`
- Modify (tests): `apps/web/test/problems.test.tsx` (the panel uses the injected validator, once per pause, with `pending`; failures shown), `apps/web/test/csp.test.ts` (worker-src; the built Worker files)

**How the two builds get their Workers (verified in the try clone):** Vite bundles `new Worker(new URL("./x.worker.ts", import.meta.url), …)` as `dist/assets/x.worker-<hash>.js`. vite-plugin-singlefile inlines only the page's scripts, so in the offline build that form would leave a separate file that a `file://` page can't load. Vite's `import W from "./x.worker.ts?worker&inline"` instead embeds the Worker's code and starts it from `URL.createObjectURL(new Blob(...))` (with a `data:` fallback that the CSP blocks, harmlessly). The offline config swaps `src/workers/spawn.ts` (first form) for `src/workers/spawn.offline.ts` (second form) at resolve time, so the app imports one module and each build gets its own form.

**Acceptance Criteria:**
- [ ] For every golden corpus card (with its judgements as `pending`) and a card that trips most rules, the Worker's result deep-equals `validate(doc, kind, { pending })`; requests and responses go through a real `MessageChannel` (structured clone), as between a page and its Worker
- [ ] Overlapping requests get their own answers from one Worker; an exception inside `validate` rejects that request only; a Worker error rejects what waits on it and the next request starts a new Worker; a Worker that can't be constructed fails the request (shown in the panel as "Could not check this card: …")
- [ ] The Problems panel validates once per 300 ms pause (three quick edits → one request), passes the pending judgements, and keeps phase 2's behaviour ("Checking…" on a card switch, quick fixes only for the current result)
- [ ] `STATIC_CSP` = phase 2's + `; worker-src 'self'`; `OFFLINE_CSP` = phase 2's + `; worker-src blob:`; nothing else changes (test pins both strings)
- [ ] `pnpm build:web` emits `dist/assets/validate.worker-<hash>.js`; `pnpm build:offline` emits only `ccedit.html`, which creates blob: Workers and names no Worker file
- [ ] jsdom (no `Worker`) falls back to the same `handleValidate` on the page, so the existing component tests run unchanged

**Verify:** `pnpm build:web && pnpm build:offline && pnpm test && pnpm typecheck` → all pass, exit 0 (the csp built-page and built-Worker tests run instead of skipping)

**Steps:**

- [ ] **Step 1: Write the failing tests**

`apps/web/test/validate-worker.test.ts`:
```ts
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { MessageChannel, type MessagePort } from "node:worker_threads";
import { liftJson, validate, type JsonObject } from "@ccedit/core";
import { attach, type Port } from "../src/validate/validate.worker.ts";
import { inlineValidator, workerValidator, type WorkerLike } from "../src/validate/client.ts";

/** The worker module's handler on the far end of a real MessageChannel: every request and response is
 * structured-cloned exactly as between a page and its Worker. */
class ChannelWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  terminated = false;
  readonly #near: MessagePort;
  constructor() {
    const { port1, port2 } = new MessageChannel();
    attach(port2 as unknown as Port);
    this.#near = port1;
    port1.on("message", (data: unknown) => this.onmessage?.({ data } as MessageEvent));
  }
  postMessage(message: unknown): void {
    this.#near.postMessage(message);
  }
  terminate(): void {
    this.terminated = true;
    this.#near.close();
  }
  /** What a Worker does when its script throws outside a message handler. */
  crash(message: string): void {
    this.onerror?.({ message, preventDefault() {} } as ErrorEvent);
  }
}

const root = new URL("../../../fixtures/golden/inputs/", import.meta.url);
const corpus = readdirSync(root).filter((f) => f.endsWith(".json")).sort();
const lifted = (file: string) => liftJson(JSON.parse(readFileSync(new URL(file, root), "utf8")));

/** A card most rules have something to say about. */
const busy = (): JsonObject => {
  const { doc } = liftJson({ spec: "chara_card_v3", data: { name: "Busy", description: "<BOT>", tags: ["nsfw"] } });
  const data = doc.data as JsonObject;
  data.extensions = { rating: "adult" };
  data.assets = [{ type: "icon", uri: "ccdefault:", name: "a", ext: "png" }, { type: "icon", uri: "ccdefault:", name: "b", ext: "png", rating: "adult" }];
  data.scripts = [{ find: "/a(/", replace: "", targets: ["ai_output"], mode: "display" }];
  data.character_book = { extensions: {}, entries: [{ id: 1, keys: ["/[/"], use_regex: true, enabled: true, insertion_order: 0, extensions: {}, content: "Text\n@@depth x" }] };
  return doc;
};

describe("validation in a Worker equals inline validation", () => {
  test.each(corpus)("%s", async (file) => {
    const { doc, kind, report } = lifted(file);
    const pending = report.changes.filter((c) => c.kind === "judgement").map((c) => c.id);
    const validator = workerValidator(() => new ChannelWorker());
    expect(await validator.validate(doc, kind, pending)).toEqual(validate(doc, kind, { pending }));
    validator.dispose();
  });
  test("a card with many problems, and the inline fallback", async () => {
    const doc = busy();
    const pending = ["tags-rating:/data/rating"];
    const expected = validate(doc, "card", { pending });
    expect(new Set(expected.map((d) => d.rule)).size).toBeGreaterThanOrEqual(5);
    expect(await workerValidator(() => new ChannelWorker()).validate(doc, "card", pending)).toEqual(expected);
    expect(await inlineValidator().validate(doc, "card", pending)).toEqual(expected);
  });
});

describe("the client", () => {
  test("overlapping requests each get their own answer, from one Worker", async () => {
    let spawned = 0;
    const validator = workerValidator(() => { spawned++; return new ChannelWorker(); });
    const a = busy();
    const b = lifted("v3-minimal.json").doc;
    const [ra, rb] = await Promise.all([validator.validate(a, "card", []), validator.validate(b, "card", [])]);
    expect(ra).toEqual(validate(a, "card"));
    expect(rb).toEqual(validate(b, "card"));
    expect(spawned).toBe(1);
  });
  test("an exception in validate() comes back as a rejected request", async () => {
    const validator = workerValidator(() => new ChannelWorker());
    await expect(validator.validate({ data: {} }, "bogus" as "card", [])).rejects.toThrow(/./);
    await expect(validator.validate(busy(), "card", [])).resolves.toEqual(validate(busy(), "card"));
  });
  test("a Worker that fails rejects what waits on it, and the next request starts a new one", async () => {
    const workers: ChannelWorker[] = [];
    const validator = workerValidator(() => { const w = new ChannelWorker(); workers.push(w); return w; });
    const waiting = validator.validate(busy(), "card", []);
    workers[0]!.crash("out of memory");
    await expect(waiting).rejects.toThrow("The validation worker stopped: out of memory");
    expect(workers[0]!.terminated).toBe(true);
    await expect(validator.validate(busy(), "card", [])).resolves.toEqual(validate(busy(), "card"));
    expect(workers).toHaveLength(2);
  });
  test("a Worker that can't be started fails the request", async () => {
    const validator = workerValidator(() => { throw new Error("blocked by CSP"); });
    await expect(validator.validate(busy(), "card", [])).rejects.toThrow("blocked by CSP");
  });
});
```

`apps/web/test/problems.test.tsx` (the panel asks the injected validator; a failure is shown). 3 replacements, in order.

1. Replace:
```tsx
import { describe, expect, test } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
```
with:
```tsx
import { describe, expect, test } from "vitest";
import { validate, type JsonObject } from "@ccedit/core";
import { screen, waitFor, within } from "@testing-library/react";
```

2. Replace:
```tsx
import type { Diagnostic } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
```
with:
```tsx
import type { Diagnostic } from "@ccedit/core";
import { ValidatorContext } from "../src/validate/useValidation.ts";
import type { Validator } from "../src/validate/client.ts";
import type { CardId } from "@ccedit/workspace";
```

3. Replace:
```tsx
  });
});
```
with:
```tsx
  });

  test("the panel asks its validator (the Worker in the app) once edits pause, with the pending judgements", async () => {
    const calls: { doc: JsonObject; pending: readonly string[] }[] = [];
    const validator: Validator = {
      validate: async (doc, kind, pending) => { calls.push({ doc, pending }); return validate(doc, kind, { pending }); },
      dispose: () => {},
    };
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card());
    await renderWithWorkspace(workspace, <ValidatorContext value={validator}><Shell id={id} /></ValidatorContext>);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "select" }));
    await screen.findByText("0 errors, 1 warning, 0 notes");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.pending).toEqual(["tags-rating:/data/rating"]);

    for (const name of ["A", "Ab", "Abc"]) await workspace.edit(id, [{ op: "replace", path: "/data/name", value: name }], "Rename");
    await waitFor(() => expect(calls).toHaveLength(2)); // three quick edits, one validation
    expect((calls[1]!.doc.data as JsonObject).name).toBe("Abc");
    await sleep(400);
    expect(calls).toHaveLength(2);
  });

  test("a validation failure is shown, not swallowed", async () => {
    const validator: Validator = { validate: async () => { throw new Error("The validation worker stopped."); }, dispose: () => {} };
    const workspace = await openWorkspace();
    const id = await importCard(workspace, settled());
    await renderWithWorkspace(workspace, <ValidatorContext value={validator}><Shell id={id} /></ValidatorContext>);
    await userEvent.setup().click(screen.getByRole("button", { name: "select" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Could not check this card: The validation worker stopped.");
  });
});
```

`apps/web/test/csp.test.ts` (worker-src in both policies; the built Worker files). 3 replacements, in order.

1. Replace:
```ts
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { OFFLINE_CSP, STATIC_CSP } from "../csp.ts";
```
with:
```ts
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { OFFLINE_CSP, STATIC_CSP } from "../csp.ts";
```

2. Replace:
```ts
    const policy = parse(OFFLINE_CSP);
    expect(effective(policy, "connect-src")).toEqual(["'none'"]);
    expect(policy.get("default-src")).toEqual(["'none'"]);
  });
  for (const [name, csp] of [["STATIC_CSP", STATIC_CSP], ["OFFLINE_CSP", OFFLINE_CSP]] as const) {
    test(`${name} names no remote source and no 'unsafe-eval'`, () => {
      for (const [directive, sources] of parse(csp)) {
        for (const source of sources) expect(source, `${directive} ${source}`).toMatch(ALLOWED);
```
with:
```ts
    const policy = parse(OFFLINE_CSP);
    expect(effective(policy, "connect-src")).toEqual(["'none'"]);
    expect(policy.get("default-src")).toEqual(["'none'"]);
  });
  test("Workers: the static folder's are its own files, the offline file's start from blob: URLs, and nothing else changed", () => {
    expect(effective(parse(STATIC_CSP), "worker-src")).toEqual(["'self'"]);
    expect(effective(parse(OFFLINE_CSP), "worker-src")).toEqual(["blob:"]);
    // Phase 2's policies plus the one worker-src directive each (phase 3 §5.3).
    expect(STATIC_CSP).toBe("default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self'");
    expect(OFFLINE_CSP).toBe("default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; worker-src blob:");
  });
  for (const [name, csp] of [["STATIC_CSP", STATIC_CSP], ["OFFLINE_CSP", OFFLINE_CSP]] as const) {
    test(`${name} names no remote source and no 'unsafe-eval'`, () => {
      for (const [directive, sources] of parse(csp)) {
        for (const source of sources) expect(source, `${directive} ${source}`).toMatch(ALLOWED);
```

3. Replace:
```ts
      expect(html).not.toMatch(/<script[^>]+src=["']https?:/i);
    });
  }
});
```
with:
```ts
      expect(html).not.toMatch(/<script[^>]+src=["']https?:/i);
    });
  }
});

describe("the built Workers", () => {
  test("the static folder ships the validation Worker as its own file", (ctx) => {
    const assets = join(web, "dist", "assets");
    if (!existsSync(assets)) {
      ctx.skip(`apps/web/dist is missing: ${MISSING}`);
      return;
    }
    expect(readdirSync(assets).filter((f) => /^validate\.worker-.*\.js$/.test(f))).toHaveLength(1);
  });
  test("the offline file is one file and starts its Workers from blob: URLs", (ctx) => {
    const dir = join(web, "dist-offline");
    if (!existsSync(join(dir, "ccedit.html"))) {
      ctx.skip(`dist-offline/ccedit.html is missing: ${MISSING}`);
      return;
    }
    expect(readdirSync(dir)).toEqual(["ccedit.html"]);
    const html = readFileSync(join(dir, "ccedit.html"), "utf8");
    // Checked as booleans: a failure would otherwise print the whole page.
    expect(html.includes(".createObjectURL("), "creates blob: URLs").toBe(true);
    expect(html.includes("ccedit-validate"), "names the validation Worker").toBe(true);
    expect(/validate\.worker-[\w-]+\.js/.test(html), "refers to no Worker file").toBe(false);
  });
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run apps/web/test/validate-worker.test.ts apps/web/test/problems.test.tsx apps/web/test/csp.test.ts`
Expected: FAIL — `../src/validate/validate.worker.ts` and `../src/validate/useValidation.ts` can't be resolved; the CSP strings lack `worker-src`.

- [ ] **Step 3: Implement**

`apps/web/src/validate/protocol.ts`:
```ts
import { validate, type Diagnostic, type JsonObject } from "@ccedit/core";

/** One request to the validation Worker; `seq` pairs it with its response. */
export interface ValidateRequest {
  seq: number;
  doc: JsonObject;
  kind: "card" | "lorebook";
  pending: string[];
}

export type ValidateResponse =
  | { seq: number; ok: true; diagnostics: Diagnostic[] }
  | { seq: number; ok: false; error: string };

/** What the Worker does with a request: core validate(), unchanged (main §8), with any failure as a message. */
export function handleValidate(req: ValidateRequest): ValidateResponse {
  try {
    return { seq: req.seq, ok: true, diagnostics: validate(req.doc, req.kind, { pending: req.pending }) };
  } catch (e) {
    return { seq: req.seq, ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
```

`apps/web/src/validate/validate.worker.ts`:
```ts
import { handleValidate, type ValidateRequest } from "./protocol.ts";

/** The end of a channel the Worker answers on: its global scope in a browser, a MessagePort in tests. */
export interface Port {
  onmessage: ((e: MessageEvent<ValidateRequest>) => void) | null;
  postMessage(message: unknown): void;
}

/** Answers every request on `port` with handleValidate's response. */
export function attach(port: Port): void {
  port.onmessage = (e) => port.postMessage(handleValidate(e.data));
}

// Only inside a Worker: importing this module elsewhere (tests) attaches nothing.
if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope === "function") attach(self as unknown as Port);
```

`apps/web/src/workers/spawn.ts`:
```ts
/** The app's Workers as the static build loads them: each is its own file next to the page (CSP `worker-src 'self'`).
 * The offline build swaps this module for spawn.offline.ts (vite.offline.config.ts). */
export const spawnValidationWorker = (): Worker =>
  new Worker(new URL("../validate/validate.worker.ts", import.meta.url), { type: "module", name: "ccedit-validate" });
```

`apps/web/src/workers/spawn.offline.ts`:
```ts
import ValidationWorker from "../validate/validate.worker.ts?worker&inline";

/** The app's Workers in the offline file: their code is inlined and each starts from a blob: URL (CSP
 * `worker-src blob:`), since a file:// page can't load a Worker from a file. Same exports as spawn.ts. */
export const spawnValidationWorker = (): Worker => new ValidationWorker({ name: "ccedit-validate" });
```

`apps/web/src/validate/client.ts`:
```ts
import type { Diagnostic, JsonObject } from "@ccedit/core";
import { spawnValidationWorker } from "../workers/spawn.ts";
import { handleValidate, type ValidateResponse } from "./protocol.ts";

/** What the client needs of a Worker (a real one, or a fake in tests). */
export interface WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null;
  onerror: ((e: ErrorEvent) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}

export interface Validator {
  validate(doc: JsonObject, kind: "card" | "lorebook", pending: readonly string[]): Promise<Diagnostic[]>;
  dispose(): void;
}

/** Validation in a Worker (main §8). Requests are answered in any order, each by its `seq`. When the Worker fails,
 * the requests waiting on it are rejected and the next request starts a new one. */
export function workerValidator(spawn: () => WorkerLike): Validator {
  let worker: WorkerLike | undefined;
  let seq = 0;
  const waiting = new Map<number, { resolve: (d: Diagnostic[]) => void; reject: (e: Error) => void }>();
  const stop = (message: string) => {
    for (const w of waiting.values()) w.reject(new Error(message));
    waiting.clear();
    worker?.terminate();
    worker = undefined;
  };
  const ensure = (): WorkerLike => {
    if (worker) return worker;
    const w = spawn();
    w.onmessage = (e) => {
      const r = e.data as ValidateResponse;
      const p = waiting.get(r.seq);
      if (!p) return;
      waiting.delete(r.seq);
      if (r.ok) p.resolve(r.diagnostics);
      else p.reject(new Error(r.error));
    };
    w.onerror = (e) => {
      e.preventDefault();
      stop(`The validation worker stopped${e.message ? `: ${e.message}` : "."}`);
    };
    worker = w;
    return w;
  };
  return {
    validate(doc, kind, pending) {
      return new Promise((resolve, reject) => {
        const n = ++seq;
        waiting.set(n, { resolve, reject });
        try {
          ensure().postMessage({ seq: n, doc, kind, pending: [...pending] });
        } catch (e) {
          waiting.delete(n);
          reject(e instanceof Error ? e : new Error(String(e)));
        }
      });
    },
    dispose: () => stop("The validation worker was closed."),
  };
}

/** The same work on this thread, for environments with no Worker at all (jsdom in the component tests). */
export function inlineValidator(): Validator {
  return {
    validate: async (doc, kind, pending) => {
      const r = handleValidate({ seq: 0, doc, kind, pending: [...pending] });
      if (!r.ok) throw new Error(r.error);
      return r.diagnostics;
    },
    dispose: () => {},
  };
}

let shared: Validator | undefined;

/** The app's validator: one Worker for the page, started on first use. */
export function sharedValidator(): Validator {
  shared ??= typeof Worker === "function" ? workerValidator(spawnValidationWorker) : inlineValidator();
  return shared;
}
```

`apps/web/src/validate/useValidation.ts`:
```ts
import { createContext, useContext, useEffect, useState } from "react";
import type { Diagnostic, JsonObject } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { sharedValidator, type Validator } from "./client.ts";

/** Lets a test (or another host) supply the validator; the app uses sharedValidator(). */
export const ValidatorContext = createContext<Validator | undefined>(undefined);
export const useValidator = (): Validator => useContext(ValidatorContext) ?? sharedValidator();

export interface Validation {
  id: CardId;
  /** The card object the result is for (compare with the record's to know it is current). */
  card: JsonObject;
  list: Diagnostic[];
  error?: string;
}

export const DEBOUNCE_MS = 300;

/** validate() of `card` in the Worker, 300 ms after it stops changing (main §8). A result that arrives after the
 * card, its kind or its pending judgements changed again is dropped. */
export function useValidation(id: CardId | undefined, card: JsonObject | undefined, kind: "card" | "lorebook" | undefined, pending: readonly string[]): Validation | undefined {
  const validator = useValidator();
  const [result, setResult] = useState<Validation | undefined>();
  // One string, so an equal pending list from a re-read record doesn't validate again.
  const pendingKey = JSON.stringify(pending);
  useEffect(() => {
    if (id === undefined || !card || !kind) return;
    let live = true;
    const t = setTimeout(() => {
      validator.validate(card, kind, JSON.parse(pendingKey) as string[]).then(
        (list) => { if (live) setResult({ id, card, list }); },
        (e: unknown) => { if (live) setResult({ id, card, list: [], error: e instanceof Error ? e.message : String(e) }); },
      );
    }, DEBOUNCE_MS);
    return () => { live = false; clearTimeout(t); };
  }, [validator, id, card, kind, pendingKey]);
  return result;
}
```

`apps/web/src/panels/ProblemsPanel.tsx` (results come from useValidation). 4 replacements, in order.

1. Replace:
```tsx
import { useEffect, useState } from "react";
import type { CardId } from "@ccedit/workspace";
import { quickFix, validate, type Diagnostic } from "@ccedit/core";
import { useCard, useEdit, useLock, useSelection, useWorkspace } from "../state/WorkspaceContext.tsx";
import { tabForPath } from "../state/selection.ts";
```
with:
```tsx
import { useEffect } from "react";
import { quickFix, type Diagnostic } from "@ccedit/core";
import { useCard, useEdit, useLock, useSelection, useWorkspace } from "../state/WorkspaceContext.tsx";
import { useValidation } from "../validate/useValidation.ts";
import { tabForPath } from "../state/selection.ts";
```

2. Replace:
```tsx

/** §5.4 Problems: validate() diagnostics, refreshed 300 ms after edits stop, each linked to its field, with quick fixes. */
export function ProblemsPanel() {
```
with:
```tsx

const NO_PENDING: readonly string[] = [];

/** §5.4 Problems: validate() diagnostics from the validation Worker, refreshed 300 ms after edits stop, each linked
 * to its field, with quick fixes. Judgements still awaiting a decision are passed as `pending`. */
export function ProblemsPanel() {
```

3. Replace:
```tsx
  const { error, run, clear } = useRun();
  const [result, setResult] = useState<{ id: CardId; card: unknown; list: Diagnostic[] } | undefined>();
  const card = record?.card;
  const kind = record?.kind;
  // The judgements still awaiting a decision, as one string so an equal list doesn't re-run validation.
  const pendingKey = JSON.stringify(record?.upgrade?.pending ?? []);

  useEffect(() => {
    if (!card || !kind) return;
    if (cardId === undefined) return;
    const pending = JSON.parse(pendingKey) as string[];
    const t = setTimeout(() => setResult({ id: cardId, card, list: sortDiagnostics(validate(card, kind, { pending })) }), 300);
    return () => clearTimeout(t);
  }, [card, kind, cardId, pendingKey]);
  useEffect(() => { clear(); }, [cardId, clear]);
```
with:
```tsx
  const { error, run, clear } = useRun();
  const result = useValidation(cardId, record?.card, record?.kind, record?.upgrade?.pending ?? NO_PENDING);
  useEffect(() => { clear(); }, [cardId, clear]);
```

4. Replace:
```tsx
  if (!record || !result || result.id !== cardId) return <p role="status">Checking…</p>;
  const list = result.list;
  if (list.length === 0) return <p className="empty">No problems found.</p>;
```
with:
```tsx
  if (!record || !result || result.id !== cardId) return <p role="status">Checking…</p>;
  if (result.error !== undefined) return <p role="alert" className="inline-error">Could not check this card: {result.error}</p>;
  const list = sortDiagnostics(result.list);
  if (list.length === 0) return <p className="empty">No problems found.</p>;
```

`apps/web/csp.ts` (one worker-src directive per build). Replace:
```ts

/** The static folder: only the page's own files, plus blob:/data: images and inline styles (Radix, CodeMirror). */
export const STATIC_CSP =
  "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self'";

/** The offline file has no "own files": its script and styles are inline, and nothing may be fetched at all. */
export const OFFLINE_CSP =
  "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'";
```
with:
```ts

/** The static folder: only the page's own files, plus blob:/data: images and inline styles (Radix, CodeMirror).
 * Its Workers are its own files too (phase 3 §5.3). */
export const STATIC_CSP =
  "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; worker-src 'self'";

/** The offline file has no "own files": its script and styles are inline, and nothing may be fetched at all. Its
 * Workers start from blob: URLs made from inlined code (phase 3 §5.3). */
export const OFFLINE_CSP =
  "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'; worker-src blob:";
```

`apps/web/vite.offline.config.ts` (swap spawn.ts for spawn.offline.ts). 2 replacements, in order.

1. Replace:
```ts

/** One self-contained file (dist-offline/ccedit.html) that opens from file:// with no server. */
```
with:
```ts

const spawn = fileURLToPath(new URL("./src/workers/spawn.ts", import.meta.url));
const spawnOffline = fileURLToPath(new URL("./src/workers/spawn.offline.ts", import.meta.url));

/** Swaps src/workers/spawn.ts for spawn.offline.ts, whose Workers are inlined (`?worker&inline`) and start from
 * blob: URLs: vite-plugin-singlefile inlines scripts, not Worker files, and a file:// page can't load one. */
const inlineWorkers = (): Plugin => ({
  name: "ccedit-inline-workers",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (!/\bspawn(\.ts)?$/.test(source)) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return resolved?.id === spawn ? spawnOffline : null;
  },
});

/** One self-contained file (dist-offline/ccedit.html) that opens from file:// with no server. */
```

2. Replace:
```ts
  base: "./",
  plugins: [react(), csp(OFFLINE_CSP), viteSingleFile(), renameTo("ccedit.html")],
  resolve: { alias },
```
with:
```ts
  base: "./",
  plugins: [inlineWorkers(), react(), csp(OFFLINE_CSP), viteSingleFile(), renameTo("ccedit.html")],
  resolve: { alias },
```

- [ ] **Step 4: Run the tests and both builds**

Run: `pnpm vitest run apps/web/test/validate-worker.test.ts apps/web/test/problems.test.tsx`
Expected: PASS (validate-worker 24 tests: 19 corpus cards, the busy card, four client tests).

Run: `pnpm build:web && ls apps/web/dist/assets`
Expected: exit 0; the listing has `validate.worker-<hash>.js` next to `index-<hash>.js`.

Run: `pnpm build:offline && ls apps/web/dist-offline`
Expected: exit 0; only `ccedit.html`.

Run: `pnpm vitest run apps/web/test/csp.test.ts`
Expected: PASS, none skipped (the built pages and built Workers are checked).

Run: `pnpm test && pnpm typecheck`
Expected: all pass, exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/validate apps/web/src/workers apps/web/src/panels/ProblemsPanel.tsx apps/web/csp.ts apps/web/vite.offline.config.ts apps/web/test/validate-worker.test.ts apps/web/test/problems.test.tsx apps/web/test/csp.test.ts
git commit -m "Web: run validation in a Worker, as its own file in the static build and inlined in the offline one"
```

### Task 6: Web — pattern-tester Worker

**Goal:** User-supplied script patterns run only in a dedicated Worker (main §9.3, phase 3 §5.3): `testPattern(pattern, flags, replacement, text): Promise<PatternResult>` with a 250 ms limit; on timeout the Worker is terminated and recreated on the next test, and the result says "pattern too slow"; invalid patterns and runtime errors come back with their message. A `PatternTester` component (pattern, flags and replacement from props; a sample text field; the output) is ready for Task 9 to embed per script in the Scripts tab.

**Files:**
- Create: `apps/web/src/scripts/pattern-protocol.ts` (`PatternRequest`, `PatternMatch`, `PatternResult`, `MAX_MATCHES`), `apps/web/src/scripts/pattern.worker.ts` (`runPattern`, `attach`; no run-time imports), `apps/web/src/scripts/testPattern.ts` (`workerPatternTester`, `testPattern`, `PATTERN_LIMIT_MS`, `TOO_SLOW`), `apps/web/src/scripts/PatternTester.tsx` (`PatternTester`, `PatternTesterContext`)
- Modify: `apps/web/src/workers/spawn.ts` and `apps/web/src/workers/spawn.offline.ts` (add `spawnPatternWorker`), `apps/web/src/styles/app.css` (tester styles)
- Create (tests): `apps/web/test/pattern-node-worker.ts` (the Worker's handler on a `node:worker_threads` thread), `apps/web/test/pattern-worker.test.ts`, `apps/web/test/PatternTester.test.tsx`
- Modify (test): `apps/web/test/csp.test.ts` (the static build ships the pattern Worker file; the offline file names no Worker file)

**Interface for Task 9:**
```tsx
import { PatternTester } from "../scripts/PatternTester.tsx";
// find "/\[sold: (\d+)\]/g" → core splitPattern(find) gives { pattern, flags } (undefined when not /…/flags)
<PatternTester pattern={parts.pattern} flags={parts.flags} replacement={script.replace} label={`Test script ${i + 1}`} />
```
The panel is a `<section aria-label={label}>` with a "Sample text" textarea, a "Run test" button, `role="status"` "Testing…", a `role="status"` "Test result" region (match count, matches list, "Result" `<pre>`), and `role="alert"` for "pattern too slow", invalid-pattern and runtime messages. It edits nothing on the card, so it stays usable in a read-only tab (phase 2 precedent: "Download original"); it needs no flush registration.

**Acceptance Criteria:**
- [ ] `runPattern` follows §11.3: with `g` every match is replaced and listed, without it only the first; `$1`, `$<name>`, `$&`, `$$` work; a group that didn't take part is `null`; at most 100 matches listed (`truncated`), output always complete; a bad pattern or flag is `reason: "invalid"` with the engine's message
- [ ] On a real thread (`node:worker_threads`), `/^(a+)+$/` on `"a"×40 + "b"` resolves `{ ok: false, reason: "timeout", message: "pattern too slow" }` after ≥ 240 ms and < 2 s; that Worker is terminated; the next test spawns a new Worker and succeeds
- [ ] Tests run one at a time, each with its own 250 ms from when it is posted (a slow test queued before a quick one doesn't time the quick one out); a Worker that can't start or fails is reported as `reason: "error"`
- [ ] Without any `Worker` (jsdom) the tester refuses: the pattern never runs on the page's thread
- [ ] `PatternTester` passes its props and the typed sample to the tester, shows the result, matches, "pattern too slow" and invalid-pattern messages, disables "Run test" while a test runs, and clears a result when the pattern or text changes
- [ ] Both builds succeed; `dist/assets/pattern.worker-<hash>.js` exists; the offline file is still one file with no Worker file named

**Verify:** `pnpm build:web && pnpm build:offline && pnpm test && pnpm typecheck` → all pass, exit 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

`apps/web/test/pattern-node-worker.ts`:
```ts
// Started by pattern-worker.test.ts with node:worker_threads: the pattern Worker's own handler on a real thread, so a
// runaway pattern can be stopped only by terminating the thread, as in a browser.
import { parentPort } from "node:worker_threads";
import { attach, type Port } from "../src/scripts/pattern.worker.ts";

const port: Port = { onmessage: null, postMessage: (m) => parentPort!.postMessage(m) };
attach(port);
parentPort!.on("message", (data) => port.onmessage?.({ data } as MessageEvent));
```

`apps/web/test/pattern-worker.test.ts`:
```ts
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { Worker } from "node:worker_threads";
import { runPattern } from "../src/scripts/pattern.worker.ts";
import { MAX_MATCHES } from "../src/scripts/pattern-protocol.ts";
import { TOO_SLOW, workerPatternTester } from "../src/scripts/testPattern.ts";
import type { WorkerLike } from "../src/validate/client.ts";

const run = (pattern: string, flags: string, replacement: string, text: string) => runPattern({ seq: 1, pattern, flags, replacement, text });

describe("runPattern (inside the Worker)", () => {
  test("g replaces every match and lists them, with their groups", () => {
    expect(run("\\[sold: (\\d+)\\]", "g", "($1 sold)", "a [sold: 3] b [sold: 12]")).toEqual({
      ok: true, output: "a (3 sold) b (12 sold)", truncated: false,
      matches: [{ index: 2, text: "[sold: 3]", groups: ["3"] }, { index: 14, text: "[sold: 12]", groups: ["12"] }],
    });
  });
  test("without g only the first match is replaced (§11.3)", () => {
    expect(run("o", "", "0", "foo boo")).toEqual({ ok: true, output: "f0o boo", truncated: false, matches: [{ index: 1, text: "o", groups: [] }] });
  });
  test("ECMAScript replacement forms, and a group that didn't take part", () => {
    const r = run("(?<w>\\w+)(x)?", "", "$<w>-$2-$&-$$", "hi");
    expect(r).toEqual({ ok: true, output: "hi--hi-$", truncated: false, matches: [{ index: 0, text: "hi", groups: ["hi", null] }] });
  });
  test("no match", () => {
    expect(run("z", "g", "y", "abc")).toEqual({ ok: true, output: "abc", matches: [], truncated: false });
  });
  test("an invalid pattern or flag", () => {
    expect(run("a(", "", "", "a")).toMatchObject({ ok: false, reason: "invalid", message: expect.stringMatching(/Invalid regular expression/) });
    expect(run("a", "gq", "", "a")).toMatchObject({ ok: false, reason: "invalid", message: expect.stringMatching(/flags/i) });
  });
  test("only the first matches are listed; the output is complete", () => {
    const r = run("a", "g", "b", "a".repeat(MAX_MATCHES + 5));
    expect(r).toMatchObject({ ok: true, output: "b".repeat(MAX_MATCHES + 5), truncated: true });
    expect(r.ok && r.matches).toHaveLength(MAX_MATCHES);
  });
});

/** A node:worker_threads thread running the pattern Worker's handler, behind the browser Worker's interface. */
class ThreadWorker implements WorkerLike {
  onmessage: ((e: MessageEvent) => void) | null = null;
  onerror: ((e: ErrorEvent) => void) | null = null;
  readonly thread = new Worker(new URL("./pattern-node-worker.ts", import.meta.url));
  terminated = false;
  constructor() {
    this.thread.on("message", (data: unknown) => this.onmessage?.({ data } as MessageEvent));
    this.thread.on("error", (e: Error) => this.onerror?.({ message: e.message, preventDefault() {} } as ErrorEvent));
  }
  postMessage(message: unknown): void {
    this.thread.postMessage(message);
  }
  terminate(): void {
    this.terminated = true;
    void this.thread.terminate();
  }
}

// /^(a+)+$/ backtracks exponentially on "aaa…ab": it would run for far longer than any test.
const CATASTROPHIC = ["^(a+)+$", "", "x", `${"a".repeat(40)}b`] as const;

describe("testPattern's Worker client, on a real thread", () => {
  test("a pattern's result comes back from the Worker", async () => {
    const tester = workerPatternTester(() => new ThreadWorker());
    expect(await tester.test("b", "g", "B", "abcb")).toMatchObject({ ok: true, output: "aBcB" });
    expect(await tester.test("(", "", "", "x")).toMatchObject({ ok: false, reason: "invalid" });
    tester.dispose();
  });

  test("a catastrophic pattern is stopped at the limit: the Worker is terminated and the next test gets a new one", async () => {
    const workers: ThreadWorker[] = [];
    const tester = workerPatternTester(() => { const w = new ThreadWorker(); workers.push(w); return w; }, 250);
    expect(await tester.test("a", "", "b", "a")).toMatchObject({ ok: true, output: "b" }); // the thread is up
    const started = performance.now();
    expect(await tester.test(...CATASTROPHIC)).toEqual({ ok: false, reason: "timeout", message: TOO_SLOW });
    const took = performance.now() - started;
    expect(took).toBeGreaterThanOrEqual(240);
    expect(took).toBeLessThan(2000);
    expect(workers[0]!.terminated).toBe(true);
    expect(await tester.test("a", "g", "b", "aa")).toMatchObject({ ok: true, output: "bb" });
    expect(workers).toHaveLength(2);
    expect(workers[1]!.terminated).toBe(false);
    tester.dispose();
    expect(workers[1]!.terminated).toBe(true);
  });

  test("tests run one at a time, so a slow one doesn't use up the next one's time", async () => {
    const tester = workerPatternTester(() => new ThreadWorker(), 250);
    await tester.test("a", "", "b", "a");
    const [slow, quick] = await Promise.all([tester.test(...CATASTROPHIC), tester.test("c", "", "d", "c")]);
    expect(slow).toMatchObject({ reason: "timeout" });
    expect(quick).toMatchObject({ ok: true, output: "d" });
    tester.dispose();
  });

  test("a Worker that can't start, or fails, is reported", async () => {
    const blocked = workerPatternTester(() => { throw new Error("blocked by CSP"); });
    expect(await blocked.test("a", "", "", "a")).toEqual({ ok: false, reason: "error", message: "blocked by CSP" });
    let n = 0;
    const failing = workerPatternTester(() => {
      n++;
      const w: WorkerLike = { onmessage: null, onerror: null, terminate() {}, postMessage() { queueMicrotask(() => w.onerror?.({ message: "boom", preventDefault() {} } as ErrorEvent)); } };
      return w;
    });
    expect(await failing.test("a", "", "", "a")).toEqual({ ok: false, reason: "error", message: "boom" });
    await failing.test("a", "", "", "a");
    expect(n).toBe(2);
  });
});
```

`apps/web/test/PatternTester.test.tsx`:
```tsx
import { describe, expect, test } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { PatternTester, PatternTesterContext } from "../src/scripts/PatternTester.tsx";
import { runPattern } from "../src/scripts/pattern.worker.ts";
import type { PatternResult } from "../src/scripts/pattern-protocol.ts";
import { TOO_SLOW, type PatternTester as Tester } from "../src/scripts/testPattern.ts";

/** A tester that records each call and answers with `answer` (by default what the Worker would). */
function fakeTester(answer?: (pattern: string, flags: string, replacement: string, text: string) => Promise<PatternResult>) {
  const calls: string[][] = [];
  const tester: Tester = {
    test: (pattern, flags, replacement, text) => {
      calls.push([pattern, flags, replacement, text]);
      return answer ? answer(pattern, flags, replacement, text) : Promise.resolve(runPattern({ seq: 1, pattern, flags, replacement, text }));
    },
    dispose: () => {},
  };
  return { tester, calls };
}

const renderWith = (tester: Tester, props = { pattern: "\\[sold: (\\d+)\\]", flags: "g", replacement: "($1 sold)" }) =>
  render(<PatternTesterContext value={tester}><PatternTester {...props} /></PatternTesterContext>);

describe("PatternTester", () => {
  test("runs the script's pattern, flags and replacement on the sample text and shows the result and matches", async () => {
    const { tester, calls } = fakeTester();
    renderWith(tester);
    const user = userEvent.setup();
    await user.type(screen.getByLabelText("Sample text"), "a [[sold: 3] b"); // "[[" types one "["
    await user.click(screen.getByRole("button", { name: "Run test" }));
    const result = await screen.findByRole("status", { name: "Test result" });
    expect(calls).toEqual([["\\[sold: (\\d+)\\]", "g", "($1 sold)", "a [sold: 3] b"]]);
    expect(within(result).getByText("1 match")).toBeTruthy();
    expect(within(result).getByText("a (3 sold) b").tagName).toBe("PRE");
    expect(within(within(result).getByRole("list", { name: "Matches" })).getByRole("listitem").textContent).toBe("[sold: 3] at 2 — groups: 3");
  });

  test("a pattern that runs too long says so", async () => {
    const { tester } = fakeTester(async () => ({ ok: false, reason: "timeout", message: TOO_SLOW }));
    renderWith(tester);
    await userEvent.setup().click(screen.getByRole("button", { name: "Run test" }));
    expect((await screen.findByRole("alert")).textContent).toBe("pattern too slow");
  });

  test("an invalid pattern shows its message", async () => {
    const { tester } = fakeTester();
    renderWith(tester, { pattern: "a(", flags: "", replacement: "" });
    await userEvent.setup().click(screen.getByRole("button", { name: "Run test" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Invalid regular expression/);
  });

  test("while a test runs the button waits; a result is cleared when the pattern or the text changes", async () => {
    let release!: (r: PatternResult) => void;
    const { tester } = fakeTester(() => new Promise((r) => { release = r; }));
    const { rerender } = renderWith(tester, { pattern: "a", flags: "g", replacement: "b" });
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Run test" }));
    expect(screen.getByRole("status").textContent).toBe("Testing…");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Run test" }).disabled).toBe(true);
    release({ ok: true, output: "b", matches: [], truncated: false });
    await screen.findByRole("status", { name: "Test result" });

    rerender(<PatternTesterContext value={tester}><PatternTester pattern="c" flags="g" replacement="b" /></PatternTesterContext>);
    expect(screen.queryByRole("status", { name: "Test result" })).toBeNull();
  });

  test("with no Worker at all the pattern is never run on the page", async () => {
    render(<PatternTester pattern="a" flags="" replacement="b" />); // jsdom has no Worker
    await userEvent.setup().click(screen.getByRole("button", { name: "Run test" }));
    expect((await screen.findByRole("alert")).textContent).toBe("This browser can't start a Worker, so patterns can't be tested safely.");
  });
});
```

`apps/web/test/csp.test.ts` (the pattern Worker in the built output). 3 replacements, in order.

1. Replace:
```ts
describe("the built Workers", () => {
  test("the static folder ships the validation Worker as its own file", (ctx) => {
    const assets = join(web, "dist", "assets");
```
with:
```ts
describe("the built Workers", () => {
  test("the static folder ships the validation and pattern Workers as their own files", (ctx) => {
    const assets = join(web, "dist", "assets");
```

2. Replace:
```ts
    expect(readdirSync(assets).filter((f) => /^validate\.worker-.*\.js$/.test(f))).toHaveLength(1);
  });
```
with:
```ts
    expect(readdirSync(assets).filter((f) => /^validate\.worker-.*\.js$/.test(f))).toHaveLength(1);
    expect(readdirSync(assets).filter((f) => /^pattern\.worker-.*\.js$/.test(f))).toHaveLength(1);
  });
```

3. Replace:
```ts
    expect(html.includes("ccedit-validate"), "names the validation Worker").toBe(true);
    expect(/validate\.worker-[\w-]+\.js/.test(html), "refers to no Worker file").toBe(false);
  });
```
with:
```ts
    expect(html.includes("ccedit-validate"), "names the validation Worker").toBe(true);
    expect(/(validate|pattern)\.worker-[\w-]+\.js/.test(html), "refers to no Worker file").toBe(false);
  });
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run apps/web/test/pattern-worker.test.ts apps/web/test/PatternTester.test.tsx`
Expected: FAIL — `../src/scripts/pattern.worker.ts`, `../src/scripts/testPattern.ts` and `../src/scripts/PatternTester.tsx` can't be resolved.

- [ ] **Step 3: Implement**

`apps/web/src/scripts/pattern-protocol.ts`:
```ts
/** One pattern test (V4 §11.3): `new RegExp(pattern, flags)` run over `text`, each match replaced by `replacement`. */
export interface PatternRequest {
  seq: number;
  pattern: string;
  flags: string;
  replacement: string;
  text: string;
}

export interface PatternMatch {
  index: number;
  text: string;
  /** Numbered groups; null for one that didn't take part in the match. */
  groups: (string | null)[];
}

export type PatternResult =
  | { ok: true; output: string; matches: PatternMatch[]; truncated: boolean }
  | { ok: false; reason: "invalid" | "error" | "timeout"; message: string };

export type PatternResponse = { seq: number; result: PatternResult };

/** At most this many matches are listed (the output is always complete). */
export const MAX_MATCHES = 100;
```

`apps/web/src/scripts/pattern.worker.ts`:
```ts
// The only place the editor runs a card's pattern against text (main §9.3). It imports nothing at run time, so the
// tests can start it under Node's worker_threads too.
import { MAX_MATCHES, type PatternMatch, type PatternRequest, type PatternResponse, type PatternResult } from "./pattern-protocol.ts";

const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Compiles and runs one request. An invalid pattern or flags is "invalid"; anything thrown while running, "error". */
export function runPattern(req: PatternRequest): PatternResult {
  let re: RegExp;
  try {
    re = new RegExp(req.pattern, req.flags);
  } catch (e) {
    return { ok: false, reason: "invalid", message: message(e) };
  }
  try {
    const matches: PatternMatch[] = [];
    let truncated = false;
    // Without the g flag only the first match is replaced (§11.3), so only it is listed.
    const all = re.global ? req.text.matchAll(re) : [re.exec(req.text)];
    for (const m of all) {
      if (!m) break;
      if (matches.length === MAX_MATCHES) {
        truncated = true;
        break;
      }
      matches.push({ index: m.index ?? 0, text: m[0], groups: m.slice(1).map((g) => g ?? null) });
    }
    re.lastIndex = 0;
    return { ok: true, output: req.text.replace(re, req.replacement), matches, truncated };
  } catch (e) {
    return { ok: false, reason: "error", message: message(e) };
  }
}

/** The end of a channel the Worker answers on: its global scope in a browser, an adapter in tests. */
export interface Port {
  onmessage: ((e: MessageEvent<PatternRequest>) => void) | null;
  postMessage(message: unknown): void;
}

export function attach(port: Port): void {
  port.onmessage = (e) => port.postMessage({ seq: e.data.seq, result: runPattern(e.data) } satisfies PatternResponse);
}

if (typeof (globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope === "function") attach(self as unknown as Port);
```

`apps/web/src/scripts/testPattern.ts`:
```ts
import { spawnPatternWorker } from "../workers/spawn.ts";
import type { WorkerLike } from "../validate/client.ts";
import type { PatternResponse, PatternResult } from "./pattern-protocol.ts";

/** How long a pattern may run (main §9.3, phase 3 §5.3). */
export const PATTERN_LIMIT_MS = 250;
export const TOO_SLOW = "pattern too slow";

export interface PatternTester {
  test(pattern: string, flags: string, replacement: string, text: string): Promise<PatternResult>;
  dispose(): void;
}

/** Runs patterns in a dedicated Worker, one test at a time. A test still running after `limitMs` is answered
 * "pattern too slow"; its Worker is terminated (the only way to stop a runaway pattern) and the next test starts a
 * new one. A Worker that fails is replaced the same way. */
export function workerPatternTester(spawn: () => WorkerLike, limitMs = PATTERN_LIMIT_MS): PatternTester {
  let worker: WorkerLike | undefined;
  let seq = 0;
  let queue: Promise<unknown> = Promise.resolve();
  const kill = () => {
    worker?.terminate();
    worker = undefined;
  };
  const once = (pattern: string, flags: string, replacement: string, text: string) =>
    new Promise<PatternResult>((resolve) => {
      const n = ++seq;
      let w: WorkerLike;
      try {
        w = worker ??= spawn();
      } catch (e) {
        resolve({ ok: false, reason: "error", message: e instanceof Error ? e.message : String(e) });
        return;
      }
      const done = (result: PatternResult) => {
        clearTimeout(timer);
        w.onmessage = null;
        w.onerror = null;
        resolve(result);
      };
      const timer = setTimeout(() => {
        kill();
        done({ ok: false, reason: "timeout", message: TOO_SLOW });
      }, limitMs);
      w.onmessage = (e) => {
        const r = e.data as PatternResponse;
        if (r.seq === n) done(r.result);
      };
      w.onerror = (e) => {
        e.preventDefault();
        kill();
        done({ ok: false, reason: "error", message: e.message || "The pattern tester stopped." });
      };
      w.postMessage({ seq: n, pattern, flags, replacement, text });
    });
  return {
    test(pattern, flags, replacement, text) {
      const run = queue.then(() => once(pattern, flags, replacement, text));
      queue = run;
      return run;
    },
    dispose: kill,
  };
}

/** Where there are no Workers at all (jsdom), patterns are never run on the page's own thread. */
export const noWorkerTester: PatternTester = {
  test: async () => ({ ok: false, reason: "error", message: "This browser can't start a Worker, so patterns can't be tested safely." }),
  dispose: () => {},
};

let shared: PatternTester | undefined;

/** The app's pattern tester, started on first use. */
export function sharedPatternTester(): PatternTester {
  shared ??= typeof Worker === "function" ? workerPatternTester(spawnPatternWorker) : noWorkerTester;
  return shared;
}

/** Test one pattern in the app's pattern Worker (phase 3 §5.3). */
export const testPattern = (pattern: string, flags: string, replacement: string, text: string): Promise<PatternResult> =>
  sharedPatternTester().test(pattern, flags, replacement, text);
```

`apps/web/src/scripts/PatternTester.tsx`:
```tsx
import { createContext, useContext, useEffect, useId, useState } from "react";
import type { PatternResult } from "./pattern-protocol.ts";
import { sharedPatternTester, type PatternTester as Tester } from "./testPattern.ts";

/** Lets a test supply the tester; the app uses the shared pattern Worker. */
export const PatternTesterContext = createContext<Tester | undefined>(undefined);

const count = (n: number) => `${n} ${n === 1 ? "match" : "matches"}`;

/** The Test panel of one script (phase 3 §5.3): sample text in, the replaced text and the matches out. The pattern
 * runs only in the pattern Worker, for at most 250 ms. Testing changes nothing on the card, so it stays usable in a
 * read-only tab (like "Download original"). */
export function PatternTester({ pattern, flags, replacement, label = "Test" }: {
  pattern: string; flags: string; replacement: string; label?: string;
}) {
  const tester = useContext(PatternTesterContext) ?? sharedPatternTester();
  const [text, setText] = useState("");
  const [state, setState] = useState<{ result: PatternResult; for: string } | "running" | undefined>();
  const inputs = JSON.stringify([pattern, flags, replacement, text]);
  const sampleId = useId();
  // A result is for the inputs it was made from: change any of them and it is cleared.
  useEffect(() => setState(undefined), [inputs]);

  const run = async () => {
    setState("running");
    const result = await tester.test(pattern, flags, replacement, text);
    setState((s) => (s === "running" ? { result, for: inputs } : s));
  };
  const result = typeof state === "object" && state.for === inputs ? state.result : undefined;

  return (
    <section className="pattern-tester" aria-label={label}>
      <div className="field">
        <label className="field-label" htmlFor={sampleId}>Sample text</label>
        <textarea id={sampleId} rows={4} value={text} onChange={(e) => setText(e.target.value)} />
      </div>
      <button type="button" onClick={() => void run()} disabled={state === "running"}>Run test</button>
      {state === "running" && <p role="status">Testing…</p>}
      {result && !result.ok && <p role="alert" className="inline-error">{result.message}</p>}
      {result?.ok && (
        <div role="status" aria-label="Test result">
          <p className="hint">{count(result.matches.length)}{result.truncated ? " (only the first are listed)" : ""}</p>
          {result.matches.length > 0 && (
            <ol className="pattern-matches" aria-label="Matches">
              {result.matches.map((m, i) => (
                <li key={i}>
                  <code>{m.text}</code> at {m.index}
                  {m.groups.length > 0 && <> — groups: {m.groups.map((g, j) => <code key={j}>{g ?? "(none)"}</code>)}</>}
                </li>
              ))}
            </ol>
          )}
          <div className="field">
            <span className="field-label">Result</span>
            <pre className="pattern-output">{result.output}</pre>
          </div>
        </div>
      )}
    </section>
  );
}
```

`apps/web/src/workers/spawn.ts` (add the pattern Worker). Replace:
```ts
  new Worker(new URL("../validate/validate.worker.ts", import.meta.url), { type: "module", name: "ccedit-validate" });
```
with:
```ts
  new Worker(new URL("../validate/validate.worker.ts", import.meta.url), { type: "module", name: "ccedit-validate" });
export const spawnPatternWorker = (): Worker =>
  new Worker(new URL("../scripts/pattern.worker.ts", import.meta.url), { type: "module", name: "ccedit-pattern" });
```

`apps/web/src/workers/spawn.offline.ts` (add the pattern Worker). 2 replacements, in order.

1. Replace:
```ts
import ValidationWorker from "../validate/validate.worker.ts?worker&inline";
```
with:
```ts
import ValidationWorker from "../validate/validate.worker.ts?worker&inline";
import PatternWorker from "../scripts/pattern.worker.ts?worker&inline";
```

2. Replace:
```ts
export const spawnValidationWorker = (): Worker => new ValidationWorker({ name: "ccedit-validate" });
```
with:
```ts
export const spawnValidationWorker = (): Worker => new ValidationWorker({ name: "ccedit-validate" });
export const spawnPatternWorker = (): Worker => new PatternWorker({ name: "ccedit-pattern" });
```

`apps/web/src/styles/app.css`: append at the end of the file:
```css
.pattern-tester { display: flex; flex-direction: column; gap: 8px; }
.pattern-tester textarea { font-family: var(--mono); width: 100%; }
.pattern-output { font-family: var(--mono); white-space: pre-wrap; margin: 0; padding: 4px 6px; border: 1px solid var(--border); border-radius: var(--radius); }
.pattern-matches code + code { margin-left: 6px; }
```

- [ ] **Step 4: Run the tests and both builds**

Run: `pnpm vitest run apps/web/test/pattern-worker.test.ts apps/web/test/PatternTester.test.tsx`
Expected: PASS (10 + 5 tests; the catastrophic-pattern test takes about 250 ms).

Run: `pnpm build:web && ls apps/web/dist/assets && pnpm build:offline && ls apps/web/dist-offline`
Expected: exit 0; `pattern.worker-<hash>.js` and `validate.worker-<hash>.js` in `dist/assets`; only `ccedit.html` in `dist-offline`.

Run: `pnpm test && pnpm typecheck`
Expected: all pass, exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/scripts apps/web/src/workers apps/web/src/styles/app.css apps/web/test/pattern-node-worker.ts apps/web/test/pattern-worker.test.ts apps/web/test/PatternTester.test.tsx apps/web/test/csp.test.ts
git commit -m "Web: pattern tester Worker with a 250 ms limit, and the PatternTester panel"
```

---

### Task 7: Export dialog: target choice and the down-conversion changes first

**Goal:** The export dialog lets you choose the target (V4, V4 + V3.1, V3.1) and whether V4-only data is kept or dropped. Before Export, it lists each card's down-conversion changes from `Workspace.previewExport`. The workspace writes the chosen target with `Workspace.exportCards`, and `exportV4` stays as a thin wrapper around it.

**Files:**
- Modify: `packages/workspace/src/export.ts` (`ExportOptions` with `target`/`v4Only`, `itemOutput`, write with core `writeCard`, names with core `outputName(…, target)`)
- Modify: `packages/workspace/src/workspace.ts` (`exportCards`, `previewExport`; `exportV4` becomes a wrapper)
- Modify: `packages/workspace/src/index.ts` (export `itemOutput`, `ExportOptions`)
- Modify (full new file): `apps/web/src/export/ExportDialog.tsx`
- Test: `packages/workspace/test/export-targets.test.ts` (create), `apps/web/test/ExportDialog.test.tsx` (add tests)

**Acceptance Criteria:**
- [ ] `exportCards(ids, { format, target, provenance, v4Only })` writes `<base>.<target>.<ext>` with core `writeCard`. A `v31` file is `v4AsV3(card).doc`. `v4+v31` PNG carries the companion. `v4+v31` with JSON fails that card (core `bad-format`) and the others still export. A lorebook is always JSON, and `v4+v31` writes it as V4.
- [ ] `exportV4(ids, o)` deep-equals `exportCards(ids, { ...o, target: "v4" })`, and every existing exportV4 test stays green.
- [ ] `previewExport(id, { format, target, v4Only })` returns `[]` for `v4`. For `v31` / `v4+v31` it returns exactly the changes `v4AsV3` records for the working copy (`info` when kept, `loss` when dropped). An unknown id throws.
- [ ] The dialog shows Target radios. The default is `defaultTarget(format)` (V4 for JSON, V4 + V3.1 for PNG/CHARX) and is reset when the format changes. V4 + V3.1 is disabled for JSON and for lorebook-only selections.
- [ ] With a V3.1 target, the dialog shows "V4-only data: Keep / Drop" and, before Export, a "Changes for <card>" list (Kept/Loss, pointer, message) per card, recomputed when the options change. The downloaded file is named `.v31.` / `.v4+v31.`.
- [ ] The existing dialog tests (provenance, PNG failure, lorebook JSON only, zip, commit of pending typing) stay green.

**Verify:** `pnpm vitest run packages/workspace/test/export-targets.test.ts apps/web/test/ExportDialog.test.tsx && pnpm typecheck` → 2 files, 19 tests pass; typecheck exits 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/workspace/test/export-targets.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { unzipSync } from "fflate";
import { readChunks, readText, v4AsV3, type JsonObject } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { cardChunk, jsonFile, makePng, v3Card, v3Lorebook } from "./fixtures.ts";

const WARNINGS = "/data/content_warnings";

async function setup() {
  let n = 0;
  const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
  await ws.importFiles([
    jsonFile("kaylee.json", v3Card()),
    { name: "river.png", bytes: makePng([cardChunk("ccv3", v3Card({ name: "River" }))]) },
    jsonFile("world.json", v3Lorebook()),
  ]);
  // A V4-only field, so the V3.1 targets have something to report.
  await ws.edit("id-1", [{ op: "add", path: WARNINGS, value: ["violence"] }], "Add warning");
  await ws.edit("id-2", [{ op: "add", path: WARNINGS, value: ["gore"] }], "Add warning");
  return ws;
}

const keywords = (png: Uint8Array): string[] => readChunks(png).map((c) => readText(c)?.keyword).filter((k): k is string => k !== undefined);

describe("exportCards", () => {
  test("target v31 names the file .v31. and writes the down-converted document", async () => {
    const ws = await setup();
    const { files, failed } = await ws.exportCards(["id-1"], { format: "json", target: "v31", provenance: false });
    expect(failed).toEqual([]);
    expect(files.map((f) => f.name)).toEqual(["kaylee.v31.json"]);
    const doc = JSON.parse(new TextDecoder().decode(files[0]!.bytes)) as JsonObject;
    const card = (await ws.card("id-1"))!.card;
    expect(doc).toEqual(v4AsV3(card, "card").doc);
  });

  test("v4+v31 PNG gets the companion name and both chunks", async () => {
    const ws = await setup();
    const { files, failed } = await ws.exportCards(["id-2"], { format: "png", target: "v4+v31", provenance: false });
    expect(failed).toEqual([]);
    expect(files.map((f) => f.name)).toEqual(["river.v4+v31.png"]);
    expect(keywords(files[0]!.bytes)).toContain("ccv4");
  });

  test("v4+v31 asked for JSON fails that card with bad-format; the others still export", async () => {
    const ws = await setup();
    const { files, failed } = await ws.exportCards(["id-1", "id-3"], { format: "json", target: "v4+v31", provenance: false });
    expect(failed.map((f) => f.id)).toEqual(["id-1"]);
    expect(failed[0]!.reason).toMatch(/V4|V3\.1|v4|v31/);
    // A lorebook has no companion form: with v4+v31 it is written as plain V4 JSON.
    expect(Object.keys(unzipSync(files[0]!.bytes))).toEqual(["world.v4.json"]);
  });

  test("a lorebook with target v31 is a V3.1 lorebook JSON", async () => {
    const ws = await setup();
    const { files } = await ws.exportCards(["id-3"], { format: "png", target: "v31", provenance: false });
    expect(files.map((f) => f.name)).toEqual(["world.v31.json"]);
  });

  test("exportV4 is exportCards with target v4", async () => {
    const ws = await setup();
    const a = await ws.exportV4(["id-1"], { format: "json", provenance: true });
    const b = await ws.exportCards(["id-1"], { format: "json", target: "v4", provenance: true });
    expect(a).toEqual(b);
    expect(a.files[0]!.name).toBe("kaylee.v4.json");
  });
});

describe("previewExport", () => {
  test("v4 has no down-conversion changes", async () => {
    const ws = await setup();
    expect(await ws.previewExport("id-1", { format: "json", target: "v4" })).toEqual([]);
  });

  test("v31 lists the down-conversion changes: info when kept, loss when dropped", async () => {
    const ws = await setup();
    const kept = await ws.previewExport("id-1", { format: "json", target: "v31" });
    expect(kept.find((c) => c.path === WARNINGS)?.kind).toBe("info");
    const dropped = await ws.previewExport("id-1", { format: "json", target: "v31", v4Only: "drop" });
    expect(dropped.find((c) => c.path === WARNINGS)?.kind).toBe("loss");
    expect(dropped.every((c) => c.kind === "info" || c.kind === "loss")).toBe(true);
  });

  test("the preview equals the changes v4AsV3 records for the working card (unsaved edits included)", async () => {
    const ws = await setup();
    const card = (await ws.card("id-2"))!.card;
    expect(await ws.previewExport("id-2", { format: "png", target: "v4+v31" })).toEqual(v4AsV3(card, "card").changes);
  });

  test("an unknown card throws", async () => {
    const ws = await setup();
    await expect(ws.previewExport("gone", { format: "json", target: "v31" })).rejects.toThrow(/no card gone/);
  });
});
```

In `apps/web/test/ExportDialog.test.tsx` replace:
```tsx
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(JSON.parse(new TextDecoder().decode(vi.mocked(download).mock.calls[0]![1])).data.description).toBe("Typed just now.");
  });
});
```
with:
```tsx
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(JSON.parse(new TextDecoder().decode(vi.mocked(download).mock.calls[0]![1])).data.description).toBe("Typed just now.");
  });

  test("the target defaults by format: V4 for JSON (V4 + V3.1 disabled), V4 + V3.1 for PNG and CHARX", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    expect(within(dialog).getByLabelText("V4")).toHaveProperty("checked", true);
    expect(within(dialog).getByLabelText("V4 + V3.1")).toHaveProperty("disabled", true);
    await user.click(within(dialog).getByLabelText("PNG"));
    expect(within(dialog).getByLabelText("V4 + V3.1")).toHaveProperty("checked", true);
    expect(within(dialog).getByLabelText("V4 + V3.1")).toHaveProperty("disabled", false);
    await user.click(within(dialog).getByLabelText("CHARX"));
    expect(within(dialog).getByLabelText("V4 + V3.1")).toHaveProperty("checked", true);
    await user.click(within(dialog).getByLabelText("JSON"));
    expect(within(dialog).getByLabelText("V4")).toHaveProperty("checked", true);
  });

  test("a lorebook-only selection can't choose V4 + V3.1", async () => {
    const { ws, ids } = await setup([["book.json", BOOK]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText("Lorebooks are written as JSON only.");
    expect(within(dialog).getByLabelText("V4 + V3.1")).toHaveProperty("disabled", true);
    expect(within(dialog).getByLabelText("V3.1")).toHaveProperty("disabled", false);
  });

  test("V3.1 lists each card's down-conversion changes before Export; Drop makes them losses; the file is .v31.", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await ws.edit(ids[0]!, [{ op: "add", path: "/data/content_warnings", value: ["violence"] }], "Add warning");
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    expect(within(dialog).queryByRole("region", { name: "Export changes" })).toBeNull();
    await user.click(within(dialog).getByLabelText("V3.1"));
    const changes = await within(dialog).findByRole("region", { name: "Changes for Minimal" });
    await waitFor(() => expect(within(changes).getByText("/data/content_warnings").closest("li")!.textContent).toMatch(/^Kept/));
    expect(within(dialog).getByLabelText(/Keep it/)).toHaveProperty("checked", true);
    await user.click(within(dialog).getByLabelText("Drop it"));
    await waitFor(() => expect(within(dialog).getByText("/data/content_warnings").closest("li")!.textContent).toMatch(/^Loss/));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, bytes] = vi.mocked(download).mock.calls[0]!;
    expect(name).toBe("minimal.v31.json");
    const written = JSON.parse(new TextDecoder().decode(bytes));
    expect(written.spec).toBe("chara_card_v3");
    expect(written.data.content_warnings).toBeUndefined();
    expect(written.data.extensions.ccedit?.v4).toBeUndefined();
  });

  test("a card with nothing V3.1 can't carry says so", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    const before = await ws.previewExport(ids[0]!, { format: "json", target: "v31" });
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    await user.click(within(dialog).getByLabelText("V3.1"));
    const changes = await within(dialog).findByRole("region", { name: "Changes for Minimal" });
    if (before.length === 0) expect(await within(changes).findByText("Nothing changes.")).toBeTruthy();
    else await waitFor(() => expect(within(changes).getAllByRole("listitem")).toHaveLength(before.length));
  });
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run packages/workspace/test/export-targets.test.ts apps/web/test/ExportDialog.test.tsx`
Expected: FAIL. 13 of 19 tests fail with `ws.exportCards is not a function`, `ws.previewExport is not a function` and `Unable to find a label with the text of: V4` / `V4 + V3.1` / `V3.1`.

- [ ] **Step 3: Targets in the workspace export**

In `packages/workspace/src/export.ts` replace:
```ts
import { zipSync, type Zippable } from "fflate";
import { STORED } from "./backup.ts";
import { outputName, writeV4, type Binaries, type JsonObject, type OutputFormat } from "@ccedit/core";
import type { CardId, OriginalRecord } from "./types.ts";
import type { ExportResult } from "./workspace.ts";

```
with:
```ts
import { zipSync, type Zippable } from "fflate";
import { STORED } from "./backup.ts";
import { outputName, writeCard, type Binaries, type JsonObject, type OutputFormat, type Target } from "@ccedit/core";
import type { CardId, OriginalRecord } from "./types.ts";
import type { ExportResult } from "./workspace.ts";

```
then replace:
```ts

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/**
 * V4 files for the items: `<base>.v4.<ext>` each (lorebooks always JSON). One requested card gives its file; several
 * give one zip. A card that can't be written (WriteError or anything else) is listed in `failed`; the rest export.
 */
export function exportCards(items: readonly ExportItem[], requested: number, options: { format: OutputFormat; provenance: boolean }): ExportResult {
  const written: { name: string; bytes: Uint8Array }[] = [];
  const failed: ExportResult["failed"] = [];
  const taken = new Set<string>();
  for (const item of items) {
    const format: OutputFormat = item.kind === "lorebook" ? "json" : options.format;
    try {
      const { bytes } = writeV4(item.card, item.binaries, format, options.provenance
        ? { provenance: { sha256: item.original.sha256, fileName: item.original.fileName, form: item.original.form, converter: item.original.converter } }
        : {});
      written.push({ name: uniqueName(outputName(item.original.fileName, item.kind, format), taken), bytes });
    } catch (e) {
      failed.push({ id: item.id, name: item.name, reason: reason(e) });
    }
```
with:
```ts

const reason = (e: unknown): string => (e instanceof Error ? e.message : String(e));

export interface ExportOptions {
  format: OutputFormat;
  provenance: boolean;
  /** Default "v4". */
  target?: Target;
  /** What a V3.1 target does with V4-only data (core v4AsV3); default "keep". */
  v4Only?: "keep" | "drop";
}

/** The format and target an item is written with: a lorebook is JSON only, and has no V4 + V3.1 form (it gets V4). */
export function itemOutput(kind: "card" | "lorebook", format: OutputFormat, target: Target): { format: OutputFormat; target: Target } {
  if (kind === "card") return { format, target };
  return { format: "json", target: target === "v4+v31" ? "v4" : target };
}

/**
 * Files for the items in the chosen target: `<base>.<target>.<ext>` each (lorebooks always JSON). One requested card
 * gives its file; several give one zip. A card that can't be written (WriteError or anything else) is listed in
 * `failed`; the rest export.
 */
export function exportCards(items: readonly ExportItem[], requested: number, options: ExportOptions): ExportResult {
  const written: { name: string; bytes: Uint8Array }[] = [];
  const failed: ExportResult["failed"] = [];
  const taken = new Set<string>();
  for (const item of items) {
    const { format, target } = itemOutput(item.kind, options.format, options.target ?? "v4");
    try {
      const { bytes } = writeCard(item.card, item.binaries, format, {
        target,
        ...(options.v4Only ? { v4Only: options.v4Only } : {}),
        ...(options.provenance
          ? { provenance: { sha256: item.original.sha256, fileName: item.original.fileName, form: item.original.form, converter: item.original.converter } }
          : {}),
      });
      written.push({ name: uniqueName(outputName(item.original.fileName, item.kind, format, target), taken), bytes });
    } catch (e) {
      failed.push({ id: item.id, name: item.name, reason: reason(e) });
    }
```

In `packages/workspace/src/workspace.ts` replace:
```ts
import { applyPatch, diff, liftFile, ReadError, type Binaries, type DiffEntry, type Json, type JsonObject, type OutputFormat, type PatchOp } from "@ccedit/core";
import { Autosave } from "./autosave.ts";
import { backupZip, readBackup, withId } from "./backup.ts";
import { decisionsFileOf, encodeDecisions } from "./decisions.ts";
import { Emitter } from "./events.ts";
import { exportCards, type ExportItem } from "./export.ts";
import { History, applyWithInverse, withDecisionStates, type DecisionStep, type HistoryEntry } from "./history.ts";
import { openStore } from "./open.ts";
import { liftOriginal, originalOf, recordOf, takeOps } from "./original-ops.ts";
```
with:
```ts
import { applyPatch, diff, liftFile, ReadError, v4AsV3, type Binaries, type Change, type DiffEntry, type Json, type JsonObject, type OutputFormat, type PatchOp, type Target } from "@ccedit/core";
import { Autosave } from "./autosave.ts";
import { backupZip, readBackup, withId } from "./backup.ts";
import { decisionsFileOf, encodeDecisions } from "./decisions.ts";
import { Emitter } from "./events.ts";
import { exportCards, itemOutput, type ExportItem } from "./export.ts";
import { History, applyWithInverse, withDecisionStates, type DecisionStep, type HistoryEntry } from "./history.ts";
import { openStore } from "./open.ts";
import { liftOriginal, originalOf, recordOf, takeOps } from "./original-ops.ts";
```
then replace:
```ts
    this.#change(id, w, doc, w.record.upgrade, { ops, inverse, label: "Take from re-upgrade", decisions: [] });
  }

  /** V4 files for `ids` (working copies, so unsaved edits are included); see exportCards. */
  async exportV4(ids: CardId[], options: { format: OutputFormat; provenance: boolean }): Promise<ExportResult> {
    const items: ExportItem[] = [];
    const missing: ExportResult["failed"] = [];
    for (const id of ids) {
```
with:
```ts
    this.#change(id, w, doc, w.record.upgrade, { ops, inverse, label: "Take from re-upgrade", decisions: [] });
  }

  /** V4 files for `ids`: exportCards with target "v4" (kept for its callers). */
  async exportV4(ids: CardId[], options: { format: OutputFormat; provenance: boolean }): Promise<ExportResult> {
    return this.exportCards(ids, { ...options, target: "v4" });
  }

  /**
   * Files for `ids` in `options.target` (working copies, so unsaved edits are included); see the module's
   * exportCards. A lorebook is written as JSON, and as V4 when the target is "v4+v31".
   */
  async exportCards(ids: CardId[], options: { format: OutputFormat; target: Target; provenance: boolean; v4Only?: "keep" | "drop" }): Promise<ExportResult> {
    const items: ExportItem[] = [];
    const missing: ExportResult["failed"] = [];
    for (const id of ids) {
```
then replace:
```ts
    return { files: result.files, failed: [...missing, ...result.failed] };
  }

  /** Every card (working copy, original, binaries) as one zip (spec §4.4). */
  async backup(): Promise<{ name: string; bytes: Uint8Array }> {
    const cards: StoredCard[] = [];
```
with:
```ts
    return { files: result.files, failed: [...missing, ...result.failed] };
  }

  /**
   * The down-conversion changes (info and loss) an export of this card in `options` would record, from the working
   * copy; no bytes are written. Target "v4" (and a lorebook's "v4+v31", written as V4) has none.
   */
  async previewExport(id: CardId, options: { format: OutputFormat; target: Target; v4Only?: "keep" | "drop" }): Promise<Change[]> {
    const w = await this.#require(id);
    const { target } = itemOutput(w.record.kind, options.format, options.target);
    if (target === "v4") return [];
    return v4AsV3(w.record.card, w.record.kind, options.v4Only ? { v4Only: options.v4Only } : {}).changes;
  }

  /** Every card (working copy, original, binaries) as one zip (spec §4.4). */
  async backup(): Promise<{ name: string; bytes: Uint8Array }> {
    const cards: StoredCard[] = [];
```

In `packages/workspace/src/index.ts` replace:
```ts
export { Workspace, ReadOnlyWorkspaceError, type ImportResult, type ExportResult, type WorkspaceEvent, type WorkspaceOptions } from "./workspace.ts";
export { canonicalJson, decisionKey, decisionsFileOf, encodeDecisions, type DecisionsFile } from "./decisions.ts";
export { editPath, pendingInStep } from "./review.ts";
export { exportCards, uniqueName, EXPORT_ZIP, type ExportItem } from "./export.ts";
export { backupZip, readBackup, encodeKey, decodeKey, withId, BackupError, BACKUP_FORMAT, MANIFEST, type BackupManifest, type BackupCard } from "./backup.ts";
export { EditorLock, type LockChannel, type LockState, type EditorLockOptions } from "./lock.ts";
```
with:
```ts
export { Workspace, ReadOnlyWorkspaceError, type ImportResult, type ExportResult, type WorkspaceEvent, type WorkspaceOptions } from "./workspace.ts";
export { canonicalJson, decisionKey, decisionsFileOf, encodeDecisions, type DecisionsFile } from "./decisions.ts";
export { editPath, pendingInStep } from "./review.ts";
export { exportCards, itemOutput, uniqueName, EXPORT_ZIP, type ExportItem, type ExportOptions } from "./export.ts";
export { backupZip, readBackup, encodeKey, decodeKey, withId, BackupError, BACKUP_FORMAT, MANIFEST, type BackupManifest, type BackupCard } from "./backup.ts";
export { EditorLock, type LockChannel, type LockState, type EditorLockOptions } from "./lock.ts";
```

- [ ] **Step 4: The dialog**

`apps/web/src/export/ExportDialog.tsx` (full new file):
```tsx
import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { defaultTarget, type Change, type OutputFormat, type Target } from "@ccedit/core";
import type { CardId, ExportResult } from "@ccedit/workspace";
import { download } from "../download.ts";
import { mediaType } from "../media-type.ts";
import { useFlushRegistry, useLock, useSummaries, useWorkspace } from "../state/WorkspaceContext.tsx";

const FORMATS: { value: OutputFormat; label: string }[] = [
  { value: "json", label: "JSON" },
  { value: "png", label: "PNG" },
  { value: "charx", label: "CHARX" },
];

const TARGETS: { value: Target; label: string }[] = [
  { value: "v4", label: "V4" },
  { value: "v4+v31", label: "V4 + V3.1" },
  { value: "v31", label: "V3.1" },
];

type V4Only = "keep" | "drop";
type Preview = { id: CardId; name: string; changes: Change[] } | { id: CardId; name: string; error: string };

/** Export the given cards in a chosen target: one card downloads one file, several download one zip. Before the
 * export, each card's changes (what V3.1 can't carry: kept, or dropped as a loss) are listed. */
export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const workspace = useWorkspace();
  const { flush } = useFlushRegistry();
  const { state: lockState } = useLock();
  const summaries = useSummaries() ?? [];
  const [format, setFormat] = useState<OutputFormat>("json");
  const [target, setTarget] = useState<Target>(defaultTarget("json"));
  const [v4Only, setV4Only] = useState<V4Only>("keep");
  const [provenance, setProvenance] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previews, setPreviews] = useState<Preview[] | null>(null);

  useEffect(() => {
    if (open) {
      setResult(null);
      setError(null);
    }
  }, [open]);

  const chosen = summaries.filter((s) => ids.includes(s.id));
  const lorebookOnly = chosen.length > 0 && chosen.every((s) => s.kind === "lorebook");
  const someLorebooks = !lorebookOnly && chosen.some((s) => s.kind === "lorebook");
  const effective: OutputFormat = lorebookOnly ? "json" : format;
  // V4 + V3.1 has no JSON form, and lorebooks are JSON only.
  const companionOff = effective === "json";
  const effectiveTarget: Target = companionOff && target === "v4+v31" ? "v4" : target;
  const pending = chosen.filter((s) => s.pending > 0);
  const withErrors = chosen.filter((s) => s.errors > 0);
  const chosenKey = chosen.map((s) => `${s.id}:${s.updatedAt}`).join(",");

  const pickFormat = (f: OutputFormat) => {
    setFormat(f);
    setTarget(defaultTarget(f));
  };

  // What the export would record per card for the current choice (workspace.previewExport), from the working copies
  // after the pending typing is committed.
  useEffect(() => {
    if (!open) {
      setPreviews(null);
      return;
    }
    let live = true;
    void (async () => {
      try {
        await flush();
      } catch {
        /* the export itself reports a failed commit */
      }
      const out: Preview[] = [];
      for (const s of chosen) {
        try {
          out.push({ id: s.id, name: s.name, changes: await workspace.previewExport(s.id, { format: effective, target: effectiveTarget, v4Only }) });
        } catch (e) {
          out.push({ id: s.id, name: s.name, error: e instanceof Error ? e.message : String(e) });
        }
      }
      if (live) setPreviews(out);
    })();
    return () => { live = false; };
    // chosenKey stands for `chosen` (a new array each render).
  }, [open, effective, effectiveTarget, v4Only, chosenKey, workspace, flush]);

  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      if (lockState === "read-only") {
        // Another tab edits: this tab's copies may be stale, so export what is stored now.
        await workspace.reload();
      } else {
        await flush();
        await workspace.flush();
      }
      const r = await workspace.exportCards(chosen.map((s) => s.id), { format: effective, target: effectiveTarget, provenance, v4Only });
      for (const file of r.files) download(file.name, file.bytes, mediaType(file.name));
      setResult(r);
    } catch (e) {
      setError(`Export failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="dialog">
          <Dialog.Title>Export cards</Dialog.Title>
          <Dialog.Description>
            {chosen.length === 0
              ? "Select cards in the list to export."
              : `${chosen.length} ${chosen.length === 1 ? "card" : "cards"}: ${chosen.map((s) => s.name).join(", ")}. ${chosen.length > 1 ? "They download as one zip." : ""}`}
          </Dialog.Description>
          <fieldset>
            <legend>Format</legend>
            {FORMATS.map((f) => (
              <label key={f.value}>
                <input
                  type="radio"
                  name="export-format"
                  value={f.value}
                  checked={effective === f.value}
                  disabled={lorebookOnly && f.value !== "json"}
                  onChange={() => pickFormat(f.value)}
                />
                {f.label}
              </label>
            ))}
            {lorebookOnly && <p>Lorebooks are written as JSON only.</p>}
            {someLorebooks && <p>Lorebooks in the selection are written as JSON{target === "v4+v31" ? ", as V4" : ""}.</p>}
          </fieldset>
          <fieldset>
            <legend>Target</legend>
            {TARGETS.map((t) => (
              <label key={t.value}>
                <input
                  type="radio"
                  name="export-target"
                  value={t.value}
                  checked={effectiveTarget === t.value}
                  disabled={t.value === "v4+v31" && companionOff}
                  onChange={() => setTarget(t.value)}
                />
                {t.label}
              </label>
            ))}
            {companionOff && <p className="hint">V4 + V3.1 needs PNG or CHARX: JSON has no companion form.</p>}
          </fieldset>
          {effectiveTarget !== "v4" && (
            <fieldset>
              <legend>V4-only data</legend>
              <label>
                <input type="radio" name="export-v4only" value="keep" checked={v4Only === "keep"} onChange={() => setV4Only("keep")} />
                Keep it in the V3.1 card (under extensions.ccedit.v4)
              </label>
              <label>
                <input type="radio" name="export-v4only" value="drop" checked={v4Only === "drop"} onChange={() => setV4Only("drop")} />
                Drop it
              </label>
            </fieldset>
          )}
          <label>
            <input type="checkbox" checked={provenance} onChange={(e) => setProvenance(e.target.checked)} />
            Record where each card came from (provenance)
          </label>
          {(effectiveTarget !== "v4" || previews?.some((p) => "error" in p || p.changes.length > 0)) && (
            <section aria-label="Export changes" className="export-preview">
              <h3>What the export changes</h3>
              {previews === null ? <p role="status">Checking…</p> : previews.map((p) => (
                <section key={p.id} aria-label={`Changes for ${p.name}`}>
                  <h4>{p.name}</h4>
                  {"error" in p ? <p role="alert">{p.error}</p>
                    : p.changes.length === 0 ? <p>Nothing changes.</p>
                    : (
                      <ul>
                        {p.changes.map((c) => (
                          <li key={c.id} className={`change-${c.kind}`}>
                            <strong>{c.kind === "loss" ? "Loss" : "Kept"}</strong> <code>{c.path}</code>: {c.message}
                          </li>
                        ))}
                      </ul>
                    )}
                </section>
              ))}
            </section>
          )}
          {pending.length > 0 && (
            <p role="status" className="warning">
              Warning: judgements still need review in {pending.map((s) => s.name).join(", ")}. They export with the
              converter's current readings.
            </p>
          )}
          {withErrors.length > 0 && (
            <p role="status" className="warning">
              Warning: {withErrors.map((s) => s.name).join(", ")} {withErrors.length === 1 ? "has" : "have"} errors
              (see Problems). Export still writes {withErrors.length === 1 ? "it" : "them"}.
            </p>
          )}
          {result && result.files.length > 0 && (
            <p role="status">Downloaded {result.files.map((f) => f.name).join(", ")}.</p>
          )}
          {result && result.failed.length > 0 && (
            <ul aria-label="Export failures" role="alert">
              {result.failed.map((f) => <li key={f.id}>{f.name}: {f.reason}</li>)}
            </ul>
          )}
          {error && <p role="alert">{error}</p>}
          <div className="dialog-actions">
            <button type="button" onClick={() => void run()} disabled={busy || chosen.length === 0}>Export</button>
            <Dialog.Close asChild><button type="button">Close</button></Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
```

- [ ] **Step 5: Run, expect PASS**

Run: `pnpm vitest run packages/workspace/test/export-targets.test.ts apps/web/test/ExportDialog.test.tsx && pnpm typecheck`
Expected: 2 files, 19 tests pass; typecheck exits 0. Then `pnpm test`: every project passes (the existing `exportV4` tests and `zip-levels.test.ts` included).

- [ ] **Step 6: Commit**

```bash
git add packages/workspace/src/export.ts packages/workspace/src/workspace.ts packages/workspace/src/index.ts apps/web/src/export/ExportDialog.tsx packages/workspace/test/export-targets.test.ts apps/web/test/ExportDialog.test.tsx
git commit -m "Export dialog: choose the target and see the down-conversion changes first"
```

### Task 8: Meta & rating tab and Variables tab

**Goal:** Cards (not lorebooks) get a Meta & rating tab and a Variables tab (§5.1). Meta & rating covers rating, content warnings as chips from the V4 list plus custom `x_` values, characters_adult, licence, user_pov, narration, voice, appearance and picture_prompt. It also has a read-only view of `extensions.ccedit` with "remove kept original" (confirmed, undoable). Variables is a name/value table with add, rename and delete, and shows a duplicate or empty name as an inline error. Both tabs follow the phase 2 editing rules.

**Files:**
- Create: `apps/web/src/editor/ops.ts` (`setIn`: one op on a top-level field that sets or removes a nested value and prunes the objects it empties)
- Create: `apps/web/src/editor/useFreshEdit.ts` (edits built from `await workspace.card(id)`, one after another)
- Create: `apps/web/src/editor/MetaTab.tsx`, `apps/web/src/editor/VariablesTab.tsx`
- Modify: `apps/web/src/editor/fields.tsx` (add `SelectInput`)
- Modify: `apps/web/src/state/selection.ts` (tabs `variables`, `meta`; `tabForPath` routes the meta fields, `extensions.ccedit` and `variables`)
- Modify (full new file): `apps/web/src/editor/EditorTabs.tsx` (a `PANES` table; the two new card tabs)
- Modify: `apps/web/test/helpers.tsx` (add `renderReadOnly`, `v4Card`), `apps/web/test/editor.test.tsx` (expected tab list)
- Test: `apps/web/test/meta-variables.test.tsx`

**Acceptance Criteria:**
- [ ] A card shows Variables and Meta & rating tabs; a lorebook shows only Lorebook, Raw JSON, Original. `tabForPath` sends `/data/rating`, `/data/license/…`, `/data/extensions/ccedit/…` to `meta`, `/data/variables/…` to `variables`, and other extensions to `raw`.
- [ ] Rating, characters_adult, narration and voice selects each write one undoable edit. "Not stated" removes the field (characters_adult is never written `false` unless "No" is chosen).
- [ ] Each of the 11 V4 content warnings is a checkbox chip. Custom warnings must match `x_[a-z0-9_]+` and are refused inline otherwise. Unknown values already in the card are shown and kept. Removing the last warning removes the field.
- [ ] Licence id and URL typed in one burst both land in one `license` object; a non-https URL is flagged; emptying both removes `license`.
- [ ] `extensions.ccedit` shows provenance and each kept original. "Remove…" opens a confirm dialog. Remove deletes that key as one undoable edit, and the last key takes the `original` map with it. Cancel changes nothing.
- [ ] Variables: Add makes `variable` (then `variable_2`, …). A rename keeps the order. A rename and a value typed in one burst both land. Delete is undoable, and deleting the last variable removes `variables`. A taken or empty name shows an inline error and commits nothing.
- [ ] Read-only (another tab edits): every select, checkbox, button and input is disabled or read-only. Every card-editing field sits inside `data-path`.

**Verify:** `pnpm vitest run apps/web/test/meta-variables.test.tsx apps/web/test/editor.test.tsx && pnpm typecheck` → 2 files, 31 tests pass; typecheck exits 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

In `apps/web/test/helpers.tsx` replace:
```tsx
  return result;
}

/** The CodeMirror view behind a CodeField, found by the field's accessible name. */
export function codeView(name: string): EditorView {
  const content = screen.getByRole("textbox", { name });
```
with:
```tsx
  return result;
}

/** Render `ui` as renderWithWorkspace does, then let a second tab take the editor role: this tab is read-only. */
export async function renderReadOnly(workspace: Workspace, ui: ReactNode) {
  const name = `ccedit-lock-ro-${++n}-${Math.random()}`;
  const mine = testLock(name);
  const result = render(<WorkspaceProvider workspace={workspace} lock={mine}>{ui}</WorkspaceProvider>);
  await waitFor(() => expect(mine.state).toBe("editor"));
  const other = testLock(name);
  await other.start();
  other.takeOver();
  await waitFor(() => expect(mine.state).toBe("read-only"));
  return result;
}

/** A V4 card with every required field (empty), and `data` on top. */
export function v4Card(data: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    spec: "chara_card_v4", spec_version: "4.0",
    data: {
      name: "Vee", creator: "", character_version: "", tags: [], description: "", personality: "", scenario: "", mes_example: "",
      system_prompt: "", post_history_instructions: "", first_mes: "", alternate_greetings: [], group_only_greetings: [],
      creator_notes: "", extensions: {}, ...data,
    },
  };
}

/** The CodeMirror view behind a CodeField, found by the field's accessible name. */
export function codeView(name: string): EditorView {
  const content = screen.getByRole("textbox", { name });
```

In `apps/web/test/editor.test.tsx` replace:
```tsx
  });
});

const EXPECTED_TABS = ["Character", "Greetings", "Lorebook", "Raw JSON", "Original"];
```
with:
```tsx
  });
});

const EXPECTED_TABS = ["Character", "Greetings", "Lorebook", "Variables", "Meta & rating", "Raw JSON", "Original"];
```

`apps/web/test/meta-variables.test.tsx`:
```tsx
import { describe, expect, test } from "vitest";
import type { ReactNode } from "react";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { MetaTab } from "../src/editor/MetaTab.tsx";
import { VariablesTab } from "../src/editor/VariablesTab.tsx";
import { tabForPath } from "../src/state/selection.ts";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, typeCode, v4Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);

async function setup(ui: (id: CardId) => ReactNode, data: Record<string, unknown> = {}) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v4Card(data), "vee.json");
  await renderWithWorkspace(workspace, ui(id));
  return { workspace, id, user: userEvent.setup() };
}

describe("tabs and routing", () => {
  test("cards get Variables and Meta & rating; lorebooks don't", async () => {
    const workspace = await openWorkspace();
    const card = await importCard(workspace, v4Card(), "vee.json");
    const book = await importCard(workspace, { spec: "lorebook_v3", data: { entries: [], extensions: {} } }, "book.json");
    const { unmount } = await renderWithWorkspace(workspace, <EditorTabs id={card} />);
    const tabs = await screen.findByRole("tablist", { name: "Editor tabs" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(expect.arrayContaining(["Variables", "Meta & rating"]));
    unmount();
    await renderWithWorkspace(workspace, <EditorTabs id={book} />);
    const bookTabs = await screen.findByRole("tablist", { name: "Editor tabs" });
    expect(within(bookTabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Lorebook", "Raw JSON", "Original"]);
  });

  test("tabForPath sends meta fields, editor data and variables to their tabs", () => {
    expect(tabForPath("card", "/data/rating")).toBe("meta");
    expect(tabForPath("card", "/data/license/url")).toBe("meta");
    expect(tabForPath("card", "/data/extensions/ccedit/original/~1data~1name")).toBe("meta");
    expect(tabForPath("card", "/data/extensions/other")).toBe("raw");
    expect(tabForPath("card", "/data/variables/hp")).toBe("variables");
  });
});

describe("Meta & rating tab", () => {
  test("rating: a choice is one undoable edit; Not stated removes the field", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />);
    await user.selectOptions(await screen.findByLabelText("Rating"), "mature");
    await waitFor(async () => expect(await at(workspace, id, "/data/rating")).toBe("mature"));
    await user.selectOptions(screen.getByLabelText("Rating"), "");
    await waitFor(async () => expect(await at(workspace, id, "/data/rating")).toBeUndefined());
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/rating")).toBe("mature");
  });

  test("content warnings: chips from the V4 list toggle; the last one off removes the field", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />);
    await user.click(await screen.findByLabelText("Violence"));
    await user.click(screen.getByLabelText("Horror"));
    await waitFor(async () => expect(await at(workspace, id, "/data/content_warnings")).toEqual(["violence", "horror"]));
    await user.click(screen.getByLabelText("Violence"));
    await user.click(screen.getByLabelText("Horror"));
    await waitFor(async () => expect(await at(workspace, id, "/data/content_warnings")).toBeUndefined());
  });

  test("a warning of one's own needs x_; unknown ones from the card are kept and shown", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />, { content_warnings: ["gore", "future_thing"] });
    expect(await screen.findByText("future_thing")).toBeTruthy();
    const input = screen.getByRole("textbox", { name: "Add to Other content warnings" });
    await user.type(input, "spiders{Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(/starts with x_/);
    expect(await at(workspace, id, "/data/content_warnings")).toEqual(["gore", "future_thing"]);
    await user.type(input, "x_spiders{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/content_warnings")).toEqual(["gore", "future_thing", "x_spiders"]));
    await user.click(screen.getByRole("button", { name: "Remove future_thing" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/content_warnings")).toEqual(["gore", "x_spiders"]));
  });

  test("characters_adult: absent is Not stated, never false", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />);
    const select = await screen.findByLabelText<HTMLSelectElement>("Characters are adults");
    expect(select.value).toBe("");
    await user.selectOptions(select, "no");
    await waitFor(async () => expect(await at(workspace, id, "/data/characters_adult")).toBe(false));
    await user.selectOptions(select, "yes");
    await waitFor(async () => expect(await at(workspace, id, "/data/characters_adult")).toBe(true));
    await user.selectOptions(select, "");
    await waitFor(async () => expect(await at(workspace, id, "/data/characters_adult")).toBeUndefined());
  });

  test("licence id and URL typed in one go both land in one object; a non-https URL is flagged", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />);
    await user.type(await screen.findByRole("textbox", { name: "Licence (SPDX id)" }), "CC-BY-4.0");
    await user.type(screen.getByRole("textbox", { name: "Licence URL" }), "http://x.test");
    await user.click(screen.getByRole("textbox", { name: "Accent" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/license")).toEqual({ id: "CC-BY-4.0", url: "http://x.test" }));
    expect(screen.getByText("The licence URL must be an https:// URL.")).toBeTruthy();
    await user.clear(screen.getByRole("textbox", { name: "Licence URL" }));
    await user.clear(screen.getByRole("textbox", { name: "Licence (SPDX id)" }));
    await user.click(screen.getByRole("textbox", { name: "Accent" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/license")).toBeUndefined());
  });

  test("narration, user point of view, voice and appearance write their V4 paths", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />);
    await user.selectOptions(await screen.findByLabelText("Person"), "second");
    await user.selectOptions(screen.getByLabelText("Tense"), "past");
    await user.click(screen.getByLabelText("nonbinary"));
    await user.click(screen.getByLabelText("female"));
    await user.selectOptions(screen.getByLabelText("Pitch"), "low");
    typeCode("Appearance", "Tall, with a scar.");
    await waitFor(async () => expect(await at(workspace, id, "/data/appearance")).toBe("Tall, with a scar."));
    expect(await at(workspace, id, "/data/narration")).toEqual({ person: "second", tense: "past" });
    expect(await at(workspace, id, "/data/user_pov")).toEqual({ genders: ["female", "nonbinary"] });
    expect(await at(workspace, id, "/data/voice")).toEqual({ pitch: "low" });
    for (const path of ["/data/rating", "/data/narration/person", "/data/voice/pitch", "/data/appearance", "/data/extensions/ccedit"]) {
      expect(document.querySelector(`[data-path="${path}"]`)).not.toBeNull();
    }
  });

  test("a kept original is removed after confirming, as one undoable edit", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />, {
      extensions: { ccedit: { original: { "/data/name": "Old", "/data/foo": 1 } } },
    });
    // An import drops provenance (it belongs to an export), so it is added here as an export would leave it.
    await workspace.edit(id, [{ op: "add", path: "/data/extensions/ccedit/source", value: { fileName: "old.json", form: "v2" } }], "Provenance");
    expect(within(await screen.findByLabelText("Provenance")).getByText("old.json")).toBeTruthy();
    const kept = screen.getByRole("list", { name: "Kept originals" });
    await user.click(within(kept).getByRole("button", { name: "Remove kept original /data/foo" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove this kept original?" });
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/extensions/ccedit/original")).toEqual({ "/data/name": "Old" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await user.click(screen.getByRole("button", { name: "Remove kept original /data/name" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/extensions/ccedit/original")).toBeUndefined());
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/extensions/ccedit/original")).toEqual({ "/data/name": "Old" });
  });

  test("Cancel keeps the kept original", async () => {
    const { workspace, id, user } = await setup((id) => <MetaTab id={id} />, { extensions: { ccedit: { original: { "/data/foo": 1 } } } });
    await user.click(await screen.findByRole("button", { name: "Remove kept original /data/foo" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Cancel" }));
    expect(await at(workspace, id, "/data/extensions/ccedit/original")).toEqual({ "/data/foo": 1 });
    expect(workspace.canUndo(id)).toBe(false);
  });

  test("read-only: every control is disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ extensions: { ccedit: { original: { "/data/foo": 1 } } } }), "vee.json");
    await renderReadOnly(workspace, <MetaTab id={id} />);
    await screen.findByLabelText("Rating");
    for (const s of screen.getAllByRole("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
    for (const c of screen.getAllByRole("checkbox")) expect((c as HTMLInputElement).disabled).toBe(true);
    for (const t of screen.getAllByRole("textbox").filter((t) => t.tagName === "INPUT")) expect((t as HTMLInputElement).readOnly).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Remove kept original /data/foo" }).disabled).toBe(true);
    expect(screen.getByRole("textbox", { name: "Appearance" }).getAttribute("contenteditable")).toBe("false");
  });
});

describe("Variables tab", () => {
  test("add, type a value, rename (order kept), delete; each is undoable", async () => {
    const { workspace, id, user } = await setup((id) => <VariablesTab id={id} />, { variables: { hp: "10", mood: "calm" } });
    await user.click(await screen.findByRole("button", { name: "Add variable" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/variables")).toEqual({ hp: "10", mood: "calm", variable: "" }));
    await user.type(await screen.findByRole("textbox", { name: "Value of variable" }), "x");
    const hpName = screen.getByRole("textbox", { name: "Name of variable 1" });
    await user.clear(hpName);
    await user.type(hpName, "health{Enter}");
    await waitFor(async () => expect(Object.entries((await at(workspace, id, "/data/variables")) as object)).toEqual([["health", "10"], ["mood", "calm"], ["variable", "x"]]));
    await user.click(screen.getByRole("button", { name: "Delete mood" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/variables")).toEqual({ health: "10", variable: "x" }));
    await workspace.undo(id);
    expect(Object.keys((await at(workspace, id, "/data/variables")) as object)).toEqual(["health", "mood", "variable"]);
  });

  test("a taken or empty name is an inline error and is not committed", async () => {
    const { workspace, id, user } = await setup((id) => <VariablesTab id={id} />, { variables: { hp: "10", mood: "calm" } });
    const second = await screen.findByRole("textbox", { name: "Name of variable 2" });
    await user.clear(second);
    await user.type(second, "hp{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("Another variable is already named hp.");
    await user.clear(second);
    await user.tab();
    expect((await screen.findByRole("alert")).textContent).toBe("A variable needs a name.");
    expect(await at(workspace, id, "/data/variables")).toEqual({ hp: "10", mood: "calm" });
    expect(workspace.canUndo(id)).toBe(false);
  });

  test("a rename and a value typed in one burst both land", async () => {
    const { workspace, id, user } = await setup((id) => <VariablesTab id={id} />, { variables: { hp: "10" } });
    const name = await screen.findByRole("textbox", { name: "Name of variable 1" });
    await user.clear(name);
    await user.type(name, "health");
    await user.type(screen.getByRole("textbox", { name: "Value of hp" }), "0");
    await user.click(screen.getByRole("button", { name: "Add variable" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/variables")).toEqual({ health: "100", variable: "" }));
  });

  test("deleting the last variable removes the field", async () => {
    const { workspace, id, user } = await setup((id) => <VariablesTab id={id} />, { variables: { hp: "10" } });
    await user.click(await screen.findByRole("button", { name: "Delete hp" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/variables")).toBeUndefined());
    expect(await screen.findByText("No variables.")).toBeTruthy();
  });

  test("read-only: names, values and buttons are disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ variables: { hp: "10" } }), "vee.json");
    await renderReadOnly(workspace, <VariablesTab id={id} />);
    expect((await screen.findByRole<HTMLInputElement>("textbox", { name: "Name of variable 1" })).readOnly).toBe(true);
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Value of hp" }).readOnly).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Add variable" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Delete hp" }).disabled).toBe(true);
  });
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run apps/web/test/meta-variables.test.tsx apps/web/test/editor.test.tsx`
Expected: FAIL. `Failed to resolve import "../src/editor/MetaTab.tsx"`, and editor.test.tsx's "a card has its tabs" test fails on the tab list.

- [ ] **Step 3: Shared editing helpers**

`apps/web/src/editor/ops.ts`:
```ts
import { clone, deepEqual, getAt, isObject, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";

/**
 * The op that sets the value at `segs` (from the card root, e.g. ["data", "license", "url"]) to `value`, or removes it
 * when `value` is undefined, as ONE op on the top-level field (`segs[0]/segs[1]`): objects on the way are created
 * when missing, and an object the removal leaves empty is removed with it. No op when nothing changes.
 */
export function setIn(card: JsonObject, segs: readonly string[], value: Json | undefined): PatchOp[] {
  if (segs.length < 2) throw new Error("setIn needs at least a field under the card's root object.");
  const top = pointer(...segs.slice(0, 2));
  const current = getAt(card, top);
  let next: Json | undefined;
  if (segs.length === 2) next = value;
  else {
    const root: JsonObject = isObject(current) ? clone(current) : {};
    const chain: JsonObject[] = [root];
    for (const seg of segs.slice(2, -1)) {
      const holder = chain[chain.length - 1]!;
      const child = holder[seg];
      const obj: JsonObject = isObject(child) ? child : {};
      holder[seg] = obj;
      chain.push(obj);
    }
    const last = segs[segs.length - 1]!;
    if (value === undefined) delete chain[chain.length - 1]![last];
    else chain[chain.length - 1]![last] = value;
    // Prune objects emptied along the path, leaf first.
    for (let i = chain.length - 1; i > 0; i--) {
      if (Object.keys(chain[i]!).length > 0) break;
      delete chain[i - 1]![segs[i + 1]!];
    }
    next = Object.keys(root).length === 0 ? undefined : root;
  }
  if (next === undefined) return current === undefined ? [] : [{ op: "remove", path: top }];
  return current !== undefined && deepEqual(current, next) ? [] : [{ op: "add", path: top, value: next }];
}
```

`apps/web/src/editor/useFreshEdit.ts`:
```ts
import { useCallback, useRef } from "react";
import type { JsonObject, PatchOp } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { useEdit, useWorkspace } from "../state/WorkspaceContext.tsx";

/**
 * Card edits built from the card as it is when they run (`await workspace.card(id)`), one after another, so two
 * commits of one flush (two fields of one object) never build from the same stale copy. For a buffered field's
 * commit, call it directly (it runs inside a flush, so it must not flush). For a click, wrap it in useRun's run(),
 * which commits pending typing first and shows a failure. Never call flush() inside `build`.
 */
export function useFreshEdit(id: CardId): (build: (card: JsonObject) => PatchOp[], label: string) => Promise<void> {
  const workspace = useWorkspace();
  const edit = useEdit(id);
  const tail = useRef<Promise<unknown>>(Promise.resolve());
  return useCallback((build, label) => {
    const next = tail.current.then(async () => {
      const fresh = await workspace.card(id);
      if (!fresh) return;
      await edit(build(fresh.card), label);
    });
    tail.current = next.catch(() => undefined);
    return next;
  }, [workspace, id, edit]);
}
```

Append at the end of `apps/web/src/editor/fields.tsx`:
```tsx

/** A select committed on change; "" is the option for an absent value. */
export function SelectInput({ label, path, value, options, onChange, readOnly }: {
  label: string; path: string; value: string; options: readonly { value: string; label: string }[];
  onChange: (v: string) => unknown; readOnly: boolean;
}) {
  return (
    <div className="field" data-path={path}>
      <label className="field-label">
        {label}
        <select value={value} disabled={readOnly} onChange={(e) => void onChange(e.target.value)}>
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      </label>
    </div>
  );
}
```

- [ ] **Step 4: The Meta & rating tab**

`apps/web/src/editor/MetaTab.tsx`:
```tsx
import { Fragment, useState } from "react";
import { Dialog } from "radix-ui";
import { dictOf, getAt, isObject, listed, pointer, type Json } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../code/BufferedCodeField.tsx";
import { useRun } from "../panels/useRun.ts";
import { useCard, useLock } from "../state/WorkspaceContext.tsx";
import { ChipInput, Field, SelectInput, TextInput } from "./fields.tsx";
import { setIn } from "./ops.ts";
import { useFreshEdit } from "./useFreshEdit.ts";

/** V4 §5.4: the content warning identifiers, shown in the editor's words. */
export const CONTENT_WARNINGS: readonly { id: string; label: string }[] = [
  { id: "violence", label: "Violence" },
  { id: "gore", label: "Gore" },
  { id: "sexual_violence", label: "Sexual violence" },
  { id: "non_consent", label: "Non-consent" },
  { id: "self_harm", label: "Self-harm" },
  { id: "suicide", label: "Suicide" },
  { id: "abuse", label: "Abuse" },
  { id: "substance_use", label: "Substance use" },
  { id: "incest", label: "Incest" },
  { id: "horror", label: "Horror" },
  { id: "hateful_language", label: "Hateful language" },
];
const STANDARD = new Set(CONTENT_WARNINGS.map((w) => w.id));

const RATINGS = [
  { value: "", label: "Not stated (unknown)" },
  { value: "general", label: "General" },
  { value: "mature", label: "Mature" },
  { value: "adult", label: "Adult" },
];
const ADULT = [
  { value: "", label: "Not stated" },
  { value: "yes", label: "Yes: every character is an adult" },
  { value: "no", label: "No: at least one is not" },
];
const opts = (none: string, values: readonly string[]) => [{ value: "", label: none }, ...values.map((v) => ({ value: v, label: v.replace(/_/g, " ") }))];
const PERSON = opts("Not stated", ["first", "second", "third"]);
const TENSE = opts("Not stated", ["present", "past"]);
const VOICE: readonly { key: string; label: string; values: readonly string[] }[] = [
  { key: "gender", label: "Voice gender", values: ["female", "male", "neutral"] },
  { key: "age", label: "Voice age", values: ["young_adult", "adult", "middle_aged", "elderly"] },
  { key: "pitch", label: "Pitch", values: ["low", "medium", "high"] },
  { key: "pace", label: "Pace", values: ["slow", "medium", "fast"] },
];
const GENDERS = ["female", "male", "nonbinary"] as const;

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const strings = (v: Json | undefined): string[] => listed(v).filter((x): x is string => typeof x === "string");
const orUndefined = (v: string): string | undefined => (v === "" ? undefined : v);
const preview = (v: Json): string => {
  const s = JSON.stringify(v);
  return s.length > 200 ? `${s.slice(0, 200)}…` : s;
};

/** Spec §5.1 Meta & rating: rating, content warnings, characters_adult, license, user_pov, narration, voice,
 * appearance and picture_prompt, and a read-only view of extensions.ccedit with "remove kept original". */
export function MetaTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const commit = useFreshEdit(id);
  const [removing, setRemoving] = useState<string | undefined>();
  const [customError, setCustomError] = useState<string | undefined>();
  if (!record) return <p role="status">Loading…</p>;
  const data = dictOf(record.card.data);
  const field = (...segs: string[]) => pointer("data", ...segs);
  /** A buffered field's commit: build from the fresh card, never flush. */
  const setText = (segs: string[], label: string) => (v: string) => commit((card) => setIn(card, ["data", ...segs], orUndefined(v)), label);
  /** A click or a select: commit pending typing first, then build from the fresh card. */
  const act = (segs: string[], value: Json | undefined, label: string) => run(() => commit((card) => setIn(card, ["data", ...segs], value), label));

  const warnings = strings(data.content_warnings);
  const custom = warnings.filter((w) => !STANDARD.has(w));
  const toggleWarning = (wid: string, on: boolean) => run(() => commit((card) => {
    const list = strings(getAt(card, field("content_warnings")));
    const next = on ? (list.includes(wid) ? list : [...list, wid]) : list.filter((w) => w !== wid);
    return setIn(card, ["data", "content_warnings"], next.length ? next : undefined);
  }, on ? "Add content warning" : "Remove content warning"));

  const license = dictOf(data.license);
  const licenseUrl = text(license.url);
  const pov = dictOf(data.user_pov);
  const genders = strings(pov.genders);
  const narration = dictOf(data.narration);
  const voice = dictOf(data.voice);
  const picture = dictOf(data.picture_prompt);
  const ccedit = dictOf(dictOf(data.extensions).ccedit);
  const kept = dictOf(ccedit.original);
  const source = isObject(ccedit.source) ? ccedit.source : undefined;
  const others = Object.fromEntries(Object.entries(ccedit).filter(([k]) => k !== "original" && k !== "source"));

  const removeKept = async (key: string) => {
    const ok = await run(() => commit((card) => {
      const map = getAt(card, field("extensions", "ccedit", "original"));
      if (!isObject(map) || !Object.hasOwn(map, key)) return [];
      // The last kept original takes its empty map with it.
      return [{ op: "remove", path: Object.keys(map).length === 1 ? field("extensions", "ccedit", "original") : field("extensions", "ccedit", "original", key) }];
    }, "Remove kept original"));
    if (ok) setRemoving(undefined);
  };

  return (
    <div className="meta-tab">
      {error && <p role="alert">{error}</p>}
      <SelectInput label="Rating" path={field("rating")} value={text(data.rating)} options={RATINGS} readOnly={readOnly}
        onChange={(v) => act(["rating"], orUndefined(v), "Set rating")} />
      <div className="field" data-path={field("content_warnings")}>
        <span className="field-label" id="content-warnings-label">Content warnings</span>
        <div className="chips" role="group" aria-labelledby="content-warnings-label">
          {CONTENT_WARNINGS.map((w) => (
            <label key={w.id} className="chip">
              <input type="checkbox" checked={warnings.includes(w.id)} disabled={readOnly} onChange={(e) => void toggleWarning(w.id, e.target.checked)} />
              {w.label}
            </label>
          ))}
        </div>
      </div>
      <ChipInput label="Other content warnings" path={field("content_warnings")} values={custom} readOnly={readOnly}
        onAdd={(v) => {
          // ChipInput adds inside a flush or on Enter: no flush here, only the fresh card.
          if (!/^x_[a-z0-9_]+$/.test(v)) {
            setCustomError(`"${v}" isn't added: a warning of your own starts with x_ and uses only a-z, 0-9 and _ (V4 §5.4).`);
            return;
          }
          setCustomError(undefined);
          return commit((card) => {
            const list = strings(getAt(card, field("content_warnings")));
            return list.includes(v) ? [] : setIn(card, ["data", "content_warnings"], [...list, v]);
          }, "Add content warning");
        }}
        onRemove={(i) => void run(() => commit((card) => {
          const list = strings(getAt(card, field("content_warnings")));
          const target = custom[i];
          const next = list.filter((w) => w !== target);
          return setIn(card, ["data", "content_warnings"], next.length ? next : undefined);
        }, "Remove content warning"))} />
      {customError && <p className="inline-error" role="alert">{customError}</p>}
      <SelectInput label="Characters are adults" path={field("characters_adult")}
        value={data.characters_adult === true ? "yes" : data.characters_adult === false ? "no" : ""} options={ADULT} readOnly={readOnly}
        onChange={(v) => act(["characters_adult"], v === "" ? undefined : v === "yes", "Set characters_adult")} />
      <fieldset data-path={field("license")}>
        <legend>Licence</legend>
        <TextInput label="Licence (SPDX id)" path={field("license", "id")} value={text(license.id)} readOnly={readOnly}
          onCommit={setText(["license", "id"], "Edit licence")} />
        <TextInput label="Licence URL" path={field("license", "url")} value={licenseUrl} readOnly={readOnly}
          onCommit={setText(["license", "url"], "Edit licence URL")} />
        {licenseUrl !== "" && !licenseUrl.startsWith("https://") && <p className="inline-error">The licence URL must be an https:// URL.</p>}
      </fieldset>
      <fieldset data-path={field("user_pov")}>
        <legend>Written for (user point of view)</legend>
        <div className="field-row" data-path={field("user_pov", "genders")}>
          {GENDERS.map((g) => (
            <label key={g}>
              <input type="checkbox" checked={genders.includes(g)} disabled={readOnly}
                onChange={(e) => { const on = e.target.checked; void run(() => commit((card) => {
                  const list = strings(getAt(card, field("user_pov", "genders")));
                  const next = on ? [...new Set([...list, g])] : list.filter((x) => x !== g);
                  return setIn(card, ["data", "user_pov", "genders"], next.length ? GENDERS.filter((x) => next.includes(x)) : undefined);
                }, "Set user genders")); }} />
              {g}
            </label>
          ))}
        </div>
        <TextInput label="User's role" path={field("user_pov", "role")} value={text(pov.role)} readOnly={readOnly}
          onCommit={setText(["user_pov", "role"], "Edit user role")} />
      </fieldset>
      <fieldset data-path={field("narration")}>
        <legend>Narration</legend>
        <SelectInput label="Person" path={field("narration", "person")} value={text(narration.person)} options={PERSON} readOnly={readOnly}
          onChange={(v) => act(["narration", "person"], orUndefined(v), "Set narration person")} />
        <SelectInput label="Tense" path={field("narration", "tense")} value={text(narration.tense)} options={TENSE} readOnly={readOnly}
          onChange={(v) => act(["narration", "tense"], orUndefined(v), "Set narration tense")} />
      </fieldset>
      <fieldset data-path={field("voice")}>
        <legend>Voice</legend>
        {VOICE.map((f) => (
          <SelectInput key={f.key} label={f.label} path={field("voice", f.key)} value={text(voice[f.key])} options={opts("Not stated", f.values)} readOnly={readOnly}
            onChange={(v) => act(["voice", f.key], orUndefined(v), `Set ${f.label.toLowerCase()}`)} />
        ))}
        <TextInput label="Accent" path={field("voice", "accent")} value={text(voice.accent)} readOnly={readOnly}
          onCommit={setText(["voice", "accent"], "Edit accent")} />
        <TextInput label="Voice description" path={field("voice", "description")} value={text(voice.description)} readOnly={readOnly}
          onCommit={setText(["voice", "description"], "Edit voice description")} />
        {isObject(voice.engines) && <p className="hint">Engine settings ({Object.keys(voice.engines).join(", ")}) are edited in Raw JSON.</p>}
      </fieldset>
      <Field label="Appearance" path={field("appearance")}>
        <BufferedCodeField label="Appearance" value={text(data.appearance)} readOnly={readOnly}
          onCommit={setText(["appearance"], "Edit appearance")} />
      </Field>
      <Field label="Picture prompt: draw" path={field("picture_prompt", "positive")}>
        <BufferedCodeField label="Picture prompt: draw" value={text(picture.positive)} readOnly={readOnly}
          onCommit={setText(["picture_prompt", "positive"], "Edit picture prompt")} />
      </Field>
      <Field label="Picture prompt: avoid" path={field("picture_prompt", "negative")}>
        <BufferedCodeField label="Picture prompt: avoid" value={text(picture.negative)} readOnly={readOnly}
          onCommit={setText(["picture_prompt", "negative"], "Edit negative picture prompt")} />
      </Field>
      <section aria-label="Editor data" data-path={field("extensions", "ccedit")} className="ccedit-view">
        <h3>Editor data (extensions.ccedit)</h3>
        {source ? (
          <dl className="facts" aria-label="Provenance">
            {Object.entries(source).map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{typeof v === "string" ? v : JSON.stringify(v)}</dd></Fragment>)}
          </dl>
        ) : <p className="hint">No provenance recorded.</p>}
        {Object.keys(kept).length === 0 ? <p className="hint">No kept originals.</p> : (
          <ul aria-label="Kept originals">
            {Object.entries(kept).map(([key, value]) => (
              <li key={key}>
                <code>{key}</code>: <code>{preview(value)}</code>{" "}
                <button type="button" disabled={readOnly} onClick={() => setRemoving(key)} aria-label={`Remove kept original ${key}`}>Remove…</button>
              </li>
            ))}
          </ul>
        )}
        {Object.keys(others).length > 0 && <pre aria-label="Other editor data">{JSON.stringify(others, null, 2)}</pre>}
      </section>
      <Dialog.Root open={removing !== undefined && !readOnly} onOpenChange={(o) => { if (!o) setRemoving(undefined); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>Remove this kept original?</Dialog.Title>
            <Dialog.Description>
              The value the upgrade kept for {removing} is removed from the card. Undo brings it back; the original
              file is not changed.
            </Dialog.Description>
            <div className="dialog-actions">
              <button type="button" onClick={() => { if (removing !== undefined) void removeKept(removing); }}>Remove</button>
              <Dialog.Close asChild><button type="button">Cancel</button></Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
```

- [ ] **Step 5: The Variables tab**

`apps/web/src/editor/VariablesTab.tsx`:
```tsx
import { useCallback, useEffect, useRef, useState } from "react";
import { dictOf, getAt, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { useRun } from "../panels/useRun.ts";
import { useCard, useFlushRegistry, useLock } from "../state/WorkspaceContext.tsx";
import { TextInput } from "./fields.tsx";
import { useFreshEdit } from "./useFreshEdit.ts";

const VARIABLES = pointer("data", "variables");
const shown = (v: Json | undefined): string => (typeof v === "string" ? v : v === undefined ? "" : JSON.stringify(v));

/** The card's variables as [name, value] pairs, in order. */
export const variablesOf = (card: JsonObject): [string, Json][] => Object.entries(dictOf(getAt(card, VARIABLES)));

/** The op that makes data.variables `pairs` (removing it when empty), as one undoable op that keeps the order. */
export function variablesOp(pairs: readonly [string, Json][]): PatchOp[] {
  return pairs.length === 0 ? [{ op: "remove", path: VARIABLES }] : [{ op: "add", path: VARIABLES, value: Object.fromEntries(pairs) }];
}

/** A free name `variable`, `variable_2`, … */
export function freshName(taken: readonly string[]): string {
  if (!taken.includes("variable")) return "variable";
  for (let n = 2; ; n++) if (!taken.includes(`variable_${n}`)) return `variable_${n}`;
}

/** A variable's name: committed on blur, Enter or flush; an empty or taken name is an inline error and is not
 * committed. Registers flush and discard like every buffered field. */
function NameInput({ index, name, others, onRename, readOnly }: {
  index: number; name: string; others: readonly string[]; onRename: (v: string) => Promise<void>; readOnly: boolean;
}) {
  const [text, setText] = useState(name);
  const [problem, setProblem] = useState<string | undefined>();
  const textRef = useRef(name);
  const nameRef = useRef(name);
  nameRef.current = name;
  const othersRef = useRef(others);
  othersRef.current = others;
  const renameRef = useRef(onRename);
  renameRef.current = onRename;
  const change = (v: string) => { textRef.current = v; setText(v); };
  useEffect(() => { change(name); setProblem(undefined); }, [name]);
  const commit = useCallback(async () => {
    const t = textRef.current.trim();
    if (t === nameRef.current) { setProblem(undefined); return; }
    if (t === "") { setProblem("A variable needs a name."); return; }
    if (othersRef.current.includes(t)) { setProblem(`Another variable is already named ${t}.`); return; }
    setProblem(undefined);
    nameRef.current = t; // a second flush before the new name arrives must not rename again
    await renameRef.current(t);
  }, []);
  const discard = useCallback(() => { change(nameRef.current); setProblem(undefined); }, []);
  const pending = useCallback(() => textRef.current.trim() !== nameRef.current, []);
  const { register, report } = useFlushRegistry();
  useEffect(() => register(commit, discard, pending), [register, commit, discard, pending]);
  useEffect(() => () => { commit().catch(report); }, [commit, report]);
  return (
    <label>
      Name
      <input type="text" aria-label={`Name of variable ${index + 1}`} value={text} readOnly={readOnly} aria-invalid={problem ? true : undefined}
        onChange={(e) => change(e.target.value)} onBlur={() => void commit()} onKeyDown={(e) => { if (e.key === "Enter") void commit(); }} />
      {problem && <span className="inline-error" role="alert">{problem}</span>}
    </label>
  );
}

/** Spec §5.1 Variables (V4 §12): the starting values of a chat's variables as a name/value table. */
export function VariablesTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const commit = useFreshEdit(id);
  if (!record) return <p role="status">Loading…</p>;
  const pairs = variablesOf(record.card);
  const names = pairs.map(([n]) => n);

  // Rows are addressed by index in the fresh card: a rename and a value typed in one burst both land.
  const rename = (index: number) => (to: string) => commit((card) => {
    const fresh = variablesOf(card);
    if (index >= fresh.length || fresh.some(([n], i) => n === to && i !== index)) return [];
    return variablesOp(fresh.map(([n, v], i) => (i === index ? [to, v] : [n, v])));
  }, "Rename variable");
  const setValue = (index: number) => (value: string) => commit((card) => {
    const key = variablesOf(card)[index]?.[0];
    return key === undefined ? [] : [{ op: "add", path: pointer("data", "variables", key), value }];
  }, "Edit variable");
  const add = () => run(() => commit((card) => {
    const fresh = variablesOf(card);
    return variablesOp([...fresh, [freshName(fresh.map(([n]) => n)), ""]]);
  }, "Add variable"));
  const remove = (index: number) => run(() => commit((card) => {
    const fresh = variablesOf(card);
    return index < fresh.length ? variablesOp(fresh.filter((_, i) => i !== index)) : [];
  }, "Delete variable"));

  return (
    <section className="variables-tab" aria-label="Variables" data-path={VARIABLES}>
      <p className="hint">Each chat starts with these values; <code>{"{{getvar::name}}"}</code> reads one and <code>{"{{setvar::name::value}}"}</code> sets one.</p>
      {error && <p role="alert">{error}</p>}
      {pairs.length === 0 ? <p className="empty">No variables.</p> : (
        <ul className="variable-rows">
          {pairs.map(([name, value], i) => (
            <li key={i} className="field-row" data-path={pointer("data", "variables", name)}>
              <NameInput index={i} name={name} others={names.filter((_, j) => j !== i)} onRename={rename(i)} readOnly={readOnly} />
              <TextInput label={`Value of ${name}`} path={pointer("data", "variables", name)} value={shown(value)} onCommit={setValue(i)} readOnly={readOnly} />
              <button type="button" disabled={readOnly} onClick={() => void remove(i)}>Delete {name}</button>
            </li>
          ))}
        </ul>
      )}
      <button type="button" disabled={readOnly} onClick={() => void add()}>Add variable</button>
    </section>
  );
}
```

- [ ] **Step 6: Tabs and routing**

In `apps/web/src/state/selection.ts` replace:
```ts
import type { CardId } from "@ccedit/workspace";

/** The editor tabs of §5.2. A lorebook file shows only lorebook, raw and original. */
export type EditorTab = "character" | "greetings" | "lorebook" | "raw" | "original";

/** What the editor shows: a card, a tab and optionally the field (a JSON Pointer) to bring into view. */
export interface Selection {
```
with:
```ts
import type { CardId } from "@ccedit/workspace";

/** The editor tabs of phase 2 §5.2 and phase 3 §5.1. A lorebook file shows only lorebook, raw and original. */
export type EditorTab = "character" | "greetings" | "lorebook" | "variables" | "meta" | "raw" | "original";

/** What the editor shows: a card, a tab and optionally the field (a JSON Pointer) to bring into view. */
export interface Selection {
```
then replace:
```ts
  "post_history_instructions", "creator_notes", "tags", "creator", "character_version",
]);
const GREETING_FIELDS = new Set(["first_mes", "alternate_greetings", "group_only_greetings"]);

/** The tab that shows a change's or diagnostic's path. Paths that are not V4 pointers (a source pointer of
 * step "unknown-keys" is still one; "" and binary keys are not) go to the Original tab. */
```
with:
```ts
  "post_history_instructions", "creator_notes", "tags", "creator", "character_version",
]);
const GREETING_FIELDS = new Set(["first_mes", "alternate_greetings", "group_only_greetings"]);
const META_FIELDS = new Set([
  "rating", "content_warnings", "characters_adult", "license", "user_pov", "narration", "voice", "appearance", "picture_prompt",
]);

/** The tab that shows a change's or diagnostic's path. Paths that are not V4 pointers (a source pointer of
 * step "unknown-keys" is still one; "" and binary keys are not) go to the Original tab. */
```
then replace:
```ts
  if (CHARACTER_FIELDS.has(field)) return "character";
  if (GREETING_FIELDS.has(field)) return "greetings";
  if (field === "character_book") return "lorebook";
  return "raw";
}

```
with:
```ts
  if (CHARACTER_FIELDS.has(field)) return "character";
  if (GREETING_FIELDS.has(field)) return "greetings";
  if (field === "character_book") return "lorebook";
  if (META_FIELDS.has(field) || (field === "extensions" && segs[3] === "ccedit")) return "meta";
  if (field === "variables") return "variables";
  return "raw";
}

```

`apps/web/src/editor/EditorTabs.tsx` (full new file):
```tsx
import { useEffect, useRef, type ReactNode } from "react";
import { Tabs } from "radix-ui";
import type { CardId } from "@ccedit/workspace";
import { useCard, useSelection } from "../state/WorkspaceContext.tsx";
import { focusField, type EditorTab } from "../state/selection.ts";
import { ErrorBoundary } from "../ErrorBoundary.tsx";
import { CharacterTab } from "./CharacterTab.tsx";
import { GreetingsTab } from "./GreetingsTab.tsx";
import { LorebookTab } from "./lorebook/LorebookTab.tsx";
import { MetaTab } from "./MetaTab.tsx";
import { RawJsonTab } from "./RawJsonTab.tsx";
import { OriginalTab } from "./OriginalTab.tsx";
import { VariablesTab } from "./VariablesTab.tsx";

const CARD_TABS: readonly { tab: EditorTab; label: string }[] = [
  { tab: "character", label: "Character" },
  { tab: "greetings", label: "Greetings" },
  { tab: "lorebook", label: "Lorebook" },
  { tab: "variables", label: "Variables" },
  { tab: "meta", label: "Meta & rating" },
  { tab: "raw", label: "Raw JSON" },
  { tab: "original", label: "Original" },
];
const LOREBOOK_TABS = CARD_TABS.filter((t) => t.tab === "lorebook" || t.tab === "raw" || t.tab === "original");

/** Each tab's content. */
const PANES: Record<EditorTab, (id: CardId) => ReactNode> = {
  character: (id) => <CharacterTab id={id} />,
  greetings: (id) => <GreetingsTab id={id} />,
  lorebook: (id) => <LorebookTab id={id} />,
  variables: (id) => <VariablesTab id={id} />,
  meta: (id) => <MetaTab id={id} />,
  raw: (id) => <RawJsonTab id={id} />,
  original: (id) => <OriginalTab id={id} />,
};

/** The editor tabs of §5.2 for one card. The tab follows the selection; opening a field focuses it. */
export function EditorTabs({ id }: { id: CardId }) {
  const record = useCard(id);
  const selection = useSelection();
  const content = useRef<HTMLDivElement>(null);

  const tabs = record?.kind === "lorebook" ? LOREBOOK_TABS : CARD_TABS;
  const tab = tabs.some((t) => t.tab === selection.tab) ? selection.tab : tabs[0]!.tab;

  // Bring the selected field into view once its tab (and, in the lorebook, its entry) has rendered.
  useEffect(() => {
    const path = selection.path;
    if (path === undefined || !record) return;
    const t = setTimeout(() => { if (content.current) focusField(content.current, path); }, 50);
    return () => clearTimeout(t);
  }, [selection.nonce, selection.path, record !== undefined, tab]);

  if (!record) return <p role="status">Loading…</p>;
  return (
    <Tabs.Root className="editor-tabs" value={tab} onValueChange={(v) => selection.setTab(v as EditorTab)}>
      <Tabs.List aria-label="Editor tabs" className="tab-list">
        {tabs.map((t) => <Tabs.Trigger key={t.tab} value={t.tab}>{t.label}</Tabs.Trigger>)}
      </Tabs.List>
      <div ref={content}>
        {tabs.map((t) => (
          <Tabs.Content key={t.tab} value={t.tab}>
            <ErrorBoundary name={t.label}>{PANES[t.tab](id)}</ErrorBoundary>
          </Tabs.Content>
        ))}
      </div>
    </Tabs.Root>
  );
}
```

- [ ] **Step 7: Run, expect PASS**

Run: `pnpm vitest run apps/web/test/meta-variables.test.tsx apps/web/test/editor.test.tsx && pnpm typecheck`
Expected: 2 files, 31 tests pass; typecheck exits 0. Then `pnpm test`: every project passes.

- [ ] **Step 8: Commit**

```bash
git add apps/web/src/editor/ops.ts apps/web/src/editor/useFreshEdit.ts apps/web/src/editor/MetaTab.tsx apps/web/src/editor/VariablesTab.tsx apps/web/src/editor/fields.tsx apps/web/src/state/selection.ts apps/web/src/editor/EditorTabs.tsx apps/web/test/helpers.tsx apps/web/test/editor.test.tsx apps/web/test/meta-variables.test.tsx
git commit -m "Meta & rating and Variables tabs"
```

### Task 9: Scripts tab with a Test panel per script

**Goal:** A Scripts tab for cards (V4 §11, schema `Script`). For each script it edits the name, the pattern and flags (split with core `splitPattern`, written back as `find` = `/pattern/flags`), the replacement, targets, mode, enabled, min/max depth, trim and `lang`, and shows core `patternProblem`'s compile error inline. Scripts are ordered with Move up / Move down, and Add and Delete are there too. Each script has a "Test" panel that embeds Task 6's `PatternTester` (label `Test <script name>`) with its pattern, flags and replacement.

**Files:**
- Create: `apps/web/src/editor/ScriptsTab.tsx`
- Modify: `apps/web/src/state/selection.ts` (tab `scripts`; `/data/scripts/…` routes there), `apps/web/src/editor/EditorTabs.tsx` (the tab, after Lorebook)
- Modify: `apps/web/test/editor.test.tsx` (expected tab list), `apps/web/test/csp.test.ts` (the offline file now holds the pattern Worker: until something imports `spawnPatternWorker` the offline build tree-shakes it away, as Task 6's notes say)
- Test: `apps/web/test/scripts.test.tsx`
- Depends on: Task 6 (`apps/web/src/scripts/PatternTester.tsx`, `PatternTesterContext`, `testPattern.ts`) and Task 4 (core `splitPattern`, `patternProblem`)

**Acceptance Criteria:**
- [ ] `splitFind` splits `find` at its last `/` (`/x/g/` → pattern `x/g`, flags ``), and `joinFind` writes it back. A `find` of another shape shows an inline note and is rewritten as `/pattern/flags` on save.
- [ ] Add script appends `{ name: "New script", find: "/example/g", replace: "", targets: ["ai_output"], mode: "display" }`. Pattern and flags edits write `/data/scripts/<i>/find`.
- [ ] Targets are checkboxes in V4 order, and unknown targets in the card stay after them. No target at all shows an inline error. A lorebook target outside prompt mode shows V4 §11.2's note. Mode, enabled, depth (whole numbers ≥ 0, empty removes) and trim chips write their fields. `lang` is written in its usual case (core `languageTag`), and a bad tag is flagged.
- [ ] Move up/down and Delete are one undoable edit each (one op on `data.scripts`), and deleting the last script removes `scripts`. A move first commits text still being typed, to the script it was typed in.
- [ ] A `find` that doesn't compile shows "The pattern doesn't compile: <message>" (core `patternProblem`); the core never runs it.
- [ ] Each script's Test panel (region "Test <name>") runs that script's pattern, flags and replacement on the sample text through the pattern tester (a fake injected with `PatternTesterContext` in the test) and shows the result.
- [ ] Read-only: every button, checkbox, select and text input that edits the card is disabled or read-only; the Test panels stay usable (they change nothing).
- [ ] After `pnpm build:offline`, the offline file names the pattern Worker (`ccedit-pattern`).

**Verify:** `pnpm build:web && pnpm build:offline && pnpm vitest run apps/web/test/scripts.test.tsx apps/web/test/csp.test.ts apps/web/test/editor.test.tsx && pnpm typecheck` → 3 files, 34 tests pass; typecheck exits 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

`apps/web/test/scripts.test.tsx`:
```tsx
import { describe, expect, test } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import { PatternTesterContext } from "../src/scripts/PatternTester.tsx";
import type { PatternTester } from "../src/scripts/testPattern.ts";
import type { CardId, Workspace } from "@ccedit/workspace";
import { ScriptsTab, joinFind, splitFind } from "../src/editor/ScriptsTab.tsx";
import { tabForPath } from "../src/state/selection.ts";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, v4Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
const SOLD = { name: "Sold", find: "/\\[sold: \\d+\\]/g", replace: "", targets: ["ai_output"], mode: "display" };
const TIDY = { name: "Tidy", find: "/ +$/gm", replace: "", targets: ["ai_output", "user_input"], mode: "save", enabled: false };

async function setup(scripts?: unknown[]) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v4Card(scripts ? { scripts } : {}), "vee.json");
  await renderWithWorkspace(workspace, <ScriptsTab id={id} />);
  return { workspace, id, user: userEvent.setup() };
}

describe("find", () => {
  test("splits at the last slash and joins back", () => {
    expect(splitFind("/a\\/b/gi")).toEqual({ pattern: "a\\/b", flags: "gi", ok: true });
    expect(splitFind("/x/g/")).toEqual({ pattern: "x/g", flags: "", ok: true });
    expect(splitFind("/ab/")).toEqual({ pattern: "ab", flags: "", ok: true });
    expect(splitFind("plain")).toEqual({ pattern: "plain", flags: "", ok: false });
    expect(joinFind("a/b", "g")).toBe("/a/b/g");
    expect(tabForPath("card", "/data/scripts/0/find")).toBe("scripts");
  });
});

describe("Scripts tab", () => {
  test("Add script adds a V4 script; pattern and flags write find", async () => {
    const { workspace, id, user } = await setup();
    expect(await screen.findByText("No scripts.")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add script" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts")).toEqual([{ name: "New script", find: "/example/g", replace: "", targets: ["ai_output"], mode: "display" }]));
    const pane = await screen.findByRole("group", { name: "New script" });
    const pattern = within(pane).getByRole("textbox", { name: "Pattern" });
    await user.clear(pattern);
    await user.type(pattern, "colou?r");
    const flags = within(pane).getByRole("textbox", { name: "Flags" });
    await user.clear(flags);
    await user.type(flags, "gi");
    await user.click(within(pane).getByRole("textbox", { name: "Replacement" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/find")).toBe("/colou?r/gi"));
  });

  test("targets, mode, enabled, depth and trim write their fields", async () => {
    const { workspace, id, user } = await setup([SOLD]);
    const pane = await screen.findByRole("group", { name: "Sold" });
    await user.click(within(pane).getByLabelText("Lorebook text"));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/targets")).toEqual(["ai_output", "lorebook"]));
    expect(within(pane).getByText("Lorebook text is changed in prompt mode only.")).toBeTruthy();
    await user.selectOptions(within(pane).getByLabelText("Mode"), "prompt");
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/mode")).toBe("prompt"));
    await user.click(within(pane).getByLabelText("Enabled"));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/enabled")).toBe(false));
    await user.type(within(pane).getByRole("spinbutton", { name: "To depth" }), "3{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/max_depth")).toBe(3));
    await user.type(within(pane).getByRole("textbox", { name: "Add to Trim" }), "**{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/trim")).toEqual(["**"]));
    await user.click(within(pane).getByLabelText("Character's replies"));
    await user.click(within(pane).getByLabelText("Lorebook text"));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/targets")).toEqual([]));
    expect(within(pane).getByText("A script needs at least one target.")).toBeTruthy();
  });

  test("a language is written in its usual case; a bad tag is flagged", async () => {
    const { workspace, id, user } = await setup([SOLD]);
    const pane = await screen.findByRole("group", { name: "Sold" });
    const lang = within(pane).getByRole("textbox", { name: "Language (BCP 47)" });
    await user.type(lang, "zh-hant{Enter}");
    await user.click(within(pane).getByRole("textbox", { name: "Replacement" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/lang")).toBe("zh-Hant"));
    await user.clear(lang);
    await user.type(lang, "not a tag");
    await user.click(within(pane).getByRole("textbox", { name: "Replacement" }));
    expect(await within(pane).findByText(/isn't a language tag/)).toBeTruthy();
  });

  test("Move down and Delete are one undoable edit each", async () => {
    const { workspace, id, user } = await setup([SOLD, TIDY]);
    await user.click(within(await screen.findByRole("group", { name: "Sold" })).getByRole("button", { name: "Move down" }));
    await waitFor(async () => expect(((await at(workspace, id, "/data/scripts")) as { name: string }[]).map((s) => s.name)).toEqual(["Tidy", "Sold"]));
    expect(within(screen.getByRole("group", { name: "Tidy" })).getByRole<HTMLButtonElement>("button", { name: "Move up" }).disabled).toBe(true);
    await user.click(within(screen.getByRole("group", { name: "Tidy" })).getByRole("button", { name: "Delete script" }));
    await waitFor(async () => expect(((await at(workspace, id, "/data/scripts")) as { name: string }[]).map((s) => s.name)).toEqual(["Sold"]));
    await workspace.undo(id);
    expect(((await at(workspace, id, "/data/scripts")) as { name: string }[]).map((s) => s.name)).toEqual(["Tidy", "Sold"]);
    await screen.findByRole("group", { name: "Tidy" }); // the undo has rendered
    await user.click(within(screen.getByRole("group", { name: "Sold" })).getByRole("button", { name: "Delete script" }));
    await user.click(within(await screen.findByRole("group", { name: "Tidy" })).getByRole("button", { name: "Delete script" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts")).toBeUndefined());
  });

  test("a move commits the pattern still being typed first, to the script it was typed in", async () => {
    const { workspace, id, user } = await setup([SOLD, TIDY]);
    const tidy = await screen.findByRole("group", { name: "Tidy" });
    await user.type(within(tidy).getByRole("textbox", { name: "Replacement" }), "X");
    await user.click(within(tidy).getByRole("button", { name: "Move up" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts")).toEqual([{ ...TIDY, replace: "X" }, SOLD]));
  });

  test("each script has a Test panel that runs its pattern, flags and replacement", async () => {
    const calls: string[][] = [];
    const tester: PatternTester = {
      test: async (pattern, flags, replacement, text) => {
        calls.push([pattern, flags, replacement, text]);
        return { ok: true, output: "a [sold] b", matches: [{ index: 2, text: "[sold: 3]", groups: [] }], truncated: false };
      },
      dispose: () => undefined,
    };
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ scripts: [{ ...SOLD, replace: "[sold]" }] }), "vee.json");
    await renderWithWorkspace(workspace, <PatternTesterContext value={tester}><ScriptsTab id={id} /></PatternTesterContext>);
    const user = userEvent.setup();
    const pane = await screen.findByRole("group", { name: "Sold" });
    await user.click(within(pane).getByText("Test"));
    const panel = within(pane).getByRole("region", { name: "Test Sold" });
    await user.type(within(panel).getByLabelText("Sample text"), "a x b");
    await user.click(within(panel).getByRole("button", { name: "Run test" }));
    const result = await within(panel).findByRole("status", { name: "Test result" });
    expect(calls).toEqual([["\\[sold: \\d+\\]", "g", "[sold]", "a x b"]]);
    expect(within(result).getByText("a [sold] b")).toBeTruthy();
  });

  test("a pattern that doesn't compile is shown inline", async () => {
    await setup([{ ...SOLD, find: "/(unclosed/g" }]);
    const pane = await screen.findByRole("group", { name: "Sold" });
    expect(within(pane).getByRole("alert").textContent).toMatch(/^The pattern doesn't compile: /);
  });

  test("read-only: every control is disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ scripts: [SOLD, TIDY] }), "vee.json");
    await renderReadOnly(workspace, <ScriptsTab id={id} />);
    await screen.findByRole("group", { name: "Sold" });
    // The Test panels edit nothing, so they stay usable; every control that edits the card is disabled.
    const editing = (el: HTMLElement) => el.closest(".pattern-tester") === null;
    for (const b of screen.getAllByRole("button").filter(editing)) expect((b as HTMLButtonElement).disabled).toBe(true);
    for (const c of screen.getAllByRole("checkbox")) expect((c as HTMLInputElement).disabled).toBe(true);
    for (const s of screen.getAllByRole("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
    for (const t of screen.getAllByRole("textbox").filter(editing)) expect((t as HTMLInputElement).readOnly).toBe(true);
    for (const b of document.querySelectorAll<HTMLButtonElement>(".pattern-tester button")) expect(b.disabled).toBe(false);
  });
});
```

In `apps/web/test/editor.test.tsx` replace:
```tsx
  });
});

const EXPECTED_TABS = ["Character", "Greetings", "Lorebook", "Variables", "Meta & rating", "Raw JSON", "Original"];
```
with:
```tsx
  });
});

const EXPECTED_TABS = ["Character", "Greetings", "Lorebook", "Scripts", "Variables", "Meta & rating", "Raw JSON", "Original"];
```

In `apps/web/test/csp.test.ts` replace:
```ts
    // Checked as booleans: a failure would otherwise print the whole page.
    expect(html.includes(".createObjectURL("), "creates blob: URLs").toBe(true);
    expect(html.includes("ccedit-validate"), "names the validation Worker").toBe(true);
    expect(/(validate|pattern)\.worker-[\w-]+\.js/.test(html), "refers to no Worker file").toBe(false);
  });
});
```
with:
```ts
    // Checked as booleans: a failure would otherwise print the whole page.
    expect(html.includes(".createObjectURL("), "creates blob: URLs").toBe(true);
    expect(html.includes("ccedit-validate"), "names the validation Worker").toBe(true);
    expect(html.includes("ccedit-pattern"), "names the pattern Worker (the Scripts tab imports it)").toBe(true);
    expect(/(validate|pattern)\.worker-[\w-]+\.js/.test(html), "refers to no Worker file").toBe(false);
  });
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm build:offline && pnpm vitest run apps/web/test/scripts.test.tsx apps/web/test/csp.test.ts apps/web/test/editor.test.tsx`
Expected: FAIL. `Failed to resolve import "../src/editor/ScriptsTab.tsx"`, the tab-list test fails, and csp.test.ts fails "names the pattern Worker (the Scripts tab imports it): expected false to be true".

- [ ] **Step 3: The Scripts tab**

`apps/web/src/editor/ScriptsTab.tsx`:
```tsx
import { dictOf, getAt, isObject, languageTag, listed, patternProblem, pointer, splitPattern, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { PatternTester } from "../scripts/PatternTester.tsx";
import { useRun } from "../panels/useRun.ts";
import { useCard, useLock } from "../state/WorkspaceContext.tsx";
import { ChipInput, NumberInput, SelectInput, TextInput } from "./fields.tsx";
import { useFreshEdit } from "./useFreshEdit.ts";

const SCRIPTS = pointer("data", "scripts");
/** V4 §11.2. */
export const TARGETS: readonly { value: string; label: string }[] = [
  { value: "user_input", label: "User input" },
  { value: "ai_output", label: "Character's replies" },
  { value: "reasoning", label: "Reasoning" },
  { value: "lorebook", label: "Lorebook text" },
  { value: "translation", label: "Translations" },
];
const MODES = [
  { value: "save", label: "Save: change the stored message" },
  { value: "display", label: "Display: change only what is shown" },
  { value: "prompt", label: "Prompt: change only what the model gets" },
];

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const num = (v: Json | undefined): number | undefined => (typeof v === "number" ? v : undefined);
const strings = (v: Json | undefined): string[] => listed(v).filter((x): x is string => typeof x === "string");

/** `find` (V4 §11.1, `/pattern/flags`) split by core splitPattern; a value of another shape is all pattern. */
export function splitFind(find: string): { pattern: string; flags: string; ok: boolean } {
  const parts = splitPattern(find);
  return parts ? { ...parts, ok: true } : { pattern: find, flags: "", ok: false };
}
export const joinFind = (pattern: string, flags: string): string => `/${pattern}/${flags}`;

/** A new script: a pattern to replace, on the character's replies, as shown. */
export const newScript = (): JsonObject => ({ name: "New script", find: "/example/g", replace: "", targets: ["ai_output"], mode: "display" });

const scriptsOf = (card: JsonObject): Json[] => listed(getAt(card, SCRIPTS));

/** Ops on script `index`'s `key` (undefined removes it), or none when the script is no longer there. */
function scriptOps(card: JsonObject, index: number, key: string, value: Json | undefined): PatchOp[] {
  const script = scriptsOf(card)[index];
  if (!isObject(script)) return [];
  const path = pointer("data", "scripts", index, key);
  if (value === undefined) return Object.hasOwn(script, key) ? [{ op: "remove", path }] : [];
  return [{ op: "add", path, value }];
}

/** The ops that make data.scripts `list` (removing it when empty): one op, so a move or a delete is one undo step. */
const listOps = (list: Json[]): PatchOp[] => (list.length ? [{ op: "add", path: SCRIPTS, value: list }] : [{ op: "remove", path: SCRIPTS }]);

function ScriptPane({ id, index, count, script, readOnly }: { id: CardId; index: number; count: number; script: JsonObject; readOnly: boolean }) {
  const commit = useFreshEdit(id);
  const { error, run } = useRun();
  const p = (...rest: (string | number)[]) => pointer("data", "scripts", index, ...rest);
  const find = splitFind(text(script.find));
  const problem = patternProblem(text(script.find));
  const targets = strings(script.targets);
  const lang = text(script.lang);
  const title = text(script.name) || `Script ${index + 1}`;
  /** A buffered field's commit (inside a flush: no flush here). */
  const set = (key: string, label: string) => (v: Json | undefined) => commit((card) => scriptOps(card, index, key, v), label);
  /** The pattern or the flags: `find` rebuilt from the other half as the fresh card has it. */
  const setFind = (half: "pattern" | "flags") => (v: string) => commit((card) => {
    const now = splitFind(text(dictOf(scriptsOf(card)[index]).find));
    return scriptOps(card, index, "find", half === "pattern" ? joinFind(v, now.flags) : joinFind(now.pattern, v));
  }, half === "pattern" ? "Edit script pattern" : "Edit script flags");
  const move = (to: number) => run(() => commit((card) => {
    const list = [...scriptsOf(card)];
    if (index >= list.length || to < 0 || to >= list.length) return [];
    const [item] = list.splice(index, 1);
    list.splice(to, 0, item!);
    return listOps(list);
  }, "Move script"));
  const remove = () => run(() => commit((card) => {
    const list = scriptsOf(card);
    return index < list.length ? listOps(list.filter((_, i) => i !== index)) : [];
  }, "Delete script"));
  const toggleTarget = (target: string, on: boolean) => run(() => commit((card) => {
    const now = strings(dictOf(scriptsOf(card)[index]).targets);
    const next = TARGETS.map((t) => t.value).filter((t) => (t === target ? on : now.includes(t)));
    // Targets outside the V4 list stay, after the known ones.
    return scriptOps(card, index, "targets", [...next, ...now.filter((t) => !TARGETS.some((k) => k.value === t))]);
  }, "Set script targets"));

  return (
    <section className="script-pane" role="group" aria-label={title} data-path={p()}>
      <div className="field-row">
        <h3>{title}</h3>
        <button type="button" disabled={readOnly || index === 0} onClick={() => void move(index - 1)}>Move up</button>
        <button type="button" disabled={readOnly || index === count - 1} onClick={() => void move(index + 1)}>Move down</button>
        <button type="button" disabled={readOnly} onClick={() => void remove()}>Delete script</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <TextInput label="Name" path={p("name")} value={text(script.name)} readOnly={readOnly}
        onCommit={(v) => set("name", "Edit script name")(v === "" ? undefined : v)} />
      <div data-path={p("find")}>
        <TextInput label="Pattern" path={p("find")} value={find.pattern} readOnly={readOnly} onCommit={setFind("pattern")} />
        <TextInput label="Flags" path={p("find")} value={find.flags} readOnly={readOnly} onCommit={setFind("flags")} />
        {!find.ok && <p className="inline-error">This find isn't written /pattern/flags; saving the pattern rewrites it that way.</p>}
        {find.ok && problem !== undefined && <p className="inline-error" role="alert">The pattern doesn't compile: {problem}</p>}
      </div>
      <TextInput label="Replacement" path={p("replace")} value={text(script.replace)} readOnly={readOnly}
        onCommit={(v) => set("replace", "Edit script replacement")(v)} />
      <div className="field" data-path={p("targets")}>
        <span className="field-label" id={`script-${index}-targets`}>Runs on</span>
        <div className="field-row" role="group" aria-labelledby={`script-${index}-targets`}>
          {TARGETS.map((t) => (
            <label key={t.value}>
              <input type="checkbox" checked={targets.includes(t.value)} disabled={readOnly} onChange={(e) => void toggleTarget(t.value, e.target.checked)} />
              {t.label}
            </label>
          ))}
        </div>
        {targets.length === 0 && <span className="inline-error">A script needs at least one target.</span>}
        {targets.includes("lorebook") && text(script.mode) !== "prompt" && <span className="hint">Lorebook text is changed in prompt mode only.</span>}
      </div>
      <SelectInput label="Mode" path={p("mode")} value={text(script.mode)} readOnly={readOnly}
        options={[...(MODES.some((m) => m.value === script.mode) ? [] : [{ value: text(script.mode), label: script.mode === undefined ? "Choose…" : text(script.mode) }]), ...MODES]}
        onChange={(v) => run(() => commit((card) => scriptOps(card, index, "mode", v), "Set script mode"))} />
      <div className="field-row" data-path={p("enabled")}>
        <label>
          <input type="checkbox" checked={script.enabled !== false} disabled={readOnly}
            onChange={(e) => { const on = e.target.checked; void run(() => commit((card) => scriptOps(card, index, "enabled", on), "Toggle script")); }} />
          Enabled
        </label>
      </div>
      <div className="field-row">
        <span data-path={p("min_depth")}>
          <NumberInput label="From depth" value={num(script.min_depth)} optional min={0} readOnly={readOnly}
            onCommit={(n) => set("min_depth", "Set script min depth")(n)} />
        </span>
        <span data-path={p("max_depth")}>
          <NumberInput label="To depth" value={num(script.max_depth)} optional min={0} readOnly={readOnly}
            onCommit={(n) => set("max_depth", "Set script max depth")(n)} />
        </span>
      </div>
      <ChipInput label="Trim" path={p("trim")} values={strings(script.trim)} readOnly={readOnly}
        onAdd={(v) => commit((card) => scriptOps(card, index, "trim", [...strings(dictOf(scriptsOf(card)[index]).trim), v]), "Add trim")}
        onRemove={(i) => void run(() => commit((card) => {
          const next = strings(dictOf(scriptsOf(card)[index]).trim).filter((_, j) => j !== i);
          return scriptOps(card, index, "trim", next.length ? next : undefined);
        }, "Remove trim"))} />
      <TextInput label="Language (BCP 47)" path={p("lang")} value={lang} readOnly={readOnly}
        onCommit={(v) => set("lang", "Set script language")(v === "" ? undefined : (languageTag(v) ?? v))} />
      {lang !== "" && languageTag(lang) === null && <p className="inline-error">"{lang}" isn't a language tag (such as en or zh-Hant).</p>}
      <details className="script-test">
        <summary>Test</summary>
        {/* The tester changes nothing on the card, so it stays usable in a read-only tab. */}
        <PatternTester label={`Test ${title}`} pattern={find.pattern} flags={find.flags} replacement={text(script.replace)} />
      </details>
    </section>
  );
}

/** Spec §5.1 Scripts (V4 §11): each script's pattern, replacement, targets, mode, flags, enabled, depth, trim and
 * language; order by Move up / Move down; a Test panel per script (the pattern tester's Worker, §5.3). */
export function ScriptsTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const commit = useFreshEdit(id);
  if (!record) return <p role="status">Loading…</p>;
  const scripts = scriptsOf(record.card);
  const add = () => run(() => commit((card) => listOps([...scriptsOf(card), newScript()]), "Add script"));
  return (
    <div className="scripts-tab" data-path={SCRIPTS}>
      <p className="hint">Find-and-replace rules that travel with the card. They run in this order, each on the result of the one before.</p>
      {error && <p role="alert">{error}</p>}
      {scripts.length === 0 && <p className="empty">No scripts.</p>}
      {scripts.map((s, i) => (isObject(s)
        ? <ScriptPane key={i} id={id} index={i} count={scripts.length} script={s} readOnly={readOnly} />
        : <p key={i} className="inline-error" data-path={pointer("data", "scripts", i)}>Script {i + 1} isn't an object; edit it in Raw JSON.</p>))}
      <button type="button" disabled={readOnly} onClick={() => void add()}>Add script</button>
    </div>
  );
}
```

- [ ] **Step 4: Tabs and routing**

In `apps/web/src/state/selection.ts` replace:
```ts
import type { CardId } from "@ccedit/workspace";

/** The editor tabs of phase 2 §5.2 and phase 3 §5.1. A lorebook file shows only lorebook, raw and original. */
export type EditorTab = "character" | "greetings" | "lorebook" | "variables" | "meta" | "raw" | "original";

/** What the editor shows: a card, a tab and optionally the field (a JSON Pointer) to bring into view. */
export interface Selection {
```
with:
```ts
import type { CardId } from "@ccedit/workspace";

/** The editor tabs of phase 2 §5.2 and phase 3 §5.1. A lorebook file shows only lorebook, raw and original. */
export type EditorTab = "character" | "greetings" | "lorebook" | "scripts" | "variables" | "meta" | "raw" | "original";

/** What the editor shows: a card, a tab and optionally the field (a JSON Pointer) to bring into view. */
export interface Selection {
```
then replace:
```ts
  if (field === "character_book") return "lorebook";
  if (META_FIELDS.has(field) || (field === "extensions" && segs[3] === "ccedit")) return "meta";
  if (field === "variables") return "variables";
  return "raw";
}

```
with:
```ts
  if (field === "character_book") return "lorebook";
  if (META_FIELDS.has(field) || (field === "extensions" && segs[3] === "ccedit")) return "meta";
  if (field === "variables") return "variables";
  if (field === "scripts") return "scripts";
  return "raw";
}

```

In `apps/web/src/editor/EditorTabs.tsx` replace:
```tsx
import { LorebookTab } from "./lorebook/LorebookTab.tsx";
import { MetaTab } from "./MetaTab.tsx";
import { RawJsonTab } from "./RawJsonTab.tsx";
import { OriginalTab } from "./OriginalTab.tsx";
import { VariablesTab } from "./VariablesTab.tsx";

```
with:
```tsx
import { LorebookTab } from "./lorebook/LorebookTab.tsx";
import { MetaTab } from "./MetaTab.tsx";
import { RawJsonTab } from "./RawJsonTab.tsx";
import { ScriptsTab } from "./ScriptsTab.tsx";
import { OriginalTab } from "./OriginalTab.tsx";
import { VariablesTab } from "./VariablesTab.tsx";

```
then replace:
```tsx
  { tab: "character", label: "Character" },
  { tab: "greetings", label: "Greetings" },
  { tab: "lorebook", label: "Lorebook" },
  { tab: "variables", label: "Variables" },
  { tab: "meta", label: "Meta & rating" },
  { tab: "raw", label: "Raw JSON" },
```
with:
```tsx
  { tab: "character", label: "Character" },
  { tab: "greetings", label: "Greetings" },
  { tab: "lorebook", label: "Lorebook" },
  { tab: "scripts", label: "Scripts" },
  { tab: "variables", label: "Variables" },
  { tab: "meta", label: "Meta & rating" },
  { tab: "raw", label: "Raw JSON" },
```
then replace:
```tsx
  character: (id) => <CharacterTab id={id} />,
  greetings: (id) => <GreetingsTab id={id} />,
  lorebook: (id) => <LorebookTab id={id} />,
  variables: (id) => <VariablesTab id={id} />,
  meta: (id) => <MetaTab id={id} />,
  raw: (id) => <RawJsonTab id={id} />,
```
with:
```tsx
  character: (id) => <CharacterTab id={id} />,
  greetings: (id) => <GreetingsTab id={id} />,
  lorebook: (id) => <LorebookTab id={id} />,
  scripts: (id) => <ScriptsTab id={id} />,
  variables: (id) => <VariablesTab id={id} />,
  meta: (id) => <MetaTab id={id} />,
  raw: (id) => <RawJsonTab id={id} />,
```

- [ ] **Step 5: Run, expect PASS**

Run: `pnpm build:web && pnpm build:offline && pnpm vitest run apps/web/test/scripts.test.tsx apps/web/test/csp.test.ts apps/web/test/editor.test.tsx && pnpm typecheck`
Expected: 3 files, 34 tests pass; typecheck exits 0.

- [ ] **Step 6: Commit**

```bash
git add apps/web/src/editor/ScriptsTab.tsx apps/web/src/state/selection.ts apps/web/src/editor/EditorTabs.tsx apps/web/test/scripts.test.tsx apps/web/test/editor.test.tsx apps/web/test/csp.test.ts
git commit -m "Scripts tab with a Test panel per script"
```

### Task 10: Workspace asset binaries and the Assets tab

**Goal:** The workspace gains `addAsset`, `replaceAssetFile` and `removeAsset`. Each one is an undoable card edit plus a binary write, built so that no undo or redo can leave an asset pointing at nothing. The web app gains an Assets tab (§5.1) with a preview, the asset fields, add, replace, remove, reorder and "set as main icon", and a 512 MiB limit.

**How undo works for files (the design this task implements):**
- During a session no asset binary key is ever overwritten or deleted. Add writes the bytes under a new key `embeded://assets/<type>/<folder>/<name>.<ext>` (core `safePath`/`assetFolder`, `-2`, `-3`, … when taken), then adds the asset. Undo removes the asset and keeps the binary, so redo finds it again.
- Replace writes the new bytes under a NEW key and points the asset's `uri` at it. The old binary stays, so undo points the uri back at a file that still exists.
- Remove deletes the asset entry only. The binary stays, so undo restores a uri whose binary exists.
- The keys these three operations touch are recorded in `CardRecord.assetFiles`. An export (and `previewExport`) leaves out any such key that no asset refers to now, and lists it as a `loss` (step `write.released`). Files an imported archive held without an asset are not in `assetFiles`, so they are still written, as before. Reset and restore-replace swap in fresh binaries and a fresh record, which removes these files.
- The one file that is overwritten is the card's picture: an `icon` whose uri is `ccdefault:` (V4 §7.2). Replacing that file replaces the picture, and it must be a PNG, because PNG output and thumbnails read it as one. The undo step keeps the old and new picture bytes (`HistoryEntry.image`), and undo or redo writes them back. Every picture change bumps `summary.imageRev` (and sets `hasImage`), so thumbnails and the Assets preview reload exactly then. Set main icon only renames assets, so it does not change the picture.

**Files:**
- Modify: `packages/workspace/src/store.ts` (`Store.putBinary`), `packages/workspace/src/memory-store.ts`, `packages/workspace/src/idb-store.ts` (implement it)
- Modify: `packages/workspace/src/types.ts` (`CardRecord.assetFiles`), `packages/workspace/src/history.ts` (`HistoryEntry.image`)
- Create: `packages/workspace/src/asset-files.ts` (`ASSET_FILE_LIMIT`, `DEFAULT_ICON`, `assetsOf`, `assetKey`, `splitName`, `releasedFiles`, `releasedLosses`, `withoutReleased`, `withAssetFiles`)
- Modify: `packages/workspace/src/workspace.ts` (the three operations; undo/redo of picture steps; exports without released files; `previewExport` lists them)
- Modify: `packages/workspace/src/index.ts` (exports)
- Modify: `packages/workspace/test/flaky-store.ts` (`putBinary` fails while `failing`), `packages/workspace/test/store-contract.ts` (two `putBinary` tests)
- Create: `apps/web/src/editor/AssetsTab.tsx`
- Modify: `apps/web/src/state/selection.ts`, `apps/web/src/editor/EditorTabs.tsx` (tab `assets`, after Lorebook), `apps/web/src/styles/app.css` (asset rows)
- Modify: `apps/web/test/ExportDialog.test.tsx` (a removed asset's file is listed as a loss), `apps/web/test/editor.test.tsx` (tab list)
- Test: `packages/workspace/test/assets.test.ts`, `apps/web/test/assets-tab.test.tsx`

**Acceptance Criteria:**
- [ ] `Store.putBinary` writes or deletes one binary and leaves the record, the original and every other binary as they were (contract test on MemoryStore and IdbStore). It stores a copy.
- [ ] `addAsset` writes `embeded://assets/<type>/<folder>/<safe name>.<ext>` (unique against the card's binaries), appends `{ type, uri, name, ext }`, and is one undo step. Undo keeps the binary and redo restores the asset with it. A card without `assets` keeps V4 §7.1's default icon in front.
- [ ] A file over 512 MiB is refused before anything is written, in the workspace and in the tab (the tab checks `File.size` before reading). A failed binary write leaves the card unchanged. A lorebook has no assets. A read-only workspace rejects all three operations with `ReadOnlyWorkspaceError`.
- [ ] `replaceAssetFile` on an embedded asset writes a new key and points the uri at it. The old file stays, undo points back at it, and the file not referenced now is listed in `previewExport` and left out of the export.
- [ ] `replaceAssetFile` on the `ccdefault:` icon replaces the picture (PNG only; anything else is refused unchanged) and bumps `imageRev`. Undo and redo swap the picture back and bump it again. A card with no picture gets one, and undo removes it. If the picture write fails on undo, the step stays undoable.
- [ ] `removeAsset` removes the entry and keeps the binary. CHARX and JSON exports leave the file out, and `previewExport` lists it as a `write.released` loss. Undo brings everything back. A file the original CHARX held without an asset is still carried.
- [ ] The Assets tab shows each asset with a preview (blob URL from `workspace.binaries` or the picture; `data:` pictures as they are; web URLs never loaded) and its type, name, ext, uri, lang, variant_of, alt, rating, credit and licence. It also has Replace file…, Remove, Move up/down, Set as main icon (V4 §7.4: the old main gets a free `icon…` name, and variants follow), and Add a file… with a type for the new asset. The export dialog lists a removed asset's file as a loss before a V4 export.
- [ ] Read-only: every button, select, text input and file input is disabled or read-only.

**Verify:** `pnpm vitest run packages/workspace/test/assets.test.ts packages/workspace/test/memory-store.test.ts packages/workspace/test/idb-store.test.ts apps/web/test/assets-tab.test.tsx apps/web/test/ExportDialog.test.tsx apps/web/test/editor.test.tsx && pnpm typecheck` → 6 files, 85 tests pass; typecheck exits 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

In `packages/workspace/test/store-contract.ts` replace:
```ts
      expect(await store.getOriginal("a")).toEqual(card.original);
    });

    test("remove deletes everything of those ids only", async () => {
      const store = await make();
      await store.putCard(storedCard("a", { image: true, sha256: "aaa" }));
```
with:
```ts
      expect(await store.getOriginal("a")).toEqual(card.original);
    });

    test("putBinary writes or deletes one binary and touches nothing else", async () => {
      const store = await make();
      const card = storedCard("a", { image: true, assets: { "embeded://assets/other/images/x.png": new Uint8Array([5]) } });
      await store.putCard(card);
      await store.putBinary("a", "embeded://assets/icon/images/y.png", new Uint8Array([7]));
      await store.putBinary("a", "image", new Uint8Array([8]));
      expect(await store.getBinaries("a")).toEqual({
        image: new Uint8Array([8]),
        assets: { "embeded://assets/other/images/x.png": new Uint8Array([5]), "embeded://assets/icon/images/y.png": new Uint8Array([7]) },
      });
      expect(await store.getImage("a")).toEqual(new Uint8Array([8]));
      await store.putBinary("a", "embeded://assets/other/images/x.png", undefined);
      await store.putBinary("a", "image", undefined);
      expect(await store.getBinaries("a")).toEqual({ assets: { "embeded://assets/icon/images/y.png": new Uint8Array([7]) } });
      expect(await store.getRecord("a")).toEqual(card.record);
      expect(await store.getOriginal("a")).toEqual(card.original);
    });

    test("putBinary stores a copy", async () => {
      const store = await make();
      await store.putCard(storedCard("a"));
      const bytes = new Uint8Array([1]);
      await store.putBinary("a", "embeded://assets/other/other/z.bin", bytes);
      bytes[0] = 9;
      expect((await store.getBinaries("a")).assets["embeded://assets/other/other/z.bin"]).toEqual(new Uint8Array([1]));
    });

    test("remove deletes everything of those ids only", async () => {
      const store = await make();
      await store.putCard(storedCard("a", { image: true, sha256: "aaa" }));
```

In `packages/workspace/test/flaky-store.ts` replace:
```ts
    this.#check();
    return super.replaceCard(record, binaries);
  }
}
```
with:
```ts
    this.#check();
    return super.replaceCard(record, binaries);
  }

  override async putBinary(id: string, key: string, bytes: Uint8Array | undefined): Promise<void> {
    this.#check();
    return super.putBinary(id, key, bytes);
  }
}
```

`packages/workspace/test/assets.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import { getAt, type Json, type JsonObject } from "@ccedit/core";
import { Workspace, ReadOnlyWorkspaceError } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { ASSET_FILE_LIMIT } from "../src/asset-files.ts";
import { FlakyStore } from "./flaky-store.ts";
import { cardChunk, jsonFile, makePng, v3Card, v3Lorebook } from "./fixtures.ts";

const ICON = { type: "icon", uri: "ccdefault:", name: "main", ext: "png" };
const bytes = (...b: number[]) => new Uint8Array(b);

async function setup(store: MemoryStore = new MemoryStore()) {
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-23T12:00:00.000Z", autosaveMs: 10 });
  await ws.importFiles([
    jsonFile("kaylee.json", v3Card({ assets: [ICON] })),
    { name: "river.png", bytes: makePng([cardChunk("ccv3", v3Card({ name: "River", assets: [ICON] }))]) },
    jsonFile("world.json", v3Lorebook()),
    jsonFile("bare.json", { spec: "chara_card_v4", spec_version: "4.0", data: { name: "Bare", extensions: {} } }),
  ]);
  return { ws, store };
}

const at = async (ws: Workspace, id: string, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
const charxNames = async (ws: Workspace, id: string): Promise<string[]> => {
  const { files, failed } = await ws.exportCards([id], { format: "charx", target: "v4", provenance: false });
  expect(failed).toEqual([]);
  return Object.keys(unzipSync(files[0]!.bytes)).sort();
};

describe("addAsset", () => {
  test("the file becomes embeded://assets/<type>/<folder>/<name> and a new asset; undo keeps the binary for redo", async () => {
    const { ws, store } = await setup();
    await ws.addAsset("id-1", { name: "smile.png", bytes: bytes(1, 2), type: "emotion" });
    const uri = "embeded://assets/emotion/images/smile.png";
    expect(await at(ws, "id-1", "/data/assets")).toEqual([ICON, { type: "emotion", uri, name: "smile", ext: "png" }]);
    expect((await store.getBinaries("id-1")).assets[uri]).toEqual(bytes(1, 2));
    await ws.undo("id-1");
    expect(await at(ws, "id-1", "/data/assets")).toEqual([ICON]);
    expect((await store.getBinaries("id-1")).assets[uri]).toEqual(bytes(1, 2));
    await ws.redo("id-1");
    expect(await at(ws, "id-1", "/data/assets/1/uri")).toBe(uri);
  });

  test("names are made safe and unique; an extension-less file is 'unknown'", async () => {
    const { ws } = await setup();
    await ws.addAsset("id-1", { name: "My Pic!.PNG", bytes: bytes(1), type: "background" });
    await ws.addAsset("id-1", { name: "My Pic!.PNG", bytes: bytes(2), type: "background" });
    await ws.addAsset("id-1", { name: "notes", bytes: bytes(3), type: "x_mine" });
    const uris = ((await at(ws, "id-1", "/data/assets")) as JsonObject[]).map((a) => a.uri);
    expect(uris).toEqual(["ccdefault:", "embeded://assets/background/images/My_Pic_.png", "embeded://assets/background/images/My_Pic_-2.png",
      "embeded://assets/x_mine/other/notes.unknown"]);
    expect(await at(ws, "id-1", "/data/assets/3/ext")).toBe("unknown");
  });

  test("a card without assets keeps its default icon (V4 §7.1) when one is added", async () => {
    const { ws } = await setup();
    await ws.addAsset("id-4", { name: "bg.webp", bytes: bytes(1), type: "background" });
    expect(await at(ws, "id-4", "/data/assets")).toEqual([ICON, { type: "background", uri: "embeded://assets/background/images/bg.webp", name: "bg", ext: "webp" }]);
    await ws.undo("id-4");
    expect(await at(ws, "id-4", "/data/assets")).toBeUndefined();
  });

  test("removing the default icon of a card without a list writes an empty list", async () => {
    const { ws } = await setup();
    await ws.removeAsset("id-4", 0);
    expect(await at(ws, "id-4", "/data/assets")).toEqual([]);
    await ws.undo("id-4");
    expect(await at(ws, "id-4", "/data/assets")).toBeUndefined();
  });

  test("a file over 512 MiB is refused and the card is unchanged", async () => {
    const { ws } = await setup();
    const big = bytes(1);
    Object.defineProperty(big, "length", { get: () => ASSET_FILE_LIMIT + 1 });
    await expect(ws.addAsset("id-1", { name: "huge.mp4", bytes: big, type: "other" })).rejects.toThrow(/larger than 512 MiB/);
    expect(await at(ws, "id-1", "/data/assets")).toEqual([ICON]);
    expect(ws.canUndo("id-1")).toBe(false);
  });

  test("a failed binary write leaves the card unchanged", async () => {
    const store = new FlakyStore();
    const { ws } = await setup(store);
    store.failing = true;
    await expect(ws.addAsset("id-1", { name: "a.png", bytes: bytes(1), type: "icon" })).rejects.toThrow(/quota/);
    expect(await at(ws, "id-1", "/data/assets")).toEqual([ICON]);
    expect(ws.canUndo("id-1")).toBe(false);
  });

  test("lorebooks have no assets; a read-only workspace refuses", async () => {
    const { ws } = await setup();
    await expect(ws.addAsset("id-3", { name: "a.png", bytes: bytes(1), type: "icon" })).rejects.toThrow(/lorebook/);
    const store = new FlakyStore();
    const second = await setup(store);
    store.readOnly = true;
    await expect(second.ws.addAsset("id-1", { name: "a.png", bytes: bytes(1), type: "icon" })).rejects.toThrow(ReadOnlyWorkspaceError);
    await expect(second.ws.removeAsset("id-1", 0)).rejects.toThrow(ReadOnlyWorkspaceError);
    await expect(second.ws.replaceAssetFile("id-1", 0, makePng())).rejects.toThrow(ReadOnlyWorkspaceError);
  });
});

describe("removeAsset and exports", () => {
  test("the binary stays; exports leave it out and the preview lists it as a loss; undo brings it all back", async () => {
    const { ws, store } = await setup();
    await ws.addAsset("id-1", { name: "smile.png", bytes: bytes(1), type: "emotion" });
    const uri = "embeded://assets/emotion/images/smile.png";
    expect(await charxNames(ws, "id-1")).toContain("assets/emotion/images/smile.png");
    await ws.removeAsset("id-1", 1);
    expect(await at(ws, "id-1", "/data/assets")).toEqual([ICON]);
    expect((await store.getBinaries("id-1")).assets[uri]).toEqual(bytes(1));
    expect(await charxNames(ws, "id-1")).not.toContain("assets/emotion/images/smile.png");
    const preview = await ws.previewExport("id-1", { format: "charx", target: "v4" });
    expect(preview.map((c) => [c.step, c.kind, c.path])).toEqual([["write.released", "loss", uri]]);
    await ws.undo("id-1");
    expect(await ws.previewExport("id-1", { format: "charx", target: "v4" })).toEqual([]);
    expect(await charxNames(ws, "id-1")).toContain("assets/emotion/images/smile.png");
  });

  test("a JSON export of a removed asset's card does not carry the file", async () => {
    const { ws } = await setup();
    await ws.addAsset("id-1", { name: "smile.png", bytes: bytes(1), type: "emotion" });
    await ws.removeAsset("id-1", 1);
    const { files } = await ws.exportCards(["id-1"], { format: "json", target: "v4", provenance: false });
    expect(new TextDecoder().decode(files[0]!.bytes)).not.toContain("smile");
  });

  test("a file the original archive held without an asset is still carried (only the Assets tab's files are let go)", async () => {
    let n = 0;
    const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
    const charx = zipSync({ "card.json": strToU8(JSON.stringify(v3Card({ assets: [ICON] }))), "x_meta/notes.json": strToU8("{}") });
    await ws.importFiles([{ name: "k.charx", bytes: charx }]);
    await ws.addAsset("id-1", { name: "a.png", bytes: bytes(1), type: "other" });
    await ws.removeAsset("id-1", 1);
    const names = await charxNames(ws, "id-1");
    expect(names).toContain("x_meta/notes.json");
    expect(names).not.toContain("assets/other/images/a.png");
  });
});

describe("replaceAssetFile", () => {
  test("an embedded asset gets a new file under a new key; the old one stays for undo and is let go on export", async () => {
    const { ws, store } = await setup();
    await ws.addAsset("id-1", { name: "smile.png", bytes: bytes(1), type: "emotion" });
    await ws.replaceAssetFile("id-1", 1, bytes(2));
    const first = "embeded://assets/emotion/images/smile.png";
    const second = "embeded://assets/emotion/images/smile-2.png";
    expect(await at(ws, "id-1", "/data/assets/1/uri")).toBe(second);
    const all = (await store.getBinaries("id-1")).assets;
    expect([all[first], all[second]]).toEqual([bytes(1), bytes(2)]);
    expect((await ws.previewExport("id-1", { format: "json", target: "v4" })).map((c) => c.path)).toEqual([first]);
    await ws.undo("id-1");
    expect(await at(ws, "id-1", "/data/assets/1/uri")).toBe(first);
    expect((await ws.previewExport("id-1", { format: "json", target: "v4" })).map((c) => c.path)).toEqual([second]);
  });

  test("the picture icon (ccdefault:) replaces the picture: thumbnails reload, undo and redo swap it back", async () => {
    const { ws, store } = await setup();
    const old = (await store.getImage("id-2"))!;
    const rev = async () => (await ws.summaries()).find((s) => s.id === "id-2")!.imageRev ?? 0;
    const r0 = await rev();
    const fresh = makePng([cardChunk("tEXt-free", { x: 1 })]);
    await ws.replaceAssetFile("id-2", 0, fresh);
    expect(await store.getImage("id-2")).toEqual(fresh);
    expect(await at(ws, "id-2", "/data/assets/0")).toEqual(ICON);
    expect(await rev()).toBe(r0 + 1);
    await ws.undo("id-2");
    expect(await store.getImage("id-2")).toEqual(old);
    expect(await rev()).toBe(r0 + 2);
    await ws.redo("id-2");
    expect(await store.getImage("id-2")).toEqual(fresh);
    expect(await rev()).toBe(r0 + 3);
  });

  test("a card with no picture gets one; undo takes it away again", async () => {
    const { ws, store } = await setup();
    const has = async () => (await ws.summaries()).find((s) => s.id === "id-1")!.hasImage;
    expect(await has()).toBe(false);
    await ws.replaceAssetFile("id-1", 0, makePng());
    expect(await has()).toBe(true);
    await ws.undo("id-1");
    expect(await store.getImage("id-1")).toBeUndefined();
    expect(await has()).toBe(false);
  });

  test("the picture must be a PNG; a missing asset is an error", async () => {
    const { ws } = await setup();
    await expect(ws.replaceAssetFile("id-2", 0, bytes(0xff, 0xd8, 0xff))).rejects.toThrow(/must be a PNG/);
    await expect(ws.replaceAssetFile("id-2", 5, makePng())).rejects.toThrow(/no asset 6/);
    expect(ws.canUndo("id-2")).toBe(false);
  });

  test("a failed picture write on undo leaves the step undoable", async () => {
    const store = new FlakyStore();
    const { ws } = await setup(store);
    await ws.replaceAssetFile("id-2", 0, makePng());
    store.failing = true;
    await expect(ws.undo("id-2")).rejects.toThrow(/quota/);
    expect(ws.canUndo("id-2")).toBe(true);
    store.failing = false;
    expect(await ws.undo("id-2")).toBe(true);
  });
});
```

`apps/web/test/assets-tab.test.tsx`:
```tsx
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, textChunk, writeChunks, type Json, type JsonObject } from "@ccedit/core";
import { ASSET_FILE_LIMIT, type CardId, type Workspace } from "@ccedit/workspace";
import { AssetsTab, mainIconOps, moveAssetOps } from "../src/editor/AssetsTab.tsx";
import { tabForPath } from "../src/state/selection.ts";
import { encode, importCard, openWorkspace, renderReadOnly, renderWithWorkspace, v4Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
const ICON = { type: "icon", uri: "ccdefault:", name: "main", ext: "png" };

/** A 1×1 PNG (IDAT as a stored zlib block) with `extra` tEXt chunks; `card` goes in a ccv3 chunk. */
function png(card?: unknown, marker = 0): Uint8Array {
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
  const raw = [0, 255, marker & 255, 0, 255];
  let s1 = 1;
  let s2 = 0;
  for (const b of raw) { s1 = (s1 + b) % 65521; s2 = (s2 + s1) % 65521; }
  const idat = new Uint8Array([0x78, 0x01, 0x01, raw.length, 0, ~raw.length & 255, 0xff, ...raw, ...u32((s2 << 16) | s1)]);
  return writeChunks([
    { type: "IHDR", data: new Uint8Array([...u32(1), ...u32(1), 8, 6, 0, 0, 0]) },
    { type: "IDAT", data: idat },
    ...(card === undefined ? [] : [textChunk("ccv3", encode(card).toBase64())]),
    { type: "IEND", data: new Uint8Array() },
  ]);
}
const pngFile = (name: string, marker = 1) => new File([png(undefined, marker) as Uint8Array<ArrayBuffer>], name, { type: "image/png" });

let n = 0;
beforeEach(() => {
  vi.stubGlobal("URL", Object.assign(globalThis.URL, { createObjectURL: vi.fn(() => `blob:asset-${++n}`), revokeObjectURL: vi.fn() }));
});
afterEach(() => vi.unstubAllGlobals());

async function setup(assets: unknown[] = [ICON], asPng = true) {
  const workspace = await openWorkspace();
  const card = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Pic", assets } };
  const r = asPng
    ? await workspace.importFiles([{ name: "pic.png", bytes: png(card) }])
    : await workspace.importFiles([{ name: "pic.json", bytes: encode(card) }]);
  const id = r.imported[0]!;
  await renderWithWorkspace(workspace, <AssetsTab id={id} />);
  return { workspace, id, user: userEvent.setup() };
}

describe("asset ops", () => {
  test("set main icon renames the old main and moves its variants along", () => {
    const card: JsonObject = { data: { assets: [
      { type: "icon", uri: "a", name: "main", ext: "png" },
      { type: "icon", uri: "b", name: "alt", ext: "png" },
      { type: "icon", uri: "c", name: "main-en", ext: "png", lang: "en", variant_of: "main" },
      { type: "icon", uri: "d", name: "alt-en", ext: "png", lang: "en", variant_of: "alt" },
      { type: "background", uri: "e", name: "main", ext: "png" },
    ] } };
    const ops = mainIconOps(card, 1);
    const next = (ops[0] as { value: JsonObject[] }).value;
    expect(next.map((a) => [a.name, a.variant_of])).toEqual([["icon", undefined], ["main", undefined], ["main-en", "icon"], ["alt-en", "main"], ["main", undefined]]);
    expect(mainIconOps(card, 4)).toEqual([]);
    expect(mainIconOps(card, 2)).toEqual([]);
    expect(moveAssetOps(card, 0, 9)).toEqual([]);
    expect(tabForPath("card", "/data/assets/2/alt")).toBe("assets");
  });
});

describe("Assets tab", () => {
  test("shows each asset with a preview; the picture icon is the main icon", async () => {
    await setup([ICON, { type: "background", uri: "https://x.test/bg.png", name: "bg", ext: "png" }]);
    const icon = await screen.findByRole("group", { name: "main (icon)" });
    await waitFor(() => expect(within(icon).getByRole("img").getAttribute("src")).toMatch(/^blob:asset-/));
    expect(within(icon).getByText("Main icon")).toBeTruthy();
    const bg = screen.getByRole("group", { name: "bg (background)" });
    expect(within(bg).getByText("A file on the web (not loaded)")).toBeTruthy();
    expect(document.querySelector('[data-path="/data/assets/1/alt"]')).not.toBeNull();
  });

  test("Add a file: an embedded asset of the chosen type, undoable", async () => {
    const { workspace, id, user } = await setup();
    await user.selectOptions(await screen.findByLabelText("Type of the new asset"), "emotion");
    await user.upload(screen.getByLabelText("Add a file as an asset"), pngFile("Happy face.png"));
    await waitFor(async () => expect(await at(workspace, id, "/data/assets/1")).toEqual(
      { type: "emotion", uri: "embeded://assets/emotion/images/Happy_face.png", name: "Happy face", ext: "png" }));
    const row = await screen.findByRole("group", { name: "Happy face (emotion)" });
    await waitFor(() => expect(within(row).getByRole("img")).toBeTruthy());
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/assets")).toEqual([ICON]);
  });

  test("a file over 512 MiB is refused before it is read", async () => {
    const { workspace, id, user } = await setup();
    const spy = vi.spyOn(workspace, "addAsset");
    const big = pngFile("huge.png");
    Object.defineProperty(big, "size", { value: ASSET_FILE_LIMIT + 1 });
    const read = vi.spyOn(big, "arrayBuffer");
    await user.upload(await screen.findByLabelText("Add a file as an asset"), big);
    expect((await screen.findByRole("alert")).textContent).toMatch(/huge\.png is larger than 512 MiB/);
    expect(spy).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
    expect(await at(workspace, id, "/data/assets")).toEqual([ICON]);
  });

  test("replacing the picture icon's file reloads its preview (imageRev); a non-PNG is refused", async () => {
    const { workspace, id, user } = await setup();
    const icon = await screen.findByRole("group", { name: "main (icon)" });
    await waitFor(() => expect(within(icon).getByRole("img")).toBeTruthy());
    const before = within(icon).getByRole("img").getAttribute("src");
    await user.upload(within(icon).getByLabelText("Replace the file of main"), pngFile("new.png", 7));
    await waitFor(() => expect(within(screen.getByRole("group", { name: "main (icon)" })).getByRole("img").getAttribute("src")).not.toBe(before));
    expect(workspace.canUndo(id)).toBe(true);
    await user.upload(within(screen.getByRole("group", { name: "main (icon)" })).getByLabelText("Replace the file of main"),
      new File([new Uint8Array([0xff, 0xd8, 0xff])], "photo.jpg", { type: "image/jpeg" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/must be a PNG/);
  });

  test("replace an embedded file, edit fields, set main icon, move, remove", async () => {
    const { workspace, id, user } = await setup([ICON], false);
    await user.selectOptions(await screen.findByLabelText("Type of the new asset"), "icon");
    await user.upload(screen.getByLabelText("Add a file as an asset"), pngFile("second.png"));
    const second = await screen.findByRole("group", { name: "second (icon)" });
    await user.upload(within(second).getByLabelText("Replace the file of second"), pngFile("again.png", 3));
    await waitFor(async () => expect(await at(workspace, id, "/data/assets/1/uri")).toBe("embeded://assets/icon/images/second-2.png"));
    await user.type(within(second).getByRole("textbox", { name: "Alt text" }), "A second look");
    await user.selectOptions(within(second).getByLabelText("Rating"), "mature");
    await waitFor(async () => expect(await at(workspace, id, "/data/assets/1/rating")).toBe("mature"));
    expect(await at(workspace, id, "/data/assets/1/alt")).toBe("A second look");
    await user.click(within(screen.getByRole("group", { name: "second (icon)" })).getByRole("button", { name: "Set as main icon" }));
    await waitFor(async () => expect(((await at(workspace, id, "/data/assets")) as JsonObject[]).map((a) => a.name)).toEqual(["icon", "main"]));
    await user.click(within(await screen.findByRole("group", { name: "icon (icon)" })).getByRole("button", { name: "Move down" }));
    await waitFor(async () => expect(((await at(workspace, id, "/data/assets")) as JsonObject[]).map((a) => a.name)).toEqual(["main", "icon"]));
    await user.click(within(await screen.findByRole("group", { name: "icon (icon)" })).getByRole("button", { name: "Remove" }));
    await waitFor(async () => expect(((await at(workspace, id, "/data/assets")) as JsonObject[]).map((a) => a.name)).toEqual(["main"]));
    // The replaced file is let go: the export leaves it out and says so.
    const preview = await workspace.previewExport(id, { format: "charx", target: "v4" });
    expect(preview.map((c) => [c.kind, c.path])).toEqual([["loss", "embeded://assets/icon/images/second.png"]]);
  });

  test("a card without an assets list shows the default icon; editing it writes the list", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(), "vee.json");
    await renderWithWorkspace(workspace, <AssetsTab id={id} />);
    expect(await screen.findByText(/no assets list, which means the default icon/)).toBeTruthy();
    const user = userEvent.setup();
    await user.type(within(screen.getByRole("group", { name: "main (icon)" })).getByRole("textbox", { name: "Alt text" }), "Me{Enter}");
    await user.click(screen.getByLabelText("Type of the new asset"));
    await waitFor(async () => expect(await at(workspace, id, "/data/assets")).toEqual([{ ...ICON, alt: "Me" }]));
  });

  test("read-only: every control is disabled", async () => {
    const workspace = await openWorkspace();
    const r = await workspace.importFiles([{ name: "pic.png", bytes: png({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "Pic", assets: [ICON, { ...ICON, name: "two" }] } }) }]);
    await renderReadOnly(workspace, <AssetsTab id={r.imported[0]!} />);
    await screen.findByRole("group", { name: "main (icon)" });
    for (const b of screen.getAllByRole("button")) expect((b as HTMLButtonElement).disabled).toBe(true);
    for (const s of screen.getAllByRole("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
    for (const t of screen.getAllByRole("textbox")) expect((t as HTMLInputElement).readOnly).toBe(true);
    for (const f of document.querySelectorAll<HTMLInputElement>('input[type="file"]')) expect(f.disabled).toBe(true);
  });
});
```

In `apps/web/test/ExportDialog.test.tsx` replace:
```tsx
    if (before.length === 0) expect(await within(changes).findByText("Nothing changes.")).toBeTruthy();
    else await waitFor(() => expect(within(changes).getAllByRole("listitem")).toHaveLength(before.length));
  });
});
```
with:
```tsx
    if (before.length === 0) expect(await within(changes).findByText("Nothing changes.")).toBeTruthy();
    else await waitFor(() => expect(within(changes).getAllByRole("listitem")).toHaveLength(before.length));
  });

  test("a removed asset's file is listed as a loss before a V4 export too", async () => {
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await ws.addAsset(ids[0]!, { name: "smile.png", bytes: new Uint8Array([1]), type: "emotion" });
    await ws.removeAsset(ids[0]!, (((await ws.card(ids[0]!))!.card.data as { assets: unknown[] }).assets.length) - 1);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    const changes = await within(dialog).findByRole("region", { name: "Changes for Minimal" });
    expect(within(changes).getByText("embeded://assets/emotion/images/smile.png").closest("li")!.textContent).toMatch(/^Loss/);
  });
});

```

In `apps/web/test/editor.test.tsx` replace:
```tsx
  });
});

const EXPECTED_TABS = ["Character", "Greetings", "Lorebook", "Scripts", "Variables", "Meta & rating", "Raw JSON", "Original"];
```
with:
```tsx
  });
});

const EXPECTED_TABS = ["Character", "Greetings", "Lorebook", "Assets", "Scripts", "Variables", "Meta & rating", "Raw JSON", "Original"];
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run packages/workspace/test/assets.test.ts packages/workspace/test/memory-store.test.ts packages/workspace/test/idb-store.test.ts apps/web/test/assets-tab.test.tsx apps/web/test/ExportDialog.test.tsx apps/web/test/editor.test.tsx`
Expected: FAIL. `Failed to resolve import "../src/asset-files.ts"` (assets.test.ts) and `"../src/editor/AssetsTab.tsx"`. The store contract tests fail with `store.putBinary is not a function`, the ExportDialog loss test with `ws.addAsset is not a function`, and the tab-list test fails.

- [ ] **Step 3: One binary at a time in the stores**

In `packages/workspace/src/store.ts` replace:
```ts
 *   and an existing card under that id stays intact.
 * - putRecord writes only the card record (the autosave path).
 * - replaceCard writes the record and replaces all binaries in one transaction; the original is not touched.
 * - remove deletes record, original and binaries of each id; unknown ids are ignored.
 */
export interface Store {
```
with:
```ts
 *   and an existing card under that id stays intact.
 * - putRecord writes only the card record (the autosave path).
 * - replaceCard writes the record and replaces all binaries in one transaction; the original is not touched.
 * - putBinary writes one binary of a card (IMAGE_KEY for the picture), or deletes it when `bytes` is undefined; the
 *   record, the original and the other binaries are not touched (the Assets tab's writes).
 * - remove deletes record, original and binaries of each id; unknown ids are ignored.
 */
export interface Store {
```
then replace:
```ts
  putCard(card: StoredCard): Promise<void>;
  putRecord(record: CardRecord): Promise<void>;
  replaceCard(record: CardRecord, binaries: Binaries): Promise<void>;
  remove(ids: CardId[]): Promise<void>;
  usage(): Promise<{ used: number; quota: number } | undefined>;
}
```
with:
```ts
  putCard(card: StoredCard): Promise<void>;
  putRecord(record: CardRecord): Promise<void>;
  replaceCard(record: CardRecord, binaries: Binaries): Promise<void>;
  putBinary(id: CardId, key: string, bytes: Uint8Array | undefined): Promise<void>;
  remove(ids: CardId[]): Promise<void>;
  usage(): Promise<{ used: number; quota: number } | undefined>;
}
```

In `packages/workspace/src/memory-store.ts` replace:
```ts
    this.#binaries.set(record.id, new Map(binaryEntries(copy.binaries)));
  }

  async remove(ids: CardId[]): Promise<void> {
    for (const id of ids) {
      this.#records.delete(id);
```
with:
```ts
    this.#binaries.set(record.id, new Map(binaryEntries(copy.binaries)));
  }

  async putBinary(id: CardId, key: string, bytes: Uint8Array | undefined): Promise<void> {
    const copy = bytes && structuredClone(bytes);
    const map = this.#binaries.get(id) ?? new Map<string, Uint8Array>();
    if (copy) map.set(key, copy);
    else map.delete(key);
    this.#binaries.set(id, map);
  }

  async remove(ids: CardId[]): Promise<void> {
    for (const id of ids) {
      this.#records.delete(id);
```

In `packages/workspace/src/idb-store.ts` replace:
```ts
    });
  }

  async remove(ids: CardId[]): Promise<void> {
    await this.#write(async (tx) => {
      for (const id of ids) {
```
with:
```ts
    });
  }

  async putBinary(id: CardId, key: string, bytes: Uint8Array | undefined): Promise<void> {
    await this.#write(async (tx) => {
      const store = tx.objectStore("binaries");
      if (bytes) await store.put({ cardId: id, key, bytes });
      else await store.delete([id, key]);
    });
  }

  async remove(ids: CardId[]): Promise<void> {
    await this.#write(async (tx) => {
      for (const id of ids) {
```

- [ ] **Step 4: The record and history fields**

In `packages/workspace/src/types.ts` replace:
```ts
  card: JsonObject;
  upgrade?: UpgradeSidecar;
  summary: CardSummary;
}

export interface StoredCard {
```
with:
```ts
  card: JsonObject;
  upgrade?: UpgradeSidecar;
  summary: CardSummary;
  /** Binary keys the Assets tab wrote or let go of (added, replaced, removed). One that no asset of the card refers to
   * stays in the workspace (so undo can bring its asset back) but is left out of exports, as a listed loss. */
  assetFiles?: string[];
}

export interface StoredCard {
```

In `packages/workspace/src/history.ts` replace:
```ts
  inverse: PatchOp[];
  label: string;
  decisions: DecisionStep[];
}

export const HISTORY_CAP = 500;
```
with:
```ts
  inverse: PatchOp[];
  label: string;
  decisions: DecisionStep[];
  /** The card's picture before and after this step (replacing the main icon's file when it is the picture,
   * `ccdefault:`), so undo and redo put it back; undefined means no picture. */
  image?: { before: Uint8Array | undefined; after: Uint8Array | undefined };
}

export const HISTORY_CAP = 500;
```

- [ ] **Step 5: Asset file helpers**

`packages/workspace/src/asset-files.ts`:
```ts
import { assetFolder, isObject, listed, Recorder, safePath, type Binaries, type Change, type JsonObject } from "@ccedit/core";
import type { CardRecord } from "./types.ts";

/** The largest asset file the Assets tab takes (the limit the core reader has for a whole archive, §4.4). */
export const ASSET_FILE_LIMIT = 512 * 1024 * 1024;

const EMBEDDED = "embeded://";

/** V4 §7.1: what an absent `assets` means. */
export const DEFAULT_ICON: JsonObject = { type: "icon", uri: "ccdefault:", name: "main", ext: "png" };

/** The card's assets (an item that isn't an object reads as an empty one); an absent list reads as V4 §7.1's
 * default icon. */
export const assetsOf = (card: JsonObject): JsonObject[] => {
  const data = isObject(card.data) ? card.data : {};
  if (!Array.isArray(data.assets)) return [{ ...DEFAULT_ICON }];
  return listed(data.assets).map((a) => (isObject(a) ? a : {}));
};

/** The URIs the card's assets refer to. */
export const referenced = (card: JsonObject): Set<string> =>
  new Set(assetsOf(card).map((a) => a.uri).filter((u): u is string => typeof u === "string"));

/** A file name split into a safe base and a lowercase extension ("unknown" when there is none, V4 §7.7). */
export function splitName(fileName: string): { base: string; ext: string } {
  const bare = fileName.slice(fileName.lastIndexOf("/") + 1);
  const dot = bare.lastIndexOf(".");
  const rawExt = dot > 0 ? bare.slice(dot + 1).toLowerCase() : "";
  const ext = /^[a-z0-9]+$/.test(rawExt) ? rawExt : "unknown";
  const base = dot > 0 ? bare.slice(0, dot) : bare;
  return { base: base.trim() || "asset", ext };
}

/** `embeded://assets/<type>/<folder>/<name>.<ext>` (§4.3, as the lift names files), made safe with core safePath and
 * made unique against `taken` with -2, -3, … before the extension. */
export function assetKey(type: string, base: string, ext: string, taken: ReadonlySet<string>): string {
  const folder = assetFolder(ext);
  const name = safePath(`${base}.${ext}`).replace(/\//g, "_") || `asset.${ext}`;
  const wanted = `${EMBEDDED}assets/${safePath(type).replace(/\//g, "_") || "other"}/${folder}/${name}`;
  if (!taken.has(wanted)) return wanted;
  const dot = wanted.lastIndexOf(".");
  const cut = dot > wanted.lastIndexOf("/") + 1 ? dot : wanted.length;
  for (let n = 2; ; n++) {
    const candidate = `${wanted.slice(0, cut)}-${n}${wanted.slice(cut)}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** Keys of `record.assetFiles` that no asset refers to now: let go of by the Assets tab. */
export function releasedFiles(record: CardRecord): string[] {
  const files = Array.isArray(record.assetFiles) ? record.assetFiles.filter((k): k is string => typeof k === "string") : [];
  const used = referenced(record.card);
  return [...new Set(files)].filter((k) => !used.has(k));
}

/** The loss an export records for each released file (it isn't written; the workspace still has it). */
export function releasedLosses(record: CardRecord): Change[] {
  const rec = new Recorder();
  for (const key of releasedFiles(record)) {
    rec.add({ step: "write.released", kind: "loss", path: key, before: key, after: undefined, specRef: "phase 3 §5.1",
      message: `The file ${key} belongs to an asset that was removed or replaced in the editor, so the export leaves it out. Undo in the editor brings the asset back.` });
  }
  return rec.changes;
}

/** `binaries` without the released files: what an export writes. */
export function withoutReleased(record: CardRecord, binaries: Binaries): Binaries {
  const released = new Set(releasedFiles(record));
  return { ...binaries, assets: Object.fromEntries(Object.entries(binaries.assets).filter(([k]) => !released.has(k))) };
}

/** `record.assetFiles` with `keys` added. */
export const withAssetFiles = (record: CardRecord, ...keys: (string | undefined)[]): string[] =>
  [...new Set([...(record.assetFiles ?? []), ...keys.filter((k): k is string => k !== undefined && k.startsWith(EMBEDDED))])];
```

- [ ] **Step 6: The workspace operations**

In `packages/workspace/src/workspace.ts` replace:
```ts
import { applyPatch, diff, liftFile, ReadError, v4AsV3, type Binaries, type Change, type DiffEntry, type Json, type JsonObject, type OutputFormat, type PatchOp, type Target } from "@ccedit/core";
import { Autosave } from "./autosave.ts";
import { backupZip, readBackup, withId } from "./backup.ts";
import { decisionsFileOf, encodeDecisions } from "./decisions.ts";
```
with:
```ts
import { applyPatch, diff, isPng, liftFile, pointer, ReadError, v4AsV3, type Binaries, type Change, type DiffEntry, type Json, type JsonObject, type OutputFormat, type PatchOp, type Target } from "@ccedit/core";
import { ASSET_FILE_LIMIT, assetKey, assetsOf, releasedLosses, splitName, withAssetFiles, withoutReleased } from "./asset-files.ts";
import { Autosave } from "./autosave.ts";
import { backupZip, readBackup, withId } from "./backup.ts";
import { decisionsFileOf, encodeDecisions } from "./decisions.ts";
```
then replace:
```ts
import { openStore } from "./open.ts";
import { liftOriginal, originalOf, recordOf, takeOps } from "./original-ops.ts";
import { decisionStep, editOps, judgementOf, pendingInStep, rejectOps, requirePending } from "./review.ts";
import type { Store } from "./store.ts";
import { summarize } from "./summary.ts";
import type { CardId, CardRecord, CardSummary, Decision, OriginalRecord, SaveState, StorageMode, StoredCard, UpgradeSidecar } from "./types.ts";

```
with:
```ts
import { openStore } from "./open.ts";
import { liftOriginal, originalOf, recordOf, takeOps } from "./original-ops.ts";
import { decisionStep, editOps, judgementOf, pendingInStep, rejectOps, requirePending } from "./review.ts";
import { IMAGE_KEY, type Store } from "./store.ts";
import { summarize } from "./summary.ts";
import type { CardId, CardRecord, CardSummary, Decision, OriginalRecord, SaveState, StorageMode, StoredCard, UpgradeSidecar } from "./types.ts";

```
then replace:
```ts
    const w = this.#open.get(id);
    const entry = w?.history.undo();
    if (!w || !entry) return false;
    const sidecar = w.record.upgrade && withDecisionStates(w.record.upgrade, entry.decisions, "before");
    this.#change(id, w, applyPatch(w.record.card, entry.inverse), sidecar);
    return true;
  }

```
with:
```ts
    const w = this.#open.get(id);
    const entry = w?.history.undo();
    if (!w || !entry) return false;
    if (entry.image) {
      // The picture goes back first; if that write fails, the step stays undoable and the card is unchanged.
      try {
        await this.#store.putBinary(id, IMAGE_KEY, entry.image.before);
      } catch (e) {
        w.history.redo();
        throw e;
      }
    }
    const sidecar = w.record.upgrade && withDecisionStates(w.record.upgrade, entry.decisions, "before");
    this.#change(id, w, applyPatch(w.record.card, entry.inverse), sidecar);
    if (entry.image) this.#pictureChanged(id, w, entry.image.before !== undefined);
    return true;
  }

```
then replace:
```ts
    const w = this.#open.get(id);
    const entry = w?.history.redo();
    if (!w || !entry) return false;
    const sidecar = w.record.upgrade && withDecisionStates(w.record.upgrade, entry.decisions, "after");
    this.#change(id, w, applyPatch(w.record.card, entry.ops), sidecar);
    return true;
  }

  canUndo(id: CardId): boolean {
    return this.#open.get(id)?.history.canUndo ?? false;
  }
```
with:
```ts
    const w = this.#open.get(id);
    const entry = w?.history.redo();
    if (!w || !entry) return false;
    if (entry.image) {
      try {
        await this.#store.putBinary(id, IMAGE_KEY, entry.image.after);
      } catch (e) {
        w.history.undo();
        throw e;
      }
    }
    const sidecar = w.record.upgrade && withDecisionStates(w.record.upgrade, entry.decisions, "after");
    this.#change(id, w, applyPatch(w.record.card, entry.ops), sidecar);
    if (entry.image) this.#pictureChanged(id, w, entry.image.after !== undefined);
    return true;
  }

  /** The picture was written: thumbnails reload it (imageRev) and the list knows whether there is one. */
  #pictureChanged(id: CardId, w: Working, hasImage: boolean): void {
    const imageRev = this.#nextImageRev(id);
    w.record = { ...w.record, summary: { ...w.record.summary, hasImage, imageRev } };
    this.#summaries.set(id, w.record.summary);
    this.#events.emit({ type: "listChanged" });
  }

  /** The working copy of a card (not a lorebook) and its asset `index` (an absent list reads as V4 §7.1's default
   * icon); throws when either is missing. */
  async #asset(id: CardId, index: number): Promise<{ w: Working; asset: JsonObject }> {
    const w = await this.#require(id);
    if (w.record.kind !== "card") throw new Error("A lorebook has no assets.");
    const asset = assetsOf(w.record.card)[index];
    if (!asset) throw new Error(`The card has no asset ${index + 1}.`);
    return { w, asset };
  }

  #fits(name: string, bytes: Uint8Array): void {
    if (bytes.length > ASSET_FILE_LIMIT) throw new Error(`${name} is larger than 512 MiB, so it wasn't added. The card is unchanged.`);
  }

  /** Write a new binary for card `id`; resolves false (and leaves nothing) when the card was removed meanwhile. */
  async #writeFile(id: CardId, key: string, bytes: Uint8Array): Promise<boolean> {
    const generation = this.#removals.get(id) ?? 0;
    await this.#store.putBinary(id, key, bytes);
    if ((this.#removals.get(id) ?? 0) === generation) return true;
    await this.#store.putBinary(id, key, undefined);
    return false;
  }

  /**
   * Add a file as a new asset (phase 3 §5.1): its bytes become the binary `embeded://assets/<type>/<folder>/<name>`
   * (core safePath and assetFolder, unique among the card's binaries), and an asset of `file.type` (the V4 asset
   * type: "icon", "background", "emotion", …) named after the file is appended, as one undoable edit. Undo removes
   * the asset; the binary stays, so redo finds it. Files over 512 MiB are refused and the card is unchanged.
   */
  async addAsset(id: CardId, file: { name: string; bytes: Uint8Array; type: string }): Promise<void> {
    this.#writable();
    this.#fits(file.name, file.bytes);
    const w = await this.#require(id);
    if (w.record.kind !== "card") throw new Error("A lorebook has no assets.");
    const { base, ext } = splitName(file.name);
    const taken = new Set([...Object.keys((await this.#store.getBinaries(id)).assets), ...(w.record.assetFiles ?? [])]);
    const key = assetKey(file.type, base, ext, taken);
    if (!(await this.#writeFile(id, key, structuredClone(file.bytes)))) return;
    // Built after the awaits: an edit made meanwhile is part of the card the asset is added to.
    const cur = await this.#require(id);
    const card = cur.record.card;
    const asset: JsonObject = { type: file.type, uri: key, name: base, ext };
    const data = card.data;
    const list = data && typeof data === "object" && !Array.isArray(data) ? data.assets : undefined;
    const ops: PatchOp[] = Array.isArray(list)
      ? [{ op: "add", path: pointer("data", "assets", list.length), value: asset }]
      : [{ op: "add", path: pointer("data", "assets"), value: [...assetsOf(card), asset] }];
    const { doc, inverse } = applyWithInverse(card, ops);
    cur.record = { ...cur.record, assetFiles: withAssetFiles(cur.record, key) };
    this.#change(id, cur, doc, cur.record.upgrade, { ops, inverse, label: `Add asset ${base}`, decisions: [] });
  }

  /**
   * Replace the file of asset `index`, as one undoable edit. Its bytes go to a NEW binary key and the asset's uri
   * points there, so undo points it back at the old file, which is never overwritten. The one exception is an icon
   * whose uri is `ccdefault:` (the card's picture, V4 §7.2): the picture itself is replaced (it must be a PNG), its
   * old bytes are kept in the undo step, and the thumbnail reloads (imageRev).
   */
  async replaceAssetFile(id: CardId, index: number, bytes: Uint8Array): Promise<void> {
    this.#writable();
    this.#fits(`The file for asset ${index + 1}`, bytes);
    const mine = structuredClone(bytes);
    const { w, asset } = await this.#asset(id, index);
    const name = typeof asset.name === "string" ? asset.name : "";
    if (asset.uri === "ccdefault:" && asset.type === "icon") {
      if (!isPng(mine)) throw new Error("This icon is the card's picture, which must be a PNG file. The card is unchanged.");
      const before = await this.#store.getImage(id);
      await this.#store.putBinary(id, IMAGE_KEY, mine);
      this.#change(id, w, w.record.card, w.record.upgrade, { ops: [], inverse: [], label: `Replace picture of ${name || "the main icon"}`, decisions: [], image: { before, after: mine } });
      this.#pictureChanged(id, w, true);
      return;
    }
    const old = typeof asset.uri === "string" ? asset.uri : undefined;
    const fromUri = old?.startsWith("embeded://") ? splitName(old) : undefined;
    const ext = typeof asset.ext === "string" && /^[a-z0-9]+$/.test(asset.ext) ? asset.ext : (fromUri?.ext ?? "unknown");
    const base = fromUri?.base ?? (name || "asset");
    const taken = new Set([...Object.keys((await this.#store.getBinaries(id)).assets), ...(w.record.assetFiles ?? [])]);
    const key = assetKey(typeof asset.type === "string" ? asset.type : "other", base, ext, taken);
    if (!(await this.#writeFile(id, key, mine))) return;
    // The asset may have moved or changed while the file was written: then nothing points at the new file.
    const cur = await this.#asset(id, index);
    cur.w.record = { ...cur.w.record, assetFiles: withAssetFiles(cur.w.record, old, key) };
    if (cur.asset.uri !== asset.uri) throw new Error(`Asset ${index + 1} changed while its file was written; nothing was replaced. Try again.`);
    const ops: PatchOp[] = [{ op: "add", path: pointer("data", "assets", index, "uri"), value: key }];
    const { doc, inverse } = applyWithInverse(cur.w.record.card, ops);
    this.#change(id, cur.w, doc, cur.w.record.upgrade, { ops, inverse, label: `Replace file of ${name || `asset ${index + 1}`}`, decisions: [] });
  }

  /** Remove asset `index` from the card, as one undoable edit. Its binary stays in the workspace (undo brings the asset
   * back with it); exports leave it out and list it as a loss. */
  async removeAsset(id: CardId, index: number): Promise<void> {
    this.#writable();
    const { w, asset } = await this.#asset(id, index);
    const data = w.record.card.data;
    const ops: PatchOp[] = data && typeof data === "object" && !Array.isArray(data) && Array.isArray(data.assets)
      ? [{ op: "remove", path: pointer("data", "assets", index) }]
      : [{ op: "add", path: pointer("data", "assets"), value: assetsOf(w.record.card).filter((_, i) => i !== index) }];
    const { doc, inverse } = applyWithInverse(w.record.card, ops);
    w.record = { ...w.record, assetFiles: withAssetFiles(w.record, typeof asset.uri === "string" ? asset.uri : undefined) };
    const name = typeof asset.name === "string" && asset.name ? asset.name : `asset ${index + 1}`;
    this.#change(id, w, doc, w.record.upgrade, { ops, inverse, label: `Remove ${name}`, decisions: [] });
  }

  canUndo(id: CardId): boolean {
    return this.#open.get(id)?.history.canUndo ?? false;
  }
```
then replace:
```ts
        missing.push({ id, name: w?.record.summary.name ?? id, reason: "The card is no longer in the workspace." });
        continue;
      }
      items.push({ id, name: w.record.summary.name || original.fileName, kind: w.record.kind, card: w.record.card, binaries: await this.#store.getBinaries(id), original });
    }
    const result = exportCards(items, ids.length, options);
    return { files: result.files, failed: [...missing, ...result.failed] };
  }

  /**
   * The down-conversion changes (info and loss) an export of this card in `options` would record, from the working
   * copy; no bytes are written. Target "v4" (and a lorebook's "v4+v31", written as V4) has none.
   */
  async previewExport(id: CardId, options: { format: OutputFormat; target: Target; v4Only?: "keep" | "drop" }): Promise<Change[]> {
    const w = await this.#require(id);
    const { target } = itemOutput(w.record.kind, options.format, options.target);
    if (target === "v4") return [];
    return v4AsV3(w.record.card, w.record.kind, options.v4Only ? { v4Only: options.v4Only } : {}).changes;
  }

  /** Every card (working copy, original, binaries) as one zip (spec §4.4). */
```
with:
```ts
        missing.push({ id, name: w?.record.summary.name ?? id, reason: "The card is no longer in the workspace." });
        continue;
      }
      const binaries = withoutReleased(w.record, await this.#store.getBinaries(id));
      items.push({ id, name: w.record.summary.name || original.fileName, kind: w.record.kind, card: w.record.card, binaries, original });
    }
    const result = exportCards(items, ids.length, options);
    return { files: result.files, failed: [...missing, ...result.failed] };
  }

  /**
   * What an export of this card in `options` would record beyond the V4 write, from the working copy; no bytes are
   * written: the files of removed or replaced assets it leaves out (loss), then the down-conversion changes (info and
   * loss; none for target "v4", nor for a lorebook's "v4+v31", written as V4).
   */
  async previewExport(id: CardId, options: { format: OutputFormat; target: Target; v4Only?: "keep" | "drop" }): Promise<Change[]> {
    const w = await this.#require(id);
    const released = releasedLosses(w.record);
    const { target } = itemOutput(w.record.kind, options.format, options.target);
    if (target === "v4") return released;
    return [...released, ...v4AsV3(w.record.card, w.record.kind, options.v4Only ? { v4Only: options.v4Only } : {}).changes];
  }

  /** Every card (working copy, original, binaries) as one zip (spec §4.4). */
```

In `packages/workspace/src/index.ts` replace:
```ts
export { IdbStore, ReadOnlyStoreError, StoreClosedError, copyForward, MIGRATIONS, SCHEMA_VERSION, DB_NAME, type Migration, type IdbStoreOptions } from "./idb-store.ts";
export { openStore, requestPersist, PROBE_DB, type OpenStoreOptions } from "./open.ts";
export { summarize } from "./summary.ts";
export { Emitter } from "./events.ts";
export { History, HISTORY_CAP, applyWithInverse, type HistoryEntry, type DecisionStep, type DecisionState } from "./history.ts";
export { Autosave, type Timers } from "./autosave.ts";
```
with:
```ts
export { IdbStore, ReadOnlyStoreError, StoreClosedError, copyForward, MIGRATIONS, SCHEMA_VERSION, DB_NAME, type Migration, type IdbStoreOptions } from "./idb-store.ts";
export { openStore, requestPersist, PROBE_DB, type OpenStoreOptions } from "./open.ts";
export { summarize } from "./summary.ts";
export { ASSET_FILE_LIMIT, DEFAULT_ICON, assetsOf, releasedFiles } from "./asset-files.ts";
export { Emitter } from "./events.ts";
export { History, HISTORY_CAP, applyWithInverse, type HistoryEntry, type DecisionStep, type DecisionState } from "./history.ts";
export { Autosave, type Timers } from "./autosave.ts";
```

- [ ] **Step 7: Run the workspace tests, expect PASS**

Run: `pnpm vitest run packages/workspace`
Expected: every workspace test passes (assets, store contract on both stores, purity).

- [ ] **Step 8: The Assets tab**

`apps/web/src/editor/AssetsTab.tsx`:
```tsx
import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { clone, deepEqual, dictOf, isObject, languageTag, mediaType, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import { ASSET_FILE_LIMIT, assetsOf, type CardId } from "@ccedit/workspace";
import { useRun } from "../panels/useRun.ts";
import { useCard, useLock, useWorkspace } from "../state/WorkspaceContext.tsx";
import { SelectInput, TextInput } from "./fields.tsx";
import { useFreshEdit } from "./useFreshEdit.ts";

const ASSETS = pointer("data", "assets");
/** V4 §7.3. */
export const ASSET_TYPES = ["icon", "background", "user_icon", "emotion", "inline", "other"] as const;
const RATINGS = [
  { value: "", label: "The card's rating" },
  { value: "general", label: "General" },
  { value: "mature", label: "Mature" },
  { value: "adult", label: "Adult" },
];

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const isVariant = (a: JsonObject): boolean => typeof a.lang === "string" && typeof a.variant_of === "string";
const hasList = (card: JsonObject): boolean => Array.isArray(dictOf(card.data).assets);

/** The op that makes data.assets `list`: one op, so a move or a new main icon is one undo step. */
const listOps = (card: JsonObject, list: JsonObject[]): PatchOp[] =>
  hasList(card) && deepEqual(dictOf(card.data).assets, list) ? [] : [{ op: "add", path: ASSETS, value: list }];

/** Ops that set `key` of asset `index` (undefined removes it). A card without a list gets one first (V4 §7.1's
 * default icon, changed). */
export function assetFieldOps(card: JsonObject, index: number, key: string, value: Json | undefined): PatchOp[] {
  const assets = assetsOf(card);
  const asset = assets[index];
  if (!asset) return [];
  if (!hasList(card)) {
    const next = clone(assets);
    if (value === undefined) delete next[index]![key];
    else next[index]![key] = value;
    return listOps(card, next);
  }
  const path = pointer("data", "assets", index, key);
  if (value === undefined) return Object.hasOwn(asset, key) ? [{ op: "remove", path }] : [];
  return deepEqual(asset[key], value) ? [] : [{ op: "add", path, value }];
}

/** Asset `from` moved to `to`. */
export function moveAssetOps(card: JsonObject, from: number, to: number): PatchOp[] {
  const list = clone(assetsOf(card));
  if (from === to || from >= list.length || to < 0 || to >= list.length) return [];
  const [item] = list.splice(from, 1);
  list.splice(to, 0, item!);
  return listOps(card, list);
}

/**
 * V4 §7.4: make icon `index` the main icon. It is named `main`; another icon named `main` (not a language variant)
 * takes a free name (`icon`, `icon-2`, …); language variants follow the names they were variants of.
 */
export function mainIconOps(card: JsonObject, index: number): PatchOp[] {
  const assets = assetsOf(card);
  const target = assets[index];
  if (!target || target.type !== "icon" || isVariant(target)) return [];
  const names = new Set(assets.filter((a) => a.type === "icon").map((a) => text(a.name)));
  const renamed = new Map<string, string>();
  const next = clone(assets);
  assets.forEach((a, i) => {
    if (i === index || a.type !== "icon" || isVariant(a) || a.name !== "main") return;
    let name = "icon";
    for (let n = 2; names.has(name); n++) name = `icon-${n}`;
    names.add(name);
    renamed.set("main", name);
    next[i]!.name = name;
  });
  const oldName = text(target.name);
  next[index]!.name = "main";
  assets.forEach((a, i) => {
    if (a.type !== "icon" || !isVariant(a)) return;
    if (a.variant_of === "main" && renamed.has("main")) next[i]!.variant_of = renamed.get("main")!;
    else if (a.variant_of === oldName && oldName !== "main") next[i]!.variant_of = "main";
  });
  return listOps(card, next);
}

/** The main icon (V4 §7.4): the one named main, or the only icon (variants not counted). */
function mainIndex(assets: readonly JsonObject[]): number {
  const icons = assets.map((a, i) => ({ a, i })).filter(({ a }) => a.type === "icon" && !isVariant(a));
  if (icons.length === 1) return icons[0]!.i;
  return icons.find(({ a }) => a.name === "main")?.i ?? -1;
}

/** Previews: a blob URL per asset that is a picture whose file the workspace has (data: pictures as they are; web
 * URLs are never loaded). Read again when the assets' files or the picture change, not on every edit. */
function usePreviews(id: CardId, assets: readonly JsonObject[], imageRev: number): (string | undefined)[] {
  const workspace = useWorkspace();
  const [urls, setUrls] = useState<(string | undefined)[]>([]);
  const key = assets.map((a) => `${text(a.type)}|${text(a.uri)}|${text(a.ext)}`).join("\n");
  const current = useRef(assets);
  current.current = assets;
  useEffect(() => {
    let live = true;
    const made: string[] = [];
    if (typeof URL.createObjectURL !== "function") return;
    void workspace.binaries(id).then((binaries) => {
      if (!live) return;
      setUrls(current.current.map((a) => {
        const uri = text(a.uri);
        if (uri.startsWith("data:image/")) return uri;
        const picture = uri === "ccdefault:" && a.type === "icon";
        const type = picture ? "image/png" : mediaType(a.ext);
        if (!type.startsWith("image/")) return undefined;
        const file = picture ? binaries.image : binaries.assets[uri];
        if (!file) return undefined;
        const url = URL.createObjectURL(new Blob([file as Uint8Array<ArrayBuffer>], { type }));
        made.push(url);
        return url;
      }));
    }, () => undefined);
    return () => {
      live = false;
      for (const u of made) URL.revokeObjectURL(u);
    };
  }, [workspace, id, key, imageRev]);
  return urls;
}

/** Read a picked file, refusing one over the 512 MiB limit before reading it. */
async function readPicked(file: File): Promise<Uint8Array> {
  if (file.size > ASSET_FILE_LIMIT) throw new Error(`${file.name} is larger than 512 MiB, so it wasn't added. The card is unchanged.`);
  try {
    return new Uint8Array(await file.arrayBuffer());
  } catch (e) {
    throw new Error(`${file.name} couldn't be read, so the card is unchanged: ${e instanceof Error ? e.message : String(e)}`);
  }
}

function AssetRow({ id, index, count, asset, preview, main, readOnly }: {
  id: CardId; index: number; count: number; asset: JsonObject; preview: string | undefined; main: boolean; readOnly: boolean;
}) {
  const workspace = useWorkspace();
  const commit = useFreshEdit(id);
  const { error, run } = useRun();
  const p = (...rest: (string | number)[]) => pointer("data", "assets", index, ...rest);
  const set = (key: string, label: string) => (v: string) => commit((card) => assetFieldOps(card, index, key, v === "" ? undefined : v), label);
  const setRequired = (key: string, label: string) => (v: string) => commit((card) => assetFieldOps(card, index, key, v), label);
  const setLicense = (part: "id" | "url") => (v: string) => commit((card) => {
    const now = { ...dictOf(assetsOf(card)[index]?.license) };
    if (v === "") delete now[part];
    else now[part] = v;
    return assetFieldOps(card, index, "license", Object.keys(now).length ? now : undefined);
  }, "Edit asset licence");
  const type = text(asset.type);
  const name = text(asset.name) || `Asset ${index + 1}`;
  const lang = text(asset.lang);
  const ext = text(asset.ext);
  const license = dictOf(asset.license);
  const typeOptions = [...(ASSET_TYPES.includes(type as (typeof ASSET_TYPES)[number]) ? [] : [{ value: type, label: type || "(none)" }]),
    ...ASSET_TYPES.map((t) => ({ value: t, label: t }))];
  const replace = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void run(async () => workspace.replaceAssetFile(id, index, await readPicked(file)));
  };
  const uri = text(asset.uri);
  return (
    <li className="asset-row" role="group" aria-label={`${name} (${type || "asset"})`} data-path={p()}>
      <div className="asset-preview">
        {preview ? <img src={preview} alt={text(asset.alt) || name} width={96} height={96} />
          : <span className="hint">{uri.startsWith("https://") || uri.startsWith("http://") ? "A file on the web (not loaded)" : "No preview"}</span>}
      </div>
      <div className="asset-fields">
        {main && <p className="badge">Main icon</p>}
        {error && <p role="alert">{error}</p>}
        <SelectInput label="Type" path={p("type")} value={type} options={typeOptions} readOnly={readOnly}
          onChange={(v) => run(() => commit((card) => assetFieldOps(card, index, "type", v), "Set asset type"))} />
        <TextInput label="Name" path={p("name")} value={text(asset.name)} readOnly={readOnly} onCommit={setRequired("name", "Rename asset")} />
        <TextInput label="Extension" path={p("ext")} value={ext} readOnly={readOnly} onCommit={(v) => setRequired("ext", "Set asset extension")(v.toLowerCase())} />
        {ext !== "" && !/^[a-z0-9]+$/.test(ext) && <p className="inline-error">An extension is lowercase letters and digits, without the dot.</p>}
        <p className="field" data-path={p("uri")}><span className="field-label">File</span> <code>{uri.startsWith("data:") ? "data: (inline)" : uri}</code></p>
        <TextInput label="Language (BCP 47)" path={p("lang")} value={lang} readOnly={readOnly}
          onCommit={(v) => set("lang", "Set asset language")(v === "" ? "" : (languageTag(v) ?? v))} />
        {lang !== "" && languageTag(lang) === null && <p className="inline-error">"{lang}" isn't a language tag (such as en or zh-Hant).</p>}
        <TextInput label="Variant of (asset name)" path={p("variant_of")} value={text(asset.variant_of)} readOnly={readOnly} onCommit={set("variant_of", "Set variant of")} />
        <TextInput label="Alt text" path={p("alt")} value={text(asset.alt)} readOnly={readOnly} onCommit={set("alt", "Edit alt text")} />
        <SelectInput label="Rating" path={p("rating")} value={text(asset.rating)} options={RATINGS} readOnly={readOnly}
          onChange={(v) => run(() => commit((card) => assetFieldOps(card, index, "rating", v === "" ? undefined : v), "Set asset rating"))} />
        <TextInput label="Credit" path={p("credit")} value={text(asset.credit)} readOnly={readOnly} onCommit={set("credit", "Edit credit")} />
        <TextInput label="Licence (SPDX id)" path={p("license", "id")} value={text(license.id)} readOnly={readOnly} onCommit={setLicense("id")} />
        <TextInput label="Licence URL" path={p("license", "url")} value={text(license.url)} readOnly={readOnly} onCommit={setLicense("url")} />
        <div className="tab-actions">
          <button type="button" disabled={readOnly || index === 0} onClick={() => void run(() => commit((card) => moveAssetOps(card, index, index - 1), "Move asset"))}>Move up</button>
          <button type="button" disabled={readOnly || index === count - 1} onClick={() => void run(() => commit((card) => moveAssetOps(card, index, index + 1), "Move asset"))}>Move down</button>
          {type === "icon" && !main && !isVariant(asset) && (
            <button type="button" disabled={readOnly} onClick={() => void run(() => commit((card) => mainIconOps(card, index), "Set main icon"))}>Set as main icon</button>
          )}
          <label className={`button${readOnly ? " disabled" : ""}`}>
            Replace file…
            <input type="file" className="visually-hidden" aria-label={`Replace the file of ${name}`} disabled={readOnly} onChange={replace} />
          </label>
          <button type="button" disabled={readOnly} onClick={() => void run(() => workspace.removeAsset(id, index))}>Remove</button>
        </div>
        {isObject(asset.localizations) && <p className="hint">Translated alt texts are edited in Raw JSON.</p>}
      </div>
    </li>
  );
}

/** Spec §5.1 Assets (V4 §7): per asset a preview, its fields, replace, remove, reorder and "set as main icon"; add
 * picks a file that becomes an embedded binary. Removed files stay in the workspace until an export leaves them out. */
export function AssetsTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const [newType, setNewType] = useState<string>("other");
  const assets = record ? assetsOf(record.card) : [];
  const previews = usePreviews(id, assets, record?.summary.imageRev ?? 0);
  if (!record) return <p role="status">Loading…</p>;
  const main = mainIndex(assets);
  const add = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void run(async () => workspace.addAsset(id, { name: file.name, bytes: await readPicked(file), type: newType }));
  };
  return (
    <div className="assets-tab" data-path={ASSETS}>
      {!hasList(record.card) && <p className="hint">This card has no assets list, which means the default icon (V4 §7.1).</p>}
      {error && <p role="alert">{error}</p>}
      {assets.length === 0 ? <p className="empty">No assets.</p> : (
        <ul className="asset-rows">
          {assets.map((a, i) => <AssetRow key={i} id={id} index={i} count={assets.length} asset={a} preview={previews[i]} main={i === main} readOnly={readOnly} />)}
        </ul>
      )}
      <div className="field-row">
        <SelectInput label="Type of the new asset" path={ASSETS} value={newType} options={ASSET_TYPES.map((t) => ({ value: t, label: t }))}
          readOnly={readOnly} onChange={(v) => setNewType(v)} />
        <label className={`button${readOnly ? " disabled" : ""}`}>
          Add a file…
          <input type="file" className="visually-hidden" aria-label="Add a file as an asset" disabled={readOnly} onChange={add} />
        </label>
      </div>
      <p className="hint">Files up to 512 MiB. A removed asset's file stays in the workspace (undo brings it back) and is left out of the next export.</p>
    </div>
  );
}
```

In `apps/web/src/state/selection.ts` replace:
```ts
import type { CardId } from "@ccedit/workspace";

/** The editor tabs of phase 2 §5.2 and phase 3 §5.1. A lorebook file shows only lorebook, raw and original. */
export type EditorTab = "character" | "greetings" | "lorebook" | "scripts" | "variables" | "meta" | "raw" | "original";

/** What the editor shows: a card, a tab and optionally the field (a JSON Pointer) to bring into view. */
export interface Selection {
```
with:
```ts
import type { CardId } from "@ccedit/workspace";

/** The editor tabs of phase 2 §5.2 and phase 3 §5.1. A lorebook file shows only lorebook, raw and original. */
export type EditorTab = "character" | "greetings" | "lorebook" | "assets" | "scripts" | "variables" | "meta" | "raw" | "original";

/** What the editor shows: a card, a tab and optionally the field (a JSON Pointer) to bring into view. */
export interface Selection {
```
then replace:
```ts
  if (META_FIELDS.has(field) || (field === "extensions" && segs[3] === "ccedit")) return "meta";
  if (field === "variables") return "variables";
  if (field === "scripts") return "scripts";
  return "raw";
}

```
with:
```ts
  if (META_FIELDS.has(field) || (field === "extensions" && segs[3] === "ccedit")) return "meta";
  if (field === "variables") return "variables";
  if (field === "scripts") return "scripts";
  if (field === "assets") return "assets";
  return "raw";
}

```

In `apps/web/src/editor/EditorTabs.tsx` replace:
```tsx
import { useCard, useSelection } from "../state/WorkspaceContext.tsx";
import { focusField, type EditorTab } from "../state/selection.ts";
import { ErrorBoundary } from "../ErrorBoundary.tsx";
import { CharacterTab } from "./CharacterTab.tsx";
import { GreetingsTab } from "./GreetingsTab.tsx";
import { LorebookTab } from "./lorebook/LorebookTab.tsx";
```
with:
```tsx
import { useCard, useSelection } from "../state/WorkspaceContext.tsx";
import { focusField, type EditorTab } from "../state/selection.ts";
import { ErrorBoundary } from "../ErrorBoundary.tsx";
import { AssetsTab } from "./AssetsTab.tsx";
import { CharacterTab } from "./CharacterTab.tsx";
import { GreetingsTab } from "./GreetingsTab.tsx";
import { LorebookTab } from "./lorebook/LorebookTab.tsx";
```
then replace:
```tsx
  { tab: "character", label: "Character" },
  { tab: "greetings", label: "Greetings" },
  { tab: "lorebook", label: "Lorebook" },
  { tab: "scripts", label: "Scripts" },
  { tab: "variables", label: "Variables" },
  { tab: "meta", label: "Meta & rating" },
```
with:
```tsx
  { tab: "character", label: "Character" },
  { tab: "greetings", label: "Greetings" },
  { tab: "lorebook", label: "Lorebook" },
  { tab: "assets", label: "Assets" },
  { tab: "scripts", label: "Scripts" },
  { tab: "variables", label: "Variables" },
  { tab: "meta", label: "Meta & rating" },
```
then replace:
```tsx
  character: (id) => <CharacterTab id={id} />,
  greetings: (id) => <GreetingsTab id={id} />,
  lorebook: (id) => <LorebookTab id={id} />,
  scripts: (id) => <ScriptsTab id={id} />,
  variables: (id) => <VariablesTab id={id} />,
  meta: (id) => <MetaTab id={id} />,
```
with:
```tsx
  character: (id) => <CharacterTab id={id} />,
  greetings: (id) => <GreetingsTab id={id} />,
  lorebook: (id) => <LorebookTab id={id} />,
  assets: (id) => <AssetsTab id={id} />,
  scripts: (id) => <ScriptsTab id={id} />,
  variables: (id) => <VariablesTab id={id} />,
  meta: (id) => <MetaTab id={id} />,
```

Append at the end of `apps/web/src/styles/app.css`:
```css

/* Assets */
.asset-rows { list-style: none; padding: 0; }
.asset-row { display: flex; flex-wrap: wrap; gap: 12px; padding: 8px 0; border-bottom: 1px solid var(--border); }
.asset-preview { width: 96px; min-height: 96px; display: flex; align-items: center; justify-content: center; background: var(--surface-2); border-radius: var(--radius); }
.asset-preview img { max-width: 96px; max-height: 96px; object-fit: contain; }
.asset-fields { flex: 1 1 320px; min-width: 0; }
label.button { display: inline-block; border: 1px solid var(--border); border-radius: var(--radius); padding: 2px 8px; cursor: pointer; }
label.button.disabled { opacity: 0.5; cursor: default; }
```

- [ ] **Step 9: Run, expect PASS**

Run: `pnpm vitest run packages/workspace/test/assets.test.ts packages/workspace/test/memory-store.test.ts packages/workspace/test/idb-store.test.ts apps/web/test/assets-tab.test.tsx apps/web/test/ExportDialog.test.tsx apps/web/test/editor.test.tsx && pnpm typecheck`
Expected: 6 files, 85 tests pass; typecheck exits 0. Then `pnpm test`: every project passes (the no-write-back test included: files still leave only through `download.ts`).

- [ ] **Step 10: Commit**

```bash
git add packages/workspace/src/store.ts packages/workspace/src/memory-store.ts packages/workspace/src/idb-store.ts packages/workspace/src/types.ts packages/workspace/src/history.ts packages/workspace/src/asset-files.ts packages/workspace/src/workspace.ts packages/workspace/src/index.ts packages/workspace/test/flaky-store.ts packages/workspace/test/store-contract.ts packages/workspace/test/assets.test.ts apps/web/src/editor/AssetsTab.tsx apps/web/src/state/selection.ts apps/web/src/editor/EditorTabs.tsx apps/web/src/styles/app.css apps/web/test/assets-tab.test.tsx apps/web/test/ExportDialog.test.tsx apps/web/test/editor.test.tsx
git commit -m "Assets: add, replace and remove files in the workspace, and the Assets tab"
```

### Task 11: Locales tab, entry translations and stale markers

**Goal:** Cards get a Locales tab (V4 §6) with the base `language`, and per locale its `meta` (origin, translator) and every translatable field, greetings by index. Each field has a stale marker computed from `meta.base_hashes`, and "Mark as up to date" re-hashes that one field as one undoable edit. Locales are added and removed with tags checked by core `languageTag`. The Lorebook entry pane gains the entry's translations (V4 §8.6: content, keys, additional keys, name, comment) with a `base_hash` stale marker.

**Files:**
- Modify: `apps/web/src/editor/ops.ts` (add `setDeep`: the smallest op for a nested value; a removal prunes emptied objects down to a kept depth)
- Create: `apps/web/src/editor/locales/translations.ts` (fields, states, `markCardOps`, `greetingOps`, `entryState`, `checkNewTag`)
- Create: `apps/web/src/editor/locales/LocalesTab.tsx` (also exports `StaleMarker`)
- Create: `apps/web/src/editor/lorebook/EntryTranslations.tsx`
- Modify: `apps/web/src/editor/lorebook/EntryPane.tsx` (render `EntryTranslations`)
- Modify: `apps/web/src/state/selection.ts` (tab `locales`; `/data/localizations/…` and `/data/language` route there), `apps/web/src/editor/EditorTabs.tsx` (the tab, after Variables), `apps/web/src/styles/app.css`
- Modify: `apps/web/test/editor.test.tsx` (tab list)
- Test: `apps/web/test/locales.test.tsx`
- Depends on: Task 4's core exports `entryBaseHash` and `baseField` (the values the `stale-translation` rule compares against, so marking a field up to date clears its warning)

**Acceptance Criteria:**
- [ ] A new locale's tag goes through core `languageTag` and is written in its usual case (`pt-br` → `pt-BR`). A malformed tag, a tag already present (compared without case) and the base `language` are each refused inline. The locale is added as `{}`.
- [ ] A translated field writes `/data/localizations/<tag>/<field>` (`user_pov.role` → `user_pov/role`). Emptying it removes the field and the objects it empties, but keeps the locale. Greetings are written by index, and empty strings stand for "not translated".
- [ ] Each translated field shows "Up to date", "Out of date: the base text changed" or "No fingerprint: state unknown", from `meta.base_hashes` against core `fingerprint` of the base text now (greetings per index). "Mark as up to date" sets that one hash (a greeting's array entry), and is one undoable edit that commits pending typing first.
- [ ] Without `meta.origin`, "Mark as up to date" and Translator are disabled with a hint, because `meta` requires `origin`. Choosing an origin enables them.
- [ ] Remove locale is undoable, and the last one removes `localizations`. The base language is written in its usual case.
- [ ] Entry translations: the state comes from `base_hash` against `entryBaseHash(entry)`. Changing only decorators keeps it up to date, and changing a key makes it stale. Mark writes the fresh hash. Add (tag checked), remove (the last one removes `localizations`), keys and additional keys as chips, and a translated content beginning with `@@` is flagged.
- [ ] Read-only: every control is disabled or read-only; CodeFields are not editable.

**Verify:** `pnpm vitest run apps/web/test/locales.test.tsx apps/web/test/editor.test.tsx && pnpm typecheck` → 2 files, 24 tests pass; typecheck exits 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

`apps/web/test/locales.test.tsx`:
```tsx
import { describe, expect, test } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { entryBaseHash, fingerprint, getAt, type Json, type JsonObject } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { LocalesTab } from "../src/editor/locales/LocalesTab.tsx";
import { LorebookTab } from "../src/editor/lorebook/LorebookTab.tsx";
import { setDeep } from "../src/editor/ops.ts";
import { tabForPath } from "../src/state/selection.ts";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, typeCode, v4Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);

const BASE = {
  language: "en", description: "Old", alternate_greetings: ["Hi", "Yo"],
  localizations: {
    fr: {
      description: "Vieux", alternate_greetings: ["", "Salut"],
      meta: { origin: "author", base_hashes: { description: fingerprint("Old"), alternate_greetings: ["", fingerprint("Old yo")] } },
    },
  },
};

async function setup(data: Record<string, unknown> = BASE) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v4Card(data), "vee.json");
  await renderWithWorkspace(workspace, <LocalesTab id={id} />);
  return { workspace, id, user: userEvent.setup() };
}

describe("setDeep", () => {
  const card: JsonObject = { data: { localizations: { fr: { user_pov: { role: "x" } } } } };
  test("writes the leaf, or the first missing object; removal prunes down to `keep`", () => {
    expect(setDeep(card, ["data", "localizations", "fr", "user_pov", "role"], "y", 3)).toEqual([{ op: "add", path: "/data/localizations/fr/user_pov/role", value: "y" }]);
    expect(setDeep(card, ["data", "localizations", "fr", "voice", "accent"], "z", 3)).toEqual([{ op: "add", path: "/data/localizations/fr/voice", value: { accent: "z" } }]);
    expect(setDeep(card, ["data", "localizations", "fr", "user_pov", "role"], undefined, 3)).toEqual([{ op: "remove", path: "/data/localizations/fr/user_pov" }]);
    expect(setDeep(card, ["data", "localizations", "fr", "user_pov", "role"], "x", 3)).toEqual([]);
    expect(setDeep(card, ["data", "localizations", "de", "name"], undefined, 3)).toEqual([]);
    expect(tabForPath("card", "/data/localizations/fr/description")).toBe("locales");
    expect(tabForPath("card", "/data/language")).toBe("locales");
  });
});

describe("Locales tab", () => {
  test("add a locale: the tag is checked and written in its usual case", async () => {
    const { workspace, id, user } = await setup();
    const input = await screen.findByRole("textbox", { name: "New locale" });
    await user.type(input, "english!{Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(/isn't a language tag/);
    await user.clear(input);
    await user.type(input, "FR{Enter}");
    expect((await screen.findByRole("alert")).textContent).toBe("There is already a fr locale.");
    await user.clear(input);
    await user.type(input, "EN{Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(/is the base language/);
    await user.clear(input);
    await user.type(input, "pt-br");
    await user.click(screen.getByRole("button", { name: "Add locale" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/pt-BR")).toEqual({}));
    expect(await screen.findByRole("group", { name: "Locale pt-BR" })).toBeTruthy();
  });

  test("a translated field writes its locale path; emptying it removes the field but keeps the locale", async () => {
    const { workspace, id, user } = await setup({ ...BASE, localizations: { de: {} } });
    const pane = await screen.findByRole("group", { name: "Locale de" });
    await user.type(within(pane).getByRole("textbox", { name: "de Name" }), "Vee DE");
    await user.type(within(pane).getByRole("textbox", { name: "de User's role" }), "Gast");
    await user.click(within(pane).getByRole("textbox", { name: "de Accent" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/de")).toEqual({ name: "Vee DE", user_pov: { role: "Gast" } }));
    await user.clear(within(pane).getByRole("textbox", { name: "de Name" }));
    await user.clear(within(pane).getByRole("textbox", { name: "de User's role" }));
    await user.click(within(pane).getByRole("textbox", { name: "de Accent" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/de")).toEqual({}));
  });

  test("stale markers follow the base text; Mark as up to date re-hashes that field in one undoable edit", async () => {
    const { workspace, id, user } = await setup();
    const pane = await screen.findByRole("group", { name: "Locale fr" });
    const field = () => pane.querySelector<HTMLElement>('[data-path="/data/localizations/fr/description"]')!;
    expect(within(field()).getByText("Up to date")).toBeTruthy();
    await workspace.edit(id, [{ op: "replace", path: "/data/description", value: "New" }], "Edit description");
    await waitFor(() => expect(within(field()).getByText("Out of date: the base text changed")).toBeTruthy());
    await user.click(within(field()).getByRole("button", { name: "Mark fr Description as up to date" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/fr/meta/base_hashes/description")).toBe(fingerprint("New")));
    expect(await at(workspace, id, "/data/localizations/fr/description")).toBe("Vieux");
    await waitFor(() => expect(within(field()).getByText("Up to date")).toBeTruthy());
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/localizations/fr/meta/base_hashes/description")).toBe(fingerprint("Old"));
  });

  test("greetings are translated by index, with a fingerprint each", async () => {
    const { workspace, id, user } = await setup();
    const pane = await screen.findByRole("group", { name: "Locale fr" });
    const second = pane.querySelector<HTMLElement>('[data-path="/data/localizations/fr/alternate_greetings/1"]')!;
    expect(within(second).getByText("Out of date: the base text changed")).toBeTruthy();
    await user.click(within(second).getByRole("button", { name: "Mark fr Alternate greeting 2 as up to date" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/fr/meta/base_hashes/alternate_greetings")).toEqual(["", fingerprint("Yo")]));
    typeCode("fr Alternate greeting 1", "Bonjour");
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/fr/alternate_greetings")).toEqual(["Bonjour", "Salut"]));
    const first = pane.querySelector<HTMLElement>('[data-path="/data/localizations/fr/alternate_greetings/0"]')!;
    await waitFor(() => expect(within(first).getByText("No fingerprint: state unknown")).toBeTruthy());
  });

  test("without an origin, fingerprints can't be recorded; choosing one allows it", async () => {
    const { workspace, id, user } = await setup({ ...BASE, localizations: { de: { description: "Alt" } } });
    const pane = await screen.findByRole("group", { name: "Locale de" });
    const mark = within(pane).getByRole<HTMLButtonElement>("button", { name: "Mark de Description as up to date" });
    expect(mark.disabled).toBe(true);
    await user.selectOptions(within(pane).getByLabelText("Made by"), "machine");
    await waitFor(() => expect(mark.disabled).toBe(false));
    await user.click(mark);
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations/de/meta")).toEqual({ origin: "machine", base_hashes: { description: fingerprint("Old") } }));
  });

  test("remove a locale; the last one takes localizations with it; the base language is normalised", async () => {
    const { workspace, id, user } = await setup();
    await user.click(await screen.findByRole("button", { name: "Remove locale fr" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/localizations")).toBeUndefined());
    const lang = screen.getByRole("textbox", { name: "Base language (BCP 47)" });
    await user.clear(lang);
    await user.type(lang, "en-gb{Enter}");
    await user.click(screen.getByRole("textbox", { name: "New locale" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/language")).toBe("en-GB"));
    await workspace.undo(id);
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/localizations/fr/description")).toBe("Vieux");
  });

  test("read-only: every control is disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(BASE), "vee.json");
    await renderReadOnly(workspace, <LocalesTab id={id} />);
    await screen.findByRole("group", { name: "Locale fr" });
    for (const b of screen.getAllByRole("button")) expect((b as HTMLButtonElement).disabled).toBe(true);
    for (const s of screen.getAllByRole("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
    for (const t of screen.getAllByRole("textbox")) {
      if (t.tagName === "INPUT") expect((t as HTMLInputElement).readOnly).toBe(true);
      else expect(t.getAttribute("contenteditable")).toBe("false");
    }
  });
});

describe("Entry translations", () => {
  const entry = { id: "castle", keys: ["castle"], content: "@@depth 2\n\nA castle.", enabled: true, insertion_order: 0, use_regex: false, extensions: {} };
  const book = (localizations: unknown) => ({ character_book: { extensions: {}, entries: [{ ...entry, localizations }] } });

  test("an entry translation shows its stale state; Mark as up to date re-hashes it; add and remove", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(book({ fr: { content: "Un château.", keys: ["château"], base_hash: entryBaseHash(entry) } })), "vee.json");
    await renderWithWorkspace(workspace, <LorebookTab id={id} />);
    const user = userEvent.setup();
    const fr = await screen.findByRole("group", { name: "Translation fr" });
    expect(within(fr).getByText("Up to date")).toBeTruthy();
    // Decorators are not part of the base text: moving the entry elsewhere doesn't make the translation stale.
    await workspace.edit(id, [{ op: "replace", path: "/data/character_book/entries/0/content", value: "@@depth 5\n\nA castle." }], "Depth");
    await new Promise((r) => setTimeout(r, 50));
    expect(within(screen.getByRole("group", { name: "Translation fr" })).getByText("Up to date")).toBeTruthy();
    await workspace.edit(id, [{ op: "add", path: "/data/character_book/entries/0/keys/-", value: "keep" }], "Add key");
    await waitFor(() => expect(within(screen.getByRole("group", { name: "Translation fr" })).getByText("Out of date: the base text changed")).toBeTruthy());
    await user.click(within(screen.getByRole("group", { name: "Translation fr" })).getByRole("button", { name: "Mark the fr translation as up to date" }));
    const fresh = (await at(workspace, id, "/data/character_book/entries/0")) as JsonObject;
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/entries/0/localizations/fr/base_hash")).toBe(entryBaseHash(fresh)));
    await user.type(screen.getByRole("textbox", { name: "New translation" }), "DE{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/entries/0/localizations/de")).toEqual({}));
    typeCode("de content", "@@depth 1\nEin Schloss.");
    expect(await screen.findByText(/must not begin with decorators/)).toBeTruthy();
    await user.type(within(await screen.findByRole("group", { name: "Translation de" })).getByRole("textbox", { name: "Add to de keys" }), "Schloss{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/entries/0/localizations/de/keys")).toEqual(["Schloss"]));
    await user.click(screen.getByRole("button", { name: "Remove translation fr" }));
    await user.click(screen.getByRole("button", { name: "Remove translation de" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/entries/0/localizations")).toBeUndefined());
  });
});
```

In `apps/web/test/editor.test.tsx` replace:
```tsx
  });
});

const EXPECTED_TABS = ["Character", "Greetings", "Lorebook", "Assets", "Scripts", "Variables", "Meta & rating", "Raw JSON", "Original"];
```
with:
```tsx
  });
});

const EXPECTED_TABS = ["Character", "Greetings", "Lorebook", "Assets", "Scripts", "Variables", "Locales", "Meta & rating", "Raw JSON", "Original"];
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run apps/web/test/locales.test.tsx apps/web/test/editor.test.tsx`
Expected: FAIL. `Failed to resolve import "../src/editor/locales/LocalesTab.tsx"`, and the tab-list test fails.

- [ ] **Step 3: setDeep**

Append at the end of `apps/web/src/editor/ops.ts`:
```ts

/**
 * The op that sets the value at `segs` to `value` (undefined removes it), touching as little as it can: the leaf
 * itself when its object exists, else the first missing object (made with the value inside). A removal takes with it
 * the objects it leaves empty, but never the first `keep` levels (["data", "localizations", tag] with keep 3 keeps
 * the locale, even empty). No op when nothing changes.
 */
export function setDeep(card: JsonObject, segs: readonly (string | number)[], value: Json | undefined, keep: number): PatchOp[] {
  const at = (n: number) => getAt(card, pointer(...segs.slice(0, n)));
  if (value === undefined) {
    if (at(segs.length) === undefined) return [];
    let t = segs.length;
    while (t - 1 > keep) {
      const holder = at(t - 1);
      if (!isObject(holder) || Object.keys(holder).length !== 1) break;
      t--;
    }
    return [{ op: "remove", path: pointer(...segs.slice(0, t)) }];
  }
  // The deepest container that exists: segs[k] is written into at(k).
  let k = segs.length - 1;
  const isContainer = (v: Json | undefined) => isObject(v) || Array.isArray(v);
  while (k > 0 && !isContainer(at(k))) k--;
  if (k === segs.length - 1) {
    const current = at(segs.length);
    return current !== undefined && deepEqual(current, value) ? [] : [{ op: "add", path: pointer(...segs), value }];
  }
  let nested: Json = value;
  for (let i = segs.length - 1; i > k; i--) nested = { [String(segs[i])]: nested };
  return [{ op: "add", path: pointer(...segs.slice(0, k + 1)), value: nested }];
}
```

- [ ] **Step 4: Translation states and ops**

`apps/web/src/editor/locales/translations.ts`:
```ts
import { baseField, dictOf, entryBaseHash, fingerprint, getAt, isObject, listed, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import { setDeep } from "../ops.ts";

/** V4 §6.2: the translatable fields of a card, by their `base_hashes` key (a dot for a field inside an object). */
export const CARD_FIELDS: readonly { key: string; label: string; long: boolean }[] = [
  { key: "name", label: "Name", long: false },
  { key: "nickname", label: "Nickname", long: false },
  { key: "description", label: "Description", long: true },
  { key: "personality", label: "Personality", long: true },
  { key: "scenario", label: "Scenario", long: true },
  { key: "first_mes", label: "First message", long: true },
  { key: "mes_example", label: "Example messages", long: true },
  { key: "system_prompt", label: "System prompt", long: true },
  { key: "post_history_instructions", label: "Post-history instructions", long: true },
  { key: "creator_notes", label: "Creator notes", long: true },
  { key: "appearance", label: "Appearance", long: true },
  { key: "user_pov.role", label: "User's role", long: false },
  { key: "depth_prompt.prompt", label: "Depth prompt", long: true },
  { key: "voice.accent", label: "Accent", long: false },
  { key: "voice.description", label: "Voice description", long: false },
];
export const GREETING_LISTS: readonly { key: "alternate_greetings" | "group_only_greetings"; label: string }[] = [
  { key: "alternate_greetings", label: "Alternate greeting" },
  { key: "group_only_greetings", label: "Group greeting" },
];

/** Where a card's locale fields live. */
export const localeSegs = (tag: string, ...rest: (string | number)[]): (string | number)[] => ["data", "localizations", tag, ...rest];
export const localePointer = (tag: string, ...rest: (string | number)[]): string => pointer(...localeSegs(tag, ...rest));
/** A locale's own fields stay when emptied: the locale (data, localizations, tag) is never pruned. */
export const LOCALE_KEEP = 3;

/** "Not translated", "no fingerprint" (unknown state, V4 §6.5), "up to date" or "out of date". */
export type TranslationState = "none" | "untracked" | "current" | "stale";

function state(translated: boolean, hash: Json | undefined, now: string): TranslationState {
  if (!translated) return "none";
  if (typeof hash !== "string" || hash === "") return "untracked";
  return hash === now ? "current" : "stale";
}

/** The state of a card locale's field `key` (not a greeting list). */
export function fieldState(data: JsonObject, loc: JsonObject, key: string): TranslationState {
  const value = baseField(loc, key);
  const hashes = dictOf(dictOf(loc.meta).base_hashes);
  return state(typeof value === "string" && value !== "", hashes[key], fingerprint(baseField(data, key)));
}

/** The state of greeting `index` of a card locale's list `key`. */
export function greetingState(data: JsonObject, loc: JsonObject, key: string, index: number): TranslationState {
  const value = listed(loc[key])[index];
  const hash = listed(dictOf(dictOf(loc.meta).base_hashes)[key])[index];
  return state(typeof value === "string" && value !== "", hash, fingerprint(listed(data[key])[index]));
}

/** "Mark as up to date" (one op): record the fingerprint of the base text now for `key` (and greeting `index`). */
export function markCardOps(card: JsonObject, tag: string, key: string, index?: number): PatchOp[] {
  const data = dictOf(card.data);
  const hashPath = localeSegs(tag, "meta", "base_hashes", key);
  if (index === undefined) return setDeep(card, hashPath, fingerprint(baseField(data, key)), LOCALE_KEEP);
  const now = listed(getAt(card, pointer(...hashPath))).map((h) => (typeof h === "string" ? h : ""));
  while (now.length <= index) now.push("");
  now[index] = fingerprint(listed(data[key])[index]);
  return setDeep(card, hashPath, now, LOCALE_KEEP);
}

/** A translated greeting list with item `index` set (empty strings stand for "not translated"; trailing ones are
 * dropped, and an all-empty list is removed). */
export function greetingOps(card: JsonObject, tag: string, key: string, index: number, value: string): PatchOp[] {
  const now = listed(getAt(card, localePointer(tag, key))).map((g) => (typeof g === "string" ? g : ""));
  while (now.length <= index) now.push("");
  now[index] = value;
  while (now.length && now[now.length - 1] === "") now.pop();
  return setDeep(card, localeSegs(tag, key), now.length ? now : undefined, LOCALE_KEEP);
}

/** A lorebook entry translation's state (V4 §8.6: `base_hash` against the entry's content and keys now). */
export function entryState(entry: JsonObject, loc: JsonObject): TranslationState {
  const translated = ["content", "name", "comment"].some((k) => typeof loc[k] === "string" && loc[k] !== "") || listed(loc.keys).length > 0;
  return state(translated, loc.base_hash, entryBaseHash(entry));
}

/** The locale keys of an object's `localizations`, in order. */
export const localeTags = (holder: JsonObject): string[] => (isObject(holder.localizations) ? Object.keys(holder.localizations) : []);

/** A tag the user typed, checked (core languageTag) against the tags there are (compared without case, V4 §6.2) and
 * the base language: the tag in its usual case, or why it can't be added. */
export function checkNewTag(typed: string, taken: readonly string[], base: string | undefined, normalise: (t: string) => string | null): { tag: string } | { problem: string } {
  const tag = normalise(typed);
  if (tag === null) return { problem: `"${typed.trim()}" isn't a language tag (such as fr, pt-BR or zh-Hant).` };
  if (taken.some((t) => t.toLowerCase() === tag.toLowerCase())) return { problem: `There is already a ${tag} locale.` };
  if (base !== undefined && base.toLowerCase() === tag.toLowerCase()) return { problem: `${tag} is the base language: the base fields are that locale.` };
  return { tag };
}
```

- [ ] **Step 5: The Locales tab**

`apps/web/src/editor/locales/LocalesTab.tsx`:
```tsx
import { useState } from "react";
import { baseField, dictOf, languageTag, listed, pointer, type Json, type JsonObject } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../../code/BufferedCodeField.tsx";
import { useRun } from "../../panels/useRun.ts";
import { useCard, useLock } from "../../state/WorkspaceContext.tsx";
import { Field, SelectInput, TextInput } from "../fields.tsx";
import { setDeep } from "../ops.ts";
import { useFreshEdit } from "../useFreshEdit.ts";
import {
  CARD_FIELDS, GREETING_LISTS, LOCALE_KEEP, checkNewTag, fieldState, greetingOps, greetingState, localePointer, localeSegs, localeTags,
  markCardOps, type TranslationState,
} from "./translations.ts";

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const ORIGINS = [
  { value: "", label: "Not stated" },
  { value: "author", label: "The card's author" },
  { value: "machine", label: "A machine" },
  { value: "community", label: "Someone else" },
];
const STATE_TEXT: Record<Exclude<TranslationState, "none">, string> = {
  untracked: "No fingerprint: state unknown",
  current: "Up to date",
  stale: "Out of date: the base text changed",
};

/** A stale marker and, where it helps, "Mark as up to date". */
export function StaleMarker({ state, canMark, onMark, readOnly, label }: {
  state: TranslationState; canMark: boolean; onMark: () => unknown; readOnly: boolean; label: string;
}) {
  if (state === "none") return null;
  return (
    <span className={`stale-marker stale-${state}`}>
      <span className={state === "stale" ? "badge badge-pending" : "hint"}>{STATE_TEXT[state]}</span>
      {state !== "current" && (
        <button type="button" disabled={readOnly || !canMark} aria-label={`Mark ${label} as up to date`}
          title={canMark ? undefined : "Say who made this translation first."} onClick={() => void onMark()}>
          Mark as up to date
        </button>
      )}
    </span>
  );
}

function LocalePane({ id, tag, data, loc, readOnly }: { id: CardId; tag: string; data: JsonObject; loc: JsonObject; readOnly: boolean }) {
  const commit = useFreshEdit(id);
  const { error, run } = useRun();
  const meta = dictOf(loc.meta);
  const hasOrigin = typeof meta.origin === "string" && meta.origin !== "";
  const setField = (key: string, label: string) => (v: string) =>
    commit((card) => setDeep(card, localeSegs(tag, ...key.split(".")), v === "" ? undefined : v, LOCALE_KEEP), `Edit ${tag} ${label.toLowerCase()}`);
  const mark = (key: string, label: string, index?: number) => run(() => commit((card) => markCardOps(card, tag, key, index), `Mark ${tag} ${label.toLowerCase()} as up to date`));
  const remove = () => run(() => commit((card) => {
    const all = dictOf(dictOf(card.data).localizations);
    if (!Object.hasOwn(all, tag)) return [];
    return [{ op: "remove", path: Object.keys(all).length === 1 ? pointer("data", "localizations") : localePointer(tag) }];
  }, `Remove locale ${tag}`));

  return (
    <section className="locale-pane" role="group" aria-label={`Locale ${tag}`} data-path={localePointer(tag)}>
      <div className="field-row">
        <h3>{tag}</h3>
        <button type="button" disabled={readOnly} onClick={() => void remove()}>Remove locale {tag}</button>
      </div>
      {error && <p role="alert">{error}</p>}
      <div className="field-row" data-path={localePointer(tag, "meta")}>
        <SelectInput label="Made by" path={localePointer(tag, "meta", "origin")} value={text(meta.origin)} options={ORIGINS} readOnly={readOnly}
          onChange={(v) => run(() => commit((card) => {
            // origin is required while meta exists: "Not stated" removes meta only when nothing else is in it.
            if (v !== "") return setDeep(card, localeSegs(tag, "meta", "origin"), v, LOCALE_KEEP);
            const now = dictOf(dictOf(dictOf(dictOf(card.data).localizations)[tag]).meta);
            return Object.keys(now).every((k) => k === "origin") ? setDeep(card, localeSegs(tag, "meta"), undefined, LOCALE_KEEP) : [];
          }, `Set ${tag} origin`))} />
        <TextInput label="Translator" path={localePointer(tag, "meta", "translator")} value={text(meta.translator)} readOnly={readOnly || !hasOrigin}
          onCommit={(v) => commit((card) => setDeep(card, localeSegs(tag, "meta", "translator"), v === "" ? undefined : v, LOCALE_KEEP), `Edit ${tag} translator`)} />
      </div>
      {!hasOrigin && <p className="hint">Say who made this translation to record fingerprints ("Mark as up to date") and a translator.</p>}
      {CARD_FIELDS.map((f) => {
        const path = localePointer(tag, ...f.key.split("."));
        const label = `${tag} ${f.label}`;
        const base = text(baseField(data, f.key));
        const value = text(baseField(loc, f.key));
        return (
          <Field key={f.key} label={f.label} path={path}
            hint={<StaleMarker state={fieldState(data, loc, f.key)} canMark={hasOrigin} readOnly={readOnly} label={label} onMark={() => mark(f.key, f.label)} />}>
            {base !== "" && <details className="base-text"><summary>Base text</summary><pre>{base}</pre></details>}
            {f.long
              ? <BufferedCodeField label={label} value={value} readOnly={readOnly} onCommit={setField(f.key, f.label)} />
              : <TextInput label={label} path={path} value={value} readOnly={readOnly} onCommit={setField(f.key, f.label)} />}
          </Field>
        );
      })}
      {GREETING_LISTS.map((g) => listed(data[g.key]).map((baseGreeting, i) => {
        const label = `${tag} ${g.label} ${i + 1}`;
        return (
          <Field key={`${g.key}-${i}`} label={`${g.label} ${i + 1}`} path={localePointer(tag, g.key, i)}
            hint={<StaleMarker state={greetingState(data, loc, g.key, i)} canMark={hasOrigin} readOnly={readOnly} label={label} onMark={() => mark(g.key, `${g.label} ${i + 1}`, i)} />}>
            <details className="base-text"><summary>Base text</summary><pre>{text(baseGreeting)}</pre></details>
            <BufferedCodeField label={label} value={text(listed(loc[g.key])[i])} readOnly={readOnly}
              onCommit={(v) => commit((card) => greetingOps(card, tag, g.key, i, v), `Edit ${label.toLowerCase()}`)} />
          </Field>
        );
      }))}
    </section>
  );
}

/** Spec §5.1 Locales (V4 §6): the base language, and each locale's translations with stale markers; add and remove
 * locales (tags checked with core languageTag). */
export function LocalesTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const commit = useFreshEdit(id);
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | undefined>();
  if (!record) return <p role="status">Loading…</p>;
  const data = dictOf(record.card.data);
  const tags = localeTags(data);
  const language = text(data.language);
  const add = () => {
    const checked = checkNewTag(typed, tags, language || undefined, languageTag);
    if ("problem" in checked) {
      setProblem(checked.problem);
      return;
    }
    setProblem(undefined);
    void run(async () => {
      await commit((card) => {
        const fresh = dictOf(card.data);
        if ("problem" in checkNewTag(checked.tag, localeTags(fresh), text(fresh.language) || undefined, languageTag)) return [];
        return setDeep(card, localeSegs(checked.tag), {}, LOCALE_KEEP);
      }, `Add locale ${checked.tag}`);
      setTyped("");
    });
  };
  return (
    <div className="locales-tab" data-path={pointer("data", "localizations")}>
      {error && <p role="alert">{error}</p>}
      <TextInput label="Base language (BCP 47)" path={pointer("data", "language")} value={language} readOnly={readOnly}
        onCommit={(v) => commit((card) => setDeep(card, ["data", "language"], v.trim() === "" ? undefined : (languageTag(v) ?? v.trim()), 1), "Set base language")} />
      {language !== "" && languageTag(language) === null && <p className="inline-error">"{language}" isn't a language tag.</p>}
      {tags.length === 0 && <p className="empty">No translations.</p>}
      {tags.map((tag) => <LocalePane key={tag} id={id} tag={tag} data={data} loc={dictOf(dictOf(data.localizations)[tag])} readOnly={readOnly} />)}
      <div className="field-row">
        <label>
          New locale
          <input type="text" value={typed} readOnly={readOnly} aria-invalid={problem ? true : undefined} placeholder="fr, pt-BR, zh-Hant…"
            onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
        </label>
        <button type="button" disabled={readOnly || typed.trim() === ""} onClick={add}>Add locale</button>
        {problem && <span className="inline-error" role="alert">{problem}</span>}
      </div>
    </div>
  );
}
```

- [ ] **Step 6: Entry translations**

`apps/web/src/editor/lorebook/EntryTranslations.tsx`:
```tsx
import { useState } from "react";
import { dictOf, entryBaseHash, getAt, languageTag, listed, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../../code/BufferedCodeField.tsx";
import { useRun } from "../../panels/useRun.ts";
import { ChipInput, Field, TextInput } from "../fields.tsx";
import { setDeep } from "../ops.ts";
import { useFreshEdit } from "../useFreshEdit.ts";
import { StaleMarker } from "../locales/LocalesTab.tsx";
import { checkNewTag, entryState, localeTags } from "../locales/translations.ts";
import { bookSegments, entryPointer } from "./book.ts";

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const strings = (v: Json | undefined): string[] => listed(v).filter((x): x is string => typeof x === "string");

/** V4 §8.6: an entry's translations (content, keys, additional keys, name, comment) by language tag, each with a stale
 * marker from its `base_hash`; add, remove, and "Mark as up to date" (one undoable edit). */
export function EntryTranslations({ id, kind, index, entry, readOnly }: { id: CardId; kind: "card" | "lorebook"; index: number; entry: JsonObject; readOnly: boolean }) {
  const commit = useFreshEdit(id);
  const { error, run } = useRun();
  const [typed, setTyped] = useState("");
  const [problem, setProblem] = useState<string | undefined>();
  const segs = (tag: string, ...rest: (string | number)[]) => [...bookSegments(kind), "entries", index, "localizations", tag, ...rest];
  // The translation (…entries, index, localizations, tag) stays when its last field is emptied.
  const keep = bookSegments(kind).length + 4;
  const tags = localeTags(entry);
  const freshEntry = (card: JsonObject): JsonObject => dictOf(getAt(card, entryPointer(kind, index)));
  const set = (tag: string, key: string, label: string) => (v: Json | undefined) =>
    commit((card) => setDeep(card, segs(tag, key), v === "" ? undefined : v, keep), `Edit ${tag} entry ${label}`);
  const listOps = (tag: string, key: string, change: (now: string[]) => string[]) => (card: JsonObject): PatchOp[] => {
    const next = change(strings(getAt(card, entryPointer(kind, index, "localizations", tag, key))));
    return setDeep(card, segs(tag, key), next.length ? next : undefined, keep);
  };
  const add = () => {
    const checked = checkNewTag(typed, tags, undefined, languageTag);
    if ("problem" in checked) {
      setProblem(checked.problem);
      return;
    }
    setProblem(undefined);
    void run(async () => {
      await commit((card) => (localeTags(freshEntry(card)).some((t) => t.toLowerCase() === checked.tag.toLowerCase())
        ? [] : setDeep(card, segs(checked.tag), {}, keep)), `Add entry translation ${checked.tag}`);
      setTyped("");
    });
  };
  const remove = (tag: string) => run(() => commit((card) => {
    const all = dictOf(freshEntry(card).localizations);
    if (!Object.hasOwn(all, tag)) return [];
    return [{ op: "remove", path: Object.keys(all).length === 1 ? entryPointer(kind, index, "localizations") : entryPointer(kind, index, "localizations", tag) }];
  }, `Remove entry translation ${tag}`));

  return (
    <section className="entry-translations" aria-label="Translations" data-path={entryPointer(kind, index, "localizations")}>
      <h4>Translations</h4>
      {error && <p role="alert">{error}</p>}
      {tags.map((tag) => {
        const loc = dictOf(dictOf(entry.localizations)[tag]);
        const content = text(loc.content);
        const path = (...rest: string[]) => entryPointer(kind, index, "localizations", tag, ...rest);
        return (
          <div key={tag} className="entry-locale" role="group" aria-label={`Translation ${tag}`} data-path={path()}>
            <div className="field-row">
              <strong>{tag}</strong>
              <StaleMarker state={entryState(entry, loc)} canMark readOnly={readOnly} label={`the ${tag} translation`}
                onMark={() => run(() => commit((card) => setDeep(card, segs(tag, "base_hash"), entryBaseHash(freshEntry(card)), keep), `Mark ${tag} entry translation as up to date`))} />
              <button type="button" disabled={readOnly} onClick={() => void remove(tag)}>Remove translation {tag}</button>
            </div>
            <TextInput label={`${tag} name`} path={path("name")} value={text(loc.name)} readOnly={readOnly} onCommit={set(tag, "name", "name")} />
            <TextInput label={`${tag} comment`} path={path("comment")} value={text(loc.comment)} readOnly={readOnly} onCommit={set(tag, "comment", "comment")} />
            <ChipInput label={`${tag} keys`} path={path("keys")} values={strings(loc.keys)} readOnly={readOnly}
              onAdd={(k) => commit(listOps(tag, "keys", (now) => [...now, k]), "Add translated key")}
              onRemove={(i) => void run(() => commit(listOps(tag, "keys", (now) => now.filter((_, j) => j !== i)), "Remove translated key"))} />
            <ChipInput label={`${tag} additional keys`} path={path("additional_keys")} values={strings(loc.additional_keys)} readOnly={readOnly}
              onAdd={(k) => commit(listOps(tag, "additional_keys", (now) => [...now, k]), "Add translated additional key")}
              onRemove={(i) => void run(() => commit(listOps(tag, "additional_keys", (now) => now.filter((_, j) => j !== i)), "Remove translated additional key"))} />
            <Field label={`${tag} content`} path={path("content")}
              hint={content.startsWith("@@") ? <span className="inline-error">A translated content must not begin with decorators (V4 §8.6): they are written in the entry's own content only.</span> : undefined}>
              <BufferedCodeField label={`${tag} content`} value={content} readOnly={readOnly} onCommit={set(tag, "content", "content")} />
            </Field>
          </div>
        );
      })}
      <div className="field-row">
        <label>
          New translation
          <input type="text" value={typed} readOnly={readOnly} aria-invalid={problem ? true : undefined} placeholder="fr, pt-BR…"
            onChange={(e) => setTyped(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") add(); }} />
        </label>
        <button type="button" disabled={readOnly || typed.trim() === ""} onClick={add}>Add translation</button>
        {problem && <span className="inline-error" role="alert">{problem}</span>}
      </div>
    </section>
  );
}
```

In `apps/web/src/editor/lorebook/EntryPane.tsx` replace:
```tsx
import { useEdit } from "../../state/WorkspaceContext.tsx";
import { ChipInput, NumberInput, TextInput } from "../fields.tsx";
import { DecoratorControls } from "./DecoratorControls.tsx";
import { entryPointer } from "./book.ts";

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const num = (v: Json | undefined): number | undefined => (typeof v === "number" ? v : undefined);

/** §5.2 entry pane: keys, enabled, insertion order, priority, regex and case flags, the decorator controls and content. */
export function EntryPane({ id, kind, index, entry, readOnly }: { id: CardId; kind: "card" | "lorebook"; index: number; entry: JsonObject; readOnly: boolean }) {
  const edit = useEdit(id);
  const p = (...rest: (string | number)[]) => entryPointer(kind, index, ...rest);
```
with:
```tsx
import { useEdit } from "../../state/WorkspaceContext.tsx";
import { ChipInput, NumberInput, TextInput } from "../fields.tsx";
import { DecoratorControls } from "./DecoratorControls.tsx";
import { EntryTranslations } from "./EntryTranslations.tsx";
import { entryPointer } from "./book.ts";

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const num = (v: Json | undefined): number | undefined => (typeof v === "number" ? v : undefined);

/** §5.2 entry pane: keys, enabled, insertion order, priority, regex and case flags, the decorator controls and content,
 * and the entry's translations (phase 3 §5.1). */
export function EntryPane({ id, kind, index, entry, readOnly }: { id: CardId; kind: "card" | "lorebook"; index: number; entry: JsonObject; readOnly: boolean }) {
  const edit = useEdit(id);
  const p = (...rest: (string | number)[]) => entryPointer(kind, index, ...rest);
```
then replace:
```tsx
        </span>
      </div>
      <DecoratorControls id={id} path={p("content")} entryId={entry.id} content={text(entry.content)} useRegex={entry.use_regex === true} readOnly={readOnly} />
    </div>
  );
}
```
with:
```tsx
        </span>
      </div>
      <DecoratorControls id={id} path={p("content")} entryId={entry.id} content={text(entry.content)} useRegex={entry.use_regex === true} readOnly={readOnly} />
      <EntryTranslations id={id} kind={kind} index={index} entry={entry} readOnly={readOnly} />
    </div>
  );
}
```

- [ ] **Step 7: Tabs, routing, styles**

In `apps/web/src/state/selection.ts` replace:
```ts
import type { CardId } from "@ccedit/workspace";

/** The editor tabs of phase 2 §5.2 and phase 3 §5.1. A lorebook file shows only lorebook, raw and original. */
export type EditorTab = "character" | "greetings" | "lorebook" | "assets" | "scripts" | "variables" | "meta" | "raw" | "original";

/** What the editor shows: a card, a tab and optionally the field (a JSON Pointer) to bring into view. */
export interface Selection {
```
with:
```ts
import type { CardId } from "@ccedit/workspace";

/** The editor tabs of phase 2 §5.2 and phase 3 §5.1. A lorebook file shows only lorebook, raw and original. */
export type EditorTab = "character" | "greetings" | "lorebook" | "assets" | "scripts" | "variables" | "locales" | "meta" | "raw" | "original";

/** What the editor shows: a card, a tab and optionally the field (a JSON Pointer) to bring into view. */
export interface Selection {
```
then replace:
```ts
  if (field === "variables") return "variables";
  if (field === "scripts") return "scripts";
  if (field === "assets") return "assets";
  return "raw";
}

```
with:
```ts
  if (field === "variables") return "variables";
  if (field === "scripts") return "scripts";
  if (field === "assets") return "assets";
  if (field === "localizations" || field === "language") return "locales";
  return "raw";
}

```

In `apps/web/src/editor/EditorTabs.tsx` replace:
```tsx
import { AssetsTab } from "./AssetsTab.tsx";
import { CharacterTab } from "./CharacterTab.tsx";
import { GreetingsTab } from "./GreetingsTab.tsx";
import { LorebookTab } from "./lorebook/LorebookTab.tsx";
import { MetaTab } from "./MetaTab.tsx";
import { RawJsonTab } from "./RawJsonTab.tsx";
```
with:
```tsx
import { AssetsTab } from "./AssetsTab.tsx";
import { CharacterTab } from "./CharacterTab.tsx";
import { GreetingsTab } from "./GreetingsTab.tsx";
import { LocalesTab } from "./locales/LocalesTab.tsx";
import { LorebookTab } from "./lorebook/LorebookTab.tsx";
import { MetaTab } from "./MetaTab.tsx";
import { RawJsonTab } from "./RawJsonTab.tsx";
```
then replace:
```tsx
  { tab: "assets", label: "Assets" },
  { tab: "scripts", label: "Scripts" },
  { tab: "variables", label: "Variables" },
  { tab: "meta", label: "Meta & rating" },
  { tab: "raw", label: "Raw JSON" },
  { tab: "original", label: "Original" },
```
with:
```tsx
  { tab: "assets", label: "Assets" },
  { tab: "scripts", label: "Scripts" },
  { tab: "variables", label: "Variables" },
  { tab: "locales", label: "Locales" },
  { tab: "meta", label: "Meta & rating" },
  { tab: "raw", label: "Raw JSON" },
  { tab: "original", label: "Original" },
```
then replace:
```tsx
  assets: (id) => <AssetsTab id={id} />,
  scripts: (id) => <ScriptsTab id={id} />,
  variables: (id) => <VariablesTab id={id} />,
  meta: (id) => <MetaTab id={id} />,
  raw: (id) => <RawJsonTab id={id} />,
  original: (id) => <OriginalTab id={id} />,
```
with:
```tsx
  assets: (id) => <AssetsTab id={id} />,
  scripts: (id) => <ScriptsTab id={id} />,
  variables: (id) => <VariablesTab id={id} />,
  locales: (id) => <LocalesTab id={id} />,
  meta: (id) => <MetaTab id={id} />,
  raw: (id) => <RawJsonTab id={id} />,
  original: (id) => <OriginalTab id={id} />,
```

Append at the end of `apps/web/src/styles/app.css`:
```css

/* Locales */
.locale-pane, .entry-locale { border-top: 1px solid var(--border); padding-top: 8px; margin-top: 8px; }
.stale-marker { display: inline-flex; gap: 6px; align-items: center; }
.base-text pre { white-space: pre-wrap; background: var(--surface-2); padding: 4px 6px; border-radius: var(--radius); }
```

- [ ] **Step 8: Run, expect PASS**

Run: `pnpm vitest run apps/web/test/locales.test.tsx apps/web/test/editor.test.tsx && pnpm typecheck`
Expected: 2 files, 24 tests pass; typecheck exits 0. Then `pnpm test && pnpm build:web && pnpm build:offline`: every project passes and both builds succeed.

- [ ] **Step 9: Commit**

```bash
git add apps/web/src/editor/ops.ts apps/web/src/editor/locales/translations.ts apps/web/src/editor/locales/LocalesTab.tsx apps/web/src/editor/lorebook/EntryTranslations.tsx apps/web/src/editor/lorebook/EntryPane.tsx apps/web/src/state/selection.ts apps/web/src/editor/EditorTabs.tsx apps/web/src/styles/app.css apps/web/test/locales.test.tsx apps/web/test/editor.test.tsx
git commit -m "Locales tab, entry translations and stale markers"
```

---

### Task 12: Phase 2 follow-ups (workspace + web)

**Goal:** Close every phase 2 follow-up of §6: the storage banner says why the editor fell back to memory; restore recomputes each card's list row and checks the sidecar's shape; undo history is bounded by size as well as count and idle working copies leave memory; restore and reset ask the editing lock before each store write and stop clearly when this tab is no longer the editor (an open conflict question closes); a stall check that ends read-only says unsaved changes were not kept; `#detectGap` treats exactly `timeoutMs` as a gap; pagehide saves before the lock's goodbye; backup and export wait for a running lock check; and the read-only acceptance tests for the Original and Raw JSON tabs.

**Files:**
- Modify: `packages/workspace/src/store.ts` (add `FallbackReason`, `StoreFallback`, optional `Store.fallback`)
- Modify: `packages/workspace/src/memory-store.ts` (constructor `{ fallback? }`, `fallback` field)
- Modify: `packages/workspace/src/idb-store.ts` (add `MigrationError`; `openUpgraded` wraps a migration's failure in it)
- Modify: `packages/workspace/src/open.ts` (`openStore` returns a MemoryStore carrying the reason)
- Modify: `packages/workspace/src/lock.ts` (`#detectGap`: `<=` → `<`, so exactly `timeoutMs` is a gap)
- Modify: `packages/workspace/src/history.ts` (`HISTORY_BYTES`, `entryBytes`, byte-bounded `History`, `bytes` getter)
- Modify: `packages/workspace/src/autosave.ts` (`unsaved()`)
- Modify: `packages/workspace/src/backup.ts` (`checkSidecar`; `readCard` recomputes the summary)
- Modify: `packages/workspace/src/workspace.ts` (`NotEditorError`, `fallback`, `#mayWrite`, lock checks in `restore`/`reset`, `unsaved()`, `evictIdle()`, `openCount`, parked histories)
- Modify: `packages/workspace/src/index.ts` (export `MigrationError`, `HISTORY_BYTES`, `entryBytes`, `NotEditorError`, `checkSidecar`)
- Create: `apps/web/src/backup/useBackUp.ts` (one backup routine for the menu and the banners' button)
- Modify: `apps/web/src/state/WorkspaceContext.tsx` (lost-unsaved state, `settled()`, pagehide order, eviction on card switch)
- Modify: `apps/web/src/banners/LockNotice.tsx` (the "not kept" alert), `apps/web/src/banners/StorageBanner.tsx` (the reason), `apps/web/src/banners/BackupButton.tsx` (uses `useBackUp`)
- Modify: `apps/web/src/backup/BackupMenu.tsx` (uses `useBackUp`; conflict question closes on read-only; "Restore stopped")
- Modify: `apps/web/src/export/ExportDialog.tsx` (waits for `settled()`; two lines of Task 7's `run`)
- Test: `packages/workspace/test/followups.test.ts` (new), `packages/workspace/test/lock.test.ts` (append), `packages/workspace/test/backup.test.ts`, `packages/workspace/test/property.test.ts` (flush before backup), `apps/web/test/followups.test.tsx` (new)

Decisions this task makes:
- **Fallback reason.** `openStore()` keeps returning `Store`; the MemoryStore it falls back to carries `fallback: { reason, detail }` with `reason` one of `"no-indexeddb" | "probe-failed" | "open-failed" | "migration-failed"` (a probe or open that doesn't answer within `timeoutMs` is `probe-failed` / `open-failed` with that as the detail). `Workspace.fallback` mirrors it; the banner adds one "Why: …" sentence. A migration failure is told apart by `MigrationError` (its message still contains the migration's own message, so the existing idb-store test's `toThrow("bad record")` holds).
- **Restore checks.** `readCard` recomputes the summary with `summarize` (form from the original, `hasImage` from the binaries, `updatedAt` and a valid `imageRev` kept from the backup) and runs `checkSidecar`: a report whose changes each have string `id`/`step`/`path`/`message` and a known `kind` (alternatives an array if present, ids unique); `pending` naming judgements of that report, each once; `decisions` keyed by change ids, each accept / reject / edit-with-`value`. A bad sidecar fails that card only (`sidecar.json has the wrong shape: <what>.`). Task 10's `CardRecord.assetFiles` is kept as read (backups keep removed asset files) and must be a list of distinct strings, or that card fails (`card.json has assetFiles that aren't a list of distinct file keys.`). Two existing tests compared a restored card with an unflushed working copy whose row was stale; they now `await ws.flush()` first.
- **Byte bound.** `HISTORY_BYTES = 16 MiB` per card; `entryBytes(entry) = 2 × (UTF-16 units of JSON.stringify(ops) + JSON.stringify(inverse) + JSON.stringify(decisions) + label) + bytes of entry.image (Task 10's kept pictures)`. Strings dominate an edit's cost and JS strings are UTF-16; object overhead is ignored, so it is a floor. Past the cap (count 500 or bytes) the oldest undo entries go; the newest always stays. Redo bytes are counted until a new edit drops them.
- **Idle.** A working copy is idle when it is not in `keep` (the web app passes the shown card) and `unsaved()` doesn't list it (no change waiting, being written, or failed). Drafts belong to the shown card's editor, and the eviction runs after the card switch has committed drafts and flushed. `evictIdle` drops the record but parks its `History`, so undo still works when the card is shown again (README: undo per card for the session). An edit already running on an evicted copy takes it back (`#change`: the parked History identifies it); one whose card was re-read or removed meanwhile throws instead of writing a stale copy.
- **Lock checks.** `setWriteCheck` now also feeds `#mayWrite(detail)`: check passes and writes not paused → go; check fails and not paused → `NotEditorError`; paused (the lock is checking after a stall: the check itself pauses writes synchronously) → wait for `resumeWrites()` and ask again. So a long restore that stalls its own tab waits for the check instead of failing. Restore asks at the start, before each card's conflict question, after the answer and after the replace-flush; reset before and after its flush. The restore's message counts what was restored: "… The restore stopped after N of M cards; restore the rest in the tab that edits now." `listChanged` is emitted in a `finally`.
- **Web.** On going read-only from "checking" with drafts pending or `workspace.unsaved()` non-empty, `LockNotice` shows an alert "Unsaved changes from before the pause were not kept: …" with Dismiss (`LOST_UNSAVED`). `useLock().settled()` calls `lock.check()` (so a stall is noticed) and resolves once the state isn't "checking"; backup (`useBackUp`) and export await it before choosing reload vs flush. pagehide runs `saveAll()` and posts the lock's goodbye (`stop()`) only after it settles; if the page dies first, no goodbye is posted and the other tab waits for the timeout, which is the safe failure. `BackupButton` now commits drafts and flushes like the menu (a failed draft commit is shown and the backup goes on).
- **Read-only acceptance tests** (Original: Reset… and Re-upgrade disabled, Download original enabled and downloading the bytes; Raw JSON: Edit raw disabled, view read-only, an open draft dropped on takeover) cover behaviour phase 2 already has, so they pass at once.

**Acceptance Criteria:**
- [ ] `openStore` falls back with `fallback.reason` `no-indexeddb`, `probe-failed` (refused or silent probe), `open-failed`, `migration-failed` (database left at its old version); IndexedDB in use has no `fallback`; the memory banner shows "Why: …" for each
- [ ] Restore recomputes each card's row (a forged name / error / pending / picture in `card.json` is ignored) and fails a card with a malformed sidecar with the reason; `checkSidecar` accepts what the workspace writes
- [ ] `History` drops the oldest entries past `HISTORY_BYTES` (newest kept); `entryBytes` counts kept pictures; `bytes` tracks undo + redo
- [ ] `evictIdle([shown])` drops saved, unshown working copies only; undo still works on an evicted card; an edit racing the eviction lands and is saved; switching cards in the app evicts the card left behind
- [ ] Restore / reset with a failing write check reject with `NotEditorError` and write nothing more; while writes are paused they wait, then go on or stop; an open conflict question closes when the tab goes read-only and the restore shows "Restore stopped: …"
- [ ] A stall check ending read-only with an unsaved edit shows the "not kept" alert; with nothing unsaved it doesn't
- [ ] A stall of exactly `timeoutMs` is a gap
- [ ] On pagehide the typed draft is stored before `bye` is posted
- [ ] Back up and Export started while checking download only after the check ends
- [ ] Original and Raw JSON read-only acceptance tests pass
- [ ] `pnpm typecheck` and `pnpm test` pass; the purity test still passes (no DOM/Node API in `packages/workspace/src`)

**Verify:** `pnpm build && pnpm typecheck && pnpm vitest run --project workspace && pnpm vitest run --project web` → exit 0, `0 failed` in both projects

**Steps:**

Every diff below was made against the tree as Tasks 0-11 leave it (the try run used their real commits). Apply the hunks by their context; lines other tasks added around them stay.

- [ ] **Step 1: Write the workspace tests and watch them fail**

`packages/workspace/test/followups.test.ts` (new):
```ts
import { afterEach, describe, expect, test, vi } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import { History, entryBytes, type HistoryEntry } from "../src/history.ts";
import { IdbStore, MIGRATIONS, type Migration } from "../src/idb-store.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { openStore } from "../src/open.ts";
import { checkSidecar, readBackup } from "../src/backup.ts";
import { NotEditorError, Workspace } from "../src/workspace.ts";
import { FlakyStore } from "./flaky-store.ts";
import { jsonFile, storedCard, v3Card } from "./fixtures.ts";

const NAME = "/data/name";
const rename = (value: string) => [{ op: "replace" as const, path: NAME, value }];
const nameOf = (card: { data?: unknown } | undefined) => (card?.data as { name?: unknown } | undefined)?.name;
let dbs = 0;
const freshName = () => `ccedit-followups-${++dbs}-${Math.random()}`;

async function withCards(count = 1, options: { autosaveMs?: number; store?: MemoryStore } = {}) {
  let n = 0;
  const store = options.store ?? new MemoryStore();
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, autosaveMs: options.autosaveMs ?? 10 });
  const files = Array.from({ length: count }, (_, i) => jsonFile(`c${i + 1}.json`, v3Card({ name: `Card ${i + 1}`, tags: [] })));
  await ws.importFiles(files);
  return { ws, store };
}

describe("openStore says why it fell back to memory", () => {
  afterEach(() => vi.unstubAllGlobals());

  test("no IndexedDB", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const store = await openStore({ name: freshName() });
    expect(store.mode).toBe("memory");
    expect(store.fallback).toEqual({ reason: "no-indexeddb", detail: "This browser offers no IndexedDB here." });
  });

  test("the probe is refused, or never answers", async () => {
    vi.stubGlobal("indexedDB", { open: () => { throw new DOMException("The operation is insecure.", "SecurityError"); } });
    expect((await openStore({ name: freshName() })).fallback).toEqual({ reason: "probe-failed", detail: "The operation is insecure." });
    vi.stubGlobal("indexedDB", { open: () => ({}) });
    expect((await openStore({ name: freshName(), timeoutMs: 20 })).fallback).toEqual({
      reason: "probe-failed",
      detail: "IndexedDB didn't answer a test write within 20 ms.",
    });
  });

  test("the editor's own database fails to open while the probe works", async () => {
    const real = globalThis.indexedDB;
    const name = freshName();
    vi.stubGlobal("indexedDB", {
      open: (db: string, version?: number) => {
        if (db === name) throw new DOMException("Disk is full.", "UnknownError");
        return real.open(db, version);
      },
      deleteDatabase: (db: string) => real.deleteDatabase(db),
    });
    const store = await openStore({ name, probeName: freshName() });
    expect(store.mode).toBe("memory");
    expect(store.fallback).toEqual({ reason: "open-failed", detail: "Disk is full." });
  });

  test("a failing migration: memory, and the database is left at its old version", async () => {
    const name = freshName();
    const v1 = await IdbStore.open({ name });
    await v1.putCard(storedCard("a"));
    v1.close();
    const broken: Migration = async () => {
      throw new Error("bad record");
    };
    const store = await openStore({ name, version: 2, migrations: { ...MIGRATIONS, 2: broken } });
    expect(store.mode).toBe("memory");
    expect(store.fallback?.reason).toBe("migration-failed");
    expect(store.fallback?.detail).toMatch(/couldn't be upgraded.*bad record/);
    const again = await IdbStore.open({ name });
    expect((await again.getRecord("a"))?.id).toBe("a");
    again.close();
  });

  test("IndexedDB in use: no fallback; Workspace.fallback mirrors the store", async () => {
    const store = await openStore({ name: freshName() });
    expect(store.mode).toBe("idb");
    expect(store.fallback).toBeUndefined();
    const memory = new MemoryStore({ fallback: { reason: "no-indexeddb", detail: "none" } });
    expect((await Workspace.open({ store: memory })).fallback).toEqual({ reason: "no-indexeddb", detail: "none" });
    expect((await Workspace.open({ store: new MemoryStore() })).fallback).toBeUndefined();
  });
});

describe("undo history bounded by size", () => {
  const entry = (label: string, text = ""): HistoryEntry => ({
    ops: [{ op: "replace", path: "/data/description", value: text }],
    inverse: [{ op: "replace", path: "/data/description", value: "" }],
    label,
    decisions: [],
  });

  test("entryBytes is 2 bytes per UTF-16 unit of ops, inverse, decisions and label", () => {
    const e = entry("Edit", "abc");
    const units = JSON.stringify(e.ops).length + JSON.stringify(e.inverse).length + JSON.stringify(e.decisions).length + 4;
    expect(entryBytes(e)).toBe(2 * units);
    const withPicture: HistoryEntry = { ...e, image: { before: new Uint8Array(1000), after: undefined } };
    expect(entryBytes(withPicture)).toBe(2 * units + 1000); // a replaced picture kept for undo counts byte for byte
  });

  test("past the byte cap the oldest entries go; the newest always stays", () => {
    const big = "x".repeat(1000);
    const one = entryBytes(entry("1", big));
    const h = new History(500, one * 3);
    for (const l of ["1", "2", "3", "4", "5"]) h.push(entry(l, big));
    expect(h.size).toBe(3);
    expect(h.bytes).toBe(one * 3);
    expect([h.undo()?.label, h.undo()?.label, h.undo()?.label, h.undo()]).toEqual(["5", "4", "3", undefined]);
    const tiny = new History(500, 10);
    tiny.push(entry("huge", big));
    expect(tiny.size).toBe(1);
    tiny.push(entry("next", big));
    expect(tiny.size).toBe(1);
    expect(tiny.undo()?.label).toBe("next");
  });

  test("undo and redo move bytes between the stacks; a new edit drops the redo bytes", () => {
    const h = new History();
    h.push(entry("1", "aaaa"));
    h.push(entry("2", "bbbbbbbb"));
    const total = h.bytes;
    h.undo();
    expect(h.bytes).toBe(total);
    h.push(entry("3", "c"));
    expect(h.bytes).toBe(entryBytes(entry("1", "aaaa")) + entryBytes(entry("3", "c")));
    h.clear();
    expect(h.bytes).toBe(0);
  });
});

describe("idle working copies are evicted", () => {
  test("saved copies other than the kept one leave memory; unsaved ones stay; undo still works", async () => {
    const { ws } = await withCards(3, { autosaveMs: 60_000 });
    for (const id of ["id-1", "id-2", "id-3"]) await ws.card(id);
    await ws.edit("id-1", rename("One"), "Rename");
    await ws.edit("id-2", rename("Two"), "Rename");
    await ws.flush();
    await ws.edit("id-3", rename("Three, unsaved"), "Rename");
    expect(ws.unsaved()).toEqual(["id-3"]);
    expect(ws.evictIdle(["id-1"])).toEqual(["id-2"]);
    expect(ws.openCount).toBe(2);
    expect(ws.canUndo("id-2")).toBe(true);
    expect(nameOf((await ws.card("id-2"))?.card)).toBe("Two");
    expect(await ws.undo("id-2")).toBe(true);
    expect(nameOf((await ws.card("id-2"))?.card)).toBe("Card 2");
    expect(nameOf((await ws.card("id-3"))?.card)).toBe("Three, unsaved");
  });

  test("an edit already running when its card is evicted still lands and is saved", async () => {
    const { ws, store } = await withCards(1);
    await ws.card("id-1");
    const editing = ws.edit("id-1", rename("During eviction"), "Rename");
    expect(ws.evictIdle([])).toEqual(["id-1"]);
    await editing;
    await ws.flush();
    expect(nameOf((await store.getRecord("id-1"))?.card)).toBe("During eviction");
    expect(ws.canUndo("id-1")).toBe(true);
  });

  test("reload and remove drop parked histories too", async () => {
    const { ws } = await withCards(2);
    await ws.edit("id-1", rename("A"), "Rename");
    await ws.edit("id-2", rename("B"), "Rename");
    await ws.flush();
    ws.evictIdle([]);
    await ws.remove(["id-2"]);
    expect(ws.canUndo("id-2")).toBe(false);
    await ws.reload();
    expect(ws.canUndo("id-1")).toBe(false);
  });
});

describe("unsaved()", () => {
  test("lists cards with a waiting change or a failed write, and nothing once stored", async () => {
    const store = new FlakyStore();
    const { ws } = await withCards(2, { autosaveMs: 60_000, store });
    await ws.edit("id-1", rename("Waiting"), "Rename");
    expect(ws.unsaved()).toEqual(["id-1"]);
    store.failing = true;
    await ws.flush();
    expect(ws.saveState("id-1")).toBe("failed");
    expect(ws.unsaved()).toEqual(["id-1"]);
    store.failing = false;
    await ws.flush();
    expect(ws.unsaved()).toEqual([]);
  });
});

describe("restore and reset check the editing lock before each write", () => {
  test("restore stops with NotEditorError when the tab lost the lock during a conflict question", async () => {
    const { ws, store } = await withCards(2);
    const { bytes } = await ws.backup();
    await ws.edit("id-1", rename("Mine"), "Rename");
    await ws.flush();
    let editor = true;
    ws.setWriteCheck(() => editor);
    const asked: string[] = [];
    const restoring = ws.restore(bytes, async (id) => {
      asked.push(id);
      editor = false; // another tab took over while the dialog was open
      return "replace";
    });
    await expect(restoring).rejects.toBeInstanceOf(NotEditorError);
    await expect(ws.restore(bytes, async () => "replace")).rejects.toThrow(
      "This tab is no longer the editor: another tab took over editing. Nothing was restored.",
    );
    expect(asked).toEqual(["id-1"]);
    expect(nameOf((await store.getRecord("id-1"))?.card)).toBe("Mine");
  });

  test("the stop message counts what was restored before it", async () => {
    const source = await withCards(2);
    const { bytes } = await source.ws.backup();
    const { ws } = await withCards(1); // id-1 here clashes; id-2 is new
    let editor = true;
    ws.setWriteCheck(() => editor);
    const restoring = ws.restore(bytes, async () => {
      editor = false;
      return "replace";
    });
    await expect(restoring).rejects.toThrow(
      "This tab is no longer the editor: another tab took over editing. The restore stopped after 0 of 2 cards; restore the rest in the tab that edits now.",
    );
  });

  test("while writes are paused (the lock is checking) restore waits, then goes on as the editor", async () => {
    const source = await withCards(1);
    const { bytes } = await source.ws.backup();
    const { ws } = await withCards(0);
    let state: "editor" | "checking" = "checking";
    ws.setWriteCheck(() => state === "editor");
    ws.pauseWrites();
    let done = false;
    const restoring = ws.restore(bytes, async () => "replace").then((r) => {
      done = true;
      return r;
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(done).toBe(false);
    state = "editor";
    ws.resumeWrites();
    expect((await restoring).imported).toEqual(["id-1"]);
  });

  test("... and stops when the check ends read-only", async () => {
    const source = await withCards(1);
    const { bytes } = await source.ws.backup();
    const { ws } = await withCards(0);
    ws.setWriteCheck(() => false);
    ws.pauseWrites();
    const restoring = ws.restore(bytes, async () => "replace");
    await new Promise((r) => setTimeout(r, 20));
    ws.resumeWrites();
    await expect(restoring).rejects.toBeInstanceOf(NotEditorError);
    expect(await ws.summaries()).toEqual([]);
  });

  test("reset refuses when the tab is no longer the editor, and leaves the card as it was", async () => {
    const { ws, store } = await withCards(1);
    await ws.edit("id-1", rename("Edited"), "Rename");
    await ws.flush();
    ws.setWriteCheck(() => false);
    await expect(ws.reset("id-1")).rejects.toThrow("This tab is no longer the editor: another tab took over editing. The card was not reset.");
    expect(nameOf((await store.getRecord("id-1"))?.card)).toBe("Edited");
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("Edited");
    ws.setWriteCheck(undefined);
    await ws.reset("id-1");
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("Card 1");
  });
});

describe("restore checks the backup instead of trusting it", () => {
  async function tamper(change: (files: Record<string, Uint8Array>) => void) {
    let n = 0;
    const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
    await ws.importFiles([jsonFile("k.json", v3Card())]); // the nsfw tag: one pending judgement
    const files = unzipSync((await ws.backup()).bytes);
    change(files);
    return zipSync(files);
  }
  const json = (bytes: Uint8Array | undefined) => JSON.parse(new TextDecoder().decode(bytes));

  test("the list row is recomputed: name, errors, pending and picture come from the card itself", async () => {
    const bytes = await tamper((files) => {
      const cardFile = json(files["cards/id-1/card.json"]);
      cardFile.record.summary = { ...cardFile.record.summary, name: "Forged", errors: 7, pending: 0, hasImage: true, creator: "nobody" };
      files["cards/id-1/card.json"] = strToU8(JSON.stringify(cardFile));
    });
    const restored = readBackup(bytes).cards[0]!;
    expect(restored.ok && restored.card.record.summary).toMatchObject({ name: "Kaylee", creator: "sam", errors: 0, pending: 1, hasImage: false });
    const other = await Workspace.open({ store: new MemoryStore() });
    await other.restore(bytes, async () => "replace");
    expect((await other.summaries())[0]).toMatchObject({ name: "Kaylee", pending: 1, errors: 0, hasImage: false });
  });

  test("assetFiles are kept through backup and restore, and a malformed list fails that card", async () => {
    const kept = await tamper((files) => {
      const cardFile = json(files["cards/id-1/card.json"]);
      cardFile.record.assetFiles = ["embeded://assets/icon/images/a.png"];
      files["cards/id-1/card.json"] = strToU8(JSON.stringify(cardFile));
    });
    const restored = readBackup(kept).cards[0]!;
    expect(restored.ok && restored.card.record.assetFiles).toEqual(["embeded://assets/icon/images/a.png"]);
    const bad = await tamper((files) => {
      const cardFile = json(files["cards/id-1/card.json"]);
      cardFile.record.assetFiles = ["x", 3];
      files["cards/id-1/card.json"] = strToU8(JSON.stringify(cardFile));
    });
    expect(readBackup(bad).cards[0]).toMatchObject({ ok: false, reason: "card.json has assetFiles that aren't a list of distinct file keys." });
  });

  test("a sidecar of the wrong shape fails that card with the reason", async () => {
    const cases: [unknown, string][] = [
      [[], "no report with a list of changes"],
      [{ report: { changes: [{ id: "x" }] }, pending: [], decisions: {} }, "a change without its id, step, path or message"],
      [{ report: { changes: [] }, pending: ["ghost"], decisions: {} }, "pending ghost is not a judgement of the report"],
      [{ report: { changes: [] }, pending: [], decisions: { ghost: { kind: "accept" } } }, "decision ghost names no change of the report"],
    ];
    for (const [sidecar, reason] of cases) {
      const bytes = await tamper((files) => { files["cards/id-1/sidecar.json"] = strToU8(JSON.stringify(sidecar)); });
      const other = await Workspace.open({ store: new MemoryStore() });
      const result = await other.restore(bytes, async () => "replace");
      expect(result.failed).toEqual([{ fileName: "cards/id-1", reason: `sidecar.json has the wrong shape: ${reason}.` }]);
    }
  });

  test("checkSidecar accepts what the workspace writes, and refuses a bad decision", async () => {
    let n = 0;
    const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    const sidecar = (await ws.card("id-1"))!.upgrade!;
    expect(checkSidecar(structuredClone(sidecar))).toEqual(sidecar);
    const id = sidecar.pending[0]!;
    expect(() => checkSidecar({ ...sidecar, decisions: { [id]: { kind: "edit" } } })).toThrow(`decision ${id} is not accept, reject or edit with a value`);
    expect(() => checkSidecar({ ...sidecar, pending: [id, id] })).toThrow("pending names a change twice");
  });
});
```

Append to `packages/workspace/test/lock.test.ts` (it uses that file's own `clock()` and `hub()` helpers), and flush before the backup in two existing tests (restore now recomputes each list row, so the source side's rows must be current too):

`packages/workspace/test/lock.test.ts`:
```diff
--- a/packages/workspace/test/lock.test.ts
+++ b/packages/workspace/test/lock.test.ts
@@ -284,3 +284,24 @@ describe("EditorLock safety", () => {
     expect([a.state, b.state]).toEqual(["read-only", "editor"]);
   });
 });
+
+describe("EditorLock gap rule", () => {
+  test("a stall of exactly timeoutMs counts as a gap (>=), as a read-only tab's promotion does", async () => {
+    const c = clock();
+    const h = hub();
+    let stalled = false;
+    const interval = ((fn: () => void, ms: number) =>
+      c.setInterval(() => {
+        if (!stalled) fn();
+      }, ms)) as unknown as typeof globalThis.setInterval;
+    const a = new EditorLock(h.channel(), { heartbeatMs: 100, timeoutMs: 300, now: c.now, setInterval: interval, clearInterval: c.clearInterval, tabId: "a" });
+    void a.start();
+    await c.advance(300);
+    expect(a.state).toBe("editor");
+    stalled = true;
+    await c.advance(299);
+    expect(a.check()).toBe("editor"); // 299 ms since the last tick: no gap
+    await c.advance(1);
+    expect(a.check()).toBe("checking"); // exactly 300 ms
+  });
+});
```
`packages/workspace/test/backup.test.ts`:
```diff
--- a/packages/workspace/test/backup.test.ts
+++ b/packages/workspace/test/backup.test.ts
@@ -65,6 +65,8 @@ describe("backup", () => {
   test("restore into an empty workspace gives the same cards", async () => {
     const ws = await filled();
     await ws.edit("id-1", [{ op: "replace", path: "/data/name", value: "Kay" }], "Rename");
+    // Restore recomputes each list row; the autosave makes this side's row current too.
+    await ws.flush();
     const { bytes } = await ws.backup();
     const other = await fresh();
     const result = await other.restore(bytes, async () => {
```
`packages/workspace/test/property.test.ts`:
```diff
--- a/packages/workspace/test/property.test.ts
+++ b/packages/workspace/test/property.test.ts
@@ -136,6 +136,8 @@ test("backup → restore is byte-identical for originals and deep-equal for card
         if (s.decide !== "none") await (s.decide === "reject" ? ws.reject(id, RATING) : ws.accept(id, RATING));
         if (s.decide === "finish") await ws.finishReview(id);
       }
+      // Restore recomputes each list row; the autosave makes this side's rows current too.
+      await ws.flush();
       const { bytes } = await ws.backup();
       const other = await Workspace.open({ store: new MemoryStore() });
       const result = await other.restore(bytes, async () => "replace");
```

Run: `pnpm vitest run --project workspace`
Expected: FAIL: the 22 new tests in `followups.test.ts` and `lock.test.ts` fail (`openStore` has no `fallback`, `entryBytes` / `evictIdle` / `NotEditorError` / `checkSidecar` don't exist, a stall of exactly 300 ms is no gap); every other workspace test passes (the try run: `Tests  22 failed | 210 passed (232)`).

- [ ] **Step 2: Implement the workspace side**

`packages/workspace/src/store.ts`:
```diff
--- a/packages/workspace/src/store.ts
+++ b/packages/workspace/src/store.ts
@@ -1,6 +1,15 @@
 import type { Binaries } from "@ccedit/core";
 import type { CardId, CardRecord, CardSummary, OriginalRecord, StorageMode, StoredCard } from "./types.ts";
 
+/** Why the workspace keeps cards in memory instead of IndexedDB (openStore's fallback). */
+export type FallbackReason = "no-indexeddb" | "probe-failed" | "open-failed" | "migration-failed";
+
+export interface StoreFallback {
+  reason: FallbackReason;
+  /** The browser's message, or what didn't answer in time. */
+  detail: string;
+}
+
 /**
  * Where cards rest. Every method resolves with copies: changing a returned object never changes what is stored.
  * - putCard writes a whole NEW card: record, original and binaries in one transaction. On an existing id it is only
@@ -18,6 +27,8 @@ export interface Store {
   readonly mode: StorageMode;
   /** True when the store can be read but not written (an IndexedDB database from a newer app version). */
   readonly readOnly: boolean;
+  /** Set on the MemoryStore openStore falls back to: why IndexedDB isn't used. */
+  readonly fallback?: StoreFallback | undefined;
   listSummaries(): Promise<CardSummary[]>;
   getRecord(id: CardId): Promise<CardRecord | undefined>;
   getOriginal(id: CardId): Promise<OriginalRecord | undefined>;
```
`packages/workspace/src/memory-store.ts`:
```diff
--- a/packages/workspace/src/memory-store.ts
+++ b/packages/workspace/src/memory-store.ts
@@ -1,15 +1,21 @@
 import type { Binaries } from "@ccedit/core";
-import { binariesFrom, binaryEntries, IMAGE_KEY, type Store } from "./store.ts";
+import { binariesFrom, binaryEntries, IMAGE_KEY, type Store, type StoreFallback } from "./store.ts";
 import type { CardId, CardRecord, CardSummary, OriginalRecord, StoredCard } from "./types.ts";
 
 /** A Store in memory: for tests, and when the browser won't keep data. Values are cloned in and out, as IndexedDB does. */
 export class MemoryStore implements Store {
   readonly mode = "memory" as const;
   readonly readOnly: boolean = false;
+  /** Why openStore chose memory; undefined for a MemoryStore made on purpose (tests). */
+  readonly fallback: StoreFallback | undefined;
   readonly #records = new Map<CardId, CardRecord>();
   readonly #originals = new Map<CardId, OriginalRecord>();
   readonly #binaries = new Map<CardId, Map<string, Uint8Array>>();
 
+  constructor(options: { fallback?: StoreFallback } = {}) {
+    this.fallback = options.fallback;
+  }
+
   async listSummaries(): Promise<CardSummary[]> {
     return [...this.#records.values()].map((r) => structuredClone(r.summary));
   }
```
`packages/workspace/src/idb-store.ts`:
```diff
--- a/packages/workspace/src/idb-store.ts
+++ b/packages/workspace/src/idb-store.ts
@@ -63,6 +63,14 @@ export async function copyForward(tx: UpgradeTx, from: string, to: string, trans
   await source.clear();
 }
 
+/** A migration threw: the upgrade was aborted and the database is still at its old version with its old records. */
+export class MigrationError extends Error {
+  constructor(cause: unknown) {
+    super(`The workspace database couldn't be upgraded to this version of the editor (it was left as it was): ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
+    this.name = "MigrationError";
+  }
+}
+
 export class ReadOnlyStoreError extends Error {
   constructor() {
     super("This workspace was saved by a newer version of the editor, so it is open read-only here.");
@@ -116,7 +124,8 @@ async function openUpgraded(name: string, version: number, migrations: Readonly<
       },
     });
   } catch (e) {
-    throw failure ?? e;
+    if (failure !== undefined) throw new MigrationError(failure);
+    throw e;
   }
 }
```
`packages/workspace/src/open.ts`:
```diff
--- a/packages/workspace/src/open.ts
+++ b/packages/workspace/src/open.ts
@@ -1,6 +1,6 @@
-import { IdbStore, type IdbStoreOptions } from "./idb-store.ts";
+import { IdbStore, MigrationError, type IdbStoreOptions } from "./idb-store.ts";
 import { MemoryStore } from "./memory-store.ts";
-import type { Store } from "./store.ts";
+import type { Store, StoreFallback } from "./store.ts";
 
 export const PROBE_DB = "ccedit-probe";
 
@@ -21,10 +21,11 @@ function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
   });
 }
 
-/** Open a throwaway database and write one record; true if the browser lets the page keep data. */
-async function probe(name: string): Promise<boolean> {
-  const factory = globalThis.indexedDB as IDBFactory | undefined;
-  if (!factory) return false;
+const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
+
+/** Open a throwaway database and write one record; resolves when the browser lets the page keep data, rejects
+ * with the browser's reason when it doesn't. */
+async function probe(factory: IDBFactory, name: string): Promise<true> {
   const db = await new Promise<IDBDatabase>((resolve, reject) => {
     const request = factory.open(name, 1);
     request.onupgradeneeded = () => request.result.createObjectStore("probe");
@@ -53,21 +54,38 @@ export interface OpenStoreOptions extends IdbStoreOptions {
   timeoutMs?: number;
 }
 
-/** The IndexedDB store when the probe (open a test database, one write) succeeds; otherwise a MemoryStore. */
+/** A MemoryStore that says why IndexedDB isn't used. */
+const fallBack = (fallback: StoreFallback): MemoryStore => new MemoryStore({ fallback });
+
+/**
+ * The IndexedDB store when the probe (open a test database, one write) succeeds; otherwise a MemoryStore whose
+ * `fallback` says why: no IndexedDB at all, the probe failed (or didn't answer within timeoutMs), opening the
+ * editor's database failed (or didn't answer), or upgrading it to this version's schema failed (the database is
+ * left as it was).
+ */
 export async function openStore(options: OpenStoreOptions = {}): Promise<Store> {
   const ms = options.timeoutMs ?? 5000;
+  const factory = globalThis.indexedDB as IDBFactory | undefined;
+  if (!factory) return fallBack({ reason: "no-indexeddb", detail: "This browser offers no IndexedDB here." });
+  try {
+    if (!(await within(probe(factory, options.probeName ?? PROBE_DB), ms))) {
+      return fallBack({ reason: "probe-failed", detail: `IndexedDB didn't answer a test write within ${ms} ms.` });
+    }
+  } catch (e) {
+    return fallBack({ reason: "probe-failed", detail: message(e) });
+  }
+  const opening = IdbStore.open(options);
   try {
-    if (!(await within(probe(options.probeName ?? PROBE_DB), ms))) return new MemoryStore();
-    const opening = IdbStore.open(options);
     const store = await within(opening, ms);
     if (!store) {
       // Too late: if the open succeeds after all, don't leave its connection open.
       opening.then((s) => s.close(), () => undefined);
-      return new MemoryStore();
+      return fallBack({ reason: "open-failed", detail: `The editor's database didn't open within ${ms} ms.` });
     }
     return store;
-  } catch {
-    return new MemoryStore();
+  } catch (e) {
+    if (e instanceof MigrationError) return fallBack({ reason: "migration-failed", detail: e.message });
+    return fallBack({ reason: "open-failed", detail: message(e) });
   }
 }
```
`packages/workspace/src/lock.ts`:
```diff
--- a/packages/workspace/src/lock.ts
+++ b/packages/workspace/src/lock.ts
@@ -171,11 +171,12 @@ export class EditorLock {
     for (const l of [...this.#listeners]) l(state);
   }
 
-  /** An editor (or a checking tab) whose own timer didn't run for timeoutMs stalled: check (again) before going on. */
+  /** An editor (or a checking tab) whose own timer didn't run for timeoutMs stalled: check (again) before going on.
+   * Exactly timeoutMs counts as a gap: by then a read-only tab may already have promoted itself (its rule is >=). */
   #detectGap(): void {
     if (this.#state === "read-only") return;
     const now = this.#now();
-    if (now - this.#lastTick <= this.#timeoutMs) return;
+    if (now - this.#lastTick < this.#timeoutMs) return;
     if (this.#state === "editor") this.#claimBefore = this.#lastTick;
     this.#checkFrom = now;
     this.#lastTick = now;
```
`packages/workspace/src/history.ts`:
```diff
--- a/packages/workspace/src/history.ts
+++ b/packages/workspace/src/history.ts
@@ -26,6 +26,23 @@ export interface HistoryEntry {
 
 export const HISTORY_CAP = 500;
 
+/**
+ * The most undo + redo history one card keeps, by entryBytes() (16 MiB). Past it the oldest entries go, but the
+ * newest one always stays, however large, so the last change can be undone.
+ */
+export const HISTORY_BYTES = 16 * 1024 * 1024;
+
+/**
+ * An entry's estimated size in memory: 2 bytes per UTF-16 code unit of its ops, inverse and decisions as JSON, plus
+ * its label, plus the bytes of the pictures it keeps for undo (`image`). JavaScript strings are UTF-16, and an edit's
+ * cost is dominated by the strings it carries (a replaced description is held twice: in ops and in inverse); object
+ * overhead is ignored, so this is a floor, not exact.
+ */
+export function entryBytes(entry: HistoryEntry): number {
+  const units = JSON.stringify(entry.ops).length + JSON.stringify(entry.inverse).length + JSON.stringify(entry.decisions).length + entry.label.length;
+  return 2 * units + (entry.image?.before?.byteLength ?? 0) + (entry.image?.after?.byteLength ?? 0);
+}
+
 /** The op that undoes `op` on `doc` (the document before `op`), or undefined when `op` changes nothing. */
 function inverseOf(doc: Json, op: PatchOp): PatchOp | undefined {
   const segs = parsePointer(op.path);
@@ -55,35 +72,48 @@ export function applyWithInverse<T extends Json>(doc: T, ops: readonly PatchOp[]
   return { doc: cur, inverse };
 }
 
-/** Undo and redo stacks of one card. Session memory only. */
+interface Sized {
+  entry: HistoryEntry;
+  bytes: number;
+}
+
+/** Undo and redo stacks of one card, bounded by entry count and by entryBytes(). Session memory only. */
 export class History {
-  readonly #undo: HistoryEntry[] = [];
-  readonly #redo: HistoryEntry[] = [];
+  readonly #undo: Sized[] = [];
+  readonly #redo: Sized[] = [];
   readonly #cap: number;
+  readonly #maxBytes: number;
+  #bytes = 0;
 
-  constructor(cap = HISTORY_CAP) {
+  constructor(cap = HISTORY_CAP, maxBytes = HISTORY_BYTES) {
     this.#cap = cap;
+    this.#maxBytes = maxBytes;
   }
 
-  /** Record a new edit; drops the redo stack and, past the cap, the oldest entry. */
+  /** Record a new edit; drops the redo stack and, past the count or byte cap, the oldest entries (never this one). */
   push(entry: HistoryEntry): void {
-    this.#undo.push(entry);
-    if (this.#undo.length > this.#cap) this.#undo.shift();
+    for (const r of this.#redo) this.#bytes -= r.bytes;
     this.#redo.length = 0;
+    const bytes = entryBytes(entry);
+    this.#undo.push({ entry, bytes });
+    this.#bytes += bytes;
+    while (this.#undo.length > this.#cap || (this.#bytes > this.#maxBytes && this.#undo.length > 1)) {
+      this.#bytes -= this.#undo.shift()!.bytes;
+    }
   }
 
   /** The entry to undo (moved to the redo stack), or undefined. */
   undo(): HistoryEntry | undefined {
     const e = this.#undo.pop();
     if (e) this.#redo.push(e);
-    return e;
+    return e?.entry;
   }
 
   /** The entry to redo (moved back to the undo stack), or undefined. */
   redo(): HistoryEntry | undefined {
     const e = this.#redo.pop();
     if (e) this.#undo.push(e);
-    return e;
+    return e?.entry;
   }
 
   get canUndo(): boolean {
@@ -98,9 +128,15 @@ export class History {
     return this.#undo.length;
   }
 
+  /** The estimated size of both stacks (entryBytes). */
+  get bytes(): number {
+    return this.#bytes;
+  }
+
   clear(): void {
     this.#undo.length = 0;
     this.#redo.length = 0;
+    this.#bytes = 0;
   }
 }
```
`packages/workspace/src/autosave.ts`:
```diff
--- a/packages/workspace/src/autosave.ts
+++ b/packages/workspace/src/autosave.ts
@@ -146,6 +146,11 @@ export class Autosave {
     }));
   }
 
+  /** Cards with something not yet stored: a change waiting, being written, or a failed write. */
+  unsaved(): CardId[] {
+    return [...this.#slots].filter(([, slot]) => slot.dirty || slot.writing !== undefined || slot.state !== "saved").map(([id]) => id);
+  }
+
   /** Forget a card (removed, or replaced by a write that already happened). Its state becomes "saved". */
   forget(id: CardId): void {
     const slot = this.#slots.get(id);
```
`packages/workspace/src/backup.ts`:
```diff
--- a/packages/workspace/src/backup.ts
+++ b/packages/workspace/src/backup.ts
@@ -3,6 +3,7 @@ import { sha256 } from "@noble/hashes/sha2.js";
 import { bytesToHex } from "@noble/hashes/utils.js";
 import { isObject } from "@ccedit/core";
 import { binariesFrom, binaryEntries } from "./store.ts";
+import { summarize } from "./summary.ts";
 import type { CardId, CardRecord, OriginalRecord, StoredCard, UpgradeSidecar } from "./types.ts";
 
 export const BACKUP_FORMAT = 1;
@@ -90,6 +91,43 @@ const parse = (bytes: Uint8Array | undefined, what: string): unknown => {
   }
 };
 
+const CHANGE_KINDS = new Set(["mechanical", "judgement", "loss", "info"]);
+const DECISION_KINDS = new Set(["accept", "reject", "edit"]);
+const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
+
+/**
+ * The shape the review needs from a sidecar, checked instead of trusted: a report whose changes each have an id,
+ * step, kind, path and message (alternatives, when present, an array); pending ids naming judgements of that report,
+ * each once; decisions keyed by change ids, each accept, reject or edit-with-a-value. Throws with what is wrong.
+ */
+export function checkSidecar(value: unknown): UpgradeSidecar {
+  const wrong = (what: string): never => {
+    throw new Error(`sidecar.json has the wrong shape: ${what}.`);
+  };
+  if (!isObject(value) || !isObject(value.report) || !Array.isArray(value.report.changes)) return wrong("no report with a list of changes");
+  const kinds = new Map<string, string>();
+  for (const c of value.report.changes) {
+    if (!isObject(c) || typeof c.id !== "string" || typeof c.step !== "string" || typeof c.path !== "string" || typeof c.message !== "string") {
+      return wrong("a change without its id, step, path or message");
+    }
+    if (typeof c.kind !== "string" || !CHANGE_KINDS.has(c.kind)) return wrong(`change ${c.id} has no known kind`);
+    if (c.alternatives !== undefined && !Array.isArray(c.alternatives)) return wrong(`change ${c.id} has alternatives that aren't a list`);
+    if (kinds.has(c.id)) return wrong(`change ${c.id} appears twice`);
+    kinds.set(c.id, c.kind);
+  }
+  if (!isStringArray(value.pending)) return wrong("pending is not a list of change ids");
+  if (new Set(value.pending).size !== value.pending.length) return wrong("pending names a change twice");
+  for (const id of value.pending) if (kinds.get(id) !== "judgement") return wrong(`pending ${id} is not a judgement of the report`);
+  if (!isObject(value.decisions)) return wrong("decisions is not an object");
+  for (const [id, d] of Object.entries(value.decisions)) {
+    if (!kinds.has(id)) return wrong(`decision ${id} names no change of the report`);
+    if (!isObject(d) || typeof d.kind !== "string" || !DECISION_KINDS.has(d.kind) || (d.kind === "edit" && !Object.hasOwn(d, "value"))) {
+      return wrong(`decision ${id} is not accept, reject or edit with a value`);
+    }
+  }
+  return value as unknown as UpgradeSidecar;
+}
+
 function readCard(files: Record<string, Uint8Array>, id: string): StoredCard {
   if (!ID.test(id)) throw new Error("The card id is not a plain id.");
   const dir = `cards/${id}/`;
@@ -101,11 +139,16 @@ function readCard(files: Record<string, Uint8Array>, id: string): StoredCard {
     throw new Error("card.json has the wrong shape.");
   }
   if (typeof meta.fileName !== "string" || typeof meta.sha256 !== "string") throw new Error("card.json has no original file name or fingerprint.");
+  if (typeof meta.form !== "string") throw new Error("card.json has no source form for the original.");
+  // The Assets tab's file keys (kept: backups keep removed asset files, so undo and a later export still know them).
+  if (record.assetFiles !== undefined && (!isStringArray(record.assetFiles) || new Set(record.assetFiles).size !== record.assetFiles.length)) {
+    throw new Error("card.json has assetFiles that aren't a list of distinct file keys.");
+  }
   const bytes = files[`${dir}original/${originalName(meta.fileName)}`];
   if (!bytes) throw new Error("The original file is missing.");
   if (bytesToHex(sha256(bytes)) !== meta.sha256) throw new Error("The original file doesn't match its fingerprint.");
   const sidecarBytes = files[`${dir}sidecar.json`];
-  const upgrade = sidecarBytes ? (parse(sidecarBytes, "sidecar.json") as UpgradeSidecar) : undefined;
+  const upgrade = sidecarBytes ? checkSidecar(parse(sidecarBytes, "sidecar.json")) : undefined;
   const entries: [string, Uint8Array][] = [];
   for (const [path, data] of Object.entries(files)) {
     if (!path.startsWith(`${dir}binaries/`)) continue;
@@ -113,11 +156,19 @@ function readCard(files: Record<string, Uint8Array>, id: string): StoredCard {
     if (key === undefined) throw new Error(`${path} is not a binaries file this editor writes.`);
     entries.push([key, data]);
   }
-  return {
-    record: { ...record, ...(upgrade ? { upgrade } : {}) },
-    original: { ...meta, bytes },
-    binaries: binariesFrom(entries),
-  };
+  const binaries = binariesFrom(entries);
+  // The list row is recomputed from what was read (name, errors, pending, picture), never taken from the backup.
+  const { summary: old, ...rest } = record;
+  const plain = { ...rest, ...(upgrade ? { upgrade } : {}) };
+  const updatedAt = typeof old.updatedAt === "string" ? old.updatedAt : typeof meta.importedAt === "string" ? meta.importedAt : "";
+  const rev = old.imageRev;
+  const summary = summarize(plain, {
+    form: meta.form,
+    hasImage: binaries.image !== undefined,
+    updatedAt,
+    ...(typeof rev === "number" && Number.isSafeInteger(rev) && rev >= 0 ? { imageRev: rev } : {}),
+  });
+  return { record: { ...plain, summary }, original: { ...meta, bytes }, binaries };
 }
 
 /** Read a backup zip. Throws BackupError when the file as a whole can't be used; a bad card fails only itself. */
```
`packages/workspace/src/workspace.ts`:
```diff
--- a/packages/workspace/src/workspace.ts
+++ b/packages/workspace/src/workspace.ts
@@ -9,7 +9,7 @@ import { History, applyWithInverse, withDecisionStates, type DecisionStep, type
 import { openStore } from "./open.ts";
 import { liftOriginal, originalOf, recordOf, takeOps } from "./original-ops.ts";
 import { decisionStep, editOps, judgementOf, pendingInStep, rejectOps, requirePending } from "./review.ts";
-import { IMAGE_KEY, type Store } from "./store.ts";
+import { IMAGE_KEY, type Store, type StoreFallback } from "./store.ts";
 import { summarize } from "./summary.ts";
 import type { CardId, CardRecord, CardSummary, Decision, OriginalRecord, SaveState, StorageMode, StoredCard, UpgradeSidecar } from "./types.ts";
 
@@ -43,6 +43,17 @@ interface Working {
   history: History;
 }
 
+/**
+ * This tab may no longer write: its editing lock went to another tab (setWriteCheck's check said no and writes are
+ * not paused for a check). Restore and reset stop with it instead of overwriting the other tab's edits.
+ */
+export class NotEditorError extends Error {
+  constructor(detail = "") {
+    super(`This tab is no longer the editor: another tab took over editing.${detail ? ` ${detail}` : ""}`);
+    this.name = "NotEditorError";
+  }
+}
+
 export class ReadOnlyWorkspaceError extends Error {
   constructor() {
     super("This workspace is read-only: it was saved by a newer version of the editor. Nothing can be changed here; back it up or use the newer version.");
@@ -72,6 +83,12 @@ export class Workspace {
   readonly #open = new Map<CardId, Working>();
   readonly #autosave: Autosave;
   readonly #removals = new Map<CardId, number>();
+  /** Undo histories of cards whose working copy was evicted (evictIdle), back in use when the card is read again.
+   * The History object also identifies the evicted copy: a change still running on it may take it back (#change). */
+  readonly #parked = new Map<CardId, History>();
+  #writeCheck: (() => boolean) | undefined;
+  /** restore / reset waiting for resumeWrites() (the lock's check after a stall). */
+  #resumed: (() => void)[] = [];
   /** The card list, read from the store once at open (and on reload), then kept current by every change here. */
   #summaries = new Map<CardId, CardSummary>();
 
@@ -100,6 +117,11 @@ export class Workspace {
     return this.#store.mode;
   }
 
+  /** Why cards are kept in memory (the store openStore fell back to), or undefined. */
+  get fallback(): StoreFallback | undefined {
+    return this.#store.fallback;
+  }
+
   /** Mirrors the store: when true, every operation that would change a card rejects with ReadOnlyWorkspaceError. */
   get readOnly(): boolean {
     return this.#store.readOnly;
@@ -154,7 +176,8 @@ export class Workspace {
     // Another call may have opened it while we waited.
     const raced = this.#open.get(id);
     if (raced) return raced;
-    const w: Working = { record, history: new History() };
+    const w: Working = { record, history: this.#parked.get(id) ?? new History() };
+    this.#parked.delete(id);
     this.#open.set(id, w);
     return w;
   }
@@ -188,6 +211,16 @@ export class Workspace {
 
   /** Make `card` / `sidecar` the working copy, record `entry` for undo, and schedule the autosave. */
   #change(id: CardId, w: Working, card: JsonObject, sidecar: UpgradeSidecar | undefined, entry?: HistoryEntry): void {
+    const current = this.#open.get(id);
+    if (current === undefined) {
+      // Evicted while this change was being made: `w` is still what is stored (only saved copies are evicted),
+      // so it becomes the working copy again, with its history.
+      if (this.#parked.get(id) !== w.history) throw new Error(`The card ${id} was removed or replaced meanwhile; nothing was changed.`);
+      this.#parked.delete(id);
+      this.#open.set(id, w);
+    } else if (current !== w) {
+      throw new Error(`The card ${id} was re-read meanwhile; nothing was changed. Try again.`);
+    }
     const record = withUpgrade({ ...w.record, card }, sidecar);
     w.record = { ...record, summary: { ...record.summary, updatedAt: this.#now() } };
     this.#summaries.set(id, w.record.summary);
@@ -236,9 +269,14 @@ export class Workspace {
     this.#change(id, w, doc, w.record.upgrade, { ops: mine, inverse, label, decisions: [] });
   }
 
+  /** The working copy if one is open, or read back when only its history is parked (evicted); else undefined. */
+  async #withHistory(id: CardId): Promise<Working | undefined> {
+    return this.#open.get(id) ?? (this.#parked.has(id) ? this.#working(id) : undefined);
+  }
+
   async undo(id: CardId): Promise<boolean> {
     this.#writable();
-    const w = this.#open.get(id);
+    const w = await this.#withHistory(id);
     const entry = w?.history.undo();
     if (!w || !entry) return false;
     if (entry.image) {
@@ -258,7 +296,7 @@ export class Workspace {
 
   async redo(id: CardId): Promise<boolean> {
     this.#writable();
-    const w = this.#open.get(id);
+    const w = await this.#withHistory(id);
     const entry = w?.history.redo();
     if (!w || !entry) return false;
     if (entry.image) {
@@ -387,11 +425,11 @@ export class Workspace {
   }
 
   canUndo(id: CardId): boolean {
-    return this.#open.get(id)?.history.canUndo ?? false;
+    return (this.#open.get(id)?.history ?? this.#parked.get(id))?.canUndo ?? false;
   }
 
   canRedo(id: CardId): boolean {
-    return this.#open.get(id)?.history.canRedo ?? false;
+    return (this.#open.get(id)?.history ?? this.#parked.get(id))?.canRedo ?? false;
   }
 
   /** Record decisions (and apply `ops`) as one undoable step. */
@@ -481,14 +519,20 @@ export class Workspace {
     const fresh = recordOf(id, lifted, this.#now());
     const binaries = fresh.binaries;
     const record = { ...fresh.record, summary: { ...fresh.record.summary, imageRev: this.#nextImageRev(id) } };
+    const lost = "The card was not reset.";
+    await this.#mayWrite(lost);
     await this.#autosave.flush(id);
     // Removed while we waited: don't write or resurrect it.
     if (removed()) return;
+    // The lifting and the flush take time: the lock may have moved on meanwhile.
+    await this.#mayWrite(lost);
+    if (removed()) return;
     // No autosave of the old copy may land over the replacement while it is written.
     this.#autosave.forget(id);
     await this.#store.replaceCard(record, binaries);
     if (removed()) return;
     this.#autosave.forget(id);
+    this.#parked.delete(id);
     this.#open.set(id, { record, history: new History() });
     this.#summaries.set(id, record.summary);
     this.#events.emit({ type: "cardChanged", id });
@@ -581,49 +625,61 @@ export class Workspace {
    */
   async restore(bytes: Uint8Array, onConflict: (id: CardId, name: string) => Promise<"replace" | "keep-both">): Promise<ImportResult> {
     this.#writable();
+    await this.#mayWrite("Nothing was restored.");
     const backup = readBackup(bytes);
     const result: ImportResult = { imported: [], duplicates: [], failed: [] };
-    for (const entry of backup.cards) {
-      if (!entry.ok) {
-        result.failed.push({ fileName: entry.fileName, reason: entry.reason });
-        continue;
-      }
-      let card = entry.card;
-      const id = card.record.id;
-      let replacing = false;
-      try {
-        if (this.#open.has(id) || (await this.#store.getRecord(id))) {
-          try {
-            if ((await onConflict(id, card.record.summary.name)) === "keep-both") card = withId(card, this.#uuid());
-            else replacing = true;
-          } catch (e) {
-            result.failed.push({ fileName: `cards/${id}`, reason: `Restore of this card was cancelled: ${message(e)}` });
-            continue;
+    const stopped = () => `The restore stopped after ${result.imported.length} of ${backup.cards.length} cards; restore the rest in the tab that edits now.`;
+    try {
+      for (const entry of backup.cards) {
+        if (!entry.ok) {
+          result.failed.push({ fileName: entry.fileName, reason: entry.reason });
+          continue;
+        }
+        let card = entry.card;
+        const id = card.record.id;
+        let replacing = false;
+        try {
+          // A tab that lost the lock asks nothing more: the next card waits here or stops the restore.
+          await this.#mayWrite(stopped());
+          if (this.#open.has(id) || (await this.#store.getRecord(id))) {
+            try {
+              if ((await onConflict(id, card.record.summary.name)) === "keep-both") card = withId(card, this.#uuid());
+              else replacing = true;
+            } catch (e) {
+              result.failed.push({ fileName: `cards/${id}`, reason: `Restore of this card was cancelled: ${message(e)}` });
+              continue;
+            }
           }
+          // The answer may have come long after the question: is this tab still the editor?
+          await this.#mayWrite(stopped());
+          if (replacing) {
+            // An autosave of the old working copy must land before the replacement, never after it.
+            await this.#autosave.flush(id);
+            await this.#mayWrite(stopped());
+            this.#autosave.forget(id);
+            // New binaries under the same id: the thumbnail must load them.
+            card = { ...card, record: { ...card.record, summary: { ...card.record.summary, imageRev: this.#nextImageRev(id) } } };
+          }
+          await this.#store.putCard(card);
+        } catch (e) {
+          if (e instanceof NotEditorError) throw e;
+          result.failed.push({ fileName: card.original.fileName, reason: `The workspace couldn't store it: ${message(e)}` });
+          continue;
         }
         if (replacing) {
-          // An autosave of the old working copy must land before the replacement, never after it.
-          await this.#autosave.flush(id);
+          // The stored card is replaced: drop the working copy, its unsaved edits and its history.
           this.#autosave.forget(id);
-          // New binaries under the same id: the thumbnail must load them.
-          card = { ...card, record: { ...card.record, summary: { ...card.record.summary, imageRev: this.#nextImageRev(id) } } };
+          this.#open.delete(id);
+          this.#parked.delete(id);
+          this.#removals.set(id, (this.#removals.get(id) ?? 0) + 1);
         }
-        await this.#store.putCard(card);
-      } catch (e) {
-        result.failed.push({ fileName: card.original.fileName, reason: `The workspace couldn't store it: ${message(e)}` });
-        continue;
-      }
-      if (replacing) {
-        // The stored card is replaced: drop the working copy, its unsaved edits and its history.
-        this.#autosave.forget(id);
-        this.#open.delete(id);
-        this.#removals.set(id, (this.#removals.get(id) ?? 0) + 1);
+        this.#summaries.set(card.record.id, card.record.summary);
+        result.imported.push(card.record.id);
+        this.#events.emit({ type: "cardChanged", id: card.record.id });
       }
-      this.#summaries.set(card.record.id, card.record.summary);
-      result.imported.push(card.record.id);
-      this.#events.emit({ type: "cardChanged", id: card.record.id });
+    } finally {
+      if (result.imported.length) this.#events.emit({ type: "listChanged" });
     }
-    if (result.imported.length) this.#events.emit({ type: "listChanged" });
     return result;
   }
 
@@ -633,6 +689,7 @@ export class Workspace {
     for (const id of ids) {
       this.#autosave.forget(id);
       this.#open.delete(id);
+      this.#parked.delete(id);
       this.#removals.set(id, (this.#removals.get(id) ?? 0) + 1);
       this.#summaries.delete(id);
     }
@@ -650,6 +707,7 @@ export class Workspace {
     const ids = [...this.#open.keys()];
     for (const id of ids) this.#autosave.forget(id);
     this.#open.clear();
+    this.#parked.clear();
     await this.#loadSummaries();
     this.#events.emit({ type: "listChanged" });
     for (const id of ids) this.#events.emit({ type: "cardChanged", id });
@@ -670,11 +728,59 @@ export class Workspace {
 
   resumeWrites(): void {
     this.#autosave.resume();
+    for (const wake of this.#resumed.splice(0)) wake();
   }
 
   /** Asked right before each autosave write; returning false holds it back like pauseWrites() (the web app passes
-   * a check of its editor lock, so a write due right after a stall waits for the lock's check). */
+   * a check of its editor lock, so a write due right after a stall waits for the lock's check). Restore and reset
+   * ask it before each of their store writes too (#mayWrite). */
   setWriteCheck(check: (() => boolean) | undefined): void {
+    this.#writeCheck = check;
     this.#autosave.setCheck(check);
   }
+
+  /**
+   * Resolves when this tab may write now; throws NotEditorError (with `detail`) when it may not. While writes are
+   * paused (the lock is checking after a stall) it waits for resumeWrites(), then asks again: back as the editor it
+   * goes on; read-only it throws.
+   */
+  async #mayWrite(detail: string): Promise<void> {
+    for (;;) {
+      // The check runs first: it may notice a stall and pause writes.
+      const allowed = this.#writeCheck === undefined || this.#writeCheck();
+      if (!this.#autosave.paused) {
+        if (allowed) return;
+        throw new NotEditorError(detail);
+      }
+      await new Promise<void>((resolve) => this.#resumed.push(resolve));
+    }
+  }
+
+  /** Cards with changes not yet stored (waiting, being written, or failed). */
+  unsaved(): CardId[] {
+    return this.#autosave.unsaved();
+  }
+
+  /**
+   * Drop idle working copies from memory: every open card that is not in `keep` (the web app passes the selected
+   * card) and has nothing waiting to be stored (unsaved() doesn't list it). Their undo histories stay (bounded by
+   * History's caps), so undo still works when the card is shown again; card() then reads it back from the store.
+   * Returns the evicted ids.
+   */
+  evictIdle(keep: readonly CardId[]): CardId[] {
+    const kept = new Set([...keep, ...this.#autosave.unsaved()]);
+    const evicted: CardId[] = [];
+    for (const [id, w] of this.#open) {
+      if (kept.has(id)) continue;
+      this.#open.delete(id);
+      this.#parked.set(id, w.history);
+      evicted.push(id);
+    }
+    return evicted;
+  }
+
+  /** How many working copies are in memory (tests and diagnostics). */
+  get openCount(): number {
+    return this.#open.size;
+  }
 }
```
`packages/workspace/src/index.ts`:
```diff
--- a/packages/workspace/src/index.ts
+++ b/packages/workspace/src/index.ts
@@ -1,16 +1,16 @@
 export * from "./types.ts";
 export * from "./store.ts";
 export { MemoryStore } from "./memory-store.ts";
-export { IdbStore, ReadOnlyStoreError, StoreClosedError, copyForward, MIGRATIONS, SCHEMA_VERSION, DB_NAME, type Migration, type IdbStoreOptions } from "./idb-store.ts";
+export { IdbStore, MigrationError, ReadOnlyStoreError, StoreClosedError, copyForward, MIGRATIONS, SCHEMA_VERSION, DB_NAME, type Migration, type IdbStoreOptions } from "./idb-store.ts";
 export { openStore, requestPersist, PROBE_DB, type OpenStoreOptions } from "./open.ts";
 export { summarize } from "./summary.ts";
 export { ASSET_FILE_LIMIT, DEFAULT_ICON, assetsOf, releasedFiles } from "./asset-files.ts";
 export { Emitter } from "./events.ts";
-export { History, HISTORY_CAP, applyWithInverse, type HistoryEntry, type DecisionStep, type DecisionState } from "./history.ts";
+export { History, HISTORY_CAP, HISTORY_BYTES, entryBytes, applyWithInverse, type HistoryEntry, type DecisionStep, type DecisionState } from "./history.ts";
 export { Autosave, type Timers } from "./autosave.ts";
-export { Workspace, ReadOnlyWorkspaceError, type ImportResult, type ExportResult, type WorkspaceEvent, type WorkspaceOptions } from "./workspace.ts";
+export { Workspace, NotEditorError, ReadOnlyWorkspaceError, type ImportResult, type ExportResult, type WorkspaceEvent, type WorkspaceOptions } from "./workspace.ts";
 export { canonicalJson, decisionKey, decisionsFileOf, encodeDecisions, type DecisionsFile } from "./decisions.ts";
 export { editPath, pendingInStep } from "./review.ts";
 export { exportCards, itemOutput, uniqueName, EXPORT_ZIP, type ExportItem, type ExportOptions } from "./export.ts";
-export { backupZip, readBackup, encodeKey, decodeKey, withId, BackupError, BACKUP_FORMAT, MANIFEST, type BackupManifest, type BackupCard } from "./backup.ts";
+export { backupZip, readBackup, checkSidecar, encodeKey, decodeKey, withId, BackupError, BACKUP_FORMAT, MANIFEST, type BackupManifest, type BackupCard } from "./backup.ts";
 export { EditorLock, type LockChannel, type LockState, type EditorLockOptions } from "./lock.ts";
```

Run: `pnpm build && pnpm vitest run --project workspace`
Expected: PASS, `0 failed` (the try run: `Tests  232 passed (232)`).

- [ ] **Step 3: Write the web tests and watch them fail**

`apps/web/test/followups.test.tsx` (new):
```tsx
import { afterEach, describe, expect, test, vi } from "vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { pointer } from "@ccedit/core";
import { EditorLock, MemoryStore, Workspace, type CardRecord, type LockChannel } from "@ccedit/workspace";
import { BackupMenu } from "../src/backup/BackupMenu.tsx";
import { LockNotice, LOST_UNSAVED } from "../src/banners/LockNotice.tsx";
import { MEMORY_BANNER, StorageBanner } from "../src/banners/StorageBanner.tsx";
import { download } from "../src/download.ts";
import { CharacterTab } from "../src/editor/CharacterTab.tsx";
import { OriginalTab } from "../src/editor/OriginalTab.tsx";
import { RawJsonTab } from "../src/editor/RawJsonTab.tsx";
import { ExportDialog } from "../src/export/ExportDialog.tsx";
import { WorkspaceProvider, broadcastLockChannel, useCard, useSelection } from "../src/state/WorkspaceContext.tsx";
import { codeView, encode, importCard, openWorkspace, renderWithWorkspace, testLock, trackChannel, typeCode } from "./helpers.tsx";

vi.mock(import("../src/download.ts"), async (importOriginal) => ({ ...(await importOriginal()), download: vi.fn() }));

afterEach(() => vi.mocked(download).mockClear());

const NAME = pointer("data", "name");
const MINIMAL = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", description: "Plain." } };
const nameIn = (card: unknown): unknown => (card as { data: { name: unknown } }).data.name;
const zipFile = (bytes: Uint8Array) => new File([bytes.slice()], "backup.zip", { type: "application/zip" });

/** In-memory BroadcastChannel stand-ins; a message reaches every other channel in a microtask. */
function hub() {
  const open = new Set<LockChannel>();
  return (): LockChannel => {
    const ch: LockChannel = {
      onmessage: null,
      postMessage(m) {
        for (const other of open) if (other !== ch) queueMicrotask(() => other.onmessage?.({ data: structuredClone(m) }));
      },
      close() { open.delete(ch); },
    };
    open.add(ch);
    return ch;
  };
}

/** A lock whose clock and heartbeat only move when the test says so (heartbeat 100, timeout 300). */
function manualLock(channel: LockChannel, clock: { t: number }, tabId: string) {
  let beat: (() => void) | undefined;
  const lock = new EditorLock(channel, {
    heartbeatMs: 100, timeoutMs: 300, tabId, now: () => clock.t,
    setInterval: ((fn: () => void) => { beat = fn; return 1; }) as unknown as typeof globalThis.setInterval,
    clearInterval: (() => {}) as unknown as typeof globalThis.clearInterval,
  });
  const tick = async (n = 1) => {
    for (let i = 0; i < n; i++) {
      clock.t += 100;
      await act(async () => { beat?.(); await new Promise((r) => setTimeout(r, 0)); });
    }
  };
  return { lock, tick };
}

/** Render `ui` in a tab that is read-only because another tab (a real lock on the same channel) is the editor. */
async function renderReadOnly(workspace: Workspace, ui: React.ReactNode) {
  const name = `ccedit-lock-ro-${Math.random()}`;
  const editor = testLock(name);
  await editor.start();
  const mine = testLock(name);
  const result = render(<WorkspaceProvider workspace={workspace} lock={mine}>{ui}</WorkspaceProvider>);
  await waitFor(() => expect(mine.state).toBe("read-only"));
  return { ...result, mine, editor };
}

describe("the memory banner says why (openStore's fallback)", () => {
  test("a failed migration is named, with the browser's message", async () => {
    const store = new MemoryStore({ fallback: { reason: "migration-failed", detail: "bad record" } });
    const ws = await Workspace.open({ store });
    render(<WorkspaceProvider workspace={ws} lock={null}><StorageBanner /></WorkspaceProvider>);
    const banner = screen.getByText(MEMORY_BANNER).closest(".banner")!;
    expect(banner.textContent).toContain("Why: the editor's database couldn't be upgraded to this version; it was left as it was (bad record).");
  });

  test("no IndexedDB", async () => {
    const ws = await Workspace.open({ store: new MemoryStore({ fallback: { reason: "no-indexeddb", detail: "none" } }) });
    render(<WorkspaceProvider workspace={ws} lock={null}><StorageBanner /></WorkspaceProvider>);
    expect(screen.getByText("Why: this browser offers no IndexedDB storage here.")).toBeTruthy();
  });
});

describe("read-only acceptance: Original and Raw JSON", () => {
  test("Original: Reset and Re-upgrade are disabled, Download original still works", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    await renderReadOnly(ws, <OriginalTab id={id} />);
    await screen.findByText("minimal.json");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Reset…" }).disabled).toBe(true);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Re-upgrade" }).disabled).toBe(true);
    const downloadButton = screen.getByRole<HTMLButtonElement>("button", { name: "Download original" });
    expect(downloadButton.disabled).toBe(false);
    await user.click(downloadButton);
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, bytes] = vi.mocked(download).mock.calls[0]!;
    expect(name).toBe("minimal.json");
    expect(Array.from(bytes)).toEqual(Array.from(encode(MINIMAL)));
  });

  test("Raw JSON: Edit raw is disabled and the view can't be typed into", async () => {
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    await renderReadOnly(ws, <RawJsonTab id={id} />);
    await screen.findByRole("textbox", { name: "Card JSON" });
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Edit raw" }).disabled).toBe(true);
    expect(codeView("Card JSON").state.readOnly).toBe(true);
    expect(screen.queryByRole("button", { name: "Apply" })).toBeNull();
  });

  test("Raw JSON: an open draft is dropped when another tab takes over; nothing is applied", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    const name = `ccedit-lock-raw-${Math.random()}`;
    const mine = testLock(name);
    render(<WorkspaceProvider workspace={ws} lock={mine}><RawJsonTab id={id} /></WorkspaceProvider>);
    await waitFor(() => expect(mine.state).toBe("editor"));
    await user.click(await screen.findByRole("button", { name: "Edit raw" }));
    typeCode("Card JSON (editing)", JSON.stringify({ ...MINIMAL, data: { ...MINIMAL.data, name: "Draft" } }));
    const other = testLock(name);
    await other.start();
    other.takeOver();
    await waitFor(() => expect(mine.state).toBe("read-only"));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Edit raw" }).disabled).toBe(true));
    expect(screen.queryByRole("textbox", { name: "Card JSON (editing)" })).toBeNull();
    expect(nameIn((await ws.card(id))!.card)).toBe("Minimal");
  });
});

describe("restore against the editing lock", () => {
  test("an open conflict question closes when another tab takes over; the restore then stops", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    const first = await importCard(ws, MINIMAL, "minimal.json");
    await importCard(ws, { ...MINIMAL, data: { ...MINIMAL.data, name: "Second" } }, "second.json");
    const backup = await ws.backup();
    await ws.edit(first, [{ op: "replace", path: NAME, value: "Mine" }], "Rename");
    await ws.flush();
    const name = `ccedit-lock-restore-${Math.random()}`;
    const mine = testLock(name);
    render(<WorkspaceProvider workspace={ws} lock={mine}><BackupMenu /></WorkspaceProvider>);
    await waitFor(() => expect(mine.state).toBe("editor"));
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Restore…" }).disabled).toBe(false));
    await user.upload(screen.getByLabelText("Backup file to restore"), zipFile(backup.bytes));
    await screen.findByRole("dialog", { name: "This card is already here" });

    const other = testLock(name);
    await other.start();
    other.takeOver();
    await waitFor(() => expect(mine.state).toBe("read-only"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect((await screen.findByRole("alert")).textContent).toBe(
      "Restore stopped: This tab is no longer the editor: another tab took over editing. The restore stopped after 0 of 2 cards; restore the rest in the tab that edits now.",
    );
    expect(screen.queryByRole("dialog")).toBeNull(); // the second card was never asked about
    const stored = (await ws.summaries()).map((s) => s.name).sort();
    expect(stored).toEqual(["Mine", "Second"]);
  });
});

describe("a stall check that ends read-only", () => {
  async function frozenThenTakenOver(withEdit: boolean) {
    const store = new MemoryStore();
    const wsA = await Workspace.open({ store, autosaveMs: 60_000 });
    const id = await importCard(wsA, MINIMAL, "minimal.json");
    const wsB = await Workspace.open({ store });
    const clock = { t: 1000 };
    const channel = hub();
    let frozen = false;
    const held: (() => void)[] = [];
    const chA = channel();
    const a = manualLock(chA, clock, "a");
    const inner = chA.onmessage!;
    chA.onmessage = (e) => (frozen ? held.push(() => inner(e)) : inner(e));
    const b = manualLock(channel(), clock, "b");
    render(<WorkspaceProvider workspace={wsA} lock={a.lock}><LockNotice /></WorkspaceProvider>);
    render(<WorkspaceProvider workspace={wsB} lock={b.lock}><p>tab b</p></WorkspaceProvider>);
    await a.tick(4);
    if (withEdit) await wsA.edit(id, [{ op: "replace", path: NAME, value: "Unsaved in A" }], "Rename");
    await b.tick(1);
    frozen = true;
    await b.tick(5);
    expect(b.lock.state).toBe("editor");
    const seenA: string[] = [];
    a.lock.onChange((s) => seenA.push(s));
    frozen = false;
    await act(async () => { await wsA.flush(); }); // an overdue write asks the lock: it notices the stall and checks
    await act(async () => { for (const f of held.splice(0)) f(); await new Promise((r) => setTimeout(r, 0)); });
    for (let i = 0; i < 5; i++) {
      await a.tick();
      await b.tick();
    }
    expect(seenA).toEqual(["checking", "read-only"]);
    return { store, id };
  }

  test("with unsaved edits it says they were not kept", async () => {
    const user = userEvent.setup();
    const { store, id } = await frozenThenTakenOver(true);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(LOST_UNSAVED);
    expect(nameIn((await store.getRecord(id))!.card)).toBe("Minimal");
    await user.click(within(alert).getByRole("button", { name: "Dismiss" }));
    expect(screen.queryByRole("alert")).toBeNull();
  });

  test("with nothing unsaved it says nothing more than the read-only notice", async () => {
    await frozenThenTakenOver(false);
    expect(screen.getByText("The editor is open in another tab. This tab is read-only.")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("pagehide saves before the lock's goodbye", () => {
  test("the typed draft is stored before bye is posted", async () => {
    const log: string[] = [];
    class LoggingStore extends MemoryStore {
      override async putRecord(record: CardRecord): Promise<void> {
        await super.putRecord(record);
        log.push(`stored ${String(nameIn(record.card))}: ${String((record.card.data as { description?: unknown }).description)}`);
      }
    }
    const ws = await Workspace.open({ store: new LoggingStore(), autosaveMs: 60_000 });
    const id = await importCard(ws, MINIMAL, "minimal.json");
    const real = trackChannel(broadcastLockChannel(`ccedit-lock-bye-${Math.random()}`));
    const channel: LockChannel = {
      get onmessage() { return real.onmessage; },
      set onmessage(f) { real.onmessage = f; },
      postMessage: (m) => {
        if ((m as { type?: string }).type === "bye") log.push("bye");
        real.postMessage(m);
      },
      close: () => real.close(),
    };
    const lock = new EditorLock(channel, { heartbeatMs: 20, timeoutMs: 500 });
    render(<WorkspaceProvider workspace={ws} lock={lock}><CharacterTab id={id} /></WorkspaceProvider>);
    await waitFor(() => expect(lock.state).toBe("editor"));
    await screen.findByRole("textbox", { name: "Description" });
    typeCode("Description", "Typed before leaving.");
    window.dispatchEvent(new Event("pagehide"));
    await waitFor(() => expect(log).toContain("bye"));
    expect(log).toEqual(["stored Minimal: Typed before leaving.", "bye"]);
  });
});

describe("backup and export wait while the lock is checking", () => {
  async function stalledTab(ui: (id: string) => React.ReactNode) {
    const ws = await Workspace.open({ store: new MemoryStore() });
    const id = await importCard(ws, MINIMAL, "minimal.json");
    const clock = { t: 1000 };
    const { lock, tick } = manualLock(hub()(), clock, "a");
    render(<WorkspaceProvider workspace={ws} lock={lock}>{ui(id)}</WorkspaceProvider>);
    await tick(4);
    expect(lock.state).toBe("editor");
    clock.t += 600; // the tab was busy: its timer is late
    return { lock, tick };
  }

  test("Back up starts only after the check ends", async () => {
    const user = userEvent.setup();
    const { lock, tick } = await stalledTab(() => <BackupMenu />);
    await user.click(screen.getByRole("button", { name: "Back up workspace" }));
    expect(lock.state).toBe("checking");
    await new Promise((r) => setTimeout(r, 30));
    expect(download).not.toHaveBeenCalled();
    await tick(3);
    expect(lock.state).toBe("editor");
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
  });

  test("Export starts only after the check ends", async () => {
    const user = userEvent.setup();
    const { lock, tick } = await stalledTab((id) => <ExportDialog ids={[id]} open onOpenChange={() => {}} />);
    await user.click(await screen.findByRole("button", { name: "Export" }));
    expect(lock.state).toBe("checking");
    await new Promise((r) => setTimeout(r, 30));
    expect(download).not.toHaveBeenCalled();
    await tick(3);
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
  });
});

describe("switching cards evicts idle working copies", () => {
  test("the card left behind leaves memory once saved; the shown one stays", async () => {
    const user = userEvent.setup();
    const ws = await Workspace.open({ store: new MemoryStore(), autosaveMs: 20 });
    const a = await importCard(ws, MINIMAL, "a.json");
    const b = await importCard(ws, { ...MINIMAL, data: { ...MINIMAL.data, name: "Other" } }, "b.json");
    function Shown() {
      const selection = useSelection();
      const record = useCard(selection.current);
      return (
        <>
          <button type="button" onClick={() => selection.selectCard(a)}>A</button>
          <button type="button" onClick={() => selection.selectCard(b)}>B</button>
          <p data-testid="shown">{record ? String(nameIn(record.card)) : "-"}</p>
        </>
      );
    }
    await renderWithWorkspace(ws, <Shown />);
    await user.click(screen.getByRole("button", { name: "A" }));
    await waitFor(() => expect(screen.getByTestId("shown").textContent).toBe("Minimal"));
    await act(async () => { await ws.edit(a, [{ op: "replace", path: NAME, value: "Edited A" }], "Rename"); });
    await user.click(screen.getByRole("button", { name: "B" }));
    await waitFor(() => expect(screen.getByTestId("shown").textContent).toBe("Other"));
    await waitFor(() => expect(ws.openCount).toBe(1));
    expect(ws.canUndo(a)).toBe(true);
    await user.click(screen.getByRole("button", { name: "A" }));
    await waitFor(() => expect(screen.getByTestId("shown").textContent).toBe("Edited A"));
  });
});
```

Run: `pnpm vitest run --project web apps/web/test/followups.test.tsx`
Expected: FAIL, `Tests  8 failed | 4 passed (12)`. The four that pass are the read-only acceptance tests for Original and Raw JSON (behaviour phase 2 has; the tests were missing) and "with nothing unsaved it says nothing more".

- [ ] **Step 4: Implement the web side**

`apps/web/src/backup/useBackUp.ts` (new):
```ts
import { useCallback } from "react";
import { download } from "../download.ts";
import { useFlushRegistry, useLock, useWorkspace } from "../state/WorkspaceContext.tsx";

/**
 * Back up the workspace as a zip download. It first waits for a running lock check to end (lock.settled()); then a
 * read-only tab backs up what is stored now (another tab edits, so its own copies may be stale), and the editing
 * tab commits its drafts and writes its autosaves first. A draft that can't be committed is shown (the flush-error
 * banner) and the backup goes on with what is committed. Rejects with the reason when the backup can't be made.
 */
export function useBackUp(): () => Promise<void> {
  const workspace = useWorkspace();
  const { settled } = useLock();
  const { flush, report } = useFlushRegistry();
  return useCallback(async () => {
    if ((await settled()) === "read-only") {
      await workspace.reload();
    } else {
      await flush().catch(report);
      await workspace.flush();
    }
    const file = await workspace.backup();
    download(file.name, file.bytes, "application/zip");
  }, [workspace, settled, flush, report]);
}
```
`apps/web/src/banners/BackupButton.tsx` (whole file):
```tsx
import { useState } from "react";
import { useBackUp } from "../backup/useBackUp.ts";

/** "Back up workspace": every stored card, original included, as one zip download (§4.4). */
export function BackupButton({ className }: { className?: string }) {
  const backUp = useBackUp();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const run = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await backUp();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
      <button type="button" className={className} onClick={() => void run()} disabled={busy}>
        {busy ? "Backing up…" : "Back up workspace"}
      </button>
      {error && <span role="alert" className="inline-error">The backup failed: {error}</span>}
    </>
  );
}
```
`apps/web/src/banners/LockNotice.tsx` (whole file):
```tsx
import { useLock } from "../state/WorkspaceContext.tsx";

export const LOST_UNSAVED =
  "Unsaved changes from before the pause were not kept: another tab took over editing while this tab was busy. That tab's edits are newer.";

/** §3.2 single editing tab: a second tab is read-only with a notice and "Take over". */
export function LockNotice() {
  const { blocked, checking, takeOver, lostUnsaved, dismissLostUnsaved } = useLock();
  const lost = lostUnsaved && (
    <div className="banner banner-warning" role="alert">
      <span>{LOST_UNSAVED}</span>{" "}
      <button type="button" onClick={dismissLostUnsaved}>Dismiss</button>
    </div>
  );
  if (checking) {
    return (
      <div className="banner banner-info" role="status">
        <span>This tab was busy for a moment; checking that no other tab took over editing…</span>
      </div>
    );
  }
  if (!blocked) return lost || null;
  return (
    <>
      {lost}
      <div className="banner banner-info" role="status">
        <span aria-hidden="true">🔒</span>{" "}
        <span>The editor is open in another tab. This tab is read-only.</span>{" "}
        <button type="button" onClick={takeOver}>Take over</button>
      </div>
    </>
  );
}
```
`apps/web/src/banners/StorageBanner.tsx`:
```diff
--- a/apps/web/src/banners/StorageBanner.tsx
+++ b/apps/web/src/banners/StorageBanner.tsx
@@ -1,14 +1,29 @@
+import type { StoreFallback } from "@ccedit/workspace";
 import { useFailedSaves, useStorageMode, useWorkspace } from "../state/WorkspaceContext.tsx";
 import { BackupButton } from "./BackupButton.tsx";
 
 export const MEMORY_BANNER = "This browser won't let the editor keep data here. Nothing survives a reload — use Back up workspace.";
 export const NEWER_BANNER = "This workspace was saved by a newer version of the editor; it is open read-only.";
 
+/** Why the browser's storage isn't used, for the memory banner. */
+export function fallbackText(fallback: StoreFallback): string {
+  switch (fallback.reason) {
+    case "no-indexeddb":
+      return "Why: this browser offers no IndexedDB storage here.";
+    case "probe-failed":
+      return `Why: the browser refused a test write to its storage (${fallback.detail}).`;
+    case "open-failed":
+      return `Why: the editor's database couldn't be opened (${fallback.detail}).`;
+    case "migration-failed":
+      return `Why: the editor's database couldn't be upgraded to this version; it was left as it was (${fallback.detail}).`;
+  }
+}
+
 /** §3.2 memory-mode banner (persistent), §4.3 newer-database notice and §4.2 save-failed banner. */
 export function StorageBanner() {
   const mode = useStorageMode();
   const failed = useFailedSaves();
-  const { readOnly } = useWorkspace();
+  const { readOnly, fallback } = useWorkspace();
   return (
     <>
       {readOnly && (
@@ -18,7 +33,8 @@ export function StorageBanner() {
       )}
       {mode === "memory" && (
         <div className="banner banner-warning" role="status">
-          <span aria-hidden="true">⚠</span> <span>{MEMORY_BANNER}</span> <BackupButton />
+          <span aria-hidden="true">⚠</span> <span>{MEMORY_BANNER}</span>
+          {fallback && <> <span>{fallbackText(fallback)}</span></>} <BackupButton />
         </div>
       )}
       {failed.length > 0 && (
```
`apps/web/src/backup/BackupMenu.tsx`:
```diff
--- a/apps/web/src/backup/BackupMenu.tsx
+++ b/apps/web/src/backup/BackupMenu.tsx
@@ -1,11 +1,11 @@
-import { useRef, useState } from "react";
+import { useEffect, useRef, useState } from "react";
 import { Dialog } from "radix-ui";
-import type { CardId, ImportResult } from "@ccedit/workspace";
-import { download } from "../download.ts";
-import { useFlushRegistry, useLock, useWorkspace } from "../state/WorkspaceContext.tsx";
+import { NotEditorError, type CardId, type ImportResult } from "@ccedit/workspace";
+import { useLock, useWorkspace } from "../state/WorkspaceContext.tsx";
+import { useBackUp } from "./useBackUp.ts";
 
 type Answer = "replace" | "keep-both";
-interface Conflict { name: string; answer: (a: Answer) => void; cancel: () => void }
+interface Conflict { name: string; answer: (a: Answer) => void; cancel: (reason?: string) => void }
 
 const count = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;
 
@@ -13,7 +13,7 @@ const count = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;
 export function BackupMenu() {
   const workspace = useWorkspace();
   const { readOnly, state: lockState } = useLock();
-  const { flush } = useFlushRegistry();
+  const backUpNow = useBackUp();
   const input = useRef<HTMLInputElement>(null);
   const [busy, setBusy] = useState(false);
   const names = useRef(new Map<string, string>());
@@ -26,15 +26,7 @@ export function BackupMenu() {
     setError(null);
     setResult(null);
     try {
-      if (lockState === "read-only") {
-        // Another tab edits: this tab's copies may be stale, so back up what is stored now.
-        await workspace.reload();
-      } else {
-        await flush();
-        await workspace.flush();
-      }
-      const file = await workspace.backup();
-      download(file.name, file.bytes, "application/zip");
+      await backUpNow();
     } catch (e) {
       setError(`Backup failed: ${(e as Error).message}`);
     } finally {
@@ -49,10 +41,16 @@ export function BackupMenu() {
         name,
         answer: (a) => { setConflict(null); resolve(a); },
         // Dismissing the dialog cancels this card; workspace.restore reports it as failed and moves on.
-        cancel: () => { setConflict(null); reject(new Error("dismissed")); },
+        cancel: (reason = "dismissed") => { setConflict(null); reject(new Error(reason)); },
       }));
   };
 
+  // Another tab took over: an open question can't be answered here any more (a "replace" now would overwrite
+  // that tab's edits). It closes, and the restore stops at its next write (NotEditorError).
+  useEffect(() => {
+    if (lockState === "read-only") conflict?.cancel("this tab is no longer the editor");
+  }, [lockState, conflict]);
+
   const restore = async (file: File) => {
     setBusy(true);
     setError(null);
@@ -61,7 +59,7 @@ export function BackupMenu() {
     try {
       setResult(await workspace.restore(new Uint8Array(await file.arrayBuffer()), ask));
     } catch (e) {
-      setError(`Restore failed: ${(e as Error).message}`);
+      setError(e instanceof NotEditorError ? `Restore stopped: ${e.message}` : `Restore failed: ${(e as Error).message}`);
     } finally {
       setBusy(false);
     }
```
`apps/web/src/export/ExportDialog.tsx`:
```diff
--- a/apps/web/src/export/ExportDialog.tsx
+++ b/apps/web/src/export/ExportDialog.tsx
@@ -26,7 +26,7 @@ type Preview = { id: CardId; name: string; changes: Change[] } | { id: CardId; n
 export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open: boolean; onOpenChange: (open: boolean) => void }) {
   const workspace = useWorkspace();
   const { flush } = useFlushRegistry();
-  const { state: lockState } = useLock();
+  const { settled } = useLock();
   const summaries = useSummaries() ?? [];
   const [format, setFormat] = useState<OutputFormat>("json");
   const [target, setTarget] = useState<Target>(defaultTarget("json"));
@@ -93,7 +93,8 @@ export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open:
     setError(null);
     setResult(null);
     try {
-      if (lockState === "read-only") {
+      // A running lock check (after a stall) ends first: it decides whether this tab's copies are current.
+      if ((await settled()) === "read-only") {
         // Another tab edits: this tab's copies may be stale, so export what is stored now.
         await workspace.reload();
       } else {
```
`apps/web/src/state/WorkspaceContext.tsx`:
```diff
--- a/apps/web/src/state/WorkspaceContext.tsx
+++ b/apps/web/src/state/WorkspaceContext.tsx
@@ -72,6 +72,11 @@ interface ContextValue {
   flushError: string | undefined;
   reportFlushError(e: unknown): void;
   dismissFlushError(): void;
+  /** A stall check ended read-only while this tab had unsaved edits or drafts: they were dropped. */
+  lostUnsaved: boolean;
+  dismissLostUnsaved(): void;
+  /** The lock's state once it is not "checking" (resolves at once otherwise); "editor" without a lock. */
+  settled(): Promise<LockState>;
 }
 
 const Ctx = createContext<ContextValue | null>(null);
@@ -105,6 +110,7 @@ export function WorkspaceProvider({ workspace, lock, children, flushRef, initial
   const [sel, setSel] = useState<Selection>({ current: initialSelection?.current, tab: "character", path: undefined, nonce: 0 });
   const [selected, setSelectedState] = useState<CardId[]>(initialSelection?.selected ?? []);
   const [flushError, setFlushError] = useState<string | undefined>();
+  const [lostUnsaved, setLostUnsaved] = useState(false);
   const flushers = useRef(new Set<() => Promise<void> | void>());
   const discarders = useRef(new Set<() => void>());
   const pendings = useRef(new Set<() => boolean>());
@@ -125,6 +131,7 @@ export function WorkspaceProvider({ workspace, lock, children, flushRef, initial
   const flushEdits = useCallback(async () => { await Promise.all([...flushers.current].map((fn) => fn())); }, []);
   const reportFlushError = useCallback((e: unknown) => setFlushError(`An edit couldn't be committed: ${messageOf(e)}`), []);
   const dismissFlushError = useCallback(() => setFlushError(undefined), []);
+  const dismissLostUnsaved = useCallback(() => setLostUnsaved(false), []);
   /** Commit every draft, then write every pending autosave (page hidden or closing); a failure is shown. */
   const saveAll = useCallback(async () => {
     try {
@@ -134,6 +141,8 @@ export function WorkspaceProvider({ workspace, lock, children, flushRef, initial
     }
     await workspace.flush();
   }, [flushEdits, reportFlushError, workspace]);
+  const saveAllRef = useRef(saveAll);
+  saveAllRef.current = saveAll;
 
   useEffect(() => {
     if (!lock) return;
@@ -160,6 +169,8 @@ export function WorkspaceProvider({ workspace, lock, children, flushRef, initial
         // autosaves that must not overwrite the other tab's edits. reload() drops them unwritten (at once, before
         // writes resume) and re-reads the store.
         setHandingOver(false);
+        // After a stall, say so if anything is dropped here (a hand-over saved everything first).
+        if (previous === "checking" && ([...pendings.current].some((p) => p()) || workspace.unsaved().length > 0)) setLostUnsaved(true);
         for (const d of [...discarders.current]) d(); // buffered drafts are dropped, never committed
         reload();
         workspace.resumeWrites();
@@ -169,8 +180,12 @@ export function WorkspaceProvider({ workspace, lock, children, flushRef, initial
     };
     const off = current.onChange(apply);
     current.start().then((s) => { if (live) { apply(s); setLockReady(true); } }, () => { if (live) setLockReady(true); });
-    // A reloaded or closed tab says goodbye at once, so the next one can edit without waiting for the timeout.
-    const onPageHide = () => current.stop();
+    // A reloaded or closed tab saves its drafts and autosaves, then says goodbye, so the next one can edit without
+    // waiting for the timeout and reads what this tab saved. (If the page dies before the saves end, no goodbye is
+    // posted and the other tab waits for the timeout instead.)
+    const onPageHide = () => {
+      void saveAllRef.current().catch(() => undefined).finally(() => current.stop());
+    };
     const onPageShow = pageShowHandler(() => page.reload());
     window.addEventListener("pagehide", onPageHide);
     window.addEventListener("pageshow", onPageShow);
@@ -205,18 +220,21 @@ export function WorkspaceProvider({ workspace, lock, children, flushRef, initial
     storage.persisted().then((p) => { if (!p) void storage.persist().catch(() => undefined); }, () => undefined);
   }, [workspace]);
 
-  // Switching cards writes the previous card's pending autosave at once (§4.2) ...
+  // Switching cards writes the previous card's pending autosave at once (§4.2), then drops idle working copies
+  // from memory (every saved card but the one shown; workspace.evictIdle) ...
   const previousCard = useRef<CardId | undefined>(sel.current);
   useEffect(() => {
-    if (previousCard.current !== undefined && previousCard.current !== sel.current) void workspace.flush();
-    previousCard.current = sel.current;
+    const shown = sel.current;
+    if (previousCard.current !== undefined && previousCard.current !== shown) {
+      void workspace.flush().then(() => workspace.evictIdle(shown === undefined ? [] : [shown]), () => undefined);
+    }
+    previousCard.current = shown;
   }, [sel.current, workspace]);
 
-  // ... and so does hiding or leaving the page: drafts are committed first, then written. Leaving while something
-  // isn't stored yet asks first.
+  // ... and so does hiding the page: drafts are committed first, then written (pagehide does the same, before the
+  // lock's goodbye: see the lock effect). Leaving while something isn't stored yet asks first.
   useEffect(() => {
     const onHide = () => { if (document.visibilityState === "hidden") void saveAll(); };
-    const onPageHide = () => void saveAll();
     const onBeforeUnload = (e: BeforeUnloadEvent) => {
       const draft = [...pendings.current].some((p) => p());
       const unsaved = [...saveStatesRef.current.values()].some((s) => s !== "saved");
@@ -226,11 +244,9 @@ export function WorkspaceProvider({ workspace, lock, children, flushRef, initial
       e.returnValue = ""; // older Chrome and Edge still need it set
     };
     document.addEventListener("visibilitychange", onHide);
-    window.addEventListener("pagehide", onPageHide);
     window.addEventListener("beforeunload", onBeforeUnload);
     return () => {
       document.removeEventListener("visibilitychange", onHide);
-      window.removeEventListener("pagehide", onPageHide);
       window.removeEventListener("beforeunload", onBeforeUnload);
     };
   }, [saveAll]);
@@ -246,6 +262,20 @@ export function WorkspaceProvider({ workspace, lock, children, flushRef, initial
     return () => { flushRef.current = null; };
   }, [flushRef, flushEdits]);
   const takeOver = useCallback(() => activeLock.current?.takeOver(), []);
+  const settled = useCallback((): Promise<LockState> => {
+    const current = activeLock.current;
+    if (!current) return Promise.resolve(lock === null ? "editor" : lockState);
+    // check() first: a backup started right after a stall notices it and waits for the check.
+    const now = current.check();
+    if (now !== "checking") return Promise.resolve(now);
+    return new Promise<LockState>((resolve) => {
+      const off = current.onChange((s) => {
+        if (s === "checking") return;
+        off();
+        resolve(s);
+      });
+    });
+  }, [lock, lockState]);
 
   const selection = useMemo<SelectionApi>(() => ({
     ...sel,
@@ -264,9 +294,9 @@ export function WorkspaceProvider({ workspace, lock, children, flushRef, initial
 
   const value = useMemo<ContextValue>(() => ({
     workspace, lockState, lockReady, handingOver, takeOver, saveStates, generation, selection, registerFlush, flushEdits,
-    flushError, reportFlushError, dismissFlushError,
+    flushError, reportFlushError, dismissFlushError, lostUnsaved, dismissLostUnsaved, settled,
   }), [workspace, lockState, lockReady, handingOver, takeOver, saveStates, generation, selection, registerFlush, flushEdits,
-    flushError, reportFlushError, dismissFlushError]);
+    flushError, reportFlushError, dismissFlushError, lostUnsaved, dismissLostUnsaved, settled]);
 
   return <Ctx value={value}>{children}</Ctx>;
 }
@@ -342,16 +372,24 @@ export interface LockApi {
   /** This tab stalled and is checking whether it is still the editor. */
   checking: boolean;
   takeOver(): void;
+  /** True after a stall check ended read-only while this tab had unsaved edits or drafts (they were not kept). */
+  lostUnsaved: boolean;
+  dismissLostUnsaved(): void;
+  /** Resolves with the lock's state once it is not "checking": backup and export wait for a running check. */
+  settled(): Promise<LockState>;
 }
 
 export function useLock(): LockApi {
-  const { workspace, lockState, lockReady, handingOver, takeOver } = useCtx();
+  const { workspace, lockState, lockReady, handingOver, takeOver, lostUnsaved, dismissLostUnsaved, settled } = useCtx();
   return {
     state: lockState,
     readOnly: workspace.readOnly || !lockReady || lockState !== "editor" || handingOver,
     blocked: lockReady && lockState === "read-only",
     checking: lockState === "checking",
     takeOver,
+    lostUnsaved,
+    dismissLostUnsaved,
+    settled,
   };
 }
```

Run: `pnpm vitest run --project web apps/web/test/followups.test.tsx apps/web/test/lock-and-page.test.tsx apps/web/test/BackupMenu.test.tsx apps/web/test/banners.test.tsx`
Expected: PASS, `0 failed` (stable over three runs in the try run).

- [ ] **Step 5: Whole-repo check and commit**

Run: `pnpm build && pnpm typecheck && pnpm test`
Expected: exit 0, `0 failed`.

```bash
git add packages/workspace apps/web/src apps/web/test
git commit -m "Close the phase 2 follow-ups: storage fallback reason, checked restore, bounded undo, lock-aware restore and reset"
```

### Task 13: Playwright additions, README, spec alignment, final verification

**Goal:** Prove phase 3 end to end in Chromium and Firefox against both builds under the network guard (V4 + V3.1 PNG export checked with the core, the pattern tester with a timeout, and the Finish review, Reset and restore-conflict dialogs), document phase 3 in the README, align the specs' file names with what Tasks 0-12 created, and verify from a clean install.

**Files:**
- Create: `apps/web/e2e/helpers.ts` (shared helpers for the new specs; `editor.spec.ts` keeps its own)
- Create: `apps/web/e2e/dialogs.spec.ts` (three tests), `apps/web/e2e/phase3.spec.ts` (two tests)
- Modify: `apps/web/e2e/editor.spec.ts` (PNG and CHARX now default to `v4+v31`: expected names; the export dialog shows the card name twice with a V3.1 target)
- Modify: `README.md` (the stale CLI text: line 6's `.v4.`-only names, the `--target`/`--decisions` refusal and `.v4.` earlier-output names of lines 36-55, the `names.ts` layout line; then targets and defaults, `ccedit export` and its directory rules, `--v4-only`, `--decisions`, scripts in SillyTavern's form only, no `chara` backfill, the new tabs, lint, the pattern tester, Task 12's behaviours, layout)
- Modify: `docs/superpowers/specs/2026-11-23-ccedit-phase3-design.md` (file names of §2-§6, new §5.4), `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (§3 layout: `validate/rules/`, `down/`)

Decisions this task makes:
- Fixtures are built in the tests (a V2 card in a PNG `chara` chunk via the core's chunk writer; a V4 JSON card with two scripts), so nothing binary is committed. The PNG check decodes every `tEXt` chunk with core `readText`: exactly `ccv3` and `ccv4`, and `ccv3` deep-equals `v4AsV3(ccv4, "card").doc` (the companion is made from the V4 payload as written, §3); `liftFile` reads it back as a valid V4 card.
- The pattern test uses `/^(a+)+$/` on forty `a`s and a `!` (exponential backtracking) for the timeout, expects "pattern too slow" within 5 s, then runs another script's test to show the Worker was replaced, and checks Raw JSON that the card is unchanged. Locators follow Task 6's `PatternTester` (region named by its `label`, which Task 9 sets to "Test <script name>"; "Sample text", "Run test", status "Test result") and Task 9's script pane (group named by the script, `<summary>Test</summary>`).
- The dialogs: Finish review (Cancel keeps it; "Export decisions and finish" downloads `e2e-tags.decisions.json` with `{ tool: "ccedit", version: 1 }` and one `reject`, and the review ends); Reset (Cancel keeps the rename; Reset card brings the original name back); restore conflicts (a three-card backup answered Keep both / Cancel / Replace in the backup's name order: two Books, one Plain, Tags with the rename undone, "Restored 2 cards.", Plain listed "cancelled: dismissed").

**Acceptance Criteria:**
- [ ] `playwright test` runs `dialogs.spec.ts` (3) and `phase3.spec.ts` (2) in all four projects: 20 new runs, all pass, beside the 20 existing (`40 passed`)
- [ ] Every run has no request beyond the app's own files (the `netViolations` fixture), no page error and no CSP violation
- [ ] The README no longer says `.v4.` is the only name or that `--target` / `--decisions` are refused; it describes targets and defaults, `ccedit export` (skips earlier outputs only of the target it writes; non-V4 files found in a directory are skipped with a line, non-V4 operands fail), `--v4-only`, `--decisions`, scripts written in SillyTavern's form only, the new tabs, lint in a Worker, the pattern tester, and that no `chara` chunk is written (SillyTavern builds that read only `chara` won't see the card)
- [ ] The phase 3 spec names the files Tasks 0-12 created; the main spec's §3 lists `validate/rules/` and `down/`
- [ ] From a clean install, `pnpm release-check` exits 0 with no skipped Vitest test

**Verify:** Step 4's commands → as stated there

**Steps:**

- [ ] **Step 1: Write the Playwright specs**

`apps/web/e2e/helpers.ts` (new):
```ts
import type { Download, Locator, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { expect } from "./fixtures.ts";

/** Uncaught page errors and CSP violations; both must stay empty. */
export function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && /Content[- ]Security[- ]Policy/i.test(m.text())) errors.push(`csp: ${m.text()}`);
  });
  return errors;
}

export const cardList = (page: Page): Locator => page.getByRole("region", { name: "Cards" });
export const actions = (page: Page): Locator => page.getByRole("group", { name: "Workspace actions" });
export const json = (value: unknown): Buffer => Buffer.from(JSON.stringify(value));

export async function bytesOf(download: Download): Promise<{ name: string; bytes: Uint8Array }> {
  return { name: download.suggestedFilename(), bytes: new Uint8Array(readFileSync(await download.path())) };
}

/** Import files with the Import button and wait until each name shows in the card list. */
export async function importFiles(page: Page, files: { name: string; mimeType: string; buffer: Buffer }[], names: string[]): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await (await chooser).setFiles(files);
  for (const name of names) await expect(cardList(page).getByText(name, { exact: true })).toBeVisible();
}

/** Show `card` in the editor on its `tab` tab. */
export async function openCard(page: Page, card: string, tab: string): Promise<void> {
  await cardList(page).getByText(card, { exact: true }).click();
  await page.getByRole("tab", { name: tab, exact: true }).click();
}
```
`apps/web/e2e/dialogs.spec.ts` (new):
```ts
import { expect, test } from "./fixtures.ts";
import { actions, bytesOf, cardList, importFiles, json, openCard, watchErrors } from "./helpers.ts";

// The three confirm dialogs phase 2 tested only in components (phase 3 spec §6), end to end in both browsers and
// both builds. The `netViolations` fixture guards every test's context.

/** A V3 JSON card whose nsfw tag gives exactly one judgement (tags-rating:/data/rating). */
const TAGS = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "E2E Tags", description: "A test card.", first_mes: "Hello.", tags: ["nsfw"] } };
const BOOK = { spec: "lorebook_v3", data: { name: "E2E Book", entries: [{ keys: ["castle"], content: "A castle.", enabled: true, insertion_order: 0, use_regex: false, extensions: {} }], extensions: {} } };
const PLAIN = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "E2E Plain", description: "Nothing to judge.", first_mes: "Hi." } };
const file = (name: string, value: unknown) => ({ name, mimeType: "application/json", buffer: json(value) });

test("Finish review asks first: Cancel keeps the review; Export decisions and finish downloads them and ends it", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [file("e2e-tags.json", TAGS)], ["E2E Tags"]);
  await openCard(page, "E2E Tags", "Review");
  const review = page.getByRole("tabpanel", { name: "Review" });
  await review.getByRole("button", { name: "Reject", exact: true }).click();
  const finish = review.getByRole("button", { name: "Finish review" });
  await expect(finish).toBeEnabled();

  await finish.click();
  let dialog = page.getByRole("dialog", { name: "Finish the review?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(review.getByText("The nsfw tag was read as rating: adult.", { exact: false })).toBeVisible();

  await finish.click();
  dialog = page.getByRole("dialog", { name: "Finish the review?" });
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export decisions and finish" }).click();
  const decisions = await bytesOf(await downloaded);
  expect(decisions.name).toBe("e2e-tags.decisions.json");
  const parsed = JSON.parse(Buffer.from(decisions.bytes).toString("utf8")) as { tool: string; version: number; decisions: Record<string, unknown> };
  expect([parsed.tool, parsed.version]).toEqual(["ccedit", 1]);
  expect(Object.values(parsed.decisions)).toEqual([{ kind: "reject" }]);
  await expect(dialog).toHaveCount(0);
  await expect(review.getByText("The review of this card is finished.", { exact: false })).toBeVisible();
  expect(errors).toEqual([]);
});

test("Reset asks first: Cancel keeps the edit; Reset card lifts the original again", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [file("e2e-plain.json", PLAIN)], ["E2E Plain"]);
  await openCard(page, "E2E Plain", "Character");
  await page.getByLabel("Name", { exact: true }).fill("E2E Renamed");
  await expect(cardList(page).getByText("E2E Renamed", { exact: true })).toBeVisible();

  await page.getByRole("tab", { name: "Original", exact: true }).click();
  await page.getByRole("button", { name: "Reset…" }).click();
  let dialog = page.getByRole("dialog", { name: "Reset this card?" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cardList(page).getByText("E2E Renamed", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Reset…" }).click();
  dialog = page.getByRole("dialog", { name: "Reset this card?" });
  await dialog.getByRole("button", { name: "Reset card" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(cardList(page).getByText("E2E Plain", { exact: true })).toBeVisible();
  await expect(cardList(page).getByText("E2E Renamed", { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("a restore conflict asks per card: Keep both, Cancel and Replace each do what they say", async ({ page, appUrl }, info) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [file("e2e-book.json", BOOK), file("e2e-plain.json", PLAIN), file("e2e-tags.json", TAGS)], ["E2E Book", "E2E Plain", "E2E Tags"]);
  const backupPath = info.outputPath("backup.zip");
  const downloaded = page.waitForEvent("download");
  await actions(page).getByRole("button", { name: "Back up workspace" }).click();
  await (await downloaded).saveAs(backupPath);

  await openCard(page, "E2E Tags", "Character");
  await page.getByLabel("Name", { exact: true }).fill("E2E Changed");
  await expect(cardList(page).getByText("E2E Changed", { exact: true })).toBeVisible();

  const chooser = page.waitForEvent("filechooser");
  await actions(page).getByRole("button", { name: "Restore…" }).click();
  await (await chooser).setFiles(backupPath);
  // The backup lists its cards by name: Book, Plain, Tags. Each clash asks on its own.
  const answers: [string, string][] = [["E2E Book", "Keep both"], ["E2E Plain", "Cancel"], ["E2E Tags", "Replace"]];
  for (const [name, answer] of answers) {
    const dialog = page.getByRole("dialog", { name: "This card is already here" });
    await expect(dialog).toContainText(`“${name}”`);
    await dialog.getByRole("button", { name: answer, exact: true }).click();
    await expect(dialog.getByText(`“${name}”`)).toHaveCount(0);
  }
  await expect(page.getByText("Restored 2 cards.")).toBeVisible();
  await expect(page.getByRole("list", { name: "Restore failures" })).toContainText("E2E Plain");
  await expect(page.getByRole("list", { name: "Restore failures" })).toContainText("cancelled: dismissed");
  const cards = cardList(page);
  await expect(cards.getByText("E2E Book", { exact: true })).toHaveCount(2);
  await expect(cards.getByText("E2E Plain", { exact: true })).toHaveCount(1);
  await expect(cards.getByText("E2E Tags", { exact: true })).toHaveCount(1);
  await expect(cards.getByText("E2E Changed", { exact: true })).toHaveCount(0);
  expect(errors).toEqual([]);
});
```
`apps/web/e2e/phase3.spec.ts` (new):
```ts
import { liftFile, readChunks, textChunk, v4AsV3, validate, writeChunks, type JsonObject } from "../../../packages/core/src/index.ts";
import { readText } from "../../../packages/core/src/container/png.ts";
import { expect, test } from "./fixtures.ts";
import { actions, bytesOf, cardList, importFiles, json, openCard, watchErrors } from "./helpers.ts";

// Phase 3 end to end (spec §8), in both browsers and both builds; the `netViolations` fixture guards each context.

const V2 = { spec: "chara_card_v2", spec_version: "2.0", data: { name: "E2E PNG", description: "From a PNG.", personality: "", scenario: "", first_mes: "Hi {{user}}.", mes_example: "", creator_notes: "", system_prompt: "", post_history_instructions: "", alternate_greetings: [], tags: ["fantasy"], creator: "e2e", character_version: "1", extensions: {} } };
/** A valid 1×1 PNG. */
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** A V2 card in a PNG `chara` chunk, written with the core's PNG chunk writer. */
function pngCard(): Buffer {
  const chunks = readChunks(new Uint8Array(Buffer.from(PIXEL, "base64")));
  const end = chunks.findIndex((c) => c.type === "IEND");
  chunks.splice(end, 0, textChunk("chara", Buffer.from(JSON.stringify(V2)).toString("base64")));
  return Buffer.from(writeChunks(chunks));
}

/** The card payloads of a PNG by keyword, decoded from base64 JSON. */
function payloads(bytes: Uint8Array): Map<string, JsonObject> {
  const out = new Map<string, JsonObject>();
  for (const chunk of readChunks(bytes)) {
    const text = chunk.type === "tEXt" ? readText(chunk) : null;
    if (text) out.set(text.keyword, JSON.parse(Buffer.from(text.text, "base64").toString("utf8")) as JsonObject);
  }
  return out;
}

test("export a card as a V4 + V3.1 PNG: both chunks, no chara, and ccv3 is v4AsV3 of ccv4", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [{ name: "e2e-png.png", mimeType: "image/png", buffer: pngCard() }], ["E2E PNG"]);
  await cardList(page).getByText("E2E PNG", { exact: true }).click();
  await actions(page).getByRole("button", { name: "Export…" }).click();
  const dialog = page.getByRole("dialog", { name: "Export cards" });
  await dialog.getByLabel("PNG", { exact: true }).check();
  // PNG defaults to the companion target (user decision; core defaultTarget).
  await expect(dialog.getByLabel("V4 + V3.1", { exact: true })).toBeChecked();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const file = await bytesOf(await downloaded);
  expect(file.name).toBe("e2e-png.v4+v31.png");

  const found = payloads(file.bytes);
  expect([...found.keys()].sort()).toEqual(["ccv3", "ccv4"]);
  const v4 = found.get("ccv4")!;
  const v3 = found.get("ccv3")!;
  expect(v4.spec).toBe("chara_card_v4");
  expect(v3).toEqual(v4AsV3(v4, "card").doc);
  expect((v3.data as JsonObject).name).toBe("E2E PNG");
  // Read back with the core, the file is a clean V4 card (the reader prefers ccv4).
  const lifted = liftFile(file.bytes, file.name);
  expect(lifted.report.form).toBe("v4");
  expect((lifted.doc.data as JsonObject).name).toBe("E2E PNG");
  expect(validate(lifted.doc, "card").filter((d) => d.severity === "error")).toEqual([]);
  expect(errors).toEqual([]);
});

/** A V4 card with two scripts: a plain one, and one whose pattern backtracks for ever on a run of "a"s. */
const SCRIPTED = {
  spec: "chara_card_v4", spec_version: "4.0",
  data: {
    name: "E2E Scripts", creator: "", character_version: "", tags: [], description: "", personality: "", scenario: "", mes_example: "",
    system_prompt: "", post_history_instructions: "", first_mes: "Hi.", alternate_greetings: [], group_only_greetings: [],
    creator_notes: "", extensions: {},
    scripts: [
      { name: "Colour", find: "/colou?r/gi", replace: "hue", targets: ["ai_output"], mode: "display" },
      { name: "Runaway", find: "/^(a+)+$/", replace: "", targets: ["ai_output"], mode: "display" },
    ],
  },
};

test("the Scripts tab's Test panel runs a pattern in its Worker; a runaway pattern is stopped as too slow", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [{ name: "e2e-scripts.json", mimeType: "application/json", buffer: json(SCRIPTED) }], ["E2E Scripts"]);
  await openCard(page, "E2E Scripts", "Scripts");

  const panel = async (script: string) => {
    const pane = page.getByRole("group", { name: script });
    await pane.getByText("Test", { exact: true }).click(); // opens the <details>
    return pane.getByRole("region", { name: `Test ${script}` });
  };

  const colour = await panel("Colour");
  await colour.getByLabel("Sample text").fill("Color and colour.");
  await colour.getByRole("button", { name: "Run test" }).click();
  const result = colour.getByRole("status", { name: "Test result" });
  await expect(result).toContainText("2 matches");
  await expect(result.locator("pre")).toHaveText("hue and hue.");

  const runaway = await panel("Runaway");
  await runaway.getByLabel("Sample text").fill(`${"a".repeat(40)}!`);
  await runaway.getByRole("button", { name: "Run test" }).click();
  await expect(runaway.getByRole("alert")).toContainText("pattern too slow", { timeout: 5000 });

  // The stopped Worker is replaced: the next test runs.
  await colour.getByLabel("Sample text").fill("COLOR");
  await colour.getByRole("button", { name: "Run test" }).click();
  await expect(result.locator("pre")).toHaveText("hue");
  // Testing never changed the card.
  await page.getByRole("tab", { name: "Raw JSON", exact: true }).click();
  await expect(page.getByRole("region", { name: "Raw JSON" })).toContainText('"replace": "hue"');
  expect(errors).toEqual([]);
});
```

- [ ] **Step 2: Bring `editor.spec.ts` up to the phase 3 defaults and watch it fail first**

Run first: `pnpm build:web && pnpm build:offline && CI=1 pnpm exec playwright test apps/web/e2e/editor.spec.ts --project chromium-static`
Expected: FAIL: `Expected: "e2e-png.v4.png"`, `Received: "e2e-png.v4+v31.png"` (Task 7 made PNG default to the companion). Then apply (if Task 7 already made these edits, skip this step):

`apps/web/e2e/editor.spec.ts`:
```diff
--- a/apps/web/e2e/editor.spec.ts
+++ b/apps/web/e2e/editor.spec.ts
@@ -64,7 +64,8 @@ async function exportOne(page: Page, cardName: string, format: "JSON" | "PNG" |
   await cardList(page).getByText(cardName, { exact: true }).click();
   await actions(page).getByRole("button", { name: "Export…" }).click();
   const dialog = page.getByRole("dialog", { name: "Export cards" });
-  await expect(dialog.getByText(cardName, { exact: false })).toBeVisible();
+  // The name shows in the description, and again in the down-conversion preview for a V3.1 target.
+  await expect(dialog.getByText(cardName, { exact: false }).first()).toBeVisible();
   await dialog.getByLabel(format, { exact: true }).check();
   const downloaded = page.waitForEvent("download");
   await dialog.getByRole("button", { name: "Export", exact: true }).click();
@@ -142,12 +143,13 @@ test("import, review, edit and undo, export, back up, reload, restore", async ({
     expect(data.rating).toBeUndefined();
     expect(JSON.parse(Buffer.from(asJson.bytes).toString("utf8")).data.extensions.ccedit.source.fileName).toBe("e2e-tags.json");
 
+    // PNG and CHARX default to the V4 + V3.1 companion (phase 3); the reader still takes the V4 payload.
     const asPng = await exportOne(page, "E2E PNG", "PNG");
-    expect(asPng.name).toBe("e2e-png.v4.png");
+    expect(asPng.name).toBe("e2e-png.v4+v31.png");
     expect(checkV4(asPng, "card").source.container).toBe("png");
 
     const asCharx = await exportOne(page, "E2E PNG", "CHARX");
-    expect(asCharx.name).toBe("e2e-png.v4.charx");
+    expect(asCharx.name).toBe("e2e-png.v4+v31.charx");
     expect(checkV4(asCharx, "card").source.container).toBe("charx");
 
     const book = await exportOne(page, "E2E Book", "JSON");
```

Run: `pnpm build:web && pnpm build:offline && CI=1 pnpm exec playwright test`
Expected: `40 passed`: the 20 existing runs (`offline-platform.spec.ts` ×16, `editor.spec.ts` ×4) and the 20 new ones. (`CI=1` makes Playwright start its own `vite preview` instead of reusing a server already on port 4173, which may be serving another build.)

These specs exercise features Tasks 6, 7, 9 and 12 already built, so apart from `editor.spec.ts` above they pass at once. To see one bite, change `defaultTarget`'s PNG case to `"v4"` in `packages/core/src/write/write.ts`, rebuild: the export test fails at `toBeChecked()` on "V4 + V3.1"; put it back.

- [ ] **Step 3: README and specs**

`README.md`:
`README.md`:
```diff
--- a/README.md
+++ b/README.md
@@ -1,13 +1,15 @@
 # ccedit: character card editor and upgrader
 
 Reads character cards in every form in use (V1, V2, V3, V3 with 3.1's keys, V4; JSON, PNG/APNG, CHARX), upgrades
-them to Card V4 with a record of every change, validates them, and writes V4 JSON, PNG or CHARX.
+them to Card V4 with a record of every change, validates them, and writes them as V4, as V3.1, or as V4 with a V3.1
+companion, in JSON, PNG or CHARX.
 
-**Your original files are never changed.** Every output is a new file named `<name>.v4.<ext>`. Before writing
-anything, ccedit checks every output path and refuses the whole run if one would be, replace, or write through a
-link to an input. No option turns this off.
+**Your original files are never changed.** Every output is a new file named `<name>.<target>.<ext>`
+(`kaylee.v4.json`, `kaylee.v4+v31.png`, `kaylee.v31.json`). Before writing anything, ccedit checks every output path
+and refuses the whole run if one would be, replace, or write through a link to an input. No option turns this off.
 
-Phase 1 is the core library and the command line; phase 2 adds a browser editor over the same core (see Web editor).
+Phase 1 is the core library and the command line; phase 2 adds a browser editor over the same core (see Web editor);
+phase 3 adds V3.1 output, `ccedit export`, decisions replay, the remaining editor tabs and the full lint set.
 
 ## Build
 
@@ -28,8 +30,11 @@ command, define a shell alias such as `alias ccedit="node $PWD/packages/cli/dist
 ```sh
 ccedit inspect  <file|dir>… [--json] [-r]
 ccedit validate <file|dir>… [--json] [-r]
-ccedit upgrade  <file|dir>… -o <dir> [--format same|json|png|charx] [--guesses fail|accept|reject]
+ccedit upgrade  <file|dir>… -o <dir> [--format same|json|png|charx] [--target v4|v4+v31|v31]
+                [--v4-only keep|drop] [--decisions file.json] [--guesses fail|accept|reject]
                 [--report out.json|out.md] [--no-provenance] [-r] [--force]
+ccedit export   <file|dir>… -o <dir> [--target v4|v4+v31|v31] [--format same|json|png|charx]
+                [--v4-only keep|drop] [--report out.json|out.md] [--no-provenance] [-r] [--force]
 ```
 
 - **inspect** shows each file's container, the card payloads inside (and which one is read), its form, and how
@@ -37,9 +42,33 @@ ccedit upgrade  <file|dir>… -o <dir> [--format same|json|png|charx] [--guesses
 - **validate** checks V4 files, as they are, against the Card V4 schema and the lint rules.
 - **upgrade** lifts each card to V4 and writes it to `-o <dir>` (created if missing, and may be the inputs' own
   folder, since outputs never share a name with their source). `--format same` (the default) keeps the input's
-  container, except that an `.apng` input is written as `.v4.png`; lorebooks are always written as JSON.
-  `--target v4` is the only target in phase 1 (`--target` is refused for anything else), and `--decisions` is
-  refused in phase 1.
+  container, except that an `.apng` input is written as PNG; lorebooks are always written as JSON.
+- **Targets** (`--target`, for `upgrade` and `export`):
+  - `v4`: Card V4 only (a PNG gets a `ccv4` chunk; a CHARX gets `card_v4.json`).
+  - `v4+v31`: V4 with a V3.1 companion for readers that know only V3 (a PNG gets a `ccv4` and a `ccv3` chunk; a
+    CHARX gets `card_v4.json` and `card.json`). The companion is made afresh from the V4 card on every write. JSON
+    has no companion form: `v4+v31` with JSON fails that card and says to use `v4` or `v31`.
+  - `v31`: V3.1 only (a PNG gets a `ccv3` chunk; a CHARX gets `card.json`; JSON is the V3 document).
+  - The default is `v4+v31` for PNG and CHARX and `v4` for JSON, chosen per card from the format it is written in.
+    Lorebooks are written as V4 or V3.1 JSON.
+- **What V3.1 can't carry** (`--v4-only`, with `v4+v31` and `v31`): V4 fields with a 3.1 key go back to
+  `extensions`; fields with no place in V3 (`content_warnings`, `appearance`, `voice`, asset `alt` and `license`,
+  lorebook translations, scripts that SillyTavern's form can't hold exactly, …) are kept under
+  `extensions.ccedit.v4`, keyed by their V4 JSON Pointer, with `keep` (the default), and are listed as `info`
+  changes; upgrading such a file again restores them. With `drop` they are left out and listed as losses.
+- **Scripts are written in SillyTavern's form only** (`extensions.regex_scripts`), and only when reading that form
+  back gives exactly the same script; anything else (translation targets, a `lang`, replacements SillyTavern reads
+  differently, unknown keys) is kept under `extensions.ccedit.v4`. They are never written in RisuAI's form as well,
+  because reading both forms would bring each script back twice. `variables` become RisuAI `defaultVariables`.
+- **export** reads V4 cards only and writes the chosen target without lifting anything. A non-V4 file named as an
+  operand fails ("not a V4 card; run ccedit upgrade"); one found by expanding a directory is skipped with one line
+  and listed in the report. When expanding directories, export skips earlier ccedit outputs only of the target it
+  is writing (so `export lib -o lib` can turn `kaylee.v4.png` into `kaylee.v4+v31.png`). It shares `upgrade`'s
+  never-overwrite checks, collision handling and report.
+- **`--decisions <file.json>`** (`upgrade`) replays a decisions file, the one the web editor's **Export decisions**
+  writes (`{ "tool": "ccedit", "version": 1, "decisions": … }`), before `--guesses` handles whatever is left. A
+  decision that matches no change on a card is listed as "not applied" in the report. A missing or malformed file
+  fails the run before anything is written.
 - `-r` reads directories recursively; without it, only the files directly inside are read.
 - Inputs are files and directories. There is no built-in glob: patterns such as `cards/*.png` are expanded by your
   shell. On Windows `cmd`, which doesn't expand them, pass directories instead.
@@ -49,8 +78,9 @@ ccedit upgrade  <file|dir>… -o <dir> [--format same|json|png|charx] [--guesses
   `Alice.png` and `Alice.json` with `--format json`), those two fail, naming both, and the rest are written.
 - Earlier ccedit outputs found in a directory are skipped, not upgraded again (one line each), so
   `upgrade lib -o lib` can be re-run with `--force` to replace its earlier outputs. A file counts as one only when
-  it is named like an output (`<name>.v4.json`, `.v4.png`, `.v4.charx`) and carries `extensions.ccedit.source`; a
-  renamed earlier output is upgraded like any other card. A file you name directly is always treated as an input,
+  it is named like an output of any target (`<name>.v4.<ext>`, `<name>.v4+v31.<ext>`, `<name>.v31.<ext>`) and
+  carries `extensions.ccedit.source` (in its V4 payload, or its V3 payload for a pure V3.1 file); a renamed earlier
+  output is upgraded like any other card. A file you name directly is always treated as an input,
   and protected as one.
 
 Exit codes:
@@ -61,6 +91,8 @@ Exit codes:
 | `1` | an error: an unreadable file, a failed write, a schema error, a refused run, or "no card files found" |
 | `2` | `upgrade` only: one or more cards were skipped because they need review (judgements) |
 
+`export` never exits 2: it decides nothing.
+
 A problem with one file is reported and the run continues with the others; the exit code reflects the worst
 outcome.
 
@@ -93,8 +125,9 @@ converter version), unless you pass `--no-provenance`.
 - Without `--force`, an existing output stops the run, and outputs are created by linking an exclusive temporary
   file into place, never by a replacing write. On a filesystem without hard links an exclusive copy is used
   instead; where neither works, that card fails with a message saying so.
-- **PNG output carries only the `ccv4` chunk.** Readers that know only V2/V3 (for example SillyTavern) will not
-  import an upgraded PNG until the V4 + V3.1 companion target ships in phase 3. Keep the originals for them.
+- **No `chara` backfill.** ccedit never writes a V2 `chara` chunk. A PNG written as `v4+v31` or `v31` carries
+  `ccv3`, which current SillyTavern and RisuAI read; SillyTavern builds that read only `chara` will not see the card
+  at all. Keep the originals for them.
 - **Most real SillyTavern regex scripts stay unconverted.** A script with `runOnEdit: true` has no V4 equivalent
   (Appendix F.3 of the spec) and is left as it is, and most real SillyTavern scripts have it set.
 - Differences between this converter and the Python reference that were accepted on purpose are listed in
@@ -103,8 +136,24 @@ converter version), unless you pass `--no-provenance`.
 ## Web editor
 
 `apps/web` is a browser editor over the same core. Import cards (drop them anywhere, use **Import**, or paste
-JSON), review each upgrade's judgements and losses, edit the card as V4 (Character, Greetings, Lorebook with
-decorator controls, Raw JSON, Original), see validation problems as you type, and export V4 JSON, PNG or CHARX.
+JSON), review each upgrade's judgements and losses, edit the card as V4, see validation problems as you type, and
+export it as V4, V4 + V3.1 or V3.1, in JSON, PNG or CHARX.
+
+The editor's tabs: **Character**, **Greetings**, **Lorebook** (decorator controls, per-entry translations),
+**Assets** (previews, add, replace, remove, reorder, main icon), **Scripts** (each with a **Test** panel),
+**Variables**, **Locales** (translations, with a marker when a translation is older than its base text, and
+**Mark as up to date**), **Meta & rating** (rating, content warnings, license, point of view, voice, appearance,
+and the kept originals under `extensions.ccedit`), **Raw JSON** and **Original**.
+
+- **Export** offers the target as well as the format. PNG and CHARX default to V4 + V3.1; JSON to V4. Before you
+  confirm, the dialog lists each card's down-conversion changes (what V3.1 keeps under `extensions.ccedit.v4`, or
+  drops when you choose **Drop it**).
+- **Problems** runs the full lint set (decorators, stale translations, legacy placeholders, duplicate extensions,
+  icon count, asset ratings, missing alt text, invalid script patterns and regex keys, unresolved judgements) in a
+  background Worker, a moment after you stop typing. Many problems offer a quick fix.
+- **Pattern tester:** a script's Test panel runs its pattern on sample text in a separate Worker with a 250 ms limit;
+  a pattern that takes longer is stopped and reported as "pattern too slow". Patterns are never run anywhere else:
+  the core only compiles them to report invalid ones.
 
 ### Build and open
 
@@ -125,16 +174,21 @@ pnpm build:offline   # one self-contained file: apps/web/dist-offline/ccedit.htm
 
 - Cards, their review state, their pictures and the exact bytes of every imported file are kept in the browser's
   IndexedDB on your machine. Nothing is uploaded anywhere: the page's Content Security Policy lets it load only its
-  own files (the offline file needs inline scripts but blocks every network request), so even a stray request would be refused by the browser.
+  own files (the offline file needs inline scripts, and starts its Workers from `blob:` URLs, but blocks every
+  network request), so even a stray request would be refused by the browser.
 - Edits save automatically (a few hundred milliseconds after you stop). Undo and redo (Ctrl/Cmd+Z,
-  Ctrl/Cmd+Shift+Z) work per card for the session.
+  Ctrl/Cmd+Shift+Z) work per card for the session, up to 500 steps or about 16 MiB of history per card, whichever
+  comes first (the oldest steps go first). Cards you are not looking at are dropped from memory once saved and read
+  back when you open them again; their undo history stays.
 - **Finish review** clears that card's undo history, and asks first. **Reset** discards the edits made since import
   and clears undo, and asks first. The imported original is kept and never changed.
 - Browsers keep one shared storage area for all pages opened from `file://`, so another local HTML file could read
   it. If that matters, use the static folder from a server instead.
 - **Memory mode:** if the browser won't let the editor store data (some private windows, some `file://` setups), it
   says so in a banner that stays up: "This browser won't let the editor keep data here. Nothing survives a reload —
-  use Back up workspace." Everything works, but only until the tab closes.
+  use Back up workspace." The banner also says why: no IndexedDB, a refused test write, a database that wouldn't
+  open, or one that couldn't be upgraded to this version (it is left as it was). Everything works, but only until
+  the tab closes.
 - Browsers may clear stored data under storage pressure even outside memory mode. Back up.
 
 ### Back up and restore
@@ -144,16 +198,21 @@ pnpm build:offline   # one self-contained file: apps/web/dist-offline/ccedit.htm
 - **Restore…** adds the cards of such a zip to the workspace. A card whose id is already there asks: **Replace** it,
   or **Keep both** (the restored copy gets a new id). Dismissing that question skips the card, and the result
   reports it as cancelled. A backup from a newer version of the editor is refused with a message.
+- Restore checks what it reads instead of trusting it: each card's list entry (name, error and pending counts,
+  picture) is worked out again from the card, and a card whose review data has the wrong shape fails on its own
+  with the reason.
 
 ### Never write-back
 
 The editor never asks for write access to any file, so it cannot change an imported original. Every export is an
-ordinary browser download under a new name: `<name>.v4.<ext>` (a lorebook is always `.v4.json`; an `.apng` becomes
-`.v4.png`), and several cards at once download as one `ccedit-export.zip`. **Download original** on the Original tab
-gives back the imported bytes unchanged. A test scans the built app and the sources for file-writing browser APIs
+ordinary browser download under a new name: `<name>.<target>.<ext>` (`.v4.`, `.v4+v31.` or `.v31.`; a lorebook is
+always JSON; an `.apng` is written as PNG), and several cards at once download as one `ccedit-export.zip`. Removing
+an asset on the Assets tab never touches the imported file. **Download original** on the Original tab gives back the
+imported bytes unchanged. A test scans the built app and the sources for file-writing browser APIs
 (`showSaveFilePicker`, `createWritable`, `showDirectoryPicker`, `showOpenFilePicker`) and fails if any appears.
 
-PNG output carries only the V4 chunk, so apps that read only V2 or V3 cards will not read it until phase 3.
+As on the command line, no V2 `chara` chunk is written: SillyTavern builds that read only `chara` won't see an
+exported PNG.
 
 ### One editing tab
 
@@ -161,9 +220,13 @@ Only one tab edits at a time. Another tab of the editor is read-only and shows a
 hand-over blocks typing in the first tab, saves its pending typing, then gives the other tab the lock. A tab that
 was busy or suspended for a few seconds (a large backup, a sleeping laptop) does not give up at once: it blocks
 typing, writes nothing, and checks whether another tab took over meanwhile. If none did, it goes on editing with
-nothing lost; if one did, it discards its unsaved typing (the other tab's edits are newer) and reloads. A read-only
-tab exports and backs up what is stored, so it includes the editing tab's saved changes. Closing or reloading the
-page while typing or a save is still pending asks first.
+nothing lost; if one did, it discards its unsaved typing (the other tab's edits are newer), says "Unsaved changes
+from before the pause were not kept", and reloads. Backup and export started during that check wait for it to end.
+A restore or reset checks before each write that this tab is still the editor; if another tab took over meanwhile
+(a long restore can stall the tab), it stops with a message saying how far it got, and an open "This card is already
+here" question closes. A read-only tab exports and backs up what is stored, so it includes the editing tab's saved
+changes. Closing or reloading the page saves pending typing and autosaves first, then hands the lock on; leaving
+while typing or a save is still pending asks first.
 
 ### Browsers
 
@@ -171,10 +234,10 @@ Current and previous Chrome/Edge and Firefox, desktop. The Playwright suite runs
 (`pnpm e2e`, after `pnpm exec playwright install chromium firefox` once). Safari is not
 tested, and not blocked.
 
-### Not in the editor yet (phase 3)
+### Not in the editor
 
-V3.1 down-conversion and companion export, reading a decisions file back (writing one works: **Export decisions**
-in the Review panel), and the Assets, Scripts, Variables, Locales and Meta & rating tabs.
+Reading a decisions file back in: replay one with `ccedit upgrade --decisions` instead. (Writing one works:
+**Export decisions** in the Review panel.)
 
 ## Layout
 
@@ -185,21 +248,25 @@ packages/core/src/
   decorator-table.ts           the known decorators of V4 §9.3 (argument shapes, values, order rule)
   decorator-run.ts             parseRun / serializeRun: a content's leading @@ run, raw lines kept byte for byte
   diff.ts                      diff / takeDiff (re-upgrade)
-  names.ts                     output names <base>.v4.<ext> (CLI and web)
+  names.ts                     output names <base>.<target>.<ext>, OUTPUT_TARGETS (CLI and web)
+  down/                        down.ts (v4AsV3: V4 → V3.1, CHANGES_V4 §12), appendix-f.ts (scripts back to
+                               SillyTavern's form)
   container/                   png.ts (tEXt, APNG-safe), unpack.ts (JSON, PNG/APNG, CHARX)
   lift/                        lift.ts runs the steps; namespace.ts, card.ts, book.ts, entry.ts, pov.ts,
                                appendix-f-card.ts, appendix-f-entries.ts; file.ts (liftFile, applyGuesses)
-  validate/                    index.ts (validate), schema.ts, lint.ts, schemas.generated.ts and
-                               validators.generated.ts (generated)
-  write/write.ts               writeV4
+  validate/                    index.ts (validate), schema.ts, lint.ts (RULES), rules/<rule-id>.ts (one file per lint
+                               rule), schemas.generated.ts and validators.generated.ts (generated)
+  write/write.ts               writeV4, writeCard (targets v4, v4+v31, v31), defaultTarget
   index.ts                     the public API; the core has no DOM and no Node APIs
 packages/core/test/            unit, golden and property tests; helpers/ holds shared test builders
-packages/cli/src/              main.ts, args.ts, io.ts, inputs.ts, safety.ts, report.ts, commands/{inspect,validate,upgrade}.ts
+packages/cli/src/              main.ts, args.ts, io.ts, inputs.ts, safety.ts, report.ts,
+                               commands/{inspect,validate,upgrade,export}.ts
 packages/cli/test/             end-to-end tests on temp directories; helpers.ts
 packages/workspace/src/        the editor's behaviour without a DOM: stores (IndexedDB, memory), import, edits and
                                undo, review, original operations, export, backup/restore, the editing-tab lock
-apps/web/                      React UI: src/ (components), test/ (jsdom component tests, no-write-back and CSP
-                               checks), e2e/ (Playwright), vite.config.ts and vite.offline.config.ts
+apps/web/                      React UI: src/ (components; the validation and pattern-tester Workers), test/ (jsdom
+                               component tests, no-write-back and CSP checks), e2e/ (Playwright),
+                               vite.config.ts and vite.offline.config.ts
 fixtures/golden/               inputs/, expected/ (from the Python converter), MANIFEST.json, DIFFERENCES.md,
                                fingerprint-texts.json
 schemas/                       vendored V4 JSON Schemas
@@ -219,13 +286,9 @@ variable, else `../chatbot`. Nothing in chatbot is ever written.
 Checks: `pnpm build`, `pnpm typecheck`, `pnpm test`; for the editor, `pnpm release-check` (both web builds and the
 Playwright suite too).
 
-## Later phases
-
-- **Phase 3, completeness:** V3.1 down-conversion and companion output, `ccedit export`, `--decisions` replay and
-  reading a decisions file back in the editor, the remaining editor tabs (Assets, Scripts, Variables, Locales,
-  Meta & rating), the full lint set, and the script pattern tester.
-
 ## Specs
 
 - Design: `docs/superpowers/specs/2026-11-22-character-card-editor-design.md`
+- Web editor (phase 2): `docs/superpowers/specs/2026-11-22-ccedit-phase2-web-design.md`
+- V3.1 output and editor completeness (phase 3): `docs/superpowers/specs/2026-11-23-ccedit-phase3-design.md`
 - Card V4: `../chatbot/docs/reference/character-card-spec-v3/SPEC_V4.md`
```

Specs:

`docs/superpowers/specs/2026-11-23-ccedit-phase3-design.md`:
```diff
--- a/docs/superpowers/specs/2026-11-23-ccedit-phase3-design.md
+++ b/docs/superpowers/specs/2026-11-23-ccedit-phase3-design.md
@@ -27,7 +27,8 @@ JSON stays V4 by default.
 ## 2. Down-conversion (core)
 
 `packages/core/src/down/` ports `v4_as_v3` / `entry_as_v3` from `../chatbot/companion/card_v4.py`, following
-CHANGES_V4 §12 and main §7.2.
+CHANGES_V4 §12 and main §7.2: `down.ts` holds `v4AsV3`, `appendix-f.ts` writes scripts back in SillyTavern's
+form. Upgrading a V3.1 file again restores what `extensions.ccedit.v4` kept (`lift/kept-v4.ts`).
 
 ```ts
 export interface DownOptions { v4Only?: "keep" | "drop" }          // default "keep"
@@ -41,7 +42,8 @@ export function v4AsV3(card: JsonObject, kind: "card" | "lorebook", options?: Do
   `alt` / `rating` / `credit` / `license`, lorebook `localizations`, a locale's `additional_keys`): with
   `v4Only: "keep"` they are kept under `extensions.ccedit.v4` (keyed by their V4 JSON Pointer) and recorded as `info`;
   with `"drop"` they are removed and recorded as `loss`.
-- `scripts` are written in SillyTavern and/or RisuAI form where Appendix F allows; a script that fits neither stays
+- `scripts` are written in SillyTavern's form only, and only when the lift's Appendix F.3 reads that form back as
+  exactly the same script (writing RisuAI's form too would bring each script back twice); any other script stays
   in `extensions.ccedit.v4` (or is a `loss` with drop). `variables` become RisuAI `defaultVariables`.
 - Fingerprints are dropped (`info`). Decorators stay as they are; `position`, `secondary_keys` and `selective` are not
   restored.
@@ -55,6 +57,8 @@ files phase 1 already generates. Accepted divergences go in `fixtures/golden/DIF
 
 ## 3. Writers and targets (core)
 
+In `packages/core/src/write/write.ts`, beside `writeV4`:
+
 ```ts
 export type Target = "v4" | "v4+v31" | "v31";
 export interface WriteCardOptions extends WriteOptions { target: Target; v4Only?: "keep" | "drop" }
@@ -83,10 +87,16 @@ export function defaultTarget(format: OutputFormat): Target;       // png, charx
   [--no-provenance] [-r]`: reads V4 cards only (a non-V4 input fails that card: "not a V4 card; run ccedit upgrade"),
   applies reader duties but no lift, and writes the chosen target. It uses the same never-overwrite guard, two-pass
   read, input expansion, collision handling and report as `upgrade`.
+- The CLI's `upgrade` and `export` share one pipeline (`packages/cli/src/commands/convert.ts`; `export.ts` is the
+  V4-only reader). Decisions files are read and replayed by the core (`packages/core/src/decisions.ts`).
 - Output names stay `<base>.<target>.<ext>` (`kaylee.v4+v31.png`, `kaylee.v31.json`). The earlier-output rule widens
   from `.v4.` to any target name: a file found by expanding a directory is skipped when it is named
   `<base>.(v4|v4+v31|v31).<ext>` and carries `extensions.ccedit.source` (in its V4 payload, or its V3 payload for a
   pure V3.1 file). `--force` replaces only such files. A file named as an operand is always an input.
+- `export` narrows both rules for directories: it skips earlier outputs only of the target it writes for that file
+  (from `--target`, else `defaultTarget` of the format it would be written as), and a non-V4 file found in a
+  directory is skipped with one line and listed in the report (exit 0); a non-V4 operand still fails. Skipped files
+  stay inside the never-overwrite guard.
 
 ## 5. Editor completeness (web, core lint)
 
@@ -113,13 +123,16 @@ All new UI follows the phase 2 editing rules (§1).
 
 ### 5.2 Lint and validation
 
-The 14 rules of main §8 beyond `entry-id-missing-or-duplicate` are added in core, one file per rule under
-`packages/core/src/validate/rules/`, registered in `RULES`, each with an optional `fix`:
+The 14 rules of main §8 beyond `entry-id-missing-or-duplicate` are added in core, one file per rule named by its
+id, `packages/core/src/validate/rules/<rule-id>.ts` (each exporting a `LintRule`), registered in `RULES` in
+`packages/core/src/validate/lint.ts`, each with an optional `fix`. `entry-id-missing-or-duplicate` moves to
+`rules/` too, so every rule has its own file:
 `decorator-after-body`, `decorator-unescaped-comma`, `decorator-unknown-no-fallback`, `decorator-bad-value`,
 `decorator-in-translation`, `stale-translation`, `legacy-placeholder`, `duplicate-standard-extension`,
 `main-icon-count`, `asset-rating-exceeds-card`, `inline-missing-alt`, `script-pattern-invalid`, `regex-key-invalid`,
 `unresolved-judgement` (this one needs the sidecar: `validate(doc, kind, { pending })`). The CLI's `validate` and
-the web Problems panel use them unchanged. In the web app, validation runs in a Worker (main §8), debounced 300 ms.
+the web Problems panel use them unchanged. In the web app, validation runs in a Worker (main §8), debounced 300 ms:
+`apps/web/src/validate/validate.worker.ts`, driven by `client.ts` and `useValidation.ts` beside it.
 
 ### 5.3 Pattern tester
 
@@ -127,26 +140,45 @@ User-supplied patterns run only in a dedicated Worker with a 250 ms limit; on ti
 the panel says "pattern too slow". Invalid patterns and runtime errors show their message. The core only compiles
 patterns (for `script-pattern-invalid` / `regex-key-invalid`); it never runs one against text during conversion or
 validation. The offline build creates its Workers from inlined blobs, so its CSP adds `worker-src blob:` and nothing
-else; the static build loads them as its own files (`worker-src 'self'`). Network stays blocked (tested).
+else; the static build loads them as its own files (`worker-src 'self'`). Network stays blocked (tested). Files:
+`apps/web/src/scripts/pattern.worker.ts` and `PatternTester.tsx` (the Test panel), and the Worker factories
+`apps/web/src/workers/spawn.ts` (static) and `spawn.offline.ts` (offline build).
+
+### 5.4 Where the tabs live
+
+`apps/web/src/editor/`: `AssetsTab.tsx` (binaries through `packages/workspace/src/asset-files.ts`), `ScriptsTab.tsx`,
+`VariablesTab.tsx`, `locales/LocalesTab.tsx` (with `locales/translations.ts`; entry translations in
+`lorebook/EntryTranslations.tsx`), `MetaTab.tsx` (Meta & rating). Tab order: Character, Greetings, Lorebook, Assets,
+Scripts, Variables, Locales, Meta & rating, Raw JSON, Original.
 
 ## 6. Phase 2 follow-ups
 
 - `openStore` reports why it fell back to memory (no IndexedDB, probe failed, open failed, migration failed), and the
-  storage banner shows the reason. Required before any schema v2.
-- Restore re-checks each card's summary (recomputed) and sidecar shape instead of trusting the backup.
-- Undo history is bounded by size as well as count; idle working copies are evicted from memory.
+  storage banner shows the reason. Required before any schema v2. The MemoryStore it returns carries
+  `fallback: StoreFallback` (`{ reason, detail }`, `packages/workspace/src/store.ts`), mirrored by
+  `Workspace.fallback`; a failed migration is a `MigrationError` from `IdbStore.open`.
+- Restore re-checks each card's summary (recomputed) and sidecar shape instead of trusting the backup
+  (`checkSidecar` and `readBackup` in `packages/workspace/src/backup.ts`).
+- Undo history is bounded by size as well as count (`HISTORY_BYTES`, 16 MiB per card by `entryBytes`: 2 bytes per
+  UTF-16 unit of the entry's ops, inverse, decisions and label as JSON, plus the bytes of pictures kept for undo; the
+  newest entry always stays); idle working copies are evicted from memory (`Workspace.evictIdle(keep)`, called
+  after a card switch has been flushed: every open card but the shown one with nothing in `Workspace.unsaved()`;
+  their histories stay).
 - The read-only acceptance tests the phase 2 Task 13 review found missing (Original and Raw JSON controls disabled,
   Download original still enabled).
 - Playwright covers the confirm dialogs phase 2 tested only in components: Finish review, Reset, a restore conflict.
 - From the phase 2 fix-wave review:
   - Restore and reset check the editing lock before each store write and stop with a clear message if this tab is
     no longer the editor (a long restore can stall the tab so another takes over; a "replace" answered afterwards must
-    not overwrite the other tab's edits). Open conflict dialogs close when the tab goes read-only.
+    not overwrite the other tab's edits). Open conflict dialogs close when the tab goes read-only. They ask the
+    check given to `Workspace.setWriteCheck`, wait while writes are paused for a lock check, and throw
+    `NotEditorError` when the answer is no.
   - When a stall check ends in read-only and the tab had unsaved edits or drafts, say that those changes were not
     kept (today the drop is silent beyond the generic notice).
   - `#detectGap` treats exactly `timeoutMs` as a gap (`>=`), matching the read-only tab's promotion test.
   - On pagehide, save drafts and autosaves before posting the lock's goodbye.
-  - Backup and export while the lock is "checking" wait for the check to end.
+  - Backup and export while the lock is "checking" wait for the check to end (`useLock().settled()`; backups go
+    through `apps/web/src/backup/useBackUp.ts`).
 
 ## 7. Error handling
```
`docs/superpowers/specs/2026-11-22-character-card-editor-design.md`:
```diff
--- a/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
+++ b/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
@@ -65,8 +65,9 @@ packages/core/          pure TypeScript; no DOM, no Node APIs; runs in browser,
   src/                  json.ts, patch.ts, model.ts, recorder.ts, text.ts, decorators.ts, errors.ts, detect.ts, assets.ts
   src/container/        png.ts (tEXt read/write, APNG-safe), unpack.ts (JSON, PNG/APNG, CHARX)
   src/lift/             lift.ts runs the steps in order (§5); card.ts, book.ts, entry.ts, pov.ts, appendix-f-*.ts; file.ts
-  src/validate/         schema.ts (Ajv), lint.ts, index.ts
-  src/write/            write.ts: serialize to each container
+  src/validate/         schema.ts (Ajv), lint.ts (RULES), rules/<rule-id>.ts (one file per lint rule), index.ts
+  src/down/             down.ts (v4AsV3, §7.2), appendix-f.ts
+  src/write/            write.ts: serialize to each container (writeV4, writeCard with targets)
 packages/cli/           Node bin `ccedit`, imports only @ccedit/core
 apps/web/               React app, imports only @ccedit/core
 fixtures/
```

- [ ] **Step 4: Final verification from a clean install**

```bash
rm -rf node_modules packages/*/node_modules apps/web/node_modules packages/*/dist packages/*/tsconfig.tsbuildinfo \
  apps/web/dist apps/web/dist-offline test-results
pnpm install --frozen-lockfile
pnpm exec playwright install chromium firefox
CI=1 pnpm release-check; echo "release-check exit $?"
pnpm vitest run 2>&1 | grep -c '↓'
```

Expected:
- `pnpm install` finishes with no peer-dependency warning.
- `release-check` runs build, typecheck, both web builds, `pnpm test`, then Playwright; `release-check exit 0`.
- `pnpm test`: every file passes, `0 failed`, nothing skipped (the no-write-back and CSP tests scan the fresh builds). The count is phase 2's 888 tests in 73 files plus each phase 3 task's tests; the try run (all of Tasks 0-13) had `Test Files  96 passed (96)`, `Tests  1212 passed (1212)`.
- Playwright: `40 passed`.
- The `grep -c '↓'` prints `0`.

- [ ] **Step 5: Commit**

```bash
git add apps/web/e2e README.md docs/superpowers/specs
git commit -m "Phase 3 end to end: V4 + V3.1 export, pattern tester and confirm dialogs in Playwright; README and specs"
```

---

## Appendix: what the plan writers ran

### Tasks 0-2

**What ran.** Clone at `S/plan3/try-core` (from master `5bbf116`), `pnpm install --frozen-lockfile`. Tasks 0-2 were applied in order and committed there; the plan text above is generated (`S/plan3/gen-core.py`) from those files, and the modify snippets from `git diff 5bbf116`. A second fresh clone (`S/plan3/try-core-stage`) replayed the plan task by task: each task's new tests FAIL before its implementation (Task 1: 20 failed; Task 2: 41 failed) and pass after, and the tree after Task 2 was identical to `try-core` (before the export-expansion ruling, which was then applied and re-run in `try-core`: CLI 89 tests, whole suite 978 passed).

| After | Task Verify | `pnpm typecheck` | `pnpm test` |
|---|---|---|---|
| Task 0 | `Tests 36 passed (36)` | exit 0 | 926 passed, 4 skipped |
| Task 1 | `Tests 21 passed (21)` | exit 0 | 948 passed, 4 skipped |
| Task 2 | `Tests 107 passed (107)`; workspace `181 passed` | exit 0 (after `pnpm build`) | 978 passed, 4 skipped |

The property tests were repeated 6 times (300 / 100 / 50×2 runs each) without a failure. A sample of 300 generated cards: all schema-valid; 25 had scripts written in SillyTavern's form, 194 had scripts kept. The built CLI was smoke-tested (`upgrade --target v31`, then `export` of that output refuses it as not V4). Playwright and the web suites outside `pnpm test` were not run: no web code changed (the workspace re-exports keep the web's imports and types, and `pnpm typecheck` includes `apps/web`).

**Golden parity.** All 19 corpus cards match `v4_as_v3` exactly once the four documented divergences are applied (DIFFERENCES.md items 5-8: `spec_version` 3.0/3.1, `x-risu-asset`, V4-only fields under `extensions.ccedit.v4`, fingerprints dropped). Each one is required by §2 / CHANGES_V4 §12 and can't be had while matching Python, whose `v4_as_v3` is Annwyl's import form and keeps V4 fields in place. Items 9-11 (a V4 card's own 3.1-named `extensions` keys, added tags, scripts / variables) differ too but no corpus card has them. `entry_as_v3` is not ported (see Task 0 Goal): `v4_as_v3` doesn't call it, and porting it would restore `position`, which §2 forbids.

**Risks and decisions to check.**
- **Export's input expansion follows the controller's ruling** (Task 2 Goal): only earlier outputs of the target being written are skipped (the target is worked out per file from `--target`, else `defaultTarget` of the format it would be written as; `earlierTargets` unpacks the file once for this), and non-V4 files found in a directory are skipped with one line, exit 0, and listed in the report. They stay in the never-overwrite guard, so an output landing on one is still refused. Applied and re-run in `try-core` (commit "export: skip only earlier outputs of its target, and non-V4 cards found in a directory").
- **Default target change.** PNG and CHARX outputs of `upgrade` are now `<name>.v4+v31.<ext>`. The existing CLI tests were updated for this (a `sed` and two snippets in Task 2 Step 1). The README's CLI section is now out of date: line 6 (`<name>.v4.<ext>`), lines 36-55 (`--target v4` "the only target", `--decisions` refused, `.v4.` names) and the `names.ts` line in the layout (188). Task 13 owns the README, so it should update these. The web export still writes `.v4.` (its `outputName` call passes no target) until Task 7.
- **Scripts go only into SillyTavern's form.** The lift's F.3 reads both `regex_scripts` and `customScripts`, so writing a script in both forms would bring it back twice. A script is written only when `stScript` reads its form back as exactly that script. Anything else is kept under `extensions.ccedit.v4`: `translation` targets, `lang`, `` $` `` / `$'`, `$&` before a digit, unknown keys. The `id` and `scriptName` are written only when the V4 script has them, which keeps the round trip exact. card_v4.py's `script_as_st` always writes `id: "v4-<n>"` and `scriptName: ""`, so it is unchecked whether SillyTavern accepts an item without them.
- **Tags are only added.** `nsfw` and the point-of-view tags are added when missing, as §2 says. A V4 card whose own tags include `nsfw` with a non-adult rating, or conflicting point-of-view tags, still carries them in V3.1. A 3.1 reader then misreads them, and `upgrade` raises its usual judgement. The round-trip generator leaves such tags out.
- **Phase 1 lift behaviour the generator had to avoid.** The V3 lift turns an entry `content` that is only blanks into `""` and records no change. This matches card_v4.py's `v4_entry`, so it is not a down-conversion bug, but the down + up round trip would show it.
- **The restore runs with `appendixF: false` too.** Kept scripts are then inserted among no converted ones.
- **`--decisions` in the summary.** Only a count of "not applied" decisions goes to stdout, because a decisions file from one card would list every key on every other card. The keys themselves are in the report: `notApplied` in JSON, a "decisions not applied" line in Markdown.

**Stubs.** None. Tasks 0-2 depend only on code already on master.

### Tasks 3-6

**What I ran.** Clone at `S/plan3/try-lint` (branch `p3-lint`, from master `5bbf116`; Tasks 0–2 not applied, and none of Tasks 3–6 depends on them). Each task was applied in order and committed there (`92de053`, `7ed3a23`, `1e8ec1c`, `19c6a2d`); the plan text above is generated from those commits by `S/plan3/gen-lint/gen.py` (every new file is `git show`n, every Modify snippet is a `git diff` hunk checked to apply uniquely and reproduce the file). For each task I checked the Step 2 failure on the parent commit with only the tests added, and ran its Verify:
- Task 3: `pnpm test` 919 passed / 4 skipped (the csp built-page skips), `pnpm typecheck` clean.
- Task 4: `pnpm test` 964 passed / 4 skipped, typecheck clean.
- Task 5: `pnpm build:web`, `pnpm build:offline`, then `pnpm test` 997 passed / 0 skipped, typecheck clean.
- Task 6: both builds, `pnpm test` 1012 passed, typecheck clean; then the whole existing Playwright suite (`npx playwright test`, 4 projects) 20/20 passed under the new CSPs.
- Totals will differ once Tasks 0–2 land; the Verify lines say "all pass" rather than counts.
- **On top of Tasks 0–2:** in `S/plan3/try-lint2` (clone of `try-core` with its working tree), I cherry-picked the four commits. The only conflict was `packages/core/src/index.ts`, and the plan already tells you to append those two export lines at the end of the file, so it resolves the same way. After `pnpm build:web` and `pnpm build:offline`, `pnpm typecheck` is clean and `pnpm test` passes 1102/1102. Task 2's `convert.ts` calls `validate(written.doc, lifted.kind)` after `replay` plus `applyGuesses`, which settle every judgement, so the CLI passes no `pending` and needs no change.

**Ad-hoc browser checks (not in the plan; Playwright is Task 13's).** In the try clone only, I ran two throwaway specs on all four projects (Chromium/Firefox × static/offline from file://), both passing: (1) import a card with a pending judgement → the Problems panel shows the `unresolved-judgement` warning, and a Worker (`validate.worker-*.js` or `blob:`) was started, no console/CSP errors; (2) with a temporary mount of two `PatternTester`s: a normal pattern gives its result, `^(a+)+$` on `a×40+b` shows "pattern too slow" in under 3 s, and a later test works on a second Worker. So `worker-src 'self'` (static) and `worker-src blob:` (offline) are sufficient and needed nothing else. Task 13's "run a pattern test" Playwright test can follow spec (2) once Task 9 mounts the tester.

**Decisions and things other writers should know.**
- The entry-id rule moved to `validate/rules/entry-id-missing-or-duplicate.ts` (behaviour unchanged; `lint-fix.test.ts` untouched and green). `LintRule.check` gained a third argument, `options: ValidateOptions`; only rules call it. `lint-rules.test.ts` enforces one file per rule, named by id, exporting exactly one `LintRule` — a helper must not be exported from a rule file.
- `validate.test.ts`'s golden check changed from "no diagnostics" to "no errors", plus a test pinning the corpus's warnings/notes (three, each explained in the test). The e2e and CLI checks already looked at errors only.
- `unresolved-judgement` gets only change ids (the contract's `pending: readonly string[]`), so it derives the path from the Recorder's id format `step:path[#n]` (falls back to `/`). Judgement paths are V4 pointers today; a pointer key ending in `#<digits>` would be cut — accepted.
- Callers: the Problems panel passes `record.upgrade?.pending`. CLI `validate` reads plain V4 files (no sidecar) and CLI `upgrade` decides every judgement through `--guesses`, so neither passes `pending`; the rule is a warning, so the workspace summary's error count and the CLI exit code are unchanged (tested). If Task 2's `--decisions` path can leave judgements undecided, it should pass them. `workspace/src/summary.ts` and `apps/web/src/editor/raw-edit.ts` still call `validate` on the main thread (counts on persist; the raw-edit check on Apply) — unchanged from phase 2.
- Problems-panel tests that expect "No problems found." now import `v2Card({ tags: ["fantasy"] })` (no `nsfw` judgement). Any later test (Tasks 8–13) that renders the Problems panel with `v2Card()` will see one warning.
- Core additions other tasks can use (exported from `@ccedit/core`, all in Task 4): `splitPattern(find)` / `patternProblem(find)` (Task 9: split a script's `find` into the tester's `pattern`/`flags`, show the compile error inline); `entryBaseHash(entry)`, `entryBaseText(entry)`, `cardBaseHash(data, key)`, `baseField(data, key)` (Task 11: "Mark as up to date" writes `entryBaseHash(entry)` into `localizations[tag].base_hash`, or `cardBaseHash(data, key)` into `meta.base_hashes[key]`; these are exactly what `stale-translation` compares against). `MACRO_TEXTS` is now exported from `lift/card.ts` (not from the index).
- Workers: every Worker is created through `apps/web/src/workers/spawn.ts`; the offline config swaps that module for `spawn.offline.ts` in a `resolveId` hook matching specifiers ending in `spawn`/`spawn.ts`. A new Worker = one export in each file. `WorkerLike` (in `validate/client.ts`) is the fake-able interface both clients use.
- Task 9: `PatternTester` props are `{ pattern, flags, replacement, label? }` (interface block in Task 6). It deliberately stays enabled in a read-only tab (it edits nothing). After Task 9 mounts it, add `expect(html.includes("ccedit-pattern")).toBe(true)` to csp.test's offline check: until something imports `spawnPatternWorker`, the offline build tree-shakes the pattern Worker away (the static build still emits its file, which Task 6's test checks).
- The pattern Worker module has no run-time imports and only erasable TypeScript, because `pattern-worker.test.ts` runs it on a real `node:worker_threads` thread through Node's type stripping (Node 26). Keep it that way.

**Risks.**
- `decorator-unescaped-comma` is a heuristic by design (main §8 "clearly meant"): it only joins items whose joined text is one of the entry's `keys`, or a valid regex that the first piece alone isn't (with `use_regex`). It won't flag a split nobody can tell was wrong.
- Static Worker bundles come out in Vite's default `iife` format while being constructed with `{ type: "module" }`; both browsers accept that (checked). If someone sets `worker.format: "es"`, recheck the offline blob Worker in Firefox.
- The 250 ms limit runs from when a test is posted; tests are queued one at a time so a slow test doesn't eat the next one's time. A very slow machine could time out a legitimate heavy pattern — that is the spec's behaviour.

### Tasks 7-11

**What I ran.** `S/plan3/try-web2` is a clone of `S/plan3/try-lint2`, which holds the real Tasks 0-6. I cherry-picked my five task commits onto it. The only conflict was the end of `app.css`, where both sides appended, so I kept both. I then switched Task 9 to the real `PatternTester` and core `splitPattern` / `patternProblem`, and folded that change into the Task 9 commit. The plan text above is generated from those commits by `S/plan3/gen-web/expand.py` over `gen-web/template.md`. Every Modify hunk is checked to occur once in its file and to reproduce the commit's file.

For each task I checked out the parent, added only the task's test files and ran them; the failures are the ones given in Step 2. I then ran the task commit:
- Task 7: 19/19 pass
- Task 8: 31/31 pass
- Task 9: 34/34 pass. Before the task, its csp.test.ts check fails as stated, after `pnpm build:offline` at the parent.
- Task 10: 85/85 pass
- Task 11: 24/24 pass

On the final tree, after `pnpm build:web` and `pnpm build:offline`: `pnpm typecheck` exits 0 and `pnpm test` gives 94 files, 1178/1178 passed. No stubs are left.

**Files later writers asked about:**
- Locales tab: `apps/web/src/editor/locales/LocalesTab.tsx`. The same folder has `translations.ts`.
- Entry translations: `apps/web/src/editor/lorebook/EntryTranslations.tsx`.
- Other tabs: `apps/web/src/editor/{MetaTab,VariablesTab,ScriptsTab,AssetsTab}.tsx`.
- Final tab order: Character, Greetings, Lorebook, Assets, Scripts, Variables, Locales, Meta & rating, Raw JSON, Original.

**Decisions and risks:**
- **`previewExport` runs `v4AsV3` on the working card.** `writeCard` runs it on the document as laid out for the format (provenance added, assets inlined for JSON and PNG). The down-conversion changes are the same set, apart from paths that the asset layout itself rewrites. The export's own `write.*` changes, such as data: URI notes, are not previewed, except the released-file losses, which are.
- **Backups still carry released files.** A backup is a full copy of the workspace, so nothing is lost there and nothing is listed. Only exports (and `previewExport`) leave such files out and list them. The spec text says "next export or backup, which lists it as a loss". To change this, `backup()` would filter with `withoutReleased` and would need a way to report what it left out.
- **The picture.** Replacing the `ccdefault:` icon's file is the only operation that overwrites bytes. It requires a PNG, and the undo step keeps the old and new picture. A JPEG main icon can be added as an embedded icon and made main with "Set as main icon". Thumbnails keep showing the picture, as in phase 2.
- **Task 12 (it edits `workspace.ts` after Task 10):**
  - The undo-history size bound must count `HistoryEntry.image` bytes.
  - A restore that re-checks records must keep `CardRecord.assetFiles`. `releasedFiles` already ignores anything that isn't a string.
  - Evicting idle working copies is safe, because asset binaries are never deleted.
  - Any new Store needs `putBinary`.
- **Stale UI and index edits.** Structural edits address items by index in the fresh card, after committing pending typing, as Greetings already does.
- **Not covered.** Book-level `localizations`, per-asset `localizations` (alt) and voice `engines` are left to Raw JSON. Each tab says so where it applies.
- **Commit order.** `useFreshEdit` serializes each pane's commits. A structural click flushes outside the queue, so it can't deadlock.

### Tasks 12-13

- **What I ran.** Clone `S/plan3/try-follow`, branch `stack3`: `S/plan3/try-web2` as handed over (real Tasks 0-6 from try-lint2, Tasks 7-11 up to e3d56db), then Task 12 (3 commits) and Task 13 (3 commits). No stubs. Every code block and diff above was generated by a script (`gen-follow/gen.py`) from that clone: `git show` / `git diff` of `t12base2` (= e3d56db) → `3cf01db` for Task 12 and `3cf01db` → `fe67ff2` for Task 13. Nothing was retyped.
- **Results.** Task 12 red steps on the Tasks 0-11 tree: workspace `22 failed | 210 passed (232)` with the old sources, web followups `8 failed | 4 passed (12)`; green: workspace `232 passed`, web followups `12 passed` (stable over three runs together with lock-and-page and BackupMenu, in the earlier run). Final, from a clean install (node_modules, dist, tsbuildinfo, both web builds and test-results removed): `pnpm install --frozen-lockfile`, `CI=1 pnpm release-check` → exit 0, `Test Files  96 passed (96)`, `Tests  1212 passed (1212)`, Playwright `40 passed` (Chromium and Firefox, static and offline).
- **Fitting onto Task 10.** Only `workspace.ts`'s import line conflicted (Task 10 imports `IMAGE_KEY` from `store.ts`); the plan's hunk shows the merged line. Task 10's picture undo/redo goes through `#withHistory` like the rest, so undo of a replaced picture works on an evicted card; its `addAsset`/`replaceAssetFile` call `#change` after awaits, which re-adopts an evicted copy or refuses a stale one. Test doubles: the only one in my tests extends `MemoryStore`, so it has `putBinary`.
- **Earlier cross-writer mismatches are gone** in try-web2: ScriptsTab imports `../scripts/PatternTester.tsx` and passes a label of "Test <script name>"; the Playwright test looks the panel up by that name.
- **Risks.** Port 4173 is shared by every try clone's `vite preview`: run Playwright with `CI=1` so a server of another build is never reused. `editor.spec.ts`'s two expected names (Task 13 Step 2) assume Task 7 did not already change them; Step 2 says to skip if it did.
