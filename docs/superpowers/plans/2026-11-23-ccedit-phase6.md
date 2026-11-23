# Character Card Editor — Phase 6 (Library Comforts, World Info and Two Lint Rules) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Read SillyTavern World Info lorebooks, add the `repeated-text` and `remote-image-link` lint rules, and give the web editor a sortable card list, read-only folder import and a full-size picture view.

**Architecture:** Core gains a `world-info` lift step behind a new `st-world-info` source form (mapped to the V2 book the existing steps read, so Appendix F decorators come for free), and two lint rules in the one-file-per-rule registry — so CLI and web get all three with no other change. The web app gains `sortSummaries` beside `filterSummaries`, a folder import on the existing `ImportZone` (webkitdirectory input and folder drop, batched through `workspace.importFiles`), and a picture dialog opened from the list thumbnail and the Assets tab.

**Tech Stack:** unchanged from phase 5 (Node 26, TypeScript 7.0.2, pnpm 10.33.0, Vitest 5.1.1, fast-check 4.11.0, React 19.3.1, Vite 8.3.6, radix-ui 1.8.1, Testing Library, @playwright/test 1.65.0). No new dependency.

**Spec:** `docs/superpowers/specs/2026-11-23-ccedit-phase6-design.md` ("§" below). It builds on `2026-11-22-character-card-editor-design.md` ("main §") and the phase 2–5 specs. World Info field names: SillyTavern's export, as read by `../chatbot/companion/lorebooks.py` (`as_v3`, read-only reference) and SPEC_V4 Appendix F in `../chatbot/docs/reference/character-card-spec-v3/`.

## Global Constraints

- **Originals are never overwritten.** Web: no write-back API (`showSaveFilePicker`, `createWritable`, `showDirectoryPicker`, read-write `showOpenFilePicker`); folder import uses only `<input type="file" webkitdirectory>` and the read-only drop entries API; files leave only through `apps/web/src/download.ts`. CLI: unchanged guard.
- **Nothing lost silently.** Every World Info field reaches the V4 book or an `extensions` entry; a wrong-typed value is a `loss` change kept under `extensions.ccedit.original` (main §11). Folder import counts and reports every skipped file.
- **No network.** CSPs unchanged; `remote-image-link` never fetches; every Playwright test runs under the network guard.
- **One lint registry** (main §8): each rule one file `packages/core/src/validate/rules/<id>.ts`, same diagnostics in CLI `validate` and the web Problems panel; rules added to main §8's table.
- **One editing tab** and every phase 2 editing rule: controls disabled when `useLock().readOnly` (sort and the picture dialog stay enabled — they change nothing); failures shown through `panels/useRun.ts`; read-only tests assert inside `waitFor`.
- **Purity.** `packages/core/src` has no `node:`, `process`, `Buffer`, DOM (purity test). `__proto__` safety: input-keyed assignments in core use `own()`.
- **Storage access** for the sort choice is wrapped in try/catch; missing, unknown or throwing storage means the default order.
- **Tooling:** ESM, TypeScript 7.0.2 strict, `.ts`/`.tsx` relative imports, exact pins. Every web task runs `pnpm build:web && pnpm build:offline` and `CI=1 npx playwright test` (all four projects) before it reports done.
- **Commits** are the user's own: no `Co-Authored-By`, no generated-by footer, no session links.

**User decisions (already made):**
- Phase 6 = six features in one spec and one plan: sort, folder import, full-size picture (ST-CardGen comparison); SillyTavern World Info, `repeated-text`, `remote-image-link` (character-architect comparison).
- Out: AI generation, prompt simulation and lorebook trigger testing, network integrations, a library that moves or deletes files, V2-only output.
- A phase 5 card folder inside an imported folder is skipped and listed ("pack it with `ccedit pack`"), not packed in the browser.

---

## Tasks and owners

| Task | Name | Writer |
|---|---|---|
| 0 | Core: SillyTavern World Info (`st-world-info` form, `world-info` lift step, change record) | core6 |
| 1 | Core: lint rules `repeated-text` and `remote-image-link` | core6 |
| 2 | Web: sort the card list | web6 |
| 3 | Web: folder import (input, folder drop, batches, progress/Cancel, summary, storage check) | web6 |
| 4 | Web: full-size picture dialog (list thumbnail, Assets tab) | web6 |
| 5 | Playwright, README, main §8/§13, final verification | web6 |

## Shared interfaces (binding)

```ts
// packages/core/src/model.ts (Task 0)
export type SourceForm = /* existing */ | "st-world-info";
// packages/core/src/detect.ts: no `spec`, `entries` a non-array object whose values are all objects → { kind: "lorebook", form: "st-world-info", specVersion: null }
// packages/core/src/lift/world-info.ts (Task 0)
/** The V2 lorebook SillyTavern itself would make from a World Info export (§5), and the changes recorded. */
export function worldInfoAsV2(json: JsonObject, rec: Recorder): JsonObject;
// change step id: "world-info"

// packages/core/src/validate/rules/repeated-text.ts, remote-image-link.ts (Task 1) — LintRule, ids exactly:
//   "repeated-text" (warning), "remote-image-link" (warning); no fix().

// apps/web/src/list/filter.ts (Task 2)
export type SortKey = "edited" | "name" | "creator" | "problems" | "form";
export const DEFAULT_SORT: SortKey = "edited";
export function sortSummaries(list: readonly CardSummary[], key: SortKey): CardSummary[];
// localStorage key "ccedit.sort"

// apps/web/src/list/folder.ts (Task 3) — pure
export interface FolderPick { cards: File[]; skipped: number; cardFolders: string[] }   // cardFolders: relative folder paths
export function pickFolderFiles(files: readonly { path: string; file: File }[]): FolderPick;
// batch size 20; summary "Imported N cards; D already in the workspace; F failed; S other files skipped"

// apps/web/src/picture/PictureDialog.tsx (Task 4)
export function PictureDialog(props: { open: boolean; onOpenChange(open: boolean): void; bytes: Uint8Array | undefined; label: string }): JSX.Element;
```

## Cross-task agreements (binding)

- Tasks 0–1 (core) and Tasks 2–4 (web) are written in parallel from master; Task 5 builds on all five.
- Task 5 owns every README edit and the main spec edits (§8 lint table rows for both rules; §13 phase 6 entry); earlier tasks leave both alone.
- The summary form label for World Info reads "st-world-info → V4" through the existing `formLabel` (no web change needed beyond what Task 0's type addition requires to type-check).
