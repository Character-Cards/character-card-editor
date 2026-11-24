# Character Card Editor — Phase 7 (Imports from Agnai, RisuAI and Voxta) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Import Agnai native characters, textgen JSON and memory books; RisuAI lorebook files and modules (`.risum`, JSON, module CHARX); and Voxta `.voxpkg` / `.zip` packages (characters and memory books) — in core, the CLI and the web editor, with one file able to hold several items.

**Architecture:** Each new format is a source form with a detection rule and one first lift step that turns it into the V2/V3 shape the app itself exports, so the existing lift (changes, judgements, Appendix F, kept values) upgrades it, as phase 6 did for World Info. New containers (`rpack.ts`, `risum.ts`, `voxpkg.ts`) sit beside PNG and CHARX in `container/`. A new `unpackItems` / `liftFileItems` pair returns one lifted item per character or book; the workspace and CLI move to it, keeping each item's original as the whole file plus an item id.

**Tech Stack:** unchanged from phase 6 (Node 26, TypeScript 7.0.2, pnpm 10.33.0, Vitest 5.1.1, fast-check 4.11.0, React 19.3.1, Vite 8.3.6, fflate (already a core dependency), @playwright/test 1.65.0). No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-23-ccedit-phase7-design.md` ("§" below), building on the main and phase 2–6 specs. Read-only references: `/home/ramccor/repos/chatbot/companion/agnai.py`, `/home/ramccor/repos/chatbot/companion/risu/{risum,rpack,books}.py` and `rpack_table.json`, `/home/ramccor/repos/chatbot/docs/superpowers/specs/2026-10-22-other-apps-import-design.md` §4 and `2026-10-22-risuai-support-design.md` §2–3; Voxta notes at `/tmp/claude-1000/-home-ramccor-repos-character-card-editor/8d0c9097-6f2d-49b5-bc52-a40af4562929/scratchpad/voxta-format.md`.

## Global Constraints

- **Originals are never overwritten.** CLI: the `safety.ts` guard on every written path; `--force` only over an earlier output whose provenance `fileName` matches the input — and, for an item of a multi-item file, whose provenance `item` matches the item id. Web: no write-back API. Every CLI test runs through `cliKeeping`.
- **Nothing lost silently.** Every input field reaches the V4 document, an `extensions.agnai` / `extensions.risuai` / `extensions.voxta` entry, or a recorded `loss` change with the value kept under `extensions.ccedit.original` (main §11). Each new form's lift step records one `mechanical` change naming what the file was read as.
- **No network.** A remote or server-path picture is never fetched (an `info` change, the URL kept). CSPs unchanged; every Playwright test runs under the network guard.
- **Existing forms unchanged.** Every form detected before phase 7 detects exactly as before (a test pins each); `liftFile` keeps its signature and behaviour for single-item files.
- **Purity.** `packages/core/src` has no `node:`, `process`, `Buffer` or DOM (purity test covers every new file). `__proto__` safety: input-keyed assignments use `own()`.
- **RPack table.** `packages/core/src/container/rpack-table.json` is chatbot's `companion/risu/rpack_table.json` copied byte for byte (`{"encode": [256], "decode": [256]}`), with a sibling note recording its clean-room origin (chatbot `docs/reports/2026-10-29-rpack-cleanroom/`) and the owner's decision to release that file under GPL-3.0-or-later. Never RisuAI's own map or code.
- **Never write into `/home/ramccor/repos/chatbot`** (read-only reference; run Python there with `python3 -I -B`).
- **Tooling:** ESM, TypeScript 7.0.2 strict, `.ts`/`.tsx` relative imports, exact pins. Web tasks run both builds and `CI=1` Playwright on all four projects.
- **Commits** are the user's own: no `Co-Authored-By`, no generated-by footer, no session links.

**User decisions (already made):**
- Formats: Agnai characters (native + textgen) and memory books; RisuAI lorebooks and modules; Voxta packages. Chats out of scope.
- RPack: reuse chatbot's clean-room table, released into ccedit under GPL-3.0-or-later (that data file only).
- Voxta: `.voxpkg` and the loose `.zip` export, hand-built fixtures from the public field list, flagged unverified; `.voxpak` and `.vxz` refused.

---

## Tasks and owners

| Task | Name | Writer |
|---|---|---|
| 0 | Core: source forms, detection rules, `unpackItems` / `liftFileItems` | core7 |
| 1 | Core: Agnai (native character, textgen, memory book) | core7 |
| 2 | Core: RPack, `.risum` / module CHARX, RisuAI lorebook and module steps | risu7 |
| 3 | Core: Voxta package container, character and book steps | voxta7 |
| 4 | Workspace and CLI: items (records, originals, duplicates, names, provenance, `--force`) | items7 |
| 5 | Web: items in the list; Playwright; README; main §13; final verification | items7 |

## Shared interfaces (binding)

```ts
// packages/core/src/model.ts (Task 0)
export type SourceForm = /* existing */ | "agnai-character" | "agnai-textgen" | "agnai-memory"
  | "risu-lorebook" | "risu-module" | "voxta-character" | "voxta-book";
// detect.ts (Task 0): rules exactly as §2.1; kind "lorebook" for agnai-memory, risu-lorebook, risu-module, voxta-book.

// packages/core/src/container/unpack.ts (Task 0)
export interface ItemRef { id: string; label: string }
export interface UnpackedItem extends Unpacked { item: ItemRef | null }   // null for single-item files
/** One entry per item; single-item containers return [{ ...unpack(bytes), item: null }]. */
export function unpackItems(bytes: Uint8Array, options?: UnpackOptions): UnpackedItem[];

// packages/core/src/lift/file.ts (Task 0)
export interface LiftedItem extends LiftedFile { item: ItemRef | null }
export function liftFileItems(bytes: Uint8Array, fileName: string, options?: LiftOptions & UnpackOptions): LiftedItem[];
// liftFile: unchanged for single-item files; a multi-item file → ReadError("multiple", `This file holds ${n} items; import it with liftFileItems`)

// packages/core/src/container/rpack.ts, risum.ts (Task 2)
export function rpackDecode(bytes: Uint8Array): Uint8Array;
export function rpackEncode(bytes: Uint8Array): Uint8Array;            // tests and fixtures
/** A .risum or module CHARX → RisuAI's JSON module {type: "risuModule", module}, every listed asset's file inlined
 * as module.assets[i] = [name, "data:<type>;base64,…", ext]. ReadError("damaged", "That RisuAI module is damaged.") on any failed step. */
export function readRisum(bytes: Uint8Array): JsonObject;
export function isRisum(bytes: Uint8Array): boolean;                   // bytes[0] === 111 && bytes[1] === 0
// lift/risu-lorebook.ts, lift/risu-module.ts: first lift steps (step ids "risu-lorebook", "risu-module")

// packages/core/src/container/voxpkg.ts (Task 3)
export function isVoxtaPackage(files: ReadonlyMap<string, Uint8Array>): boolean;   // over the zip's member map
/** Items of a Voxta package: per character, json = its character.json plus a "$ccedit_voxta" key
 * { package?: JsonObject; books: JsonObject[] (linked, in MemoryBooks order); scenarios: JsonObject[]; collections: JsonObject[] }
 * (scenarios/collections only on the entry character) and binaries = { image?: PNG thumbnail, assets: { "embeded://Assets/<path>": bytes } }
 * (a non-PNG thumbnail becomes an icon asset "embeded://thumbnail.<ext>"); per book, json = book.json.
 * Item ids are the Voxta GUIDs; labels are Name. The entry character first, then other characters, then books. */
export function voxtaItems(files: ReadonlyMap<string, Uint8Array>): { json: JsonObject; binaries: Binaries; item: ItemRef }[];
// lift/voxta.ts: first lift steps (step ids "voxta-character", "voxta-book"); "$ccedit_voxta" is consumed and never reaches the output

// packages/core/src/lift/agnai.ts (Task 1): first lift steps (step ids "agnai-character", "agnai-textgen", "agnai-memory")

// packages/core/src/write/write.ts (Task 4): Provenance (imported) gains optional item?: string (the item id)
// packages/workspace (Task 4): OriginalRecord gains item?: ItemRef; CardSummary gains item?: ItemRef (for "from ‹file›")
// CLI output name for an item (Task 4): outputName(`${base}.${baseNameFor(item.label)}${ext}`, kind, format, target)
```

## Cross-task agreements (binding)

- Tasks 1–3 are written in parallel on top of Task 0's interfaces; a writer may stub Task 0's exports with the exact signatures above while writing (the plan text uses the real ones).
- Task 3 is the only multi-item source; Tasks 1 and 2 are single-item (their `item` is `null`).
- Task 5 owns every README edit and the main §13 phase 7 entry; earlier tasks leave both alone.

## Contract additions from Tasks 0-3 (accepted)

- Task 0: `lift.ts` routes every new form through `FIRST_STEPS: Record<Exclude<SourceForm, ReadDirectly>, FirstStep>`,
  `FirstStep = (json, rec, options) => { read: JsonObject; form: SourceForm }`; each task replaces only its own
  placeholder lines; `report.form` stays the detected form. `detect()` checks the new markers after the `spec` switch
  and the data-object rule, before the entries-array, World Info and V1 rules (§2.1's "keep their meaning" read so
  Agnai and memory books stay detectable); every existing form is pinned by a test. `ReadErrorCode` gains `"multiple"`.
  `liftFile` / `liftFileItems` share a private `liftUnpacked`.
- Task 1: a `data:` avatar is embedded in `liftFile` (not `liftJson`, which has no binaries), for `agnai-character`
  only. The character's own `extensions` merge into the card's `data.extensions` (as Agnai's Tavern export); on a clash
  with a key the step writes (`agnai`, `depth_prompt` from `insert`) the step's value wins and the original is kept
  under `extensions.agnai.extensions.<key>` with an `info` change.
- Task 2: container `"risum"` (core `Unpacked`, workspace `OriginalRecord`; CLI folder output records it as `json`),
  payload location `{ kind: "risum"; path? }`, `ReadErrorCode` `"damaged"`; `readRisum(bytes, { maxExpanded? })` so a
  module CHARX keeps the CHARX limit. Real RisuAI exports are not committed (only the RPack table was released): a
  machine-local test reads chatbot's `docs/reports/2026-10-29-rpack-cleanroom/exports/*.risum` in place and is skipped
  elsewhere. The web import's `accept` list must gain `.risum` (Task 5).
- Task 3: `$ccedit_voxta` also carries `assets` (the card's asset list) and `kept` (a file's own `$ccedit_voxta`, if
  any); book items carry `$ccedit_voxta` with the package; `voxtaItems` entries carry `path`; payload location
  `voxpkg-file`; `ReadErrorCode` `"unsupported"` (the `.voxpak` / `.vxz` refusal, `refuseVoxtaName` first in
  `liftFile` and `liftFileItems`); a package's container is `"charx"` (so `--format same` keeps every file);
  `unzipMembers` / `charxOf` split out of `unpackCharx`. Fixtures `fixtures/apps/voxta/harbour.voxpkg` and
  `harbour-export.zip` come from `packages/core/test/helpers/voxta-fixtures.ts`.
- Full stack 0 → 1 → 2 → 3 (S/plan7/try-voxta `task3-final`, f161cd1): `CI=1 pnpm release-check` exit 0, 1948 tests,
  pack-smoke OK, Playwright 72 passed, 4 skipped.
- Tasks 4-5: `CardSummary.item` is `SummaryItem` (`ItemRef` plus `fileName`, for "from ‹file›"); `Store.findBySha256`
  takes an optional item id (without one, only an original with no item matches; no IndexedDB schema change);
  `ImportResult.duplicates[]` gains `item`; core gains `itemFileName(fileName, label)` and `provenanceOf` takes an
  optional item; `ConvertCommand.read` returns `LiftedItem[]`, `ReportItem` gains `item`, `isEarlierOutput` /
  `planOutputs` match the item id; `liftOriginal` picks the item by id (`ReadError("no-card")` if the file no longer
  holds it). Directory walks (CLI, web folder import) add `.voxpkg`, not `.zip` (a `.zip` is read when named or
  picked). Two items whose labels slug alike are both blocked by the existing collision rule. `validate` of a
  multi-item file says it "holds N items". Folder meta's `source` carries no item (pack and diff unchanged).

---

### Task 0: Core: source forms, detection rules, `unpackItems` / `liftFileItems`

**Goal:** Add the seven phase 7 `SourceForm`s and their `detect()` rules (§2.1), with every earlier form pinned to its earlier detection, plus the item plumbing (§2.4): `unpackItems`, `liftFileItems`, `liftFile`'s `ReadError("multiple")`, and a first-step table in `lift.ts` that Tasks 1–3 each fill in.

**Files:**
- Modify: `packages/core/src/model.ts` (`SourceForm`), `packages/core/src/detect.ts` (`otherApp`, called after the `data`-object rule), `packages/core/src/errors.ts` (`"multiple"`), `packages/core/src/container/unpack.ts` (`ItemRef`, `UnpackedItem`, `unpackItems`), `packages/core/src/lift/file.ts` (`LiftedItem`, `liftFileItems`, `liftFile` through the private `liftUnpacked`), `packages/core/src/lift/lift.ts` (`FirstStep`, `FIRST_STEPS`, `notYet`), `packages/core/src/index.ts` (exports)
- Create / Test: `packages/core/test/forms.test.ts`, `packages/core/test/items.test.ts`

**Acceptance Criteria:**
- [ ] `SourceForm` also has `agnai-character`, `agnai-textgen`, `agnai-memory`, `risu-lorebook`, `risu-module`, `voxta-character` and `voxta-book`. `detect()` returns them with `specVersion: null` and kind `lorebook` for `agnai-memory`, `risu-lorebook`, `risu-module` and `voxta-book` (kind `card` for the others). The rules are §2.1's: `kind: "character"`, or all of `name`/`persona`/`greeting`/`scenario`/`sampleChat` → `agnai-character`; `char_name` plus any of `char_greeting`/`world_scenario`/`char_persona`/`example_dialogue` → `agnai-textgen`; `kind: "memory"` with an `entries` array → `agnai-memory`; `type: "risu"` with a `data` array → `risu-lorebook`; `type: "risuModule"` → `risu-module`; `$type: "character"` / `"book"` → `voxta-character` / `voxta-book`.
- [ ] The rules run only when there is no `spec` and no `data` object (those decide first, as today), and before the entries-array, World Info and V1 rules. Each new rule needs its own marker. Every golden input, phase 6's `saltmarsh.json` and 18 near-miss shapes detect exactly as on master `a736487` (pinned in `forms.test.ts`; the golden table was recorded on master).
- [ ] `unpackItems(bytes, options)` returns `[{ ...unpack(bytes, options), item: null }]` for every container that exists today (JSON, PNG, CHARX), and throws `unpack`'s errors.
- [ ] `liftFileItems(bytes, fileName, options)` gives one `LiftedItem` per unpacked item: a `LiftedFile` plus `item`. For a single-item file it equals `[{ ...liftFile(bytes, fileName, options), item: null }]`. Each item's `source` describes the whole file (`fileName`, the file's `sha256`), and its binaries are the item's own.
- [ ] `liftFile` keeps its signature and result. It has no `item` key. Given a file of several items it throws `ReadError` with code `"multiple"` and the message `This file holds 2 items; import it with liftFileItems`.
- [ ] `lift.ts` has `FIRST_STEPS: Record<Exclude<SourceForm, ReadDirectly>, FirstStep>`. `st-world-info` is moved there unchanged. Every new form maps to `notYet(form)`, which throws `ReadError("no-card", "This file was recognised (<form>), but this version can't read it yet.")` until its task replaces the entry. `report.form` is still the detected form.
- [ ] `pnpm typecheck` passes. That confirms the consumers of `SourceForm` (`packages/workspace/src/types.ts`, `packages/cli/src/report.ts`, `apps/web/src/list/filter.ts` `formLabel`, `apps/web/src/list/CardList.tsx`) take the new members unchanged.

**Verify:** `npx vitest run packages/core/test/forms.test.ts packages/core/test/items.test.ts` → 2 files, 45 tests passed; `pnpm typecheck` → exit 0; `pnpm test` → 124 files, 1749 passed, 8 skipped.

**Steps:**

- [ ] **Step 1: failing tests.** Create `packages/core/test/forms.test.ts` with exactly:

```ts
import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { detect } from "../src/detect.ts";

const fixtures = new URL("../../../fixtures/", import.meta.url);
const read = (rel: string): unknown => JSON.parse(readFileSync(new URL(rel, fixtures), "utf8"));

describe("phase 7 forms (§2.1)", () => {
  test.each([
    [{ kind: "character", name: "Ash" }, "card", "agnai-character"],
    [{ kind: "character" }, "card", "agnai-character"],
    [{ name: "Ash", persona: {}, greeting: "", scenario: "", sampleChat: "" }, "card", "agnai-character"],
    [{ char_name: "Ash", char_greeting: "Hi" }, "card", "agnai-textgen"],
    [{ char_name: "Ash", world_scenario: "" }, "card", "agnai-textgen"],
    [{ char_name: "Ash", char_persona: "" }, "card", "agnai-textgen"],
    [{ char_name: "Ash", example_dialogue: "" }, "card", "agnai-textgen"],
    [{ kind: "memory", name: "Book", entries: [] }, "lorebook", "agnai-memory"],
    [{ type: "risu", ver: 1, data: [] }, "lorebook", "risu-lorebook"],
    [{ type: "risuModule", name: "M", lorebook: [] }, "lorebook", "risu-module"],
    [{ type: "risuModule", module: { name: "M" } }, "lorebook", "risu-module"],
    [{ $type: "character", Id: "x", Name: "Ash" }, "card", "voxta-character"],
    [{ $type: "book", Id: "y", Name: "Lore" }, "lorebook", "voxta-book"],
  ])("%j", (json, kind, form) => {
    expect(detect(json)).toEqual({ kind, form, specVersion: null });
  });
});

describe("every form detected before phase 7 detects as before", () => {
  // The forms master a736487 gave each golden input (recorded before this change).
  const GOLDEN: Record<string, string> = {
    "v2-card.json": "v2", "v2-labelled-31.json": "v2-labelled+3.1", "v3-assets.json": "v3+3.1", "v3-book-fields.json": "v3",
    "v3-lorebook-decorators.json": "v3", "v3-lorebook-ids.json": "v3", "v3-lorebook-locales.json": "v3",
    "v3-lorebook-position.json": "v3", "v3-lorebook-secondary.json": "v3", "v3-minimal.json": "v3",
    "v3-notes-multilingual.json": "v3+3.1", "v3-notes-with-locales.json": "v3+3.1", "v3-nulls-and-types.json": "v3",
    "v3-placeholders.json": "v3", "v3-st-risu-extensions.json": "v3", "v3-tags-no-key.json": "v3", "v3-tags.json": "v3+3.1", "v3-talkativeness-bad.json": "v3",
    "v31-keys.json": "v3+3.1",
  };
  test("golden inputs", () => {
    const files = readdirSync(new URL("golden/inputs/", fixtures)).sort();
    expect(Object.fromEntries(files.map((f) => [f, detect(read(`golden/inputs/${f}`)).form]))).toEqual(GOLDEN);
  });
  test("phase 6's World Info fixture", () => {
    expect(detect(read("world-info/saltmarsh.json"))).toEqual({ kind: "lorebook", form: "st-world-info", specVersion: null });
  });
  test.each([
    // A spec or a data object decides first, whatever else the file carries.
    [{ spec: "chara_card_v2", data: {}, kind: "character" }, "v2"],
    [{ spec: "chara_card_v3", data: {}, char_name: "A", char_greeting: "" }, "v3"],
    [{ spec: "lorebook_v3", data: { entries: [] }, kind: "memory", entries: [] }, "lorebook-v3"],
    [{ data: { name: "A" }, kind: "character" }, "v2"],
    [{ data: { name: "A" }, type: "risuModule" }, "v2"],
    [{ data: { name: "A" }, $type: "character" }, "v2"],
    // The new rules need their own markers; near misses keep today's form.
    [{ name: "Old", description: "d" }, "v1"],
    [{ name: "Old", kind: "memory" }, "v1"],
    [{ name: "Old", kind: "persona" }, "v1"],
    [{ name: "Old", persona: {}, greeting: "", scenario: "" }, "v1"],
    [{ name: "Old", char_name: "A" }, "v1"],
    [{ name: "Old", type: "risu", data: "x" }, "v1"],
    [{ name: "Old", type: "risu" }, "v1"],
    [{ name: "Old", $type: "scenario" }, "v1"],
    [{ entries: [] }, "lorebook-v2"],
    [{ entries: [], kind: "lorebook" }, "lorebook-v2"],
    [{ entries: {}, kind: "memory" }, "st-world-info"],
    [{ entries: { 0: { uid: 0 } } }, "st-world-info"],
  ])("%j", (json, form) => {
    expect(detect(json).form).toBe(form);
  });
  test("still not a card", () => {
    expect(() => detect({ char_name: "A" })).toThrow(/not a character card/);
    expect(() => detect({ kind: "memory" })).toThrow(/not a character card/);
    expect(() => detect({ type: "risu", data: {} })).not.toThrow(); // a data object: v2, as today
    expect(() => detect({ $type: "package" })).toThrow(/not a character card/);
  });
});
```

Create `packages/core/test/items.test.ts` with exactly the content below. No production source holds several items before Task 3, so this file uses `vi.mock` to swap in a fake two-item `unpackItems` for the two tests that need one. Everywhere else in the file the real one runs. Nothing fake reaches production code.

```ts
import { describe, expect, test, vi } from "vitest";
import { createHash } from "node:crypto";
import { zipSync, strToU8 } from "fflate";
import { liftFile, liftFileItems } from "../src/lift/file.ts";
import { unpack, unpackItems, type UnpackedItem } from "../src/container/unpack.ts";
import { ReadError } from "../src/errors.ts";
import type { JsonObject } from "../src/json.ts";
import { cardChunk, makePng } from "./helpers/png.ts";

// No production source holds several items before Task 3 (Voxta); this file swaps in a fake two-item unpackItems
// where a test asks for one, and uses the real one everywhere else.
vi.mock("../src/container/unpack.ts", async (importOriginal) => {
  const real = await importOriginal<typeof import("../src/container/unpack.ts")>();
  return { ...real, unpackItems: vi.fn(real.unpackItems) };
});

const enc = (s: string) => new TextEncoder().encode(s);
const card = (name: string) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name } });
const json = enc(JSON.stringify(card("Solo")));
const png = makePng([cardChunk("ccv3", card("Pic"))]);
const charx = zipSync({ "card.json": strToU8(JSON.stringify(card("Zip"))), "assets/icon/images/a.png": strToU8("PIX") });

/** Two items in one file, as Task 3's Voxta package will give. */
function twoItems(): UnpackedItem[] {
  const item = (name: string, id: string): UnpackedItem => {
    const payload = { location: { kind: "json-file" as const }, json: card(name) };
    return { container: "json", payloads: [payload], chosen: payload, binaries: { assets: { [`embeded://${id}.png`]: strToU8(id) } }, notes: [], item: { id, label: name } };
  };
  return [item("First", "id-1"), item("Second", "id-2")];
}

describe("unpackItems", () => {
  test.each([["json", json], ["png", png], ["charx", charx]] as const)("a single-item %s file is one item, null", (_, bytes) => {
    expect(unpackItems(bytes)).toEqual([{ ...unpack(bytes), item: null }]);
  });
  test("errors are unpack's", () => {
    expect(() => unpackItems(enc("{nope"))).toThrow(ReadError);
  });
});

describe("liftFileItems", () => {
  test.each([["json", json, "c.json"], ["png", png, "c.png"], ["charx", charx, "c.charx"]] as const)("a single-item %s file: liftFile's result, item null", (_, bytes, name) => {
    expect(liftFileItems(bytes, name)).toEqual([{ ...liftFile(bytes, name), item: null }]);
  });
  test("liftFile's result has no item key", () => {
    expect("item" in liftFile(json, "c.json")).toBe(false);
  });
  test("options reach every item (appendixF, maxExpanded)", () => {
    const tagged = enc(JSON.stringify({ spec: "chara_card_v2", data: { name: "T", tags: ["nsfw"] } }));
    expect(liftFileItems(tagged, "t.json", { appendixF: false })[0]!.doc).toEqual(liftFile(tagged, "t.json", { appendixF: false }).doc);
    expect(() => liftFileItems(charx, "c.charx", { maxExpanded: 1 })).toThrow(/expands to more than the limit/);
  });
  test("a multi-item file: one lifted item per item, each with its ref, binaries and the whole file's source", () => {
    vi.mocked(unpackItems).mockImplementationOnce(twoItems);
    const bytes = enc("two items");
    const items = liftFileItems(bytes, "pack.zip");
    expect(items.map((i) => [i.item, (i.doc.data as JsonObject).name, Object.keys(i.binaries.assets)])).toEqual([
      [{ id: "id-1", label: "First" }, "First", ["embeded://id-1.png"]],
      [{ id: "id-2", label: "Second" }, "Second", ["embeded://id-2.png"]],
    ]);
    const sha = createHash("sha256").update(bytes).digest("hex");
    for (const i of items) expect(i.source).toEqual({ fileName: "pack.zip", sha256: sha, container: "json", payloads: [{ location: "json-file", chosen: true, readable: true }] });
  });
  test("liftFile refuses a multi-item file, naming liftFileItems", () => {
    vi.mocked(unpackItems).mockImplementationOnce(twoItems);
    let error: unknown;
    try {
      liftFile(enc("two items"), "pack.zip");
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(ReadError);
    expect(error).toMatchObject({ code: "multiple", message: "This file holds 2 items; import it with liftFileItems" });
  });
});
```

- [ ] **Step 2: run them; they fail.** `npx vitest run packages/core/test/forms.test.ts packages/core/test/items.test.ts` → 2 files failed, 23 failed and 22 passed:
  - the 13 new-form rows of `forms.test.ts` fail (they detect as `v1`, or throw "not a character card");
  - 10 of the 11 `items.test.ts` tests fail (`TypeError: liftFileItems is not a function`, and `unpackItems` likewise);
  - every "detects as before" row passes already, as it must, and so does "liftFile's result has no item key".

- [ ] **Step 3: source forms, error code, detection.** In `packages/core/src/model.ts`:

```diff
--- a/packages/core/src/model.ts
+++ b/packages/core/src/model.ts
@@ -1,7 +1,8 @@
 import type { Json } from "./json.ts";
 import type { PatchOp } from "./patch.ts";
 
-export type SourceForm = "v1" | "v2" | "v3" | "v3+3.1" | "v2-labelled+3.1" | "v4" | "lorebook-v2" | "lorebook-v3" | "lorebook-v4" | "st-world-info";
+export type SourceForm = "v1" | "v2" | "v3" | "v3+3.1" | "v2-labelled+3.1" | "v4" | "lorebook-v2" | "lorebook-v3" | "lorebook-v4" | "st-world-info"
+  | "agnai-character" | "agnai-textgen" | "agnai-memory" | "risu-lorebook" | "risu-module" | "voxta-character" | "voxta-book";
 export type ChangeKind = "mechanical" | "judgement" | "loss" | "info";
 
 /** Another value a judgement can take. `alternatives[0]` is what "reject" applies. */
```

In `packages/core/src/errors.ts`:

```diff
--- a/packages/core/src/errors.ts
+++ b/packages/core/src/errors.ts
@@ -1,4 +1,4 @@
-export type ReadErrorCode = "bad-png" | "bad-crc" | "bad-zip" | "bad-json" | "bad-base64" | "no-card" | "too-large";
+export type ReadErrorCode = "bad-png" | "bad-crc" | "bad-zip" | "bad-json" | "bad-base64" | "no-card" | "too-large" | "multiple";
 
 /** A file that can't be read as a card. The bytes are always kept by the caller. */
 export class ReadError extends Error {
```

In `packages/core/src/detect.ts`:

```diff
--- a/packages/core/src/detect.ts
+++ b/packages/core/src/detect.ts
@@ -1,4 +1,4 @@
-import { dictOf, isObject } from "./json.ts";
+import { dictOf, isObject, type JsonObject } from "./json.ts";
 import { ReadError } from "./errors.ts";
 import type { SourceForm } from "./model.ts";
 
@@ -18,6 +18,22 @@ export function parseVersion(value: unknown): [number, number] | null {
   return m ? [Number(m[1]), Number(m[2])] : null;
 }
 
+/** Agnai's native character (Agnai's isNativeCharacter) has all of these. */
+const AGNAI_NATIVE = ["name", "persona", "greeting", "scenario", "sampleChat"];
+const TEXTGEN = ["char_greeting", "world_scenario", "char_persona", "example_dialogue"];
+
+/** Phase 7 §2.1: Agnai's, RisuAI's and Voxta's own files, by their markers. */
+function otherApp(json: JsonObject): Omit<Detected, "specVersion"> | undefined {
+  if (json.kind === "character" || AGNAI_NATIVE.every((k) => k in json)) return { kind: "card", form: "agnai-character" };
+  if ("char_name" in json && TEXTGEN.some((k) => k in json)) return { kind: "card", form: "agnai-textgen" };
+  if (json.kind === "memory" && Array.isArray(json.entries)) return { kind: "lorebook", form: "agnai-memory" };
+  if (json.type === "risu" && Array.isArray(json.data)) return { kind: "lorebook", form: "risu-lorebook" };
+  if (json.type === "risuModule") return { kind: "lorebook", form: "risu-module" };
+  if (json.$type === "character") return { kind: "card", form: "voxta-character" };
+  if (json.$type === "book") return { kind: "lorebook", form: "voxta-book" };
+  return undefined;
+}
+
 export function detect(json: unknown): Detected {
   const notCard = () => new ReadError("no-card", "The file's JSON is not a character card or a lorebook.");
   if (!isObject(json)) throw notCard();
@@ -35,9 +51,12 @@ export function detect(json: unknown): Detected {
       return { kind: "card", form: has31() ? "v3+3.1" : "v3", specVersion: version };
     case "chara_card_v2":
       return { kind: "card", form: has31() ? "v2-labelled+3.1" : "v2", specVersion: version };
-    case undefined:
+    case undefined: {
       // Appendix D: V1 fields at the top level and a data object as well: a reader uses data.
       if (isObject(json.data)) return { kind: "card", form: "v2", specVersion: null };
+      // Another application's own file (phase 7 §2.1): each needs its own marker, so no earlier form is taken.
+      const other = otherApp(json);
+      if (other) return { ...other, specVersion: null };
       // A bare lorebook may have a name; a V1 card never has an entries list.
       if (Array.isArray(json.entries)) return { kind: "lorebook", form: "lorebook-v2", specVersion: null };
       // SillyTavern's World Info: entries keyed by uid (§5). One object among them is enough; the others are kept
@@ -48,6 +67,7 @@ export function detect(json: unknown): Detected {
       }
       if (typeof json.name === "string") return { kind: "card", form: "v1", specVersion: null };
       throw notCard();
+    }
     default:
       throw notCard();
   }
```

- [ ] **Step 4: items.** In `packages/core/src/container/unpack.ts` (appended at the end):

```diff
--- a/packages/core/src/container/unpack.ts
+++ b/packages/core/src/container/unpack.ts
@@ -164,3 +164,19 @@ export function unpack(bytes: Uint8Array, options: UnpackOptions = {}): Unpacked
   const payload: Payload = { location: { kind: "json-file" }, json };
   return { container: "json", payloads: [payload], chosen: payload, binaries: { assets: {} }, notes: [] };
 }
+
+/** One item of a file (phase 7 §2.4): a character's or book's id and name inside a file that holds several. */
+export interface ItemRef {
+  id: string;
+  label: string;
+}
+
+/** An unpacked item: null for a single-item file. */
+export interface UnpackedItem extends Unpacked {
+  item: ItemRef | null;
+}
+
+/** One entry per item; single-item containers return [{ ...unpack(bytes), item: null }]. */
+export function unpackItems(bytes: Uint8Array, options: UnpackOptions = {}): UnpackedItem[] {
+  return [{ ...unpack(bytes, options), item: null }];
+}
```

In `packages/core/src/lift/file.ts`. The body of the old `liftFile` becomes the private `liftUnpacked`, unchanged from `extra` onward:

```diff
--- a/packages/core/src/lift/file.ts
+++ b/packages/core/src/lift/file.ts
@@ -4,7 +4,8 @@ import { isObject, type Json, type JsonObject } from "../json.ts";
 import type { Binaries, UpgradeReport } from "../model.ts";
 import { applyPatch, pointer } from "../patch.ts";
 import { Recorder } from "../recorder.ts";
-import { unpack, type Payload, type UnpackOptions, type Unpacked } from "../container/unpack.ts";
+import { unpackItems, type ItemRef, type Payload, type UnpackOptions, type Unpacked } from "../container/unpack.ts";
+import { ReadError } from "../errors.ts";
 import { assetFolder, safePath } from "../assets.ts";
 import { liftJson, type LiftOptions, type LiftResult } from "./lift.ts";
 
@@ -26,12 +27,30 @@ export interface LiftedFile extends LiftResult {
   source: SourceInfo;
 }
 
+/** A LiftedFile for one item of a file; `item` is null for a single-item file. */
+export interface LiftedItem extends LiftedFile {
+  item: ItemRef | null;
+}
+
 const describe = (p: Payload): string =>
   p.location.kind === "json-file" ? "json-file" : p.location.kind === "png-chunk" ? `png-chunk:${p.location.keyword}` : `charx-file:${p.location.path}`;
 
-/** Bytes of a card file → V4 document, report and binaries. Throws ReadError. */
+/** Bytes of a card file → V4 document, report and binaries. Throws ReadError; a file holding several items is
+ * ReadError("multiple"). */
 export function liftFile(bytes: Uint8Array, fileName: string, options: LiftOptions & UnpackOptions = {}): LiftedFile {
-  const unpacked = unpack(bytes, options);
+  const items = unpackItems(bytes, options);
+  if (items.length !== 1) throw new ReadError("multiple", `This file holds ${items.length} items; import it with liftFileItems`);
+  return liftUnpacked(items[0]!, bytes, fileName, options);
+}
+
+/** Bytes of a file → one lifted item per character or book it holds (phase 7 §2.4). Each item's source describes
+ * the whole file. Throws ReadError. */
+export function liftFileItems(bytes: Uint8Array, fileName: string, options: LiftOptions & UnpackOptions = {}): LiftedItem[] {
+  return unpackItems(bytes, options).map((unpacked) => ({ ...liftUnpacked(unpacked, bytes, fileName, options), item: unpacked.item }));
+}
+
+/** One unpacked card or lorebook → V4 document, report and binaries. `bytes` is the whole file (its sha256). */
+function liftUnpacked(unpacked: Unpacked, bytes: Uint8Array, fileName: string, options: LiftOptions): LiftedFile {
   const lifted = liftJson(unpacked.chosen.json, { ...options, fileName });
   const extra = new Recorder();
   for (const p of unpacked.payloads) {
```

In `packages/core/src/index.ts`:

```diff
--- a/packages/core/src/index.ts
+++ b/packages/core/src/index.ts
@@ -14,7 +14,7 @@ export * from "./detect.ts";
 export { liftJson, type LiftOptions, type LiftResult } from "./lift/lift.ts";
 export { readPov, povTags, liftedNotes } from "./lift/pov.ts";
 export * from "./assets.ts";
-export { liftFile, applyGuesses, type LiftedFile, type SourceInfo, type PayloadSummary } from "./lift/file.ts";
+export { liftFile, liftFileItems, applyGuesses, type LiftedFile, type LiftedItem, type SourceInfo, type PayloadSummary } from "./lift/file.ts";
 export { quickFix, validate, RULES, type LintRule, type ValidateOptions } from "./validate/index.ts";
 export * from "./diff.ts";
 export * from "./names.ts";
```

- [ ] **Step 5: the first-step table.** In `packages/core/src/lift/lift.ts`. World Info moves into the table, and the branches below test `form` (the form a first step hands on) where they tested `detected.form`. For every form that existed before, the two are equal, so nothing changes for them:

```diff
--- a/packages/core/src/lift/lift.ts
+++ b/packages/core/src/lift/lift.ts
@@ -2,6 +2,7 @@ import { clone, dictOf, isObject, listed, type JsonObject } from "../json.ts";
 import type { SourceForm, UpgradeReport } from "../model.ts";
 import { Recorder } from "../recorder.ts";
 import { detect } from "../detect.ts";
+import { ReadError } from "../errors.ts";
 import { convertBook } from "./book.ts";
 import { applySillyTavernEntries } from "./appendix-f-entries.ts";
 import { applyAppendixFCard } from "./appendix-f-card.ts";
@@ -23,6 +24,32 @@ export interface LiftResult {
   report: UpgradeReport;
 }
 
+/** A form that is first read as another form's shape (§2.3): the source as the V2/V3 card or V2 lorebook its own
+ * application would export, and the form the steps below then treat it as. */
+export type FirstStep = (json: JsonObject, rec: Recorder, options: LiftOptions) => { read: JsonObject; form: SourceForm };
+
+/** The forms the steps below read directly; every other form has a first step. */
+type ReadDirectly = "v1" | "v2" | "v3" | "v3+3.1" | "v2-labelled+3.1" | "v4" | "lorebook-v2" | "lorebook-v3" | "lorebook-v4";
+
+/** A form whose first step a later task of phase 7 adds. */
+const notYet = (form: SourceForm): FirstStep => () => {
+  throw new ReadError("no-card", `This file was recognised (${form}), but this version can't read it yet.`);
+};
+
+const FIRST_STEPS: Record<Exclude<SourceForm, ReadDirectly>, FirstStep> = {
+  // World Info is first read as the V2 lorebook SillyTavern would make of it.
+  "st-world-info": (json, rec, options) => ({ read: worldInfoAsV2(json, rec, options.fileName), form: "lorebook-v2" }),
+  "agnai-character": notYet("agnai-character"),
+  "agnai-textgen": notYet("agnai-textgen"),
+  "agnai-memory": notYet("agnai-memory"),
+  "risu-lorebook": notYet("risu-lorebook"),
+  "risu-module": notYet("risu-module"),
+  "voxta-character": notYet("voxta-character"),
+  "voxta-book": notYet("voxta-book"),
+};
+
+const hasFirstStep = (form: SourceForm): form is Exclude<SourceForm, ReadDirectly> => Object.hasOwn(FIRST_STEPS, form);
+
 function liftLorebook(src: JsonObject, form: SourceForm, rec: Recorder): JsonObject {
   const wrapped = form !== "lorebook-v2";
   const book = wrapped ? clone(dictOf(src.data)) : clone(src);
@@ -39,22 +66,23 @@ function liftLorebook(src: JsonObject, form: SourceForm, rec: Recorder): JsonObj
 export function liftJson(json: unknown, options: LiftOptions = {}): LiftResult {
   const detected = detect(json);
   const rec = new Recorder();
-  // World Info is first read as the V2 lorebook SillyTavern would make of it; the steps below take it from there.
-  const worldInfo = detected.form === "st-world-info";
-  const form: SourceForm = worldInfo ? "lorebook-v2" : detected.form;
-  const read = worldInfo ? worldInfoAsV2(json as JsonObject, rec, options.fileName) : (json as JsonObject);
+  // Another application's file is first read as the shape that application exports; the steps below take it from
+  // there, as the form `form` (the report keeps the detected form).
+  const { read, form } = hasFirstStep(detected.form)
+    ? FIRST_STEPS[detected.form](json as JsonObject, rec, options)
+    : { read: json as JsonObject, form: detected.form };
   const src = tidyOwnNamespaces(read, detected.kind, form, rec);
   let doc: JsonObject;
   if (detected.kind === "lorebook") doc = liftLorebook(src, form, rec);
-  else if (detected.form === "v4") doc = readV4(src, detected.specVersion, rec);
+  else if (form === "v4") doc = readV4(src, detected.specVersion, rec);
   else {
-    if (detected.form === "v2") {
+    if (form === "v2") {
       rec.add({ step: "v2-to-v3", kind: "info", path: "/data", before: undefined, after: undefined, specRef: "App. D",
         message: "A V2 card: read as V3 (group_only_greetings and use_regex get their defaults)." });
     }
-    doc = detected.form === "v1" ? v3AsV4(v1AsV3(src, rec), rec, "") : v3AsV4(src, rec);
+    doc = form === "v1" ? v3AsV4(v1AsV3(src, rec), rec, "") : v3AsV4(src, rec);
   }
-  if (options.appendixF !== false && detected.form !== "v4" && detected.form !== "lorebook-v4") {
+  if (options.appendixF !== false && form !== "v4" && form !== "lorebook-v4") {
     const sourceBook = detected.kind === "lorebook"
       ? (form === "lorebook-v2" ? src : dictOf(src.data))
       : dictOf(dictOf(src.data).character_book);
@@ -64,10 +92,10 @@ export function liftJson(json: unknown, options: LiftOptions = {}): LiftResult {
       applySillyTavernEntries(rows, book.entries as JsonObject[], detected.kind === "lorebook" ? "/data/entries" : "/data/character_book/entries", rec);
     }
   }
-  if (options.appendixF !== false && detected.kind === "card" && detected.form !== "v4") {
+  if (options.appendixF !== false && detected.kind === "card" && form !== "v4") {
     applyAppendixFCard(doc.data as JsonObject, rec);
   }
   // Last, so kept scripts go back between the ones Appendix F read from SillyTavern's form.
-  if (detected.form !== "v4" && detected.form !== "lorebook-v4") restoreKeptV4(doc, detected.kind, rec);
+  if (form !== "v4" && form !== "lorebook-v4") restoreKeptV4(doc, detected.kind, rec);
   return { kind: detected.kind, doc, report: { form: detected.form, specVersion: detected.specVersion, changes: rec.changes } };
 }
```

- [ ] **Step 6: green.** `npx vitest run packages/core/test/forms.test.ts packages/core/test/items.test.ts packages/core/test/detect.test.ts packages/core/test/world-info.test.ts packages/core/test/file.test.ts packages/core/test/unpack.test.ts` → 6 files passed. `pnpm typecheck` → exit 0. `pnpm test` → 124 files, 1749 passed, 8 skipped. Master had 122 files and 1704 passed, so the two new files add 45.

- [ ] **Step 7: commit.**

```bash
git add packages/core/src/model.ts packages/core/src/detect.ts packages/core/src/errors.ts packages/core/src/container/unpack.ts \
  packages/core/src/lift/file.ts packages/core/src/lift/lift.ts packages/core/src/index.ts \
  packages/core/test/forms.test.ts packages/core/test/items.test.ts
git commit -m "Core: phase 7 source forms, detection rules, unpackItems and liftFileItems"
```

---

### Task 1: Core: Agnai (native character, textgen, memory book)

**Goal:** Agnai's native character JSON, its textgen JSON and its memory books import (§3). Each has one first lift step in `lift/agnai.ts` that turns it into the V3 card or V2 lorebook Agnai's own Tavern export writes, and the existing steps upgrade it from there. A `data:` avatar becomes the embedded main icon. A remote or server-path avatar is never fetched.

**Files:**
- Create: `packages/core/src/lift/agnai.ts`; fixtures `fixtures/apps/agnai/character-wpp.json`, `character-sbf.json`, `character-boostyle.json`, `character-attributes.json`, `character-text.json`, `textgen.json`, `memory-book.json`
- Modify: `packages/core/src/lift/lift.ts` (three `FIRST_STEPS` entries), `packages/core/src/lift/file.ts` (`embedDataAvatar` after the lift of an `agnai-character`)
- Create / Test: `packages/core/test/agnai.test.ts`, `packages/cli/test/agnai.test.ts`

**Acceptance Criteria:**
- [ ] `personaText(name, persona)` renders as Agnai's `formatCharacter`, with the same output as chatbot's `companion/agnai.py` `persona_text`:
  - `wpp` is `[character("N") {` / `key("a" + "b")` lines / `}]`;
  - `sbf` is `[ character: "N"; key: "a", "b"; … ]`;
  - `boostyle` is `N + a + b + …`;
  - `attributes` is `Name: N\nkey: a, b`;
  - `text` is `attributes.text[0]`, or `""`.
  
  Empty attributes give Agnai's empty output. Values that aren't text are skipped and counted, and a key whose values aren't a list is dropped and counted. An unknown kind, attributes that aren't an object, or a persona that isn't an object gives `text: null`.
- [ ] Native character mapping:
  - `name`; `persona` → `description` (rendered) and `extensions.agnai.persona`; `description` → `creator_notes`; `greeting` → `first_mes`; `alternateGreetings` → `alternate_greetings`; `scenario`; `sampleChat` → `mes_example`;
  - `appearance`; `tags`; `creator`; `characterVersion` → `character_version`; `systemPrompt` → `system_prompt`; `postHistoryInstructions` → `post_history_instructions`;
  - an object `insert` → `extensions.depth_prompt` (V4 `depth_prompt` after the lift; anything else stays in `extensions.agnai.insert`);
  - `characterBook` → `character_book` by the memory-book mapping;
  - `culture` → `extensions.agnai.culture`, and V4 `language` when `languageTag` accepts it (`en-us` → `en-US`);
  - Agnai's own `extensions` object merges into the card's `data.extensions`, as Agnai's Tavern export writes it, so other apps' data (`depth_prompt`, `chub`, `risuai`, …) keeps working. Where a key clashes with one the step writes itself (`agnai`, or `depth_prompt` from `insert`), the step's value wins. The clashing original is kept in `extensions.agnai.extensions.<key>`, with an `info` change at `/data/extensions/<key>`. A non-object `extensions` is kept in `extensions.agnai.extensions`;
  - every other key → `extensions.agnai` under its own name.
- [ ] Persona kind ccedit can't read: `description` is `""` and the persona stays in `extensions.agnai.persona`. The change is a `loss` at `/data/description` saying so. Skipped attribute values give an `info` change.
- [ ] Picture:
  - A base64 `data:` avatar becomes asset `{type: "icon", uri, name: "main", ext}`, where the ext is from the media type (`jpeg` → `jpg`; outside png/jpg/webp/avif/gif → `unknown`).
  - `liftFile` turns it into the embedded file `embeded://assets/icon/images/main.<ext>`, with the decoded bytes in `binaries.assets` and a `mechanical` change at `/data/assets/0/uri`.
  - An `https://`, `http://` or server-path avatar gets no asset. Its address is kept in `extensions.agnai.avatar`, with an `info` change: "The character's picture (‹address›) was not downloaded (ccedit makes no network requests); its address is kept in extensions.agnai.avatar."
  - A `data:` URI that isn't base64 is kept the same way, with an `info` change.
- [ ] Textgen: `char_name` → `name`, `char_greeting` → `first_mes`, `world_scenario` → `scenario`, `char_persona` → `description`, `example_dialogue` → `mes_example`. Other keys → `extensions.agnai`, with an `info` change listing them.
- [ ] Memory book:
  - Book fields: `name`, `description`, `scanDepth` → `scan_depth`, `tokenBudget` → `token_budget`, `recursiveScanning` → `recursive_scanning`. The book's own `extensions` object is kept as the book's extensions. Other keys (`_id`, `kind`, `userId`, …) → the book's `extensions.agnai`.
  - Entry fields to their V2 names: `name` → `comment` (→ V2 `name` when the entry also has a `comment`), `entry` → `content`, `keywords` → `keys`, `priority`, `weight` → `insertion_order`, `enabled`, `id`, `comment`, `secondaryKeys` → `secondary_keys`, `constant`, `position`, `selective`.
  - `probability`, `useProbability`, `selectiveLogic` and `excludeRecursion` → the entry's `extensions` as `probability`, `useProbability`, `selectiveLogic` and `exclude_recursion`, the names `appendix-f-entries.ts` reads. So the fixture's entry 1 gets one Appendix F judgement (`@@exclude_keys`, `@@probability 40`, `@@no_recursive_search`).
- [ ] Change records: each form's step adds one `mechanical` change at `/data`, first in the report: "Read as an Agnai character", "Read as an Agnai textgen character" or "Read as an Agnai memory book". The step ids are `agnai-character`, `agnai-textgen` and `agnai-memory`, and every change the steps add uses its form's id.
- [ ] Wrong-typed values (a non-text `name`, a list `greeting`, a non-object `characterBook`, …) pass to the existing steps, which record them as `loss` changes kept under `extensions.ccedit.original` (main §11).
- [ ] Properties (fast-check): every key of a native character, of a textgen file and of a memory entry reaches the V4 document, an `extensions` entry, or `extensions.ccedit.original`. A `__proto__` key stays an own property (`own()`).
- [ ] Every fixture lifts to a V4 document with no validation errors. CLI `inspect` names each form. `upgrade --guesses accept` writes `<name>.v4.json` for each fixture, and each output validates and re-reads with no non-info change. `--format charx` carries the icon as `assets/icon/images/main.png`, and `--format png` makes it the picture (`ccdefault:`). Every CLI test runs through `cliKeeping`.

**Verify:** `npx vitest run packages/core/test/agnai.test.ts packages/cli/test/agnai.test.ts` → 2 files, 59 tests passed; `pnpm typecheck` → exit 0; `pnpm test` → 126 files, 1809 passed, 8 skipped.

**Steps:**

- [ ] **Step 1: the fixtures.** These are hand-built from Agnai's `AppSchema.Character` and `AppSchema.MemoryBook` fields, and the avatar is a 1×1 PNG. Create each file with exactly the content given.

`fixtures/apps/agnai/character-wpp.json` (every native field, a `data:` avatar, a character book):

```json
{
  "_id": "ch-ash",
  "kind": "character",
  "userId": "u-1",
  "name": "Ash",
  "description": "A fox spirit who keeps the lantern shrine. Made for the ccedit fixtures.",
  "appearance": "A small grey fox with a lantern tail.",
  "culture": "en-us",
  "tags": [
    "fantasy",
    "fox"
  ],
  "persona": {
    "kind": "wpp",
    "attributes": {
      "species": [
        "fox",
        "spirit"
      ],
      "mind": [
        "curious",
        "kind"
      ],
      "likes": [
        "tea",
        "lanterns"
      ]
    }
  },
  "greeting": "*The lantern flickers.* Welcome, {{user}}.",
  "alternateGreetings": [
    "Oh! A visitor.",
    "You came back."
  ],
  "scenario": "{{user}} climbs to the shrine at dusk.",
  "sampleChat": "<START>\n{{user}}: Who are you?\n{{char}}: Ash, keeper of the lantern.",
  "systemPrompt": "Write as {{char}}.",
  "postHistoryInstructions": "Stay in character.",
  "insert": {
    "depth": 4,
    "prompt": "{{char}} speaks softly."
  },
  "creator": "ccedit fixtures",
  "characterVersion": "1.2",
  "avatar": "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN4kGAAAAOUAXG43JsVAAAAAElFTkSuQmCC",
  "voice": {
    "service": "webspeechsynthesis",
    "voiceId": "en-GB"
  },
  "voiceDisabled": false,
  "imageSettings": {
    "type": "sd",
    "prefix": "fox"
  },
  "prefill": "",
  "extensions": {
    "talkativeness": "0.5"
  },
  "characterBook": {
    "_id": "mb-ash",
    "kind": "memory",
    "userId": "u-1",
    "name": "Lantern Shrine",
    "description": "Places around the shrine.",
    "scanDepth": 50,
    "tokenBudget": 500,
    "recursiveScanning": false,
    "entries": [
      {
        "name": "The Shrine",
        "entry": "The shrine sits above the village. <BOT> tends its lantern.",
        "keywords": [
          "shrine",
          "lantern"
        ],
        "priority": 10,
        "weight": 5,
        "enabled": true
      },
      {
        "name": "Village",
        "comment": "The village below",
        "entry": "The village trades in lamp oil.",
        "keywords": [
          "village"
        ],
        "priority": 0,
        "weight": 3,
        "enabled": true,
        "id": 7,
        "secondaryKeys": [
          "market"
        ],
        "selective": true,
        "selectiveLogic": 2,
        "constant": false,
        "position": "after_char",
        "probability": 40,
        "useProbability": true,
        "excludeRecursion": true
      },
      {
        "name": "Old Road",
        "entry": "Nobody walks the old road after dark.",
        "keywords": [
          "road"
        ],
        "priority": 0,
        "weight": 1,
        "enabled": false
      }
    ]
  },
  "createdAt": "2026-01-02T03:04:05.000Z",
  "updatedAt": "2026-01-02T03:04:05.000Z",
  "favorite": true
}
```

`fixtures/apps/agnai/character-sbf.json` (a server-path avatar):

```json
{
  "_id": "ch-sbf",
  "kind": "character",
  "userId": "u-1",
  "name": "Ash",
  "persona": {
    "kind": "sbf",
    "attributes": {
      "species": [
        "fox",
        "spirit"
      ],
      "mind": [
        "curious",
        "kind"
      ],
      "likes": [
        "tea",
        "lanterns"
      ]
    }
  },
  "greeting": "Welcome.",
  "scenario": "The shrine at dusk.",
  "sampleChat": "",
  "createdAt": "2026-01-02T03:04:05.000Z",
  "updatedAt": "2026-01-02T03:04:05.000Z",
  "avatar": "/assets/ch-sbf.png"
}
```

`fixtures/apps/agnai/character-boostyle.json` (an `https://` avatar):

```json
{
  "_id": "ch-boostyle",
  "kind": "character",
  "userId": "u-1",
  "name": "Ash",
  "persona": {
    "kind": "boostyle",
    "attributes": {
      "species": [
        "fox",
        "spirit"
      ],
      "mind": [
        "curious",
        "kind"
      ],
      "likes": [
        "tea",
        "lanterns"
      ]
    }
  },
  "greeting": "Welcome.",
  "scenario": "The shrine at dusk.",
  "sampleChat": "",
  "createdAt": "2026-01-02T03:04:05.000Z",
  "updatedAt": "2026-01-02T03:04:05.000Z",
  "avatar": "https://example.invalid/ash.png"
}
```

`fixtures/apps/agnai/character-attributes.json` (an `http://` avatar):

```json
{
  "_id": "ch-attributes",
  "kind": "character",
  "userId": "u-1",
  "name": "Ash",
  "persona": {
    "kind": "attributes",
    "attributes": {
      "species": [
        "fox",
        "spirit"
      ],
      "mind": [
        "curious",
        "kind"
      ],
      "likes": [
        "tea",
        "lanterns"
      ]
    }
  },
  "greeting": "Welcome.",
  "scenario": "The shrine at dusk.",
  "sampleChat": "",
  "createdAt": "2026-01-02T03:04:05.000Z",
  "updatedAt": "2026-01-02T03:04:05.000Z",
  "avatar": "http://example.invalid/ash.webp"
}
```

`fixtures/apps/agnai/character-text.json` (no avatar):

```json
{
  "_id": "ch-text",
  "kind": "character",
  "userId": "u-1",
  "name": "Ash",
  "persona": {
    "kind": "text",
    "attributes": {
      "text": [
        "Ash is a fox spirit who keeps the lantern shrine."
      ]
    }
  },
  "greeting": "Welcome.",
  "scenario": "The shrine at dusk.",
  "sampleChat": "",
  "createdAt": "2026-01-02T03:04:05.000Z",
  "updatedAt": "2026-01-02T03:04:05.000Z"
}
```

`fixtures/apps/agnai/textgen.json`:

```json
{
  "char_name": "Ash",
  "char_persona": "A fox spirit who keeps the lantern shrine.",
  "char_greeting": "Welcome, traveller.",
  "world_scenario": "The shrine at dusk.",
  "example_dialogue": "<START>\nYou: Who are you?\nAsh: The keeper of the lantern.",
  "example_count": 1
}
```

`fixtures/apps/agnai/memory-book.json` (the same book as `character-wpp.json`'s `characterBook`):

```json
{
  "_id": "mb-ash",
  "kind": "memory",
  "userId": "u-1",
  "name": "Lantern Shrine",
  "description": "Places around the shrine.",
  "scanDepth": 50,
  "tokenBudget": 500,
  "recursiveScanning": false,
  "entries": [
    {
      "name": "The Shrine",
      "entry": "The shrine sits above the village. <BOT> tends its lantern.",
      "keywords": [
        "shrine",
        "lantern"
      ],
      "priority": 10,
      "weight": 5,
      "enabled": true
    },
    {
      "name": "Village",
      "comment": "The village below",
      "entry": "The village trades in lamp oil.",
      "keywords": [
        "village"
      ],
      "priority": 0,
      "weight": 3,
      "enabled": true,
      "id": 7,
      "secondaryKeys": [
        "market"
      ],
      "selective": true,
      "selectiveLogic": 2,
      "constant": false,
      "position": "after_char",
      "probability": 40,
      "useProbability": true,
      "excludeRecursion": true
    },
    {
      "name": "Old Road",
      "entry": "Nobody walks the old road after dark.",
      "keywords": [
        "road"
      ],
      "priority": 0,
      "weight": 1,
      "enabled": false
    }
  ]
}
```

- [ ] **Step 2: failing tests.** Create `packages/core/test/agnai.test.ts` with exactly:

```ts
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { detect } from "../src/detect.ts";
import { liftJson } from "../src/lift/lift.ts";
import { applyGuesses, liftFile } from "../src/lift/file.ts";
import { agnaiCharacterAsV3, agnaiMemoryAsV2, agnaiTextgenAsV3, ENTRY_EXTENSION_NAMES, personaText } from "../src/lift/agnai.ts";
import { Recorder } from "../src/recorder.ts";
import { validate } from "../src/validate/index.ts";
import { deepEqual, isObject as isObjectJson, type Json, type JsonObject } from "../src/json.ts";
import { expectDisjointJudgements } from "./helpers/judgements.ts";

const at = (name: string) => new URL(`../../../fixtures/apps/agnai/${name}`, import.meta.url);
const fixture = (name: string): JsonObject => JSON.parse(readFileSync(at(name), "utf8")) as JsonObject;
const bytesOf = (name: string) => new Uint8Array(readFileSync(at(name)));
const dataOf = (doc: JsonObject) => doc.data as JsonObject;
const extOf = (o: JsonObject) => o.extensions as JsonObject;
const agnaiOf = (o: JsonObject) => extOf(o).agnai as JsonObject;
const keptOf = (o: JsonObject) => (((extOf(o).ccedit as JsonObject | undefined)?.original ?? {}) as JsonObject);
const PNG = Uint8Array.fromBase64("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN4kGAAAAOUAXG43JsVAAAAAElFTkSuQmCC");
const ATTRS = { species: ["fox", "spirit"], mind: ["curious", "kind"], likes: ["tea", "lanterns"] };
const FIXTURES = ["character-wpp.json", "character-sbf.json", "character-boostyle.json", "character-attributes.json", "character-text.json", "textgen.json", "memory-book.json"];

describe("detect", () => {
  test.each([
    ["character-wpp.json", "card", "agnai-character"], ["character-sbf.json", "card", "agnai-character"],
    ["character-boostyle.json", "card", "agnai-character"], ["character-attributes.json", "card", "agnai-character"],
    ["character-text.json", "card", "agnai-character"], ["textgen.json", "card", "agnai-textgen"], ["memory-book.json", "lorebook", "agnai-memory"],
  ])("%s", (name, kind, form) => {
    expect(detect(fixture(name))).toEqual({ kind, form, specVersion: null });
  });
});

describe("personaText: as Agnai's formatCharacter", () => {
  test.each([
    ["wpp", '[character("Ash") {\nspecies("fox" + "spirit")\nmind("curious" + "kind")\nlikes("tea" + "lanterns")\n}]'],
    ["sbf", '[ character: "Ash"; species: "fox", "spirit"; mind: "curious", "kind"; likes: "tea", "lanterns" ]'],
    ["boostyle", "Ash + fox + spirit + curious + kind + tea + lanterns"],
    ["attributes", "Name: Ash\nspecies: fox, spirit\nmind: curious, kind\nlikes: tea, lanterns"],
  ])("%s", (kind, text) => {
    expect(personaText("Ash", { kind, attributes: ATTRS })).toEqual({ text, skipped: 0 });
  });
  test("text: the first text attribute, or empty", () => {
    expect(personaText("Ash", { kind: "text", attributes: { text: ["One.", "Two."] } })).toEqual({ text: "One.", skipped: 0 });
    expect(personaText("Ash", { kind: "text", attributes: {} })).toEqual({ text: "", skipped: 0 });
    expect(personaText("Ash", { kind: "text", attributes: { text: [7] } })).toEqual({ text: "", skipped: 0 });
  });
  test("empty attributes give Agnai's empty output", () => {
    expect(personaText("Ash", { kind: "wpp", attributes: {} }).text).toBe('[character("Ash") {\n\n}]');
    expect(personaText("Ash", { kind: "sbf", attributes: {} }).text).toBe('[ character: "Ash";  ]');
    expect(personaText("Ash", { kind: "boostyle", attributes: {} }).text).toBe("Ash");
    expect(personaText("Ash", { kind: "attributes", attributes: {} }).text).toBe("Name: Ash\n");
  });
  test("values that aren't text are skipped and counted; a key whose values aren't a list is dropped", () => {
    expect(personaText("Ash", { kind: "sbf", attributes: { a: ["x", 1], b: "no" } })).toEqual({ text: '[ character: "Ash"; a: "x" ]', skipped: 2 });
  });
  test("unreadable: an unknown kind, attributes that aren't an object, a persona that isn't an object", () => {
    expect(personaText("Ash", { kind: "plist", attributes: ATTRS }).text).toBeNull();
    expect(personaText("Ash", { kind: "wpp", attributes: [] }).text).toBeNull();
    expect(personaText("Ash", { kind: "text" }).text).toBeNull();
    expect(personaText("Ash", "A fox.").text).toBeNull();
  });
});

describe("native character, field by field", () => {
  test("the V3 card Agnai's Tavern export writes", () => {
    const rec = new Recorder();
    const v3 = agnaiCharacterAsV3(fixture("character-wpp.json"), rec);
    expect(v3.spec).toBe("chara_card_v3");
    const data = dataOf(v3);
    expect(data).toMatchObject({
      name: "Ash",
      description: '[character("Ash") {\nspecies("fox" + "spirit")\nmind("curious" + "kind")\nlikes("tea" + "lanterns")\n}]',
      creator_notes: "A fox spirit who keeps the lantern shrine. Made for the ccedit fixtures.",
      first_mes: "*The lantern flickers.* Welcome, {{user}}.",
      alternate_greetings: ["Oh! A visitor.", "You came back."],
      scenario: "{{user}} climbs to the shrine at dusk.",
      mes_example: "<START>\n{{user}}: Who are you?\n{{char}}: Ash, keeper of the lantern.",
      appearance: "A small grey fox with a lantern tail.",
      tags: ["fantasy", "fox"], creator: "ccedit fixtures", character_version: "1.2",
      system_prompt: "Write as {{char}}.", post_history_instructions: "Stay in character.",
      language: "en-US",
      assets: [{ type: "icon", uri: fixture("character-wpp.json").avatar!, name: "main", ext: "png" }],
    });
    expect(extOf(data).depth_prompt).toEqual({ depth: 4, prompt: "{{char}} speaks softly." });
    expect(extOf(data).talkativeness).toBe("0.5");
    expect(agnaiOf(data)).toEqual({
      _id: "ch-ash", kind: "character", userId: "u-1", voice: { service: "webspeechsynthesis", voiceId: "en-GB" }, voiceDisabled: false,
      imageSettings: { type: "sd", prefix: "fox" }, prefill: "",
      createdAt: "2026-01-02T03:04:05.000Z", updatedAt: "2026-01-02T03:04:05.000Z", favorite: true,
      persona: { kind: "wpp", attributes: ATTRS }, culture: "en-us",
    });
    expect(rec.changes.map((c) => [c.step, c.kind, c.path, c.message])).toEqual([
      ["agnai-character", "mechanical", "/data", "Read as an Agnai character"],
      ["agnai-character", "info", "/data/extensions/agnai", "Agnai's fields with no card equivalent are kept in extensions.agnai: _id, kind, userId, voice, voiceDisabled, imageSettings, prefill, createdAt, updatedAt, favorite."],
    ]);
  });
  test("the character book: memory-book mapping, SillyTavern's names in the entry's extensions", () => {
    const book = dataOf(agnaiCharacterAsV3(fixture("character-wpp.json"), new Recorder())).character_book as JsonObject;
    expect(book).toEqual(agnaiMemoryAsV2(fixture("memory-book.json"), new Recorder()));
  });
  test("the lifted card: valid V4, depth_prompt in its field, the picture an embedded main icon", () => {
    const lifted = liftFile(bytesOf("character-wpp.json"), "character-wpp.json");
    expect(lifted.report.form).toBe("agnai-character");
    expect(validate(lifted.doc, "card").filter((d) => d.severity === "error")).toEqual([]);
    const data = dataOf(lifted.doc);
    expect(data.depth_prompt).toEqual({ depth: 4, prompt: "{{char}} speaks softly." });
    expect(data.talkativeness).toBe(0.5);
    expect(data.assets).toEqual([{ type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" }]);
    expect(Object.keys(lifted.binaries.assets)).toEqual(["embeded://assets/icon/images/main.png"]);
    expect(lifted.binaries.assets["embeded://assets/icon/images/main.png"]).toEqual(PNG);
    expect(lifted.report.changes.at(-1)).toMatchObject({ step: "agnai-character", kind: "mechanical", path: "/data/assets/0/uri", before: "data:…", after: "embeded://assets/icon/images/main.png" });
    expectDisjointJudgements(lifted.report);
  });
  test("liftJson alone leaves the data: icon as a data: URI", () => {
    const { doc } = liftJson(fixture("character-wpp.json"));
    expect((dataOf(doc).assets as JsonObject[])[0]!.uri).toBe(fixture("character-wpp.json").avatar);
  });
  test.each([
    ["character-sbf.json", '[ character: "Ash"; species: "fox", "spirit"; mind: "curious", "kind"; likes: "tea", "lanterns" ]'],
    ["character-boostyle.json", "Ash + fox + spirit + curious + kind + tea + lanterns"],
    ["character-attributes.json", "Name: Ash\nspecies: fox, spirit\nmind: curious, kind\nlikes: tea, lanterns"],
    ["character-text.json", "Ash is a fox spirit who keeps the lantern shrine."],
  ])("%s: the description is the rendered persona, the persona kept", (name, description) => {
    const { doc } = liftJson(fixture(name));
    expect(dataOf(doc).description).toBe(description);
    expect(agnaiOf(dataOf(doc)).persona).toEqual(fixture(name).persona);
  });
  test("the input is not changed", () => {
    const input = fixture("character-wpp.json");
    const copy = structuredClone(input);
    liftJson(input);
    expect(input).toEqual(copy);
  });
});

describe("pictures: never fetched", () => {
  const notFetched = (avatar: string) =>
    `The character's picture (${avatar}) was not downloaded (ccedit makes no network requests); its address is kept in extensions.agnai.avatar.`;
  test.each([
    ["character-boostyle.json", "https://example.invalid/ash.png"],
    ["character-attributes.json", "http://example.invalid/ash.webp"],
    ["character-sbf.json", "/assets/ch-sbf.png"],
  ])("%s: an info change, the address kept, no asset", (name, avatar) => {
    const { doc, report } = liftJson(fixture(name));
    expect(dataOf(doc).assets).toBeUndefined();
    expect(agnaiOf(dataOf(doc)).avatar).toBe(avatar);
    expect(report.changes.filter((c) => c.path === "/data/extensions/agnai/avatar")).toMatchObject([{ step: "agnai-character", kind: "info", message: notFetched(avatar) }]);
  });
  test("a data: URI that isn't base64 is kept, with an info change", () => {
    const { doc, report } = liftJson({ kind: "character", name: "A", avatar: "data:image/png;base64,***" });
    expect(dataOf(doc).assets).toBeUndefined();
    expect(agnaiOf(dataOf(doc)).avatar).toBe("data:image/png;base64,***");
    expect(report.changes.find((c) => c.path === "/data/extensions/agnai/avatar")?.message).toMatch(/isn't valid base64/);
  });
  test("a JPEG data: picture is a jpg icon; an empty avatar is kept with no change", () => {
    const jpeg = liftFile(new TextEncoder().encode(JSON.stringify({ kind: "character", name: "A", avatar: "data:image/jpeg;base64,AAEC" })), "a.json");
    expect(Object.keys(jpeg.binaries.assets)).toEqual(["embeded://assets/icon/images/main.jpg"]);
    const empty = liftJson({ kind: "character", name: "A", avatar: "" });
    expect(agnaiOf(dataOf(empty.doc)).avatar).toBe("");
    expect(empty.report.changes.some((c) => c.path.includes("avatar"))).toBe(false);
  });
});

describe("native character: other cases", () => {
  test("a persona kind ccedit can't read: description empty, persona kept, a loss", () => {
    const persona = { kind: "plist", attributes: ATTRS };
    const { doc, report } = liftJson({ kind: "character", name: "A", persona });
    expect(dataOf(doc).description).toBe("");
    expect(agnaiOf(dataOf(doc)).persona).toEqual(persona);
    expect(report.changes.find((c) => c.kind === "loss")).toMatchObject({
      step: "agnai-character", path: "/data/description", before: persona, after: "",
      message: 'The character\'s persona is in a form ccedit can\'t read (kind "plist"), so the description is empty; the persona is kept in extensions.agnai.persona.',
    });
  });
  test("skipped attribute values: an info change", () => {
    const { report } = liftJson({ kind: "character", name: "A", persona: { kind: "sbf", attributes: { a: ["x", 1] } } });
    expect(report.changes.find((c) => c.path === "/data/description" && c.kind === "info")?.message).toMatch(/^1 persona attribute value wasn't a list of text/);
  });
  test("culture: a language tag becomes the language; anything else stays in extensions.agnai only", () => {
    expect(dataOf(liftJson({ kind: "character", name: "A", culture: "fr-ca" }).doc).language).toBe("fr-CA");
    const bad = liftJson({ kind: "character", name: "A", culture: "not a tag" });
    expect(dataOf(bad.doc).language).toBeUndefined();
    expect(agnaiOf(dataOf(bad.doc)).culture).toBe("not a tag");
    expect(bad.report.changes.find((c) => c.path === "/data/extensions/agnai/culture")?.kind).toBe("info");
  });
  test("the character's own extensions merge into the card's, as Agnai's Tavern export writes them", () => {
    const rec = new Recorder();
    const data = dataOf(agnaiCharacterAsV3({ kind: "character", name: "A", extensions: { chub: { id: 9 }, risuai: { x: 1 }, depth_prompt: { depth: 2, prompt: "p" } } }, rec));
    expect(extOf(data)).toEqual({ chub: { id: 9 }, risuai: { x: 1 }, depth_prompt: { depth: 2, prompt: "p" }, agnai: { kind: "character" } });
    expect(rec.changes.some((c) => c.path.startsWith("/data/extensions/") && c.message.includes("clashes"))).toBe(false);
    expect(dataOf(liftJson({ kind: "character", name: "A", extensions: { depth_prompt: { depth: 2, prompt: "p" } } }).doc).depth_prompt).toEqual({ depth: 2, prompt: "p" });
  });
  test("a clash with a key the step writes: the step's value wins, the original kept in extensions.agnai.extensions, an info change", () => {
    const rec = new Recorder();
    const data = dataOf(agnaiCharacterAsV3({ kind: "character", name: "A", insert: { depth: 4, prompt: "mine" },
      extensions: { depth_prompt: { depth: 2, prompt: "theirs" }, agnai: { old: true }, chub: 1 } }, rec));
    expect(extOf(data).depth_prompt).toEqual({ depth: 4, prompt: "mine" });
    expect(extOf(data).chub).toBe(1);
    expect(agnaiOf(data)).toEqual({ kind: "character", extensions: { depth_prompt: { depth: 2, prompt: "theirs" }, agnai: { old: true } } });
    expect(rec.changes.filter((c) => c.message.includes("clashes")).map((c) => [c.kind, c.path])).toEqual([
      ["info", "/data/extensions/depth_prompt"], ["info", "/data/extensions/agnai"],
    ]);
  });
  test("extensions that aren't an object are kept in extensions.agnai.extensions", () => {
    expect(agnaiOf(dataOf(liftJson({ kind: "character", name: "A", extensions: 5 }).doc)).extensions).toBe(5);
  });
  test("an insert that isn't an object is kept in extensions.agnai", () => {
    const { doc } = liftJson({ kind: "character", name: "A", insert: "x" });
    expect(dataOf(doc).depth_prompt).toBeUndefined();
    expect(agnaiOf(dataOf(doc)).insert).toBe("x");
  });
  test("wrong-typed fields are losses kept in extensions.ccedit.original (main §11)", () => {
    const { doc, report } = liftJson({ kind: "character", name: 7, greeting: ["x"], tags: ["a", 1], characterBook: "b" });
    const data = dataOf(doc);
    expect([data.name, data.first_mes, data.tags, data.character_book]).toEqual(["", "", ["a"], undefined]);
    expect(keptOf(data)).toMatchObject({ "/data/name": 7, "/data/first_mes": ["x"], "/data/tags": ["a", 1], "/data/character_book": "b" });
    expect(report.changes.filter((c) => c.kind === "loss").map((c) => c.path).sort()).toEqual(["/data/character_book", "/data/first_mes", "/data/name", "/data/tags"]);
  });
});

describe("textgen", () => {
  test("field by field, the other keys in extensions.agnai", () => {
    const rec = new Recorder();
    const data = dataOf(agnaiTextgenAsV3(fixture("textgen.json"), rec));
    expect(data).toEqual({
      name: "Ash", description: "A fox spirit who keeps the lantern shrine.", first_mes: "Welcome, traveller.",
      scenario: "The shrine at dusk.", mes_example: "<START>\nYou: Who are you?\nAsh: The keeper of the lantern.",
      extensions: { agnai: { example_count: 1 } },
    });
    expect(rec.changes.map((c) => [c.step, c.kind, c.message])).toEqual([
      ["agnai-textgen", "mechanical", "Read as an Agnai textgen character"],
      ["agnai-textgen", "info", "The textgen file's fields with no card equivalent are kept in extensions.agnai: example_count."],
    ]);
    const { doc, report } = liftJson(fixture("textgen.json"));
    expect(report.form).toBe("agnai-textgen");
    expect(validate(doc, "card").filter((d) => d.severity === "error")).toEqual([]);
  });
});

describe("memory book", () => {
  test("field by field: V2 names, SillyTavern's in the entry's extensions", () => {
    const rec = new Recorder();
    const book = agnaiMemoryAsV2(fixture("memory-book.json"), rec);
    expect(book).toEqual({
      extensions: { agnai: { _id: "mb-ash", kind: "memory", userId: "u-1" } },
      name: "Lantern Shrine", description: "Places around the shrine.", scan_depth: 50, token_budget: 500, recursive_scanning: false,
      entries: [
        { extensions: {}, comment: "The Shrine", content: "The shrine sits above the village. <BOT> tends its lantern.", keys: ["shrine", "lantern"], priority: 10, insertion_order: 5, enabled: true },
        {
          extensions: { selectiveLogic: 2, probability: 40, useProbability: true, exclude_recursion: true },
          name: "Village", comment: "The village below", content: "The village trades in lamp oil.", keys: ["village"], priority: 0, insertion_order: 3,
          enabled: true, id: 7, secondary_keys: ["market"], selective: true, constant: false, position: "after_char",
        },
        { extensions: {}, comment: "Old Road", content: "Nobody walks the old road after dark.", keys: ["road"], priority: 0, insertion_order: 1, enabled: false },
      ],
    });
    expect(rec.changes.map((c) => [c.step, c.kind, c.path, c.message])).toEqual([["agnai-memory", "mechanical", "/data", "Read as an Agnai memory book"]]);
  });
  test("the lifted book: valid V4, Appendix F decorators as a judgement, rejecting gives the plain conversion", () => {
    const { doc, kind, report } = liftJson(fixture("memory-book.json"));
    expect([kind, report.form]).toEqual(["lorebook", "agnai-memory"]);
    expect(validate(doc, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
    const entries = dataOf(doc).entries as JsonObject[];
    expect(entries.map((e) => [e.id, e.comment, e.enabled, e.insertion_order, e.priority])).toEqual([
      ["the-shrine", "The Shrine", true, 5, 10], [7, "The village below", true, 3, 0], ["old-road", "Old Road", false, 1, 0],
    ]);
    expect(entries[0]!.content).toBe("The shrine sits above the village. {{char}} tends its lantern.");
    expect(entries[1]!.content).toBe("@@exclude_keys market\n@@position after_char\n@@probability 40\n@@no_recursive_search\n\nThe village trades in lamp oil.");
    expect(report.changes[0]).toMatchObject({ step: "agnai-memory", kind: "mechanical", message: "Read as an Agnai memory book" });
    expect(report.changes.filter((c) => c.kind === "judgement").map((c) => [c.step, c.path])).toEqual([["appendix-f.sillytavern-entry", "/data/entries/1"]]);
    const plain = applyGuesses(doc, report, "reject");
    expect((dataOf(plain).entries as JsonObject[])[1]!.content).toBe("@@additional_keys market\n@@position after_char\n\nThe village trades in lamp oil.");
  });
  test("the book's own extensions are kept; its own extensions.agnai object is merged, anything else kept aside", () => {
    const merged = agnaiMemoryAsV2({ kind: "memory", entries: [], extensions: { st: 1, agnai: { mine: 2, kind: "old" } } }, new Recorder());
    expect(merged.extensions).toEqual({ st: 1, agnai: { mine: 2, kind: "memory" }, ccedit: { original: { "/extensions/agnai/kind": "old" } } });
    const rec = new Recorder();
    const replaced = agnaiMemoryAsV2({ kind: "memory", entries: [], extensions: { agnai: "x" } }, rec);
    expect(replaced.extensions).toEqual({ agnai: { kind: "memory" }, ccedit: { original: { "/extensions/agnai": "x" } } });
    expect(rec.changes.find((c) => c.kind === "loss")).toMatchObject({ step: "agnai-memory", path: "/data/extensions/agnai", before: "x" });
    expect(agnaiMemoryAsV2({ kind: "memory", entries: [], extensions: 5 }, new Recorder()).extensions).toEqual({ agnai: { kind: "memory", extensions: 5 } });
  });
  test("an entry that isn't an object is left for the book step (a loss, kept)", () => {
    const { doc, report } = liftJson({ kind: "memory", entries: ["bad", { name: "A", entry: "x", keywords: [] }] });
    expect((dataOf(doc).entries as JsonObject[]).map((e) => e.comment)).toEqual(["A"]);
    expect(keptOf(dataOf(doc))).toEqual({ "/entries/0": "bad" });
    expect(report.changes.some((c) => c.kind === "loss" && c.path === "/data/entries")).toBe(true);
  });
  test("a character book whose entries aren't a list keeps them in extensions.agnai", () => {
    const { doc } = liftJson({ kind: "character", name: "A", characterBook: { name: "B", entries: "x" } });
    const book = dataOf(doc).character_book as JsonObject;
    expect(book.entries).toEqual([]);
    expect(agnaiOf(book).entries).toBe("x");
  });
});

describe("every fixture validates", () => {
  test.each(FIXTURES)("%s", (name) => {
    const lifted = liftFile(bytesOf(name), name);
    expect(validate(lifted.doc, lifted.kind).filter((d) => d.severity === "error")).toEqual([]);
  });
});

describe("nothing lost (property)", () => {
  const word = fc.stringMatching(/^[a-z]{0,8}$/);
  const value = fc.oneof(fc.boolean(), fc.integer(), word, fc.constant(null), fc.array(word, { maxLength: 2 }));
  /** A key no reader here maps, with no prototype tricks (own() keeps those apart, tested in proto-keys). */
  const unknownKey = (known: readonly string[]) =>
    fc.stringMatching(/^[a-zA-Z_][a-zA-Z0-9_]{0,8}$/).filter((k) => !known.includes(k) && k !== "__proto__");
  const withUnknown = (k: JsonObject, u: Record<string, Json>): JsonObject => {
    const raw: JsonObject = { ...k };
    for (const [name, v] of Object.entries(u)) Object.defineProperty(raw, name, { value: v, enumerable: true, writable: true, configurable: true });
    return raw;
  };
  /** A V4 text field that reached the card, or a wrong-typed value kept under its V3 pointer, or null (absent, §2.3). */
  const reachedField = (data: JsonObject, field: string, v: Json): boolean =>
    v === null || deepEqual(data[field], v) || deepEqual(keptOf(data)[`/data/${field}`], v);

  const CHARACTER: Record<string, string> = {
    name: "name", description: "creator_notes", greeting: "first_mes", alternateGreetings: "alternate_greetings", scenario: "scenario",
    sampleChat: "mes_example", appearance: "appearance", tags: "tags", creator: "creator", characterVersion: "character_version",
    systemPrompt: "system_prompt", postHistoryInstructions: "post_history_instructions",
  };
  const SPECIAL = ["kind", "persona", "insert", "characterBook", "culture", "avatar", "extensions"];
  const character = fc.record({
    ...Object.fromEntries(Object.keys(CHARACTER).map((k) => [k, value])),
    persona: fc.oneof(value, fc.constant({ kind: "wpp", attributes: { a: ["b"] } })),
    insert: fc.oneof(value, fc.record({ depth: fc.integer({ min: 0, max: 9 }), prompt: word })),
    characterBook: fc.oneof(value, fc.constant({ name: "B", entries: [{ name: "E", entry: "x", keywords: ["k"] }] })),
    culture: fc.oneof(value, fc.constant("en-us")),
    avatar: fc.oneof(value, fc.constant("data:image/png;base64,AAEC"), fc.constant("https://example.invalid/a.png")),
    extensions: fc.oneof(value, fc.dictionary(fc.stringMatching(/^x_[a-z]{1,4}$/), value, { maxKeys: 3 }), fc.constant({ depth_prompt: { depth: 1, prompt: "theirs" } })),
  }, { requiredKeys: [] });

  test("every key of a native character reaches the V4 card or an extensions entry", () => {
    fc.assert(fc.property(character, fc.dictionary(unknownKey([...Object.keys(CHARACTER), ...SPECIAL]), value, { maxKeys: 3 }), (k, u) => {
      const raw = withUnknown({ kind: "character", ...(k as JsonObject) }, u);
      const { doc } = liftJson(raw);
      const data = dataOf(doc);
      const agnai = agnaiOf(data);
      for (const [name, v] of Object.entries(raw)) {
        const reached = ((): boolean => {
          if (Object.hasOwn(CHARACTER, name)) return reachedField(data, CHARACTER[name]!, v);
          switch (name) {
            case "insert": return deepEqual(data.depth_prompt, v) || deepEqual(agnai.insert, v);
            case "characterBook": return v === null || typeof data.character_book === "object" || deepEqual(keptOf(data)["/data/character_book"], v);
            case "avatar": return deepEqual(agnai.avatar, v) || Array.isArray(data.assets);
            case "extensions": {
              if (!isObjectJson(v)) return deepEqual(agnai.extensions, v);
              const clashed = (agnai.extensions ?? {}) as JsonObject;
              return Object.entries(v).every(([key, x]) => deepEqual(clashed[key], x) || deepEqual(extOf(data)[key], x) || (key === "depth_prompt" && deepEqual(data.depth_prompt, x)));
            }
            default: return deepEqual(agnai[name], v);
          }
        })();
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the card: ${JSON.stringify(data)}`);
      }
    }), { numRuns: 300 });
  });

  const TEXTGEN: Record<string, string> = { char_name: "name", char_greeting: "first_mes", world_scenario: "scenario", char_persona: "description", example_dialogue: "mes_example" };
  test("every key of a textgen file reaches the V4 card or extensions.agnai", () => {
    const known = fc.record(Object.fromEntries(Object.keys(TEXTGEN).map((k) => [k, value])), { requiredKeys: [] });
    fc.assert(fc.property(known, fc.dictionary(unknownKey(Object.keys(TEXTGEN)), value, { maxKeys: 3 }), (k, u) => {
      const raw = withUnknown({ char_name: "A", char_greeting: "", ...(k as JsonObject) }, u);
      const data = dataOf(liftJson(raw).doc);
      for (const [name, v] of Object.entries(raw)) {
        const reached = Object.hasOwn(TEXTGEN, name) ? reachedField(data, TEXTGEN[name]!, v) : deepEqual(agnaiOf(data)[name], v);
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the card: ${JSON.stringify(data)}`);
      }
    }), { numRuns: 200 });
  });

  const ENTRY = ["name", "entry", "keywords", "priority", "weight", "enabled", "id", "comment", "secondaryKeys", "constant", "position", "selective", ...Object.keys(ENTRY_EXTENSION_NAMES), "extensions"];
  test("every key of a memory entry reaches the V4 book or an extensions entry", () => {
    const known = fc.record({
      ...Object.fromEntries(ENTRY.filter((k) => k !== "extensions").map((k) => [k, value])),
      position: fc.oneof(value, fc.constantFrom("before_char", "after_char")),
    }, { requiredKeys: [] });
    fc.assert(fc.property(known, fc.dictionary(unknownKey(ENTRY), value, { maxKeys: 3 }), (k, u) => {
      const raw = withUnknown(k as JsonObject, u);
      const { doc, report } = liftJson({ kind: "memory", entries: [raw] });
      const e = (dataOf(doc).entries as JsonObject[])[0]!;
      const ext = extOf(e);
      const kept = keptOf(e);
      const recorded = (step: string) => report.changes.some((c) => c.step === step && c.path.startsWith("/data/entries/0"));
      const v4 = (field: string, v: Json) => v === null || deepEqual(e[field], v) || deepEqual(kept[`/${field}`], v);
      for (const [name, v] of Object.entries(raw)) {
        const reached = ((): boolean => {
          switch (name) {
            case "name": return v === null || deepEqual(Object.hasOwn(raw, "comment") ? e.name : e.comment, v);
            case "comment": return v === null || deepEqual(e.comment, v);
            case "entry": return typeof v === "string" ? (e.content as string).endsWith(v) : v === null || deepEqual(kept["/content"], v);
            case "keywords": return v4("keys", v);
            case "weight": return v4("insertion_order", v);
            case "priority": case "enabled": case "constant": return v4(name, v);
            case "id": return v4("id", v) || recorded("lorebook.ids");
            case "secondaryKeys": case "selective": return v === null || recorded("lorebook.secondary-keys") || /@@(additional|exclude)_keys/.test(e.content as string);
            case "position": return v === null || v === "" || recorded("lorebook.position");
            default: {
              const where = Object.hasOwn(ENTRY_EXTENSION_NAMES, name) ? ENTRY_EXTENSION_NAMES[name]! : undefined;
              return where !== undefined ? deepEqual(ext[where], v) : deepEqual((ext.agnai as JsonObject)[name], v);
            }
          }
        })();
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the book: ${JSON.stringify(e)}`);
      }
    }), { numRuns: 300 });
  });
});

describe("a __proto__ key stays an own property (own())", () => {
  const proto = (o: unknown) => Object.getOwnPropertyDescriptor(o as JsonObject, "__proto__")?.value;
  test("character, book and entry", () => {
    const raw = JSON.parse(`{"kind": "character", "name": "A", "__proto__": {"top": 1},
      "characterBook": {"__proto__": {"book": 2}, "entries": [{"name": "E", "entry": "x", "keywords": [], "__proto__": {"entry": 3}}]}}`);
    const data = dataOf(liftJson(raw, { appendixF: false }).doc);
    expect(proto(agnaiOf(data))).toEqual({ top: 1 });
    const book = data.character_book as JsonObject;
    expect(proto(agnaiOf(book))).toEqual({ book: 2 });
    expect(proto(agnaiOf((book.entries as JsonObject[])[0]!))).toEqual({ entry: 3 });
    expect(({} as Record<string, unknown>).top).toBeUndefined();
  });
});
```

Create `packages/cli/test/agnai.test.ts` with exactly:

```ts
import { expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isPng, liftFile, type JsonObject } from "@ccedit/core";
import { cliKeeping, workspace } from "./helpers.ts";

const fixture = (name: string) => fileURLToPath(new URL(`../../../fixtures/apps/agnai/${name}`, import.meta.url));
const wpp = fixture("character-wpp.json");
const textgen = fixture("textgen.json");
const memory = fixture("memory-book.json");
const all = ["character-wpp.json", "character-sbf.json", "character-boostyle.json", "character-attributes.json", "character-text.json", "textgen.json", "memory-book.json"].map(fixture);
const PNG = Uint8Array.fromBase64("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGN4kGAAAAOUAXG43JsVAAAAAElFTkSuQmCC");

test("inspect names each Agnai form", async () => {
  const text = await cliKeeping(all, "inspect", wpp, textgen, memory);
  expect(text.code).toBe(0);
  expect(text.out).toContain("form       agnai-character");
  expect(text.out).toContain("form       agnai-textgen");
  expect(text.out).toContain("form       agnai-memory");
  const json = await cliKeeping(all, "inspect", "--json", ...all);
  expect((JSON.parse(json.out) as JsonObject[]).map((s) => [s.form, s.kind])).toEqual([
    ...Array(5).fill(["agnai-character", "card"]), ["agnai-textgen", "card"], ["agnai-memory", "lorebook"],
  ]);
});

test("upgrade writes each fixture as V4 that validates and re-reads with nothing to change", async () => {
  const w = await workspace();
  const r = await cliKeeping(all, "upgrade", ...all, "-o", w.outDir, "--guesses", "accept");
  expect(r.code).toBe(0);
  for (const input of all) {
    const name = input.replace(/^.*\//, "").replace(/\.json$/, ".v4.json");
    const out = join(w.outDir, name);
    const doc = JSON.parse(await readFile(out, "utf8")) as JsonObject;
    expect(doc.spec).toBe(name === "memory-book.v4.json" ? "lorebook_v4" : "chara_card_v4");
    expect(((doc.data as JsonObject).extensions as JsonObject).ccedit).toMatchObject({ source: { fileName: input.replace(/^.*\//, "") } });
    const again = liftFile(new Uint8Array(await readFile(out)), name);
    expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
    const v = await cliKeeping([...all, out], "validate", out);
    expect(v.code).toBe(0);
  }
});

test("upgrade without --guesses skips the memory book (one Appendix F judgement)", async () => {
  const w = await workspace();
  const r = await cliKeeping([memory], "upgrade", memory, "-o", w.outDir);
  expect(r.code).toBe(2);
  expect(r.out + r.err).toMatch(/memory-book\.json: skipped, 1 judgement/);
});

test("the data: avatar is the CHARX's main icon and the PNG's picture", async () => {
  const w = await workspace();
  const charx = await cliKeeping([wpp], "upgrade", wpp, "-o", w.outDir, "--format", "charx", "--guesses", "accept");
  expect(charx.code).toBe(0);
  const again = liftFile(new Uint8Array(await readFile(join(w.outDir, "character-wpp.v4+v31.charx"))), "character-wpp.v4+v31.charx");
  expect(again.source.payloads.map((p) => p.location)).toEqual(["charx-file:card_v4.json", "charx-file:card.json"]);
  expect(again.binaries.assets["embeded://assets/icon/images/main.png"]).toEqual(PNG);
  expect((again.doc.data as JsonObject).assets).toEqual([{ type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" }]);
  const png = await cliKeeping([wpp], "upgrade", wpp, "-o", w.outDir, "--format", "png", "--guesses", "accept");
  expect(png.code).toBe(0);
  const bytes = new Uint8Array(await readFile(join(w.outDir, "character-wpp.v4+v31.png")));
  expect(isPng(bytes)).toBe(true);
  expect(((liftFile(bytes, "character-wpp.v4+v31.png").doc.data as JsonObject).assets as JsonObject[])[0]).toMatchObject({ type: "icon", name: "main", uri: "ccdefault:" });
});

test("a remote avatar: the report says it wasn't downloaded, and the output keeps its address", async () => {
  const w = await workspace();
  const boostyle = fixture("character-boostyle.json");
  const report = join(w.outDir, "report.json");
  const r = await cliKeeping([boostyle], "upgrade", boostyle, "-o", w.outDir, "--report", report);
  expect(r.code).toBe(0);
  expect(await readFile(report, "utf8")).toContain("The character's picture (https://example.invalid/ash.png) was not downloaded (ccedit makes no network requests)");
  const doc = JSON.parse(await readFile(join(w.outDir, "character-boostyle.v4.json"), "utf8")) as JsonObject;
  expect((((doc.data as JsonObject).extensions as JsonObject).agnai as JsonObject).avatar).toBe("https://example.invalid/ash.png");
});
```

- [ ] **Step 3: run them; they fail.** `npx vitest run packages/core/test/agnai.test.ts packages/cli/test/agnai.test.ts` → 2 files failed:
  - the core file doesn't load (`Cannot find module '../src/lift/agnai.ts'`);
  - the 5 CLI tests fail, because `inspect` and `upgrade` reach Task 0's `notYet` (exit 1) where they expect exit 0 or 2.

- [ ] **Step 4: implement.** Create `packages/core/src/lift/agnai.ts` with exactly:

```ts
import { clone, deepEqual, isObject, own, type Json, type JsonObject } from "../json.ts";
import type { Binaries } from "../model.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { languageTag } from "../text.ts";
import { assetFolder } from "../assets.ts";

/** Agnai's own files (phase 7 §3), read as Agnai's Tavern export reads them (agnai common/characters.ts toTavern
 * and formatCharacter, common/memory.ts nativeToCharacterBook). Fields with no card home go to extensions.agnai. */

/** Native character fields with a V3 card field of their own. */
const CHARACTER_FIELDS: Readonly<Record<string, string>> = {
  name: "name", description: "creator_notes", greeting: "first_mes", alternateGreetings: "alternate_greetings",
  scenario: "scenario", sampleChat: "mes_example", appearance: "appearance", tags: "tags", creator: "creator",
  characterVersion: "character_version", systemPrompt: "system_prompt", postHistoryInstructions: "post_history_instructions",
};
/** Native character fields read by hand below (persona, culture and avatar are also kept in extensions.agnai). */
const CHARACTER_SPECIAL = new Set(["persona", "insert", "characterBook", "culture", "avatar", "extensions"]);

const TEXTGEN_FIELDS: Readonly<Record<string, string>> = {
  char_name: "name", char_greeting: "first_mes", world_scenario: "scenario", char_persona: "description", example_dialogue: "mes_example",
};

const BOOK_FIELDS: Readonly<Record<string, string>> = {
  name: "name", description: "description", scanDepth: "scan_depth", tokenBudget: "token_budget", recursiveScanning: "recursive_scanning",
};
/** Memory entry fields with a V2 entry field (`name` is the comment unless the entry has a comment of its own). */
export const ENTRY_FIELDS: Readonly<Record<string, string>> = {
  entry: "content", keywords: "keys", priority: "priority", weight: "insertion_order", enabled: "enabled", id: "id",
  comment: "comment", secondaryKeys: "secondary_keys", constant: "constant", position: "position", selective: "selective",
};
/** Memory entry fields SillyTavern keeps in a character book entry's extensions, by the names the Appendix F entry
 * step reads. */
export const ENTRY_EXTENSION_NAMES: Readonly<Record<string, string>> = {
  probability: "probability", useProbability: "useProbability", selectiveLogic: "selectiveLogic", excludeRecursion: "exclude_recursion",
};

const PICTURE_EXTS = new Set(["png", "jpg", "webp", "avif", "gif"]);
const DATA_URI = /^data:([^;,]*)((?:;[^;,]*)*);base64,(.*)$/is;

/** Agnai's attributes as [key, values], values that aren't text skipped and counted; null when not an object. */
function attributesOf(persona: JsonObject): { pairs: [string, string[]][]; skipped: number } | null {
  const found = persona.attributes;
  if (!isObject(found)) return null;
  const pairs: [string, string[]][] = [];
  let skipped = 0;
  for (const [key, values] of Object.entries(found)) {
    if (!Array.isArray(values)) {
      skipped += 1;
      continue;
    }
    const kept = values.filter((v): v is string => typeof v === "string");
    skipped += values.length - kept.length;
    pairs.push([key, kept]);
  }
  return { pairs, skipped };
}

/** The persona as Agnai's formatCharacter gives it to the model, and the attribute values skipped; text null for a
 * persona whose kind or attributes can't be read. */
export function personaText(name: string, persona: Json | undefined): { text: string | null; skipped: number } {
  if (!isObject(persona)) return { text: null, skipped: 0 };
  if (persona.kind === "text") {
    if (!isObject(persona.attributes)) return { text: null, skipped: 0 };
    const list = persona.attributes.text;
    const first = Array.isArray(list) && list.length ? list[0] : "";
    return { text: typeof first === "string" ? first : "", skipped: 0 };
  }
  const read = attributesOf(persona);
  if (!read) return { text: null, skipped: 0 };
  const { pairs, skipped } = read;
  const quoted = (values: string[]) => values.map((v) => `"${v}"`);
  switch (persona.kind) {
    case "wpp":
      return { text: [`[character("${name}") {`, pairs.map(([k, v]) => `${k}(${quoted(v).join(" + ")})`).join("\n"), "}]"].join("\n"), skipped };
    case "sbf":
      return { text: `[ character: "${name}"; ${pairs.map(([k, v]) => `${k}: ${quoted(v).join(", ")}`).join("; ")} ]`, skipped };
    case "boostyle":
      return { text: [name, ...pairs.flatMap(([, v]) => v)].join(" + "), skipped };
    case "attributes":
      return { text: `Name: ${name}\n${pairs.map(([k, v]) => `${k}: ${v.join(", ")}`).join("\n")}`, skipped };
    default:
      return { text: null, skipped };
  }
}

/** extensions.agnai of `holder` (created), merging an `agnai` object the source's own extensions already had. */
function agnaiOf(holder: JsonObject): JsonObject {
  const ext = holder.extensions as JsonObject;
  if (!isObject(ext.agnai)) ext.agnai = {};
  return ext.agnai as JsonObject;
}

/** Put `value` at extensions.agnai[key]; a different value the source's extensions.agnai held there is kept. */
function putAgnai(holder: JsonObject, key: string, value: Json): void {
  const agnai = agnaiOf(holder);
  if (Object.hasOwn(agnai, key) && !deepEqual(agnai[key], value)) keepOriginal(holder, pointer("extensions", "agnai", key), agnai[key]!);
  own(agnai, key, clone(value));
}

/** The holder's own extensions object copied in, with a non-object extensions.agnai kept aside (it's ours to fill). */
function startExtensions(holder: JsonObject, from: Json | undefined, at: string, rec: Recorder, step: string): void {
  holder.extensions = isObject(from) ? clone(from) : {};
  const ext = holder.extensions as JsonObject;
  if (Object.hasOwn(ext, "agnai") && !isObject(ext.agnai)) {
    keepOriginal(holder, "/extensions/agnai", ext.agnai!);
    rec.add({ step, kind: "loss", path: `${at}/extensions/agnai`, before: ext.agnai!, after: undefined, specRef: "phase 7 §3",
      message: "extensions.agnai wasn't an object; Agnai's fields go there, so the old value is kept in extensions.ccedit.original." });
    delete ext.agnai;
  }
}

/** A memory book as the V2 lorebook Agnai's nativeToCharacterBook writes. `at` is the book's V4 pointer. */
function memoryBook(src: JsonObject, rec: Recorder, at: string, step: string): JsonObject {
  const book: JsonObject = {};
  const ownExt = src.extensions;
  startExtensions(book, ownExt, at, rec, step);
  if (ownExt !== undefined && !isObject(ownExt)) putAgnai(book, "extensions", ownExt);
  for (const [k, v] of Object.entries(src)) {
    if (k === "extensions") continue;
    if (Object.hasOwn(BOOK_FIELDS, k)) own(book, BOOK_FIELDS[k]!, clone(v));
    else if (k === "entries" && Array.isArray(v)) {
      book.entries = v.map((e, i) => (isObject(e) ? memoryEntry(e, rec, `${at}/entries/${i}`, step) : clone(e)));
    } else putAgnai(book, k, v);
  }
  if (!Array.isArray(book.entries)) book.entries = [];
  return book;
}

/** One memory entry as nativeToCharacterBook writes it, SillyTavern's own fields in its extensions. */
function memoryEntry(src: JsonObject, rec: Recorder, at: string, step: string): JsonObject {
  const row: JsonObject = {};
  const ownExt = src.extensions;
  startExtensions(row, ownExt, at, rec, step);
  if (ownExt !== undefined && !isObject(ownExt)) putAgnai(row, "extensions", ownExt);
  const ext = row.extensions as JsonObject;
  const hasComment = Object.hasOwn(src, "comment");
  for (const [k, v] of Object.entries(src)) {
    if (k === "extensions") continue;
    if (k === "name") own(row, hasComment ? "name" : "comment", clone(v));
    else if (Object.hasOwn(ENTRY_FIELDS, k)) own(row, ENTRY_FIELDS[k]!, clone(v));
    else if (Object.hasOwn(ENTRY_EXTENSION_NAMES, k)) {
      const name = ENTRY_EXTENSION_NAMES[k]!;
      if (Object.hasOwn(ext, name) && !deepEqual(ext[name], v)) keepOriginal(row, pointer("extensions", name), ext[name]!);
      own(ext, name, clone(v));
    } else putAgnai(row, k, v);
  }
  return row;
}

/** Agnai's avatar: a base64 data: picture becomes the main icon (embedded by embedDataAvatar); anything else is
 * never fetched and is kept in extensions.agnai.avatar. */
function readAvatar(data: JsonObject, avatar: Json, rec: Recorder): void {
  const text = typeof avatar === "string" ? avatar.trim() : "";
  const m = DATA_URI.exec(text);
  if (m) {
    let ok = true;
    try {
      Uint8Array.fromBase64(m[3]!.replace(/\s+/g, ""));
    } catch {
      ok = false;
    }
    if (ok) {
      const sub = (m[1]!.split("/")[1] ?? "").toLowerCase();
      const ext = sub === "jpeg" ? "jpg" : PICTURE_EXTS.has(sub) ? sub : "unknown";
      data.assets = [{ type: "icon", uri: text, name: "main", ext }];
      return;
    }
    putAgnai(data, "avatar", avatar);
    rec.add({ step: "agnai-character", kind: "info", path: "/data/extensions/agnai/avatar", before: undefined, after: undefined, specRef: "phase 7 §3",
      message: "The character's picture is a data: URI that isn't valid base64, so it isn't the card's icon; it is kept in extensions.agnai.avatar." });
    return;
  }
  putAgnai(data, "avatar", avatar);
  if (text === "") return;
  rec.add({ step: "agnai-character", kind: "info", path: "/data/extensions/agnai/avatar", before: undefined, after: undefined, specRef: "phase 7 §3",
    message: `The character's picture (${text.slice(0, 200)}) was not downloaded (ccedit makes no network requests); its address is kept in extensions.agnai.avatar.` });
}

/** The character's own extensions merge into the card's, as Agnai's Tavern export writes them, so other apps' data
 * keeps working. A key this step wrote itself (agnai, depth_prompt from insert) keeps the step's value; the clashing
 * original is kept in extensions.agnai.extensions with an info change. */
function mergeOwnExtensions(data: JsonObject, from: JsonObject, rec: Recorder): void {
  const ext = data.extensions as JsonObject;
  const clashed: string[] = [];
  for (const [k, v] of Object.entries(from)) {
    if (!Object.hasOwn(ext, k)) {
      own(ext, k, clone(v));
      continue;
    }
    const agnai = agnaiOf(data);
    if (!isObject(agnai.extensions)) agnai.extensions = {};
    own(agnai.extensions as JsonObject, k, clone(v));
    clashed.push(k);
  }
  for (const k of clashed) {
    rec.add({ step: "agnai-character", kind: "info", path: pointer("data", "extensions", k), before: undefined, after: undefined, specRef: "phase 7 §3",
      message: `The character's own extensions.${k} clashes with the value read from Agnai's fields; that value is used, and the original is kept in extensions.agnai.extensions.${k}.` });
  }
}

/** An Agnai native character as the V3 card Agnai's Tavern export writes (phase 7 §3). */
export function agnaiCharacterAsV3(json: JsonObject, rec: Recorder): JsonObject {
  rec.add({ step: "agnai-character", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "phase 7 §3",
    message: "Read as an Agnai character" });
  const data: JsonObject = {};
  data.extensions = {};
  const kept: string[] = [];
  for (const [k, v] of Object.entries(json)) {
    if (Object.hasOwn(CHARACTER_FIELDS, k)) own(data, CHARACTER_FIELDS[k]!, clone(v));
    else if (!CHARACTER_SPECIAL.has(k)) {
      putAgnai(data, k, v);
      kept.push(k);
    }
  }
  const ext = data.extensions as JsonObject;
  const name = typeof json.name === "string" ? json.name : "";
  if (Object.hasOwn(json, "persona")) {
    const persona = json.persona!;
    putAgnai(data, "persona", persona);
    if (persona !== null) {
      const { text, skipped } = personaText(name, persona);
      if (text === null) {
        data.description = "";
        const kind = isObject(persona) && typeof persona.kind === "string" ? ` (kind ${JSON.stringify(persona.kind)})` : "";
        rec.add({ step: "agnai-character", kind: "loss", path: "/data/description", before: persona, after: "", specRef: "phase 7 §3",
          message: `The character's persona is in a form ccedit can't read${kind}, so the description is empty; the persona is kept in extensions.agnai.persona.` });
      } else data.description = text;
      if (skipped) {
        rec.add({ step: "agnai-character", kind: "info", path: "/data/description", before: undefined, after: undefined, specRef: "phase 7 §3",
          message: `${skipped} persona attribute ${skipped === 1 ? "value wasn't" : "values weren't"} a list of text and ${skipped === 1 ? "is" : "are"} not in the description, as in Agnai; the persona is kept in extensions.agnai.persona.` });
      }
    }
  }
  if (Object.hasOwn(json, "insert")) {
    if (isObject(json.insert)) own(ext, "depth_prompt", clone(json.insert));
    else {
      putAgnai(data, "insert", json.insert!);
      kept.push("insert");
    }
  }
  if (Object.hasOwn(json, "characterBook")) {
    const book = json.characterBook!;
    data.character_book = isObject(book) ? memoryBook(book, rec, "/data/character_book", "agnai-character") : clone(book);
  }
  if (Object.hasOwn(json, "culture")) {
    const culture = json.culture!;
    putAgnai(data, "culture", culture);
    const tag = typeof culture === "string" ? languageTag(culture) : null;
    if (tag) data.language = tag;
    else if (culture !== null && culture !== "") {
      rec.add({ step: "agnai-character", kind: "info", path: "/data/extensions/agnai/culture", before: undefined, after: undefined, specRef: "phase 7 §3",
        message: `The character's culture ${JSON.stringify(culture)} isn't a language tag, so it isn't the card's language; it is kept in extensions.agnai.culture.` });
    }
  }
  if (Object.hasOwn(json, "avatar")) readAvatar(data, json.avatar!, rec);
  if (Object.hasOwn(json, "extensions")) {
    const own0 = json.extensions!;
    if (isObject(own0)) mergeOwnExtensions(data, own0, rec);
    else {
      putAgnai(data, "extensions", own0);
      kept.push("extensions");
    }
  }
  if (kept.length) {
    rec.add({ step: "agnai-character", kind: "info", path: "/data/extensions/agnai", before: undefined, after: undefined, specRef: "phase 7 §3",
      message: `Agnai's fields with no card equivalent are kept in extensions.agnai: ${kept.join(", ")}.` });
  }
  return { spec: "chara_card_v3", spec_version: "3.0", data };
}

/** Agnai's textgen character (the oobabooga form) as a V3 card (phase 7 §3). */
export function agnaiTextgenAsV3(json: JsonObject, rec: Recorder): JsonObject {
  rec.add({ step: "agnai-textgen", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "phase 7 §3",
    message: "Read as an Agnai textgen character" });
  const data: JsonObject = { extensions: {} };
  const kept: string[] = [];
  for (const [k, v] of Object.entries(json)) {
    if (Object.hasOwn(TEXTGEN_FIELDS, k)) own(data, TEXTGEN_FIELDS[k]!, clone(v));
    else {
      putAgnai(data, k, v);
      kept.push(k);
    }
  }
  if (kept.length) {
    rec.add({ step: "agnai-textgen", kind: "info", path: "/data/extensions/agnai", before: undefined, after: undefined, specRef: "phase 7 §3",
      message: `The textgen file's fields with no card equivalent are kept in extensions.agnai: ${kept.join(", ")}.` });
  }
  return { spec: "chara_card_v3", spec_version: "3.0", data };
}

/** An Agnai memory book as the bare V2 lorebook nativeToCharacterBook writes (phase 7 §3). */
export function agnaiMemoryAsV2(json: JsonObject, rec: Recorder): JsonObject {
  rec.add({ step: "agnai-memory", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "phase 7 §3",
    message: "Read as an Agnai memory book" });
  return memoryBook(json, rec, "/data", "agnai-memory");
}

/** After the lift of an Agnai character: its data: icon becomes an embedded file (phase 7 §3, "Picture"). */
export function embedDataAvatar(doc: JsonObject, binaries: Binaries, rec: Recorder): void {
  const data = doc.data;
  if (!isObject(data) || !Array.isArray(data.assets)) return;
  data.assets.forEach((asset, i) => {
    if (!isObject(asset) || asset.type !== "icon" || asset.name !== "main" || typeof asset.uri !== "string") return;
    const m = DATA_URI.exec(asset.uri);
    if (!m) return;
    const ext = typeof asset.ext === "string" ? asset.ext : "unknown";
    let uri = `embeded://assets/icon/${assetFolder(ext)}/main.${ext}`;
    for (let n = 2; Object.hasOwn(binaries.assets, uri); n++) uri = `embeded://assets/icon/${assetFolder(ext)}/main-${n}.${ext}`;
    binaries.assets[uri] = Uint8Array.fromBase64(m[3]!.replace(/\s+/g, ""));
    asset.uri = uri;
    rec.add({ step: "agnai-character", kind: "mechanical", path: pointer("data", "assets", i, "uri"), before: "data:…", after: uri, specRef: "phase 7 §3",
      message: "The character's data: picture is now an embedded file, the card's main icon." });
  });
}
```

In `packages/core/src/lift/lift.ts`, the three Agnai entries replace their `notYet` lines:

```diff
--- a/packages/core/src/lift/lift.ts
+++ b/packages/core/src/lift/lift.ts
@@ -10,6 +10,7 @@ import { keepTopLevel, readV4, v1AsV3, v3AsV4 } from "./card.ts";
 import { tidyOwnNamespaces } from "./namespace.ts";
 import { restoreKeptV4 } from "./kept-v4.ts";
 import { worldInfoAsV2 } from "./world-info.ts";
+import { agnaiCharacterAsV3, agnaiMemoryAsV2, agnaiTextgenAsV3 } from "./agnai.ts";
 
 export interface LiftOptions {
   /** Apply the Appendix F readings (SillyTavern and RisuAI settings) as judgements. Default true. */
@@ -39,9 +40,9 @@ const notYet = (form: SourceForm): FirstStep => () => {
 const FIRST_STEPS: Record<Exclude<SourceForm, ReadDirectly>, FirstStep> = {
   // World Info is first read as the V2 lorebook SillyTavern would make of it.
   "st-world-info": (json, rec, options) => ({ read: worldInfoAsV2(json, rec, options.fileName), form: "lorebook-v2" }),
-  "agnai-character": notYet("agnai-character"),
-  "agnai-textgen": notYet("agnai-textgen"),
-  "agnai-memory": notYet("agnai-memory"),
+  "agnai-character": (json, rec) => ({ read: agnaiCharacterAsV3(json, rec), form: "v3" }),
+  "agnai-textgen": (json, rec) => ({ read: agnaiTextgenAsV3(json, rec), form: "v3" }),
+  "agnai-memory": (json, rec) => ({ read: agnaiMemoryAsV2(json, rec), form: "lorebook-v2" }),
   "risu-lorebook": notYet("risu-lorebook"),
   "risu-module": notYet("risu-module"),
   "voxta-character": notYet("voxta-character"),
```

In `packages/core/src/lift/file.ts`, the data: icon is embedded after the PNG-chunk assets and before the report is put together:

```diff
--- a/packages/core/src/lift/file.ts
+++ b/packages/core/src/lift/file.ts
@@ -8,6 +8,7 @@ import { unpackItems, type ItemRef, type Payload, type UnpackOptions, type Unpac
 import { ReadError } from "../errors.ts";
 import { assetFolder, safePath } from "../assets.ts";
 import { liftJson, type LiftOptions, type LiftResult } from "./lift.ts";
+import { embedDataAvatar } from "./agnai.ts";
 
 export interface PayloadSummary {
   location: string;
@@ -109,6 +110,7 @@ function liftUnpacked(unpacked: Unpacked, bytes: Uint8Array, fileName: string, o
     });
     doc = { ...doc, data: { ...data, assets } };
   }
+  if (lifted.report.form === "agnai-character") embedDataAvatar(doc, binaries, extra);
   const report: UpgradeReport = { ...lifted.report, changes: [...lifted.report.changes, ...extra.changes] };
   return {
     ...lifted,
```

- [ ] **Step 5: green.** `npx vitest run packages/core/test/agnai.test.ts packages/cli/test/agnai.test.ts` → 2 files, 59 tests passed (core 54, CLI 5). Run the core file three times, since its properties draw new values each run. `npx vitest run packages/core/test/purity.test.ts packages/core/test/forms.test.ts` → passed (purity now covers `lift/agnai.ts`). `pnpm typecheck` → exit 0. `pnpm test` → 126 files, 1809 passed, 8 skipped.

- [ ] **Step 6: the CLI by hand.** `pnpm build && node packages/cli/dist/main.js inspect fixtures/apps/agnai/character-wpp.json fixtures/apps/agnai/memory-book.json` → exit 0 and:

```
fixtures/apps/agnai/character-wpp.json
  container  json; payloads: json-file (chosen)
  form       agnai-character
  name       Ash
  upgrade    13 mechanicals, 1 judgement, 0 losses, 1 info
fixtures/apps/agnai/memory-book.json
  container  json; payloads: json-file (chosen)
  form       agnai-memory
  name       Lantern Shrine
  upgrade    10 mechanicals, 1 judgement, 0 losses, 0 infos
```

- [ ] **Step 7: commit.**

```bash
git add packages/core/src/lift/agnai.ts packages/core/src/lift/lift.ts packages/core/src/lift/file.ts fixtures/apps/agnai \
  packages/core/test/agnai.test.ts packages/cli/test/agnai.test.ts
git commit -m "Core: Agnai native characters, textgen JSON and memory books"
```

### Task 2: Core: RPack, `.risum` / module CHARX, RisuAI lorebook and module steps

**Goal:** A RisuAI lorebook file, a JSON module, a `.risum` and a module CHARX each lift to a V4 lorebook through one first step (`risu-lorebook` / `risu-module`) that writes the V2 book RisuAI's own V3 export would, so the existing lift takes over; RPack is decoded with chatbot's clean-room table, and a card CHARX holding a `module.risum` imports as a card exactly as before, with a note.

**Files:**
- Create: `packages/core/src/container/rpack-table.json` (copied byte for byte), `packages/core/src/container/rpack-table.md`, `packages/core/src/container/rpack.ts`, `packages/core/src/container/risum.ts`, `packages/core/src/lift/risu-lorebook.ts`, `packages/core/src/lift/risu-module.ts`, `fixtures/apps/risu/saltmarsh-lore.json`, `fixtures/apps/risu/harbour-rules.json`, `fixtures/apps/risu/tidewatch.risum` and `fixtures/apps/risu/tidewatch.module.charx` (both generated)
- Modify: `packages/core/src/container/unpack.ts` (`.risum` and module CHARX; the card-CHARX note), `packages/core/src/lift/file.ts` (payload name), `packages/core/src/lift/lift.ts` (the two `FIRST_STEPS` entries), `packages/core/src/errors.ts` (`"damaged"`), `packages/core/src/index.ts` (exports), `packages/core/tsconfig.json` (the JSON table in the build), `packages/workspace/src/types.ts` and `packages/cli/src/commands/convert.ts` (container `"risum"`), `packages/cli/src/inputs.ts` (`.risum` in a directory walk)
- Test: `packages/core/test/rpack.test.ts`, `packages/core/test/risum.test.ts`, `packages/core/test/risu-lift.test.ts`, `packages/cli/test/risu.test.ts`; helpers `packages/core/test/helpers/risum.ts` (`writeRisum`) and `packages/core/test/helpers/risu-fixtures.ts` (the binary fixtures' generator)

**Acceptance Criteria:**
- [ ] `packages/core/src/container/rpack-table.json` has SHA-256 `95420315f65716b6d59ae94feede15776a6a57ac726507598f434635cc263c9c` (chatbot's `companion/risu/rpack_table.json`, unchanged); `rpack-table.md` beside it records the clean-room origin (chatbot `docs/reports/2026-10-29-rpack-cleanroom/`) and the GPL-3.0-or-later release of that file only.
- [ ] `rpackEncode` / `rpackDecode` substitute each byte through the table; `rpackDecode(rpackEncode(x))` and `rpackEncode(rpackDecode(x))` are `x` for any bytes.
- [ ] `isRisum(bytes)` is `bytes[0] === 111 && bytes[1] === 0`. `readRisum(bytes)` returns `{type: "risuModule", module}` read as JSON (key order irrelevant), each file paired by position with `module.assets` and inlined as `[name, "data:<mediaType(ext)>;base64,…", ext, …]`; listed assets without a file keep their rows.
- [ ] Every damaged `.risum` (short header, version ≠ 0, length past the end, JSON part not UTF-8 / not JSON / not `risuModule` / `module` not an object, no end mark, a mark other than 0/1, a cut length or file, more files than listed assets, a file whose listed asset isn't a row, bytes after the end mark), a zip that isn't one, a zip without `module.risum`, a zip with `card.json` and a module CHARX whose `module.risum` is damaged is `ReadError("damaged", "That RisuAI module is damaged.")`; a module CHARX past `maxExpanded` is `ReadError("too-large")`.
- [ ] `unpack`: a `.risum` (first byte 111) → container `"risum"`, payload `{kind: "risum"}`; a zip with `module.risum` at any depth (case-insensitive) and no `card_v4.json`/`card.json` → container `"charx"`, payload `{kind: "risum", path}`, other members a `loss` note; a card CHARX holding a `module.risum` reads exactly as before (the file kept as `embeded://module.risum`) plus the `info` note "This card carries a RisuAI module; import the .risum on its own to edit its lorebook."; a JSON module stays `json-file`. `liftFile` names the payloads `risum` / `risum:<path>`.
- [ ] The lorebook file maps per §4: `key`/`secondkey` comma strings → `keys`/`secondary_keys`; `content`; `comment`; `alwaysActive` or mode `constant` → `constant`; `insertorder` → `insertion_order`; `selective`; `useRegex` → `use_regex` (absent → `false`); `extentions.*` kept by name, `extentions.risu_case_sensitive` → `case_sensitive`; `activationPercent` → `extensions.risu_activationPercent`; `mode` → `extensions.risu_mode`; folder entries kept, they and their members carrying the folder's name in `extensions.risu_folder` (one `info` change); a child's `id` in `extensions.risu_child_of`, its duplicate id renamed by `lorebook.ids` (recorded); `loreCache` dropped (`info`); every other entry key kept in the entry's `extensions` under its own name; `enabled: true`. The book is named after the file; the file's other fields go to `extensions.risuai`.
- [ ] The module maps `name`, `description`, `lorebook` (entries as above); every other module key goes to `extensions.risuai` (with `type`), one `info` change listing those kept but not used, and one `info` change with the count and total size of the asset files kept as data URIs.
- [ ] Wrong-typed values are read as absent, a `loss` change each, the value kept under `extensions.ccedit.original` (entry or book); a property test shows every key of an entry and of a module reaching the V4 book, an `extensions` entry or a recorded change.
- [ ] Each step records one `mechanical` change first: "Read as a RisuAI lorebook" / "Read as a RisuAI module" (steps `risu-lorebook` / `risu-module`, path `/data`). All four fixtures lift to valid V4 lorebooks with no judgements, and the output re-reads with nothing but `info` changes.
- [ ] CLI: `inspect` shows the form and container of each fixture; `upgrade` writes `<base>.v4.json` that validates and re-reads clean; a damaged `.risum` fails with RisuAI's message and the batch goes on; a directory walk picks up `.risum`; `--format folder` records container `json` and `pack` writes it back. All through `cliKeeping`.

**Verify:** `npx vitest run packages/core/test/rpack.test.ts packages/core/test/risum.test.ts packages/core/test/risu-lift.test.ts packages/cli/test/risu.test.ts` → 4 files, 78 tests passed (where `/home/ramccor/repos/chatbot` is absent: 76 passed and the two "real RisuAI exports" tests skipped); `pnpm typecheck` → exit 0; `pnpm test` → all passed (the purity test gains one test per new `src` file); `pnpm build:web && pnpm build:offline` → both build (the JSON table bundles).

**Steps:**

- [ ] **Step 1: copy the RPack table and write its note.** Copy, never edit, and check the hash:

```bash
cp /home/ramccor/repos/chatbot/companion/risu/rpack_table.json packages/core/src/container/rpack-table.json
sha256sum packages/core/src/container/rpack-table.json
# → 95420315f65716b6d59ae94feede15776a6a57ac726507598f434635cc263c9c
```

`packages/core/src/container/rpack-table.md` — Create with exactly:

```markdown
# rpack-table.json: origin and licence

`rpack-table.json` is the byte table of RPack, the byte substitution RisuAI uses in its module files (`.risum`):
`{"encode": [256], "decode": [256]}`, each list a permutation of 0–255 and the other's inverse.

- **Origin.** Copied byte for byte from the chatbot project's `companion/risu/rpack_table.json`
  (SHA-256 `95420315f65716b6d59ae94feede15776a6a57ac726507598f434635cc263c9c`). That table was derived clean-room on
  2026-10-29 by an agent that never saw RisuAI's source code, its `rpack` map or its JavaScript: it ran the RisuAI app
  as an ordinary user, exported modules holding known bytes and read the table off the exports. The record of that
  work (provenance statement, derivation script, inputs, exports and checksums) is chatbot's
  `docs/reports/2026-10-29-rpack-cleanroom/`.
- **Licence.** The chatbot project's owner releases this one data file into ccedit under GPL-3.0-or-later (decision
  of 2026-11-23, phase 7 spec §1). The rest of chatbot stays proprietary; nothing else was taken from it.
- **Not RisuAI's.** This is not RisuAI's own map, and no RisuAI code is used. Don't replace it with RisuAI's file.
- **Don't edit it.** `rpack.ts` checks on first use that the two lists are inverse permutations; the tests pin the
  SHA-256 above.
```

In `packages/core/tsconfig.json`, include the table in the build (tsc then copies it to `dist/container/`):

```diff
diff --git a/packages/core/tsconfig.json b/packages/core/tsconfig.json
index d6752c3..6a0a79e 100644
--- a/packages/core/tsconfig.json
+++ b/packages/core/tsconfig.json
@@ -1,5 +1,5 @@
 {
   "extends": "../../tsconfig.base.json",
   "compilerOptions": { "rootDir": "src", "outDir": "dist", "lib": ["esnext", "dom"], "types": [] },
-  "include": ["src"]
+  "include": ["src", "src/container/rpack-table.json"]
 }
```

- [ ] **Step 2: failing RPack tests.** `packages/core/test/rpack.test.ts` — Create with exactly:

```ts
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import fc from "fast-check";
import { rpackDecode, rpackEncode } from "../src/container/rpack.ts";

const tableFile = new URL("../src/container/rpack-table.json", import.meta.url);
const table = JSON.parse(readFileSync(tableFile, "utf8")) as { encode: number[]; decode: number[] };
const all = Uint8Array.from({ length: 256 }, (_, i) => i);

describe("the RPack table", () => {
  test("is chatbot's clean-room table, byte for byte", () => {
    expect(createHash("sha256").update(readFileSync(tableFile)).digest("hex")).toBe("95420315f65716b6d59ae94feede15776a6a57ac726507598f434635cc263c9c");
  });
  test("is two inverse permutations of 0-255", () => {
    expect(Object.keys(table)).toEqual(["encode", "decode"]);
    expect([...table.encode].sort((a, b) => a - b)).toEqual([...all]);
    expect(table.encode.every((e, n) => table.decode[e] === n)).toBe(true);
  });
  test("has a provenance note beside it", () => {
    const note = readFileSync(new URL("../src/container/rpack-table.md", import.meta.url), "utf8");
    expect(note).toContain("docs/reports/2026-10-29-rpack-cleanroom/");
    expect(note).toContain("GPL-3.0-or-later");
  });
});

describe("rpackEncode / rpackDecode", () => {
  test("each byte goes through the table", () => {
    expect([...rpackEncode(all)]).toEqual(table.encode);
    expect([...rpackDecode(all)]).toEqual(table.decode);
    expect(rpackEncode(new Uint8Array())).toEqual(new Uint8Array());
  });
  test("decode undoes encode, and encode undoes decode", () => {
    fc.assert(fc.property(fc.uint8Array({ maxLength: 512 }), (bytes) => {
      expect(rpackDecode(rpackEncode(bytes))).toEqual(bytes);
      expect(rpackEncode(rpackDecode(bytes))).toEqual(bytes);
    }));
  });
  test("a subarray is read from its own offset; the input is not changed", () => {
    const backing = Uint8Array.from([9, 8, 7, 6, 5]);
    const part = backing.subarray(1, 4);
    expect([...rpackDecode(part)]).toEqual([8, 7, 6].map((b) => table.decode[b]));
    expect([...backing]).toEqual([9, 8, 7, 6, 5]);
  });
});
```

Run `npx vitest run packages/core/test/rpack.test.ts` → FAIL: `Error: Cannot find module '../src/container/rpack.ts'`.

- [ ] **Step 3: RPack.** `packages/core/src/container/rpack.ts` — Create with exactly:

```ts
/**
 * RPack: the byte substitution RisuAI's module files use (phase 7 §2.2). Each byte is replaced through one 256-entry
 * table; decoding uses its inverse. The table is `rpack-table.json`, derived clean-room and released into ccedit
 * (see `rpack-table.md`); never RisuAI's own map or code.
 */
import table from "./rpack-table.json" with { type: "json" };

let tables: { encode: Uint8Array; decode: Uint8Array } | undefined;

/** The two tables, checked once: 256 bytes each, and each the other's inverse. */
function rpackTables(): { encode: Uint8Array; decode: Uint8Array } {
  if (tables) return tables;
  const raw = table as { encode: unknown; decode: unknown };
  const bytes = (v: unknown): Uint8Array | undefined =>
    Array.isArray(v) && v.length === 256 && v.every((n) => Number.isInteger(n) && n >= 0 && n <= 255) ? Uint8Array.from(v as number[]) : undefined;
  const encode = bytes(raw.encode);
  const decode = bytes(raw.decode);
  if (!encode || !decode || !encode.every((e, n) => decode[e] === n)) throw new Error("container/rpack-table.json is damaged");
  tables = { encode, decode };
  return tables;
}

const substitute = (bytes: Uint8Array, by: Uint8Array): Uint8Array => {
  const out = new Uint8Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = by[bytes[i]!]!;
  return out;
};

/** RPack-encoded bytes → the plain bytes. */
export function rpackDecode(bytes: Uint8Array): Uint8Array {
  return substitute(bytes, rpackTables().decode);
}

/** Plain bytes → RPack-encoded (tests and fixtures; ccedit never writes a module). */
export function rpackEncode(bytes: Uint8Array): Uint8Array {
  return substitute(bytes, rpackTables().encode);
}
```

Run `npx vitest run packages/core/test/rpack.test.ts` → 6 tests passed.

- [ ] **Step 4: the fixtures.** The test helper that writes a `.risum` as RisuAI does, and the generator of the two binary fixtures (run from the repository root; zip times are fixed, so the bytes are the same every run):

`packages/core/test/helpers/risum.ts` — Create with exactly:

```ts
import { rpackEncode } from "../../src/container/rpack.ts";

const u32le = (n: number): Uint8Array => {
  const out = new Uint8Array(4);
  new DataView(out.buffer).setUint32(0, n, true);
  return out;
};

/** A `.risum` as RisuAI writes one: 111, 0, the length and RPack-encoded JSON `{module, type}` (pretty-printed,
 * `module` first), then each file marked 1 with its length and RPack-encoded bytes, then 0. Each listed asset's uri
 * is left empty, as RisuAI's export leaves it. */
export function writeRisum(module: Record<string, unknown>, files: readonly Uint8Array[] = []): Uint8Array {
  const rows = Array.isArray(module.assets) ? module.assets.map((r) => (Array.isArray(r) && r.length > 2 ? [r[0], "", ...r.slice(2)] : r)) : undefined;
  const json = JSON.stringify({ module: rows ? { ...module, assets: rows } : module, type: "risuModule" }, null, 2);
  const packed = rpackEncode(new TextEncoder().encode(json));
  const parts: Uint8Array[] = [new Uint8Array([111, 0]), u32le(packed.length), packed];
  for (const f of files) parts.push(new Uint8Array([1]), u32le(f.length), rpackEncode(f));
  parts.push(new Uint8Array([0]));
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
```

`packages/core/test/helpers/risu-fixtures.ts` — Create with exactly:

```ts
/**
 * Builds the binary RisuAI fixtures in fixtures/apps/risu/: `tidewatch.risum` (a module with two asset files) and
 * `tidewatch.module.charx` (a module CHARX holding a module.risum). Run `node packages/core/test/helpers/risu-fixtures.ts`
 * after changing it; packages/core/test/risum.test.ts checks the committed files match.
 */
import { writeFileSync } from "node:fs";
import { zipSync } from "fflate";
import { writeRisum } from "./risum.ts";
import { makePng } from "./png.ts";

/** A tiny stand-in for an MP3: an ID3 header and a few bytes. */
export const BELL = new Uint8Array([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0, 0xff, 0xfb, 0x90, 0x44, 0x00]);
export const LAMP = makePng();

export const MODULE = {
  name: "Tidewatch harbour",
  description: "The harbour of Tidewatch, its lamp and its bell.",
  id: "6f1d3c2a-0d6e-4c41-8a7e-2b9f5e1c7d40",
  lorebook: [
    { key: "\uf000folder:1", secondkey: "", comment: "The harbour", content: "", mode: "folder", insertorder: 100, alwaysActive: false, selective: false },
    { key: "lamp, lighthouse", secondkey: "", comment: "The lamp", content: "The lamp turns every nine seconds.", mode: "normal",
      insertorder: 100, alwaysActive: false, selective: false, useRegex: false, extentions: { risu_case_sensitive: false }, folder: "\uf000folder:1", id: "lamp" },
    { key: "bell", secondkey: "", comment: "The bell", content: "The fog bell rings when {{user}} cannot see the quay.", mode: "constant",
      insertorder: 50, alwaysActive: false, selective: false, useRegex: false, activationPercent: 80 },
  ],
  regex: [{ comment: "Bold names", in: "\\*\\*(.+?)\\*\\*", out: "<b>$1</b>", type: "editdisplay", ableFlag: false }],
  trigger: [{ comment: "", type: "start", conditions: [], effect: [] }],
  cjs: "",
  lowLevelAccess: false,
  hideIcon: false,
  namespace: "tidewatch",
  assets: [["lamp.png", "", "png"], ["bell.mp3", "", "mp3"]],
};

/** A smaller module for the module CHARX: one entry, no assets. */
export const CHARX_MODULE = {
  name: "Tidewatch tides",
  description: "When the tide comes in.",
  id: "c3b0e7f4-9a51-4f0a-b1d2-5e8c6a7d9f12",
  lorebook: [{ key: "tide", secondkey: "", comment: "Tides", content: "High tide is at noon.", mode: "normal", insertorder: 100, alwaysActive: false, selective: false }],
  toggles: "",
  mcp: { url: "" },
};

/** The fixture files by name. Zip times are fixed, so the bytes are the same on every run. */
export function buildFixtures(): Record<string, Uint8Array> {
  const mtime = new Date("2026-11-23T00:00:00Z");
  return {
    "tidewatch.risum": writeRisum(MODULE, [LAMP, BELL]),
    "tidewatch.module.charx": zipSync({ "module.risum": [writeRisum(CHARX_MODULE), { mtime }] }, { mtime }),
  };
}

if (import.meta.main) {
  for (const [name, bytes] of Object.entries(buildFixtures())) writeFileSync(new URL(`../../../../fixtures/apps/risu/${name}`, import.meta.url), bytes);
}
```

```bash
mkdir -p fixtures/apps/risu
node packages/core/test/helpers/risu-fixtures.ts
sha256sum fixtures/apps/risu/tidewatch.*
# → cb257406f00959c241766cfe0bec57e2654e23db3c5a615908bb3b0155587bf7  fixtures/apps/risu/tidewatch.module.charx
# → 6e094377dedfb46003271c6b0b6926e761b3ba0ea4b37447f91b6fd22fa3b77c  fixtures/apps/risu/tidewatch.risum
```

The hand-written JSON fixtures (the lorebook has a folder, two members, a child sharing its parent's id, a `loreCache`, a regex key and an unknown key; the module is RisuAI's flat JSON form):

`fixtures/apps/risu/saltmarsh-lore.json` — Create with exactly:

```json
{
  "type": "risu",
  "ver": 1,
  "data": [
    {
      "key": "\uf000folder:1",
      "secondkey": "",
      "comment": "Places",
      "content": "",
      "mode": "folder",
      "insertorder": 100,
      "alwaysActive": false,
      "selective": false
    },
    {
      "key": "harbour, quay",
      "secondkey": "",
      "comment": "Harbour",
      "content": "The harbour silts up every spring; only flat-bottomed boats reach the quay.",
      "mode": "normal",
      "insertorder": 100,
      "alwaysActive": false,
      "selective": false,
      "useRegex": false,
      "extentions": { "risu_case_sensitive": false },
      "folder": "\uf000folder:1",
      "id": "harbour"
    },
    {
      "key": "lighthouse",
      "secondkey": "storm, gale",
      "comment": "Lighthouse",
      "content": "The lighthouse keeper is {{char}}'s aunt.",
      "mode": "multiple",
      "insertorder": 90,
      "alwaysActive": false,
      "selective": true,
      "useRegex": false,
      "extentions": { "risu_case_sensitive": true },
      "folder": "\uf000folder:1",
      "activationPercent": 50,
      "id": "lighthouse"
    },
    {
      "key": "lighthouse",
      "secondkey": "",
      "comment": "Lighthouse at night",
      "content": "At night the lamp turns every nine seconds.",
      "mode": "child",
      "insertorder": 90,
      "alwaysActive": false,
      "selective": false,
      "id": "lighthouse"
    },
    {
      "key": "",
      "secondkey": "",
      "comment": "Tide tables",
      "content": "@@end\nHigh tide is at noon.",
      "mode": "constant",
      "insertorder": 10,
      "alwaysActive": false,
      "selective": false,
      "useRegex": false,
      "loreCache": { "key": "tide", "data": ["High tide is at noon."] }
    },
    {
      "key": "/smuggl(er|ing)/i",
      "secondkey": "",
      "comment": "Smugglers",
      "content": "Nobody in Saltmarsh admits to knowing the smugglers.",
      "mode": "normal",
      "insertorder": 100,
      "alwaysActive": true,
      "selective": false,
      "useRegex": true,
      "bookVersion": 2
    }
  ]
}
```

`fixtures/apps/risu/harbour-rules.json` — Create with exactly:

```json
{
  "type": "risuModule",
  "name": "Harbour rules",
  "description": "House rules for scenes in the harbour.",
  "id": "0b9c2f9e-5b0a-4c39-9a51-7f4c1d2e3a10",
  "lorebook": [
    {
      "key": "toll, toll house",
      "secondkey": "",
      "comment": "Toll house",
      "content": "Every boat pays the toll before it ties up.",
      "mode": "normal",
      "insertorder": 100,
      "alwaysActive": false,
      "selective": false,
      "useRegex": false
    }
  ],
  "regex": [{ "comment": "Quiet asides", "in": "\\(\\((.+?)\\)\\)", "out": "<i>$1</i>", "type": "editdisplay", "ableFlag": false }],
  "trigger": [],
  "lowLevelAccess": false,
  "hideIcon": true,
  "assets": [["harbour-map.png", "", "png"]]
}
```

- [ ] **Step 5: failing container tests.** `packages/core/test/risum.test.ts` — Create with exactly:

```ts
import { describe, expect, test } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { zipSync } from "fflate";
import { isRisum, moduleMember, readRisum, RISUM_DAMAGED } from "../src/container/risum.ts";
import { rpackEncode } from "../src/container/rpack.ts";
import { unpack } from "../src/container/unpack.ts";
import { liftFile } from "../src/lift/file.ts";
import { ReadError } from "../src/errors.ts";
import type { JsonObject } from "../src/json.ts";
import { writeRisum } from "./helpers/risum.ts";
import { BELL, buildFixtures, CHARX_MODULE, LAMP, MODULE } from "./helpers/risu-fixtures.ts";

const fixture = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../../../fixtures/apps/risu/${name}`, import.meta.url)));
const u32le = (n: number): number[] => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
const concat = (...parts: (Uint8Array | number[])[]): Uint8Array => Uint8Array.from(parts.flatMap((p) => [...p]));
/** A .risum whose JSON part is `text`, RPack-encoded, followed by `rest` (raw bytes: marks, lengths, files). */
const risumOf = (text: string, rest: number[] = [0]): Uint8Array => {
  const packed = rpackEncode(new TextEncoder().encode(text));
  return concat([111, 0], u32le(packed.length), packed, rest);
};
const damaged = (bytes: Uint8Array) => {
  let error: unknown;
  try {
    readRisum(bytes);
  } catch (e) {
    error = e;
  }
  expect(error).toBeInstanceOf(ReadError);
  expect(error).toMatchObject({ code: "damaged", message: RISUM_DAMAGED });
};
const dataUri = (type: string, bytes: Uint8Array) => `data:${type};base64,${bytes.toBase64()}`;

describe("isRisum", () => {
  test("the first bytes 111, 0", () => {
    expect(isRisum(Uint8Array.from([111, 0, 5]))).toBe(true);
    expect(isRisum(Uint8Array.from([111, 1]))).toBe(false);
    expect(isRisum(new TextEncoder().encode('{"type":"risuModule"}'))).toBe(false);
    expect(isRisum(new Uint8Array())).toBe(false);
  });
});

describe("readRisum", () => {
  test("the fixture: the module, each listed asset's file inlined as a data URI", () => {
    const json = readRisum(fixture("tidewatch.risum"));
    expect(json.type).toBe("risuModule");
    expect(json.module).toEqual({
      ...MODULE,
      assets: [["lamp.png", dataUri("image/png", LAMP), "png"], ["bell.mp3", dataUri("audio/mpeg", BELL), "mp3"]],
    });
  });
  test("read as JSON, never by key order: type before module reads the same", () => {
    const text = JSON.stringify({ type: "risuModule", module: { name: "M", assets: [["a.png", "", "png"]] } });
    const packedFile = rpackEncode(LAMP);
    const bytes = risumOf(text, [1, ...u32le(packedFile.length), ...packedFile, 0]);
    expect(readRisum(bytes)).toEqual({ type: "risuModule", module: { name: "M", assets: [["a.png", dataUri("image/png", LAMP), "png"]] } });
  });
  test("fewer files than listed assets: the rest keep their rows; an unknown extension is octet-stream", () => {
    const bytes = writeRisum({ name: "M", assets: [["a.bin", "", "zzz"], ["b.png", "", "png"]] }, [Uint8Array.from([1, 2, 3])]);
    expect((readRisum(bytes).module as JsonObject).assets).toEqual([["a.bin", "data:application/octet-stream;base64,AQID", "zzz"], ["b.png", "", "png"]]);
  });
  test("no assets list and no files: the module as it came", () => {
    expect(readRisum(writeRisum({ name: "M" }))).toEqual({ module: { name: "M" }, type: "risuModule" });
  });
  test("a __proto__ key is kept as an own key", () => {
    const json = readRisum(risumOf('{"type":"risuModule","module":{"__proto__":{"x":1},"name":"M"}}'));
    expect(Object.hasOwn(json.module as JsonObject, "__proto__")).toBe(true);
    expect(Object.getPrototypeOf(json.module)).toBe(Object.prototype);
  });

  describe("every damaged file is ReadError(damaged)", () => {
    const good = writeRisum({ name: "M", assets: [["a.png", "", "png"]] }, [LAMP]);
    test("too short for its header", () => damaged(Uint8Array.from([111, 0, 1, 0])));
    test("a version other than 0", () => damaged(concat([111, 1], good.subarray(2))));
    test("a length past the end of the file", () => damaged(concat([111, 0], u32le(good.length), good.subarray(6))));
    test("JSON part not UTF-8", () => damaged(concat([111, 0], u32le(2), rpackEncode(Uint8Array.from([0xc3, 0x28])), [0])));
    test("JSON part not JSON", () => damaged(risumOf("{not json")));
    test("JSON not a risuModule", () => damaged(risumOf('{"type":"risu","module":{}}')));
    test("module not an object", () => damaged(risumOf('{"type":"risuModule","module":[1]}')));
    test("no end mark", () => damaged(good.subarray(0, good.length - 1)));
    test("a mark other than 0 or 1", () => damaged(risumOf('{"type":"risuModule","module":{}}', [2, 0])));
    test("a cut asset length", () => damaged(risumOf('{"type":"risuModule","module":{"assets":[["a","","png"]]}}', [1, 5, 0])));
    test("an asset longer than the rest of the file", () => damaged(risumOf('{"type":"risuModule","module":{"assets":[["a","","png"]]}}', [1, ...u32le(10), 1, 2, 0])));
    test("more files than listed assets", () => damaged(risumOf('{"type":"risuModule","module":{"assets":[]}}', [1, ...u32le(1), 7, 0])));
    test("a file whose listed asset is not a row", () => damaged(risumOf('{"type":"risuModule","module":{"assets":["a.png"]}}', [1, ...u32le(1), 7, 0])));
    test("bytes after the end mark", () => damaged(concat(good, [0])));
    test("not a zip, though it starts PK", () => damaged(Uint8Array.from([0x50, 0x4b, 3, 4, 9, 9, 9])));
    test("a zip without module.risum", () => damaged(zipSync({ "other.txt": Uint8Array.from([1]) })));
    test("a card CHARX (card.json) holding a module.risum", () => damaged(zipSync({ "card.json": new TextEncoder().encode("{}"), "module.risum": good })));
    test("a module CHARX whose module.risum is damaged", () => damaged(zipSync({ "module.risum": good.subarray(0, 10) })));
  });

  test("a module CHARX: its module.risum, found at any depth and in any case", () => {
    const inner = writeRisum(CHARX_MODULE);
    expect(readRisum(fixture("tidewatch.module.charx"))).toEqual({ module: CHARX_MODULE, type: "risuModule" });
    expect(readRisum(zipSync({ "x/y/Module.RISUM": inner, "x/readme.txt": Uint8Array.from([1]) }))).toEqual({ module: CHARX_MODULE, type: "risuModule" });
    expect(moduleMember({ "a/module.risum.bak": inner, "b/module.risum": inner })).toBe("b/module.risum");
    expect(moduleMember({ "module.risumx": inner })).toBeUndefined();
  });
  test("a module CHARX past the CHARX expansion limit is too-large", () => {
    const zip = zipSync({ "module.risum": writeRisum(CHARX_MODULE) });
    expect(() => readRisum(zip, { maxExpanded: 10 })).toThrow(expect.objectContaining({ code: "too-large" }));
  });
});

describe("the committed fixtures", () => {
  test("are what the generator builds (node packages/core/test/helpers/risu-fixtures.ts)", () => {
    for (const [name, bytes] of Object.entries(buildFixtures())) expect(fixture(name), name).toEqual(bytes);
  });
});

describe("unpack", () => {
  test("a .risum: container risum, its module the chosen payload", () => {
    const u = unpack(fixture("tidewatch.risum"));
    expect(u.container).toBe("risum");
    expect(u.payloads).toEqual([u.chosen]);
    expect(u.chosen.location).toEqual({ kind: "risum" });
    expect((u.chosen.json as JsonObject).type).toBe("risuModule");
    expect(u.binaries).toEqual({ assets: {} });
    expect(u.notes).toEqual([]);
  });
  test("a damaged .risum, or one of another version, is ReadError(damaged)", () => {
    const good = fixture("tidewatch.risum");
    expect(() => unpack(good.subarray(0, 40))).toThrow(expect.objectContaining({ code: "damaged", message: RISUM_DAMAGED }));
    expect(() => unpack(concat([111, 1], good.subarray(2)))).toThrow(expect.objectContaining({ code: "damaged" }));
  });
  test("a JSON module is a JSON file, as before", () => {
    const u = unpack(fixture("harbour-rules.json"));
    expect(u.container).toBe("json");
    expect(u.chosen.location).toEqual({ kind: "json-file" });
  });
  test("a module CHARX: container charx, the module.risum the payload; other files are a recorded loss", () => {
    const u = unpack(fixture("tidewatch.module.charx"));
    expect(u).toMatchObject({ container: "charx", chosen: { location: { kind: "risum", path: "module.risum" } }, binaries: { assets: {} }, notes: [] });
    expect(u.chosen.json).toEqual({ module: CHARX_MODULE, type: "risuModule" });
    const more = unpack(zipSync({ "m/module.risum": writeRisum(CHARX_MODULE), "m/icon.png": LAMP, "m/": new Uint8Array() }));
    expect(more.chosen.location).toEqual({ kind: "risum", path: "m/module.risum" });
    expect(more.notes).toEqual([{ kind: "loss", message: "The module CHARX also holds m/icon.png; a lorebook has no place for files, so it was left out." }]);
  });
  test("a card CHARX holding a module.risum is a card as before, keeping the file, with a note", () => {
    const card = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Mira" } };
    const risum = writeRisum(CHARX_MODULE);
    const u = unpack(zipSync({ "card.json": new TextEncoder().encode(JSON.stringify(card)), "module.risum": risum }));
    expect(u.container).toBe("charx");
    expect(u.chosen).toMatchObject({ location: { kind: "charx-file", path: "card.json" }, json: card });
    expect(u.binaries.assets).toEqual({ "embeded://module.risum": risum });
    expect(u.notes).toEqual([{ kind: "info", message: "This card carries a RisuAI module; import the .risum on its own to edit its lorebook." }]);
    const lifted = liftFile(zipSync({ "card.json": new TextEncoder().encode(JSON.stringify(card)), "module.risum": risum }), "mira.charx");
    expect(lifted.kind).toBe("card");
    expect(lifted.report.changes.filter((c) => c.step === "container")).toEqual([expect.objectContaining({ kind: "info", path: "", message: "This card carries a RisuAI module; import the .risum on its own to edit its lorebook." })]);
  });
  test("a CHARX with neither a card nor a module.risum is refused as before", () => {
    expect(() => unpack(zipSync({ "x.txt": Uint8Array.from([1]) }))).toThrow(expect.objectContaining({ code: "no-card" }));
  });
});

describe("liftFile names the payload", () => {
  test("risum, or risum:<member> inside a module CHARX", () => {
    expect(liftFile(fixture("tidewatch.risum"), "tidewatch.risum").source).toMatchObject({ container: "risum", payloads: [{ location: "risum", chosen: true, readable: true }] });
    expect(liftFile(fixture("tidewatch.module.charx"), "tidewatch.module.charx").source).toMatchObject({ container: "charx", payloads: [{ location: "risum:module.risum", chosen: true, readable: true }] });
  });
});

// Real RisuAI exports from the clean-room derivation (chatbot docs/reports/2026-10-29-rpack-cleanroom/exports/), only
// read, in place: the owner released the RPack table alone into ccedit, so the exports are not copied. A machine-local
// check: skipped on any machine without that checkout.
const EXPORTS = "/home/ramccor/repos/chatbot/docs/reports/2026-10-29-rpack-cleanroom/exports/";
describe.skipIf(!existsSync(EXPORTS))("real RisuAI exports (machine-local: read in place from chatbot, whose exports aren't released into ccedit; skipped where absent)", () => {
  const assets = (name: string) => ((readRisum(new Uint8Array(readFileSync(EXPORTS + name))).module as JsonObject).assets as string[][]);
  const head = (uri: string, n: number) => [...Uint8Array.fromBase64(uri.slice(uri.indexOf(",") + 1)).subarray(0, n)];
  test("export1.risum: one asset, a WebP file", () => {
    const rows = assets("export1.risum");
    expect(rows.map((r) => [r[0], r[2]])).toEqual([["probe1_ascending.png", "png"]]);
    expect(String.fromCharCode(...head(rows[0]![1]!, 4))).toBe("RIFF");
  });
  test("export3.risum: two assets, a stylesheet and an MP3", () => {
    const rows = assets("export3.risum");
    expect(rows.map((r) => [r[0], r[2]])).toEqual([["probe9_css_desc.css", "css"], ["probe10_mp3_prng.mp3", "mp3"]]);
    expect(String.fromCharCode(...head(rows[0]![1]!, 2))).toBe("/*");
    expect(String.fromCharCode(...head(rows[1]![1]!, 3))).toBe("ID3");
  });
});
```

Run `npx vitest run packages/core/test/risum.test.ts` → FAIL: `Error: Cannot find module '../src/container/risum.ts'`.

- [ ] **Step 6: the `.risum` reader and its place in `unpack`.** `packages/core/src/container/risum.ts` — Create with exactly:

```ts
/**
 * RisuAI modules (phase 7 §2.2): a `.risum` file, or a module CHARX (a zip holding a `module.risum` at any depth and
 * no card). A `.risum` is byte 111, version 0, a 32-bit little-endian length and that many RPack-encoded bytes of
 * JSON `{type: "risuModule", module}`; then each asset, marked 1, with a 32-bit little-endian length and its
 * RPack-encoded bytes; then 0, the end. The assets pair by position with `module.assets` rows `[name, uri, ext]`.
 * RisuAI writes the JSON with `module` before `type`: it is read as JSON, never by key order.
 */
import { unzipSync } from "fflate";
import { ReadError } from "../errors.ts";
import { isObject, type Json, type JsonObject } from "../json.ts";
import { mediaType } from "../assets.ts";
import { rpackDecode } from "./rpack.ts";

export const RISUM_DAMAGED = "That RisuAI module is damaged.";
/** The file a module CHARX holds its module in, found at any depth (compared without case). */
export const MODULE_MEMBER = "module.risum";
const CARD_MEMBERS = ["card_v4.json", "card.json"];
const DEFAULT_MAX_EXPANDED = 512 * 1024 * 1024;

const damaged = (): ReadError => new ReadError("damaged", RISUM_DAMAGED);
const strictUtf8 = new TextDecoder("utf-8", { fatal: true });

/** A `.risum` by its first bytes: 111 (the mark) and 0 (the version). */
export function isRisum(bytes: Uint8Array): boolean {
  return bytes[0] === 111 && bytes[1] === 0;
}

/** The path of a zip member map's `module.risum` (the first in archive order whose last segment is
 * `module.risum` in any case), or undefined. */
export function moduleMember(files: Readonly<Record<string, Uint8Array>>): string | undefined {
  return Object.keys(files).find((p) => (p.split("/").pop() ?? "").toLowerCase() === MODULE_MEMBER);
}

/** One `module.assets` row with its file inlined as a data URI: `[name, "data:<type>;base64,…", ext, …rest]`. */
function inlined(row: Json | undefined, file: Uint8Array): Json[] {
  if (!Array.isArray(row)) throw damaged();
  const ext = typeof row[2] === "string" ? row[2] : "";
  return [row[0] ?? "", `data:${mediaType(ext)};base64,${file.toBase64()}`, ...row.slice(2)];
}

/** The module a `.risum` file's bytes hold, its listed assets inlined. */
function parseRisum(bytes: Uint8Array): JsonObject {
  if (bytes.length < 6 || !isRisum(bytes)) throw damaged();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const length = view.getUint32(2, true);
  if (6 + length > bytes.length) throw damaged();
  let parsed: unknown;
  try {
    parsed = JSON.parse(strictUtf8.decode(rpackDecode(bytes.subarray(6, 6 + length))));
  } catch {
    throw damaged();
  }
  if (!isObject(parsed) || parsed.type !== "risuModule" || !isObject(parsed.module)) throw damaged();
  const module = parsed.module;
  const listed: Json[] = Array.isArray(module.assets) ? module.assets : [];
  const rows = [...listed];
  let at = 6 + length;
  let n = 0;
  for (;;) {
    if (at >= bytes.length) throw damaged(); // no end mark
    const mark = bytes[at];
    if (mark === 0) {
      if (at + 1 !== bytes.length) throw damaged(); // bytes after the end mark
      break;
    }
    if (mark !== 1 || at + 5 > bytes.length) throw damaged(); // an unknown mark, or a cut length
    const count = view.getUint32(at + 1, true);
    if (at + 5 + count > bytes.length) throw damaged(); // a cut asset
    if (n >= listed.length) throw damaged(); // a file no listed asset names
    rows[n] = inlined(listed[n], rpackDecode(bytes.subarray(at + 5, at + 5 + count)));
    n++;
    at += 5 + count;
  }
  return Array.isArray(module.assets) ? { ...parsed, module: { ...module, assets: rows } } : parsed;
}

/** A `.risum` or a module CHARX → RisuAI's JSON module `{type: "risuModule", module}`, every listed asset's file
 * inlined as `module.assets[i] = [name, "data:<type>;base64,…", ext]`. ReadError("damaged") on any failed step;
 * a module CHARX past the CHARX expansion limit is ReadError("too-large"), as a CHARX card is. */
export function readRisum(bytes: Uint8Array, options: { maxExpanded?: number } = {}): JsonObject {
  if (!(bytes[0] === 0x50 && bytes[1] === 0x4b)) return parseRisum(bytes);
  const max = options.maxExpanded ?? DEFAULT_MAX_EXPANDED;
  let files: Record<string, Uint8Array>;
  let expanded = 0;
  try {
    files = unzipSync(bytes, {
      filter: (f) => {
        expanded += f.originalSize;
        if (expanded > max) throw new ReadError("too-large", "The CHARX archive expands to more than the limit.");
        return true;
      },
    });
  } catch (e) {
    if (e instanceof ReadError) throw e;
    throw damaged();
  }
  const member = moduleMember(files);
  if (member === undefined || CARD_MEMBERS.some((p) => Object.hasOwn(files, p))) throw damaged();
  return parseRisum(files[member]!);
}
```

`packages/core/src/errors.ts` (after Task 0's `"multiple"`):

```diff
diff --git a/packages/core/src/errors.ts b/packages/core/src/errors.ts
index c322da7..3691943 100644
--- a/packages/core/src/errors.ts
+++ b/packages/core/src/errors.ts
@@ -1,4 +1,4 @@
-export type ReadErrorCode = "bad-png" | "bad-crc" | "bad-zip" | "bad-json" | "bad-base64" | "no-card" | "too-large" | "multiple";
+export type ReadErrorCode = "bad-png" | "bad-crc" | "bad-zip" | "bad-json" | "bad-base64" | "no-card" | "too-large" | "multiple" | "damaged";
 
 /** A file that can't be read as a card. The bytes are always kept by the caller. */
 export class ReadError extends Error {
```

`packages/core/src/container/unpack.ts`:

```diff
diff --git a/packages/core/src/container/unpack.ts b/packages/core/src/container/unpack.ts
index 8007107..7d37d95 100644
--- a/packages/core/src/container/unpack.ts
+++ b/packages/core/src/container/unpack.ts
@@ -2,11 +2,14 @@ import { unzipSync } from "fflate";
 import { ReadError } from "../errors.ts";
 import type { Binaries } from "../model.ts";
 import { isPng, readPng, readText, writeChunks, type PngChunk } from "./png.ts";
+import { moduleMember, readRisum } from "./risum.ts";
 
 export type PayloadLocation =
   | { kind: "json-file" }
   | { kind: "png-chunk"; keyword: "ccv4" | "ccv3" | "chara" }
-  | { kind: "charx-file"; path: "card_v4.json" | "card.json" };
+  | { kind: "charx-file"; path: "card_v4.json" | "card.json" }
+  /** A RisuAI module: the `.risum` file itself, or (with `path`) a module CHARX's member. */
+  | { kind: "risum"; path?: string };
 
 export interface Payload {
   location: PayloadLocation;
@@ -22,7 +25,7 @@ export interface UnpackNote {
 }
 
 export interface Unpacked {
-  container: "json" | "png" | "apng" | "charx";
+  container: "json" | "png" | "apng" | "charx" | "risum";
   payloads: Payload[];
   chosen: Payload;
   binaries: Binaries;
@@ -143,18 +146,35 @@ function unpackCharx(bytes: Uint8Array, maxExpanded: number): Unpacked {
       payloads.push({ location: { kind: "charx-file", path }, json: undefined, error: `${path} is not JSON` });
     }
   }
+  const member = moduleMember(files);
+  if (!payloads.length && member !== undefined) {
+    // A module CHARX (§2.2): its module.risum is the file; a lorebook has no place for the archive's other files.
+    const payload: Payload = { location: { kind: "risum", path: member }, json: readRisum(files[member]!) };
+    const others = Object.keys(files).filter((p) => p !== member && !p.endsWith("/"));
+    const notes: UnpackNote[] = others.length
+      ? [{ kind: "loss", message: `The module CHARX also holds ${others.join(", ")}; a lorebook has no place for files, so ${others.length === 1 ? "it was" : "they were"} left out.` }]
+      : [];
+    return { container: "charx", payloads: [payload], chosen: payload, binaries: { assets: {} }, notes };
+  }
   if (!payloads.length) throw new ReadError("no-card", "The CHARX archive has no card_v4.json or card.json.");
+  const notes: UnpackNote[] = member === undefined ? []
+    : [{ kind: "info", message: "This card carries a RisuAI module; import the .risum on its own to edit its lorebook." }];
   const assets: Record<string, Uint8Array> = {};
   for (const [path, data] of Object.entries(files)) {
     if (path === "card_v4.json" || path === "card.json" || path.endsWith("/")) continue;
     assets[`embeded://${path}`] = data;
   }
-  return { container: "charx", payloads, chosen: choose(payloads), binaries: { assets }, notes: [] };
+  return { container: "charx", payloads, chosen: choose(payloads), binaries: { assets }, notes };
 }
 
 export function unpack(bytes: Uint8Array, options: UnpackOptions = {}): Unpacked {
   if (isPng(bytes)) return unpackPng(bytes);
   if (bytes[0] === 0x50 && bytes[1] === 0x4b) return unpackCharx(bytes, options.maxExpanded ?? 512 * 1024 * 1024);
+  // A .risum starts 111, 0; JSON never starts with 111 ("o"), so any other version is a damaged module.
+  if (bytes[0] === 111) {
+    const payload: Payload = { location: { kind: "risum" }, json: readRisum(bytes) };
+    return { container: "risum", payloads: [payload], chosen: payload, binaries: { assets: {} }, notes: [] };
+  }
   let json: unknown;
   try {
     json = parseJsonText(decoder.decode(bytes));
```

`packages/core/src/lift/file.ts`:

```diff
diff --git a/packages/core/src/lift/file.ts b/packages/core/src/lift/file.ts
index a3475c2..815ed06 100644
--- a/packages/core/src/lift/file.ts
+++ b/packages/core/src/lift/file.ts
@@ -34,7 +34,10 @@ export interface LiftedItem extends LiftedFile {
 }
 
 const describe = (p: Payload): string =>
-  p.location.kind === "json-file" ? "json-file" : p.location.kind === "png-chunk" ? `png-chunk:${p.location.keyword}` : `charx-file:${p.location.path}`;
+  p.location.kind === "json-file" ? "json-file"
+  : p.location.kind === "png-chunk" ? `png-chunk:${p.location.keyword}`
+  : p.location.kind === "risum" ? (p.location.path === undefined ? "risum" : `risum:${p.location.path}`)
+  : `charx-file:${p.location.path}`;
 
 /** Bytes of a card file → V4 document, report and binaries. Throws ReadError; a file holding several items is
  * ReadError("multiple"). */
```

`packages/core/src/index.ts`:

```diff
diff --git a/packages/core/src/index.ts b/packages/core/src/index.ts
index 944f749..23efc1b 100644
--- a/packages/core/src/index.ts
+++ b/packages/core/src/index.ts
@@ -10,6 +10,8 @@ export * from "./decorator-run.ts";
 export * from "./errors.ts";
 export * from "./container/png.ts";
 export * from "./container/unpack.ts";
+export * from "./container/rpack.ts";
+export * from "./container/risum.ts";
 export * from "./detect.ts";
 export { liftJson, type LiftOptions, type LiftResult } from "./lift/lift.ts";
 export { readPov, povTags, liftedNotes } from "./lift/pov.ts";
```

The container union gains `"risum"`; the workspace keeps it on the original, and a folder records a module's lorebook as JSON. `packages/workspace/src/types.ts` and `packages/cli/src/commands/convert.ts`:

```diff
diff --git a/packages/cli/src/commands/convert.ts b/packages/cli/src/commands/convert.ts
index 27fa5d9..bf15cbf 100644
--- a/packages/cli/src/commands/convert.ts
+++ b/packages/cli/src/commands/convert.ts
@@ -67,8 +67,9 @@ const stemOf = (outputFile: string) => outputFile.replace(outputNamePattern(OUTP
 /** A card folder's name (phase 5 §4): `<base>.v4`, <base> as outputName computes it. */
 export const folderName = (fileName: string): string => outputName(fileName, "card", "json", "v4").slice(0, -".json".length);
 
-/** The container a folder records: the source's, an APNG being a PNG. */
-const folderContainer = (container: LiftedFile["source"]["container"]): FolderMeta["container"] => (container === "apng" ? "png" : container);
+/** The container a folder records: the source's, an APNG being a PNG and a RisuAI module (a lorebook) JSON. */
+const folderContainer = (container: LiftedFile["source"]["container"]): FolderMeta["container"] =>
+  container === "apng" ? "png" : container === "risum" ? "json" : container;
 
 /** The summary line of a FolderError, whose problems are listed one per line under it. */
 export const problemCount = (e: FolderError): string => `${e.problems.length} problem${e.problems.length === 1 ? "" : "s"}`;
diff --git a/packages/workspace/src/types.ts b/packages/workspace/src/types.ts
index 9cc97ae..c38306d 100644
--- a/packages/workspace/src/types.ts
+++ b/packages/workspace/src/types.ts
@@ -7,7 +7,7 @@ export interface OriginalRecord {
   fileName: string;
   sha256: string;
   bytes: Uint8Array;
-  container: "json" | "png" | "apng" | "charx";
+  container: "json" | "png" | "apng" | "charx" | "risum";
   form: SourceForm;
   specVersion: [number, number] | null;
   payloads: PayloadSummary[];
```

Run `npx vitest run packages/core/test/rpack.test.ts packages/core/test/risum.test.ts` → 42 tests passed (where `/home/ramccor/repos/chatbot` is absent: 40 passed, 2 skipped); `pnpm typecheck` → exit 0.

- [ ] **Step 7: failing lift tests.** `packages/core/test/risu-lift.test.ts` — Create with exactly:

```ts
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { detect } from "../src/detect.ts";
import { liftJson } from "../src/lift/lift.ts";
import { liftFile } from "../src/lift/file.ts";
import { risuEntries, risuLorebookAsV2 } from "../src/lift/risu-lorebook.ts";
import { risuModuleAsV2 } from "../src/lift/risu-module.ts";
import { Recorder } from "../src/recorder.ts";
import { validate } from "../src/validate/index.ts";
import { deepEqual, type Json, type JsonObject } from "../src/json.ts";
import { BELL, LAMP } from "./helpers/risu-fixtures.ts";

const bytesOf = (name: string): Uint8Array => new Uint8Array(readFileSync(new URL(`../../../fixtures/apps/risu/${name}`, import.meta.url)));
const jsonOf = (name: string): JsonObject => JSON.parse(new TextDecoder().decode(bytesOf(name))) as JsonObject;
const entriesOf = (doc: JsonObject) => (doc.data as JsonObject).entries as JsonObject[];
const extOf = (e: JsonObject) => e.extensions as JsonObject;
const keptOf = (holder: JsonObject) => (((holder.extensions as JsonObject).ccedit as JsonObject | undefined)?.original ?? {}) as JsonObject;
const F = "\uf000folder:1";

describe("detect", () => {
  test("the fixtures detect as risu-lorebook and risu-module, kind lorebook", () => {
    expect(detect(jsonOf("saltmarsh-lore.json"))).toEqual({ kind: "lorebook", form: "risu-lorebook", specVersion: null });
    expect(detect(jsonOf("harbour-rules.json"))).toEqual({ kind: "lorebook", form: "risu-module", specVersion: null });
  });
});

describe("risuLorebookAsV2: the lorebook file, field by field", () => {
  const read = () => {
    const rec = new Recorder();
    return { book: risuLorebookAsV2(jsonOf("saltmarsh-lore.json"), rec, "saltmarsh-lore.json"), rec };
  };
  test("the book: named after the file, the file's own fields in extensions.risuai", () => {
    const { book } = read();
    expect(book.name).toBe("saltmarsh-lore");
    expect(book.extensions).toEqual({ risuai: { type: "risu", ver: 1 } });
    expect((book.entries as JsonObject[]).length).toBe(6);
  });
  test("each entry as RisuAI's V3 export writes it", () => {
    const rows = read().book.entries as JsonObject[];
    expect(rows[0]).toEqual({
      keys: [F], secondary_keys: [], comment: "Places", content: "", insertion_order: 100, constant: false, selective: false,
      use_regex: false, enabled: true, extensions: { risu_mode: "folder", risu_folder: "Places" },
    });
    expect(rows[1]).toEqual({
      case_sensitive: false, keys: ["harbour", "quay"], secondary_keys: [], comment: "Harbour",
      content: "The harbour silts up every spring; only flat-bottomed boats reach the quay.", insertion_order: 100, constant: false,
      selective: false, use_regex: false, id: "harbour", enabled: true,
      extensions: { risu_case_sensitive: false, risu_mode: "normal", risu_folder: "Places" },
    });
    expect(rows[2]).toMatchObject({
      case_sensitive: true, keys: ["lighthouse"], secondary_keys: ["storm", "gale"], selective: true, insertion_order: 90, id: "lighthouse",
      extensions: { risu_case_sensitive: true, risu_mode: "multiple", risu_folder: "Places", risu_activationPercent: 50 },
    });
    expect(rows[3]).toMatchObject({ id: "lighthouse", extensions: { risu_mode: "child", risu_child_of: "lighthouse" } });
    expect(rows[4]).toMatchObject({ keys: [], constant: true, content: "@@end\nHigh tide is at noon.", extensions: { risu_mode: "constant" } });
    expect(rows[4]).not.toHaveProperty("loreCache");
    expect(rows[5]).toMatchObject({ keys: ["/smuggl(er|ing)/i"], use_regex: true, constant: true, extensions: { risu_mode: "normal", bookVersion: 2 } });
  });
  test("the change records: read as, named, folders, the cache", () => {
    expect(read().rec.changes).toEqual([
      { id: "risu-lorebook:/data", step: "risu-lorebook", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "§4", message: "Read as a RisuAI lorebook" },
      { id: "risu-lorebook:/data/name", step: "risu-lorebook", kind: "mechanical", path: "/data/name", before: undefined, after: "saltmarsh-lore", specRef: "§4",
        message: "A RisuAI lorebook file has no name; it is named from the file name." },
      { id: "risu-lorebook:/data/entries", step: "risu-lorebook", kind: "info", path: "/data/entries", before: undefined, after: undefined, specRef: "§4",
        message: "V4 has no lorebook folders: each RisuAI folder is kept as an entry, and it and its entries carry the folder's name in extensions.risu_folder." },
      { id: "risu-lorebook:/data/entries/4", step: "risu-lorebook", kind: "info", path: "/data/entries/4", before: { key: "tide", data: ["High tide is at noon."] },
        after: undefined, specRef: "§4", message: "This RisuAI entry's loreCache (a cache RisuAI rebuilds) was dropped." },
    ]);
  });
  test("no file name: no name", () => {
    expect(risuLorebookAsV2({ type: "risu", ver: 1, data: [] }, new Recorder())).toEqual({ entries: [], extensions: { risuai: { type: "risu", ver: 1 } } });
  });
  test("the input is not changed", () => {
    const input = jsonOf("saltmarsh-lore.json");
    const copy = structuredClone(input);
    risuLorebookAsV2(input, new Recorder(), "x.json");
    expect(input).toEqual(copy);
  });
});

describe("risuEntries: wrong types and odd entries", () => {
  const one = (e: Json, rows: Json[] = [e]) => {
    const rec = new Recorder();
    const holder: JsonObject = { entries: [] };
    const out = risuEntries(rows, holder, "/data", "/data/entries", "risu-lorebook", rec);
    return { out, holder, rec };
  };
  test("a field of the wrong type is read as absent, a loss kept in the entry's extensions.ccedit.original", () => {
    const { out, rec } = one({ key: 5, content: ["x"], alwaysActive: "yes", insertorder: "10", useRegex: 1 });
    expect(out[0]).toEqual({
      enabled: true,
      extensions: { ccedit: { original: { "/key": 5, "/content": ["x"], "/alwaysActive": "yes", "/insertorder": "10", "/useRegex": 1 } } },
    });
    expect(rec.changes.map((c) => [c.kind, c.path, c.message])).toEqual([
      ["loss", "/data/entries/0", "This RisuAI entry's key wasn't text and was read as none; it is kept in extensions.ccedit.original."],
      ["loss", "/data/entries/0", "This RisuAI entry's content wasn't text and was read as absent; it is kept in extensions.ccedit.original."],
      ["loss", "/data/entries/0", "This RisuAI entry's alwaysActive wasn't a boolean and was read as absent; it is kept in extensions.ccedit.original."],
      ["loss", "/data/entries/0", "This RisuAI entry's insertorder wasn't a number and was read as absent; it is kept in extensions.ccedit.original."],
      ["loss", "/data/entries/0", "This RisuAI entry's useRegex wasn't a boolean and was read as absent; it is kept in extensions.ccedit.original."],
    ]);
  });
  test("extentions that isn't an object, and a reserved ccedit, are kept as losses", () => {
    const a = one({ content: "a", extentions: "odd" });
    expect(keptOf(a.out[0]!)).toEqual({ "/extentions": "odd" });
    const b = one({ content: "b", ccedit: 1, extentions: { ccedit: 2, risu_x: 3 } });
    expect(keptOf(b.out[0]!)).toEqual({ "/ccedit": 1, "/extentions/ccedit": 2 });
    expect(extOf(b.out[0]!).risu_x).toBe(3);
    expect(b.rec.changes.every((c) => c.kind === "loss")).toBe(true);
  });
  test("an extentions value an entry field replaces is kept under its own pointer", () => {
    const { out } = one({ content: "a", mode: "normal", extentions: { risu_mode: "old" } });
    expect(extOf(out[0]!).risu_mode).toBe("normal");
    expect(keptOf(out[0]!)).toEqual({ "/extentions/risu_mode": "old" });
  });
  test("an entry that isn't an object is left out, kept in the book's extensions.ccedit.original", () => {
    const { out, holder, rec } = one(null, [{ content: "a" }, "stray", 3]);
    expect(out).toHaveLength(1);
    expect(keptOf(holder)).toEqual({ "/data/1": "stray", "/data/2": 3 });
    expect(rec.changes).toEqual([expect.objectContaining({ kind: "loss", path: "/data/entries", before: ["stray", 3] })]);
  });
  test("folders: the plain folder: prefix, a nameless folder, a member of an unknown folder", () => {
    const { out } = one(null, [
      { key: "folder:a", mode: "normal", comment: "  " },
      { key: "x", folder: "folder:a" },
      { key: "y", folder: "folder:missing" },
    ]);
    expect(out.map((e) => extOf(e).risu_folder)).toEqual(["Folder", "Folder", "folder:missing"]);
  });
  test("a child with no id names no parent", () => {
    expect(extOf(one({ content: "c", mode: "child" }).out[0]!)).toEqual({ risu_mode: "child" });
  });
});

describe("risuModuleAsV2: the module, field by field", () => {
  test("a flat JSON module: name, description, entries; the rest in extensions.risuai", () => {
    const rec = new Recorder();
    const book = risuModuleAsV2(jsonOf("harbour-rules.json"), rec, "harbour-rules.json");
    expect(book).toMatchObject({ name: "Harbour rules", description: "House rules for scenes in the harbour." });
    expect((book.entries as JsonObject[]).map((e) => e.comment)).toEqual(["Toll house"]);
    expect(book.extensions).toEqual({ risuai: {
      type: "risuModule", id: "0b9c2f9e-5b0a-4c39-9a51-7f4c1d2e3a10",
      regex: [{ comment: "Quiet asides", in: "\\(\\((.+?)\\)\\)", out: "<i>$1</i>", type: "editdisplay", ableFlag: false }],
      trigger: [], lowLevelAccess: false, hideIcon: true, assets: [["harbour-map.png", "", "png"]],
    } });
    expect(rec.changes.map((c) => [c.kind, c.path, c.message])).toEqual([
      ["mechanical", "/data", "Read as a RisuAI module"],
      ["info", "/data/extensions/risuai", "The module's id, regex, trigger, lowLevelAccess, hideIcon are kept in extensions.risuai; ccedit doesn't use them."],
    ]);
  });
  test("a .risum: its asset files kept as data URIs, with their count and size", () => {
    const { doc, report } = liftFile(bytesOf("tidewatch.risum"), "tidewatch.risum");
    const risuai = (((doc.data as JsonObject).extensions as JsonObject).risuai) as JsonObject;
    expect(risuai.assets).toEqual([
      ["lamp.png", `data:image/png;base64,${LAMP.toBase64()}`, "png"],
      ["bell.mp3", `data:audio/mpeg;base64,${BELL.toBase64()}`, "mp3"],
    ]);
    expect(Object.keys(risuai)).toEqual(["type", "id", "regex", "trigger", "cjs", "lowLevelAccess", "hideIcon", "namespace", "assets"]);
    const mine = report.changes.filter((c) => c.step === "risu-module");
    expect(mine.map((c) => [c.kind, c.path, c.message])).toEqual([
      ["mechanical", "/data", "Read as a RisuAI module"],
      ["info", "/data/entries", "V4 has no lorebook folders: each RisuAI folder is kept as an entry, and it and its entries carry the folder's name in extensions.risu_folder."],
      ["info", "/data/extensions/risuai", "The module's id, regex, trigger, cjs, lowLevelAccess, hideIcon, namespace are kept in extensions.risuai; ccedit doesn't use them."],
      ["info", "/data/extensions/risuai/assets", `2 asset files are kept in extensions.risuai.assets as data URIs (${LAMP.length + BELL.length} bytes in all).`],
    ]);
  });
  test("a module CHARX: toggles and mcp kept too", () => {
    const { doc } = liftFile(bytesOf("tidewatch.module.charx"), "tidewatch.module.charx");
    expect((doc.data as JsonObject).name).toBe("Tidewatch tides");
    expect(((doc.data as JsonObject).extensions as JsonObject).risuai).toEqual({ type: "risuModule", id: "c3b0e7f4-9a51-4f0a-b1d2-5e8c6a7d9f12", toggles: "", mcp: { url: "" } });
  });
  test("wrong types: name, description and lorebook kept as losses; a nameless module is named from the file", () => {
    const rec = new Recorder();
    const book = risuModuleAsV2({ type: "risuModule", module: { name: 3, description: false, lorebook: { a: 1 } }, extra: "x" }, rec, "dir/odd.risum");
    expect(book).toEqual({
      name: "odd", entries: [],
      extensions: { risuai: { type: "risuModule" }, ccedit: { original: { "/extra": "x", "/module/name": 3, "/module/description": false, "/module/lorebook": { a: 1 } } } },
    });
    expect(rec.changes.map((c) => [c.kind, c.path])).toEqual([
      ["mechanical", "/data"], ["loss", "/data"], ["loss", "/data/name"], ["loss", "/data/description"],
      ["mechanical", "/data/name"], ["loss", "/data/entries"],
    ]);
  });
});

describe("the lifted fixtures", () => {
  for (const name of ["saltmarsh-lore.json", "harbour-rules.json", "tidewatch.risum", "tidewatch.module.charx"]) {
    test(`${name}: a valid V4 lorebook whose first change names what it was read as`, () => {
      const { kind, doc, report } = liftFile(bytesOf(name), name);
      expect(kind).toBe("lorebook");
      expect(doc).toMatchObject({ spec: "lorebook_v4", spec_version: "4.0" });
      expect(report.form).toBe(name === "saltmarsh-lore.json" ? "risu-lorebook" : "risu-module");
      expect(validate(doc, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
      expect(report.changes[0]).toMatchObject({ kind: "mechanical", path: "/data", message: name === "saltmarsh-lore.json" ? "Read as a RisuAI lorebook" : "Read as a RisuAI module" });
      expect(report.changes.filter((c) => c.kind === "judgement")).toEqual([]);
    });
  }
  test("the lorebook: the existing steps take over (ids, @@end, second keys)", () => {
    const { doc, report } = liftJson(jsonOf("saltmarsh-lore.json"), { fileName: "saltmarsh-lore.json" });
    const entries = entriesOf(doc);
    expect(entries.map((e) => e.id)).toEqual(["places", "harbour", "lighthouse", "lighthouse-at-night", "tide-tables", "smugglers"]);
    expect(entries[2]!.content).toBe("@@additional_keys storm,gale\n\nThe lighthouse keeper is {{char}}'s aunt.");
    expect(entries[4]!.content).toBe("@@depth 0\n\nHigh tide is at noon.");
    expect(report.changes).toContainEqual(expect.objectContaining({ step: "lorebook.ids", path: "/data/entries/3/id", before: "lighthouse", after: "lighthouse-at-night",
      message: "The entry's id was taken, and it was given a new one." }));
    expect(extOf(entries[3]!).risu_child_of).toBe("lighthouse");
  });
  test("re-reading the output changes nothing but provenance", () => {
    const { doc } = liftFile(bytesOf("tidewatch.risum"), "tidewatch.risum");
    const again = liftJson(doc);
    expect(again.report.form).toBe("lorebook-v4");
    expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
  });
});

describe("nothing lost (property)", () => {
  const value = fc.oneof(fc.boolean(), fc.integer(), fc.string(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 }));
  const words = fc.array(fc.constantFrom("tide", "salt", "road", "tower"), { minLength: 1, maxLength: 4 }).map((w) => w.join(" "));
  const known = fc.record({
    key: fc.oneof(fc.string(), value),
    secondkey: fc.oneof(fc.string(), value),
    comment: fc.oneof(fc.string(), value),
    content: words,
    alwaysActive: fc.oneof(fc.boolean(), value),
    insertorder: fc.oneof(fc.integer(), value),
    selective: fc.oneof(fc.boolean(), value),
    useRegex: fc.oneof(fc.boolean(), value),
    mode: fc.oneof(fc.constantFrom("normal", "constant", "multiple", "child"), value),
    activationPercent: value,
    folder: value,
    id: fc.oneof(fc.string(), fc.integer()),
    loreCache: value,
    extentions: fc.oneof(fc.record({ risu_case_sensitive: fc.boolean(), x_own: value }, { requiredKeys: [] }), value),
  }, { requiredKeys: [] });
  const RESERVED = new Set(["key", "secondkey", "comment", "content", "alwaysActive", "insertorder", "selective", "useRegex", "mode",
    "activationPercent", "folder", "id", "loreCache", "extentions", "ccedit", "x_own"]);
  const unknown = fc.dictionary(fc.string({ minLength: 1 }).filter((k) => !RESERVED.has(k) && !k.startsWith("risu_")), value, { maxKeys: 3 });
  const isFolderKey = (v: unknown) => typeof v === "string" && (v.startsWith("\uf000folder:") || v.startsWith("folder:"));

  test("every key of a RisuAI entry reaches the V4 book, an extensions entry, or a recorded change", () => {
    fc.assert(fc.property(known, unknown, (k, u) => {
      const raw: JsonObject = { ...(k as JsonObject) };
      for (const [name, v] of Object.entries(u)) Object.defineProperty(raw, name, { value: v, enumerable: true, writable: true, configurable: true });
      const { doc, report } = liftJson({ type: "risu", ver: 1, data: [raw] });
      const e = entriesOf(doc)[0]!;
      const ext = extOf(e);
      const kept = keptOf(e);
      const recorded = (step: string) => report.changes.some((c) => c.step === step && c.path.startsWith("/data/entries/0"));
      const folder = raw.mode === "folder" || isFolderKey(raw.key);
      for (const [name, v] of Object.entries(raw)) {
        const reached = ((): boolean => {
          if (Object.hasOwn(kept, `/${name}`) && deepEqual(kept[`/${name}`], v as Json)) return true;
          switch (name) {
            case "key": return deepEqual(e.keys, (v as string).split(",").map((s) => s.trim()).filter(Boolean));
            case "comment": return e.comment === v;
            case "content": return typeof e.content === "string" && e.content.endsWith(v as string);
            case "alwaysActive": return e.constant === (v === true || raw.mode === "constant");
            case "insertorder": return e.insertion_order === v;
            case "useRegex": return e.use_regex === v;
            case "secondkey": case "selective": return recorded("lorebook.secondary-keys") || /@@additional_keys/.test(e.content as string);
            case "id": return e.id === v || recorded("lorebook.ids");
            case "loreCache": return recorded("risu-lorebook");
            case "mode": return deepEqual(ext.risu_mode, v as Json);
            case "activationPercent": return deepEqual(ext.risu_activationPercent, v as Json);
            case "folder": return folder ? deepEqual(kept["/folder"], v as Json) || deepEqual(ext.risu_folder, v as Json) : deepEqual(ext.risu_folder, v as Json);
            case "extentions": return Object.entries(v as JsonObject).every(([x, y]) => deepEqual(ext[x], y) || deepEqual(kept[`/extentions/${x}`], y));
            default: return Object.hasOwn(ext, name) && deepEqual(ext[name], v as Json);
          }
        })();
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the book: ${JSON.stringify(e)}`);
      }
    }), { numRuns: 300 });
  });

  test("every key of a module reaches the book, extensions.risuai or a recorded loss", () => {
    const moduleKeys = fc.dictionary(fc.string({ minLength: 1 }).filter((k) => k !== "type" && k !== "module"), value, { maxKeys: 5 });
    fc.assert(fc.property(moduleKeys, fc.boolean(), (m, wrapped) => {
      const module: JsonObject = {};
      for (const [name, v] of Object.entries(m)) Object.defineProperty(module, name, { value: v, enumerable: true, writable: true, configurable: true });
      const { doc } = liftJson(wrapped ? { type: "risuModule", module } : { type: "risuModule", ...module });
      const data = doc.data as JsonObject;
      const risuai = (data.extensions as JsonObject).risuai as JsonObject;
      const kept = keptOf(data);
      const at = (k: string) => (wrapped ? `/module/${k.replaceAll("~", "~0").replaceAll("/", "~1")}` : `/${k.replaceAll("~", "~0").replaceAll("/", "~1")}`);
      for (const [name, v] of Object.entries(module)) {
        const reached = name === "name" || name === "description" ? data[name] === v || deepEqual(kept[at(name)], v)
          : name === "lorebook" ? Array.isArray(v) || deepEqual(kept[at(name)], v)
          : Object.hasOwn(risuai, name) && deepEqual(risuai[name], v);
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the book: ${JSON.stringify(data)}`);
      }
    }), { numRuns: 300 });
  });
});
```

Run `npx vitest run packages/core/test/risu-lift.test.ts` → FAIL: `Error: Cannot find module '../src/lift/risu-lorebook.ts'`.

- [ ] **Step 8: the two first steps.** `packages/core/src/lift/risu-lorebook.ts` — Create with exactly:

```ts
import { clone, deepEqual, isObject, own, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";

/** RisuAI's folder key prefix (a private-use character, U+F000), and the plain form older files use. */
const FOLDER_KEYS = ["\uf000folder:", "folder:"];

/** RisuAI loreBook fields with a V2 entry field of their own, and that field's name. */
const V2_FIELDS: Readonly<Record<string, string>> = {
  content: "content", comment: "comment", alwaysActive: "constant", insertorder: "insertion_order",
  selective: "selective", useRegex: "use_regex",
};
/** What each V2_FIELDS value must be, else it is read as absent (a loss). */
const FIELD_TYPES: Readonly<Record<string, "string" | "boolean" | "number">> = {
  content: "string", comment: "string", alwaysActive: "boolean", insertorder: "number", selective: "boolean", useRegex: "boolean",
};

const isFolder = (e: JsonObject): boolean =>
  e.mode === "folder" || (typeof e.key === "string" && FOLDER_KEYS.some((p) => (e.key as string).startsWith(p)));

/** RisuAI's comma-separated keys as a list (RisuAI's own V3 export splits them the same way). */
const commaKeys = (v: string): string[] => v.split(",").map((k) => k.trim()).filter((k) => k !== "");

/** The step's file name stem: the name a nameless book gets. */
export function fileStem(fileName: string | undefined): string {
  return fileName === undefined ? "" : fileName.replace(/^.*[\\/]/, "").replace(/\.[^.]*$/, "");
}

/** One RisuAI loreBook entry as the V2 entry RisuAI's own V3 export writes. `at` is its V4 pointer; `folders` maps
 * each folder entry's key to its name. */
function asV2Entry(e: JsonObject, folders: ReadonlyMap<string, string>, at: string, step: string, rec: Recorder): JsonObject {
  const ext: JsonObject = {};
  // extensions first, so the originals kept below land in it.
  const row: JsonObject = { extensions: ext };
  /** Where each extensions value came from in the source entry (its pointer). */
  const came = new Map<string, string>();
  /** A value into extensions under `name`, from source pointer `from`; a different value already there is kept
   * as an original under the pointer it came from. */
  const put = (name: string, v: Json, from: string) => {
    if (Object.hasOwn(ext, name) && !deepEqual(ext[name], v)) keepOriginal(row, came.get(name)!, ext[name]!);
    own(ext, name, clone(v));
    came.set(name, from);
  };
  /** A value read as absent: kept under its source pointer `from`, and recorded. */
  const lost = (name: string, v: Json, why: string, from = pointer(name)) => {
    keepOriginal(row, from, clone(v));
    rec.add({ step, kind: "loss", path: at, before: v, after: undefined, specRef: "§2.3",
      message: `This RisuAI entry's ${name} ${why}; it is kept in extensions.ccedit.original.` });
  };
  // RisuAI's own per-entry settings (its `extentions`, sic) keep their names; risu_case_sensitive is also V4's field.
  const own0 = e.extentions;
  if (isObject(own0)) {
    for (const [k, v] of Object.entries(own0)) {
      if (k === "ccedit") lost("extentions.ccedit", v, "uses the name ccedit, which is reserved", pointer("extentions", "ccedit"));
      else put(k, v, pointer("extentions", k));
    }
    if (typeof own0.risu_case_sensitive === "boolean") row.case_sensitive = own0.risu_case_sensitive;
  } else if (own0 !== undefined) lost("extentions", own0, "wasn't an object and was read as empty");
  for (const [name, v] of Object.entries(e)) {
    if (name === "extentions") continue;
    if (name === "key" || name === "secondkey") {
      if (typeof v === "string") own(row, name === "key" ? "keys" : "secondary_keys", commaKeys(v));
      else lost(name, v, "wasn't text and was read as none");
    } else if (Object.hasOwn(V2_FIELDS, name)) {
      if (typeof v === FIELD_TYPES[name]) own(row, V2_FIELDS[name]!, clone(v));
      else lost(name, v, `wasn't ${FIELD_TYPES[name] === "string" ? "text" : `a ${FIELD_TYPES[name]}`} and was read as absent`);
    } else if (name === "id") {
      row.id = clone(v);
    } else if (name === "mode") {
      put("risu_mode", v, "/mode");
    } else if (name === "activationPercent") {
      put("risu_activationPercent", v, "/activationPercent");
    } else if (name === "folder") {
      put("risu_folder", typeof v === "string" && folders.has(v) ? folders.get(v)! : v, "/folder");
    } else if (name === "loreCache") {
      rec.add({ step, kind: "info", path: at, before: clone(v), after: undefined, specRef: "§4",
        message: "This RisuAI entry's loreCache (a cache RisuAI rebuilds) was dropped." });
    } else if (name === "ccedit") {
      lost("ccedit", v, "uses the name ccedit, which is reserved");
    } else {
      put(name, v, pointer(name));
    }
  }
  // Mode constant is RisuAI's other way of saying always active.
  if (e.mode === "constant") row.constant = true;
  if (isFolder(e)) put("risu_folder", typeof e.key === "string" ? (folders.get(e.key) ?? "Folder") : "Folder", "/comment");
  if (e.mode === "child" && typeof e.id === "string" && e.id !== "") put("risu_child_of", e.id, "/id");
  // RisuAI's V3 export writes use_regex on every entry, and every entry enabled (RisuAI has no switch for that).
  if (!Object.hasOwn(e, "useRegex")) row.use_regex = false;
  row.enabled = true;
  return row;
}

/**
 * RisuAI loreBook entries (a lorebook file's `data`, a module's `lorebook`) as V2 entries. `holder` is the book the
 * entries go in (an entry that isn't an object is kept in its extensions.ccedit.original under `sourceAt/<i>`), `at`
 * the V4 pointer of its entries.
 */
export function risuEntries(rows: readonly Json[], holder: JsonObject, sourceAt: string, at: string, step: string, rec: Recorder): JsonObject[] {
  const folders = new Map<string, string>();
  for (const e of rows) {
    if (isObject(e) && isFolder(e) && typeof e.key === "string" && !folders.has(e.key)) {
      folders.set(e.key, (typeof e.comment === "string" ? e.comment.trim() : "") || "Folder");
    }
  }
  const dropped: Json[] = [];
  rows.forEach((e, i) => {
    if (isObject(e)) return;
    dropped.push(clone(e));
    keepOriginal(holder, `${sourceAt}/${i}`, clone(e));
  });
  if (dropped.length) {
    rec.add({ step, kind: "loss", path: at, before: dropped, after: undefined, specRef: "§8.2",
      message: `${dropped.length} RisuAI entries weren't objects and were left out; they are kept in extensions.ccedit.original.` });
  }
  const objects = rows.filter(isObject);
  if (objects.some(isFolder)) {
    rec.add({ step, kind: "info", path: at, before: undefined, after: undefined, specRef: "§4",
      message: "V4 has no lorebook folders: each RisuAI folder is kept as an entry, and it and its entries carry the folder's name in extensions.risu_folder." });
  }
  return objects.map((e, i) => asV2Entry(e, folders, `${at}/${i}`, step, rec));
}

/** A RisuAI lorebook file (`{type: "risu", ver: 1, data: [...]}`) as the V2 lorebook its entries make, and the
 * changes recorded (phase 7 §4). The book is named after the file; the file's other fields go to
 * extensions.risuai. */
export function risuLorebookAsV2(json: JsonObject, rec: Recorder, fileName?: string): JsonObject {
  rec.add({ step: "risu-lorebook", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "§4",
    message: "Read as a RisuAI lorebook" });
  const risuai: JsonObject = {};
  const book: JsonObject = { entries: [], extensions: { risuai } };
  for (const [k, v] of Object.entries(json)) if (k !== "data") own(risuai, k, clone(v));
  const stem = fileStem(fileName);
  if (stem !== "") {
    book.name = stem;
    rec.add({ step: "risu-lorebook", kind: "mechanical", path: "/data/name", before: undefined, after: stem, specRef: "§4",
      message: "A RisuAI lorebook file has no name; it is named from the file name." });
  }
  book.entries = risuEntries(Array.isArray(json.data) ? json.data : [], book, "/data", "/data/entries", "risu-lorebook", rec);
  return book;
}
```

`packages/core/src/lift/risu-module.ts` — Create with exactly:

```ts
import { clone, isObject, own, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { fileStem, risuEntries } from "./risu-lorebook.ts";

/** Module fields with a lorebook home; every other one goes to extensions.risuai. */
const BOOK_FIELDS = new Set(["name", "description", "lorebook"]);

/** The bytes a `data:…;base64,` URI holds, counted from its text. */
function dataUriBytes(uri: string): number {
  const b64 = uri.slice(uri.indexOf(",") + 1);
  const pad = b64.endsWith("==") ? 2 : b64.endsWith("=") ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - pad;
}

/**
 * A RisuAI module (`{type: "risuModule", module}`, or the module's fields beside `type`; a `.risum` and a module
 * CHARX arrive here as that JSON, their files inlined as data URIs) as the V2 lorebook its lorebook makes (phase 7
 * §4): name, description and entries; every other module field kept in extensions.risuai.
 */
export function risuModuleAsV2(json: JsonObject, rec: Recorder, fileName?: string): JsonObject {
  rec.add({ step: "risu-module", kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: "§4",
    message: "Read as a RisuAI module" });
  const wrapped = isObject(json.module);
  const module: JsonObject = wrapped ? (json.module as JsonObject) : json;
  const risuai: JsonObject = { type: clone(json.type!) };
  const book: JsonObject = { entries: [], extensions: { risuai } };
  // Beside a wrapped module, anything but type and module isn't the module's: kept, and said.
  if (wrapped) {
    for (const [k, v] of Object.entries(json)) {
      if (k === "type" || k === "module") continue;
      keepOriginal(book, pointer(k), clone(v));
      rec.add({ step: "risu-module", kind: "loss", path: "/data", before: v, after: undefined, specRef: "§4",
        message: `The file's ${k} sits beside the module, not in it; it is kept in extensions.ccedit.original.` });
    }
  }
  const at = (k: string) => (wrapped ? pointer("module", k) : pointer(k));
  const kept: string[] = [];
  for (const [k, v] of Object.entries(module)) {
    if (k === "type" && !wrapped) continue;
    if (BOOK_FIELDS.has(k)) continue;
    own(risuai, k, clone(v));
    kept.push(k);
  }
  for (const k of ["name", "description"] as const) {
    const v = module[k];
    if (typeof v === "string") book[k] = v;
    else if (v !== undefined) {
      keepOriginal(book, at(k), clone(v));
      rec.add({ step: "risu-module", kind: "loss", path: `/data/${k}`, before: v, after: undefined, specRef: "§2.3",
        message: `The module's ${k} wasn't text and was read as absent; it is kept in extensions.ccedit.original.` });
    }
  }
  if (typeof book.name !== "string" && fileStem(fileName) !== "") {
    book.name = fileStem(fileName);
    rec.add({ step: "risu-module", kind: "mechanical", path: "/data/name", before: undefined, after: book.name, specRef: "§4",
      message: "The module has no name; it is named from the file name." });
  }
  const lore = module.lorebook;
  if (lore !== undefined && !Array.isArray(lore)) {
    keepOriginal(book, at("lorebook"), clone(lore));
    rec.add({ step: "risu-module", kind: "loss", path: "/data/entries", before: lore, after: [], specRef: "§2.3",
      message: "The module's lorebook wasn't a list and was read as empty; it is kept in extensions.ccedit.original." });
  }
  book.entries = risuEntries(Array.isArray(lore) ? lore : [], book, at("lorebook"), "/data/entries", "risu-module", rec);
  const unused = kept.filter((k) => k !== "assets");
  if (unused.length) {
    rec.add({ step: "risu-module", kind: "info", path: "/data/extensions/risuai", before: undefined, after: undefined, specRef: "§4",
      message: `The module's ${unused.join(", ")} ${unused.length === 1 ? "is" : "are"} kept in extensions.risuai; ccedit doesn't use ${unused.length === 1 ? "it" : "them"}.` });
  }
  const files = (Array.isArray(module.assets) ? module.assets : [])
    .flatMap((row) => (Array.isArray(row) && typeof row[1] === "string" && row[1].startsWith("data:") ? [row[1]] : []));
  if (files.length) {
    const bytes = files.reduce((sum, uri) => sum + dataUriBytes(uri), 0);
    rec.add({ step: "risu-module", kind: "info", path: "/data/extensions/risuai/assets", before: undefined, after: undefined, specRef: "§4",
      message: `${files.length} asset file${files.length === 1 ? " is" : "s are"} kept in extensions.risuai.assets as data URIs (${bytes} bytes in all).` });
  }
  return book;
}
```

`packages/core/src/lift/lift.ts` — replace Task 0's two `notYet` placeholders in `FIRST_STEPS` (no other liftJson change; `report.form` stays the detected form):

```diff
diff --git a/packages/core/src/lift/lift.ts b/packages/core/src/lift/lift.ts
index 74b0621..0e9e445 100644
--- a/packages/core/src/lift/lift.ts
+++ b/packages/core/src/lift/lift.ts
@@ -11,6 +11,8 @@ import { tidyOwnNamespaces } from "./namespace.ts";
 import { restoreKeptV4 } from "./kept-v4.ts";
 import { worldInfoAsV2 } from "./world-info.ts";
 import { agnaiCharacterAsV3, agnaiMemoryAsV2, agnaiTextgenAsV3 } from "./agnai.ts";
+import { risuLorebookAsV2 } from "./risu-lorebook.ts";
+import { risuModuleAsV2 } from "./risu-module.ts";
 
 export interface LiftOptions {
   /** Apply the Appendix F readings (SillyTavern and RisuAI settings) as judgements. Default true. */
@@ -43,8 +45,9 @@ const FIRST_STEPS: Record<Exclude<SourceForm, ReadDirectly>, FirstStep> = {
   "agnai-character": (json, rec) => ({ read: agnaiCharacterAsV3(json, rec), form: "v3" }),
   "agnai-textgen": (json, rec) => ({ read: agnaiTextgenAsV3(json, rec), form: "v3" }),
   "agnai-memory": (json, rec) => ({ read: agnaiMemoryAsV2(json, rec), form: "lorebook-v2" }),
-  "risu-lorebook": notYet("risu-lorebook"),
-  "risu-module": notYet("risu-module"),
+  // RisuAI's lorebook files and modules are first read as the V2 lorebook RisuAI's own V3 export writes.
+  "risu-lorebook": (json, rec, options) => ({ read: risuLorebookAsV2(json, rec, options.fileName), form: "lorebook-v2" }),
+  "risu-module": (json, rec, options) => ({ read: risuModuleAsV2(json, rec, options.fileName), form: "lorebook-v2" }),
   "voxta-character": notYet("voxta-character"),
   "voxta-book": notYet("voxta-book"),
 };
```

Run `npx vitest run packages/core/test/risu-lift.test.ts` → 24 tests passed.

- [ ] **Step 9: failing CLI tests.** `packages/cli/test/risu.test.ts` — Create with exactly:

```ts
import { expect, test } from "vitest";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { liftFile, type JsonObject } from "@ccedit/core";
import { cliKeeping, treeFiles, workspace } from "./helpers.ts";

const at = (name: string) => fileURLToPath(new URL(`../../../fixtures/apps/risu/${name}`, import.meta.url));
const FIXTURES = [
  { name: "saltmarsh-lore.json", form: "risu-lorebook", container: "json", payload: "json-file", out: "saltmarsh-lore.v4.json", title: "saltmarsh-lore" },
  { name: "harbour-rules.json", form: "risu-module", container: "json", payload: "json-file", out: "harbour-rules.v4.json", title: "Harbour rules" },
  { name: "tidewatch.risum", form: "risu-module", container: "risum", payload: "risum", out: "tidewatch.v4.json", title: "Tidewatch harbour" },
  { name: "tidewatch.module.charx", form: "risu-module", container: "charx", payload: "risum:module.risum", out: "tidewatch.module.v4.json", title: "Tidewatch tides" },
];

for (const f of FIXTURES) {
  test(`inspect reads ${f.name} as ${f.form}`, async () => {
    const file = at(f.name);
    const text = await cliKeeping([file], "inspect", file);
    expect(text.code).toBe(0);
    expect(text.out).toContain(`form       ${f.form}`);
    expect(text.out).toContain(`container  ${f.container}; payloads: ${f.payload} (chosen)`);
    const json = await cliKeeping([file], "inspect", "--json", file);
    expect(JSON.parse(json.out)[0]).toMatchObject({ file, form: f.form, container: f.container });
  });

  test(`upgrade writes ${f.name} as a V4 lorebook that validates and re-reads with nothing to change`, async () => {
    const file = at(f.name);
    const w = await workspace();
    const r = await cliKeeping([file], "upgrade", file, "-o", w.outDir);
    expect(r.code).toBe(0);
    const out = join(w.outDir, f.out);
    const doc = JSON.parse(await readFile(out, "utf8")) as JsonObject;
    expect(doc).toMatchObject({ spec: "lorebook_v4", spec_version: "4.0", data: { name: f.title } });
    expect(((doc.data as JsonObject).extensions as JsonObject).ccedit).toMatchObject({ source: { fileName: f.name, form: f.form } });
    const again = liftFile(new Uint8Array(await readFile(out)), f.out);
    expect(again.report.form).toBe("lorebook-v4");
    expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
    const v = await cliKeeping([out], "validate", out);
    expect(v.code).toBe(0);
  });
}

test("upgrade keeps a .risum's asset files in the output as data URIs", async () => {
  const file = at("tidewatch.risum");
  const w = await workspace();
  expect((await cliKeeping([file], "upgrade", file, "-o", w.outDir)).code).toBe(0);
  const doc = JSON.parse(await readFile(join(w.outDir, "tidewatch.v4.json"), "utf8")) as JsonObject;
  const assets = (((doc.data as JsonObject).extensions as JsonObject).risuai as JsonObject).assets as string[][];
  expect(assets.map((a) => [a[0], a[1]!.slice(0, a[1]!.indexOf(",") + 1), a[2]])).toEqual([
    ["lamp.png", "data:image/png;base64,", "png"], ["bell.mp3", "data:audio/mpeg;base64,", "mp3"],
  ]);
});

test("a damaged .risum fails with RisuAI's message; the batch goes on", async () => {
  const w = await workspace();
  const bytes = new Uint8Array(await readFile(at("tidewatch.risum")));
  const bad = join(w.root, "broken.risum");
  await writeFile(bad, bytes.subarray(0, 50));
  const good = at("saltmarsh-lore.json");
  const r = await cliKeeping([bad, good], "upgrade", bad, good, "-o", w.outDir);
  expect(r.code).not.toBe(0);
  expect(r.out + r.err).toContain("That RisuAI module is damaged.");
  expect(JSON.parse(await readFile(join(w.outDir, "saltmarsh-lore.v4.json"), "utf8"))).toMatchObject({ spec: "lorebook_v4" });
});

test("a directory of inputs picks up .risum files", async () => {
  const w = await workspace();
  const dir = join(w.root, "risu");
  await mkdir(dir);
  await copyFile(at("tidewatch.risum"), join(dir, "tidewatch.risum"));
  const r = await cliKeeping([join(dir, "tidewatch.risum")], "inspect", "--json", dir);
  expect(r.code).toBe(0);
  expect(JSON.parse(r.out)).toEqual([expect.objectContaining({ form: "risu-module", container: "risum" })]);
});

test("upgrade --format folder records a .risum's lorebook as a JSON container, and pack writes it back", async () => {
  const file = at("tidewatch.risum");
  const w = await workspace();
  expect((await cliKeeping([file], "upgrade", file, "-o", w.outDir, "--format", "folder")).code).toBe(0);
  const folder = join(w.outDir, "tidewatch.v4");
  expect(JSON.parse(await readFile(join(folder, "ccedit-folder.json"), "utf8"))).toMatchObject({ kind: "lorebook", container: "json" });
  const packed = join(w.root, "packed");
  const r = await cliKeeping(await treeFiles(folder), "pack", folder, "-o", packed);
  expect(r.code).toBe(0);
  expect(JSON.parse(await readFile(join(packed, "tidewatch.v4.json"), "utf8"))).toMatchObject({ spec: "lorebook_v4", data: { name: "Tidewatch harbour" } });
});
```

Run `npx vitest run packages/cli/test/risu.test.ts` → 1 failed, 11 passed: `a directory of inputs picks up .risum files` (`AssertionError: expected 1 to be +0`).

- [ ] **Step 10: `.risum` in a directory walk.** `packages/cli/src/inputs.ts`:

```diff
diff --git a/packages/cli/src/inputs.ts b/packages/cli/src/inputs.ts
index 6294276..2a75d03 100644
--- a/packages/cli/src/inputs.ts
+++ b/packages/cli/src/inputs.ts
@@ -3,7 +3,8 @@ import { dirname, extname, join, relative } from "node:path";
 import { FOLDER_META, ReadError } from "@ccedit/core";
 import type { Io } from "./io.ts";
 
-export const CARD_EXTENSIONS = new Set([".png", ".apng", ".json", ".charx"]);
+/** Files a directory walk picks up: cards, lorebooks and RisuAI modules (.risum). */
+export const CARD_EXTENSIONS = new Set([".png", ".apng", ".json", ".charx", ".risum"]);
 
 export interface ExpandProblem {
   path: string;
```

Run `npx vitest run packages/cli/test/risu.test.ts` → 12 tests passed.

- [ ] **Step 11: everything.** `pnpm typecheck` → exit 0; `pnpm test` → all passed; `pnpm build:web && pnpm build:offline` → both build.

- [ ] **Step 12: commit.**

```bash
git add packages/core/src/container/rpack-table.json packages/core/src/container/rpack-table.md packages/core/src/container/rpack.ts \
  packages/core/src/container/risum.ts packages/core/src/container/unpack.ts packages/core/src/lift/risu-lorebook.ts \
  packages/core/src/lift/risu-module.ts packages/core/src/lift/lift.ts packages/core/src/lift/file.ts packages/core/src/errors.ts \
  packages/core/src/index.ts packages/core/tsconfig.json packages/workspace/src/types.ts packages/cli/src/commands/convert.ts \
  packages/cli/src/inputs.ts packages/core/test/rpack.test.ts packages/core/test/risum.test.ts packages/core/test/risu-lift.test.ts \
  packages/core/test/helpers/risum.ts packages/core/test/helpers/risu-fixtures.ts packages/cli/test/risu.test.ts fixtures/apps/risu
git commit -m "Read RisuAI lorebooks and modules (.risum, JSON, module CHARX) with RPack"
```

### Task 3: Core: Voxta package container, character and book steps

**Goal:** `.voxpkg` packages and Voxta's loose `.zip` export import through `unpackItems` / `liftFileItems` as one item per character and per memory book. `container/voxpkg.ts` reads the zip's members. `lift/voxta.ts` holds the first lift steps `voxta-character` / `voxta-book`, which turn each item into the V3 card or lorebook the existing steps upgrade (§2.2, §5). `.voxpak` and `.vxz` are refused.

**Files:**
- Create: `packages/core/src/container/voxpkg.ts` (`isVoxtaPackage`, `voxtaItems`, `refuseVoxtaName`, `VoxtaItem`), `packages/core/src/lift/voxta.ts` (`voxtaCharacterAsV3`, `voxtaBookAsV3`, `unixSeconds`)
- Create: `packages/core/test/helpers/voxta-fixtures.ts` (the fixture generator, also imported by the tests), `fixtures/apps/voxta/harbour.voxpkg` and `fixtures/apps/voxta/harbour-export.zip` (both written by that generator)
- Modify: `packages/core/src/container/unpack.ts` (`unzipMembers`, the `voxpkg-file` payload location, the Voxta branch of `unpackItems`), `packages/core/src/lift/file.ts` (`refuseVoxtaName` first in `liftFile` and `liftFileItems`; `describe` prints `voxpkg-file:<path>`), `packages/core/src/lift/lift.ts` (the two first steps), `packages/core/src/errors.ts` (`ReadErrorCode` gains `"unsupported"`), `packages/core/src/index.ts` (exports `container/voxpkg.ts`)
- Test: `packages/core/test/voxta.test.ts`

**Acceptance Criteria:**
- [ ] `isVoxtaPackage(members)` is true for a zip with a `Characters/<id>/character.json`, or a root `package.json` whose `$type` is `"package"`. It is false for a zip with a root `card.json` or `card_v4.json` (CHARX), for a zip with books only, and for an ordinary zip. On a non-Voxta zip, `unpackItems` returns exactly `[{ ...unpack(bytes), item: null }]` or throws what `unpack` throws. PNG, JSON and CHARX cards are unchanged.
- [ ] Item order is: the entry character first (`package.json` `EntryResource.Id`), then the other characters, then every book, each in archive order. The fixture package gives `Mira, Tomas, Saltmarsh, Mira's memories`, with the GUIDs as ids and `Name` as labels. The loose export (no `package.json`) gives `Tomas, Mira, …`. A repeated GUID gets `#2`. A missing `Id` falls back to the folder name, and a missing `Name` labels the item by its id.
- [ ] Character mapping (§5): `Name`, `Label`→`nickname`, `Profile`→`description`, `Description`→`appearance`, `Personality`, `Scenario`, `FirstMessage`→`first_mes`, `AlternativeFirstMessages`→`alternate_greetings`, `MessageExamples`→`mes_example`, `SystemPrompt`, `PostHistoryInstructions`, `CreatorNotes`, `Creator`, `Tags`, `Version`→`character_version`. `DateCreated`/`DateModified` (ISO 8601) become unix seconds. A valid `Culture` becomes `language`. Every other key, plus the package, the scenarios and the collections, goes to `extensions.voxta`. `ExplicitContent: true` gives one `info` change on `/data/rating` and the rating is never set.
- [ ] Macros: `{{ char }}` / `{{ user }}` (any spacing, any case) become `{{char}}` / `{{user}}` in the template texts and entry contents, with one `mechanical` change per text. Any other Scriban expression is left as it is, and one `info` change lists the texts that hold one.
- [ ] Books: a character's `character_book` is its `MemoryBooks` in order, merged (with an `info` change) when there are several. Each book is also its own lorebook item. Item mapping: `Keywords`→`keys`, `Text`→`content`, `Deleted`→`enabled` negated (the entry is kept), `Weight`→`extensions.voxta.weight`, and `insertion_order` by rank (lowest weight 1, no weight 0). Every other item key goes to the entry's `extensions.voxta`.
- [ ] Pictures and files: a PNG thumbnail becomes `binaries.image` with the icon `ccdefault:`. Any other thumbnail becomes the icon asset `embeded://thumbnail.<ext>`. Each `Assets/**` file becomes an `other` asset at `embeded://Assets/<safe path>`, and its `name` keeps the path as written. Files no character claims travel with the first item. A CHARX export carries every file.
- [ ] The first change of every item is `voxta-character` / `voxta-book` `mechanical` "Read as a Voxta character" / "Read as a Voxta memory book". `$ccedit_voxta` never appears in the output.
- [ ] Nothing is lost: a wrong-typed mapped field is read as absent, recorded as a `loss`, and kept under `extensions.ccedit.original` by its source pointer (`/Profile`, `/Keywords`, …). A null is read as absent (`info`). Properties check characters and book items.
- [ ] `liftFileItems(bytes, "x.voxpak")` and `"x.vxz"`, and `liftFile` on either, throw `ReadError("unsupported", "Voxta's .voxpak format isn't documented; export as .zip from Voxta instead")` (`.vxz` names itself). A non-JSON member throws `bad-json`, and a package with no item throws `no-card`. The CHARX expansion limit applies.
- [ ] `liftFileItems` on the package gives 4 items: `container: "charx"`, payload `voxpkg-file:<member>`, and the whole file's sha256. `liftFile` on it throws `ReadError("multiple", …)`, and on a one-character zip it lifts that character.

**Verify:** `npx vitest run packages/core/test/voxta.test.ts` → 1 file, 47 tests passed; `pnpm typecheck` → exit 0; `pnpm test` → all passed (on Tasks 0–2 at `154db6c`: 131 files, 1940 passed, 8 skipped).

**Steps:**

- [ ] **Step 1: the fixture generator.** `packages/core/test/helpers/voxta-fixtures.ts`: create it with exactly the content below. It builds both archives from the public field list (no real export exists). The test imports its constants and checks that the committed archives hold its members.

```ts
// The hand-built Voxta fixtures (phase 7 §7), made from the public field list (no real export was available; see
// the spec's §5). Run `node packages/core/test/helpers/voxta-fixtures.ts` to rewrite fixtures/apps/voxta/; the tests
// check the committed archives hold exactly the members this makes, in order and byte for byte (zip stores member
// times in local time, so the archive bytes themselves depend on the time zone they were made in).
import { mkdirSync, writeFileSync } from "node:fs";
import { zipSync, type Zippable } from "fflate";
import { makePng } from "./png.ts";

export const PKG = "5a0c1e2d-0000-4000-8000-000000000001";
export const MIRA = "6b1d2f3e-0000-4000-8000-000000000002";
export const TOMAS = "7c2e3a4f-0000-4000-8000-000000000003";
export const SHARED = "8d3f4b5a-0000-4000-8000-000000000004";
export const MIRA_BOOK = "9e4a5c6b-0000-4000-8000-000000000005";
export const SCENARIO = "af5b6d7c-0000-4000-8000-000000000006";
export const COLLECTION = "b06c7e8d-0000-4000-8000-000000000007";

const enc = (s: string) => new TextEncoder().encode(s);
const json = (v: unknown) => enc(`${JSON.stringify(v, null, 2)}\n`);
/** A JPEG's start and end markers around a JFIF header: enough for a file that is "a JPEG" by its bytes. */
export const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]);
export const WAV = enc("RIFF\x24\x00\x00\x00WAVEfmt ");

export const packageJson = {
  $type: "package", Id: PKG, Name: "Harbour Folk", Version: "1.0.0", Description: "Two people of Saltmarsh and what they know.",
  Creator: "ccedit fixtures", ExplicitContent: false, EntryResource: { Kind: 1, Id: MIRA }, ThumbnailResource: { Kind: 1, Id: MIRA },
  DateCreated: "2025-03-01T10:00:00Z", DateModified: "2025-04-02T08:30:15.1234567+02:00",
};

export const miraJson = {
  $type: "character", Id: MIRA, PackageId: PKG, Name: "Mira", Label: "Mira of the toll house", Version: "1.2",
  DateCreated: "2025-03-01T10:00:00Z", DateModified: "2025-04-02T08:30:15.1234567+02:00", ImportedFrom: "ccedit fixtures",
  Creator: "Fixture Maker", CreatorNotes: "Hand-built from the public field list.", Tags: ["harbour", "toll"],
  ExplicitContent: true, Culture: "en-US", Thumbnail: { RandomizedETag: "abc123", ContentType: "image/png" },
  Description: "Grey cloak, salt-stained boots. {{ char }} wears a brass key.",
  Personality: "Patient, with a dry humour.",
  Profile: "{{ char }} keeps the toll house on the causeway and knows every boat. {{ User }} is a traveller.",
  MessageExamples: "{{ user }}: Toll?\n{{ char }}: Two coppers.",
  Scenario: "High tide; {{ user }} waits at the toll house.",
  FirstMessage: "{{ char }} looks up. \"Tide's in.\"",
  AlternativeFirstMessages: ["\"Two coppers, {{ user }}.\"", "{{ if user_name }}Welcome back.{{ else }}Who goes there?{{ end }}"],
  SystemPrompt: "You are {{ char }}.", PostHistoryInstructions: "Stay in character.",
  Context: "The causeway floods twice a day.", Instructions: "Greet {{ user }} by name.",
  UserNameOverride: "Traveller", UserDescriptionOverride: "A stranger with a heavy pack.",
  TextToSpeech: [{ Voice: { label: "Mira", parameters: { VoiceBackend: "F5", Filename: "VoiceSamples/mira.wav" } }, Service: { ServiceName: "F5TTS", ServiceId: "svc-1" } }],
  Scripts: [{ Name: "index", Content: "export function trigger(e) {}" }], Augmentations: [], SystemPromptOverrideType: 0,
  ChatStyle: 1, EnableThinkingSpeech: false, NotifyUserAwayReturn: true, TimeAware: true, MaxTokens: 200, MaxSentences: 4,
  MemoryBooks: [MIRA_BOOK, SHARED], UseMemory: true, FavouriteColour: "teal",
};

export const tomasJson = {
  $type: "character", Id: TOMAS, PackageId: PKG, Name: "Tomas", Profile: "Tomas mends nets on the quay.",
  Personality: "Gruff.", FirstMessage: "Mind the nets.", Tags: ["harbour"], Culture: "harbour speak", MemoryBooks: [SHARED],
};

export const sharedBook = {
  $type: "book", Id: SHARED, PackageId: PKG, Name: "Saltmarsh", Description: "The town and its tides.", Version: "1.0",
  Creator: "ccedit fixtures", ExplicitContent: false, DateCreated: "2025-03-01T10:00:00Z", DateModified: "2025-03-02T10:00:00Z",
  Items: [
    { Id: "item-1", Keywords: ["causeway", "road"], Text: "The causeway floods at high tide; {{ user }} must wait.", Weight: 2, Deleted: false, CreatedAt: "2025-03-01T10:00:00Z", LastUpdated: "2025-03-01T10:00:00Z" },
    { Id: "item-2", Keywords: ["harbour"], Text: "The harbour silts up every spring.", Weight: 5, Deleted: false, CreatedAt: "2025-03-01T10:00:00Z", LastUpdated: "2025-03-01T10:00:00Z" },
    { Id: "item-3", Keywords: ["smugglers"], Text: "Nobody admits to knowing the smugglers.", Weight: 2, Deleted: true, CreatedAt: "2025-03-01T10:00:00Z", LastUpdated: "2025-03-01T11:00:00Z", DeletedAt: "2025-03-01T11:00:00Z" },
  ],
};

export const miraBook = {
  $type: "book", Id: MIRA_BOOK, PackageId: PKG, Name: "Mira's memories",
  Items: [{ Id: "item-4", Keywords: ["key"], Text: "{{ char }} lost the old key once.", Weight: 1 }],
};

export const scenarioJson = {
  $type: "scenario", Id: SCENARIO, Name: "Night crossing", Description: "{{ user }} must cross before the tide.",
  Roles: [{ Name: "Keeper", Description: "Keeps the toll house.", DefaultCharacterId: MIRA, EnabledOnStart: true }], MemoryBooks: [SHARED],
};

export const collectionJson = {
  $type: "collection", Id: COLLECTION, Name: "Harbour",
  Root: { Folders: [{ Name: "People", Items: [{ Resource: { Kind: 1, Id: MIRA } }, { Resource: { Kind: 1, Id: TOMAS } }], Folders: [] }] },
};

/** The members, in archive order (Tomas before Mira, so the entry character's move to the front shows). */
function members(withPackage: boolean): Zippable {
  return {
    ...(withPackage ? { "package.json": json(packageJson) } : {}),
    [`Characters/${TOMAS}/character.json`]: json(tomasJson),
    [`Characters/${TOMAS}/thumbnail.jpg`]: JPEG,
    [`Characters/${MIRA}/character.json`]: json(miraJson),
    [`Characters/${MIRA}/thumbnail.png`]: makePng(),
    [`Characters/${MIRA}/Assets/Avatars/Default/smile.png`]: makePng(),
    [`Characters/${MIRA}/Assets/VoiceSamples/mira.wav`]: WAV,
    [`Characters/${MIRA}/Assets/VoiceSamples/mira.wav.ref_text.txt`]: enc("Two coppers."),
    [`Characters/${MIRA}/Assets/Misc/old map.webp`]: enc("RIFF\x00\x00\x00\x00WEBP"),
    [`Books/${SHARED}/book.json`]: json(sharedBook),
    [`MemoryBooks/${MIRA_BOOK}/book.json`]: json(miraBook),
    [`Scenarios/${SCENARIO}/scenario.json`]: json(scenarioJson),
    [`Scenarios/${SCENARIO}/thumbnail.png`]: makePng(),
    [`Collections/${COLLECTION}/collection.json`]: json(collectionJson),
  };
}

/** A fixed date in every member, so the archives are the same bytes on every run. */
const MTIME = new Date("2025-04-02T00:00:00Z");

/** The fixture files by name: a .voxpkg with package.json, and Voxta's loose .zip export (the same, without it). */
export function voxtaFixtures(): Record<string, Uint8Array> {
  return {
    "harbour.voxpkg": zipSync(members(true), { mtime: MTIME }),
    "harbour-export.zip": zipSync(members(false), { mtime: MTIME }),
  };
}

if (import.meta.main) {
  const dir = new URL("../../../../fixtures/apps/voxta/", import.meta.url);
  mkdirSync(dir, { recursive: true });
  for (const [name, bytes] of Object.entries(voxtaFixtures())) writeFileSync(new URL(name, dir), bytes);
}
```

Run `node packages/core/test/helpers/voxta-fixtures.ts` → it writes `fixtures/apps/voxta/harbour.voxpkg` (14 members) and `fixtures/apps/voxta/harbour-export.zip` (13 members, no `package.json`); `unzip -l fixtures/apps/voxta/harbour.voxpkg | tail -1` → `14 files`. (Zip member times are local time, so the archive bytes depend on the machine's time zone; the test compares members, not archive bytes.)

- [ ] **Step 2: failing tests.** `packages/core/test/voxta.test.ts`: create it with exactly:

```ts
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import fc from "fast-check";
import { strToU8, unzipSync, zipSync } from "fflate";
import { isVoxtaPackage, refuseVoxtaName, voxtaItems } from "../src/container/voxpkg.ts";
import { unpack, unpackItems } from "../src/container/unpack.ts";
import { liftFile, liftFileItems } from "../src/lift/file.ts";
import { liftJson } from "../src/lift/lift.ts";
import { unixSeconds, voxtaBookAsV3, voxtaCharacterAsV3 } from "../src/lift/voxta.ts";
import { detect } from "../src/detect.ts";
import { Recorder } from "../src/recorder.ts";
import { languageTag } from "../src/text.ts";
import { ReadError } from "../src/errors.ts";
import { validate } from "../src/validate/index.ts";
import { writeV4 } from "../src/write/write.ts";
import { deepEqual, type Json, type JsonObject } from "../src/json.ts";
import { makePng, cardChunk } from "./helpers/png.ts";
import {
  COLLECTION, JPEG, MIRA, MIRA_BOOK, SCENARIO, SHARED, TOMAS, miraJson, packageJson, sharedBook, voxtaFixtures,
} from "./helpers/voxta-fixtures.ts";

const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`../../../fixtures/apps/voxta/${name}`, import.meta.url)));
const PACKAGE = "harbour.voxpkg";
const EXPORT = "harbour-export.zip";
const membersOf = (bytes: Uint8Array) => new Map(Object.entries(unzipSync(bytes)));
const zip = (files: Record<string, unknown>) =>
  zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, v instanceof Uint8Array ? v : strToU8(JSON.stringify(v))])));
const dataOf = (doc: JsonObject) => doc.data as JsonObject;
const voxtaOf = (holder: JsonObject) => (holder.extensions as JsonObject).voxta as JsonObject;
const codeOf = (f: () => unknown): string => {
  try {
    f();
  } catch (e) {
    return e instanceof ReadError ? `${e.code}: ${e.message}` : String(e);
  }
  return "none";
};
const items = (name: string) => liftFileItems(fixture(name), name);

describe("the fixtures", () => {
  test("are what the generator makes (members, in order, byte for byte)", () => {
    for (const [name, bytes] of Object.entries(voxtaFixtures())) {
      const made = unzipSync(bytes);
      const committed = unzipSync(fixture(name));
      expect(Object.keys(committed)).toEqual(Object.keys(made));
      for (const [path, data] of Object.entries(made)) expect(committed[path], path).toEqual(data);
    }
  });
  test("the export is the package without package.json", () => {
    expect([...membersOf(fixture(EXPORT)).keys()]).toEqual([...membersOf(fixture(PACKAGE)).keys()].filter((p) => p !== "package.json"));
  });
});

describe("detection", () => {
  test("a package and the loose export are Voxta packages", () => {
    expect(isVoxtaPackage(membersOf(fixture(PACKAGE)))).toBe(true);
    expect(isVoxtaPackage(membersOf(fixture(EXPORT)))).toBe(true);
  });
  test("a root package.json of $type package is enough; another $type, books alone or broken JSON are not", () => {
    expect(isVoxtaPackage(membersOf(zip({ "package.json": { $type: "package" }, [`Books/${SHARED}/book.json`]: sharedBook })))).toBe(true);
    expect(isVoxtaPackage(membersOf(zip({ "package.json": { $type: "other" } })))).toBe(false);
    expect(isVoxtaPackage(membersOf(zip({ [`Books/${SHARED}/book.json`]: sharedBook })))).toBe(false);
    expect(isVoxtaPackage(new Map([["package.json", strToU8("{nope")]]))).toBe(false);
  });
  test("a CHARX is never a package, even with a Characters folder", () => {
    expect(isVoxtaPackage(membersOf(zip({ "card.json": { spec: "chara_card_v3", data: {} }, [`Characters/${MIRA}/character.json`]: miraJson })))).toBe(false);
    expect(isVoxtaPackage(membersOf(zip({ "card_v4.json": { spec: "chara_card_v4", data: {} }, [`Characters/${MIRA}/character.json`]: miraJson })))).toBe(false);
  });
  test("an ordinary zip reads as before: no card", () => {
    const bytes = zip({ "notes.txt": strToU8("hello"), "Characters/readme.md": strToU8("not a character") });
    expect(codeOf(() => unpackItems(bytes))).toBe(codeOf(() => unpack(bytes)));
    expect(codeOf(() => liftFile(bytes, "a.zip"))).toMatch(/^no-card/);
  });
  test("CHARX, PNG and JSON cards are single items, read exactly as unpack reads them", () => {
    const charx = zip({ "card.json": { spec: "chara_card_v3", spec_version: "3.0", data: { name: "C" } }, "assets/x.png": makePng() });
    const png = makePng([cardChunk("ccv3", { spec: "chara_card_v3", spec_version: "3.0", data: { name: "P" } })]);
    const json = strToU8(JSON.stringify({ spec: "chara_card_v2", data: { name: "J" } }));
    for (const bytes of [charx, png, json]) {
      const got = unpackItems(bytes);
      expect(got).toHaveLength(1);
      expect(got[0]).toEqual({ ...unpack(bytes), item: null });
    }
    expect(liftFileItems(charx, "c.charx")).toEqual([{ ...liftFile(charx, "c.charx"), item: null }]);
  });
  test("character.json and book.json detect as the Voxta forms", () => {
    expect(detect(miraJson)).toEqual({ kind: "card", form: "voxta-character", specVersion: null });
    expect(detect(sharedBook)).toEqual({ kind: "lorebook", form: "voxta-book", specVersion: null });
  });
});

describe("items", () => {
  test("package: the entry character first, then the other characters, then the books, labelled by Name", () => {
    expect(items(PACKAGE).map((i) => i.item)).toEqual([
      { id: MIRA, label: "Mira" }, { id: TOMAS, label: "Tomas" }, { id: SHARED, label: "Saltmarsh" }, { id: MIRA_BOOK, label: "Mira's memories" },
    ]);
    expect(items(PACKAGE).map((i) => [i.kind, i.report.form])).toEqual([
      ["card", "voxta-character"], ["card", "voxta-character"], ["lorebook", "voxta-book"], ["lorebook", "voxta-book"],
    ]);
  });
  test("loose export: no package.json, so archive order; the first character holds the scenarios", () => {
    const got = items(EXPORT);
    expect(got.map((i) => i.item!.label)).toEqual(["Tomas", "Mira", "Saltmarsh", "Mira's memories"]);
    expect(Object.keys(voxtaOf(dataOf(got[0]!.doc)))).toEqual(expect.arrayContaining(["scenarios", "collections"]));
    expect(voxtaOf(dataOf(got[1]!.doc))).not.toHaveProperty("scenarios");
    expect(got.every((i) => !("package" in voxtaOf(dataOf(i.doc))))).toBe(true);
  });
  test("voxtaItems: what each item carries", () => {
    const [mira, tomas, shared, own] = voxtaItems(membersOf(fixture(PACKAGE)));
    const extra = mira!.json.$ccedit_voxta as JsonObject;
    expect(mira!.path).toBe(`Characters/${MIRA}/character.json`);
    expect(extra.package).toEqual(packageJson);
    expect((extra.books as JsonObject[]).map((b) => b.Id)).toEqual([MIRA_BOOK, SHARED]);
    expect((extra.scenarios as JsonObject[]).map((s) => s.Id)).toEqual([SCENARIO]);
    expect((extra.collections as JsonObject[]).map((s) => s.Id)).toEqual([COLLECTION]);
    expect(mira!.binaries.image).toEqual(makePng());
    expect(Object.keys(mira!.binaries.assets)).toEqual([
      "embeded://Assets/Avatars/Default/smile.png", "embeded://Assets/VoiceSamples/mira.wav",
      "embeded://Assets/VoiceSamples/mira.wav.ref_text.txt", "embeded://Assets/Misc/old_map.webp",
      `embeded://Scenarios/${SCENARIO}/thumbnail.png`,
    ]);
    expect(tomas!.json.$ccedit_voxta).toEqual({
      books: [sharedBook], package: packageJson,
      assets: [{ type: "icon", uri: "embeded://thumbnail.jpg", name: "main", ext: "jpg" }],
    });
    expect(tomas!.binaries).toEqual({ assets: { "embeded://thumbnail.jpg": JPEG } });
    expect(shared!.json).toEqual({ ...sharedBook, $ccedit_voxta: { package: packageJson } });
    expect(own!.path).toBe(`MemoryBooks/${MIRA_BOOK}/book.json`);
  });
  test("a GUID used twice gets #2; a missing Id falls back to the folder; no Name labels by id", () => {
    const got = voxtaItems(membersOf(zip({
      "Characters/a/character.json": { $type: "character", Id: "same", Name: "One" },
      "Characters/b/character.json": { $type: "character", Id: "same", Name: "Two" },
      "Characters/c/character.json": { $type: "character" },
    })));
    expect(got.map((i) => i.item)).toEqual([{ id: "same", label: "One" }, { id: "same#2", label: "Two" }, { id: "c", label: "c" }]);
  });
  test("a book-only package: the books are the items, the first holds the scenarios and stray files", () => {
    const got = voxtaItems(membersOf(zip({
      "package.json": { $type: "package", Name: "Books" },
      [`Books/${SHARED}/book.json`]: sharedBook,
      [`Scenarios/${SCENARIO}/scenario.json`]: { $type: "scenario", Id: SCENARIO },
      [`Scenarios/${SCENARIO}/thumbnail.png`]: makePng(),
    })));
    expect(got).toHaveLength(1);
    expect(got[0]!.json.$ccedit_voxta).toMatchObject({ scenarios: [{ Id: SCENARIO }], collections: [] });
    const { report } = liftJson(got[0]!.json);
    expect(report.changes.find((c) => c.step === "voxta-book" && /other files/.test(c.message))).toMatchObject({ kind: "info" });
  });
});

describe("character → V4 card", () => {
  const [mira, tomas] = items(PACKAGE);
  test("field by field", () => {
    const data = dataOf(mira!.doc);
    expect(data).toMatchObject({
      name: "Mira", nickname: "Mira of the toll house", character_version: "1.2",
      creation_date: 1740823200, modification_date: 1743575415, creator: "Fixture Maker",
      creator_notes: "Hand-built from the public field list.", tags: ["harbour", "toll"], language: "en-US",
      appearance: "Grey cloak, salt-stained boots. {{char}} wears a brass key.",
      personality: "Patient, with a dry humour.",
      description: "{{char}} keeps the toll house on the causeway and knows every boat. {{user}} is a traveller.",
      mes_example: "{{user}}: Toll?\n{{char}}: Two coppers.",
      scenario: "High tide; {{user}} waits at the toll house.",
      first_mes: "{{char}} looks up. \"Tide's in.\"",
      alternate_greetings: ["\"Two coppers, {{user}}.\"", "{{ if user_name }}Welcome back.{{ else }}Who goes there?{{ end }}"],
      system_prompt: "You are {{char}}.", post_history_instructions: "Stay in character.",
    });
    expect(data.rating).toBeUndefined();
    expect(validate(mira!.doc, "card").filter((d) => d.severity === "error")).toEqual([]);
  });
  test("extensions.voxta keeps every other field, the package, the scenarios and the collections", () => {
    const voxta = voxtaOf(dataOf(mira!.doc));
    const mapped = ["Name", "Label", "Profile", "Description", "Personality", "Scenario", "FirstMessage", "AlternativeFirstMessages",
      "MessageExamples", "SystemPrompt", "PostHistoryInstructions", "CreatorNotes", "Creator", "Tags", "Version", "DateCreated",
      "DateModified", "Culture"];
    const rest = Object.fromEntries(Object.entries(miraJson).filter(([k]) => !mapped.includes(k)));
    expect(voxta).toEqual({
      ...rest, package: packageJson,
      scenarios: [JSON.parse(new TextDecoder().decode(membersOf(fixture(PACKAGE)).get(`Scenarios/${SCENARIO}/scenario.json`)!))],
      collections: [JSON.parse(new TextDecoder().decode(membersOf(fixture(PACKAGE)).get(`Collections/${COLLECTION}/collection.json`)!))],
    });
    expect(voxta.Instructions).toBe("Greet {{ user }} by name."); // kept as Voxta wrote it
  });
  test("a Culture that isn't a language tag stays in extensions.voxta, with an info change", () => {
    const data = dataOf(tomas!.doc);
    expect(data.language).toBeUndefined();
    expect(voxtaOf(data).Culture).toBe("harbour speak");
    expect(tomas!.report.changes.find((c) => c.path === "/data/extensions/voxta/Culture")).toMatchObject({ kind: "info" });
  });
  test("$ccedit_voxta never reaches the output", () => {
    for (const item of items(PACKAGE)) expect(JSON.stringify(item.doc)).not.toContain("$ccedit_voxta");
  });
  test("the input is not changed", () => {
    const [first] = voxtaItems(membersOf(fixture(PACKAGE)));
    const copy = structuredClone(first!.json);
    liftJson(first!.json);
    expect(first!.json).toEqual(copy);
  });
});

describe("macros", () => {
  test("{{ char }} and {{ user }}, spaced and in any case, become {{char}} and {{user}}: one mechanical change per text", () => {
    const { doc, report } = liftJson({ $type: "character", Id: "x", Name: "X", Profile: "{{ CHAR }} and {{user }} and {{  User}}", Scenario: "plain" });
    expect(dataOf(doc).description).toBe("{{char}} and {{user}} and {{user}}");
    const changes = report.changes.filter((c) => c.step === "voxta-character" && c.kind === "mechanical" && c.path !== "/data");
    expect(changes).toEqual([expect.objectContaining({ path: "/data/description", before: "{{ CHAR }} and {{user }} and {{  User}}", after: "{{char}} and {{user}} and {{user}}" })]);
  });
  test("other Scriban expressions are left as they are; one info change lists the texts holding them", () => {
    const [mira] = items(PACKAGE);
    const info = mira!.report.changes.filter((c) => c.step === "voxta-character" && c.kind === "info" && /Scriban/.test(c.message));
    expect(info).toHaveLength(1);
    expect(info[0]!.after).toEqual(["/data/alternate_greetings"]);
    const { report } = liftJson({ $type: "book", Id: "b", Name: "B", Items: [{ Text: "{% for x in y %}{{ x }}{% end %}" }, { Text: "{{ char }} only" }] });
    expect(report.changes.find((c) => /Scriban/.test(c.message))?.after).toEqual(["/data/entries/0/content"]);
  });
});

describe("books", () => {
  const [mira, tomas, shared] = items(PACKAGE);
  test("a character's linked books, merged in MemoryBooks order, with an info change", () => {
    const book = dataOf(mira!.doc).character_book as JsonObject;
    expect(book.name).toBe("Mira's memories + Saltmarsh");
    const entries = book.entries as JsonObject[];
    expect(entries.map((e) => [e.content, e.keys, e.enabled, e.insertion_order, voxtaOf(e).book])).toEqual([
      ["{{char}} lost the old key once.", ["key"], true, 1, MIRA_BOOK],
      ["The causeway floods at high tide; {{user}} must wait.", ["causeway", "road"], true, 2, SHARED],
      ["The harbour silts up every spring.", ["harbour"], true, 3, SHARED],
      ["Nobody admits to knowing the smugglers.", ["smugglers"], false, 2, SHARED],
    ]);
    expect((voxtaOf(book).books as JsonObject[]).map((b) => b.Name)).toEqual(["Mira's memories", "Saltmarsh"]);
    expect(mira!.report.changes.find((c) => c.path === "/data/character_book" && c.kind === "info")!.message).toMatch(/2 memory books .* merged/);
  });
  test("one linked book: its name and description, no merge change", () => {
    const book = dataOf(tomas!.doc).character_book as JsonObject;
    expect([book.name, book.description, (book.entries as JsonObject[]).length]).toEqual(["Saltmarsh", "The town and its tides.", 3]);
    expect(tomas!.report.changes.some((c) => c.path === "/data/character_book" && c.kind === "info")).toBe(false);
  });
  test("a book as its own lorebook item: entry by entry", () => {
    const data = dataOf(shared!.doc);
    expect([data.name, data.description]).toEqual(["Saltmarsh", "The town and its tides."]);
    const entries = data.entries as JsonObject[];
    expect(entries[2]).toMatchObject({ keys: ["smugglers"], content: "Nobody admits to knowing the smugglers.", enabled: false, insertion_order: 1 });
    expect(voxtaOf(entries[2]!)).toEqual({ Id: "item-3", CreatedAt: "2025-03-01T10:00:00Z", LastUpdated: "2025-03-01T11:00:00Z", DeletedAt: "2025-03-01T11:00:00Z", weight: 2 });
    const { Items: _items, Name: _name, Description: _description, ...rest } = sharedBook;
    expect(voxtaOf(data)).toEqual({ ...rest, package: packageJson });
    expect(validate(shared!.doc, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
  });
  test("weight rank: the lowest weight 1, equal weights equal, no weight 0", () => {
    const { doc } = liftJson({ $type: "book", Id: "b", Items: [{ Weight: 10 }, { Weight: -1 }, {}, { Weight: 10 }, { Weight: 0.5 }] });
    expect((dataOf(doc).entries as JsonObject[]).map((e) => e.insertion_order)).toEqual([3, 1, 0, 3, 2]);
  });
  test("a linked book missing from the package is noted; its id stays in MemoryBooks", () => {
    const { report, doc } = liftJson({ $type: "character", Id: "x", Name: "X", MemoryBooks: ["gone"] });
    expect(report.changes.find((c) => c.path === "/data/character_book")).toMatchObject({ kind: "info" });
    expect(dataOf(doc).character_book).toBeUndefined();
    expect(voxtaOf(dataOf(doc)).MemoryBooks).toEqual(["gone"]);
  });
  test("a book linked by no character is still its own item", () => {
    const got = liftFileItems(zip({ [`Characters/${TOMAS}/character.json`]: { $type: "character", Id: TOMAS, Name: "T" }, [`Books/${SHARED}/book.json`]: sharedBook }), "p.zip");
    expect(got.map((i) => [i.item!.label, i.kind])).toEqual([["T", "card"], ["Saltmarsh", "lorebook"]]);
    expect(dataOf(got[0]!.doc).character_book).toBeUndefined();
  });
});

describe("pictures and files", () => {
  const [mira, tomas] = items(PACKAGE);
  test("a PNG thumbnail is the card picture and the main icon (ccdefault:); Assets/** are embedded assets", () => {
    expect(mira!.binaries.image).toEqual(makePng());
    expect(dataOf(mira!.doc).assets).toEqual([
      { type: "icon", uri: "ccdefault:", name: "main", ext: "png" },
      { type: "other", uri: "embeded://Assets/Avatars/Default/smile.png", name: "Assets/Avatars/Default/smile.png", ext: "png" },
      { type: "other", uri: "embeded://Assets/VoiceSamples/mira.wav", name: "Assets/VoiceSamples/mira.wav", ext: "wav" },
      { type: "other", uri: "embeded://Assets/VoiceSamples/mira.wav.ref_text.txt", name: "Assets/VoiceSamples/mira.wav.ref_text.txt", ext: "txt" },
      { type: "other", uri: "embeded://Assets/Misc/old_map.webp", name: "Assets/Misc/old map.webp", ext: "webp" },
      { type: "other", uri: `embeded://Scenarios/${SCENARIO}/thumbnail.png`, name: `Scenarios/${SCENARIO}/thumbnail.png`, ext: "png" },
    ]);
  });
  test("a JPEG thumbnail is the icon asset embeded://thumbnail.jpg; there is no card picture", () => {
    expect(tomas!.binaries.image).toBeUndefined();
    expect(dataOf(tomas!.doc).assets).toEqual([{ type: "icon", uri: "embeded://thumbnail.jpg", name: "main", ext: "jpg" }]);
  });
  test("CHARX export carries every file; JSON export inlines the assets", () => {
    const charx = unzipSync(writeV4(mira!.doc, mira!.binaries, "charx").bytes);
    expect(Object.keys(charx).sort()).toEqual([
      "Assets/Avatars/Default/smile.png", "Assets/Misc/old_map.webp", "Assets/VoiceSamples/mira.wav",
      "Assets/VoiceSamples/mira.wav.ref_text.txt", `Scenarios/${SCENARIO}/thumbnail.png`, "assets/icon/images/main.png", "card_v4.json",
    ]);
    const json = writeV4(tomas!.doc, tomas!.binaries, "json");
    expect(((json.doc.data as JsonObject).assets as JsonObject[])[0]!.uri).toBe(`data:image/jpeg;base64,${JPEG.toBase64()}`);
    expect(writeV4(mira!.doc, mira!.binaries, "png").bytes.length).toBeGreaterThan(0);
  });
  test("an unsafe member path is made safe for the archive; the asset's name keeps it", () => {
    const [got] = voxtaItems(membersOf(zip({
      "Characters/c/character.json": { $type: "character", Id: "c", Name: "C" },
      "Characters/c/Assets/../../evil.png": makePng(),
      "Characters/c/Assets/a b.png": makePng(),
      "Characters/c/Assets/a_b.png": makePng(),
    })));
    expect((got!.json.$ccedit_voxta as JsonObject).assets).toEqual([
      { type: "other", uri: "embeded://Assets/evil.png", name: "Assets/../../evil.png", ext: "png" },
      { type: "other", uri: "embeded://Assets/a_b.png", name: "Assets/a b.png", ext: "png" },
      { type: "other", uri: "embeded://Assets/a_b-2.png", name: "Assets/a_b.png", ext: "png" },
    ]);
  });
  test("a thumbnail with PNG's name but not its bytes is an icon file, not the picture", () => {
    const [got] = voxtaItems(membersOf(zip({ "Characters/c/character.json": { $type: "character", Id: "c" }, "Characters/c/thumbnail.png": JPEG })));
    expect(got!.binaries).toEqual({ assets: { "embeded://thumbnail.png": JPEG } });
  });
});

describe("change records", () => {
  test("one mechanical change naming what each item was read as, first", () => {
    const got = items(PACKAGE);
    expect(got.map((i) => [i.report.changes[0]!.step, i.report.changes[0]!.kind, i.report.changes[0]!.message])).toEqual([
      ["voxta-character", "mechanical", "Read as a Voxta character"],
      ["voxta-character", "mechanical", "Read as a Voxta character"],
      ["voxta-book", "mechanical", "Read as a Voxta memory book"],
      ["voxta-book", "mechanical", "Read as a Voxta memory book"],
    ]);
  });
  test("ExplicitContent: true is an info change only; the rating is never set", () => {
    const { doc, report } = liftJson({ $type: "character", Id: "x", Name: "X", ExplicitContent: true });
    expect(dataOf(doc).rating).toBeUndefined();
    expect(voxtaOf(dataOf(doc)).ExplicitContent).toBe(true);
    expect(report.changes.filter((c) => c.path === "/data/rating")).toEqual([expect.objectContaining({ kind: "info", step: "voxta-character" })]);
    expect(liftJson({ $type: "character", Id: "x", ExplicitContent: false }).report.changes.some((c) => c.path === "/data/rating")).toBe(false);
  });
  test("the package's scenarios and collections: one info change", () => {
    const [mira] = items(PACKAGE);
    expect(mira!.report.changes.filter((c) => c.path === "/data/extensions/voxta")).toEqual([
      expect.objectContaining({ kind: "info", message: "The package's 1 scenario and 1 collection have no card equivalent; they are kept in extensions.voxta." }),
    ]);
  });
});

describe("wrong types and nulls (main §11)", () => {
  test("a wrong-typed field is read as absent, a loss, kept under extensions.ccedit.original by its source pointer", () => {
    const { doc, report } = liftJson({ $type: "character", Id: "x", Name: "X", Profile: 7, Tags: ["a", 1], DateCreated: "yesterday", Label: null });
    const data = dataOf(doc);
    expect([data.description, data.tags, data.creation_date, data.nickname]).toEqual(["", [], undefined, undefined]);
    expect(((data.extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/Profile": 7, "/Tags": ["a", 1], "/DateCreated": "yesterday" });
    expect(report.changes.filter((c) => c.step === "voxta-character" && c.kind === "loss").map((c) => c.path)).toEqual(["/data/description", "/data/tags", "/data/creation_date"]);
    expect(report.changes.find((c) => c.step === "voxta-character" && /Null fields/.test(c.message))!.message).toBe("Null fields were read as absent: Label.");
  });
  test("an item's wrong-typed field is kept on the entry; Items that aren't a list are kept on the book", () => {
    const { doc, report } = liftJson({ $type: "book", Id: "b", Items: [{ Keywords: "a,b", Text: 3, Weight: "high", Deleted: "no" }] });
    const e = (dataOf(doc).entries as JsonObject[])[0]!;
    expect(((e.extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/Keywords": "a,b", "/Text": 3, "/Weight": "high", "/Deleted": "no" });
    expect(report.changes.filter((c) => c.step === "voxta-book" && c.kind === "loss")).toHaveLength(4);
    const book = liftJson({ $type: "book", Id: "b", Items: "none" });
    expect(((dataOf(book.doc).extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/Items": "none" });
  });
  test("an item that isn't an object is left out by the book step and kept", () => {
    const { doc } = liftJson({ $type: "book", Id: "b", Items: ["junk", { Text: "kept" }] });
    expect((dataOf(doc).entries as JsonObject[]).map((e) => e.content)).toEqual(["kept"]);
    expect(((dataOf(doc).extensions as JsonObject).ccedit as JsonObject).original).toEqual({ "/entries/0": "junk" });
  });
  test("a key that clashes with what ccedit keeps in extensions.voxta is kept as a loss", () => {
    const [first] = voxtaItems(membersOf(fixture(PACKAGE)));
    const { doc, report } = liftJson({ ...first!.json, package: "mine" });
    expect(voxtaOf(dataOf(doc)).package).toEqual(packageJson);
    expect((((dataOf(doc).extensions as JsonObject).ccedit as JsonObject).original as JsonObject)["/package"]).toBe("mine");
    expect(report.changes.find((c) => c.path === "/data/extensions/voxta/package")).toMatchObject({ kind: "loss" });
  });
  test("dates: ISO 8601 with up to seven fraction digits and an offset; no offset is UTC; before 1970 is not read", () => {
    expect(unixSeconds("2025-03-01T10:00:00Z")).toBe(1740823200);
    expect(unixSeconds("2025-03-01T12:00:00+02:00")).toBe(1740823200);
    expect(unixSeconds("2025-03-01T10:00:00.9999999")).toBe(1740823200);
    expect(unixSeconds("2025-03-01")).toBe(1740787200);
    expect([unixSeconds("2025-02-30T00:00:00Z"), unixSeconds("1969-12-31T23:59:59Z"), unixSeconds("March 1")]).toEqual([undefined, undefined, undefined]);
  });
});

describe("nothing lost (property)", () => {
  const value: fc.Arbitrary<Json> = fc.oneof(fc.boolean(), fc.integer(), fc.string(), fc.constant(null), fc.array(fc.string(), { maxLength: 2 }));
  const words = fc.array(fc.constantFrom("tide", "salt", "{{ char }}", "{{ user }}", "road"), { maxLength: 4 }).map((w) => w.join(" "));
  const texts = ["Name", "Label", "Profile", "Description", "Personality", "Scenario", "FirstMessage", "MessageExamples", "SystemPrompt",
    "PostHistoryInstructions", "CreatorNotes", "Creator", "Version"];
  const FIELD: Record<string, string> = {
    Name: "name", Label: "nickname", Profile: "description", Description: "appearance", Personality: "personality", Scenario: "scenario",
    FirstMessage: "first_mes", MessageExamples: "mes_example", SystemPrompt: "system_prompt", PostHistoryInstructions: "post_history_instructions",
    CreatorNotes: "creator_notes", Creator: "creator", Version: "character_version", Tags: "tags", AlternativeFirstMessages: "alternate_greetings",
  };
  const known = fc.record({
    ...Object.fromEntries(texts.map((k) => [k, fc.oneof(words, value)])),
    Tags: fc.array(fc.constantFrom("a", "b"), { maxLength: 2 }),
    AlternativeFirstMessages: fc.array(words, { maxLength: 2 }),
    DateCreated: fc.oneof(fc.constant("2025-03-01T10:00:00Z"), value),
    Culture: fc.oneof(fc.constantFrom("en-US", "fr", "not a tag"), value),
    ExplicitContent: fc.boolean(),
  }, { requiredKeys: [] });
  const unknown = fc.dictionary(fc.string({ minLength: 1 }).filter((k) => !Object.hasOwn(FIELD, k) && !["DateCreated", "Culture", "$ccedit_voxta", "MemoryBooks"].includes(k)), value, { maxKeys: 3 });
  const macro = (s: string) => s.replace(/\{\{ (char|user) \}\}/g, "{{$1}}");

  test("every key of a character reaches its field, extensions.voxta or extensions.ccedit.original", () => {
    fc.assert(fc.property(known, unknown, (k, u) => {
      const raw: JsonObject = { $type: "character", ...(k as JsonObject) };
      for (const [name, v] of Object.entries(u)) Object.defineProperty(raw, name, { value: v, enumerable: true, writable: true, configurable: true });
      const data = dataOf(liftJson(raw).doc);
      const voxta = voxtaOf(data);
      const kept = (((data.extensions as JsonObject).ccedit as JsonObject | undefined)?.original ?? {}) as JsonObject;
      for (const [name, v] of Object.entries(raw)) {
        const reached = ((): boolean => {
          if (v === null && (Object.hasOwn(FIELD, name) || name === "DateCreated")) return true; // read as absent, recorded
          if (Object.hasOwn(FIELD, name)) {
            const got = data[FIELD[name]!];
            const list = name === "Tags" || name === "AlternativeFirstMessages";
            // Voxta's templates get their macros rewritten; names, notes and versions are left as they are.
            const shown = (x: string) => (["Name", "Label", "CreatorNotes", "Creator", "Version"].includes(name) ? x : macro(x));
            if (!list && typeof v === "string") return got === shown(v);
            if (list && Array.isArray(v) && v.every((x) => typeof x === "string")) return deepEqual(got, v.map((x) => shown(x as string)));
            return deepEqual(kept[`/${name}`], v);
          }
          if (name === "DateCreated") return typeof v === "string" && v.startsWith("2025") ? data.creation_date === 1740823200 : deepEqual(kept["/DateCreated"], v);
          if (name === "Culture" && typeof v === "string" && languageTag(v)) return data.language === languageTag(v);
          return Object.hasOwn(voxta, name) && deepEqual(voxta[name], v);
        })();
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the card: ${JSON.stringify(data)}`);
      }
    }), { numRuns: 300 });
  });

  const item = fc.record({
    Id: fc.string(),
    Keywords: fc.oneof(fc.array(fc.constantFrom("tide", "salt"), { maxLength: 2 }), value),
    Text: fc.oneof(words, value),
    Weight: fc.oneof(fc.integer({ min: -5, max: 5 }), value),
    Deleted: fc.oneof(fc.boolean(), value),
    CreatedAt: value, LastUpdated: value, DeletedAt: value,
  }, { requiredKeys: [] });
  const itemUnknown = fc.dictionary(fc.string({ minLength: 1 }).filter((k) => !["Keywords", "Text", "Weight", "Deleted", "weight"].includes(k)), value, { maxKeys: 3 });

  test("every key of a memory book item reaches its entry field, extensions.voxta or extensions.ccedit.original", () => {
    fc.assert(fc.property(item, itemUnknown, (k, u) => {
      const raw: JsonObject = { ...(k as JsonObject) };
      for (const [name, v] of Object.entries(u)) Object.defineProperty(raw, name, { value: v, enumerable: true, writable: true, configurable: true });
      const e = (dataOf(liftJson({ $type: "book", Id: "b", Items: [raw] }).doc).entries as JsonObject[])[0]!;
      const voxta = voxtaOf(e);
      const kept = (((e.extensions as JsonObject).ccedit as JsonObject | undefined)?.original ?? {}) as JsonObject;
      for (const [name, v] of Object.entries(raw)) {
        const reached = ((): boolean => {
          if (v === null && ["Keywords", "Text", "Weight", "Deleted"].includes(name)) return true;
          switch (name) {
            case "Keywords": return Array.isArray(v) && v.every((x) => typeof x === "string") ? deepEqual(e.keys, v) : deepEqual(kept["/Keywords"], v);
            case "Text": return typeof v === "string" ? e.content === macro(v) : deepEqual(kept["/Text"], v);
            case "Weight": return typeof v === "number" ? voxta.weight === v : deepEqual(kept["/Weight"], v);
            case "Deleted": return typeof v === "boolean" ? e.enabled === !v : deepEqual(kept["/Deleted"], v);
            default: return Object.hasOwn(voxta, name) && deepEqual(voxta[name], v);
          }
        })();
        if (!reached) throw new Error(`${name} = ${JSON.stringify(v)} did not reach the entry: ${JSON.stringify(e)}`);
      }
    }), { numRuns: 300 });
  });
});

describe("refusals", () => {
  test(".voxpak and .vxz are refused by name, before their bytes are read", () => {
    const message = "unsupported: Voxta's .voxpak format isn't documented; export as .zip from Voxta instead";
    expect(codeOf(() => liftFileItems(fixture(PACKAGE), "Mira.voxpak"))).toBe(message);
    expect(codeOf(() => liftFile(strToU8("anything"), "dir/MIRA.VOXPAK"))).toBe(message);
    expect(codeOf(() => liftFileItems(fixture(PACKAGE), "old.vxz"))).toBe("unsupported: Voxta's .vxz format isn't documented; export as .zip from Voxta instead");
    expect(codeOf(() => refuseVoxtaName("harbour.voxpkg"))).toBe("none");
  });
  test("a member that isn't JSON, or a package with no character and no book", () => {
    expect(codeOf(() => liftFileItems(zip({ "Characters/c/character.json": strToU8("{nope") }), "p.zip"))).toBe("bad-json: The Voxta package's Characters/c/character.json is not JSON.");
    expect(codeOf(() => liftFileItems(zip({ "package.json": { $type: "package" } }), "p.voxpkg"))).toBe("no-card: The Voxta package holds no character and no memory book.");
  });
  test("the expansion limit applies", () => {
    expect(codeOf(() => liftFileItems(fixture(PACKAGE), PACKAGE, { maxExpanded: 100 }))).toMatch(/^too-large/);
  });
});

describe("liftFileItems on a package", () => {
  test("one LiftedItem per item: the whole file's source, the member it was read from", () => {
    const bytes = fixture(PACKAGE);
    const got = liftFileItems(bytes, PACKAGE);
    expect(got).toHaveLength(4);
    const sha = got[0]!.source.sha256;
    for (const i of got) expect(i.source).toMatchObject({ fileName: PACKAGE, sha256: sha, container: "charx" });
    expect(got.map((i) => i.source.payloads)).toEqual([
      [{ location: `voxpkg-file:Characters/${MIRA}/character.json`, chosen: true, readable: true }],
      [{ location: `voxpkg-file:Characters/${TOMAS}/character.json`, chosen: true, readable: true }],
      [{ location: `voxpkg-file:Books/${SHARED}/book.json`, chosen: true, readable: true }],
      [{ location: `voxpkg-file:MemoryBooks/${MIRA_BOOK}/book.json`, chosen: true, readable: true }],
    ]);
    expect(got[3]!.binaries).toEqual({ assets: {} });
  });
  test("liftFile refuses the package (several items) and reads a one-character export", () => {
    expect(codeOf(() => liftFile(fixture(PACKAGE), PACKAGE))).toBe("multiple: This file holds 4 items; import it with liftFileItems");
    const one = zip({ [`Characters/${TOMAS}/character.json`]: { $type: "character", Id: TOMAS, Name: "Tomas" } });
    expect(dataOf(liftFile(one, "t.zip").doc).name).toBe("Tomas");
  });
  test("each item converts on its own (voxtaCharacterAsV3 / voxtaBookAsV3 return the V3 shape)", () => {
    const rec = new Recorder();
    expect(Object.keys(voxtaCharacterAsV3({ $type: "character", Id: "x" }, rec))).toEqual(["data"]);
    expect(Object.keys(voxtaBookAsV3({ $type: "book", Id: "x" }, rec))).toEqual(["data"]);
  });
});
```

Run `npx vitest run packages/core/test/voxta.test.ts` → `FAIL packages/core/test/voxta.test.ts`, `Error: Cannot find module '../src/container/voxpkg.ts'`, `Tests  no tests`.

- [ ] **Step 3: the error code.** `packages/core/src/errors.ts`: add `| "unsupported"` at the end of the `ReadErrorCode` union, after Task 0's `"multiple"` and Task 2's `"damaged"`:

```ts
export type ReadErrorCode = "bad-png" | "bad-crc" | "bad-zip" | "bad-json" | "bad-base64" | "no-card" | "too-large" | "multiple" | "damaged" | "unsupported";
```

- [ ] **Step 4: the container.** `packages/core/src/container/voxpkg.ts`: create it with exactly:

```ts
import { isObject, own, type Json, type JsonObject } from "../json.ts";
import type { Binaries } from "../model.ts";
import { ReadError } from "../errors.ts";
import { safePath } from "../assets.ts";
import { isPng, readPng } from "./png.ts";
import type { ItemRef } from "./unpack.ts";

/** Voxta's packages (phase 7 §2.2, §5): a zip of Characters/<id>/character.json, Books/<id>/book.json (or
 * MemoryBooks/<id>/book.json), Scenarios/<id>/scenario.json, Collections/<id>/collection.json and an optional root
 * package.json. Built from public sources and unverified against real exports. */

const CHARACTER = /^Characters\/([^/]+)\/character\.json$/i;
const BOOK = /^(?:Books|MemoryBooks)\/([^/]+)\/book\.json$/i;
const SCENARIO = /^Scenarios\/[^/]+\/scenario\.json$/i;
const COLLECTION = /^Collections\/[^/]+\/collection\.json$/i;
const THUMBNAIL = /^thumbnail\.([^./]+)$/i;
const decoder = new TextDecoder("utf-8");

/** One item of a package: the JSON its lift step reads, the files that go with it, its id and name, and the
 * member it was read from. */
export interface VoxtaItem {
  json: JsonObject;
  binaries: Binaries;
  item: ItemRef;
  path: string;
}

/** .voxpak (Voxta's current container) and .vxz are refused by name (phase 7 §2.2). */
export function refuseVoxtaName(fileName: string): void {
  const ext = /\.(voxpak|vxz)$/i.exec(fileName)?.[1];
  if (ext) throw new ReadError("unsupported", `Voxta's .${ext.toLowerCase()} format isn't documented; export as .zip from Voxta instead`);
}

function parseMember(files: ReadonlyMap<string, Uint8Array>, path: string): JsonObject {
  let json: unknown;
  try {
    const text = decoder.decode(files.get(path)!);
    json = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    throw new ReadError("bad-json", `The Voxta package's ${path} is not JSON.`);
  }
  if (!isObject(json)) throw new ReadError("bad-json", `The Voxta package's ${path} is not a JSON object.`);
  return json;
}

const files = (map: ReadonlyMap<string, Uint8Array>): string[] => [...map.keys()].filter((p) => !p.endsWith("/"));

/** A zip that holds a Voxta character, or a root package.json of $type "package". A CHARX (a root card.json or
 * card_v4.json) never is. */
export function isVoxtaPackage(members: ReadonlyMap<string, Uint8Array>): boolean {
  if (members.has("card.json") || members.has("card_v4.json")) return false;
  if (files(members).some((p) => CHARACTER.test(p))) return true;
  if (!members.has("package.json")) return false;
  try {
    return parseMember(members, "package.json").$type === "package";
  } catch {
    return false;
  }
}

/** The extension an asset records: the name's last one, lower case, when it is letters and digits; else "bin". */
function extOf(name: string): string {
  const m = /\.([^./]+)$/.exec(name);
  const ext = m ? m[1]!.toLowerCase() : "";
  return /^[a-z0-9]+$/.test(ext) ? ext : "bin";
}

/** Asset URIs given out for one item; a name that sanitises to one already used gets `-2`, `-3`, … */
class Uris {
  #taken = new Set<string>();
  take(path: string): string {
    const safe = safePath(path) || "asset";
    let uri = `embeded://${safe}`;
    const slash = uri.lastIndexOf("/");
    const dot = uri.lastIndexOf(".");
    const cut = dot > slash + 1 ? dot : uri.length;
    for (let n = 2; this.#taken.has(uri); n++) uri = `${uri.slice(0, cut)}-${n}${uri.slice(cut)}`;
    this.#taken.add(uri);
    return uri;
  }
}

interface Holder {
  extra: JsonObject;
  binaries: Binaries;
  assets: Json[];
  uris: Uris;
}

/** A file kept with an item as an asset: `name` is its path as the package has it, `rel` the path the URI is
 * made from. */
function addAsset(holder: Holder, name: string, rel: string, data: Uint8Array): void {
  const uri = holder.uris.take(rel);
  holder.binaries.assets[uri] = data;
  holder.assets.push({ type: "other", uri, name, ext: extOf(name) });
}

const readablePng = (data: Uint8Array): boolean => {
  if (!isPng(data)) return false;
  try {
    readPng(data);
    return true;
  } catch {
    return false;
  }
};

/**
 * The items of a Voxta package (phase 7 §2.2, §5): per character, json = its character.json plus "$ccedit_voxta"
 * { package?, books (linked, in MemoryBooks order), scenarios, collections (both only on the entry character),
 * assets (the card's asset list: the main icon, then every other file it carries) }; binaries = { image?: a PNG
 * thumbnail, assets: { "embeded://Assets/<path>": bytes, … } } (a thumbnail that isn't a PNG is the icon asset
 * "embeded://thumbnail.<ext>"). Per book, json = its book.json plus "$ccedit_voxta" { package? }. A member's own
 * "$ccedit_voxta" key is moved to "$ccedit_voxta".kept. Item ids are the
 * Voxta GUIDs (the folder name when Id isn't text), labels are Name. The entry character (package.json's
 * EntryResource) comes first, then the other characters and then the books, each in archive order. Files that belong
 * to no character (a scenario's thumbnail, say) go with the entry character, or the first book when the package has
 * no character. Throws ReadError when a JSON member can't be read or the package holds no item.
 */
export function voxtaItems(members: ReadonlyMap<string, Uint8Array>): VoxtaItem[] {
  const paths = files(members);
  const used = new Set<string>();
  const pkg = members.has("package.json") ? parseMember(members, "package.json") : undefined;
  if (pkg) used.add("package.json");
  const books: { json: JsonObject; path: string; folder: string }[] = [];
  const characters: { json: JsonObject; path: string; folder: string }[] = [];
  const scenarios: Json[] = [];
  const collections: Json[] = [];
  for (const path of paths) {
    const c = CHARACTER.exec(path);
    const b = BOOK.exec(path);
    if (c) characters.push({ json: parseMember(members, path), path, folder: c[1]! });
    else if (b) books.push({ json: parseMember(members, path), path, folder: b[1]! });
    else if (SCENARIO.test(path)) scenarios.push(parseMember(members, path));
    else if (COLLECTION.test(path)) collections.push(parseMember(members, path));
    else continue;
    used.add(path);
  }
  const idOf = (json: JsonObject, folder: string) => (typeof json.Id === "string" && json.Id !== "" ? json.Id : folder);
  if (!characters.length && !books.length) throw new ReadError("no-card", "The Voxta package holds no character and no memory book.");

  /** A character's MemoryBooks name books by Id; when two books share one, the first is linked. */
  const byId = new Map<string, JsonObject>();
  for (const b of books) {
    const id = idOf(b.json, b.folder);
    if (!byId.has(id)) byId.set(id, b.json);
  }
  const entryId = isObject(pkg?.EntryResource) ? pkg.EntryResource.Id : undefined;
  const entryAt = characters.findIndex((c) => idOf(c.json, c.folder) === entryId);
  if (entryAt > 0) characters.unshift(...characters.splice(entryAt, 1));

  const out: (VoxtaItem & { holder: Holder })[] = [];
  const ids = new Set<string>();
  /** Item ids are unique within the file: a repeated GUID gets `#2`, `#3`, … */
  const unique = (id: string): string => {
    let n = 1;
    let candidate = id;
    while (ids.has(candidate)) candidate = `${id}#${++n}`;
    ids.add(candidate);
    return candidate;
  };
  const labelOf = (json: JsonObject, id: string) => (typeof json.Name === "string" && json.Name.trim() !== "" ? json.Name : id);

  for (const [i, c] of characters.entries()) {
    const holder: Holder = { extra: {}, binaries: { assets: {} }, assets: [], uris: new Uris() };
    const prefix = c.path.slice(0, c.path.length - "character.json".length);
    const mine = paths.filter((p) => p !== c.path && p.startsWith(prefix) && !used.has(p));
    const thumbs = mine.filter((p) => THUMBNAIL.test(p.slice(prefix.length)));
    const thumb = thumbs.find((p) => readablePng(members.get(p)!)) ?? thumbs[0];
    if (thumb !== undefined) {
      used.add(thumb);
      const data = members.get(thumb)!;
      if (readablePng(data)) {
        holder.binaries.image = data;
        holder.assets.push({ type: "icon", uri: "ccdefault:", name: "main", ext: "png" });
      } else {
        const ext = extOf(thumb);
        const uri = holder.uris.take(`thumbnail.${ext}`);
        holder.binaries.assets[uri] = data;
        holder.assets.push({ type: "icon", uri, name: "main", ext });
      }
    }
    for (const p of mine) {
      if (used.has(p)) continue;
      used.add(p);
      addAsset(holder, p.slice(prefix.length), p.slice(prefix.length), members.get(p)!);
    }
    const linked = Array.isArray(c.json.MemoryBooks) ? c.json.MemoryBooks : [];
    holder.extra.books = linked.flatMap((id) => {
      const book = typeof id === "string" ? byId.get(id) : undefined;
      return book ? [book] : [];
    });
    if (pkg) holder.extra.package = pkg;
    if (i === 0) {
      holder.extra.scenarios = scenarios;
      holder.extra.collections = collections;
    }
    const id = unique(idOf(c.json, c.folder));
    out.push({ json: c.json, binaries: holder.binaries, item: { id, label: labelOf(c.json, id) }, path: c.path, holder });
  }
  for (const b of books) {
    const holder: Holder = { extra: {}, binaries: { assets: {} }, assets: [], uris: new Uris() };
    if (pkg) holder.extra.package = pkg;
    if (!characters.length && out.length === 0) {
      holder.extra.scenarios = scenarios;
      holder.extra.collections = collections;
    }
    const id = unique(idOf(b.json, b.folder));
    out.push({ json: b.json, binaries: holder.binaries, item: { id, label: labelOf(b.json, id) }, path: b.path, holder });
  }

  // Everything else in the package travels with the first item.
  const first = out[0]!.holder;
  for (const p of paths) if (!used.has(p)) addAsset(first, p, p, members.get(p)!);

  return out.map(({ holder, json, ...rest }) => {
    if (holder.assets.length) holder.extra.assets = holder.assets;
    const withExtra: JsonObject = {};
    for (const [k, v] of Object.entries(json)) own(withExtra, k, v);
    // A file's own "$ccedit_voxta" (never Voxta's) is kept for the lift to put in extensions.voxta.
    if (Object.hasOwn(json, "$ccedit_voxta")) own(holder.extra, "kept", json.$ccedit_voxta!);
    own(withExtra, "$ccedit_voxta", holder.extra);
    return { ...rest, json: withExtra };
  });
}
```

- [ ] **Step 5: `unpack.ts`.** `packages/core/src/container/unpack.ts`: make these edits.

(a) Imports: after Task 2's `./risum.ts` import, add:

```ts
import { isVoxtaPackage, voxtaItems } from "./voxpkg.ts";
```

(b) `PayloadLocation`: replace its last member (Task 2's)

```ts
  | { kind: "risum"; path?: string };
```

with

```ts
  | { kind: "risum"; path?: string }
  | { kind: "voxpkg-file"; path: string };
```

(c) Directly above `const sameBytes =`, add:

```ts
const isZip = (bytes: Uint8Array): boolean => bytes[0] === 0x50 && bytes[1] === 0x4b;
```

(d) Split `unpackCharx` so that the unzip can be shared. Replace

```ts
function unpackCharx(bytes: Uint8Array, maxExpanded: number): Unpacked {
  let files: Record<string, Uint8Array>;
  let expanded = 0;
  try {
    files = unzipSync(bytes, {
```

with

```ts
const DEFAULT_MAX_EXPANDED = 512 * 1024 * 1024;

/** A zip's members by path, in archive order, refusing an archive that expands beyond `maxExpanded` (§4.4). */
export function unzipMembers(bytes: Uint8Array, maxExpanded: number): Map<string, Uint8Array> {
  let files: Record<string, Uint8Array>;
  let expanded = 0;
  try {
    files = unzipSync(bytes, {
```

and replace

```ts
    throw new ReadError("bad-zip", "The file is not a readable CHARX (zip) archive.");
  }
  const payloads: Payload[] = [];
```

with

```ts
    throw new ReadError("bad-zip", "The file is not a readable CHARX (zip) archive.");
  }
  return new Map(Object.entries(files));
}

function unpackCharx(bytes: Uint8Array, maxExpanded: number): Unpacked {
  return charxOf(unzipMembers(bytes, maxExpanded));
}

function charxOf(members: ReadonlyMap<string, Uint8Array>): Unpacked {
  const files = Object.fromEntries(members);
  const payloads: Payload[] = [];
```

(The rest of the old `unpackCharx` body, including Task 2's module CHARX branch, is unchanged and is now `charxOf`'s.)

(e) In `unpack`, replace

```ts
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) return unpackCharx(bytes, options.maxExpanded ?? 512 * 1024 * 1024);
```

with

```ts
  if (isZip(bytes)) return unpackCharx(bytes, options.maxExpanded ?? DEFAULT_MAX_EXPANDED);
```

(f) Task 0's `unpackItems`: replace its body line

```ts
  return [{ ...unpack(bytes, options), item: null }];
}
```

with

```ts
  if (isZip(bytes)) {
    const members = unzipMembers(bytes, options.maxExpanded ?? DEFAULT_MAX_EXPANDED);
    if (isVoxtaPackage(members)) return voxtaUnpacked(members);
    return [{ ...charxOf(members), item: null }];
  }
  return [{ ...unpack(bytes, options), item: null }];
}
```

Then add this function directly after `unpackItems`:

```ts
/** A Voxta package's items (phase 7 §2.2), each with its one payload. The container reads as "charx": a zip of
 * files, written back as CHARX by default, so no consumer needs a new container value. */
function voxtaUnpacked(members: ReadonlyMap<string, Uint8Array>): UnpackedItem[] {
  return voxtaItems(members).map(({ json, binaries, item, path }) => {
    const payload: Payload = { location: { kind: "voxpkg-file", path }, json };
    return { container: "charx", payloads: [payload], chosen: payload, binaries, notes: [], item };
  });
}
```

(Task 2's module CHARX check lives in `charxOf`, so a zip that is not a Voxta package still reaches it.)

- [ ] **Step 6: `file.ts`.** `packages/core/src/lift/file.ts`:

(a) Add the import after the `../errors.ts` import:

```ts
import { refuseVoxtaName } from "../container/voxpkg.ts";
```

(b) In `describe`, replace

```ts
  : `charx-file:${p.location.path}`;
```

with

```ts
  : p.location.kind === "voxpkg-file" ? `voxpkg-file:${p.location.path}`
  : `charx-file:${p.location.path}`;
```

(c) Make `refuseVoxtaName(fileName);` the first statement of both `liftFile` and `liftFileItems`, directly after each `export function … {` line and before `unpackItems` runs.

- [ ] **Step 7: the lift steps.** `packages/core/src/lift/voxta.ts`: create it with exactly:

```ts
import { clone, dictOf, isObject, listed, own, type Json, type JsonObject } from "../json.ts";
import { pointer } from "../patch.ts";
import { keepOriginal, type Recorder } from "../recorder.ts";
import { languageTag } from "../text.ts";

/** Voxta's characters and memory books (phase 7 §5) as the V3 card and lorebook the later lift steps upgrade.
 * Built from public sources and unverified against real exports. Every field but Id and Name is optional; what has
 * no card home is kept in extensions.voxta. The container's "$ccedit_voxta" key (voxpkg.ts) is read and dropped. */

const SPEC = "phase 7 §5";
type Shape = "text" | "list" | "date";
/** Voxta's character fields with a card home, and the shape each must have. */
const CHARACTER_FIELDS: Readonly<Record<string, [string, Shape]>> = {
  Name: ["name", "text"],
  Label: ["nickname", "text"],
  Profile: ["description", "text"],
  Description: ["appearance", "text"],
  Personality: ["personality", "text"],
  Scenario: ["scenario", "text"],
  FirstMessage: ["first_mes", "text"],
  AlternativeFirstMessages: ["alternate_greetings", "list"],
  MessageExamples: ["mes_example", "text"],
  SystemPrompt: ["system_prompt", "text"],
  PostHistoryInstructions: ["post_history_instructions", "text"],
  CreatorNotes: ["creator_notes", "text"],
  Creator: ["creator", "text"],
  Tags: ["tags", "list"],
  Version: ["character_version", "text"],
  DateCreated: ["creation_date", "date"],
  DateModified: ["modification_date", "date"],
};
/** The card texts Voxta reads as Scriban templates (its macros are rewritten in these). */
const TEMPLATE_FIELDS = [
  "description", "appearance", "personality", "scenario", "first_mes", "alternate_greetings", "mes_example",
  "system_prompt", "post_history_instructions",
];
const SHAPE_TEXT: Record<Shape, string> = { text: "text", list: "a list of texts", date: "an ISO 8601 date" };

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:[.,](\d+))?)?)?\s*(Z|[+-]\d{2}(?::?\d{2})?)?$/i;

/** An ISO 8601 date (as .NET writes it: up to seven fraction digits, an offset or Z; no offset is UTC) as unix
 * seconds, or undefined when it isn't one or falls before 1970. */
export function unixSeconds(text: string): number | undefined {
  const m = ISO_DATE.exec(text.trim());
  if (!m) return undefined;
  const [, y, mo, d, h = "0", mi = "0", s = "0", frac = "", zone = "Z"] = m;
  const ms = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s), Number(`0.${frac || "0"}`) * 1000);
  const check = new Date(ms);
  if (check.getUTCMonth() !== Number(mo) - 1 || check.getUTCDate() !== Number(d) || Number(h) > 23 || Number(mi) > 59 || Number(s) > 59) return undefined;
  let offset = 0;
  if (zone.toUpperCase() !== "Z") {
    const z = /^([+-])(\d{2}):?(\d{2})?$/.exec(zone)!;
    offset = (z[1] === "-" ? -1 : 1) * (Number(z[2]) * 60 + Number(z[3] ?? "0")) * 60_000;
  }
  const seconds = Math.floor((ms - offset) / 1000);
  return seconds >= 0 ? seconds : undefined;
}

const VOXTA_MACRO = /\{\{\s*(char|user)\s*\}\}/gi;
const CARD_MACRO = /\{\{(?:char|user)\}\}/g;
const SCRIBAN = /\{\{[\s\S]*?\}\}|\{%[\s\S]*?%\}/;

/** Rewrites Voxta's macros in the texts it is given and notes which still hold another Scriban expression. */
class Templates {
  readonly flagged: string[] = [];
  readonly rec: Recorder;
  readonly step: string;
  constructor(rec: Recorder, step: string) {
    this.rec = rec;
    this.step = step;
  }

  /** `text` with {{ char }} / {{ user }} (spaced, any case) as {{char}} / {{user}}; `path` is its V4 pointer. */
  text(text: string, path: string): string {
    const after = text.replace(VOXTA_MACRO, (_, word: string) => `{{${word.toLowerCase()}}}`);
    if (after !== text) {
      this.rec.add({ step: this.step, kind: "mechanical", path, before: text, after, specRef: SPEC,
        message: "Voxta's {{ char }} and {{ user }} became {{char}} and {{user}}." });
    }
    if (SCRIBAN.test(after.replace(CARD_MACRO, ""))) this.flagged.push(path);
    return after;
  }

  list(items: string[], path: string): string[] {
    const after = items.map((t) => t.replace(VOXTA_MACRO, (_, word: string) => `{{${word.toLowerCase()}}}`));
    if (after.some((t, i) => t !== items[i])) {
      this.rec.add({ step: this.step, kind: "mechanical", path, before: items, after, specRef: SPEC,
        message: "Voxta's {{ char }} and {{ user }} became {{char}} and {{user}}." });
    }
    if (after.some((t) => SCRIBAN.test(t.replace(CARD_MACRO, "")))) this.flagged.push(path);
    return after;
  }

  /** One info change listing the texts that still hold a Scriban expression. */
  report(): void {
    if (!this.flagged.length) return;
    this.rec.add({ step: this.step, kind: "info", path: "/data", before: undefined, after: this.flagged, specRef: SPEC,
      message: `These texts hold Scriban expressions other than {{ char }} and {{ user }}, which card applications don't run; they were left as they are: ${this.flagged.join(", ")}.` });
  }
}

/** A value of the right shape, or undefined (null is absent; any other wrong value is kept and recorded). */
function shaped(v: Json, shape: Shape): Json | undefined {
  if (shape === "text") return typeof v === "string" ? v : undefined;
  if (shape === "list") return Array.isArray(v) && v.every((x) => typeof x === "string") ? [...v] : undefined;
  return typeof v === "string" ? unixSeconds(v) : undefined;
}

/** The object with its extensions moved to the end, where a reader of the file looks for them last. */
function extensionsLast(o: JsonObject): JsonObject {
  const out: JsonObject = {};
  for (const [k, v] of Object.entries(o)) if (k !== "extensions") own(out, k, v);
  if (o.extensions !== undefined) out.extensions = o.extensions;
  return out;
}

/** `name` into the holder's extensions.voxta; a value the source already had under that name is kept as a loss. */
function putVoxta(holder: JsonObject, voxta: JsonObject, name: string, value: Json, rec: Recorder, step: string, at: string): void {
  if (Object.hasOwn(voxta, name)) {
    keepOriginal(holder, pointer(name), voxta[name]!);
    rec.add({ step, kind: "loss", path: `${at}/extensions/voxta${pointer(name)}`, before: voxta[name]!, after: undefined, specRef: "§4.3",
      message: `The source's own ${name} key clashes with what ccedit keeps in extensions.voxta.${name}; it is kept in extensions.ccedit.original.` });
  }
  own(voxta, name, value);
}

interface EntryOptions {
  rec: Recorder;
  step: string;
  /** The V4 pointer of the entries list. */
  at: string;
  templates: Templates;
  /** The Id of the book each row came from (a character's merged book records it as extensions.voxta.book). */
  owners?: (Json | undefined)[];
}

/** A memory book's Items as V3 entries: Keywords → keys, Text → content, Deleted → enabled (negated), Weight →
 * extensions.voxta.weight and insertion_order by rank (the lowest weight 1; no weight 0); every other key in the
 * entry's extensions.voxta. A row that isn't an object is passed on for the book step to record. */
function voxtaEntries(rows: Json[], o: EntryOptions): Json[] {
  const out: Json[] = [];
  const weighed: { e: JsonObject; w: number }[] = [];
  let n = 0;
  rows.forEach((row, r) => {
    if (!isObject(row)) {
      out.push(clone(row));
      return;
    }
    const path = `${o.at}/${n++}`;
    const e: JsonObject = {};
    const ext: JsonObject = {};
    e.extensions = ext;
    const voxta: JsonObject = {};
    const nulls: string[] = [];
    const wrong = (key: string, field: string, v: Json, what: string) => {
      keepOriginal(e, pointer(key), clone(v));
      o.rec.add({ step: o.step, kind: "loss", path: `${path}/${field}`, before: v, after: undefined, specRef: "§2.3",
        message: `This memory book item's ${key} wasn't ${what} and was read as absent; it is kept in extensions.ccedit.original.` });
    };
    let weight: number | undefined;
    for (const [k, v] of Object.entries(row)) {
      if (k === "Keywords") {
        if (v === null) nulls.push(k);
        else if (Array.isArray(v) && v.every((x) => typeof x === "string")) e.keys = [...v];
        else wrong(k, "keys", v, "a list of texts");
      } else if (k === "Text") {
        if (v === null) nulls.push(k);
        else if (typeof v === "string") e.content = o.templates.text(v, `${path}/content`);
        else wrong(k, "content", v, "text");
      } else if (k === "Weight") {
        if (v === null) nulls.push(k);
        else if (typeof v === "number" && Number.isFinite(v)) weight = v;
        else wrong(k, "insertion_order", v, "a number");
      } else if (k === "Deleted") {
        if (v === null) nulls.push(k);
        else if (typeof v === "boolean") e.enabled = !v;
        else wrong(k, "enabled", v, "true or false");
      } else own(voxta, k, clone(v));
    }
    if (weight !== undefined) putVoxta(e, voxta, "weight", weight, o.rec, o.step, path);
    const owner = o.owners?.[r];
    if (owner !== undefined) putVoxta(e, voxta, "book", clone(owner), o.rec, o.step, path);
    e.insertion_order = 0;
    own(ext, "voxta", voxta);
    if (nulls.length) {
      o.rec.add({ step: o.step, kind: "info", path, before: undefined, after: undefined, specRef: "§2.3",
        message: `Null fields of this memory book item were read as absent: ${nulls.join(", ")}.` });
    }
    const done = extensionsLast(e);
    if (weight !== undefined) weighed.push({ e: done, w: weight });
    out.push(done);
  });
  const ranks = [...new Set(weighed.map((x) => x.w))].sort((a, b) => a - b);
  for (const { e, w } of weighed) e.insertion_order = ranks.indexOf(w) + 1;
  return out;
}

/** The scenarios and collections ccedit keeps on the entry item, with one info change. */
function keepPackageParts(holder: JsonObject, voxta: JsonObject, extra: JsonObject, rec: Recorder, step: string): void {
  const parts: string[] = [];
  for (const name of ["scenarios", "collections"]) {
    const list = listed(extra[name]);
    if (!list.length) continue;
    putVoxta(holder, voxta, name, clone(list), rec, step, "/data");
    parts.push(`${list.length} ${name === "scenarios" ? "scenario" : "collection"}${list.length === 1 ? "" : "s"}`);
  }
  if (parts.length) {
    rec.add({ step, kind: "info", path: "/data/extensions/voxta", before: undefined, after: undefined, specRef: SPEC,
      message: `The package's ${parts.join(" and ")} have no card equivalent; they are kept in extensions.voxta.` });
  }
}

/** A Voxta character.json (with the container's "$ccedit_voxta") as a V3 card's `{ data }` (phase 7 §5). */
export function voxtaCharacterAsV3(json: JsonObject, rec: Recorder): JsonObject {
  const step = "voxta-character";
  rec.add({ step, kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: SPEC, message: "Read as a Voxta character" });
  const data: JsonObject = {};
  const ext: JsonObject = {};
  data.extensions = ext;
  const voxta: JsonObject = {};
  const nulls: string[] = [];
  const extra = dictOf(json.$ccedit_voxta);
  for (const [k, v] of Object.entries(json)) {
    if (k === "$ccedit_voxta") {
      if (!isObject(v)) own(voxta, k, clone(v));
    } else if (Object.hasOwn(CHARACTER_FIELDS, k)) {
      const [field, shape] = CHARACTER_FIELDS[k]!;
      const read = v === null ? undefined : shaped(v, shape);
      if (v === null) nulls.push(k);
      else if (read !== undefined) own(data, field, read);
      else {
        keepOriginal(data, pointer(k), clone(v));
        rec.add({ step, kind: "loss", path: `/data/${field}`, before: v, after: undefined, specRef: "§2.3",
          message: `${k} wasn't ${SHAPE_TEXT[shape]} and was read as absent; it is kept in extensions.ccedit.original.` });
      }
    } else if (k === "Culture") {
      const tag = typeof v === "string" ? languageTag(v) : null;
      if (tag) data.language = tag;
      else {
        own(voxta, k, clone(v));
        if (v !== null) {
          rec.add({ step, kind: "info", path: "/data/extensions/voxta/Culture", before: v, after: undefined, specRef: SPEC,
            message: `Culture ${JSON.stringify(v)} isn't a language tag, so the card has no language; it is kept in extensions.voxta.` });
        }
      }
    } else {
      own(voxta, k, clone(v));
      if (k === "ExplicitContent" && v === true) {
        rec.add({ step, kind: "info", path: "/data/rating", before: undefined, after: undefined, specRef: SPEC,
          message: "Voxta marks this character as explicit content. Consider rating the card adult; ccedit doesn't set it for you." });
      }
    }
  }
  if (nulls.length) {
    rec.add({ step, kind: "info", path: "/data", before: undefined, after: undefined, specRef: "§2.3",
      message: `Null fields were read as absent: ${nulls.join(", ")}.` });
  }

  const templates = new Templates(rec, step);
  for (const field of TEMPLATE_FIELDS) {
    const v = data[field];
    if (typeof v === "string") data[field] = templates.text(v, `/data/${field}`);
    else if (Array.isArray(v)) data[field] = templates.list(v as string[], `/data/${field}`);
  }

  if (isObject(extra.package)) putVoxta(data, voxta, "package", clone(extra.package), rec, step, "/data");
  keepPackageParts(data, voxta, extra, rec, step);
  if (Object.hasOwn(extra, "kept")) putVoxta(data, voxta, "$ccedit_voxta", clone(extra.kept!), rec, step, "/data");
  const assets = listed(extra.assets).filter(isObject);
  if (assets.length) data.assets = clone(assets);

  const books = listed(extra.books).filter(isObject);
  const linked = listed(json.MemoryBooks).filter((id): id is string => typeof id === "string");
  const found = new Set(books.map((b) => b.Id));
  const missing = linked.filter((id) => !found.has(id));
  if (missing.length) {
    rec.add({ step, kind: "info", path: "/data/character_book", before: undefined, after: undefined, specRef: SPEC,
      message: `The character links memory books the package doesn't hold: ${missing.join(", ")}. The ids stay in extensions.voxta.MemoryBooks.` });
  }
  if (books.length) data.character_book = linkedBook(books, data, rec, step, templates);

  own(ext, "voxta", voxta);
  templates.report();
  return { data: extensionsLast(data) };
}

/** The books a character links, in order, as its one character book (merged when there are several). */
function linkedBook(books: JsonObject[], data: JsonObject, rec: Recorder, step: string, templates: Templates): JsonObject {
  const rows: Json[] = [];
  const owners: (Json | undefined)[] = [];
  const kept: Json[] = [];
  books.forEach((b, i) => {
    const rest: JsonObject = {};
    for (const [k, v] of Object.entries(b)) if (k !== "Items" && k !== "$ccedit_voxta") own(rest, k, clone(v));
    kept.push(rest);
    if (Array.isArray(b.Items)) {
      for (const item of b.Items) {
        rows.push(item);
        owners.push(b.Id);
      }
    } else if (b.Items !== undefined && b.Items !== null) {
      keepOriginal(data, pointer("$ccedit_voxta", "books", i, "Items"), clone(b.Items));
      rec.add({ step, kind: "loss", path: "/data/character_book/entries", before: b.Items, after: undefined, specRef: "§2.3",
        message: `The linked memory book ${JSON.stringify(b.Name ?? b.Id ?? i)} has Items that aren't a list; it adds no entries, and the value is kept in extensions.ccedit.original.` });
    }
  });
  const book: JsonObject = {};
  const names = books.map((b) => b.Name).filter((n): n is string => typeof n === "string" && n !== "");
  if (books.length === 1) {
    if (typeof books[0]!.Name === "string") book.name = books[0]!.Name;
    if (typeof books[0]!.Description === "string") book.description = books[0]!.Description;
  } else {
    if (names.length) book.name = names.join(" + ");
    rec.add({ step, kind: "info", path: "/data/character_book", before: undefined, after: undefined, specRef: SPEC,
      message: `The ${books.length} memory books this character links were merged into its one character book, in order: ${books.map((b) => (typeof b.Name === "string" ? b.Name : String(b.Id))).join(", ")}. Each book's own fields are kept in extensions.voxta.books.` });
  }
  book.entries = voxtaEntries(rows, { rec, step, at: "/data/character_book/entries", templates, owners });
  book.extensions = { voxta: { books: kept } };
  return book;
}

/** A Voxta book.json (with the container's "$ccedit_voxta") as a V3 lorebook's `{ data }` (phase 7 §5). */
export function voxtaBookAsV3(json: JsonObject, rec: Recorder): JsonObject {
  const step = "voxta-book";
  rec.add({ step, kind: "mechanical", path: "/data", before: undefined, after: undefined, specRef: SPEC, message: "Read as a Voxta memory book" });
  const book: JsonObject = {};
  const ext: JsonObject = {};
  book.extensions = ext;
  const voxta: JsonObject = {};
  const extra = dictOf(json.$ccedit_voxta);
  let items: Json[] = [];
  const nulls: string[] = [];
  const wrong = (k: string, field: string, v: Json, what: string) => {
    keepOriginal(book, pointer(k), clone(v));
    rec.add({ step, kind: "loss", path: `/data/${field}`, before: v, after: undefined, specRef: "§2.3",
      message: `${k} wasn't ${what} and was read as absent; it is kept in extensions.ccedit.original.` });
  };
  for (const [k, v] of Object.entries(json)) {
    if (k === "$ccedit_voxta") {
      if (!isObject(v)) own(voxta, k, clone(v));
    } else if (k === "Name" || k === "Description") {
      const field = k === "Name" ? "name" : "description";
      if (v === null) nulls.push(k);
      else if (typeof v === "string") book[field] = v;
      else wrong(k, field, v, "text");
    } else if (k === "Items") {
      if (v === null) nulls.push(k);
      else if (Array.isArray(v)) items = v;
      else wrong(k, "entries", v, "a list");
    } else own(voxta, k, clone(v));
  }
  if (nulls.length) {
    rec.add({ step, kind: "info", path: "/data", before: undefined, after: undefined, specRef: "§2.3",
      message: `Null fields were read as absent: ${nulls.join(", ")}.` });
  }
  const templates = new Templates(rec, step);
  book.entries = voxtaEntries(items, { rec, step, at: "/data/entries", templates });
  if (isObject(extra.package)) putVoxta(book, voxta, "package", clone(extra.package), rec, step, "/data");
  keepPackageParts(book, voxta, extra, rec, step);
  if (Object.hasOwn(extra, "kept")) putVoxta(book, voxta, "$ccedit_voxta", clone(extra.kept!), rec, step, "/data");
  const files = listed(extra.assets).filter(isObject);
  if (files.length) {
    rec.add({ step, kind: "info", path: "/data", before: undefined, after: files.map((f) => f.name ?? null), specRef: SPEC,
      message: `The package's other files travel with this lorebook (${files.length}); a lorebook can't hold files, so an export leaves them out (the original keeps them).` });
  }
  own(ext, "voxta", voxta);
  templates.report();
  return { data: extensionsLast(book) };
}
```

- [ ] **Step 8: `lift.ts`.** `packages/core/src/lift/lift.ts`: after Task 2's `import { risuModuleAsV2 } from "./risu-module.ts";`, add

```ts
import { voxtaBookAsV3, voxtaCharacterAsV3 } from "./voxta.ts";
```

and in Task 0's `FIRST_STEPS` table replace

```ts
  "voxta-character": notYet("voxta-character"),
  "voxta-book": notYet("voxta-book"),
```

with

```ts
  // A Voxta character or memory book is first read as a V3 card or lorebook (phase 7 §5).
  "voxta-character": (json, rec) => ({ read: voxtaCharacterAsV3(json, rec), form: "v3" }),
  "voxta-book": (json, rec) => ({ read: voxtaBookAsV3(json, rec), form: "lorebook-v3" }),
```

- [ ] **Step 9: export.** `packages/core/src/index.ts`: after Task 2's `export * from "./container/risum.ts";`, add

```ts
export * from "./container/voxpkg.ts";
```

- [ ] **Step 10: green.** Run `npx vitest run packages/core/test/voxta.test.ts packages/core/test/purity.test.ts` → 2 files passed, with the purity test covering `container/voxpkg.ts` and `lift/voxta.ts`. Run `pnpm typecheck` → exit 0. Run `pnpm test` → all passed.

- [ ] **Step 11: commit.**

```bash
git add packages/core/src/container/voxpkg.ts packages/core/src/container/unpack.ts packages/core/src/lift/voxta.ts packages/core/src/lift/file.ts packages/core/src/lift/lift.ts packages/core/src/errors.ts packages/core/src/index.ts packages/core/test/voxta.test.ts packages/core/test/helpers/voxta-fixtures.ts fixtures/apps/voxta/harbour.voxpkg fixtures/apps/voxta/harbour-export.zip
git commit -m "Core: Voxta package container, character and book steps"
```

### Task 4: Workspace and CLI: items (records, originals, duplicates, names, provenance, `--force`)

**Goal:** A file holding several items (Task 3's Voxta package) imports as one workspace record per item and upgrades as one CLI output per item, each item's original being the whole file plus its item, so re-upgrade, reset, duplicates, backups, provenance and `--force` all know which item they mean (§2.4).

**Files:**
- Modify (core): `packages/core/src/names.ts` (new `itemFileName`), `packages/core/src/write/write.ts` (`Provenance` / `provenanceOf` gain optional `item`)
- Modify (workspace): `packages/workspace/src/types.ts` (`OriginalRecord.item`, `SummaryItem`, `summaryItemOf`, `CardSummary.item`), `src/summary.ts`, `src/original-ops.ts`, `src/workspace.ts` (`importFiles`, `ImportResult.duplicates[].item`), `src/store.ts`, `src/memory-store.ts`, `src/idb-store.ts` (`findBySha256(sha256, item?)`), `src/backup.ts`, `src/export.ts`
- Modify (CLI): `packages/cli/src/commands/convert.ts`, `src/commands/upgrade.ts`, `src/commands/export.ts`, `src/commands/inspect.ts`, `src/commands/validate.ts`, `src/report.ts`, `src/safety.ts`, `src/inputs.ts`
- Create / Test: `packages/workspace/test/items.test.ts`, `packages/cli/test/items.test.ts`, `packages/core/test/helpers/zip.ts`
- Modify / Test: `packages/core/test/names.test.ts`, `packages/core/test/write.test.ts`, `packages/workspace/test/fixtures.ts`, `packages/workspace/test/store-contract.ts`

**Acceptance Criteria:**
- [ ] Core: `itemFileName(fileName, label)` gives `<base>.<baseNameFor(label)>.<ext>` (a name with no extension gets a trailing `.`), so `outputName(itemFileName(f, l), …)` is `<base>.<slug>.<target>.<ext>` for any `f` and `l` (a fast-check property). `provenanceOf({…, item})` records `item` (the item id) and leaves it out when absent.
- [ ] Workspace `importFiles` calls `liftFileItems`: `harbour.voxpkg` gives four records (`id-1`…`id-4`: Mira, Tomas, Saltmarsh, Mira's memories; cards then lorebooks). Each summary's `name` is its item's label and `summary.item` is `{id, label, fileName: "harbour.voxpkg"}`. Each `OriginalRecord` holds the whole file's bytes plus `item: {id, label}`, and `downloadOriginal` gives the whole file. A single-item file has neither `item`.
- [ ] `reupgrade` of every item is `[]` right after import. After renaming Tomas to Tom, `reupgrade` gives one entry `/data/name` Tom → Tomas, and `reset` brings back Tomas (not Mira) with its `summary.item`. An original whose item id the file no longer gives throws `ReadError` "harbour.voxpkg no longer holds the item Nobody (missing)."
- [ ] Duplicates are the file's sha256 plus the item id, in the memory and the IndexedDB store: importing the package again gives four duplicates `{fileName, existing, item}` and imports nothing; after removing Tomas, the next import imports Tomas alone. A single-item file is a duplicate by sha256 alone, with no `item` in the result. `Store.findBySha256(sha256, item?)`: without `item` only an original without one matches (store contract test, both stores).
- [ ] Backups round-trip `OriginalRecord.item` and `summary.item`; a backup whose original item isn't `{id: string, label: string}` fails that card only, "card.json has an original item that isn't an id and a label."
- [ ] Web export names an item `<file base>.<item slug>.<target>.<ext>` (`harbour.Mira-s-memories.v4.json`, `harbour.Mira.v4+v31.charx`), its provenance naming `fileName: "harbour.voxpkg"` and `item: <id>`.
- [ ] CLI `inspect` prints `items      4`, then for each item `item N     <label> (<id>)` and its container, form, name and upgrade lines indented by four spaces; `--json` gives one entry per item with `item: {id, label}`. A single-item file prints and reports exactly as before (no `item` key).
- [ ] CLI `upgrade` writes one output per item: `harbour.Mira.v4+v31.charx`, `harbour.Tomas.v4+v31.charx`, `harbour.Saltmarsh.v4.json`, `harbour.Mira-s-memories.v4.json`, each with `extensions.ccedit.source` `{fileName: "harbour.voxpkg", item: <id>, form}`, each re-reading with no non-info change. The summary line and the report name an item `harbour.voxpkg (Mira)`, and the JSON report's items carry `item`. Single-item files of each other app (an Agnai character, a RisuAI lorebook, a `.risum`) keep their names and record no `item`.
- [ ] `--force` replaces an item's earlier output only when its provenance names the same file name and item id: an output of another item under that name is blocked, "… exists and is not an earlier ccedit output of harbour.voxpkg (item <id>); not replaced". An in-place re-run (`-o` the input folder) skips each item's earlier output as "skipped, an earlier ccedit output". A directory walk picks up `.voxpkg` (not `.zip`).
- [ ] `--format folder` writes `harbour.Mira.v4/`, … one card folder per item (its `ccedit-folder.json` source naming `harbour.voxpkg`), and `pack` reads each back unchanged in behaviour, to `harbour.Mira.v4+v31.charx` etc.
- [ ] `export` and `unpack` fail the package as "not a V4 card; run ccedit upgrade"; `--image` with a file of several items fails it, "--image sets one card's picture; this file holds 4 items"; `validate` says "not a V4 file (it holds 4 items: characters and books); run ccedit upgrade first". Two items of the same label are both blocked ("more than one output would be written here (from … (Twin), … (Twin)); none of them was written"). Every CLI test runs through `cliKeeping`.

**Verify:** `npx vitest run packages/core/test/names.test.ts packages/core/test/write.test.ts packages/workspace packages/cli` → all pass; `pnpm typecheck` → exit 0; `pnpm test` → 133 files, 1965 passed, 8 skipped without web builds (1973 passed with them).

**Steps:**

- [ ] **Step 1: Write the failing tests.**

  The core test helper (the CLI has no fflate dependency; this file resolves core's), `packages/core/test/helpers/zip.ts`:

```ts
/** fflate's zip writer for tests outside core (the CLI has no fflate dependency; this file resolves core's). */
export { strToU8, zipSync } from "fflate";
```

  `packages/core/test/names.test.ts` and `packages/core/test/write.test.ts`:

```diff
--- a/packages/core/test/names.test.ts
+++ b/packages/core/test/names.test.ts
@@ -1,7 +1,7 @@
 import { describe, expect, test } from "vitest";
 import fc from "fast-check";
 import { basename, extname } from "node:path";
-import { baseNameFor, OUTPUT_TARGETS, outputName } from "../src/names.ts";
+import { baseNameFor, itemFileName, OUTPUT_TARGETS, outputName } from "../src/names.ts";
 
 describe("outputName", () => {
   test.each([
@@ -79,3 +79,26 @@ describe("baseNameFor", () => {
     expect(outputName(baseNameFor("v1.2 world"), "lorebook", "json", "v31")).toBe("v1-2-world.v31.json");
   });
 });
+
+describe("itemFileName (phase 7 §2.4)", () => {
+  test.each([
+    ["harbour.voxpkg", "Mira", "harbour.Mira.voxpkg", "harbour.Mira.v4.charx"],
+    ["harbour.zip", "Mira's memories", "harbour.Mira-s-memories.zip", "harbour.Mira-s-memories.v4.charx"],
+    ["/in/harbour.voxpkg", "", "harbour.untitled.voxpkg", "harbour.untitled.v4.charx"],
+    ["noext", "Mira", "noext.Mira.", "noext.Mira.v4.charx"],
+    [".voxpkg", "Mira", ".voxpkg.Mira.", ".voxpkg.Mira.v4.charx"],
+  ] as const)("%s, %s → %s → %s", (fileName, label, named, output) => {
+    expect(itemFileName(fileName, label)).toBe(named);
+    expect(outputName(itemFileName(fileName, label), "card", "charx")).toBe(output);
+  });
+
+  test("outputName keeps <base>.<slug> whole, for any file name and label", () => {
+    fc.assert(
+      fc.property(fc.string({ unit: fc.constantFrom("a", ".", "/", "b"), maxLength: 8 }), fc.string({ maxLength: 12 }), (fileName, label) => {
+        const name = fileName.slice(fileName.lastIndexOf("/") + 1);
+        const base = basename(name, extname(name));
+        expect(outputName(itemFileName(fileName, label), "lorebook", "json")).toBe(`${base}.${baseNameFor(label)}.v4.json`);
+      }),
+    );
+  });
+});
```

```diff
--- a/packages/core/test/write.test.ts
+++ b/packages/core/test/write.test.ts
@@ -41,6 +41,9 @@ describe("json", () => {
   });
   test("an imported card's provenance is unchanged", () => {
     expect(provenanceOf({ sha256: "ab", fileName: "x.png", form: "v3" })).toEqual({ sha256: "ab", fileName: "x.png", form: "v3", converter: CORE_VERSION });
+    // Phase 7 §2.4: an item of a multi-item file records its id.
+    expect(provenanceOf({ sha256: "ab", fileName: "h.voxpkg", form: "voxta-character", item: "g-1" }))
+      .toEqual({ sha256: "ab", fileName: "h.voxpkg", form: "voxta-character", item: "g-1", converter: CORE_VERSION });
   });
 });
 
```

  The workspace test fixture gains an `item` option, and the store contract (run for MemoryStore and IdbStore) a lookup by item:

```diff
--- a/packages/workspace/test/fixtures.ts
+++ b/packages/workspace/test/fixtures.ts
@@ -1,5 +1,5 @@
 import { zlibSync } from "fflate";
-import { textChunk, writeChunks, type JsonObject, type PngChunk } from "@ccedit/core";
+import { textChunk, writeChunks, type ItemRef, type JsonObject, type PngChunk } from "@ccedit/core";
 import type { CardId, CardRecord, OriginalRecord, StoredCard } from "../src/types.ts";
 
 const encoder = new TextEncoder();
@@ -34,7 +34,7 @@ export const v3Lorebook = (): JsonObject => ({
 });
 
 /** A StoredCard built by hand, for store tests (no lift involved). */
-export function storedCard(id: CardId, opts: { sha256?: string; name?: string; image?: boolean; assets?: Record<string, Uint8Array> } = {}): StoredCard {
+export function storedCard(id: CardId, opts: { sha256?: string; name?: string; image?: boolean; assets?: Record<string, Uint8Array>; item?: ItemRef } = {}): StoredCard {
   const name = opts.name ?? `Card ${id}`;
   const record: CardRecord = {
     id,
@@ -52,6 +52,7 @@ export function storedCard(id: CardId, opts: { sha256?: string; name?: string; i
     payloads: [{ location: "json-file", chosen: true, readable: true }],
     converter: "0.1.0",
     importedAt: "2026-11-22T00:00:00.000Z",
+    ...(opts.item ? { item: opts.item } : {}),
   };
   return {
     record,
```

```diff
--- a/packages/workspace/test/store-contract.ts
+++ b/packages/workspace/test/store-contract.ts
@@ -63,6 +63,19 @@ export function storeContract(name: string, make: () => Promise<Store>): void {
       expect(await store.findBySha256("ccc")).toBeUndefined();
     });
 
+    test("findBySha256 with an item id: the original of that item of the file (phase 7 §2.4)", async () => {
+      const store = await make();
+      await store.putCard(storedCard("one", { sha256: "pkg", item: { id: "g1", label: "One" } }));
+      await store.putCard(storedCard("two", { sha256: "pkg", item: { id: "g2", label: "Two" } }));
+      expect(await store.findBySha256("pkg", "g2")).toBe("two");
+      expect(await store.findBySha256("pkg", "g1")).toBe("one");
+      expect(await store.findBySha256("pkg", "g3")).toBeUndefined();
+      // Without an item id only an original without one matches.
+      expect(await store.findBySha256("pkg")).toBeUndefined();
+      await store.putCard(storedCard("plain", { sha256: "pkg" }));
+      expect(await store.findBySha256("pkg")).toBe("plain");
+    });
+
     test("a failing putCard leaves nothing", async () => {
       const store = await make();
       const card = storedCard("a", { image: true });
```

  `packages/workspace/test/items.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { ReadError, type JsonObject } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { IdbStore } from "../src/idb-store.ts";
import type { Store } from "../src/store.ts";

// Phase 7 §2.4: one file, several items. The Voxta package holds two characters and two books (Task 3's fixture).
const fixture = (path: string) => ({ name: path.slice(path.lastIndexOf("/") + 1), bytes: new Uint8Array(readFileSync(new URL(`../../../fixtures/apps/${path}`, import.meta.url))) });
const PACKAGE = fixture("voxta/harbour.voxpkg");
const AGNAI = fixture("agnai/character-wpp.json");
const MIRA = { id: "6b1d2f3e-0000-4000-8000-000000000002", label: "Mira" };
const TOMAS = { id: "7c2e3a4f-0000-4000-8000-000000000003", label: "Tomas" };
const SALTMARSH = { id: "8d3f4b5a-0000-4000-8000-000000000004", label: "Saltmarsh" };
const MEMORIES = { id: "9e4a5c6b-0000-4000-8000-000000000005", label: "Mira's memories" };
const nameOf = (card: JsonObject | undefined): unknown => (card?.data as JsonObject | undefined)?.name;

async function setup(store: Store = new MemoryStore()) {
  let n = 0;
  return Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-23T12:00:00.000Z", autosaveMs: 0 });
}

describe("importFiles with a multi-item file", () => {
  test("each item is its own record, named after its item; the original is the whole file plus the item", async () => {
    const ws = await setup();
    const result = await ws.importFiles([PACKAGE]);
    expect(result).toEqual({ imported: ["id-1", "id-2", "id-3", "id-4"], duplicates: [], failed: [] });
    const expected = [[MIRA, "card"], [TOMAS, "card"], [SALTMARSH, "lorebook"], [MEMORIES, "lorebook"]] as const;
    for (const [n, [item, kind]] of expected.entries()) {
      const id = `id-${n + 1}`;
      const record = await ws.card(id);
      expect(record?.kind).toBe(kind);
      expect(record?.summary).toMatchObject({ name: item.label, item: { ...item, fileName: "harbour.voxpkg" } });
      expect(nameOf(record?.card)).toBe(item.label);
      const original = await ws.original(id);
      expect(original).toMatchObject({ fileName: "harbour.voxpkg", item, container: "charx", form: kind === "card" ? "voxta-character" : "voxta-book" });
      expect(original!.bytes).toEqual(PACKAGE.bytes);
      expect(await ws.downloadOriginal(id)).toEqual({ name: "harbour.voxpkg", bytes: PACKAGE.bytes });
    }
    expect((await ws.summaries()).map((s) => s.name)).toEqual(["Mira", "Mira's memories", "Saltmarsh", "Tomas"]);
  });

  test("a single-item file has no item, as before", async () => {
    const ws = await setup();
    await ws.importFiles([AGNAI]);
    const record = await ws.card("id-1");
    expect(record?.summary.item).toBeUndefined();
    expect(Object.hasOwn((await ws.original("id-1"))!, "item")).toBe(false);
  });

  test("re-upgrade and reset pick the record's own item out of the file again", async () => {
    const ws = await setup();
    await ws.importFiles([PACKAGE]);
    for (const id of ["id-1", "id-2", "id-3", "id-4"]) expect(await ws.reupgrade(id)).toEqual([]);
    await ws.edit("id-2", [{ op: "replace", path: "/data/name", value: "Tom" }], "Rename");
    expect((await ws.reupgrade("id-2")).map((e) => [e.path, e.before, e.after])).toEqual([["/data/name", "Tom", "Tomas"]]);
    await ws.reset("id-2");
    expect(nameOf((await ws.card("id-2"))?.card)).toBe("Tomas");
    expect((await ws.card("id-2"))?.summary.item).toEqual({ ...TOMAS, fileName: "harbour.voxpkg" });
  });

  test("an original whose item the file no longer gives can't be re-upgraded", async () => {
    const store = new MemoryStore();
    const ws = await setup(store);
    await ws.importFiles([PACKAGE]);
    const original = (await store.getOriginal("id-2"))!;
    await store.putCard({ record: { ...(await store.getRecord("id-2"))!, id: "gone" }, original: { ...original, item: { id: "missing", label: "Nobody" } }, binaries: await store.getBinaries("id-2") });
    const again = await setup(store);
    await expect(again.reupgrade("gone")).rejects.toThrow(ReadError);
    await expect(again.reupgrade("gone")).rejects.toThrow("harbour.voxpkg no longer holds the item Nobody (missing).");
  });
});

describe("duplicates are the file's sha256 plus the item id", () => {
  for (const [name, make] of [["memory", () => new MemoryStore()], ["IndexedDB", async () => IdbStore.open({ name: `items-${Math.random()}` })]] as const) {
    test(`${name}: importing the file again finds every item; a removed item comes back alone`, async () => {
      const ws = await setup(await make());
      await ws.importFiles([PACKAGE]);
      expect(await ws.importFiles([PACKAGE])).toEqual({
        imported: [],
        duplicates: [MIRA, TOMAS, SALTMARSH, MEMORIES].map((item, n) => ({ fileName: "harbour.voxpkg", existing: `id-${n + 1}`, item })),
        failed: [],
      });
      await ws.remove(["id-2"]);
      const result = await ws.importFiles([PACKAGE]);
      expect(result.imported).toEqual(["id-5"]);
      expect(result.duplicates.map((d) => d.existing)).toEqual(["id-1", "id-3", "id-4"]);
      expect((await ws.original("id-5"))?.item).toEqual(TOMAS);
      // A single-item file is a duplicate by its sha256 alone, as before.
      await ws.importFiles([AGNAI]);
      expect((await ws.importFiles([AGNAI])).duplicates).toEqual([{ fileName: "character-wpp.json", existing: "id-6" }]);
    });
  }
});

describe("backups keep the item", () => {
  test("backup and restore round-trip each item's original and list row", async () => {
    const ws = await setup();
    await ws.importFiles([PACKAGE]);
    const { bytes } = await ws.backup();
    const other = await setup();
    const result = await other.restore(bytes, async () => "replace");
    // The backup lists cards by name: Mira, Mira's memories, Saltmarsh, Tomas.
    expect(result.imported).toEqual(["id-1", "id-4", "id-3", "id-2"]);
    for (const id of result.imported) {
      expect(await other.original(id)).toEqual(await ws.original(id));
      expect((await other.card(id))?.summary.item).toEqual((await ws.card(id))?.summary.item);
    }
    expect(await other.reupgrade("id-3")).toEqual([]);
  });

  test("a backup whose original item isn't an id and a label fails that card only", async () => {
    const ws = await setup();
    await ws.importFiles([PACKAGE]);
    const files = unzipSync((await ws.backup()).bytes);
    const cardFile = JSON.parse(strFromU8(files["cards/id-2/card.json"]!));
    cardFile.original.item = { id: 7 };
    files["cards/id-2/card.json"] = strToU8(JSON.stringify(cardFile));
    const result = await (await setup()).restore(zipSync(files), async () => "replace");
    expect(result.imported).toEqual(["id-1", "id-4", "id-3"]);
    expect(result.failed).toEqual([{ fileName: "cards/id-2", reason: "card.json has an original item that isn't an id and a label." }]);
  });
});

describe("exports name each item", () => {
  test("<file base>.<item slug>.<target>.<ext>, the provenance naming the file and the item id", async () => {
    const ws = await setup();
    await ws.importFiles([PACKAGE]);
    const one = await ws.exportCards(["id-4"], { format: "json", target: "v4", provenance: true });
    expect(one.files.map((f) => f.name)).toEqual(["harbour.Mira-s-memories.v4.json"]);
    expect(JSON.parse(new TextDecoder().decode(one.files[0]!.bytes)).data.extensions.ccedit.source).toMatchObject({ fileName: "harbour.voxpkg", item: MEMORIES.id, form: "voxta-book" });
    const all = await ws.exportCards(["id-1", "id-2", "id-3", "id-4"], { format: "charx", target: "v4+v31", provenance: false });
    expect(Object.keys(unzipSync(all.files[0]!.bytes)).sort()).toEqual([
      "harbour.Mira-s-memories.v4.json", "harbour.Mira.v4+v31.charx", "harbour.Saltmarsh.v4.json", "harbour.Tomas.v4+v31.charx",
    ]);
  });
});
```

  `packages/cli/test/items.test.ts`:

```ts
import { expect, test } from "vitest";
import { copyFile, readdir, readFile, writeFile } from "node:fs/promises";
import { strToU8, zipSync } from "../../core/test/helpers/zip.ts";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { FOLDER_META, liftFile, unpack, type JsonObject } from "@ccedit/core";
import { cliKeeping, treeFiles, workspace } from "./helpers.ts";

// Phase 7 §2.4 in the CLI: a file holding several items (the Voxta package: two characters, two books) gives one
// output per item; single-item files of the other apps are named and recorded as before.
const at = (path: string) => fileURLToPath(new URL(`../../../fixtures/apps/${path}`, import.meta.url));
const PACKAGE = at("voxta/harbour.voxpkg");
const SINGLE = [at("agnai/character-wpp.json"), at("risu/saltmarsh-lore.json"), at("risu/tidewatch.risum")];
const ITEMS = [
  { id: "6b1d2f3e-0000-4000-8000-000000000002", label: "Mira", out: "harbour.Mira.v4+v31.charx", folder: "harbour.Mira.v4", form: "voxta-character" },
  { id: "7c2e3a4f-0000-4000-8000-000000000003", label: "Tomas", out: "harbour.Tomas.v4+v31.charx", folder: "harbour.Tomas.v4", form: "voxta-character" },
  { id: "8d3f4b5a-0000-4000-8000-000000000004", label: "Saltmarsh", out: "harbour.Saltmarsh.v4.json", folder: "harbour.Saltmarsh.v4", form: "voxta-book" },
  { id: "9e4a5c6b-0000-4000-8000-000000000005", label: "Mira's memories", out: "harbour.Mira-s-memories.v4.json", folder: "harbour.Mira-s-memories.v4", form: "voxta-book" },
];
const sourceOf = async (path: string): Promise<JsonObject> => {
  const doc = unpack(new Uint8Array(await readFile(path))).chosen.json as JsonObject;
  return ((doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject;
};

test("inspect lists the items of a multi-item file; a single-item file shows as before", async () => {
  const text = await cliKeeping([PACKAGE], "inspect", PACKAGE);
  expect(text.code).toBe(0);
  expect(text.out).toContain(`${PACKAGE}\n  items      4\n  item 1     Mira (6b1d2f3e-0000-4000-8000-000000000002)\n    container  charx; payloads: voxpkg-file:`);
  for (const [n, item] of ITEMS.entries()) {
    expect(text.out).toContain(`  item ${n + 1}     ${item.label} (${item.id})\n`);
    expect(text.out).toContain(`    name       ${item.label}\n`);
  }
  expect(text.out).toContain("    form       voxta-book\n");
  const json = await cliKeeping([PACKAGE, ...SINGLE], "inspect", "--json", PACKAGE, ...SINGLE);
  const results = JSON.parse(json.out) as JsonObject[];
  expect(results.map((r) => [r.file, r.item ?? null, r.form])).toEqual([
    ...ITEMS.map((i) => [PACKAGE, { id: i.id, label: i.label }, i.form]),
    [SINGLE[0], null, "agnai-character"], [SINGLE[1], null, "risu-lorebook"], [SINGLE[2], null, "risu-module"],
  ]);
  expect(results.slice(4).every((r) => !Object.hasOwn(r, "item"))).toBe(true);
});

test("upgrade writes one output per item, named <base>.<item slug>.<target>.<ext>, its provenance naming the item", async () => {
  const w = await workspace();
  const r = await cliKeeping([PACKAGE], "upgrade", PACKAGE, "-o", w.outDir, "--report", join(w.root, "report.json"));
  expect(r.code).toBe(0);
  expect((await readdir(w.outDir)).sort()).toEqual(ITEMS.map((i) => i.out).sort());
  for (const item of ITEMS) {
    expect(r.out).toContain(`${PACKAGE} (${item.label}) → ${join(w.outDir, item.out)}`);
    const out = join(w.outDir, item.out);
    expect((await sourceOf(out)).source).toMatchObject({ fileName: "harbour.voxpkg", item: item.id, form: item.form });
    const again = liftFile(new Uint8Array(await readFile(out)), item.out);
    expect((again.doc.data as JsonObject).name).toBe(item.label);
    expect(again.report.changes.filter((c) => c.kind !== "info")).toEqual([]);
  }
  const report = JSON.parse(await readFile(join(w.root, "report.json"), "utf8")) as { items: JsonObject[] };
  expect(report.items.map((i) => [i.input, i.item, i.status])).toEqual(ITEMS.map((i) => [PACKAGE, { id: i.id, label: i.label }, "written"]));
});

test("single-item files of each app keep their names and record no item", async () => {
  const w = await workspace();
  const r = await cliKeeping(SINGLE, "upgrade", ...SINGLE, "-o", w.outDir, "--guesses", "accept");
  expect(r.code).toBe(0);
  expect((await readdir(w.outDir)).sort()).toEqual(["character-wpp.v4.json", "saltmarsh-lore.v4.json", "tidewatch.v4.json"]);
  for (const name of await readdir(w.outDir)) {
    const source = (await sourceOf(join(w.outDir, name))).source as JsonObject;
    expect(Object.hasOwn(source, "item")).toBe(false);
  }
  expect(r.out).not.toMatch(/\) →/);
});

test("--force replaces an item's earlier output only when its provenance names the same file and item", async () => {
  const w = await workspace();
  expect((await cliKeeping([PACKAGE], "upgrade", PACKAGE, "-o", w.outDir)).code).toBe(0);
  const again = await cliKeeping([PACKAGE], "upgrade", PACKAGE, "-o", w.outDir, "--force");
  expect(again.code).toBe(0);
  // Tomas's output name now holds Mira's card: same file, another item. It is not replaced; the rest are.
  await copyFile(join(w.outDir, ITEMS[0]!.out), join(w.outDir, ITEMS[1]!.out));
  const r = await cliKeeping([PACKAGE, join(w.outDir, ITEMS[1]!.out)], "upgrade", PACKAGE, "-o", w.outDir, "--force");
  expect(r.code).toBe(1);
  expect(r.out).toContain(`${PACKAGE} (Tomas): failed: ${join(w.outDir, ITEMS[1]!.out)} exists and is not an earlier ccedit output of harbour.voxpkg (item ${ITEMS[1]!.id}); not replaced`);
  expect(((await sourceOf(join(w.outDir, ITEMS[1]!.out))).source as JsonObject).item).toBe(ITEMS[0]!.id);
  for (const item of [ITEMS[0]!, ITEMS[2]!, ITEMS[3]!]) expect(r.out).toContain(`${PACKAGE} (${item.label}) → ${join(w.outDir, item.out)}`);
});

test("an in-place re-run skips each item's earlier output; a .voxpkg is found in a directory", async () => {
  const w = await workspace();
  const input = join(w.inDir, "harbour.voxpkg");
  await copyFile(PACKAGE, input);
  const first = await cliKeeping([...Object.values(w.files), input], "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept");
  expect(first.code).toBe(0);
  for (const item of ITEMS) expect(first.out).toContain(`${input} (${item.label}) → ${join(w.inDir, item.out)}`);
  const second = await cliKeeping([...Object.values(w.files), input], "upgrade", w.inDir, "-o", w.inDir, "--guesses", "accept", "--force");
  expect(second.code).toBe(0);
  for (const item of ITEMS) {
    expect(second.out).toContain(`${join(w.inDir, item.out)}: skipped, an earlier ccedit output\n`);
    expect(second.out).toContain(`${input} (${item.label}) → ${join(w.inDir, item.out)}`);
  }
});

test("--format folder writes one card folder per item, <base>.<item slug>.v4/, and pack reads each back", async () => {
  const w = await workspace();
  const r = await cliKeeping([PACKAGE], "upgrade", PACKAGE, "-o", w.outDir, "--format", "folder");
  expect(r.code).toBe(0);
  expect((await readdir(w.outDir)).sort()).toEqual(ITEMS.map((i) => i.folder).sort());
  const meta = JSON.parse(await readFile(join(w.outDir, ITEMS[0]!.folder, FOLDER_META), "utf8")) as JsonObject;
  expect(meta).toMatchObject({ kind: "card", container: "charx", source: { fileName: "harbour.voxpkg" } });
  const folders = ITEMS.map((i) => join(w.outDir, i.folder));
  const packed = await cliKeeping(await treeFiles(w.outDir), "pack", ...folders, "-o", join(w.root, "packed"));
  expect(packed.code).toBe(0);
  for (const item of ITEMS) {
    // pack names its output after the folder: the same name upgrade gives the item.
    const out = join(w.root, "packed", item.out);
    expect((liftFile(new Uint8Array(await readFile(out)), item.out).doc.data as JsonObject).name).toBe(item.label);
  }
});

test("export and unpack read V4 only: a package fails as not V4; --image takes one card, not a file of four", async () => {
  const w = await workspace();
  for (const command of ["export", "unpack"]) {
    const r = await cliKeeping([PACKAGE], command, PACKAGE, "-o", w.outDir);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`${PACKAGE}: failed: not a V4 card; run ccedit upgrade`);
  }
  const r = await cliKeeping([PACKAGE, w.files.pic], "upgrade", PACKAGE, "-o", w.outDir, "--image", w.files.pic);
  expect(r.code).toBe(1);
  expect(r.out).toContain(`${PACKAGE}: failed: --image sets one card's picture; this file holds 4 items`);
  expect(await readdir(w.outDir).catch(() => [])).toEqual([]);
});

test("validate says a package is not V4 and holds several items; two items of one name block each other", async () => {
  const v = await cliKeeping([PACKAGE], "validate", PACKAGE);
  expect(v.code).toBe(1);
  expect(v.out).toBe(`${PACKAGE}: not a V4 file (it holds 4 items: characters and books); run ccedit upgrade first\n`);
  const w = await workspace();
  const twins = join(w.root, "twins.voxpkg");
  const character = (id: string) => strToU8(JSON.stringify({ $type: "character", Id: id, Name: "Twin" }));
  await writeFile(twins, zipSync({ "Characters/a/character.json": character("a"), "Characters/b/character.json": character("b") }));
  const r = await cliKeeping([twins], "upgrade", twins, "-o", w.outDir);
  expect(r.code).toBe(1);
  const out = join(w.outDir, "twins.Twin.v4+v31.charx");
  expect(r.out).toContain(`${twins} (Twin): failed: ${out}: more than one output would be written here (from ${twins} (Twin), ${twins} (Twin)); none of them was written`);
  expect(await readdir(w.outDir).catch(() => [])).toEqual([]);
});
```

- [ ] **Step 2: Run them and see them fail.**

  Run: `npx vitest run packages/core/test/names.test.ts packages/core/test/write.test.ts packages/workspace/test/items.test.ts packages/workspace/test/memory-store.test.ts packages/workspace/test/idb-store.test.ts packages/cli/test/items.test.ts`

  Expected: 24 failed. names 6 (`itemFileName is not a function`); write 1 (no `item` in the provenance); the two store contracts 1 each; workspace items 8 of 9 (`failed: [{ fileName: "harbour.voxpkg", reason: "This file holds 4 items; import it with liftFileItems" }]`; only "a single-item file has no item" passes); CLI items 7 of 8 (`inspect` exits 1 with the same `multiple` error; only "single-item files of each app keep their names" passes).

- [ ] **Step 3: Core: `itemFileName` and the provenance item.**

```diff
--- a/packages/core/src/names.ts
+++ b/packages/core/src/names.ts
@@ -27,3 +27,13 @@ export function baseNameFor(name: string): string {
   const cut = [...slug].slice(0, MAX_BASE).join("").replace(/-+$/, "");
   return cut === "" ? "untitled" : cut;
 }
+
+/** The file name an item of a multi-item file (phase 7 §2.4) is named by: `<base>.<slug>.<ext>`, the slug
+ * baseNameFor(label), so outputName gives `<base>.<slug>.<target>.<ext>`. `<base>` and `<ext>` split the bare name as
+ * outputName does; a name without an extension gets a trailing "." (outputName then keeps `<base>.<slug>` whole). */
+export function itemFileName(fileName: string, label: string): string {
+  const name = fileName.slice(fileName.lastIndexOf("/") + 1);
+  const dot = name.lastIndexOf(".");
+  const split = dot > 0 && name !== "..";
+  return `${split ? name.slice(0, dot) : name}.${baseNameFor(label)}${split ? name.slice(dot) : "."}`;
+}
```

```diff
--- a/packages/core/src/write/write.ts
+++ b/packages/core/src/write/write.ts
@@ -14,13 +14,14 @@ export type OutputFormat = "json" | "png" | "charx";
  * of a document made in the editor, which has no source file. A reader that matches outputs to inputs by `fileName`
  * (the CLI's --force rule) treats a provenance without one as matching no input. */
 export type Provenance =
-  | { sha256: string; fileName: string; form: SourceForm; converter: string }
+  /** `item`: for an item of a multi-item file (phase 7 §2.4), its id; the CLI's --force matches it too. */
+  | { sha256: string; fileName: string; item?: string; form: SourceForm; converter: string }
   | { origin: "new" | "extracted"; form: SourceForm; converter: string };
 
 /** The provenance an export records for a card read from `source`: the converter is the running core (CORE_VERSION),
  * the one that wrote the file, whichever core imported the card. The CLI and the workspace both use it. */
-export function provenanceOf(source: { sha256: string; fileName: string; form: SourceForm }): Provenance {
-  return { sha256: source.sha256, fileName: source.fileName, form: source.form, converter: CORE_VERSION };
+export function provenanceOf(source: { sha256: string; fileName: string; form: SourceForm; item?: string | undefined }): Provenance {
+  return { sha256: source.sha256, fileName: source.fileName, ...(source.item !== undefined ? { item: source.item } : {}), form: source.form, converter: CORE_VERSION };
 }
 
 /** The provenance an export records for a document made in the editor (a blank one, or a lorebook extracted from a
```

- [ ] **Step 4: Workspace: types, summary, originals, import, stores, backup, export.**

```diff
--- a/packages/workspace/src/types.ts
+++ b/packages/workspace/src/types.ts
@@ -1,4 +1,4 @@
-import type { Binaries, Decision, Json, JsonObject, PayloadSummary, SourceForm, UpgradeReport } from "@ccedit/core";
+import type { Binaries, Decision, ItemRef, Json, JsonObject, PayloadSummary, SourceForm, UpgradeReport } from "@ccedit/core";
 
 export type CardId = string;
 
@@ -13,6 +13,19 @@ export interface OriginalRecord {
   payloads: PayloadSummary[];
   converter: string;
   importedAt: string;
+  /** For an item of a file that holds several (phase 7 §2.4): which one this record is. `bytes` is still the whole
+   * file; re-upgrade and reset pick this item out of it again. Absent for a single-item file. */
+  item?: ItemRef;
+}
+
+/** The item a list row comes from, and the file holding it (phase 7 §2.4: the list shows "from ‹file›"). */
+export interface SummaryItem extends ItemRef {
+  fileName: string;
+}
+
+/** The list row's item for an original: present only when the original is an item of its file. */
+export function summaryItemOf(original: Pick<OriginalRecord, "fileName" | "item"> | undefined): SummaryItem | undefined {
+  return original?.item ? { id: original.item.id, label: original.item.label, fileName: original.fileName } : undefined;
 }
 
 /** A judgement's decision; core's, so a decisions file means the same to the CLI. */
@@ -54,6 +67,8 @@ export interface CardSummary {
   imageRev?: number;
   /** The record's origin; absent reads as "imported" (originOf). */
   origin?: Origin;
+  /** For an item of a multi-item file: the item and the file (summaryItemOf). Absent otherwise. */
+  item?: SummaryItem;
 }
 
 export interface CardRecord {
```

```diff
--- a/packages/workspace/src/summary.ts
+++ b/packages/workspace/src/summary.ts
@@ -4,13 +4,14 @@ import type { CardRecord, CardSummary } from "./types.ts";
 const text = (v: unknown): string => (typeof v === "string" ? v : "");
 
 /** The card-list row of a record: name and creator from the card, pending judgements, validate() error count, and
- * the record's origin when it has one. */
-export function summarize(record: Omit<CardRecord, "summary">, base: Pick<CardSummary, "form" | "hasImage" | "updatedAt" | "imageRev">): CardSummary {
+ * the record's origin and (an item of a multi-item file) its item when it has them. */
+export function summarize(record: Omit<CardRecord, "summary">, base: Pick<CardSummary, "form" | "hasImage" | "updatedAt" | "imageRev" | "item">): CardSummary {
   const data: JsonObject = isObject(record.card.data) ? record.card.data : {};
   return {
     id: record.id,
     kind: record.kind,
-    name: text(data.name),
+    // An item of a multi-item file is named after its item when the card itself has no name.
+    name: text(data.name) || (base.item?.label ?? ""),
     creator: record.kind === "card" ? text(data.creator) : "",
     form: base.form,
     pending: record.upgrade?.pending.length ?? 0,
@@ -19,5 +20,6 @@ export function summarize(record: Omit<CardRecord, "summary">, base: Pick<CardSu
     hasImage: base.hasImage,
     ...(base.imageRev !== undefined ? { imageRev: base.imageRev } : {}),
     ...(record.origin !== undefined ? { origin: record.origin } : {}),
+    ...(base.item !== undefined ? { item: base.item } : {}),
   };
 }
```

```diff
--- a/packages/workspace/src/original-ops.ts
+++ b/packages/workspace/src/original-ops.ts
@@ -1,6 +1,6 @@
-import { CORE_VERSION, applyPatch, liftFile, takeDiff, type Binaries, type DiffEntry, type JsonObject, type LiftedFile, type PatchOp } from "@ccedit/core";
+import { CORE_VERSION, applyPatch, liftFile, liftFileItems, ReadError, takeDiff, type Binaries, type DiffEntry, type JsonObject, type LiftedFile, type LiftedItem, type PatchOp } from "@ccedit/core";
 import { summarize } from "./summary.ts";
-import type { CardId, CardRecord, OriginalRecord, UpgradeSidecar } from "./types.ts";
+import { summaryItemOf, type CardId, type CardRecord, type OriginalRecord, type UpgradeSidecar } from "./types.ts";
 
 /** A sidecar only while the import has something to say: any change other than info (main §4.2). */
 export function sidecarOf(lifted: LiftedFile): UpgradeSidecar | undefined {
@@ -9,8 +9,9 @@ export function sidecarOf(lifted: LiftedFile): UpgradeSidecar | undefined {
   return { report, pending: report.changes.filter((c) => c.kind === "judgement").map((c) => c.id), decisions: {} };
 }
 
-/** The OriginalRecord of an imported file: its exact bytes and what the lift found. */
-export function originalOf(lifted: LiftedFile, bytes: Uint8Array, importedAt: string): OriginalRecord {
+/** The OriginalRecord of an imported file (or of one item of it): its exact bytes, the whole file, and what the lift
+ * found; `item` only for an item of a multi-item file. */
+export function originalOf(lifted: LiftedFile & { item?: LiftedItem["item"] }, bytes: Uint8Array, importedAt: string): OriginalRecord {
   return {
     fileName: lifted.source.fileName,
     sha256: lifted.source.sha256,
@@ -21,20 +22,27 @@ export function originalOf(lifted: LiftedFile, bytes: Uint8Array, importedAt: st
     payloads: lifted.source.payloads,
     converter: CORE_VERSION,
     importedAt,
+    ...(lifted.item ? { item: { id: lifted.item.id, label: lifted.item.label } } : {}),
   };
 }
 
-/** The card record and binaries of a lift, under `id`. */
-export function recordOf(id: CardId, lifted: LiftedFile, updatedAt: string): { record: CardRecord; binaries: Binaries } {
+/** The card record and binaries of a lift, under `id`; an item of a multi-item file lists its item (summaryItemOf). */
+export function recordOf(id: CardId, lifted: LiftedFile & { item?: LiftedItem["item"] }, updatedAt: string): { record: CardRecord; binaries: Binaries } {
   const upgrade = sidecarOf(lifted);
   const base = { id, kind: lifted.kind, card: lifted.doc, ...(upgrade ? { upgrade } : {}) };
-  const summary = summarize(base, { form: lifted.report.form, hasImage: lifted.binaries.image !== undefined, updatedAt });
+  const item = summaryItemOf({ fileName: lifted.source.fileName, ...(lifted.item ? { item: lifted.item } : {}) });
+  const summary = summarize(base, { form: lifted.report.form, hasImage: lifted.binaries.image !== undefined, updatedAt, ...(item ? { item } : {}) });
   return { record: { ...base, summary }, binaries: lifted.binaries };
 }
 
-/** Lift a stored original again with the running core. Throws ReadError like an import would. */
-export function liftOriginal(original: OriginalRecord): LiftedFile {
-  return liftFile(original.bytes, original.fileName);
+/** Lift a stored original again with the running core: for an item of a multi-item file, that item (by its id) out
+ * of the whole file. Throws ReadError like an import would, and when the file no longer gives the item. */
+export function liftOriginal(original: OriginalRecord): LiftedItem {
+  const wanted = original.item;
+  if (!wanted) return { ...liftFile(original.bytes, original.fileName), item: null };
+  const found = liftFileItems(original.bytes, original.fileName).find((l) => l.item?.id === wanted.id);
+  if (!found) throw new ReadError("no-card", `${original.fileName} no longer holds the item ${wanted.label} (${wanted.id}).`);
+  return found;
 }
 
 /** Ops that take each re-upgrade entry, computed in turn against the document as the earlier ones leave it. */
```

```diff
--- a/packages/workspace/src/workspace.ts
+++ b/packages/workspace/src/workspace.ts
@@ -1,4 +1,4 @@
-import { applyPatch, blankCard, blankLorebook, decisionKey, DecisionsFileError, diff, editOps, isObject, isPng, liftFile, parseDecisionsFile, pointer, ReadError, type Binaries, type Change, type DiffEntry, type Json, type JsonObject, type OutputFormat, type PatchOp, type Target } from "@ccedit/core";
+import { applyPatch, blankCard, blankLorebook, decisionKey, DecisionsFileError, diff, editOps, isObject, isPng, liftFileItems, parseDecisionsFile, pointer, ReadError, type Binaries, type Change, type DiffEntry, type ItemRef, type Json, type JsonObject, type LiftedItem, type OutputFormat, type PatchOp, type Target } from "@ccedit/core";
 import { ASSET_FILE_LIMIT, assetKey, assetsOf, contentMismatch, referenced, releasedLosses, sameBytes, splitName, withAssetFiles, withoutReleased } from "./asset-files.ts";
 import { Autosave } from "./autosave.ts";
 import { backupZip, readBackup, withId } from "./backup.ts";
@@ -15,7 +15,8 @@ import { authoredForm, originOf, type CardId, type Origin, type CardRecord, type
 
 export interface ImportResult {
   imported: CardId[];
-  duplicates: { fileName: string; existing: CardId }[];
+  /** `item`: which item of a multi-item file is already here (absent for a single-item file). */
+  duplicates: { fileName: string; existing: CardId; item?: ItemRef }[];
   failed: { fileName: string; reason: string }[];
 }
 
@@ -373,27 +374,32 @@ export class Workspace {
     this.#writable();
     const result: ImportResult = { imported: [], duplicates: [], failed: [] };
     for (const file of files) {
-      let lifted;
+      // Phase 7 §2.4: each item of the file (one for most files) is its own record; its original is the whole file.
+      let items: LiftedItem[];
       try {
-        lifted = liftFile(file.bytes, file.name);
+        items = liftFileItems(file.bytes, file.name);
       } catch (e) {
         result.failed.push({ fileName: file.name, reason: e instanceof ReadError ? e.message : `The upgrade failed: ${message(e)}` });
         continue;
       }
-      try {
-        const existing = await this.#store.findBySha256(lifted.source.sha256);
-        if (existing !== undefined) {
-          result.duplicates.push({ fileName: file.name, existing });
-          continue;
+      for (const lifted of items) {
+        const item = lifted.item ? { item: { id: lifted.item.id, label: lifted.item.label } } : {};
+        try {
+          // A duplicate is the same file (sha256) and the same item of it.
+          const existing = await this.#store.findBySha256(lifted.source.sha256, lifted.item?.id);
+          if (existing !== undefined) {
+            result.duplicates.push({ fileName: file.name, existing, ...item });
+            continue;
+          }
+          const id = this.#uuid();
+          const now = this.#now();
+          const { record, binaries } = recordOf(id, lifted, now);
+          await this.#store.putCard({ record, original: originalOf(lifted, file.bytes, now), binaries });
+          this.#summaries.set(id, record.summary);
+          result.imported.push(id);
+        } catch (e) {
+          result.failed.push({ fileName: file.name, reason: `The workspace couldn't store ${lifted.item ? `${lifted.item.label} from it` : "it"}: ${message(e)}` });
         }
-        const id = this.#uuid();
-        const now = this.#now();
-        const { record, binaries } = recordOf(id, lifted, now);
-        await this.#store.putCard({ record, original: originalOf(lifted, file.bytes, now), binaries });
-        this.#summaries.set(id, record.summary);
-        result.imported.push(id);
-      } catch (e) {
-        result.failed.push({ fileName: file.name, reason: `The workspace couldn't store it: ${message(e)}` });
       }
     }
     if (result.imported.length) this.#events.emit({ type: "listChanged" });
```

```diff
--- a/packages/workspace/src/store.ts
+++ b/packages/workspace/src/store.ts
@@ -36,7 +36,9 @@ export interface Store {
   getBinaries(id: CardId): Promise<Binaries>;
   /** Only the picture (binaries key IMAGE_KEY), or undefined; reads no asset. */
   getImage(id: CardId): Promise<Uint8Array | undefined>;
-  findBySha256(sha256: string): Promise<CardId | undefined>;
+  /** The card whose original has this sha256 and, for an item of a multi-item file, this item id; without `item`,
+   * only an original without an item matches (phase 7 §2.4). */
+  findBySha256(sha256: string, item?: string): Promise<CardId | undefined>;
   putCard(card: StoredCard): Promise<void>;
   putRecord(record: CardRecord): Promise<void>;
   replaceCard(record: CardRecord, binaries: Binaries): Promise<void>;
```

```diff
--- a/packages/workspace/src/memory-store.ts
+++ b/packages/workspace/src/memory-store.ts
@@ -39,8 +39,8 @@ export class MemoryStore implements Store {
     return image && structuredClone(image);
   }
 
-  async findBySha256(sha256: string): Promise<CardId | undefined> {
-    for (const [id, o] of this.#originals) if (o.sha256 === sha256) return id;
+  async findBySha256(sha256: string, item?: string): Promise<CardId | undefined> {
+    for (const [id, o] of this.#originals) if (o.sha256 === sha256 && o.item?.id === item) return id;
     return undefined;
   }
 
```

```diff
--- a/packages/workspace/src/idb-store.ts
+++ b/packages/workspace/src/idb-store.ts
@@ -206,9 +206,13 @@ export class IdbStore implements Store {
     return (await this.#db.get("binaries", [id, IMAGE_KEY]))?.bytes;
   }
 
-  async findBySha256(sha256: string): Promise<CardId | undefined> {
-    const key = await this.#db.getKeyFromIndex("originals", "bySha256", sha256);
-    return key;
+  async findBySha256(sha256: string, item?: string): Promise<CardId | undefined> {
+    // Every original of the file, in id order; the one of the same item (or, without one, with none) answers.
+    const index = this.#db.transaction("originals").store.index("bySha256");
+    for (let cursor = await index.openCursor(sha256); cursor; cursor = await cursor.continue()) {
+      if (cursor.value.item?.id === item) return cursor.primaryKey;
+    }
+    return undefined;
   }
 
   /** Run `body` in one readwrite transaction over cards, originals and binaries; if it throws, abort so none of it is kept. Await
```

```diff
--- a/packages/workspace/src/backup.ts
+++ b/packages/workspace/src/backup.ts
@@ -4,7 +4,7 @@ import { bytesToHex } from "@noble/hashes/utils.js";
 import { isObject } from "@ccedit/core";
 import { binariesFrom, binaryEntries } from "./store.ts";
 import { summarize } from "./summary.ts";
-import { authoredForm, originOf, type CardId, type CardRecord, type OriginalRecord, type StoredCard, type UpgradeSidecar } from "./types.ts";
+import { authoredForm, originOf, summaryItemOf, type CardId, type CardRecord, type OriginalRecord, type StoredCard, type UpgradeSidecar } from "./types.ts";
 
 /** 2: records may have an origin and, when made in the editor, no original. Format 1 backups still restore. */
 export const BACKUP_FORMAT = 2;
@@ -169,7 +169,9 @@ function readCard(files: Record<string, Uint8Array>, id: string): StoredCard {
   const plain = { ...rest, ...(upgrade ? { upgrade } : {}) };
   const updatedAt = typeof old.updatedAt === "string" ? old.updatedAt : typeof original?.importedAt === "string" ? original.importedAt : "";
   const rev = old.imageRev;
+  const item = summaryItemOf(original);
   const summary = summarize(plain, {
+    ...(item ? { item } : {}),
     form: original ? original.form : authoredForm(record.kind),
     hasImage: binaries.image !== undefined,
     updatedAt,
@@ -183,6 +185,10 @@ function readOriginal(files: Record<string, Uint8Array>, dir: string, value: unk
   const meta = (isObject(value) ? value : {}) as unknown as Omit<OriginalRecord, "bytes">;
   if (typeof meta.fileName !== "string" || typeof meta.sha256 !== "string") throw new Error("card.json has no original file name or fingerprint.");
   if (typeof meta.form !== "string") throw new Error("card.json has no source form for the original.");
+  const item = meta.item as unknown;
+  if (item !== undefined && (!isObject(item) || typeof item.id !== "string" || typeof item.label !== "string")) {
+    throw new Error("card.json has an original item that isn't an id and a label.");
+  }
   const bytes = files[`${dir}original/${originalName(meta.fileName)}`];
   if (!bytes) throw new Error("The original file is missing.");
   if (bytesToHex(sha256(bytes)) !== meta.sha256) throw new Error("The original file doesn't match its fingerprint.");
```

```diff
--- a/packages/workspace/src/export.ts
+++ b/packages/workspace/src/export.ts
@@ -1,6 +1,6 @@
 import { zipSync, type Zippable } from "fflate";
 import { STORED } from "./backup.ts";
-import { authoredProvenance, baseNameFor, isObject, outputName, planCard, provenanceOf, writeCard, type Binaries, type Change, type WriteCardOptions, type JsonObject, type OutputFormat, type Provenance, type Target } from "@ccedit/core";
+import { authoredProvenance, baseNameFor, isObject, itemFileName, outputName, planCard, provenanceOf, writeCard, type Binaries, type Change, type WriteCardOptions, type JsonObject, type OutputFormat, type Provenance, type Target } from "@ccedit/core";
 import { authoredForm, type CardId, type OriginalRecord } from "./types.ts";
 import type { ExportResult } from "./workspace.ts";
 
@@ -21,13 +21,14 @@ export interface ExportItem {
 
 /** What an export records as the item's source: the original's, or (made in the editor) its origin and no file name. */
 function provenanceOfItem(item: ExportItem): Provenance {
-  return item.original ? provenanceOf(item.original) : authoredProvenance(item.origin ?? "new", authoredForm(item.kind));
+  return item.original ? provenanceOf({ ...item.original, item: item.original.item?.id }) : authoredProvenance(item.origin ?? "new", authoredForm(item.kind));
 }
 
-/** The base an item's output name is built from: the original's file name, or the card's name (core baseNameFor,
- * "untitled" when it has none) for a record made in the editor. */
+/** The base an item's output name is built from: the original's file name (for an item of a multi-item file, with the
+ * item's label: core itemFileName), or the card's name (core baseNameFor, "untitled" when it has none) for a record
+ * made in the editor. */
 function baseOf(item: ExportItem): string {
-  if (item.original) return item.original.fileName;
+  if (item.original) return item.original.item ? itemFileName(item.original.fileName, item.original.item.label) : item.original.fileName;
   const data = isObject(item.card.data) ? item.card.data : {};
   return baseNameFor(typeof data.name === "string" ? data.name : "");
 }
```

- [ ] **Step 5: CLI: per-item pipeline, names, provenance, `--force`, inspect, validate.**

  `convert.ts`: `ConvertCommand.read` returns `LiftedItem[]`; pass 1 makes one report item per lifted item (a whole-file read failure stays one failed item); pass 2 names each output with `outputBase` (core `itemFileName`) and gives its `Target` the item id; pass 3 reads each file once for its items (checking the sha256 as before) and writes each item with `provenanceOf({…, item})`.

```diff
--- a/packages/cli/src/commands/convert.ts
+++ b/packages/cli/src/commands/convert.ts
@@ -2,15 +2,15 @@ import { createHash } from "node:crypto";
 import { readFile } from "node:fs/promises";
 import { basename, extname, join } from "node:path";
 import {
-  applyDecisions, applyGuesses, checkTarget, DecisionsFileError, defaultTarget, FolderError, liftFile, provenanceOf, OUTPUT_TARGETS,
+  applyDecisions, applyGuesses, checkTarget, DecisionsFileError, defaultTarget, FolderError, itemFileName, provenanceOf, OUTPUT_TARGETS,
   outputName, parseDecisionsFile, PatchError, unpackCard, validate, writeCard, WriteError,
-  type Binaries, type Decision, type FolderMeta, type LiftedFile, type OutputFormat, type Target as CardTarget,
+  type Binaries, type Decision, type FolderMeta, type ItemRef, type LiftedFile, type LiftedItem, type OutputFormat, type Target as CardTarget,
 } from "@ccedit/core";
 import type { Io } from "../io.ts";
 import { parseConvertArgs, type ConvertArgs } from "../args.ts";
 import { pictureRefusal, readImageOption, withImage } from "../image.ts";
 import { gatherInputs, readBytes, readFailure, type InputFile } from "../inputs.ts";
-import { reportJson, reportMarkdown, type ReportItem } from "../report.ts";
+import { itemTitle, reportJson, reportMarkdown, type ReportItem } from "../report.ts";
 import { guardInputs, isEarlierOutput, planOutputs, SafetyError, writeFolder, writeOutput, type Planned, type Target } from "../safety.ts";
 
 /** What upgrade and export do differently; everything else (guard, two passes, expansion, collisions, report) is
@@ -18,9 +18,10 @@ import { guardInputs, isEarlierOutput, planOutputs, SafetyError, writeFolder, wr
 export interface ConvertCommand {
   name: "upgrade" | "export" | "unpack";
   help: string;
-  /** Pass-1 and pass-2 reading. Throws CardError (or ReadError) to fail that card only; a CardError for a file
-   * found by expanding a directory skips it instead (one line, not a failure). */
-  read(bytes: Uint8Array, fileName: string): LiftedFile;
+  /** Pass-1 and pass-2 reading: one entry per item of the file (phase 7 §2.4; most files hold one, `item` null).
+   * Throws CardError (or ReadError) to fail that file only; a CardError for a file found by expanding a directory
+   * skips it instead (one line, not a failure). */
+  read(bytes: Uint8Array, fileName: string): LiftedItem[];
   /** The targets whose output names make a directory-found file an earlier output (with provenance) to skip. */
   earlierTargets(path: string, opts: ConvertArgs): Promise<readonly CardTarget[]>;
 }
@@ -67,6 +68,18 @@ const stemOf = (outputFile: string) => outputFile.replace(outputNamePattern(OUTP
 /** A card folder's name (phase 5 §4): `<base>.v4`, <base> as outputName computes it. */
 export const folderName = (fileName: string): string => outputName(fileName, "card", "json", "v4").slice(0, -".json".length);
 
+/** The name an input's output is made from: the input's own, or for an item of a multi-item file core itemFileName,
+ * so the output is `<base>.<item slug>.<target>.<ext>` (a folder `<base>.<item slug>.v4/`). */
+export const outputBase = (input: string, item: ItemRef | undefined): string =>
+  item ? itemFileName(basename(input), item.label) : basename(input);
+
+/** Whether an output's stem (its name without `.<target>.<ext>`) is one an earlier run gives the input `fileName`:
+ * that file's stem, or (an item, with an item id in its provenance) `<stem>.<item slug>`, the slug holding no ".". */
+export const earlierStem = (outputStem: string, fileName: string, item: unknown): boolean => {
+  const own = stem(fileName);
+  return outputStem === own || (typeof item === "string" && outputStem.startsWith(`${own}.`) && !outputStem.slice(own.length + 1).includes("."));
+};
+
 /** The container a folder records: the source's, an APNG being a PNG and a RisuAI module (a lorebook) JSON. */
 const folderContainer = (container: LiftedFile["source"]["container"]): FolderMeta["container"] =>
   container === "apng" ? "png" : container === "risum" ? "json" : container;
@@ -149,14 +162,14 @@ export async function convert(command: ConvertCommand, args: readonly string[],
   for (const entry of gathered.entries) {
     const earlierTargets = entry.under === undefined ? [] : await command.earlierTargets(entry.path, opts);
     const earlier = earlierTargets.length > 0 && outputNamePattern(earlierTargets).test(basename(entry.path))
-      && (await isEarlierOutput(entry.path, "card", (name) => typeof name === "string" && stemOf(basename(entry.path)) === stem(name)));
+      && (await isEarlierOutput(entry.path, "card", (name, item) => typeof name === "string" && earlierStem(stemOf(basename(entry.path)), name, item)));
     if (earlier) {
       earlierOutputs.push(entry.path);
       io.out(`${entry.path}: skipped, an earlier ccedit output\n`);
     } else entries.push(entry);
   }
   // --image is one card's picture: every card file found counts (a directory's too, read or not); the earlier
-  // ccedit outputs skipped above don't.
+  // ccedit outputs skipped above don't. A file of several items is refused in pass 1.
   if (image !== undefined && entries.length > 1) return fail("--image sets one card's picture; give one input");
   const files = entries.map((e) => e.path);
   // The decisions and --image files are guarded as inputs too: no output (the report included) may be, replace or
@@ -171,33 +184,9 @@ export async function convert(command: ConvertCommand, args: readonly string[],
   const items: Item[] = problems.map((p) => ({ input: p.path, status: "failed", error: p.message, changes: [], diagnostics: [] }));
   for (const { path: file, under } of entries) {
     if (gone.has(file)) continue;
+    let lifts: LiftedItem[];
     try {
-      const lifted = command.read(await readBytes(file), basename(file));
-      const { decided, notApplied } = replay(lifted);
-      const open = lifted.report.changes.filter((c) => c.kind === "judgement" && !decided.includes(c.id)).map((c) => c.id);
-      const base = { input: file, form: lifted.report.form, diagnostics: [], ...(opts.decisions === undefined ? {} : { notApplied }) };
-      if (open.length && opts.guesses === "fail") {
-        items.push({ ...base, status: "skipped", changes: lifted.report.changes, open });
-        continue;
-      }
-      const folder = opts.format === "folder";
-      const format = folder ? "folder" : chooseFormat(opts.format, lifted.kind, lifted.source.container);
-      const target = format === "folder" ? "v4" : (opts.target as CardTarget | undefined) ?? defaultTarget(format);
-      if (format !== "folder") checkTarget(lifted.kind, format, target);
-      if (image !== undefined) {
-        // A failure, never "skipped": a CardError here would read as "not a V4 card" for a directory-found file.
-        // A folder keeps the picture (picture.png), but pack must be able to put it back: it is refused where the
-        // container the folder records (what pack's default writes) has no place for it, as for a direct output.
-        const container = folderContainer(lifted.source.container);
-        const refused = format !== "folder" ? pictureRefusal(lifted.doc, lifted.kind, pictured(lifted).binaries, format, target)
-          : pictureRefusal(lifted.doc, lifted.kind, pictured(lifted).binaries, container, defaultTarget(container))
-            ?.replace("use --format png", "use upgrade or export --format png");
-        if (refused) {
-          items.push({ ...base, status: "failed", error: refused, changes: [] });
-          continue;
-        }
-      }
-      items.push({ ...base, status: "written", changes: [], format, target, kind: lifted.kind, sha256: lifted.source.sha256, open, ...(under === undefined ? {} : { under }) });
+      lifts = command.read(await readBytes(file), basename(file));
     } catch (e) {
       if (e instanceof CardError && under !== undefined) {
         notV4.push(file);
@@ -207,6 +196,46 @@ export async function convert(command: ConvertCommand, args: readonly string[],
       const message = e instanceof CardError || e instanceof WriteError || e instanceof PatchError ? e.message : readFailure(e);
       if (message === null) throw e;
       items.push({ input: file, status: "failed", error: message, changes: [], diagnostics: [] });
+      continue;
+    }
+    if (image !== undefined && lifts.length > 1) {
+      items.push({ input: file, status: "failed", error: `--image sets one card's picture; this file holds ${lifts.length} items`, changes: [], diagnostics: [] });
+      continue;
+    }
+    // One item per character or book of the file (phase 7 §2.4); each succeeds, is skipped or fails on its own.
+    for (const lifted of lifts) {
+      const own = lifted.item ? { item: { id: lifted.item.id, label: lifted.item.label } } : {};
+      try {
+        const { decided, notApplied } = replay(lifted);
+        const open = lifted.report.changes.filter((c) => c.kind === "judgement" && !decided.includes(c.id)).map((c) => c.id);
+        const base = { input: file, ...own, form: lifted.report.form, diagnostics: [], ...(opts.decisions === undefined ? {} : { notApplied }) };
+        if (open.length && opts.guesses === "fail") {
+          items.push({ ...base, status: "skipped", changes: lifted.report.changes, open });
+          continue;
+        }
+        const folder = opts.format === "folder";
+        const format = folder ? "folder" : chooseFormat(opts.format, lifted.kind, lifted.source.container);
+        const target = format === "folder" ? "v4" : (opts.target as CardTarget | undefined) ?? defaultTarget(format);
+        if (format !== "folder") checkTarget(lifted.kind, format, target);
+        if (image !== undefined) {
+          // A failure, never "skipped": a CardError here would read as "not a V4 card" for a directory-found file.
+          // A folder keeps the picture (picture.png), but pack must be able to put it back: it is refused where the
+          // container the folder records (what pack's default writes) has no place for it, as for a direct output.
+          const container = folderContainer(lifted.source.container);
+          const refused = format !== "folder" ? pictureRefusal(lifted.doc, lifted.kind, pictured(lifted).binaries, format, target)
+            : pictureRefusal(lifted.doc, lifted.kind, pictured(lifted).binaries, container, defaultTarget(container))
+              ?.replace("use --format png", "use upgrade or export --format png");
+          if (refused) {
+            items.push({ ...base, status: "failed", error: refused, changes: [] });
+            continue;
+          }
+        }
+        items.push({ ...base, status: "written", changes: [], format, target, kind: lifted.kind, sha256: lifted.source.sha256, open, ...(under === undefined ? {} : { under }) });
+      } catch (e) {
+        const message = e instanceof CardError || e instanceof WriteError || e instanceof PatchError ? e.message : readFailure(e);
+        if (message === null) throw e;
+        items.push({ input: file, ...own, status: "failed", error: message, changes: [], diagnostics: [] });
+      }
     }
   }
   // Nothing left to convert still goes through planning, so a requested report is checked and written.
@@ -215,8 +244,9 @@ export async function convert(command: ConvertCommand, args: readonly string[],
   // 2. Check every output before writing any (names only). A directory's files keep their folders under -o.
   const ready = items.filter((i) => i.status === "written");
   const targets: Target[] = ready.map((i) => i.format === "folder"
-    ? { path: join(opts.out!, i.under ?? "", folderName(basename(i.input))), kind: "folder", from: i.input }
-    : { path: join(opts.out!, i.under ?? "", outputName(basename(i.input), i.kind!, i.format!, i.target!)), kind: "card", from: i.input, source: basename(i.input) });
+    ? { path: join(opts.out!, i.under ?? "", folderName(outputBase(i.input, i.item))), kind: "folder", from: itemTitle(i) }
+    : { path: join(opts.out!, i.under ?? "", outputName(outputBase(i.input, i.item), i.kind!, i.format!, i.target!)), kind: "card", from: itemTitle(i),
+      source: basename(i.input), ...(i.item ? { item: i.item.id } : {}) });
   if (opts.report) targets.push({ path: opts.report, kind: "report", from: "the report" });
   let planned: Planned[];
   try {
@@ -233,13 +263,20 @@ export async function convert(command: ConvertCommand, args: readonly string[],
     return fail(`refusing to run, nothing was written:\n${message}`);
   }
 
-  // 3. Write, one card at a time: re-read, check it is the file pass 1 saw, read again, write, let go.
+  // 3. Write, one card at a time: re-read, check it is the file pass 1 saw, read again, write, let go. The items of
+  // one file are next to each other: the file is read once for them, and let go after its last item.
+  let held: { input: string; lifts: LiftedItem[] } | undefined;
   for (const [n, item] of ready.entries()) {
     const plan = planned[n]!;
     try {
-      const bytes = await readBytes(item.input);
-      if (sha256(bytes) !== item.sha256) throw new SafetyError("input changed during the run; not written");
-      const lifted = command.read(bytes, basename(item.input));
+      if (held?.input !== item.input) {
+        held = undefined;
+        const bytes = await readBytes(item.input);
+        if (sha256(bytes) !== item.sha256) throw new SafetyError("input changed during the run; not written");
+        held = { input: item.input, lifts: command.read(bytes, basename(item.input)) };
+      }
+      const lifted = held.lifts.find((l) => l.item?.id === item.item?.id);
+      if (!lifted) throw new SafetyError("input changed during the run; not written");
       const { binaries, changes } = pictured(lifted);
       item.changes = changes;
       const replayed = replay(lifted);
@@ -264,7 +301,7 @@ export async function convert(command: ConvertCommand, args: readonly string[],
         continue;
       }
       const provenance = opts.provenance
-        ? { provenance: provenanceOf({ sha256: lifted.source.sha256, fileName: lifted.source.fileName, form: lifted.report.form }) }
+        ? { provenance: provenanceOf({ sha256: lifted.source.sha256, fileName: lifted.source.fileName, form: lifted.report.form, item: lifted.item?.id }) }
         : {};
       const written = writeCard(doc, binaries, item.format as OutputFormat, { target: item.target!, v4Only: opts.v4Only as "keep" | "drop", ...provenance });
       await writeOutput(guard, plan, written.bytes);
@@ -311,13 +348,13 @@ export async function convert(command: ConvertCommand, args: readonly string[],
         ...(decided ? [`${decided} from --decisions`] : []),
         ...(open.length ? [`${open.length} ${opts.guesses === "reject" ? "undone" : "kept"}`] : []),
       ].join(", ");
-      lines.push(`${item.input} → ${item.output} (${item.changes.length} changes${judgements.length ? `, ${judgements.length} judgements ${decided ? `(${how})` : how}` : ""}${unmatched})`);
+      lines.push(`${itemTitle(item)} → ${item.output} (${item.changes.length} changes${judgements.length ? `, ${judgements.length} judgements ${decided ? `(${how})` : how}` : ""}${unmatched})`);
       for (const d of item.diagnostics) lines.push(`  ${d.severity} ${d.path} ${d.message} [${d.rule}]`);
     } else if (item.status === "skipped") {
-      lines.push(`${item.input}: skipped, ${open.length} judgement${open.length === 1 ? "" : "s"} need review${item.notApplied?.length ? `, ${item.notApplied.length} decision${item.notApplied.length === 1 ? "" : "s"} not applied` : ""} (use --guesses accept or reject):`);
+      lines.push(`${itemTitle(item)}: skipped, ${open.length} judgement${open.length === 1 ? "" : "s"} need review${item.notApplied?.length ? `, ${item.notApplied.length} decision${item.notApplied.length === 1 ? "" : "s"} not applied` : ""} (use --guesses accept or reject):`);
       for (const j of open) lines.push(`  ${j.path}: ${j.message}`);
     } else {
-      lines.push(`${item.input}: failed: ${item.error}`);
+      lines.push(`${itemTitle(item)}: failed: ${item.error}`);
       for (const p of item.problems ?? []) lines.push(`  ${p.path}: ${p.message} [${p.code}]`);
     }
   }
```

```diff
--- a/packages/cli/src/commands/upgrade.ts
+++ b/packages/cli/src/commands/upgrade.ts
@@ -1,11 +1,12 @@
-import { liftFile, OUTPUT_TARGETS } from "@ccedit/core";
+import { liftFileItems, OUTPUT_TARGETS } from "@ccedit/core";
 import type { Io } from "../io.ts";
 import { convert, type ConvertCommand } from "./convert.ts";
 
 const HELP = `ccedit upgrade <file|dir>… -o <dir> [options]
 
-Converts cards to Card V4 and writes them as new files named <name>.<target>.<ext>. The input files are never
-written, replaced, renamed or deleted.
+Converts cards to Card V4 and writes them as new files named <name>.<target>.<ext>. A file holding several items
+(a Voxta package's characters and books) gives one output per item, named <name>.<item>.<target>.<ext>. The
+input files are never written, replaced, renamed or deleted.
 
   -o, --out <dir>                  where to write (required; created if missing; may be the inputs' folder).
                                    Files found in a directory keep their sub-folders under <dir>; earlier
@@ -33,7 +34,7 @@ written, replaced, renamed or deleted.
 const UPGRADE: ConvertCommand = {
   name: "upgrade",
   help: HELP,
-  read: (bytes, fileName) => liftFile(bytes, fileName),
+  read: (bytes, fileName) => liftFileItems(bytes, fileName),
   // Every target: an in-place re-run must never read any earlier output as a card to upgrade.
   earlierTargets: async () => OUTPUT_TARGETS,
 };
```

```diff
--- a/packages/cli/src/commands/export.ts
+++ b/packages/cli/src/commands/export.ts
@@ -1,4 +1,4 @@
-import { defaultTarget, detect, liftFile, unpack, type Target } from "@ccedit/core";
+import { defaultTarget, detect, liftFileItems, unpack, type Target } from "@ccedit/core";
 import type { Io } from "../io.ts";
 import { readBytes } from "../inputs.ts";
 import { CardError, chooseFormat, convert, type ConvertCommand } from "./convert.ts";
@@ -33,9 +33,10 @@ export const EXPORT: ConvertCommand = {
   name: "export",
   help: HELP,
   read(bytes, fileName) {
-    const lifted = liftFile(bytes, fileName);
-    if (lifted.report.form !== "v4" && lifted.report.form !== "lorebook-v4") throw new CardError("not a V4 card; run ccedit upgrade");
-    return lifted;
+    // No V4 file holds several items: a package of characters and books is upgraded first.
+    const lifts = liftFileItems(bytes, fileName);
+    if (lifts.some((l) => l.report.form !== "v4" && l.report.form !== "lorebook-v4")) throw new CardError("not a V4 card; run ccedit upgrade");
+    return lifts;
   },
   // Only the target this file would be written as: an upgrade's .v4. or .v4+v31. outputs are what export reads.
   async earlierTargets(path, opts): Promise<readonly Target[]> {
```

```diff
--- a/packages/cli/src/commands/inspect.ts
+++ b/packages/cli/src/commands/inspect.ts
@@ -1,12 +1,13 @@
 import { basename } from "node:path";
-import { liftFile, ReadError, type ChangeKind, type JsonObject, type LiftedFile } from "@ccedit/core";
+import { liftFileItems, ReadError, type ChangeKind, type JsonObject, type LiftedFile, type LiftedItem } from "@ccedit/core";
 import type { Io } from "../io.ts";
 import { parseReadOnlyArgs } from "../args.ts";
 import { gatherInputs, readBytes, readFailure } from "../inputs.ts";
 
 const HELP = `ccedit inspect <file|dir>… [--json] [-r]
 
-Shows what each file holds and what an upgrade to V4 would change. Writes nothing.
+Shows what each file holds and what an upgrade to V4 would change. Writes nothing. A file holding several items
+(a Voxta package's characters and books) lists each item.
 `;
 
 const KINDS: ChangeKind[] = ["mechanical", "judgement", "loss", "info"];
@@ -16,10 +17,11 @@ function nameOf(lifted: LiftedFile): string {
   return typeof data.name === "string" ? data.name : "";
 }
 
-function summary(file: string, lifted: LiftedFile) {
+function summary(file: string, lifted: LiftedItem) {
   const counts = Object.fromEntries(KINDS.map((k) => [k, lifted.report.changes.filter((c) => c.kind === k).length]));
   return {
     file,
+    ...(lifted.item ? { item: { id: lifted.item.id, label: lifted.item.label } } : {}),
     kind: lifted.kind,
     container: lifted.source.container,
     payloads: lifted.source.payloads,
@@ -51,18 +53,26 @@ export async function inspect(args: readonly string[], io: Io): Promise<number>
     results.push({ file: p.path, error: p.message });
     lines.push(p.path, `  error: ${p.message}`);
   }
+  const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w === "loss" ? "losses" : `${w}s`}`;
   for (const file of files) {
     try {
-      const s = summary(file, liftFile(await readBytes(file), basename(file)));
-      results.push(s);
-      const plural = (n: number, w: string) => `${n} ${n === 1 ? w : w === "loss" ? "losses" : `${w}s`}`;
-      lines.push(
-        file,
-        `  container  ${s.container}; payloads: ${s.payloads.map((p) => `${p.location}${p.chosen ? " (chosen)" : ""}${p.readable ? "" : " (unreadable)"}`).join(", ")}`,
-        `  form       ${s.form}${s.specVersion ? ` (spec_version ${s.specVersion.join(".")})` : ""}`,
-        `  name       ${s.name}`,
-        `  upgrade    ${KINDS.map((k) => plural(s.changes[k] ?? 0, k)).join(", ")}`,
-      );
+      const items = liftFileItems(await readBytes(file), basename(file));
+      const several = items.some((i) => i.item !== null);
+      lines.push(file);
+      if (several) lines.push(`  items      ${items.length}`);
+      for (const [n, lifted] of items.entries()) {
+        const s = summary(file, lifted);
+        results.push(s);
+        // An item's lines sit under its own heading, two spaces further in.
+        const pad = several ? "    " : "  ";
+        if (lifted.item) lines.push(`  ${`item ${n + 1}`.padEnd(10)} ${lifted.item.label} (${lifted.item.id})`);
+        lines.push(
+          `${pad}container  ${s.container}; payloads: ${s.payloads.map((p) => `${p.location}${p.chosen ? " (chosen)" : ""}${p.readable ? "" : " (unreadable)"}`).join(", ")}`,
+          `${pad}form       ${s.form}${s.specVersion ? ` (spec_version ${s.specVersion.join(".")})` : ""}`,
+          `${pad}name       ${s.name}`,
+          `${pad}upgrade    ${KINDS.map((k) => plural(s.changes[k] ?? 0, k)).join(", ")}`,
+        );
+      }
     } catch (e) {
       const message = readFailure(e);
       if (message === null) throw e;
```

```diff
--- a/packages/cli/src/commands/validate.ts
+++ b/packages/cli/src/commands/validate.ts
@@ -1,4 +1,4 @@
-import { detect, unpack, validate as validateDoc, type Diagnostic } from "@ccedit/core";
+import { detect, unpackItems, validate as validateDoc, type Diagnostic } from "@ccedit/core";
 import type { Io } from "../io.ts";
 import { parseReadOnlyArgs } from "../args.ts";
 import { gatherInputs, readBytes, readFailure } from "../inputs.ts";
@@ -29,7 +29,14 @@ export async function validate(args: readonly string[], io: Io): Promise<number>
   }
   for (const file of files) {
     try {
-      const json = unpack(await readBytes(file)).chosen.json;
+      // No V4 file holds several items (phase 7 §2.4): a Voxta package's characters and books are upgraded first.
+      const items = unpackItems(await readBytes(file));
+      if (items.length > 1) {
+        failed = true;
+        results.push({ file, diagnostics: [], error: `not a V4 file (it holds ${items.length} items: characters and books); run ccedit upgrade first` });
+        continue;
+      }
+      const json = items[0]!.chosen.json;
       const d = detect(json);
       if (d.form !== "v4" && d.form !== "lorebook-v4") {
         failed = true;
```

```diff
--- a/packages/cli/src/report.ts
+++ b/packages/cli/src/report.ts
@@ -1,4 +1,4 @@
-import { CORE_VERSION, type Change, type Diagnostic, type SourceForm } from "@ccedit/core";
+import { CORE_VERSION, type Change, type Diagnostic, type ItemRef, type SourceForm } from "@ccedit/core";
 
 /** The commands that write a report. */
 export type ReportCommand = "upgrade" | "export" | "unpack" | "pack";
@@ -6,6 +6,8 @@ const DONE: Record<ReportCommand, string> = { upgrade: "upgraded", export: "expo
 
 export interface ReportItem {
   input: string;
+  /** For an item of a file that holds several (phase 7 §2.4): which one. Absent for a single-item file. */
+  item?: ItemRef;
   status: "written" | "skipped" | "failed";
   output?: string;
   error?: string;
@@ -28,6 +30,9 @@ export function reportJson(items: readonly ReportItem[], earlierOutputs: readonl
 
 const cell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
 
+/** How a report and the summary name an item: its input, and for an item of a multi-item file its label. */
+export const itemTitle = (item: Pick<ReportItem, "input" | "item">): string => (item.item ? `${item.input} (${item.item.label})` : item.input);
+
 export function reportMarkdown(items: readonly ReportItem[], earlierOutputs: readonly string[] = [], command: ReportCommand = "upgrade", notV4: readonly string[] = []): string {
   const parts = [`# ccedit ${command} report\n\nccedit ${CORE_VERSION}\n`];
   if (!items.length) parts.push(`Nothing was ${DONE[command]}.\n`);
@@ -38,7 +43,7 @@ export function reportMarkdown(items: readonly ReportItem[], earlierOutputs: rea
     parts.push("## Skipped: not V4 cards (run ccedit upgrade)\n", ...notV4.map((p) => `- ${p}`), "");
   }
   for (const item of items) {
-    parts.push(`## ${item.input}\n`);
+    parts.push(`## ${itemTitle(item)}\n`);
     parts.push(`- status: ${item.status}${item.output ? ` → ${item.output}` : ""}${item.error ? ` (${item.error})` : ""}`);
     if (item.form) parts.push(`- source form: ${item.form}`);
     for (const p of item.problems ?? []) parts.push(`- problem ${p.path}: ${p.message} [${p.code}]`);
```

```diff
--- a/packages/cli/src/safety.ts
+++ b/packages/cli/src/safety.ts
@@ -56,6 +56,8 @@ export interface Target {
   from?: string;
   /** Cards: the input's file name. --force replaces an existing file only when its provenance names this file. */
   source?: string;
+  /** Cards from an item of a multi-item file: the item id, which the provenance must name too (phase 7 §2.4). */
+  item?: string;
 }
 
 export interface Planned {
@@ -68,8 +70,10 @@ export interface Planned {
 
 const decoder = new TextDecoder();
 
-/** Whether the file at `path` is something an earlier run of ccedit wrote (so --force may replace it). */
-export async function isEarlierOutput(path: string, kind: "card" | "report", source?: string | ((fileName: unknown) => boolean)): Promise<boolean> {
+/** Whether the file at `path` is something an earlier run of ccedit wrote (so --force may replace it). A `source`
+ * file name must be the provenance's, and then `item` (absent for a single-item file) must be its item id too; a
+ * function gets the provenance's fileName and item. */
+export async function isEarlierOutput(path: string, kind: "card" | "report", source?: string | ((fileName: unknown, item: unknown) => boolean), item?: string): Promise<boolean> {
   try {
     if (!(await stat(path)).isFile()) return false;
     const bytes = new Uint8Array(await readFile(path));
@@ -86,7 +90,7 @@ export async function isEarlierOutput(path: string, kind: "card" | "report", sou
     // A document made in the editor records an origin and no fileName (phase 4 §2.5): it is no input's output.
     if (typeof own.source.fileName !== "string") return false;
     if (source === undefined) return true;
-    return typeof source === "function" ? source(own.source.fileName) : own.source.fileName === source;
+    return typeof source === "function" ? source(own.source.fileName, own.source.item) : own.source.fileName === source && own.source.item === item;
   } catch {
     return false;
   }
@@ -124,7 +128,7 @@ export async function planOutputs(guard: Guard, targets: readonly (Target | stri
   const planned: Planned[] = [];
   const seen = new Map<string, { plan: Planned; from: string }[]>();
   for (const t of targets) {
-    const { path: p, kind, from, source } = typeof t === "string" ? { path: t, kind: "card" as const, from: undefined, source: undefined } : t;
+    const { path: p, kind, from, source, item } = typeof t === "string" ? { path: t, kind: "card" as const, from: undefined, source: undefined, item: undefined } : t;
     let full: string;
     try {
       full = await resolveTarget(p);
@@ -181,8 +185,8 @@ export async function planOutputs(guard: Guard, targets: readonly (Target | stri
       problems.push(`${full}: exists (use --force to replace an earlier output)`);
       continue;
     }
-    if (await isEarlierOutput(full, kind as "card" | "report", source)) plan.replaces = { dev: entry.dev, ino: entry.ino };
-    else plan.blocked = `${full} exists and is not an earlier ccedit output${source === undefined ? "" : ` of ${source}`}; not replaced`;
+    if (await isEarlierOutput(full, kind as "card" | "report", source, item)) plan.replaces = { dev: entry.dev, ino: entry.ino };
+    else plan.blocked = `${full} exists and is not an earlier ccedit output${source === undefined ? "" : ` of ${source}${item === undefined ? "" : ` (item ${item})`}`}; not replaced`;
   }
   const folders = targets.flatMap((t, n) => (typeof t !== "string" && t.kind === "folder" ? [planned[n]!.path] : []));
   for (const p of planned) {
```

```diff
--- a/packages/cli/src/inputs.ts
+++ b/packages/cli/src/inputs.ts
@@ -3,8 +3,9 @@ import { dirname, extname, join, relative } from "node:path";
 import { FOLDER_META, ReadError } from "@ccedit/core";
 import type { Io } from "./io.ts";
 
-/** Files a directory walk picks up: cards, lorebooks and RisuAI modules (.risum). */
-export const CARD_EXTENSIONS = new Set([".png", ".apng", ".json", ".charx", ".risum"]);
+/** Files a directory walk picks up: cards, lorebooks, RisuAI modules (.risum) and Voxta packages (.voxpkg). A Voxta
+ * .zip export is read when named as an operand (a directory's other zips are not cards). */
+export const CARD_EXTENSIONS = new Set([".png", ".apng", ".json", ".charx", ".risum", ".voxpkg"]);
 
 export interface ExpandProblem {
   path: string;
```

- [ ] **Step 6: Run the tests green.**

  Run: the Step 2 command. Expected: 0 failed (names 38, write 26, memory-store 17, idb-store 23, workspace items 9, CLI items 8).

  Run: `pnpm typecheck` → exit 0. Run: `pnpm test` → 133 files, 1965 passed, 8 skipped (the 8 need the web builds; with `pnpm build:web && pnpm build:offline` first: 1973 passed).

- [ ] **Step 7: Commit.**

  ```sh
  git add packages/core packages/workspace packages/cli
  git commit -m "Workspace and CLI: one record or output per item of a multi-item file"
  ```

### Task 5: Web: items in the list; Playwright; README; main §13; final verification

**Goal:** The card list shows "from ‹file›" for items of a multi-item file, the import zone offers `.risum`, `.voxpkg` and `.zip`, Playwright imports one file of each app in all four projects, and the README and main §13 describe phase 7, ending with a green `CI=1 pnpm release-check`.

**Files:**
- Modify: `apps/web/src/list/CardList.tsx`, `apps/web/src/list/ImportZone.tsx`, `apps/web/src/list/folder.ts`, `README.md`, `docs/superpowers/specs/2026-11-22-character-card-editor-design.md`
- Create / Test: `apps/web/test/items.test.tsx`, `apps/web/e2e/phase7.spec.ts`

**Acceptance Criteria:**
- [ ] The list row's form line of an item of a multi-item file ends ` · from harbour.voxpkg` ("voxta-character → V4 · from harbour.voxpkg", "voxta-book → V4 · lorebook · from harbour.voxpkg"); a single-item file's row is unchanged ("agnai-character → V4").
- [ ] The Import input's `accept` is `.json,.png,.apng,.charx,.risum,.voxpkg,.zip,application/json,image/png`; Import folder… and folder drop also pick up `.risum` and `.voxpkg` (not `.zip`, as the CLI's directory walk). Everything else about importing is unchanged.
- [ ] A duplicate notice for an item names it: "harbour.voxpkg (Mira) is already in the workspace", one per item.
- [ ] Playwright, in chromium/firefox × static/offline under the network guard: importing `character-wpp.json`, `memory-book.json`, `saltmarsh-lore.json`, `tidewatch.risum` and `harbour.voxpkg` lists Ash ("agnai-character → V4"), Lantern Shrine ("agnai-memory → V4 · lorebook"), saltmarsh-lore ("risu-lorebook → V4 · lorebook"), Tidewatch harbour ("risu-module → V4 · lorebook"), Mira and Tomas ("voxta-character → V4 · from harbour.voxpkg"), Saltmarsh and Mira's memories ("voxta-book → V4 · lorebook · from harbour.voxpkg"), and the Source form filter offers each new form once. A `.voxpak` fails with "Voxta's .voxpak format isn't documented; export as .zip from Voxta instead"; the package imported again lists four item duplicates and keeps four cards. No page error or CSP violation.
- [ ] README: a section "Imports from other apps" (Agnai, RisuAI, Voxta with the "unverified against real Voxta exports" note and the `.voxpak` / `.vxz` refusal, the RPack table's licence, files holding several items in the CLI), the `--force` item rule, the web editor's new imports and "from ‹file›", the phase 7 spec link.
- [ ] Main spec §13 gains entry 7 (phase 7).
- [ ] `CI=1 pnpm release-check` exits 0.

**Verify:** `npx vitest run apps/web/test/items.test.tsx` → 4 passed; `pnpm build:web && pnpm build:offline && CI=1 npx playwright test apps/web/e2e/phase7.spec.ts` → 8 passed; `CI=1 pnpm release-check` → exit 0 (134 files, 1977 unit tests passed; pack-smoke OK; Playwright 80 passed, 4 skipped).

**Steps:**

- [ ] **Step 1: Write the failing tests.**

  `apps/web/test/items.test.tsx` (fixtures are read through `node:path`, not `new URL(…, import.meta.url)`, which Vite turns into an asset URL):

```ts
import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CardList } from "../src/list/CardList.tsx";
import { ImportZone } from "../src/list/ImportZone.tsx";
import { pickFolderFiles } from "../src/list/folder.ts";
import { openWorkspace, renderWithWorkspace } from "./helpers.tsx";

// Phase 7 §2.4 in the web app: the items of a multi-item file are listed "from ‹file›"; the new imports are offered.
// Not new URL(…, import.meta.url): Vite would turn that into an asset URL.
const APPS = join(dirname(fileURLToPath(import.meta.url)), "../../../fixtures/apps/");
const fixture = (path: string): File => new File([readFileSync(APPS + path)], path.slice(path.lastIndexOf("/") + 1));

describe("the card list", () => {
  test("items of a multi-item file show the file they come from; a single-item file's card doesn't", async () => {
    const workspace = await openWorkspace();
    for (const path of ["voxta/harbour.voxpkg", "agnai/character-wpp.json"]) {
      const file = fixture(path);
      await workspace.importFiles([{ name: file.name, bytes: new Uint8Array(await file.arrayBuffer()) }]);
    }
    await renderWithWorkspace(workspace, <CardList />);
    await screen.findByText("Mira", { exact: true });
    const row = (name: string) => screen.getByText(name, { exact: true }).closest("button")!;
    expect(row("Mira").querySelector(".card-form")!.textContent).toBe("voxta-character → V4 · from harbour.voxpkg");
    expect(row("Tomas").querySelector(".card-form")!.textContent).toBe("voxta-character → V4 · from harbour.voxpkg");
    expect(row("Saltmarsh").querySelector(".card-form")!.textContent).toBe("voxta-book → V4 · lorebook · from harbour.voxpkg");
    expect(row("Mira's memories").querySelector(".card-form")!.textContent).toBe("voxta-book → V4 · lorebook · from harbour.voxpkg");
    expect(row("Ash").querySelector(".card-form")!.textContent).toBe("agnai-character → V4");
  });
});

describe("the import zone", () => {
  test("offers .risum, .voxpkg and .zip beside the card files", async () => {
    await renderWithWorkspace(await openWorkspace(), <ImportZone />);
    expect((screen.getByTestId("import-input") as HTMLInputElement).accept)
      .toBe(".json,.png,.apng,.charx,.risum,.voxpkg,.zip,application/json,image/png");
  });

  test("a package imports one card per item; importing it again names each item already here", async () => {
    const workspace = await openWorkspace();
    await renderWithWorkspace(workspace, <ImportZone />);
    const user = userEvent.setup();
    await user.upload(screen.getByTestId("import-input"), [fixture("voxta/harbour.voxpkg")]);
    await expect.poll(async () => (await workspace.summaries()).length).toBe(4);
    await user.upload(screen.getByTestId("import-input"), [fixture("voxta/harbour.voxpkg")]);
    const problems = await screen.findByRole("list", { name: "Import problems" });
    expect(within(problems).getAllByRole("listitem").map((li) => li.querySelector("span:not([aria-hidden])")!.textContent)).toEqual([
      "harbour.voxpkg (Mira) is already in the workspace",
      "harbour.voxpkg (Tomas) is already in the workspace",
      "harbour.voxpkg (Saltmarsh) is already in the workspace",
      "harbour.voxpkg (Mira's memories) is already in the workspace",
    ]);
  });

  test("a folder import picks up .risum and .voxpkg files, but not other zips", () => {
    const files = ["lib/a.risum", "lib/b.voxpkg", "lib/c.zip", "lib/d.json"].map((path) => ({ path, file: new File(["x"], path.slice(4)) }));
    const pick = pickFolderFiles(files);
    expect(pick.cards.map((f) => f.name)).toEqual(["a.risum", "b.voxpkg", "d.json"]);
    expect(pick.skipped).toBe(1);
  });
});
```

  `apps/web/e2e/phase7.spec.ts`:

```ts
import { readFileSync } from "node:fs";
import { expect, test } from "./fixtures.ts";
import { cardList, importFiles, watchErrors } from "./helpers.ts";

// Phase 7 end to end (spec §7): one file of each app imports, and its items are listed with their source forms, in
// both browsers and both builds; the `netViolations` fixture guards each context (an Agnai avatar URL is never fetched).

const fixture = (path: string, mimeType = "application/octet-stream") => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  mimeType,
  buffer: readFileSync(new URL(`../../../fixtures/apps/${path}`, import.meta.url)),
});

test("an Agnai character and memory book, a RisuAI lorebook and module, and a Voxta package are listed item by item", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [
    fixture("agnai/character-wpp.json", "application/json"),
    fixture("agnai/memory-book.json", "application/json"),
    fixture("risu/saltmarsh-lore.json", "application/json"),
    fixture("risu/tidewatch.risum"),
    fixture("voxta/harbour.voxpkg"),
  ], ["Ash", "Lantern Shrine", "saltmarsh-lore", "Tidewatch harbour", "Mira", "Tomas", "Saltmarsh", "Mira's memories"]);
  const form = (name: string) => cardList(page).getByRole("button").filter({ has: page.getByText(name, { exact: true }) }).locator(".card-form");
  await expect(form("Ash")).toHaveText("agnai-character → V4");
  await expect(form("Lantern Shrine")).toHaveText("agnai-memory → V4 · lorebook");
  await expect(form("saltmarsh-lore")).toHaveText("risu-lorebook → V4 · lorebook");
  await expect(form("Tidewatch harbour")).toHaveText("risu-module → V4 · lorebook");
  for (const name of ["Mira", "Tomas"]) await expect(form(name)).toHaveText("voxta-character → V4 · from harbour.voxpkg");
  for (const name of ["Saltmarsh", "Mira's memories"]) await expect(form(name)).toHaveText("voxta-book → V4 · lorebook · from harbour.voxpkg");
  const forms = page.getByRole("combobox", { name: "Source form" }).locator("option");
  for (const f of ["agnai-character", "agnai-memory", "risu-lorebook", "risu-module", "voxta-book", "voxta-character"]) {
    await expect(forms.filter({ hasText: new RegExp(`^${f}$`) })).toHaveCount(1);
  }
  expect(errors).toEqual([]);
});

test("a Voxta .voxpak is refused with the way out; the package imported twice names each item already there", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  const pkg = fixture("voxta/harbour.voxpkg");
  await importFiles(page, [pkg, { ...pkg, name: "harbour.voxpak" }], ["Mira"]);
  const problems = page.getByRole("list", { name: "Import problems" });
  await expect(problems.getByRole("listitem")).toHaveText([/harbour\.voxpak couldn't be imported: Voxta's \.voxpak format isn't documented; export as \.zip from Voxta instead/]);
  await importFiles(page, [pkg], []);
  await expect(problems.getByRole("listitem")).toHaveCount(5);
  for (const label of ["Mira", "Tomas", "Saltmarsh", "Mira's memories"]) {
    await expect(problems.getByText(`harbour.voxpkg (${label})`, { exact: true })).toBeVisible();
  }
  await expect(cardList(page).locator(".card-name")).toHaveCount(4);
  expect(errors).toEqual([]);
});
```

- [ ] **Step 2: Run them and see them fail.**

  Run: `npx vitest run apps/web/test/items.test.tsx` → 4 failed: `expected 'voxta-character → V4' to be 'voxta-character → V4 · from harbour.voxpkg'`; the `accept` list lacks `.risum,.voxpkg,.zip`; `expected +0 to be 4` (user-event's upload drops a `.voxpkg` the `accept` list doesn't name); `expected [ 'd.json' ] to deeply equal [ 'a.risum', 'b.voxpkg', 'd.json' ]`.

  Run: `pnpm build:web && pnpm build:offline && CI=1 npx playwright test apps/web/e2e/phase7.spec.ts --project chromium-static` → 2 failed (`Expected: "voxta-character → V4 · from harbour.voxpkg"`, `Received: "voxta-character → V4"`; the item duplicate notices not found).

- [ ] **Step 3: Implement the web changes.**

```diff
--- a/apps/web/src/list/CardList.tsx
+++ b/apps/web/src/list/CardList.tsx
@@ -155,6 +155,7 @@ export function CardList() {
                     <span className="card-form">
                       {originOf(s) === "imported" ? formLabel(s.form) : <span className="badge badge-origin">{originOf(s)}</span>}
                       {s.kind === "lorebook" ? " · lorebook" : ""}
+                      {s.item !== undefined ? ` · from ${s.item.fileName}` : ""}
                     </span>
                   </span>
                   <Badges s={s} />
```

```diff
--- a/apps/web/src/list/ImportZone.tsx
+++ b/apps/web/src/list/ImportZone.tsx
@@ -6,6 +6,7 @@ import { useLock, useSelection, useWorkspace } from "../state/WorkspaceContext.t
 import { dropEntries, readDropped, type FolderFailure, type FolderFile } from "./drop-entries.ts";
 import { FOLDER_BATCH, folderSummary, pickFolderFiles } from "./folder.ts";
 
+/** `fileName` names the file; for an item of a multi-item file (phase 7 §2.4) it is "‹file› (‹item›)". */
 interface Notice { key: string; kind: "failed" | "duplicate" | "card-folder" | "info"; fileName: string; text: string; existing?: CardId }
 interface Ask { need: number; free: number; answer: (go: boolean) => void }
 
@@ -79,7 +80,8 @@ export function ImportZone() {
     const named = (name: string) => paths?.get(name) ?? name;
     const next: Notice[] = [
       ...failedNotices(result.failed.map((f) => ({ ...f, fileName: named(f.fileName) }))),
-      ...result.duplicates.map((d): Notice => ({ key: `n${++seq.current}`, kind: "duplicate", fileName: named(d.fileName), text: "is already in the workspace", existing: d.existing })),
+      ...result.duplicates.map((d): Notice => ({ key: `n${++seq.current}`, kind: "duplicate", fileName: `${named(d.fileName)}${d.item ? ` (${d.item.label})` : ""}`,
+        text: "is already in the workspace", existing: d.existing })),
     ];
     if (next.length) setNotices((n) => [...n, ...next]);
     return result;
@@ -248,7 +250,7 @@ export function ImportZone() {
         {busy ? "Importing…" : "Import"}
       </button>
       <input ref={input} type="file" multiple hidden data-testid="import-input" aria-label="Import card files"
-        accept=".json,.png,.apng,.charx,application/json,image/png"
+        accept=".json,.png,.apng,.charx,.risum,.voxpkg,.zip,application/json,image/png"
         onChange={(e) => { const files = e.target.files; void exclusive(() => fromFiles(files)).then(() => { e.target.value = ""; }); }} />
       <button type="button" onClick={() => folderInput.current?.click()} disabled={readOnly || busy}>Import folder…</button>
       {/* webkitdirectory picks a folder read-only; React has no prop for it, so it is set as an attribute. */}
```

```diff
--- a/apps/web/src/list/folder.ts
+++ b/apps/web/src/list/folder.ts
@@ -5,7 +5,8 @@ export const FOLDER_BATCH = 20;
 
 /** A phase 5 card folder holds this file; its whole subtree is skipped (pack it with `ccedit pack`). */
 const CARD_FOLDER_META = "ccedit-folder.json";
-const CARD_FILE = /\.(json|png|apng|charx)$/i;
+/** Card files, RisuAI modules and Voxta packages (phase 7). A folder's other .zip files are not read as cards. */
+const CARD_FILE = /\.(json|png|apng|charx|risum|voxpkg)$/i;
 
 export interface FolderPick { cards: File[]; skipped: number; cardFolders: string[] }
 
```

- [ ] **Step 4: Run them green.**

  Run: `npx vitest run apps/web/test/items.test.tsx` → 4 passed. Run: `pnpm build:web && pnpm build:offline && CI=1 npx playwright test apps/web/e2e/phase7.spec.ts` → 8 passed (two tests × four projects).

- [ ] **Step 5: README and main §13.**

```diff
--- a/README.md
+++ b/README.md
@@ -12,7 +12,8 @@ Phase 1 is the core library and the command line; phase 2 adds a browser editor
 phase 3 adds V3.1 output, `ccedit export`, decisions replay, the remaining editor tabs and the full lint set; phase 4
 adds blank cards and lorebooks and lorebook extraction in the editor, decisions-file import there, an installable
 offline web app and an npm-ready CLI; phase 5 adds card folders (`unpack`, `pack`, `--format folder`), `ccedit diff`
-and `--image` on the command line.
+and `--image` on the command line; phase 6 adds SillyTavern World Info and library comforts in the editor; phase 7
+reads the native files of Agnai, RisuAI and Voxta (see Imports from other apps).
 
 ## Install
 
@@ -159,7 +160,8 @@ converter version), unless you pass `--no-provenance`.
 - `--force` replaces only earlier ccedit outputs: files carrying `extensions.ccedit.source`, and ccedit
   reports. Outputs written with `--no-provenance` therefore can't be force-replaced later. `--force` replaces an
   earlier output only when its provenance names the same input file as this run's; an output of another input is
-  refused. `--force` never applies to inputs.
+  refused. For an item of a file that holds several (a Voxta package), the provenance must also name the same item
+  id. `--force` never applies to inputs.
 - Without `--force`, an existing output stops the run, and outputs are created by linking an exclusive temporary
   file into place, never by a replacing write. On a filesystem without hard links an exclusive copy is used
   instead; where neither works, that card fails with a message saying so.
@@ -171,6 +173,45 @@ converter version), unless you pass `--no-provenance`.
 - Differences between this converter and the Python reference that were accepted on purpose are listed in
   `fixtures/golden/DIFFERENCES.md`.
 
+## Imports from other apps
+
+`inspect`, `validate`, `upgrade` and the web editor also read the native files of three more apps. Each is read as
+the V2 or V3 card (or lorebook) the app itself would export and then upgraded as any card is: every change is
+recorded, the first one naming what the file was read as ("Read as an Agnai character", "Read as a RisuAI module",
+…). Fields that have no place on a V4 card are kept under `extensions.agnai`, `extensions.risuai` or
+`extensions.voxta`, so nothing is lost. Chats are not imported.
+
+- **Agnai:** a native character JSON (each persona kind: plain text, W++, SBF, Boostyle, attributes; the description
+  is rendered as Agnai renders it and the structured persona is kept), the older textgen JSON (`char_name`, …), and a
+  memory book (a lorebook). A `data:` avatar becomes the card's main icon. An avatar at a web address or an Agnai
+  server path is **not downloaded** (ccedit makes no network requests): the change list says so and the address is
+  kept in `extensions.agnai.avatar`.
+- **RisuAI:** a lorebook file (`{"type": "risu", …}`) and a module, as a `.risum` file, a JSON module or a module
+  CHARX, each read as a V4 lorebook. RisuAI folders have no V4 equivalent: each entry keeps its folder's name in
+  `extensions.risu_folder`. A module's regex scripts, triggers, toggles and other settings are kept in
+  `extensions.risuai`, and its asset files as `data:` URIs there. A `.risum` that fails any step is "That RisuAI module
+  is damaged." `.risum` files are found in directories like cards. A card CHARX that carries a `module.risum` imports as
+  a card, keeping the module as a file of the card; import the `.risum` on its own to edit its lorebook. The RPack byte
+  table that `.risum` files need (`packages/core/src/container/rpack-table.json`) is a clean-room table released into
+  ccedit under GPL-3.0-or-later; `rpack-table.md` beside it records where it came from.
+- **Voxta:** a `.voxpkg` package and Voxta's loose `.zip` export, holding characters and memory books. Each
+  character becomes a card (its thumbnail the main icon, its `Assets/` files embedded files, its linked memory books
+  its lorebook) and each memory book a lorebook of its own; the package's details, scenarios and collections are kept
+  under `extensions.voxta`. `{{ char }}` and `{{ user }}` become `{{char}}` and `{{user}}`; other Scriban
+  expressions are left as they are and listed. **This mapping is unverified against real Voxta exports**: no public
+  sample exists, so the fixtures are built by hand from Voxta's published field list. **`.voxpak` and `.vxz` files are
+  refused** ("Voxta's .voxpak format isn't documented; export as .zip from Voxta instead"). A `.voxpkg` is found in
+  directories like a card; a `.zip` is read only when named on the command line.
+
+**Files that hold several items.** A Voxta package holds several characters and books; every other file holds one.
+`inspect` lists the items (`items 4`, then `item 1 Mira (<id>)` and its details, and `"item": {"id", "label"}` in
+`--json`). `upgrade` writes one output per item, named `<file base>.<item name>.<target>.<ext>` (the item name made
+safe as for an untitled card: `harbour.Mira.v4+v31.charx`, `harbour.Mira-s-memories.v4.json`; with `--format
+folder`, `harbour.Mira.v4/`), prints and reports each as `harbour.voxpkg (Mira)`, and records the item id as
+`extensions.ccedit.source.item`. `--image` sets one card's picture, so it refuses a file of several items. Two items
+with the same name would get the same output name: neither is written, and the run says so. In code, `liftFile`
+refuses such a file (`ReadError("multiple")`); `liftFileItems` returns one lifted item per character or book.
+
 ## Card folders
 
 A card folder is a V4 card or lorebook written as files, so it can be edited in any text editor and kept in git with
@@ -265,7 +306,8 @@ and the kept originals under `extensions.ccedit`), **Raw JSON** and **Original**
   **Creator** (cards with no creator last), **Problems** (most errors first, then most judgements to review) or
   **Source form**. Ties go by name. The choice is remembered in this browser; where storage is blocked (a private
   window) the list falls back to Name.
-- **Import folder…** reads a folder (it never writes to the folder): every `.json`, `.png`, `.apng` and `.charx` file at any depth.
+- **Import folder…** reads a folder (it never writes to the folder): every `.json`, `.png`, `.apng`, `.charx`, `.risum`
+  and `.voxpkg` file at any depth.
   Dropping a folder anywhere does the same. Other files, hidden ones (any name starting with ".", such as `.git/` or
   `.DS_Store`) and card folders (a folder holding `ccedit-folder.json`, listed as "a card folder — pack it with
   `ccedit pack`") are skipped and counted. Cards are imported 20 at a time with a progress line and **Cancel**
@@ -281,6 +323,11 @@ and the kept originals under `extensions.ccedit`), **Raw JSON** and **Original**
   V2 name or kept in the entry's `extensions` under SillyTavern's own name, so its settings become decorators as for
   a SillyTavern character book. A book with no `name` is named from `originalData.name`, else from the file's name
   without its extension. The list shows them as "st-world-info → V4 · lorebook".
+- **Agnai, RisuAI and Voxta files** (see Imports from other apps) import as cards do; **Import** also offers
+  `.risum`, `.voxpkg` and `.zip`. Each character and book of a Voxta package is a card of its own in the list, shown
+  "from harbour.voxpkg"; its Original is the whole package, and **Reset** and **Re-upgrade** take that item out of it
+  again (**Download original** gives the whole package). Importing the package again lists each item already in the
+  workspace; a removed item is imported again on its own. Backups keep which item each card is.
 - A newly typed licence URL must be `https` and needs an id. Variables whose value is not text are shown read-only
   in the Variables tab (edit them in Raw JSON).
 - A translation is **stale** whenever a fingerprint that differs from its base text exists (V4 §6.5), even when the
@@ -488,4 +535,5 @@ README in `packages/cli/README.md`. Neither exists yet, because the repository h
 - Authoring, hardening and distribution (phase 4): `docs/superpowers/specs/2026-11-23-ccedit-phase4-design.md`
 - Card folders, diff and `--image` (phase 5): `docs/superpowers/specs/2026-11-23-ccedit-phase5-design.md`
 - Library comforts, World Info and two lint rules (phase 6): `docs/superpowers/specs/2026-11-23-ccedit-phase6-design.md`
+- Imports from Agnai, RisuAI and Voxta (phase 7): `docs/superpowers/specs/2026-11-23-ccedit-phase7-design.md`
 - Card V4: `../chatbot/docs/reference/character-card-spec-v3/SPEC_V4.md`
```

```diff
--- a/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
+++ b/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
@@ -538,6 +538,16 @@ one, and `--decisions` replays it, before `--guesses` handles whatever is left.
    generation, prompt simulation, network integrations, a library that moves or deletes files and V2-only output
    were left out.
    Detailed in `2026-11-23-ccedit-phase6-design.md`.
+7. **Imports from Agnai, RisuAI and Voxta.** New source forms, each with one first lift step to the V2/V3 shape the
+   app itself exports (fields with no card home kept under `extensions.agnai` / `extensions.risuai` /
+   `extensions.voxta`): Agnai native characters (every persona kind; a `data:` avatar embedded, a remote one never
+   fetched), textgen JSON and memory books; RisuAI lorebook files and modules (`.risum` through a clean-room RPack
+   table released under GPL-3.0-or-later, JSON modules, module CHARX); Voxta `.voxpkg` packages and loose `.zip`
+   exports (characters and memory books, unverified against real exports; `.voxpak` and `.vxz` refused). One file may
+   hold several items: core `liftFileItems` (`liftFile` refuses such a file), one workspace record per item (its
+   original the whole file plus the item id; duplicates by sha256 and item id; "from ‹file›" in the list), and one
+   CLI output per item named `<base>.<item>.<target>.<ext>`, its provenance and `--force` matching the item id. Chats
+   were left out. Detailed in `2026-11-23-ccedit-phase7-design.md`.
 
 Each phase gets its own implementation plan.
 
```

- [ ] **Step 6: Final verification.**

  Run: `CI=1 pnpm release-check` (port 4173 must be free; `CI=1` starts a fresh `vite preview`).

  Expected: exit 0. `pnpm test`: 134 files, 1977 passed. pack-smoke: OK. Playwright: 80 passed, 4 skipped (the 72 + 4 of Tasks 0–4, plus phase 7's 8).

- [ ] **Step 7: Commit.**

  ```sh
  git add apps/web README.md docs/superpowers/specs/2026-11-22-character-card-editor-design.md
  git commit -m "Web: items of a multi-item file in the list, new imports; Playwright, README and main §13 for phase 7"
  ```

## Appendix: what the plan writers ran

**Full stack.** S/plan7/try-items branch items7: a736487 → 3ad0a16 (T0) → c3f1c4d (T1) → 154db6c (T2) → f161cd1 (T3) → a9bfd46 (T4) → 1a1976a (T5). `CI=1 pnpm release-check` exit 0 on the first run: 134 files, 1977 tests, pack-smoke OK, Playwright 80 passed, 4 skipped. Each writer replayed its plan text on a fresh checkout of its base and got an identical tree.

### Writer: core


Clone: `S/try-core`, base master `a736487`. Commits: `3ad0a16` (Task 0) and `c3f1c4d` (Task 1, amended for the extensions ruling). Plain messages, no trailers.
`S/tasks-core.md` is generated from those commits by `S/gen-core/gen.py` (`{{FILE path rev}}` / `{{DIFF path a b}}`). Each diff was
checked with `git apply` in plan order on a fresh master checkout, and the result is byte-identical to `c3f1c4d`.

## What ran
- Baseline (master): `pnpm test` → 122 files, 1704 passed, 8 skipped.
- Task 0, red: forms + items → 23 failed, 22 passed (13 new-form rows; 10 items tests with `liftFileItems is not a function`).
  The forms table for the golden inputs was recorded on master before any change.
- Task 0, green: forms 34 and items 11 tests passed. `pnpm typecheck` exit 0. `pnpm test` → 124 files, 1749 passed, 8 skipped.
- Task 1, red: the core agnai test fails to load (no `lift/agnai.ts`); the 5 CLI tests fail (exit 1 from `notYet`).
- Task 1, green: core agnai 54 and CLI agnai 5 tests passed. The property tests were run 3 times. `pnpm typecheck` exit 0. `pnpm test` →
  126 files, 1809 passed, 8 skipped. The extra test over 1749 + 59 is purity covering `agnai.ts`.
- I built the CLI and ran `inspect` on two fixtures by hand; the output is in Task 1, Step 6. No web build or Playwright: neither task touches web code.

## Stubs
- None in production. `items.test.ts` uses `vi.mock` of `../src/container/unpack.ts`: by default it passes calls through to the real
  `unpackItems`, and `mockImplementationOnce` supplies a fake two-item result for the "multiple" and multi-item tests. Task 3
  can keep this file as it is, since its real Voxta path is tested in its own files.

## Interface additions beyond the head (not changes)
- `lift.ts` exports `type FirstStep = (json: JsonObject, rec: Recorder, options: LiftOptions) => { read: JsonObject; form: SourceForm }`
  and has `FIRST_STEPS: Record<Exclude<SourceForm, ReadDirectly>, FirstStep>`. Each new form maps to `notYet(form)`, which throws
  `ReadError("no-card", …)`. **Tasks 2 and 3 replace their own `notYet` lines** (risu-lorebook, risu-module, voxta-character,
  voxta-book); the Record type makes any missing entry a type error. `form` is what the later steps treat the
  file as. `report.form` stays the detected form. The later branches of `liftJson` now test `form`, not `detected.form`.
- `lift/file.ts`: `liftFile` and `liftFileItems` both go through the private `liftUnpacked(unpacked, bytes, fileName, options)`.
  `liftFile` checks the count before it lifts anything. Every item's `source.sha256` is the whole file's hash.
- `unpackItems` is `[{ ...unpack(bytes, options), item: null }]`; Task 3 puts its Voxta zip branch in front of it.
- `errors.ts`: Task 0 adds only `"multiple"`. Task 2 adds `"damaged"`.
- `lift/file.ts` (Task 1): `if (lifted.report.form === "agnai-character") embedDataAvatar(doc, binaries, extra);`. Task 3 may add its
  own post-lift hook next to it.

## Decisions (spec silent or ambiguous)
1. **Detection order.** §2.1 says the new rules don't override a "string name" or an "entries array". Taken literally, no Agnai
   character (it always has a string `name`) and no memory book (it has `entries`) could ever be detected. So the order is:
   spec switch, then the `data` object, then the new rules (each needs its own marker), then the entries array, World Info and V1. A file
   that matches a new rule's marker and would have been v1 or lorebook-v2 today now gets the new form; that is the intent. Everything
   else is pinned unchanged in `forms.test.ts`.
2. (Lead's ruling.) Agnai's character `extensions` object **merges into `data.extensions`**, as Agnai's Tavern export writes it.
   On a clash with a key the step writes (`agnai`, or `depth_prompt` from `insert`), the step's value wins and the original goes to
   `extensions.agnai.extensions.<key>`, with an info change. A non-object `extensions` goes to `extensions.agnai.extensions`. The memory book's own
   `extensions` is the V2 book's own field, so it stays the book's extensions. Its unmapped keys go to `extensions.agnai`, merged
   with an existing object; a non-object `extensions.agnai` is kept as a `loss`.
3. Agnai's form becomes V3 (`chara_card_v3`, read as form `v3`) for both the native and the textgen character: V3 carries `assets`, and the
   form avoids the "A V2 card: read as V3" info. A memory book is a bare V2 lorebook (form `lorebook-v2`).
4. Entry `name` → `comment`. When the entry also has a `comment` key, `comment` wins and `name` goes to the V2 entry's `name`.
5. Embedding the data: avatar happens in `liftFile`, not `liftJson`, because `liftJson` has no binaries. `liftJson` alone leaves a valid
   data: asset. It applies only to `report.form === "agnai-character"`, so other forms' data: assets are unchanged.
6. Infos beyond the spec's: one listing the Agnai fields kept in `extensions.agnai`, a culture that isn't a tag, and skipped
   persona values. `kind` and Agnai's bookkeeping (`_id`, `userId`, dates) are kept in `extensions.agnai`, never dropped.
7. Wrong-typed Agnai values are handed to the existing V3 steps, which record them as `loss`. Their kept-original keys are the V3
   pointers (`/data/first_mes`), not Agnai's names (`/greeting`).

## Risks / for other writers
- items7 (Task 4): `liftFileItems` is the call to use. A single-item `LiftedItem` is `liftFile`'s result plus `item: null`.
- Messages are user-facing: "Read as an Agnai character" / "… textgen character" / "… memory book"; the not-fetched info names the
  address, cut to 200 characters.
- Fixtures use `example.invalid` addresses (never fetched): seven files under `fixtures/apps/agnai/`, no README (Task 5's).

### Writer: risu


Clone: `S/try-risu`, branch `risu7`, rebased with no stub onto S/try-core HEAD `c3f1c4d` (Task 0 `3ad0a16` + Task 1).
Task 2 commit: `154db6c` (the plan text is generated from it by `scratchpad/risu-tools/gen.py`). Written first on a
stub (old commits `d3af4e2`/`78c9ccf`, branch `old-risu`, superseded).

## What ran
- Failing first (implementation stashed): rpack/risum/risu-lift test files fail on the missing modules; CLI: 10 failed.
  Before the inputs.ts change only "a directory of inputs picks up .risum files" fails (`expected 1 to be +0`).
- Green: rpack.test.ts 6, risum.test.ts 36 (2 of them read chatbot's real exports, skipped if absent),
  risu-lift.test.ts 24 (two fast-check properties, 300 runs each; repeated 6× with fresh seeds), cli/test/risu.test.ts 12.
  `pnpm typecheck` exit 0; `pnpm test` on c3f1c4d+154db6c: 130 files, 1899 passed (1891 + 8 skipped without web builds).
  `pnpm build:web`, `pnpm build:offline`, `pnpm pack-smoke` all OK (the JSON table bundles in Vite and the CLI).
- Replay: the plan text applied to a fresh clone at `c3f1c4d` (files created from the md, 8 diff blocks via
  `git apply`, table copied, fixtures generated) gives a tree identical to `154db6c`; its suite passes.

## Decisions (spec silent; simplest choice)
- Container: `Unpacked["container"]` and workspace `OriginalRecord.container` gain `"risum"`; `PayloadLocation` gains
  `{kind: "risum"; path?: string}` (`liftFile` names it `risum` / `risum:<member>`). A module CHARX stays container
  `"charx"`. CLI `folderContainer` maps `"risum"` to `"json"` (a lorebook folder). Agreed with core7.
- `ReadErrorCode` gains `"damaged"` in Task 2, after Task 0's `"multiple"`.
- `readRisum(bytes, options?: { maxExpanded?: number })`: one optional parameter beyond the plan head's signature, so a
  module CHARX keeps the CHARX expansion limit (`too-large`, the CHARX message). Smallest change; unpack passes it.
- `unpack` sends any file starting with byte 111 to the `.risum` reader (JSON never starts with "o"), so a `.risum` of
  another version is `damaged`, not "not JSON". `isRisum` itself stays `111, 0` as the head says.
- Module CHARX: members other than `module.risum` are a `loss` note (a lorebook has no place for files). A zip with
  `card.json` and `module.risum` is a card (as today) plus the §4 `info` note; `module.risum` stays its asset.
- Folder entries are kept (spec §4), with key `folder:N` as their key; also the plain `folder:` prefix is read.
  Members referring to a known folder carry its name; an unknown folder reference keeps the raw value.
- `risu_child_of` = the child's own `id` (RisuAI pairs a child with the earlier entry sharing its id); a child with no
  id gets none. The duplicate id is renamed by `lorebook.ids` (recorded).
- Every unmapped entry key goes to the entry's `extensions` under its own name; `extentions.*` are kept by name;
  `mode` → `risu_mode`. `use_regex` defaults to `false` and `enabled` is `true`, as RisuAI's V3 export writes them.
- A listed asset row that isn't an array but has a file is `damaged`. Data-URI type comes from the row's ext via
  core's `mediaType` (unknown → `application/octet-stream`; RisuAI may store WebP under ext `png`: not sniffed).
- Book names: the lorebook file is named from the file stem; a module from `module.name`, else the stem.
- Module: `type` is kept in `extensions.risuai` with the other module keys; keys beside a wrapped `module` are a
  `loss`, kept under `extensions.ccedit.original`.
- The CLI directory walk (`CARD_EXTENSIONS`) gains `.risum`. The web import zone's `accept` list is Task 5's.
- Raw U+F000 characters are written as `` escapes in every source and fixture (tool input decoded them once).

## Real exports
chatbot's clean-room exports `export1.risum` (one WebP) and `export3.risum` (CSS + MP3) are small and probe-only,
but spec §1 releases only the table into ccedit, so they are NOT copied: `risum.test.ts` reads them in place from
`/home/ramccor/repos/chatbot/docs/reports/2026-10-29-rpack-cleanroom/exports/` under `describe.skipIf(absent)`, the
reason in its title (lead's ruling). A machine-local check: skipped on any other machine (2 tests).

## Risks / for other writers
- `lift.ts`: Task 2 only replaces Task 0's `notYet("risu-lorebook")` / `notYet("risu-module")` lines in `FIRST_STEPS`
  (both read as `"lorebook-v2"`, named from `options.fileName`) and adds two imports; no liftJson branch.
- `unpack.ts`: Task 2 edits `unpackCharx` (module CHARX branch, card note) and adds the 111 check before JSON. Task 3
  (Voxta zips) edits the same file; Task 0's `unpackItems` calls `unpack()`, so `.risum`/module CHARX reach risu-module. A Voxta package check should come before the module-CHARX branch
  only if a Voxta zip could hold `module.risum` (it can't by its layout).
- Container `"risum"`: Task 4 (workspace/CLI items) and Task 5 (web: OriginalTab shows the container) see a new value.
- Files later tasks touch: unpack.ts, lift.ts, errors.ts, index.ts, workspace types.ts, cli inputs.ts, convert.ts.
- Task 5: import `fixtures/apps/risu/*` in Playwright; add `.risum` to `apps/web/src/list/ImportZone.tsx` accept.

### Writer: voxta

## voxta7 notes (Task 3)

**What ran.** Clone `S/try-voxta`, branch `task3-final`, commit `f161cd1`. It sits on risu7's `154db6c`, which is on Tasks 0 and 1 at `c3f1c4d`, so the plan order is 0 → 1 → 2 → 3. No stub is used. Earlier versions are on branches `old-task3`, `task3` and `task3-c3`.
- **Baseline at `154db6c`, with `voxta.test.ts` present:** 130 of 131 files passed. `voxta.test.ts` failed to load (`Cannot find module '../src/container/voxpkg.ts'`).
- **After Task 3:** `voxta.test.ts` passed 47 of 47 (fast-check properties at 300 runs). `pnpm typecheck` exited 0. `pnpm test` gave 131 files, 1940 passed, 8 skipped.
- **Rebase conflicts**, all side by side and resolved by keeping both:
  - the imports in `lift.ts`, `unpack.ts` and `index.ts`;
  - the `PayloadLocation` union (after `risum`);
  - `ReadErrorCode` (`"unsupported"` goes after `"damaged"`);
  - Task 2's `describe` chain (a `voxpkg-file` branch goes before `charx-file`, because `risum`'s path is optional);
  - the `FIRST_STEPS` lines.
  Task 2's module CHARX check stays inside `charxOf`.
- **Plan text** comes from the commit (`S/gen-voxta/make_plan.py`). Checked mechanically: all 25 ts blocks appear verbatim in `f161cd1` (after) or `154db6c` (before), and each snippet that is replaced is unique in `154db6c`.
- **Fixtures:** `node packages/core/test/helpers/voxta-fixtures.ts` regenerates them unchanged.

**How Task 3 hooks into Tasks 0–2**
1. Task 3 itself splits `unpackCharx` into an exported `unzipMembers(bytes, maxExpanded): Map`, plus `charxOf(members)` and `isZip`. Task 0 doesn't add these.
2. In `unpackItems`, the Voxta zip branch goes in front of Task 0's `return [{ ...unpack(bytes, options), item: null }]`. Plain `unpack()` is unchanged.
3. `refuseVoxtaName(fileName)` is the first statement of `liftFile` and `liftFileItems`. Task 0's `liftFile` already lifts a 1-item package and throws `multiple` for more.
4. In `lift.ts`, the two `notYet` lines in `FIRST_STEPS` are replaced: `voxta-character` maps to `{read, form: "v3"}` and `voxta-book` to `{read, form: "lorebook-v3"}`. `report.form` stays the detected form.
5. No post-lift hook is needed in `liftUnpacked`.

**Contract changes (the smallest ones, used consistently):**
1. `"$ccedit_voxta"` on a character gains `assets: JsonObject[]`: the card's `data.assets` list as the container laid it out. The icon comes first (`ccdefault:` for a PNG thumbnail, `embeded://thumbnail.<ext>` otherwise), then `{type: "other", uri, name: <member path as written>, ext}`. The lift is JSON-only, so without this it couldn't name the files. It also gains `kept` (a member's own `$ccedit_voxta` value, put in `extensions.voxta`).
2. Books also get `"$ccedit_voxta"`: `{ package? }`. §5 keeps the package "on every item", but the plan head says a book's json is book.json alone.
3. `voxtaItems` returns `VoxtaItem` = `{json, binaries, item, path}`. The member `path` is new; the payload location needs it.
4. New: `PayloadLocation` `{kind: "voxpkg-file"; path: string}` (`describe` prints `voxpkg-file:<path>`), and `ReadErrorCode` `"unsupported"` for .voxpak/.vxz.

**Decisions (the spec is silent):**
- **Container value.** A package reports `container: "charx"`. It is a zip of files, the CLI's `--format same` writes CHARX (which carries the assets), and the workspace `OriginalRecord`, the CLI folder meta and the web all keep their unions. The payload says `voxpkg-file:…`.
- **Detection.** A root `card.json` or `card_v4.json` makes a zip a CHARX, never a package. Path matching ignores case. A zip with only `Books/` and no `package.json` is not a package (it gives no-card, as today).
- **Order.** Entry character (`EntryResource.Id`), then the other characters, then all books, each in archive order. Scenarios and collections go to the entry character, else the first character, else the first book. Member files that no character claims (a scenario thumbnail, …) travel with the first item as `other` assets at `embeded://<safe path>`. On a book they are binaries with an `info` change, and the writer records the loss.
- **Ids.** Ids are unique per file: a repeated GUID gets `#2`. A missing `Id` falls back to the folder name, and a blank `Name` labels the item by its id. When two books share an Id, `MemoryBooks` links the first, and both are still items.
- **Thumbnail.** It is a PNG by its bytes (`readPng` succeeds), not by its name. If there are several thumbnails, the first PNG wins and the others become assets. Asset paths go through `safePath`, with `-2` on a collision, and `name` keeps the raw path. That closes zip-slip into CHARX output, so nothing is lost.
- **Mapping.** `Culture` that isn't a language tag stays in `extensions.voxta.Culture` (`info`). `ExplicitContent` is always kept in `extensions.voxta`, and `true` adds an `info` change on `/data/rating`. Dates are strict ISO 8601 (≤7 fraction digits, an offset or Z; no offset means UTC); before 1970 or invalid is a `loss`. Nulls of mapped fields are read as absent (one `info`). A wrong type is a `loss`, kept under `extensions.ccedit.original` by its Voxta pointer (`/Profile`; entries `/Keywords`; a merged book's bad `Items` under the card's `/$ccedit_voxta/books/<i>/Items`). A key that clashes with what ccedit puts in `extensions.voxta` (`package`, `scenarios`, `collections`, entry `weight`/`book`) is kept as a `loss`.
- **Macros.** Macros are rewritten in the template texts (description, appearance, personality, scenario, first_mes, alternate_greetings, mes_example, system_prompt, post_history_instructions) and in entry contents. They are not rewritten in name, nickname, creator_notes, creator or version, or in anything kept in `extensions.voxta` (Context, Instructions, … stay as Voxta wrote them). A rewrite gives one `mechanical` change per text. "Other Scriban" means any `{{…}}` other than `{{char}}`/`{{user}}`, or any `{%…%}`, and one `info` change lists their V4 pointers in `after`.
- **Books.** A merged `character_book` is named "A + B" with no description. Every book's own fields (all but Items) are in `character_book.extensions.voxta.books`. Each entry records its `extensions.voxta.book` (the book Id). Rank means distinct weights in ascending order, so the lowest is 1 and an entry with no weight is 0. `Deleted: true` keeps the entry with `enabled: false`. A book that doesn't link anything is still its own lorebook item. A missing linked book gives an `info` change.
- **specRef** is `"phase 7 §5"` for the Voxta steps, and `§2.3` / `§4.3` for losses, as elsewhere.

**Risks / for the executor and other writers:**
- The format is unverified against real exports (spec §9). The fixture is hand-built. The `MemoryBooks/` folder variant and the asset type `"other"` are guesses.
- Task 4/5: items come with `item.id` = GUID; the `source.container` is `"charx"`. The fixture `fixtures/apps/voxta/harbour.voxpkg` lists 4 items (Mira, Tomas, Saltmarsh, Mira's memories); `harbour-export.zip` the same 4 starting with Tomas. File pickers may want `.voxpkg` in their accept lists (Task 5).
- Zip member times are local time, so fixture bytes vary by time zone. The test compares members, not archive bytes. Don't add these archives to any sha256-pinned list.

### Writer: items


Clone `S/try-items` (branch `items7`), cloned from `S/try-stack` at `f161cd1` (Tasks 0–3). Commits: `a9bfd46` (Task 4) and
`1a1976a` (Task 5). Plain messages, no trailers. `S/tasks-items.md` is generated from those commits by `S/gen-items/gen.py`
from `tasks-items.tmpl.md`. Replay check (`S/gen-items/replay.py`): every diff block `git apply`d in plan order and every file
block written on a fresh `f161cd1` checkout gives a tree identical to `1a1976a` (`343376e6`).

## What ran
- Task 4, red (the test files put on `f161cd1` in a throwaway worktree): 24 failed. names 6, write 1, the store contract 1 each in
  memory-store and idb-store, workspace items 8 of 9, CLI items 7 of 8. The two that pass are the "single item unchanged" tests.
- Task 4, green: names 38, write 26, memory-store 17, idb-store 23, workspace items 9, CLI items 8. `pnpm typecheck` exit 0.
  `pnpm test` gave 133 files, 1965 passed, 8 skipped without web builds, and 1973 passed with them.
- Task 5, red (on `a9bfd46`): web items 4 failed. Playwright phase7 on chromium-static: 2 failed ("· from harbour.voxpkg" missing).
- Task 5, green: web items 4 passed. Both builds OK. `CI=1 npx playwright test apps/web/e2e/phase7.spec.ts`: 8 passed.
- Final: `CI=1 pnpm release-check` exit 0. 134 files, 1977 unit tests passed. pack-smoke OK. Playwright 80 passed, 4 skipped.

## Stubs
None. The tests use Task 3's real fixture `fixtures/apps/voxta/harbour.voxpkg` (Mira, Tomas, Saltmarsh, Mira's memories) and
real Agnai/RisuAI fixtures. The CLI's twin-label package is built in the test with `core/test/helpers/zip.ts` (fflate via core).

## Interface additions beyond the head (the smallest change each)
1. `CardSummary.item` is `SummaryItem` = `ItemRef & { fileName }`, not a bare `ItemRef`. The list needs the file name for
   "from ‹file›", and a summary has no other way to it. `summaryItemOf(original)` builds it, and `summarize()`'s base gains `item`.
2. `Store.findBySha256(sha256, item?: string)`. Without `item`, only an original without one matches. IdbStore walks the
   `bySha256` index with a cursor, so no schema change is needed: `item` lives in the stored OriginalRecord value.
3. `ImportResult.duplicates[]` gains `item?: ItemRef`. The web notice reads "harbour.voxpkg (Mira) is already in the workspace".
4. Core `itemFileName(fileName, label)` in `names.ts` is the head's `${base}.${baseNameFor(label)}${ext}`. A name with no
   extension gets a trailing ".", so `outputName` keeps the slug. The CLI (`outputBase`) and the web export both use it.
5. `provenanceOf(source)` accepts `item?: string | undefined`. `Provenance`'s imported variant gains `item?`.
6. CLI: `ConvertCommand.read` returns `LiftedItem[]`. `ReportItem` gains `item?: ItemRef`, and `itemTitle()` prints
   "‹input› (‹label›)". Safety `Target` gains `item?`. `isEarlierOutput(path, kind, source, item?)` compares `item` with the
   provenance's (absent = absent), and its function form gets `(fileName, item)`.
7. `liftOriginal` returns a `LiftedItem`. For an original with `item`, it picks that id out of `liftFileItems`, or throws
   `ReadError("no-card", "<file> no longer holds the item <label> (<id>).")`.

## Decisions (spec silent)
- `summary.item` is set whenever the lift gives an item. That includes a one-character package, which then also shows "from ‹file›".
- Summary name: the card's `data.name`, else the item's label. A Voxta lift already names each item, so the label is a fallback.
- Download original stays the whole file under its own name (§2.4). Reset and re-upgrade pick the item out of it.
- The CLI reads a multi-item file once in pass 3 for all its items: they are next to each other, and its sha256 is checked once.
  A whole-file read failure stays one failed report item with no `item`. A failure after that point fails only the item.
- An earlier output found in a directory counts as an item's output when its stem is `<input stem>.<slug>`, the slug holds
  no ".", and its provenance has an `item`.
- Two items whose labels give the same slug get the same output name. The existing collision rule blocks both, and the
  run says so (tested). No id suffix is added.
- Directory walks (CLI `CARD_EXTENSIONS`, web `pickFolderFiles`) add `.voxpkg`. They do not add `.zip`: a folder's other zips
  aren't cards. A `.zip` is read when named on the command line or picked with Import.
- `--image` with a file of several items fails that file. `export` and `unpack` fail a package as "not a V4 card". The folder
  meta's `source` stays `{fileName, sha256}`, with no item; pack and diff are unchanged.
- `validate` (small addition): a file of several items gives "not a V4 file (it holds N items: characters and books); run
  ccedit upgrade first". Before, it gave a misleading "The CHARX archive has no card_v4.json or card.json."

## Risks / for the executor
- Port 4173: Task 5's Playwright and release-check need it free (`CI=1` starts its own `vite preview`).
- Web fixture reads in vitest must avoid `new URL(\`…${x}\`, import.meta.url)`. Vite rewrites it into an asset URL (seen as
  `ENOENT …/test/undefined`), so `apps/web/test/items.test.tsx` uses `node:path`.
- user-event's `upload` applies the input's `accept`. Until `.voxpkg` is listed, the web test's upload imports nothing.
- `IdbStore.findBySha256` loads each matching original (whole-file bytes) to read its item. That is fine for packages, but it
  is one read per item of the same file.
- The Voxta format itself is unverified (spec §9; Task 3's notes). The README says so.

