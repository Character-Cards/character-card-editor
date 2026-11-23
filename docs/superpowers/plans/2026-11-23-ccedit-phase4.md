# Character Card Editor — Phase 4 (Authoring, Hardening and Distribution) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers-extended-cc:subagent-driven-development (recommended) or superpowers-extended-cc:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let the web editor create blank cards and lorebooks and extract a card's lorebook; close every minor deferred in phase 3 and add decisions-file import to the web editor; make the static web build an installable offline PWA and the CLI a publishable npm package.

**Architecture:** Core gains `blankCard` / `blankLorebook`, provenance for authored documents and output base names from a card's name, plus the phase 3 core fix-ups. The workspace gains a record `origin` with an optional original (backup format 2), `createBlank`, `extractLorebook`, a workspace-wide history budget, the phase 3 concurrency fix-ups and `applyDecisionsFile`. The web app gains a New menu, Extract, original-only controls hidden for authored records, PNG export gated on a main picture, Apply decisions file, the phase 3 editor fix-ups, and (static build only) a manifest, icons, a hand-written service worker with a build-generated precache list and an update banner. The CLI is bundled by esbuild into one dependency-free file with a pack smoke test.

**Tech Stack:** unchanged from phase 3 (Node 26, TypeScript 7.0.2, pnpm 10.33.0, Vitest 5.1.1, fast-check 4.11.0, React 19.3.1, Vite 8.3.6, vite-plugin-singlefile 2.3.4, CodeMirror 6, radix-ui 1.8.1, idb 8.0.4, fake-indexeddb, Testing Library, jsdom 31.0.0, @playwright/test 1.65.0). New dev dependency: esbuild (exact pin, Task 6). No new runtime dependency.

**Spec:** `docs/superpowers/specs/2026-11-23-ccedit-phase4-design.md` ("§" below). It builds on `2026-11-22-character-card-editor-design.md` ("main §"), `2026-11-22-ccedit-phase2-web-design.md` ("phase 2 §") and `2026-11-23-ccedit-phase3-design.md` ("phase 3 §"). Card format: `../chatbot/docs/reference/character-card-spec-v3/SPEC_V4.md` ("V4 §").

## Global Constraints

- **Originals are never overwritten.** Web: no write-back API (`showSaveFilePicker`, `createWritable`, `showDirectoryPicker`, read-write `showOpenFilePicker`); files leave only through `apps/web/src/download.ts`; `OriginalRecord.bytes` written once at import, never changed. CLI: never writes, replaces, renames or deletes an input; the whole guard in `packages/cli/src/safety.ts` applies; `--force` replaces only an earlier output whose provenance `fileName` matches the input. Tests enforce both (existing no-write-back test; `cliKeeping` in every CLI test; the pack smoke test checks the input's sha256 and mtime).
- **Nothing lost silently.** A value an output can't carry is a recorded `Change`. One failing card never stops the others.
- **No network.** `STATIC_CSP` and `OFFLINE_CSP` are unchanged (§4.1). The service worker fetches only the app's own same-origin files on its precache list and never caches anything else. Every Playwright test runs under the network guard.
- **One editing tab** and every phase 2 editing rule: buffered fields register flush AND discard with the flush registry; structural edits `await flush()` then build ops from the fresh card; every control disabled when `useLock().readOnly`; failures shown through `panels/useRun.ts`; card-editing fields sit inside an element with `data-path="<pointer>"`. Read-only tests assert inside `waitFor` (the provider starts read-only until the lock is acquired).
- **Per-card queue.** Every workspace operation that changes a stored record (edit, undo, redo, reset, restore Replace, remove, asset ops, create, extract, apply decisions) runs through `#exclusive` (or creates a new id no other op can address yet). Lock waits are bounded by `LOCK_WAIT_MS` (30 s) and throw `LockWaitError`.
- **`__proto__` safety.** Input-keyed assignments in core use `own()` (defineProperty), as phase 3 established.
- **Purity.** `packages/core/src` and `packages/workspace/src`: no `node:`, `process`, `Buffer`, `document`, `window`, `localStorage` (purity tests). Workers and the service worker live in `apps/web`.
- **Tooling:** ESM, TypeScript 7.0.2 with the repo's strict flags, `.ts`/`.tsx` relative imports, exact dependency pins. Every web task runs `CI=1` Playwright on all four projects (Chromium/Firefox × static/offline) before it reports done.
- **Commits** are the user's own: no `Co-Authored-By`, no generated-by footer, no session links.

**User decisions (already made):**
- Phase 4 scope: authoring + hardening + distribution. Bulk editing across cards is out.
- "New" means a blank card / blank lorebook and extracting a card's lorebook. Duplicating a card is out.
- A card without a main picture can't be exported as PNG (no generated placeholder); CHARX and JSON stay available. This also applies to an imported JSON card without a picture.
- Both a PWA (static build only) and an npm-ready CLI. Bundle core into the CLI; publish one package.
- Package name stays `@ccedit/cli` (published with `--access public`); licence GPL-3.0-or-later. `npm publish` is the user's own step; nothing in the repo publishes.
- Hand-written service worker (no vite-plugin-pwa / Workbox); records without an original are modelled with `origin`, not a synthesized original.

---

## Tasks and owners

| Task | Name | Writer |
|---|---|---|
| 0 | Licence files and package metadata | dist |
| 1 | Core: blank documents, authored provenance, base names; phase 3 core fix-ups (§3.3, §3.4.2-3) | core |
| 2 | Workspace: record `origin`, optional original, backup format 2, `createBlank`, `extractLorebook`, authored export | ws |
| 3 | Workspace hardening (§3.1, §3.4.6) and `applyDecisionsFile` | ws |
| 4 | Web: New menu, Extract, original-only controls hidden, PNG gated on a main picture | web |
| 5 | Web: editor fix-ups (§3.2, §3.4.5 comments) and Apply decisions file (§3.5) | web |
| 6 | CLI: esbuild bundle, package, `--version`, pack smoke test, decisions-input hint (§5, §3.4.1) | dist |
| 7 | PWA: manifest, icons, service worker, precache plugin, registration, update banner, Install (§4) | dist |
| 8 | Playwright additions, brittle locators (§3.4.4), README, main §13, final verification | web |

## Shared interfaces (binding)

```ts
// packages/core/src/blank.ts (Task 1) — exported from @ccedit/core
/** The smallest V4 card that passes schema validation: required strings "", creation_date and
 * modification_date = `now` as unix seconds (V4 §), a fresh id wherever V4 requires one. */
export function blankCard(now?: Date, newId?: () => string): JsonObject;
export function blankLorebook(now?: Date, newId?: () => string): JsonObject;

// packages/core/src/write/write.ts (Task 1) — Provenance becomes a union; provenanceOf unchanged for imported cards
export type Provenance =
  | { sha256: string; fileName: string; form: SourceForm; converter: string }
  | { origin: "new" | "extracted"; form: SourceForm; converter: string };
export function authoredProvenance(origin: "new" | "extracted", form: SourceForm): Provenance;
// CLI readers of provenance (safety.ts isEarlierOutput) treat a missing fileName as "matches no input".

// packages/core/src/names.ts (Task 1)
/** An output base from a card's name: letters and digits (any script) kept; every other run of characters becomes
 * one "-"; leading/trailing "-" trimmed; cut to 80 characters; "" becomes "untitled". Never contains "." or "/". */
export function baseNameFor(name: string): string;
// Workspace export of an authored record: outputName(baseNameFor(cardName), kind, format, target).

// packages/workspace/src/types.ts (Task 2)
export type Origin = "imported" | "new" | "extracted";
export interface CardSummary { /* existing fields */ origin?: Origin }   // absent reads as "imported"
export interface CardRecord {
  /* existing fields */
  origin?: Origin;                                   // absent reads as "imported"
  extractedFrom?: { id: CardId; name: string };      // origin "extracted" only; display only
}
export interface StoredCard { record: CardRecord; original?: OriginalRecord; binaries: Binaries }
export function originOf(r: { origin?: Origin }): Origin;   // r.origin ?? "imported"
// SourceForm in the summary: "v4" for a new/extracted card, "lorebook-v4" for a lorebook.

// packages/workspace/src/backup.ts (Task 2)
export const BACKUP_FORMAT = 2;   // format 1 still restores (records read as "imported"); newer formats refused as today

// packages/workspace/src/workspace.ts (Tasks 2, 3)
createBlank(kind: "card" | "lorebook"): Promise<CardId>;                  // Task 2
extractLorebook(id: CardId): Promise<CardId>;                             // Task 2; throws ExtractError("no-book" | "no-entries")
// original(id) / downloadOriginal / reset / reupgrade on an authored record: throw NoOriginalError (Task 2)
applyDecisionsFile(ids: CardId[], bytes: Uint8Array): Promise<DecisionsApplied>;   // Task 3
export interface DecisionsApplied { applied: number; total: number; cards: number; unmatched: number }
// - parses with core parseDecisionsFile; a malformed/other-version file throws DecisionsFileError(reason) before any change
// - only pending judgements are touched; each changed card gets ONE undo step; authored ids are skipped
// - total = number of decisions in the file; applied = decisions that landed at least once; unmatched = total - applied
export class CardReloadedError extends Error {}   // Task 3: a commit queued before its card was reloaded
// message: "This card was reloaded; your last change wasn't applied."

// apps/web (Task 4) — no new cross-task interface beyond:
//   summary.hasImage === false  → ExportDialog disables PNG with "Add a main picture in Assets to export as PNG"
//   originOf(summary) !== "imported" → Original tab, Download original, Reset, Re-upgrade, Review panel hidden

// apps/web (Task 7)
//   apps/web/public/manifest.webmanifest, apps/web/public/icons/{icon.svg,icon-192.png,icon-512.png,icon-512-maskable.png}
//   apps/web/src/sw/sw.ts (built to dist/sw.js), apps/web/precache.ts (Vite plugin: writes the precache list + version hash)
//   apps/web/src/sw/register.ts: registerServiceWorker(onUpdate: (activate: () => void) => void): void
//   The update banner's Reload uses the existing flush registry and workspace.settled() before activate().
```

## Cross-task agreements (binding)

- Task 2 may stub Task 1's `blankCard`, `blankLorebook`, `authoredProvenance` and `baseNameFor` with the exact signatures above while writing; the final plan text uses the real ones.
- Task 4 and Task 5 build on Tasks 2 and 3's workspace API exactly as declared above.
- Task 6 changes `ccedit --version` to print the CLI package version and adds a test that it equals `CORE_VERSION`; Task 0 sets every package to version `0.1.0` and adds `"license": "GPL-3.0-or-later"`.
- Task 8 owns README edits for every task (CLI install/Releasing, New/Extract, Apply decisions file, Install/offline) and removes "Not in the editor"; earlier tasks leave the README alone.

## Contract additions from Tasks 1-3 (accepted)

- Task 1: `blankCard()` has `spec: "chara_card_v4"`, `blankLorebook()` has `spec: "lorebook_v4"`; both validate with no
  errors. `newId` is never called (V4 requires ids only on entries). `authoredProvenance` returns exactly
  `{ origin, form, converter: CORE_VERSION }`. CLI `isEarlierOutput` treats a provenance without `fileName` as matching
  no input, also when no source is passed.
- Task 2: `NoOriginalError` and `ExtractError` (`.reason`: `"no-book" | "no-entries"`) extend `WorkspaceError`; also thrown
  by `takeReupgrade`. `createBlank` / `extractLorebook` emit `listChanged` and check `#mayWrite`. Imports keep no
  `origin` field. Book with no name → "‹card name› lorebook"; card with no name → "Lorebook". `authoredForm(kind)` in
  types.ts.
- Task 3: `WorkspaceOptions.historyBytes` and a `historyBytes` getter; `Workspace.reloads` (a counter) and
  `edit(id, ops, label, { since })` — the web reads `since = workspace.reloads` synchronously when it queues a commit,
  and a commit queued before a reload rejects with `CardReloadedError`. An edit or decision while reset / restore
  Replace writes that card rejects with `WorkspaceError` "This card is being reset or restored; your change wasn't
  applied. Try again." Bad decisions files throw core's `DecisionsFileError` (message = the bare reason).
  `applyDecisionsFile` skips authored and unknown ids itself.

## Contract additions from Tasks 0, 6, 7 (accepted)

- Task 7: `Workspace` has no `settled()`. The update banner's Reload runs: flush registry → `useLock().settled()` →
  `workspace.flush()` → refuse with a message if `workspace.unsaved()` is non-empty → activate the waiting worker.
  No new workspace API.
- Task 6: esbuild pinned at `0.28.0` (installs offline with its platform binary); Vite's optional esbuild peer resolves
  to it, so lockfile snapshot keys change (web build output unchanged). The bundle ends with the fflate and
  @noble/hashes MIT notices. `CLI_VERSION` is the CLI's version constant; version bump points are core `version.ts`,
  `CLI_VERSION` and every package.json.
- Task 7: Playwright's Firefox bypasses the service worker when `context.route` is active, so `pwa.spec.ts` opens its
  own contexts and, on Firefox only, `net-guard.ts` runs with `block: false` (requests recorded; any violation still
  fails the test). Every other spec keeps the blocking guard. Icon PNGs are binary: the executor generates them with
  `pnpm icons` (Playwright's Chromium renders the committed SVG) and commits them.
- Task 0: the GPL-3.0 text is copied from `/usr/share/licenses/coreutils-common/COPYING` (or fetched from gnu.org) and
  pinned by sha256 in a test.
