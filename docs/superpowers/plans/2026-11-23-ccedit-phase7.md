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
