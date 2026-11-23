# Character Card Editor — Phase 2 (Web Editor) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A browser editor (`apps/web`) over the phase 1 core: import any card in use, review its upgrade, edit it as V4 (Character, Greetings, Lorebook with decorator controls, Raw JSON, Original), and export V4 JSON/PNG/CHARX — from a static folder or one offline `ccedit.html`, with all data kept in the browser and no write-back to imported files.

**Architecture:** Three layers. `packages/core` (exists) gains decorator-line parsing, a structural diff, output naming, lint quick fixes and precompiled validators. A new DOM-free `packages/workspace` holds every non-drawing behaviour — storage adapters (IndexedDB / memory), import, JSON-Patch edits with undo, review decisions, original-file operations, export, backup/restore, the single-editing-tab lock — as plain functions tested in Vitest. `apps/web` is React 19 rendering and wiring only, built twice (static folder and single offline HTML) and smoke-tested with Playwright in Chromium and Firefox.

**Tech Stack:** Node 26, TypeScript 7.0.2, pnpm 10.33.0, Vitest 5.1.1, fast-check 4.11.0 (existing); React 19, Vite, vite-plugin-singlefile, CodeMirror 6, Radix primitives, @tanstack/react-virtual, idb, fake-indexeddb, Testing Library + jsdom, @playwright/test — exact versions in Task 0.

**Spec:** `docs/superpowers/specs/2026-11-22-ccedit-phase2-web-design.md` (the phase 2 spec; "§" without prefix below means it). It narrows the main spec `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` ("main §"). Card format: `../chatbot/docs/reference/character-card-spec-v3/SPEC_V4.md` ("V4 §").

## Global Constraints

- **Originals are never overwritten.** The app never requests write access to an imported file: no `showSaveFilePicker`, no `createWritable`, no `showOpenFilePicker`/`showDirectoryPicker` with `mode: "readwrite"`. Every export is a browser download (an `<a download>` on a Blob URL) under a new name `<base>.v4.<ext>` (lorebook always `.json`, `.apng` input → `.png`). `OriginalRecord.bytes` are written once at import, never modified, deleted only when the card is removed, and included in every backup. A test enforces the no-write-back rule (Task 15).
- **Nothing lost silently.** Every core `loss` change stays listed in the Review panel with where its value was kept; storage failures keep the card in memory and say so; one failing card never stops the others (import, export, restore).
- **No network.** The app makes no request beyond its own files. A Content Security Policy enforces it; Playwright fails any run with another request (Task 15).
- **Purity.** `packages/core/src` and `packages/workspace/src` import no `node:` module and use no `process`, `Buffer`, `document`, `window`, `localStorage`. `packages/workspace/src` may use `indexedDB` only in `idb-store.ts`/`open.ts` and `BroadcastChannel` only in `lock.ts`. Purity tests enforce both (Tasks 0, 5).
- **Language and tooling** as phase 1: ESM only, TypeScript 7.0.2 with the repo's `tsconfig.base.json` flags (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `erasableSyntaxOnly`), relative imports with `.ts`/`.tsx` extensions, exact dependency versions (no ranges).
- **Conventions from phase 1 (binding):** edits are core `PatchOp[]` applied with `applyPatch`; pointers are built with core `pointer()`, never by interpolation; a judgement's `alternatives[0]` is what Reject applies; card-level `extensions.ccedit.original` keys are source-root pointers. Lorebook entries live at `/data/character_book/entries` for a card and `/data/entries` for a standalone lorebook (as `validate`/lint use).
- **Browsers:** current and previous Chrome/Edge and Firefox, desktop. Playwright runs both against both builds.
- **Commits** are the user's own: no `Co-Authored-By`, no generated-by footer, no session links.

**User decisions (already made):**
- "§13 list + workspace tools": phase 2 = workspace (incl. download original, reset, re-upgrade with diff, backup/restore), card list, Review, Problems, Character/Greetings/Lorebook/Raw JSON/Original tabs, V4 export, decisions-file export. Assets/Scripts/Variables/Locales/Meta tabs stay in phase 3.
- "Single offline HTML file": ship a static folder AND one self-contained `ccedit.html` that opens from `file://`.
- "Current Chrome/Edge + Firefox": both tested, desktop; Safari untested.
- Architecture option 1: headless `packages/workspace` + thin React `apps/web`.
- The phase 2 spec as written (approved section by section).

---

## File Structure

```
package.json                          root scripts: build, typecheck, test, build:web, build:offline, e2e (Task 0)
vitest.config.ts                      test projects: node (core, cli, workspace) and jsdom (web) (Task 0)
playwright.config.ts                  Chromium + Firefox, both builds (Tasks 0, 1, 15)
tools/vendor-schemas.mjs              also emits precompiled validators (Task 4)

packages/core/src/
  decorator-table.ts                  known decorators of V4 §9.3: name, argument shape, values, order rule (Task 2)
  decorator-run.ts                    parseRun / serializeRun / DecoratorLine (Task 2)
  diff.ts                             diff / takeDiff (Task 3)
  names.ts                            outputName(fileName, kind, format); CLI switches to it (Task 3)
  validate/lint.ts                    LintRule gains optional fix(); entry-id rule implements it (Task 3)
  validate/validators.generated.ts    Ajv standalone ESM code (Task 4)
  validate/schema.ts                  uses the generated validators, no runtime compile (Task 4)

packages/workspace/                   new package @ccedit/workspace (Tasks 0, 5-8)
  src/types.ts                        CardId, OriginalRecord, Decision, UpgradeSidecar, CardSummary, CardRecord, StoredCard
  src/store.ts                        Store interface
  src/memory-store.ts                 MemoryStore
  src/idb-store.ts                    IdbStore (idb), schema v1 layout, migrations hook
  src/open.ts                         openStore(): probe IndexedDB, fall back to memory
  src/summary.ts                      summarize(record) → CardSummary (name, counts)
  src/history.ts                      per-card undo/redo stacks of {ops, inverse, label}
  src/autosave.ts                     debounced writer with injectable timers
  src/events.ts                       tiny typed emitter
  src/workspace.ts                    Workspace class: the operations table of §3.2
  src/review.ts                       accept / reject / editDecision / finishReview helpers
  src/decisions.ts                    decision keys (main §10.1) and the decisions file
  src/original-ops.ts                 reset / reupgrade / takeDiff wiring
  src/export.ts                       exportV4 → files or zip, per-card failures
  src/backup.ts                       backup() / restore() zip format (§4.4)
  src/lock.ts                         single-editing-tab lock over an injected channel
  src/index.ts
  test/*.test.ts

apps/web/                             new package @ccedit/web (Tasks 0, 9-15)
  index.html                          CSP meta; mounts #root
  vite.config.ts                      static build (base "./")
  vite.offline.config.ts              single-file build → dist-offline/ccedit.html
  src/main.tsx, src/App.tsx
  src/state/WorkspaceContext.tsx      provider + hooks: useSummaries, useCard, useSaveState, useStorageMode, useLock
  src/layout/Columns.tsx              three columns / tabs below 900 px
  src/list/CardList.tsx, src/list/ImportZone.tsx
  src/banners/StorageBanner.tsx, src/banners/LockNotice.tsx
  src/ErrorBoundary.tsx
  src/code/CodeField.tsx              CodeMirror 6 field, macro highlighter, token estimate
  src/editor/EditorTabs.tsx
  src/editor/CharacterTab.tsx, src/editor/GreetingsTab.tsx
  src/editor/lorebook/LorebookTab.tsx, EntryList.tsx, EntryPane.tsx, DecoratorControls.tsx
  src/editor/RawJsonTab.tsx, src/editor/OriginalTab.tsx, src/editor/ReupgradeDiff.tsx
  src/panels/ReviewPanel.tsx, src/panels/ProblemsPanel.tsx
  src/export/ExportDialog.tsx, src/backup/BackupMenu.tsx, src/download.ts
  src/styles/tokens.css, src/styles/app.css
  test/*.test.tsx                     component tests (jsdom)
  e2e/*.spec.ts                       Playwright (Tasks 1, 15)
```

## Shared interfaces (binding for every task)

### Core additions

```ts
// packages/core/src/decorator-run.ts
export type DecoratorLine =
  | { kind: "known"; name: KnownDecoratorName; args: string[]; fallbacks: DecoratorLine[]; raw: string }
  | { kind: "unknown"; name: string; args: string[]; fallbacks: DecoratorLine[]; raw: string };
export interface DecoratorRun { lines: DecoratorLine[]; body: string }
export function parseRun(content: string): DecoratorRun;            // leading @@ run per V4 §9.1/§9.2
export function serializeRun(run: DecoratorRun): string;            // untouched lines re-emit `raw` byte for byte
export function formatLine(line: Omit<DecoratorLine, "raw">): string; // canonical text for an edited line
export function editLine(line: DecoratorLine, args: string[]): DecoratorLine; // new args, raw = formatLine(...)

// packages/core/src/decorator-table.ts
export type ArgShape = "none" | "int" | "number" | "list" | "enum" | "text";
export interface KnownDecorator { name: string; shape: ArgShape; values?: readonly string[]; group?: "placement" | "forcing" | "recursion" | "matching" | "keys" | "other"; specRef: string }
export const KNOWN_DECORATORS: readonly KnownDecorator[];
export type KnownDecoratorName = (typeof KNOWN_DECORATORS)[number]["name"]; // or string if the table isn't `as const`
export function knownDecorator(name: string): KnownDecorator | undefined;

// packages/core/src/diff.ts
export interface DiffEntry { path: string; before: Json | undefined; after: Json | undefined }
export function diff(a: Json, b: Json): DiffEntry[];                // lorebook entries matched by id
export function takeDiff(base: Json, entry: DiffEntry): PatchOp[];  // ops that set base's value at entry.path to entry.after

// packages/core/src/names.ts
export function outputName(fileName: string, kind: "card" | "lorebook", format: OutputFormat): string; // "<base>.v4.<ext>"

// packages/core/src/validate/lint.ts (extended)
export interface LintRule { id: string; check(doc: JsonObject, kind: "card" | "lorebook"): Diagnostic[]; fix?(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined }
export function quickFix(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined;
```

### Workspace

```ts
// packages/workspace/src/types.ts
import type { Binaries, Json, JsonObject, PayloadSummary, SourceForm, UpgradeReport } from "@ccedit/core";
export type CardId = string;
export interface OriginalRecord {
  fileName: string; sha256: string; bytes: Uint8Array;
  container: "json" | "png" | "apng" | "charx"; form: SourceForm; specVersion: [number, number] | null;
  payloads: PayloadSummary[]; converter: string; importedAt: string;
}
export type Decision = { kind: "accept" } | { kind: "reject" } | { kind: "edit"; value: Json };
export interface UpgradeSidecar { report: UpgradeReport; pending: string[]; decisions: Record<string, Decision> }
export interface CardSummary {
  id: CardId; kind: "card" | "lorebook"; name: string; creator: string; form: SourceForm;
  pending: number; errors: number; updatedAt: string; hasImage: boolean;
}
export interface CardRecord { id: CardId; kind: "card" | "lorebook"; card: JsonObject; upgrade?: UpgradeSidecar; summary: CardSummary }
export interface StoredCard { record: CardRecord; original: OriginalRecord; binaries: Binaries }
export type SaveState = "saved" | "pending" | "failed";
export type StorageMode = "idb" | "memory";

// packages/workspace/src/store.ts
export interface Store {
  readonly mode: StorageMode;
  listSummaries(): Promise<CardSummary[]>;
  getRecord(id: CardId): Promise<CardRecord | undefined>;
  getOriginal(id: CardId): Promise<OriginalRecord | undefined>;
  getBinaries(id: CardId): Promise<Binaries>;
  findBySha256(sha256: string): Promise<CardId | undefined>;
  putCard(card: StoredCard): Promise<void>;                 // one transaction: record + original + binaries
  putRecord(record: CardRecord): Promise<void>;             // autosave path
  replaceCard(record: CardRecord, binaries: Binaries): Promise<void>; // reset / re-upgrade (original untouched)
  remove(ids: CardId[]): Promise<void>;
  usage(): Promise<{ used: number; quota: number } | undefined>;
}

// packages/workspace/src/workspace.ts
export interface ImportResult { imported: CardId[]; duplicates: { fileName: string; existing: CardId }[]; failed: { fileName: string; reason: string }[] }
export interface ExportResult { files: { name: string; bytes: Uint8Array }[]; failed: { id: CardId; name: string; reason: string }[] }
export type WorkspaceEvent =
  | { type: "listChanged" } | { type: "cardChanged"; id: CardId }
  | { type: "saveState"; id: CardId; state: SaveState } | { type: "storageMode"; mode: StorageMode };
export class Workspace {
  static async open(options?: { store?: Store; now?: () => string; uuid?: () => string; autosaveMs?: number }): Promise<Workspace>;
  readonly mode: StorageMode;
  on(listener: (e: WorkspaceEvent) => void): () => void;
  summaries(): Promise<CardSummary[]>;
  card(id: CardId): Promise<CardRecord | undefined>;        // the in-memory working copy when open
  original(id: CardId): Promise<OriginalRecord | undefined>;
  binaries(id: CardId): Promise<Binaries>;                  // for thumbnails and previews (read-only)
  usage(): Promise<{ used: number; quota: number } | undefined>; // status bar
  saveState(id: CardId): SaveState;
  importFiles(files: { name: string; bytes: Uint8Array }[]): Promise<ImportResult>;
  edit(id: CardId, ops: PatchOp[], label: string): Promise<void>;
  undo(id: CardId): Promise<boolean>; redo(id: CardId): Promise<boolean>;
  canUndo(id: CardId): boolean; canRedo(id: CardId): boolean;
  accept(id: CardId, changeId: string): Promise<void>;
  reject(id: CardId, changeId: string): Promise<void>;
  editDecision(id: CardId, changeId: string, value: Json): Promise<void>;
  acceptStep(id: CardId, step: string): Promise<void>;
  finishReview(id: CardId): Promise<void>;                  // throws if anything is pending
  decisionsFile(id: CardId): Promise<Uint8Array>;           // main §10.1 JSON
  downloadOriginal(id: CardId): Promise<{ name: string; bytes: Uint8Array }>;
  reset(id: CardId): Promise<void>;
  reupgrade(id: CardId): Promise<DiffEntry[]>;              // stored.card vs fresh lift of the original
  takeReupgrade(id: CardId, entries: DiffEntry[]): Promise<void>; // applies takeDiff for each as one undoable edit
  exportV4(ids: CardId[], options: { format: OutputFormat; provenance: boolean }): Promise<ExportResult>; // several → one zip file named "ccedit-export.zip"
  backup(): Promise<{ name: string; bytes: Uint8Array }>;   // "ccedit-backup-<yyyy-mm-dd>.zip"
  restore(bytes: Uint8Array, onConflict: (id: CardId, name: string) => Promise<"replace" | "keep-both">): Promise<ImportResult>;
  remove(ids: CardId[]): Promise<void>;
  flush(): Promise<void>;                                   // write pending autosaves now
  reload(): Promise<void>;                                  // drop working copies + history unsaved, re-read the store
  readonly readOnly: boolean;                               // database from a newer version; mutations reject (ReadOnlyWorkspaceError)
}

// packages/workspace/src/lock.ts
export interface LockChannel { postMessage(m: unknown): void; onmessage: ((e: { data: unknown }) => void) | null; close(): void }
export type LockState = "editor" | "read-only";
export class EditorLock {
  constructor(channel: LockChannel, options?: { heartbeatMs?: number; timeoutMs?: number; now?: () => number; setInterval?: typeof globalThis.setInterval; clearInterval?: typeof globalThis.clearInterval; tabId?: string });
  readonly state: LockState;
  start(): Promise<LockState>; takeOver(): void; onChange(listener: (s: LockState) => void): () => void; stop(): void;
}
```

### Web

- `WorkspaceContext` exposes the `Workspace`, the `EditorLock` state and hooks; components call workspace methods directly and re-render on events. When the lock is `read-only`, every editing control is disabled (`readOnly` prop flows from the hook `useLock()`).
- Every edit a component makes is `workspace.edit(id, ops, label)` with ops built from core `pointer()`; text fields debounce into one edit per 500 ms of typing (one undo step per burst).
- `download(name, bytes, type)` in `src/download.ts` is the only way files leave the app.

## Cross-task agreements (binding)

Settled while the plan was written; each refines the shared interfaces above.

### Agreed in Tasks 0-4

None of these renames, re-types or re-shapes a contract; they pin down semantics the contracts leave open, or add exports. Writers of Tasks 7, 12 and 15 need them.

1. **`DecoratorRun.body` (decorator-run.ts) starts with the line break that ends the run's last line** (`parseRun("@@depth 2\n\nText").body === "\n\nText"`; `""` when the content is only the run; the whole content when there is no run). That is what makes `serializeRun(parseRun(c)) === c` exact for every `c`. `serializeRun` puts a body that does not start with `\n` (one an editor wrote) after an empty line. Additive helpers the Lorebook UI (Task 12) should use instead of touching `body` directly: `bodyText(run: DecoratorRun): string` (the text as §9.1 uses it, without the empty lines after the run), `withBodyText(run: DecoratorRun, text: string): DecoratorRun` (keeps the old gap), `withLines(run: DecoratorRun, lines: DecoratorLine[]): DecoratorRun` (removing the last line also drops the gap). `editLine` returns the same line object when the args are unchanged, and keeps the extra `@` of a fallback.
2. **decorator-table.ts additive exports:** `isKnownDecorator(name: string): name is KnownDecoratorName`, `argProblem(d: KnownDecorator, args: readonly string[]): string | undefined`, `FORCING_ORDER: readonly KnownDecoratorName[]`, `PLACEMENT_ORDER: readonly (readonly KnownDecoratorName[])[]`, `REPEATABLE`, `OPEN_ENUMS`, `EXCLUSIVE_PAIRS`. `KnownDecoratorName` is the literal union of the 27 names (the table is `as const`). Groups used: `forcing` (activate, dont_activate, keep/dont_activate_after_match), `placement` (position, depth, reverse_depth, instruct_depth, reverse_instruct_depth, role), `recursion`, `matching` (match_full_word, match_partial_word), `keys` (additional_keys, exclude_keys, exclude_keys_all), `other` (the rest).
3. **`takeDiff` paths are positions in the first document as it is changed in diff order.** To take several entries (Task 7 `takeReupgrade`), compute each entry's ops against the document with the earlier entries' ops already applied: `let doc = card; const ops = []; for (const e of entries) { const o = takeDiff(doc, e); doc = applyPatch(doc, o); ops.push(...o); }`, keeping `entries` in the order `diff` returned them. Taking one entry is always safe; after it the UI must call `reupgrade()` again for fresh paths (Task 14). Reordered lorebook entries come back as one entry for the whole `entries` array.
4. **`freshEntryId(e: JsonObject, n: number, isTaken: (id: string) => boolean): string`** is exported from core (the lift's id scheme, now shared with the lint fix). Task 12's "duplicate (fresh id)" should use it.
5. **Test and e2e plumbing (Task 0) other tasks build on:** Vitest projects are named `node` (core + cli), `workspace` (node env, `packages/workspace/test/setup.ts` imports `fake-indexeddb/auto`, so `indexedDB` exists in every workspace test; a test that needs it missing uses `vi.stubGlobal("indexedDB", undefined)`) and `web` (jsdom). `@ccedit/core` and `@ccedit/workspace` keep their `dist` package exports; the web app reaches their sources through `alias` (exported from `apps/web/vite.config.ts`), tsconfig `paths` and the Vitest aliases. E2E specs import `test`/`expect` from `apps/web/e2e/fixtures.ts`: fixtures `build` ("static" | "offline", set per project), `appUrl`, and an automatic network guard; the four projects are `chromium-static`, `chromium-offline`, `firefox-static`, `firefox-offline`.

### Agreed in Tasks 5-8

Both raised issues were approved by the controller and are written into the tasks:
1. `EditorLock` takes `beforeHandOver?: () => Promise<void>` in its options (exported as `EditorLockOptions`) and has a `tabId` getter (Task 8). The web app passes `beforeHandOver: () => workspace.flush()`.
2. `Store` has `readonly readOnly: boolean` (Task 5; `MemoryStore` false, `IdbStore` true for a database from a newer version) and `Workspace` has `readonly readOnly: boolean` mirroring it (Task 6). Every changing operation on a read-only workspace rejects with `ReadOnlyWorkspaceError` (exported), whose message can be shown as is.

Not contract changes, but things other writers rely on:
- Tasks 7–8 use core `diff`, `takeDiff`, `DiffEntry` and `outputName` exactly as Task 3 exports them (checked against the Tasks 0–4 code).
- `Decision` follows the binding contract (`{ kind: "accept" | "reject" } | { kind: "edit"; value }`), not main §4.3's `{ choice … }` shape; the decisions file carries the contract's shape.
- `Workspace.card(id)` returns the live working copy (a new object after every change, never mutated in place), not a clone; React may compare by reference, but must not mutate it.
- `storageMode` events are never emitted: the store is chosen once at `Workspace.open`; read `workspace.mode`.
- A tab that becomes `editor` through the lock calls `workspace.reload()` (approved addition, Task 6): it drops stale working copies and history without writing them and re-reads from the store.

### Agreed in Tasks 9-12

None open. Agreed with the controller and reflected below:

1. `Workspace.reload(): Promise<void>` (now in `01-structure.md`): Task 9's provider calls it when its lock goes read-only → editor.
2. `src/download.ts` is created in Task 9 (its banners and error boundaries offer "Back up workspace"), with exactly `export function download(name: string, bytes: Uint8Array, type: string): void`; Tasks 12-14 import it, Task 13 does not create it.
3. Task 10 creates minimal read-only `RawJsonTab({ id }: { id: CardId })` and `OriginalTab({ id }: { id: CardId })`; Task 13 replaces both files keeping the signatures.
4. Task 9 creates a stub `src/Toolbar.tsx` (`export function Toolbar() { return null; }`) and renders `<Toolbar />` as the last child of the app's `<header>`; Task 14 replaces `Toolbar.tsx` (and needs no `App.tsx` change).

Shared web API these tasks define (for Tasks 13-15):

From `apps/web/src/state/WorkspaceContext.tsx`:
   ```ts
   export function WorkspaceProvider(props: { workspace: Workspace; lock: EditorLock | null; children: ReactNode;
     initialSelection?: { selected: CardId[]; current: CardId | undefined } }): JSX.Element; // lock null: this tab edits
   export function broadcastLockChannel(name: string): LockChannel;   // adapter over a real BroadcastChannel; posts after close are ignored
   export function useWorkspace(): Workspace;
   export function useSummaries(): CardSummary[] | undefined;
   export function useCard(id: CardId | undefined): CardRecord | undefined;
   export function useSaveState(id: CardId | undefined): SaveState;
   export function useFailedSaves(): CardId[];
   export function useStorageMode(): StorageMode;                     // workspace.mode, read once
   export function useLock(): { state: LockState; readOnly: boolean; blocked: boolean; takeOver(): void };
   export function useSelection(): SelectionApi;
   export function useFlushRegistry(): { register(fn: () => Promise<void> | void): () => void; flush(): Promise<void> };
   export function useEdit(id: CardId | undefined): (ops: PatchOp[], label: string) => Promise<void>;
   export interface SelectionApi extends Selection {                  // Selection = { current, tab, path, nonce }
     selected: CardId[]; setSelected(ids: readonly CardId[]): void;   // list multi-select (export, backup, removal)
     selectCard(id: CardId | undefined): void; setTab(tab: EditorTab): void; openField(id: CardId, tab: EditorTab, path: string): void;
   }
   ```
   `readOnly` is true while the lock hasn't settled, while another tab edits, and when `workspace.readOnly`. `App({ workspace?, lock? })` opens the workspace (`Workspace.open()`) and the lock (`new EditorLock(broadcastLockChannel("ccedit-lock"), { beforeHandOver: () => workspace.flush() })`) unless given; `lock={null}` means no lock. The provider starts the lock and calls `lock.stop()` on unmount and on `pagehide`.
   From `src/code/CodeField.tsx`: `CodeField({ value, onChange(text), readOnly?, language?: "text" | "json", label?, onBlur?, macros?, tokens?, placeholder? })`: `onChange` fires on every change, a new `value` replaces the text, `label` is the aria-label, "json" has no macro marks or token estimate. The edit debounce lives in `useBuffered(value, commit, ms = 500)` (`src/editor/useBuffered.ts`: `{ local, set, flush, pending }`) and `BufferedCodeField({ value, onCommit, label, readOnly? })` (`src/code/BufferedCodeField.tsx`).
   From `src/state/selection.ts`: `type EditorTab = "character" | "greetings" | "lorebook" | "raw" | "original"`, `tabForPath(kind, path)`, `entryIndexFromPath(kind, path)`, `fieldElement`, `focusField`; any element with `data-path="<pointer>"` is a target for `openField`. Accessible names e2e relies on: region "Cards", button "Import", tabs "Character" / "Greetings" / "Lorebook" / "Raw JSON" / "Original", field "Name", Review buttons "Accept" / "Reject" / "Edit" / "Finish review", the §3.2 memory banner text. Test helpers for these tasks are in `apps/web/test/helpers.tsx` (`openWorkspace`, `testLock`, `renderWithWorkspace`, `importCard`, `v2Card`, `v1Card`, `encode`, `codeView(label)`, `typeCode(label, text)`); the Tasks 13-15 helpers in `test/helpers/render-workspace.tsx` are separate and compatible.

### Agreed in Tasks 13-15

All earlier issues are resolved; these tasks now use the code as written elsewhere in the plan:
- Tasks 9-12 (`30-tasks-9-12.md`):
  - `WorkspaceProvider`, `useWorkspace`, `useCard`, `useSummaries` (`CardSummary[] | undefined`), `useLock`
    (`readOnly`, which already includes `workspace.readOnly`), `useSelection` (`selected`, `current`) and `useEdit`.
  - `CodeField` with `language="json"` and `label`: it reports every change and has no debounce. The draft of
    "Edit raw" is local state, not an edit, so it needs neither `useBuffered` nor the flush registry.
  - `download.ts` from Task 9.
  - Task 10's minimal `RawJsonTab` / `OriginalTab`, which Task 13 **replaces** with the same exports and `{ id }` props.
  - The shared test helpers `apps/web/test/helpers.tsx` (`openWorkspace`, `importCard`, `encode`,
    `renderWithWorkspace`, `codeView`, `typeCode`).
  - The app's accessible names: list "Cards", button "Import", tabs "Character" / "Review", the label "Name",
    "Reject" / "Finish review", and `MEMORY_BANNER`. Undo and redo are global keys.
  - Task 9's stub `src/Toolbar.tsx` (`return null`), which `App` already renders as the header's last child; Task 14
    replaces that file and does not touch `App.tsx`.
- Tasks 5-8 (`try-ws5-8`):
  - `Workspace` incl. `readOnly`. Every changing control is disabled while `useLock().readOnly`, so a
    `ReadOnlyWorkspaceError` can't be provoked from these tabs.
  - `exportV4` writes lorebooks as JSON.
  - `restore` throws for a non-backup.
- Task 0 (`10-tasks-0-4.md`): `e2e/fixtures.ts` (`test`, `expect`, `appUrl`, `build`, automatic guard), the four
  projects, `csp.ts` (`STATIC_CSP`, `OFFLINE_CSP`) and the root scripts, all unchanged by Task 15.

No open issue remains.

---

### Task 0: Scaffold the workspace package, the web app and the test projects

**Goal:** `packages/workspace` and `apps/web` exist, build, typecheck and run their first tests (node and jsdom), and both web builds (static folder and offline `ccedit.html`) come out of Vite with a Content Security Policy.

**Files:**
- Modify: `package.json` (scripts `build`, `typecheck`, `build:web`, `build:offline`, `e2e`; devDependency `@playwright/test`)
- Modify: `pnpm-workspace.yaml` (adds `apps/*`)
- Modify: `vitest.config.ts` (three projects: `node`, `workspace`, `web`)
- Modify: `.gitignore` (dist-offline, test-results, playwright-report)
- Create: `playwright.config.ts`
- Create: `packages/workspace/package.json`, `packages/workspace/tsconfig.json`, `packages/workspace/tsconfig.test.json`, `packages/workspace/src/index.ts`, `packages/workspace/test/setup.ts`
- Create: `apps/web/package.json`, `apps/web/tsconfig.json`, `apps/web/tsconfig.test.json`, `apps/web/index.html`, `apps/web/csp.ts`, `apps/web/vite.config.ts`, `apps/web/vite.offline.config.ts`, `apps/web/src/main.tsx`, `apps/web/src/App.tsx`, `apps/web/test/setup.ts`
- Create: `apps/web/e2e/net-guard.ts`, `apps/web/e2e/fixtures.ts`
- Test: `packages/workspace/test/purity.test.ts`, `apps/web/test/App.test.tsx`

**Acceptance Criteria:**
- [ ] `pnpm install` succeeds with exactly the pinned versions and no peer-dependency warnings
- [ ] `pnpm build` (tsc -b core, cli, workspace) and `pnpm typecheck` exit 0; `pnpm typecheck` also checks `apps/web` (src, test, e2e, configs)
- [ ] `pnpm test` runs three Vitest projects: `node` (every existing core and CLI test, still green), `workspace` (purity test) and `web` (App test in jsdom)
- [ ] The workspace purity test forbids `node:` imports, `process`, `Buffer`, `document`, `window`, `localStorage` in `packages/workspace/src`, allows `indexedDB` only in `idb-store.ts`/`open.ts` and `BroadcastChannel` only in `lock.ts`
- [ ] `pnpm build:web` writes `apps/web/dist/index.html` (relative `./assets/...` script, CSP meta `default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self'`)
- [ ] `pnpm build:offline` writes one file `apps/web/dist-offline/ccedit.html` with the script inlined and the CSP `default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'`

**Verify:** `pnpm install && pnpm build && pnpm typecheck && pnpm test && pnpm build:web && pnpm build:offline && ls apps/web/dist-offline` → all exit 0; Vitest reports the `node`, `workspace` and `web` projects passing; `ls` prints only `ccedit.html`

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/workspace/test/purity.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

const src = fileURLToPath(new URL("../src/", import.meta.url));
const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    return statSync(p).isDirectory() ? files(p) : p.endsWith(".ts") && !p.endsWith(".generated.ts") ? [p] : [];
  });

const FORBIDDEN = [/from\s+["']node:/, /\bprocess\./, /\bBuffer\b/, /\bdocument\./, /\bwindow\./, /\blocalStorage\b/];
/** Browser storage and messaging, each allowed in its own files only. */
const CONFINED: { pattern: RegExp; files: readonly string[] }[] = [
  { pattern: /\bindexedDB\b/, files: ["idb-store.ts", "open.ts"] },
  { pattern: /\bBroadcastChannel\b/, files: ["lock.ts"] },
];

/** Drop block and line comments so prose like "the window." cannot trip the checks. */
const stripComments = (text: string): string =>
  text.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

const violations = (name: string, text: string): string[] => {
  const code = stripComments(text);
  return [
    ...FORBIDDEN.filter((p) => p.test(code)).map(String),
    ...CONFINED.filter((c) => !c.files.includes(name) && c.pattern.test(code)).map((c) => String(c.pattern)),
  ];
};

describe("workspace purity", () => {
  for (const file of files(src)) {
    test(file.slice(src.length), () => {
      expect(violations(basename(file), readFileSync(file, "utf8"))).toEqual([]);
    });
  }
  test("a comment mention passes", () => {
    expect(violations("x.ts", "// the window. and indexedDB\n/* BroadcastChannel */\nconst a = 1;")).toEqual([]);
  });
  test("a real use fails", () => {
    expect(violations("x.ts", "const a = process.env;")).toHaveLength(1);
    expect(violations("x.ts", 'import { x } from "node:fs";')).toHaveLength(1);
    expect(violations("x.ts", "document.title = 'x';")).toHaveLength(1);
    expect(violations("x.ts", "localStorage.clear();")).toHaveLength(1);
  });
  test("indexedDB only in idb-store.ts and open.ts, BroadcastChannel only in lock.ts", () => {
    const idb = "const r = indexedDB.open('x');";
    const bc = "const c = new BroadcastChannel('x');";
    expect(violations("idb-store.ts", idb)).toEqual([]);
    expect(violations("open.ts", idb)).toEqual([]);
    expect(violations("workspace.ts", idb)).toEqual(["/\\bindexedDB\\b/"]);
    expect(violations("lock.ts", bc)).toEqual([]);
    expect(violations("open.ts", bc)).toEqual(["/\\bBroadcastChannel\\b/"]);
  });
});
```

`apps/web/test/App.test.tsx`:
```tsx
import { expect, test } from "vitest";
import { render, screen } from "@testing-library/react";
import { CORE_VERSION } from "@ccedit/core";
import { App } from "../src/App.tsx";

test("the app renders the core version", () => {
  render(<App />);
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Character Card Editor");
  expect(screen.getByTestId("core-version").textContent).toBe(`core ${CORE_VERSION}`);
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run packages/workspace apps/web`
Expected: FAIL. The root config only includes `packages/*/test/**/*.test.ts`, so the App test is not found, and the purity test fails with `ENOENT ... packages/workspace/src/` (no source folder yet).

- [ ] **Step 3: Root files**

`package.json` (whole file; `ajv` joins the devDependencies in Task 4):
```json
{
  "name": "ccedit-workspace",
  "private": true,
  "type": "module",
  "packageManager": "pnpm@10.33.0",
  "engines": { "node": ">=26" },
  "scripts": {
    "build": "tsc -b packages/core packages/cli packages/workspace",
    "typecheck": "tsc -b packages/core packages/cli packages/workspace && tsc -p packages/core/tsconfig.test.json && tsc -p packages/cli/tsconfig.test.json && tsc -p packages/workspace/tsconfig.test.json && tsc -p apps/web/tsconfig.json && tsc -p apps/web/tsconfig.test.json",
    "test": "vitest run",
    "build:web": "pnpm --filter @ccedit/web run build",
    "build:offline": "pnpm --filter @ccedit/web run build:offline",
    "e2e": "pnpm build:web && pnpm build:offline && playwright test",
    "golden": "python3 -I -B tools/golden/gen_golden.py",
    "vendor-schemas": "node tools/vendor-schemas.mjs"
  },
  "devDependencies": {
    "@playwright/test": "1.65.0",
    "@types/node": "26.6.6",
    "fast-check": "4.11.0",
    "typescript": "7.0.2",
    "vitest": "5.1.1"
  }
}
```

`pnpm-workspace.yaml`:
```yaml
packages:
  - "packages/*"
  - "apps/*"
```

`.gitignore` (append three lines; the existing `dist/` already covers `apps/web/dist`):
```
node_modules/
dist/
*.tsbuildinfo
coverage/
dist-offline/
test-results/
playwright-report/
```

`vitest.config.ts` (whole file). Each project has `extends: false` and its own alias, so nothing leaks between them; vite 8's oxc transform compiles `.tsx` with the automatic JSX runtime, so the web project needs no plugin (an `esbuild:` option would only print a warning):
`vitest.config.ts`:
```ts
import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";

const core = fileURLToPath(new URL("./packages/core/src/index.ts", import.meta.url));
const workspace = fileURLToPath(new URL("./packages/workspace/src/index.ts", import.meta.url));

// Each project sets its own alias (`extends: false`), so nothing leaks between the node and jsdom runs.
export default defineConfig({
  test: {
    projects: [
      {
        extends: false,
        resolve: { alias: { "@ccedit/core": core } },
        test: { name: "node", environment: "node", include: ["packages/core/test/**/*.test.ts", "packages/cli/test/**/*.test.ts"] },
      },
      {
        extends: false,
        resolve: { alias: { "@ccedit/core": core } },
        test: {
          name: "workspace",
          environment: "node",
          include: ["packages/workspace/test/**/*.test.ts"],
          setupFiles: ["./packages/workspace/test/setup.ts"],
        },
      },
      {
        extends: false,
        plugins: [],
        resolve: { alias: { "@ccedit/core": core, "@ccedit/workspace": workspace } },
        test: {
          name: "web",
          environment: "jsdom",
          include: ["apps/web/test/**/*.test.{ts,tsx}"],
          setupFiles: ["./apps/web/test/setup.ts"],
        },
      },
    ],
  },
});
```

- [ ] **Step 4: The workspace package**

`packages/workspace/package.json`:
```json
{
  "name": "@ccedit/workspace",
  "version": "0.1.0",
  "type": "module",
  "engines": { "node": ">=26" },
  "exports": { ".": { "types": "./dist/index.d.ts", "default": "./dist/index.js" } },
  "files": ["dist"],
  "dependencies": {
    "@ccedit/core": "workspace:*",
    "idb": "8.0.4"
  },
  "devDependencies": {
    "fake-indexeddb": "6.2.8"
  }
}
```

The workspace typechecks against core's declarations, which use `TextEncoder`/`TextDecoder`; `lib: ["esnext", "dom"]` as in core keeps that compiling (FINDINGS §2a). DOM-freedom is enforced by the purity test, not by `lib`.

`packages/workspace/tsconfig.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": { "rootDir": "src", "outDir": "dist", "lib": ["esnext", "dom"], "types": [] },
  "include": ["src"],
  "references": [{ "path": "../core" }]
}
```

`packages/workspace/tsconfig.test.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "noEmit": true, "composite": false, "declaration": false, "rootDir": "..",
    "lib": ["esnext", "dom"], "types": ["node"],
    "paths": { "@ccedit/core": ["../core/src/index.ts"] }
  },
  "include": ["src", "test"]
}
```

`packages/workspace/src/index.ts`:
```ts
// @ccedit/workspace: the browser editor's behaviour without the DOM. Tasks 5-8 add the modules exported here.
export {};
```

`packages/workspace/test/setup.ts`:
```ts
// Every workspace test runs with an in-memory IndexedDB (globalThis.indexedDB and friends).
// A test that needs IndexedDB to be missing stubs it: vi.stubGlobal("indexedDB", undefined).
import "fake-indexeddb/auto";
```

- [ ] **Step 5: The web app**

`apps/web/package.json`:
```json
{
  "name": "@ccedit/web",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "build": "vite build",
    "build:offline": "vite build -c vite.offline.config.ts",
    "preview": "vite preview --host 127.0.0.1 --port 4173 --strictPort"
  },
  "dependencies": {
    "@ccedit/core": "workspace:*",
    "@ccedit/workspace": "workspace:*",
    "@codemirror/commands": "6.11.1",
    "@codemirror/language": "6.13.1",
    "@codemirror/lint": "6.9.7",
    "@codemirror/state": "6.7.6",
    "@codemirror/view": "6.43.15",
    "@lezer/highlight": "1.2.5",
    "@tanstack/react-virtual": "3.14.26",
    "radix-ui": "1.8.1",
    "react": "19.3.1",
    "react-dom": "19.3.1"
  },
  "devDependencies": {
    "@playwright/test": "1.65.0",
    "@testing-library/dom": "10.4.2",
    "@testing-library/react": "16.3.3",
    "@testing-library/user-event": "14.6.8",
    "@types/node": "26.6.6",
    "@types/react": "19.3.0",
    "@types/react-dom": "19.3.0",
    "@vitejs/plugin-react": "6.2.1",
    "fake-indexeddb": "6.2.8",
    "jsdom": "31.0.0",
    "vite": "8.3.6",
    "vite-plugin-singlefile": "2.3.4"
  }
}
```

`apps/web/tsconfig.json` checks the app's own sources (and core/workspace sources through `paths`) under the base's strict flags; `tsconfig.test.json` adds tests, e2e and the Vite/CSP configs, which need Node types:
`apps/web/tsconfig.json`:
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "module": "esnext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "lib": ["esnext", "dom", "dom.iterable"],
    "types": ["vite/client"],
    "noEmit": true,
    "composite": false,
    "declaration": false,
    "allowImportingTsExtensions": true,
    "isolatedModules": true,
    "paths": {
      "@ccedit/core": ["../../packages/core/src/index.ts"],
      "@ccedit/workspace": ["../../packages/workspace/src/index.ts"]
    }
  },
  "include": ["src"]
}
```

`apps/web/tsconfig.test.json`:
```json
{
  "extends": "./tsconfig.json",
  "compilerOptions": { "types": ["vite/client", "node"] },
  "include": ["src", "test", "e2e", "*.config.ts", "csp.ts"]
}
```

`index.html` carries a CSP placeholder that `csp.ts` fills per build (the static folder and the offline file need different policies, and `vite dev` must not get one: plugin-react's inline refresh preamble would be blocked):
`apps/web/index.html`:
```html
<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta http-equiv="Content-Security-Policy" content="__CCEDIT_CSP__" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Character Card Editor</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="./src/main.tsx"></script>
  </body>
</html>
```

`apps/web/csp.ts`:
```ts
import type { Plugin } from "vite";

/** The static folder: only the page's own files, plus blob:/data: images and inline styles (Radix, CodeMirror). */
export const STATIC_CSP =
  "default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; script-src 'self'";

/** The offline file has no "own files": its script and styles are inline, and nothing may be fetched at all. */
export const OFFLINE_CSP =
  "default-src 'none'; img-src blob: data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'none'";

const META = /<meta http-equiv="Content-Security-Policy" content="__CCEDIT_CSP__" \/>/;

/** Fills index.html's Content-Security-Policy meta with `policy` in a build. `vite dev` drops the meta instead,
 * since its inline React refresh preamble would be blocked. */
export function csp(policy: string): Plugin {
  return {
    name: "ccedit-csp",
    transformIndexHtml: {
      order: "pre",
      handler(html, ctx) {
        if (!META.test(html)) throw new Error("index.html has no Content-Security-Policy placeholder");
        return html.replace(META, ctx.server ? "" : `<meta http-equiv="Content-Security-Policy" content="${policy}" />`);
      },
    },
  };
}
```

`apps/web/vite.config.ts`:
```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";
import { csp, STATIC_CSP } from "./csp.ts";

export const alias = {
  "@ccedit/core": fileURLToPath(new URL("../../packages/core/src/index.ts", import.meta.url)),
  "@ccedit/workspace": fileURLToPath(new URL("../../packages/workspace/src/index.ts", import.meta.url)),
};

/** The static folder (dist/): relative paths, so it works from any static host or `vite preview`. */
export default defineConfig({
  base: "./",
  plugins: [react(), csp(STATIC_CSP)],
  resolve: { alias },
  build: { outDir: "dist", target: "es2024", emptyOutDir: true },
  preview: { host: "127.0.0.1", port: 4173, strictPort: true },
});
```

The offline build inlines everything with vite-plugin-singlefile, then renames the written page; renaming inside `generateBundle` does not work, because singlefile looks for `index.html` in the bundle after other plugins' `generateBundle` hooks ran (tried: it left the JS chunk un-inlined).
`apps/web/vite.offline.config.ts`:
```ts
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { viteSingleFile } from "vite-plugin-singlefile";
import { renameSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { csp, OFFLINE_CSP } from "./csp.ts";
import { alias } from "./vite.config.ts";

const outDir = fileURLToPath(new URL("./dist-offline/", import.meta.url));

/** Renames the written page to ccedit.html, after vite-plugin-singlefile has inlined everything into it. */
const renameTo = (fileName: string): Plugin => ({
  name: "ccedit-rename-html",
  apply: "build",
  closeBundle() {
    renameSync(`${outDir}index.html`, `${outDir}${fileName}`);
  },
});

/** One self-contained file (dist-offline/ccedit.html) that opens from file:// with no server. */
export default defineConfig({
  base: "./",
  plugins: [react(), csp(OFFLINE_CSP), viteSingleFile(), renameTo("ccedit.html")],
  resolve: { alias },
  build: { outDir, target: "es2024", emptyOutDir: true },
});
```

`apps/web/src/main.tsx`:
```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root element");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

`apps/web/src/App.tsx`:
```tsx
import { CORE_VERSION } from "@ccedit/core";

export function App() {
  return (
    <main>
      <h1>Character Card Editor</h1>
      <p data-testid="core-version">core {CORE_VERSION}</p>
    </main>
  );
}
```

`apps/web/test/setup.ts`:
```ts
import { afterEach } from "vitest";
import { cleanup } from "@testing-library/react";

afterEach(() => cleanup());
```

- [ ] **Step 6: Playwright config, fixtures and the network guard**

Every e2e test runs four times (two browsers × two builds). `webServer` serves the static folder with `vite preview`; the offline project opens `dist-offline/ccedit.html` from `file://`. Task 1 adds the first spec.

`playwright.config.ts`:
```ts
import { defineConfig, devices } from "@playwright/test";
import { STATIC_ORIGIN, type BuildOptions } from "./apps/web/e2e/fixtures.ts";

/** Every test runs four times: Chromium and Firefox, against the static folder (served by `vite preview`) and against
 * the offline ccedit.html (opened from file://). Build both first: `pnpm e2e` does. */
export default defineConfig<BuildOptions>({
  testDir: "./apps/web/e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: [["list"]],
  use: { trace: "retain-on-failure" },
  webServer: {
    command: "pnpm --filter @ccedit/web run preview",
    url: `${STATIC_ORIGIN}/`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
  projects: [
    { name: "chromium-static", use: { ...devices["Desktop Chrome"], build: "static" } },
    { name: "chromium-offline", use: { ...devices["Desktop Chrome"], build: "offline" } },
    { name: "firefox-static", use: { ...devices["Desktop Firefox"], build: "static" } },
    { name: "firefox-offline", use: { ...devices["Desktop Firefox"], build: "offline" } },
  ],
});
```

`apps/web/e2e/net-guard.ts`:
```ts
import type { BrowserContext, Request } from "@playwright/test";

/** Collect every request that leaves the app. A request is "own" if it is data:/blob:/about:, a file: URL
 * under fileRoot, or has the allowed http(s) origin. Blocks the rest and records it. */
export async function guardNetwork(context: BrowserContext, opts: { origin?: string; fileRoot?: string }): Promise<string[]> {
  const violations: string[] = [];
  const isOwn = (u: string) => {
    if (/^(data|blob|about):/.test(u)) return true;
    if (u.startsWith("file://")) return opts.fileRoot ? u.startsWith("file://" + opts.fileRoot) : true;
    return opts.origin ? new URL(u).origin === opts.origin : false;
  };
  // context.on("request") sees every request incl. file:// ones; context.route aborts http(s) ones (it does not see file://).
  context.on("request", (r: Request) => {
    if (!isOwn(r.url())) violations.push(r.url());
  });
  await context.route((url) => !isOwn(url.href), (route) => route.abort("blockedbyclient"));
  return violations;
}
```

`apps/web/e2e/fixtures.ts`:
```ts
import { test as base, expect } from "@playwright/test";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { guardNetwork } from "./net-guard.ts";

export type Build = "static" | "offline";
export interface BuildOptions { build: Build }

/** Where `vite preview` serves apps/web/dist (see apps/web/vite.config.ts). */
export const STATIC_ORIGIN = "http://127.0.0.1:4173";
export const OFFLINE_FILE = fileURLToPath(new URL("../dist-offline/ccedit.html", import.meta.url));
export const OFFLINE_URL = pathToFileURL(OFFLINE_FILE).href;

/** `build` comes from the project (playwright.config.ts); `appUrl` is that build's page. The network guard is
 * automatic: a test fails when the page asked for anything beyond the app's own files. */
export const test = base.extend<BuildOptions & { appUrl: string; netViolations: string[] }>({
  build: ["static", { option: true }],
  appUrl: async ({ build }, use) => {
    await use(build === "static" ? `${STATIC_ORIGIN}/` : OFFLINE_URL);
  },
  netViolations: [
    async ({ context, build }, use) => {
      const violations = await guardNetwork(context, build === "static" ? { origin: STATIC_ORIGIN } : { fileRoot: `${dirname(OFFLINE_FILE)}/` });
      await use(violations);
      expect(violations, "requests beyond the app's own files").toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
```

- [ ] **Step 7: Install, run, expect PASS**

Run: `pnpm install && pnpm build && pnpm typecheck && pnpm test`
Expected: install prints no warnings; tsc exits 0; Vitest prints the three projects and `Tests  ... passed` with no failures (the existing 400-odd core and CLI tests plus the workspace purity test and the App test).

Run: `pnpm build:web && pnpm build:offline && ls apps/web/dist apps/web/dist-offline && head -5 apps/web/dist-offline/ccedit.html`
Expected: `dist/` holds `index.html` and `assets/index-<hash>.js`; `dist-offline/` holds only `ccedit.html`, whose head has the offline CSP meta and a `<script type="module" crossorigin>` with the code inline.

- [ ] **Step 8: Commit**

```bash
git add package.json pnpm-workspace.yaml pnpm-lock.yaml vitest.config.ts .gitignore playwright.config.ts packages/workspace apps/web
git commit -m "Scaffold the workspace package, the web app and the test projects"
```

### Task 1: Platform spike kept as a Playwright test

**Goal:** Prove, in Chromium and Firefox against both builds, what the editor relies on: IndexedDB keeps a `Uint8Array` across a reload, `BroadcastChannel` reaches another page, the page renders the core, the CSP blocks a foreign request, and nothing is requested beyond the app's own files.

**Files:**
- Test: `apps/web/e2e/offline-platform.spec.ts`

**Acceptance Criteria:**
- [ ] `pnpm e2e` runs 16 tests (4 tests × `chromium-static`, `chromium-offline`, `firefox-static`, `firefox-offline`) and all pass
- [ ] The offline tests open `apps/web/dist-offline/ccedit.html` from `file://`; the static tests load `apps/web/dist` from `vite preview` over http
- [ ] Every test passes the automatic network guard (no request beyond the page's own files)
- [ ] The CSP test fails if the CSP meta is removed (the `securitypolicyviolation` event never fires and the test times out)

Note: the multi-file static folder is not expected to load from `file://` in Chromium (its module script is refused by CORS for origin `null`; FINDINGS §2b); it is only tested over http. `ccedit.html` is the `file://` artefact.

**Verify:** `pnpm exec playwright install chromium firefox && pnpm e2e` → `16 passed`

**Steps:**

- [ ] **Step 1: Write the failing test**

`apps/web/e2e/offline-platform.spec.ts`:
```ts
import { CORE_VERSION } from "../../../packages/core/src/version.ts";
import { expect, test } from "./fixtures.ts";

// The platform the editor relies on, in both browsers and both builds. The offline ccedit.html is the file://
// artefact: the multi-file static folder is not expected to load from file:// in Chromium (its module script is
// blocked by CORS for origin "null"), so it is only tested over http.

test("the page renders the core version", async ({ page, appUrl }) => {
  await page.goto(appUrl);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Character Card Editor");
  await expect(page.getByTestId("core-version")).toHaveText(`core ${CORE_VERSION}`);
});

test("IndexedDB keeps a Uint8Array across a reload", async ({ page, appUrl }) => {
  await page.goto(appUrl);
  const put = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("ccedit-spike", 1);
      req.onupgradeneeded = () => req.result.createObjectStore("bytes");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("bytes", "readwrite");
      tx.objectStore("bytes").put(new Uint8Array([0, 1, 2, 250, 255]), "k");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return "ok";
  });
  expect(put).toBe("ok");
  await page.reload();
  const got = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("ccedit-spike", 1);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const value = await new Promise<unknown>((resolve, reject) => {
      const req = db.transaction("bytes").objectStore("bytes").get("k");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return { isBytes: value instanceof Uint8Array, bytes: value instanceof Uint8Array ? Array.from(value) : null };
  });
  expect(got).toEqual({ isBytes: true, bytes: [0, 1, 2, 250, 255] });
});

test("BroadcastChannel reaches a second page of the app", async ({ context, page, appUrl }) => {
  await page.goto(appUrl);
  const other = await context.newPage();
  await other.goto(appUrl);
  const received = page.evaluate(
    () =>
      new Promise<unknown>((resolve) => {
        const channel = new BroadcastChannel("ccedit-spike");
        channel.onmessage = (e) => {
          channel.close();
          resolve(e.data);
        };
        // Tell the test this page is listening, then wait for the other page's message.
        document.title = "listening";
      }),
  );
  await expect(page).toHaveTitle("listening");
  await other.evaluate(() => {
    const channel = new BroadcastChannel("ccedit-spike");
    channel.postMessage({ hello: "from the other tab" });
    channel.close();
  });
  expect(await received).toEqual({ hello: "from the other tab" });
});

test("the Content Security Policy stops a request to another origin", async ({ page, appUrl }) => {
  await page.goto(appUrl);
  const outcome = await page.evaluate(async () => {
    const violated = new Promise<string>((resolve) => {
      document.addEventListener("securitypolicyviolation", (e) => resolve(e.effectiveDirective), { once: true });
    });
    const fetched = await fetch("https://example.invalid/leak").then(() => "sent", () => "failed");
    return { fetched, directive: await violated };
  });
  expect(outcome).toEqual({ fetched: "failed", directive: "connect-src" });
});
```

- [ ] **Step 2: Run it, expect FAIL**

Run: `rm -rf apps/web/dist apps/web/dist-offline && pnpm exec playwright install chromium firefox && pnpm exec playwright test`
Expected: FAIL. Nothing is built: `vite preview` stops because `apps/web/dist` does not exist, so Playwright reports that the `webServer` process exited early, and no test runs.

- [ ] **Step 3: Build both, run, expect PASS**

Run: `pnpm e2e`
Expected: both builds, then `16 passed`. In Firefox the `file://` origin is `null` and Chromium's is `file://`; IndexedDB and BroadcastChannel work in both (FINDINGS §5), so neither browser needs the memory fallback from `file://`.

- [ ] **Step 4: Commit**

```bash
git add apps/web/e2e/offline-platform.spec.ts
git commit -m "Keep the file:// platform spike as a Playwright test"
```

### Task 2: Decorator table and decorator runs (core)

**Goal:** Core reads an entry's leading `@@` run (V4 §9.1) into `DecoratorLine[]` with fallbacks (§9.2), knows every decorator of §9.3 with its argument shape, values and order rules, and writes the run back byte for byte, re-emitting only edited lines.

**Files:**
- Create: `packages/core/src/decorator-table.ts`
- Create: `packages/core/src/decorator-run.ts`
- Modify: `packages/core/src/index.ts` (export both)
- Test: `packages/core/test/decorator-table.test.ts`, `packages/core/test/decorator-run.test.ts`

**Acceptance Criteria:**
- [ ] `KNOWN_DECORATORS` holds exactly the 27 decorators of V4 §9.3 in the spec's order, each with shape, values (enums), group and specRef
- [ ] `argProblem` accepts and rejects sample values for every decorator (whole numbers, lists, the three enums, the open enums `position` and `disable_ui_prompt`)
- [ ] fast-check: `serializeRun(parseRun(c)) === c` for arbitrary content, including CRLF, blank lines, `@@@` lines, unknown and malformed decorators, and `@@`-looking text after a blank line
- [ ] fast-check: editing any one line (top-level or fallback) changes only that line of the output
- [ ] `editLine` with unchanged args returns the line as it was; an edited list is written with the §9.1 escapes; an edited fallback keeps `@@@`
- [ ] Builds on `decorators.ts` (`decoratorName`, `decoratorValue`, `splitList`, `joinList`) without duplicating them; the core purity test stays green

**Verify:** `pnpm vitest run packages/core && pnpm typecheck` → all pass, exit 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/core/test/decorator-table.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import {
  argProblem, EXCLUSIVE_PAIRS, FORCING_ORDER, isKnownDecorator, KNOWN_DECORATORS, knownDecorator, OPEN_ENUMS,
  PLACEMENT_ORDER, REPEATABLE,
} from "../src/decorator-table.ts";

/** Every decorator of V4 §9.3, in the order of its three tables. */
const SPEC_9_3 = [
  "activate", "dont_activate", "activate_only_after", "activate_only_every", "keep_activate_after_match",
  "dont_activate_after_match", "is_greeting", "is_user_icon", "additional_keys", "exclude_keys", "scan_depth",
  "instruct_scan_depth", "exclude_keys_all", "match_full_word", "match_partial_word", "probability", "recursive",
  "unrecursive", "no_recursive_search",
  "position", "depth", "reverse_depth", "instruct_depth", "reverse_instruct_depth", "role",
  "ignore_on_max_context", "disable_ui_prompt",
];

/** For each decorator: argument lists (as parseRun gives them) that are valid, and ones that are not. */
const SAMPLES: Record<string, { ok: string[][]; bad: string[][] }> = {
  activate: { ok: [[]], bad: [["1"]] },
  dont_activate: { ok: [[]], bad: [["true"]] },
  activate_only_after: { ok: [["4"]], bad: [[], ["four"], ["1.5"]] },
  activate_only_every: { ok: [["2"]], bad: [[], ["x"]] },
  keep_activate_after_match: { ok: [[]], bad: [["x"]] },
  dont_activate_after_match: { ok: [[]], bad: [["x"]] },
  is_greeting: { ok: [["0"], ["3"]], bad: [[], ["first"]] },
  is_user_icon: { ok: [["happy face"]], bad: [[], [" "]] },
  additional_keys: { ok: [["castle"], ["castle", "old, tower"]], bad: [[]] },
  exclude_keys: { ok: [["dream"]], bad: [[]] },
  scan_depth: { ok: [["3"]], bad: [["deep"]] },
  instruct_scan_depth: { ok: [["200"]], bad: [[]] },
  exclude_keys_all: { ok: [["a", "b"]], bad: [[]] },
  match_full_word: { ok: [[]], bad: [["yes"]] },
  match_partial_word: { ok: [[]], bad: [["yes"]] },
  probability: { ok: [["0"], ["100"], ["150"], ["-5"]], bad: [[], ["50%"]] },
  recursive: { ok: [[]], bad: [["1"]] },
  unrecursive: { ok: [[]], bad: [["1"]] },
  no_recursive_search: { ok: [[]], bad: [["1"]] },
  position: { ok: [["before_char"], ["scenario"], ["myapp_footer"]], bad: [[], [""]] },
  depth: { ok: [["0"], ["4"], ["-1"], [" 2 "]], bad: [[], ["2.5"], ["two"]] },
  reverse_depth: { ok: [["1"]], bad: [["x"]] },
  instruct_depth: { ok: [["100"]], bad: [["x"]] },
  reverse_instruct_depth: { ok: [["100"]], bad: [["x"]] },
  role: { ok: [["system"], ["user"], ["assistant"]], bad: [[], ["narrator"], ["System"]] },
  ignore_on_max_context: { ok: [[]], bad: [["1"]] },
  disable_ui_prompt: { ok: [["system_prompt"], ["post_history_instructions"], ["myapp_prompt"]], bad: [[]] },
};

describe("the known-decorator table (V4 §9.3)", () => {
  test("holds every decorator of §9.3, once each", () => {
    expect(KNOWN_DECORATORS.map((d) => d.name)).toEqual(SPEC_9_3);
  });
  test("shapes, values and groups", () => {
    const shape = Object.fromEntries(KNOWN_DECORATORS.map((d) => [d.name, d.shape]));
    expect(shape).toEqual({
      activate: "none", dont_activate: "none", activate_only_after: "int", activate_only_every: "int",
      keep_activate_after_match: "none", dont_activate_after_match: "none", is_greeting: "int", is_user_icon: "text",
      additional_keys: "list", exclude_keys: "list", scan_depth: "int", instruct_scan_depth: "int",
      exclude_keys_all: "list", match_full_word: "none", match_partial_word: "none", probability: "int",
      recursive: "none", unrecursive: "none", no_recursive_search: "none", position: "enum", depth: "int",
      reverse_depth: "int", instruct_depth: "int", reverse_instruct_depth: "int", role: "enum",
      ignore_on_max_context: "none", disable_ui_prompt: "enum",
    });
    expect(knownDecorator("position")?.values).toEqual(["before_char", "after_char", "before_desc", "after_desc", "personality", "scenario"]);
    expect(knownDecorator("role")?.values).toEqual(["system", "user", "assistant"]);
    expect(knownDecorator("disable_ui_prompt")?.values).toEqual(["system_prompt", "post_history_instructions"]);
    const group = (g: string) => KNOWN_DECORATORS.filter((d) => d.group === g).map((d) => d.name);
    expect(group("forcing")).toEqual(["activate", "dont_activate", "keep_activate_after_match", "dont_activate_after_match"]);
    expect(group("placement")).toEqual(["position", "depth", "reverse_depth", "instruct_depth", "reverse_instruct_depth", "role"]);
    expect(group("recursion")).toEqual(["recursive", "unrecursive", "no_recursive_search"]);
    expect(group("matching")).toEqual(["match_full_word", "match_partial_word"]);
    expect(group("keys")).toEqual(["additional_keys", "exclude_keys", "exclude_keys_all"]);
    for (const d of KNOWN_DECORATORS) {
      expect(d.specRef).toMatch(/^§9\.3/);
      expect(d.values !== undefined).toBe(d.shape === "enum");
    }
  });
  test("order rules", () => {
    expect(FORCING_ORDER).toEqual(["activate", "dont_activate", "dont_activate_after_match", "keep_activate_after_match"]);
    expect(PLACEMENT_ORDER).toEqual([["position"], ["depth", "instruct_depth"], ["reverse_depth", "reverse_instruct_depth"]]);
    expect(REPEATABLE).toEqual(["additional_keys"]);
    expect(OPEN_ENUMS).toEqual(["position", "disable_ui_prompt"]);
    expect(EXCLUSIVE_PAIRS).toEqual([["match_full_word", "match_partial_word"], ["recursive", "unrecursive"]]);
  });
  test("lookups", () => {
    expect(knownDecorator("depth")?.shape).toBe("int");
    expect(knownDecorator("myapp_delay")).toBeUndefined();
    expect(isKnownDecorator("role")).toBe(true);
    expect(isKnownDecorator("end")).toBe(false);
  });
  test("every decorator has samples", () => expect(Object.keys(SAMPLES).sort()).toEqual([...SPEC_9_3].sort()));
  for (const name of SPEC_9_3) {
    test(`argument shape of @@${name}`, () => {
      const d = knownDecorator(name)!;
      for (const args of SAMPLES[name]!.ok) expect(argProblem(d, args), JSON.stringify(args)).toBeUndefined();
      for (const args of SAMPLES[name]!.bad) expect(argProblem(d, args), JSON.stringify(args)).toMatch(new RegExp(`^@@${name} takes`));
    });
  }
});
```

`packages/core/test/decorator-run.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import fc from "fast-check";
import {
  bodyText, editLine, formatLine, parseRun, serializeRun, withBodyText, withLines, type DecoratorLine,
} from "../src/decorator-run.ts";

const all = (lines: DecoratorLine[]): DecoratorLine[] => lines.flatMap((l) => [l, ...all(l.fallbacks)]);

describe("parseRun (V4 §9.1, §9.2)", () => {
  test("known, list and unknown decorators, then the body", () => {
    const run = parseRun("@@depth 2\n@@role system\n@@additional_keys castle,keep,the old\\, ruined tower\n@@myapp_delay 4\n\nThe tower.");
    expect(run.lines.map(({ kind, name, args }) => ({ kind, name, args }))).toEqual([
      { kind: "known", name: "depth", args: ["2"] },
      { kind: "known", name: "role", args: ["system"] },
      { kind: "known", name: "additional_keys", args: ["castle", "keep", "the old, ruined tower"] },
      { kind: "unknown", name: "myapp_delay", args: ["4"] },
    ]);
    expect(run.body).toBe("\n\nThe tower.");
    expect(bodyText(run)).toBe("The tower.");
  });
  test("@@@ lines are fallbacks of the decorator before them", () => {
    const run = parseRun("@@myapp_delay 4\n@@@activate_only_after 4\n@@@activate\n@@depth 1\nText");
    expect(run.lines).toHaveLength(2);
    expect(run.lines[0]!.fallbacks.map((f) => [f.kind, f.name, f.args, f.raw])).toEqual([
      ["known", "activate_only_after", ["4"], "@@@activate_only_after 4"],
      ["known", "activate", [], "@@@activate"],
    ]);
    expect(run.lines[1]).toMatchObject({ name: "depth", fallbacks: [] });
  });
  test("a @@@ line with nothing before it is a line of its own", () => {
    const run = parseRun("@@@activate\n@@depth 1");
    expect(run.lines.map((l) => [l.name, l.raw, l.fallbacks.length])).toEqual([["activate", "@@@activate", 0], ["depth", "@@depth 1", 0]]);
  });
  test("a later @@ line after an empty line is text (§9.1)", () => {
    const run = parseRun("@@depth 2\n\n@@role system\nText");
    expect(run.lines.map((l) => l.name)).toEqual(["depth"]);
    expect(bodyText(run)).toBe("@@role system\nText");
  });
  test("malformed @@ lines stay in the run as unknown lines", () => {
    const run = parseRun("@@Bad value\n@@\n@@depth 2\nx");
    expect(run.lines.map(({ kind, name, args }) => [kind, name, args])).toEqual([
      ["unknown", "Bad", ["value"]], ["unknown", "", []], ["known", "depth", ["2"]],
    ]);
  });
  test("CRLF content: \\r stays in raw, not in the value", () => {
    const run = parseRun("@@depth 2\r\n@@activate\r\n\r\nText\r\n");
    expect(run.lines.map((l) => [l.name, l.args, l.raw])).toEqual([["depth", ["2"], "@@depth 2\r"], ["activate", [], "@@activate\r"]]);
    expect(bodyText(run)).toBe("Text\r\n");
  });
  test("no run", () => {
    expect(parseRun("Text\n@@depth 2")).toEqual({ lines: [], body: "Text\n@@depth 2" });
    expect(parseRun("")).toEqual({ lines: [], body: "" });
  });
  test("a known decorator's value is kept as written (no trimming) except list items", () => {
    expect(parseRun("@@depth  2 ").lines[0]!.args).toEqual([" 2 "]);
    expect(parseRun("@@exclude_keys  a , b ,").lines[0]!.args).toEqual(["a", "b"]);
  });
});

describe("serializeRun", () => {
  test.each([
    "@@depth 2\n@@role system\n\nText",
    "@@depth 2",
    "@@depth 2\n",
    "@@depth 2\nText directly after",
    "@@additional_keys a ,  b\\,c\n@@@exclude_keys x\n\n\n  \nText",
    "@@Bad\r\n@@@\r\n\r\nx",
    "plain",
    "",
  ])("returns %j unchanged", (c) => expect(serializeRun(parseRun(c))).toBe(c));

  test("a body an editor wrote goes after an empty line", () => {
    expect(serializeRun({ lines: parseRun("@@depth 1").lines, body: "Text" })).toBe("@@depth 1\n\nText");
  });

  const pieces = fc.constantFrom(
    "@@depth 2", "@@depth", "@@role system", "@@position after_desc", "@@additional_keys castle,the old\\, tower",
    "@@additional_keys a , b", "@@exclude_keys_all x\\\\y", "@@activate", "@@@dont_activate", "@@@activate_only_after 4",
    "@@myapp_delay 4", "@@@@x", "@@@", "@@", "@@Bad name", "@@depth 2 ", "@@depth\t2", "", " ", "\t", "Text",
    "@@role user (in the body after an empty line)", "{{char}} smiles.",
  );
  const contentArb = fc.oneof(
    fc.string(),
    fc.tuple(fc.array(fc.oneof(pieces, fc.string()), { maxLength: 12 }), fc.constantFrom("\n", "\r\n")).map(([ls, eol]) => ls.join(eol)),
    fc.tuple(fc.array(pieces, { minLength: 1, maxLength: 8 }), fc.array(fc.oneof(pieces, fc.string()), { maxLength: 6 })).map(
      ([run, rest]) => `${run.join("\n")}\n\n${rest.join("\n")}`,
    ),
  );

  test("serializeRun(parseRun(c)) === c for any content", () => {
    fc.assert(fc.property(contentArb, (c) => serializeRun(parseRun(c)) === c), { numRuns: 2000 });
  });

  test("editing one line re-emits only that line", () => {
    const withRun = contentArb.filter((c) => parseRun(c).lines.length > 0);
    const argsArb = fc.array(fc.string().filter((s) => !s.includes("\n")), { maxLength: 3 });
    fc.assert(
      fc.property(withRun, fc.nat(), argsArb, (c, pick, args) => {
        const run = parseRun(c);
        const target = all(run.lines)[pick % all(run.lines).length]!;
        const swap = (lines: DecoratorLine[]): DecoratorLine[] =>
          lines.map((l) => (l === target ? { ...editLine(l, args), fallbacks: swap(l.fallbacks) } : { ...l, fallbacks: swap(l.fallbacks) }));
        const out = serializeRun({ lines: swap(run.lines), body: run.body });
        const before = c.split("\n");
        const after = out.split("\n");
        expect(after).toHaveLength(before.length);
        const index = all(run.lines).indexOf(target);
        after.forEach((line, i) => {
          if (i !== index) expect(line).toBe(before[i]);
        });
        expect(out.endsWith(run.body)).toBe(true);
      }),
      { numRuns: 1000 },
    );
  });
});

describe("editLine and formatLine", () => {
  test("unchanged arguments keep the raw text", () => {
    const line = parseRun("@@additional_keys a ,  b").lines[0]!;
    expect(editLine(line, ["a", "b"])).toBe(line);
  });
  test("an edited line is written in canonical form, lists with §9.1 escapes", () => {
    const [keys, depth, unknown] = parseRun("@@additional_keys a\n@@depth 2\n@@myapp x, y").lines;
    expect(editLine(keys!, ["the old, tower", "back\\slash"]).raw).toBe("@@additional_keys the old\\, tower,back\\\\slash");
    expect(editLine(depth!, ["4"]).raw).toBe("@@depth 4");
    expect(editLine(depth!, []).raw).toBe("@@depth");
    expect(editLine(unknown!, ["x, z"]).raw).toBe("@@myapp x, z");
  });
  test("an edited fallback keeps its @@@", () => {
    const fallback = parseRun("@@myapp_delay 4\n@@@activate_only_after 4").lines[0]!.fallbacks[0]!;
    expect(editLine(fallback, ["6"]).raw).toBe("@@@activate_only_after 6");
  });
  test("the edited value reads back", () => {
    const line = editLine(parseRun("@@additional_keys a").lines[0]!, ["x, y", "z"]);
    expect(parseRun(line.raw).lines[0]!.args).toEqual(["x, y", "z"]);
  });
  test("formatLine", () => {
    expect(formatLine({ kind: "known", name: "activate", args: [], fallbacks: [] })).toBe("@@activate");
    expect(formatLine({ kind: "known", name: "exclude_keys", args: ["a,b", "c"], fallbacks: [] })).toBe("@@exclude_keys a\\,b,c");
    expect(formatLine({ kind: "unknown", name: "myapp", args: ["1"], fallbacks: [] })).toBe("@@myapp 1");
  });
});

describe("body helpers", () => {
  test("withBodyText keeps the gap after the run", () => {
    const run = parseRun("@@depth 2\n\n\nOld");
    expect(serializeRun(withBodyText(run, "New"))).toBe("@@depth 2\n\n\nNew");
    expect(serializeRun(withBodyText(parseRun("@@depth 2\nOld"), "New"))).toBe("@@depth 2\nNew");
    expect(serializeRun(withBodyText(parseRun("@@depth 2"), "New"))).toBe("@@depth 2\n\nNew");
    expect(serializeRun(withBodyText(parseRun("@@depth 2\n\nOld"), ""))).toBe("@@depth 2");
    expect(serializeRun(withBodyText(parseRun("Old"), "New"))).toBe("New");
  });
  test("withLines: adding the first line, removing the last", () => {
    const depth = parseRun("@@depth 1").lines;
    expect(serializeRun(withLines(parseRun("Text"), depth))).toBe("@@depth 1\n\nText");
    expect(serializeRun(withLines(parseRun("@@depth 1\n\nText"), []))).toBe("Text");
  });
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run packages/core/test/decorator-table.test.ts packages/core/test/decorator-run.test.ts`
Expected: FAIL with `Failed to resolve import "../src/decorator-table.ts"` and `"../src/decorator-run.ts"`.

- [ ] **Step 3: Implement the table**

`packages/core/src/decorator-table.ts`:
```ts
/** The decorators of V4 §9.3: what each one's value looks like, and the rules that order some of them. */
export type ArgShape = "none" | "int" | "number" | "list" | "enum" | "text";

export interface KnownDecorator {
  name: string;
  shape: ArgShape;
  /** For "enum": the values the specification names. */
  values?: readonly string[];
  group?: "placement" | "forcing" | "recursion" | "matching" | "keys" | "other";
  specRef: string;
}

const TABLE = [
  // When the entry matches (§9.3, first table).
  { name: "activate", shape: "none", group: "forcing", specRef: "§9.3" },
  { name: "dont_activate", shape: "none", group: "forcing", specRef: "§9.3" },
  { name: "activate_only_after", shape: "int", group: "other", specRef: "§9.3" },
  { name: "activate_only_every", shape: "int", group: "other", specRef: "§9.3" },
  { name: "keep_activate_after_match", shape: "none", group: "forcing", specRef: "§9.3" },
  { name: "dont_activate_after_match", shape: "none", group: "forcing", specRef: "§9.3" },
  { name: "is_greeting", shape: "int", group: "other", specRef: "§9.3, §5.3" },
  { name: "is_user_icon", shape: "text", group: "other", specRef: "§9.3" },
  { name: "additional_keys", shape: "list", group: "keys", specRef: "§9.3, §8.6" },
  { name: "exclude_keys", shape: "list", group: "keys", specRef: "§9.3" },
  { name: "scan_depth", shape: "int", group: "other", specRef: "§9.3" },
  { name: "instruct_scan_depth", shape: "int", group: "other", specRef: "§9.3" },
  { name: "exclude_keys_all", shape: "list", group: "keys", specRef: "§9.3" },
  { name: "match_full_word", shape: "none", group: "matching", specRef: "§9.3" },
  { name: "match_partial_word", shape: "none", group: "matching", specRef: "§9.3" },
  { name: "probability", shape: "int", group: "other", specRef: "§9.3" },
  { name: "recursive", shape: "none", group: "recursion", specRef: "§9.3, §8.1" },
  { name: "unrecursive", shape: "none", group: "recursion", specRef: "§9.3, §8.1" },
  { name: "no_recursive_search", shape: "none", group: "recursion", specRef: "§9.3" },
  // Where the text goes (§9.3, second table).
  {
    name: "position", shape: "enum", group: "placement", specRef: "§9.3",
    values: ["before_char", "after_char", "before_desc", "after_desc", "personality", "scenario"],
  },
  { name: "depth", shape: "int", group: "placement", specRef: "§9.3" },
  { name: "reverse_depth", shape: "int", group: "placement", specRef: "§9.3" },
  { name: "instruct_depth", shape: "int", group: "placement", specRef: "§9.3" },
  { name: "reverse_instruct_depth", shape: "int", group: "placement", specRef: "§9.3" },
  { name: "role", shape: "enum", group: "placement", specRef: "§9.3", values: ["system", "user", "assistant"] },
  // Other (§9.3, third table).
  { name: "ignore_on_max_context", shape: "none", group: "other", specRef: "§9.3, §8.5" },
  { name: "disable_ui_prompt", shape: "enum", group: "other", specRef: "§9.3", values: ["system_prompt", "post_history_instructions"] },
] as const satisfies readonly KnownDecorator[];

export const KNOWN_DECORATORS: readonly KnownDecorator[] = TABLE;
export type KnownDecoratorName = (typeof TABLE)[number]["name"];

const BY_NAME = new Map<string, KnownDecorator>(KNOWN_DECORATORS.map((d) => [d.name, d]));

export function knownDecorator(name: string): KnownDecorator | undefined {
  return BY_NAME.get(name);
}

export const isKnownDecorator = (name: string): name is KnownDecoratorName => BY_NAME.has(name);

/** The forcing decorators in the order that decides (§9.3): the first that applies wins, the others are set aside.
 * The two "after match" ones count only for an entry that has matched before. */
export const FORCING_ORDER: readonly KnownDecoratorName[] = ["activate", "dont_activate", "dont_activate_after_match", "keep_activate_after_match"];

/** Placement (§9.3 "Which one applies"): the first rank the application can apply is used, the others set aside.
 * Within a rank, the chat-context form comes first and the text-context form second. */
export const PLACEMENT_ORDER: readonly (readonly KnownDecoratorName[])[] = [["position"], ["depth", "instruct_depth"], ["reverse_depth", "reverse_instruct_depth"]];

/** The one decorator that may appear more than once, each line a condition of its own (§9.3). */
export const REPEATABLE: readonly KnownDecoratorName[] = ["additional_keys"];

/** Enums whose list the specification leaves open: an application MAY define values of its own (§9.3). */
export const OPEN_ENUMS: readonly KnownDecoratorName[] = ["position", "disable_ui_prompt"];

/** Pairs an entry SHOULD NOT have both of; the first in the run is used and the other set aside (§9.3). */
export const EXCLUSIVE_PAIRS: readonly (readonly [KnownDecoratorName, KnownDecoratorName])[] = [
  ["match_full_word", "match_partial_word"],
  ["recursive", "unrecursive"],
];

const WHOLE = /^-?\d+$/;

/** Why `args` (as parseRun gives them) are not a valid value for `d`, or undefined when they are (§9.1, §9.3). */
export function argProblem(d: KnownDecorator, args: readonly string[]): string | undefined {
  const one = args.length === 1 ? args[0]!.trim() : undefined;
  switch (d.shape) {
    case "none":
      return args.length === 0 ? undefined : `@@${d.name} takes no value.`;
    case "int":
      return one !== undefined && WHOLE.test(one) ? undefined : `@@${d.name} takes a whole number.`;
    case "number":
      return one !== undefined && one !== "" && Number.isFinite(Number(one)) ? undefined : `@@${d.name} takes a number.`;
    case "list":
      return args.length > 0 && args.every((a) => a.trim() !== "") ? undefined : `@@${d.name} takes a list of keys.`;
    case "text":
      return one ? undefined : `@@${d.name} takes a value.`;
    case "enum": {
      const values = d.values ?? [];
      if (one === undefined || one === "") return `@@${d.name} takes one of ${values.join(", ")}.`;
      if (values.includes(one) || (OPEN_ENUMS as readonly string[]).includes(d.name)) return undefined;
      return `@@${d.name} takes one of ${values.join(", ")}.`;
    }
  }
}
```

- [ ] **Step 4: Implement parse and serialize**

How `body` works: it starts with the `\n` that ends the run's last line, so the run's lines joined by `\n` plus `body` is the content again, whatever line endings or blank lines it had. A CRLF line keeps its `\r` in `raw` (read without it), so an untouched CRLF line is written back as it was.

`packages/core/src/decorator-run.ts`:
```ts
import { decoratorName, decoratorValue, joinList, splitList } from "./decorators.ts";
import { knownDecorator, type KnownDecoratorName } from "./decorator-table.ts";

/** One line of an entry's leading `@@` run (V4 §9.1), with the `@@@` fallback lines that follow it (§9.2).
 * `raw` is the line exactly as read (a CRLF file's `\r` included); it is what serializeRun writes. */
export type DecoratorLine =
  | { kind: "known"; name: KnownDecoratorName; args: string[]; fallbacks: DecoratorLine[]; raw: string }
  | { kind: "unknown"; name: string; args: string[]; fallbacks: DecoratorLine[]; raw: string };

/** `body` is everything after the run, starting with the line break that ends its last line ("" when the content
 * is only the run); with no run it is the whole content. That keeps serializeRun exact: see bodyText for the text. */
export interface DecoratorRun {
  lines: DecoratorLine[];
  body: string;
}

const isFallback = (text: string) => text.startsWith("@@@");

/** Reads one run line. A line that starts with `@@` but has no valid name (`@@Bad`, `@@`) is an "unknown" line named
 * by what follows the `@@` up to the first space, so it is kept and shown, never dropped. */
function readLine(raw: string): DecoratorLine {
  const text = raw.endsWith("\r") ? raw.slice(0, -1) : raw;
  const own = isFallback(text) ? text.slice(1) : text; // "@@@x 1" reads as "@@x 1"
  const name = decoratorName(own);
  if (name === null) {
    const rest = own.slice(2);
    const space = rest.indexOf(" ");
    return { kind: "unknown", name: space < 0 ? rest : rest.slice(0, space), args: space < 0 ? [] : [rest.slice(space + 1)], fallbacks: [], raw };
  }
  const value = decoratorValue(own);
  const known = knownDecorator(name);
  if (!known) return { kind: "unknown", name, args: value === undefined ? [] : [value], fallbacks: [], raw };
  const args = known.shape === "list" ? splitList(value ?? "") : value === undefined ? [] : [value];
  return { kind: "known", name: known.name as KnownDecoratorName, args, fallbacks: [], raw };
}

/** The leading run of `content` (§9.1): the unbroken lines at the very start that begin with `@@`. Each `@@@` line
 * becomes a fallback of the decorator before it (§9.2); a `@@@` line with none before it stays a line of its own. */
export function parseRun(content: string): DecoratorRun {
  const all = content.split("\n");
  let n = 0;
  while (n < all.length && all[n]!.startsWith("@@")) n++;
  if (n === 0) return { lines: [], body: content };
  const lines: DecoratorLine[] = [];
  for (const raw of all.slice(0, n)) {
    const line = readLine(raw);
    const owner = lines.at(-1);
    if (isFallback(raw) && owner) owner.fallbacks.push(line);
    else lines.push(line);
  }
  const runLength = all.slice(0, n).join("\n").length;
  return { lines, body: content.slice(runLength) };
}

const flat = (line: DecoratorLine): string[] => [line.raw, ...line.fallbacks.flatMap(flat)];

/** The content again. Lines keep their `raw` text, so serializeRun(parseRun(c)) === c for every c. A body that does
 * not start with a line break (one written by an editor, not by parseRun) is put after an empty line. */
export function serializeRun(run: DecoratorRun): string {
  if (run.lines.length === 0) return run.body;
  const head = run.lines.flatMap(flat).join("\n");
  if (run.body === "" || run.body.startsWith("\n")) return head + run.body;
  return `${head}\n\n${run.body}`;
}

/** The canonical text of a decorator line (without the extra `@` of a fallback): `@@name`, then a space and the
 * value; a known list decorator's items are joined with the §9.1 escapes. */
export function formatLine(line: Omit<DecoratorLine, "raw">): string {
  if (line.args.length === 0) return `@@${line.name}`;
  const list = line.kind === "known" && knownDecorator(line.name)?.shape === "list";
  return `@@${line.name} ${list ? joinList(line.args) : line.args.join(" ")}`;
}

const sameArgs = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The line with new arguments. Unchanged arguments give the line back as it is (its raw text kept); otherwise
 * `raw` becomes formatLine(...), with the extra `@` when the line is a fallback. */
export function editLine(line: DecoratorLine, args: string[]): DecoratorLine {
  if (sameArgs(line.args, args)) return line;
  const next = { ...line, args: [...args] };
  return { ...next, raw: (isFallback(line.raw) ? "@" : "") + formatLine(next) };
}

/** The entry's text as an application uses it (§9.1): the body without the empty lines directly after the run. */
export function bodyText(run: DecoratorRun): string {
  if (run.lines.length === 0) return run.body;
  return run.body.replace(/^\n(?:[ \t]*\r?\n)*/, "").replace(/^[ \t]*\r?$/, "");
}

/** The run with `text` as the entry's text, keeping the empty lines that separated the old text from the run. */
export function withBodyText(run: DecoratorRun, text: string): DecoratorRun {
  if (run.lines.length === 0) return { lines: run.lines, body: text };
  if (text === "") return { lines: run.lines, body: "" };
  const gap = /^\n(?:[ \t]*\r?\n)*/.exec(run.body)?.[0];
  return { lines: run.lines, body: (gap ?? "\n\n") + text };
}

/** The run with other decorator lines. Removing the last one also drops the empty lines that followed the run. */
export function withLines(run: DecoratorRun, lines: DecoratorLine[]): DecoratorRun {
  if (lines.length === 0) return { lines, body: bodyText(run) };
  return { lines, body: run.body };
}
```

- [ ] **Step 5: Export from core**

In `packages/core/src/index.ts`, after `export * from "./decorators.ts";` add:
```ts
export * from "./decorator-table.ts";
export * from "./decorator-run.ts";
```

- [ ] **Step 6: Run, expect PASS**

Run: `pnpm vitest run packages/core && pnpm typecheck`
Expected: every core test passes, the two new files included (their properties run 2000 and 1000 cases); typecheck exits 0.

- [ ] **Step 7: Commit**

```bash
git add packages/core/src/decorator-table.ts packages/core/src/decorator-run.ts packages/core/src/index.ts packages/core/test/decorator-table.test.ts packages/core/test/decorator-run.test.ts
git commit -m "Parse and write decorator runs with the V4 decorator table"
```

### Task 3: Structural diff, output names and lint quick fixes (core)

**Goal:** Core gains `diff`/`takeDiff` (lorebook entries matched by id), `outputName` (moved out of the CLI, which now uses it), and lint quick fixes, with the entry-id rule assigning a fresh unique id the way the lift does.

**Files:**
- Create: `packages/core/src/diff.ts`, `packages/core/src/names.ts`
- Modify: `packages/core/src/lift/entry.ts` (extract `freshEntryId`, used by `v4Entry`)
- Modify: `packages/core/src/validate/lint.ts` (`LintRule.fix?`, `quickFix`, the entry-id fix)
- Modify: `packages/core/src/validate/index.ts`, `packages/core/src/index.ts` (exports)
- Modify: `packages/cli/src/safety.ts` (remove `outputName`), `packages/cli/src/commands/upgrade.ts` (use core's), `packages/cli/test/safety.test.ts` (its `outputName` test now covers core's)
- Test: `packages/core/test/diff.test.ts`, `packages/core/test/names.test.ts`, `packages/core/test/lint-fix.test.ts`

**Acceptance Criteria:**
- [ ] `diff` reports the deepest differing key or index; lorebook entries under `/data/character_book/entries` and `/data/entries` are matched by `id` (1 and "1" distinct); missing or repeated ids fall back to index matching; reordered entries are one difference for the array
- [ ] fast-check: taking every entry of `diff(a, b)` in order (each against the document as changed so far) turns `a` into `b`, for cards and lorebooks
- [ ] `outputName(fileName, kind, format)` gives `<base>.v4.<ext>` (lorebooks `.json`; `.apng` as `png` gives `.png`); a property shows its base equals Node's `basename(name, extname(name))`
- [ ] `ccedit upgrade` uses core's `outputName`; every CLI test stays green (including the output-name test in upgrade.test.ts)
- [ ] `quickFix` returns the entry-id rule's ops; fixing one diagnostic at a time removes every id problem; the golden tests stay green (the lift's ids are unchanged)

**Verify:** `pnpm test && pnpm typecheck` → all pass, exit 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/core/test/diff.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { diff, takeDiff, type DiffEntry } from "../src/diff.ts";
import { deepEqual, type Json, type JsonObject } from "../src/json.ts";
import { applyPatch } from "../src/patch.ts";

/** Takes every entry in order, each computed against the document as changed so far. */
const takeAll = (a: JsonObject, entries: DiffEntry[]): JsonObject =>
  entries.reduce((doc, e) => applyPatch(doc, takeDiff(doc, e)), a);

const card = (data: JsonObject): JsonObject => ({ spec: "chara_card_v4", spec_version: "4.0", data });
const entry = (id: string | number, content: string, extra: JsonObject = {}): JsonObject => ({ id, keys: [], content, ...extra });

describe("diff", () => {
  test("equal documents have no differences", () => {
    const a = card({ name: "Ada", tags: ["x"] });
    expect(diff(a, structuredClone(a))).toEqual([]);
  });
  test("the deepest differing key or index", () => {
    const a = card({ name: "Ada", tags: ["x", "y"], extensions: { a: 1 } });
    const b = card({ name: "Bea", tags: ["x", "z", "w"], extensions: {}, nickname: "B" });
    expect(diff(a, b)).toEqual([
      { path: "/data/name", before: "Ada", after: "Bea" },
      { path: "/data/tags/1", before: "y", after: "z" },
      { path: "/data/tags/2", before: undefined, after: "w" },
      { path: "/data/extensions/a", before: 1, after: undefined },
      { path: "/data/nickname", before: undefined, after: "B" },
    ]);
  });
  test("keys with / and ~ are escaped", () => {
    expect(diff({ "a/b": 1, "c~d": 1 }, { "a/b": 2, "c~d": 2 }).map((e) => e.path)).toEqual(["/a~1b", "/c~0d"]);
  });
  test("a value of another type is one difference", () => {
    expect(diff(card({ tags: ["x"] }), card({ tags: "x" }))).toEqual([{ path: "/data/tags", before: ["x"], after: "x" }]);
  });
  test("lorebook entries are matched by id (card)", () => {
    const a = card({ character_book: { entries: [entry("a", "A"), entry("b", "B"), entry("c", "C")] } });
    const b = card({ character_book: { entries: [entry("n", "N"), entry("a", "A"), entry("c", "C2")] } });
    expect(diff(a, b)).toEqual([
      { path: "/data/character_book/entries/2/content", before: "C", after: "C2" },
      { path: "/data/character_book/entries/1", before: entry("b", "B"), after: undefined },
      { path: "/data/character_book/entries/0", before: undefined, after: entry("n", "N") },
    ]);
  });
  test("lorebook entries are matched by id (standalone lorebook), 1 and \"1\" kept apart", () => {
    const a = { spec: "lorebook_v4", data: { entries: [entry(1, "one"), entry("2", "two")] } };
    const b = { spec: "lorebook_v4", data: { entries: [entry("1", "one"), entry("2", "TWO")] } };
    expect(diff(a, b)).toEqual([
      { path: "/data/entries/1/content", before: "two", after: "TWO" },
      { path: "/data/entries/0", before: entry(1, "one"), after: undefined },
      { path: "/data/entries/0", before: undefined, after: entry("1", "one") },
    ]);
  });
  test("reordered entries are one difference for the whole list", () => {
    const a = card({ character_book: { entries: [entry("a", "A"), entry("b", "B")] } });
    const b = card({ character_book: { entries: [entry("b", "B"), entry("a", "A")] } });
    expect(diff(a, b)).toEqual([{ path: "/data/character_book/entries", before: [entry("a", "A"), entry("b", "B")], after: [entry("b", "B"), entry("a", "A")] }]);
  });
  test("entries without ids or with repeated ids are compared by index", () => {
    const a = card({ character_book: { entries: [entry("a", "A"), { content: "x" }] } });
    const b = card({ character_book: { entries: [entry("a", "A2"), { content: "y" }] } });
    expect(diff(a, b).map((e) => e.path)).toEqual(["/data/character_book/entries/0/content", "/data/character_book/entries/1/content"]);
  });
  test("other arrays are compared by index", () => {
    const a = card({ alternate_greetings: ["a", "b", "c"] });
    const b = card({ alternate_greetings: ["b"] });
    expect(diff(a, b)).toEqual([
      { path: "/data/alternate_greetings/0", before: "a", after: "b" },
      { path: "/data/alternate_greetings/2", before: "c", after: undefined },
      { path: "/data/alternate_greetings/1", before: "b", after: undefined },
    ]);
  });
});

describe("takeDiff", () => {
  test("one entry at a time", () => {
    const a = card({ name: "Ada", tags: ["x"] });
    expect(takeDiff(a, { path: "/data/name", before: "Ada", after: "Bea" })).toEqual([{ op: "add", path: "/data/name", value: "Bea" }]);
    expect(takeDiff(a, { path: "/data/name", before: "Ada", after: undefined })).toEqual([{ op: "remove", path: "/data/name" }]);
    expect(takeDiff(a, { path: "/data/tags/0", before: "x", after: "y" })).toEqual([{ op: "replace", path: "/data/tags/0", value: "y" }]);
    expect(takeDiff(a, { path: "/data/tags/1", before: undefined, after: "y" })).toEqual([{ op: "add", path: "/data/tags/1", value: "y" }]);
  });
  test("an item past the end of a shorter array is appended; a removed one already gone is nothing", () => {
    const a = card({ tags: ["x"] });
    expect(takeDiff(a, { path: "/data/tags/5", before: undefined, after: "y" })).toEqual([{ op: "add", path: "/data/tags/-", value: "y" }]);
    expect(takeDiff(a, { path: "/data/tags/5", before: "z", after: undefined })).toEqual([]);
  });
  test("the value is a copy", () => {
    const after = { deep: [1] };
    const [op] = takeDiff(card({}), { path: "/data/x", before: undefined, after });
    expect(op).toEqual({ op: "add", path: "/data/x", value: { deep: [1] } });
    expect((op as { value: unknown }).value).not.toBe(after);
  });
  test("taking every entry of the id-matched example gives b", () => {
    const a = card({ character_book: { entries: [entry("a", "A"), entry("b", "B"), entry("c", "C")] } });
    const b = card({ character_book: { entries: [entry("n", "N"), entry("a", "A"), entry("c", "C2"), entry("m", "M")] } });
    expect(takeAll(a, diff(a, b))).toEqual(b);
  });

  const leaf = fc.oneof(fc.string({ maxLength: 4 }), fc.integer({ min: -3, max: 3 }), fc.boolean(), fc.constant(null));
  const value: fc.Arbitrary<Json> = fc.letrec<{ v: Json }>((tie) => ({
    v: fc.oneof(
      { depthSize: "small", withCrossShrink: true },
      leaf,
      fc.array(tie("v"), { maxLength: 3 }),
      fc.dictionary(fc.constantFrom("k", "x", "a/b", "c~d", "id"), tie("v"), { maxKeys: 3 }),
    ),
  })).v;
  const loreEntry = fc.record(
    { id: fc.constantFrom<Json>("a", "b", "c", "d", "e", 1, 2), content: fc.string({ maxLength: 4 }), enabled: fc.boolean(), extra: value },
    { requiredKeys: ["id"] },
  );
  const entries = fc.uniqueArray(loreEntry, { selector: (e) => `${typeof e.id}:${String(e.id)}`, maxLength: 5 });
  const anyEntries = fc.oneof(entries, fc.array(loreEntry, { maxLength: 4 }));
  const cardArb = fc.record(
    {
      spec: fc.constant("chara_card_v4"),
      data: fc.record(
        { name: fc.string({ maxLength: 3 }), tags: fc.array(fc.string({ maxLength: 2 }), { maxLength: 3 }), other: value, character_book: fc.record({ name: fc.string({ maxLength: 2 }), entries: anyEntries }, { requiredKeys: [] }) },
        { requiredKeys: [] },
      ),
    },
    { requiredKeys: ["spec"] },
  ) as fc.Arbitrary<JsonObject>;
  const bookArb = fc.record({ spec: fc.constant("lorebook_v4"), data: fc.record({ entries: anyEntries, name: fc.string({ maxLength: 2 }) }, { requiredKeys: [] }) }) as fc.Arbitrary<JsonObject>;
  // b is often a small change of a, so the interesting cases (one entry edited, added, removed) come up a lot.
  const pair = (doc: fc.Arbitrary<JsonObject>) => fc.oneof(fc.tuple(doc, doc), doc.chain((a) => fc.tuple(fc.constant(a), doc.map((b) => ({ ...a, ...b })))));

  test("applying takeDiff for every entry of diff(a, b) to a gives b (cards and lorebooks)", () => {
    fc.assert(
      fc.property(fc.oneof(pair(cardArb), pair(bookArb)), ([a, b]) => {
        const out = takeAll(a, diff(a, b));
        expect(deepEqual(out, b)).toBe(true);
        expect(diff(out, b)).toEqual([]);
      }),
      { numRuns: 1000 },
    );
  });
  test("diff(a, b) is empty exactly when a and b are equal", () => {
    fc.assert(fc.property(cardArb, cardArb, (a, b) => (diff(a, b).length === 0) === deepEqual(a, b)));
  });
});
```

`packages/core/test/names.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { basename, extname } from "node:path";
import { outputName } from "../src/names.ts";

describe("outputName", () => {
  test.each([
    ["kaylee.png", "card", "png", "kaylee.v4.png"],
    ["x.card.json", "card", "charx", "x.card.v4.charx"],
    ["/a/b/kaylee.png", "card", "png", "kaylee.v4.png"],
    ["anim.apng", "card", "png", "anim.v4.png"],
    ["world.json", "lorebook", "json", "world.v4.json"],
    ["world.png", "lorebook", "png", "world.v4.json"],
    ["noext", "card", "json", "noext.v4.json"],
    [".hidden", "card", "json", ".hidden.v4.json"],
    ["a.", "card", "json", "a.v4.json"],
  ] as const)("%s (%s, %s) → %s", (name, kind, format, expected) => {
    expect(outputName(name, kind, format)).toBe(expected);
  });
  test("the base is Node's basename(name, extname(name)), as the CLI had it", () => {
    fc.assert(
      fc.property(fc.string({ unit: fc.constantFrom("a", ".", "/", "b", " ") , maxLength: 8 }), (name) => {
        const last = name.slice(name.lastIndexOf("/") + 1);
        fc.pre(last !== "" && name.slice(-1) !== "/");
        expect(outputName(name, "card", "png")).toBe(`${basename(name, extname(name))}.v4.png`);
      }),
      { numRuns: 2000 },
    );
  });
});
```

`packages/core/test/lint-fix.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { liftJson } from "../src/lift/lift.ts";
import { applyPatch } from "../src/patch.ts";
import { quickFix, RULES, validate } from "../src/validate/index.ts";
import type { JsonObject } from "../src/json.ts";
import type { Diagnostic } from "../src/model.ts";

const RULE = "entry-id-missing-or-duplicate";
const entry = (fields: JsonObject = {}): JsonObject => ({ keys: [], use_regex: false, enabled: true, content: "", insertion_order: 0, extensions: {}, ...fields });
const card = (entries: JsonObject[]): JsonObject => {
  const doc = liftJson({ spec: "chara_card_v3", data: { name: "M" } }).doc;
  (doc.data as JsonObject).character_book = { extensions: {}, entries };
  return doc;
};
const book = (entries: JsonObject[]): JsonObject => ({ spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries } });
const idProblems = (doc: JsonObject, kind: "card" | "lorebook") => validate(doc, kind).filter((d) => d.rule === RULE);

describe("quick fix: entry ids", () => {
  test("the rule offers a fix", () => {
    expect(RULES.find((r) => r.id === RULE)?.fix).toBeTypeOf("function");
  });
  test("a missing id gets entry-<n>, or one from the comment", () => {
    const doc = card([entry({ id: "a" }), entry(), entry({ comment: "The Old Tower" })]);
    const [missing, fromComment] = idProblems(doc, "card");
    expect(quickFix(doc, "card", missing!)).toEqual([{ op: "add", path: "/data/character_book/entries/1/id", value: "entry-2" }]);
    expect(quickFix(doc, "card", fromComment!)).toEqual([{ op: "add", path: "/data/character_book/entries/2/id", value: "the-old-tower" }]);
  });
  test("a duplicate gets an id no other entry has", () => {
    const doc = book([entry({ id: "entry-1" }), entry({ id: "entry-1" }), entry({ id: "entry-1-2" })]);
    const d = idProblems(doc, "lorebook");
    expect(d.map((x) => x.path)).toEqual(["/data/entries/0/id", "/data/entries/1/id"]);
    expect(quickFix(doc, "lorebook", d[1]!)).toEqual([{ op: "add", path: "/data/entries/1/id", value: "entry-2" }]);
    expect(quickFix(doc, "lorebook", d[0]!)).toEqual([{ op: "add", path: "/data/entries/0/id", value: "entry-1-3" }]);
  });
  test("fixing one problem at a time ends with none", () => {
    let doc = card([entry({ id: "a" }), entry({ id: "a", comment: "Castle" }), entry({ comment: "Castle" }), entry(), entry({ id: 7 }), entry({ id: "7" })]);
    for (let round = 0; round < 10; round++) {
      const first = idProblems(doc, "card")[0];
      if (!first) break;
      doc = applyPatch(doc, quickFix(doc, "card", first)!);
    }
    expect(idProblems(doc, "card")).toEqual([]);
    expect(validate(doc, "card")).toEqual([]);
  });
  test("no fix for a diagnostic without one", () => {
    const doc = card([]);
    const schema: Diagnostic = { rule: "schema", severity: "error", path: "/data/name", message: "x" };
    expect(quickFix(doc, "card", schema)).toBeUndefined();
    const elsewhere: Diagnostic = { rule: RULE, severity: "error", path: "/data/entries/0/id", message: "x" };
    expect(quickFix(doc, "card", elsewhere)).toBeUndefined();
  });
});
```

In `packages/cli/test/safety.test.ts` replace the import of `outputName` from `../src/safety.ts` and its test:
```ts
import { guardInputs, outputName, planOutputs, SafetyError, writeOutput } from "../src/safety.ts";
import { expectUnchanged, snapshot, workspace } from "./helpers.ts";

test("outputName", () => {
  expect(outputName("/a/b/kaylee.png", "v4", "png")).toBe("kaylee.v4.png");
  expect(outputName("x.card.json", "v4", "charx")).toBe("x.card.v4.charx");
});
```
with:
```ts
import { outputName } from "@ccedit/core";
import { guardInputs, planOutputs, SafetyError, writeOutput } from "../src/safety.ts";
import { expectUnchanged, snapshot, workspace } from "./helpers.ts";

test("outputName (core) names upgrade's outputs", () => {
  expect(outputName("kaylee.png", "card", "png")).toBe("kaylee.v4.png");
  expect(outputName("x.card.json", "card", "charx")).toBe("x.card.v4.charx");
  expect(outputName("world.json", "lorebook", "json")).toBe("world.v4.json");
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run packages/core/test/diff.test.ts packages/core/test/names.test.ts packages/core/test/lint-fix.test.ts packages/cli/test/safety.test.ts`
Expected: FAIL: `Failed to resolve import "../src/diff.ts"` and `"../src/names.ts"`; lint-fix fails on `quickFix` not being exported (`quickFix is not a function`); safety.test.ts fails because core exports no `outputName`.

- [ ] **Step 3: Implement the diff**

The order of the entries is what makes taking them one after another exact: within an array, changed items first (their indices are still the first document's), then removed items from the end backwards (so earlier indices stay valid), then added items from the front (each lands at its index in `b`).

`packages/core/src/diff.ts`:
```ts
import { clone, deepEqual, isIdLike, isObject, type Json } from "./json.ts";
import { getAt, parsePointer, pointer, type PatchOp } from "./patch.ts";

/** One difference: the value at `path` (a JSON Pointer into the first document) is `before` there and `after` in
 * the second. `undefined` means the key or item is absent on that side. */
export interface DiffEntry {
  path: string;
  before: Json | undefined;
  after: Json | undefined;
}

/** The arrays whose items are lorebook entries, matched by `id` instead of by index (card and standalone book). */
const ENTRY_ARRAYS = new Set(["/data/character_book/entries", "/data/entries"]);

/** The differences from `a` to `b` at the deepest differing object key or array index. Lorebook entries are matched
 * by `id`, so an inserted entry shows as one added entry, not as every later entry changed.
 *
 * The entries come in an order that can be taken one after another (see takeDiff): within an array, changed items
 * first, then removed items from the end backwards, then added items from the front. */
export function diff(a: Json, b: Json): DiffEntry[] {
  const out: DiffEntry[] = [];
  walk("", a, b, out);
  return out;
}

function walk(path: string, a: Json, b: Json, out: DiffEntry[]): void {
  if (deepEqual(a, b)) return;
  if (isObject(a) && isObject(b)) {
    for (const key of Object.keys(a)) {
      const at = path + pointer(key);
      if (!Object.hasOwn(b, key)) out.push({ path: at, before: a[key], after: undefined });
      else walk(at, a[key]!, b[key]!, out);
    }
    for (const key of Object.keys(b)) if (!Object.hasOwn(a, key)) out.push({ path: path + pointer(key), before: undefined, after: b[key] });
    return;
  }
  if (Array.isArray(a) && Array.isArray(b)) {
    if (ENTRY_ARRAYS.has(path) && byId(path, a, b, out)) return;
    const common = Math.min(a.length, b.length);
    for (let i = 0; i < common; i++) walk(path + pointer(i), a[i]!, b[i]!, out);
    for (let i = a.length - 1; i >= common; i--) out.push({ path: path + pointer(i), before: a[i], after: undefined });
    for (let i = common; i < b.length; i++) out.push({ path: path + pointer(i), before: undefined, after: b[i] });
    return;
  }
  out.push({ path, before: a, after: b });
}

/** A key for an entry's id, keeping 1 and "1" apart; undefined when the item has no usable id. */
const idKey = (item: Json): string | undefined => (isObject(item) && isIdLike(item.id) ? `${typeof item.id}:${String(item.id)}` : undefined);

function ids(items: Json[]): string[] | undefined {
  const keys = items.map(idKey);
  if (keys.some((k) => k === undefined)) return undefined;
  const list = keys as string[];
  return new Set(list).size === list.length ? list : undefined;
}

/** Lorebook entries matched by id. Returns false (so the caller diffs by index) when an id is missing or repeated on
 * either side; when the entries both sides share are in another order, the whole array is one difference. */
function byId(path: string, a: Json[], b: Json[], out: DiffEntry[]): boolean {
  const ka = ids(a);
  const kb = ids(b);
  if (!ka || !kb) return false;
  const inB = new Map(kb.map((k, i) => [k, i]));
  const inA = new Set(ka);
  const sharedA = ka.filter((k) => inB.has(k));
  const sharedB = kb.filter((k) => inA.has(k));
  if (sharedA.some((k, i) => k !== sharedB[i])) {
    out.push({ path, before: a, after: b });
    return true;
  }
  ka.forEach((k, i) => {
    const j = inB.get(k);
    if (j !== undefined) walk(path + pointer(i), a[i]!, b[j]!, out);
  });
  for (let i = ka.length - 1; i >= 0; i--) if (!inB.has(ka[i]!)) out.push({ path: path + pointer(i), before: a[i], after: undefined });
  kb.forEach((k, j) => {
    if (!inA.has(k)) out.push({ path: path + pointer(j), before: undefined, after: b[j] });
  });
  return true;
}

/** The ops that make `base` hold `entry.after` at `entry.path` (or not hold it, when `after` is undefined).
 * An item added to an array is inserted at its index, or appended when the array has become shorter.
 *
 * To take several entries of one diff, compute each one's ops against the document with the earlier entries' ops
 * already applied, in the order diff gave them: paths are positions in the first document as it is changed in
 * that order. Taking a single entry is always safe; after it, diff again for the rest. */
export function takeDiff(base: Json, entry: DiffEntry): PatchOp[] {
  const segs = parsePointer(entry.path);
  const last = segs.at(-1);
  if (last === undefined) throw new Error("takeDiff cannot replace the whole document");
  const parent = getAt(base, pointer(...segs.slice(0, -1)));
  if (Array.isArray(parent)) {
    const index = Number(last);
    if (entry.after === undefined) return index < parent.length ? [{ op: "remove", path: entry.path }] : [];
    if (entry.before !== undefined && index < parent.length) return [{ op: "replace", path: entry.path, value: clone(entry.after) }];
    const at = index <= parent.length ? entry.path : pointer(...segs.slice(0, -1), "-");
    return [{ op: "add", path: at, value: clone(entry.after) }];
  }
  if (entry.after === undefined) return [{ op: "remove", path: entry.path }];
  return [{ op: "add", path: entry.path, value: clone(entry.after) }];
}
```

- [ ] **Step 4: Implement output names**

`packages/core/src/names.ts`:
```ts
import type { OutputFormat } from "./write/write.ts";

/** The name an export gets (main §4, phase 2 §5.5): `<base>.v4.<ext>`, where `<base>` is the file name without
 * folders (`/`) and without its last extension, as Node's `basename(name, extname(name))`. A lorebook is always
 * `.json`; a card takes the format's extension (an `.apng` input written as PNG becomes `.png`). */
export function outputName(fileName: string, kind: "card" | "lorebook", format: OutputFormat): string {
  const name = fileName.slice(fileName.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  // As extname: no extension when the last dot leads the name (".hidden", ".") or the name is "..".
  const base = dot > 0 && name !== ".." ? name.slice(0, dot) : name;
  return `${base}.v4.${kind === "lorebook" ? "json" : format}`;
}
```

- [ ] **Step 5: Share the lift's id scheme**

In `packages/core/src/lift/entry.ts`, inside `v4Entry`, replace:
```ts
  if (!(isIdLike(id) && !ctx.taken.has(String(id)))) {
    const title = string(pyTruthy(e.comment) ? e.comment : e.name);
    const stem = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || `entry-${ctx.n}`;
    let candidate = stem;
    let count = 2;
    while (ctx.taken.has(candidate) || ctx.spoken.has(candidate)) candidate = `${stem}-${count++}`;
    e.id = candidate;
```
with:
```ts
  if (!(isIdLike(id) && !ctx.taken.has(String(id)))) {
    const candidate = freshEntryId(e, ctx.n, (c) => ctx.taken.has(c) || ctx.spoken.has(c));
    e.id = candidate;
```
and append at the end of the file:
```ts

/** §13.4 step 2: a new id for entry `e`, the `n`th (1-based) of its book: its comment (or name) in lowercase with
 * runs of other characters as `-`, else `entry-{n}`; then `-2`, `-3`… until `isTaken` says no. */
export function freshEntryId(e: JsonObject, n: number, isTaken: (id: string) => boolean): string {
  const title = string(pyTruthy(e.comment) ? e.comment : e.name);
  const stem = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || `entry-${n}`;
  let candidate = stem;
  let count = 2;
  while (isTaken(candidate)) candidate = `${stem}-${count++}`;
  return candidate;
}
```
(`string`, `pyTruthy` and `JsonObject` are already imported there.)

- [ ] **Step 6: Lint quick fixes**

`packages/core/src/validate/lint.ts` (whole file; `check` is unchanged apart from building its base pointer with `pointer()`):
`packages/core/src/validate/lint.ts`:
```ts
import { dictOf, isIdLike, isObject, listed, type JsonObject } from "../json.ts";
import { freshEntryId } from "../lift/entry.ts";
import type { Diagnostic } from "../model.ts";
import { pointer, type PatchOp } from "../patch.ts";

/** A lint rule: one check over a V4 document, and optionally a quick fix for what it found. Add a rule by adding an
 * object to RULES. `fix` returns the ops that resolve diagnostic `d` (one this rule reported for `doc`), or
 * undefined when it has none for it. */
export interface LintRule {
  id: string;
  check(doc: JsonObject, kind: "card" | "lorebook"): Diagnostic[];
  fix?(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined;
}

const entriesAt = (kind: "card" | "lorebook"): string[] => (kind === "lorebook" ? ["data", "entries"] : ["data", "character_book", "entries"]);

const entryIds: LintRule = {
  id: "entry-id-missing-or-duplicate",
  check(doc, kind) {
    const book = kind === "lorebook" ? dictOf(doc.data) : dictOf(dictOf(doc.data).character_book);
    const base = pointer(...entriesAt(kind));
    const entries = listed(book.entries);
    const seen = new Map<string, number[]>();
    const out: Diagnostic[] = [];
    entries.forEach((e, i) => {
      const id = isObject(e) ? e.id : undefined;
      if (!isIdLike(id)) {
        out.push({ rule: this.id, severity: "error", path: `${base}/${i}/id`, specRef: "§8.2", message: "This lorebook entry has no id." });
        return;
      }
      seen.set(String(id), [...(seen.get(String(id)) ?? []), i]);
    });
    for (const [id, at] of seen) {
      if (at.length < 2) continue;
      for (const i of at) {
        out.push({ rule: this.id, severity: "error", path: `${base}/${i}/id`, specRef: "§8.2", message: `The id ${JSON.stringify(id)} is used by ${at.length} entries.` });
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
    const book = kind === "lorebook" ? dictOf(doc.data) : dictOf(dictOf(doc.data).character_book);
    const entries = listed(book.entries);
    const e = entries[i];
    if (!isObject(e)) return undefined;
    const taken = new Set(entries.flatMap((x) => (isObject(x) && isIdLike(x.id) ? [String(x.id)] : [])));
    return [{ op: "add", path: pointer(...at, i, "id"), value: freshEntryId(e, i + 1, (c) => taken.has(c)) }];
  },
};

export const RULES: readonly LintRule[] = [entryIds];

/** The quick fix for diagnostic `d` of `doc`: the ops its rule's `fix` gives, or undefined when the rule has none. */
export function quickFix(doc: JsonObject, kind: "card" | "lorebook", d: Diagnostic): PatchOp[] | undefined {
  return RULES.find((r) => r.id === d.rule)?.fix?.(doc, kind, d);
}
```

In `packages/core/src/validate/index.ts` replace the last line with:
```ts
export { quickFix, RULES, type LintRule } from "./lint.ts";
```

`packages/core/src/index.ts` (whole file after Tasks 2 and 3):
`packages/core/src/index.ts`:
```ts
export { CORE_VERSION } from "./version.ts";
export * from "./json.ts";
export * from "./patch.ts";
export * from "./model.ts";
export { Recorder, keepOriginal, ownNamespace } from "./recorder.ts";
export * from "./text.ts";
export * from "./decorators.ts";
export * from "./decorator-table.ts";
export * from "./decorator-run.ts";
export * from "./errors.ts";
export * from "./container/png.ts";
export * from "./container/unpack.ts";
export * from "./detect.ts";
export { liftJson, type LiftOptions, type LiftResult } from "./lift/lift.ts";
export { readPov, povTags, liftedNotes } from "./lift/pov.ts";
export * from "./assets.ts";
export { liftFile, applyGuesses, type LiftedFile, type SourceInfo, type PayloadSummary } from "./lift/file.ts";
export { quickFix, validate, RULES, type LintRule } from "./validate/index.ts";
export * from "./diff.ts";
export * from "./names.ts";
export { freshEntryId } from "./lift/entry.ts";
export { writeV4, type OutputFormat, type Provenance, type Written, type WriteOptions } from "./write/write.ts";
```

- [ ] **Step 7: The CLI uses core's outputName**

In `packages/cli/src/safety.ts` delete:
```ts
export const outputName = (input: string, target: string, ext: string): string =>
  `${basename(input, extname(input))}.${target}.${ext}`;

```
and change the path import to `import { basename, dirname, join, resolve } from "node:path";` (`extname` is no longer used there).

In `packages/cli/src/commands/upgrade.ts`:
- the core import becomes `applyGuesses, CORE_VERSION, liftFile, outputName, validate, writeV4, WriteError,` (the `type LiftedFile, type OutputFormat,` line stays);
- the safety import becomes `import { guardInputs, isEarlierOutput, planOutputs, SafetyError, writeOutput, type Planned, type Target } from "../safety.ts";`;
- `interface Item` gains `kind?: "card" | "lorebook";` after `format?: OutputFormat;`;
- in pass 1, `items.push({ ...base, status: "written", changes: [], format: chooseFormat(opts.format, lifted), sha256: ...` becomes `items.push({ ...base, status: "written", changes: [], format: chooseFormat(opts.format, lifted), kind: lifted.kind, sha256: ...` (rest of the line unchanged);
- in pass 2, `outputName(i.input, "v4", i.format!)` becomes `outputName(basename(i.input), i.kind!, i.format!)`;
- in step 4, `items.map(({ under: _u, sha256: _s, format: _f, ...rest }) => rest)` becomes `items.map(({ under: _u, sha256: _s, format: _f, kind: _k, ...rest }) => rest)`.

- [ ] **Step 8: Run, expect PASS**

Run: `pnpm test && pnpm typecheck`
Expected: all Vitest projects pass (golden, CLI upgrade and safety tests included); typecheck exits 0.

- [ ] **Step 9: Commit**

```bash
git add packages/core/src/diff.ts packages/core/src/names.ts packages/core/src/lift/entry.ts packages/core/src/validate/lint.ts packages/core/src/validate/index.ts packages/core/src/index.ts packages/core/test/diff.test.ts packages/core/test/names.test.ts packages/core/test/lint-fix.test.ts packages/cli/src/safety.ts packages/cli/src/commands/upgrade.ts packages/cli/test/safety.test.ts
git commit -m "Add the structural diff, output names in core and lint quick fixes"
```

### Task 4: Precompiled validators (Ajv standalone)

**Goal:** `pnpm vendor-schemas` also writes `validators.generated.ts` (Ajv standalone, ESM, no `require`), core validates with it and no longer compiles schemas at run time, and Ajv becomes a root devDependency only.

**Files:**
- Modify: `tools/vendor-schemas.mjs` (emit the validators)
- Create: `packages/core/src/validate/ajv-runtime.ts` (helpers and types the generated code uses)
- Create (generated): `packages/core/src/validate/validators.generated.ts`
- Modify: `packages/core/src/validate/schema.ts` (use the generated validators)
- Modify: `packages/core/package.json` (drop `ajv`), `package.json` (devDependency `ajv`)
- Modify: `packages/core/test/purity.test.ts` (forbid importing `ajv` in core sources)
- Test: `packages/core/test/validators.test.ts`

**Acceptance Criteria:**
- [ ] `validators.generated.ts` exports `card` and `lorebook` typed as `Validator`; it contains no `require(` and imports only `./ajv-runtime.ts`
- [ ] For every golden `*.v4.json` and a set of invalid cards and lorebooks, the generated validators give the same verdict and the same errors (instancePath, schemaPath, keyword, message, params) as runtime-compiled Ajv
- [ ] No file in `packages/core/src` imports `ajv` (the purity test checks it; `.generated.ts` files stay skipped); `@ccedit/core` has no `ajv` dependency
- [ ] `pnpm vendor-schemas` is idempotent: run twice, `git diff --exit-code` exits 0
- [ ] `ccedit validate` still reports schema errors (CLI tests green)

**Verify:** `pnpm install && pnpm vendor-schemas && git diff --exit-code -- packages/core/src/validate schemas && pnpm test && pnpm typecheck` → after the commit: no diff, all pass

**Steps:**

- [ ] **Step 1: Write the failing test**

`packages/core/test/validators.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";
import { CARD_SCHEMA_ID, cardSchema, lorebookSchema } from "../src/validate/schemas.generated.ts";
import { card, lorebook } from "../src/validate/validators.generated.ts";
import type { ValidationError, Validator } from "../src/validate/ajv-runtime.ts";
import { equal, ucs2length } from "../src/validate/ajv-runtime.ts";

// The precompiled validators must judge exactly as Ajv compiling the schemas at run time did (phase 1's schema.ts).
const ajv = new Ajv2020({ allErrors: true, strict: false });
ajv.addSchema(cardSchema);
const runtime = { card: ajv.getSchema(CARD_SCHEMA_ID)!, lorebook: ajv.compile(lorebookSchema) };
const generated: Record<"card" | "lorebook", Validator> = { card, lorebook };

const expected = new URL("../../../fixtures/golden/expected/", import.meta.url);
const golden = readdirSync(expected).filter((f) => f.endsWith(".v4.json")).sort();
const read = (f: string): Record<string, any> => JSON.parse(readFileSync(new URL(f, expected), "utf8"));
const minimal = read("v3-minimal.v4.json");
const withData = (patch: Record<string, unknown>) => ({ ...minimal, data: { ...minimal.data, ...patch } });
const book = (data: Record<string, unknown>) => ({ spec: "lorebook_v4", spec_version: "4.0", data });
const entry = { id: "a", keys: ["k"], content: "x", enabled: true, insertion_order: 0, use_regex: false, extensions: {} };

const CARDS: [string, unknown][] = [
  ...golden.map((f): [string, unknown] => [f, read(f)]),
  ["missing spec", { spec_version: "4.0", data: minimal.data }],
  ["wrong spec const", { ...minimal, spec: "chara_card_v3" }],
  ["wrong spec_version", { ...minimal, spec_version: "3.0" }],
  ["name not a string", withData({ name: 1 })],
  ["tags not strings", withData({ tags: ["a", 2, null] })],
  ["bad rating enum", withData({ rating: "x-rated" })],
  ["bad language pattern", withData({ language: "english!" })],
  ["talkativeness out of range", withData({ talkativeness: 2 })],
  ["genders not unique", withData({ user_pov: { genders: ["male", "male"] } })],
  ["empty content warning (minLength, emoji ok)", withData({ content_warnings: ["", "🙂"] })],
  ["removed V3 field", withData({ creator_notes_multilingual: {} })],
  ["entry without keys", withData({ character_book: { extensions: {}, entries: [{ id: "a", content: "x" }] } })],
  ["empty object", {}],
  ["array", []],
  ["null", null],
];
const BOOKS: [string, unknown][] = [
  ["ok lorebook", book({ extensions: {}, entries: [entry] })],
  ["empty lorebook", book({ extensions: {}, entries: [] })],
  ["entries not an array", book({ extensions: {}, entries: {} })],
  ["entry with a bad field", book({ extensions: {}, entries: [{ ...entry, keys: "k", insertion_order: "1" }] })],
  ["a card checked as a lorebook", minimal],
  ["empty object", {}],
];

const shape = (errors: readonly (ErrorObject | ValidationError)[] | null | undefined) =>
  (errors ?? []).map((e) => ({ instancePath: e.instancePath, schemaPath: e.schemaPath, keyword: e.keyword, message: e.message, params: e.params }));

describe("precompiled validators equal runtime-compiled Ajv", () => {
  test("the golden corpus is there", () => expect(golden.length).toBeGreaterThanOrEqual(19));
  for (const [kind, docs] of [["card", CARDS], ["lorebook", BOOKS]] as const) {
    for (const [name, doc] of docs) {
      test(`${kind}: ${name}`, () => {
        const ok = runtime[kind](doc);
        expect(generated[kind](doc)).toBe(ok);
        expect(shape(generated[kind].errors)).toEqual(shape(runtime[kind].errors));
      });
    }
  }
  test("the invalid documents are invalid", () => {
    const invalid = [...CARDS.filter(([n]) => !n.endsWith(".v4.json")).map(([, d]) => card(d)), ...BOOKS.slice(2).map(([, d]) => lorebook(d))];
    expect(invalid.every((v) => v === false)).toBe(true);
    expect(golden.every((f) => card(read(f)))).toBe(true);
  });
});

describe("ajv-runtime helpers", () => {
  test("ucs2length counts code points", () => {
    expect(ucs2length("")).toBe(0);
    expect(ucs2length("abc")).toBe(3);
    expect(ucs2length("🙂a")).toBe(2);
  });
  test("equal is JSON deep equality", () => {
    expect(equal({ a: [1, { b: null }] }, { a: [1, { b: null }] })).toBe(true);
    expect(equal({ a: 1 }, { a: 1, b: undefined })).toBe(false);
    expect(equal([1, 2], [2, 1])).toBe(false);
    expect(equal({ a: 1 }, [1])).toBe(false);
    expect(equal("1", 1)).toBe(false);
    expect(equal(null, {})).toBe(false);
  });
});
```

In `packages/core/test/purity.test.ts` replace the `FORBIDDEN` line with:
```ts
// Ajv is a build tool only: core runs the validators tools/vendor-schemas.mjs precompiled (validators.generated.ts).
const FORBIDDEN = [/from\s+["']node:/, /\bprocess\./, /\bBuffer\b/, /\bdocument\./, /\bwindow\./, /\blocalStorage\b/, /from\s+["']ajv/];
```
and add to the test "a real use fails", after the `Buffer` line:
```ts
    expect(violations('import { Ajv2020 } from "ajv/dist/2020.js";')).toHaveLength(1);
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run packages/core/test/validators.test.ts packages/core/test/purity.test.ts`
Expected: FAIL: `Failed to resolve import "../src/validate/validators.generated.ts"`; the purity test fails for `validate/schema.ts` with `["/from\\s+[\"']ajv/"]`.

- [ ] **Step 3: The runtime helpers**

Ajv's ESM standalone output still loads two runtime helpers with CommonJS `require()` (`ucs2length` and `equal` for these schemas; FINDINGS §4). The generator points them at this module instead:

`packages/core/src/validate/ajv-runtime.ts`:
```ts
/** What the precompiled validators (validators.generated.ts) need at run time, so the page ships no Ajv and does no
 * code generation. These stand in for ajv/dist/runtime/ucs2length and ajv/dist/runtime/equal. */

/** An error as Ajv reports it (the fields core reads). */
export interface ValidationError {
  instancePath: string;
  schemaPath: string;
  keyword: string;
  params: Record<string, unknown>;
  message?: string;
}

/** A precompiled validator: true when `data` is valid; otherwise false, with `errors` set. */
export interface Validator {
  (data: unknown): boolean;
  errors?: ValidationError[] | null;
}

/** String length in code points, as JSON Schema's minLength/maxLength count it. */
export function ucs2length(text: string): number {
  let n = 0;
  for (const _ of text) n++;
  return n;
}

/** Deep equality of JSON values (for const, enum and uniqueItems). */
export function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || a === null || b === null) return Number.isNaN(a) && Number.isNaN(b);
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((x, i) => equal(x, b[i]));
  }
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  return ka.every((k) => Object.hasOwn(b, k) && equal((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}
```

- [ ] **Step 4: Generate the validators**

`tools/vendor-schemas.mjs` (whole file). It compiles with the options phase 1's `schema.ts` used at run time (`allErrors: true, strict: false`), swaps the `require` lines for the helpers above (and throws on any other helper or a leftover `require(`), and gives the exports explicit types so the `// @ts-nocheck` code still declares `card: Validator`:
`tools/vendor-schemas.mjs`:
```js
#!/usr/bin/env node
// Copy the Card V4 schemas from a chatbot checkout into schemas/, and generate the TS modules core uses: the schemas
// (schemas.generated.ts) and their validators precompiled by Ajv standalone (validators.generated.ts).
// Usage: node tools/vendor-schemas.mjs [--chatbot <dir>] | [<dir>]
// The chatbot checkout is found from --chatbot, else env CCEDIT_CHATBOT, else ../chatbot.
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Ajv2020 } from "ajv/dist/2020.js";
import standaloneCode from "ajv/dist/standalone/index.js";

const args = process.argv.slice(2);
const flag = args.indexOf("--chatbot");
const positional = args.find((a, i) => !a.startsWith("--") && (flag < 0 || i !== flag + 1));
const chatbot = resolve((flag >= 0 ? args[flag + 1] : undefined) ?? positional ?? process.env.CCEDIT_CHATBOT ?? "../chatbot");
const from = join(chatbot, "docs/reference/character-card-spec-v3/schema");
const root = fileURLToPath(new URL("..", import.meta.url));
const IDS = {
  "card-v4.0.schema.json": "https://ccedit.invalid/schemas/card-v4.0.schema.json",
  "lorebook-v4.0.schema.json": "https://ccedit.invalid/schemas/lorebook-v4.0.schema.json",
};
mkdirSync(join(root, "schemas"), { recursive: true });
mkdirSync(join(root, "packages/core/src/validate"), { recursive: true });
const parsed = {};
for (const [name, id] of Object.entries(IDS)) {
  const text = readFileSync(join(from, name), "utf8");
  writeFileSync(join(root, "schemas", name), text);
  parsed[name] = { $id: id, ...JSON.parse(text) };
}
const commit = execFileSync("git", ["-C", chatbot, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
writeFileSync(
  join(root, "schemas/SOURCE.md"),
  `# Source\n\nCopied from \`docs/reference/character-card-spec-v3/schema/\` in the chatbot repository at commit \`${commit}\` by \`pnpm vendor-schemas\`. Do not edit by hand; run the script again.\n`,
);
const body = (name) => JSON.stringify(parsed[name], null, 2);
writeFileSync(
  join(root, "packages/core/src/validate/schemas.generated.ts"),
  `// Generated by tools/vendor-schemas.mjs from chatbot ${commit}. Do not edit.\n` +
    `export const CARD_SCHEMA_ID = ${JSON.stringify(IDS["card-v4.0.schema.json"])};\n` +
    `export const cardSchema: Record<string, unknown> = ${body("card-v4.0.schema.json")};\n\n` +
    `export const lorebookSchema: Record<string, unknown> = ${body("lorebook-v4.0.schema.json")};\n`,
);

// Precompiled validators, with the options schema.ts used to compile at run time. Ajv's `esm` output still loads its
// runtime helpers with require(); point those at core's own ajv-runtime.ts, and refuse any other helper.
const ajv = new Ajv2020({ allErrors: true, strict: false, code: { source: true, esm: true } });
ajv.addSchema(parsed["card-v4.0.schema.json"]);
ajv.addSchema(parsed["lorebook-v4.0.schema.json"]);
let code = standaloneCode(ajv, { card: IDS["card-v4.0.schema.json"], lorebook: IDS["lorebook-v4.0.schema.json"] });
const HELPERS = new Set(["ucs2length", "equal"]);
code = code.replace(/const (\w+) = require\("ajv\/dist\/runtime\/(\w+)"\)\.default;/g, (_, local, helper) => {
  if (!HELPERS.has(helper)) throw new Error(`Ajv wants runtime helper ${helper}; add it to ajv-runtime.ts`);
  return `const ${local} = __rt.${helper};`;
});
if (/\brequire\(/.test(code)) throw new Error("Ajv's output still calls require()");
if (!code.includes("export const card = ") || !code.includes("export const lorebook = ")) throw new Error("Ajv's output lacks the card or lorebook export");
code = code
  .replace(/^"use strict";/, "")
  .replace("export const card = ", "const card_ = ")
  .replace("export const lorebook = ", "const lorebook_ = ");
writeFileSync(
  join(root, "packages/core/src/validate/validators.generated.ts"),
  `// @ts-nocheck\n// Generated by tools/vendor-schemas.mjs (Ajv standalone) from chatbot ${commit}. Do not edit.\n` +
    `import * as __rt from "./ajv-runtime.ts";\n` +
    `import type { Validator } from "./ajv-runtime.ts";\n` +
    `${code}\n` +
    `export const card: Validator = card_;\n` +
    `export const lorebook: Validator = lorebook_;\n`,
);
console.log(`schemas and validators from chatbot ${commit}`);
```

Move Ajv: in `packages/core/package.json` the dependencies become:
```json
  "dependencies": {
    "@noble/hashes": "2.4.0",
    "fflate": "0.8.3"
  }
```
and in the root `package.json` devDependencies add `"ajv": "8.20.0",` after `"@types/node": "26.6.6",` (the tool and the parity test import it; both resolve it from the root).

Run: `pnpm install && pnpm vendor-schemas`
Expected: `schemas and validators from chatbot <commit>`; `git status` shows the new `packages/core/src/validate/validators.generated.ts` (about 120 kB, starting `// @ts-nocheck`) and no change to `schemas/` or `schemas.generated.ts`.

- [ ] **Step 5: Validate with the generated code**

`packages/core/src/validate/schema.ts` (whole file):
`packages/core/src/validate/schema.ts`:
```ts
import type { Diagnostic } from "../model.ts";
import type { ValidationError, Validator } from "./ajv-runtime.ts";
import { card, lorebook } from "./validators.generated.ts";

const VALIDATORS: Record<"card" | "lorebook", Validator> = { card, lorebook };

function message(e: ValidationError): string {
  const where = e.instancePath || "the document";
  const allowed = (e.params as { allowedValues?: unknown[] }).allowedValues;
  return `${where} ${e.message ?? "is not valid"}${allowed ? `: ${allowed.join(", ")}` : ""}`;
}

/** Appendix C: check a document against the V4 schemas (validators precompiled by tools/vendor-schemas.mjs). */
export function schemaDiagnostics(doc: unknown, kind: "card" | "lorebook"): Diagnostic[] {
  const validate = VALIDATORS[kind];
  if (validate(doc)) return [];
  return (validate.errors ?? []).map((e) => ({ rule: "schema", severity: "error", path: e.instancePath || "/", message: message(e), specRef: "App. C" }));
}
```

- [ ] **Step 6: Run, expect PASS**

Run: `pnpm test && pnpm typecheck && pnpm build && node packages/cli/dist/main.js validate fixtures/golden/expected/v3-minimal.v4.json`
Expected: all tests pass (44 in validators.test.ts); typecheck and build exit 0 (`packages/core/dist/validate/validators.generated.d.ts` declares `card: Validator`, `lorebook: Validator`); the CLI prints `fixtures/golden/expected/v3-minimal.v4.json: ok`.

- [ ] **Step 7: Commit, then check idempotence**

```bash
git add tools/vendor-schemas.mjs packages/core/src/validate/ajv-runtime.ts packages/core/src/validate/validators.generated.ts packages/core/src/validate/schema.ts packages/core/package.json package.json pnpm-lock.yaml packages/core/test/validators.test.ts packages/core/test/purity.test.ts
git commit -m "Precompile the V4 validators with Ajv standalone"
pnpm vendor-schemas && git diff --exit-code
```
Expected: the last command prints nothing and exits 0.

---

### Task 5: Workspace stores — types, MemoryStore, IdbStore, openStore, summaries

**Goal:** The storage layer of `@ccedit/workspace`: the shared types, the `Store` contract with an in-memory and an IndexedDB implementation (database `ccedit`, schema v1, migrations table), the startup probe that falls back to memory, a time-boxed `navigator.storage.persist()`, and the card-list summary.

**Files:**
- Create: `packages/workspace/src/types.ts`, `packages/workspace/src/store.ts`, `packages/workspace/src/memory-store.ts`, `packages/workspace/src/idb-store.ts`, `packages/workspace/src/open.ts`, `packages/workspace/src/summary.ts`
- Modify: `packages/workspace/src/index.ts` (replace the Task 0 placeholder with the exports below)
- Modify: `packages/workspace/package.json` (add `fflate` to `dependencies`; the test fixtures build PNGs with it and Task 8 zips with it)
- Test: `packages/workspace/test/fixtures.ts`, `packages/workspace/test/store-contract.ts` (shared suite, not a test file itself), `packages/workspace/test/memory-store.test.ts`, `packages/workspace/test/idb-store.test.ts`, `packages/workspace/test/open.test.ts`, `packages/workspace/test/summary.test.ts` (all run with Task 0's `test/setup.ts`, which installs `fake-indexeddb/auto` globally; Task 0's `purity.test.ts` already confines `indexedDB` to `idb-store.ts`/`open.ts`)

**Acceptance Criteria:**
- [ ] One contract suite (`storeContract`) runs unchanged against `MemoryStore` and `IdbStore` (on `fake-indexeddb`) and passes for both: `Uint8Array` round trip, returned values are copies, `findBySha256`, a failing `putCard` leaves no record, original or binaries, `putCard` over an id replaces its binaries, `putRecord` touches only the record, `replaceCard` leaves the original untouched, `remove`, `usage()`
- [ ] IndexedDB layout is spec §4.1: database `ccedit` version 1 with stores `cards`, `originals` (index `bySha256`), `binaries` (key path `["cardId","key"]`, index `byCard`), `meta` (`"schema"` → `{ version, converter }`)
- [ ] `putCard`, `replaceCard` and `remove` each run in ONE transaction; any failure aborts it
- [ ] `MIGRATIONS` is keyed by the version a migration produces; `copyForward` copies a store's records and clears the old store only after the copy; a migration that throws leaves the database at its old version with every record
- [ ] `Store` has `readonly readOnly: boolean` (MemoryStore and a fresh IdbStore: `false`); a database written by a newer version opens with `readOnly === true`, reads work, every write rejects with `ReadOnlyStoreError`
- [ ] When another tab opens the database at a newer version (`versionchange`, idb's `blocking`), the store closes its connection so that upgrade completes, sets `closed`, and every later write rejects with `StoreClosedError`: "A newer version of the editor opened this workspace in another tab; reload to continue." (the workspace shows it as a failed save)
- [ ] `openStore()` returns an `IdbStore` when a probe database can be opened and written, else a `MemoryStore` (no IndexedDB, a throwing `open`, or no answer within `timeoutMs`)
- [ ] `requestPersist()` resolves the browser's answer, or `undefined` when the API is missing, rejects, or never settles within `timeoutMs` (Firefox from `file://`)
- [ ] `summarize()` gives name, creator (cards only), pending judgement count and `validate()` error count
- [ ] Task 0's purity test passes over every new file (`indexedDB` only in `idb-store.ts`/`open.ts`)

**Verify:** `pnpm vitest run packages/workspace/test && pnpm typecheck` → every workspace test file passes (the Task 0 purity test included), typecheck exits 0

**Steps:**

- [ ] **Step 1: Add the dependency**

In `packages/workspace/package.json` add `"fflate": "0.8.3"` to Task 0's `dependencies` (which list `@ccedit/core` and `idb`; `fake-indexeddb` stays in `devDependencies`), so the block reads:
```json
  "dependencies": {
    "@ccedit/core": "workspace:*",
    "fflate": "0.8.3",
    "idb": "8.0.4"
  },
```
Run `pnpm install` (fflate 0.8.3 is already in the store via core; no new download).

- [ ] **Step 2: Write the failing tests**

`packages/workspace/test/fixtures.ts`:
```ts
import { zlibSync } from "fflate";
import { textChunk, writeChunks, type JsonObject, type PngChunk } from "@ccedit/core";
import type { CardId, CardRecord, OriginalRecord, StoredCard } from "../src/types.ts";

const encoder = new TextEncoder();
const u32 = (n: number) => new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);

/** A valid 1×1 RGBA PNG with `extra` chunks before IEND. */
export function makePng(extra: PngChunk[] = []): Uint8Array {
  const ihdr = new Uint8Array([...u32(1), ...u32(1), 8, 6, 0, 0, 0]);
  return writeChunks([
    { type: "IHDR", data: ihdr },
    { type: "IDAT", data: zlibSync(new Uint8Array([0, 255, 0, 0, 255])) },
    ...extra,
    { type: "IEND", data: new Uint8Array() },
  ]);
}

/** A tEXt card chunk: `json` as base64 UTF-8. */
export const cardChunk = (keyword: string, json: unknown): PngChunk => textChunk(keyword, encoder.encode(JSON.stringify(json)).toBase64());

export const jsonFile = (name: string, json: unknown): { name: string; bytes: Uint8Array } => ({ name, bytes: encoder.encode(JSON.stringify(json)) });

/** A V3 card; the "nsfw" tag makes the lift add one judgement (tags-rating at /data/rating). */
export const v3Card = (data: JsonObject = {}): JsonObject => ({
  spec: "chara_card_v3",
  spec_version: "3.0",
  data: { name: "Kaylee", description: "A mechanic.", first_mes: "Hi.", tags: ["nsfw"], creator: "sam", ...data },
});

export const v3Lorebook = (): JsonObject => ({
  spec: "lorebook_v3",
  data: { name: "World", entries: [{ keys: ["ship"], content: "Serenity.", enabled: true, insertion_order: 0, use_regex: false, extensions: {} }], extensions: {} },
});

/** A StoredCard built by hand, for store tests (no lift involved). */
export function storedCard(id: CardId, opts: { sha256?: string; name?: string; image?: boolean; assets?: Record<string, Uint8Array> } = {}): StoredCard {
  const name = opts.name ?? `Card ${id}`;
  const record: CardRecord = {
    id,
    kind: "card",
    card: { spec: "chara_card_v4", spec_version: "4.0", data: { name } },
    summary: { id, kind: "card", name, creator: "", form: "v3", pending: 0, errors: 0, updatedAt: "2026-11-22T00:00:00.000Z", hasImage: opts.image ?? false },
  };
  const original: OriginalRecord = {
    fileName: `${id}.json`,
    sha256: opts.sha256 ?? `sha-${id}`,
    bytes: new Uint8Array([1, 2, 3, 250]),
    container: "json",
    form: "v3",
    specVersion: [3, 0],
    payloads: [{ location: "json-file", chosen: true, readable: true }],
    converter: "0.1.0",
    importedAt: "2026-11-22T00:00:00.000Z",
  };
  return {
    record,
    original,
    binaries: { ...(opts.image ? { image: new Uint8Array([137, 80, 78, 71]) } : {}), assets: opts.assets ?? {} },
  };
}
```

`packages/workspace/test/store-contract.ts`:
```ts
import { describe, expect, test } from "vitest";
import type { Store } from "../src/store.ts";
import type { CardRecord } from "../src/types.ts";
import { storedCard } from "./fixtures.ts";

/** The behaviour every Store must have. Each test gets a fresh, empty store from `make`. */
export function storeContract(name: string, make: () => Promise<Store>): void {
  describe(`${name} (Store contract)`, () => {
    test("an empty store", async () => {
      const store = await make();
      expect(store.readOnly).toBe(false);
      expect(await store.listSummaries()).toEqual([]);
      expect(await store.getRecord("x")).toBeUndefined();
      expect(await store.getOriginal("x")).toBeUndefined();
      expect(await store.getBinaries("x")).toEqual({ assets: {} });
      expect(await store.findBySha256("nope")).toBeUndefined();
    });

    test("putCard stores record, original and binaries; Uint8Array survives", async () => {
      const store = await make();
      const card = storedCard("a", { image: true, assets: { "embeded://assets/icon/images/a/b.png": new Uint8Array([9, 8, 7]), "__asset:x": new Uint8Array([0, 255]) } });
      await store.putCard(card);
      expect(await store.getRecord("a")).toEqual(card.record);
      const original = await store.getOriginal("a");
      expect(original).toEqual(card.original);
      expect(original!.bytes).toBeInstanceOf(Uint8Array);
      expect(Array.from(original!.bytes)).toEqual([1, 2, 3, 250]);
      const binaries = await store.getBinaries("a");
      expect(binaries.image).toBeInstanceOf(Uint8Array);
      expect(binaries).toEqual(card.binaries);
      expect(await store.listSummaries()).toEqual([card.record.summary]);
    });

    test("returned values are copies", async () => {
      const store = await make();
      const card = storedCard("a");
      await store.putCard(card);
      card.record.summary.name = "changed after put";
      const got = await store.getRecord("a");
      got!.summary.name = "changed after get";
      expect((await store.getRecord("a"))!.summary.name).toBe("Card a");
    });

    test("findBySha256", async () => {
      const store = await make();
      await store.putCard(storedCard("a", { sha256: "aaa" }));
      await store.putCard(storedCard("b", { sha256: "bbb" }));
      expect(await store.findBySha256("bbb")).toBe("b");
      expect(await store.findBySha256("ccc")).toBeUndefined();
    });

    test("a failing putCard leaves nothing", async () => {
      const store = await make();
      const card = storedCard("a", { image: true });
      // A function can't be cloned: the write fails part way through the card.
      (card.binaries.assets as Record<string, unknown>)["__asset:bad"] = () => 1;
      await expect(store.putCard(card)).rejects.toThrow();
      expect(await store.getRecord("a")).toBeUndefined();
      expect(await store.getOriginal("a")).toBeUndefined();
      expect(await store.getBinaries("a")).toEqual({ assets: {} });
      expect(await store.listSummaries()).toEqual([]);
    });

    test("putCard over an existing id replaces its binaries", async () => {
      const store = await make();
      await store.putCard(storedCard("a", { image: true, assets: { "__asset:old": new Uint8Array([1]) } }));
      await store.putCard(storedCard("a", { assets: { "__asset:new": new Uint8Array([2]) } }));
      expect(await store.getBinaries("a")).toEqual({ assets: { "__asset:new": new Uint8Array([2]) } });
    });

    test("putRecord writes only the record", async () => {
      const store = await make();
      const card = storedCard("a", { image: true });
      await store.putCard(card);
      const record: CardRecord = { ...card.record, card: { ...card.record.card, data: { name: "Renamed" } } };
      await store.putRecord(record);
      expect(await store.getRecord("a")).toEqual(record);
      expect(await store.getOriginal("a")).toEqual(card.original);
      expect(await store.getBinaries("a")).toEqual(card.binaries);
    });

    test("replaceCard replaces record and binaries and leaves the original untouched", async () => {
      const store = await make();
      const card = storedCard("a", { image: true, assets: { "__asset:x": new Uint8Array([5]) } });
      await store.putCard(card);
      const record: CardRecord = { ...card.record, card: { spec: "chara_card_v4", spec_version: "4.0", data: { name: "Fresh" } } };
      await store.replaceCard(record, { assets: { "embeded://assets/other/images/y.png": new Uint8Array([6]) } });
      expect(await store.getRecord("a")).toEqual(record);
      expect(await store.getBinaries("a")).toEqual({ assets: { "embeded://assets/other/images/y.png": new Uint8Array([6]) } });
      expect(await store.getOriginal("a")).toEqual(card.original);
    });

    test("remove deletes everything of those ids only", async () => {
      const store = await make();
      await store.putCard(storedCard("a", { image: true, sha256: "aaa" }));
      await store.putCard(storedCard("b", { image: true }));
      await store.remove(["a", "missing"]);
      expect(await store.getRecord("a")).toBeUndefined();
      expect(await store.getOriginal("a")).toBeUndefined();
      expect(await store.getBinaries("a")).toEqual({ assets: {} });
      expect(await store.findBySha256("aaa")).toBeUndefined();
      expect((await store.listSummaries()).map((s) => s.id)).toEqual(["b"]);
      expect((await store.getBinaries("b")).image).toBeInstanceOf(Uint8Array);
    });

    test("usage() is undefined or a used/quota pair", async () => {
      const store = await make();
      const u = await store.usage();
      if (u !== undefined) {
        expect(typeof u.used).toBe("number");
        expect(typeof u.quota).toBe("number");
      }
    });
  });
}
```

`packages/workspace/test/memory-store.test.ts`:
```ts
import { expect, test } from "vitest";
import { MemoryStore } from "../src/memory-store.ts";
import { storeContract } from "./store-contract.ts";

storeContract("MemoryStore", async () => new MemoryStore());

test("MemoryStore reports mode memory and no usage", async () => {
  const store = new MemoryStore();
  expect(store.mode).toBe("memory");
  expect(await store.usage()).toBeUndefined();
});
```

`packages/workspace/test/idb-store.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { openDB } from "idb";
import { CORE_VERSION } from "@ccedit/core";
import { IdbStore, MIGRATIONS, ReadOnlyStoreError, SCHEMA_VERSION, StoreClosedError, copyForward, type Migration } from "../src/idb-store.ts";
import { storeContract } from "./store-contract.ts";
import { storedCard } from "./fixtures.ts";

let n = 0;
const fresh = (): string => `ccedit-test-${++n}`;

storeContract("IdbStore", () => IdbStore.open({ name: fresh() }));

describe("IdbStore", () => {
  test("schema v1 layout (spec §4.1)", async () => {
    const name = fresh();
    const store = await IdbStore.open({ name });
    expect(store.mode).toBe("idb");
    expect(store.readOnly).toBe(false);
    store.close();
    const db = await openDB(name);
    expect(db.version).toBe(1);
    expect([...db.objectStoreNames].sort()).toEqual(["binaries", "cards", "meta", "originals"]);
    const tx = db.transaction(["binaries", "originals"]);
    expect(tx.objectStore("binaries").keyPath).toEqual(["cardId", "key"]);
    expect([...tx.objectStore("binaries").indexNames]).toEqual(["byCard"]);
    expect([...tx.objectStore("originals").indexNames]).toEqual(["bySha256"]);
    expect(await db.get("meta", "schema")).toEqual({ version: 1, converter: CORE_VERSION });
    db.close();
  });

  test("data survives closing and reopening", async () => {
    const name = fresh();
    const store = await IdbStore.open({ name });
    await store.putCard(storedCard("a", { image: true }));
    store.close();
    const again = await IdbStore.open({ name });
    expect((await again.getRecord("a"))?.id).toBe("a");
    expect((await again.getBinaries("a")).image).toBeInstanceOf(Uint8Array);
    again.close();
  });

  test("usage() reads the injected estimate", async () => {
    const store = await IdbStore.open({ name: fresh(), estimate: async () => ({ usage: 10, quota: 100 }) });
    expect(await store.usage()).toEqual({ used: 10, quota: 100 });
    const none = await IdbStore.open({ name: fresh(), estimate: async () => ({}) });
    expect(await none.usage()).toBeUndefined();
  });

  test("a migration copies forward and deletes the old records only after the copy", async () => {
    const name = fresh();
    const v1 = await IdbStore.open({ name });
    await v1.putCard(storedCard("a"));
    await v1.putCard(storedCard("b"));
    v1.close();
    const toV2: Migration = async (db, tx) => {
      db.createObjectStore("cards2");
      await copyForward(tx, "cards", "cards2", (value) => ({ ...(value as object), migrated: true }));
    };
    const v2 = await IdbStore.open({ name, version: 2, migrations: { ...MIGRATIONS, 2: toV2 } });
    v2.close();
    const db = await openDB(name);
    expect(db.version).toBe(2);
    expect(await db.count("cards")).toBe(0);
    expect((await db.getAll("cards2")).map((r: { id: string; migrated: boolean }) => [r.id, r.migrated])).toEqual([["a", true], ["b", true]]);
    expect(await db.get("meta", "schema")).toEqual({ version: 2, converter: CORE_VERSION });
    db.close();
  });

  test("a failing migration leaves the database at its old version with all its records", async () => {
    const name = fresh();
    const v1 = await IdbStore.open({ name });
    await v1.putCard(storedCard("a"));
    await v1.putCard(storedCard("b"));
    v1.close();
    let seen = 0;
    const broken: Migration = async (db, tx) => {
      db.createObjectStore("cards2");
      await copyForward(tx, "cards", "cards2", (value) => {
        if (++seen === 2) throw new Error("bad record");
        return value;
      });
    };
    await expect(IdbStore.open({ name, version: 2, migrations: { ...MIGRATIONS, 2: broken } })).rejects.toThrow("bad record");
    const db = await openDB(name);
    expect(db.version).toBe(1);
    expect([...db.objectStoreNames]).not.toContain("cards2");
    expect(await db.count("cards")).toBe(2);
    db.close();
  });

  test("another tab upgrading the database closes this store; its next write rejects clearly", async () => {
    const name = fresh();
    const store = await IdbStore.open({ name });
    await store.putCard(storedCard("a"));
    const newer = await openDB(name, SCHEMA_VERSION + 1, { upgrade(db) { db.createObjectStore("future"); } });
    expect(newer.version).toBe(SCHEMA_VERSION + 1);
    expect(store.closed).toBe(true);
    await expect(store.putRecord(storedCard("a").record)).rejects.toBeInstanceOf(StoreClosedError);
    await expect(store.putRecord(storedCard("a").record)).rejects.toThrow("A newer version of the editor opened this workspace in another tab; reload to continue.");
    expect((await newer.get("cards", "a"))?.id).toBe("a");
    newer.close();
  });

  test("a database from a newer version opens read-only", async () => {
    const name = fresh();
    const v1 = await IdbStore.open({ name });
    await v1.putCard(storedCard("a"));
    v1.close();
    const newer = await openDB(name, SCHEMA_VERSION + 1, { upgrade(db) { db.createObjectStore("future"); } });
    newer.close();
    const store = await IdbStore.open({ name });
    expect(store.readOnly).toBe(true);
    expect((await store.getRecord("a"))?.id).toBe("a");
    await expect(store.putRecord(storedCard("a").record)).rejects.toBeInstanceOf(ReadOnlyStoreError);
    await expect(store.putCard(storedCard("c"))).rejects.toBeInstanceOf(ReadOnlyStoreError);
    await expect(store.remove(["a"])).rejects.toBeInstanceOf(ReadOnlyStoreError);
    expect((await store.getRecord("a"))?.id).toBe("a");
    store.close();
  });
});
```

`packages/workspace/test/open.test.ts`:
```ts
import { afterEach, describe, expect, test, vi } from "vitest";
import { openStore, requestPersist } from "../src/open.ts";

describe("openStore", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("uses IndexedDB when the probe succeeds", async () => {
    const store = await openStore({ name: "ccedit-open-1" });
    expect(store.mode).toBe("idb");
  });

  test("falls back to memory without IndexedDB", async () => {
    vi.stubGlobal("indexedDB", undefined);
    const store = await openStore({ name: "ccedit-open-2" });
    expect(store.mode).toBe("memory");
  });

  test("falls back to memory when opening fails", async () => {
    vi.stubGlobal("indexedDB", { open: () => { throw new DOMException("denied", "SecurityError"); } });
    const store = await openStore({ name: "ccedit-open-3" });
    expect(store.mode).toBe("memory");
  });

  test("falls back to memory when IndexedDB never answers", async () => {
    vi.stubGlobal("indexedDB", { open: () => ({}) });
    const store = await openStore({ name: "ccedit-open-4", timeoutMs: 20 });
    expect(store.mode).toBe("memory");
  });
});

describe("requestPersist", () => {
  test("returns the browser's answer", async () => {
    expect(await requestPersist({ storage: { persist: async () => true } })).toBe(true);
    expect(await requestPersist({ storage: { persist: async () => false } })).toBe(false);
  });

  test("gives up on a promise that never settles (Firefox from file://)", async () => {
    const never = new Promise<boolean>(() => undefined);
    expect(await requestPersist({ storage: { persist: () => never }, timeoutMs: 20 })).toBeUndefined();
  });

  test("undefined without the API, never rejects", async () => {
    expect(await requestPersist({ storage: { persist: () => Promise.reject(new Error("no")) } })).toBeUndefined();
  });
});
```

`packages/workspace/test/summary.test.ts`:
```ts
import { expect, test } from "vitest";
import { liftJson } from "@ccedit/core";
import { summarize } from "../src/summary.ts";
import { v3Card } from "./fixtures.ts";

const base = { form: "v3" as const, hasImage: true, updatedAt: "2026-11-22T10:00:00.000Z" };

test("a valid card: name, creator, no errors, pending from the sidecar", () => {
  const card = liftJson(v3Card()).doc;
  const s = summarize(
    { id: "a", kind: "card", card, upgrade: { report: { form: "v3", specVersion: [3, 0], changes: [] }, pending: ["c1", "c2"], decisions: {} } },
    base,
  );
  expect(s).toEqual({ id: "a", kind: "card", name: "Kaylee", creator: "sam", form: "v3", pending: 2, errors: 0, updatedAt: base.updatedAt, hasImage: true });
});

test("errors count validate() errors only", () => {
  const s = summarize({ id: "a", kind: "card", card: { spec: "chara_card_v4", spec_version: "4.0", data: { name: 5 } } }, base);
  expect(s.name).toBe("");
  expect(s.errors).toBeGreaterThan(0);
  expect(s.pending).toBe(0);
});

test("a lorebook has its book name and no creator", () => {
  const s = summarize({ id: "b", kind: "lorebook", card: { spec: "lorebook_v4", spec_version: "4.0", data: { name: "World", entries: [] } } }, { ...base, form: "lorebook-v3" });
  expect(s.name).toBe("World");
  expect(s.creator).toBe("");
  expect(s.kind).toBe("lorebook");
});
```

- [ ] **Step 3: Run them, expect FAIL**

Run: `pnpm vitest run packages/workspace/test`
Expected: the new files fail to load (`Failed to load url ../src/memory-store.ts` / `../src/idb-store.ts` / `../src/open.ts` / `../src/summary.ts`); Task 0's purity test still passes.

- [ ] **Step 4: Implement**

`packages/workspace/src/types.ts`:
```ts
import type { Binaries, Json, JsonObject, PayloadSummary, SourceForm, UpgradeReport } from "@ccedit/core";

export type CardId = string;

/** The imported file, exactly as it arrived. Written once at import; deleted only with its card. */
export interface OriginalRecord {
  fileName: string;
  sha256: string;
  bytes: Uint8Array;
  container: "json" | "png" | "apng" | "charx";
  form: SourceForm;
  specVersion: [number, number] | null;
  payloads: PayloadSummary[];
  converter: string;
  importedAt: string;
}

export type Decision = { kind: "accept" } | { kind: "reject" } | { kind: "edit"; value: Json };

/** What the import still has to say: the lift's report, the judgements not yet decided and the decisions made. */
export interface UpgradeSidecar {
  report: UpgradeReport;
  pending: string[];
  decisions: Record<string, Decision>;
}

export interface CardSummary {
  id: CardId;
  kind: "card" | "lorebook";
  name: string;
  creator: string;
  form: SourceForm;
  pending: number;
  errors: number;
  updatedAt: string;
  hasImage: boolean;
}

export interface CardRecord {
  id: CardId;
  kind: "card" | "lorebook";
  card: JsonObject;
  upgrade?: UpgradeSidecar;
  summary: CardSummary;
}

export interface StoredCard {
  record: CardRecord;
  original: OriginalRecord;
  binaries: Binaries;
}

export type SaveState = "saved" | "pending" | "failed";
export type StorageMode = "idb" | "memory";
```

`packages/workspace/src/store.ts`:
```ts
import type { Binaries } from "@ccedit/core";
import type { CardId, CardRecord, CardSummary, OriginalRecord, StorageMode, StoredCard } from "./types.ts";

/**
 * Where cards rest. Every method resolves with copies: changing a returned object never changes what is stored.
 * - putCard writes the record, the original and the binaries in one transaction, replacing anything stored under
 *   the same id (including binaries the new card no longer has). If it fails, nothing of it is stored.
 * - putRecord writes only the card record (the autosave path).
 * - replaceCard writes the record and replaces all binaries in one transaction; the original is not touched.
 * - remove deletes record, original and binaries of each id; unknown ids are ignored.
 */
export interface Store {
  readonly mode: StorageMode;
  /** True when the store can be read but not written (an IndexedDB database from a newer app version). */
  readonly readOnly: boolean;
  listSummaries(): Promise<CardSummary[]>;
  getRecord(id: CardId): Promise<CardRecord | undefined>;
  getOriginal(id: CardId): Promise<OriginalRecord | undefined>;
  getBinaries(id: CardId): Promise<Binaries>;
  findBySha256(sha256: string): Promise<CardId | undefined>;
  putCard(card: StoredCard): Promise<void>;
  putRecord(record: CardRecord): Promise<void>;
  replaceCard(record: CardRecord, binaries: Binaries): Promise<void>;
  remove(ids: CardId[]): Promise<void>;
  usage(): Promise<{ used: number; quota: number } | undefined>;
}

/** The binaries key of the stripped source picture; asset keys are their URIs ("embeded://…", "__asset:…"). */
export const IMAGE_KEY = "image";

/** Binaries as [key, bytes] pairs, the picture under IMAGE_KEY. */
export function binaryEntries(binaries: Binaries): [string, Uint8Array][] {
  const out: [string, Uint8Array][] = binaries.image ? [[IMAGE_KEY, binaries.image]] : [];
  return [...out, ...Object.entries(binaries.assets)];
}

/** The inverse of binaryEntries. */
export function binariesFrom(entries: Iterable<[string, Uint8Array]>): Binaries {
  const binaries: Binaries = { assets: {} };
  for (const [key, bytes] of entries) {
    if (key === IMAGE_KEY) binaries.image = bytes;
    else binaries.assets[key] = bytes;
  }
  return binaries;
}
```

`packages/workspace/src/memory-store.ts`:
```ts
import type { Binaries } from "@ccedit/core";
import { binariesFrom, binaryEntries, type Store } from "./store.ts";
import type { CardId, CardRecord, CardSummary, OriginalRecord, StoredCard } from "./types.ts";

/** A Store in memory: for tests, and when the browser won't keep data. Values are cloned in and out, as IndexedDB does. */
export class MemoryStore implements Store {
  readonly mode = "memory" as const;
  readonly readOnly: boolean = false;
  readonly #records = new Map<CardId, CardRecord>();
  readonly #originals = new Map<CardId, OriginalRecord>();
  readonly #binaries = new Map<CardId, Map<string, Uint8Array>>();

  async listSummaries(): Promise<CardSummary[]> {
    return [...this.#records.values()].map((r) => structuredClone(r.summary));
  }

  async getRecord(id: CardId): Promise<CardRecord | undefined> {
    const r = this.#records.get(id);
    return r && structuredClone(r);
  }

  async getOriginal(id: CardId): Promise<OriginalRecord | undefined> {
    const o = this.#originals.get(id);
    return o && structuredClone(o);
  }

  async getBinaries(id: CardId): Promise<Binaries> {
    return binariesFrom(structuredClone([...(this.#binaries.get(id) ?? new Map<string, Uint8Array>())]));
  }

  async findBySha256(sha256: string): Promise<CardId | undefined> {
    for (const [id, o] of this.#originals) if (o.sha256 === sha256) return id;
    return undefined;
  }

  async putCard(card: StoredCard): Promise<void> {
    // Clone everything before changing anything: a value that can't be stored fails the whole card.
    const { record, original, binaries } = structuredClone(card);
    const id = record.id;
    this.#records.set(id, record);
    this.#originals.set(id, original);
    this.#binaries.set(id, new Map(binaryEntries(binaries)));
  }

  async putRecord(record: CardRecord): Promise<void> {
    this.#records.set(record.id, structuredClone(record));
  }

  async replaceCard(record: CardRecord, binaries: Binaries): Promise<void> {
    const copy = structuredClone({ record, binaries });
    this.#records.set(record.id, copy.record);
    this.#binaries.set(record.id, new Map(binaryEntries(copy.binaries)));
  }

  async remove(ids: CardId[]): Promise<void> {
    for (const id of ids) {
      this.#records.delete(id);
      this.#originals.delete(id);
      this.#binaries.delete(id);
    }
  }

  /** Memory has no quota to report. */
  async usage(): Promise<{ used: number; quota: number } | undefined> {
    return undefined;
  }
}
```

`packages/workspace/src/idb-store.ts` (idb's `openDB` ignores the promise an `upgrade` callback returns, so the migrations run in a chain whose failure aborts the upgrade transaction explicitly; `tx.done` of the upgrade is given a `catch` so an aborted upgrade only rejects `open()`):
```ts
import { openDB, type DBSchema, type IDBPDatabase, type IDBPTransaction } from "idb";
import { CORE_VERSION, type Binaries } from "@ccedit/core";
import { binariesFrom, binaryEntries, type Store } from "./store.ts";
import type { CardId, CardRecord, CardSummary, OriginalRecord, StoredCard } from "./types.ts";

export const DB_NAME = "ccedit";
export const SCHEMA_VERSION = 1;

interface BinaryRow {
  cardId: CardId;
  key: string;
  bytes: Uint8Array;
}

interface MetaRow {
  version: number;
  converter: string;
}

/** Schema version 1 (spec §4.1). */
interface CceditV1 extends DBSchema {
  cards: { key: CardId; value: CardRecord };
  originals: { key: CardId; value: OriginalRecord; indexes: { bySha256: string } };
  binaries: { key: [CardId, string]; value: BinaryRow; indexes: { byCard: CardId } };
  meta: { key: string; value: MetaRow };
}

type WriteTx = IDBPTransaction<CceditV1, ("cards" | "originals" | "binaries")[], "readwrite">;
type UpgradeTx = IDBPTransaction<unknown, string[], "versionchange">;

/** Brings an open database from version `target - 1` to `target`, inside the upgrade transaction. Await only
 * requests of `tx` (any other await lets the transaction commit early). Throwing aborts the whole upgrade, so the
 * database stays at its old version with its old records. */
export type Migration = (db: IDBPDatabase<unknown>, tx: UpgradeTx) => Promise<void>;

const v1: Migration = async (db) => {
  db.createObjectStore("cards");
  const originals = db.createObjectStore("originals");
  originals.createIndex("bySha256", "sha256");
  const binaries = db.createObjectStore("binaries", { keyPath: ["cardId", "key"] });
  binaries.createIndex("byCard", "cardId");
  db.createObjectStore("meta");
};

/** Migrations by the version they produce. A later version adds `2: async (db, tx) => { …copyForward… }`. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = { 1: v1 };

/**
 * Copy every record of store `from` into store `to` (created by the caller), changed by `transform`, and only
 * then clear `from`. Inside an upgrade transaction a failure at any record aborts the upgrade, so nothing is lost.
 */
export async function copyForward(tx: UpgradeTx, from: string, to: string, transform: (value: unknown, key: IDBValidKey) => unknown): Promise<void> {
  const source = tx.objectStore(from);
  const target = tx.objectStore(to);
  const keys = await source.getAllKeys();
  const values = await source.getAll();
  for (let i = 0; i < keys.length; i++) {
    const key = keys[i]!;
    const value = transform(values[i], key);
    if (target.keyPath === null) await target.put(value, key);
    else await target.put(value);
  }
  await source.clear();
}

export class ReadOnlyStoreError extends Error {
  constructor() {
    super("This workspace was saved by a newer version of the editor, so it is open read-only here.");
    this.name = "ReadOnlyStoreError";
  }
}

export class StoreClosedError extends Error {
  constructor() {
    super("A newer version of the editor opened this workspace in another tab; reload to continue.");
    this.name = "StoreClosedError";
  }
}

export interface IdbStoreOptions {
  /** Database name; default "ccedit". */
  name?: string;
  /** Schema version to open; default SCHEMA_VERSION. */
  version?: number;
  /** Migrations table; default MIGRATIONS. */
  migrations?: Readonly<Record<number, Migration>>;
  /** Storage estimate; default navigator.storage.estimate when the browser has it. */
  estimate?: () => Promise<{ usage?: number; quota?: number }>;
}

async function openUpgraded(name: string, version: number, migrations: Readonly<Record<number, Migration>>, blocking: () => void): Promise<IDBPDatabase<CceditV1>> {
  let failure: unknown;
  try {
    return await openDB<CceditV1>(name, version, {
      blocking,
      upgrade(db, oldVersion, newVersion, tx) {
        const raw = db as unknown as IDBPDatabase<unknown>;
        const utx = tx as unknown as UpgradeTx;
        tx.done.catch(() => undefined); // an aborted upgrade rejects open(); this promise must not go unhandled
        const run = async (): Promise<void> => {
          for (let v = oldVersion + 1; v <= (newVersion ?? version); v++) {
            const migrate = migrations[v];
            if (!migrate) throw new Error(`No migration to schema version ${v}.`);
            await migrate(raw, utx);
          }
          await utx.objectStore("meta").put({ version: newVersion ?? version, converter: CORE_VERSION }, "schema");
        };
        run().catch((e: unknown) => {
          failure = e;
          try {
            tx.abort();
          } catch {
            /* already finished */
          }
        });
      },
    });
  } catch (e) {
    throw failure ?? e;
  }
}

/** The IndexedDB Store: database "ccedit", schema version 1, stores cards / originals / binaries / meta (§4.1). */
export class IdbStore implements Store {
  readonly mode = "idb" as const;
  /** True when the database was written by a newer app version: reads work, every write rejects. */
  readonly readOnly: boolean;
  readonly #db: IDBPDatabase<CceditV1>;
  readonly #estimate: (() => Promise<{ usage?: number; quota?: number }>) | undefined;
  /** Set when another tab asked to upgrade the database: the connection is closed and every call rejects. */
  #closed = false;

  private constructor(db: IDBPDatabase<CceditV1>, readOnly: boolean, estimate: IdbStoreOptions["estimate"]) {
    this.#db = db;
    this.readOnly = readOnly;
    this.#estimate = estimate;
  }

  static async open(options: IdbStoreOptions = {}): Promise<IdbStore> {
    const name = options.name ?? DB_NAME;
    const nav = globalThis.navigator as Navigator | undefined;
    const estimate = options.estimate ?? (nav?.storage?.estimate ? () => nav.storage.estimate() : undefined);
    // A newer app version opening the database elsewhere (versionchange): let it upgrade by closing ours.
    const holder: { store?: IdbStore } = {};
    const blocking = (): void => {
      const store = holder.store;
      if (store) store.#shutDown();
    };
    try {
      const db = await openUpgraded(name, options.version ?? SCHEMA_VERSION, options.migrations ?? MIGRATIONS, blocking);
      return (holder.store = new IdbStore(db, false, estimate));
    } catch (e) {
      if (!(e instanceof Error && e.name === "VersionError")) throw e;
      // A newer app upgraded this database: open it as it is, without upgrading, and never write.
      const db = await openDB<CceditV1>(name, undefined, { blocking });
      return (holder.store = new IdbStore(db, true, estimate));
    }
  }

  /** True after another tab's upgrade made this store close its connection. */
  get closed(): boolean {
    return this.#closed;
  }

  #shutDown(): void {
    this.#closed = true;
    this.#db.close();
  }

  close(): void {
    this.#db.close();
  }

  #writable(): void {
    if (this.#closed) throw new StoreClosedError();
    if (this.readOnly) throw new ReadOnlyStoreError();
  }

  async listSummaries(): Promise<CardSummary[]> {
    return (await this.#db.getAll("cards")).map((r) => r.summary);
  }

  async getRecord(id: CardId): Promise<CardRecord | undefined> {
    return this.#db.get("cards", id);
  }

  async getOriginal(id: CardId): Promise<OriginalRecord | undefined> {
    return this.#db.get("originals", id);
  }

  async getBinaries(id: CardId): Promise<Binaries> {
    const rows = await this.#db.getAllFromIndex("binaries", "byCard", id);
    return binariesFrom(rows.map((r) => [r.key, r.bytes]));
  }

  async findBySha256(sha256: string): Promise<CardId | undefined> {
    const key = await this.#db.getKeyFromIndex("originals", "bySha256", sha256);
    return key;
  }

  /** Run `body` in one readwrite transaction over cards, originals and binaries; if it throws, abort so none of it is kept. Await
   * every request inside `body` (a request left unawaited would reject unhandled when the transaction aborts). */
  async #write(body: (tx: WriteTx) => Promise<void>): Promise<void> {
    this.#writable();
    const tx = this.#db.transaction(["cards", "originals", "binaries"], "readwrite");
    const done = tx.done;
    done.catch(() => undefined);
    try {
      await body(tx);
    } catch (e) {
      try {
        tx.abort();
      } catch {
        /* already finished */
      }
      throw e;
    }
    await done;
  }

  async #replaceBinaries(tx: WriteTx, id: CardId, binaries: Binaries): Promise<void> {
    const store = tx.objectStore("binaries");
    for (const key of await store.index("byCard").getAllKeys(id)) await store.delete(key);
    for (const [key, bytes] of binaryEntries(binaries)) await store.put({ cardId: id, key, bytes });
  }

  async putCard(card: StoredCard): Promise<void> {
    const id = card.record.id;
    await this.#write(async (tx) => {
      await tx.objectStore("cards").put(card.record, id);
      await tx.objectStore("originals").put(card.original, id);
      await this.#replaceBinaries(tx, id, card.binaries);
    });
  }

  async putRecord(record: CardRecord): Promise<void> {
    await this.#write(async (tx) => {
      await tx.objectStore("cards").put(record, record.id);
    });
  }

  async replaceCard(record: CardRecord, binaries: Binaries): Promise<void> {
    await this.#write(async (tx) => {
      await tx.objectStore("cards").put(record, record.id);
      await this.#replaceBinaries(tx, record.id, binaries);
    });
  }

  async remove(ids: CardId[]): Promise<void> {
    await this.#write(async (tx) => {
      for (const id of ids) {
        await tx.objectStore("cards").delete(id);
        await tx.objectStore("originals").delete(id);
        const binaries = tx.objectStore("binaries");
        for (const key of await binaries.index("byCard").getAllKeys(id)) await binaries.delete(key);
      }
    });
  }

  async usage(): Promise<{ used: number; quota: number } | undefined> {
    if (!this.#estimate) return undefined;
    try {
      const e = await this.#estimate();
      return e.usage === undefined || e.quota === undefined ? undefined : { used: e.usage, quota: e.quota };
    } catch {
      return undefined;
    }
  }
}
```

`packages/workspace/src/open.ts`:
```ts
import { IdbStore, type IdbStoreOptions } from "./idb-store.ts";
import { MemoryStore } from "./memory-store.ts";
import type { Store } from "./store.ts";

export const PROBE_DB = "ccedit-probe";

/** `promise`, or undefined after `ms`. */
function within<T>(promise: Promise<T>, ms: number): Promise<T | undefined> {
  return new Promise<T | undefined>((resolve, reject) => {
    const timer = globalThis.setTimeout(() => resolve(undefined), ms);
    promise.then(
      (v) => {
        globalThis.clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        globalThis.clearTimeout(timer);
        reject(e);
      },
    );
  });
}

/** Open a throwaway database and write one record; true if the browser lets the page keep data. */
async function probe(name: string): Promise<boolean> {
  const factory = globalThis.indexedDB as IDBFactory | undefined;
  if (!factory) return false;
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(name, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("probe");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB open failed"));
    request.onblocked = () => reject(new Error("IndexedDB open blocked"));
  });
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction("probe", "readwrite");
      tx.objectStore("probe").put(Date.now(), "probe");
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
      tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
    });
  } finally {
    db.close();
  }
  return true;
}

export interface OpenStoreOptions extends IdbStoreOptions {
  /** Name of the probe database; default "ccedit-probe". */
  probeName?: string;
  /** Give up on IndexedDB after this long; default 5000 ms. */
  timeoutMs?: number;
}

/** The IndexedDB store when the probe (open a test database, one write) succeeds; otherwise a MemoryStore. */
export async function openStore(options: OpenStoreOptions = {}): Promise<Store> {
  const ms = options.timeoutMs ?? 5000;
  try {
    if (!(await within(probe(options.probeName ?? PROBE_DB), ms))) return new MemoryStore();
    const store = await within(IdbStore.open(options), ms);
    return store ?? new MemoryStore();
  } catch {
    return new MemoryStore();
  }
}

/**
 * Ask the browser to keep the data (navigator.storage.persist()). Resolves true / false with the answer, or
 * undefined when there is no API or no answer within `timeoutMs` (Firefox leaves the promise pending from file://).
 * Never rejects.
 */
export async function requestPersist(options: { timeoutMs?: number; storage?: Pick<StorageManager, "persist"> } = {}): Promise<boolean | undefined> {
  const nav = globalThis.navigator as Navigator | undefined;
  const storage = options.storage ?? nav?.storage;
  if (!storage || typeof storage.persist !== "function") return undefined;
  try {
    return await within(storage.persist(), options.timeoutMs ?? 2000);
  } catch {
    return undefined;
  }
}
```

`packages/workspace/src/summary.ts`:
```ts
import { isObject, validate, type JsonObject } from "@ccedit/core";
import type { CardRecord, CardSummary } from "./types.ts";

const text = (v: unknown): string => (typeof v === "string" ? v : "");

/** The card-list row of a record: name and creator from the card, pending judgements, validate() error count. */
export function summarize(record: Omit<CardRecord, "summary">, base: Pick<CardSummary, "form" | "hasImage" | "updatedAt">): CardSummary {
  const data: JsonObject = isObject(record.card.data) ? record.card.data : {};
  return {
    id: record.id,
    kind: record.kind,
    name: text(data.name),
    creator: record.kind === "card" ? text(data.creator) : "",
    form: base.form,
    pending: record.upgrade?.pending.length ?? 0,
    errors: validate(record.card, record.kind).filter((d) => d.severity === "error").length,
    updatedAt: base.updatedAt,
    hasImage: base.hasImage,
  };
}
```

`packages/workspace/src/index.ts` (whole file):
```ts
export * from "./types.ts";
export * from "./store.ts";
export { MemoryStore } from "./memory-store.ts";
export { IdbStore, ReadOnlyStoreError, StoreClosedError, copyForward, MIGRATIONS, SCHEMA_VERSION, DB_NAME, type Migration, type IdbStoreOptions } from "./idb-store.ts";
export { openStore, requestPersist, PROBE_DB, type OpenStoreOptions } from "./open.ts";
export { summarize } from "./summary.ts";
```

- [ ] **Step 5: Run, expect PASS**

Run: `pnpm vitest run packages/workspace/test && pnpm typecheck`
Expected: all workspace test files pass (48 tests with Task 0's purity test); typecheck exits 0.

- [ ] **Step 6: Commit**

```bash
git add packages/workspace/package.json pnpm-lock.yaml packages/workspace/src packages/workspace/test
git commit -m "Add workspace stores: memory and IndexedDB, startup probe, summaries"
```

### Task 6: Workspace core — events, undo history, autosave, import, edit/undo/redo

**Goal:** The `Workspace` class with its first half of §3.2: open over a store, events, card list, import (lift, duplicates by sha256, per-file failures, sidecar only when needed), JSON-Patch edits with exact inverses and a 500-step undo stack, throttled autosave with a failed-write path, remove, flush and reload.

**Files:**
- Create: `packages/workspace/src/events.ts`, `packages/workspace/src/history.ts`, `packages/workspace/src/autosave.ts`, `packages/workspace/src/original-ops.ts` (the lift → record helpers; Task 7 adds to it), `packages/workspace/src/workspace.ts`
- Modify: `packages/workspace/src/index.ts` (whole file below)
- Test: `packages/workspace/test/events.test.ts`, `packages/workspace/test/history.test.ts`, `packages/workspace/test/autosave.test.ts`, `packages/workspace/test/flaky-store.ts` (helper), `packages/workspace/test/workspace.test.ts`, `packages/workspace/test/workspace-idb.test.ts`

**Acceptance Criteria:**
- [ ] `importFiles` lifts each file with core `liftFile`; a file whose sha256 is already stored (also earlier in the same batch) goes to `duplicates` with the existing id; a `ReadError` (or any other throw, reported as "The upgrade failed: …") or a store refusal goes to `failed` with a reason; the other files continue
- [ ] Each imported card is one `putCard` (record + original with exact bytes, `converter = CORE_VERSION`, `importedAt` + binaries); the sidecar exists iff the report has a change whose kind is not `info` (so a V4 card with no changes has none), with `pending` = the judgement ids in report order and `decisions = {}`
- [ ] `edit` applies the ops to the working copy, computing the inverse from the document before each op; a bad op throws `PatchError` and changes nothing; `undo`/`redo` replay inverse/ops; a new edit clears redo; at most 500 steps are kept
- [ ] Autosave writes a card at most once per `autosaveMs` (default 400) with the latest state and a recomputed summary (pending count, `validate()` errors); `flush()` writes at once; `saveState` events go `pending` → `saved`
- [ ] A failed write sets the save state to `failed`, keeps the edited card in memory, and is retried by the next edit or `flush()`
- [ ] `remove` deletes record, original and binaries and drops the working copy; `summaries()` shows working copies' summaries over stored ones, sorted by name then id
- [ ] `binaries(id)` and `usage()` pass through to the store; `saveState(id)` is synchronous and `"saved"` for a card with nothing pending (or unknown)
- [ ] `reload()` drops every working copy and its undo/redo history WITHOUT writing them (pending autosaves cancelled), so the next `card()` reads the store; emits `listChanged` and `cardChanged` for each card that was open (for a tab that takes over the lock)
- [ ] `Workspace.readOnly` mirrors `store.readOnly`; on a read-only workspace `importFiles`, `edit`, `undo`, `redo` and `remove` reject with `ReadOnlyWorkspaceError` (message: the workspace was saved by a newer version, nothing can be changed here) while reads keep working
- [ ] `Workspace.open()` without a store uses `openStore()` (IndexedDB with the setup's fake-indexeddb; memory under `vi.stubGlobal("indexedDB", undefined)`)

**Verify:** `pnpm vitest run packages/workspace/test && pnpm typecheck` → all pass, exit 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

`packages/workspace/test/events.test.ts`:
```ts
import { expect, test, vi } from "vitest";
import { Emitter } from "../src/events.ts";

test("listeners get events until they unsubscribe; one that throws doesn't stop the others", () => {
  const e = new Emitter<number>();
  const got: number[] = [];
  const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
  e.on(() => {
    throw new Error("boom");
  });
  const off = e.on((n) => got.push(n));
  e.emit(1);
  off();
  e.emit(2);
  expect(got).toEqual([1]);
  expect(spy).toHaveBeenCalledTimes(2);
  spy.mockRestore();
});
```

`packages/workspace/test/history.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { applyPatch, PatchError, type JsonObject, type PatchOp } from "@ccedit/core";
import { History, applyWithInverse, withDecisionStates, type HistoryEntry } from "../src/history.ts";
import type { UpgradeSidecar } from "../src/types.ts";

const doc: JsonObject = { a: 1, list: ["x", "y"], obj: { k: "v" } };

describe("applyWithInverse", () => {
  test.each<[string, PatchOp[]]>([
    ["add a new key", [{ op: "add", path: "/b", value: 2 }]],
    ["add over an existing key", [{ op: "add", path: "/a", value: 9 }]],
    ["replace a key", [{ op: "replace", path: "/obj/k", value: "w" }]],
    ["remove a key", [{ op: "remove", path: "/obj/k" }]],
    ["remove a missing key (no-op)", [{ op: "remove", path: "/nope" }]],
    ["insert into an array", [{ op: "add", path: "/list/1", value: "z" }]],
    ["append with -", [{ op: "add", path: "/list/-", value: "z" }]],
    ["replace an array item", [{ op: "replace", path: "/list/0", value: "q" }]],
    ["remove an array item", [{ op: "remove", path: "/list/0" }]],
    ["several ops on the same place", [{ op: "add", path: "/list/-", value: "z" }, { op: "remove", path: "/list/0" }, { op: "add", path: "/obj/n", value: { deep: [1] } }, { op: "replace", path: "/obj/n/deep/0", value: 2 }]],
  ])("%s: the inverse restores the document", (_name, ops) => {
    const { doc: after, inverse } = applyWithInverse(doc, ops);
    expect(after).toEqual(applyPatch(doc, ops));
    expect(applyPatch(after, inverse)).toEqual(doc);
  });

  test("a bad op throws and leaves the input alone", () => {
    const before = structuredClone(doc);
    expect(() => applyWithInverse(doc, [{ op: "add", path: "/b", value: 1 }, { op: "replace", path: "/missing/x", value: 1 }])).toThrow(PatchError);
    expect(doc).toEqual(before);
  });
});

describe("History", () => {
  const entry = (label: string): HistoryEntry => ({ ops: [], inverse: [], label, decisions: [] });

  test("undo, redo, and a new edit drops the redo stack", () => {
    const h = new History();
    expect(h.canUndo).toBe(false);
    h.push(entry("1"));
    h.push(entry("2"));
    expect(h.undo()?.label).toBe("2");
    expect(h.canRedo).toBe(true);
    expect(h.redo()?.label).toBe("2");
    h.undo();
    h.push(entry("3"));
    expect(h.canRedo).toBe(false);
    expect(h.undo()?.label).toBe("3");
    expect(h.undo()?.label).toBe("1");
    expect(h.undo()).toBeUndefined();
  });

  test("keeps at most the cap, dropping the oldest", () => {
    const h = new History(3);
    for (const l of ["1", "2", "3", "4"]) h.push(entry(l));
    expect(h.size).toBe(3);
    expect([h.undo()?.label, h.undo()?.label, h.undo()?.label, h.undo()]).toEqual(["4", "3", "2", undefined]);
  });
});

test("withDecisionStates puts pending and decisions back in report order", () => {
  const change = (id: string) => ({ id, step: "s", kind: "judgement" as const, path: `/${id}`, before: undefined, after: 1, specRef: "", message: "" });
  const sidecar: UpgradeSidecar = { report: { form: "v3", specVersion: [3, 0], changes: [change("a"), change("b")] }, pending: ["b"], decisions: { a: { kind: "reject" } } };
  const steps = [{ changeId: "a", before: { pending: true, decision: undefined }, after: { pending: false, decision: { kind: "reject" as const } } }];
  const undone = withDecisionStates(sidecar, steps, "before");
  expect(undone).toEqual({ report: sidecar.report, pending: ["a", "b"], decisions: {} });
  expect(withDecisionStates(undone, steps, "after")).toEqual(sidecar);
});
```

`packages/workspace/test/autosave.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { Autosave, type Timers } from "../src/autosave.ts";
import type { SaveState } from "../src/types.ts";

/** Timers that run only when the test says so. */
function fakeTimers() {
  let now = 0;
  const due = new Map<number, { at: number; fn: () => void }>();
  let next = 1;
  const timers: Timers = {
    setTimeout(fn, ms) {
      const id = next++;
      due.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout(handle) {
      due.delete(handle as number);
    },
  };
  const advance = async (ms: number) => {
    now += ms;
    for (const [id, t] of [...due].sort((a, b) => a[1].at - b[1].at)) {
      if (t.at > now) continue;
      due.delete(id);
      t.fn();
      await Promise.resolve();
      await Promise.resolve();
    }
  };
  return { timers, advance, pending: () => due.size };
}

function setup(write: (id: string) => Promise<void>) {
  const t = fakeTimers();
  const states: [string, SaveState][] = [];
  const saver = new Autosave(write, (id, s) => states.push([id, s]), { delayMs: 400, timers: t.timers });
  return { ...t, states, saver };
}

describe("Autosave", () => {
  test("writes at most once per delay, with the latest state", async () => {
    const writes: string[] = [];
    const { saver, advance, states } = setup(async (id) => {
      writes.push(id);
    });
    saver.schedule("a");
    saver.schedule("a");
    await advance(399);
    expect(writes).toEqual([]);
    expect(saver.state("a")).toBe("pending");
    saver.schedule("a");
    await advance(1);
    expect(writes).toEqual(["a"]);
    expect(saver.state("a")).toBe("saved");
    expect(states).toEqual([["a", "pending"], ["a", "saved"]]);
  });

  test("a change during a write is written after it", async () => {
    let release!: () => void;
    const writes: number[] = [];
    let n = 0;
    const { saver, advance } = setup(() => {
      writes.push(++n);
      return n === 1 ? new Promise<void>((r) => (release = r)) : Promise.resolve();
    });
    saver.schedule("a");
    await advance(400);
    saver.schedule("a");
    release();
    await Promise.resolve();
    await Promise.resolve();
    expect(saver.state("a")).toBe("pending");
    await advance(400);
    expect(writes).toEqual([1, 2]);
    expect(saver.state("a")).toBe("saved");
  });

  test("flush writes now and cancels the timer", async () => {
    const writes: string[] = [];
    const { saver, pending } = setup(async (id) => {
      writes.push(id);
    });
    saver.schedule("a");
    saver.schedule("b");
    await saver.flush();
    expect(writes.sort()).toEqual(["a", "b"]);
    expect(pending()).toBe(0);
    await saver.flush();
    expect(writes).toHaveLength(2);
  });

  test("a failed write is 'failed' and retried on the next change or flush", async () => {
    let fail = true;
    const writes: number[] = [];
    const { saver, advance } = setup(async () => {
      writes.push(1);
      if (fail) throw new Error("quota");
    });
    saver.schedule("a");
    await advance(400);
    expect(saver.state("a")).toBe("failed");
    await advance(10_000);
    expect(writes).toHaveLength(1);
    saver.schedule("a");
    expect(saver.state("a")).toBe("pending");
    await advance(400);
    expect(saver.state("a")).toBe("failed");
    fail = false;
    await saver.flush();
    expect(saver.state("a")).toBe("saved");
    expect(writes).toHaveLength(3);
  });

  test("forget drops a card's pending write", async () => {
    const writes: string[] = [];
    const { saver, advance } = setup(async (id) => {
      writes.push(id);
    });
    saver.schedule("a");
    saver.forget("a");
    await advance(400);
    expect(writes).toEqual([]);
    expect(saver.state("a")).toBe("saved");
  });
});
```

`packages/workspace/test/flaky-store.ts`:
```ts
import type { Binaries } from "@ccedit/core";
import { MemoryStore } from "../src/memory-store.ts";
import type { CardRecord, StoredCard } from "../src/types.ts";

/** A MemoryStore whose writes fail while `failing` is true (quota, disk errors). */
export class FlakyStore extends MemoryStore {
  failing = false;
  /** Set to make the store (and so the workspace over it) read-only. */
  override readOnly = false;
  putRecords = 0;

  #check(): void {
    if (this.failing) throw new DOMException("The quota has been exceeded.", "QuotaExceededError");
  }

  override async putCard(card: StoredCard): Promise<void> {
    this.#check();
    return super.putCard(card);
  }

  override async putRecord(record: CardRecord): Promise<void> {
    this.putRecords++;
    this.#check();
    return super.putRecord(record);
  }

  override async replaceCard(record: CardRecord, binaries: Binaries): Promise<void> {
    this.#check();
    return super.replaceCard(record, binaries);
  }
}
```

`packages/workspace/test/workspace.test.ts`:
```ts
import { describe, expect, test, vi } from "vitest";
import { PatchError, pointer, writeV4, liftJson, type JsonObject } from "@ccedit/core";
import { ReadOnlyWorkspaceError, Workspace, type WorkspaceEvent } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { FlakyStore } from "./flaky-store.ts";
import { cardChunk, jsonFile, makePng, v3Card, v3Lorebook } from "./fixtures.ts";

const NAME = pointer("data", "name");
const nameOf = (card: JsonObject | undefined): unknown => (card?.data as JsonObject | undefined)?.name;

async function setup(store = new MemoryStore()) {
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-22T12:00:00.000Z", autosaveMs: 400 });
  const events: WorkspaceEvent[] = [];
  ws.on((e) => events.push(e));
  return { ws, store, events };
}

describe("open", () => {
  test("without a store and without IndexedDB it runs in memory", async () => {
    vi.stubGlobal("indexedDB", undefined);
    try {
      const ws = await Workspace.open();
      expect(ws.mode).toBe("memory");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  test("binaries, usage and saveState pass through", async () => {
    class Quota extends MemoryStore {
      override async usage() {
        return { used: 7, quota: 70 };
      }
    }
    const { ws } = await setup(new Quota());
    expect(await ws.usage()).toEqual({ used: 7, quota: 70 });
    expect(await (await setup()).ws.usage()).toBeUndefined();
    expect(ws.saveState("nope")).toBe("saved");
    expect(await ws.binaries("nope")).toEqual({ assets: {} });
  });
});

describe("importFiles", () => {
  test("a V3 card becomes a V4 record with its original and an upgrade sidecar", async () => {
    const { ws, events } = await setup();
    const file = jsonFile("kaylee.json", v3Card());
    const result = await ws.importFiles([file]);
    expect(result).toEqual({ imported: ["id-1"], duplicates: [], failed: [] });
    const record = await ws.card("id-1");
    expect(record?.card.spec).toBe("chara_card_v4");
    expect(record?.kind).toBe("card");
    expect(record?.upgrade?.pending).toEqual(["tags-rating:/data/rating"]);
    expect(record?.summary).toMatchObject({ id: "id-1", name: "Kaylee", creator: "sam", form: "v3", pending: 1, errors: 0, hasImage: false });
    const original = await ws.original("id-1");
    expect(original).toMatchObject({ fileName: "kaylee.json", container: "json", form: "v3", converter: "0.1.0", importedAt: "2026-11-22T12:00:00.000Z" });
    expect(original!.bytes).toEqual(file.bytes);
    expect(events).toContainEqual({ type: "listChanged" });
    expect((await ws.summaries()).map((s) => s.id)).toEqual(["id-1"]);
  });

  test("a V4 card with no changes gets no sidecar", async () => {
    const { ws } = await setup();
    const v4 = writeV4(liftJson(v3Card()).doc, { assets: {} }, "json").bytes;
    await ws.importFiles([{ name: "kaylee.v4.json", bytes: v4 }]);
    const record = await ws.card("id-1");
    expect(record?.upgrade).toBeUndefined();
    expect(record?.summary.form).toBe("v4");
  });

  test("a PNG card keeps its picture; a lorebook is a lorebook", async () => {
    const { ws } = await setup();
    const png = makePng([cardChunk("ccv3", v3Card())]);
    await ws.importFiles([{ name: "k.png", bytes: png }, jsonFile("world.json", v3Lorebook())]);
    expect((await ws.card("id-1"))?.summary.hasImage).toBe(true);
    expect((await ws.binaries("id-1")).image).toBeInstanceOf(Uint8Array);
    expect((await ws.original("id-1"))?.container).toBe("png");
    expect((await ws.card("id-2"))?.kind).toBe("lorebook");
    expect((await ws.card("id-2"))?.summary.name).toBe("World");
  });

  test("a file already in the workspace is a duplicate, also within one batch", async () => {
    const { ws } = await setup();
    const file = jsonFile("kaylee.json", v3Card());
    await ws.importFiles([file]);
    const result = await ws.importFiles([{ ...file, name: "copy.json" }, jsonFile("other.json", v3Card({ name: "Other" })), { ...file, name: "again.json" }]);
    expect(result.imported).toEqual(["id-2"]);
    expect(result.duplicates).toEqual([{ fileName: "copy.json", existing: "id-1" }, { fileName: "again.json", existing: "id-1" }]);
  });

  test("a file that can't be read fails alone, with the reason", async () => {
    const { ws } = await setup();
    const result = await ws.importFiles([
      { name: "broken.json", bytes: new TextEncoder().encode("{ not json") },
      jsonFile("good.json", v3Card()),
      { name: "noise.png", bytes: new Uint8Array([137, 80, 78, 71, 1, 2, 3]) },
    ]);
    expect(result.imported).toEqual(["id-1"]);
    expect(result.failed.map((f) => f.fileName)).toEqual(["broken.json", "noise.png"]);
    for (const f of result.failed) expect(f.reason.length).toBeGreaterThan(0);
  });

  test("a store that refuses the write fails that file only", async () => {
    const store = new FlakyStore();
    const { ws } = await setup(store);
    store.failing = true;
    const result = await ws.importFiles([jsonFile("a.json", v3Card())]);
    expect(result.imported).toEqual([]);
    expect(result.failed[0]?.reason).toMatch(/couldn't store/);
  });
});

describe("edit, undo, redo", () => {
  test("an edit changes the working copy and can be undone and redone", async () => {
    const { ws, events } = await setup();
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    const before = (await ws.card("id-1"))!.card;
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("Kay");
    expect(events).toContainEqual({ type: "cardChanged", id: "id-1" });
    expect(ws.canUndo("id-1")).toBe(true);
    expect(await ws.undo("id-1")).toBe(true);
    expect((await ws.card("id-1"))?.card).toEqual(before);
    expect(ws.canRedo("id-1")).toBe(true);
    expect(await ws.redo("id-1")).toBe(true);
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("Kay");
    expect(await ws.redo("id-1")).toBe(false);
  });

  test("a new edit drops the redo stack; undo stops at the cap of 500", async () => {
    const { ws } = await setup();
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    for (let i = 0; i < 501; i++) await ws.edit("id-1", [{ op: "replace", path: NAME, value: `n${i}` }], "Rename");
    await ws.undo("id-1");
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "x" }], "Rename");
    expect(ws.canRedo("id-1")).toBe(false);
    let undone = 0;
    while (await ws.undo("id-1")) undone++;
    expect(undone).toBe(500);
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("n0");
  });

  test("a bad op throws and changes nothing", async () => {
    const { ws } = await setup();
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    const before = (await ws.card("id-1"))!.card;
    await expect(ws.edit("id-1", [{ op: "replace", path: "/data/nope/deeper", value: 1 }], "Bad")).rejects.toThrow(PatchError);
    expect((await ws.card("id-1"))!.card).toBe(before);
    expect(ws.canUndo("id-1")).toBe(false);
  });

  test("unknown cards", async () => {
    const { ws } = await setup();
    expect(await ws.card("nope")).toBeUndefined();
    await expect(ws.edit("nope", [], "x")).rejects.toThrow(/no card/);
    expect(await ws.undo("nope")).toBe(false);
    expect(ws.canUndo("nope")).toBe(false);
  });
});

describe("autosave", () => {
  test("flush writes the record with a fresh summary", async () => {
    const { ws, store, events } = await setup();
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: 5 }], "Break the name");
    expect(ws.saveState("id-1")).toBe("pending");
    await ws.flush();
    expect(ws.saveState("id-1")).toBe("saved");
    const stored = await store.getRecord("id-1");
    expect(nameOf(stored?.card)).toBe(5);
    expect(stored?.summary.errors).toBeGreaterThan(0);
    expect((await ws.summaries())[0]?.errors).toBeGreaterThan(0);
    expect(events).toContainEqual({ type: "saveState", id: "id-1", state: "pending" });
    expect(events).toContainEqual({ type: "saveState", id: "id-1", state: "saved" });
  });

  test("a failed write keeps the card in memory as 'failed' and is retried", async () => {
    const store = new FlakyStore();
    const { ws } = await setup(store);
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    store.failing = true;
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
    await ws.flush();
    expect(ws.saveState("id-1")).toBe("failed");
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("Kay");
    expect(nameOf((await store.getRecord("id-1"))?.card)).toBe("Kaylee");
    store.failing = false;
    await ws.flush();
    expect(ws.saveState("id-1")).toBe("saved");
    expect(nameOf((await store.getRecord("id-1"))?.card)).toBe("Kay");
  });
});

describe("read-only", () => {
  test("a read-only store makes a read-only workspace: reads work, changes reject", async () => {
    const store = new FlakyStore();
    const { ws } = await setup(store);
    await ws.importFiles([jsonFile("k.json", v3Card())]);
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
    expect(ws.readOnly).toBe(false);
    store.readOnly = true;
    expect(ws.readOnly).toBe(true);
    await expect(ws.importFiles([jsonFile("b.json", v3Card({ name: "B" }))])).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    await expect(ws.edit("id-1", [{ op: "replace", path: NAME, value: "X" }], "Rename")).rejects.toThrow(/read-only/);
    await expect(ws.undo("id-1")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    await expect(ws.remove(["id-1"])).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    expect(nameOf((await ws.card("id-1"))?.card)).toBe("Kay");
    expect((await ws.summaries()).map((s) => s.id)).toEqual(["id-1"]);
  });
});

test("reload drops stale working copies and history without writing them", async () => {
  const store = new MemoryStore();
  const a = await setup(store);
  await a.ws.importFiles([jsonFile("k.json", v3Card())]);
  const b = await Workspace.open({ store });
  const bEvents: WorkspaceEvent[] = [];
  b.on((e) => bEvents.push(e));
  await b.edit("id-1", [{ op: "replace", path: NAME, value: "Stale" }], "Rename"); // B's copy, never saved
  await a.ws.edit("id-1", [{ op: "replace", path: NAME, value: "From A" }], "Rename");
  await a.ws.flush();
  await b.reload();
  expect(nameOf((await b.card("id-1"))?.card)).toBe("From A");
  expect(b.canUndo("id-1")).toBe(false);
  expect(b.saveState("id-1")).toBe("saved");
  await b.flush();
  expect(nameOf((await store.getRecord("id-1"))?.card)).toBe("From A");
  expect(bEvents).toContainEqual({ type: "listChanged" });
  expect(bEvents).toContainEqual({ type: "cardChanged", id: "id-1" });
});

test("remove deletes the workspace copies only", async () => {
  const { ws, store } = await setup();
  await ws.importFiles([jsonFile("a.json", v3Card()), jsonFile("b.json", v3Card({ name: "B" }))]);
  await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
  await ws.remove(["id-1"]);
  await ws.flush();
  expect(await ws.card("id-1")).toBeUndefined();
  expect(await store.getOriginal("id-1")).toBeUndefined();
  expect((await ws.summaries()).map((s) => s.id)).toEqual(["id-2"]);
});
```

`packages/workspace/test/workspace-idb.test.ts` (a whole session over `IdbStore`, reopened):
```ts
import { expect, test } from "vitest";
import { pointer, type JsonObject } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { IdbStore, SCHEMA_VERSION } from "../src/idb-store.ts";
import { openDB } from "idb";
import { cardChunk, makePng, v3Card } from "./fixtures.ts";

test("over IndexedDB: import, edit, flush, and a new session sees the edit", async () => {
  const name = "ccedit-ws-idb";
  const first = await IdbStore.open({ name });
  const ws = await Workspace.open({ store: first });
  expect(ws.mode).toBe("idb");
  const png = makePng([cardChunk("ccv3", v3Card())]);
  const { imported } = await ws.importFiles([{ name: "k.png", bytes: png }]);
  const id = imported[0]!;
  await ws.edit(id, [{ op: "replace", path: pointer("data", "name"), value: "Kay" }], "Rename");
  await ws.flush();
  first.close();

  const again = await Workspace.open({ store: await IdbStore.open({ name }) });
  expect(((await again.card(id))!.card.data as JsonObject).name).toBe("Kay");
  expect((await again.original(id))!.bytes).toEqual(png);
  expect((await again.binaries(id)).image).toBeInstanceOf(Uint8Array);
  expect((await again.summaries()).map((s) => s.name)).toEqual(["Kay"]);
});

test("a database from a newer version gives a read-only workspace", async () => {
  const name = "ccedit-ws-newer";
  const oldStore = await IdbStore.open({ name });
  const old = await Workspace.open({ store: oldStore });
  const { imported } = await old.importFiles([{ name: "k.png", bytes: makePng([cardChunk("ccv3", v3Card())]) }]);
  oldStore.close(); // an open connection would block the newer version's upgrade
  const newer = await openDB(name, SCHEMA_VERSION + 1, { upgrade(db) { db.createObjectStore("future"); } });
  newer.close();
  const ws = await Workspace.open({ store: await IdbStore.open({ name }) });
  expect(ws.readOnly).toBe(true);
  expect((await ws.card(imported[0]!))?.summary.name).toBe("Kaylee");
  await expect(ws.edit(imported[0]!, [{ op: "replace", path: "/data/name", value: "X" }], "Rename")).rejects.toThrow(/read-only/);
});

test("Workspace.open() without a store uses IndexedDB when the probe passes", async () => {
  const ws = await Workspace.open();
  expect(ws.mode).toBe("idb");
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run packages/workspace/test`
Expected: the six new files fail to load `../src/events.ts`, `../src/history.ts`, `../src/autosave.ts`, `../src/workspace.ts`; Task 5's files still pass.

- [ ] **Step 3: Implement**

`packages/workspace/src/events.ts`:
```ts
/** A tiny typed event emitter. A listener that throws is reported to the console and does not stop the others. */
export class Emitter<E> {
  readonly #listeners = new Set<(e: E) => void>();

  on(listener: (e: E) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  emit(event: E): void {
    for (const listener of [...this.#listeners]) {
      try {
        listener(event);
      } catch (e) {
        console.error("A workspace event listener threw:", e);
      }
    }
  }
}
```

`packages/workspace/src/history.ts` (`withDecisionStates` is used from Task 7 on, when review decisions become undo steps; in this task every entry has `decisions: []`):
```ts
import { applyPatch, getAt, isObject, parsePointer, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import type { Decision, UpgradeSidecar } from "./types.ts";

/** One change's review state: whether it is pending and the decision recorded for it. */
export interface DecisionState {
  pending: boolean;
  decision: Decision | undefined;
}

/** A review decision an edit made, so undo and redo can put the sidecar back too. */
export interface DecisionStep {
  changeId: string;
  before: DecisionState;
  after: DecisionState;
}

export interface HistoryEntry {
  ops: PatchOp[];
  inverse: PatchOp[];
  label: string;
  decisions: DecisionStep[];
}

export const HISTORY_CAP = 500;

/** The op that undoes `op` on `doc` (the document before `op`), or undefined when `op` changes nothing. */
function inverseOf(doc: Json, op: PatchOp): PatchOp | undefined {
  const segs = parsePointer(op.path);
  const last = segs.pop()!;
  const parentPath = pointer(...segs);
  const parent = getAt(doc, parentPath);
  if (Array.isArray(parent)) {
    if (op.op === "add") return { op: "remove", path: pointer(...segs, last === "-" ? parent.length : Number(last)) };
    const index = Number(last);
    if (op.op === "replace") return { op: "replace", path: op.path, value: parent[index]! };
    return index < parent.length ? { op: "add", path: op.path, value: parent[index]! } : undefined;
  }
  const had = isObject(parent) && Object.hasOwn(parent, last);
  if (op.op === "remove") return had ? { op: "add", path: op.path, value: (parent as JsonObject)[last]! } : undefined;
  return had ? { op: "add", path: op.path, value: (parent as JsonObject)[last]! } : { op: "remove", path: op.path };
}

/** Apply `ops` to `doc` and compute the ops that undo them. Throws PatchError (and changes nothing) on a bad op. */
export function applyWithInverse<T extends Json>(doc: T, ops: readonly PatchOp[]): { doc: T; inverse: PatchOp[] } {
  let cur = doc;
  const inverse: PatchOp[] = [];
  for (const op of ops) {
    const inv = inverseOf(cur, op);
    cur = applyPatch(cur, [op]);
    if (inv) inverse.unshift(inv);
  }
  return { doc: cur, inverse };
}

/** Undo and redo stacks of one card. Session memory only. */
export class History {
  readonly #undo: HistoryEntry[] = [];
  readonly #redo: HistoryEntry[] = [];
  readonly #cap: number;

  constructor(cap = HISTORY_CAP) {
    this.#cap = cap;
  }

  /** Record a new edit; drops the redo stack and, past the cap, the oldest entry. */
  push(entry: HistoryEntry): void {
    this.#undo.push(entry);
    if (this.#undo.length > this.#cap) this.#undo.shift();
    this.#redo.length = 0;
  }

  /** The entry to undo (moved to the redo stack), or undefined. */
  undo(): HistoryEntry | undefined {
    const e = this.#undo.pop();
    if (e) this.#redo.push(e);
    return e;
  }

  /** The entry to redo (moved back to the undo stack), or undefined. */
  redo(): HistoryEntry | undefined {
    const e = this.#redo.pop();
    if (e) this.#undo.push(e);
    return e;
  }

  get canUndo(): boolean {
    return this.#undo.length > 0;
  }

  get canRedo(): boolean {
    return this.#redo.length > 0;
  }

  get size(): number {
    return this.#undo.length;
  }

  clear(): void {
    this.#undo.length = 0;
    this.#redo.length = 0;
  }
}

/** The sidecar with each step's `before` (undo, applied last step first) or `after` (redo) state put back. */
export function withDecisionStates(sidecar: UpgradeSidecar, steps: readonly DecisionStep[], side: "before" | "after"): UpgradeSidecar {
  const pending = new Set(sidecar.pending);
  const decisions = { ...sidecar.decisions };
  for (const step of side === "before" ? [...steps].reverse() : steps) {
    const state = step[side];
    if (state.pending) pending.add(step.changeId);
    else pending.delete(step.changeId);
    if (state.decision) decisions[step.changeId] = state.decision;
    else delete decisions[step.changeId];
  }
  return { report: sidecar.report, pending: sidecar.report.changes.filter((c) => pending.has(c.id)).map((c) => c.id), decisions };
}
```

`packages/workspace/src/autosave.ts`:
```ts
import type { CardId, SaveState } from "./types.ts";

export interface Timers {
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(handle: unknown): void;
}

export const defaultTimers: Timers = {
  setTimeout: (fn, ms) => globalThis.setTimeout(fn, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof globalThis.setTimeout>),
};

interface Slot {
  state: SaveState;
  dirty: boolean;
  timer?: unknown;
  writing?: Promise<void> | undefined;
}

/**
 * Writes each card at most once every `delayMs`: the first change after a write starts a timer, later changes ride
 * along, and the write takes the latest state. A failed write leaves the card dirty with state "failed"; the next
 * schedule() or flush() tries again.
 */
export class Autosave {
  readonly #slots = new Map<CardId, Slot>();
  readonly #write: (id: CardId) => Promise<void>;
  readonly #onState: (id: CardId, state: SaveState) => void;
  readonly #delayMs: number;
  readonly #timers: Timers;

  constructor(write: (id: CardId) => Promise<void>, onState: (id: CardId, state: SaveState) => void, options: { delayMs?: number; timers?: Timers } = {}) {
    this.#write = write;
    this.#onState = onState;
    this.#delayMs = options.delayMs ?? 400;
    this.#timers = options.timers ?? defaultTimers;
  }

  state(id: CardId): SaveState {
    return this.#slots.get(id)?.state ?? "saved";
  }

  #slot(id: CardId): Slot {
    let slot = this.#slots.get(id);
    if (!slot) {
      slot = { state: "saved", dirty: false };
      this.#slots.set(id, slot);
    }
    return slot;
  }

  #set(id: CardId, slot: Slot, state: SaveState): void {
    if (slot.state === state) return;
    slot.state = state;
    this.#onState(id, state);
  }

  /** The card changed: write it within delayMs. */
  schedule(id: CardId): void {
    const slot = this.#slot(id);
    slot.dirty = true;
    this.#set(id, slot, "pending");
    this.#arm(id, slot);
  }

  #arm(id: CardId, slot: Slot): void {
    if (slot.timer !== undefined || slot.writing) return;
    slot.timer = this.#timers.setTimeout(() => {
      slot.timer = undefined;
      void this.#run(id, slot);
    }, this.#delayMs);
  }

  #run(id: CardId, slot: Slot): Promise<void> {
    if (slot.writing) return slot.writing;
    if (!slot.dirty) return Promise.resolve();
    slot.dirty = false;
    const current = (): boolean => this.#slots.get(id) === slot;
    slot.writing = this.#write(id).then(
      () => {
        slot.writing = undefined;
        if (!current()) return;
        if (slot.dirty) this.#arm(id, slot);
        else this.#set(id, slot, "saved");
      },
      () => {
        slot.writing = undefined;
        slot.dirty = true;
        if (current()) this.#set(id, slot, "failed");
      },
    );
    return slot.writing;
  }

  /** Write now whatever is waiting (all cards, or the given one). Resolves when done; a failure shows in state(). */
  async flush(id?: CardId): Promise<void> {
    const ids = id === undefined ? [...this.#slots.keys()] : [id];
    await Promise.all(ids.map(async (k) => {
      const slot = this.#slots.get(k);
      if (!slot) return;
      if (slot.timer !== undefined) {
        this.#timers.clearTimeout(slot.timer);
        slot.timer = undefined;
      }
      if (slot.writing) await slot.writing;
      if (slot.timer !== undefined) {
        this.#timers.clearTimeout(slot.timer);
        slot.timer = undefined;
      }
      await this.#run(k, slot);
    }));
  }

  /** Forget a card (removed, or replaced by a write that already happened). Its state becomes "saved". */
  forget(id: CardId): void {
    const slot = this.#slots.get(id);
    if (!slot) return;
    if (slot.timer !== undefined) this.#timers.clearTimeout(slot.timer);
    this.#slots.delete(id);
    if (slot.state !== "saved") this.#onState(id, "saved");
  }
}
```

`packages/workspace/src/original-ops.ts`:
```ts
import { CORE_VERSION, liftFile, type Binaries, type LiftedFile } from "@ccedit/core";
import { summarize } from "./summary.ts";
import type { CardId, CardRecord, OriginalRecord, UpgradeSidecar } from "./types.ts";

/** A sidecar only while the import has something to say: any change other than info (main §4.2). */
export function sidecarOf(lifted: LiftedFile): UpgradeSidecar | undefined {
  const { report } = lifted;
  if (!report.changes.some((c) => c.kind !== "info")) return undefined;
  return { report, pending: report.changes.filter((c) => c.kind === "judgement").map((c) => c.id), decisions: {} };
}

/** The OriginalRecord of an imported file: its exact bytes and what the lift found. */
export function originalOf(lifted: LiftedFile, bytes: Uint8Array, importedAt: string): OriginalRecord {
  return {
    fileName: lifted.source.fileName,
    sha256: lifted.source.sha256,
    bytes,
    container: lifted.source.container,
    form: lifted.report.form,
    specVersion: lifted.report.specVersion,
    payloads: lifted.source.payloads,
    converter: CORE_VERSION,
    importedAt,
  };
}

/** The card record and binaries of a lift, under `id`. */
export function recordOf(id: CardId, lifted: LiftedFile, updatedAt: string): { record: CardRecord; binaries: Binaries } {
  const upgrade = sidecarOf(lifted);
  const base = { id, kind: lifted.kind, card: lifted.doc, ...(upgrade ? { upgrade } : {}) };
  const summary = summarize(base, { form: lifted.report.form, hasImage: lifted.binaries.image !== undefined, updatedAt });
  return { record: { ...base, summary }, binaries: lifted.binaries };
}

/** Lift a stored original again with the running core. Throws ReadError like an import would. */
export function liftOriginal(original: OriginalRecord): LiftedFile {
  return liftFile(original.bytes, original.fileName);
}
```

`packages/workspace/src/workspace.ts`:
```ts
import { applyPatch, liftFile, ReadError, type Binaries, type JsonObject, type PatchOp } from "@ccedit/core";
import { Autosave } from "./autosave.ts";
import { Emitter } from "./events.ts";
import { History, applyWithInverse, withDecisionStates, type HistoryEntry } from "./history.ts";
import { openStore } from "./open.ts";
import { originalOf, recordOf } from "./original-ops.ts";
import type { Store } from "./store.ts";
import { summarize } from "./summary.ts";
import type { CardId, CardRecord, CardSummary, OriginalRecord, SaveState, StorageMode, UpgradeSidecar } from "./types.ts";

export interface ImportResult {
  imported: CardId[];
  duplicates: { fileName: string; existing: CardId }[];
  failed: { fileName: string; reason: string }[];
}

export interface ExportResult {
  files: { name: string; bytes: Uint8Array }[];
  failed: { id: CardId; name: string; reason: string }[];
}

export type WorkspaceEvent =
  | { type: "listChanged" }
  | { type: "cardChanged"; id: CardId }
  | { type: "saveState"; id: CardId; state: SaveState }
  | { type: "storageMode"; mode: StorageMode };

export interface WorkspaceOptions {
  store?: Store;
  now?: () => string;
  uuid?: () => string;
  autosaveMs?: number;
}

/** A card open in this session: the working copy and its undo history. */
interface Working {
  record: CardRecord;
  history: History;
}

export class ReadOnlyWorkspaceError extends Error {
  constructor() {
    super("This workspace is read-only: it was saved by a newer version of the editor. Nothing can be changed here; back it up or use the newer version.");
    this.name = "ReadOnlyWorkspaceError";
  }
}

const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

/** The record with `upgrade` set to `sidecar`, or without one when it is undefined. */
function withUpgrade(record: CardRecord, sidecar: UpgradeSidecar | undefined): CardRecord {
  const { upgrade: _old, ...rest } = record;
  return sidecar ? { ...rest, upgrade: sidecar } : rest;
}

const bySummary = (a: CardSummary, b: CardSummary): number => a.name.localeCompare(b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/**
 * Every non-drawing operation of the editor (spec §3.2). Cards are edited in memory and written back by autosave;
 * `card()` returns the working copy, which callers must treat as immutable (each change makes a new object).
 */
export class Workspace {
  readonly #store: Store;
  readonly #now: () => string;
  readonly #uuid: () => string;
  readonly #events = new Emitter<WorkspaceEvent>();
  readonly #open = new Map<CardId, Working>();
  readonly #autosave: Autosave;

  private constructor(store: Store, options: WorkspaceOptions) {
    this.#store = store;
    this.#now = options.now ?? (() => new Date().toISOString());
    this.#uuid = options.uuid ?? (() => globalThis.crypto.randomUUID());
    this.#autosave = new Autosave((id) => this.#persist(id), (id, state) => this.#events.emit({ type: "saveState", id, state }), {
      delayMs: options.autosaveMs ?? 400,
    });
  }

  /** A workspace over `options.store`, or over openStore() (IndexedDB, else memory). */
  static async open(options: WorkspaceOptions = {}): Promise<Workspace> {
    return new Workspace(options.store ?? (await openStore()), options);
  }

  get mode(): StorageMode {
    return this.#store.mode;
  }

  /** Mirrors the store: when true, every operation that would change a card rejects with ReadOnlyWorkspaceError. */
  get readOnly(): boolean {
    return this.#store.readOnly;
  }

  #writable(): void {
    if (this.#store.readOnly) throw new ReadOnlyWorkspaceError();
  }

  on(listener: (e: WorkspaceEvent) => void): () => void {
    return this.#events.on(listener);
  }

  /** The card list: stored summaries, with the working copy's for open cards; sorted by name, then id. */
  async summaries(): Promise<CardSummary[]> {
    const stored = await this.#store.listSummaries();
    return stored.map((s) => this.#open.get(s.id)?.record.summary ?? s).sort(bySummary);
  }

  async card(id: CardId): Promise<CardRecord | undefined> {
    return (await this.#working(id))?.record;
  }

  async original(id: CardId): Promise<OriginalRecord | undefined> {
    return this.#store.getOriginal(id);
  }

  async binaries(id: CardId): Promise<Binaries> {
    return this.#store.getBinaries(id);
  }

  async usage(): Promise<{ used: number; quota: number } | undefined> {
    return this.#store.usage();
  }

  saveState(id: CardId): SaveState {
    return this.#autosave.state(id);
  }

  async #working(id: CardId): Promise<Working | undefined> {
    const open = this.#open.get(id);
    if (open) return open;
    const record = await this.#store.getRecord(id);
    if (!record) return undefined;
    // Another call may have opened it while we waited.
    const raced = this.#open.get(id);
    if (raced) return raced;
    const w: Working = { record, history: new History() };
    this.#open.set(id, w);
    return w;
  }

  async #require(id: CardId): Promise<Working> {
    const w = await this.#working(id);
    if (!w) throw new Error(`There is no card ${id} in the workspace.`);
    return w;
  }

  /** Autosave's writer: recompute the summary (validate, pending) and write the record. */
  async #persist(id: CardId): Promise<void> {
    const w = this.#open.get(id);
    if (!w) return;
    const { summary: old, ...rest } = w.record;
    w.record = { ...w.record, summary: summarize(rest, old) };
    try {
      await this.#store.putRecord(w.record);
    } finally {
      this.#events.emit({ type: "listChanged" });
    }
  }

  /** Make `card` / `sidecar` the working copy, record `entry` for undo, and schedule the autosave. */
  #change(id: CardId, w: Working, card: JsonObject, sidecar: UpgradeSidecar | undefined, entry?: HistoryEntry): void {
    const record = withUpgrade({ ...w.record, card }, sidecar);
    w.record = { ...record, summary: { ...record.summary, updatedAt: this.#now() } };
    if (entry) w.history.push(entry);
    this.#events.emit({ type: "cardChanged", id });
    this.#autosave.schedule(id);
  }

  async importFiles(files: { name: string; bytes: Uint8Array }[]): Promise<ImportResult> {
    this.#writable();
    const result: ImportResult = { imported: [], duplicates: [], failed: [] };
    for (const file of files) {
      let lifted;
      try {
        lifted = liftFile(file.bytes, file.name);
      } catch (e) {
        result.failed.push({ fileName: file.name, reason: e instanceof ReadError ? e.message : `The upgrade failed: ${message(e)}` });
        continue;
      }
      const existing = await this.#store.findBySha256(lifted.source.sha256);
      if (existing !== undefined) {
        result.duplicates.push({ fileName: file.name, existing });
        continue;
      }
      const id = this.#uuid();
      const now = this.#now();
      const { record, binaries } = recordOf(id, lifted, now);
      try {
        await this.#store.putCard({ record, original: originalOf(lifted, file.bytes, now), binaries });
      } catch (e) {
        result.failed.push({ fileName: file.name, reason: `The workspace couldn't store it: ${message(e)}` });
        continue;
      }
      result.imported.push(id);
    }
    if (result.imported.length) this.#events.emit({ type: "listChanged" });
    return result;
  }

  /** Apply `ops` to the working copy as one undoable step. A bad op throws and changes nothing. */
  async edit(id: CardId, ops: PatchOp[], label: string): Promise<void> {
    this.#writable();
    const w = await this.#require(id);
    const { doc, inverse } = applyWithInverse(w.record.card, ops);
    this.#change(id, w, doc, w.record.upgrade, { ops: [...ops], inverse, label, decisions: [] });
  }

  async undo(id: CardId): Promise<boolean> {
    this.#writable();
    const w = this.#open.get(id);
    const entry = w?.history.undo();
    if (!w || !entry) return false;
    const sidecar = w.record.upgrade && withDecisionStates(w.record.upgrade, entry.decisions, "before");
    this.#change(id, w, applyPatch(w.record.card, entry.inverse), sidecar);
    return true;
  }

  async redo(id: CardId): Promise<boolean> {
    this.#writable();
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

  canRedo(id: CardId): boolean {
    return this.#open.get(id)?.history.canRedo ?? false;
  }

  /** Delete the workspace copies (record, original, binaries). Imported files elsewhere are not touched. */
  async remove(ids: CardId[]): Promise<void> {
    this.#writable();
    for (const id of ids) {
      this.#autosave.forget(id);
      this.#open.delete(id);
    }
    await this.#store.remove(ids);
    this.#events.emit({ type: "listChanged" });
  }

  /**
   * Forget every working copy and its undo/redo history WITHOUT writing them, so the next card() reads the store.
   * For a tab that becomes the editor after another tab edited: its stale copies must not overwrite those edits.
   * Emits listChanged, and cardChanged for each card that was open.
   */
  async reload(): Promise<void> {
    const ids = [...this.#open.keys()];
    for (const id of ids) this.#autosave.forget(id);
    this.#open.clear();
    this.#events.emit({ type: "listChanged" });
    for (const id of ids) this.#events.emit({ type: "cardChanged", id });
  }

  /** Write every pending autosave now (switching cards, page hidden, before a hand-over). */
  async flush(): Promise<void> {
    await this.#autosave.flush();
  }
}
```

`packages/workspace/src/index.ts` (whole file):
```ts
export * from "./types.ts";
export * from "./store.ts";
export { MemoryStore } from "./memory-store.ts";
export { IdbStore, ReadOnlyStoreError, StoreClosedError, copyForward, MIGRATIONS, SCHEMA_VERSION, DB_NAME, type Migration, type IdbStoreOptions } from "./idb-store.ts";
export { openStore, requestPersist, PROBE_DB, type OpenStoreOptions } from "./open.ts";
export { summarize } from "./summary.ts";
export { Emitter } from "./events.ts";
export { History, HISTORY_CAP, applyWithInverse, type HistoryEntry, type DecisionStep, type DecisionState } from "./history.ts";
export { Autosave, type Timers } from "./autosave.ts";
export { Workspace, ReadOnlyWorkspaceError, type ImportResult, type ExportResult, type WorkspaceEvent, type WorkspaceOptions } from "./workspace.ts";
```

- [ ] **Step 4: Run, expect PASS**

Run: `pnpm vitest run packages/workspace/test && pnpm typecheck`
Expected: all pass (93 tests including the purity test); typecheck exits 0.

- [ ] **Step 5: Commit**

```bash
git add packages/workspace/src packages/workspace/test
git commit -m "Add the workspace core: import, edits with undo and redo, autosave"
```

### Task 7: Review decisions, decisions file, original operations

**Goal:** The review and original-file half of §3.2 on `Workspace`: accept / reject / editDecision / acceptStep as undoable steps that also restore the sidecar on undo, finishReview, the main §10.1 decisions file, downloadOriginal, reset, reupgrade and takeReupgrade.

**Files:**
- Create: `packages/workspace/src/review.ts`, `packages/workspace/src/decisions.ts`
- Modify: `packages/workspace/src/original-ops.ts` (new import line; append `takeOps`)
- Modify: `packages/workspace/src/workspace.ts` (new import block; insert the review and original methods)
- Modify: `packages/workspace/src/index.ts` (whole file below)
- Modify: `packages/workspace/package.json` (add `@noble/hashes`)
- Modify: `packages/workspace/test/fixtures.ts` (append `stCard`)
- Test: `packages/workspace/test/review.test.ts`, `packages/workspace/test/decisions.test.ts`, `packages/workspace/test/original-ops.test.ts`

**Acceptance Criteria:**
- [ ] `accept` leaves the card unchanged; `reject` applies exactly `change.alternatives[0].apply`; `editDecision` sets the judged value (at the path of `alternatives[0]`'s single op when it has one — a SillyTavern entry judgement edits the entry's `content` — else at `change.path`); each removes the id from `pending`, records the `Decision`, and is one undo step whose undo restores both card and sidecar state (redo re-applies both)
- [ ] Deciding a change that is not pending, not a judgement, or not in the report throws; `acceptStep` accepts every pending judgement of a step as one undo step (none pending: no-op)
- [ ] `finishReview` throws while anything is pending, otherwise drops the sidecar (written by autosave; summary pending 0)
- [ ] `decisionsFile` returns `{ "tool": "ccedit", "version": 1, "decisions": { [key]: Decision } }` (2-space JSON + newline), key = `step + path + hex(sha256(canonical JSON of before))`, canonical JSON = keys sorted recursively (UTF-16 order), no whitespace, `JSON.stringify` scalars; an absent `before` hashes the empty string
- [ ] On a read-only workspace `accept`, `reject`, `editDecision`, `acceptStep`, `finishReview`, `reset` and `takeReupgrade` reject with `ReadOnlyWorkspaceError`; `reupgrade`, `decisionsFile` and `downloadOriginal` still work
- [ ] `downloadOriginal` returns the exact imported bytes and file name
- [ ] `reset` lifts the original again with the running core, replaces card, binaries and sidecar in one `replaceCard`, clears the history, leaves the `OriginalRecord` untouched and the save state `saved`
- [ ] `reupgrade` returns core `diff(working card, fresh lift)`; `takeReupgrade(id, entries)` recomputes that diff, keeps the entries whose paths were chosen IN DIFF ORDER (whatever order they were passed in), takes them one after another with core `takeDiff` (each against the document the earlier ones leave), and applies the composed ops as ONE undoable edit whose inverse is computed against the starting document; a chosen path the fresh diff no longer has is skipped

**Verify:** `pnpm vitest run packages/workspace/test && pnpm typecheck` → all pass, exit 0

**Steps:**

- [ ] **Step 1: Add the dependency**

In `packages/workspace/package.json` add `"@noble/hashes": "2.4.0"` to `dependencies`, so the block reads:
```json
  "dependencies": {
    "@ccedit/core": "workspace:*",
    "@noble/hashes": "2.4.0",
    "fflate": "0.8.3",
    "idb": "8.0.4"
  },
```
Run `pnpm install` (already in the store via core).

- [ ] **Step 2: Write the failing tests**

Append to `packages/workspace/test/fixtures.ts`:
```ts
/** A V2 card whose two lorebook entries carry SillyTavern positions: two judgements of one step, plus tags-rating. */
export const stCard = (): JsonObject => ({
  spec: "chara_card_v2",
  spec_version: "2.0",
  data: {
    name: "ST",
    tags: ["nsfw"],
    character_book: { entries: [{ keys: ["a"], content: "one", extensions: { position: 1 } }, { keys: ["b"], content: "two", extensions: { position: 1 } }] },
  },
});
```

`packages/workspace/test/review.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { applyPatch, getAt, liftJson, type JsonObject } from "@ccedit/core";
import { ReadOnlyWorkspaceError, Workspace } from "../src/workspace.ts";
import { FlakyStore } from "./flaky-store.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { jsonFile, stCard, v3Card } from "./fixtures.ts";

const RATING = "tags-rating:/data/rating";
const ENTRY0 = "appendix-f.sillytavern-entry:/data/character_book/entries/0";
const ENTRY1 = "appendix-f.sillytavern-entry:/data/character_book/entries/1";

async function withCard(json: JsonObject) {
  let n = 0;
  const store = new MemoryStore();
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-22T12:00:00.000Z" });
  await ws.importFiles([jsonFile("c.json", json)]);
  const record = (await ws.card("id-1"))!;
  return { ws, store, lifted: record.card, sidecar: record.upgrade! };
}

describe("accept", () => {
  test("keeps the card, decides the judgement, and undo puts it back to pending", async () => {
    const { ws, lifted } = await withCard(v3Card());
    await ws.accept("id-1", RATING);
    const r = (await ws.card("id-1"))!;
    expect(r.card).toEqual(lifted);
    expect(r.upgrade?.pending).toEqual([]);
    expect(r.upgrade?.decisions).toEqual({ [RATING]: { kind: "accept" } });
    await ws.undo("id-1");
    expect((await ws.card("id-1"))!.upgrade?.pending).toEqual([RATING]);
    expect((await ws.card("id-1"))!.upgrade?.decisions).toEqual({});
  });

  test("a decided judgement can't be decided again; other changes can't be decided at all", async () => {
    const { ws } = await withCard(v3Card());
    await ws.accept("id-1", RATING);
    await expect(ws.reject("id-1", RATING)).rejects.toThrow(/already decided/);
    await expect(ws.accept("id-1", "label:/spec")).rejects.toThrow(/only judgements/);
    await expect(ws.accept("id-1", "nope")).rejects.toThrow(/no change/);
  });
});

describe("reject", () => {
  test("applies exactly alternatives[0], as an undoable edit", async () => {
    const { ws, lifted, sidecar } = await withCard(v3Card());
    const change = sidecar.report.changes.find((c) => c.id === RATING)!;
    await ws.reject("id-1", RATING);
    const r = (await ws.card("id-1"))!;
    expect(r.card).toEqual(applyPatch(lifted, change.alternatives![0]!.apply));
    expect(getAt(r.card, "/data/rating")).toBeUndefined();
    expect(r.upgrade?.decisions[RATING]).toEqual({ kind: "reject" });
    expect(await ws.undo("id-1")).toBe(true);
    expect((await ws.card("id-1"))!.card).toEqual(lifted);
    expect((await ws.card("id-1"))!.upgrade?.pending).toEqual([RATING]);
    expect(await ws.redo("id-1")).toBe(true);
    expect((await ws.card("id-1"))!.upgrade?.decisions[RATING]).toEqual({ kind: "reject" });
  });
});

describe("editDecision", () => {
  test("sets the judged value", async () => {
    const { ws } = await withCard(v3Card());
    await ws.editDecision("id-1", RATING, "mature");
    const r = (await ws.card("id-1"))!;
    expect(getAt(r.card, "/data/rating")).toBe("mature");
    expect(r.upgrade?.decisions[RATING]).toEqual({ kind: "edit", value: "mature" });
  });

  test("for a SillyTavern entry judgement it sets the entry's content, not the entry", async () => {
    const { ws } = await withCard(stCard());
    await ws.editDecision("id-1", ENTRY0, "@@position after_char\nedited");
    const card = (await ws.card("id-1"))!.card;
    expect(getAt(card, "/data/character_book/entries/0/content")).toBe("@@position after_char\nedited");
    expect(getAt(card, "/data/character_book/entries/0/keys")).toEqual(["a"]);
  });
});

describe("acceptStep and finishReview", () => {
  test("acceptStep accepts the step's pending judgements as one undo step", async () => {
    const { ws } = await withCard(stCard());
    await ws.acceptStep("id-1", "appendix-f.sillytavern-entry");
    expect((await ws.card("id-1"))!.upgrade?.pending).toEqual([RATING]);
    await ws.undo("id-1");
    expect((await ws.card("id-1"))!.upgrade?.pending).toEqual([RATING, ENTRY0, ENTRY1]);
    expect(ws.canUndo("id-1")).toBe(false);
  });

  test("finishReview throws while pending, then drops the sidecar", async () => {
    const { ws, store, lifted } = await withCard(v3Card());
    await expect(ws.finishReview("id-1")).rejects.toThrow(/still need a decision/);
    await ws.accept("id-1", RATING);
    await ws.finishReview("id-1");
    const r = (await ws.card("id-1"))!;
    expect(r.upgrade).toBeUndefined();
    expect(r.card).toEqual(lifted);
    await ws.flush();
    expect((await store.getRecord("id-1"))?.upgrade).toBeUndefined();
    expect((await ws.summaries())[0]?.pending).toBe(0);
  });

  test("the summary counts pending judgements after autosave", async () => {
    const { ws } = await withCard(stCard());
    expect((await ws.summaries())[0]?.pending).toBe(3);
    await ws.accept("id-1", RATING);
    await ws.flush();
    expect((await ws.summaries())[0]?.pending).toBe(2);
  });
});

test("decisions, finish, reset and re-upgrade reject on a read-only workspace", async () => {
  const store = new FlakyStore();
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}` });
  await ws.importFiles([jsonFile("c.json", stCard())]);
  store.readOnly = true;
  await expect(ws.accept("id-1", RATING)).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  await expect(ws.reject("id-1", RATING)).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  await expect(ws.editDecision("id-1", RATING, "teen")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  await expect(ws.acceptStep("id-1", "tags-rating")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  await expect(ws.finishReview("id-1")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  await expect(ws.reset("id-1")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  await expect(ws.takeReupgrade("id-1", [])).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  expect(await ws.reupgrade("id-1")).toEqual([]);
  expect((await ws.decisionsFile("id-1")).length).toBeGreaterThan(0);
});

test("the lifted card is what liftJson gives (sanity for the fixtures)", async () => {
  const { lifted } = await withCard(v3Card());
  expect(lifted).toEqual(liftJson(v3Card()).doc);
});
```

`packages/workspace/test/decisions.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { createHash } from "node:crypto";
import { canonicalJson, decisionKey } from "../src/decisions.ts";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { jsonFile, stCard } from "./fixtures.ts";

const hex = (text: string): string => createHash("sha256").update(text, "utf8").digest("hex");

describe("canonicalJson", () => {
  test("sorts keys at every depth and drops whitespace", () => {
    expect(canonicalJson({ b: 1, a: { d: [1, { c: 2, b: "x y" }], a: null } })).toBe('{"a":{"a":null,"d":[1,{"b":"x y","c":2}]},"b":1}');
    expect(canonicalJson("é\n")).toBe('"é\\n"');
    expect(canonicalJson([])).toBe("[]");
  });
});

test("decisionKey = step + path + sha256(canonical JSON of before)", () => {
  expect(decisionKey({ step: "s", path: "/data/x", before: { b: 2, a: 1 } })).toBe(`s/data/x${hex('{"a":1,"b":2}')}`);
  expect(decisionKey({ step: "s", path: "/p", before: undefined })).toBe(`s/p${hex("")}`);
});

test("decisionsFile lists the decisions made, keyed", async () => {
  let n = 0;
  const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
  await ws.importFiles([jsonFile("c.json", stCard())]);
  const empty = JSON.parse(new TextDecoder().decode(await ws.decisionsFile("id-1")));
  expect(empty).toEqual({ tool: "ccedit", version: 1, decisions: {} });
  await ws.reject("id-1", "tags-rating:/data/rating");
  await ws.editDecision("id-1", "appendix-f.sillytavern-entry:/data/character_book/entries/1", "two");
  const file = JSON.parse(new TextDecoder().decode(await ws.decisionsFile("id-1")));
  expect(file).toEqual({
    tool: "ccedit",
    version: 1,
    decisions: {
      [`tags-rating/data/rating${hex("")}`]: { kind: "reject" },
      [`appendix-f.sillytavern-entry/data/character_book/entries/1${hex('"two"')}`]: { kind: "edit", value: "two" },
    },
  });
});
```

`packages/workspace/test/original-ops.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { getAt, liftFile, pointer } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { cardChunk, makePng, v3Card } from "./fixtures.ts";

const NAME = pointer("data", "name");

async function withPng() {
  let n = 0;
  const store = new MemoryStore();
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-22T12:00:00.000Z" });
  const png = makePng([cardChunk("ccv3", v3Card())]);
  await ws.importFiles([{ name: "kaylee.png", bytes: png }]);
  return { ws, store, png };
}

test("downloadOriginal gives the exact bytes and file name", async () => {
  const { ws, png } = await withPng();
  await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
  const got = await ws.downloadOriginal("id-1");
  expect(got.name).toBe("kaylee.png");
  expect(got.bytes).toEqual(png);
  await expect(ws.downloadOriginal("nope")).rejects.toThrow();
});

describe("reset", () => {
  test("lifts the original again; card, binaries and sidecar replaced, history cleared, original untouched", async () => {
    const { ws, store, png } = await withPng();
    const originalBefore = await store.getOriginal("id-1");
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }], "Rename");
    await ws.accept("id-1", "tags-rating:/data/rating");
    await store.replaceCard((await store.getRecord("id-1"))!, { assets: {} }); // binaries lost somehow
    await ws.reset("id-1");
    const fresh = liftFile(png, "kaylee.png");
    const r = (await ws.card("id-1"))!;
    expect(r.card).toEqual(fresh.doc);
    expect(r.upgrade?.pending).toEqual(["tags-rating:/data/rating"]);
    expect(r.upgrade?.decisions).toEqual({});
    expect(ws.canUndo("id-1")).toBe(false);
    expect(await ws.binaries("id-1")).toEqual(fresh.binaries);
    expect(await store.getRecord("id-1")).toEqual(r);
    expect(await store.getOriginal("id-1")).toEqual(originalBefore);
    expect(ws.saveState("id-1")).toBe("saved");
  });
});

describe("reupgrade", () => {
  test("diffs the working card against a fresh lift; taking entries is one undoable edit", async () => {
    const { ws } = await withPng();
    expect(await ws.reupgrade("id-1")).toEqual([]);
    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Kay" }, { op: "add", path: "/data/nickname", value: "K" }], "Edit");
    const entries = await ws.reupgrade("id-1");
    expect(entries).toContainEqual({ path: NAME, before: "Kay", after: "Kaylee" });
    const name = entries.filter((e) => e.path === NAME);
    await ws.takeReupgrade("id-1", name);
    let card = (await ws.card("id-1"))!.card;
    expect(getAt(card, NAME)).toBe("Kaylee");
    expect(getAt(card, "/data/nickname")).toBe("K");
    await ws.undo("id-1");
    card = (await ws.card("id-1"))!.card;
    expect(getAt(card, NAME)).toBe("Kay");
    await ws.takeReupgrade("id-1", await ws.reupgrade("id-1"));
    expect(await ws.reupgrade("id-1")).toEqual([]);
  });
});

test("takeReupgrade takes chosen entries in diff order, whatever order they come in", async () => {
  const { ws } = await withPng();
  await ws.edit("id-1", [{ op: "add", path: "/data/tags/-", value: "x" }, { op: "add", path: "/data/tags/-", value: "y" }], "Tags");
  const entries = (await ws.reupgrade("id-1")).filter((e) => e.path.startsWith("/data/tags/"));
  expect(entries.map((e) => e.path)).toEqual(["/data/tags/2", "/data/tags/1"]);
  await ws.takeReupgrade("id-1", [...entries].reverse());
  expect(getAt((await ws.card("id-1"))!.card, "/data/tags")).toEqual(["nsfw"]);
  await ws.undo("id-1");
  expect(getAt((await ws.card("id-1"))!.card, "/data/tags")).toEqual(["nsfw", "x", "y"]);
});
```

- [ ] **Step 3: Run them, expect FAIL**

Run: `pnpm vitest run packages/workspace/test/review.test.ts packages/workspace/test/decisions.test.ts packages/workspace/test/original-ops.test.ts`
Expected: `decisions.test.ts` fails to load `../src/decisions.ts`; the other two fail with `ws.accept is not a function` / `ws.downloadOriginal is not a function` (and typecheck reports the missing methods).

- [ ] **Step 4: Implement**

`packages/workspace/src/review.ts`:
```ts
import { getAt, parsePointer, pointer, type Change, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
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

/** The pending judgements of one step, in report order. */
export function pendingInStep(sidecar: UpgradeSidecar, step: string): string[] {
  return sidecar.report.changes.filter((c) => c.step === step && c.kind === "judgement" && sidecar.pending.includes(c.id)).map((c) => c.id);
}
```

`packages/workspace/src/decisions.ts`:
```ts
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { isObject, type Change, type Json } from "@ccedit/core";
import type { Decision, UpgradeSidecar } from "./types.ts";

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

export interface DecisionsFile {
  tool: "ccedit";
  version: 1;
  decisions: Record<string, Decision>;
}

/** The decisions made so far, keyed for replay on other cards, in report order. */
export function decisionsFileOf(sidecar: UpgradeSidecar | undefined): DecisionsFile {
  const decisions: Record<string, Decision> = {};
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

`packages/workspace/src/original-ops.ts`: replace the first line (the `@ccedit/core` import) with
```ts
import { CORE_VERSION, applyPatch, liftFile, takeDiff, type Binaries, type DiffEntry, type JsonObject, type LiftedFile, type PatchOp } from "@ccedit/core";
```
and append at the end of the file:
```ts
/** Ops that take each re-upgrade entry, computed in turn against the document as the earlier ones leave it. */
export function takeOps(card: JsonObject, entries: readonly DiffEntry[]): PatchOp[] {
  const ops: PatchOp[] = [];
  let doc = card;
  for (const entry of entries) {
    const step = takeDiff(doc, entry);
    doc = applyPatch(doc, step);
    ops.push(...step);
  }
  return ops;
}
```

`packages/workspace/src/workspace.ts`: replace every import line at the top of the file (everything before `export interface ImportResult`) with
```ts
import { applyPatch, diff, liftFile, ReadError, type Binaries, type DiffEntry, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import { Autosave } from "./autosave.ts";
import { decisionsFileOf, encodeDecisions } from "./decisions.ts";
import { Emitter } from "./events.ts";
import { History, applyWithInverse, withDecisionStates, type DecisionStep, type HistoryEntry } from "./history.ts";
import { openStore } from "./open.ts";
import { liftOriginal, originalOf, recordOf, takeOps } from "./original-ops.ts";
import { decisionStep, editOps, judgementOf, pendingInStep, rejectOps, requirePending } from "./review.ts";
import type { Store } from "./store.ts";
import { summarize } from "./summary.ts";
import type { CardId, CardRecord, CardSummary, Decision, OriginalRecord, SaveState, StorageMode, UpgradeSidecar } from "./types.ts";
```
then insert the following block immediately before the line `  /** Delete the workspace copies (record, original, binaries). Imported files elsewhere are not touched. */` (that is, just above `remove`):
```ts
  /** Record decisions (and apply `ops`) as one undoable step. */
  #decide(id: CardId, w: Working, sidecar: UpgradeSidecar, decided: { changeId: string; decision: Decision }[], ops: PatchOp[], label: string): void {
    const steps: DecisionStep[] = decided.map((d) => decisionStep(sidecar, d.changeId, d.decision));
    const { doc, inverse } = applyWithInverse(w.record.card, ops);
    this.#change(id, w, doc, withDecisionStates(sidecar, steps, "after"), { ops: [...ops], inverse, label, decisions: steps });
  }

  /** The working copy and the pending judgement `changeId`; throws if it isn't one. */
  async #pending(id: CardId, changeId: string) {
    this.#writable();
    const w = await this.#require(id);
    const change = judgementOf(w.record.upgrade, changeId);
    const sidecar = w.record.upgrade!;
    requirePending(sidecar, changeId);
    return { w, change, sidecar };
  }

  /** Keep the provisional value; the card is unchanged. Undoable (the judgement goes back to pending). */
  async accept(id: CardId, changeId: string): Promise<void> {
    const { w, change, sidecar } = await this.#pending(id, changeId);
    this.#decide(id, w, sidecar, [{ changeId, decision: { kind: "accept" } }], [], `Accept: ${change.step}`);
  }

  /** Apply the judgement's alternatives[0] as an undoable edit. */
  async reject(id: CardId, changeId: string): Promise<void> {
    const { w, change, sidecar } = await this.#pending(id, changeId);
    this.#decide(id, w, sidecar, [{ changeId, decision: { kind: "reject" } }], rejectOps(change), `Reject: ${change.step}`);
  }

  /** Set the judged value to `value` as an undoable edit. */
  async editDecision(id: CardId, changeId: string, value: Json): Promise<void> {
    const { w, change, sidecar } = await this.#pending(id, changeId);
    this.#decide(id, w, sidecar, [{ changeId, decision: { kind: "edit", value } }], editOps(w.record.card, change, value), `Edit: ${change.step}`);
  }

  /** Accept every pending judgement of `step`, as one undoable step. Nothing pending there: nothing happens. */
  async acceptStep(id: CardId, step: string): Promise<void> {
    this.#writable();
    const w = await this.#require(id);
    const sidecar = w.record.upgrade;
    if (!sidecar) throw new Error("This card has no upgrade review.");
    const ids = pendingInStep(sidecar, step);
    if (!ids.length) return;
    this.#decide(id, w, sidecar, ids.map((changeId) => ({ changeId, decision: { kind: "accept" } })), [], `Accept all: ${step}`);
  }

  /** Drop the sidecar, leaving a plain V4 card. Throws while any judgement is pending. Not undoable. */
  async finishReview(id: CardId): Promise<void> {
    this.#writable();
    const w = await this.#require(id);
    const sidecar = w.record.upgrade;
    if (!sidecar) return;
    if (sidecar.pending.length) throw new Error(`${sidecar.pending.length} judgement(s) still need a decision.`);
    this.#change(id, w, w.record.card, undefined);
  }

  /** The decisions file of main §10.1 for this card (empty decisions when there is no review). */
  async decisionsFile(id: CardId): Promise<Uint8Array> {
    const w = await this.#require(id);
    return encodeDecisions(decisionsFileOf(w.record.upgrade));
  }

  async #original(id: CardId): Promise<OriginalRecord> {
    const original = await this.#store.getOriginal(id);
    if (!original) throw new Error(`There is no original for card ${id}.`);
    return original;
  }

  /** The imported file, byte for byte, under its own name. */
  async downloadOriginal(id: CardId): Promise<{ name: string; bytes: Uint8Array }> {
    const original = await this.#original(id);
    return { name: original.fileName, bytes: original.bytes };
  }

  /** Lift the original again: card, binaries and sidecar replaced, history cleared. The original is not touched. */
  async reset(id: CardId): Promise<void> {
    this.#writable();
    await this.#require(id);
    const lifted = liftOriginal(await this.#original(id));
    const { record, binaries } = recordOf(id, lifted, this.#now());
    await this.#autosave.flush(id);
    await this.#store.replaceCard(record, binaries);
    this.#autosave.forget(id);
    this.#open.set(id, { record, history: new History() });
    this.#events.emit({ type: "cardChanged", id });
    this.#events.emit({ type: "listChanged" });
  }

  /** How a fresh lift of the original with the running core differs from the working card, field by field. */
  async reupgrade(id: CardId): Promise<DiffEntry[]> {
    const w = await this.#require(id);
    const lifted = liftOriginal(await this.#original(id));
    return diff(w.record.card, lifted.doc);
  }

  /**
   * Take the chosen re-upgrade entries into the card, as one undoable edit. The diff is recomputed against the
   * working card and the entries whose paths were chosen are taken from it, in diff order, each against the document
   * the earlier ones leave (core takeDiff's rule). A chosen path the fresh diff no longer has is skipped, so after a
   * take the caller should call reupgrade() again for the rest.
   */
  async takeReupgrade(id: CardId, entries: DiffEntry[]): Promise<void> {
    this.#writable();
    const w = await this.#require(id);
    const chosen = new Set(entries.map((e) => e.path));
    const fresh = diff(w.record.card, liftOriginal(await this.#original(id)).doc).filter((e) => chosen.has(e.path));
    const ops = takeOps(w.record.card, fresh);
    if (!ops.length) return;
    const { doc, inverse } = applyWithInverse(w.record.card, ops);
    this.#change(id, w, doc, w.record.upgrade, { ops, inverse, label: "Take from re-upgrade", decisions: [] });
  }
```

`packages/workspace/src/index.ts` (whole file):
```ts
export * from "./types.ts";
export * from "./store.ts";
export { MemoryStore } from "./memory-store.ts";
export { IdbStore, ReadOnlyStoreError, StoreClosedError, copyForward, MIGRATIONS, SCHEMA_VERSION, DB_NAME, type Migration, type IdbStoreOptions } from "./idb-store.ts";
export { openStore, requestPersist, PROBE_DB, type OpenStoreOptions } from "./open.ts";
export { summarize } from "./summary.ts";
export { Emitter } from "./events.ts";
export { History, HISTORY_CAP, applyWithInverse, type HistoryEntry, type DecisionStep, type DecisionState } from "./history.ts";
export { Autosave, type Timers } from "./autosave.ts";
export { Workspace, ReadOnlyWorkspaceError, type ImportResult, type ExportResult, type WorkspaceEvent, type WorkspaceOptions } from "./workspace.ts";
export { canonicalJson, decisionKey, decisionsFileOf, encodeDecisions, type DecisionsFile } from "./decisions.ts";
export { editPath, pendingInStep } from "./review.ts";
```

- [ ] **Step 5: Run, expect PASS**

Run: `pnpm vitest run packages/workspace/test && pnpm typecheck`
Expected: all pass (112 tests including the purity test); typecheck exits 0.

- [ ] **Step 6: Commit**

```bash
git add packages/workspace/package.json pnpm-lock.yaml packages/workspace/src packages/workspace/test
git commit -m "Add review decisions, the decisions file, reset and re-upgrade"
```

### Task 8: Export, backup/restore, the single-editing-tab lock, workspace properties

**Goal:** The last of §3.2 and §4.4: `exportV4` (files or one zip, per-card failures), `backup`/`restore` in the spec's zip layout with a conflict callback, the `EditorLock` over an injected channel, and property tests that undo returns the imported card and that backup → restore is lossless.

**Files:**
- Create: `packages/workspace/src/export.ts`, `packages/workspace/src/backup.ts`, `packages/workspace/src/lock.ts`
- Modify: `packages/workspace/src/workspace.ts` (new import block; insert `exportV4`, `backup`, `restore`)
- Modify: `packages/workspace/src/index.ts` (whole file below)
- Modify: `packages/workspace/test/fixtures.ts` (append `pngWithAsset`)
- Test: `packages/workspace/test/export.test.ts`, `packages/workspace/test/backup.test.ts`, `packages/workspace/test/lock.test.ts`, `packages/workspace/test/property.test.ts`

**Acceptance Criteria:**
- [ ] `exportV4(ids, { format, provenance })` writes a lorebook as JSON whatever `format` was asked; writes each working copy with core `writeV4` and names it with core `outputName(original.fileName, kind, format)`; lorebooks are always JSON; with `provenance` the card carries `extensions.ccedit.source = { sha256, fileName, form, converter }` of its `OriginalRecord`, without it none
- [ ] One requested id → that one file; several → one `ccedit-export.zip` (fflate `zipSync`); equal names get `-2`, `-3`, … before the extension (`a.v4.png`, `a.v4-2.png`); a `WriteError` (or a missing card) fails only that card, listed with id, name and reason
- [ ] `backup()` returns `ccedit-backup-<yyyy-mm-dd>.zip` holding `ccedit-backup.json` (`{ format: 1, created, cards: [ids] }`) and per card `cards/<id>/card.json` (`{ record, original }`: the record without its sidecar, the original without its bytes), `cards/<id>/sidecar.json` (only with a sidecar), `cards/<id>/original/<fileName>` (exact bytes; a name with `/`, `\`, control characters, `.` or `..` is encoded like a key) and `cards/<id>/binaries/<encodeKey(key)>`
- [ ] `encodeKey` = `encodeURIComponent(key)` with every `.` also as `%2E`, plus `.bin`; `decodeKey` inverts it and refuses any other name; every key (incl. `image`, `embeded://a/b.png`, `__asset:x`, `..`, `""`) round-trips and stays one path segment
- [ ] `restore` adds cards and returns an `ImportResult`; an id already present calls `onConflict(id, name)`: `"replace"` overwrites it (dropping its unsaved edits and history), `"keep-both"` restores under a new id; a whole-file problem (a format above 1, a non-zip or corrupt zip, a zip without a readable manifest) throws `BackupError` (an `Error` whose message is shown to the user as is); a bad card (unreadable `card.json`, missing original, sha256 mismatch, id that is not `[A-Za-z0-9_-]{1,128}`) fails only that card
- [ ] `restore` on a read-only workspace rejects with `ReadOnlyWorkspaceError`; `backup` and `exportV4` still work
- [ ] `EditorLock`: the first tab becomes `editor` after `timeoutMs` of silence; a later tab gets an answer to its `hello` and stays `read-only`; `takeOver()` makes the editor run `beforeHandOver` (the web app passes `() => workspace.flush()`) and only then hand over; an editor that leaves (`stop`) or stops beating is replaced after the timeout; two simultaneous starters settle on one editor
- [ ] Property: for random edit sequences (object and array adds/removes/replaces, multi-op edits, accept/reject), undoing everything returns the imported card and sidecar and redoing everything returns the edited ones
- [ ] Property: backup → restore into an empty workspace is byte-identical for originals and deep-equal for records (card, sidecar, summary) and binaries

**Verify:** `pnpm vitest run packages/workspace/test && pnpm typecheck` → all pass, exit 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

Append to `packages/workspace/test/fixtures.ts`:
```ts
/** A PNG card with one legacy asset chunk: binaries get the picture and "embeded://assets/emotion/images/smile.png". */
export const pngWithAsset = (data: JsonObject = {}): Uint8Array =>
  makePng([
    cardChunk("ccv3", v3Card({ assets: [{ type: "emotion", uri: "__asset:smile.png", name: "smile", ext: "png" }], ...data })),
    textChunk("chara-ext-asset_:smile.png", btoa("PIX")),
  ]);
```

`packages/workspace/test/export.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { unzipSync } from "fflate";
import { liftFile, type JsonObject } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { uniqueName } from "../src/export.ts";
import { cardChunk, jsonFile, makePng, v3Card, v3Lorebook } from "./fixtures.ts";

async function setup() {
  let n = 0;
  const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
  await ws.importFiles([
    jsonFile("kaylee.json", v3Card()),
    { name: "river.png", bytes: makePng([cardChunk("ccv3", v3Card({ name: "River" }))]) },
    jsonFile("world.json", v3Lorebook()),
  ]);
  return ws;
}

/** extensions.ccedit.source of a V4 JSON export. */
const sourceOf = (bytes: Uint8Array): unknown => {
  const doc = JSON.parse(new TextDecoder().decode(bytes)) as JsonObject;
  return (((doc.data as JsonObject).extensions as JsonObject).ccedit as JsonObject | undefined)?.source;
};

describe("exportV4", () => {
  test("one card gives one <base>.v4.<ext> file with provenance", async () => {
    const ws = await setup();
    const { files, failed } = await ws.exportV4(["id-1"], { format: "json", provenance: true });
    expect(failed).toEqual([]);
    expect(files.map((f) => f.name)).toEqual(["kaylee.v4.json"]);
    const original = (await ws.original("id-1"))!;
    expect(sourceOf(files[0]!.bytes)).toEqual({ sha256: original.sha256, fileName: "kaylee.json", form: "v3", converter: original.converter });
  });

  test("provenance off leaves it out", async () => {
    const ws = await setup();
    const { files } = await ws.exportV4(["id-1"], { format: "json", provenance: false });
    expect(sourceOf(files[0]!.bytes)).toBeUndefined();
  });

  test("a PNG export reads back as a V4 card with the unsaved edits", async () => {
    const ws = await setup();
    await ws.edit("id-2", [{ op: "replace", path: "/data/name", value: "River Tam" }], "Rename");
    const { files } = await ws.exportV4(["id-2"], { format: "png", provenance: false });
    expect(files.map((f) => f.name)).toEqual(["river.v4.png"]);
    const lifted = liftFile(files[0]!.bytes, "river.v4.png");
    expect(lifted.report.form).toBe("v4");
    expect(lifted.source.container).toBe("png");
    expect((lifted.doc.data as JsonObject).name).toBe("River Tam");
  });

  test("several cards give one zip; a card that can't be written fails alone; lorebooks stay JSON", async () => {
    const ws = await setup();
    const { files, failed } = await ws.exportV4(["id-1", "id-2", "id-3", "gone"], { format: "png", provenance: true });
    expect(files.map((f) => f.name)).toEqual(["ccedit-export.zip"]);
    expect(Object.keys(unzipSync(files[0]!.bytes)).sort()).toEqual(["river.v4.png", "world.v4.json"]);
    expect(failed.map((f) => f.id).sort()).toEqual(["gone", "id-1"]);
    expect(failed.find((f) => f.id === "id-1")?.reason).toMatch(/picture/);
  });

  test("two cards with one output name are told apart with -2", async () => {
    let n = 0;
    const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}` });
    await ws.importFiles([jsonFile("a.json", v3Card()), jsonFile("a.json", v3Card({ name: "Other" }))]);
    const { files } = await ws.exportV4(["id-1", "id-2"], { format: "charx", provenance: false });
    expect(Object.keys(unzipSync(files[0]!.bytes)).sort()).toEqual(["a.v4-2.charx", "a.v4.charx"]);
  });
});

test("uniqueName", () => {
  const taken = new Set<string>();
  expect([uniqueName("a.v4.png", taken), uniqueName("a.v4.png", taken), uniqueName("a.v4.png", taken), uniqueName("noext", taken), uniqueName("noext", taken)])
    .toEqual(["a.v4.png", "a.v4-2.png", "a.v4-3.png", "noext", "noext-2"]);
});
```

`packages/workspace/test/backup.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { strToU8, unzipSync, zipSync } from "fflate";
import { BackupError, MANIFEST, decodeKey, encodeKey, readBackup } from "../src/backup.ts";
import { ReadOnlyWorkspaceError, Workspace } from "../src/workspace.ts";
import { FlakyStore } from "./flaky-store.ts";
import { MemoryStore } from "../src/memory-store.ts";
import type { CardId } from "../src/types.ts";
import { jsonFile, pngWithAsset, v3Card } from "./fixtures.ts";

async function filled() {
  let n = 0;
  const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}`, now: () => "2026-11-22T12:00:00.000Z" });
  await ws.importFiles([{ name: "kaylee.png", bytes: pngWithAsset() }, jsonFile("river.json", v3Card({ name: "River" }))]);
  return ws;
}

const fresh = async (prefix = "new") => {
  let n = 0;
  return Workspace.open({ store: new MemoryStore(), uuid: () => `${prefix}-${++n}` });
};

describe("binaries key encoding", () => {
  test.each(["image", "embeded://a/b.png", "embeded://assets/emotion/images/smile.png", "__asset:x", "..", ".", "", "a%2Fb", "日本/語.png", "a\\b", "~!*'()"])(
    "%j round-trips and stays one safe segment",
    (key) => {
      const name = encodeKey(key);
      expect(decodeKey(name)).toBe(key);
      expect(name).not.toMatch(/[/\\]/);
      expect(name.endsWith(".bin")).toBe(true);
      expect(["", ".", ".."]).not.toContain(name);
    },
  );

  test("names it didn't make are refused", () => {
    expect(decodeKey("../x.bin")).toBeUndefined();
    expect(decodeKey("x.png")).toBeUndefined();
    expect(decodeKey("%E0%A4%A.bin")).toBeUndefined();
  });
});

describe("backup", () => {
  test("layout of spec §4.4", async () => {
    const ws = await filled();
    await ws.accept("id-2", "tags-rating:/data/rating");
    const { name, bytes } = await ws.backup();
    expect(name).toBe("ccedit-backup-2026-11-22.zip");
    const files = unzipSync(bytes);
    const manifest = JSON.parse(new TextDecoder().decode(files[MANIFEST]));
    expect(manifest).toEqual({ format: 1, created: "2026-11-22T12:00:00.000Z", cards: ["id-1", "id-2"] });
    expect(Object.keys(files).sort()).toEqual([
      "cards/id-1/binaries/embeded%3A%2F%2Fassets%2Femotion%2Fimages%2Fsmile%2Epng.bin",
      "cards/id-1/binaries/image.bin",
      "cards/id-1/card.json",
      "cards/id-1/original/kaylee.png",
      "cards/id-1/sidecar.json",
      "cards/id-2/card.json",
      "cards/id-2/original/river.json",
      "cards/id-2/sidecar.json",
      MANIFEST,
    ]);
    expect(files["cards/id-1/original/kaylee.png"]).toEqual((await ws.original("id-1"))!.bytes);
    for (const path of Object.keys(files)) expect(path.split("/")).not.toContain("..");
  });

  test("restore into an empty workspace gives the same cards", async () => {
    const ws = await filled();
    await ws.edit("id-1", [{ op: "replace", path: "/data/name", value: "Kay" }], "Rename");
    const { bytes } = await ws.backup();
    const other = await fresh();
    const result = await other.restore(bytes, async () => {
      throw new Error("no conflicts expected");
    });
    expect(result).toEqual({ imported: ["id-1", "id-2"], duplicates: [], failed: [] });
    for (const id of ["id-1", "id-2"]) {
      expect(await other.card(id)).toEqual(await ws.card(id));
      expect(await other.original(id)).toEqual(await ws.original(id));
      expect(await other.binaries(id)).toEqual(await ws.binaries(id));
    }
  });

  test("an id already here asks: replace or keep both", async () => {
    const ws = await filled();
    const { bytes } = await ws.backup();
    await ws.edit("id-1", [{ op: "replace", path: "/data/name", value: "Changed" }], "Rename");
    const asked: [CardId, string][] = [];
    const result = await ws.restore(bytes, async (id, name) => {
      asked.push([id, name]);
      return id === "id-1" ? "replace" : "keep-both";
    });
    expect(asked).toEqual([["id-1", "Kaylee"], ["id-2", "River"]]);
    expect(result.imported).toEqual(["id-1", "id-3"]);
    expect(((await ws.card("id-1"))!.card.data as { name: string }).name).toBe("Kaylee");
    expect(ws.canUndo("id-1")).toBe(false);
    expect((await ws.card("id-3"))?.summary.id).toBe("id-3");
    expect((await ws.summaries()).map((s) => s.id).sort()).toEqual(["id-1", "id-2", "id-3"]);
  });

  test("a newer format, or a file that isn't a backup, is refused", async () => {
    const ws = await fresh();
    const newer = zipSync({ [MANIFEST]: strToU8(JSON.stringify({ format: 2, created: "", cards: [] })) });
    await expect(ws.restore(newer, async () => "replace")).rejects.toThrow(/newer version/);
    await expect(ws.restore(new Uint8Array([1, 2, 3]), async () => "replace")).rejects.toBeInstanceOf(BackupError);
    await expect(ws.restore(zipSync({ "x.txt": strToU8("hi") }), async () => "replace")).rejects.toBeInstanceOf(BackupError);
  });

  test("one bad card fails only that card", async () => {
    const ws = await filled();
    const files = unzipSync((await ws.backup()).bytes);
    files["cards/id-1/card.json"] = strToU8("{ broken");
    files["cards/id-2/original/river.json"] = strToU8("tampered");
    const manifest = JSON.parse(new TextDecoder().decode(files[MANIFEST]));
    manifest.cards.push("../evil");
    files[MANIFEST] = strToU8(JSON.stringify(manifest));
    const other = await fresh();
    const result = await other.restore(zipSync(files), async () => "replace");
    expect(result.imported).toEqual([]);
    expect(result.failed).toEqual([
      { fileName: "cards/id-1", reason: "card.json is not JSON." },
      { fileName: "cards/id-2", reason: "The original file doesn't match its fingerprint." },
      { fileName: "cards/../evil", reason: "The card id is not a plain id." },
    ]);
    const good = unzipSync((await ws.backup()).bytes);
    good["cards/id-1/card.json"] = strToU8("{ broken");
    const partial = await (await fresh()).restore(zipSync(good), async () => "replace");
    expect(partial.imported).toEqual(["id-2"]);
    expect(partial.failed.map((f) => f.fileName)).toEqual(["cards/id-1"]);
  });

  test("restore rejects on a read-only workspace; backup still works", async () => {
    const ws = await filled();
    const { bytes } = await ws.backup();
    const store = new FlakyStore();
    store.readOnly = true;
    const frozen = await Workspace.open({ store });
    await expect(frozen.restore(bytes, async () => "replace")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    expect((await frozen.backup()).name).toMatch(/^ccedit-backup-/);
  });

  test("readBackup reports the manifest", async () => {
    const ws = await filled();
    const { manifest, cards } = readBackup((await ws.backup()).bytes);
    expect(manifest.cards).toEqual(["id-1", "id-2"]);
    expect(cards.every((c) => c.ok)).toBe(true);
  });
});
```

`packages/workspace/test/lock.test.ts` (a fake channel hub that delivers each message asynchronously to every other open channel, like `BroadcastChannel`, and a manual clock passed through the lock's `now`/`setInterval`/`clearInterval` options):
```ts
import { describe, expect, test } from "vitest";
import { EditorLock, type LockChannel, type LockState } from "../src/lock.ts";

/** In-memory BroadcastChannel stand-ins: a message reaches every other open channel, asynchronously. */
function hub() {
  const open = new Set<LockChannel>();
  const dead = new Set<LockChannel>();
  const channel = (): LockChannel => {
    const ch: LockChannel = {
      onmessage: null,
      postMessage(m) {
        if (dead.has(ch)) return;
        for (const other of open) if (other !== ch) queueMicrotask(() => other.onmessage?.({ data: structuredClone(m) }));
      },
      close() {
        open.delete(ch);
      },
    };
    open.add(ch);
    return ch;
  };
  /** The tab freezes: nothing it posts arrives any more (a crashed or suspended tab). */
  const kill = (ch: LockChannel) => dead.add(ch);
  return { channel, kill };
}

/** A clock and interval timers that move only when the test says so. */
function clock() {
  let t = 1000;
  let next = 1;
  const intervals = new Map<number, { fn: () => void; ms: number; at: number }>();
  const settle = () => new Promise<void>((r) => setTimeout(r, 0));
  const setInterval = ((fn: () => void, ms: number) => {
    const id = next++;
    intervals.set(id, { fn, ms, at: t + ms });
    return id;
  }) as unknown as typeof globalThis.setInterval;
  const clearInterval = ((id: number) => {
    intervals.delete(id);
  }) as unknown as typeof globalThis.clearInterval;
  async function advance(ms: number): Promise<void> {
    const end = t + ms;
    await settle();
    for (;;) {
      let soonest: { fn: () => void; ms: number; at: number } | undefined;
      for (const iv of intervals.values()) if (iv.at <= end && (!soonest || iv.at < soonest.at)) soonest = iv;
      if (!soonest) break;
      t = soonest.at;
      soonest.at += soonest.ms;
      soonest.fn();
      await settle();
    }
    t = end;
    await settle();
  }
  return { now: () => t, setInterval, clearInterval, advance, settle };
}

function tabs() {
  const h = hub();
  const c = clock();
  const make = (tabId: string, beforeHandOver?: () => Promise<void>) => {
    const channel = h.channel();
    const lock = new EditorLock(channel, {
      heartbeatMs: 100, timeoutMs: 300, now: c.now, setInterval: c.setInterval, clearInterval: c.clearInterval, tabId,
      ...(beforeHandOver ? { beforeHandOver } : {}),
    });
    return { lock, channel };
  };
  return { ...c, make, kill: h.kill };
}

describe("EditorLock", () => {
  test("the first tab becomes the editor after the timeout", async () => {
    const { make, advance } = tabs();
    const { lock } = make("a");
    let result: LockState | undefined;
    void lock.start().then((s) => (result = s));
    await advance(200);
    expect(result).toBeUndefined();
    expect(lock.state).toBe("read-only");
    await advance(100);
    expect(result).toBe("editor");
    expect(lock.state).toBe("editor");
  });

  test("a second tab opens read-only and stays so while the editor beats", async () => {
    const { make, advance, settle } = tabs();
    const a = make("a").lock;
    void a.start();
    await advance(300);
    const b = make("b").lock;
    let result: LockState | undefined;
    void b.start().then((s) => (result = s));
    await settle();
    await settle();
    expect(result).toBe("read-only");
    await advance(2000);
    expect([a.state, b.state]).toEqual(["editor", "read-only"]);
  });

  test("takeOver hands over after the editor has flushed", async () => {
    const order: string[] = [];
    const { make, advance } = tabs();
    const a = make("a", async () => {
      order.push("flush started");
      await new Promise((r) => setTimeout(r, 5));
      order.push("flushed");
    }).lock;
    void a.start();
    await advance(300);
    const b = make("b").lock;
    void b.start();
    await advance(100);
    a.onChange((s) => order.push(`a ${s}`));
    b.onChange((s) => order.push(`b ${s}`));
    b.takeOver();
    await new Promise((r) => setTimeout(r, 20));
    await advance(100);
    expect(order).toEqual(["flush started", "flushed", "a read-only", "b editor"]);
    expect([a.state, b.state]).toEqual(["read-only", "editor"]);
    await advance(2000);
    expect([a.state, b.state]).toEqual(["read-only", "editor"]);
  });

  test("when the editor leaves, a read-only tab becomes the editor", async () => {
    const { make, advance } = tabs();
    const a = make("a").lock;
    void a.start();
    await advance(300);
    const b = make("b").lock;
    void b.start();
    await advance(100);
    a.stop();
    await advance(100);
    expect(b.state).toBe("editor");
  });

  test("when the editor stops beating (crashed tab), the timeout promotes another", async () => {
    const { make, advance, kill } = tabs();
    const a = make("a");
    void a.lock.start();
    await advance(300);
    const b = make("b").lock;
    void b.start();
    await advance(100);
    kill(a.channel);
    await advance(250);
    expect(b.state).toBe("read-only");
    await advance(100);
    expect(b.state).toBe("editor");
  });

  test("two tabs starting together settle on one editor", async () => {
    const { make, advance } = tabs();
    const a = make("a").lock;
    const b = make("b").lock;
    void a.start();
    void b.start();
    await advance(1000);
    expect([a.state, b.state].sort()).toEqual(["editor", "read-only"]);
    expect(a.state).toBe("editor");
  });
});
```

`packages/workspace/test/property.test.ts`:
```ts
import { expect, test } from "vitest";
import fc from "fast-check";
import { getAt, pointer, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
import { Workspace } from "../src/workspace.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { jsonFile, pngWithAsset, v3Card } from "./fixtures.ts";

const RATING = "tags-rating:/data/rating";

const value: fc.Arbitrary<Json> = fc.oneof(
  fc.string({ maxLength: 8 }),
  fc.integer(),
  fc.boolean(),
  fc.constant(null),
  fc.array(fc.string({ maxLength: 4 }), { maxLength: 3 }),
  fc.dictionary(fc.constantFrom("x", "y"), fc.string({ maxLength: 4 }), { maxKeys: 2 }),
);

/** What a user might do; turned into ops against the card as it is at that moment. */
type Intent =
  | { t: "set"; field: "name" | "description" | "nickname"; v: string }
  | { t: "removeField"; field: "nickname" | "description" }
  | { t: "pushTag"; v: string }
  | { t: "insertTag"; at: number; v: string }
  | { t: "removeTag"; at: number }
  | { t: "setExt"; k: "a" | "b" | "c"; v: Json }
  | { t: "removeExt"; k: "a" | "b" | "c" }
  | { t: "several"; v: string }
  | { t: "reject" }
  | { t: "accept" };

const intent: fc.Arbitrary<Intent> = fc.oneof(
  fc.record({ t: fc.constant("set" as const), field: fc.constantFrom("name" as const, "description" as const, "nickname" as const), v: fc.string({ maxLength: 10 }) }),
  fc.record({ t: fc.constant("removeField" as const), field: fc.constantFrom("nickname" as const, "description" as const) }),
  fc.record({ t: fc.constant("pushTag" as const), v: fc.string({ maxLength: 6 }) }),
  fc.record({ t: fc.constant("insertTag" as const), at: fc.nat(5), v: fc.string({ maxLength: 6 }) }),
  fc.record({ t: fc.constant("removeTag" as const), at: fc.nat(5) }),
  fc.record({ t: fc.constant("setExt" as const), k: fc.constantFrom("a" as const, "b" as const, "c" as const), v: value }),
  fc.record({ t: fc.constant("removeExt" as const), k: fc.constantFrom("a" as const, "b" as const, "c" as const) }),
  fc.record({ t: fc.constant("several" as const), v: fc.string({ maxLength: 6 }) }),
  fc.constant({ t: "reject" as const }),
  fc.constant({ t: "accept" as const }),
);

const tagsOf = (card: JsonObject): Json[] => (getAt(card, "/data/tags") as Json[] | undefined) ?? [];

/** Perform one intent; returns false when it didn't apply (nothing to undo). */
async function perform(ws: Workspace, id: string, i: Intent): Promise<boolean> {
  const record = (await ws.card(id))!;
  const card = record.card;
  const ops: PatchOp[] = [];
  switch (i.t) {
    case "set":
      ops.push({ op: "add", path: pointer("data", i.field), value: i.v });
      break;
    case "removeField":
      ops.push({ op: "remove", path: pointer("data", i.field) });
      break;
    case "pushTag":
      ops.push({ op: "add", path: pointer("data", "tags", "-"), value: i.v });
      break;
    case "insertTag":
      ops.push({ op: "add", path: pointer("data", "tags", Math.min(i.at, tagsOf(card).length)), value: i.v });
      break;
    case "removeTag":
      if (!tagsOf(card).length) return false;
      ops.push({ op: "remove", path: pointer("data", "tags", i.at % tagsOf(card).length) });
      break;
    case "setExt":
      ops.push({ op: "add", path: pointer("data", "extensions", i.k), value: i.v });
      break;
    case "removeExt":
      ops.push({ op: "remove", path: pointer("data", "extensions", i.k) });
      break;
    case "several":
      ops.push(
        { op: "add", path: pointer("data", "tags", 0), value: i.v },
        { op: "add", path: pointer("data", "extensions", "a"), value: { nested: [i.v] } },
        { op: "replace", path: pointer("data", "extensions", "a", "nested", 0), value: `${i.v}!` },
        { op: "remove", path: pointer("data", "tags", 0) },
      );
      break;
    case "reject":
    case "accept":
      if (!record.upgrade?.pending.includes(RATING)) return false;
      await (i.t === "reject" ? ws.reject(id, RATING) : ws.accept(id, RATING));
      return true;
  }
  await ws.edit(id, ops, i.t);
  return true;
}

test("undoing every edit returns the imported card and sidecar; redoing them returns the edited one", async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(intent, { minLength: 1, maxLength: 25 }), async (intents) => {
      const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => "c" });
      await ws.importFiles([jsonFile("k.json", v3Card())]);
      const imported = structuredClone(await ws.card("c"));
      let done = 0;
      for (const i of intents) if (await perform(ws, "c", i)) done++;
      const edited = structuredClone(await ws.card("c"));
      for (let k = 0; k < done; k++) expect(await ws.undo("c")).toBe(true);
      expect(await ws.undo("c")).toBe(false);
      const back = (await ws.card("c"))!;
      expect(back.card).toEqual(imported!.card);
      expect(back.upgrade).toEqual(imported!.upgrade);
      for (let k = 0; k < done; k++) expect(await ws.redo("c")).toBe(true);
      const again = (await ws.card("c"))!;
      expect(again.card).toEqual(edited!.card);
      expect(again.upgrade).toEqual(edited!.upgrade);
    }),
    { numRuns: 60 },
  );
});

test("backup → restore is byte-identical for originals and deep-equal for cards, sidecars and binaries", async () => {
  const cardSpec = fc.record({
    name: fc.string({ minLength: 1, maxLength: 12 }),
    description: fc.string({ maxLength: 30 }),
    png: fc.boolean(),
    fileName: fc.constantFrom("a.json", "b.png", "with space.json", "ünï.png", "x"),
    edits: fc.array(fc.string({ maxLength: 8 }), { maxLength: 3 }),
    decide: fc.constantFrom("none" as const, "accept" as const, "reject" as const, "finish" as const),
  });
  await fc.assert(
    fc.asyncProperty(fc.array(cardSpec, { minLength: 1, maxLength: 4 }), async (specs) => {
      let n = 0;
      const ws = await Workspace.open({ store: new MemoryStore(), uuid: () => `id-${++n}`, now: () => "2026-11-22T12:00:00.000Z" });
      for (const s of specs) {
        const data = { name: s.name, description: s.description };
        const bytes = s.png ? pngWithAsset(data) : jsonFile("x", v3Card(data)).bytes;
        const { imported } = await ws.importFiles([{ name: s.fileName, bytes }]);
        const id = imported[0];
        if (!id) continue; // the same card twice is a duplicate
        for (const e of s.edits) await ws.edit(id, [{ op: "add", path: "/data/creator_notes", value: e }], "Notes");
        if (s.decide !== "none") await (s.decide === "reject" ? ws.reject(id, RATING) : ws.accept(id, RATING));
        if (s.decide === "finish") await ws.finishReview(id);
      }
      const { bytes } = await ws.backup();
      const other = await Workspace.open({ store: new MemoryStore() });
      const result = await other.restore(bytes, async () => "replace");
      const ids = (await ws.summaries()).map((s) => s.id);
      expect(result.imported.sort()).toEqual([...ids].sort());
      expect(result.failed).toEqual([]);
      for (const id of ids) {
        const a = (await ws.original(id))!;
        const b = (await other.original(id))!;
        expect(b.bytes.length).toBe(a.bytes.length);
        expect(b.bytes.every((x, i) => x === a.bytes[i])).toBe(true);
        expect(b).toEqual(a);
        expect(await other.card(id)).toEqual(await ws.card(id));
        expect(await other.binaries(id)).toEqual(await ws.binaries(id));
      }
    }),
    { numRuns: 25 },
  );
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run packages/workspace/test/export.test.ts packages/workspace/test/backup.test.ts packages/workspace/test/lock.test.ts packages/workspace/test/property.test.ts`
Expected: `export.test.ts`, `backup.test.ts` and `lock.test.ts` fail to load `../src/export.ts`, `../src/backup.ts`, `../src/lock.ts`; the backup property fails with `ws.backup is not a function`; the undo property passes already (it exercises Tasks 6–7).

- [ ] **Step 3: Implement**

`packages/workspace/src/export.ts`:
```ts
import { zipSync } from "fflate";
import { outputName, writeV4, type Binaries, type JsonObject, type OutputFormat } from "@ccedit/core";
import type { CardId, OriginalRecord } from "./types.ts";
import type { ExportResult } from "./workspace.ts";

export const EXPORT_ZIP = "ccedit-export.zip";

export interface ExportItem {
  id: CardId;
  /** Shown in the failure list. */
  name: string;
  kind: "card" | "lorebook";
  card: JsonObject;
  binaries: Binaries;
  original: OriginalRecord;
}

/** `name`, or `name` with -2, -3, … before its extension, whichever is not yet in `taken` (which it joins). */
export function uniqueName(name: string, taken: Set<string>): string {
  let out = name;
  if (taken.has(out)) {
    const dot = name.lastIndexOf(".");
    const cut = dot > 0 ? dot : name.length;
    for (let n = 2; taken.has(out); n++) out = `${name.slice(0, cut)}-${n}${name.slice(cut)}`;
  }
  taken.add(out);
  return out;
}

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
  }
  if (requested <= 1 || written.length === 0) return { files: written, failed };
  return { files: [{ name: EXPORT_ZIP, bytes: zipSync(Object.fromEntries(written.map((f) => [f.name, f.bytes]))) }], failed };
}
```

`packages/workspace/src/backup.ts`:
```ts
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex } from "@noble/hashes/utils.js";
import { isObject } from "@ccedit/core";
import { binariesFrom, binaryEntries } from "./store.ts";
import type { CardId, CardRecord, OriginalRecord, StoredCard, UpgradeSidecar } from "./types.ts";

export const BACKUP_FORMAT = 1;
export const MANIFEST = "ccedit-backup.json";

export interface BackupManifest {
  format: number;
  created: string;
  cards: CardId[];
}

/** What cards/<id>/card.json holds: the record without its sidecar, and the original without its bytes. */
interface CardFile {
  record: Omit<CardRecord, "upgrade">;
  original: Omit<OriginalRecord, "bytes">;
}

export class BackupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BackupError";
  }
}

/**
 * A binaries key as one file name: percent-encoding (encodeURIComponent) with "." also encoded, plus ".bin". The
 * result holds only [A-Za-z0-9-_!~*'()%] before ".bin", so no key can make a "/" a "." or ".." segment, or an empty
 * name: every key stays inside its binaries/ folder and round-trips exactly.
 */
export function encodeKey(key: string): string {
  return `${encodeURIComponent(key).replace(/\./g, "%2E")}.bin`;
}

/** The key of a name made by encodeKey, or undefined for any other name. */
export function decodeKey(name: string): string | undefined {
  if (!/^[A-Za-z0-9\-_!~*'()%]*\.bin$/.test(name)) return undefined;
  try {
    return decodeURIComponent(name.slice(0, -".bin".length));
  } catch {
    return undefined;
  }
}

const ID = /^[A-Za-z0-9_-]{1,128}$/;
const SAFE_FILE = /^[^/\\\u0000-\u001f]+$/;

/** The original's file name as one path segment: itself when safe, else encoded like a binaries key. */
const originalName = (fileName: string): string =>
  SAFE_FILE.test(fileName) && fileName !== "." && fileName !== ".." ? fileName : encodeKey(fileName);

const json = (value: unknown): Uint8Array => strToU8(`${JSON.stringify(value, null, 2)}\n`);

/** The backup zip of spec §4.4. Card ids must be plain ids (they name folders). */
export function backupZip(cards: readonly StoredCard[], created: string): Uint8Array {
  const files: Record<string, Uint8Array> = {};
  const manifest: BackupManifest = { format: BACKUP_FORMAT, created, cards: cards.map((c) => c.record.id) };
  files[MANIFEST] = json(manifest);
  for (const { record, original, binaries } of cards) {
    if (!ID.test(record.id)) throw new BackupError(`The card id ${JSON.stringify(record.id)} can't name a folder.`);
    const dir = `cards/${record.id}/`;
    const { upgrade, ...plain } = record;
    const { bytes, ...meta } = original;
    const cardFile: CardFile = { record: plain, original: meta };
    files[`${dir}card.json`] = json(cardFile);
    if (upgrade) files[`${dir}sidecar.json`] = json(upgrade);
    files[`${dir}original/${originalName(original.fileName)}`] = bytes;
    for (const [key, data] of binaryEntries(binaries)) files[`${dir}binaries/${encodeKey(key)}`] = data;
  }
  return zipSync(files);
}

export type BackupCard = { ok: true; card: StoredCard } | { ok: false; id: string; fileName: string; reason: string };

const parse = (bytes: Uint8Array | undefined, what: string): unknown => {
  if (!bytes) throw new Error(`${what} is missing.`);
  try {
    return JSON.parse(strFromU8(bytes));
  } catch {
    throw new Error(`${what} is not JSON.`);
  }
};

function readCard(files: Record<string, Uint8Array>, id: string): StoredCard {
  if (!ID.test(id)) throw new Error("The card id is not a plain id.");
  const dir = `cards/${id}/`;
  const cardFile = parse(files[`${dir}card.json`], "card.json");
  if (!isObject(cardFile) || !isObject(cardFile.record) || !isObject(cardFile.original)) throw new Error("card.json has the wrong shape.");
  const record = cardFile.record as unknown as Omit<CardRecord, "upgrade">;
  const meta = cardFile.original as unknown as Omit<OriginalRecord, "bytes">;
  if (record.id !== id || (record.kind !== "card" && record.kind !== "lorebook") || !isObject(record.card) || !isObject(record.summary)) {
    throw new Error("card.json has the wrong shape.");
  }
  if (typeof meta.fileName !== "string" || typeof meta.sha256 !== "string") throw new Error("card.json has no original file name or fingerprint.");
  const bytes = files[`${dir}original/${originalName(meta.fileName)}`];
  if (!bytes) throw new Error("The original file is missing.");
  if (bytesToHex(sha256(bytes)) !== meta.sha256) throw new Error("The original file doesn't match its fingerprint.");
  const sidecarBytes = files[`${dir}sidecar.json`];
  const upgrade = sidecarBytes ? (parse(sidecarBytes, "sidecar.json") as UpgradeSidecar) : undefined;
  const entries: [string, Uint8Array][] = [];
  for (const [path, data] of Object.entries(files)) {
    if (!path.startsWith(`${dir}binaries/`)) continue;
    const key = decodeKey(path.slice(`${dir}binaries/`.length));
    if (key === undefined) throw new Error(`${path} is not a binaries file this editor writes.`);
    entries.push([key, data]);
  }
  return {
    record: { ...record, ...(upgrade ? { upgrade } : {}) },
    original: { ...meta, bytes },
    binaries: binariesFrom(entries),
  };
}

/** Read a backup zip. Throws BackupError when the file as a whole can't be used; a bad card fails only itself. */
export function readBackup(bytes: Uint8Array): { manifest: BackupManifest; cards: BackupCard[] } {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(bytes);
  } catch {
    throw new BackupError("This file is not a zip archive, so it is not a workspace backup.");
  }
  let manifest: unknown;
  try {
    manifest = parse(files[MANIFEST], MANIFEST);
  } catch {
    throw new BackupError(`This zip has no readable ${MANIFEST}, so it is not a workspace backup.`);
  }
  if (!isObject(manifest) || typeof manifest.format !== "number" || !Array.isArray(manifest.cards) || !manifest.cards.every((c) => typeof c === "string")) {
    throw new BackupError(`${MANIFEST} has the wrong shape.`);
  }
  if (manifest.format > BACKUP_FORMAT) {
    throw new BackupError(`This backup was made by a newer version of the editor (format ${manifest.format}); this one reads format ${BACKUP_FORMAT}.`);
  }
  const ids = manifest.cards as string[];
  const cards = ids.map((id): BackupCard => {
    try {
      return { ok: true, card: readCard(files, id) };
    } catch (e) {
      return { ok: false, id, fileName: `cards/${id}`, reason: e instanceof Error ? e.message : String(e) };
    }
  });
  return { manifest: { format: manifest.format, created: typeof manifest.created === "string" ? manifest.created : "", cards: ids }, cards };
}

/** The card under another id (restore's "keep both"). */
export function withId(card: StoredCard, id: CardId): StoredCard {
  return { ...card, record: { ...card.record, id, summary: { ...card.record.summary, id } } };
}
```

`packages/workspace/src/lock.ts`. Protocol over the channel: `hello` (a tab joins), `heartbeat` (the editor, every `heartbeatMs`, with the time it became editor), `takeover` (a read-only tab asks), `handover` (the editor names its successor after `beforeHandOver`), `bye` (the editor leaves). `beforeHandOver` and the `tabId` getter are the approved additions to the contract:
```ts
/** The part of BroadcastChannel the lock uses; the web app passes `new BroadcastChannel("ccedit-lock")`. */
export interface LockChannel {
  postMessage(m: unknown): void;
  onmessage: ((e: { data: unknown }) => void) | null;
  close(): void;
}

export type LockState = "editor" | "read-only";

export interface EditorLockOptions {
  heartbeatMs?: number;
  timeoutMs?: number;
  now?: () => number;
  setInterval?: typeof globalThis.setInterval;
  clearInterval?: typeof globalThis.clearInterval;
  tabId?: string;
  /** Runs in the editing tab when another tab takes over, before it hands over (the web app passes workspace.flush). */
  beforeHandOver?: () => Promise<void>;
}

type Message =
  | { type: "hello"; tab: string }
  | { type: "heartbeat"; tab: string; since: number }
  | { type: "takeover"; tab: string }
  | { type: "handover"; tab: string; to: string }
  | { type: "bye"; tab: string };

const TYPES = new Set(["hello", "heartbeat", "takeover", "handover", "bye"]);
const isMessage = (m: unknown): m is Message =>
  typeof m === "object" && m !== null && TYPES.has((m as { type?: unknown }).type as string) && typeof (m as { tab?: unknown }).tab === "string";

/**
 * One editing tab per browser profile. The editor posts a heartbeat every heartbeatMs; a tab that hears none for
 * timeoutMs becomes the editor. A new tab asks ("hello") and stays read-only if an editor answers. takeOver() asks
 * the editor to hand over: it runs beforeHandOver (flushing its autosave), then names the new editor and turns
 * read-only. Two editors (simultaneous start) settle on the one that became editor first, then the lower tab id.
 * A tab that becomes the editor must re-read the workspace from storage: the other tab may have changed it.
 */
export class EditorLock {
  readonly #channel: LockChannel;
  readonly #tab: string;
  readonly #heartbeatMs: number;
  readonly #timeoutMs: number;
  readonly #now: () => number;
  readonly #setInterval: (fn: () => void, ms: number) => unknown;
  readonly #clearInterval: (handle: unknown) => void;
  readonly #beforeHandOver: (() => Promise<void>) | undefined;
  readonly #listeners = new Set<(s: LockState) => void>();
  #state: LockState = "read-only";
  #since = 0;
  #lastSeen = Number.NEGATIVE_INFINITY;
  #startedAt = 0;
  #decided = false;
  #handingOver = false;
  #timer: unknown;
  #resolveStart: ((s: LockState) => void) | undefined;

  constructor(channel: LockChannel, options: EditorLockOptions = {}) {
    this.#channel = channel;
    this.#tab = options.tabId ?? globalThis.crypto.randomUUID();
    this.#heartbeatMs = options.heartbeatMs ?? 1000;
    this.#timeoutMs = options.timeoutMs ?? 3000;
    this.#now = options.now ?? (() => Date.now());
    const si = options.setInterval ?? globalThis.setInterval;
    const ci = options.clearInterval ?? globalThis.clearInterval;
    // Called as plain functions: a browser's window.setInterval throws when called on another object.
    this.#setInterval = (fn, ms) => si.call(globalThis, fn, ms);
    this.#clearInterval = (handle) => ci.call(globalThis, handle as Parameters<typeof globalThis.clearInterval>[0]);
    this.#beforeHandOver = options.beforeHandOver;
    channel.onmessage = (e) => this.#receive(e.data);
  }

  get state(): LockState {
    return this.#state;
  }

  get tabId(): string {
    return this.#tab;
  }

  /** Join: resolves "read-only" when an editor answers, or "editor" after timeoutMs of silence. */
  start(): Promise<LockState> {
    this.#startedAt = this.#now();
    const started = new Promise<LockState>((resolve) => (this.#resolveStart = resolve));
    this.#timer = this.#setInterval(() => this.#tick(), this.#heartbeatMs);
    this.#post({ type: "hello", tab: this.#tab });
    return started;
  }

  /** Ask the editing tab to hand over. Without an answer, the timeout makes this tab the editor anyway. */
  takeOver(): void {
    if (this.#state === "editor") return;
    this.#post({ type: "takeover", tab: this.#tab });
  }

  onChange(listener: (s: LockState) => void): () => void {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  /** Leave: stop the heartbeat and tell the others, so a read-only tab can become the editor. */
  stop(): void {
    if (this.#timer !== undefined) this.#clearInterval(this.#timer);
    this.#timer = undefined;
    if (this.#state === "editor") this.#post({ type: "bye", tab: this.#tab });
    this.#channel.onmessage = null;
    this.#channel.close();
  }

  #post(m: Message): void {
    this.#channel.postMessage(m);
  }

  #heartbeat(): void {
    this.#post({ type: "heartbeat", tab: this.#tab, since: this.#since });
  }

  #become(state: LockState): void {
    if (!this.#decided) {
      this.#decided = true;
      this.#resolveStart?.(state);
    }
    if (state === this.#state) return;
    this.#state = state;
    if (state === "editor") {
      this.#since = this.#now();
      this.#heartbeat();
    }
    for (const l of [...this.#listeners]) l(state);
  }

  #tick(): void {
    if (this.#state === "editor") {
      this.#heartbeat();
      return;
    }
    const now = this.#now();
    const quiet = now - this.#lastSeen >= this.#timeoutMs;
    if (quiet && (this.#decided || now - this.#startedAt >= this.#timeoutMs)) this.#become("editor");
  }

  #receive(data: unknown): void {
    if (!isMessage(data) || data.tab === this.#tab) return;
    switch (data.type) {
      case "hello":
        if (this.#state === "editor") this.#heartbeat();
        break;
      case "heartbeat":
        if (this.#state === "editor") {
          // Two editors: the earlier one stays, ties go to the lower tab id.
          const theyWin = data.since < this.#since || (data.since === this.#since && data.tab < this.#tab);
          if (!theyWin) {
            this.#heartbeat();
            break;
          }
        }
        this.#lastSeen = this.#now();
        this.#become("read-only");
        break;
      case "takeover":
        if (this.#state === "editor" && !this.#handingOver) void this.#handOver(data.tab);
        break;
      case "handover":
        if (data.to === this.#tab) this.#become("editor");
        else this.#lastSeen = this.#now();
        break;
      case "bye":
        this.#lastSeen = Number.NEGATIVE_INFINITY;
        break;
    }
  }

  async #handOver(to: string): Promise<void> {
    this.#handingOver = true;
    try {
      await this.#beforeHandOver?.();
    } catch {
      // The hand-over still happens; the save state shows what didn't reach storage.
    }
    this.#lastSeen = this.#now();
    this.#post({ type: "handover", tab: this.#tab, to });
    this.#become("read-only");
    this.#handingOver = false;
  }
}
```

`packages/workspace/src/workspace.ts`: replace every import line at the top of the file (everything before `export interface ImportResult`) with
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
import { decisionStep, editOps, judgementOf, pendingInStep, rejectOps, requirePending } from "./review.ts";
import type { Store } from "./store.ts";
import { summarize } from "./summary.ts";
import type { CardId, CardRecord, CardSummary, Decision, OriginalRecord, SaveState, StorageMode, StoredCard, UpgradeSidecar } from "./types.ts";
```
then insert the following block immediately before the line `  /** Delete the workspace copies (record, original, binaries). Imported files elsewhere are not touched. */`:
```ts
  /** V4 files for `ids` (working copies, so unsaved edits are included); see exportCards. */
  async exportV4(ids: CardId[], options: { format: OutputFormat; provenance: boolean }): Promise<ExportResult> {
    const items: ExportItem[] = [];
    const missing: ExportResult["failed"] = [];
    for (const id of ids) {
      const w = await this.#working(id);
      const original = await this.#store.getOriginal(id);
      if (!w || !original) {
        missing.push({ id, name: w?.record.summary.name ?? id, reason: "The card is no longer in the workspace." });
        continue;
      }
      items.push({ id, name: w.record.summary.name || original.fileName, kind: w.record.kind, card: w.record.card, binaries: await this.#store.getBinaries(id), original });
    }
    const result = exportCards(items, ids.length, options);
    return { files: result.files, failed: [...missing, ...result.failed] };
  }

  /** Every card (working copy, original, binaries) as one zip (spec §4.4). */
  async backup(): Promise<{ name: string; bytes: Uint8Array }> {
    const cards: StoredCard[] = [];
    for (const s of await this.summaries()) {
      const w = await this.#working(s.id);
      const original = await this.#store.getOriginal(s.id);
      if (!w || !original) throw new Error(`Card ${s.id} is missing its ${w ? "original" : "record"}; the backup was not made.`);
      cards.push({ record: w.record, original, binaries: await this.#store.getBinaries(s.id) });
    }
    const now = this.#now();
    return { name: `ccedit-backup-${now.slice(0, 10)}.zip`, bytes: backupZip(cards, now) };
  }

  /**
   * Add the cards of a backup. An id already here asks `onConflict`: "replace" overwrites that card (its unsaved
   * edits and history are dropped), "keep-both" restores under a new id. Throws BackupError for a file that isn't a
   * backup or has a newer format; a bad card fails only itself.
   */
  async restore(bytes: Uint8Array, onConflict: (id: CardId, name: string) => Promise<"replace" | "keep-both">): Promise<ImportResult> {
    this.#writable();
    const backup = readBackup(bytes);
    const result: ImportResult = { imported: [], duplicates: [], failed: [] };
    for (const entry of backup.cards) {
      if (!entry.ok) {
        result.failed.push({ fileName: entry.fileName, reason: entry.reason });
        continue;
      }
      let card = entry.card;
      const id = card.record.id;
      if (this.#open.has(id) || (await this.#store.getRecord(id))) {
        if ((await onConflict(id, card.record.summary.name)) === "keep-both") card = withId(card, this.#uuid());
        else {
          await this.#autosave.flush(id);
          this.#autosave.forget(id);
          this.#open.delete(id);
        }
      }
      try {
        await this.#store.putCard(card);
      } catch (e) {
        result.failed.push({ fileName: card.original.fileName, reason: `The workspace couldn't store it: ${message(e)}` });
        continue;
      }
      result.imported.push(card.record.id);
      this.#events.emit({ type: "cardChanged", id: card.record.id });
    }
    if (result.imported.length) this.#events.emit({ type: "listChanged" });
    return result;
  }
```

`packages/workspace/src/index.ts` (whole file):
```ts
export * from "./types.ts";
export * from "./store.ts";
export { MemoryStore } from "./memory-store.ts";
export { IdbStore, ReadOnlyStoreError, StoreClosedError, copyForward, MIGRATIONS, SCHEMA_VERSION, DB_NAME, type Migration, type IdbStoreOptions } from "./idb-store.ts";
export { openStore, requestPersist, PROBE_DB, type OpenStoreOptions } from "./open.ts";
export { summarize } from "./summary.ts";
export { Emitter } from "./events.ts";
export { History, HISTORY_CAP, applyWithInverse, type HistoryEntry, type DecisionStep, type DecisionState } from "./history.ts";
export { Autosave, type Timers } from "./autosave.ts";
export { Workspace, ReadOnlyWorkspaceError, type ImportResult, type ExportResult, type WorkspaceEvent, type WorkspaceOptions } from "./workspace.ts";
export { canonicalJson, decisionKey, decisionsFileOf, encodeDecisions, type DecisionsFile } from "./decisions.ts";
export { editPath, pendingInStep } from "./review.ts";
export { exportCards, uniqueName, EXPORT_ZIP, type ExportItem } from "./export.ts";
export { backupZip, readBackup, encodeKey, decodeKey, withId, BackupError, BACKUP_FORMAT, MANIFEST, type BackupManifest, type BackupCard } from "./backup.ts";
export { EditorLock, type LockChannel, type LockState, type EditorLockOptions } from "./lock.ts";
```

- [ ] **Step 4: Run, expect PASS**

Run: `pnpm vitest run packages/workspace/test && pnpm typecheck`
Expected: all pass (148 tests including the purity test); typecheck exits 0.

- [ ] **Step 5: Commit**

```bash
git add packages/workspace/src packages/workspace/test
git commit -m "Add V4 export, workspace backup and restore, and the editing-tab lock"
```

---

### Task 9: Web shell: workspace context, layout, card list, import, banners

**Goal:** The page opens the workspace and the single-editing-tab lock, shows the three-column layout (tabs below 900 px) with the card list, import by drop / picker / paste, the memory and save-failed banners, the read-only notice, per-panel error boundaries, a status bar with storage used, theme switching and keyboard undo/redo.

**Files:**
- Create: `apps/web/src/state/selection.ts`
- Create: `apps/web/src/state/WorkspaceContext.tsx`
- Create: `apps/web/src/state/useUndoKeys.ts`
- Create: `apps/web/src/download.ts`
- Create: `apps/web/src/layout/theme.ts`
- Create: `apps/web/src/layout/ThemeToggle.tsx`
- Create: `apps/web/src/layout/Columns.tsx`
- Create: `apps/web/src/layout/VirtualList.tsx`
- Create: `apps/web/src/layout/StatusBar.tsx`
- Create: `apps/web/src/list/filter.ts`
- Create: `apps/web/src/list/Thumbnail.tsx`
- Create: `apps/web/src/list/CardList.tsx`
- Create: `apps/web/src/list/ImportZone.tsx`
- Create: `apps/web/src/banners/BackupButton.tsx`
- Create: `apps/web/src/banners/StorageBanner.tsx`
- Create: `apps/web/src/banners/LockNotice.tsx`
- Create: `apps/web/src/ErrorBoundary.tsx`
- Create: `apps/web/src/styles/tokens.css`
- Create: `apps/web/src/styles/app.css`
- Create: `apps/web/src/Toolbar.tsx`
- Create: `apps/web/test/helpers.tsx`
- Create: `apps/web/test/banners.test.tsx`
- Modify: `apps/web/src/App.tsx` (replace Task 0's placeholder: open the workspace and lock, render the shell)
- Modify: `apps/web/src/main.tsx` (import the styles, apply the stored theme, render `<App />`)
- Modify: `apps/web/test/App.test.tsx` (replace Task 0's smoke test with the shell tests)

**Acceptance Criteria:**
- [ ] `App` opens `Workspace.open()` and an `EditorLock` over `BroadcastChannel("ccedit-lock")` with `beforeHandOver: () => workspace.flush()` (or uses those passed; `lock={null}` = no lock) and renders `WorkspaceProvider({ workspace, lock, children })`, which exposes `useWorkspace`, `useSummaries`, `useCard`, `useSaveState`, `useStorageMode`, `useLock`, `useSelection` (`{ selected, current, … }`).
- [ ] Every editing control is read-only until the lock settles, while another tab edits, and when `workspace.readOnly` (with the banner "This workspace was saved by a newer version of the editor; it is open read-only.").
- [ ] The lock going read-only → editor calls `workspace.reload()` and re-reads everything; `lock.stop()` runs on unmount and on `pagehide`. Switching cards and hiding the page flush autosave (§4.2). `navigator.storage.persist()` is requested without being awaited.
- [ ] Three columns; below 900 px the tabs List / Editor / Review.
- [ ] The card list (virtualised) shows per row a thumbnail (object URL of `binaries.image`) or the initial, the name, `<form> → V4`, and badges with count, icon and words ("3 to review", "1 error"); filters needs review, has errors, source form; search by name and creator; multi-select; Remove… confirms in a dialog naming the cards.
- [ ] Import: drop anywhere, the Import button (`<input type="file" multiple>`), and pasting JSON outside a text field as `pasted.json`; failed files and duplicates are rows with the reason and a Dismiss button; the other files still import.
- [ ] Memory mode shows the §3.2 banner text verbatim with "Back up workspace"; a failed save shows a banner offering the backup; a second tab shows the read-only notice with "Take over".
- [ ] Each panel has an error boundary whose message offers "Back up workspace"; the backup downloads through `download()` (a Blob URL, never a writable handle).
- [ ] The theme toggle cycles system → light → dark via `data-theme` on `<html>`, remembered under `localStorage["ccedit-theme"]` (UI preference only).
- [ ] Ctrl/Cmd+Z undoes and Shift+Ctrl/Cmd+Z (or Ctrl+Y) redoes the selected card's last edit, after committing any text still being typed.
- [ ] The header's `<h1>` is "Character Card Editor"; the status bar shows the storage mode, the selected card's save state, storage used and `<span data-testid="core-version">core {CORE_VERSION}</span>` (Task 1's e2e checks both).

- [ ] The header's last child is `<Toolbar />` from a stub `src/Toolbar.tsx` that Task 14 replaces.

**Verify:** `pnpm vitest run --project web apps/web/test/App.test.tsx apps/web/test/banners.test.tsx` → `Test Files  2 passed (2)`, `Tests  14 passed (14)`; `pnpm typecheck` → exit 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

The helpers give each test a real `Workspace` over `MemoryStore` and a real `EditorLock` over a real `BroadcastChannel` with its own name and short timings. jsdom has no layout, so the helpers give elements a client size for the virtualised lists.


`apps/web/test/helpers.tsx` (create):

```tsx
import { afterEach, expect } from "vitest";
import type { ReactNode } from "react";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { EditorLock, MemoryStore, Workspace, type CardId, type LockChannel } from "@ccedit/workspace";
import { WorkspaceProvider, broadcastLockChannel } from "../src/state/WorkspaceContext.tsx";

// jsdom has no layout: give scroll containers a height so the virtualised lists render rows.
Object.defineProperty(HTMLElement.prototype, "clientHeight", { configurable: true, get: () => 800 });
Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 600 });

const channels: LockChannel[] = [];
let n = 0;
afterEach(() => {
  cleanup(); // unmount first: the providers stop their locks before the channels close
  for (const c of channels.splice(0)) c.close();
});

export const openWorkspace = (): Promise<Workspace> => Workspace.open({ store: new MemoryStore() });

/** A real EditorLock over a real BroadcastChannel; a fresh channel name per call unless one is given. */
export function testLock(name = `ccedit-lock-test-${++n}-${Math.random()}`): EditorLock {
  const channel = broadcastLockChannel(name);
  channels.push(channel);
  return new EditorLock(channel, { heartbeatMs: 20, timeoutMs: 60 });
}

export const encode = (v: unknown): Uint8Array => new TextEncoder().encode(JSON.stringify(v));

/** A V2 card; its "nsfw" tag gives one judgement (tags-rating) and entry 0's secondary keys one loss. */
export function v2Card(data: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    spec: "chara_card_v2", spec_version: "2.0",
    data: {
      name: "Aria", creator: "Sam", description: "Desc of {{char}}", personality: "", scenario: "", mes_example: "",
      system_prompt: "", post_history_instructions: "", creator_notes: "", tags: ["nsfw", "fantasy"], character_version: "1",
      first_mes: "Hello {{user}}", alternate_greetings: ["Alt one", "Alt two"], extensions: {},
      character_book: {
        entries: [
          { id: 1, keys: ["castle"], content: "The castle.", enabled: true, insertion_order: 1, secondary_keys: ["x"], selective: false, extensions: {} },
          { id: 2, keys: ["tower"], content: "@@depth 2\n\nThe tower.", enabled: true, insertion_order: 2, extensions: {} },
        ],
      },
      ...data,
    },
  };
}

/** A V1 card (no data wrapper, no judgements). */
export const v1Card = (name: string, creator = "Kim"): Record<string, unknown> => ({
  name, description: "", personality: "", scenario: "", first_mes: "Hi", mes_example: "", creator,
});

export async function importCard(ws: Workspace, card: unknown, fileName = "aria.json"): Promise<CardId> {
  const r = await ws.importFiles([{ name: fileName, bytes: encode(card) }]);
  const id = r.imported[0];
  if (id === undefined) throw new Error(`import failed: ${JSON.stringify(r)}`);
  return id;
}

/** Render `ui` inside a provider over `workspace` with a fresh test lock; resolves once this tab is the editor. */
export async function renderWithWorkspace(workspace: Workspace, ui: ReactNode) {
  const lock = testLock();
  const result = render(<WorkspaceProvider workspace={workspace} lock={lock}>{ui}</WorkspaceProvider>);
  await waitFor(() => expect(lock.state).toBe("editor"));
  return result;
}

/** The CodeMirror view behind a CodeField, found by the field's accessible name. */
export function codeView(name: string): EditorView {
  const content = screen.getByRole("textbox", { name });
  const view = EditorView.findFromDOM(content.closest<HTMLElement>(".cm-editor")!);
  if (!view) throw new Error(`no CodeMirror view for ${name}`);
  return view;
}

/** Replace a CodeField's whole text as typing would (the field then commits after its debounce). */
export function typeCode(name: string, text: string): void {
  const view = codeView(name);
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, userEvent: "input.type" });
}
```

`apps/web/test/App.test.tsx` (replace):

```tsx
import { describe, expect, test } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { CORE_VERSION, getAt } from "@ccedit/core";
import { App } from "../src/App.tsx";
import { MEMORY_BANNER } from "../src/banners/StorageBanner.tsx";
import { formatBytes } from "../src/layout/StatusBar.tsx";
import { encode, importCard, openWorkspace, testLock, v1Card, v2Card } from "./helpers.tsx";

async function setup() {
  const workspace = await openWorkspace();
  const user = userEvent.setup();
  render(<App workspace={workspace} lock={testLock()} />);
  // The lock settles (this tab is the only one, so it becomes the editor) and Import is enabled.
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(false));
  return { workspace, user };
}

const file = (name: string, v: unknown) => new File([encode(v) as Uint8Array<ArrayBuffer>], name, { type: "application/json" });
const cards = () => screen.getByRole("list", { name: "Cards" });

describe("shell", () => {
  test("Import takes several files; each card is a row with source form and badges", async () => {
    const { user } = await setup();
    await user.upload(screen.getByTestId("import-input"), [file("aria.json", v2Card()), file("bob.json", v1Card("Bob"))]);
    const list = await screen.findByRole("list", { name: "Cards" });
    await within(list).findByText("Aria");
    expect(within(list).getByText("Bob")).toBeTruthy();
    expect(within(list).getByText("v2 → V4")).toBeTruthy();
    expect(within(list).getByText("v1 → V4")).toBeTruthy();
    expect(within(list).getByText(/1 to review/)).toBeTruthy();
  });

  test("a file that fails and a duplicate each get a dismissible row; the others import", async () => {
    const { user } = await setup();
    await user.upload(screen.getByTestId("import-input"), [file("aria.json", v2Card())]);
    await within(await screen.findByRole("list", { name: "Cards" })).findByText("Aria");
    await user.upload(screen.getByTestId("import-input"), [
      new File(["{ not json"], "bad.json", { type: "application/json" }),
      file("copy-of-aria.json", v2Card()),
    ]);
    const problems = await screen.findByRole("list", { name: "Import problems" });
    const rows = within(problems).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toMatch(/^✖ bad\.json couldn't be imported: /);
    expect(rows[1]!.textContent).toContain("copy-of-aria.json is already in the workspace");
    await user.click(screen.getByRole("button", { name: "Dismiss bad.json" }));
    expect(within(problems).getAllByRole("listitem")).toHaveLength(1);
    expect(within(cards()).getAllByRole("listitem")).toHaveLength(1);
  });

  test("pasting card JSON outside a field imports it as pasted.json", async () => {
    const { user, workspace } = await setup();
    await user.paste(JSON.stringify(v2Card({ name: "Pasty" })));
    await within(await screen.findByRole("list", { name: "Cards" })).findByText("Pasty");
    const [summary] = await workspace.summaries();
    expect((await workspace.original(summary!.id))?.fileName).toBe("pasted.json");
  });

  test("filters: search by name and creator, needs review, source form", async () => {
    const { user, workspace } = await setup();
    await importCard(workspace, v2Card(), "aria.json");
    await importCard(workspace, v1Card("Bob"), "bob.json");
    await within(await screen.findByRole("list", { name: "Cards" })).findByText("Bob");
    const names = () => within(cards()).getAllByRole("listitem").map((li) => li.querySelector(".card-name")?.textContent);

    const search = screen.getByRole("searchbox", { name: "Search name or creator" });
    await user.type(search, "SAM"); // Aria's creator, any case
    expect(names()).toEqual(["Aria"]);
    await user.clear(search);
    await user.type(search, "bo");
    expect(names()).toEqual(["Bob"]);
    await user.clear(search);
    await user.click(screen.getByRole("checkbox", { name: "Needs review" }));
    expect(names()).toEqual(["Aria"]);
    await user.click(screen.getByRole("checkbox", { name: "Needs review" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Source form" }), "v1");
    expect(names()).toEqual(["Bob"]);
  });

  test("Remove… confirms, naming the cards, and removes only the workspace copies", async () => {
    const { user, workspace } = await setup();
    await importCard(workspace, v2Card(), "aria.json");
    await importCard(workspace, v1Card("Bob"), "bob.json");
    await within(await screen.findByRole("list", { name: "Cards" })).findByText("Bob");
    await user.click(screen.getByRole("checkbox", { name: "Select Aria" }));
    await user.click(screen.getByRole("button", { name: "Remove…" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("heading").textContent).toBe("Remove this card?");
    expect(within(dialog).getAllByRole("listitem").map((li) => li.textContent)).toEqual(["Aria"]);
    await user.click(within(dialog).getByRole("button", { name: "Remove" }));
    await waitFor(() => expect(within(cards()).queryByText("Aria")).toBeNull());
    expect((await workspace.summaries()).map((s) => s.name)).toEqual(["Bob"]);
  });

  test("Ctrl+Z / Shift+Ctrl+Z undo and redo the selected card's last edit", async () => {
    const { user, workspace } = await setup();
    const id = await importCard(workspace, v2Card());
    await user.click(await within(await screen.findByRole("list", { name: "Cards" })).findByText("Aria"));
    const name = async () => getAt((await workspace.card(id))!.card, "/data/name");
    await workspace.edit(id, [{ op: "add", path: "/data/name", value: "Changed" }], "Rename");
    await user.keyboard("{Control>}z{/Control}");
    await waitFor(async () => expect(await name()).toBe("Aria"));
    await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    await waitFor(async () => expect(await name()).toBe("Changed"));
  });

  test("the page is titled Character Card Editor and the status bar shows the core version", async () => {
    await setup();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Character Card Editor");
    expect(screen.getByTestId("core-version").textContent).toBe(`core ${CORE_VERSION}`);
  });

  test("memory mode shows the persistent banner; the status bar shows storage used", async () => {
    await setup();
    expect(screen.getByText(MEMORY_BANNER)).toBeTruthy();
    expect(screen.getByRole("contentinfo").textContent).toMatch(/Memory only.*Storage used: /);
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(512)).toBe("512 B");
  });

  test("the theme toggle sets data-theme and remembers the choice under ccedit-theme", async () => {
    const { user } = await setup();
    await user.click(screen.getByRole("button", { name: "Theme: system" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(localStorage.getItem("ccedit-theme")).toBe("light");
    await user.click(screen.getByRole("button", { name: "Theme: light" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    await user.click(screen.getByRole("button", { name: "Theme: dark" }));
    expect(document.documentElement.dataset.theme).toBeUndefined();
    expect(localStorage.getItem("ccedit-theme")).toBeNull();
  });
});
```

`apps/web/test/banners.test.tsx` (create):

```tsx
import { afterEach, describe, expect, test, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryStore, Workspace } from "@ccedit/workspace";
import { App } from "../src/App.tsx";
import { NEWER_BANNER } from "../src/banners/StorageBanner.tsx";
import { ErrorBoundary } from "../src/ErrorBoundary.tsx";
import { Columns } from "../src/layout/Columns.tsx";
import { WorkspaceProvider } from "../src/state/WorkspaceContext.tsx";
import { openWorkspace, testLock } from "./helpers.tsx";

afterEach(() => vi.restoreAllMocks());

describe("single editing tab", () => {
  test("a second tab opens read-only with a notice; Take over moves the editor role", async () => {
    const user = userEvent.setup();
    const channelName = `ccedit-lock-two-tabs-${Math.random()}`;
    const first = render(<App workspace={await openWorkspace()} lock={testLock(channelName)} />);
    const one = within(first.container);
    await waitFor(() => expect(one.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(false));

    const second = render(<App workspace={await openWorkspace()} lock={testLock(channelName)} />);
    const two = within(second.container);
    await two.findByText("The editor is open in another tab. This tab is read-only.");
    expect(two.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(true);

    await user.click(two.getByRole("button", { name: "Take over" }));
    await waitFor(() => expect(two.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(false));
    await one.findByText("The editor is open in another tab. This tab is read-only.");
    expect(one.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(true);
  });
});

function Thrower(): never {
  throw new Error("boom");
}

describe("error boundary", () => {
  test("a panel that throws shows its own message with Back up workspace", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const created = vi.fn((_: Blob) => "blob:backup");
    URL.createObjectURL = created;
    URL.revokeObjectURL = vi.fn();
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    const user = userEvent.setup();
    render(
      <WorkspaceProvider workspace={await openWorkspace()} lock={testLock()}>
        <ErrorBoundary name="test"><Thrower /></ErrorBoundary>
        <p>still here</p>
      </WorkspaceProvider>,
    );
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("The test panel stopped working: boom");
    expect(screen.getByText("still here")).toBeTruthy();
    await user.click(within(alert).getByRole("button", { name: "Back up workspace" }));
    await waitFor(() => expect(names).toHaveLength(1));
    expect(names[0]).toMatch(/^ccedit-backup-.*\.zip$/);
    expect(created.mock.calls[0]![0].type).toBe("application/zip");
  });
});

describe("columns", () => {
  test("below 900 px the columns become List / Editor / Review tabs", async () => {
    window.matchMedia = vi.fn((q: string) => ({
      matches: q === "(max-width: 899px)", media: q, onchange: null,
      addEventListener: () => undefined, removeEventListener: () => undefined,
      addListener: () => undefined, removeListener: () => undefined, dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
    const user = userEvent.setup();
    render(<Columns list={<p>the list</p>} editor={<p>the editor</p>} review={<p>the review</p>} />);
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["List", "Editor", "Review"]);
    expect(screen.getByText("the list")).toBeTruthy();
    expect(screen.queryByText("the editor")).toBeNull();
    await user.click(screen.getByRole("tab", { name: "Editor" }));
    expect(screen.getByText("the editor")).toBeTruthy();
    // @ts-expect-error jsdom has no matchMedia; remove the stub again
    delete window.matchMedia;
  });

  test("at 900 px and wider all three columns show", () => {
    render(<Columns list={<p>the list</p>} editor={<p>the editor</p>} review={<p>the review</p>} />);
    expect(screen.queryAllByRole("tab")).toHaveLength(0);
    expect(screen.getByRole("region", { name: "Editor" }).textContent).toBe("the editor");
  });
});

class NewerStore extends MemoryStore {
  override readonly readOnly = true;
}

describe("newer database", () => {
  test("a workspace saved by a newer version opens read-only with a notice", async () => {
    render(<App workspace={await Workspace.open({ store: new NewerStore() })} lock={null} />);
    expect((await screen.findByText(NEWER_BANNER)).textContent).toBe(NEWER_BANNER);
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Import" }).disabled).toBe(true);
  });
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run --project web apps/web/test/App.test.tsx apps/web/test/banners.test.tsx`
Expected: FAIL — `Failed to resolve import "../src/state/WorkspaceContext.tsx"` (and the other new modules).

- [ ] **Step 3: Implement**


`apps/web/src/state/selection.ts` (create):

```ts
import type { CardId } from "@ccedit/workspace";

/** The editor tabs of §5.2. A lorebook file shows only lorebook, raw and original. */
export type EditorTab = "character" | "greetings" | "lorebook" | "raw" | "original";

/** What the editor shows: a card, a tab and optionally the field (a JSON Pointer) to bring into view. */
export interface Selection {
  current: CardId | undefined;
  tab: EditorTab;
  path: string | undefined;
  /** Bumped on every openField, so clicking the same link twice focuses the field again. */
  nonce: number;
}

const CHARACTER_FIELDS = new Set([
  "name", "nickname", "description", "personality", "scenario", "mes_example", "system_prompt",
  "post_history_instructions", "creator_notes", "tags", "creator", "character_version",
]);
const GREETING_FIELDS = new Set(["first_mes", "alternate_greetings", "group_only_greetings"]);

/** The tab that shows a change's or diagnostic's path. Paths that are not V4 pointers (a source pointer of
 * step "unknown-keys" is still one; "" and binary keys are not) go to the Original tab. */
export function tabForPath(kind: "card" | "lorebook", path: string): EditorTab {
  if (!path.startsWith("/")) return "original";
  const segs = path.split("/");
  if (kind === "lorebook") return segs[1] === "data" ? "lorebook" : "raw";
  if (segs[1] !== "data") return "raw";
  const field = segs[2] ?? "";
  if (CHARACTER_FIELDS.has(field)) return "character";
  if (GREETING_FIELDS.has(field)) return "greetings";
  if (field === "character_book") return "lorebook";
  return "raw";
}

/** The index of the lorebook entry a path points into, if any. */
export function entryIndexFromPath(kind: "card" | "lorebook", path: string | undefined): number | undefined {
  if (path === undefined) return undefined;
  const m = (kind === "card" ? /^\/data\/character_book\/entries\/(\d+)(?:\/|$)/ : /^\/data\/entries\/(\d+)(?:\/|$)/).exec(path);
  return m ? Number(m[1]) : undefined;
}

/** The element under `root` whose data-path is the longest prefix of `path` (segment-wise). */
export function fieldElement(root: ParentNode, path: string): HTMLElement | undefined {
  let best: HTMLElement | undefined;
  let bestLength = -1;
  for (const el of root.querySelectorAll<HTMLElement>("[data-path]")) {
    const p = el.dataset.path ?? "";
    const covers = path === p || path.startsWith(p + "/");
    if (covers && p.length > bestLength) {
      best = el;
      bestLength = p.length;
    }
  }
  return best;
}

/** Focus the field for `path` inside `root`: its first focusable control, else the element itself. */
export function focusField(root: ParentNode, path: string): boolean {
  const el = fieldElement(root, path);
  if (!el) return false;
  const target = el.querySelector<HTMLElement>("input, textarea, select, button, [contenteditable='true']") ?? el;
  el.scrollIntoView?.({ block: "nearest" });
  target.focus();
  return true;
}
```

`apps/web/src/state/WorkspaceContext.tsx` (create):

```tsx
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { PatchOp } from "@ccedit/core";
import type {
  CardId, CardRecord, CardSummary, EditorLock, LockChannel, LockState, SaveState, StorageMode, Workspace,
} from "@ccedit/workspace";
import type { EditorTab, Selection } from "./selection.ts";

/** A LockChannel over a real BroadcastChannel (an adapter: the DOM type's onmessage takes a MessageEvent).
 * Posting after close is ignored, so a lock stopped after its channel closed doesn't throw. */
export function broadcastLockChannel(name: string): LockChannel {
  const bc = new BroadcastChannel(name);
  let closed = false;
  const channel: LockChannel = {
    postMessage: (m) => { if (!closed) bc.postMessage(m); },
    onmessage: null,
    close: () => { closed = true; bc.close(); },
  };
  bc.onmessage = (e: MessageEvent) => channel.onmessage?.({ data: e.data });
  return channel;
}

export interface SelectionApi extends Selection {
  /** Show a card (keeps the tab; the editor falls back to the card's first tab when it has no such tab). */
  selectCard(id: CardId | undefined): void;
  setTab(tab: EditorTab): void;
  /** Show a card's field: switch to `tab` and focus the control whose data-path covers `path`. */
  openField(id: CardId, tab: EditorTab, path: string): void;
  /** Cards ticked in the list (multi-select for export, backup and removal). */
  selected: CardId[];
  setSelected(ids: readonly CardId[]): void;
}

interface ContextValue {
  workspace: Workspace;
  lockState: LockState;
  lockReady: boolean;
  takeOver(): void;
  saveStates: ReadonlyMap<CardId, SaveState>;
  /** Bumped after the workspace re-reads the store (taking the editor role back from another tab). */
  generation: number;
  selection: SelectionApi;
  registerFlush(fn: () => Promise<void> | void): () => void;
  flushEdits(): Promise<void>;
}

const Ctx = createContext<ContextValue | null>(null);

function useCtx(): ContextValue {
  const v = use(Ctx);
  if (!v) throw new Error("WorkspaceProvider is missing");
  return v;
}

export interface WorkspaceProviderProps {
  workspace: Workspace;
  /** The single-editing-tab lock; the provider starts it, and stops it on unmount and on pagehide.
   * null: no lock, this tab is the editor (tests). */
  lock: EditorLock | null;
  children: ReactNode;
  initialSelection?: { selected: CardId[]; current: CardId | undefined };
}

export function WorkspaceProvider({ workspace, lock, children, initialSelection }: WorkspaceProviderProps) {
  const [lockState, setLockState] = useState<LockState>(lock ? "read-only" : "editor");
  const [lockReady, setLockReady] = useState(lock === null);
  const [saveStates, setSaveStates] = useState<ReadonlyMap<CardId, SaveState>>(new Map());
  const [generation, setGeneration] = useState(0);
  const [sel, setSel] = useState<Selection>({ current: initialSelection?.current, tab: "character", path: undefined, nonce: 0 });
  const [selected, setSelectedState] = useState<CardId[]>(initialSelection?.selected ?? []);
  const flushers = useRef(new Set<() => Promise<void> | void>());

  useEffect(() => {
    if (!lock) return;
    let live = true;
    let previous: LockState | undefined;
    const apply = (s: LockState) => {
      if (!live) return;
      if (previous === "read-only" && s === "editor") {
        // Another tab edited while this one was read-only: drop the working copies and re-read the store.
        void workspace.reload().then(() => { if (live) setGeneration((g) => g + 1); });
      }
      previous = s;
      setLockState(s);
    };
    const off = lock.onChange(apply);
    lock.start().then((s) => { if (live) { apply(s); setLockReady(true); } }, () => { if (live) setLockReady(true); });
    // A reloaded or closed tab says goodbye at once, so the next one can edit without waiting for the timeout.
    const onPageHide = () => lock.stop();
    window.addEventListener("pagehide", onPageHide);
    return () => {
      live = false;
      off();
      window.removeEventListener("pagehide", onPageHide);
      lock.stop();
    };
  }, [workspace, lock]);

  useEffect(() => workspace.on((e) => {
    if (e.type === "saveState") setSaveStates((m) => new Map(m).set(e.id, e.state));
    else if (e.type === "listChanged") {
      // A removed card leaves the selection and the ticks.
      void workspace.summaries().then((list) => {
        const ids = new Set(list.map((s) => s.id));
        setSel((s) => (s.current !== undefined && !ids.has(s.current) ? { ...s, current: undefined, path: undefined } : s));
        setSelectedState((c) => (c.every((id) => ids.has(id)) ? c : c.filter((id) => ids.has(id))));
      });
    }
  }), [workspace]);

  useEffect(() => {
    // §4.2: ask for persistent storage. Firefox may never settle the promise from file://, so it is not awaited.
    if (workspace.mode !== "idb") return;
    const storage = typeof navigator !== "undefined" ? navigator.storage : undefined;
    if (!storage?.persisted || !storage.persist) return;
    storage.persisted().then((p) => { if (!p) void storage.persist().catch(() => undefined); }, () => undefined);
  }, [workspace]);

  // Switching cards writes the previous card's pending autosave at once (§4.2) ...
  const previousCard = useRef<CardId | undefined>(sel.current);
  useEffect(() => {
    if (previousCard.current !== undefined && previousCard.current !== sel.current) void workspace.flush();
    previousCard.current = sel.current;
  }, [sel.current, workspace]);

  // ... and so does hiding the page.
  useEffect(() => {
    const onHide = () => { if (document.visibilityState === "hidden") void workspace.flush(); };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [workspace]);

  const registerFlush = useCallback((fn: () => Promise<void> | void) => {
    flushers.current.add(fn);
    return () => { flushers.current.delete(fn); };
  }, []);
  const flushEdits = useCallback(async () => { await Promise.all([...flushers.current].map((fn) => fn())); }, []);
  const takeOver = useCallback(() => lock?.takeOver(), [lock]);

  const selection = useMemo<SelectionApi>(() => ({
    ...sel,
    selectCard: (id) => {
      void flushEdits();
      setSel((s) => ({ ...s, current: id, path: undefined }));
    },
    setTab: (tab) => setSel((s) => ({ ...s, tab, path: undefined })),
    openField: (id, tab, path) => {
      if (id !== sel.current) void flushEdits();
      setSel((s) => ({ current: id, tab, path, nonce: s.nonce + 1 }));
    },
    selected,
    setSelected: (ids) => setSelectedState([...ids]),
  }), [sel, selected, flushEdits]);

  const value = useMemo<ContextValue>(() => ({
    workspace, lockState, lockReady, takeOver, saveStates, generation, selection, registerFlush, flushEdits,
  }), [workspace, lockState, lockReady, takeOver, saveStates, generation, selection, registerFlush, flushEdits]);

  return <Ctx value={value}>{children}</Ctx>;
}

export function useWorkspace(): Workspace {
  return useCtx().workspace;
}

/** The card list, kept current by listChanged / cardChanged events. undefined while loading. */
export function useSummaries(): CardSummary[] | undefined {
  const { workspace, generation } = useCtx();
  const [list, setList] = useState<CardSummary[] | undefined>();
  useEffect(() => {
    let live = true;
    let seq = 0;
    const load = () => {
      const n = ++seq;
      void workspace.summaries().then((s) => { if (live && n === seq) setList(s); });
    };
    load();
    const off = workspace.on((e) => { if (e.type === "listChanged" || e.type === "cardChanged") load(); });
    return () => { live = false; off(); };
  }, [workspace, generation]);
  return list;
}

/** One card's working copy (never mutate it), re-read on its cardChanged events. undefined while loading or absent. */
export function useCard(id: CardId | undefined): CardRecord | undefined {
  const { workspace, generation } = useCtx();
  const [state, setState] = useState<{ id: CardId; record: CardRecord | undefined } | undefined>();
  useEffect(() => {
    if (id === undefined) return;
    let live = true;
    let seq = 0;
    const load = () => {
      const n = ++seq;
      void workspace.card(id).then((record) => { if (live && n === seq) setState({ id, record }); });
    };
    load();
    const off = workspace.on((e) => {
      if ((e.type === "cardChanged" && e.id === id) || e.type === "listChanged") load();
    });
    return () => { live = false; off(); };
  }, [workspace, id, generation]);
  return id !== undefined && state?.id === id ? state.record : undefined;
}

export function useSaveState(id: CardId | undefined): SaveState {
  const { workspace, saveStates } = useCtx();
  if (id === undefined) return "saved";
  return saveStates.get(id) ?? workspace.saveState(id);
}

/** Ids whose last write failed (§4.2: the card stays in memory and a banner offers a backup). */
export function useFailedSaves(): CardId[] {
  const { saveStates } = useCtx();
  return [...saveStates].filter(([, s]) => s === "failed").map(([id]) => id);
}

/** Where cards are kept; the workspace never changes mode while open, so it is read once. */
export function useStorageMode(): StorageMode {
  return useCtx().workspace.mode;
}

export interface LockApi {
  state: LockState;
  /** Every editing control is disabled while true: the lock hasn't settled, another tab edits, or the
   * database was written by a newer version of the editor (workspace.readOnly). */
  readOnly: boolean;
  /** Read-only because another tab edits (the read-only notice with Take over shows). */
  blocked: boolean;
  takeOver(): void;
}

export function useLock(): LockApi {
  const { workspace, lockState, lockReady, takeOver } = useCtx();
  const blocked = lockReady && lockState !== "editor";
  return { state: lockState, readOnly: workspace.readOnly || !lockReady || lockState !== "editor", blocked, takeOver };
}

export function useSelection(): SelectionApi {
  return useCtx().selection;
}

/** For buffered fields: register a function that commits the field's pending text now (before undo, card switch). */
export function useFlushRegistry(): { register(fn: () => Promise<void> | void): () => void; flush(): Promise<void> } {
  const { registerFlush, flushEdits } = useCtx();
  return useMemo(() => ({ register: registerFlush, flush: flushEdits }), [registerFlush, flushEdits]);
}

/** workspace.edit for one card; does nothing while read-only or for no ops. */
export function useEdit(id: CardId | undefined): (ops: PatchOp[], label: string) => Promise<void> {
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  return useCallback(async (ops, label) => {
    if (id === undefined || readOnly || ops.length === 0) return;
    await workspace.edit(id, ops, label);
  }, [workspace, id, readOnly]);
}
```

`apps/web/src/state/useUndoKeys.ts` (create):

```ts
import { useEffect } from "react";
import { useFlushRegistry, useLock, useSelection, useWorkspace } from "./WorkspaceContext.tsx";

/** Ctrl/Cmd+Z undoes and Shift+Ctrl/Cmd+Z (or Ctrl+Y) redoes the selected card's last edit (§3.2). */
export function useUndoKeys(): void {
  const workspace = useWorkspace();
  const { current: cardId } = useSelection();
  const { readOnly } = useLock();
  const { flush } = useFlushRegistry();
  useEffect(() => {
    if (cardId === undefined || readOnly) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      const redo = (key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey);
      const undo = key === "z" && !e.shiftKey;
      if (!undo && !redo) return;
      e.preventDefault();
      // A burst still being typed becomes its own undo step first.
      void flush().then(() => (redo ? workspace.redo(cardId) : workspace.undo(cardId)));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [workspace, cardId, readOnly, flush]);
}
```

`apps/web/src/download.ts` (create):

```ts
/** The only way files leave the app: a download of a Blob URL under the given name. Never a writable handle. */
export function download(name: string, bytes: Uint8Array, type: string): void {
  const url = URL.createObjectURL(new Blob([bytes.slice()], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.rel = "noopener";
  a.style.display = "none";
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
```

`apps/web/src/layout/theme.ts` (create):

```ts
/** The theme is a UI preference only (never card data): "system" follows prefers-color-scheme. */
export type Theme = "system" | "light" | "dark";
const KEY = "ccedit-theme";

export function loadTheme(): Theme {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

export function applyTheme(theme: Theme): void {
  const root = document.documentElement;
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
  try {
    if (theme === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, theme);
  } catch {
    // Storage may be blocked (private window, file://); the choice then lasts for this page only.
  }
}

export const nextTheme = (t: Theme): Theme => (t === "system" ? "light" : t === "light" ? "dark" : "system");
```

`apps/web/src/layout/ThemeToggle.tsx` (create):

```tsx
import { useEffect, useState } from "react";
import { applyTheme, loadTheme, nextTheme, type Theme } from "./theme.ts";

const LABEL: Record<Theme, string> = { system: "Theme: system", light: "Theme: light", dark: "Theme: dark" };

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(loadTheme);
  useEffect(() => applyTheme(theme), [theme]);
  return (
    <button type="button" className="ghost" onClick={() => setTheme(nextTheme)} title="Switch between system, light and dark">
      {LABEL[theme]}
    </button>
  );
}
```

`apps/web/src/layout/Columns.tsx` (create):

```tsx
import { useEffect, useState, type ReactNode } from "react";
import { Tabs } from "radix-ui";

const NARROW = "(max-width: 899px)";

function useNarrow(): boolean {
  const query = () => (typeof window.matchMedia === "function" ? window.matchMedia(NARROW) : undefined);
  const [narrow, setNarrow] = useState(() => query()?.matches ?? false);
  useEffect(() => {
    const mq = query();
    if (!mq) return;
    const on = () => setNarrow(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

export type Column = "list" | "editor" | "review";

/** Three columns (§5); below 900 px wide they become the tabs List / Editor / Review. */
export function Columns({ list, editor, review, show }: { list: ReactNode; editor: ReactNode; review: ReactNode; show?: { column: Column; nonce: number } }) {
  const narrow = useNarrow();
  const [tab, setTab] = useState<Column>("list");
  useEffect(() => { if (show) setTab(show.column); }, [show]);
  if (!narrow) {
    return (
      <div className="columns">
        <section className="column column-list" aria-label="Cards">{list}</section>
        <section className="column column-editor" aria-label="Editor">{editor}</section>
        <section className="column column-review" aria-label="Review and problems">{review}</section>
      </div>
    );
  }
  return (
    <Tabs.Root className="columns-narrow" value={tab} onValueChange={(v) => setTab(v as Column)}>
      <Tabs.List aria-label="Panels" className="tab-list">
        <Tabs.Trigger value="list">List</Tabs.Trigger>
        <Tabs.Trigger value="editor">Editor</Tabs.Trigger>
        <Tabs.Trigger value="review">Review</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="list" className="column">{list}</Tabs.Content>
      <Tabs.Content value="editor" className="column">{editor}</Tabs.Content>
      <Tabs.Content value="review" className="column">{review}</Tabs.Content>
    </Tabs.Root>
  );
}
```

`apps/web/src/layout/VirtualList.tsx` (create):

```tsx
import { useRef, type ReactNode } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";

/** A fixed-row-height virtualised list (§2: card list and lorebook entries). */
export function VirtualList({ count, rowHeight, label, className, getKey, renderRow }: {
  count: number;
  rowHeight: number;
  label: string;
  className?: string;
  getKey: (index: number) => string;
  renderRow: (index: number) => ReactNode;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const virtualizer = useVirtualizer({
    count,
    getScrollElement: () => scroller.current,
    estimateSize: () => rowHeight,
    getItemKey: getKey,
    overscan: 8,
  });
  return (
    <div ref={scroller} className={`virtual-list ${className ?? ""}`}>
      <ul aria-label={label} className="virtual-inner" style={{ height: virtualizer.getTotalSize() }}>
        {virtualizer.getVirtualItems().map((item) => (
          <li key={item.key} className="virtual-row" style={{ height: rowHeight, transform: `translateY(${item.start}px)` }}>
            {renderRow(item.index)}
          </li>
        ))}
      </ul>
    </div>
  );
}
```

`apps/web/src/layout/StatusBar.tsx` (create):

```tsx
import { useEffect, useState } from "react";
import { CORE_VERSION } from "@ccedit/core";
import { useSaveState, useSelection, useStorageMode, useWorkspace } from "../state/WorkspaceContext.tsx";

export function formatBytes(n: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let u = 0;
  while (v >= 1024 && u < units.length - 1) { v /= 1024; u++; }
  return `${u === 0 ? v : v.toFixed(1)} ${units[u]}`;
}

const SAVE_TEXT = { saved: "All changes saved", pending: "Saving…", failed: "Not saved — back up the workspace" } as const;

/** Storage mode, the current card's save state and storage used (§4.2). */
export function StatusBar() {
  const workspace = useWorkspace();
  const mode = useStorageMode();
  const { current: cardId } = useSelection();
  const save = useSaveState(cardId);
  const [usage, setUsage] = useState<{ used: number; quota: number } | undefined>();
  useEffect(() => {
    let live = true;
    const load = () => void workspace.usage().then((u) => { if (live) setUsage(u); }, () => undefined);
    load();
    const off = workspace.on((e) => { if (e.type === "listChanged" || (e.type === "saveState" && e.state === "saved")) load(); });
    return () => { live = false; off(); };
  }, [workspace]);
  return (
    <footer className="status-bar" role="contentinfo">
      <span>{mode === "idb" ? "Stored in this browser" : "Memory only"}</span>
      {cardId !== undefined && <span aria-live="polite">{SAVE_TEXT[save]}</span>}
      <span>{usage ? `Storage used: ${formatBytes(usage.used)} of ${formatBytes(usage.quota)}` : "Storage used: unknown"}</span>
      <span data-testid="core-version">core {CORE_VERSION}</span>
    </footer>
  );
}
```

`apps/web/src/list/filter.ts` (create):

```ts
import type { SourceForm } from "@ccedit/core";
import type { CardSummary } from "@ccedit/workspace";

export interface ListFilter { needsReview: boolean; hasErrors: boolean; form: SourceForm | "all"; search: string }
export const NO_FILTER: ListFilter = { needsReview: false, hasErrors: false, form: "all", search: "" };

/** §5.1 filters: needs review, has errors, source form; search by name and creator (case-insensitive). */
export function filterSummaries(list: readonly CardSummary[], f: ListFilter): CardSummary[] {
  const q = f.search.trim().toLocaleLowerCase();
  return list.filter((s) =>
    (!f.needsReview || s.pending > 0) &&
    (!f.hasErrors || s.errors > 0) &&
    (f.form === "all" || s.form === f.form) &&
    (q === "" || s.name.toLocaleLowerCase().includes(q) || s.creator.toLocaleLowerCase().includes(q)));
}

export const formLabel = (form: SourceForm): string => `${form} → V4`;
```

`apps/web/src/list/Thumbnail.tsx` (create):

```tsx
import { useEffect, useState } from "react";
import type { CardSummary } from "@ccedit/workspace";
import { useWorkspace } from "../state/WorkspaceContext.tsx";

/** The card's stripped image (binaries "image") as an object URL, or its initial. */
export function Thumbnail({ summary }: { summary: CardSummary }) {
  const workspace = useWorkspace();
  const [url, setUrl] = useState<string | undefined>();
  useEffect(() => {
    if (!summary.hasImage || typeof URL.createObjectURL !== "function") return;
    let live = true;
    let made: string | undefined;
    void workspace.binaries(summary.id).then((b) => {
      if (!live || !b.image) return;
      made = URL.createObjectURL(new Blob([b.image as Uint8Array<ArrayBuffer>], { type: "image/png" }));
      setUrl(made);
    });
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [workspace, summary.id, summary.hasImage, summary.updatedAt]);
  if (url) return <img className="thumb" src={url} alt="" width={40} height={40} />;
  return <span className="thumb thumb-letter" aria-hidden="true">{(summary.name.trim()[0] ?? "?").toUpperCase()}</span>;
}
```

`apps/web/src/list/CardList.tsx` (create):

```tsx
import { useMemo, useState } from "react";
import { Dialog } from "radix-ui";
import type { SourceForm } from "@ccedit/core";
import type { CardSummary } from "@ccedit/workspace";
import { useLock, useSelection, useSummaries, useWorkspace } from "../state/WorkspaceContext.tsx";
import { VirtualList } from "../layout/VirtualList.tsx";
import { Thumbnail } from "./Thumbnail.tsx";
import { NO_FILTER, filterSummaries, formLabel, type ListFilter } from "./filter.ts";

const ROW_HEIGHT = 56;

function Badges({ s }: { s: CardSummary }) {
  return (
    <span className="badges">
      {s.pending > 0 && (
        <span className="badge badge-pending" title="Judgements waiting for review">
          <span aria-hidden="true">⚑</span> {s.pending} to review
        </span>
      )}
      {s.errors > 0 && (
        <span className="badge badge-error" title="Validation errors">
          <span aria-hidden="true">✖</span> {s.errors} {s.errors === 1 ? "error" : "errors"}
        </span>
      )}
    </span>
  );
}

export function CardList() {
  const summaries = useSummaries();
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const selection = useSelection();
  const [filter, setFilter] = useState<ListFilter>(NO_FILTER);
  const [confirming, setConfirming] = useState(false);

  const all = summaries ?? [];
  const shown = useMemo(() => filterSummaries(all, filter), [all, filter]);
  const forms = useMemo(() => [...new Set(all.map((s) => s.form))].sort() as SourceForm[], [all]);
  const checked = new Set(selection.selected);
  const checkedCards = all.filter((s) => checked.has(s.id));

  const toggle = (id: string, on: boolean) =>
    selection.setSelected(on ? [...selection.selected, id] : selection.selected.filter((x) => x !== id));

  const remove = async () => {
    const ids = checkedCards.map((s) => s.id);
    setConfirming(false);
    await workspace.remove(ids);
    selection.setSelected([]);
  };

  return (
    <div className="card-list">
      <div className="list-filters" role="group" aria-label="Filter cards">
        <input type="search" aria-label="Search name or creator" placeholder="Search name or creator"
          value={filter.search} onChange={(e) => setFilter({ ...filter, search: e.target.value })} />
        <label><input type="checkbox" checked={filter.needsReview} onChange={(e) => setFilter({ ...filter, needsReview: e.target.checked })} /> Needs review</label>
        <label><input type="checkbox" checked={filter.hasErrors} onChange={(e) => setFilter({ ...filter, hasErrors: e.target.checked })} /> Has errors</label>
        <label>
          Source form{" "}
          <select value={filter.form} onChange={(e) => setFilter({ ...filter, form: e.target.value as ListFilter["form"] })}>
            <option value="all">All</option>
            {forms.map((f) => <option key={f} value={f}>{f}</option>)}
          </select>
        </label>
      </div>

      <div className="list-actions">
        <label>
          <input type="checkbox" aria-label="Select all shown"
            checked={shown.length > 0 && shown.every((s) => checked.has(s.id))}
            onChange={(e) => selection.setSelected(e.target.checked ? shown.map((s) => s.id) : [])} />{" "}
          {checkedCards.length > 0 ? `${checkedCards.length} selected` : "Select"}
        </label>
        <button type="button" disabled={readOnly || checkedCards.length === 0} onClick={() => setConfirming(true)}>Remove…</button>
      </div>

      {summaries === undefined ? (
        <p role="status">Loading cards…</p>
      ) : all.length === 0 ? (
        <p className="empty">No cards yet. Drop files anywhere, use Import, or paste card JSON.</p>
      ) : shown.length === 0 ? (
        <p className="empty">No card matches the filters.</p>
      ) : (
        <VirtualList count={shown.length} rowHeight={ROW_HEIGHT} label="Cards" getKey={(i) => shown[i]!.id}
          renderRow={(i) => {
            const s = shown[i]!;
            const current = s.id === selection.current;
            return (
              <div className={`card-row${current ? " current" : ""}`}>
                <input type="checkbox" aria-label={`Select ${s.name || "(no name)"}`} checked={checked.has(s.id)}
                  onChange={(e) => toggle(s.id, e.target.checked)} />
                <button type="button" className="card-open" aria-current={current ? "true" : undefined}
                  onClick={() => selection.selectCard(s.id)}>
                  <Thumbnail summary={s} />
                  <span className="card-text">
                    <span className="card-name">{s.name || "(no name)"}</span>
                    <span className="card-form">{formLabel(s.form)}{s.kind === "lorebook" ? " · lorebook" : ""}</span>
                  </span>
                  <Badges s={s} />
                </button>
              </div>
            );
          }} />
      )}

      <Dialog.Root open={confirming} onOpenChange={setConfirming}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>Remove {checkedCards.length === 1 ? "this card" : `these ${checkedCards.length} cards`}?</Dialog.Title>
            <Dialog.Description>
              They are removed from this workspace, with the copies of their original files kept here. Files on your disk are not touched.
            </Dialog.Description>
            <ul className="remove-names">
              {checkedCards.map((s) => <li key={s.id}>{s.name || "(no name)"}</li>)}
            </ul>
            <div className="dialog-buttons">
              <Dialog.Close asChild><button type="button">Cancel</button></Dialog.Close>
              <button type="button" className="danger" onClick={() => void remove()}>Remove</button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
```

`apps/web/src/list/ImportZone.tsx` (create):

```tsx
import { useEffect, useRef, useState } from "react";
import type { CardId, ImportResult } from "@ccedit/workspace";
import { useLock, useSelection, useWorkspace } from "../state/WorkspaceContext.tsx";

interface Notice { key: string; kind: "failed" | "duplicate"; fileName: string; text: string; existing?: CardId }

const isEditable = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || t.closest("input, textarea, select, [contenteditable='true']") !== null);

/** Import by drop anywhere, the Import button (many files) or pasted JSON (§5.1). Never asks for write access. */
export function ImportZone() {
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const selection = useSelection();
  const input = useRef<HTMLInputElement>(null);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);

  const run = async (files: { name: string; bytes: Uint8Array }[]) => {
    if (readOnly || files.length === 0) return;
    setBusy(true);
    let result: ImportResult;
    try {
      result = await workspace.importFiles(files);
    } catch (e) {
      result = { imported: [], duplicates: [], failed: files.map((f) => ({ fileName: f.name, reason: e instanceof Error ? e.message : String(e) })) };
    } finally {
      setBusy(false);
    }
    const next: Notice[] = [
      ...result.failed.map((f): Notice => ({ key: `n${++seq.current}`, kind: "failed", fileName: f.fileName, text: f.reason })),
      ...result.duplicates.map((d): Notice => ({ key: `n${++seq.current}`, kind: "duplicate", fileName: d.fileName, text: "is already in the workspace", existing: d.existing })),
    ];
    if (next.length) setNotices((n) => [...n, ...next]);
    const first = result.imported[0];
    if (first !== undefined) selection.selectCard(first);
  };

  const fromFiles = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    await run(await Promise.all(files.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) }))));
  };

  // Stable listeners that always see the latest run().
  const latest = useRef({ fromFiles, run });
  latest.current = { fromFiles, run };

  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => [...(e.dataTransfer?.types ?? [])].includes("Files");
    const onEnter = (e: DragEvent) => { if (hasFiles(e)) { depth++; setDragging(true); } };
    const onLeave = (e: DragEvent) => { if (hasFiles(e) && --depth <= 0) { depth = 0; setDragging(false); } };
    const onOver = (e: DragEvent) => { if (hasFiles(e)) e.preventDefault(); };
    const onDrop = (e: DragEvent) => {
      if (!e.dataTransfer?.files.length) return;
      e.preventDefault();
      depth = 0;
      setDragging(false);
      void latest.current.fromFiles(e.dataTransfer.files);
    };
    const onPaste = (e: ClipboardEvent) => {
      if (isEditable(e.target)) return;
      const text = e.clipboardData?.getData("text/plain") ?? "";
      if (!text.trim().startsWith("{")) return;
      e.preventDefault();
      void latest.current.run([{ name: "pasted.json", bytes: new TextEncoder().encode(text) }]);
    };
    window.addEventListener("dragenter", onEnter);
    window.addEventListener("dragleave", onLeave);
    window.addEventListener("dragover", onOver);
    window.addEventListener("drop", onDrop);
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("dragenter", onEnter);
      window.removeEventListener("dragleave", onLeave);
      window.removeEventListener("dragover", onOver);
      window.removeEventListener("drop", onDrop);
      window.removeEventListener("paste", onPaste);
    };
  }, []);

  const dismiss = (key: string) => setNotices((n) => n.filter((x) => x.key !== key));

  return (
    <div className="import-zone">
      <button type="button" onClick={() => input.current?.click()} disabled={readOnly || busy}>
        {busy ? "Importing…" : "Import"}
      </button>
      <input ref={input} type="file" multiple hidden data-testid="import-input" aria-label="Import card files"
        accept=".json,.png,.apng,.charx,application/json,image/png"
        onChange={(e) => { const files = e.target.files; void fromFiles(files).then(() => { e.target.value = ""; }); }} />
      <span className="hint">or drop files anywhere, or paste card JSON</span>
      {notices.length > 0 && (
        <ul className="import-notices" aria-label="Import problems">
          {notices.map((n) => (
            <li key={n.key} className={`notice notice-${n.kind}`}>
              <span aria-hidden="true">{n.kind === "failed" ? "✖" : "ℹ"}</span>{" "}
              <span>
                <strong>{n.fileName}</strong> {n.kind === "failed" ? `couldn't be imported: ${n.text}` : n.text}
              </span>
              {n.existing !== undefined && (
                <button type="button" className="link" onClick={() => selection.selectCard(n.existing)}>Show</button>
              )}
              <button type="button" className="link" aria-label={`Dismiss ${n.fileName}`} onClick={() => dismiss(n.key)}>Dismiss</button>
            </li>
          ))}
        </ul>
      )}
      {dragging && <div className="drop-overlay" aria-hidden="true">Drop files to import</div>}
    </div>
  );
}
```

`apps/web/src/banners/BackupButton.tsx` (create):

```tsx
import { useState } from "react";
import { useWorkspace } from "../state/WorkspaceContext.tsx";
import { download } from "../download.ts";

/** "Back up workspace": every stored card, original included, as one zip download (§4.4). */
export function BackupButton({ className }: { className?: string }) {
  const workspace = useWorkspace();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const run = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const { name, bytes } = await workspace.backup();
      download(name, bytes, "application/zip");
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

`apps/web/src/banners/StorageBanner.tsx` (create):

```tsx
import { useFailedSaves, useStorageMode, useWorkspace } from "../state/WorkspaceContext.tsx";
import { BackupButton } from "./BackupButton.tsx";

export const MEMORY_BANNER = "This browser won't let the editor keep data here. Nothing survives a reload — use Back up workspace.";
export const NEWER_BANNER = "This workspace was saved by a newer version of the editor; it is open read-only.";

/** §3.2 memory-mode banner (persistent), §4.3 newer-database notice and §4.2 save-failed banner. */
export function StorageBanner() {
  const mode = useStorageMode();
  const failed = useFailedSaves();
  const { readOnly } = useWorkspace();
  return (
    <>
      {readOnly && (
        <div className="banner banner-info" role="status">
          <span aria-hidden="true">🔒</span> <span>{NEWER_BANNER}</span> <BackupButton />
        </div>
      )}
      {mode === "memory" && (
        <div className="banner banner-warning" role="status">
          <span aria-hidden="true">⚠</span> <span>{MEMORY_BANNER}</span> <BackupButton />
        </div>
      )}
      {failed.length > 0 && (
        <div className="banner banner-error" role="alert">
          <span aria-hidden="true">✖</span>{" "}
          <span>
            {failed.length === 1 ? "A change couldn't be saved." : `Changes to ${failed.length} cards couldn't be saved.`} The
            cards are still open here; back up the workspace so nothing is lost.
          </span>{" "}
          <BackupButton />
        </div>
      )}
    </>
  );
}
```

`apps/web/src/banners/LockNotice.tsx` (create):

```tsx
import { useLock } from "../state/WorkspaceContext.tsx";

/** §3.2 single editing tab: a second tab is read-only with a notice and "Take over". */
export function LockNotice() {
  const { blocked, takeOver } = useLock();
  if (!blocked) return null;
  return (
    <div className="banner banner-info" role="status">
      <span aria-hidden="true">🔒</span>{" "}
      <span>The editor is open in another tab. This tab is read-only.</span>{" "}
      <button type="button" onClick={takeOver}>Take over</button>
    </div>
  );
}
```

`apps/web/src/ErrorBoundary.tsx` (create):

```tsx
import { Component, type ErrorInfo, type ReactNode } from "react";
import { BackupButton } from "./banners/BackupButton.tsx";

interface State { error: Error | undefined }

/** One per panel (§6): a panel that throws shows this instead of taking the page down. */
export class ErrorBoundary extends Component<{ name: string; children: ReactNode }, State> {
  override state: State = { error: undefined };

  static getDerivedStateFromError(error: unknown): State {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    console.error(`The ${this.props.name} panel failed`, error, info.componentStack);
  }

  override render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;
    return (
      <div className="panel-error" role="alert">
        <p>
          <span aria-hidden="true">✖</span> The {this.props.name} panel stopped working: {error.message}
        </p>
        <p>Your cards are still in the workspace. To be safe, back them up before reloading.</p>
        <p>
          <BackupButton />{" "}
          <button type="button" onClick={() => this.setState({ error: undefined })}>Try again</button>
        </p>
      </div>
    );
  }
}
```

`apps/web/src/styles/tokens.css` (create):

```css
/* Design tokens. Light by default; dark follows the system unless data-theme="light", or when data-theme="dark". */
:root {
  color-scheme: light;
  --bg: #f7f7f5;
  --surface: #ffffff;
  --surface-2: #efefec;
  --text: #1d1d1b;
  --text-muted: #5c5c57;
  --border: #d6d6d0;
  --accent: #2f5fb3;
  --accent-text: #ffffff;
  --focus: #1f6feb;
  --warning-bg: #fff4d6;
  --warning-text: #5c4300;
  --error-bg: #fde7e7;
  --error-text: #8a1c1c;
  --info-bg: #e5effc;
  --info-text: #1b3d72;
  --ins-bg: #d9f2dd;
  --del-bg: #fadcdc;
  --macro: #7a3db8;
  --macro-unknown: #b35a00;
  --radius: 6px;
  --gap: 12px;
  --font: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --mono: ui-monospace, "SFMono-Regular", Menlo, Consolas, monospace;
}

@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg: #161615;
    --surface: #1f1f1d;
    --surface-2: #2a2a27;
    --text: #ecece8;
    --text-muted: #a5a59e;
    --border: #3b3b37;
    --accent: #7aa2f0;
    --accent-text: #0d1a33;
    --focus: #8cb4ff;
    --warning-bg: #3d3110;
    --warning-text: #f5dd9c;
    --error-bg: #431c1c;
    --error-text: #f6b4b4;
    --info-bg: #1b2a44;
    --info-text: #bcd3fa;
    --ins-bg: #1f3d25;
    --del-bg: #4a2222;
    --macro: #c99af5;
    --macro-unknown: #f0a65b;
  }
}

:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #161615;
  --surface: #1f1f1d;
  --surface-2: #2a2a27;
  --text: #ecece8;
  --text-muted: #a5a59e;
  --border: #3b3b37;
  --accent: #7aa2f0;
  --accent-text: #0d1a33;
  --focus: #8cb4ff;
  --warning-bg: #3d3110;
  --warning-text: #f5dd9c;
  --error-bg: #431c1c;
  --error-text: #f6b4b4;
  --info-bg: #1b2a44;
  --info-text: #bcd3fa;
  --ins-bg: #1f3d25;
  --del-bg: #4a2222;
  --macro: #c99af5;
  --macro-unknown: #f0a65b;
}
```

`apps/web/src/styles/app.css` (create):

```css
* { box-sizing: border-box; }
html, body, #root { height: 100%; margin: 0; }
body { background: var(--bg); color: var(--text); font: 14px/1.45 var(--font); }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; }
button, input, select, textarea { font: inherit; color: inherit; }
button { background: var(--surface-2); border: 1px solid var(--border); border-radius: var(--radius); padding: 4px 10px; cursor: pointer; }
button:disabled { opacity: 0.55; cursor: default; }
button.primary { background: var(--accent); color: var(--accent-text); border-color: var(--accent); }
button.danger { border-color: var(--error-text); color: var(--error-text); }
button.ghost, button.link { background: none; border-color: transparent; }
button.link { text-decoration: underline; padding: 0 4px; }
input, select, textarea { background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius); padding: 4px 6px; }
label { display: inline-flex; gap: 4px; align-items: center; }

.app { display: flex; flex-direction: column; height: 100%; }
.app-header { display: flex; align-items: center; justify-content: space-between; padding: 6px var(--gap); border-bottom: 1px solid var(--border); background: var(--surface); }
.app-header h1 { font-size: 16px; margin: 0; }
.app-main { flex: 1; min-height: 0; }
.columns { display: grid; grid-template-columns: minmax(240px, 22%) 1fr minmax(280px, 28%); height: 100%; }
.column { min-height: 0; overflow: auto; padding: var(--gap); border-right: 1px solid var(--border); }
.column:last-child { border-right: 0; }
.columns-narrow { display: flex; flex-direction: column; height: 100%; }
.tab-list { display: flex; gap: 4px; border-bottom: 1px solid var(--border); padding: 4px var(--gap) 0; }
.tab-list [role="tab"] { border-radius: var(--radius) var(--radius) 0 0; border-bottom: 0; }
.tab-list [role="tab"][data-state="active"] { background: var(--surface); font-weight: 600; }
.empty, .hint { color: var(--text-muted); }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }

.banner { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; padding: 6px var(--gap); border-bottom: 1px solid var(--border); }
.banner-warning { background: var(--warning-bg); color: var(--warning-text); }
.banner-error { background: var(--error-bg); color: var(--error-text); }
.banner-info { background: var(--info-bg); color: var(--info-text); }
.inline-error, .panel-error { color: var(--error-text); }
.status-bar { display: flex; gap: 16px; padding: 4px var(--gap); border-top: 1px solid var(--border); background: var(--surface); color: var(--text-muted); font-size: 12px; }

.import-zone { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; }
.import-notices { list-style: none; padding: 0; margin: 0; width: 100%; }
.notice { display: flex; gap: 6px; align-items: baseline; padding: 4px 6px; border-radius: var(--radius); margin-bottom: 4px; }
.notice-failed { background: var(--error-bg); color: var(--error-text); }
.notice-duplicate { background: var(--info-bg); color: var(--info-text); }
.drop-overlay { position: fixed; inset: 0; display: grid; place-items: center; background: color-mix(in srgb, var(--accent) 20%, transparent); font-size: 20px; pointer-events: none; z-index: 10; }

.list-filters, .list-actions { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin-bottom: 8px; }
.virtual-list { height: 60vh; overflow: auto; }
.virtual-inner { position: relative; list-style: none; margin: 0; padding: 0; }
.virtual-row { position: absolute; top: 0; left: 0; right: 0; }
.card-row { display: flex; gap: 6px; align-items: center; height: 100%; }
.card-open { flex: 1; display: flex; gap: 8px; align-items: center; text-align: left; background: none; border-color: transparent; min-width: 0; }
.card-row.current .card-open { background: var(--surface-2); border-color: var(--border); }
.card-text { display: flex; flex-direction: column; min-width: 0; flex: 1; }
.card-name { font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.card-form { color: var(--text-muted); font-size: 12px; }
.thumb { width: 40px; height: 40px; border-radius: var(--radius); object-fit: cover; flex: none; }
.thumb-letter { display: grid; place-items: center; background: var(--surface-2); font-weight: 600; }
.badges { display: flex; flex-direction: column; gap: 2px; align-items: flex-end; }
.badge { font-size: 11px; padding: 0 6px; border-radius: 999px; border: 1px solid currentColor; white-space: nowrap; }
.badge-pending { color: var(--warning-text); background: var(--warning-bg); }
.badge-error { color: var(--error-text); background: var(--error-bg); }

.dialog-overlay { position: fixed; inset: 0; background: rgb(0 0 0 / 0.4); }
.dialog { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); background: var(--surface); color: var(--text); border-radius: var(--radius); padding: 16px; width: min(480px, 92vw); max-height: 85vh; overflow: auto; border: 1px solid var(--border); }
.dialog-buttons { display: flex; justify-content: flex-end; gap: 8px; margin-top: 12px; }

/* Editor */
.field { display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px; }
.field > .field-label { font-weight: 600; }
.field-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: center; margin-bottom: 8px; }
.code-field { border: 1px solid var(--border); border-radius: var(--radius); background: var(--surface); }
.code-field .cm-editor { max-height: 420px; }
.code-field .cm-editor.cm-focused { outline: 2px solid var(--focus); }
.code-field .cm-content { font-family: var(--mono); font-size: 13px; }
.tokens { color: var(--text-muted); font-size: 12px; }
.cm-macro { color: var(--macro); font-weight: 600; }
.cm-macro-unknown { text-decoration: underline wavy var(--macro-unknown); text-underline-offset: 3px; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.chip { display: inline-flex; gap: 2px; align-items: center; background: var(--surface-2); border: 1px solid var(--border); border-radius: 999px; padding: 0 2px 0 8px; }
.chip button { border: 0; background: none; padding: 0 4px; }
.greeting { display: grid; grid-template-columns: auto 1fr; gap: 8px; padding: 8px 0; border-bottom: 1px solid var(--border); }
.greeting.drag-over { outline: 2px dashed var(--accent); }
.drag-handle { cursor: grab; }
.greeting-actions { display: flex; gap: 6px; margin-top: 4px; }
.lorebook { display: grid; grid-template-columns: minmax(200px, 35%) 1fr; gap: var(--gap); }
.entry-row { display: flex; gap: 6px; align-items: center; height: 100%; }
.entry-row .entry-open { flex: 1; text-align: left; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; background: none; border-color: transparent; }
.entry-row.current .entry-open { background: var(--surface-2); border-color: var(--border); }
.entry-off { color: var(--text-muted); text-decoration: line-through; }
.decorators fieldset { border: 1px solid var(--border); border-radius: var(--radius); margin: 0 0 8px; }
.set-aside { color: var(--text-muted); font-style: italic; }
.raw-lines textarea { font-family: var(--mono); width: 100%; }

/* Review / Problems */
.review-step { border-bottom: 1px solid var(--border); padding: 8px 0; }
.change { padding: 6px 0; }
.change-status { font-size: 12px; color: var(--text-muted); }
.value { font-family: var(--mono); white-space: pre-wrap; background: var(--surface-2); padding: 4px 6px; border-radius: var(--radius); margin: 2px 0; }
.diff ins { background: var(--ins-bg); text-decoration: none; }
.diff del { background: var(--del-bg); }
.problems { list-style: none; padding: 0; }
.problem { display: flex; gap: 6px; align-items: baseline; padding: 4px 0; border-bottom: 1px solid var(--border); }
.severity-error { color: var(--error-text); }
.severity-warning { color: var(--warning-text); }
.severity-info { color: var(--info-text); }
.panel-footer { display: flex; flex-wrap: wrap; gap: 8px; padding-top: 8px; }
```

`apps/web/src/Toolbar.tsx` (create):

```tsx
/** Workspace actions in the header. Task 14 replaces this file (Export…, Back up workspace, Restore…). */
export function Toolbar() {
  return null;
}
```

`apps/web/src/App.tsx` (replace):

```tsx
import { useEffect, useState } from "react";
import { EditorLock, Workspace, type LockChannel } from "@ccedit/workspace";
import { WorkspaceProvider, broadcastLockChannel, useCard, useSelection } from "./state/WorkspaceContext.tsx";
import { useUndoKeys } from "./state/useUndoKeys.ts";
import { Columns } from "./layout/Columns.tsx";
import { StatusBar } from "./layout/StatusBar.tsx";
import { ThemeToggle } from "./layout/ThemeToggle.tsx";
import { CardList } from "./list/CardList.tsx";
import { ImportZone } from "./list/ImportZone.tsx";
import { StorageBanner } from "./banners/StorageBanner.tsx";
import { LockNotice } from "./banners/LockNotice.tsx";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import { Toolbar } from "./Toolbar.tsx";

export interface AppProps {
  /** Tests pass a workspace over MemoryStore; the page passes none and Workspace.open() picks the store. */
  workspace?: Workspace | undefined;
  /** Tests pass their own lock, or null for none (this tab edits); the page passes none and gets one over
   * BroadcastChannel("ccedit-lock") that flushes autosave before handing over. */
  lock?: EditorLock | null | undefined;
}

export function App({ workspace: given, lock: givenLock }: AppProps) {
  const [opened, setOpened] = useState<{ workspace: Workspace; lock: EditorLock | null } | undefined>();
  const [failure, setFailure] = useState<string | undefined>();

  useEffect(() => {
    let cancelled = false;
    let channel: LockChannel | undefined;
    (async () => {
      try {
        const workspace = given ?? (await Workspace.open());
        if (cancelled) return;
        let lock: EditorLock | null;
        if (givenLock !== undefined) lock = givenLock;
        else {
          channel = broadcastLockChannel("ccedit-lock");
          lock = new EditorLock(channel, { beforeHandOver: () => workspace.flush() });
        }
        setOpened({ workspace, lock });
      } catch (e) {
        if (!cancelled) setFailure(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
      channel?.close();
    };
  }, [given, givenLock]);

  if (failure) return <p role="alert" className="fatal">The workspace couldn't be opened: {failure}</p>;
  if (!opened) return <p className="loading" role="status">Opening the workspace…</p>;
  return (
    <WorkspaceProvider workspace={opened.workspace} lock={opened.lock}>
      <Shell />
    </WorkspaceProvider>
  );
}

function EditorArea() {
  const { current } = useSelection();
  const record = useCard(current);
  if (current === undefined) return <p className="empty">Select a card in the list, or import one.</p>;
  if (!record) return <p role="status">Loading…</p>;
  const name = record.card.data && typeof record.card.data === "object" && !Array.isArray(record.card.data) ? record.card.data.name : undefined;
  return <h2>{typeof name === "string" && name !== "" ? name : "(no name)"}</h2>;
}

function SidePanel() {
  return <p className="empty">Review and problems appear here.</p>;
}

function Shell() {
  useUndoKeys();
  return (
    <div className="app">
      <header className="app-header">
        <h1>Character Card Editor</h1>
        <ThemeToggle />
        <Toolbar />
      </header>
      <StorageBanner />
      <LockNotice />
      <main className="app-main">
        <Columns
          list={<ErrorBoundary name="card list"><ImportZone /><CardList /></ErrorBoundary>}
          editor={<ErrorBoundary name="editor"><EditorArea /></ErrorBoundary>}
          review={<ErrorBoundary name="review"><SidePanel /></ErrorBoundary>}
        />
      </main>
      <StatusBar />
    </div>
  );
}
```

`apps/web/src/main.tsx` (replace):

```tsx
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import "./styles/app.css";
import { App } from "./App.tsx";
import { applyTheme, loadTheme } from "./layout/theme.ts";

applyTheme(loadTheme());
const root = document.getElementById("root");
if (!root) throw new Error("#root is missing from index.html");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
```

- [ ] **Step 4: Run, expect PASS**

Run: `pnpm vitest run --project web apps/web/test/App.test.tsx apps/web/test/banners.test.tsx`
Expected: `Test Files  2 passed (2)`, `Tests  14 passed (14)`.
Run: `pnpm typecheck` → exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/state apps/web/src/download.ts apps/web/src/layout apps/web/src/list apps/web/src/banners \
  apps/web/src/ErrorBoundary.tsx apps/web/src/styles apps/web/src/Toolbar.tsx apps/web/src/App.tsx apps/web/src/main.tsx \
  apps/web/test/helpers.tsx apps/web/test/App.test.tsx apps/web/test/banners.test.tsx
git commit -m "Add the web shell: workspace context, card list, import, banners and lock notice"
```


### Task 10: CodeMirror field, editor tabs, Character and Greetings

**Goal:** A CodeMirror 6 text field with the V4 macro highlighter and token estimate, the Radix editor tabs, and the Character and Greetings tabs, every change one `workspace.edit` per burst of typing.

**Files:**
- Create: `apps/web/src/editor/useBuffered.ts`
- Create: `apps/web/src/editor/fields.tsx`
- Create: `apps/web/src/code/macros.ts`
- Create: `apps/web/src/code/CodeField.tsx`
- Create: `apps/web/src/code/BufferedCodeField.tsx`
- Create: `apps/web/src/editor/CharacterTab.tsx`
- Create: `apps/web/src/editor/GreetingsTab.tsx`
- Create: `apps/web/src/editor/EditorTabs.tsx`
- Create: `apps/web/src/editor/RawJsonTab.tsx`
- Create: `apps/web/src/editor/OriginalTab.tsx`
- Modify: `apps/web/src/App.tsx` (the editor column renders `EditorTabs` for the selected card)
- Test: `apps/web/test/CodeField.test.tsx`
- Test: `apps/web/test/editor.test.tsx`

**Acceptance Criteria:**
- [ ] `CodeField({ value, onChange, readOnly?, language?, label? })` calls `onChange` on every change; a new `value` replaces the text; `readOnly` makes it not editable; `label` is its aria-label; it has no CodeMirror history (undo is the workspace's).
- [ ] `BufferedCodeField` (and `TextInput`) commit once per burst through `useBuffered`: 500 ms after the last change, at once on blur, on a flush (undo keys, card switch, structural edits) and on unmount; a new value from outside replaces the text unless a burst is pending.
- [ ] Known V4 §10.3 macros (`char`, `user`, `original`, `random`, `pick`, `roll`, `reverse`, `//`, `hidden_key`, `comment`, `lang`, `asset`, `getvar`, `setvar`; any case; `:` or `::`; nested) get class `cm-macro`; any other `{{…}}` gets `cm-macro-unknown` (a soft wavy underline).
- [ ] Each text field shows "≈ N tokens (estimate)" with N = ceil(characters / 4); `language="json"` shows neither marks nor estimate.
- [ ] Editor tabs Character, Greetings, Raw JSON, Original (Task 11 adds Lorebook) follow `useSelection().tab`; `openField` switches the tab and focuses the control whose `data-path` covers the path.
- [ ] Character: name, nickname (empty removes it), description, personality, scenario, example messages, system prompt, post-history instructions, creator notes, tags (chips), creator, character version, each at its `/data/<key>` pointer built with `pointer()`.
- [ ] Greetings: first message; alternate and group-only greetings reorder by drag or Alt+↑/↓ on the handle (one edit of a remove and an add), Make first swaps an alternate with `first_mes` (one edit), Add and Delete are one edit each.

**Verify:** `pnpm vitest run --project web apps/web/test/CodeField.test.tsx apps/web/test/editor.test.tsx` → `Tests  17 passed (17)`; `pnpm vitest run --project web` → `Tests  31 passed (31)`; `pnpm typecheck` → exit 0

**Steps:**

- [ ] **Step 1: Write the failing tests**


`apps/web/test/CodeField.test.tsx` (create):

```tsx
import { describe, expect, test, vi } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { CodeField } from "../src/code/CodeField.tsx";
import { BufferedCodeField } from "../src/code/BufferedCodeField.tsx";
import { estimateTokens, findMacros } from "../src/code/macros.ts";
import { codeView, openWorkspace, renderWithWorkspace, typeCode } from "./helpers.tsx";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("macros", () => {
  test("findMacros knows the V4 §10.3 macros, any case and either separator, nested ones too", () => {
    const text = "Hi {{char}}, {{User}}! {{random::{{user}},b}} {{roll:d6}} {{// note}} {{foo}} {{ char }}";
    expect(findMacros(text).map((m) => [text.slice(m.from, m.to), m.known])).toEqual([
      ["{{char}}", true],
      ["{{User}}", true],
      ["{{random::{{user}},b}}", true],
      ["{{user}}", true],
      ["{{roll:d6}}", true],
      ["{{// note}}", true],
      ["{{foo}}", false],
      ["{{ char }}", false],
    ]);
  });

  test("the token estimate is characters / 4, rounded up", () => {
    expect(estimateTokens("")).toBe(0);
    expect(estimateTokens("abcd")).toBe(1);
    expect(estimateTokens("abcde")).toBe(2);
  });
});

describe("CodeField", () => {
  test("decorates known macros and underlines unknown ones; shows the token estimate", () => {
    const { container } = render(<CodeField label="Description" value="Hi {{char}}, meet {{wat}}" onChange={() => undefined} />);
    expect(container.querySelector(".cm-macro")?.textContent).toBe("{{char}}");
    expect(container.querySelector(".cm-macro-unknown")?.textContent).toBe("{{wat}}");
    expect(screen.getByText("≈ 7 tokens (estimate)")).toBeTruthy();
  });

  test("onChange fires on every change", () => {
    const onChange = vi.fn();
    render(<CodeField label="Scenario" value="" onChange={onChange} />);
    typeCode("Scenario", "a");
    typeCode("Scenario", "ab");
    expect(onChange.mock.calls).toEqual([["a"], ["ab"]]);
  });

  test("language json: no macro marks, no token estimate", () => {
    const { container } = render(<CodeField label="Raw" value={'{"a": "{{char}}"}'} onChange={() => undefined} language="json" />);
    expect(container.querySelector(".cm-macro")).toBeNull();
    expect(screen.queryByText(/tokens \(estimate\)/)).toBeNull();
    expect(screen.getByRole("textbox", { name: "Raw" })).toBeTruthy();
  });

  test("a new value from outside replaces the text; readOnly makes it not editable", () => {
    function Host() {
      const [value, setValue] = useState("one");
      const [readOnly, setReadOnly] = useState(false);
      return (
        <>
          <CodeField label="Notes" value={value} readOnly={readOnly} onChange={() => undefined} />
          <button type="button" onClick={() => { setValue("two"); setReadOnly(true); }}>change</button>
        </>
      );
    }
    render(<Host />);
    expect(codeView("Notes").state.doc.toString()).toBe("one");
    expect(screen.getByRole("textbox", { name: "Notes" }).getAttribute("contenteditable")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "change" }));
    expect(codeView("Notes").state.doc.toString()).toBe("two");
    expect(screen.getByRole("textbox", { name: "Notes" }).getAttribute("contenteditable")).toBe("false");
  });
});

describe("BufferedCodeField", () => {
  test("a burst of typing is one commit, 500 ms after the last change", async () => {
    const onCommit = vi.fn();
    await renderWithWorkspace(await openWorkspace(), <BufferedCodeField label="Scenario" value="" onCommit={onCommit} />);
    typeCode("Scenario", "a");
    await sleep(150);
    typeCode("Scenario", "ab");
    await sleep(150);
    typeCode("Scenario", "abc");
    await sleep(300);
    expect(onCommit).not.toHaveBeenCalled();
    await waitFor(() => expect(onCommit).toHaveBeenCalledTimes(1));
    expect(onCommit).toHaveBeenCalledWith("abc");
    expect(screen.getByText("≈ 1 tokens (estimate)")).toBeTruthy();
  });

  test("blur commits at once", async () => {
    const onCommit = vi.fn();
    await renderWithWorkspace(await openWorkspace(), <BufferedCodeField label="Scenario" value="" onCommit={onCommit} />);
    typeCode("Scenario", "typed");
    fireEvent.blur(screen.getByRole("textbox", { name: "Scenario" }));
    expect(onCommit).toHaveBeenCalledWith("typed");
  });
});
```

`apps/web/test/editor.test.tsx` (create):

```tsx
import { describe, expect, test } from "vitest";
import type { ReactNode } from "react";
import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { CharacterTab } from "../src/editor/CharacterTab.tsx";
import { GreetingsTab } from "../src/editor/GreetingsTab.tsx";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { useSelection } from "../src/state/WorkspaceContext.tsx";
import { importCard, openWorkspace, renderWithWorkspace, typeCode, v2Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);

async function setup(ui: (id: CardId) => ReactNode) {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, v2Card());
  await renderWithWorkspace(workspace, ui(id));
  return { workspace, id, user: userEvent.setup() };
}

describe("Character tab", () => {
  test("typing in Name is one edit per burst, undone in one step", async () => {
    const { workspace, id, user } = await setup((id) => <CharacterTab id={id} />);
    const name = await screen.findByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Bella");
    await waitFor(async () => expect(await at(workspace, id, "/data/name")).toBe("Bella"));
    expect(workspace.canUndo(id)).toBe(true);
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/name")).toBe("Aria");
    expect(workspace.canUndo(id)).toBe(false);
    await waitFor(() => expect((screen.getByRole("textbox", { name: "Name" }) as HTMLInputElement).value).toBe("Aria"));
  });

  test("long text fields are CodeFields writing their V4 path", async () => {
    const { workspace, id } = await setup((id) => <CharacterTab id={id} />);
    await screen.findByRole("textbox", { name: "Example messages" });
    typeCode("Example messages", "<START>\n{{user}}: hi");
    await waitFor(async () => expect(await at(workspace, id, "/data/mes_example")).toBe("<START>\n{{user}}: hi"));
    expect(screen.getByRole("textbox", { name: "Description" }).textContent).toBe("Desc of {{char}}");
  });

  test("tags are chips: Enter adds, × removes", async () => {
    const { workspace, id, user } = await setup((id) => <CharacterTab id={id} />);
    await user.type(await screen.findByRole("textbox", { name: "Add to Tags" }), "brave{Enter}");
    await waitFor(async () => expect(await at(workspace, id, "/data/tags")).toEqual(["nsfw", "fantasy", "brave"]));
    await user.click(await screen.findByRole("button", { name: "Remove nsfw" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/tags")).toEqual(["fantasy", "brave"]));
  });

  test("an empty nickname removes the field", async () => {
    const { workspace, id, user } = await setup((id) => <CharacterTab id={id} />);
    const nick = await screen.findByRole("textbox", { name: "Nickname" });
    await user.type(nick, "Ari");
    await waitFor(async () => expect(await at(workspace, id, "/data/nickname")).toBe("Ari"));
    await user.clear(nick);
    await waitFor(async () => expect(await at(workspace, id, "/data/nickname")).toBeUndefined());
  });
});

describe("Greetings tab", () => {
  test("Alt+Down on a handle moves the greeting, as one undoable edit", async () => {
    const { workspace, id, user } = await setup((id) => <GreetingsTab id={id} />);
    const handle = await screen.findByRole("button", { name: /^Move alternate greeting 1/ });
    handle.focus();
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(async () => expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Alt two", "Alt one"]));
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toMatch(/^Move alternate greeting 2/));
    await workspace.undo(id);
    expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Alt one", "Alt two"]);
  });

  test("dragging a greeting onto another moves it there", async () => {
    const { workspace, id } = await setup((id) => <GreetingsTab id={id} />);
    const list = await screen.findByRole("region", { name: "Alternate greetings" });
    const items = list.querySelectorAll<HTMLElement>(".greeting");
    fireEvent.dragStart(items[1]!);
    fireEvent.dragOver(items[0]!);
    fireEvent.drop(items[0]!);
    await waitFor(async () => expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Alt two", "Alt one"]));
  });

  test("Make first swaps the greeting with the first message", async () => {
    const { workspace, id, user } = await setup((id) => <GreetingsTab id={id} />);
    const list = await screen.findByRole("region", { name: "Alternate greetings" });
    await user.click(within(list).getAllByRole("button", { name: "Make first" })[1]!);
    await waitFor(async () => expect(await at(workspace, id, "/data/first_mes")).toBe("Alt two"));
    expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Alt one", "Hello {{user}}"]);
  });

  test("Add and Delete", async () => {
    const { workspace, id, user } = await setup((id) => <GreetingsTab id={id} />);
    await user.click(await screen.findByRole("button", { name: "Add group-only greeting" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/group_only_greetings")).toEqual([""]));
    await user.click(await screen.findByRole("button", { name: "Delete alternate greeting 1" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/alternate_greetings")).toEqual(["Alt two"]));
  });
});

describe("Editor tabs", () => {
  function OpenButton({ id, path }: { id: CardId; path: string }) {
    const selection = useSelection();
    return <button type="button" onClick={() => selection.openField(id, "greetings", path)}>open</button>;
  }

  test("a card has its tabs; openField switches tab and focuses the field", async () => {
    const { id, user } = await setup((id) => (<><OpenButton id={id} path="/data/alternate_greetings/1" /><EditorTabs id={id} /></>));
    await screen.findByRole("tablist", { name: "Editor tabs" });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(EXPECTED_TABS);
    await user.click(screen.getByRole("button", { name: "open" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Greetings" }).getAttribute("aria-selected")).toBe("true"));
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Move alternate greeting 2 (Alt+Up / Alt+Down)"));
    void id;
  });
});

const EXPECTED_TABS = ["Character", "Greetings", "Raw JSON", "Original"];
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run --project web apps/web/test/CodeField.test.tsx apps/web/test/editor.test.tsx`
Expected: FAIL — `Failed to resolve import "../src/code/CodeField.tsx"` and `"../src/editor/CharacterTab.tsx"`.

- [ ] **Step 3: Implement**

`useBuffered` is shared by every typed field: local text, one commit per burst, registered with the provider's flush registry so undo and card switches commit first. `CodeField` itself reports every change; `BufferedCodeField` puts the two together for the editor tabs.


`apps/web/src/editor/useBuffered.ts` (create):

```ts
import { useCallback, useEffect, useRef, useState } from "react";
import { useFlushRegistry } from "../state/WorkspaceContext.tsx";

/** A text value typed locally and committed once per burst: `ms` after the last keystroke, on flush (undo,
 * card switch, structural edits) and on unmount. A new `value` from outside (undo, another view) replaces
 * the local text unless a burst is still pending. */
export function useBuffered(value: string, commit: (v: string) => void | Promise<void>, ms = 500) {
  const [local, setLocal] = useState(value);
  const text = useRef(value);
  const committed = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commitRef = useRef(commit);
  commitRef.current = commit;

  const flush = useCallback(async () => {
    if (timer.current !== undefined) {
      clearTimeout(timer.current);
      timer.current = undefined;
    }
    if (text.current === committed.current) return;
    committed.current = text.current;
    await commitRef.current(text.current);
  }, []);

  const set = useCallback((v: string) => {
    text.current = v;
    setLocal(v);
    if (timer.current !== undefined) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), ms);
  }, [flush, ms]);

  useEffect(() => {
    if (timer.current !== undefined) return; // the user is typing; their burst wins
    committed.current = value;
    if (value !== text.current) {
      text.current = value;
      setLocal(value);
    }
  }, [value]);

  const { register } = useFlushRegistry();
  useEffect(() => register(flush), [register, flush]);
  useEffect(() => () => void flush(), [flush]);

  return { local, set, flush, pending: () => timer.current !== undefined };
}
```

`apps/web/src/editor/fields.tsx` (create):

```tsx
import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import { useBuffered } from "./useBuffered.ts";

/** A labelled block whose data-path lets the Review and Problems panels bring it into view. */
export function Field({ label, path, children, hint }: { label: string; path: string; children: ReactNode; hint?: ReactNode }) {
  return (
    <div className="field" data-path={path}>
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="hint">{hint}</span>}
    </div>
  );
}

/** A one-line text input committed once per burst of typing (500 ms), on blur and on flush. */
export function TextInput({ label, value, onCommit, readOnly, path }: {
  label: string; value: string; onCommit: (v: string) => void | Promise<void>; readOnly: boolean; path: string;
}) {
  const buffer = useBuffered(value, onCommit);
  return (
    <div className="field" data-path={path}>
      <label className="field-label">
        {label}
        <input type="text" value={buffer.local} readOnly={readOnly} onChange={(e) => buffer.set(e.target.value)} onBlur={() => void buffer.flush()} />
      </label>
    </div>
  );
}

/** A number committed on blur or Enter. Empty commits undefined (the field is removed) when `optional`. */
export function NumberInput({ label, value, onCommit, readOnly, optional = false, integer = true, min, max }: {
  label: string; value: number | undefined; onCommit: (v: number | undefined) => void | Promise<void>; readOnly: boolean;
  optional?: boolean; integer?: boolean; min?: number; max?: number;
}) {
  const [text, setText] = useState(value === undefined ? "" : String(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { setText(value === undefined ? "" : String(value)); setInvalid(false); }, [value]);
  const commit = () => {
    const t = text.trim();
    if (t === "") {
      if (optional) { if (value !== undefined) void onCommit(undefined); setInvalid(false); }
      else { setText(value === undefined ? "" : String(value)); }
      return;
    }
    const n = Number(t);
    const ok = Number.isFinite(n) && (!integer || Number.isInteger(n)) && (min === undefined || n >= min) && (max === undefined || n <= max);
    if (!ok) { setInvalid(true); return; }
    setInvalid(false);
    if (n !== value) void onCommit(n);
  };
  return (
    <label>
      {label}
      <input type="number" inputMode="numeric" value={text} readOnly={readOnly} aria-invalid={invalid || undefined}
        min={min} max={max} step={integer ? 1 : "any"}
        onChange={(e) => setText(e.target.value)} onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />
      {invalid && <span className="inline-error">{integer ? "A whole number" : "A number"}{min !== undefined && max !== undefined ? ` from ${min} to ${max}` : ""}</span>}
    </label>
  );
}

/** A list of short strings as chips (tags, keys): Enter or "," adds the typed text, × removes one. */
export function ChipInput({ label, values, onAdd, onRemove, readOnly, path }: {
  label: string; values: readonly string[]; onAdd: (v: string) => void | Promise<void>; onRemove: (index: number) => void | Promise<void>;
  readOnly: boolean; path: string;
}) {
  const [draft, setDraft] = useState("");
  const add = () => {
    const v = draft.trim();
    setDraft("");
    if (v !== "") void onAdd(v);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") {
      e.preventDefault();
      add();
    }
  };
  return (
    <div className="field" data-path={path}>
      <span className="field-label" id={`${path}-label`}>{label}</span>
      <div className="chips" role="group" aria-labelledby={`${path}-label`}>
        {values.map((v, i) => (
          <span className="chip" key={`${i}:${v}`}>
            {v}
            {!readOnly && <button type="button" aria-label={`Remove ${v}`} onClick={() => void onRemove(i)}>×</button>}
          </span>
        ))}
        {!readOnly && (
          <input type="text" aria-label={`Add to ${label}`} value={draft} placeholder="Add…"
            onChange={(e) => setDraft(e.target.value)} onKeyDown={onKey} onBlur={add} />
        )}
      </div>
    </div>
  );
}
```

`apps/web/src/code/macros.ts` (create):

```ts
import { RangeSetBuilder } from "@codemirror/state";
import { Decoration, ViewPlugin, type DecorationSet, type EditorView, type ViewUpdate } from "@codemirror/view";

/** The macros of V4 §10.3 (names compare without regard to case; `//` is the note `{{// A}}`). */
export const KNOWN_MACROS: ReadonlySet<string> = new Set([
  "char", "user", "original", "random", "pick", "roll", "reverse", "//", "hidden_key", "comment", "lang", "asset", "getvar", "setvar",
]);

export interface MacroSpan { from: number; to: number; name: string; known: boolean }

function classify(inner: string): { name: string; known: boolean } {
  if (inner === "//" || inner.startsWith("// ")) return { name: "//", known: true };
  const m = /^([A-Za-z_][A-Za-z0-9_]*)(?::|$)/.exec(inner);
  if (!m) return { name: inner, known: false };
  const name = m[1]!.toLowerCase();
  return { name, known: KNOWN_MACROS.has(name) };
}

/** Every `{{…}}` in `text`, nested ones included (V4 §10.1), in document order. */
export function findMacros(text: string): MacroSpan[] {
  const out: MacroSpan[] = [];
  const open: number[] = [];
  for (let i = 0; i < text.length - 1; i++) {
    if (text[i] === "{" && text[i + 1] === "{") {
      open.push(i);
      i++;
    } else if (text[i] === "}" && text[i + 1] === "}" && open.length > 0) {
      const from = open.pop()!;
      out.push({ from, to: i + 2, ...classify(text.slice(from + 2, i)) });
      i++;
    }
  }
  return out.sort((a, b) => a.from - b.from || b.to - a.to);
}

const knownMark = Decoration.mark({ class: "cm-macro" });
const unknownMark = Decoration.mark({ class: "cm-macro-unknown", attributes: { title: "Not a V4 macro" } });

function build(view: EditorView): DecorationSet {
  const b = new RangeSetBuilder<Decoration>();
  for (const m of findMacros(view.state.doc.toString())) b.add(m.from, m.to, m.known ? knownMark : unknownMark);
  return b.finish();
}

/** Highlights V4 macros; an unknown `{{…}}` gets a soft underline. */
export const macroHighlighter = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate) {
      if (u.docChanged) this.decorations = build(u.view);
    }
  },
  { decorations: (v) => v.decorations },
);

/** §5.2 token estimate: characters ÷ 4, rounded up. */
export const estimateTokens = (text: string): number => Math.ceil(text.length / 4);
```

`apps/web/src/code/CodeField.tsx` (create):

```tsx
import { useEffect, useRef } from "react";
import { Annotation, Compartment, EditorState } from "@codemirror/state";
import { EditorView, keymap, placeholder as placeholderExt } from "@codemirror/view";
import { defaultKeymap } from "@codemirror/commands";
import { estimateTokens, macroHighlighter } from "./macros.ts";

const External = Annotation.define<boolean>();

export interface CodeFieldProps {
  value: string;
  /** Called on every change of the text. Callers that edit the card buffer it (BufferedCodeField, useBuffered). */
  onChange: (text: string) => void;
  readOnly?: boolean | undefined;
  /** "text" (default) highlights V4 macros and shows the token estimate; "json" does neither. */
  language?: "text" | "json" | undefined;
  /** The accessible name of the text area. */
  label?: string | undefined;
  onBlur?: (() => void) | undefined;
  /** Override the language's defaults. */
  macros?: boolean | undefined;
  tokens?: boolean | undefined;
  placeholder?: string | undefined;
}

const editable = (readOnly: boolean) => [EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)];

/** A CodeMirror 6 text field over a string. A new `value` replaces the text. No CodeMirror history: undo is
 * the workspace's, per card. */
export function CodeField({ value, onChange, readOnly = false, language = "text", label, onBlur, macros, tokens, placeholder }: CodeFieldProps) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | undefined>(undefined);
  const editableSlot = useRef(new Compartment());
  const callbacks = useRef({ onChange, onBlur });
  callbacks.current = { onChange, onBlur };
  const highlight = macros ?? language === "text";
  const showTokens = tokens ?? language === "text";

  useEffect(() => {
    const v = new EditorView({
      parent: host.current!,
      state: EditorState.create({
        doc: value,
        extensions: [
          EditorView.lineWrapping,
          keymap.of(defaultKeymap),
          editableSlot.current.of(editable(readOnly)),
          label ? EditorView.contentAttributes.of({ "aria-label": label }) : [],
          highlight ? macroHighlighter : [],
          placeholder ? placeholderExt(placeholder) : [],
          EditorView.updateListener.of((u) => {
            if (u.docChanged && !u.transactions.some((t) => t.annotation(External))) callbacks.current.onChange(u.state.doc.toString());
          }),
          EditorView.domEventHandlers({ blur: () => { callbacks.current.onBlur?.(); } }),
        ],
      }),
    });
    view.current = v;
    return () => {
      v.destroy();
      view.current = undefined;
    };
    // The view is made once; value and readOnly changes are applied by the effects below.
  }, []);

  useEffect(() => {
    const v = view.current;
    if (!v) return;
    const doc = v.state.doc.toString();
    if (doc !== value) v.dispatch({ changes: { from: 0, to: doc.length, insert: value }, annotations: External.of(true) });
  }, [value]);

  useEffect(() => {
    view.current?.dispatch({ effects: editableSlot.current.reconfigure(editable(readOnly)) });
  }, [readOnly]);

  return (
    <div className="code-field-wrap">
      <div ref={host} className="code-field" />
      {showTokens && <span className="tokens">≈ {estimateTokens(value)} tokens (estimate)</span>}
    </div>
  );
}
```

`apps/web/src/code/BufferedCodeField.tsx` (create):

```tsx
import { useBuffered } from "../editor/useBuffered.ts";
import { CodeField } from "./CodeField.tsx";

/** A CodeField that commits once per burst of typing: 500 ms after the last change, on blur, on a flush
 * (undo keys, card switch, structural edits) and on unmount. Each commit is one workspace edit. */
export function BufferedCodeField({ value, onCommit, label, readOnly = false, debounceMs = 500 }: {
  value: string;
  onCommit: (text: string) => void | Promise<void>;
  label: string;
  readOnly?: boolean | undefined;
  debounceMs?: number | undefined;
}) {
  const buffer = useBuffered(value, onCommit, debounceMs);
  return <CodeField value={buffer.local} onChange={buffer.set} onBlur={() => void buffer.flush()} label={label} readOnly={readOnly} />;
}
```

`apps/web/src/editor/CharacterTab.tsx` (create):

```tsx
import { dictOf, listed, pointer, type Json } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../code/BufferedCodeField.tsx";
import { useCard, useEdit, useLock } from "../state/WorkspaceContext.tsx";
import { ChipInput, Field, TextInput } from "./fields.tsx";

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");

/** §5.2 long text fields, in the order of V4 §5.2 and §5.4. */
const LONG_FIELDS: readonly { key: string; label: string }[] = [
  { key: "description", label: "Description" },
  { key: "personality", label: "Personality" },
  { key: "scenario", label: "Scenario" },
  { key: "mes_example", label: "Example messages" },
  { key: "system_prompt", label: "System prompt" },
  { key: "post_history_instructions", label: "Post-history instructions" },
  { key: "creator_notes", label: "Creator notes" },
];

export function CharacterTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const edit = useEdit(id);
  const { readOnly } = useLock();
  if (!record) return <p role="status">Loading…</p>;
  const data = dictOf(record.card.data);
  const tags = listed(data.tags).filter((t): t is string => typeof t === "string");
  const set = (key: string, label: string) => (v: string) => edit([{ op: "add", path: pointer("data", key), value: v }], `Edit ${label.toLowerCase()}`);

  return (
    <div className="character-tab">
      <TextInput label="Name" path={pointer("data", "name")} value={text(data.name)} onCommit={set("name", "Name")} readOnly={readOnly} />
      <TextInput label="Nickname" path={pointer("data", "nickname")} value={text(data.nickname)} readOnly={readOnly}
        onCommit={(v) => edit([v === "" ? { op: "remove", path: pointer("data", "nickname") } : { op: "add", path: pointer("data", "nickname"), value: v }], "Edit nickname")} />
      {LONG_FIELDS.map((f) => (
        <Field key={f.key} label={f.label} path={pointer("data", f.key)}>
          <BufferedCodeField label={f.label} value={text(data[f.key])} onCommit={set(f.key, f.label)} readOnly={readOnly} />
        </Field>
      ))}
      <ChipInput label="Tags" path={pointer("data", "tags")} values={tags} readOnly={readOnly}
        onAdd={(v) => edit(Array.isArray(data.tags)
          ? [{ op: "add", path: pointer("data", "tags", data.tags.length), value: v }]
          : [{ op: "add", path: pointer("data", "tags"), value: [v] }], "Add tag")}
        onRemove={(i) => edit([{ op: "remove", path: pointer("data", "tags", i) }], "Remove tag")} />
      <TextInput label="Creator" path={pointer("data", "creator")} value={text(data.creator)} onCommit={set("creator", "Creator")} readOnly={readOnly} />
      <TextInput label="Character version" path={pointer("data", "character_version")} value={text(data.character_version)}
        onCommit={set("character_version", "Character version")} readOnly={readOnly} />
    </div>
  );
}
```

`apps/web/src/editor/GreetingsTab.tsx` (create):

```tsx
import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { dictOf, pointer, type Json, type PatchOp } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../code/BufferedCodeField.tsx";
import { useCard, useEdit, useFlushRegistry, useLock } from "../state/WorkspaceContext.tsx";
import { Field } from "./fields.tsx";

type ListKey = "alternate_greetings" | "group_only_greetings";
const strings = (v: Json | undefined): string[] => (Array.isArray(v) ? v.map((x) => (typeof x === "string" ? x : "")) : []);

/** Ops that move item `from` to index `to` of a list (one edit, so one undo step). */
export function moveOps(list: ListKey, items: readonly string[], from: number, to: number): PatchOp[] {
  if (from === to || to < 0 || to >= items.length) return [];
  return [
    { op: "remove", path: pointer("data", list, from) },
    { op: "add", path: pointer("data", list, to), value: items[from]! },
  ];
}

function GreetingList({ id, list, title, singular, items, exists, firstMes }: {
  id: CardId; list: ListKey; title: string; singular: string; items: string[]; exists: boolean; firstMes: string | undefined;
}) {
  const edit = useEdit(id);
  const { readOnly } = useLock();
  const { flush } = useFlushRegistry();
  const dragFrom = useRef<number | undefined>(undefined);
  const [over, setOver] = useState<number | undefined>();
  const [focusIndex, setFocusIndex] = useState<number | undefined>();
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusIndex === undefined) return;
    root.current?.querySelector<HTMLElement>(`[data-handle="${focusIndex}"]`)?.focus();
    setFocusIndex(undefined);
  }, [focusIndex, items]);

  // Structural edits first commit any text still being typed, so each is its own undo step.
  const run = async (ops: PatchOp[], label: string) => {
    if (ops.length === 0) return;
    await flush();
    await edit(ops, label);
  };
  const move = async (from: number, to: number) => {
    await run(moveOps(list, items, from, to), `Move ${singular}`);
    if (to >= 0 && to < items.length) setFocusIndex(to);
  };
  const onHandleKey = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    void move(i, e.key === "ArrowUp" ? i - 1 : i + 1);
  };
  const makeFirst = (i: number) => run([
    { op: "add", path: pointer("data", "first_mes"), value: items[i]! },
    { op: "replace", path: pointer("data", list, i), value: firstMes ?? "" },
  ], "Make greeting first");
  const add = () => run([exists
    ? { op: "add", path: pointer("data", list, items.length), value: "" }
    : { op: "add", path: pointer("data", list), value: [""] }], `Add ${singular}`);
  const remove = (i: number) => run([{ op: "remove", path: pointer("data", list, i) }], `Delete ${singular}`);

  return (
    <section className="greeting-list" aria-label={title} data-path={pointer("data", list)} ref={root}>
      <h3>{title}</h3>
      {items.length === 0 && <p className="empty">None.</p>}
      {items.map((g, i) => (
        <div key={i} className={`greeting${over === i ? " drag-over" : ""}`} data-path={pointer("data", list, i)}
          draggable={!readOnly}
          onDragStart={() => { dragFrom.current = i; }}
          onDragOver={(e) => { if (dragFrom.current !== undefined) { e.preventDefault(); setOver(i); } }}
          onDragLeave={() => setOver(undefined)}
          onDrop={(e) => {
            e.preventDefault();
            const from = dragFrom.current;
            dragFrom.current = undefined;
            setOver(undefined);
            if (from !== undefined) void move(from, i);
          }}
          onDragEnd={() => { dragFrom.current = undefined; setOver(undefined); }}>
          <button type="button" className="drag-handle" data-handle={i} disabled={readOnly}
            aria-label={`Move ${singular} ${i + 1} (Alt+Up / Alt+Down)`} onKeyDown={(e) => onHandleKey(e, i)}>⠿</button>
          <div>
            <BufferedCodeField label={`${title} ${i + 1}`} value={g} readOnly={readOnly}
              onCommit={(v) => edit([{ op: "replace", path: pointer("data", list, i), value: v }], `Edit ${singular}`)} />
            <div className="greeting-actions">
              {list === "alternate_greetings" && (
                <button type="button" disabled={readOnly} onClick={() => void makeFirst(i)}>Make first</button>
              )}
              <button type="button" disabled={readOnly} onClick={() => void remove(i)} aria-label={`Delete ${singular} ${i + 1}`}>Delete</button>
            </div>
          </div>
        </div>
      ))}
      <button type="button" disabled={readOnly} onClick={() => void add()}>Add {singular}</button>
    </section>
  );
}

/** §5.2 Greetings: first, alternate and group-only greetings; reorder by drag or Alt+↑/↓ on the handle. */
export function GreetingsTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const edit = useEdit(id);
  const { readOnly } = useLock();
  if (!record) return <p role="status">Loading…</p>;
  const data = dictOf(record.card.data);
  const firstMes = typeof data.first_mes === "string" ? data.first_mes : undefined;
  return (
    <div className="greetings-tab">
      <Field label="First message" path={pointer("data", "first_mes")}>
        <BufferedCodeField label="First message" value={firstMes ?? ""} readOnly={readOnly}
          onCommit={(v) => edit([{ op: "add", path: pointer("data", "first_mes"), value: v }], "Edit first message")} />
      </Field>
      <GreetingList id={id} list="alternate_greetings" title="Alternate greetings" singular="alternate greeting"
        items={strings(data.alternate_greetings)} exists={Array.isArray(data.alternate_greetings)} firstMes={firstMes} />
      <GreetingList id={id} list="group_only_greetings" title="Group-only greetings" singular="group-only greeting"
        items={strings(data.group_only_greetings)} exists={Array.isArray(data.group_only_greetings)} firstMes={firstMes} />
    </div>
  );
}
```

The Raw JSON and Original tabs start read-only here (CONTRACT ISSUE 5); Task 13 replaces both files, keeping the signatures.


`apps/web/src/editor/RawJsonTab.tsx` (create):

```tsx
import type { CardId } from "@ccedit/workspace";
import { useCard } from "../state/WorkspaceContext.tsx";

/** Raw JSON, read-only. (Task 13 adds "Edit raw".) */
export function RawJsonTab({ id }: { id: CardId }) {
  const record = useCard(id);
  if (!record) return <p role="status">Loading…</p>;
  return <pre className="value" data-path="" aria-label="Card JSON">{JSON.stringify(record.card, null, 2)}</pre>;
}
```

`apps/web/src/editor/OriginalTab.tsx` (create):

```tsx
import { useEffect, useState } from "react";
import type { CardId, OriginalRecord } from "@ccedit/workspace";
import { useWorkspace } from "../state/WorkspaceContext.tsx";

/** The imported file as found. (Task 13 adds Download original, Reset and Re-upgrade.) */
export function OriginalTab({ id }: { id: CardId }) {
  const workspace = useWorkspace();
  const [original, setOriginal] = useState<OriginalRecord | undefined | null>(null);
  useEffect(() => {
    let live = true;
    void workspace.original(id).then((o) => { if (live) setOriginal(o); });
    return () => { live = false; };
  }, [workspace, id]);
  if (original === null) return <p role="status">Loading…</p>;
  if (original === undefined) return <p className="empty">The original file is missing.</p>;
  return (
    <dl className="original">
      <dt>File</dt><dd>{original.fileName}</dd>
      <dt>Source form</dt><dd>{original.form}</dd>
      <dt>Container</dt><dd>{original.container}</dd>
      <dt>Fingerprint (SHA-256)</dt><dd><code>{original.sha256}</code></dd>
    </dl>
  );
}
```

`apps/web/src/editor/EditorTabs.tsx` (create):

```tsx
import { useEffect, useRef } from "react";
import { Tabs } from "radix-ui";
import type { CardId } from "@ccedit/workspace";
import { useCard, useSelection } from "../state/WorkspaceContext.tsx";
import { focusField, type EditorTab } from "../state/selection.ts";
import { ErrorBoundary } from "../ErrorBoundary.tsx";
import { CharacterTab } from "./CharacterTab.tsx";
import { GreetingsTab } from "./GreetingsTab.tsx";
import { RawJsonTab } from "./RawJsonTab.tsx";
import { OriginalTab } from "./OriginalTab.tsx";

const CARD_TABS: readonly { tab: EditorTab; label: string }[] = [
  { tab: "character", label: "Character" },
  { tab: "greetings", label: "Greetings" },
  { tab: "raw", label: "Raw JSON" },
  { tab: "original", label: "Original" },
];
const LOREBOOK_TABS = CARD_TABS.filter((t) => t.tab === "raw" || t.tab === "original");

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
            <ErrorBoundary name={t.label}>
              {t.tab === "character" ? <CharacterTab id={id} />
                : t.tab === "greetings" ? <GreetingsTab id={id} />
                : t.tab === "raw" ? <RawJsonTab id={id} />
                : <OriginalTab id={id} />}
            </ErrorBoundary>
          </Tabs.Content>
        ))}
      </div>
    </Tabs.Root>
  );
}
```

`apps/web/src/App.tsx` (replace):

```tsx
import { useEffect, useState } from "react";
import { EditorLock, Workspace, type LockChannel } from "@ccedit/workspace";
import { WorkspaceProvider, broadcastLockChannel, useSelection } from "./state/WorkspaceContext.tsx";
import { useUndoKeys } from "./state/useUndoKeys.ts";
import { Columns } from "./layout/Columns.tsx";
import { StatusBar } from "./layout/StatusBar.tsx";
import { ThemeToggle } from "./layout/ThemeToggle.tsx";
import { CardList } from "./list/CardList.tsx";
import { ImportZone } from "./list/ImportZone.tsx";
import { StorageBanner } from "./banners/StorageBanner.tsx";
import { LockNotice } from "./banners/LockNotice.tsx";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { EditorTabs } from "./editor/EditorTabs.tsx";

export interface AppProps {
  /** Tests pass a workspace over MemoryStore; the page passes none and Workspace.open() picks the store. */
  workspace?: Workspace | undefined;
  /** Tests pass their own lock, or null for none (this tab edits); the page passes none and gets one over
   * BroadcastChannel("ccedit-lock") that flushes autosave before handing over. */
  lock?: EditorLock | null | undefined;
}

export function App({ workspace: given, lock: givenLock }: AppProps) {
  const [opened, setOpened] = useState<{ workspace: Workspace; lock: EditorLock | null } | undefined>();
  const [failure, setFailure] = useState<string | undefined>();

  useEffect(() => {
    let cancelled = false;
    let channel: LockChannel | undefined;
    (async () => {
      try {
        const workspace = given ?? (await Workspace.open());
        if (cancelled) return;
        let lock: EditorLock | null;
        if (givenLock !== undefined) lock = givenLock;
        else {
          channel = broadcastLockChannel("ccedit-lock");
          lock = new EditorLock(channel, { beforeHandOver: () => workspace.flush() });
        }
        setOpened({ workspace, lock });
      } catch (e) {
        if (!cancelled) setFailure(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
      channel?.close();
    };
  }, [given, givenLock]);

  if (failure) return <p role="alert" className="fatal">The workspace couldn't be opened: {failure}</p>;
  if (!opened) return <p className="loading" role="status">Opening the workspace…</p>;
  return (
    <WorkspaceProvider workspace={opened.workspace} lock={opened.lock}>
      <Shell />
    </WorkspaceProvider>
  );
}

function EditorArea() {
  const { current } = useSelection();
  if (current === undefined) return <p className="empty">Select a card in the list, or import one.</p>;
  return <EditorTabs key={current} id={current} />;
}

function SidePanel() {
  return <p className="empty">Review and problems appear here.</p>;
}

function Shell() {
  useUndoKeys();
  return (
    <div className="app">
      <header className="app-header">
        <h1>Character Card Editor</h1>
        <ThemeToggle />
        <Toolbar />
      </header>
      <StorageBanner />
      <LockNotice />
      <main className="app-main">
        <Columns
          list={<ErrorBoundary name="card list"><ImportZone /><CardList /></ErrorBoundary>}
          editor={<ErrorBoundary name="editor"><EditorArea /></ErrorBoundary>}
          review={<ErrorBoundary name="review"><SidePanel /></ErrorBoundary>}
        />
      </main>
      <StatusBar />
    </div>
  );
}
```

- [ ] **Step 4: Run, expect PASS**

Run: `pnpm vitest run --project web`
Expected: `Test Files  4 passed (4)`, `Tests  31 passed (31)` (Task 9's 14 still pass).
Run: `pnpm typecheck` → exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/code apps/web/src/editor apps/web/src/App.tsx apps/web/test/CodeField.test.tsx apps/web/test/editor.test.tsx
git commit -m "Add the CodeMirror field with macro highlighting, the editor tabs, Character and Greetings"
```


### Task 11: Lorebook tab with decorator controls

**Goal:** The Lorebook tab: book settings, a virtualised entry list (search, enabled filter, add / duplicate / delete / reorder), the entry pane, and the decorator form over core `parseRun` / `serializeRun` / `editLine` / `withLines` / `bodyText` / `withBodyText` and the Task 2 table constants, with the raw CodeMirror view one toggle away, both editing the same `DecoratorRun`.

**Files:**
- Create: `apps/web/src/editor/lorebook/decorators.ts`
- Create: `apps/web/src/editor/lorebook/book.ts`
- Create: `apps/web/src/editor/lorebook/DecoratorControls.tsx`
- Create: `apps/web/src/editor/lorebook/EntryList.tsx`
- Create: `apps/web/src/editor/lorebook/EntryPane.tsx`
- Create: `apps/web/src/editor/lorebook/LorebookTab.tsx`
- Modify: `apps/web/src/editor/EditorTabs.tsx` (add the Lorebook tab)
- Modify: `apps/web/test/editor.test.tsx` (the expected tab list gains Lorebook)
- Test: `apps/web/test/decorators.test.ts`
- Test: `apps/web/test/lorebook.test.tsx`

**Acceptance Criteria:**
- [ ] Entries are edited at `/data/character_book/entries` for a card and `/data/entries` for a standalone lorebook; a lorebook file shows only Lorebook, Raw JSON and Original. A card without a book offers "Add a lorebook".
- [ ] Book settings: name, description, scan depth, token budget, recursive scanning (absent = the application decides).
- [ ] The entry list is virtualised (@tanstack/react-virtual); search covers keys, comment, content and name; the enabled filter shows all / enabled / disabled; Add and Duplicate (inserted right after the original) give a fresh id with core `freshEntryId(entry, n, isTaken)` (the lift's scheme: slug of comment or name, else `entry-n`, then `-2`…); Delete; move up/down by button or Alt+↑/↓ on a row. Each is one edit.
- [ ] The entry pane edits name, comment, keys, enabled, constant, use_regex, case_sensitive (tri-state), insertion order and priority.
- [ ] The decorator form covers position (an open enum: a custom value is kept and shown), depth / reverse depth / instruct depth / reverse instruct depth with the §9.3 order rule from core `PLACEMENT_ORDER` (set-aside ones are marked), role, the `@@additional_keys` conditions (one line each), `@@exclude_keys` / `@@exclude_keys_all`, probability, recursion and word matching (core `EXCLUSIVE_PAIRS`) and the forcing decorators (core `FORCING_ORDER`; every one after the first present is marked set aside). A line shows in the form only when core `argProblem` finds its value valid; unknown, rare, repeated (except `REPEATABLE`) and invalid lines are editable raw lines; text that is not decorator lines is refused with a message.
- [ ] Editing one decorator in the form changes only that line of `content`; untouched lines keep their raw text byte for byte; the text field shows `bodyText(run)` and writes `withBodyText(run, text)` (never `body` directly); switching between Form and Raw makes no edit and shows the same content.
- [ ] Every form edit first flushes pending typing and applies its change to the latest stored content, so a burst in the text field and a form change never overwrite each other.

**Verify:** `pnpm vitest run --project web apps/web/test/decorators.test.ts apps/web/test/lorebook.test.tsx` → `Tests  19 passed (19)`; `pnpm vitest run --project web` → `Tests  50 passed (50)`; `pnpm typecheck` → exit 0

**Steps:**

- [ ] **Step 1: Write the failing tests**


`apps/web/test/decorators.test.ts` (create):

```ts
import { describe, expect, test } from "vitest";
import { parseRun, serializeRun } from "@ccedit/core";
import {
  conditions, forcingSetAside, formLines, hasFlag, placementSetAside, replaceRaw, setCondition, setDecorator, setFlag, setOneOf,
} from "../src/editor/lorebook/decorators.ts";
import { entryMatches, entryTitle, freshId } from "../src/editor/lorebook/book.ts";

const CONTENT = "@@additional_keys a ,b\n@@depth 2\n@@myapp_x  1\n\nBody text";
const round = (c: string, f: (r: ReturnType<typeof parseRun>) => ReturnType<typeof parseRun>) => serializeRun(f(parseRun(c)));

describe("decorator form helpers", () => {
  test("the form shows the first fitting line of each name and every @@additional_keys line", () => {
    const run = parseRun("@@depth 2\n@@depth 3\n@@additional_keys a\n@@additional_keys b\n@@myapp 1\n@@position somewhere\n@@role nobody\n\nBody");
    expect(formLines(run)).toEqual([true, false, true, true, false, true, false]); // @@position is an open enum (V4 §9.3)
  });

  test("setting one decorator re-emits only that line", () => {
    expect(round(CONTENT, (r) => setDecorator(r, "depth", ["5"]))).toBe("@@additional_keys a ,b\n@@depth 5\n@@myapp_x  1\n\nBody text");
    expect(round(CONTENT, (r) => setDecorator(r, "depth", undefined))).toBe("@@additional_keys a ,b\n@@myapp_x  1\n\nBody text");
  });

  test("a new decorator is added to the run; the body stays the body", () => {
    const out = round(CONTENT, (r) => setDecorator(r, "role", ["system"]));
    const run = parseRun(out);
    expect(run.lines.map((l) => l.raw)).toEqual(["@@additional_keys a ,b", "@@depth 2", "@@myapp_x  1", "@@role system"]);
    expect(run.body.trim()).toBe("Body text");
  });

  test("flags and one-of groups", () => {
    let run = setFlag(parseRun("Body"), "activate", true);
    expect(hasFlag(run, "activate")).toBe(true);
    run = setOneOf(run, ["recursive", "unrecursive"], "recursive");
    run = setOneOf(run, ["recursive", "unrecursive"], "unrecursive");
    expect(run.lines.map((l) => l.name)).toEqual(["activate", "unrecursive"]);
    run = setFlag(run, "activate", false);
    expect(run.lines.map((l) => l.name)).toEqual(["unrecursive"]);
  });

  test("@@additional_keys conditions: one per line, edited, added and removed by line", () => {
    const run = parseRun("@@additional_keys a,b\n@@depth 1\n@@additional_keys c\n\nBody");
    expect(conditions(run)).toEqual([{ index: 0, keys: ["a", "b"] }, { index: 2, keys: ["c"] }]);
    expect(serializeRun(setCondition(run, 2, ["c", "d, e"]))).toBe("@@additional_keys a,b\n@@depth 1\n@@additional_keys c,d\\, e\n\nBody");
    expect(serializeRun(setCondition(run, 0, []))).toBe("@@depth 1\n@@additional_keys c\n\nBody");
    expect(conditions(setCondition(run, undefined, ["z"])).map((c) => c.keys)).toEqual([["a", "b"], ["c"], ["z"]]);
  });

  test("raw lines: replaced as typed, removed when emptied, refused when not decorator lines", () => {
    const run = parseRun(CONTENT);
    expect(serializeRun(replaceRaw(run, 2, "@@myapp_x 2\n@@@activate"))).toBe("@@additional_keys a ,b\n@@depth 2\n@@myapp_x 2\n@@@activate\n\nBody text");
    expect(serializeRun(replaceRaw(run, 2, ""))).toBe("@@additional_keys a ,b\n@@depth 2\n\nBody text");
    expect(() => replaceRaw(run, 2, "not a decorator")).toThrow(/must start with @@/);
  });

  test("the §9.3 order rules mark what is set aside", () => {
    expect([...placementSetAside(parseRun("@@depth 2\n@@position after_char\n@@reverse_depth 1\n\nx"))].sort()).toEqual(["depth", "reverse_depth"]);
    expect([...placementSetAside(parseRun("@@reverse_depth 1\n@@depth 2\n\nx"))]).toEqual(["reverse_depth"]);
    expect([...forcingSetAside(parseRun("@@dont_activate\n@@activate\n\nx"))]).toEqual(["dont_activate"]);
    expect([...forcingSetAside(parseRun("@@keep_activate_after_match\n@@dont_activate_after_match\n\nx"))]).toEqual(["keep_activate_after_match"]);
  });
});

describe("book helpers", () => {
  test("freshId uses the lift's scheme (core freshEntryId) and skips ids in use, compared as text", () => {
    expect(freshId({}, 3, [{ id: 1 }, { id: 2 }])).toBe("entry-3");
    expect(freshId({}, 1, [{ id: "entry-1" }])).toBe("entry-1-2");
    expect(freshId({ comment: "North Wing!" }, 2, [{ id: 1 }])).toBe("north-wing");
    expect(freshId({ comment: "north wing" }, 2, [{ id: "north-wing" }])).toBe("north-wing-2");
  });

  test("search covers keys, comment and content; the title falls back to keys and id", () => {
    const e = { id: 3, keys: ["Castle"], comment: "north wing", content: "Stone walls." };
    expect(entryMatches(e, "castle")).toBe(true);
    expect(entryMatches(e, "NORTH")).toBe(true);
    expect(entryMatches(e, "walls")).toBe(true);
    expect(entryMatches(e, "tower")).toBe(false);
    expect(entryTitle(e)).toBe("north wing");
    expect(entryTitle({ id: 3, keys: ["a", "b"] })).toBe("a, b");
    expect(entryTitle({ id: 3, keys: [] })).toBe("Entry 3");
  });
});
```

`apps/web/test/lorebook.test.tsx` (create):

```tsx
import { describe, expect, test } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, parseRun, type Json } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { LorebookTab } from "../src/editor/lorebook/LorebookTab.tsx";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { useSelection } from "../src/state/WorkspaceContext.tsx";
import { codeView, importCard, openWorkspace, renderWithWorkspace, typeCode, v2Card } from "./helpers.tsx";

const CONTENT = "@@additional_keys a ,b\n@@depth 2\n@@myapp_x  1\n\nBody text";
const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
const content0 = "/data/character_book/entries/0/content";

function card() {
  return v2Card({
    character_book: {
      entries: [
        { id: 1, keys: ["castle"], content: CONTENT, enabled: true, insertion_order: 1, extensions: {} },
        { id: 2, keys: ["tower"], comment: "the tower", content: "The tower.", enabled: false, insertion_order: 2, extensions: {} },
      ],
    },
  });
}

async function setup() {
  const workspace = await openWorkspace();
  const id = await importCard(workspace, card());
  await renderWithWorkspace(workspace, <LorebookTab id={id} />);
  await screen.findByRole("group", { name: "Entry 1" });
  return { workspace, id, user: userEvent.setup() };
}

describe("decorator controls", () => {
  test("editing one decorator in the form changes only that line; switching views round-trips", async () => {
    const { workspace, id, user } = await setup();
    const depth = screen.getByRole("spinbutton", { name: "Depth" });
    expect((depth as HTMLInputElement).value).toBe("2");
    await user.clear(depth);
    await user.type(depth, "5");
    await user.tab();
    await waitFor(async () => expect(await at(workspace, id, content0)).toBe("@@additional_keys a ,b\n@@depth 5\n@@myapp_x  1\n\nBody text"));

    await user.click(screen.getByRole("button", { name: "Raw" }));
    expect(codeView("Content (raw)").state.doc.toString()).toBe("@@additional_keys a ,b\n@@depth 5\n@@myapp_x  1\n\nBody text");
    await user.click(screen.getByRole("button", { name: "Form" }));
    expect((screen.getByRole("spinbutton", { name: "Depth" }) as HTMLInputElement).value).toBe("5");
    expect(await at(workspace, id, content0)).toBe("@@additional_keys a ,b\n@@depth 5\n@@myapp_x  1\n\nBody text");

    // Switching views made no edit: one undo returns the imported content.
    await workspace.undo(id);
    expect(await at(workspace, id, content0)).toBe(CONTENT);
    expect(workspace.canUndo(id)).toBe(false);
  });

  test("an edit in the raw view shows in the form", async () => {
    const { workspace, id, user } = await setup();
    await user.click(screen.getByRole("button", { name: "Raw" }));
    typeCode("Content (raw)", "@@depth 7\n@@activate\n\nNew text");
    await waitFor(async () => expect(await at(workspace, id, content0)).toBe("@@depth 7\n@@activate\n\nNew text"));
    await user.click(screen.getByRole("button", { name: "Form" }));
    expect((screen.getByRole("spinbutton", { name: "Depth" }) as HTMLInputElement).value).toBe("7");
    expect((screen.getByRole("checkbox", { name: "@@activate" }) as HTMLInputElement).checked).toBe(true);
    expect(codeView("Content text").state.doc.toString()).toBe("New text"); // core bodyText: without the blank line
  });

  test("conditions are a list of @@additional_keys lines", async () => {
    const { workspace, id, user } = await setup();
    expect((screen.getByRole("textbox", { name: "Condition 1" }) as HTMLInputElement).value).toBe("a,b");
    await user.type(screen.getByRole("textbox", { name: "Add condition" }), "x, y{Enter}");
    await waitFor(async () => expect(parseRun(String(await at(workspace, id, content0))).lines.map((l) => l.raw))
      .toEqual(["@@additional_keys a ,b", "@@depth 2", "@@myapp_x  1", "@@additional_keys x,y"]));
    await user.click(screen.getByRole("button", { name: "Remove condition 1" }));
    await waitFor(async () => expect(parseRun(String(await at(workspace, id, content0))).lines.map((l) => l.raw))
      .toEqual(["@@depth 2", "@@myapp_x  1", "@@additional_keys x,y"]));
  });

  test("forcing decorators show which one is set aside", async () => {
    const { workspace, id, user } = await setup();
    await user.click(screen.getByRole("checkbox", { name: "@@dont_activate" }));
    await waitFor(async () => expect(String(await at(workspace, id, content0))).toContain("@@dont_activate"));
    await user.click(screen.getByRole("checkbox", { name: "@@activate" }));
    await waitFor(async () => expect(String(await at(workspace, id, content0))).toContain("@@activate"));
    const label = (name: RegExp) => screen.getByRole("checkbox", { name }).closest("label")!.textContent!.trim();
    await waitFor(() => expect(label(/^@@dont_activate\b(?!_)/)).toBe("@@dont_activate (set aside, V4 §9.3)"));
    expect(label(/^@@activate/)).toBe("@@activate");
  });

  test("unknown decorators are editable raw lines; text that isn't one is refused", async () => {
    const { workspace, id, user } = await setup();
    const raw = screen.getByRole("textbox", { name: "Decorator line 3" });
    expect((raw as HTMLTextAreaElement).value).toBe("@@myapp_x  1");
    await user.clear(raw);
    await user.type(raw, "@@myapp_x 2");
    await user.tab();
    await waitFor(async () => expect(await at(workspace, id, content0)).toBe("@@additional_keys a ,b\n@@depth 2\n@@myapp_x 2\n\nBody text"));
    const again = screen.getByRole("textbox", { name: "Decorator line 3" });
    await user.clear(again);
    await user.type(again, "not a decorator");
    await user.tab();
    expect((await screen.findByRole("alert")).textContent).toMatch(/must start with @@/);
    expect(await at(workspace, id, content0)).toBe("@@additional_keys a ,b\n@@depth 2\n@@myapp_x 2\n\nBody text");
  });
});

describe("entry list", () => {
  const titles = () => within(screen.getByRole("list", { name: "Entries" })).getAllByRole("listitem")
    .map((li) => li.querySelector(".entry-open")?.textContent);

  test("search and the enabled filter", async () => {
    const { user } = await setup();
    expect(titles()).toEqual(["castle", "the tower (disabled)"]);
    await user.type(screen.getByRole("searchbox", { name: "Search keys, comment and content" }), "body");
    expect(titles()).toEqual(["castle"]);
    await user.clear(screen.getByRole("searchbox", { name: "Search keys, comment and content" }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Show" }), "disabled");
    expect(titles()).toEqual(["the tower (disabled)"]);
  });

  test("add, duplicate with a fresh id, move and delete", async () => {
    const { workspace, id, user } = await setup();
    const ids = async () => ((await at(workspace, id, "/data/character_book/entries")) as { id: Json }[]).map((e) => e.id);
    await user.click(screen.getByRole("button", { name: "Add entry" }));
    await waitFor(async () => expect(await ids()).toEqual([1, 2, "entry-3"]));
    await screen.findByRole("group", { name: "Entry entry-3" });

    await user.click(screen.getByRole("button", { name: "castle" }));
    await user.click(screen.getByRole("button", { name: "Duplicate" }));
    await waitFor(async () => expect(await ids()).toEqual([1, "entry-2", 2, "entry-3"]));
    expect(await at(workspace, id, "/data/character_book/entries/1/content")).toBe(CONTENT);

    await user.click(screen.getByRole("button", { name: "Move the tower down" }));
    await waitFor(async () => expect(await ids()).toEqual([1, "entry-2", "entry-3", 2]));
    screen.getAllByRole("button", { name: "castle" })[0]!.focus();
    await user.keyboard("{Alt>}{ArrowDown}{/Alt}");
    await waitFor(async () => expect(await ids()).toEqual(["entry-2", 1, "entry-3", 2]));

    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(async () => expect(await ids()).toEqual(["entry-2", "entry-3", 2]));
  });

  test("book settings write under data.character_book", async () => {
    const { workspace, id, user } = await setup();
    await user.type(screen.getByRole("spinbutton", { name: "Scan depth" }), "4");
    await user.tab();
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/scan_depth")).toBe(4));
    await user.selectOptions(screen.getByRole("combobox", { name: "Recursive scanning" }), "no");
    await waitFor(async () => expect(await at(workspace, id, "/data/character_book/recursive_scanning")).toBe(false));
  });
});

describe("lorebook files and selection", () => {
  test("a standalone lorebook edits /data/entries and has only Lorebook, Raw JSON and Original", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, { spec: "lorebook_v3", data: { name: "World", entries: [{ id: 5, keys: ["sea"], content: "Salt.", enabled: true, insertion_order: 0, extensions: {} }], extensions: {} } }, "world.json");
    await renderWithWorkspace(workspace, <EditorTabs id={id} />);
    await screen.findByRole("tablist", { name: "Editor tabs" });
    expect(screen.getAllByRole("tab").map((t) => t.textContent)).toEqual(["Lorebook", "Raw JSON", "Original"]);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Add entry" }));
    await waitFor(async () => expect(((await at(workspace, id, "/data/entries")) as { id: Json }[]).map((e) => e.id)).toEqual([5, "entry-2"]));
  });

  test("opening a field inside an entry selects that entry and focuses the field", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, card());
    function Open() {
      const s = useSelection();
      return <button type="button" onClick={() => s.openField(id, "lorebook", "/data/character_book/entries/1/keys")}>open</button>;
    }
    await renderWithWorkspace(workspace, <><Open /><EditorTabs id={id} /></>);
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "open" }));
    await screen.findByRole("group", { name: "Entry 2" });
    await waitFor(() => expect(document.activeElement?.getAttribute("aria-label")).toBe("Remove tower"));
  });
});
```

In `apps/web/test/editor.test.tsx` the card now has a Lorebook tab. Replace the line

```ts
const EXPECTED_TABS = ["Character", "Greetings", "Raw JSON", "Original"];
```

with

```ts
const EXPECTED_TABS = ["Character", "Greetings", "Lorebook", "Raw JSON", "Original"];
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run --project web apps/web/test/decorators.test.ts apps/web/test/lorebook.test.tsx apps/web/test/editor.test.tsx`
Expected: FAIL — `Failed to resolve import "../src/editor/lorebook/decorators.ts"` and `"../src/editor/lorebook/LorebookTab.tsx"`; in editor.test.tsx the tab list has no "Lorebook".

- [ ] **Step 3: Implement**

The form's helpers are pure functions over a `DecoratorRun`; only the line they change gets a new `raw` (core `editLine`, `formatLine` for a new line), lines are replaced with `withLines`, so `serializeRun` writes every other line back as it was.


`apps/web/src/editor/lorebook/decorators.ts` (create):

```ts
import {
  argProblem, editLine, EXCLUSIVE_PAIRS, FORCING_ORDER, formatLine, knownDecorator, parseRun, PLACEMENT_ORDER, REPEATABLE, withLines,
  type DecoratorLine, type DecoratorRun, type KnownDecoratorName,
} from "@ccedit/core";

/** Decorators the form edits (main §6.1). Every other line (rare or unknown ones, repeats, values that aren't
 * valid, §9.2) stays an editable raw line. */
export const FORM_DECORATORS: ReadonlySet<KnownDecoratorName> = new Set<KnownDecoratorName>([
  ...PLACEMENT_ORDER.flat(), "role",
  "additional_keys", "exclude_keys", "exclude_keys_all", "probability",
  ...EXCLUSIVE_PAIRS.flat(), "no_recursive_search",
  ...FORCING_ORDER,
]);

const repeatable = (name: string): boolean => (REPEATABLE as readonly string[]).includes(name);

/** Whether a line is one the form has a control for, with a valid value (core argProblem). */
function fitsForm(line: DecoratorLine): boolean {
  if (line.kind !== "known" || !FORM_DECORATORS.has(line.name)) return false;
  const k = knownDecorator(line.name);
  return k !== undefined && argProblem(k, line.args) === undefined;
}

/** For each line, whether the form shows it: the first line of each name when it fits; every line of a
 * repeatable decorator (@@additional_keys: each line is a condition of its own, V4 §9.3) that fits. A first
 * line that doesn't fit makes the later lines of its name raw too: the first is the one an application uses. */
export function formLines(run: DecoratorRun): boolean[] {
  const seen = new Set<string>();
  return run.lines.map((line) => {
    if (repeatable(line.name)) return fitsForm(line);
    if (seen.has(line.name)) return false;
    seen.add(line.name);
    return fitsForm(line);
  });
}

const indexOf = (run: DecoratorRun, name: string): number => {
  const shown = formLines(run);
  return run.lines.findIndex((l, i) => shown[i] && l.name === name);
};

/** The form's line for `name`, if the run has one. */
export const formLine = (run: DecoratorRun, name: string): DecoratorLine | undefined => run.lines[indexOf(run, name)];
export const argOf = (run: DecoratorRun, name: string): string | undefined => formLine(run, name)?.args[0];
export const hasFlag = (run: DecoratorRun, name: string): boolean => formLine(run, name) !== undefined;
/** The run has a line of `name` that the form can't show, so the form must not add a second one. */
export const hasRawLine = (run: DecoratorRun, name: string): boolean => {
  const shown = formLines(run);
  return run.lines.some((l, i) => !shown[i] && l.name === name);
};

export function newLine(name: KnownDecoratorName, args: string[]): DecoratorLine {
  const line = { kind: "known" as const, name, args, fallbacks: [] };
  return { ...line, raw: formatLine(line) };
}

/** Set the value of `name` (undefined removes its line). Other lines keep their raw text; an unchanged value keeps this one's. */
export function setDecorator(run: DecoratorRun, name: KnownDecoratorName, args: string[] | undefined): DecoratorRun {
  const i = indexOf(run, name);
  const lines = [...run.lines];
  if (args === undefined) {
    if (i < 0) return run;
    lines.splice(i, 1);
  } else if (i >= 0) {
    lines[i] = editLine(lines[i]!, args);
  } else {
    lines.push(newLine(name, args));
  }
  return withLines(run, lines);
}

export const setFlag = (run: DecoratorRun, name: KnownDecoratorName, on: boolean): DecoratorRun =>
  on === hasFlag(run, name) ? run : setDecorator(run, name, on ? [] : undefined);

/** One of an EXCLUSIVE_PAIRS pair (or neither): keep or add `chosen`, remove the other. */
export function setOneOf(run: DecoratorRun, names: readonly KnownDecoratorName[], chosen: KnownDecoratorName | undefined): DecoratorRun {
  let next = run;
  for (const n of names) next = setFlag(next, n, n === chosen);
  return next;
}

/** The @@additional_keys conditions, each with its line index. */
export function conditions(run: DecoratorRun): { index: number; keys: string[] }[] {
  const shown = formLines(run);
  return run.lines.flatMap((l, index) => (shown[index] && l.name === "additional_keys" ? [{ index, keys: l.args }] : []));
}

/** Edit condition line `index` (no keys removes it) or, with index undefined, add a condition at the end. */
export function setCondition(run: DecoratorRun, index: number | undefined, keys: string[]): DecoratorRun {
  const lines = [...run.lines];
  if (index === undefined) {
    if (keys.length === 0) return run;
    lines.push(newLine("additional_keys", keys));
  } else if (keys.length === 0) {
    lines.splice(index, 1);
  } else {
    lines[index] = editLine(lines[index]!, keys);
  }
  return withLines(run, lines);
}

/** The text of one line with its fallbacks, as the raw editor shows it. */
export const lineText = (line: DecoratorLine): string => {
  const flat = (l: DecoratorLine): string[] => [l.raw, ...l.fallbacks.flatMap(flat)];
  return flat(line).join("\n");
};

/** Replace line `index` by the lines typed for it (empty removes it); with index undefined, add them at the end.
 * Throws when the text isn't decorator lines. */
export function replaceRaw(run: DecoratorRun, index: number | undefined, text: string): DecoratorRun {
  const t = text.replace(/\n+$/, "");
  let typed: DecoratorLine[] = [];
  if (t.trim() !== "") {
    const parsed = parseRun(t);
    if (parsed.lines.length === 0 || parsed.body.trim() !== "") throw new Error("Each line must start with @@ (or @@@ for a fallback).");
    typed = parsed.lines;
  }
  const lines = [...run.lines];
  if (index === undefined) lines.push(...typed);
  else lines.splice(index, 1, ...typed);
  return withLines(run, lines);
}

/** §9.3 "Which one applies", from core PLACEMENT_ORDER: in a chat context the ranks give position, depth,
 * reverse_depth; in a text context position, instruct_depth, reverse_instruct_depth. The first present one
 * applies; a decorator is set aside when, in every context it belongs to, an earlier one is present. */
export function placementSetAside(run: DecoratorRun): Set<string> {
  const contexts = [0, 1].map((c) => PLACEMENT_ORDER.map((rank) => rank[Math.min(c, rank.length - 1)]!));
  const aside = new Set<string>();
  const counted = new Map<string, { contexts: number; aside: number }>();
  for (const order of contexts) {
    const present = order.filter((n) => hasFlag(run, n));
    present.forEach((n, i) => {
      const c = counted.get(n) ?? { contexts: 0, aside: 0 };
      c.contexts++;
      if (i > 0) c.aside++;
      counted.set(n, c);
    });
  }
  for (const [n, c] of counted) if (c.aside === c.contexts) aside.add(n);
  return aside;
}

/** §9.3 forcing, from core FORCING_ORDER: the first present one decides; every later one is set aside. */
export function forcingSetAside(run: DecoratorRun): Set<string> {
  const present = FORCING_ORDER.filter((n) => hasFlag(run, n));
  return new Set(present.slice(1));
}
```

`apps/web/src/editor/lorebook/book.ts` (create):

```ts
import { dictOf, freshEntryId, isObject, listed, pointer, type Json, type JsonObject } from "@ccedit/core";

/** Where the book's fields live: a card's `data.character_book`, a lorebook file's `data`. */
export const bookSegments = (kind: "card" | "lorebook"): string[] => (kind === "card" ? ["data", "character_book"] : ["data"]);
export const bookPointer = (kind: "card" | "lorebook", ...rest: (string | number)[]): string => pointer(...bookSegments(kind), ...rest);
/** /data/character_book/entries for a card, /data/entries for a lorebook (as validate and lint use). */
export const entryPointer = (kind: "card" | "lorebook", index: number, ...rest: (string | number)[]): string =>
  bookPointer(kind, "entries", index, ...rest);

export function bookOf(card: JsonObject, kind: "card" | "lorebook"): JsonObject | undefined {
  const data = dictOf(card.data);
  if (kind === "lorebook") return data;
  return isObject(data.character_book) ? data.character_book : undefined;
}

export const entriesOf = (book: JsonObject | undefined): JsonObject[] => listed(book?.entries).map((e) => dictOf(e));

/** A new id for `entry` as the `n`th (1-based) entry of the book, with the lift's scheme (core freshEntryId:
 * its comment or name made into a slug, else entry-n; then -2, -3…), unused by every other entry (compared as text, V4 §8.2). */
export function freshId(entry: JsonObject, n: number, entries: readonly JsonObject[]): string {
  const taken = new Set(entries.map((e) => String(e.id)));
  return freshEntryId(entry, n, (c) => taken.has(c));
}

/** A new, empty entry (V4 §8.2 defaults) with a fresh id as the book's next entry. */
export function newEntry(entries: readonly JsonObject[]): JsonObject {
  const entry: JsonObject = { keys: [], use_regex: false, enabled: true, content: "", insertion_order: 0, extensions: {} };
  return { id: freshId(entry, entries.length + 1, entries), ...entry };
}

const texts = (v: Json | undefined): string[] => listed(v).filter((x): x is string => typeof x === "string");

/** The list's title for an entry: name, comment, keys, then its id. */
export function entryTitle(e: JsonObject): string {
  if (typeof e.name === "string" && e.name.trim()) return e.name;
  if (typeof e.comment === "string" && e.comment.trim()) return e.comment;
  const keys = texts(e.keys);
  if (keys.length) return keys.join(", ");
  return `Entry ${String(e.id ?? "")}`.trim();
}

/** §5.2: search over keys, comment and content (and name), case-insensitive. */
export function entryMatches(e: JsonObject, query: string): boolean {
  const q = query.trim().toLocaleLowerCase();
  if (q === "") return true;
  const hay = [...texts(e.keys), typeof e.comment === "string" ? e.comment : "", typeof e.content === "string" ? e.content : "",
    typeof e.name === "string" ? e.name : ""];
  return hay.some((t) => t.toLocaleLowerCase().includes(q));
}
```

`apps/web/src/editor/lorebook/DecoratorControls.tsx` (create):

```tsx
import { useEffect, useMemo, useState } from "react";
import {
  bodyText, EXCLUSIVE_PAIRS, getAt, joinList, knownDecorator, parseRun, serializeRun, splitList, withBodyText,
  type DecoratorRun, type KnownDecoratorName,
} from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { BufferedCodeField } from "../../code/BufferedCodeField.tsx";
import { useEdit, useFlushRegistry, useWorkspace } from "../../state/WorkspaceContext.tsx";
import { NumberInput } from "../fields.tsx";
import {
  argOf, conditions, forcingSetAside, formLine, formLines, hasFlag, hasRawLine, lineText, placementSetAside, replaceRaw,
  setCondition, setDecorator, setFlag, setOneOf,
} from "./decorators.ts";

/** A text input committed on blur or Enter (lists, raw lines): one edit per change. */
function CommitText({ label, value, onCommit, readOnly, multiline = false, clearOnCommit = false, placeholder }: {
  label: string; value: string; onCommit: (v: string) => void | Promise<void>; readOnly: boolean;
  multiline?: boolean; clearOnCommit?: boolean; placeholder?: string;
}) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  const commit = () => {
    if (text === value) return;
    void onCommit(text);
    if (clearOnCommit) setText("");
  };
  const common = { "aria-label": label, value: text, readOnly, placeholder, onBlur: commit };
  return multiline
    ? <textarea {...common} rows={Math.max(1, text.split("\n").length)} onChange={(e) => setText(e.target.value)} />
    : <input type="text" {...common} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") commit(); }} />;
}

/** The EXCLUSIVE_PAIRS pair holding `name` (word matching, recursion). */
const pair = (name: KnownDecoratorName): readonly KnownDecoratorName[] => EXCLUSIVE_PAIRS.find((p) => p.includes(name)) ?? [name];

const intArg = (run: DecoratorRun, name: string): number | undefined => {
  const v = argOf(run, name);
  return v === undefined ? undefined : Number(v);
};

export interface DecoratorControlsProps {
  id: CardId;
  /** Pointer of the entry's `content`. */
  path: string;
  content: string;
  useRegex: boolean;
  readOnly: boolean;
}

/** The decorator form of main §6.1 over the entry's content, and the raw CodeMirror view one toggle away.
 * Both edit the same DecoratorRun: lines the form doesn't touch keep their raw text byte for byte. */
export function DecoratorControls({ id, path, content, useRegex, readOnly }: DecoratorControlsProps) {
  const workspace = useWorkspace();
  const edit = useEdit(id);
  const { flush } = useFlushRegistry();
  const [view, setView] = useState<"form" | "raw">("form");
  const [rawError, setRawError] = useState<string | undefined>();
  const run = useMemo(() => parseRun(content), [content]);
  const shown = formLines(run);

  /** Apply `change` to the latest content (after committing any text still being typed), as one edit. */
  const update = async (change: (r: DecoratorRun) => DecoratorRun, label: string) => {
    await flush();
    const record = await workspace.card(id);
    const latest = record ? getAt(record.card, path) : undefined;
    const before = typeof latest === "string" ? latest : "";
    const next = serializeRun(change(parseRun(before)));
    if (next !== before) await edit([{ op: "add", path, value: next }], label);
  };
  const set = (name: KnownDecoratorName, args: string[] | undefined) => update((r) => setDecorator(r, name, args), `Set @@${name}`);
  const flag = (name: KnownDecoratorName, on: boolean) => update((r) => setFlag(r, name, on), `${on ? "Add" : "Remove"} @@${name}`);

  const placementAside = placementSetAside(run);
  const forcingAside = forcingSetAside(run);
  const aside = (name: string, why: Set<string>) => why.has(name) ? <span className="set-aside"> (set aside, V4 §9.3)</span> : null;
  const blockedByRaw = (name: string) => hasRawLine(run, name) && !hasFlag(run, name);
  const rawHint = (name: string) => blockedByRaw(name) ? <span className="hint"> (edit it below, as a raw line)</span> : null;

  const intControl = (name: KnownDecoratorName, label: string, why: Set<string>, min?: number, max?: number) => (
    <span>
      <NumberInput label={label} value={intArg(run, name)} optional readOnly={readOnly || blockedByRaw(name)}
        {...(min !== undefined ? { min } : {})} {...(max !== undefined ? { max } : {})}
        onCommit={(n) => set(name, n === undefined ? undefined : [String(n)])} />
      {aside(name, why)}{rawHint(name)}
    </span>
  );
  const enumControl = (name: KnownDecoratorName, label: string) => (
    <label>
      {label}
      <select value={argOf(run, name) ?? ""} disabled={readOnly || blockedByRaw(name)}
        onChange={(e) => void set(name, e.target.value === "" ? undefined : [e.target.value])}>
        <option value="">(none)</option>
        {[...new Set([...(knownDecorator(name)?.values ?? []), ...(argOf(run, name) !== undefined ? [argOf(run, name)!] : [])])]
          .map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
      {aside(name, placementAside)}{rawHint(name)}
    </label>
  );
  const checkControl = (name: KnownDecoratorName, label: string) => (
    <label>
      <input type="checkbox" checked={hasFlag(run, name)} disabled={readOnly || blockedByRaw(name)}
        onChange={(e) => void flag(name, e.target.checked)} /> {label}{aside(name, forcingAside)}
    </label>
  );
  const listControl = (name: KnownDecoratorName, label: string) => (
    <label>
      {label}
      <CommitText label={label} value={joinList(formLine(run, name)?.args ?? [])}
        readOnly={readOnly || blockedByRaw(name)} placeholder="key, other key"
        onCommit={(v) => { const keys = splitList(v); return set(name, keys.length ? keys : undefined); }} />
      {useRegex && <span className="set-aside"> (set aside: use_regex is on)</span>}{rawHint(name)}
    </label>
  );
  const oneOf = (names: readonly KnownDecoratorName[], labels: readonly string[], label: string) => {
    const current = names.find((n) => hasFlag(run, n)) ?? "";
    return (
      <label>
        {label}
        <select value={current} disabled={readOnly || names.some(blockedByRaw)}
          onChange={(e) => void update((r) => setOneOf(r, names, (e.target.value || undefined) as KnownDecoratorName | undefined), `Set ${label.toLowerCase()}`)}>
          <option value="">The application decides</option>
          {names.map((n, i) => <option key={n} value={n}>{labels[i]}</option>)}
        </select>
      </label>
    );
  };

  const toggle = (
    <div className="view-toggle" role="group" aria-label="Content view">
      <button type="button" aria-pressed={view === "form"} onClick={() => setView("form")}>Form</button>
      <button type="button" aria-pressed={view === "raw"} onClick={() => setView("raw")}>Raw</button>
    </div>
  );

  if (view === "raw") {
    return (
      <div className="decorators">
        {toggle}
        <BufferedCodeField label="Content (raw)" value={content} readOnly={readOnly}
          onCommit={(v) => edit([{ op: "add", path, value: v }], "Edit content")} />
      </div>
    );
  }

  const conds = conditions(run);
  return (
    <div className="decorators">
      {toggle}
      <fieldset>
        <legend>Where the text goes</legend>
        <div className="field-row">
          {enumControl("position", "Position")}
          {enumControl("role", "Role")}
        </div>
        <div className="field-row">
          {intControl("depth", "Depth", placementAside)}
          {intControl("reverse_depth", "Reverse depth", placementAside)}
          {intControl("instruct_depth", "Instruct depth", placementAside)}
          {intControl("reverse_instruct_depth", "Reverse instruct depth", placementAside)}
        </div>
        <p className="hint">Order (V4 §9.3): @@position, then @@depth (chat) or @@instruct_depth (text), then the reverse forms.</p>
      </fieldset>

      <fieldset>
        <legend>Secondary-key conditions (@@additional_keys)</legend>
        <p className="hint">Each line is a condition of its own: one of its keys must also be found.</p>
        {conds.map((c, n) => (
          <div className="field-row" key={c.index}>
            <CommitText label={`Condition ${n + 1}`} value={joinList(c.keys)} readOnly={readOnly}
              onCommit={(v) => update((r) => setCondition(r, c.index, splitList(v)), "Edit condition")} />
            <button type="button" disabled={readOnly} aria-label={`Remove condition ${n + 1}`}
              onClick={() => void update((r) => setCondition(r, c.index, []), "Remove condition")}>Remove</button>
          </div>
        ))}
        <CommitText label="Add condition" value="" clearOnCommit readOnly={readOnly} placeholder="key, other key"
          onCommit={(v) => update((r) => setCondition(r, undefined, splitList(v)), "Add condition")} />
      </fieldset>

      <fieldset>
        <legend>Matching</legend>
        <div className="field-row">
          {listControl("exclude_keys", "Exclude keys (any)")}
          {listControl("exclude_keys_all", "Exclude keys (all)")}
        </div>
        <div className="field-row">
          {intControl("probability", "Probability (%)", new Set(), 0, 100)}
          {oneOf(pair("match_full_word"), ["Whole words only", "Inside words too"], "Word matching")}
          {useRegex && <span className="set-aside">Word matching is set aside: use_regex is on.</span>}
        </div>
        <div className="field-row">
          {oneOf(pair("recursive"), ["Searched for other entries' keys", "Not searched"], "Recursion")}
          {checkControl("no_recursive_search", "Match on chat text only (@@no_recursive_search)")}
        </div>
      </fieldset>

      <fieldset>
        <legend>Forcing (in the order that decides)</legend>
        <div className="field-row">
          {checkControl("activate", "@@activate")}
          {checkControl("dont_activate", "@@dont_activate")}
          {checkControl("dont_activate_after_match", "@@dont_activate_after_match")}
          {checkControl("keep_activate_after_match", "@@keep_activate_after_match")}
        </div>
      </fieldset>

      <fieldset className="raw-lines">
        <legend>Other decorators</legend>
        {run.lines.map((line, i) => shown[i] ? null : (
          <div key={`${i}:${line.raw}`} className="field-row">
            <CommitText multiline label={`Decorator line ${i + 1}`} value={lineText(line)} readOnly={readOnly}
              onCommit={async (v) => {
                try {
                  replaceRaw(run, i, v);
                  setRawError(undefined);
                  await update((r) => replaceRaw(r, i, v), "Edit decorator line");
                } catch (e) {
                  setRawError(e instanceof Error ? e.message : String(e));
                }
              }} />
          </div>
        ))}
        <CommitText label="Add decorator line" value="" clearOnCommit readOnly={readOnly} placeholder="@@name value"
          onCommit={async (v) => {
            try {
              replaceRaw(run, undefined, v);
              setRawError(undefined);
              await update((r) => replaceRaw(r, undefined, v), "Add decorator line");
            } catch (e) {
              setRawError(e instanceof Error ? e.message : String(e));
            }
          }} />
        {rawError && <p role="alert" className="inline-error">{rawError}</p>}
      </fieldset>

      <div className="field" data-path={path}>
        <span className="field-label">Text</span>
        <BufferedCodeField label="Content text" value={bodyText(run)} readOnly={readOnly}
          onCommit={(text) => update((r) => withBodyText(r, text), "Edit content")} />
      </div>
    </div>
  );
}
```

`apps/web/src/editor/lorebook/EntryList.tsx` (create):

```tsx
import { useMemo, useState, type KeyboardEvent } from "react";
import type { JsonObject } from "@ccedit/core";
import { VirtualList } from "../../layout/VirtualList.tsx";
import { entryMatches, entryTitle } from "./book.ts";

const ROW_HEIGHT = 40;
type Shown = "all" | "enabled" | "disabled";

export interface EntryListProps {
  entries: readonly JsonObject[];
  current: number | undefined;
  readOnly: boolean;
  onSelect(index: number): void;
  onAdd(): void;
  onDuplicate(index: number): void;
  onDelete(index: number): void;
  /** Move entry `from` one place up (-1) or down (+1) in the book's own order. */
  onMove(from: number, by: -1 | 1): void;
}

/** The virtualised entry list (§5.2): search over keys, comment and content, an enabled filter, and
 * add / duplicate / delete / reorder (buttons, or Alt+↑/↓ on a row). */
export function EntryList({ entries, current, readOnly, onSelect, onAdd, onDuplicate, onDelete, onMove }: EntryListProps) {
  const [query, setQuery] = useState("");
  const [shown, setShown] = useState<Shown>("all");
  const visible = useMemo(
    () => entries.map((e, index) => ({ e, index })).filter(({ e }) =>
      entryMatches(e, query) && (shown === "all" || (shown === "enabled") === (e.enabled !== false))),
    [entries, query, shown],
  );
  const onRowKey = (ev: KeyboardEvent<HTMLButtonElement>, index: number) => {
    if (readOnly || !ev.altKey || (ev.key !== "ArrowUp" && ev.key !== "ArrowDown")) return;
    ev.preventDefault();
    onMove(index, ev.key === "ArrowUp" ? -1 : 1);
  };
  return (
    <div className="entry-list">
      <div className="list-filters">
        <input type="search" aria-label="Search keys, comment and content" placeholder="Search keys, comment, content"
          value={query} onChange={(e) => setQuery(e.target.value)} />
        <label>
          Show{" "}
          <select value={shown} onChange={(e) => setShown(e.target.value as Shown)}>
            <option value="all">All entries</option>
            <option value="enabled">Enabled only</option>
            <option value="disabled">Disabled only</option>
          </select>
        </label>
      </div>
      <div className="list-actions">
        <button type="button" disabled={readOnly} onClick={onAdd}>Add entry</button>
        <button type="button" disabled={readOnly || current === undefined} onClick={() => current !== undefined && onDuplicate(current)}>Duplicate</button>
        <button type="button" disabled={readOnly || current === undefined} onClick={() => current !== undefined && onDelete(current)}>Delete</button>
      </div>
      <p className="hint">{visible.length} of {entries.length} entries</p>
      {visible.length > 0 && (
        <VirtualList count={visible.length} rowHeight={ROW_HEIGHT} label="Entries"
          getKey={(i) => `${visible[i]!.index}:${String(visible[i]!.e.id)}`}
          renderRow={(i) => {
            const { e, index } = visible[i]!;
            const off = e.enabled === false;
            return (
              <div className={`entry-row${index === current ? " current" : ""}`}>
                <button type="button" className={`entry-open${off ? " entry-off" : ""}`} aria-current={index === current ? "true" : undefined}
                  onClick={() => onSelect(index)} onKeyDown={(ev) => onRowKey(ev, index)}>
                  {entryTitle(e)}{off ? " (disabled)" : ""}
                </button>
                <button type="button" disabled={readOnly || index === 0} aria-label={`Move ${entryTitle(e)} up`} onClick={() => onMove(index, -1)}>↑</button>
                <button type="button" disabled={readOnly || index === entries.length - 1} aria-label={`Move ${entryTitle(e)} down`} onClick={() => onMove(index, 1)}>↓</button>
              </div>
            );
          }} />
      )}
    </div>
  );
}
```

`apps/web/src/editor/lorebook/EntryPane.tsx` (create):

```tsx
import { listed, type Json, type JsonObject } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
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
  const set = (key: string, value: Json | undefined, label: string) =>
    edit([value === undefined ? { op: "remove", path: p(key) } : { op: "add", path: p(key), value }], label);
  const keys = listed(entry.keys).filter((k): k is string => typeof k === "string");
  const caseValue = entry.case_sensitive === true ? "yes" : entry.case_sensitive === false ? "no" : "";

  return (
    <div className="entry-pane" data-path={entryPointer(kind, index)} aria-label={`Entry ${String(entry.id)}`} role="group">
      <p className="hint">Entry id {JSON.stringify(entry.id ?? null)}</p>
      <TextInput label="Name" path={p("name")} value={text(entry.name)} readOnly={readOnly}
        onCommit={(v) => set("name", v === "" ? undefined : v, "Edit entry name")} />
      <TextInput label="Comment" path={p("comment")} value={text(entry.comment)} readOnly={readOnly}
        onCommit={(v) => set("comment", v === "" ? undefined : v, "Edit entry comment")} />
      <ChipInput label="Keys" path={p("keys")} values={keys} readOnly={readOnly}
        onAdd={(k) => edit(Array.isArray(entry.keys)
          ? [{ op: "add", path: p("keys", entry.keys.length), value: k }]
          : [{ op: "add", path: p("keys"), value: [k] }], "Add key")}
        onRemove={(i) => edit([{ op: "remove", path: p("keys", i) }], "Remove key")} />
      <div className="field-row" data-path={p("enabled")}>
        <label><input type="checkbox" checked={entry.enabled !== false} disabled={readOnly}
          onChange={(e) => void set("enabled", e.target.checked, "Toggle enabled")} /> Enabled</label>
        <label><input type="checkbox" checked={entry.constant === true} disabled={readOnly}
          onChange={(e) => void set("constant", e.target.checked ? true : undefined, "Toggle constant")} /> Constant</label>
        <label><input type="checkbox" checked={entry.use_regex === true} disabled={readOnly}
          onChange={(e) => void set("use_regex", e.target.checked, "Toggle regex keys")} /> Keys are regular expressions</label>
        <label>
          Case-sensitive{" "}
          <select value={caseValue} disabled={readOnly}
            onChange={(e) => void set("case_sensitive", e.target.value === "" ? undefined : e.target.value === "yes", "Set case sensitivity")}>
            <option value="">The application decides</option>
            <option value="yes">Yes</option>
            <option value="no">No</option>
          </select>
        </label>
      </div>
      <div className="field-row">
        <span data-path={p("insertion_order")}>
          <NumberInput label="Insertion order" value={num(entry.insertion_order) ?? 0} integer={false} readOnly={readOnly}
            onCommit={(n) => set("insertion_order", n ?? 0, "Set insertion order")} />
        </span>
        <span data-path={p("priority")}>
          <NumberInput label="Priority" value={num(entry.priority)} optional integer={false} readOnly={readOnly}
            onCommit={(n) => set("priority", n, "Set priority")} />
        </span>
      </div>
      <DecoratorControls id={id} path={p("content")} content={text(entry.content)} useRegex={entry.use_regex === true} readOnly={readOnly} />
    </div>
  );
}
```

`apps/web/src/editor/lorebook/LorebookTab.tsx` (create):

```tsx
import { useEffect, useState } from "react";
import { clone, type Json, type JsonObject } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { useCard, useEdit, useFlushRegistry, useLock, useSelection } from "../../state/WorkspaceContext.tsx";
import { entryIndexFromPath } from "../../state/selection.ts";
import { NumberInput, TextInput } from "../fields.tsx";
import { EntryList } from "./EntryList.tsx";
import { EntryPane } from "./EntryPane.tsx";
import { bookOf, bookPointer, entriesOf, entryPointer, freshId, newEntry } from "./book.ts";

const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
const num = (v: Json | undefined): number | undefined => (typeof v === "number" ? v : undefined);

/** §5.2 Lorebook: book settings, the entry list and the entry pane. Entries live at /data/character_book/entries
 * for a card and /data/entries for a standalone lorebook. */
export function LorebookTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const edit = useEdit(id);
  const { readOnly } = useLock();
  const { flush } = useFlushRegistry();
  const selection = useSelection();
  const kind = record?.kind ?? "card";
  const [current, setCurrent] = useState<number | undefined>(() => entryIndexFromPath(kind, selection.path) ?? 0);

  // Opening a field inside an entry (Review, Problems) selects that entry.
  useEffect(() => {
    const i = entryIndexFromPath(kind, selection.path);
    if (i !== undefined) setCurrent(i);
  }, [selection.nonce, selection.path, kind]);

  if (!record) return <p role="status">Loading…</p>;
  const book = bookOf(record.card, kind);
  if (!book) {
    return (
      <div className="lorebook-empty" data-path={bookPointer(kind)}>
        <p className="empty">This card has no lorebook.</p>
        <button type="button" disabled={readOnly}
          onClick={() => void edit([{ op: "add", path: bookPointer(kind), value: { extensions: {}, entries: [] } }], "Add lorebook")}>
          Add a lorebook
        </button>
      </div>
    );
  }
  const entries = entriesOf(book);
  const selected = current !== undefined && current < entries.length ? current : entries.length ? 0 : undefined;
  const hasEntries = Array.isArray(book.entries);

  const structural = async (ops: Parameters<typeof edit>[0], label: string, select?: number) => {
    await flush();
    await edit(ops, label);
    if (select !== undefined) setCurrent(select);
  };
  const add = () => {
    const entry = newEntry(entries);
    void structural(hasEntries
      ? [{ op: "add", path: entryPointer(kind, entries.length), value: entry }]
      : [{ op: "add", path: bookPointer(kind, "entries"), value: [entry] }], "Add entry", entries.length);
  };
  const duplicate = (i: number) => {
    const source = clone(entries[i]!);
    const copy: JsonObject = { ...source, id: freshId(source, i + 2, entries) };
    void structural([{ op: "add", path: entryPointer(kind, i + 1), value: copy }], "Duplicate entry", i + 1);
  };
  const remove = (i: number) =>
    void structural([{ op: "remove", path: entryPointer(kind, i) }], "Delete entry", Math.max(0, Math.min(i, entries.length - 2)));
  const move = (from: number, by: -1 | 1) => {
    const to = from + by;
    if (to < 0 || to >= entries.length) return;
    void structural([
      { op: "remove", path: entryPointer(kind, from) },
      { op: "add", path: entryPointer(kind, to), value: entries[from]! },
    ], "Move entry", to);
  };
  const setBook = (key: string, value: Json | undefined, label: string) =>
    edit([value === undefined ? { op: "remove", path: bookPointer(kind, key) } : { op: "add", path: bookPointer(kind, key), value }], label);
  const recursive = book.recursive_scanning === true ? "yes" : book.recursive_scanning === false ? "no" : "";

  return (
    <div className="lorebook-tab">
      <fieldset className="book-settings" data-path={bookPointer(kind)}>
        <legend>Book</legend>
        <TextInput label="Book name" path={bookPointer(kind, "name")} value={text(book.name)} readOnly={readOnly}
          onCommit={(v) => setBook("name", v === "" ? undefined : v, "Edit book name")} />
        <TextInput label="Book description" path={bookPointer(kind, "description")} value={text(book.description)} readOnly={readOnly}
          onCommit={(v) => setBook("description", v === "" ? undefined : v, "Edit book description")} />
        <div className="field-row">
          <NumberInput label="Scan depth" value={num(book.scan_depth)} optional min={0} readOnly={readOnly}
            onCommit={(n) => setBook("scan_depth", n, "Set scan depth")} />
          <NumberInput label="Token budget" value={num(book.token_budget)} optional min={0} readOnly={readOnly}
            onCommit={(n) => setBook("token_budget", n, "Set token budget")} />
          <label>
            Recursive scanning{" "}
            <select value={recursive} disabled={readOnly}
              onChange={(e) => void setBook("recursive_scanning", e.target.value === "" ? undefined : e.target.value === "yes", "Set recursive scanning")}>
              <option value="">The application decides</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </label>
        </div>
      </fieldset>
      <div className="lorebook">
        <EntryList entries={entries} current={selected} readOnly={readOnly} onSelect={(i) => { void flush(); setCurrent(i); }}
          onAdd={add} onDuplicate={duplicate} onDelete={remove} onMove={move} />
        {selected !== undefined
          ? <EntryPane key={`${selected}:${String(entries[selected]!.id)}`} id={id} kind={kind} index={selected} entry={entries[selected]!} readOnly={readOnly} />
          : <p className="empty">No entries yet.</p>}
      </div>
    </div>
  );
}
```

`apps/web/src/editor/EditorTabs.tsx` (replace):

```tsx
import { useEffect, useRef } from "react";
import { Tabs } from "radix-ui";
import type { CardId } from "@ccedit/workspace";
import { useCard, useSelection } from "../state/WorkspaceContext.tsx";
import { focusField, type EditorTab } from "../state/selection.ts";
import { ErrorBoundary } from "../ErrorBoundary.tsx";
import { CharacterTab } from "./CharacterTab.tsx";
import { GreetingsTab } from "./GreetingsTab.tsx";
import { LorebookTab } from "./lorebook/LorebookTab.tsx";
import { RawJsonTab } from "./RawJsonTab.tsx";
import { OriginalTab } from "./OriginalTab.tsx";

const CARD_TABS: readonly { tab: EditorTab; label: string }[] = [
  { tab: "character", label: "Character" },
  { tab: "greetings", label: "Greetings" },
  { tab: "lorebook", label: "Lorebook" },
  { tab: "raw", label: "Raw JSON" },
  { tab: "original", label: "Original" },
];
const LOREBOOK_TABS = CARD_TABS.filter((t) => t.tab === "lorebook" || t.tab === "raw" || t.tab === "original");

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
            <ErrorBoundary name={t.label}>
              {t.tab === "character" ? <CharacterTab id={id} />
                : t.tab === "greetings" ? <GreetingsTab id={id} />
                : t.tab === "lorebook" ? <LorebookTab id={id} />
                : t.tab === "raw" ? <RawJsonTab id={id} />
                : <OriginalTab id={id} />}
            </ErrorBoundary>
          </Tabs.Content>
        ))}
      </div>
    </Tabs.Root>
  );
}
```

- [ ] **Step 4: Run, expect PASS**

Run: `pnpm vitest run --project web`
Expected: `Test Files  6 passed (6)`, `Tests  50 passed (50)`.
Run: `pnpm typecheck` → exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/editor/lorebook apps/web/src/editor/EditorTabs.tsx apps/web/test/decorators.test.ts apps/web/test/lorebook.test.tsx apps/web/test/editor.test.tsx
git commit -m "Add the Lorebook tab with the entry list, entry pane and decorator controls"
```


### Task 12: Review and Problems panels

**Goal:** The right column: the Review panel (changes by step, judgements with before/after and Accept / Reject / Edit, losses with where each value was kept, Accept all in step, Export decisions, Finish review) and the Problems panel (`validate()` diagnostics by severity, linked to their fields, with quick fixes).

**Files:**
- Create: `apps/web/src/panels/textDiff.ts`
- Create: `apps/web/src/panels/kept.ts`
- Create: `apps/web/src/panels/ReviewPanel.tsx`
- Create: `apps/web/src/panels/ProblemsPanel.tsx`
- Modify: `apps/web/src/App.tsx` (the right column becomes Review / Problems tabs, each in its own error boundary)
- Test: `apps/web/test/textDiff.test.ts`
- Test: `apps/web/test/review.test.tsx`
- Test: `apps/web/test/problems.test.tsx`

**Acceptance Criteria:**
- [ ] Changes are grouped by step in report order; judgements are expanded with before/after (an inline word diff when both are strings, both values as JSON otherwise, "(absent)" for none) and a status in words and icon (Pending, Accepted, Rejected, Edited); mechanical and info changes are collapsed in a `<details>` per step.
- [ ] Accept calls `workspace.accept` (card unchanged); Reject calls `workspace.reject` (applies `alternatives[0]`); Edit works on the value at `editPath(change)` (from `@ccedit/workspace`), offers presets ("Current value" and each alternative's resulting value there, when it has one) and applies typed JSON with `workspace.editDecision`, showing an inline error for invalid JSON.
- [ ] "Accept all in this step" per step with pending judgements (`workspace.acceptStep`).
- [ ] Losses have their own section; each shows its message, the dropped value and where it was kept: the `extensions.ccedit.original` map (entry, book or card) and the key whose value equals the change's `before`.
- [ ] Clicking a change's or a loss's path opens that field (tab + focus) through `useSelection().openField`.
- [ ] Buttons are named exactly "Accept", "Reject", "Edit", "Finish review".
- [ ] Footer: Export decisions downloads `<base>.decisions.json` (`workspace.decisionsFile`, via Task 9's `download()`); Finish review is enabled only when nothing is pending and asks first, offering "Export decisions and finish" and "Finish without exporting".
- [ ] `textDiff.wordDiff` is word-level (words and whitespace as tokens); same+del rebuilds the old text and same+ins the new (property-tested); above a size limit the middle is one deletion and one insertion.
- [ ] Problems: `validate(card, kind)` 300 ms after the card stops changing, errors first, then warnings, then notes, then by path; each with icon and severity word, a link to its field and, when core `quickFix` gives ops, a Quick fix button applying them as one edit.

**Verify:** `pnpm vitest run --project web apps/web/test/textDiff.test.ts apps/web/test/review.test.tsx apps/web/test/problems.test.tsx` → `Tests  17 passed (17)`; `pnpm vitest run --project web` → `Tests  67 passed (67)`; `pnpm typecheck` → exit 0

**Steps:**

- [ ] **Step 1: Write the failing tests**

The review fixture is Task 9's V2 card: its `nsfw` tag gives the one judgement (`tags-rating`, reject = remove `/data/rating`), entry 0's `secondary_keys` with `selective: false` the loss (kept in that entry's `extensions.ccedit.original` under `/secondary_keys`), and entry 1's content without a blank line a mechanical change of two strings.


`apps/web/test/textDiff.test.ts` (create):

```ts
import { describe, expect, test } from "vitest";
import fc from "fast-check";
import { tokenize, wordDiff } from "../src/panels/textDiff.ts";

const join = (parts: ReturnType<typeof wordDiff>, kinds: string[]) => parts.filter((p) => kinds.includes(p.kind)).map((p) => p.text).join("");

describe("wordDiff", () => {
  test("tokens are words and the whitespace between them", () => {
    expect(tokenize("a  b\nc")).toEqual(["a", "  ", "b", "\n", "c"]);
    expect(tokenize("")).toEqual([]);
  });

  test("equal texts are one unchanged part", () => {
    expect(wordDiff("same text", "same text")).toEqual([{ kind: "same", text: "same text" }]);
    expect(wordDiff("", "")).toEqual([]);
  });

  test("a replaced word is a deletion then an insertion", () => {
    expect(wordDiff("the cat sat", "the dog sat")).toEqual([
      { kind: "same", text: "the " }, { kind: "del", text: "cat" }, { kind: "ins", text: "dog" }, { kind: "same", text: " sat" },
    ]);
  });

  test("insertions and deletions", () => {
    expect(wordDiff("a c", "a b c")).toEqual([{ kind: "same", text: "a " }, { kind: "ins", text: "b " }, { kind: "same", text: "c" }]);
    expect(wordDiff("a b c", "a c")).toEqual([{ kind: "same", text: "a " }, { kind: "del", text: "b " }, { kind: "same", text: "c" }]);
    expect(wordDiff("", "new")).toEqual([{ kind: "ins", text: "new" }]);
    expect(wordDiff("old", "")).toEqual([{ kind: "del", text: "old" }]);
  });

  test("past the size limit the middle is one deletion and one insertion", () => {
    expect(wordDiff("x a b y", "x c d y", 1)).toEqual([
      { kind: "same", text: "x " }, { kind: "del", text: "a b" }, { kind: "ins", text: "c d" }, { kind: "same", text: " y" },
    ]);
  });

  test("property: same+del rebuilds a, same+ins rebuilds b", () => {
    const text = fc.array(fc.constantFrom("a", "b", "c", " ", "\n", "dd"), { maxLength: 30 }).map((xs) => xs.join(""));
    fc.assert(fc.property(text, text, (a, b) => {
      const parts = wordDiff(a, b);
      expect(join(parts, ["same", "del"])).toBe(a);
      expect(join(parts, ["same", "ins"])).toBe(b);
    }));
  });
});
```

`apps/web/test/review.test.tsx` (create):

```tsx
import { afterEach, describe, expect, test, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { ReviewPanel } from "../src/panels/ReviewPanel.tsx";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { useSelection } from "../src/state/WorkspaceContext.tsx";
import { importCard, openWorkspace, renderWithWorkspace, v2Card } from "./helpers.tsx";

afterEach(() => vi.restoreAllMocks());

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);

/** Selects the card, then shows the panel and the editor, as the app does. */
function Shell({ id }: { id: CardId }) {
  const s = useSelection();
  if (s.current === undefined) return <button type="button" onClick={() => s.selectCard(id)}>select</button>;
  return (<><ReviewPanel /><EditorTabs id={id} /></>);
}

async function setup() {
  const workspace = await openWorkspace();
  const card = v2Card();
  const book = (card.data as { character_book: { entries: { content: string }[] } }).character_book;
  book.entries[1]!.content = "@@depth 2\nThe tower."; // gives a mechanical change with two strings
  const id = await importCard(workspace, card);
  await renderWithWorkspace(workspace, <Shell id={id} />);
  const user = userEvent.setup();
  await user.click(screen.getByRole("button", { name: "select" }));
  await screen.findByRole("region", { name: "Step tags-rating" });
  return { workspace, id, user };
}

const judgement = () => screen.getByRole("listitem", { name: /rating/i });

describe("Review panel", () => {
  test("changes are grouped by step; judgements open with before/after; the rest is collapsed", async () => {
    await setup();
    expect(screen.getByRole("region", { name: "Step label" })).toBeTruthy();
    const j = judgement();
    expect(within(j).getByText("⚑ Pending")).toBeTruthy();
    expect(within(j).getAllByText("(absent)")).toHaveLength(1);
    expect(within(j).getByText('"adult"')).toBeTruthy();
    const gather = screen.getByRole("region", { name: "Step lorebook.decorators-gather" });
    const details = gather.querySelector("details")!;
    expect(details.open).toBe(false);
    expect(details.querySelector(".diff ins")?.textContent).toBe("\n\n");
    expect(screen.getByText("1 judgement waits for a decision.")).toBeTruthy();
  });

  test("Accept marks it decided and leaves the card; Finish review is then enabled", async () => {
    const { workspace, id, user } = await setup();
    const finish = screen.getByRole<HTMLButtonElement>("button", { name: "Finish review" });
    expect(finish.disabled).toBe(true);
    await user.click(within(judgement()).getByRole("button", { name: "Accept" }));
    await within(judgement()).findByText("✓ Accepted");
    expect(await at(workspace, id, "/data/rating")).toBe("adult");
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Finish review" }).disabled).toBe(false);
  });

  test("Reject applies alternatives[0]", async () => {
    const { workspace, id, user } = await setup();
    await user.click(within(judgement()).getByRole("button", { name: "Reject" }));
    await within(judgement()).findByText("↺ Rejected");
    expect(await at(workspace, id, "/data/rating")).toBeUndefined();
  });

  test("Edit offers presets and applies the typed JSON value", async () => {
    const { workspace, id, user } = await setup();
    await user.click(within(judgement()).getByRole("button", { name: "Edit" }));
    const presets = within(judgement()).getByRole("group", { name: "Presets" });
    expect(within(presets).getAllByRole("button").map((b) => b.textContent)).toEqual(["Current value"]);
    const box = within(judgement()).getByRole("textbox", { name: "Value (JSON)" });
    expect((box as HTMLTextAreaElement).value).toBe('"adult"');
    await user.clear(box);
    await user.type(box, "mature");
    await user.click(within(judgement()).getByRole("button", { name: "Apply" }));
    expect(within(judgement()).getByRole("alert").textContent).toMatch(/Not valid JSON/);
    await user.clear(box);
    await user.type(box, '"mature"');
    await user.click(within(judgement()).getByRole("button", { name: "Apply" }));
    await within(judgement()).findByText("✎ Edited");
    expect(await at(workspace, id, "/data/rating")).toBe("mature");
  });

  test("Accept all in this step", async () => {
    const { user } = await setup();
    await user.click(within(screen.getByRole("region", { name: "Step tags-rating" })).getByRole("button", { name: "Accept all in this step" }));
    await within(judgement()).findByText("✓ Accepted");
    expect(screen.getByText("Nothing waits for a decision.")).toBeTruthy();
  });

  test("losses have their own section with where each value was kept", async () => {
    await setup();
    const losses = screen.getByRole("region", { name: "Losses" });
    const item = within(losses).getByRole("listitem");
    expect(item.textContent).toContain("The entry's second keys were dropped");
    expect(item.querySelector(".kept")?.textContent).toBe("Kept in data.character_book.entries[0].extensions.ccedit.original under /secondary_keys");
  });

  test("clicking a change opens its field", async () => {
    const { user } = await setup();
    const losses = screen.getByRole("region", { name: "Losses" });
    await user.click(within(losses).getByRole("button", { name: "data.character_book.entries[0]" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Lorebook" }).getAttribute("aria-selected")).toBe("true"));
    await screen.findByRole("group", { name: "Entry 1" });
  });

  test("Export decisions downloads <base>.decisions.json; Finish review asks first and drops the sidecar", async () => {
    const { workspace, id, user } = await setup();
    URL.createObjectURL = vi.fn(() => "blob:decisions");
    URL.revokeObjectURL = vi.fn();
    const names: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { names.push(this.download); });
    await user.click(screen.getByRole("button", { name: "Export decisions" }));
    await waitFor(() => expect(names).toEqual(["aria.decisions.json"]));

    await user.click(within(judgement()).getByRole("button", { name: "Accept" }));
    await within(judgement()).findByText("✓ Accepted");
    await user.click(screen.getByRole("button", { name: "Finish review" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Export decisions and finish" }));
    await screen.findByText("The review of this card is finished. Its changes are part of the card now.");
    expect(names).toEqual(["aria.decisions.json", "aria.decisions.json"]);
    expect((await workspace.card(id))?.upgrade).toBeUndefined();
  });
});
```

`apps/web/test/problems.test.tsx` (create):

```tsx
import { describe, expect, test } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Diagnostic } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { ProblemsPanel, sortDiagnostics } from "../src/panels/ProblemsPanel.tsx";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { useSelection } from "../src/state/WorkspaceContext.tsx";
import { importCard, openWorkspace, renderWithWorkspace, v2Card } from "./helpers.tsx";

function Shell({ id }: { id: CardId }) {
  const s = useSelection();
  if (s.current === undefined) return <button type="button" onClick={() => s.selectCard(id)}>select</button>;
  return (<><ProblemsPanel /><EditorTabs id={id} /></>);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("Problems panel", () => {
  test("sorted by severity, then path", () => {
    const d = (severity: Diagnostic["severity"], path: string): Diagnostic => ({ rule: "r", severity, path, message: path });
    expect(sortDiagnostics([d("info", "/a"), d("error", "/data/x/10"), d("warning", "/b"), d("error", "/data/x/9")]).map((x) => `${x.severity} ${x.path}`))
      .toEqual(["error /data/x/9", "error /data/x/10", "warning /b", "info /a"]);
  });

  test("diagnostics refresh about 300 ms after an edit; Quick fix applies the rule's fix as an edit", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card());
    await renderWithWorkspace(workspace, <Shell id={id} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "select" }));
    await screen.findByText("No problems found.");

    await workspace.edit(id, [{ op: "replace", path: "/data/character_book/entries/1/id", value: 1 }], "Duplicate an id");
    await sleep(100);
    expect(screen.queryByRole("list", { name: "Problems" })).toBeNull(); // not yet: the panel waits for edits to stop
    const list = await screen.findByRole("list", { name: "Problems" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(2);
    expect(items[0]!.textContent).toContain('The id "1" is used by 2 entries.');
    expect(screen.getByText("2 errors, 0 warnings, 0 notes")).toBeTruthy();

    await user.click(within(items[1]!).getByRole("button", { name: "Quick fix" }));
    await screen.findByText("No problems found.");
    expect(workspace.canUndo(id)).toBe(true);
  });

  test("a diagnostic links to its field", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card());
    await workspace.edit(id, [{ op: "replace", path: "/data/character_book/entries/1/id", value: 1 }], "Duplicate an id");
    await renderWithWorkspace(workspace, <Shell id={id} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "select" }));
    const list = await screen.findByRole("list", { name: "Problems" });
    await user.click(within(list).getByRole("button", { name: "data.character_book.entries[1].id" }));
    await waitFor(() => expect(screen.getByRole("tab", { name: "Lorebook" }).getAttribute("aria-selected")).toBe("true"));
    expect((await screen.findByRole("group", { name: "Entry 1" })).dataset.path).toBe("/data/character_book/entries/1");
  });
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run --project web apps/web/test/textDiff.test.ts apps/web/test/review.test.tsx apps/web/test/problems.test.tsx`
Expected: FAIL — `Failed to resolve import "../src/panels/textDiff.ts"`, `"../src/panels/ReviewPanel.tsx"` and `"../src/panels/ProblemsPanel.tsx"`.

- [ ] **Step 3: Implement**


`apps/web/src/panels/textDiff.ts` (create):

```ts
export interface DiffPart { kind: "same" | "del" | "ins"; text: string }

/** Words and the whitespace between them, as separate tokens. */
export const tokenize = (s: string): string[] => s.match(/\s+|\S+/g) ?? [];

function push(parts: DiffPart[], kind: DiffPart["kind"], text: string): void {
  if (text === "") return;
  const last = parts[parts.length - 1];
  if (last && last.kind === kind) last.text += text;
  else parts.push({ kind, text });
}

/** A word-level diff of `a` → `b` (longest common subsequence of tokens). Above `limit` token pairs it gives up
 * on the middle part and shows it as one deletion and one insertion. Joining "same"+"del" gives `a`, "same"+"ins" gives `b`. */
export function wordDiff(a: string, b: string, limit = 4_000_000): DiffPart[] {
  const x = tokenize(a);
  const y = tokenize(b);
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let endX = x.length;
  let endY = y.length;
  while (endX > start && endY > start && x[endX - 1] === y[endY - 1]) { endX--; endY--; }

  const parts: DiffPart[] = [];
  push(parts, "same", x.slice(0, start).join(""));
  const mx = x.slice(start, endX);
  const my = y.slice(start, endY);
  if (mx.length * my.length > limit) {
    push(parts, "del", mx.join(""));
    push(parts, "ins", my.join(""));
  } else {
    const n = mx.length;
    const m = my.length;
    const w = m + 1;
    // lcs[i * w + j] = LCS length of mx[i..] and my[j..]
    const lcs = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        lcs[i * w + j] = mx[i] === my[j] ? lcs[(i + 1) * w + j + 1]! + 1 : Math.max(lcs[(i + 1) * w + j]!, lcs[i * w + j + 1]!);
      }
    }
    let i = 0;
    let j = 0;
    while (i < n && j < m) {
      if (mx[i] === my[j]) { push(parts, "same", mx[i]!); i++; j++; }
      else if (lcs[(i + 1) * w + j]! >= lcs[i * w + j + 1]!) { push(parts, "del", mx[i]!); i++; }
      else { push(parts, "ins", my[j]!); j++; }
    }
    while (i < n) push(parts, "del", mx[i++]!);
    while (j < m) push(parts, "ins", my[j++]!);
  }
  push(parts, "same", x.slice(endX).join(""));
  return parts;
}
```

`apps/web/src/panels/kept.ts` (create):

```ts
import { deepEqual, getAt, isObject, pointer, type Change, type JsonObject } from "@ccedit/core";

export interface Kept { holder: string; key: string }

/** Where a loss's value was kept: the `extensions.ccedit.original` map (main §4.3) of the entry the change is in,
 * the book's, or the card's, under the key whose value equals the change's `before`. */
export function whereKept(card: JsonObject, kind: "card" | "lorebook", change: Change): Kept | undefined {
  const holders: string[] = [];
  const entry = /^(\/data(?:\/character_book)?\/entries\/\d+)(?:\/|$)/.exec(change.path);
  if (entry) holders.push(entry[1]!);
  if (kind === "card") holders.push(pointer("data", "character_book"));
  holders.push(pointer("data"));
  for (const h of holders) {
    const map = getAt(card, `${h}${pointer("extensions", "ccedit", "original")}`);
    if (!isObject(map)) continue;
    const keys = Object.keys(map);
    const exact = keys.find((k) => k === change.path && deepEqual(map[k], change.before));
    const found = exact ?? keys.find((k) => deepEqual(map[k], change.before));
    if (found !== undefined) return { holder: `${h}${pointer("extensions", "ccedit", "original")}`, key: found };
  }
  return undefined;
}

/** The editor-facing name of a pointer: "/data/character_book/entries/0" → "data.character_book.entries[0]". */
export function readablePath(path: string): string {
  if (path === "") return "(the file)";
  if (!path.startsWith("/")) return path;
  return path.slice(1).split("/").map((s) => s.replace(/~1/g, "/").replace(/~0/g, "~"))
    .reduce((out, seg) => (/^\d+$/.test(seg) ? `${out}[${seg}]` : out ? `${out}.${seg}` : seg), "");
}
```

`apps/web/src/panels/ReviewPanel.tsx` (create):

```tsx
import { useState } from "react";
import { Dialog } from "radix-ui";
import { applyPatch, getAt, type Change, type Json } from "@ccedit/core";
import { editPath, type CardId, type CardRecord, type Decision } from "@ccedit/workspace";
import { useCard, useLock, useSelection, useWorkspace } from "../state/WorkspaceContext.tsx";
import { tabForPath } from "../state/selection.ts";
import { download } from "../download.ts";
import { wordDiff } from "./textDiff.ts";
import { readablePath, whereKept } from "./kept.ts";

const show = (v: Json | undefined): string => (v === undefined ? "(absent)" : JSON.stringify(v, null, 2));

/** Before → after: an inline word diff for two strings, the two values otherwise. */
export function ValueChange({ before, after }: { before: Json | undefined; after: Json | undefined }) {
  if (typeof before === "string" && typeof after === "string") {
    return (
      <p className="value diff" aria-label="Text change">
        {wordDiff(before, after).map((p, i) =>
          p.kind === "same" ? <span key={i}>{p.text}</span> : p.kind === "del" ? <del key={i}>{p.text}</del> : <ins key={i}>{p.text}</ins>)}
      </p>
    );
  }
  return (
    <div className="value-change">
      <div><span className="hint">Before</span><pre className="value">{show(before)}</pre></div>
      <div><span className="hint">After</span><pre className="value">{show(after)}</pre></div>
    </div>
  );
}

const STATUS: Record<"pending" | Decision["kind"], string> = { pending: "⚑ Pending", accept: "✓ Accepted", reject: "↺ Rejected", edit: "✎ Edited" };

/** Edit presets: the value now at the judgement's edit target (workspace editPath) and the value each
 * alternative would leave there. */
function presets(record: CardRecord, c: Change): { label: string; value: Json }[] {
  const path = editPath(c);
  const out: { label: string; value: Json }[] = [];
  const now = getAt(record.card, path);
  if (now !== undefined) out.push({ label: "Current value", value: now });
  for (const alt of c.alternatives ?? []) {
    try {
      const v = getAt(applyPatch(record.card, alt.apply), path);
      if (v !== undefined) out.push({ label: alt.label, value: v });
    } catch {
      // The card has changed so that this alternative no longer applies; it is not offered.
    }
  }
  return out;
}

function PathLink({ id, record, path }: { id: CardId; record: CardRecord; path: string }) {
  const selection = useSelection();
  return (
    <button type="button" className="link" title="Open this field"
      onClick={() => selection.openField(id, tabForPath(record.kind, path), path)}>{readablePath(path)}</button>
  );
}

function Judgement({ id, record, change, pending, decision, readOnly }: {
  id: CardId; record: CardRecord; change: Change; pending: boolean; decision: Decision | undefined; readOnly: boolean;
}) {
  const workspace = useWorkspace();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | undefined>();
  const status = pending ? STATUS.pending : decision ? STATUS[decision.kind] : STATUS.accept;
  const apply = async () => {
    let value: Json;
    try {
      value = JSON.parse(draft) as Json;
    } catch {
      setError("Not valid JSON (a string needs quotes).");
      return;
    }
    setError(undefined);
    await workspace.editDecision(id, change.id, value);
    setEditing(false);
  };
  return (
    <li className="change judgement" aria-label={change.message}>
      <p><PathLink id={id} record={record} path={change.path} /> {change.message} <span className="hint">({change.specRef})</span></p>
      <ValueChange before={change.before} after={change.after} />
      <p className="change-status">{status}</p>
      {pending && (
        <div className="field-row">
          <button type="button" disabled={readOnly} onClick={() => void workspace.accept(id, change.id)}>Accept</button>
          <button type="button" disabled={readOnly} onClick={() => void workspace.reject(id, change.id)}
            title={change.alternatives?.[0]?.label}>Reject</button>
          <button type="button" disabled={readOnly} aria-expanded={editing}
            onClick={() => {
              const now = getAt(record.card, editPath(change));
              setDraft(now === undefined ? "" : JSON.stringify(now, null, 2));
              setEditing(!editing);
            }}>Edit</button>
        </div>
      )}
      {pending && editing && (
        <div className="decision-edit">
          <div className="field-row" role="group" aria-label="Presets">
            {presets(record, change).map((p) => (
              <button key={p.label} type="button" onClick={() => setDraft(JSON.stringify(p.value, null, 2))}>{p.label}</button>
            ))}
          </div>
          <textarea aria-label="Value (JSON)" value={draft} rows={4} onChange={(e) => setDraft(e.target.value)} />
          {error && <p role="alert" className="inline-error">{error}</p>}
          <div className="field-row">
            <button type="button" className="primary" disabled={readOnly} onClick={() => void apply()}>Apply</button>
            <button type="button" onClick={() => setEditing(false)}>Cancel</button>
          </div>
        </div>
      )}
    </li>
  );
}

function decisionsName(fileName: string | undefined): string {
  const base = (fileName ?? "card").replace(/\.[^./\\]+$/, "");
  return `${base}.decisions.json`;
}

/** §5.3 Review: changes grouped by step, losses with where they were kept, and the review footer. */
export function ReviewPanel() {
  const { current: cardId } = useSelection();
  const record = useCard(cardId);
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const [finishing, setFinishing] = useState(false);
  const [error, setError] = useState<string | undefined>();

  if (cardId === undefined) return <p className="empty">Select a card to review its upgrade.</p>;
  if (!record) return <p role="status">Loading…</p>;
  const up = record.upgrade;
  if (!up) return <p className="empty">The review of this card is finished. Its changes are part of the card now.</p>;

  const pending = new Set(up.pending);
  const changes = up.report.changes;
  const steps = [...new Set(changes.filter((c) => c.kind !== "loss").map((c) => c.step))];
  const losses = changes.filter((c) => c.kind === "loss");

  const exportDecisions = async () => {
    try {
      const [bytes, original] = await Promise.all([workspace.decisionsFile(cardId), workspace.original(cardId)]);
      download(decisionsName(original?.fileName), bytes, "application/json");
      return true;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return false;
    }
  };
  const finish = async (exportFirst: boolean) => {
    setFinishing(false);
    if (exportFirst && !(await exportDecisions())) return;
    try {
      await workspace.finishReview(cardId);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="review-panel">
      <p className="hint">{pending.size === 0 ? "Nothing waits for a decision." : `${pending.size} ${pending.size === 1 ? "judgement waits" : "judgements wait"} for a decision.`}</p>
      {steps.map((step) => {
        const inStep = changes.filter((c) => c.step === step && c.kind !== "loss");
        const judgements = inStep.filter((c) => c.kind === "judgement");
        const quiet = inStep.filter((c) => c.kind !== "judgement");
        const open = judgements.filter((c) => pending.has(c.id)).length;
        return (
          <section key={step} className="review-step" aria-label={`Step ${step}`}>
            <h3>{step}</h3>
            {judgements.length > 0 && (
              <ul className="changes">
                {judgements.map((c) => (
                  <Judgement key={c.id} id={cardId} record={record} change={c} pending={pending.has(c.id)} decision={up.decisions[c.id]} readOnly={readOnly} />
                ))}
              </ul>
            )}
            {quiet.length > 0 && (
              <details className="quiet">
                <summary>{quiet.length} {quiet.length === 1 ? "change" : "changes"} with nothing to decide</summary>
                <ul className="changes">
                  {quiet.map((c) => (
                    <li key={c.id} className="change">
                      <p><PathLink id={cardId} record={record} path={c.path} /> {c.message}</p>
                      {(c.before !== undefined || c.after !== undefined) && <ValueChange before={c.before} after={c.after} />}
                    </li>
                  ))}
                </ul>
              </details>
            )}
            {open > 0 && (
              <button type="button" disabled={readOnly} onClick={() => void workspace.acceptStep(cardId, step)}>Accept all in this step</button>
            )}
          </section>
        );
      })}

      {losses.length > 0 && (
        <section className="review-step losses" aria-label="Losses">
          <h3><span aria-hidden="true">⚠</span> Losses</h3>
          <p className="hint">Source data V4 has no place for. Each value is kept on the card, where shown.</p>
          <ul className="changes">
            {losses.map((c) => {
              const kept = whereKept(record.card, record.kind, c);
              return (
                <li key={c.id} className="change loss">
                  <p><PathLink id={cardId} record={record} path={c.path} /> {c.message}</p>
                  <pre className="value">{show(c.before)}</pre>
                  <p className="kept">
                    {kept
                      ? <>Kept in <PathLink id={cardId} record={record} path={kept.holder} /> under <code>{kept.key}</code></>
                      : "No longer on the card: it was removed from extensions.ccedit.original."}
                  </p>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {error && <p role="alert" className="inline-error">{error}</p>}
      <div className="panel-footer">
        <button type="button" onClick={() => void exportDecisions()}>Export decisions</button>
        <button type="button" className="primary" disabled={readOnly || pending.size > 0} onClick={() => setFinishing(true)}>Finish review</button>
      </div>

      <Dialog.Root open={finishing} onOpenChange={setFinishing}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>Finish the review?</Dialog.Title>
            <Dialog.Description>
              The list of upgrade changes is dropped from the workspace. Export the decisions first to keep a record of them.
            </Dialog.Description>
            <div className="dialog-buttons">
              <Dialog.Close asChild><button type="button">Cancel</button></Dialog.Close>
              <button type="button" onClick={() => void finish(false)}>Finish without exporting</button>
              <button type="button" className="primary" onClick={() => void finish(true)}>Export decisions and finish</button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
```

`apps/web/src/panels/ProblemsPanel.tsx` (create):

```tsx
import { useEffect, useState } from "react";
import { quickFix, validate, type Diagnostic } from "@ccedit/core";
import { useCard, useEdit, useLock, useSelection } from "../state/WorkspaceContext.tsx";
import { tabForPath } from "../state/selection.ts";
import { readablePath } from "./kept.ts";

const RANK: Record<Diagnostic["severity"], number> = { error: 0, warning: 1, info: 2 };
const ICON: Record<Diagnostic["severity"], string> = { error: "✖", warning: "⚠", info: "ℹ" };

/** Errors first, then warnings, then notes; within a severity, by path (numbers in order). */
export function sortDiagnostics(list: readonly Diagnostic[]): Diagnostic[] {
  return [...list].sort((a, b) => RANK[a.severity] - RANK[b.severity] || a.path.localeCompare(b.path, "en", { numeric: true }));
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** §5.4 Problems: validate() diagnostics, refreshed 300 ms after edits stop, each linked to its field, with quick fixes. */
export function ProblemsPanel() {
  const { current: cardId, openField } = useSelection();
  const record = useCard(cardId);
  const edit = useEdit(cardId);
  const { readOnly } = useLock();
  const [result, setResult] = useState<{ card: unknown; list: Diagnostic[] } | undefined>();
  const card = record?.card;
  const kind = record?.kind;

  useEffect(() => {
    if (!card || !kind) return;
    const t = setTimeout(() => setResult({ card, list: sortDiagnostics(validate(card, kind)) }), 300);
    return () => clearTimeout(t);
  }, [card, kind]);

  if (cardId === undefined) return <p className="empty">Select a card to see its problems.</p>;
  if (!record || !result) return <p role="status">Checking…</p>;
  const list = result.list;
  if (list.length === 0) return <p className="empty">No problems found.</p>;
  const by = (s: Diagnostic["severity"]) => list.filter((d) => d.severity === s).length;

  return (
    <div className="problems-panel">
      <p className="hint">{[count(by("error"), "error", "errors"), count(by("warning"), "warning", "warnings"), count(by("info"), "note", "notes")].join(", ")}</p>
      <ul className="problems" aria-label="Problems">
        {list.map((d, i) => {
          const fix = record.card === result.card ? quickFix(record.card, record.kind, d) : undefined;
          return (
            <li key={`${i}:${d.rule}:${d.path}`} className={`problem severity-${d.severity}`}>
              <span aria-hidden="true">{ICON[d.severity]}</span>
              <span className="visually-hidden">{d.severity}</span>
              <span>
                {d.message}{" "}
                <button type="button" className="link" onClick={() => openField(cardId, tabForPath(record.kind, d.path), d.path)}>
                  {readablePath(d.path)}
                </button>
                {d.specRef && <span className="hint"> ({d.specRef})</span>}
              </span>
              {fix && (
                <button type="button" disabled={readOnly} onClick={() => void edit(fix, `Quick fix: ${d.rule}`)}>Quick fix</button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
```

`apps/web/src/App.tsx` (replace):

```tsx
import { useEffect, useState } from "react";
import { Tabs } from "radix-ui";
import { EditorLock, Workspace, type LockChannel } from "@ccedit/workspace";
import { WorkspaceProvider, broadcastLockChannel, useSelection } from "./state/WorkspaceContext.tsx";
import { useUndoKeys } from "./state/useUndoKeys.ts";
import { Columns } from "./layout/Columns.tsx";
import { StatusBar } from "./layout/StatusBar.tsx";
import { ThemeToggle } from "./layout/ThemeToggle.tsx";
import { CardList } from "./list/CardList.tsx";
import { ImportZone } from "./list/ImportZone.tsx";
import { StorageBanner } from "./banners/StorageBanner.tsx";
import { LockNotice } from "./banners/LockNotice.tsx";
import { ErrorBoundary } from "./ErrorBoundary.tsx";
import { Toolbar } from "./Toolbar.tsx";
import { EditorTabs } from "./editor/EditorTabs.tsx";
import { ReviewPanel } from "./panels/ReviewPanel.tsx";
import { ProblemsPanel } from "./panels/ProblemsPanel.tsx";

export interface AppProps {
  /** Tests pass a workspace over MemoryStore; the page passes none and Workspace.open() picks the store. */
  workspace?: Workspace | undefined;
  /** Tests pass their own lock, or null for none (this tab edits); the page passes none and gets one over
   * BroadcastChannel("ccedit-lock") that flushes autosave before handing over. */
  lock?: EditorLock | null | undefined;
}

export function App({ workspace: given, lock: givenLock }: AppProps) {
  const [opened, setOpened] = useState<{ workspace: Workspace; lock: EditorLock | null } | undefined>();
  const [failure, setFailure] = useState<string | undefined>();

  useEffect(() => {
    let cancelled = false;
    let channel: LockChannel | undefined;
    (async () => {
      try {
        const workspace = given ?? (await Workspace.open());
        if (cancelled) return;
        let lock: EditorLock | null;
        if (givenLock !== undefined) lock = givenLock;
        else {
          channel = broadcastLockChannel("ccedit-lock");
          lock = new EditorLock(channel, { beforeHandOver: () => workspace.flush() });
        }
        setOpened({ workspace, lock });
      } catch (e) {
        if (!cancelled) setFailure(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      cancelled = true;
      channel?.close();
    };
  }, [given, givenLock]);

  if (failure) return <p role="alert" className="fatal">The workspace couldn't be opened: {failure}</p>;
  if (!opened) return <p className="loading" role="status">Opening the workspace…</p>;
  return (
    <WorkspaceProvider workspace={opened.workspace} lock={opened.lock}>
      <Shell />
    </WorkspaceProvider>
  );
}

function EditorArea() {
  const { current } = useSelection();
  if (current === undefined) return <p className="empty">Select a card in the list, or import one.</p>;
  return <EditorTabs key={current} id={current} />;
}

function SidePanel() {
  return (
    <Tabs.Root className="side-panel" defaultValue="review">
      <Tabs.List aria-label="Side panel" className="tab-list">
        <Tabs.Trigger value="review">Review</Tabs.Trigger>
        <Tabs.Trigger value="problems">Problems</Tabs.Trigger>
      </Tabs.List>
      <Tabs.Content value="review"><ErrorBoundary name="review"><ReviewPanel /></ErrorBoundary></Tabs.Content>
      <Tabs.Content value="problems"><ErrorBoundary name="problems"><ProblemsPanel /></ErrorBoundary></Tabs.Content>
    </Tabs.Root>
  );
}

function Shell() {
  useUndoKeys();
  return (
    <div className="app">
      <header className="app-header">
        <h1>Character Card Editor</h1>
        <ThemeToggle />
        <Toolbar />
      </header>
      <StorageBanner />
      <LockNotice />
      <main className="app-main">
        <Columns
          list={<ErrorBoundary name="card list"><ImportZone /><CardList /></ErrorBoundary>}
          editor={<ErrorBoundary name="editor"><EditorArea /></ErrorBoundary>}
          review={<SidePanel />}
        />
      </main>
      <StatusBar />
    </div>
  );
}
```

- [ ] **Step 4: Run, expect PASS**

Run: `pnpm vitest run --project web`
Expected: `Test Files  9 passed (9)`, `Tests  67 passed (67)`.
Run: `pnpm typecheck` → exit 0.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/panels apps/web/src/App.tsx apps/web/test/textDiff.test.ts apps/web/test/review.test.tsx apps/web/test/problems.test.tsx
git commit -m "Add the Review and Problems panels"
```

---

### Task 13: Raw JSON and Original tabs, re-upgrade diff

**Goal:** The Raw JSON tab (read-only view, "Edit raw" that validates and applies as one undoable edit), the Original tab (source facts, download unchanged, reset with confirmation, re-upgrade) and the side-by-side re-upgrade diff with "Take this" / "Take all".

**Files:**
- Create: `apps/web/src/media-type.ts` (`mediaType(fileName)` for downloads; Task 14 uses it too)
- Uses: `apps/web/src/download.ts` from Task 9 (`download(name, bytes, type)`)
- Create: `apps/web/src/editor/raw-edit.ts`, `apps/web/src/editor/ReupgradeDiff.tsx`
- Modify: `apps/web/src/editor/RawJsonTab.tsx` (replace Task 10's read-only version; same export `RawJsonTab({ id }: { id: CardId })`)
- Modify: `apps/web/src/editor/OriginalTab.tsx` (replace Task 10's version; same export `OriginalTab({ id }: { id: CardId })`)
- Uses: the test helpers `apps/web/test/helpers.tsx` (Task 9)
- Test: `apps/web/test/media-type.test.ts`, `apps/web/test/raw-edit.test.ts`, `apps/web/test/RawJsonTab.test.tsx`, `apps/web/test/OriginalTab.test.tsx`, `apps/web/test/ReupgradeDiff.test.tsx`

Decisions this task makes:
- Core `applyPatch` throws on the root path `""` ("A patch cannot replace the whole document", `packages/core/src/patch.ts`), so "Edit raw" replaces the document **key by key**: a `remove` for each top-level key that is gone and an `add` (which sets an object key whether or not it exists) for each top-level key that is new or different, all in ONE `workspace.edit(id, ops, "Edit raw JSON")` call, so it is one undo step.
- "Valid" means: parses, is a JSON object, has no `__proto__` key (which `applyPatch` refuses), and `validate(doc, kind)` gives no diagnostic with `rule === "schema"`. Lint diagnostics are listed under the field but do not block: a card imported with, say, duplicate entry ids would otherwise be impossible to fix through Edit raw. Validation runs live as the text changes; Apply is disabled while there are errors.
- The "Edit raw" text is a plain `CodeField` (`language="json"`, label "Card JSON (editing)"), whose `onChange` fires on every change straight into local `draft` state: nothing reaches the card until Apply, so no `useBuffered` or flush is involved. The read-only view is a `CodeField` labelled "Card JSON" inside an element with `data-path=""` (so `openField` of the root lands here, as with Task 10's version). Edits go through `useEdit(id)`; every changing control is disabled while `useLock().readOnly` (which includes `workspace.readOnly`).
- After a "Take this", the diff is computed again with `workspace.reupgrade(id)` rather than by dropping the entry locally: taking a lorebook-array entry can shift the paths of the others.
- Component tests replace `download` with `vi.mock(import("../src/download.ts"), …)` and check what it was handed (name, exact bytes, media type); `download.ts` itself is Task 9's.

**Acceptance Criteria:**
- [ ] Raw JSON shows `JSON.stringify(card, null, 2)` in a read-only CodeField (`language="json"`) labelled "Card JSON"
- [ ] Edit raw: invalid JSON, a non-object, `__proto__`, or a schema error is shown inline (`role="alert"`, name "Errors") and Apply is disabled; nothing is applied
- [ ] A valid edit applies as exactly one `workspace.edit`; the card equals the edited text; one `workspace.undo` restores the previous card exactly
- [ ] Cancel discards the draft and leaves the card unchanged
- [ ] Original shows file name, source form, spec version, container, payloads (`<location>: read|ignored|unreadable`), fingerprint `sha256.slice(0, 16) + "…"` (full hash in `title`), converter version, import time
- [ ] Download original calls `download(fileName, bytes, mediaType(fileName))` with the imported bytes unchanged
- [ ] Reset opens a Radix confirmation dialog "Reset this card?"; Cancel changes nothing; "Reset card" calls `workspace.reset`
- [ ] Re-upgrade lists every `DiffEntry` with "This card" (before) and "Fresh upgrade" (after) side by side, `(not set)` for absent values; "Take this" and "Take all (n)" call `workspace.takeReupgrade(id, chosen)` and then show the recomputed diff ("No differences…" when empty)
- [ ] Editing controls (Edit raw, Reset…, Re-upgrade, Take…) are disabled while `useLock().readOnly`; Download original is not
- [ ] `mediaType` maps `.json`, `.png`, `.apng`, `.charx`, `.zip` (any case) and falls back to `application/octet-stream`

**Verify:** `pnpm vitest run apps/web/test/media-type.test.ts apps/web/test/raw-edit.test.ts apps/web/test/RawJsonTab.test.tsx apps/web/test/OriginalTab.test.tsx apps/web/test/ReupgradeDiff.test.tsx` → `Test Files  5 passed (5)`, `Tests  20 passed (20)`

**Steps:**

- [ ] **Step 1: Write the failing tests**

The tests use Task 9's `apps/web/test/helpers.tsx` (real `Workspace` over `MemoryStore`, real `EditorLock`; `renderWithWorkspace` resolves once the tab is the editor).

`apps/web/test/media-type.test.ts`:
```ts
import { expect, test } from "vitest";
import { mediaType } from "../src/media-type.ts";

test("mediaType by extension", () => {
  expect(mediaType("a.v4.json")).toBe("application/json");
  expect(mediaType("a.v4.PNG")).toBe("image/png");
  expect(mediaType("a.apng")).toBe("image/apng");
  expect(mediaType("a.v4.charx")).toBe("application/octet-stream");
  expect(mediaType("ccedit-export.zip")).toBe("application/zip");
  expect(mediaType("noext")).toBe("application/octet-stream");
});
```

`apps/web/test/raw-edit.test.ts`:
```ts
import { describe, expect, test } from "vitest";
import { applyPatch, liftJson, type JsonObject } from "@ccedit/core";
import { planRawEdit, rootOps } from "../src/editor/raw-edit.ts";

const card = liftJson({ spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal" } }).doc;

describe("rootOps", () => {
  test("one op per differing top-level key; applying them gives the new document", () => {
    const next: JsonObject = { ...card, data: { ...(card.data as JsonObject), name: "Changed" } };
    const ops = rootOps(card, next);
    expect(ops).toEqual([{ op: "add", path: "/data", value: next.data }]);
    expect(applyPatch(card, ops)).toEqual(next);
  });
  test("removed keys become remove ops; added keys add ops; equal keys none", () => {
    const current: JsonObject = { a: 1, b: { c: 2 }, "x/y": 3 };
    const next: JsonObject = { b: { c: 2 }, d: [1] };
    const ops = rootOps(current, next);
    expect(ops).toEqual([
      { op: "remove", path: "/a" },
      { op: "remove", path: "/x~1y" },
      { op: "add", path: "/d", value: [1] },
    ]);
    expect(applyPatch(current, ops)).toEqual(next);
  });
  test("an unchanged document gives no ops", () => {
    expect(rootOps(card, structuredClone(card))).toEqual([]);
  });
});

describe("planRawEdit", () => {
  test("invalid JSON is refused with the parser's reason", () => {
    const plan = planRawEdit(card, "{ nope", "card");
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.errors[0]).toMatch(/^Not valid JSON: /);
  });
  test("a non-object is refused", () => {
    expect(planRawEdit(card, "[1, 2]", "card")).toEqual({ ok: false, errors: ["The document must be a JSON object."], warnings: [] });
  });
  test("a schema error is refused and names the path", () => {
    const plan = planRawEdit(card, JSON.stringify({ ...card, spec: "nope" }), "card");
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.errors.some((e) => e.startsWith("/spec: "))).toBe(true);
  });
  test("a __proto__ key is refused", () => {
    const plan = planRawEdit(card, '{"__proto__": {}, "spec": "chara_card_v4"}', "card");
    expect(plan.ok).toBe(false);
  });
  test("a valid edit gives the root ops", () => {
    const next = { ...card, data: { ...(card.data as JsonObject), name: "Changed" } };
    const plan = planRawEdit(card, JSON.stringify(next, null, 2), "card");
    expect(plan).toEqual({ ok: true, ops: [{ op: "add", path: "/data", value: next.data }], warnings: [] });
  });
});
```

`apps/web/test/RawJsonTab.test.tsx`:
```tsx
import { describe, expect, test } from "vitest";
import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { JsonObject } from "@ccedit/core";
import { RawJsonTab } from "../src/editor/RawJsonTab.tsx";
import { codeView, importCard, openWorkspace, renderWithWorkspace, typeCode } from "./helpers.tsx";

const MINIMAL = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", description: "Plain." } };
const nameOf = (card: JsonObject | undefined) => (card?.data as JsonObject | undefined)?.name;
const apply = () => screen.getByRole<HTMLButtonElement>("button", { name: "Apply" });

async function setup() {
  const user = userEvent.setup();
  const ws = await openWorkspace();
  const id = await importCard(ws, MINIMAL, "minimal.json");
  await renderWithWorkspace(ws, <RawJsonTab id={id} />);
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Edit raw" }).disabled).toBe(false));
  return { user, ws, id, before: (await ws.card(id))!.card };
}

describe("RawJsonTab", () => {
  test("shows the card as formatted JSON, read-only", async () => {
    const { before } = await setup();
    const view = codeView("Card JSON");
    expect(view.state.doc.toString()).toBe(JSON.stringify(before, null, 2));
    expect(view.state.readOnly).toBe(true);
  });

  test("invalid JSON and schema errors show inline and block Apply", async () => {
    const { user, ws, id } = await setup();
    await user.click(screen.getByRole("button", { name: "Edit raw" }));
    typeCode("Card JSON (editing)", "{ not json");
    expect((await screen.findByRole("alert", { name: "Errors" })).textContent).toMatch(/Not valid JSON/);
    expect(apply().disabled).toBe(true);
    typeCode("Card JSON (editing)", JSON.stringify({ spec: "nope", data: {} }));
    await waitFor(() => expect(screen.getByRole("alert", { name: "Errors" }).textContent).toMatch(/\/spec: /));
    expect(apply().disabled).toBe(true);
    expect(nameOf((await ws.card(id))?.card)).toBe("Minimal");
  });

  test("a valid edit applies as one undoable edit", async () => {
    const { user, ws, id, before } = await setup();
    await user.click(screen.getByRole("button", { name: "Edit raw" }));
    const next = { ...before, data: { ...(before.data as JsonObject), name: "Raw name", nickname: "R" } };
    typeCode("Card JSON (editing)", JSON.stringify(next, null, 2));
    await waitFor(() => expect(apply().disabled).toBe(false));
    await user.click(apply());
    await screen.findByRole("button", { name: "Edit raw" });
    expect((await ws.card(id))?.card).toEqual(next);
    await waitFor(() => expect(codeView("Card JSON").state.doc.toString()).toBe(JSON.stringify(next, null, 2)));
    expect(await ws.undo(id)).toBe(true);
    expect((await ws.card(id))?.card).toEqual(before);
  });

  test("Cancel leaves the card unchanged", async () => {
    const { user, ws, id, before } = await setup();
    await user.click(screen.getByRole("button", { name: "Edit raw" }));
    typeCode("Card JSON (editing)", "{}");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.getByRole("button", { name: "Edit raw" })).toBeTruthy();
    expect((await ws.card(id))?.card).toEqual(before);
    expect(codeView("Card JSON").state.doc.toString()).toBe(JSON.stringify(before, null, 2));
  });
});
```

`apps/web/test/OriginalTab.test.tsx`:
```tsx
import { beforeEach, describe, expect, test, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { JsonObject } from "@ccedit/core";
import { download } from "../src/download.ts";
import { OriginalTab } from "../src/editor/OriginalTab.tsx";
import { encode, importCard, openWorkspace, renderWithWorkspace } from "./helpers.tsx";

vi.mock(import("../src/download.ts"), async (importOriginal) => ({ ...(await importOriginal()), download: vi.fn() }));

const MINIMAL = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", description: "Plain." } };
const nameOf = (card: JsonObject | undefined) => (card?.data as JsonObject | undefined)?.name;
const rename = (name: string) => [{ op: "replace" as const, path: "/data/name", value: name }];

beforeEach(() => vi.mocked(download).mockClear());

async function setup(edited?: string) {
  const user = userEvent.setup();
  const ws = await openWorkspace();
  const id = await importCard(ws, MINIMAL, "minimal.json");
  if (edited !== undefined) await ws.edit(id, rename(edited), "rename");
  await renderWithWorkspace(ws, <OriginalTab id={id} />);
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Re-upgrade" }).disabled).toBe(false));
  return { user, ws, id };
}

describe("OriginalTab", () => {
  test("shows the source facts and a 16-hex fingerprint", async () => {
    const { ws, id } = await setup();
    const original = (await ws.original(id))!;
    expect(screen.getByText("minimal.json")).toBeTruthy();
    expect(screen.getByText("v3")).toBeTruthy();
    expect(screen.getByText("json")).toBeTruthy();
    expect(screen.getByText("json-file: read")).toBeTruthy();
    const fingerprint = screen.getByText(`${original.sha256.slice(0, 16)}…`);
    expect(fingerprint.getAttribute("title")).toBe(original.sha256);
    expect(screen.getByText(original.converter)).toBeTruthy();
  });

  test("Download original hands the imported bytes, unchanged, to download()", async () => {
    const { user } = await setup();
    await user.click(screen.getByRole("button", { name: "Download original" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, bytes, type] = vi.mocked(download).mock.calls[0]!;
    expect(name).toBe("minimal.json");
    expect(Array.from(bytes)).toEqual(Array.from(encode(MINIMAL)));
    expect(type).toBe("application/json");
  });

  test("Reset asks first; Cancel keeps the edit, Reset card restores the lifted card", async () => {
    const { user, ws, id } = await setup("Edited");
    await user.click(screen.getByRole("button", { name: "Reset…" }));
    let dialog = await screen.findByRole("dialog", { name: "Reset this card?" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(nameOf((await ws.card(id))?.card)).toBe("Edited");
    await user.click(screen.getByRole("button", { name: "Reset…" }));
    dialog = await screen.findByRole("dialog", { name: "Reset this card?" });
    await user.click(within(dialog).getByRole("button", { name: "Reset card" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(nameOf((await ws.card(id))?.card)).toBe("Minimal");
  });

  test("Re-upgrade lists the edited field and Take this brings back the fresh value", async () => {
    const { user, ws, id } = await setup("Edited");
    await user.click(screen.getByRole("button", { name: "Re-upgrade" }));
    const item = await screen.findByRole("listitem", { name: "/data/name" });
    expect(within(item).getByText('"Edited"')).toBeTruthy();
    expect(within(item).getByText('"Minimal"')).toBeTruthy();
    await user.click(within(item).getByRole("button", { name: "Take this" }));
    expect(await screen.findByText(/No differences/)).toBeTruthy();
    expect(nameOf((await ws.card(id))?.card)).toBe("Minimal");
  });
});
```

`apps/web/test/ReupgradeDiff.test.tsx`:
```tsx
import { describe, expect, test } from "vitest";
import { useState } from "react";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { DiffEntry, JsonObject } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { ReupgradeDiff } from "../src/editor/ReupgradeDiff.tsx";
import { importCard, openWorkspace, renderWithWorkspace } from "./helpers.tsx";

const MINIMAL = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", description: "Plain." } };

function Harness({ id, initial }: { id: CardId; initial: DiffEntry[] }) {
  const [entries, setEntries] = useState(initial);
  return <ReupgradeDiff id={id} entries={entries} onEntries={setEntries} />;
}

const dataOf = (card: JsonObject | undefined) => card?.data as JsonObject | undefined;

describe("ReupgradeDiff", () => {
  test("shows each entry side by side, with (not set) for an absent value", async () => {
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    await ws.edit(id, [{ op: "add", path: "/data/nickname", value: "Nick" }], "add nickname");
    await renderWithWorkspace(ws, <Harness id={id} initial={await ws.reupgrade(id)} />);
    const item = screen.getByRole("listitem", { name: "/data/nickname" });
    expect(within(item).getByText("This card")).toBeTruthy();
    expect(within(item).getByText('"Nick"')).toBeTruthy();
    expect(within(item).getByText("Fresh upgrade")).toBeTruthy();
    expect(within(item).getByText("(not set)")).toBeTruthy();
  });

  test("Take all applies every entry as one undoable edit", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    const lifted = (await ws.card(id))!.card;
    await ws.edit(id, [{ op: "replace", path: "/data/name", value: "A" }], "one");
    await ws.edit(id, [{ op: "replace", path: "/data/description", value: "B" }], "two");
    const edited = (await ws.card(id))!.card;
    const entries = await ws.reupgrade(id);
    expect(entries).toHaveLength(2);
    await renderWithWorkspace(ws, <Harness id={id} initial={entries} />);
    const takeAll = screen.getByRole<HTMLButtonElement>("button", { name: "Take all (2)" });
    await waitFor(() => expect(takeAll.disabled).toBe(false));
    await user.click(takeAll);
    expect(await screen.findByText(/No differences/)).toBeTruthy();
    expect((await ws.card(id))?.card).toEqual(lifted);
    expect(await ws.undo(id)).toBe(true);
    expect((await ws.card(id))?.card).toEqual(edited);
    expect(dataOf(edited)?.name).toBe("A");
  });

  test("an empty diff says so", async () => {
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    await renderWithWorkspace(ws, <Harness id={id} initial={await ws.reupgrade(id)} />);
    expect(screen.getByRole("status").textContent).toMatch(/^No differences/);
  });
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run apps/web/test/media-type.test.ts apps/web/test/raw-edit.test.ts apps/web/test/RawJsonTab.test.tsx apps/web/test/OriginalTab.test.tsx apps/web/test/ReupgradeDiff.test.tsx`
Expected: 5 failed files: `media-type.test.ts`, `raw-edit.test.ts` and `ReupgradeDiff.test.tsx` with `Failed to resolve import "../src/media-type.ts"` / `"../src/editor/raw-edit.ts"` / `"../src/editor/ReupgradeDiff.tsx"`; `RawJsonTab.test.tsx` and `OriginalTab.test.tsx` against Task 10's versions with `Unable to find an accessible element with the role "button" and name "Edit raw"` / `"Re-upgrade"`.

- [ ] **Step 3: Implement**

`apps/web/src/media-type.ts`:
```ts
const TYPES: Record<string, string> = {
  json: "application/json",
  png: "image/png",
  apng: "image/apng",
  charx: "application/octet-stream",
  zip: "application/zip",
};

/** The media type of a download, from its file name's extension. */
export function mediaType(name: string): string {
  const dot = name.lastIndexOf(".");
  return (dot >= 0 && TYPES[name.slice(dot + 1).toLowerCase()]) || "application/octet-stream";
}
```

`apps/web/src/editor/raw-edit.ts`:
```ts
import { deepEqual, isObject, pointer, validate, type Diagnostic, type JsonObject, type PatchOp } from "@ccedit/core";

export type RawPlan =
  | { ok: true; ops: PatchOp[]; warnings: Diagnostic[] }
  | { ok: false; errors: string[]; warnings: Diagnostic[] };

/**
 * Ops that turn `current` into `next`, one per top-level key that differs: core `applyPatch` refuses a patch at the
 * root path "", so the whole document is replaced key by key (`add` sets an object key whether or not it exists).
 */
export function rootOps(current: JsonObject, next: JsonObject): PatchOp[] {
  const ops: PatchOp[] = [];
  for (const key of Object.keys(current)) {
    if (!Object.hasOwn(next, key)) ops.push({ op: "remove", path: pointer(key) });
  }
  for (const [key, value] of Object.entries(next)) {
    if (!Object.hasOwn(current, key) || !deepEqual(current[key], value)) ops.push({ op: "add", path: pointer(key), value });
  }
  return ops;
}

/**
 * Check the text of an "Edit raw" session. It is applied only when it parses as a JSON object and the V4 schema
 * accepts it for the card's kind; lint findings are shown but don't block (the Problems panel lists them too).
 */
export function planRawEdit(current: JsonObject, text: string, kind: "card" | "lorebook"): RawPlan {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, errors: [`Not valid JSON: ${(e as Error).message}`], warnings: [] };
  }
  if (!isObject(parsed)) return { ok: false, errors: ["The document must be a JSON object."], warnings: [] };
  if (Object.hasOwn(parsed, "__proto__")) return { ok: false, errors: ['A key named "__proto__" can\'t be stored.'], warnings: [] };
  const diagnostics = validate(parsed, kind);
  const warnings = diagnostics.filter((d) => d.rule !== "schema");
  const schema = diagnostics.filter((d) => d.rule === "schema");
  if (schema.length > 0) return { ok: false, errors: schema.map((d) => `${d.path}: ${d.message}`), warnings };
  return { ok: true, ops: rootOps(current, parsed), warnings };
}
```

`apps/web/src/editor/RawJsonTab.tsx` (replace the whole file):
```tsx
import { useMemo, useState } from "react";
import type { CardId } from "@ccedit/workspace";
import { CodeField } from "../code/CodeField.tsx";
import { useCard, useEdit, useLock } from "../state/WorkspaceContext.tsx";
import { planRawEdit } from "./raw-edit.ts";

/** The card as formatted JSON, read-only; "Edit raw" checks JSON and the V4 schema and applies as one undoable edit. */
export function RawJsonTab({ id }: { id: CardId }) {
  const record = useCard(id);
  const edit = useEdit(id);
  const { readOnly } = useLock();
  // The draft is local text, not an edit: CodeField reports every change, and nothing reaches the card until Apply.
  const [draft, setDraft] = useState<string | null>(null);
  const [applyError, setApplyError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const editing = draft !== null && !readOnly;
  const plan = useMemo(
    () => (editing && record ? planRawEdit(record.card, draft, record.kind) : undefined),
    [editing, draft, record],
  );
  if (!record) return <p role="status">Loading…</p>;
  const text = JSON.stringify(record.card, null, 2);

  const apply = async () => {
    if (!plan?.ok) return;
    setBusy(true);
    setApplyError(null);
    try {
      await edit(plan.ops, "Edit raw JSON");
      setDraft(null);
    } catch (e) {
      setApplyError(`Not applied: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="raw-json" aria-label="Raw JSON" data-path="">
      <div className="tab-actions">
        {editing ? (
          <>
            <button type="button" onClick={() => void apply()} disabled={busy || !plan?.ok}>Apply</button>
            <button type="button" onClick={() => { setDraft(null); setApplyError(null); }}>Cancel</button>
          </>
        ) : (
          <button type="button" onClick={() => { setApplyError(null); setDraft(text); }} disabled={readOnly}>Edit raw</button>
        )}
      </div>
      {editing ? (
        <CodeField key="edit" label="Card JSON (editing)" language="json" value={draft} onChange={setDraft} />
      ) : (
        <CodeField key="view" label="Card JSON" language="json" value={text} onChange={() => {}} readOnly />
      )}
      {plan && !plan.ok && (
        <ul className="raw-errors" role="alert" aria-label="Errors">
          {plan.errors.map((e, i) => <li key={i}>{e}</li>)}
        </ul>
      )}
      {plan && plan.warnings.length > 0 && (
        <ul className="raw-warnings" aria-label="Lint findings">
          {plan.warnings.map((d, i) => <li key={i}>{d.severity}: {d.path} {d.message}</li>)}
        </ul>
      )}
      {applyError && <p role="alert">{applyError}</p>}
    </section>
  );
}
```

`apps/web/src/editor/ReupgradeDiff.tsx`:
```tsx
import { useState } from "react";
import type { DiffEntry, Json } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { useLock, useWorkspace } from "../state/WorkspaceContext.tsx";

const show = (v: Json | undefined): string => (v === undefined ? "(not set)" : JSON.stringify(v, null, 2));

/**
 * Each field where the card differs from a fresh lift of its original, side by side. "Take this" applies one entry,
 * "Take all" every entry in diff order, each as one undoable edit; then the diff is computed again, since taking an
 * entry can shift the paths of the others (lorebook entries are matched by id).
 */
export function ReupgradeDiff({ id, entries, onEntries }: { id: CardId; entries: DiffEntry[]; onEntries: (entries: DiffEntry[]) => void }) {
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const take = async (chosen: DiffEntry[]) => {
    setBusy(true);
    setError(null);
    try {
      await workspace.takeReupgrade(id, chosen);
      onEntries(await workspace.reupgrade(id));
    } catch (e) {
      setError(`Not applied: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  if (entries.length === 0) {
    return <p role="status">No differences: a fresh upgrade of the original gives this card as it is now.</p>;
  }
  return (
    <section className="reupgrade" aria-label="Re-upgrade differences">
      <div className="tab-actions">
        <button type="button" onClick={() => void take(entries)} disabled={busy || readOnly}>Take all ({entries.length})</button>
      </div>
      <ul className="diff-list">
        {entries.map((entry) => (
          <li key={entry.path} aria-label={entry.path || "/"}>
            <h4><code>{entry.path || "/"}</code></h4>
            <div className="diff-sides">
              <figure>
                <figcaption>This card</figcaption>
                <pre>{show(entry.before)}</pre>
              </figure>
              <figure>
                <figcaption>Fresh upgrade</figcaption>
                <pre>{show(entry.after)}</pre>
              </figure>
            </div>
            <button type="button" onClick={() => void take([entry])} disabled={busy || readOnly}>Take this</button>
          </li>
        ))}
      </ul>
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
```

`apps/web/src/editor/OriginalTab.tsx` (replace the whole file):
```tsx
import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import type { DiffEntry } from "@ccedit/core";
import type { CardId, OriginalRecord } from "@ccedit/workspace";
import { download } from "../download.ts";
import { mediaType } from "../media-type.ts";
import { useLock, useWorkspace } from "../state/WorkspaceContext.tsx";
import { ReupgradeDiff } from "./ReupgradeDiff.tsx";

const payloadText = (p: OriginalRecord["payloads"][number]): string =>
  `${p.location}: ${p.chosen ? "read" : p.readable ? "ignored" : "unreadable"}`;

/** The imported file as it came in: facts, an unchanged download, reset, and re-upgrade with a diff. */
export function OriginalTab({ id }: { id: CardId }) {
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const [original, setOriginal] = useState<OriginalRecord | undefined | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [entries, setEntries] = useState<DiffEntry[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    setOriginal(null);
    setEntries(null);
    void workspace.original(id).then((o) => { if (live) setOriginal(o); });
    return () => { live = false; };
  }, [workspace, id]);

  if (original === null) return <p role="status">Loading…</p>;
  if (original === undefined) return <p role="alert">The original file of this card is missing.</p>;

  const run = async (label: string, action: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(`${label} failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };
  const downloadOriginal = () => run("Download", async () => {
    const file = await workspace.downloadOriginal(id);
    download(file.name, file.bytes, mediaType(file.name));
  });
  const reset = () => run("Reset", async () => {
    await workspace.reset(id);
    setConfirmReset(false);
    setEntries(null);
  });
  const reupgrade = () => run("Re-upgrade", async () => setEntries(await workspace.reupgrade(id)));

  return (
    <section className="original" aria-label="Original">
      <dl className="facts">
        <dt>File name</dt><dd>{original.fileName}</dd>
        <dt>Source form</dt><dd>{original.form}</dd>
        <dt>Spec version</dt><dd>{original.specVersion ? original.specVersion.join(".") : "none"}</dd>
        <dt>Container</dt><dd>{original.container}</dd>
        <dt>Payloads found</dt>
        <dd><ul>{original.payloads.map((p, i) => <li key={i}>{payloadText(p)}</li>)}</ul></dd>
        <dt>Fingerprint (SHA-256)</dt><dd><code title={original.sha256}>{original.sha256.slice(0, 16)}…</code></dd>
        <dt>Converter</dt><dd>{original.converter}</dd>
        <dt>Imported</dt><dd>{original.importedAt}</dd>
      </dl>
      <div className="tab-actions">
        <button type="button" onClick={() => void downloadOriginal()} disabled={busy}>Download original</button>
        <button type="button" onClick={() => setConfirmReset(true)} disabled={busy || readOnly}>Reset…</button>
        <button type="button" onClick={() => void reupgrade()} disabled={busy || readOnly}>Re-upgrade</button>
      </div>
      {error && <p role="alert">{error}</p>}
      {entries && <ReupgradeDiff id={id} entries={entries} onEntries={setEntries} />}
      <Dialog.Root open={confirmReset} onOpenChange={setConfirmReset}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>Reset this card?</Dialog.Title>
            <Dialog.Description>
              The original file is lifted again and replaces this card, its review and its pictures. Your edits to
              this card are lost. The original file itself is not changed.
            </Dialog.Description>
            <div className="dialog-actions">
              <button type="button" onClick={() => void reset()} disabled={busy}>Reset card</button>
              <Dialog.Close asChild><button type="button">Cancel</button></Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
```

`EditorTabs.tsx` (Task 10) already renders `<RawJsonTab id={id} />` and `<OriginalTab id={id} />`; it needs no change.

- [ ] **Step 4: Run, expect PASS**

Run: `pnpm vitest run apps/web/test/media-type.test.ts apps/web/test/raw-edit.test.ts apps/web/test/RawJsonTab.test.tsx apps/web/test/OriginalTab.test.tsx apps/web/test/ReupgradeDiff.test.tsx && pnpm typecheck`
Expected: `Test Files  5 passed (5)`, `Tests  20 passed (20)`; typecheck exits 0 with no output.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/media-type.ts apps/web/src/editor/raw-edit.ts apps/web/src/editor/RawJsonTab.tsx apps/web/src/editor/OriginalTab.tsx apps/web/src/editor/ReupgradeDiff.tsx apps/web/test/media-type.test.ts apps/web/test/raw-edit.test.ts apps/web/test/RawJsonTab.test.tsx apps/web/test/OriginalTab.test.tsx apps/web/test/ReupgradeDiff.test.tsx
git commit -m "Add the Raw JSON and Original tabs with the re-upgrade diff"
```


### Task 14: Export dialog, backup and restore, toolbar

**Goal:** Export the selection as V4 JSON / PNG / CHARX through a Radix dialog, back up the workspace as a zip download, restore a backup with a per-card Replace / Keep both question, and put these actions in the app header.

**Files:**
- Create: `apps/web/src/export/ExportDialog.tsx`, `apps/web/src/backup/BackupMenu.tsx`
- Modify: `apps/web/src/Toolbar.tsx` (replace Task 9's `return null` stub; same export `Toolbar()`, which `App` already renders in the header, so `App.tsx` is not changed)
- Test: `apps/web/test/ExportDialog.test.tsx`, `apps/web/test/BackupMenu.test.tsx`
- Uses: `apps/web/src/download.ts` and `apps/web/test/helpers.tsx` (Task 9), `apps/web/src/media-type.ts` (Task 13)

Decisions this task makes:
- Format and provenance are native radio buttons and a checkbox inside a `<fieldset>` (labelled, keyboard-native); Radix is used for the dialogs (focus trap, Escape, labelling).
- A lorebook-only selection forces JSON and disables PNG/CHARX; a mixed selection says lorebooks are written as JSON (`exportV4` does that, Task 8).
- Pending judgements and errors are a `role="status"` warning, never a block. Per-card failures (`ExportResult.failed`) are listed in the dialog (`role="alert"`, name "Export failures"); the other files still download.
- Every output file goes through `download(name, bytes, mediaType(name))`; nothing else writes a file.
- Restore's conflict question is a Promise resolved by the dialog's buttons; dismissing the dialog (Escape) answers "keep-both", the choice that loses nothing.
- The toolbar exports the ticked cards (`useSelection().selected`) when there are any, otherwise the open card (`current`). Backing up and exporting are allowed in a read-only tab; restoring is not (disabled while `useLock().readOnly`).

**Acceptance Criteria:**
- [ ] The dialog is named "Export cards", lists the chosen cards, defaults to JSON with provenance on
- [ ] Export calls `workspace.exportV4(ids, { format, provenance })` and `download()` for each returned file; one JSON card downloads `<base>.v4.json`, which `liftFile` reads as form `v4` and `validate` passes with no error, and whose `data.extensions.ccedit.source.fileName` is the original's name; with provenance off there is no `source`
- [ ] A card that fails (PNG without a picture) is listed as `<name>: <reason>`; nothing is downloaded for it
- [ ] A lorebook-only selection has PNG and CHARX disabled and says "Lorebooks are written as JSON only."
- [ ] Pending judgements show a warning naming the card and Export still works; two cards download one `ccedit-export.zip` (`application/zip`)
- [ ] "Back up workspace" downloads `ccedit-backup-<yyyy-mm-dd>.zip` as `application/zip`
- [ ] "Restore…" opens a file picker for `.zip`; restoring into an empty workspace reports "Restored 1 card." and adds it
- [ ] An id clash opens "This card is already here" naming the card; "Keep both" adds a second copy, "Replace" keeps one; a bad zip shows "Restore failed: …"
- [ ] `Toolbar` renders a group named "Workspace actions" holding "Export…", "Back up workspace" and "Restore…" (in the header, where Task 9's `App` already places it)

**Verify:** `pnpm vitest run apps/web/test/ExportDialog.test.tsx apps/web/test/BackupMenu.test.tsx` → `Test Files  2 passed (2)`, `Tests  10 passed (10)`

**Steps:**

- [ ] **Step 1: Write the failing tests**

`apps/web/test/ExportDialog.test.tsx`:
```tsx
import { beforeEach, describe, expect, test, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { liftFile, validate } from "@ccedit/core";
import type { CardId } from "@ccedit/workspace";
import { download } from "../src/download.ts";
import { ExportDialog } from "../src/export/ExportDialog.tsx";
import { importCard, openWorkspace, renderWithWorkspace } from "./helpers.tsx";

vi.mock(import("../src/download.ts"), async (importOriginal) => ({ ...(await importOriginal()), download: vi.fn() }));

beforeEach(() => vi.mocked(download).mockClear());

const MINIMAL = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", description: "Plain." } };
const TAGGED = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Tagged", tags: ["nsfw"] } };
const BOOK = { spec: "lorebook_v3", data: { name: "Book", entries: [{ keys: ["castle"], content: "A castle.", enabled: true, insertion_order: 0, use_regex: false, extensions: {} }], extensions: {} } };

async function setup(files: [string, unknown][]) {
  const ws = await openWorkspace();
  const ids: CardId[] = [];
  for (const [name, value] of files) ids.push(await importCard(ws, value, name));
  return { ws, ids };
}

describe("ExportDialog", () => {
  test("exports one card as V4 JSON with provenance; the download lifts and validates", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    expect(within(dialog).getByLabelText("JSON")).toHaveProperty("checked", true);
    expect(within(dialog).getByLabelText(/provenance/)).toHaveProperty("checked", true);
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, bytes, type] = vi.mocked(download).mock.calls[0]!;
    expect(name).toBe("minimal.v4.json");
    expect(type).toBe("application/json");
    const lifted = liftFile(bytes, name);
    expect(lifted.report.form).toBe("v4");
    expect(validate(lifted.doc, "card").filter((d) => d.severity === "error")).toEqual([]);
    const written = JSON.parse(new TextDecoder().decode(bytes));
    expect(written.data.extensions.ccedit.source.fileName).toBe("minimal.json");
    expect(await within(dialog).findByText("Downloaded minimal.v4.json.")).toBeTruthy();
  });

  test("provenance off leaves no source record", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    await user.click(within(dialog).getByLabelText(/provenance/));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const written = JSON.parse(new TextDecoder().decode(vi.mocked(download).mock.calls[0]![1]));
    expect(written.data.extensions.ccedit?.source).toBeUndefined();
  });

  test("a card that can't be written as PNG is listed as a failure", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText(/Minimal/);
    await user.click(within(dialog).getByLabelText("PNG"));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    const failures = await within(dialog).findByRole("alert", { name: "Export failures" });
    expect(failures.textContent).toMatch(/^Minimal: .*picture/);
    expect(download).not.toHaveBeenCalled();
  });

  test("a lorebook-only selection offers JSON only", async () => {
    const { ws, ids } = await setup([["book.json", BOOK]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    await within(dialog).findByText("Lorebooks are written as JSON only.");
    expect(within(dialog).getByLabelText("JSON")).toHaveProperty("checked", true);
    expect(within(dialog).getByLabelText("PNG")).toHaveProperty("disabled", true);
    expect(within(dialog).getByLabelText("CHARX")).toHaveProperty("disabled", true);
  });

  test("pending judgements warn but don't block; several cards give one zip", async () => {
    const user = userEvent.setup();
    const { ws, ids } = await setup([["tagged.json", TAGGED], ["minimal.json", MINIMAL]]);
    await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    expect((await within(dialog).findByText(/judgements still need review/)).textContent).toContain("Tagged");
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    expect(vi.mocked(download).mock.calls[0]!.slice(0, 1)).toEqual(["ccedit-export.zip"]);
    expect(vi.mocked(download).mock.calls[0]![2]).toBe("application/zip");
  });
});
```

`apps/web/test/BackupMenu.test.tsx`:
```tsx
import { beforeEach, describe, expect, test, vi } from "vitest";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { BackupMenu } from "../src/backup/BackupMenu.tsx";
import { download } from "../src/download.ts";
import { importCard, openWorkspace, renderWithWorkspace } from "./helpers.tsx";

vi.mock(import("../src/download.ts"), async (importOriginal) => ({ ...(await importOriginal()), download: vi.fn() }));

beforeEach(() => vi.mocked(download).mockClear());

const MINIMAL = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "Minimal", description: "Plain." } };
const zipFile = (bytes: Uint8Array) => new File([bytes.slice()], "backup.zip", { type: "application/zip" });

describe("BackupMenu", () => {
  test("Back up workspace downloads the backup zip", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    await importCard(ws, MINIMAL, "minimal.json");
    await renderWithWorkspace(ws, <BackupMenu />);
    await user.click(screen.getByRole("button", { name: "Back up workspace" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, , type] = vi.mocked(download).mock.calls[0]!;
    expect(name).toMatch(/^ccedit-backup-\d{4}-\d{2}-\d{2}\.zip$/);
    expect(type).toBe("application/zip");
  });

  test("restore into an empty workspace adds the cards and reports the count", async () => {
    const user = userEvent.setup();
    const source = await openWorkspace();
    await importCard(source, MINIMAL, "minimal.json");
    const backup = await source.backup();
    const ws = await openWorkspace();
    await renderWithWorkspace(ws, <BackupMenu />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Restore…" }).disabled).toBe(false));
    await user.upload(screen.getByLabelText("Backup file to restore"), zipFile(backup.bytes));
    expect(await screen.findByText("Restored 1 card.")).toBeTruthy();
    expect((await ws.summaries()).map((s) => s.name)).toEqual(["Minimal"]);
  });

  test("an id clash asks; Keep both adds a second copy", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    await importCard(ws, MINIMAL, "minimal.json");
    const backup = await ws.backup();
    await renderWithWorkspace(ws, <BackupMenu />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Restore…" }).disabled).toBe(false));
    await user.upload(screen.getByLabelText("Backup file to restore"), zipFile(backup.bytes));
    const dialog = await screen.findByRole("dialog", { name: "This card is already here" });
    expect(dialog.textContent).toContain("Minimal");
    await user.click(within(dialog).getByRole("button", { name: "Keep both" }));
    expect(await screen.findByText("Restored 1 card.")).toBeTruthy();
    expect((await ws.summaries()).map((s) => s.name)).toEqual(["Minimal", "Minimal"]);
  });

  test("an id clash answered Replace keeps one copy", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    const id = await importCard(ws, MINIMAL, "minimal.json");
    const backup = await ws.backup();
    await ws.edit(id, [{ op: "replace", path: "/data/name", value: "Edited" }], "rename");
    await renderWithWorkspace(ws, <BackupMenu />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Restore…" }).disabled).toBe(false));
    await user.upload(screen.getByLabelText("Backup file to restore"), zipFile(backup.bytes));
    const dialog = await screen.findByRole("dialog", { name: "This card is already here" });
    await user.click(within(dialog).getByRole("button", { name: "Replace" }));
    expect(await screen.findByText("Restored 1 card.")).toBeTruthy();
    expect((await ws.summaries()).map((s) => s.name)).toEqual(["Minimal"]);
  });

  test("a refused backup shows the reason", async () => {
    const user = userEvent.setup();
    const ws = await openWorkspace();
    await renderWithWorkspace(ws, <BackupMenu />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Restore…" }).disabled).toBe(false));
    await user.upload(screen.getByLabelText("Backup file to restore"), zipFile(new Uint8Array([1, 2, 3])));
    expect((await screen.findByRole("alert")).textContent).toMatch(/^Restore failed: /);
  });
});
```

- [ ] **Step 2: Run them, expect FAIL**

Run: `pnpm vitest run apps/web/test/ExportDialog.test.tsx apps/web/test/BackupMenu.test.tsx`
Expected: 2 failed files: `Failed to resolve import "../src/export/ExportDialog.tsx"` and `Failed to resolve import "../src/backup/BackupMenu.tsx"`.

- [ ] **Step 3: Implement**

`apps/web/src/export/ExportDialog.tsx`:
```tsx
import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import type { OutputFormat } from "@ccedit/core";
import type { CardId, ExportResult } from "@ccedit/workspace";
import { download } from "../download.ts";
import { mediaType } from "../media-type.ts";
import { useSummaries, useWorkspace } from "../state/WorkspaceContext.tsx";

const FORMATS: { value: OutputFormat; label: string }[] = [
  { value: "json", label: "JSON" },
  { value: "png", label: "PNG" },
  { value: "charx", label: "CHARX" },
];

/** Export the given cards as V4: one card downloads one file, several download one zip. */
export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open: boolean; onOpenChange: (open: boolean) => void }) {
  const workspace = useWorkspace();
  const summaries = useSummaries() ?? [];
  const [format, setFormat] = useState<OutputFormat>("json");
  const [provenance, setProvenance] = useState(true);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ExportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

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
  const pending = chosen.filter((s) => s.pending > 0);
  const withErrors = chosen.filter((s) => s.errors > 0);

  const run = async () => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const r = await workspace.exportV4(ids, { format: effective, provenance });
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
                  onChange={() => setFormat(f.value)}
                />
                {f.label}
              </label>
            ))}
            {lorebookOnly && <p>Lorebooks are written as JSON only.</p>}
            {someLorebooks && <p>Lorebooks in the selection are written as JSON.</p>}
          </fieldset>
          <label>
            <input type="checkbox" checked={provenance} onChange={(e) => setProvenance(e.target.checked)} />
            Record where each card came from (provenance)
          </label>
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

`apps/web/src/backup/BackupMenu.tsx`:
```tsx
import { useRef, useState } from "react";
import { Dialog } from "radix-ui";
import type { CardId, ImportResult } from "@ccedit/workspace";
import { download } from "../download.ts";
import { useLock, useWorkspace } from "../state/WorkspaceContext.tsx";

type Answer = "replace" | "keep-both";
interface Conflict { name: string; answer: (a: Answer) => void }

const count = (n: number) => `${n} ${n === 1 ? "card" : "cards"}`;

/** Back up the whole workspace as a zip download, and restore one (adding cards; an id clash asks per card). */
export function BackupMenu() {
  const workspace = useWorkspace();
  const { readOnly } = useLock();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState<Conflict | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  const backUp = async () => {
    setBusy(true);
    setError(null);
    try {
      const file = await workspace.backup();
      download(file.name, file.bytes, "application/zip");
    } catch (e) {
      setError(`Backup failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  const ask = (_id: CardId, name: string) =>
    new Promise<Answer>((resolve) => setConflict({ name, answer: (a) => { setConflict(null); resolve(a); } }));

  const restore = async (file: File) => {
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await workspace.restore(new Uint8Array(await file.arrayBuffer()), ask));
    } catch (e) {
      setError(`Restore failed: ${(e as Error).message}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="backup-menu">
      <button type="button" onClick={() => void backUp()} disabled={busy}>Back up workspace</button>
      <button type="button" onClick={() => input.current?.click()} disabled={busy || readOnly}>Restore…</button>
      <input
        ref={input}
        type="file"
        accept=".zip,application/zip"
        hidden
        aria-label="Backup file to restore"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void restore(file);
        }}
      />
      {result && (
        <div role="status" className="restore-result">
          <p>Restored {count(result.imported.length)}.</p>
          {result.duplicates.length > 0 && (
            <p>Already in the workspace: {result.duplicates.map((d) => d.fileName).join(", ")}.</p>
          )}
          {result.failed.length > 0 && (
            <ul aria-label="Restore failures">
              {result.failed.map((f, i) => <li key={i}>{f.fileName}: {f.reason}</li>)}
            </ul>
          )}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      <Dialog.Root open={conflict !== null} onOpenChange={(o) => { if (!o) conflict?.answer("keep-both"); }}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>This card is already here</Dialog.Title>
            <Dialog.Description>
              The backup holds “{conflict?.name}”, and a card with the same id is in this workspace. Replace it with
              the backup's copy, or keep both (the restored copy gets a new id)?
            </Dialog.Description>
            <div className="dialog-actions">
              <button type="button" onClick={() => conflict?.answer("replace")}>Replace</button>
              <button type="button" onClick={() => conflict?.answer("keep-both")}>Keep both</button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
```

`apps/web/src/Toolbar.tsx` (replace Task 9's stub with the whole file):
```tsx
import { useState } from "react";
import { BackupMenu } from "./backup/BackupMenu.tsx";
import { ExportDialog } from "./export/ExportDialog.tsx";
import { useSelection } from "./state/WorkspaceContext.tsx";

/** Workspace actions in the header: export the ticked cards (or else the open card), back up, restore. */
export function Toolbar() {
  const { selected, current } = useSelection();
  const ids = selected.length > 0 ? [...selected] : current !== undefined ? [current] : [];
  const [exporting, setExporting] = useState(false);
  return (
    <div className="toolbar" role="group" aria-label="Workspace actions">
      <button type="button" onClick={() => setExporting(true)} disabled={ids.length === 0}>Export…</button>
      <BackupMenu />
      <ExportDialog ids={ids} open={exporting} onOpenChange={setExporting} />
    </div>
  );
}
```

- [ ] **Step 4: Run, expect PASS**

Run: `pnpm vitest run apps/web/test/ExportDialog.test.tsx apps/web/test/BackupMenu.test.tsx && pnpm vitest run --project web && pnpm typecheck`
Expected: `Test Files  2 passed (2)`, `Tests  10 passed (10)`; the whole web project passes (App's own tests still find their header controls); typecheck exits 0.

- [ ] **Step 5: Commit**

```bash
git add apps/web/src/export/ExportDialog.tsx apps/web/src/backup/BackupMenu.tsx apps/web/src/Toolbar.tsx apps/web/test/ExportDialog.test.tsx apps/web/test/BackupMenu.test.tsx
git commit -m "Add the export dialog, backup and restore, and the workspace toolbar"
```


### Task 15: Release checks: Playwright suite, no-write-back and CSP tests, README, final verification

**Goal:** Prove the phase end to end — the Playwright suite in Chromium and Firefox against both builds with the network guard, a test that no file-writing API exists in the sources or bundles, a test of the built pages' CSP — document the web editor, align the spec's file names, and verify everything from a clean install.

**Files:**
- Create: `apps/web/e2e/editor.spec.ts`, `apps/web/test/no-write-back.test.ts`, `apps/web/test/csp.test.ts`
- Modify: `package.json` (root: add the `release-check` script; Task 0's scripts are unchanged)
- Uses (Task 0, unchanged): `playwright.config.ts`, `apps/web/e2e/fixtures.ts`, `apps/web/e2e/net-guard.ts`, `apps/web/csp.ts`
- Modify: `README.md` (intro line, new "Web editor" section, Layout, Later phases)
- Modify: `docs/superpowers/specs/2026-11-22-ccedit-phase2-web-design.md` (§3 layout block and two §3.1 signatures)

Decisions this task makes:
- Fixtures are built inside the test with the core (`readChunks` / `textChunk` / `writeChunks` put a V2 card in a PNG `chara` chunk around a 1×1 PNG), so no binary fixture is committed. The V3 JSON card has `tags: ["nsfw"]`, which gives exactly one judgement, `tags-rating:/data/rating` (`packages/core/src/lift/card.ts`, the `nsfw` branch); its `alternatives[0]` removes the rating, so after Reject the exported JSON has no `rating`.
- One test runs the whole story as `test.step`s, because each step needs the state of the last; Task 0's four projects run it once per browser × build. The test's own context is guarded by the `netViolations` fixture; the backup is restored into a new `browser.newContext()` (storage empty in both browsers, `file://` included), guarded with `guardNetwork(fresh, guardOptions(build))` — the fixture's options.
- Persistence is checked by reading the app's IndexedDB (`ccedit` / `cards`) from the page until the edit is there, then reloading; if the memory banner is showing, the test instead expects the banner again and an empty list after reload.
- The no-write-back and CSP tests run in the `web` Vitest project with `// @vitest-environment node`. The parts that need builds call `ctx.skip("<path> is missing: run `pnpm build:web && pnpm build:offline` first …")` when the build is absent, so a plain `pnpm test` on a clean tree reports them as skipped with that reason; `pnpm release-check` builds first, so there they always run.
- The CSP test asserts what Task 0 emits: it imports `STATIC_CSP` and `OFFLINE_CSP` from `apps/web/csp.ts`, requires each built page's meta to be exactly its policy, checks the policies' meaning (static: effective `connect-src` and `script-src` are `'self'`, its own files; offline: `default-src 'none'` and `connect-src 'none'`), allows no source other than `'self'`, `'none'`, `'unsafe-inline'`, hashes, `blob:` and `data:` (so no remote origin and no `'unsafe-eval'`: the validators are precompiled, §2), and requires the meta to come before the first `<script>` (a meta CSP governs only what follows it).

**Acceptance Criteria:**
- [ ] `pnpm e2e` runs `editor.spec.ts` in `chromium-static`, `chromium-offline`, `firefox-static`, `firefox-offline` (vite preview over http; `ccedit.html` over `file://`): 4 runs, all pass, beside Task 1's 16
- [ ] Each run: imports the PNG, the V3 JSON and the lorebook; rejects the nsfw judgement ("Finish review" goes from disabled to enabled); edits the name, undoes with Ctrl/Cmd+Z and redoes with Ctrl/Cmd+Shift+Z; exports JSON, PNG, CHARX (and the lorebook as JSON), each named `<base>.v4.<ext>` and re-lifted by `liftFile` as V4 with no `validate` error; backs up; reloads and finds the edit (or the memory banner); restores the backup into a fresh context ("Restored 3 cards.")
- [ ] Every page in every run has no request outside its own files (`guardNetwork` violations `[]`), no uncaught error and no CSP violation
- [ ] `no-write-back.test.ts` fails if `showSaveFilePicker`, `createWritable`, `showDirectoryPicker`, `showOpenFilePicker` or `mode: "readwrite"` appears in `apps/web/src`, `packages/workspace/src`, `packages/core/src`, `apps/web/dist` or `apps/web/dist-offline`; IndexedDB's `transaction(..., "readwrite")` does not trip it; a missing build is skipped with the reason
- [ ] `csp.test.ts`: `STATIC_CSP` lets the static folder fetch only `'self'`, `OFFLINE_CSP` lets the offline file fetch nothing, neither names a remote source or `'unsafe-eval'`; `dist/index.html` and `dist-offline/ccedit.html` carry exactly their policy in a meta before any script; a missing build is skipped with the reason
- [ ] `pnpm release-check` runs build, typecheck, build:web, build:offline, test, then the Playwright suite, in that order, building each thing once
- [ ] README has a "Web editor" section (build and open both builds, data stays in the browser, memory mode, backup/restore, never write-back, browser support) and phase 3's list; the spec's §3 names the real core files

**Verify:** Step 5's commands → each as stated there

**Steps:**

- [ ] **Step 1: Write the no-write-back and CSP tests, and watch them bite**

`apps/web/test/no-write-back.test.ts`:
```ts
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

/** The app never asks for write access to a file (Global Constraints): none of these may appear anywhere. */
const FORBIDDEN: { label: string; pattern: RegExp }[] = [
  { label: "showSaveFilePicker", pattern: /showSaveFilePicker/ },
  { label: "createWritable", pattern: /createWritable/ },
  { label: "showDirectoryPicker", pattern: /showDirectoryPicker/ },
  { label: "showOpenFilePicker", pattern: /showOpenFilePicker/ },
  { label: 'mode: "readwrite"', pattern: /mode\s*:\s*["'`]readwrite["'`]/ },
];

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const web = join(repo, "apps", "web");
const SOURCES = [join(web, "src"), join(repo, "packages", "workspace", "src"), join(repo, "packages", "core", "src")];
const BUILDS = [join(web, "dist"), join(web, "dist-offline")];
const MISSING = "run `pnpm build:web && pnpm build:offline` first (the root `release-check` script does)";

function filesUnder(dir: string, extensions: RegExp): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return filesUnder(path, extensions);
    return extensions.test(name) ? [path] : [];
  });
}

function findings(paths: string[]): string[] {
  return paths.flatMap((path) => {
    const text = readFileSync(path, "utf8");
    return FORBIDDEN.filter((f) => f.pattern.test(text)).map((f) => `${relative(repo, path)}: ${f.label}`);
  });
}

describe("no write-back", () => {
  test("the patterns catch each forbidden call and spare IndexedDB transactions", () => {
    const hits = (code: string) => FORBIDDEN.filter((f) => f.pattern.test(code)).map((f) => f.label);
    expect(hits("await window.showSaveFilePicker({})")).toEqual(["showSaveFilePicker"]);
    expect(hits("const w = await handle.createWritable()")).toEqual(["createWritable"]);
    expect(hits("showDirectoryPicker()")).toEqual(["showDirectoryPicker"]);
    expect(hits('showOpenFilePicker({ mode: "readwrite" })')).toEqual(["showOpenFilePicker", 'mode: "readwrite"']);
    expect(hits("h.requestPermission({mode:'readwrite'})")).toEqual(['mode: "readwrite"']);
    expect(hits('db.transaction(["cards"], "readwrite")')).toEqual([]);
  });

  test("the source trees have none", () => {
    const files = SOURCES.flatMap((dir) => filesUnder(dir, /\.(ts|tsx)$/));
    expect(files.length).toBeGreaterThan(20);
    expect(findings(files)).toEqual([]);
  });

  for (const dir of BUILDS) {
    test(`the built bundle ${relative(repo, dir)} has none`, (ctx) => {
      if (!existsSync(dir)) {
        ctx.skip(`${relative(repo, dir)} is missing: ${MISSING}`);
        return;
      }
      const files = filesUnder(dir, /\.(js|mjs|html)$/);
      expect(files.length).toBeGreaterThan(0);
      expect(findings(files)).toEqual([]);
    });
  }
});
```

`apps/web/test/csp.test.ts`:
```ts
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { OFFLINE_CSP, STATIC_CSP } from "../csp.ts";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const web = join(repo, "apps", "web");
const MISSING = "run `pnpm build:web && pnpm build:offline` first (the root `release-check` script does)";

/** Sources a directive may name: the page's own files, inline code and blob:/data: URLs; never a remote origin,
 * never 'unsafe-eval' (the validators are precompiled, §2). */
const ALLOWED = /^('self'|'none'|'unsafe-inline'|'(sha256|sha384|sha512)-[A-Za-z0-9+/=]+'|blob:|data:)$/;

type Policy = Map<string, string[]>;

function parse(content: string): Policy {
  const policy: Policy = new Map();
  for (const part of content.split(";")) {
    const [name, ...sources] = part.trim().split(/\s+/);
    if (name) policy.set(name.toLowerCase(), sources);
  }
  return policy;
}

/** The page's CSP meta: its content and where it starts. */
function metaOf(html: string): { content: string; at: number } | undefined {
  const meta = /<meta\b[^>]*http-equiv=["']Content-Security-Policy["'][^>]*>/i.exec(html);
  if (!meta) return undefined;
  return { content: /\bcontent="([^"]*)"/i.exec(meta[0])?.[1] ?? "", at: meta.index };
}

const effective = (policy: Policy, directive: string) => policy.get(directive) ?? policy.get("default-src");

test("parse and effective fall back to default-src", () => {
  const policy = parse("default-src 'none'; script-src 'self'");
  expect(effective(policy, "connect-src")).toEqual(["'none'"]);
  expect(effective(policy, "script-src")).toEqual(["'self'"]);
});

describe("the policies of apps/web/csp.ts", () => {
  test("the static folder may fetch only its own files", () => {
    const policy = parse(STATIC_CSP);
    expect(effective(policy, "connect-src")).toEqual(["'self'"]);
    expect(effective(policy, "script-src")).toEqual(["'self'"]);
  });
  test("the offline file may fetch nothing", () => {
    const policy = parse(OFFLINE_CSP);
    expect(effective(policy, "connect-src")).toEqual(["'none'"]);
    expect(policy.get("default-src")).toEqual(["'none'"]);
  });
  for (const [name, csp] of [["STATIC_CSP", STATIC_CSP], ["OFFLINE_CSP", OFFLINE_CSP]] as const) {
    test(`${name} names no remote source and no 'unsafe-eval'`, () => {
      for (const [directive, sources] of parse(csp)) {
        for (const source of sources) expect(source, `${directive} ${source}`).toMatch(ALLOWED);
      }
    });
  }
});

describe("the built pages carry their policy", () => {
  const PAGES = [
    { path: join(web, "dist", "index.html"), policy: STATIC_CSP },
    { path: join(web, "dist-offline", "ccedit.html"), policy: OFFLINE_CSP },
  ];
  for (const page of PAGES) {
    test(`${relative(repo, page.path)}`, (ctx) => {
      if (!existsSync(page.path)) {
        ctx.skip(`${relative(repo, page.path)} is missing: ${MISSING}`);
        return;
      }
      const html = readFileSync(page.path, "utf8");
      const meta = metaOf(html);
      expect(meta?.content).toBe(page.policy);
      // A meta CSP governs only what comes after it.
      expect(html.slice(0, meta?.at ?? 0)).not.toMatch(/<script\b/i);
      expect(html).not.toMatch(/<script[^>]+src=["']https?:/i);
    });
  }
});
```

Run: `pnpm build:web && pnpm build:offline && pnpm vitest run apps/web/test/no-write-back.test.ts apps/web/test/csp.test.ts --reporter=verbose`
Expected: `Tests  11 passed (11)` (4 no-write-back, 7 CSP), no `↓` (skipped) line. (These guard properties Tasks 0-14 already have, so they pass at once.)

Then prove each one fails when the property breaks, and undo the change:
```bash
printf '\n// showSaveFilePicker\n' >> apps/web/src/main.tsx
pnpm vitest run apps/web/test/no-write-back.test.ts   # FAIL: expected [ 'apps/web/src/main.tsx: showSaveFilePicker' ] to deeply equal []
git checkout apps/web/src/main.tsx
sed -i.bak "s/script-src 'self'\"/script-src 'self'; connect-src https:\"/" apps/web/dist/index.html
pnpm vitest run apps/web/test/csp.test.ts             # FAIL "apps/web/dist/index.html": Received "…; script-src 'self'; connect-src https:"
mv apps/web/dist/index.html.bak apps/web/dist/index.html
mv apps/web/dist-offline /tmp/ccedit-dist-offline && pnpm vitest run apps/web/test/csp.test.ts apps/web/test/no-write-back.test.ts --reporter=verbose; mv /tmp/ccedit-dist-offline apps/web/dist-offline
```
Expected for the last line: `Tests  9 passed | 2 skipped (11)`, and both skipped lines end with `[apps/web/dist-offline… is missing: run `pnpm build:web && pnpm build:offline` first (the root `release-check` script does)]`.

- [ ] **Step 2: Write the Playwright suite**

It uses Task 0's `fixtures.ts` and `playwright.config.ts` as they are (Playwright accepts downloads by default, so no config change is needed).

`apps/web/e2e/editor.spec.ts`:
```ts
import type { Download, Locator, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { dirname } from "node:path";
import { liftFile, readChunks, textChunk, validate, writeChunks, type JsonObject, type LiftedFile } from "../../../packages/core/src/index.ts";
import { expect, OFFLINE_FILE, STATIC_ORIGIN, test, type Build } from "./fixtures.ts";
import { guardNetwork } from "./net-guard.ts";

/** The same guard the `netViolations` fixture puts on the test's own context, for a context the test opens itself. */
const guardOptions = (build: Build) => (build === "static" ? { origin: STATIC_ORIGIN } : { fileRoot: `${dirname(OFFLINE_FILE)}/` });

// ---- fixtures, built here with the core so nothing binary is committed ----
const json = (value: unknown) => Buffer.from(JSON.stringify(value));
/** A V3 JSON card whose nsfw tag gives exactly one judgement (tags-rating:/data/rating, packages/core/src/lift/card.ts). */
const TAGS = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "E2E Tags", description: "A test card.", first_mes: "Hello.", tags: ["nsfw"] } };
const BOOK = { spec: "lorebook_v3", data: { name: "E2E Book", entries: [{ keys: ["castle"], content: "A castle on a hill.", enabled: true, insertion_order: 0, use_regex: false, extensions: {} }], extensions: {} } };
const V2 = { spec: "chara_card_v2", spec_version: "2.0", data: { name: "E2E PNG", description: "From a PNG.", personality: "", scenario: "", first_mes: "Hi.", mes_example: "", creator_notes: "", system_prompt: "", post_history_instructions: "", alternate_greetings: [], tags: [], creator: "e2e", character_version: "1", extensions: {} } };
/** A valid 1×1 PNG. */
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

/** A V2 card in a PNG `chara` chunk, written with the core's PNG chunk writer. */
function pngCard(): Buffer {
  const chunks = readChunks(new Uint8Array(Buffer.from(PIXEL, "base64")));
  const end = chunks.findIndex((c) => c.type === "IEND");
  chunks.splice(end, 0, textChunk("chara", Buffer.from(JSON.stringify(V2)).toString("base64")));
  return Buffer.from(writeChunks(chunks));
}

const FILES = [
  { name: "e2e-tags.json", mimeType: "application/json", buffer: json(TAGS) },
  { name: "e2e-book.json", mimeType: "application/json", buffer: json(BOOK) },
  { name: "e2e-png.png", mimeType: "image/png", buffer: pngCard() },
];

// ---- helpers ----
/** Uncaught page errors and CSP violations; both must stay empty. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && /Content[- ]Security[- ]Policy/i.test(m.text())) errors.push(`csp: ${m.text()}`);
  });
  return errors;
}

const cardList = (page: Page): Locator => page.getByRole("list", { name: "Cards" });
const actions = (page: Page): Locator => page.getByRole("group", { name: "Workspace actions" });
const memoryBanner = (page: Page): Locator => page.getByText("won't let the editor keep data here", { exact: false });

async function bytesOf(download: Download): Promise<{ name: string; bytes: Uint8Array }> {
  const path = await download.path();
  return { name: download.suggestedFilename(), bytes: new Uint8Array(readFileSync(path)) };
}

/** Lift an exported file again with the core and require a clean V4 document of the expected kind. */
function checkV4(file: { name: string; bytes: Uint8Array }, kind: "card" | "lorebook"): LiftedFile {
  const lifted = liftFile(file.bytes, file.name);
  expect(lifted.kind).toBe(kind);
  expect(lifted.report.form).toBe(kind === "card" ? "v4" : "lorebook-v4");
  expect(validate(lifted.doc, kind).filter((d) => d.severity === "error")).toEqual([]);
  return lifted;
}

async function exportOne(page: Page, cardName: string, format: "JSON" | "PNG" | "CHARX"): Promise<{ name: string; bytes: Uint8Array }> {
  await cardList(page).getByText(cardName, { exact: true }).click();
  await actions(page).getByRole("button", { name: "Export…" }).click();
  const dialog = page.getByRole("dialog", { name: "Export cards" });
  await expect(dialog.getByText(cardName, { exact: false })).toBeVisible();
  await dialog.getByLabel(format, { exact: true }).check();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const file = await bytesOf(await downloaded);
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(dialog).toHaveCount(0);
  return file;
}

/** Every `cards` record in the app's IndexedDB, as text ("" when it can't be read). */
function storedCards(page: Page): Promise<string> {
  return page.evaluate(() => new Promise<string>((resolve) => {
    try {
      const open = indexedDB.open("ccedit");
      open.onerror = () => resolve("");
      open.onsuccess = () => {
        const db = open.result;
        try {
          const all = db.transaction("cards", "readonly").objectStore("cards").getAll();
          all.onsuccess = () => { db.close(); resolve(JSON.stringify(all.result)); };
          all.onerror = () => { db.close(); resolve(""); };
        } catch {
          db.close();
          resolve("");
        }
      };
    } catch {
      resolve("");
    }
  }));
}

// Runs once per project: {chromium,firefox}-{static,offline} (playwright.config.ts). The `netViolations` fixture
// guards this test's own context automatically.
test("import, review, edit and undo, export, back up, reload, restore", async ({ page, browser, appUrl, build }, info) => {
  test.setTimeout(180_000);
  const errors = watchErrors(page);
  await page.goto(appUrl);
  const cards = cardList(page);

  await test.step("import a PNG card, a V3 JSON card and a lorebook", async () => {
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Import", exact: true }).click();
    await (await chooser).setFiles(FILES);
    for (const name of ["E2E Tags", "E2E Book", "E2E PNG"]) await expect(cards.getByText(name, { exact: true })).toBeVisible();
  });

  await test.step("resolve the nsfw judgement with Reject", async () => {
    await cards.getByText("E2E Tags", { exact: true }).click();
    await page.getByRole("tab", { name: "Review" }).click();
    const review = page.getByRole("tabpanel", { name: "Review" });
    await expect(review.getByText("The nsfw tag was read as rating: adult.", { exact: false })).toBeVisible();
    await expect(review.getByRole("button", { name: "Finish review" })).toBeDisabled();
    await review.getByRole("button", { name: "Reject", exact: true }).click();
    await expect(review.getByRole("button", { name: "Finish review" })).toBeEnabled();
  });

  await test.step("edit the name, undo and redo with the keyboard", async () => {
    await page.getByRole("tab", { name: "Character" }).click();
    await page.getByLabel("Name", { exact: true }).fill("E2E Edited");
    await expect(cards.getByText("E2E Edited", { exact: true })).toBeVisible();
    await page.getByRole("tab", { name: "Character" }).focus();
    await page.keyboard.press("ControlOrMeta+z");
    await expect(cards.getByText("E2E Tags", { exact: true })).toBeVisible();
    await page.keyboard.press("ControlOrMeta+Shift+z");
    await expect(cards.getByText("E2E Edited", { exact: true })).toBeVisible();
  });

  await test.step("export JSON, PNG and CHARX and validate each with the core", async () => {
    const asJson = await exportOne(page, "E2E Edited", "JSON");
    expect(asJson.name).toBe("e2e-tags.v4.json");
    const lifted = checkV4(asJson, "card");
    const data = lifted.doc.data as JsonObject;
    expect(data.name).toBe("E2E Edited");
    expect(data.rating).toBeUndefined();
    expect(JSON.parse(Buffer.from(asJson.bytes).toString("utf8")).data.extensions.ccedit.source.fileName).toBe("e2e-tags.json");

    const asPng = await exportOne(page, "E2E PNG", "PNG");
    expect(asPng.name).toBe("e2e-png.v4.png");
    expect(checkV4(asPng, "card").source.container).toBe("png");

    const asCharx = await exportOne(page, "E2E PNG", "CHARX");
    expect(asCharx.name).toBe("e2e-png.v4.charx");
    expect(checkV4(asCharx, "card").source.container).toBe("charx");

    const book = await exportOne(page, "E2E Book", "JSON");
    expect(book.name).toBe("e2e-book.v4.json");
    checkV4(book, "lorebook");
  });

  const backupPath = info.outputPath("backup.zip");
  await test.step("back up the workspace", async () => {
    const downloaded = page.waitForEvent("download");
    await actions(page).getByRole("button", { name: "Back up workspace" }).click();
    const backup = await downloaded;
    expect(backup.suggestedFilename()).toMatch(/^ccedit-backup-\d{4}-\d{2}-\d{2}\.zip$/);
    await backup.saveAs(backupPath);
  });

  await test.step("reload: the edit persisted, or the memory banner says why not", async () => {
    if (await memoryBanner(page).isVisible()) {
      await page.reload();
      await expect(memoryBanner(page)).toBeVisible();
      await expect(cards.getByText("E2E Edited", { exact: true })).toHaveCount(0);
    } else {
      await expect.poll(() => storedCards(page), { timeout: 10_000 }).toContain("E2E Edited");
      await page.reload();
      await expect(cards.getByText("E2E Edited", { exact: true })).toBeVisible();
      await expect(cards.getByText("E2E Book", { exact: true })).toBeVisible();
    }
  });

  await test.step("restore the backup into a fresh browser context", async () => {
    const fresh = await browser.newContext();
    try {
      const freshViolations = await guardNetwork(fresh, guardOptions(build));
      const restored = await fresh.newPage();
      const freshErrors = watchErrors(restored);
      await restored.goto(appUrl);
      await expect(cardList(restored).getByText("E2E Edited", { exact: true })).toHaveCount(0);
      const chooser = restored.waitForEvent("filechooser");
      await actions(restored).getByRole("button", { name: "Restore…" }).click();
      await (await chooser).setFiles(backupPath);
      await expect(restored.getByText("Restored 3 cards.")).toBeVisible();
      for (const name of ["E2E Edited", "E2E Book", "E2E PNG"]) {
        await expect(cardList(restored).getByText(name, { exact: true })).toBeVisible();
      }
      expect(freshViolations).toEqual([]);
      expect(freshErrors).toEqual([]);
    } finally {
      await fresh.close();
    }
  });

  expect(errors).toEqual([]);
});
```

Run: `pnpm build && pnpm e2e` (Task 0's `e2e` builds both web builds first)
Expected: the list reporter shows, beside Task 1's 16 spike runs, these four, all `✓`:
```
[chromium-static] › editor.spec.ts › import, review, edit and undo, export, back up, reload, restore
[chromium-offline] › editor.spec.ts › import, review, edit and undo, export, back up, reload, restore
[firefox-static] › editor.spec.ts › import, review, edit and undo, export, back up, reload, restore
[firefox-offline] › editor.spec.ts › import, review, edit and undo, export, back up, reload, restore
```
and the summary `20 passed` with no `failed` / `flaky`. A failure names its step (`test.step`) — fix the component it points at, not the test, unless an accessible name of Tasks 9-14 (list "Cards", "Import", tabs "Character" / "Review", label "Name", "Reject", "Finish review", group "Workspace actions", "Export…", "Back up workspace", "Restore…") was changed on purpose.

- [ ] **Step 3: Add the release-check script**

Root `package.json`, in `"scripts"`, add after Task 0's `"e2e"` (no existing script changes):
```json
"release-check": "pnpm build && pnpm typecheck && pnpm build:web && pnpm build:offline && pnpm test && playwright test"
```
The web builds come before `pnpm test` so the no-write-back and CSP tests scan real bundles instead of skipping; the
last step is `playwright test` rather than `pnpm e2e` only because `e2e` would build both web builds a second time.

- [ ] **Step 4: README and spec**

`README.md`: replace the line
```
Phase 1 (this repository state) is the core library and the command line.
```
with
```
Phase 1 is the core library and the command line; phase 2 adds a browser editor over the same core (see Web editor).
```

Insert this section immediately before `## Layout`:

````markdown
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
  own files (the offline file may load nothing at all), so even a stray request would be refused by the browser.
- Edits save automatically (a few hundred milliseconds after you stop). Undo and redo (Ctrl/Cmd+Z,
  Ctrl/Cmd+Shift+Z) work per card for the session.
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
  or **Keep both** (the restored copy gets a new id). A backup from a newer version of the editor is refused with a
  message.

### Never write-back

The editor never asks for write access to any file, so it cannot change an imported original. Every export is an
ordinary browser download under a new name: `<name>.v4.<ext>` (a lorebook is always `.v4.json`; an `.apng` becomes
`.v4.png`), and several cards at once download as one `ccedit-export.zip`. **Download original** on the Original tab
gives back the imported bytes unchanged. A test scans the built app and the sources for file-writing browser APIs
(`showSaveFilePicker`, `createWritable`, `showDirectoryPicker`, `showOpenFilePicker`) and fails if any appears.

Only one tab edits at a time: a second tab of the editor opens read-only with a **Take over** button.

### Browsers

Current and previous Chrome/Edge and Firefox, desktop. The Playwright suite runs both browsers against both builds
(`pnpm e2e`, after `pnpm exec playwright install chromium firefox` once). Safari is not
tested, and not blocked.

### Not in the editor yet (phase 3)

V3.1 down-conversion and companion export, reading a decisions file back (writing one works: **Export decisions**
in the Review panel), and the Assets, Scripts, Variables, Locales and Meta & rating tabs.
````

Replace the `## Layout` code block with:
````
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
````

Replace the `## Later phases` section's body with:
```
- **Phase 3, completeness:** V3.1 down-conversion and companion output, `ccedit export`, `--decisions` replay and
  reading a decisions file back in the editor, the remaining editor tabs (Assets, Scripts, Variables, Locales,
  Meta & rating), the full lint set, and the script pattern tester.
```

In `## Maintenance`, replace `Checks: `pnpm build`, `pnpm typecheck`, `pnpm test`.` with:
```
Checks: `pnpm build`, `pnpm typecheck`, `pnpm test`; for the editor, `pnpm release-check` (both web builds and the
Playwright suite too).
```

`docs/superpowers/specs/2026-11-22-ccedit-phase2-web-design.md` §3: replace the code block
```
packages/core        exists; phase 2 adds:
  src/decorators/      DecoratorLine[] parse / serialize with raw-line preservation; the known-decorator table
  src/diff.ts          structural JSON diff (for re-upgrade)
packages/workspace   new; DOM-free and Node-free, same purity rules and purity test as core
apps/web             new; React UI, Vite config for both builds, Playwright tests
```
with
```
packages/core        exists; phase 2 adds:
  src/decorator-table.ts   the known-decorator table of V4 §9.3 (argument shapes, values, order rule)
  src/decorator-run.ts     DecoratorLine[] parse / serialize with raw-line preservation (parseRun, serializeRun)
  src/diff.ts              structural JSON diff and takeDiff (for re-upgrade)
  src/names.ts             output file names <base>.v4.<ext>, shared with the CLI
  src/validate/validators.generated.ts   Ajv validators precompiled at build time
packages/workspace   new; DOM-free and Node-free, same purity rules and purity test as core
apps/web             new; React UI, Vite configs for both builds (dist/, dist-offline/ccedit.html), Playwright tests
```
and in §3.1 replace `` `serializeRun(lines, body)` `` with `` `serializeRun({ lines, body })` ``, and
`` `takeDiff(entry) → Patch` gives `` with `` `takeDiff(a, entry) → PatchOp[]` gives `` (the signatures Tasks 2-3 implement).

- [ ] **Step 5: Final verification from a clean install**

Run, from the repository root:
```bash
rm -rf node_modules packages/*/node_modules apps/*/node_modules packages/*/dist packages/*/tsconfig.tsbuildinfo apps/web/dist apps/web/dist-offline test-results
pnpm install --frozen-lockfile
pnpm exec playwright install chromium firefox
pnpm build;          echo "build exit $?"
pnpm typecheck;      echo "typecheck exit $?"
pnpm build:web;      echo "build:web exit $?"
pnpm build:offline;  echo "build:offline exit $?"
ls apps/web/dist/index.html apps/web/dist-offline
pnpm test;           echo "test exit $?"
pnpm vitest run apps/web/test/no-write-back.test.ts apps/web/test/csp.test.ts --reporter=verbose | grep -c '↓'
pnpm e2e;            echo "e2e exit $?"
grep -rlE 'showSaveFilePicker|createWritable|showDirectoryPicker|showOpenFilePicker' apps/web/dist apps/web/dist-offline; echo "grep exit $?"
git status --porcelain fixtures
```
Expected:
- `pnpm install` completes with no peer-dependency warnings; Playwright downloads (or finds) Chromium and Firefox.
- `build exit 0`, `typecheck exit 0` (no tsc output).
- `build:web exit 0` (vite lists `dist/index.html` and `dist/assets/index-<hash>.js`); `build:offline exit 0` (vite lists one HTML file, renamed to `dist-offline/ccedit.html`); `ls` prints `apps/web/dist/index.html` and `ccedit.html`.
- `pnpm test`: every file passes — the core, cli, workspace and web projects — with `0` failed; `test exit 0`.
- The `grep -c '↓'` prints `0`: with both builds present nothing is skipped.
- `pnpm e2e`: `20 passed` — Task 1's 16 and the four `editor.spec.ts` runs of Step 2; `e2e exit 0`.
- `grep exit 1` (no file matched) and `git status --porcelain fixtures` prints nothing.
- Finally `pnpm release-check` exits 0 (the same sequence in one command).

- [ ] **Step 6: Commit**

```bash
git add apps/web/e2e/editor.spec.ts apps/web/test/no-write-back.test.ts apps/web/test/csp.test.ts package.json README.md docs/superpowers/specs/2026-11-22-ccedit-phase2-web-design.md
git commit -m "Add the Playwright release suite, no-write-back and CSP checks, and document the web editor"
```

---

## Appendix: what the plan writers ran

### Tasks 0-4

- **What I ran.** All five tasks were carried out in a scratch copy of the repo (`S/plan2/try-t04/`, its own git, pnpm store reused), and every code block above is that copy's file, put into this plan by a script (no retyping). Results: `pnpm install` (no warnings), `pnpm build`, `pnpm typecheck` (core, cli, workspace, web src/test/e2e/configs) exit 0; `pnpm test` 33 files / 543 tests pass across the three projects; `pnpm build:web` + `pnpm build:offline` (offline `ccedit.html` 301 kB with the validators, no `new Function` in it); `pnpm exec playwright test` 16 passed (Chromium 1.65 build and Firefox 159, both builds); `node tools/vendor-schemas.mjs --chatbot ../chatbot` twice → `git diff --exit-code` clean; `ccedit validate` from `dist` works with the generated validators. The FAIL steps' messages were not each re-run; they follow from the missing modules.
- **Fixed while trying:** a first CSP plugin put the meta before `<meta charset>` (now a placeholder in index.html, replaced in place); renaming the offline page in `generateBundle` ran before singlefile and left the JS un-inlined (now a `closeBundle` rename); `outputName` first diverged from Node's `extname` for names like `..a` (the property test caught it).
- **Risks.** `fake-indexeddb` 6.2.8 was published on the cutoff day (FINDINGS); 6.2.7 is the fallback. The `webServer` uses port 4173 with `reuseExistingServer` outside CI: a stale `vite preview` of an old build would be reused locally, which is why `pnpm e2e` rebuilds first but cannot restart a server already running. The offline CSP uses `script-src 'unsafe-inline'` (singlefile inlines the module script); network stays blocked by `default-src 'none'` and `connect-src 'none'`, and the Task 1 CSP test proves the block in both browsers and both builds.
- **Cross-task:** see CONTRACT ISSUES 1, 3 and 5; Task 7's `takeReupgrade` must apply `takeDiff` sequentially, and Task 12 should edit content through `bodyText`/`withBodyText`/`withLines`/`editLine`.

### Tasks 5-8

**What I ran.** Every file in Tasks 5–8 was written and run in a scratch copy, `S/plan2/try-ws5-8/` (Tasks 0–4's core and workspace scaffold copied in from `S/plan2/try-t04`; the webprobe's pinned toolchain via symlinks: TypeScript 7.0.2, Vitest 5.1.1, fast-check 4.11.0, idb 8.0.4, fake-indexeddb 6.2.8, fflate 0.8.3, @noble/hashes 2.4.0; repo `tsconfig.base.json` flags). The code blocks above are generated from those files, not retyped. Each task's state was rebuilt alone and checked (`S/plan2/try-ws5-8/stage5|6|7`, and the full tree for 8):

| state | `vitest run` (workspace project, incl. Task 0's purity test) | `tsc -b core workspace` and `tsc -p workspace/tsconfig.test.json` |
|---|---|---|
| after Task 5 | 48 passed | exit 0 |
| after Task 6 | 93 passed | exit 0 |
| after Task 7 | 112 passed | exit 0 |
| after Task 8 | 148 passed (incl. the two fast-check properties, 60 and 25 runs) | exit 0 |

**Risks.**
- The scratch run used the Tasks 0–4 writer's real code from `S/plan2/try-t04` (core `src`/`test` with `diff`, `takeDiff`, `outputName`; the workspace `package.json` scaffold, `tsconfig.json`, `tsconfig.test.json`, `test/setup.ts`, `test/purity.test.ts`) and Task 0's `workspace` Vitest project (setup file loading `fake-indexeddb/auto`). Typecheck was `tsc -b packages/core packages/workspace` plus `tsc -p packages/workspace/tsconfig.test.json`, as in Task 0's `pnpm typecheck`.
- `takeReupgrade` takes a SUBSET of a diff in diff order. That is exact for object keys and for changed or removed array items. If the user skips an earlier removal in the same array, a later added item's index can be off by the skipped count; core `takeDiff` then appends it. The UI should call `reupgrade()` again after each take (core's own advice).
- `IdbStore` closes its connection on `versionchange` (idb `blocking`), so an old tab never blocks a newer version's upgrade; the old tab's later writes fail with `StoreClosedError` and show as a failed save.
- fake-indexeddb throws `DataCloneError` synchronously from `put()` for an uncloneable value, as browsers do; the atomicity test relies on that to fail `putCard` after two of its three stores were written.
- `editDecision` writes to the path of `alternatives[0]`'s single op when there is one, because core's SillyTavern entry judgement has `path` = the entry but `before`/`after` = its content (a value set at `change.path` would replace the whole entry). The review UI (Task 13 or wherever) should edit the same thing: `editPath(change)` is exported for it.

### Tasks 9-12

- **What I ran.** `S/plan2/try-web912b/` is Task 0's tree from `S/plan2/try-t04` (real core with Tasks 2-4) plus the real `packages/workspace/src` from `S/plan2/try-ws5-8` (Tasks 5-8), with every web file of these four tasks exactly as above (this document is generated from those files). There: `vitest run --project web` 67/67 passed, `tsc -p apps/web/tsconfig.json` and `tsc -p apps/web/tsconfig.test.json` clean. I also rebuilt the web app as it stands after each task (`S/plan2/stageb1..3`, same packages): after Task 9 14/14, after Task 10 31/31, after Task 11 50/50, each with a clean `tsc`. The lock tests use the real `EditorLock` over real `BroadcastChannel`s; the review/problems tests use the real lift, `accept` / `reject` / `editDecision` / `finishReview` / `decisionsFile` and core `quickFix`.
- **Alignment taken from the other writers:** WorkspaceProvider `{ workspace, lock: EditorLock | null, children, initialSelection? }`; `useSelection()` has `selected` / `current`; `CodeField` reports every change (debounce in `useBuffered` / `BufferedCodeField`); `<Toolbar />` (stub file) as the header's last child; e2e accessible names; `lock.stop()` on pagehide; `binaries` / `usage` / `saveState` / `readOnly` / `editPath` / `beforeHandOver` from the workspace; `bodyText` / `withBodyText` / `withLines` / `editLine` / `argProblem` / `FORCING_ORDER` / `PLACEMENT_ORDER` / `REPEATABLE` / `EXCLUSIVE_PAIRS` / `freshEntryId` from core. `download.ts` is created in Task 9, not Task 12 (agreed: Task 9 needs it).
- **jsdom specifics in the tests:** `helpers.tsx` defines `HTMLElement.prototype.clientHeight/clientWidth` (the virtualiser reads `clientHeight`; jsdom has no layout); CodeMirror text is changed with `view.dispatch` (user-event does not drive contenteditable in jsdom); download tests stub `URL.createObjectURL` and `HTMLAnchorElement.prototype.click`; the narrow-layout test stubs `window.matchMedia`; the newer-database test uses a `MemoryStore` subclass with `readOnly = true`. The helpers' `afterEach` runs RTL `cleanup()` before closing test channels, so providers stop their locks first.
- **Decisions file name** is `<base>.decisions.json` (the spec gives no name; base = the original file name without its last extension).
- **Not covered by component tests** (left to Task 15's Playwright run): real drag-and-drop between files from the OS, `pagehide` across a real reload, the 900 px breakpoint in a real browser, and `navigator.storage.persist()`.

### Tasks 13-15

**What was run.** I assembled `S/plan2/try-t13-15d/` and did not touch the repo. It is a copy of `try-web912b` (the
final Tasks 9-12 tree: Task 0 setup, real core and workspace identical to `try-ws5-8`, Tasks 9-12 with the Toolbar
stub) plus every Task 13-15 file in this section, verbatim.

Results:
- `vitest run --project web`: 18 files, 108 passed with both builds present (104 passed + 4 skipped before
  building). That is Tasks 9-12's 67, plus Task 13's 20, Task 14's 10 and Task 15's 11.
- `pnpm typecheck`: exit 0.
- `pnpm build:web` and `pnpm build:offline`: exit 0.
- `playwright test`: **20 passed**. That is Task 1's 16 plus `editor.spec.ts` in all four projects
  (chromium/firefox × static/offline), with the automatic network guard and no page or CSP errors.

**Risks:**
- `release-check` ends in `playwright test`, not `pnpm e2e`, to avoid building twice.
- The CSP test pins each built page to `csp.ts`'s exact policy string.
