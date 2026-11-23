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

---

### Task 0: Licence files and package metadata

**Goal:** The full GPL-3.0 text ships at the repository root and in `packages/cli/`, and every package.json says `"license": "GPL-3.0-or-later"` (§5.3), pinned by a test.

**Files:**
- Create: `LICENSE`, `packages/cli/LICENSE` (the canonical GPL-3.0 text, byte for byte)
- Modify: `package.json`, `packages/core/package.json`, `packages/workspace/package.json`, `packages/cli/package.json`, `apps/web/package.json` (one `"license"` line each)
- Test: `packages/cli/test/licence.test.ts`

**Acceptance Criteria:**
- [ ] `LICENSE` and `packages/cli/LICENSE` both have sha256 `3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986` (https://www.gnu.org/licenses/gpl-3.0.txt, 35149 bytes).
- [ ] All five package.json files (root, core, workspace, cli, web) have `"license": "GPL-3.0-or-later"`; every package except the private root has `"version": "0.1.0"` (already true on master).
- [ ] `pnpm install --frozen-lockfile` still succeeds (the lockfile doesn't record licences).

**Verify:** `pnpm vitest run packages/cli/test/licence.test.ts && pnpm typecheck && pnpm test` → licence test 2 passed; typecheck exits 0; full suite 1285 passed, 6 skipped (the skips are the build-output checks when `apps/web/dist*` aren't built)

**Steps:**

- [ ] **Step 1: Write the failing test**

`packages/cli/test/licence.test.ts`:
```ts
import { createHash } from "node:crypto";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { expect, test } from "vitest";

const root = join(import.meta.dirname, "../../..");
/** sha256 of https://www.gnu.org/licenses/gpl-3.0.txt (35149 bytes). */
const GPL3_SHA256 = "3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986";

async function manifests(): Promise<string[]> {
  const found = [join(root, "package.json")];
  for (const dir of ["packages", "apps"]) {
    for (const name of (await readdir(join(root, dir))).sort()) found.push(join(root, dir, name, "package.json"));
  }
  return found;
}

test("every package.json is GPL-3.0-or-later, version 0.1.0 for the packages", async () => {
  const files = await manifests();
  expect(files.length).toBe(5);
  for (const file of files) {
    const pkg = JSON.parse(await readFile(file, "utf8")) as { name: string; version?: string; license?: string };
    expect({ file, license: pkg.license }).toEqual({ file, license: "GPL-3.0-or-later" });
    if (pkg.name !== "ccedit-workspace") expect({ file, version: pkg.version }).toEqual({ file, version: "0.1.0" });
  }
});

test("LICENSE at the root and in packages/cli is the full GPL-3.0 text", async () => {
  for (const file of [join(root, "LICENSE"), join(root, "packages/cli/LICENSE")]) {
    const bytes = await readFile(file);
    expect({ file, sha256: createHash("sha256").update(bytes).digest("hex") }).toEqual({ file, sha256: GPL3_SHA256 });
  }
});
```

- [ ] **Step 2: Run it and see it fail**

Run: `pnpm vitest run packages/cli/test/licence.test.ts`
Expected: 2 failed — `"license": undefined` for `package.json` (expected `"GPL-3.0-or-later"`), and `ENOENT: no such file or directory, open '…/LICENSE'`.

- [ ] **Step 3: Add the licence text**

The canonical text is the plain-text GPL-3.0 from the FSF. Fedora ships it byte-identical in several packages; use one of those, or fetch it, and check the hash either way:

```sh
cp /usr/share/licenses/coreutils-common/COPYING LICENSE \
  || curl -fsSL https://www.gnu.org/licenses/gpl-3.0.txt -o LICENSE
sha256sum LICENSE   # must print 3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986
cp LICENSE packages/cli/LICENSE
```

(Other byte-identical copies on this machine: `/usr/share/licenses/findutils/COPYING`, `/usr/share/licenses/device-mapper-persistent-data/COPYING`. Any file with that sha256 is the right one; one with another hash — an older revision with `http://` links, or a reflowed copy — is not.)

- [ ] **Step 4: Add the licence field to every package.json**

In `package.json` (root) replace:
```json
  "private": true,
  "type": "module",
```
with:
```json
  "private": true,
  "license": "GPL-3.0-or-later",
  "type": "module",
```

In each of `packages/core/package.json`, `packages/workspace/package.json`, `packages/cli/package.json` and `apps/web/package.json` replace:
```json
  "version": "0.1.0",
```
with:
```json
  "version": "0.1.0",
  "license": "GPL-3.0-or-later",
```

(Task 6 rewrites `packages/cli/package.json` whole; it keeps this line.)

- [ ] **Step 5: Run it green, then the gates**

Run: `pnpm install --frozen-lockfile && pnpm vitest run packages/cli/test/licence.test.ts && pnpm typecheck && pnpm test`
Expected: install succeeds; 2 passed; typecheck exits 0; full suite passes (1285 passed, 6 skipped at master + this task).

- [ ] **Step 6: Commit**

```sh
git add LICENSE packages/cli/LICENSE package.json packages/core/package.json packages/workspace/package.json packages/cli/package.json apps/web/package.json packages/cli/test/licence.test.ts
git commit -m "Licence: GPL-3.0-or-later text at the root and in packages/cli; license field in every package.json"
```

---


### Task 1: Core: blank documents, authored provenance, base names; phase 3 core fix-ups

**Goal:** Core can make a blank V4 card and lorebook, record provenance for a document made in the editor, and name an output after a card's name; the six §3.3 core fix-ups land, each with a test that fails before it; the V3.1 round-trip property also draws from mutations of the golden corpus, and bad-value lint tests assert `specRef` (§3.4 items 2-3). Two rulings apply. Where a translation's blank line is load-bearing (the text after the run starts with `@@`), the quick fix is not offered and the warning stays: nothing lost wins over §3.3.3's wording. The CLI's `isEarlierOutput` treats a provenance without a string `fileName` as no input's output even when no source is passed (an accepted tightening; real CLI targets always pass one).

**Files:**
- Create: `packages/core/src/blank.ts`, `packages/core/test/blank.test.ts`
- Modify: `packages/core/src/index.ts`, `packages/core/src/names.ts`, `packages/core/src/write/write.ts`, `packages/cli/src/safety.ts`, `packages/core/src/validate/rules/decorator-unescaped-comma.ts`, `packages/core/src/validate/rules/decorator-in-translation.ts`, `packages/core/src/validate/rules/unresolved-judgement.ts`, `packages/core/src/lift/kept-v4.ts`, `packages/core/src/lift/pov.ts`
- Test: `packages/core/test/blank.test.ts`, `packages/core/test/names.test.ts`, `packages/core/test/write.test.ts`, `packages/cli/test/safety.test.ts`, `packages/cli/test/convert-guard.test.ts`, `packages/core/test/lint-decorators.test.ts`, `packages/core/test/lint-content.test.ts`, `packages/core/test/kept-v4.test.ts`, `packages/core/test/pov.test.ts`, `packages/core/test/roundtrip-v31.test.ts`

**Acceptance Criteria:**
- [ ] `blankCard()` and `blankLorebook()` (exported from `@ccedit/core`) give documents for which core `validate` returns no diagnostics at all; the card's `creation_date` and `modification_date` are `now` in whole unix seconds (V4 §5.1); the lorebook has no entries and no dates
- [ ] `Provenance` is the union of the plan head; `authoredProvenance("new", "v4")` is `{ origin: "new", form: "v4", converter: CORE_VERSION }` with no `sha256`/`fileName`; `provenanceOf` is unchanged
- [ ] `baseNameFor` keeps letters (with combining marks) and digits of any script, turns every other run into one `-`, trims `-`, cuts to 80 code points, gives `untitled` for an empty result, and never contains `.`, `/` or `\`
- [ ] CLI (ruling: accepted tightening): `isEarlierOutput` returns false for a card whose provenance has no string `fileName`, with or without a `source` to match, so `upgrade --force` reports "not an earlier ccedit output of plain.json; not replaced" and leaves such a file byte for byte
- [ ] §3.3.1: the unescaped-comma quick fix writes `\,` only inside the meant item; empty items, spacing, other escapes, CRLF and fallback lines stay byte for byte
- [ ] §3.3.2: the after-body quick fix appends moved lines after the run's own, so the run's first line of a name stays the one in effect (pinned)
- [ ] §3.3.3 (ruling: nothing lost wins): the in-translation quick fix never leaves a leading blank line; when the text after the run starts with `@@` the blank line is load-bearing, so `quickFix` returns undefined and the warning stays
- [ ] §3.3.4: kept-V4 restore refuses a pointer only inside `/data/extensions/ccedit`, `/data/character_book/extensions/ccedit`, `/data/character_book/entries/<i>/extensions/ccedit` or `/data/entries/<i>/extensions/ccedit`; a third-party `…/extensions/ccedit` comes back
- [ ] §3.3.5: `unresolved-judgement` keeps a real trailing `#n` while the document has that path, drops only a Recorder repeat suffix (`#2` and up), and maps an id without a path to `""`
- [ ] §3.3.6: `pov.ts` has no local named `own`; `liftedNotes`' comment names `ownLang`
- [ ] §3.4.2: a fast-check property runs V4 → V3.1 (keep) → upgrade over mutated golden cards (300 runs) with no loss; §3.4.3: the bad-value test asserts each diagnostic's `specRef`

**Verify:** `pnpm typecheck && pnpm test` → typecheck clean; `Test Files  99 passed (99)`, `Tests  1325 passed | 6 skipped (1331)` on master `4d7f047` plus this task (add Task 0's test count if it adds tests)

**Steps:**

#### Part A: blank documents, authored provenance, base names

- [ ] **Step 1: Write the failing tests.**

Create `packages/core/test/blank.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { blankCard, blankLorebook, validate, type JsonObject } from "../src/index.ts";

const NOW = new Date("2026-11-23T12:34:56.789Z");
const SECONDS = 1795437296; // NOW in whole unix seconds (V4 §5.1: creation_date is unix time in seconds, UTC)

describe("blankCard", () => {
  test("validates with no diagnostics at all", () => {
    expect(validate(blankCard(), "card")).toEqual([]);
  });
  test("is the smallest V4 card: every required field, strings empty, both dates set to now in seconds", () => {
    expect(blankCard(NOW)).toEqual({
      spec: "chara_card_v4", spec_version: "4.0",
      data: {
        name: "", creator: "", character_version: "", tags: [], description: "", personality: "", scenario: "",
        mes_example: "", system_prompt: "", post_history_instructions: "", first_mes: "", alternate_greetings: [],
        group_only_greetings: [], creator_notes: "", creation_date: SECONDS, modification_date: SECONDS, extensions: {},
      },
    });
  });
  test("each call gives a new object", () => {
    const a = blankCard(NOW);
    ((a.data as JsonObject).tags as string[]).push("x");
    expect((blankCard(NOW).data as JsonObject).tags).toEqual([]);
  });
  test("V4 requires no id on a blank card (no entries), so newId is never called", () => {
    let calls = 0;
    blankCard(NOW, () => `id${++calls}`);
    expect(calls).toBe(0);
  });
});

describe("blankLorebook", () => {
  test("validates with no diagnostics at all", () => {
    expect(validate(blankLorebook(), "lorebook")).toEqual([]);
  });
  test("is the smallest V4 lorebook: no entries, no dates (a lorebook has none)", () => {
    let calls = 0;
    expect(blankLorebook(NOW, () => `id${++calls}`)).toEqual({ spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries: [] } });
    expect(calls).toBe(0);
  });
});
```

Modify `packages/core/test/names.test.ts`:

```diff
diff --git a/packages/core/test/names.test.ts b/packages/core/test/names.test.ts
index b9dd4ac..ac29199 100644
--- a/packages/core/test/names.test.ts
+++ b/packages/core/test/names.test.ts
@@ -1,7 +1,7 @@
 import { describe, expect, test } from "vitest";
 import fc from "fast-check";
 import { basename, extname } from "node:path";
-import { OUTPUT_TARGETS, outputName } from "../src/names.ts";
+import { baseNameFor, OUTPUT_TARGETS, outputName } from "../src/names.ts";
 
 describe("outputName", () => {
   test.each([
@@ -36,3 +36,46 @@ describe("outputName", () => {
     );
   });
 });
+
+describe("baseNameFor", () => {
+  test.each([
+    ["Kaylee", "Kaylee"],
+    ["Kaylee Frye", "Kaylee-Frye"],
+    ["  Dr. Who?!  ", "Dr-Who"],
+    ["a...b", "a-b"],
+    ["a/b\\c", "a-b-c"],
+    ["../../etc/passwd", "etc-passwd"],
+    ["Zoë – Ünïcode", "Zoë-Ünïcode"],
+    ["東京 タワー", "東京-タワー"],
+    ["Ἀχιλλεύς", "Ἀχιλλεύς"],
+    ["नमस्ते दुनिया", "नमस्ते-दुनिया"], // combining marks are part of the letters
+    ["Zoe\u0308", "Zoe\u0308"],
+    ["R2-D2", "R2-D2"],
+    ["٣ أسماء", "٣-أسماء"],
+    ["", "untitled"],
+    ["   ", "untitled"],
+    ["!!!", "untitled"],
+    ["...", "untitled"],
+    ["👩‍🚀 astronaut", "astronaut"],
+  ])("%j → %j", (name, expected) => {
+    expect(baseNameFor(name)).toBe(expected);
+  });
+  test("cut to 80 characters, with no trailing - after the cut", () => {
+    expect(baseNameFor("a".repeat(100))).toBe("a".repeat(80));
+    expect(baseNameFor(`${"a".repeat(79)} b`)).toBe("a".repeat(79));
+    expect(baseNameFor("é".repeat(81))).toBe("é".repeat(80));
+  });
+  test("never contains . or / and never starts or ends with -", () => {
+    fc.assert(fc.property(fc.string({ maxLength: 120 }), (name) => {
+      const base = baseNameFor(name);
+      expect(base).not.toMatch(/[./\\]/);
+      expect(base).not.toMatch(/^-|-$/);
+      expect([...base].length).toBeLessThanOrEqual(80);
+      expect(base.length).toBeGreaterThan(0);
+    }));
+  });
+  test("an output name from it: <base>.<target>.<ext>", () => {
+    expect(outputName(baseNameFor("Kaylee Frye"), "card", "png")).toBe("Kaylee-Frye.v4.png");
+    expect(outputName(baseNameFor("v1.2 world"), "lorebook", "json", "v31")).toBe("v1-2-world.v31.json");
+  });
+});
```

Modify `packages/core/test/write.test.ts`:

```diff
diff --git a/packages/core/test/write.test.ts b/packages/core/test/write.test.ts
index 980d186..b321c84 100644
--- a/packages/core/test/write.test.ts
+++ b/packages/core/test/write.test.ts
@@ -1,6 +1,7 @@
 import { describe, expect, test } from "vitest";
 import { unzipSync } from "fflate";
-import { writeV4 } from "../src/write/write.ts";
+import { authoredProvenance, provenanceOf, writeV4 } from "../src/write/write.ts";
+import { CORE_VERSION } from "../src/version.ts";
 import { liftJson } from "../src/lift/lift.ts";
 import { readChunks, readText } from "../src/container/png.ts";
 import { WriteError } from "../src/errors.ts";
@@ -29,6 +30,18 @@ describe("json", () => {
     expect(((JSON.parse(dec(w.bytes)).data as JsonObject).extensions as JsonObject).ccedit).toEqual({ source: { sha256: "ab", fileName: "x.png", form: "v3", converter: "0.1.0" } });
     expect(doc).toEqual(before);
   });
+  test("an authored document's provenance records its origin and no source file", () => {
+    expect(authoredProvenance("new", "v4")).toEqual({ origin: "new", form: "v4", converter: CORE_VERSION });
+    expect(authoredProvenance("extracted", "lorebook-v4")).toEqual({ origin: "extracted", form: "lorebook-v4", converter: CORE_VERSION });
+    const w = writeV4(card(), { assets: {} }, "json", { provenance: authoredProvenance("new", "v4") });
+    const source = (((JSON.parse(dec(w.bytes)).data as JsonObject).extensions as JsonObject).ccedit as JsonObject).source as JsonObject;
+    expect(source).toEqual({ origin: "new", form: "v4", converter: CORE_VERSION });
+    expect(Object.hasOwn(source, "fileName")).toBe(false);
+    expect(Object.hasOwn(source, "sha256")).toBe(false);
+  });
+  test("an imported card's provenance is unchanged", () => {
+    expect(provenanceOf({ sha256: "ab", fileName: "x.png", form: "v3" })).toEqual({ sha256: "ab", fileName: "x.png", form: "v3", converter: CORE_VERSION });
+  });
 });
 
 describe("png", () => {
```

Modify `packages/cli/test/safety.test.ts`:

```diff
diff --git a/packages/cli/test/safety.test.ts b/packages/cli/test/safety.test.ts
index aa5b242..e1be58a 100644
--- a/packages/cli/test/safety.test.ts
+++ b/packages/cli/test/safety.test.ts
@@ -2,8 +2,8 @@ import { describe, expect, test } from "vitest";
 import { constants } from "node:fs";
 import { chmod, copyFile, link, readdir, readFile, symlink, unlink, writeFile } from "node:fs/promises";
 import { join } from "node:path";
-import { outputName } from "@ccedit/core";
-import { guardInputs, planOutputs, SafetyError, writeOutput } from "../src/safety.ts";
+import { authoredProvenance, blankCard, outputName, writeV4 } from "@ccedit/core";
+import { guardInputs, isEarlierOutput, planOutputs, SafetyError, writeOutput } from "../src/safety.ts";
 import { expectUnchanged, snapshot, workspace } from "./helpers.ts";
 
 test("outputName (core) names upgrade's outputs", () => {
@@ -91,6 +91,22 @@ describe("--force replaces only earlier ccedit outputs", () => {
     expect(pa!.blocked).toBeDefined();
     expect(pb!.replaces).toBeDefined();
   });
+  test("a document made in the editor (authored provenance, no fileName) is never an earlier output of any input", async () => {
+    const w = await workspace();
+    const g = await guardInputs([w.files.plain]);
+    const out = join(w.root, "plain.v4.json");
+    await writeFile(out, writeV4(blankCard(), { assets: {} }, "json", { provenance: authoredProvenance("new", "v4") }).bytes);
+    const keep = await readFile(out);
+    expect(await isEarlierOutput(out, "card")).toBe(false);
+    expect(await isEarlierOutput(out, "card", "plain.json")).toBe(false);
+    expect(await isEarlierOutput(out, "card", (name) => name === undefined || typeof name !== "string")).toBe(false);
+    const [plain] = await planOutputs(g, [out], true);
+    const [named] = await planOutputs(g, [{ path: out, kind: "card", from: w.files.plain, source: "plain.json" }], true);
+    expect(plain!.blocked).toMatch(/not an earlier ccedit output/);
+    expect(named!.blocked).toMatch(/not an earlier ccedit output of plain\.json; not replaced/);
+    await expect(writeOutput(g, named!, bytes("new"))).rejects.toThrow(SafetyError);
+    expect(await readFile(out)).toEqual(keep);
+  });
 });
 
 describe("writeOutput re-checks at write time", () => {
```

Modify `packages/cli/test/convert-guard.test.ts`:

```diff
diff --git a/packages/cli/test/convert-guard.test.ts b/packages/cli/test/convert-guard.test.ts
index 2dd9e4d..e8b558f 100644
--- a/packages/cli/test/convert-guard.test.ts
+++ b/packages/cli/test/convert-guard.test.ts
@@ -1,6 +1,7 @@
 import { describe, expect, test } from "vitest";
 import { link, readdir, readFile, symlink, writeFile } from "node:fs/promises";
 import { join } from "node:path";
+import { authoredProvenance, blankCard, writeV4 } from "@ccedit/core";
 import { cliKeeping, workspace } from "./helpers.ts";
 
 const all = (w: Awaited<ReturnType<typeof workspace>>) => Object.values(w.files);
@@ -79,6 +80,17 @@ describe("--force and the skip rule need the provenance to name the input", () =
     expect(r.code).toBe(0);
   });
 
+  test("--force never replaces a document made in the editor (provenance with an origin and no fileName)", async () => {
+    const w = await workspace();
+    const authored = join(w.inDir, "plain.v4.json");
+    await writeFile(authored, writeV4(blankCard(), { assets: {} }, "json", { provenance: authoredProvenance("new", "v4") }).bytes);
+    const keep = await readFile(authored, "utf8");
+    const r = await cliKeeping([...all(w), authored], "upgrade", w.files.plain, "-o", w.inDir, "--force");
+    expect(r.out).toMatch(/not an earlier ccedit output of plain\.json; not replaced/);
+    expect(await readFile(authored, "utf8")).toBe(keep);
+    expect(r.code).toBe(1);
+  });
+
   test("in a directory, such a file is an input, not skipped", async () => {
     const w = await workspace();
     await crafted(w, "zz.v31.json", "other.json");
```

- [ ] **Step 2: Run them and see them fail.**

Run: `pnpm --filter @ccedit/core exec vitest run test/blank.test.ts test/names.test.ts test/write.test.ts; pnpm --filter @ccedit/cli exec vitest run test/safety.test.ts test/convert-guard.test.ts`
Expected: core fails with `TypeError: blankCard is not a function`, `blankLorebook is not a function`, `baseNameFor is not a function` and `authoredProvenance is not a function`; CLI fails one test, "a document made in the editor (authored provenance, no fileName) is never an earlier output of any input", with `AssertionError: expected true to be false` (`isEarlierOutput(out, "card")` with no source). The convert-guard `--force` test already passes (a string source never equals a missing fileName); it pins that behaviour.

- [ ] **Step 3: Implement.**

Create `packages/core/src/blank.ts`:

```ts
import type { JsonObject } from "./json.ts";

/** V4 §5.1: creation_date and modification_date are unix time in whole seconds, UTC. */
const seconds = (now: Date): number => Math.floor(now.getTime() / 1000);

/** The smallest V4 card that passes schema validation (phase 4 §2.2): every field the schema requires, strings
 * empty and lists empty, `creation_date` and `modification_date` set to `now` in unix seconds (V4 §5.1). V4 requires
 * an id only on lorebook entries, and a blank card has none, so `newId` is never called; it is part of the signature
 * for documents that will carry entries. */
export function blankCard(now: Date = new Date(), _newId?: () => string): JsonObject {
  const date = seconds(now);
  return {
    spec: "chara_card_v4",
    spec_version: "4.0",
    data: {
      name: "", creator: "", character_version: "", tags: [], description: "", personality: "", scenario: "",
      mes_example: "", system_prompt: "", post_history_instructions: "", first_mes: "", alternate_greetings: [],
      group_only_greetings: [], creator_notes: "", creation_date: date, modification_date: date, extensions: {},
    },
  };
}

/** The smallest V4 lorebook that passes schema validation (V4 §8): no entries, so no ids (`newId` is never called),
 * and no dates (a lorebook has none). `now` is accepted for symmetry with blankCard. */
export function blankLorebook(_now: Date = new Date(), _newId?: () => string): JsonObject {
  return { spec: "lorebook_v4", spec_version: "4.0", data: { extensions: {}, entries: [] } };
}
```

Modify `packages/core/src/names.ts`:

```diff
diff --git a/packages/core/src/names.ts b/packages/core/src/names.ts
index 718a262..d9b15bf 100644
--- a/packages/core/src/names.ts
+++ b/packages/core/src/names.ts
@@ -14,3 +14,16 @@ export function outputName(fileName: string, kind: "card" | "lorebook", format:
   const base = dot > 0 && name !== ".." ? name.slice(0, dot) : name;
   return `${base}.${target}.${kind === "lorebook" ? "json" : format}`;
 }
+
+/** Characters an output base keeps: letters (with their combining marks) and digits of any script. */
+const KEPT = /[\p{L}\p{M}\p{N}]+/gu;
+const MAX_BASE = 80;
+
+/** An output base from a card's name (phase 4 §2.5): letters and digits (any script) kept; every other run of
+ * characters becomes one "-"; leading and trailing "-" trimmed; cut to 80 characters (code points); "" becomes
+ * "untitled". Never contains "." or "/", so outputName(baseNameFor(name), …) keeps the whole base. */
+export function baseNameFor(name: string): string {
+  const slug = (name.match(KEPT) ?? []).join("-");
+  const cut = [...slug].slice(0, MAX_BASE).join("").replace(/-+$/, "");
+  return cut === "" ? "untitled" : cut;
+}
```

Modify `packages/core/src/index.ts`:

```diff
diff --git a/packages/core/src/index.ts b/packages/core/src/index.ts
index 0de8560..e11ebd2 100644
--- a/packages/core/src/index.ts
+++ b/packages/core/src/index.ts
@@ -18,11 +18,12 @@ export { liftFile, applyGuesses, type LiftedFile, type SourceInfo, type PayloadS
 export { quickFix, validate, RULES, type LintRule, type ValidateOptions } from "./validate/index.ts";
 export * from "./diff.ts";
 export * from "./names.ts";
+export { blankCard, blankLorebook } from "./blank.ts";
 export * from "./decisions.ts";
 export { freshEntryId } from "./lift/entry.ts";
 export { v4AsV3, type DownOptions, type DownResult } from "./down/down.ts";
 export {
-  checkTarget, defaultTarget, planCard, provenanceOf, writeCard, writeV4,
+  authoredProvenance, checkTarget, defaultTarget, planCard, provenanceOf, writeCard, writeV4,
   type CardPlan, type OutputFormat, type Provenance, type Target, type WriteCardOptions, type Written, type WriteOptions,
 } from "./write/write.ts";
 export { splitPattern, patternProblem } from "./validate/pattern.ts";
```

Modify `packages/core/src/write/write.ts`:

```diff
diff --git a/packages/core/src/write/write.ts b/packages/core/src/write/write.ts
index 435ced8..e8c09b3 100644
--- a/packages/core/src/write/write.ts
+++ b/packages/core/src/write/write.ts
@@ -10,12 +10,12 @@ import { CORE_VERSION } from "../version.ts";
 
 export type OutputFormat = "json" | "png" | "charx";
 
-export interface Provenance {
-  sha256: string;
-  fileName: string;
-  form: SourceForm;
-  converter: string;
-}
+/** What an export records in `extensions.ccedit.source`: the file a card was read from, or (phase 4 §2.5) the origin
+ * of a document made in the editor, which has no source file. A reader that matches outputs to inputs by `fileName`
+ * (the CLI's --force rule) treats a provenance without one as matching no input. */
+export type Provenance =
+  | { sha256: string; fileName: string; form: SourceForm; converter: string }
+  | { origin: "new" | "extracted"; form: SourceForm; converter: string };
 
 /** The provenance an export records for a card read from `source`: the converter is the running core (CORE_VERSION),
  * the one that wrote the file, whichever core imported the card. The CLI and the workspace both use it. */
@@ -23,6 +23,12 @@ export function provenanceOf(source: { sha256: string; fileName: string; form: S
   return { sha256: source.sha256, fileName: source.fileName, form: source.form, converter: CORE_VERSION };
 }
 
+/** The provenance an export records for a document made in the editor (a blank one, or a lorebook extracted from a
+ * card): its origin and form, and the running core as the converter; no sha256 and no fileName. */
+export function authoredProvenance(origin: "new" | "extracted", form: SourceForm): Provenance {
+  return { origin, form, converter: CORE_VERSION };
+}
+
 export interface WriteOptions {
   provenance?: Provenance;
 }
```

Modify `packages/cli/src/safety.ts`:

```diff
diff --git a/packages/cli/src/safety.ts b/packages/cli/src/safety.ts
index e7a15d7..e8275ee 100644
--- a/packages/cli/src/safety.ts
+++ b/packages/cli/src/safety.ts
@@ -79,6 +79,8 @@ export async function isEarlierOutput(path: string, kind: Target["kind"], source
     if (!isObject(doc) || !isObject(doc.data) || !isObject(doc.data.extensions)) return false;
     const own = doc.data.extensions.ccedit;
     if (!isObject(own) || !isObject(own.source)) return false;
+    // A document made in the editor records an origin and no fileName (phase 4 §2.5): it is no input's output.
+    if (typeof own.source.fileName !== "string") return false;
     if (source === undefined) return true;
     return typeof source === "function" ? source(own.source.fileName) : own.source.fileName === source;
   } catch {
```

- [ ] **Step 4: Run them green, then everything.**

Run: `pnpm --filter @ccedit/core exec vitest run test/blank.test.ts test/names.test.ts test/write.test.ts && pnpm --filter @ccedit/cli exec vitest run test/safety.test.ts test/convert-guard.test.ts && pnpm typecheck && pnpm test`
Expected: core 64 passed; CLI 31 passed; typecheck clean (every `Provenance` consumer — workspace `export.ts`, CLI `convert.ts` — still compiles: both build the fileName arm through `provenanceOf`); full suite `Tests  1315 passed | 6 skipped`.

- [ ] **Step 5: Commit.**

```bash
git add packages/core/src/blank.ts packages/core/src/index.ts packages/core/src/names.ts packages/core/src/write/write.ts packages/cli/src/safety.ts packages/core/test/blank.test.ts packages/core/test/names.test.ts packages/core/test/write.test.ts packages/cli/test/safety.test.ts packages/cli/test/convert-guard.test.ts
git commit -m "Core: blank card and lorebook, authored provenance, output base names from a card's name"
```

#### Part B: phase 3 core fix-ups (§3.3 items 1-6)

- [ ] **Step 6: Write the failing tests.** (The existing comma test changes its expectation: `castle, the old\, ruined tower` keeps the space after the first comma. The existing "keeps text that only looks like decorators" translation test is replaced.)

Modify `packages/core/test/lint-decorators.test.ts`:

```diff
diff --git a/packages/core/test/lint-decorators.test.ts b/packages/core/test/lint-decorators.test.ts
index 2b36dd7..b023c64 100644
--- a/packages/core/test/lint-decorators.test.ts
+++ b/packages/core/test/lint-decorators.test.ts
@@ -32,6 +32,15 @@ describe("decorator-after-body (warning, §9.1)", () => {
     const fixed = fixAll(withEntries(entry({ content: "\nText\n@@activate" })), ID);
     expect(contentOf(fixed)).toBe("@@activate\n\nText");
   });
+  test("quick fix never makes a moved line the active one of a repeated name: it goes after the run's own (§9.1: the first is used)", () => {
+    const fixed = fixAll(withEntries(entry({ content: "@@depth 2\n@@role user\n\nText\n@@depth 4\n@@role system\nMore" })), ID);
+    expect(contentOf(fixed)).toBe("@@depth 2\n@@role user\n@@depth 4\n@@role system\n\nText\nMore");
+    const first = (name: string) => parseRun(contentOf(fixed) as string).lines.find((l) => l.name === name)!.args;
+    expect([first("depth"), first("role")]).toEqual([["2"], ["user"]]);
+    // With no run, the late lines keep their order, so the first one written is still the first one read.
+    const fresh = fixAll(withEntries(entry({ content: "Text\n@@depth 4\n@@depth 5" })), ID);
+    expect(parseRun(contentOf(fresh) as string).lines.map((l) => l.args)).toEqual([["4"], ["5"]]);
+  });
   test("quick fix in a standalone lorebook", () => {
     const fixed = fixAll(book(entry({ content: "Text\n@@depth 1" })), ID, "lorebook");
     expect(((fixed.data as JsonObject).entries as JsonObject[])[0]!.content).toBe("@@depth 1\n\nText");
@@ -61,9 +70,19 @@ describe("decorator-unescaped-comma (warning, §9.1)", () => {
   test("quick fix escapes the comma and leaves the other lines as written", () => {
     const doc = withEntries(entry({ keys: ["the old, ruined tower"], content: "@@depth  2\n@@additional_keys castle, the old, ruined tower\n\nText" }));
     const fixed = fixAll(doc, ID);
-    expect(contentOf(fixed)).toBe("@@depth  2\n@@additional_keys castle,the old\\, ruined tower\n\nText");
+    expect(contentOf(fixed)).toBe("@@depth  2\n@@additional_keys castle, the old\\, ruined tower\n\nText");
     expect(parseRun(contentOf(fixed) as string).lines[1]!.args).toEqual(["castle", "the old, ruined tower"]);
   });
+  test("quick fix edits only the affected item: empty items, spacing, escapes and fallbacks elsewhere stay byte for byte", () => {
+    const line = "@@additional_keys castle🐉,, keep ,the old, ruined tower , a\\\\b,x\\,y";
+    const doc = withEntries(entry({ keys: ["the old, ruined tower"], content: `${line}\r\n@@@exclude_keys  moat ,the old, ruined tower\r\n\r\nText` }));
+    const fixed = fixAll(doc, ID);
+    expect(contentOf(fixed)).toBe(
+      "@@additional_keys castle🐉,, keep ,the old\\, ruined tower , a\\\\b,x\\,y\r\n@@@exclude_keys  moat ,the old\\, ruined tower\r\n\r\nText");
+    const run = parseRun(contentOf(fixed) as string);
+    expect(run.lines[0]!.args).toEqual(["castle🐉", "keep", "the old, ruined tower", "a\\b", "x,y"]);
+    expect(run.lines[0]!.fallbacks[0]!.args).toEqual(["moat", "the old, ruined tower"]);
+  });
   test("quick fix of a regex item", () => {
     const doc = withEntries(entry({ use_regex: true, keys: ["/x/"], content: "@@exclude_keys /a{1,3}/i,/b/\nText" }));
     expect(contentOf(fixAll(doc, ID))).toBe("@@exclude_keys /a{1\\,3}/i,/b/\nText");
@@ -128,10 +147,17 @@ describe("decorator-in-translation (warning, §8.6)", () => {
     expect(loc).toEqual({ fr: { content: "Texte" }, de: { content: "Gut" } });
     expect(validate(fixed, "card")).toEqual([]);
   });
-  test("quick fix keeps text that only looks like decorators after the run ended", () => {
-    const fixed = fixAll(translated("@@a\n\n@@keep this text"), ID);
-    const loc = (((fixed.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[0]!.localizations as JsonObject;
-    expect((loc.fr as JsonObject).content).toBe("\n@@keep this text");
-    expect(found(fixed, ID)).toEqual([]);
+  test("a fixed translation never starts with a blank line", () => {
+    for (const content of ["@@depth 4\n\n\nTexte", "@@depth 4\r\n\r\nTexte", "@@depth 4\n  \nTexte\n\nSuite", "@@depth 4\nTexte"]) {
+      const fixed = fixAll(translated(content), ID);
+      const loc = (((fixed.data as JsonObject).character_book as JsonObject).entries as JsonObject[])[0]!.localizations as JsonObject;
+      expect((loc.fr as JsonObject).content).toMatch(/^Texte/);
+    }
+  });
+  test("no quick fix when the text after the run starts with @@: without a blank line before it a reader would drop it as decorators", () => {
+    const doc = translated("@@a\n\n@@keep this text");
+    const d = found(doc, ID);
+    expect(d).toHaveLength(1);
+    expect(quickFix(doc, "card", d[0]!)).toBeUndefined();
   });
 });
```

Modify `packages/core/test/lint-content.test.ts`:

```diff
diff --git a/packages/core/test/lint-content.test.ts b/packages/core/test/lint-content.test.ts
index 9105f69..88cc554 100644
--- a/packages/core/test/lint-content.test.ts
+++ b/packages/core/test/lint-content.test.ts
@@ -208,6 +208,15 @@ describe("unresolved-judgement (warning) and validate's pending option", () => {
       { rule: ID, severity: "warning", path: "/data/scripts", specRef: "§2.6", message: "An upgrade judgement still awaits a decision (appendix-f.scripts:/data/scripts#2); accept, reject or edit it in Review." },
     ]);
   });
+  test("a real trailing #number in the path is kept; only the Recorder's repeat suffix (#2 and up) is dropped", () => {
+    const doc = card({ variables: { "hp#1": "1", "turn#3": "x" } });
+    const paths = (pending: string[]) => found(doc, ID, "card", { pending }).map((d) => d.path);
+    expect(paths(["v:/data/variables/hp#1", "v:/data/variables/turn#3", "v:/data/variables/turn#3#2", "v:/data/scripts#2", "v:/data/tags#10"]))
+      .toEqual(["/data/variables/hp#1", "/data/variables/turn#3", "/data/variables/turn#3", "/data/scripts", "/data/tags"]);
+  });
+  test("an id without a path points at the whole document (\"\"), not at the key \"\" (\"/\")", () => {
+    expect(found(card(), ID, "card", { pending: ["step-only", "step:", "step:#2"] }).map((d) => d.path)).toEqual(["", "", ""]);
+  });
   test("without pending (the CLI, a finished review) there is none", () => {
     expect(found(card(), ID)).toEqual([]);
     expect(found(card(), ID, "card", { pending: [] })).toEqual([]);
```

Modify `packages/core/test/kept-v4.test.ts`:

```diff
diff --git a/packages/core/test/kept-v4.test.ts b/packages/core/test/kept-v4.test.ts
index cba80c2..f0b7e55 100644
--- a/packages/core/test/kept-v4.test.ts
+++ b/packages/core/test/kept-v4.test.ts
@@ -87,3 +87,41 @@ test("kept pointers into the book's or an entry's own namespace are refused too"
   expect((entry.extensions as JsonObject | undefined)?.ccedit).toBeUndefined();
   expect(report.changes.filter((c) => c.step === "kept-v4").map((c) => c.kind)).toEqual(["loss", "loss"]);
 });
+
+test("an extensions/ccedit pair inside a third-party extension is not the editor's namespace: it comes back", () => {
+  const { doc, report } = liftJson(v3({
+    character_book: { entries: [{ keys: ["k"], content: "c", extensions: { theirs: { extensions: {} } } }], extensions: { theirs: { extensions: {} } } },
+    extensions: {
+      myapp: { extensions: {} },
+      ccedit: { v4: {
+        "/data/extensions/myapp/extensions/ccedit": { kept: 1 },
+        "/data/character_book/extensions/theirs/extensions/ccedit": "book",
+        "/data/character_book/entries/0/extensions/theirs/extensions/ccedit": "entry",
+      } },
+    },
+  }));
+  const data = dataOf(doc);
+  const book = data.character_book as JsonObject;
+  const entry = (book.entries as JsonObject[])[0]!;
+  expect(((data.extensions as JsonObject).myapp as JsonObject).extensions).toEqual({ ccedit: { kept: 1 } });
+  expect(((book.extensions as JsonObject).theirs as JsonObject).extensions).toEqual({ ccedit: "book" });
+  expect(((entry.extensions as JsonObject).theirs as JsonObject).extensions).toEqual({ ccedit: "entry" });
+  expect(report.changes.filter((c) => c.step === "kept-v4").map((c) => c.kind)).toEqual(["mechanical", "mechanical", "mechanical"]);
+  expect((data.extensions as JsonObject).ccedit).toBeUndefined();
+});
+
+test("a standalone lorebook's own and its entries' namespaces are refused; a third-party pair is not", () => {
+  const { doc, report } = liftJson({ spec: "lorebook_v3", data: {
+    entries: [{ keys: ["k"], content: "c", extensions: { theirs: {} } }],
+    extensions: { ccedit: { v4: {
+      "/data/entries/0/extensions/ccedit/original": "no", "/data/extensions/ccedit/source": "no",
+      "/data/entries/0/extensions/theirs/ccedit": "fine",
+    } } },
+  } });
+  const entry = ((dataOf(doc).entries as JsonObject[])[0]!);
+  expect((entry.extensions as JsonObject).theirs).toEqual({ ccedit: "fine" });
+  expect(((entry.extensions as JsonObject).ccedit as JsonObject | undefined)?.original).toBeUndefined();
+  expect(report.changes.filter((c) => c.step === "kept-v4").map((c) => [c.path, c.kind])).toEqual([
+    ["/data/entries/0/extensions/ccedit/original", "loss"], ["/data/entries/0/extensions/theirs/ccedit", "mechanical"], ["/data/extensions/ccedit/source", "loss"],
+  ]);
+});
```

Modify `packages/core/test/pov.test.ts`:

```diff
diff --git a/packages/core/test/pov.test.ts b/packages/core/test/pov.test.ts
index 974a6d2..a5a1561 100644
--- a/packages/core/test/pov.test.ts
+++ b/packages/core/test/pov.test.ts
@@ -1,4 +1,5 @@
 import { expect, test } from "vitest";
+import { readFileSync } from "node:fs";
 import { liftedNotes, povTags, readPov } from "../src/lift/pov.ts";
 
 test("readPov", () => {
@@ -21,3 +22,10 @@ test("liftedNotes", () => {
     shown: "Hallo",
   });
 });
+
+test("pov.ts: no local shadows the own() helper, and liftedNotes' comment names its parameter", () => {
+  const source = readFileSync(new URL("../src/lift/pov.ts", import.meta.url), "utf8");
+  expect(source).not.toMatch(/\b(?:const|let|var)\s+own\b/);
+  expect(source).not.toMatch(/\(`own`,/);
+  expect(source).toMatch(/\(`ownLang`, a primary subtag/);
+});
```

- [ ] **Step 7: Run them and see them fail.**

Run: `pnpm --filter @ccedit/core exec vitest run test/lint-decorators.test.ts test/lint-content.test.ts test/kept-v4.test.ts test/pov.test.ts`
Expected: `Tests  7 failed | 67 passed (74)`. Failing: "quick fix escapes the comma and leaves the other lines as written" and "quick fix edits only the affected item: …" (the line comes back re-serialised: `castle,keep,the old\, ruined tower,a\\b,x\,y`, `@@@exclude_keys moat,…`); "no quick fix when the text after the run starts with @@: …" (`expected [ { op: 'replace', …(2) } ] to be undefined`); "an extensions/ccedit pair inside a third-party extension …" (`expected {} to deeply equal { ccedit: { kept: 1 } }`); "a real trailing #number in the path is kept; …" (`/data/variables/hp` received for `/data/variables/hp#1`); "an id without a path points at the whole document …" (`"/"` received); "pov.ts: no local shadows the own() helper, …". The after-body test "quick fix never makes a moved line the active one of a repeated name" and the standalone-lorebook kept-V4 test pass already: they pin behaviour the spec asks to keep.

- [ ] **Step 8: Implement.**

Modify `packages/core/src/validate/rules/decorator-unescaped-comma.ts`:

```diff
diff --git a/packages/core/src/validate/rules/decorator-unescaped-comma.ts b/packages/core/src/validate/rules/decorator-unescaped-comma.ts
index 0f07a73..b411f5c 100644
--- a/packages/core/src/validate/rules/decorator-unescaped-comma.ts
+++ b/packages/core/src/validate/rules/decorator-unescaped-comma.ts
@@ -1,6 +1,6 @@
-import { editLine, parseRun, serializeRun, type DecoratorLine } from "../../decorator-run.ts";
+import { parseRun, serializeRun, type DecoratorLine } from "../../decorator-run.ts";
 import { knownDecorator } from "../../decorator-table.ts";
-import { decoratorValue } from "../../decorators.ts";
+import { decoratorValue, splitList } from "../../decorators.ts";
 import { listed, type JsonObject } from "../../json.ts";
 import type { Diagnostic } from "../../model.ts";
 import { patternProblem, splitPattern } from "../pattern.ts";
@@ -9,53 +9,64 @@ import { entriesOf, entryFor } from "../walk.ts";
 
 const ID = "decorator-unescaped-comma";
 
-/** The value's items as written, split at the commas §9.1 counts (not `\,`), escapes still in. */
-function segments(value: string): string[] {
-  const out: string[] = [];
+/** The value's items as written, split at the commas §9.1 counts (not `\,`), escapes still in. `end` is where the
+ * item stops in the value: the index of the comma after it (or the value's length for the last). */
+function segments(value: string): { text: string; end: number }[] {
+  const out: { text: string; end: number }[] = [];
   let cur = "";
   for (let i = 0; i < value.length; i++) {
     const c = value[i]!;
     if (c === "\\" && (value[i + 1] === "," || value[i + 1] === "\\")) {
       cur += c + value[++i]!;
     } else if (c === ",") {
-      out.push(cur);
+      out.push({ text: cur, end: i });
       cur = "";
     } else cur += c;
   }
-  out.push(cur);
+  out.push({ text: cur, end: value.length });
   return out;
 }
 const unescape = (raw: string) => raw.replace(/\\([,\\])/g, "$1").trim();
 const isRegexLiteral = (text: string) => splitPattern(text) !== undefined && patternProblem(text) === undefined;
+/** The line's text without its `\r` and with a fallback's extra `@`, as decoratorValue reads it. */
+const ownText = (line: DecoratorLine) => line.raw.replace(/\r$/, "").replace(/^@(?=@@)/, "");
 
-/** The line's items with every run of items the author clearly meant as one key joined back into one item: the
+/** The runs of items the author clearly meant as one key, each as [first item, last item, the joined key]: the
  * joined text is one of the entry's `keys`, or (with `use_regex`) a valid `/pattern/flags` its first piece is not. */
-function intended(line: DecoratorLine, keys: ReadonlySet<string>, regex: boolean): { args: string[]; joined: string[] } {
-  const own = line.raw.replace(/\r$/, "").replace(/^@(?=@@)/, "");
-  const segs = segments(decoratorValue(own) ?? "");
+function intended(line: DecoratorLine, keys: ReadonlySet<string>, regex: boolean): [number, number, string][] {
+  const segs = segments(decoratorValue(ownText(line)) ?? "").map((s) => s.text);
   const text = (i: number, j: number) => unescape(segs.slice(i, j + 1).join(","));
   /** The longest join that is a key; else, with use_regex, the shortest that completes a pattern. */
-  const meant = (i: number): [number, string] | undefined => {
-    for (let j = segs.length - 1; j > i; j--) if (keys.has(text(i, j))) return [j, text(i, j)];
+  const meant = (i: number): number | undefined => {
+    for (let j = segs.length - 1; j > i; j--) if (keys.has(text(i, j))) return j;
     if (!regex || isRegexLiteral(unescape(segs[i]!))) return undefined;
-    for (let j = i + 1; j < segs.length; j++) if (isRegexLiteral(text(i, j))) return [j, text(i, j)];
+    for (let j = i + 1; j < segs.length; j++) if (isRegexLiteral(text(i, j))) return j;
     return undefined;
   };
-  const args: string[] = [];
-  const joined: string[] = [];
+  const runs: [number, number, string][] = [];
   for (let i = 0; i < segs.length; ) {
-    const found = meant(i);
-    if (found) {
-      args.push(found[1]);
-      joined.push(found[1]);
-      i = found[0] + 1;
-    } else {
-      const item = unescape(segs[i]!);
-      if (item !== "") args.push(item);
-      i++;
+    const j = meant(i);
+    if (j === undefined) i++;
+    else {
+      runs.push([i, j, text(i, j)]);
+      i = j + 1;
     }
   }
-  return { args, joined };
+  return runs;
+}
+
+/** The line with `\,` written for the commas inside each meant run; every other character of the line, empty items,
+ * spacing and escapes included, stays as it was. The same line back when there is nothing to escape. */
+function escapeRuns(line: DecoratorLine, runs: [number, number, string][]): DecoratorLine {
+  if (runs.length === 0) return line;
+  const own = ownText(line);
+  const value = decoratorValue(own) ?? "";
+  // The value ends the line's own text; a fallback's raw text has one more "@" in front.
+  const start = (line.raw.startsWith("@@@") ? 1 : 0) + own.length - value.length;
+  const segs = segments(value);
+  const commas = new Set(runs.flatMap(([i, j]) => segs.slice(i, j).map((s) => start + s.end)));
+  const raw = line.raw.split("").map((c, at) => (commas.has(at) ? "\\," : c)).join("");
+  return { ...line, raw, args: splitList(decoratorValue(ownText({ ...line, raw })) ?? "") };
 }
 
 const isList = (line: DecoratorLine) => line.kind === "known" && knownDecorator(line.name)?.shape === "list";
@@ -75,7 +86,7 @@ export const decoratorUnescapedComma: LintRule = {
       if (typeof entry.content !== "string") continue;
       const { keys, regex } = context(entry);
       for (const line of allLines(parseRun(entry.content).lines).filter(isList)) {
-        for (const key of intended(line, keys, regex).joined) {
+        for (const [, , key] of intended(line, keys, regex)) {
           out.push({ rule: ID, severity: "warning", path: `${path}/content`, specRef: "§9.1",
             message: `@@${line.name} splits ${JSON.stringify(key)} at a comma; write the comma as \\, to keep it one key.` });
         }
@@ -91,7 +102,7 @@ export const decoratorUnescapedComma: LintRule = {
     const run = parseRun(at.entry.content);
     let changed = false;
     const fixLine = (line: DecoratorLine): DecoratorLine => {
-      const own = isList(line) ? editLine(line, intended(line, keys, regex).args) : line;
+      const own = isList(line) ? escapeRuns(line, intended(line, keys, regex)) : line;
       const next = { ...own, fallbacks: own.fallbacks.map(fixLine) } as DecoratorLine;
       if (own !== line) changed = true;
       return next;
```

Modify `packages/core/src/validate/rules/decorator-in-translation.ts`:

```diff
diff --git a/packages/core/src/validate/rules/decorator-in-translation.ts b/packages/core/src/validate/rules/decorator-in-translation.ts
index d90dd2b..a87d1a8 100644
--- a/packages/core/src/validate/rules/decorator-in-translation.ts
+++ b/packages/core/src/validate/rules/decorator-in-translation.ts
@@ -1,4 +1,4 @@
-import { parseRun, withLines } from "../../decorator-run.ts";
+import { bodyText, parseRun } from "../../decorator-run.ts";
 import { dictOf, isObject } from "../../json.ts";
 import type { Diagnostic } from "../../model.ts";
 import { pointer } from "../../patch.ts";
@@ -29,10 +29,13 @@ export const decoratorInTranslation: LintRule = {
     }
     return out;
   },
-  /** Removes the leading run (and the empty lines after it) from that translation. */
+  /** Removes the leading run and the empty lines after it from that translation. None when the text left would
+   * start with `@@`: only a blank line before it keeps it text, and a fixed translation never starts with one. */
   fix(doc, kind, d) {
     const at = entryFor(doc, kind, d.path);
     const hit = at && found(at.path, at.entry.localizations).find(([, p]) => p === d.path);
-    return hit ? [{ op: "replace", path: d.path, value: withLines(parseRun(hit[2]), []).body }] : undefined;
+    if (!hit) return undefined;
+    const text = bodyText(parseRun(hit[2]));
+    return text.startsWith("@@") ? undefined : [{ op: "replace", path: d.path, value: text }];
   },
 };
```

Modify `packages/core/src/lift/kept-v4.ts`:

```diff
diff --git a/packages/core/src/lift/kept-v4.ts b/packages/core/src/lift/kept-v4.ts
index d4494f9..fcc2304 100644
--- a/packages/core/src/lift/kept-v4.ts
+++ b/packages/core/src/lift/kept-v4.ts
@@ -18,6 +18,19 @@ function byPlace(a: string, b: string): number {
   return x.length - y.length;
 }
 
+/** Where a holder's own `extensions.ccedit` sits (recorder.ts ownNamespace): the card's (or a standalone lorebook's)
+ * data, the card's book, and an entry of either. "*" is any entry index. */
+const OWN_ROOTS: readonly (readonly string[])[] = [
+  ["data", "extensions", "ccedit"],
+  ["data", "character_book", "extensions", "ccedit"],
+  ["data", "character_book", "entries", "*", "extensions", "ccedit"],
+  ["data", "entries", "*", "extensions", "ccedit"],
+];
+/** Whether the pointer's segments lead into one of those namespaces. An `extensions`/`ccedit` pair deeper in a
+ * third-party extension (`/data/extensions/myapp/extensions/ccedit`) is that application's, not the editor's. */
+const inOwnNamespace = (segs: readonly string[]) =>
+  OWN_ROOTS.some((root) => segs.length >= root.length && root.every((r, i) => r === "*" || r === segs[i]));
+
 /** Put `value` at `at` (a V4 pointer into `doc`), making its container when only that is missing.
  * An array item is inserted at its index. "same": the value is already there. */
 function place(doc: JsonObject, at: string, value: Json): "placed" | "same" | "no" {
@@ -25,8 +38,7 @@ function place(doc: JsonObject, at: string, value: Json): "placed" | "same" | "n
   if (segs[0] !== "data" || segs.length < 2) return "no";
   // The editor's own namespace is not a V4 place; only an input's own ccedit.v4 is kept there (and comes back).
   // Any holder's (the book's, an entry's) own namespace counts, not only the card's.
-  const inOwn = segs.some((s, i) => s === "extensions" && segs[i + 1] === "ccedit");
-  if (inOwn && !(segs.length === 4 && segs[1] === "extensions" && segs[2] === "ccedit" && segs[3] === "v4")) return "no";
+  if (inOwnNamespace(segs) && !(segs.length === 4 && segs[1] === "extensions" && segs[2] === "ccedit" && segs[3] === "v4")) return "no";
   const last = segs.pop()!;
   let pending: { holder: JsonObject; key: string; made: Json } | undefined;
   let parent: Json = doc;
```

Modify `packages/core/src/validate/rules/unresolved-judgement.ts`:

```diff
diff --git a/packages/core/src/validate/rules/unresolved-judgement.ts b/packages/core/src/validate/rules/unresolved-judgement.ts
index f2c893a..c80bf3a 100644
--- a/packages/core/src/validate/rules/unresolved-judgement.ts
+++ b/packages/core/src/validate/rules/unresolved-judgement.ts
@@ -1,20 +1,31 @@
+import type { JsonObject } from "../../json.ts";
 import type { Diagnostic } from "../../model.ts";
+import { getAt } from "../../patch.ts";
 import type { LintRule } from "../rule.ts";
 
 const ID = "unresolved-judgement";
 
-/** The V4 pointer a change id names: ids are `step:path`, with `#n` added for repeats (core Recorder). */
-function changePath(id: string): string {
-  const path = id.slice(id.indexOf(":") + 1).replace(/#\d+$/, "");
-  return path.startsWith("/") ? path : "/";
+/** The Recorder's repeat suffix: `#2`, `#3`, … (the first change at a path has none, so never `#1` or `#0`). */
+const REPEAT = /#[1-9]\d*$/;
+
+/** The V4 pointer a change id names: ids are `step:path`, with `#n` (n ≥ 2) added for repeats (core Recorder). A path
+ * that really ends in `#n` (a variable named `turn#3`) keeps it while the document has that path. An id without a
+ * path names the whole document: "". */
+function changePath(id: string, doc: JsonObject): string {
+  const colon = id.indexOf(":");
+  const full = colon < 0 ? "" : id.slice(colon + 1);
+  const repeat = REPEAT.exec(full);
+  const isRepeat = repeat !== null && repeat[0] !== "#1" && (!full.startsWith("/") || getAt(doc, full) === undefined);
+  const path = isRepeat ? full.slice(0, repeat.index) : full;
+  return path.startsWith("/") ? path : "";
 }
 
 /** main §8 (V4 §2.6): an upgrade judgement still awaiting a decision (the sidecar's `pending`, passed as
  * `validate(doc, kind, { pending })`). */
 export const unresolvedJudgement: LintRule = {
   id: ID,
-  check(_doc, _kind, options) {
-    return (options.pending ?? []).map((id): Diagnostic => ({ rule: ID, severity: "warning", path: changePath(id), specRef: "§2.6",
+  check(doc, _kind, options) {
+    return (options.pending ?? []).map((id): Diagnostic => ({ rule: ID, severity: "warning", path: changePath(id, doc), specRef: "§2.6",
       message: `An upgrade judgement still awaits a decision (${id}); accept, reject or edit it in Review.` }));
   },
 };
```

Modify `packages/core/src/lift/pov.ts`:

```diff
diff --git a/packages/core/src/lift/pov.ts b/packages/core/src/lift/pov.ts
index b59efd5..7f25be4 100644
--- a/packages/core/src/lift/pov.ts
+++ b/packages/core/src/lift/pov.ts
@@ -16,18 +16,18 @@ export function povTags(pov: Json | undefined): string[] {
 /** read_pov (§13.3): user_pov with the point-of-view tags compared as 3.1 says; undefined when there is none. */
 export function readPov(tags: readonly string[], pov: Json | undefined): JsonObject | undefined {
   const low = tags.map((t) => t.trim().toLowerCase());
-  const own = isObject(pov) ? { ...pov } : undefined;
+  const current = isObject(pov) ? { ...pov } : undefined;
   const held = new Set(ALL_POV.filter((t) => low.includes(t)));
-  const given = new Set(povTags(own));
-  if (!held.size || (held.size === given.size && [...held].every((t) => given.has(t)))) return own;
+  const given = new Set(povTags(current));
+  if (!held.size || (held.size === given.size && [...held].every((t) => given.has(t)))) return current;
   const named = POV_TAGS.filter(([t]) => held.has(t)).map(([, g]) => g);
-  const was = own && Array.isArray(own.genders) ? own.genders : [];
+  const was = current && Array.isArray(current.genders) ? current.genders : [];
   const genders: Json[] = named.length ? [...named, ...(was.includes("nonbinary") ? ["nonbinary"] : [])] : [];
-  return { ...(own ?? {}), genders };
+  return { ...(current ?? {}), genders };
 }
 
 /** lifted_notes (§13.2 step 4): locales from a creator_notes_multilingual map, and the text for the card's own
- * language (`own`, a primary subtag; "" for none). */
+ * language (`ownLang`, a primary subtag; "" for none). */
 export function liftedNotes(notes: JsonObject, ownLang: string): { locales: JsonObject; shown: string | undefined } {
   const locales: JsonObject = {};
   let shown: string | undefined;
```

- [ ] **Step 9: Run them green, then everything.**

Run: `pnpm --filter @ccedit/core exec vitest run test/lint-decorators.test.ts test/lint-content.test.ts test/kept-v4.test.ts test/pov.test.ts && pnpm typecheck && pnpm test`
Expected: `Tests  74 passed (74)`; typecheck clean; full suite `Tests  1323 passed | 6 skipped`.

- [ ] **Step 10: Commit.**

```bash
git add packages/core/src/validate/rules/decorator-unescaped-comma.ts packages/core/src/validate/rules/decorator-in-translation.ts packages/core/src/validate/rules/unresolved-judgement.ts packages/core/src/lift/kept-v4.ts packages/core/src/lift/pov.ts packages/core/test/lint-decorators.test.ts packages/core/test/lint-content.test.ts packages/core/test/kept-v4.test.ts packages/core/test/pov.test.ts
git commit -m "Core: phase 3 fix-ups — comma fix edits one item, translation fix without a leading blank line, root-anchored ccedit restore, changePath suffixes, pov naming"
```

#### Part C: golden-corpus mutations in the round-trip property, specRef in bad-value tests (§3.4 items 2-3)

- [ ] **Step 11: Add the tests.** (Test-only: they pass against Part B's code. The mutation leaves out nsfw/point-of-view tags and fingerprints, as `cardArb` does. Two exclusions are known limitations, deferred because a fix needs a lift-side record: `variables` is never dropped, and entry decorators are kept when the text changes. The comments name each edge and the reason: the V4 document can't tell "deleted" from "never lifted".)

Modify `packages/core/test/roundtrip-v31.test.ts`:

```diff
diff --git a/packages/core/test/roundtrip-v31.test.ts b/packages/core/test/roundtrip-v31.test.ts
index 2b2f56d..d9786a6 100644
--- a/packages/core/test/roundtrip-v31.test.ts
+++ b/packages/core/test/roundtrip-v31.test.ts
@@ -1,8 +1,10 @@
 import { describe, expect, test } from "vitest";
 import fc from "fast-check";
 import { unzipSync } from "fflate";
+import { readFileSync, readdirSync } from "node:fs";
 import {
-  liftFile, liftJson, readChunks, readText, v4AsV3, validate, writeCard, type Json, type JsonObject, type OutputFormat,
+  liftFile, liftJson, parseRun, readChunks, readText, serializeRun, v4AsV3, validate, withBodyText, writeCard, type Json, type JsonObject,
+  type OutputFormat,
 } from "../src/index.ts";
 import { makePng } from "./helpers/png.ts";
 
@@ -107,6 +109,69 @@ describe("V4 → V3.1 (keep) → upgrade → V4", () => {
   });
 });
 
+/** The card without translation fingerprints (V3 has no place for them; dropped by design, as for cardArb). */
+function withoutFingerprints(doc: JsonObject): JsonObject {
+  const locales = (holder: unknown) => Object.values(((holder as JsonObject | undefined)?.localizations ?? {}) as JsonObject);
+  const data = doc.data as JsonObject;
+  for (const loc of locales(data)) delete ((loc as JsonObject).meta as JsonObject | undefined)?.base_hashes;
+  const book = data.character_book as JsonObject | undefined;
+  for (const e of (book?.entries ?? []) as JsonObject[]) for (const loc of locales(e)) delete (loc as JsonObject).base_hash;
+  return doc;
+}
+
+/** The golden corpus lifted to V4 (cards only: every golden input is a card). */
+const goldenRoot = new URL("../../../fixtures/golden/inputs/", import.meta.url);
+const golden: JsonObject[] = readdirSync(goldenRoot).filter((f) => f.endsWith(".json")).sort()
+  .map((f) => liftJson(JSON.parse(readFileSync(new URL(f, goldenRoot), "utf8"))).doc);
+/** Optional data fields a mutation may drop from a golden card (required ones stay, so the card stays valid).
+ * Known limitation (deferred, needs a lift-side record): `variables` is replaced but never dropped. With the field
+ * gone, the V3.1 export carries the card's risuai.defaultVariables unchanged and a re-upgrade brings the variables
+ * back. The export can't drop it: the V4 document can't tell "the user deleted the variables" from "they were never
+ * lifted" (Appendix F off, or its judgement rejected), where defaultVariables is RisuAI's own data to keep. */
+const OPTIONAL = ["nickname", "source", "creation_date", "modification_date", "depth_prompt", "rating", "license", "content_warnings",
+  "characters_adult", "narration", "user_pov", "talkativeness", "appearance", "picture_prompt", "voice", "language",
+  "localizations", "assets", "character_book", "scripts"];
+/** A golden card with some fields replaced by generated ones (cardArb's), some optional fields dropped, and some
+ * lorebook entries' text rewritten: realistic shapes the arbitrary cards alone don't reach. */
+const mutatedGolden = fc.record({
+  base: fc.constantFrom(...golden),
+  donor: cardArb,
+  replace: fc.subarray(["name", "description", "tags", "alternate_greetings", ...OPTIONAL, "variables", "extensions"]),
+  drop: fc.subarray(OPTIONAL),
+  contents: fc.array(content, { maxLength: 4 }),
+}).map(({ base, donor, replace, drop, contents }) => {
+  const doc = structuredClone(base);
+  const data = doc.data as JsonObject;
+  const from = donor.data as JsonObject;
+  for (const key of replace) {
+    if (Object.hasOwn(from, key)) data[key] = structuredClone(from[key]!);
+    else if (OPTIONAL.includes(key)) delete data[key];
+  }
+  for (const key of drop) delete data[key];
+  // As for cardArb: no nsfw or point-of-view tags (a 3.1 reader reads those as a rating and a user_pov).
+  data.tags = (data.tags as string[]).filter((t) => !POV.has(t.trim().toLowerCase()));
+  const entries = (data.character_book as JsonObject | undefined)?.entries;
+  // Known limitation (deferred, needs a lift-side record): the entry's text changes but its decorators stay. With a
+  // lifted SillyTavern entry's decorators removed, the V3.1 export still carries its ST settings (position, depth,
+  // probability, …) and a re-upgrade derives the decorators again. The export can't drop them: the V4 document can't
+  // tell "the user removed the decorators" from "they were never lifted" (Appendix F off, or its judgement rejected).
+  const rewrite = (e: JsonObject, text: string) => { e.content = serializeRun(withBodyText(parseRun(String(e.content ?? "")), text)); };
+  if (Array.isArray(entries)) contents.forEach((c, i) => { if (i < entries.length) rewrite(entries[i] as JsonObject, c); });
+  return withoutFingerprints(doc);
+});
+
+describe("mutations of the golden corpus: V4 → V3.1 (keep) → upgrade → V4", () => {
+  test("the corpus is there", () => expect(golden).toHaveLength(19));
+  test("restores every V4 field, with no loss", () => {
+    fc.assert(fc.property(mutatedGolden, (v4) => {
+      const v3 = json(writeCard(v4, { assets: {} }, "json", { target: "v31" }).bytes);
+      const back = liftJson(v3);
+      expect(comparable(back.doc)).toEqual(comparable(v4));
+      expect(back.report.changes.filter((c) => c.kind === "loss")).toEqual([]);
+    }), { numRuns: 300 });
+  });
+});
+
 describe("v4+v31 reads back as V4 with no loss; the companion is v4AsV3 of the card", () => {
   const FORMATS: OutputFormat[] = ["png", "charx"];
   for (const format of FORMATS) {
```

Modify `packages/core/test/lint-decorators.test.ts`:

```diff
diff --git a/packages/core/test/lint-decorators.test.ts b/packages/core/test/lint-decorators.test.ts
index b023c64..14197e5 100644
--- a/packages/core/test/lint-decorators.test.ts
+++ b/packages/core/test/lint-decorators.test.ts
@@ -111,14 +111,16 @@ describe("decorator-unknown-no-fallback (info, §9.2)", () => {
 describe("decorator-bad-value (error, §9.3)", () => {
   const ID = "decorator-bad-value";
   test("wrong shapes, fallbacks included", () => {
-    const doc = withEntries(entry({ content: "@@depth two\n@@@depth\n@@activate now\n@@role narrator\n@@additional_keys\nT" }));
-    expect(found(doc, ID).map((d) => [d.severity, d.message])).toEqual([
-      ["error", "@@depth takes a whole number."],
-      ["error", "@@depth takes a whole number."],
-      ["error", "@@activate takes no value."],
-      ["error", "@@role takes one of system, user, assistant."],
-      ["error", "@@additional_keys takes a list of keys."],
+    const doc = withEntries(entry({ content: "@@depth two\n@@@depth\n@@activate now\n@@role narrator\n@@additional_keys\n@@is_greeting x\nT" }));
+    expect(found(doc, ID).map((d) => [d.severity, d.specRef, d.message])).toEqual([
+      ["error", "§9.3", "@@depth takes a whole number."],
+      ["error", "§9.3", "@@depth takes a whole number."],
+      ["error", "§9.3", "@@activate takes no value."],
+      ["error", "§9.3", "@@role takes one of system, user, assistant."],
+      ["error", "§9.3, §8.6", "@@additional_keys takes a list of keys."],
+      ["error", "§9.3, §5.3", "@@is_greeting takes a whole number."],
     ]);
+    expect(found(doc, ID).every((d) => d.path === "/data/character_book/entries/0/content")).toBe(true);
   });
   test("good values, open enums and unknown decorators are fine", () => {
     const doc = withEntries(entry({ content: "@@depth -1\n@@role system\n@@position myapp_top\n@@probability 150\n@@additional_keys a,b\n@@whatever x y\nT" }));
```

- [ ] **Step 12: Run them, then everything.**

Run: `pnpm --filter @ccedit/core exec vitest run test/roundtrip-v31.test.ts test/lint-decorators.test.ts && pnpm typecheck && pnpm test`
Expected: `roundtrip-v31.test.ts` 10 passed (the corpus check and the 300-run golden property included); `lint-decorators.test.ts` 23 passed; typecheck clean; full suite `Test Files  99 passed (99)`, `Tests  1325 passed | 6 skipped (1331)`.

- [ ] **Step 13: Commit.**

```bash
git add packages/core/test/roundtrip-v31.test.ts packages/core/test/lint-decorators.test.ts
git commit -m "Core tests: round-trip property over mutations of the golden corpus; bad-value diagnostics assert specRef"
```

### Task 2: Workspace: record `origin`, optional original, backup format 2, `createBlank`, `extractLorebook`, authored export

**Goal:** The workspace stores records made in the editor (a blank card or lorebook, a card's extracted lorebook) with an `origin` and no original, backs them up and restores them (backup format 2, format 1 still read), refuses original-only operations on them with `NoOriginalError`, and exports them under a name built from the card's name with provenance that records the origin and no file name.

**Depends on:** Task 1 (`blankCard`, `blankLorebook`, `authoredProvenance`, `baseNameFor`, the `Provenance` union, all exported from `@ccedit/core`).

**Files:**
- Modify: `packages/workspace/src/types.ts` (`Origin`, `originOf`, `authoredForm`; `CardSummary.origin`, `CardRecord.origin` / `extractedFrom`; `StoredCard.original` optional)
- Modify: `packages/workspace/src/summary.ts` (the summary carries the record's origin)
- Modify: `packages/workspace/src/store.ts` (putCard contract: no original deletes a stored one), `packages/workspace/src/memory-store.ts`, `packages/workspace/src/idb-store.ts`
- Modify: `packages/workspace/src/backup.ts` (`BACKUP_FORMAT = 2`; card.json without `original` for authored records; origin / extractedFrom checked on restore)
- Modify: `packages/workspace/src/export.ts` (`ExportItem.original` optional + `origin`; authored provenance and output base)
- Modify: `packages/workspace/src/workspace.ts` (`NoOriginalError`, `ExtractError`, `createBlank`, `extractLorebook`, original-only operations refuse authored records, export/backup/restore without an original)
- Modify: `packages/workspace/src/index.ts` (export `ExtractError`, `NoOriginalError`)
- Modify: `packages/workspace/test/store-contract.ts`, `packages/workspace/test/backup.test.ts` (format 2; "newer" is now format 3)
- Test: `packages/workspace/test/authoring.test.ts`

**Acceptance Criteria:**
- [ ] `createBlank("card")` / `createBlank("lorebook")` store a record with `origin: "new"`, no original, no binaries, no `upgrade`; its summary has `origin: "new"` and `form` `"v4"` / `"lorebook-v4"`, `hasImage: false`; `listChanged` is emitted; the document validates with no errors.
- [ ] `createBlank` and `extractLorebook` reject with `ReadOnlyWorkspaceError` on a read-only store and with `NotEditorError` when the write check says no; nothing is stored.
- [ ] `extractLorebook(id)` runs through the source card's `#exclusive` queue and creates a `lorebook_v4` record (`origin: "extracted"`, `extractedFrom: { id, name }`) whose `data` deep-equals the card's `data.character_book` (entries, entry ids, decorators, book-level localizations, extensions); a book without a name gets "‹card name› lorebook" ("Lorebook" when the card has no name). The source card is unchanged, gets no undo step and no pending save.
- [ ] No book (or a lorebook record) → `ExtractError` with `reason: "no-book"`; an empty `entries` → `reason: "no-entries"`; nothing is created.
- [ ] `original`, `downloadOriginal`, `reset`, `reupgrade` and `takeReupgrade` on an authored record reject with `NoOriginalError` ("This card was made in the editor, so it has no original file.").
- [ ] Backups are format 2: an authored record has `card.json` with no `original` and no `original/` folder; restore brings back `origin` and `extractedFrom` (keep-both too). A format 1 backup restores, its records read as imported. Format 3 is refused with "This backup was made by a newer version of the editor (format 3); this one reads format 2." An authored record with an original, an imported one without, an unknown origin or a malformed `extractedFrom` fails only that card.
- [ ] Exporting an authored record names the file `outputName(baseNameFor(card name), …)` ("untitled" for no name) and, with provenance, writes `{ origin, form, converter }` (no `fileName`, no `sha256`); `previewExport` works on authored records. Imported cards export exactly as before.
- [ ] A Store's `putCard` without an original stores none and deletes an original stored under that id (both stores).

**Verify:** `pnpm vitest run packages/workspace/test/authoring.test.ts packages/workspace/test/backup.test.ts packages/workspace/test/memory-store.test.ts packages/workspace/test/idb-store.test.ts` → 4 files, 77 tests pass; `pnpm vitest run --project workspace` → 274 tests pass; `pnpm typecheck` exits 0; `pnpm test` passes.

**Steps:**

- [ ] **Step 1: Write the failing tests**

Create `packages/workspace/test/authoring.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { CORE_VERSION, getAt, validate, type JsonObject } from "@ccedit/core";
import { MANIFEST } from "../src/backup.ts";
import { MemoryStore } from "../src/memory-store.ts";
import { originOf } from "../src/types.ts";
import { ExtractError, NoOriginalError, NotEditorError, ReadOnlyWorkspaceError, Workspace, type WorkspaceEvent } from "../src/workspace.ts";
import { FlakyStore } from "./flaky-store.ts";
import { jsonFile, v3Card } from "./fixtures.ts";

const NOW = "2026-11-23T12:00:00.000Z";

async function open(store: MemoryStore = new MemoryStore(), prefix = "id") {
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `${prefix}-${++n}`, now: () => NOW, autosaveMs: 10 });
  return { ws, store };
}

const dataOf = (card: JsonObject | undefined): JsonObject => (card?.data ?? {}) as JsonObject;

/** A V4 card whose book carries everything extraction must keep: a name, entry ids, decorators, book-level
 * localizations and extensions on the book and on an entry. */
const withBook = (book: JsonObject | undefined, name = "Kaylee"): JsonObject => ({
  spec: "chara_card_v4",
  spec_version: "4.0",
  data: {
    name, creator: "sam", character_version: "1", tags: [], description: "A mechanic.", personality: "", scenario: "",
    mes_example: "", system_prompt: "", post_history_instructions: "", first_mes: "Hi.", alternate_greetings: [],
    group_only_greetings: [], creator_notes: "", extensions: {},
    ...(book ? { character_book: book } : {}),
  },
});

const BOOK: JsonObject = {
  name: "Serenity",
  description: "The ship.",
  localizations: { fr: { name: "Sérénité", description: "Le vaisseau." } },
  extensions: { "x-tool": { keep: [1, 2] } },
  entries: [
    { id: "e-1", keys: ["engine"], use_regex: false, enabled: true, content: "@@depth 2\nThe engine hums.", insertion_order: 0, extensions: { "x-tool": "entry" } },
    { id: "e-2", keys: ["captain"], use_regex: false, enabled: false, content: "Mal.", insertion_order: 1, extensions: {} },
  ],
};

describe("createBlank", () => {
  test("a blank card: origin new, form v4, no original, no binaries, no sidecar; it validates", async () => {
    const { ws, store } = await open();
    const events: WorkspaceEvent[] = [];
    ws.on((e) => events.push(e));
    const id = await ws.createBlank("card");
    expect(id).toBe("id-1");
    const record = (await ws.card(id))!;
    expect(record.kind).toBe("card");
    expect(record.origin).toBe("new");
    expect(record.upgrade).toBeUndefined();
    expect(record.card.spec).toBe("chara_card_v4");
    expect(validate(record.card, "card").filter((d) => d.severity === "error")).toEqual([]);
    expect(record.summary).toMatchObject({ id, kind: "card", name: "", form: "v4", origin: "new", pending: 0, errors: 0, hasImage: false, updatedAt: NOW });
    expect(await store.getOriginal(id)).toBeUndefined();
    expect(await store.getBinaries(id)).toEqual({ assets: {} });
    expect((await store.getRecord(id))?.origin).toBe("new");
    expect((await ws.summaries()).map((s) => [s.id, s.origin])).toEqual([[id, "new"]]);
    expect(events).toContainEqual({ type: "listChanged" });
  });

  test("a blank lorebook: kind lorebook, form lorebook-v4", async () => {
    const { ws } = await open();
    const id = await ws.createBlank("lorebook");
    const record = (await ws.card(id))!;
    expect(record.kind).toBe("lorebook");
    expect(record.card.spec).toBe("lorebook_v4");
    expect(validate(record.card, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
    expect(record.summary).toMatchObject({ kind: "lorebook", form: "lorebook-v4", origin: "new" });
  });

  test("edits, undo and redo work; after a reload the card is read back with its origin", async () => {
    const { ws, store } = await open();
    const id = await ws.createBlank("card");
    await ws.edit(id, [{ op: "replace", path: "/data/name", value: "Zoe" }], "Rename");
    expect(await ws.undo(id)).toBe(true);
    expect(await ws.redo(id)).toBe(true);
    await ws.flush();
    expect(dataOf((await store.getRecord(id))?.card).name).toBe("Zoe");
    await ws.reload();
    expect((await ws.summaries())[0]).toMatchObject({ id, name: "Zoe", origin: "new", form: "v4" });
    expect((await ws.card(id))?.origin).toBe("new");
  });

  test("refused on a read-only workspace and when this tab is no longer the editor; nothing is stored", async () => {
    const flaky = new FlakyStore();
    flaky.readOnly = true;
    const { ws } = await open(flaky);
    await expect(ws.createBlank("card")).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
    const other = await open();
    other.ws.setWriteCheck(() => false);
    await expect(other.ws.createBlank("lorebook")).rejects.toBeInstanceOf(NotEditorError);
    expect(await other.store.listSummaries()).toEqual([]);
    expect(await other.ws.summaries()).toEqual([]);
  });

  test("original, download, reset and re-upgrade throw NoOriginalError", async () => {
    const { ws } = await open();
    const id = await ws.createBlank("card");
    await expect(ws.original(id)).rejects.toBeInstanceOf(NoOriginalError);
    await expect(ws.downloadOriginal(id)).rejects.toBeInstanceOf(NoOriginalError);
    await expect(ws.reset(id)).rejects.toBeInstanceOf(NoOriginalError);
    await expect(ws.reupgrade(id)).rejects.toBeInstanceOf(NoOriginalError);
    await expect(ws.takeReupgrade(id, [])).rejects.toBeInstanceOf(NoOriginalError);
    expect(new NoOriginalError().message).toBe("This card was made in the editor, so it has no original file.");
  });

  test("an imported card reads as imported: no origin field is stored, originOf says imported", async () => {
    const { ws } = await open();
    const [id] = (await ws.importFiles([jsonFile("k.json", v3Card())])).imported;
    const record = (await ws.card(id!))!;
    expect(record.origin).toBeUndefined();
    expect(record.summary.origin).toBeUndefined();
    expect(originOf(record)).toBe("imported");
    expect(originOf(record.summary)).toBe("imported");
    expect(originOf({ origin: "extracted" })).toBe("extracted");
  });
});

describe("extractLorebook", () => {
  test("copies the book exactly into a new lorebook; the source card is unchanged and gets no undo step", async () => {
    const { ws, store } = await open();
    const [source] = (await ws.importFiles([jsonFile("kaylee.json", withBook(BOOK))])).imported;
    const before = structuredClone((await ws.card(source!))!.card);
    const id = await ws.extractLorebook(source!);
    expect(id).toBe("id-2");
    const record = (await ws.card(id))!;
    expect(record.kind).toBe("lorebook");
    expect(record.origin).toBe("extracted");
    expect(record.extractedFrom).toEqual({ id: source, name: "Kaylee" });
    expect(record.card).toEqual({ spec: "lorebook_v4", spec_version: "4.0", data: BOOK });
    expect(validate(record.card, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
    expect(record.summary).toMatchObject({ kind: "lorebook", name: "Serenity", form: "lorebook-v4", origin: "extracted", hasImage: false });
    expect(await store.getOriginal(id)).toBeUndefined();
    expect((await ws.card(source!))!.card).toEqual(before);
    expect(ws.canUndo(source!)).toBe(false);
    expect(ws.unsaved()).not.toContain(source);
    // A copy: editing the lorebook leaves the card's book alone.
    await ws.edit(id, [{ op: "replace", path: "/data/entries/0/content", value: "Changed." }], "Edit");
    expect(getAt((await ws.card(source!))!.card, "/data/character_book/entries/0/content")).toBe("@@depth 2\nThe engine hums.");
  });

  test("a book without a name is named after the card", async () => {
    const { ws } = await open();
    const { name: _name, ...unnamed } = BOOK;
    const [source] = (await ws.importFiles([jsonFile("k.json", withBook(unnamed, "River"))])).imported;
    const id = await ws.extractLorebook(source!);
    expect(dataOf((await ws.card(id))!.card).name).toBe("River lorebook");
    expect((await ws.card(id))!.summary.name).toBe("River lorebook");
    const [blank] = (await ws.importFiles([jsonFile("b.json", withBook({ ...unnamed, name: "" }, ""))])).imported;
    expect(dataOf((await ws.card(await ws.extractLorebook(blank!)))!.card).name).toBe("Lorebook");
  });

  test("no book, no entries, or a lorebook: ExtractError with the reason; nothing is created", async () => {
    const { ws } = await open();
    const { imported } = await ws.importFiles([
      jsonFile("none.json", withBook(undefined, "None")),
      jsonFile("empty.json", withBook({ ...BOOK, entries: [] }, "Empty")),
    ]);
    const book = await ws.createBlank("lorebook");
    const reason = (p: Promise<unknown>) => p.then(() => "resolved", (e: unknown) => (e instanceof ExtractError ? e.reason : String(e)));
    expect(await reason(ws.extractLorebook(imported[0]!))).toBe("no-book");
    expect(await reason(ws.extractLorebook(imported[1]!))).toBe("no-entries");
    expect(await reason(ws.extractLorebook(book))).toBe("no-book");
    expect(new ExtractError("no-book").message).toBe("This card has no lorebook to extract.");
    expect(new ExtractError("no-entries").message).toBe("This card's lorebook has no entries to extract.");
    expect((await ws.summaries()).length).toBe(3);
  });

  test("refused read-only and when this tab is no longer the editor", async () => {
    const { ws, store } = await open();
    const [source] = (await ws.importFiles([jsonFile("k.json", withBook(BOOK))])).imported;
    ws.setWriteCheck(() => false);
    await expect(ws.extractLorebook(source!)).rejects.toBeInstanceOf(NotEditorError);
    expect((await store.listSummaries()).length).toBe(1);
    const flaky = new FlakyStore();
    const ro = await open(flaky);
    const [other] = (await ro.ws.importFiles([jsonFile("k.json", withBook(BOOK))])).imported;
    flaky.readOnly = true;
    await expect(ro.ws.extractLorebook(other!)).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  });

  test("runs after the source card's queued operations: an edit made before it is part of the copy", async () => {
    const { ws } = await open();
    const [source] = (await ws.importFiles([jsonFile("k.json", withBook(BOOK))])).imported;
    const adding = ws.addAsset(source!, { name: "a.png", bytes: new Uint8Array([1]), type: "emotion" });
    await ws.edit(source!, [{ op: "replace", path: "/data/character_book/entries/1/content", value: "Malcolm." }], "Edit");
    const id = await ws.extractLorebook(source!);
    await adding;
    expect(getAt((await ws.card(id))!.card, "/data/entries/1/content")).toBe("Malcolm.");
    await ws.remove([source!]);
    await expect(ws.extractLorebook(source!)).rejects.toThrow(/no card/);
  });
});

describe("backup format 2", () => {
  async function mixed() {
    const { ws } = await open();
    const [imported] = (await ws.importFiles([jsonFile("kaylee.json", withBook(BOOK))])).imported;
    const blank = await ws.createBlank("card");
    await ws.edit(blank, [{ op: "replace", path: "/data/name", value: "Zoe" }], "Rename");
    const extracted = await ws.extractLorebook(imported!);
    await ws.flush();
    return { ws, imported: imported!, blank, extracted };
  }

  test("authored records are backed up without an original and restore with their origin", async () => {
    const { ws, imported, blank, extracted } = await mixed();
    const { bytes } = await ws.backup();
    const files = unzipSync(bytes);
    expect(JSON.parse(strFromU8(files[MANIFEST]!)).format).toBe(2);
    expect(Object.keys(files).filter((p) => p.startsWith(`cards/${blank}/`))).toEqual([`cards/${blank}/card.json`]);
    const cardFile = JSON.parse(strFromU8(files[`cards/${extracted}/card.json`]!));
    expect(cardFile.original).toBeUndefined();
    expect(cardFile.record.origin).toBe("extracted");
    expect(cardFile.record.extractedFrom).toEqual({ id: imported, name: "Kaylee" });
    const other = (await open(new MemoryStore(), "other")).ws;
    const result = await other.restore(bytes, async () => "keep-both");
    expect(result).toEqual({ imported: [imported, extracted, blank], duplicates: [], failed: [] });
    for (const id of [imported, blank, extracted]) expect(await other.card(id)).toEqual(await ws.card(id));
    expect((await other.summaries()).map((s) => [s.name, s.origin ?? "imported", s.form])).toEqual([
      ["Kaylee", "imported", "v4"],
      ["Serenity", "extracted", "lorebook-v4"],
      ["Zoe", "new", "v4"],
    ]);
    await expect(other.original(blank)).rejects.toBeInstanceOf(NoOriginalError);
    expect((await other.original(imported))?.fileName).toBe("kaylee.json");
    // Keep both: an authored card restored under a new id stays authored.
    const again = await other.restore(bytes, async () => "keep-both");
    expect(again.failed).toEqual([]);
    expect((await other.card(again.imported[2]!))?.origin).toBe("new");
  });

  test("a format 1 backup still restores; its records read as imported", async () => {
    const { ws } = await open();
    await ws.importFiles([jsonFile("kaylee.json", v3Card())]);
    const files = unzipSync((await ws.backup()).bytes);
    const manifest = JSON.parse(strFromU8(files[MANIFEST]!));
    files[MANIFEST] = strToU8(JSON.stringify({ ...manifest, format: 1 }));
    const other = (await open(new MemoryStore(), "other")).ws;
    const result = await other.restore(zipSync(files), async () => "replace");
    expect(result.failed).toEqual([]);
    const record = (await other.card("id-1"))!;
    expect(originOf(record)).toBe("imported");
    expect((await other.original("id-1"))?.fileName).toBe("kaylee.json");
  });

  test("a newer format is refused with the newer-version message", async () => {
    const { ws } = await open();
    const newer = zipSync({ [MANIFEST]: strToU8(JSON.stringify({ format: 3, created: "", cards: [] })) });
    await expect(ws.restore(newer, async () => "replace")).rejects.toThrow("This backup was made by a newer version of the editor (format 3); this one reads format 2.");
  });

  test("origin and original must agree; a bad origin fails only that card", async () => {
    const { ws, imported, blank, extracted } = await mixed();
    const files = unzipSync((await ws.backup()).bytes);
    const edit = (id: string, change: (f: { record: JsonObject; original?: JsonObject }) => void) => {
      const f = JSON.parse(strFromU8(files[`cards/${id}/card.json`]!));
      change(f);
      files[`cards/${id}/card.json`] = strToU8(JSON.stringify(f));
    };
    edit(imported, (f) => { f.record.origin = "new"; });
    edit(blank, (f) => { f.record.origin = "imported"; });
    edit(extracted, (f) => { f.record.extractedFrom = { id: 3 }; });
    const other = (await open(new MemoryStore(), "other")).ws;
    const result = await other.restore(zipSync(files), async () => "replace");
    expect(result.imported).toEqual([]);
    expect(result.failed).toEqual([
      { fileName: `cards/${imported}`, reason: "card.json has an original, but the card was made in the editor." },
      { fileName: `cards/${extracted}`, reason: "card.json has an extractedFrom that isn't an id and a name." },
      { fileName: `cards/${blank}`, reason: "card.json has no original file name or fingerprint." },
    ]);
    edit(imported, (f) => { f.record.origin = "copied"; });
    expect((await other.restore(zipSync(files), async () => "replace")).failed[0]).toEqual({ fileName: `cards/${imported}`, reason: 'card.json has an unknown origin "copied".' });
  });
});

describe("export of authored records", () => {
  test("the name comes from the card's name; provenance records origin and no file name", async () => {
    const { ws } = await open();
    const id = await ws.createBlank("card");
    await ws.edit(id, [{ op: "replace", path: "/data/name", value: "Sir Reginald / the 3rd" }], "Rename");
    const { files, failed } = await ws.exportCards([id], { format: "json", target: "v4", provenance: true });
    expect(failed).toEqual([]);
    expect(files.map((f) => f.name)).toEqual(["Sir-Reginald-the-3rd.v4.json"]);
    const written = JSON.parse(strFromU8(files[0]!.bytes));
    expect(written.data.extensions.ccedit.source).toEqual({ origin: "new", form: "v4", converter: CORE_VERSION });
    const v31 = await ws.exportCards([id], { format: "json", target: "v31", provenance: false });
    expect(v31.files.map((f) => f.name)).toEqual(["Sir-Reginald-the-3rd.v31.json"]);
  });

  test("an unnamed card is 'untitled'; two of them in one zip are told apart as usual", async () => {
    const { ws } = await open();
    const a = await ws.createBlank("card");
    const b = await ws.createBlank("card");
    expect((await ws.exportCards([a], { format: "json", target: "v4", provenance: false })).files[0]!.name).toBe("untitled.v4.json");
    const zip = await ws.exportCards([a, b], { format: "json", target: "v4", provenance: false });
    expect(Object.keys(unzipSync(zip.files[0]!.bytes)).sort()).toEqual(["untitled.v4-2.json", "untitled.v4.json"]);
  });

  test("an extracted lorebook exports as JSON with origin extracted; previewExport works without an original", async () => {
    const { ws } = await open();
    const [source] = (await ws.importFiles([jsonFile("kaylee.json", withBook(BOOK))])).imported;
    const id = await ws.extractLorebook(source!);
    const { files } = await ws.exportCards([id], { format: "png", target: "v4", provenance: true });
    expect(files.map((f) => f.name)).toEqual(["Serenity.v4.json"]);
    expect(JSON.parse(strFromU8(files[0]!.bytes)).data.extensions.ccedit.source).toEqual({ origin: "extracted", form: "lorebook-v4", converter: CORE_VERSION });
    const changes = await ws.previewExport(id, { format: "json", target: "v4", provenance: true });
    expect(changes.map((c) => c.kind)).not.toContain("loss");
    // An imported card still takes its name from the original's file name.
    expect((await ws.exportCards([source!], { format: "json", target: "v4", provenance: false })).files[0]!.name).toBe("kaylee.v4.json");
  });
});
```

Each block below is a unified diff against the file as the earlier tasks leave it. Apply it from the repo root with `git apply` (for example `git apply <<'PATCH'` … `PATCH`), or make the same edits by hand.

`packages/workspace/test/store-contract.ts`:

```diff
diff --git a/packages/workspace/test/store-contract.ts b/packages/workspace/test/store-contract.ts
index 0df2e81..b4c3358 100644
--- a/packages/workspace/test/store-contract.ts
+++ b/packages/workspace/test/store-contract.ts
@@ -94,6 +94,20 @@ export function storeContract(name: string, make: () => Promise<Store>): void {
       expect(await store.getBinaries("a")).toEqual({ assets: { "__asset:new": new Uint8Array([2]) } });
     });
 
+    test("putCard without an original stores none, and drops the original of a card it replaces", async () => {
+      const store = await make();
+      const { original: _none, ...authored } = storedCard("a", { sha256: "aaa" });
+      await store.putCard(authored);
+      expect(await store.getRecord("a")).toEqual(authored.record);
+      expect(await store.getOriginal("a")).toBeUndefined();
+      await store.putCard(storedCard("b", { sha256: "bbb" }));
+      const { original: _gone, ...replacement } = storedCard("b", { name: "Made here" });
+      await store.putCard(replacement);
+      expect((await store.getRecord("b"))?.summary.name).toBe("Made here");
+      expect(await store.getOriginal("b")).toBeUndefined();
+      expect(await store.findBySha256("bbb")).toBeUndefined();
+    });
+
     test("putRecord writes only the record", async () => {
       const store = await make();
       const card = storedCard("a", { image: true });
```

`packages/workspace/test/backup.test.ts`:

```diff
diff --git a/packages/workspace/test/backup.test.ts b/packages/workspace/test/backup.test.ts
index 06f572f..1fd66e6 100644
--- a/packages/workspace/test/backup.test.ts
+++ b/packages/workspace/test/backup.test.ts
@@ -46,7 +46,7 @@ describe("backup", () => {
     expect(name).toBe("ccedit-backup-2026-11-22.zip");
     const files = unzipSync(bytes);
     const manifest = JSON.parse(new TextDecoder().decode(files[MANIFEST]));
-    expect(manifest).toEqual({ format: 1, created: "2026-11-22T12:00:00.000Z", cards: ["id-1", "id-2"] });
+    expect(manifest).toEqual({ format: 2, created: "2026-11-22T12:00:00.000Z", cards: ["id-1", "id-2"] });
     expect(Object.keys(files).sort()).toEqual([
       "cards/id-1/binaries/embeded%3A%2F%2Fassets%2Femotion%2Fimages%2Fsmile%2Epng.bin",
       "cards/id-1/binaries/image.bin",
@@ -99,7 +99,7 @@ describe("backup", () => {
 
   test("a newer format, or a file that isn't a backup, is refused", async () => {
     const ws = await fresh();
-    const newer = zipSync({ [MANIFEST]: strToU8(JSON.stringify({ format: 2, created: "", cards: [] })) });
+    const newer = zipSync({ [MANIFEST]: strToU8(JSON.stringify({ format: 3, created: "", cards: [] })) });
     await expect(ws.restore(newer, async () => "replace")).rejects.toThrow(/newer version/);
     await expect(ws.restore(new Uint8Array([1, 2, 3]), async () => "replace")).rejects.toBeInstanceOf(BackupError);
     await expect(ws.restore(zipSync({ "x.txt": strToU8("hi") }), async () => "replace")).rejects.toBeInstanceOf(BackupError);
```

- [ ] **Step 2: Run them and watch them fail**

Run: `pnpm vitest run packages/workspace/test/authoring.test.ts packages/workspace/test/backup.test.ts packages/workspace/test/memory-store.test.ts packages/workspace/test/idb-store.test.ts`
Expected: `Tests  20 failed | 57 passed (77)`: all 18 tests of authoring.test.ts (`ws.createBlank is not a function`, `originOf is not a function`, `ws.extractLorebook is not a function`, …), backup.test.ts "layout of spec §4.4" (format 1, expected 2) and the MemoryStore contract test "putCard without an original stores none, …". (The IdbStore contract test passes already: fake-indexeddb stores the `undefined` original; the explicit delete below is still what the contract means.)

- [ ] **Step 3: Implement**

Each block below is a unified diff against the file as the earlier tasks leave it. Apply it from the repo root with `git apply` (for example `git apply <<'PATCH'` … `PATCH`), or make the same edits by hand.

`packages/workspace/src/types.ts`:

```diff
diff --git a/packages/workspace/src/types.ts b/packages/workspace/src/types.ts
index 8f18df6..9cc97ae 100644
--- a/packages/workspace/src/types.ts
+++ b/packages/workspace/src/types.ts
@@ -25,6 +25,20 @@ export interface UpgradeSidecar {
   decisions: Record<string, Decision>;
 }
 
+/** Where a record came from: an imported file (which the workspace keeps as its original), a blank document made
+ * in the editor, or a card's lorebook extracted as a lorebook of its own. Only an imported record has an original. */
+export type Origin = "imported" | "new" | "extracted";
+
+/** A record's or summary's origin: absent (every record stored before phase 4, and every import) reads as "imported". */
+export function originOf(r: { origin?: Origin | undefined }): Origin {
+  return r.origin ?? "imported";
+}
+
+/** The source form a record made in the editor is listed (and its provenance recorded) with: V4 from the start. */
+export function authoredForm(kind: "card" | "lorebook"): "v4" | "lorebook-v4" {
+  return kind === "lorebook" ? "lorebook-v4" : "v4";
+}
+
 export interface CardSummary {
   id: CardId;
   kind: "card" | "lorebook";
@@ -38,6 +52,8 @@ export interface CardSummary {
   /** Bumped each time the card's binaries are replaced (reset, restore "replace"), so thumbnails reload then and
    * only then. Absent (summaries stored before it existed, fresh imports) reads as 0. */
   imageRev?: number;
+  /** The record's origin; absent reads as "imported" (originOf). */
+  origin?: Origin;
 }
 
 export interface CardRecord {
@@ -49,11 +65,16 @@ export interface CardRecord {
   /** Binary keys the Assets tab wrote or let go of (added, replaced, removed). One that no asset of the card refers to
    * stays in the workspace (so undo can bring its asset back) but is left out of exports, as a listed loss. */
   assetFiles?: string[];
+  /** Absent reads as "imported" (originOf). "new" and "extracted" records have no original. */
+  origin?: Origin;
+  /** The card a lorebook was extracted from, as it was named then; for display only (nothing follows the link). */
+  extractedFrom?: { id: CardId; name: string };
 }
 
 export interface StoredCard {
   record: CardRecord;
-  original: OriginalRecord;
+  /** Present exactly when the record's origin is "imported". */
+  original?: OriginalRecord;
   binaries: Binaries;
 }
 
```

`packages/workspace/src/summary.ts`:

```diff
diff --git a/packages/workspace/src/summary.ts b/packages/workspace/src/summary.ts
index 253705b..b14c4d6 100644
--- a/packages/workspace/src/summary.ts
+++ b/packages/workspace/src/summary.ts
@@ -3,7 +3,8 @@ import type { CardRecord, CardSummary } from "./types.ts";
 
 const text = (v: unknown): string => (typeof v === "string" ? v : "");
 
-/** The card-list row of a record: name and creator from the card, pending judgements, validate() error count. */
+/** The card-list row of a record: name and creator from the card, pending judgements, validate() error count, and
+ * the record's origin when it has one. */
 export function summarize(record: Omit<CardRecord, "summary">, base: Pick<CardSummary, "form" | "hasImage" | "updatedAt" | "imageRev">): CardSummary {
   const data: JsonObject = isObject(record.card.data) ? record.card.data : {};
   return {
@@ -17,5 +18,6 @@ export function summarize(record: Omit<CardRecord, "summary">, base: Pick<CardSu
     updatedAt: base.updatedAt,
     hasImage: base.hasImage,
     ...(base.imageRev !== undefined ? { imageRev: base.imageRev } : {}),
+    ...(record.origin !== undefined ? { origin: record.origin } : {}),
   };
 }
```

`packages/workspace/src/store.ts`:

```diff
diff --git a/packages/workspace/src/store.ts b/packages/workspace/src/store.ts
index 72f3d7b..17f0c3e 100644
--- a/packages/workspace/src/store.ts
+++ b/packages/workspace/src/store.ts
@@ -12,7 +12,8 @@ export interface StoreFallback {
 
 /**
  * Where cards rest. Every method resolves with copies: changing a returned object never changes what is stored.
- * - putCard writes a whole NEW card: record, original and binaries in one transaction. On an existing id it is only
+ * - putCard writes a whole NEW card: record, original (none for a record made in the editor) and binaries in one
+ *   transaction; without an original, an original stored under that id is deleted. On an existing id it is only
  *   for replacing the whole card (restore "replace" = remove + import); it must never be used to update an existing
  *   card's record or binaries (use putRecord / replaceCard, which leave the original untouched; spec §4.2: an
  *   originals record is written once, at import, and deleted only on removal). If it fails, nothing of it is stored
```

`packages/workspace/src/memory-store.ts`:

```diff
diff --git a/packages/workspace/src/memory-store.ts b/packages/workspace/src/memory-store.ts
index dae47d7..cd0c1e0 100644
--- a/packages/workspace/src/memory-store.ts
+++ b/packages/workspace/src/memory-store.ts
@@ -49,7 +49,8 @@ export class MemoryStore implements Store {
     const { record, original, binaries } = structuredClone(card);
     const id = record.id;
     this.#records.set(id, record);
-    this.#originals.set(id, original);
+    if (original) this.#originals.set(id, original);
+    else this.#originals.delete(id);
     this.#binaries.set(id, new Map(binaryEntries(binaries)));
   }
 
```

`packages/workspace/src/idb-store.ts`:

```diff
diff --git a/packages/workspace/src/idb-store.ts b/packages/workspace/src/idb-store.ts
index 4b3244b..68b2cc0 100644
--- a/packages/workspace/src/idb-store.ts
+++ b/packages/workspace/src/idb-store.ts
@@ -241,7 +241,8 @@ export class IdbStore implements Store {
     const id = card.record.id;
     await this.#write(async (tx) => {
       await tx.objectStore("cards").put(card.record, id);
-      await tx.objectStore("originals").put(card.original, id);
+      if (card.original) await tx.objectStore("originals").put(card.original, id);
+      else await tx.objectStore("originals").delete(id);
       await this.#replaceBinaries(tx, id, card.binaries);
     });
   }
```

`packages/workspace/src/backup.ts`:

```diff
diff --git a/packages/workspace/src/backup.ts b/packages/workspace/src/backup.ts
index 862985c..5e18356 100644
--- a/packages/workspace/src/backup.ts
+++ b/packages/workspace/src/backup.ts
@@ -4,9 +4,10 @@ import { bytesToHex } from "@noble/hashes/utils.js";
 import { isObject } from "@ccedit/core";
 import { binariesFrom, binaryEntries } from "./store.ts";
 import { summarize } from "./summary.ts";
-import type { CardId, CardRecord, OriginalRecord, StoredCard, UpgradeSidecar } from "./types.ts";
+import { authoredForm, originOf, type CardId, type CardRecord, type OriginalRecord, type StoredCard, type UpgradeSidecar } from "./types.ts";
 
-export const BACKUP_FORMAT = 1;
+/** 2: records may have an origin and, when made in the editor, no original. Format 1 backups still restore. */
+export const BACKUP_FORMAT = 2;
 export const MANIFEST = "ccedit-backup.json";
 
 export interface BackupManifest {
@@ -15,10 +16,11 @@ export interface BackupManifest {
   cards: CardId[];
 }
 
-/** What cards/<id>/card.json holds: the record without its sidecar, and the original without its bytes. */
+/** What cards/<id>/card.json holds: the record without its sidecar, and the original without its bytes (none for a
+ * record made in the editor). */
 interface CardFile {
   record: Omit<CardRecord, "upgrade">;
-  original: Omit<OriginalRecord, "bytes">;
+  original?: Omit<OriginalRecord, "bytes">;
 }
 
 export class BackupError extends Error {
@@ -68,13 +70,16 @@ export function backupZip(cards: readonly StoredCard[], created: string): Uint8A
     if (!ID.test(record.id)) throw new BackupError(`The card id ${JSON.stringify(record.id)} can't name a folder.`);
     const dir = `cards/${record.id}/`;
     const { upgrade, ...plain } = record;
-    const { bytes, ...meta } = original;
-    const cardFile: CardFile = { record: plain, original: meta };
-    files[`${dir}card.json`] = json(cardFile);
+    if (original) {
+      const { bytes, ...meta } = original;
+      files[`${dir}card.json`] = json({ record: plain, original: meta } satisfies CardFile);
+      // PNG and CHARX originals, pictures and assets are compressed already: store them (level 0), which keeps the
+      // main thread's zipping short.
+      files[`${dir}original/${originalName(original.fileName)}`] = original.container === "json" ? bytes : [bytes, STORED];
+    } else {
+      files[`${dir}card.json`] = json({ record: plain } satisfies CardFile);
+    }
     if (upgrade) files[`${dir}sidecar.json`] = json(upgrade);
-    // PNG and CHARX originals, pictures and assets are compressed already: store them (level 0), which keeps the
-    // main thread's zipping short.
-    files[`${dir}original/${originalName(original.fileName)}`] = original.container === "json" ? bytes : [bytes, STORED];
     for (const [key, data] of binaryEntries(binaries)) files[`${dir}binaries/${encodeKey(key)}`] = [data, STORED];
   }
   return zipSync(files);
@@ -92,6 +97,7 @@ const parse = (bytes: Uint8Array | undefined, what: string): unknown => {
 };
 
 const CHANGE_KINDS = new Set(["mechanical", "judgement", "loss", "info"]);
+const ORIGINS = new Set(["imported", "new", "extracted"]);
 const DECISION_KINDS = new Set(["accept", "reject", "edit"]);
 const isStringArray = (v: unknown): v is string[] => Array.isArray(v) && v.every((x) => typeof x === "string");
 
@@ -132,21 +138,22 @@ function readCard(files: Record<string, Uint8Array>, id: string): StoredCard {
   if (!ID.test(id)) throw new Error("The card id is not a plain id.");
   const dir = `cards/${id}/`;
   const cardFile = parse(files[`${dir}card.json`], "card.json");
-  if (!isObject(cardFile) || !isObject(cardFile.record) || !isObject(cardFile.original)) throw new Error("card.json has the wrong shape.");
+  if (!isObject(cardFile) || !isObject(cardFile.record) || (cardFile.original !== undefined && !isObject(cardFile.original))) throw new Error("card.json has the wrong shape.");
   const record = cardFile.record as unknown as Omit<CardRecord, "upgrade">;
-  const meta = cardFile.original as unknown as Omit<OriginalRecord, "bytes">;
   if (record.id !== id || (record.kind !== "card" && record.kind !== "lorebook") || !isObject(record.card) || !isObject(record.summary)) {
     throw new Error("card.json has the wrong shape.");
   }
-  if (typeof meta.fileName !== "string" || typeof meta.sha256 !== "string") throw new Error("card.json has no original file name or fingerprint.");
-  if (typeof meta.form !== "string") throw new Error("card.json has no source form for the original.");
+  // Format 1 records have no origin: they read as imported. Only an imported record has (and needs) an original.
+  if (record.origin !== undefined && !ORIGINS.has(record.origin)) throw new Error(`card.json has an unknown origin ${JSON.stringify(record.origin)}.`);
+  const ex = record.extractedFrom as unknown;
+  if (ex !== undefined && (!isObject(ex) || typeof ex.id !== "string" || typeof ex.name !== "string")) throw new Error("card.json has an extractedFrom that isn't an id and a name.");
+  const imported = originOf(record) === "imported";
+  if (!imported && cardFile.original !== undefined) throw new Error("card.json has an original, but the card was made in the editor.");
+  const original = imported ? readOriginal(files, dir, cardFile.original) : undefined;
   // The Assets tab's file keys (kept: backups keep removed asset files, so undo and a later export still know them).
   if (record.assetFiles !== undefined && (!isStringArray(record.assetFiles) || new Set(record.assetFiles).size !== record.assetFiles.length)) {
     throw new Error("card.json has assetFiles that aren't a list of distinct file keys.");
   }
-  const bytes = files[`${dir}original/${originalName(meta.fileName)}`];
-  if (!bytes) throw new Error("The original file is missing.");
-  if (bytesToHex(sha256(bytes)) !== meta.sha256) throw new Error("The original file doesn't match its fingerprint.");
   const sidecarBytes = files[`${dir}sidecar.json`];
   const upgrade = sidecarBytes ? checkSidecar(parse(sidecarBytes, "sidecar.json")) : undefined;
   const entries: [string, Uint8Array][] = [];
@@ -160,15 +167,26 @@ function readCard(files: Record<string, Uint8Array>, id: string): StoredCard {
   // The list row is recomputed from what was read (name, errors, pending, picture), never taken from the backup.
   const { summary: old, ...rest } = record;
   const plain = { ...rest, ...(upgrade ? { upgrade } : {}) };
-  const updatedAt = typeof old.updatedAt === "string" ? old.updatedAt : typeof meta.importedAt === "string" ? meta.importedAt : "";
+  const updatedAt = typeof old.updatedAt === "string" ? old.updatedAt : typeof original?.importedAt === "string" ? original.importedAt : "";
   const rev = old.imageRev;
   const summary = summarize(plain, {
-    form: meta.form,
+    form: original ? original.form : authoredForm(record.kind),
     hasImage: binaries.image !== undefined,
     updatedAt,
     ...(typeof rev === "number" && Number.isSafeInteger(rev) && rev >= 0 ? { imageRev: rev } : {}),
   });
-  return { record: { ...plain, summary }, original: { ...meta, bytes }, binaries };
+  return { record: { ...plain, summary }, ...(original ? { original } : {}), binaries };
+}
+
+/** An imported record's original from card.json's metadata and the original/ file, checked against its fingerprint. */
+function readOriginal(files: Record<string, Uint8Array>, dir: string, value: unknown): OriginalRecord {
+  const meta = (isObject(value) ? value : {}) as unknown as Omit<OriginalRecord, "bytes">;
+  if (typeof meta.fileName !== "string" || typeof meta.sha256 !== "string") throw new Error("card.json has no original file name or fingerprint.");
+  if (typeof meta.form !== "string") throw new Error("card.json has no source form for the original.");
+  const bytes = files[`${dir}original/${originalName(meta.fileName)}`];
+  if (!bytes) throw new Error("The original file is missing.");
+  if (bytesToHex(sha256(bytes)) !== meta.sha256) throw new Error("The original file doesn't match its fingerprint.");
+  return { ...meta, bytes };
 }
 
 /** Read a backup zip. Throws BackupError when the file as a whole can't be used; a bad card fails only itself. */
```

`packages/workspace/src/export.ts`:

```diff
diff --git a/packages/workspace/src/export.ts b/packages/workspace/src/export.ts
index 4d76351..b885102 100644
--- a/packages/workspace/src/export.ts
+++ b/packages/workspace/src/export.ts
@@ -1,7 +1,7 @@
 import { zipSync, type Zippable } from "fflate";
 import { STORED } from "./backup.ts";
-import { outputName, planCard, provenanceOf, writeCard, type Binaries, type Change, type WriteCardOptions, type JsonObject, type OutputFormat, type Target } from "@ccedit/core";
-import type { CardId, OriginalRecord } from "./types.ts";
+import { authoredProvenance, baseNameFor, isObject, outputName, planCard, provenanceOf, writeCard, type Binaries, type Change, type WriteCardOptions, type JsonObject, type OutputFormat, type Provenance, type Target } from "@ccedit/core";
+import { authoredForm, type CardId, type OriginalRecord } from "./types.ts";
 import type { ExportResult } from "./workspace.ts";
 
 export const EXPORT_ZIP = "ccedit-export.zip";
@@ -13,7 +13,23 @@ export interface ExportItem {
   kind: "card" | "lorebook";
   card: JsonObject;
   binaries: Binaries;
-  original: OriginalRecord;
+  /** The imported file; undefined for a record made in the editor ("new" or "extracted"), named after its card. */
+  original: OriginalRecord | undefined;
+  /** For a record without an original: what its provenance records. */
+  origin?: "new" | "extracted";
+}
+
+/** What an export records as the item's source: the original's, or (made in the editor) its origin and no file name. */
+function provenanceOfItem(item: ExportItem): Provenance {
+  return item.original ? provenanceOf(item.original) : authoredProvenance(item.origin ?? "new", authoredForm(item.kind));
+}
+
+/** The base an item's output name is built from: the original's file name, or the card's name (core baseNameFor,
+ * "untitled" when it has none) for a record made in the editor. */
+function baseOf(item: ExportItem): string {
+  if (item.original) return item.original.fileName;
+  const data = isObject(item.card.data) ? item.card.data : {};
+  return baseNameFor(typeof data.name === "string" ? data.name : "");
 }
 
 /** `name`, or `name` with -2, -3, … before its extension, whichever is not yet in `taken` (which it joins). */
@@ -50,9 +66,7 @@ function cardOptions(item: ExportItem, target: Target, options: ExportOptions):
   return {
     target,
     ...(options.v4Only ? { v4Only: options.v4Only } : {}),
-    ...(options.provenance
-      ? { provenance: provenanceOf(item.original) }
-      : {}),
+    ...(options.provenance ? { provenance: provenanceOfItem(item) } : {}),
   };
 }
 
@@ -76,7 +90,7 @@ export function exportCards(items: readonly ExportItem[], requested: number, opt
     const { format, target } = itemOutput(item.kind, options.format, options.target ?? "v4");
     try {
       const { bytes } = writeCard(item.card, item.binaries, format, cardOptions(item, target, options));
-      written.push({ name: uniqueName(outputName(item.original.fileName, item.kind, format, target), taken), bytes });
+      written.push({ name: uniqueName(outputName(baseOf(item), item.kind, format, target), taken), bytes });
     } catch (e) {
       failed.push({ id: item.id, name: item.name, reason: reason(e) });
     }
```

`packages/workspace/src/workspace.ts`:

```diff
diff --git a/packages/workspace/src/workspace.ts b/packages/workspace/src/workspace.ts
index ec3a0e3..7c5ac51 100644
--- a/packages/workspace/src/workspace.ts
+++ b/packages/workspace/src/workspace.ts
@@ -1,4 +1,4 @@
-import { applyPatch, diff, isPng, liftFile, pointer, ReadError, type Binaries, type Change, type DiffEntry, type Json, type JsonObject, type OutputFormat, type PatchOp, type Target } from "@ccedit/core";
+import { applyPatch, blankCard, blankLorebook, diff, isObject, isPng, liftFile, pointer, ReadError, type Binaries, type Change, type DiffEntry, type Json, type JsonObject, type OutputFormat, type PatchOp, type Target } from "@ccedit/core";
 import { ASSET_FILE_LIMIT, assetKey, assetsOf, contentMismatch, referenced, releasedLosses, sameBytes, splitName, withAssetFiles, withoutReleased } from "./asset-files.ts";
 import { Autosave } from "./autosave.ts";
 import { backupZip, readBackup, withId } from "./backup.ts";
@@ -11,7 +11,7 @@ import { liftOriginal, originalOf, recordOf, takeOps } from "./original-ops.ts";
 import { decisionStep, editOps, judgementOf, pendingInStep, rejectOps, requirePending } from "./review.ts";
 import { IMAGE_KEY, type Store, type StoreFallback } from "./store.ts";
 import { summarize } from "./summary.ts";
-import type { CardId, CardRecord, CardSummary, Decision, OriginalRecord, SaveState, StorageMode, StoredCard, UpgradeSidecar } from "./types.ts";
+import { authoredForm, originOf, type CardId, type CardRecord, type CardSummary, type Decision, type OriginalRecord, type SaveState, type StorageMode, type StoredCard, type UpgradeSidecar } from "./types.ts";
 
 export interface ImportResult {
   imported: CardId[];
@@ -74,6 +74,25 @@ export class LockWaitError extends WorkspaceError {
   }
 }
 
+/** The card was made in the editor (origin "new" or "extracted"): it has no original to show, download, reset to or
+ * re-upgrade from. */
+export class NoOriginalError extends WorkspaceError {
+  constructor() {
+    super("This card was made in the editor, so it has no original file.");
+    this.name = "NoOriginalError";
+  }
+}
+
+/** extractLorebook found nothing to extract: the card has no lorebook ("no-book"), or its lorebook has no entries. */
+export class ExtractError extends WorkspaceError {
+  readonly reason: "no-book" | "no-entries";
+  constructor(reason: "no-book" | "no-entries") {
+    super(reason === "no-book" ? "This card has no lorebook to extract." : "This card's lorebook has no entries to extract.");
+    this.name = "ExtractError";
+    this.reason = reason;
+  }
+}
+
 export class ReadOnlyWorkspaceError extends Error {
   constructor() {
     super("This workspace is read-only: it was saved by a newer version of the editor. Nothing can be changed here; back it up or use the newer version.");
@@ -167,10 +186,18 @@ export class Workspace {
     return (await this.#working(id))?.record;
   }
 
+  /** The imported file; undefined when it is missing. Throws NoOriginalError for a card made in the editor. */
   async original(id: CardId): Promise<OriginalRecord | undefined> {
+    this.#hasOriginal(id);
     return this.#store.getOriginal(id);
   }
 
+  /** Throws NoOriginalError when card `id` was made in the editor (its open record or list row says so). */
+  #hasOriginal(id: CardId): void {
+    const known = this.#open.get(id)?.record ?? this.#summaries.get(id);
+    if (known && originOf(known) !== "imported") throw new NoOriginalError();
+  }
+
   async binaries(id: CardId): Promise<Binaries> {
     return this.#store.getBinaries(id);
   }
@@ -283,6 +310,51 @@ export class Workspace {
     return result;
   }
 
+  /**
+   * Store a blank card or lorebook (core blankCard / blankLorebook) as a new record: origin "new", no original, no
+   * binaries, no upgrade review. Refused read-only, and (like restore) when this tab may no longer write.
+   */
+  async createBlank(kind: "card" | "lorebook"): Promise<CardId> {
+    this.#writable();
+    await this.#mayWrite("Nothing was created.");
+    const now = this.#now();
+    const card = kind === "card" ? blankCard(new Date(now)) : blankLorebook(new Date(now));
+    return this.#addAuthored({ id: this.#uuid(), kind, card, origin: "new" }, now);
+  }
+
+  /**
+   * Copy card `id`'s lorebook (data.character_book) into a new V4 lorebook, origin "extracted": entries, entry ids,
+   * decorators, book-level localizations and every extension unchanged; the name is the book's, or "<card name>
+   * lorebook" when it has none. The card itself is not changed (no edit, no undo step). Runs after the card's queued
+   * operations, so the copy is the card as they leave it. Throws ExtractError when there is no book or no entry.
+   */
+  async extractLorebook(id: CardId): Promise<CardId> {
+    this.#writable();
+    return this.#exclusive(id, async (w) => {
+      const source = w.record.card;
+      const data = isObject(source.data) ? source.data : {};
+      const book = w.record.kind === "card" ? data.character_book : undefined;
+      if (!isObject(book)) throw new ExtractError("no-book");
+      if (!Array.isArray(book.entries) || book.entries.length === 0) throw new ExtractError("no-entries");
+      const cardName = typeof data.name === "string" ? data.name : "";
+      const named = typeof book.name === "string" && book.name !== "";
+      const copy = structuredClone(book);
+      if (!named) copy.name = cardName ? `${cardName} lorebook` : "Lorebook";
+      await this.#mayWrite("Nothing was extracted.");
+      const card: JsonObject = { spec: "lorebook_v4", spec_version: "4.0", data: copy };
+      return this.#addAuthored({ id: this.#uuid(), kind: "lorebook", card, origin: "extracted", extractedFrom: { id, name: cardName } }, this.#now());
+    });
+  }
+
+  /** Store a record made in the editor (no original, no binaries) under its new id, and list it. */
+  async #addAuthored(base: Omit<CardRecord, "summary">, updatedAt: string): Promise<CardId> {
+    const record: CardRecord = { ...base, summary: summarize(base, { form: authoredForm(base.kind), hasImage: false, updatedAt }) };
+    await this.#store.putCard({ record, binaries: { assets: {} } });
+    this.#summaries.set(record.id, record.summary);
+    this.#events.emit({ type: "listChanged" });
+    return record.id;
+  }
+
   /** Apply `ops` to the working copy as one undoable step. A bad op throws and changes nothing. */
   async edit(id: CardId, ops: PatchOp[], label: string): Promise<void> {
     this.#writable();
@@ -601,6 +673,7 @@ export class Workspace {
   }
 
   async #original(id: CardId): Promise<OriginalRecord> {
+    this.#hasOriginal(id);
     const original = await this.#store.getOriginal(id);
     if (!original) throw new Error(`There is no original for card ${id}.`);
     return original;
@@ -676,8 +749,13 @@ export class Workspace {
 
   async #exportItem(id: CardId): Promise<ExportItem | undefined> {
     const w = await this.#working(id);
+    if (!w) return undefined;
+    const origin = originOf(w.record);
+    if (origin !== "imported") {
+      return { id, name: w.record.summary.name || "Untitled", kind: w.record.kind, card: w.record.card, binaries: withoutReleased(w.record, await this.#store.getBinaries(id)), original: undefined, origin };
+    }
     const original = await this.#store.getOriginal(id);
-    if (!w || !original) return undefined;
+    if (!original) return undefined;
     return { id, name: w.record.summary.name || original.fileName, kind: w.record.kind, card: w.record.card, binaries: withoutReleased(w.record, await this.#store.getBinaries(id)), original };
   }
 
@@ -721,9 +799,9 @@ export class Workspace {
     const cards: StoredCard[] = [];
     for (const s of await this.summaries()) {
       const w = await this.#working(s.id);
-      const original = await this.#store.getOriginal(s.id);
-      if (!w || !original) throw new Error(`Card ${s.id} is missing its ${w ? "original" : "record"}; the backup was not made.`);
-      cards.push({ record: w.record, original, binaries: await this.#store.getBinaries(s.id) });
+      const original = w && originOf(w.record) === "imported" ? await this.#store.getOriginal(s.id) : undefined;
+      if (!w || (!original && originOf(w.record) === "imported")) throw new Error(`Card ${s.id} is missing its ${w ? "original" : "record"}; the backup was not made.`);
+      cards.push({ record: w.record, ...(original ? { original } : {}), binaries: await this.#store.getBinaries(s.id) });
     }
     const now = this.#now();
     return { name: `ccedit-backup-${now.slice(0, 10)}.zip`, bytes: backupZip(cards, now) };
@@ -787,7 +865,7 @@ export class Workspace {
           }
         } catch (e) {
           if (e instanceof NotEditorError || e instanceof LockWaitError) throw e;
-          result.failed.push({ fileName: card.original.fileName, reason: `The workspace couldn't store it: ${message(e)}` });
+          result.failed.push({ fileName: card.original?.fileName ?? `cards/${id}`, reason: `The workspace couldn't store it: ${message(e)}` });
           continue;
         }
         this.#summaries.set(card.record.id, card.record.summary);
```

`packages/workspace/src/index.ts`:

```diff
diff --git a/packages/workspace/src/index.ts b/packages/workspace/src/index.ts
index 7506b22..653ced7 100644
--- a/packages/workspace/src/index.ts
+++ b/packages/workspace/src/index.ts
@@ -8,7 +8,7 @@ export { ASSET_FILE_LIMIT, DEFAULT_ICON, assetsOf, releasedFiles, sameBytes, con
 export { Emitter } from "./events.ts";
 export { History, HISTORY_CAP, HISTORY_BYTES, entryBytes, applyWithInverse, type HistoryEntry, type DecisionStep, type DecisionState } from "./history.ts";
 export { Autosave, type Timers } from "./autosave.ts";
-export { Workspace, LOCK_WAIT_MS, NotEditorError, ReadOnlyWorkspaceError, WorkspaceError, type ImportResult, type ExportResult, type WorkspaceEvent, type WorkspaceOptions } from "./workspace.ts";
+export { Workspace, LOCK_WAIT_MS, ExtractError, NoOriginalError, NotEditorError, ReadOnlyWorkspaceError, WorkspaceError, type ImportResult, type ExportResult, type WorkspaceEvent, type WorkspaceOptions } from "./workspace.ts";
 export { canonicalJson, decisionKey, decisionsFileOf, encodeDecisions, type DecisionsFile } from "./decisions.ts";
 export { editPath, pendingInStep } from "./review.ts";
 export { exportCards, itemOutput, previewChanges, uniqueName, EXPORT_ZIP, type ExportItem, type ExportOptions } from "./export.ts";
```

- [ ] **Step 4: Run the tests again**

Run: `pnpm vitest run packages/workspace/test/authoring.test.ts packages/workspace/test/backup.test.ts packages/workspace/test/memory-store.test.ts packages/workspace/test/idb-store.test.ts`
Expected: `Test Files  4 passed (4)`, `Tests  77 passed (77)`.

Run: `pnpm vitest run --project workspace && pnpm typecheck && pnpm test`
Expected: workspace `Tests  274 passed (274)`; typecheck exits 0 (the web app compiles unchanged: it never reads `StoredCard.original`); the full suite passes.

- [ ] **Step 5: Commit**

```bash
git add packages/workspace
git commit -m "Workspace: records made in the editor (origin, no original), backup format 2, createBlank, extractLorebook, authored export"
```

### Task 3: Workspace hardening (§3.1, §3.4.6) and `applyDecisionsFile`

**Goal:** One undo-history budget for the whole workspace; an edit queued before a reload is refused with `CardReloadedError`; no change lands on a card while reset or restore Replace writes it (§3.4.6's ordering race, which the new IDB test showed is real); restore gives a re-imported id a fresh queue; undo pressed during an asset operation undoes the step that was newest when it was pressed; `previewExport` reads the binaries once; and `applyDecisionsFile` applies a decisions file to pending judgements with one undo step per changed card.

**Depends on:** Task 2.

**Files:**
- Modify: `packages/workspace/src/history.ts` (`dropOldest`, `peek`, `above`, `undoBeneath`; `HISTORY_BYTES` documented as the workspace budget)
- Modify: `packages/workspace/src/workspace.ts` (`historyBytes` option and getter, LRU trimming across open and parked histories; `reloads`, `edit(…, { since })`, `CardReloadedError`; `#replacing`; restore's fresh queue and generation; undo target captured when called, `#undoBeneath`; `#exportItem(id, stored)`; `DecisionsApplied`, `applyDecisionsFile`)
- Modify: `packages/workspace/src/index.ts` (export `CardReloadedError`, `DecisionsApplied`)
- Modify: `packages/workspace/test/workspace-idb.test.ts` (the reset race asserts the edit is refused; new test with the autosave starting after `replaceCard`'s transaction began)
- Modify: `packages/workspace/test/workspace-writes.test.ts` (an edit during the pre-replace flush is now refused)
- Test: `packages/workspace/test/hardening.test.ts`, `packages/workspace/test/decisions-import.test.ts`

**Acceptance Criteria:**
- [ ] `Workspace.open({ historyBytes })` (default `HISTORY_BYTES`) bounds the sum of every card's history, parked histories included (`ws.historyBytes` reports it). Over budget, the oldest steps of the least recently used card go first; only the step just recorded is kept when it alone exceeds the budget (a later step on another card drops it). Removed and reloaded cards' histories no longer count.
- [ ] `ws.reloads` counts `reload()` calls (incremented synchronously). `edit(id, ops, label, { since })` with `since !== ws.reloads` (checked before and after reading the card) rejects with `CardReloadedError` ("This card was reloaded; your last change wasn't applied.") and changes nothing; without `since` edit behaves as before.
- [ ] While reset or restore Replace flushes and writes a card, any change to it (edit, decision, …) rejects with `WorkspaceError` "This card is being reset or restored; your change wasn't applied. Try again."; over IndexedDB, an edit made after `replaceCard`'s transaction began never brings the pre-reset card back.
- [ ] Restore bumps the generation of every id it stores and starts a fresh queue for it: an operation queued for a removed card with the same id rejects and never touches the restored card, and a new operation on the restored card doesn't wait for it.
- [ ] `undo` captures the step that is newest when called (the k-th pending undo captures the k-th newest); after the queue, if newer steps landed it undoes that step beneath them (they are re-applied, inverses recomputed; redo restores it); when both that step and a newer one replace the picture, the newest step is undone (phase 3 behaviour, the existing assets test); a rebase that no longer applies throws and changes nothing.
- [ ] `previewExport` calls `getBinaries` once.
- [ ] `applyDecisionsFile(ids, bytes)`: not JSON / not a decisions file / another version → `DecisionsFileError` (core) with the reason, nothing changed; read-only → `ReadOnlyWorkspaceError`. Per imported card, through `#exclusive`: every pending judgement whose `decisionKey` is in the file is decided (accept / reject → alternatives[0] / edit → `editOps`, built in report order against the evolving card) as ONE undo step labelled "Apply decisions file"; decided judgements stay. Authored and unknown ids are skipped; a card that fails is left unchanged and the rest go on. Returns `{ applied, total, cards, unmatched }` as the plan head defines.

**Verify:** `pnpm vitest run packages/workspace/test/hardening.test.ts packages/workspace/test/decisions-import.test.ts packages/workspace/test/workspace-idb.test.ts packages/workspace/test/workspace-writes.test.ts` → 4 files, 28 tests pass; `pnpm vitest run --project workspace` → 291 tests pass; `pnpm typecheck` exits 0; `pnpm test` passes.

**Steps:**

- [ ] **Step 1: Write the failing tests**

Create `packages/workspace/test/hardening.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { getAt, type Json } from "@ccedit/core";
import { MemoryStore } from "../src/memory-store.ts";
import { CardReloadedError, Workspace } from "../src/workspace.ts";
import { jsonFile, v3Card } from "./fixtures.ts";

const ICON = { type: "icon", uri: "ccdefault:", name: "main", ext: "png" };
const DESCRIPTION = "/data/description";
const describeAs = (value: string) => [{ op: "replace" as const, path: DESCRIPTION, value }];
const rename = (value: string) => [{ op: "replace" as const, path: "/data/name", value }];
const at = async (ws: Workspace, id: string, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
const idle = () => new Promise((r) => setTimeout(r, 20));
const png = (size: number) => {
  const bytes = new Uint8Array(size);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return bytes;
};

/** How many steps card `id` can undo (undoes them all). */
async function undoCount(ws: Workspace, id: string): Promise<number> {
  let n = 0;
  while (await ws.undo(id)) n++;
  return n;
}

async function cards(count: number, options: { store?: MemoryStore; historyBytes?: number; autosaveMs?: number } = {}) {
  let n = 0;
  const store = options.store ?? new MemoryStore();
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, autosaveMs: options.autosaveMs ?? 10, ...(options.historyBytes ? { historyBytes: options.historyBytes } : {}) });
  await ws.importFiles(Array.from({ length: count }, (_, i) => jsonFile(`c${i + 1}.json`, v3Card({ name: `Card ${i + 1}`, tags: [], assets: [ICON] }))));
  return { ws, store };
}

/** A MemoryStore whose next getRecord (or getBinaries) waits for `release()` before it reads. */
class Gated extends MemoryStore {
  #recordGate: Promise<void> | undefined;
  binaryReads = 0;
  gateNextRecord(): () => void {
    let release!: () => void;
    this.#recordGate = new Promise<void>((r) => (release = r));
    return release;
  }
  override async getRecord(id: string) {
    const gate = this.#recordGate;
    this.#recordGate = undefined;
    if (gate) await gate;
    return super.getRecord(id);
  }
  override async getBinaries(id: string) {
    this.binaryReads++;
    return super.getBinaries(id);
  }
}

describe("one history budget for the whole workspace (§3.1.1)", () => {
  const big = (c: string) => c.repeat(10_000);

  test("over budget, the oldest steps of the least recently used card go first", async () => {
    const { ws } = await cards(2, { historyBytes: 110_000 });
    await ws.edit("id-1", describeAs(big("a")), "Edit");
    await ws.edit("id-1", describeAs(big("b")), "Edit");
    await ws.edit("id-2", describeAs(big("c")), "Edit");
    await ws.edit("id-2", describeAs(big("d")), "Edit");
    expect(ws.historyBytes).toBeLessThanOrEqual(110_000);
    expect(await undoCount(ws, "id-2")).toBe(2);
    expect(await undoCount(ws, "id-1")).toBe(1);
  });

  test("histories of cards set aside to save memory count too, and are dropped first", async () => {
    const { ws } = await cards(2, { historyBytes: 110_000, autosaveMs: 1 });
    await ws.edit("id-1", describeAs(big("a")), "Edit");
    await ws.edit("id-1", describeAs(big("b")), "Edit");
    await ws.flush();
    expect(ws.evictIdle(["id-2"])).toEqual(["id-1"]);
    await ws.edit("id-2", describeAs(big("c")), "Edit");
    await ws.edit("id-2", describeAs(big("d")), "Edit");
    expect(ws.canUndo("id-1")).toBe(true);
    await ws.edit("id-2", describeAs(big("e")), "Edit");
    expect(ws.canUndo("id-1")).toBe(false);
    expect(ws.historyBytes).toBeLessThanOrEqual(110_000);
    expect(await undoCount(ws, "id-2")).toBe(3);
  });

  test("a picture step larger than the budget is kept only while it is the newest step", async () => {
    const { ws } = await cards(2, { historyBytes: 50_000 });
    await ws.replaceAssetFile("id-1", 0, png(60_000));
    expect(ws.canUndo("id-1")).toBe(true);
    await ws.edit("id-2", rename("Two"), "Rename");
    expect(ws.canUndo("id-1")).toBe(false);
    expect(ws.canUndo("id-2")).toBe(true);
    expect(ws.historyBytes).toBeLessThanOrEqual(50_000);
  });

  test("removed and reloaded cards' histories no longer count", async () => {
    const { ws } = await cards(2, { historyBytes: 110_000 });
    await ws.edit("id-1", describeAs(big("a")), "Edit");
    await ws.edit("id-1", describeAs(big("b")), "Edit");
    await ws.remove(["id-1"]);
    expect(ws.historyBytes).toBe(0);
    await ws.edit("id-2", describeAs(big("c")), "Edit");
    await ws.reload();
    expect(ws.historyBytes).toBe(0);
  });
});

describe("a commit queued before a reload is refused (§3.1.2)", () => {
  test("edit with a `since` from before reload() throws CardReloadedError and changes nothing", async () => {
    const { ws } = await cards(1);
    const since = ws.reloads;
    await ws.reload();
    expect(ws.reloads).toBe(since + 1);
    const failure = ws.edit("id-1", rename("Stale"), "Rename", { since });
    await expect(failure).rejects.toBeInstanceOf(CardReloadedError);
    await expect(failure).rejects.toThrow("This card was reloaded; your last change wasn't applied.");
    expect(await at(ws, "id-1", "/data/name")).toBe("Card 1");
    expect(ws.canUndo("id-1")).toBe(false);
    expect(ws.unsaved()).toEqual([]);
    await ws.edit("id-1", rename("Fresh"), "Rename", { since: ws.reloads });
    expect(await at(ws, "id-1", "/data/name")).toBe("Fresh");
  });

  test("a reload while the edit reads the card from storage refuses it too", async () => {
    const store = new Gated();
    const { ws } = await cards(1, { store });
    const release = store.gateNextRecord();
    const editing = ws.edit("id-1", rename("Stale"), "Rename", { since: ws.reloads });
    await idle();
    await ws.reload();
    release();
    await expect(editing).rejects.toBeInstanceOf(CardReloadedError);
    expect(await at(ws, "id-1", "/data/name")).toBe("Card 1");
    expect(ws.unsaved()).toEqual([]);
  });
});

describe("restore starts a fresh queue for an id it re-imports (§3.1.3)", () => {
  test("an operation queued for the removed card neither delays nor touches the restored one", async () => {
    const store = new Gated();
    const { ws } = await cards(1, { store });
    const { bytes } = await ws.backup();
    await ws.remove(["id-1"]);
    const release = store.gateNextRecord();
    const stale = ws.addAsset("id-1", { name: "stale.png", bytes: new Uint8Array([1]), type: "emotion" }).then(() => "ran", () => "rejected");
    await idle();
    const restored = await ws.restore(bytes, async () => "replace");
    expect(restored.imported).toEqual(["id-1"]);
    let added = false;
    const fresh = ws.addAsset("id-1", { name: "fresh.png", bytes: new Uint8Array([2]), type: "emotion" }).then(() => (added = true));
    await idle();
    expect(added).toBe(true);
    release();
    expect(await stale).toBe("rejected");
    await fresh;
    const names = ((await ws.card("id-1"))!.card.data as { assets: { name: string }[] }).assets.map((a) => a.name);
    expect(names).toEqual(["main", "fresh"]);
  });
});

describe("no change lands on a card while restore replaces it (§3.4.6's race, restore side)", () => {
  test("an edit made during restore Replace's write is refused; the stored card is the backup's", async () => {
    class SlowPut extends MemoryStore {
      began: (() => void) | undefined;
      override async putCard(card: Parameters<MemoryStore["putCard"]>[0]) {
        const began = this.began;
        this.began = undefined;
        began?.();
        await idle();
        return super.putCard(card);
      }
    }
    const store = new SlowPut();
    const { ws } = await cards(1, { store, autosaveMs: 60_000 });
    const { bytes } = await ws.backup();
    await ws.edit("id-1", describeAs("Before restore"), "Describe");
    await ws.flush();
    const begun = new Promise<void>((r) => (store.began = r));
    const restoring = ws.restore(bytes, async () => "replace");
    await begun;
    const edited = await ws.edit("id-1", rename("During restore"), "Rename").then(() => "applied", () => "refused");
    await Promise.all([restoring, ws.flush()]);
    await ws.flush();
    expect(edited).toBe("refused");
    expect(getAt((await store.getRecord("id-1"))!.card, DESCRIPTION)).toBe("A mechanic.");
    expect(await at(ws, "id-1", DESCRIPTION)).toBe("A mechanic.");
  });
});

describe("undo pressed during an asset operation (§3.1.4)", () => {
  test("waits for it, then undoes the step that was newest when undo was pressed", async () => {
    const store = new Gated();
    const { ws } = await cards(1, { store });
    await ws.card("id-1");
    await ws.edit("id-1", rename("Renamed"), "Rename");
    const release = store.gateNextRecord(); // holds addAsset in #writeFile
    const adding = ws.addAsset("id-1", { name: "late.png", bytes: new Uint8Array([1]), type: "emotion" });
    await idle();
    const undoing = ws.undo("id-1");
    await idle();
    release();
    await adding;
    expect(await undoing).toBe(true);
    expect(await at(ws, "id-1", "/data/name")).toBe("Card 1");
    expect(await at(ws, "id-1", "/data/assets/1/name")).toBe("late");
    expect(ws.canRedo("id-1")).toBe(true);
    expect(await ws.redo("id-1")).toBe(true);
    expect(await at(ws, "id-1", "/data/name")).toBe("Renamed");
    expect(await at(ws, "id-1", "/data/assets/1/name")).toBe("late");
    // Redone, the rename is the newest step again; beneath it is the asset's.
    expect(await ws.undo("id-1")).toBe(true);
    expect(await at(ws, "id-1", "/data/name")).toBe("Card 1");
    expect(await at(ws, "id-1", "/data/assets/1/name")).toBe("late");
    expect(await ws.undo("id-1")).toBe(true);
    expect(await at(ws, "id-1", "/data/assets/1")).toBeUndefined();
    expect(ws.canUndo("id-1")).toBe(false);
  });

  test("two undos pressed during the operation undo the two steps that were newest then", async () => {
    const store = new Gated();
    const { ws } = await cards(1, { store });
    await ws.card("id-1");
    await ws.edit("id-1", rename("One"), "Rename");
    await ws.edit("id-1", describeAs("Two"), "Describe");
    const release = store.gateNextRecord();
    const adding = ws.addAsset("id-1", { name: "late.png", bytes: new Uint8Array([1]), type: "emotion" });
    await idle();
    const first = ws.undo("id-1");
    const second = ws.undo("id-1");
    release();
    await adding;
    expect([await first, await second]).toEqual([true, true]);
    expect(await at(ws, "id-1", "/data/name")).toBe("Card 1");
    expect(await at(ws, "id-1", DESCRIPTION)).toBe("A mechanic.");
    expect(await at(ws, "id-1", "/data/assets/1/name")).toBe("late");
  });
});

describe("previewExport reads the binaries once (§3.1.5)", () => {
  test("one getBinaries per preview", async () => {
    const store = new Gated();
    const { ws } = await cards(1, { store });
    await ws.card("id-1");
    store.binaryReads = 0;
    await ws.previewExport("id-1", { format: "charx", target: "v4" });
    expect(store.binaryReads).toBe(1);
  });
});
```

Create `packages/workspace/test/decisions-import.test.ts`:

```ts
import { describe, expect, test } from "vitest";
import { DecisionsFileError, getAt, type JsonObject } from "@ccedit/core";
import { MemoryStore } from "../src/memory-store.ts";
import { ReadOnlyWorkspaceError, Workspace } from "../src/workspace.ts";
import { FlakyStore } from "./flaky-store.ts";
import { jsonFile, stCard, v3Card } from "./fixtures.ts";

const RATING = "tags-rating:/data/rating";
const ENTRY0 = "appendix-f.sillytavern-entry:/data/character_book/entries/0";
const ENTRY1 = "appendix-f.sillytavern-entry:/data/character_book/entries/1";
const encoder = new TextEncoder();

/** id-1 and id-2: SillyTavern cards (two entry judgements + tags-rating); id-3: a V3 card (tags-rating only);
 * id-4: a blank card. The decisions file comes from a fifth card, decided by hand: reject the rating, edit entry 1. */
async function setup(store: MemoryStore = new MemoryStore()) {
  let n = 0;
  const ws = await Workspace.open({ store, uuid: () => `id-${++n}`, now: () => "2026-11-23T12:00:00.000Z" });
  const second = stCard();
  (second.data as JsonObject).name = "ST 2"; // not a duplicate of the first file
  await ws.importFiles([jsonFile("a.json", stCard()), jsonFile("b.json", second), jsonFile("c.json", v3Card())]);
  await ws.createBlank("card");
  const other = await Workspace.open({ store: new MemoryStore(), uuid: () => "src" });
  await other.importFiles([jsonFile("src.json", stCard())]);
  await other.reject("src", RATING);
  await other.editDecision("src", ENTRY1, "two, edited");
  const file = JSON.parse(new TextDecoder().decode(await other.decisionsFile("src")));
  // One more decision that matches no card here.
  file.decisions["nothing/data/nowhere0000"] = { kind: "accept" };
  return { ws, store, bytes: encoder.encode(JSON.stringify(file)) };
}

describe("applyDecisionsFile (§3.5)", () => {
  test("applies to pending judgements only; counts decisions, cards and misses; one undo step per changed card", async () => {
    const { ws, bytes } = await setup();
    await ws.accept("id-2", RATING); // decided already: stays accepted
    const result = await ws.applyDecisionsFile(["id-1", "id-2", "id-3", "id-4"], bytes);
    expect(result).toEqual({ applied: 2, total: 3, cards: 3, unmatched: 1 });
    const one = (await ws.card("id-1"))!;
    expect(one.upgrade?.decisions).toEqual({ [RATING]: { kind: "reject" }, [ENTRY1]: { kind: "edit", value: "two, edited" } });
    expect(one.upgrade?.pending).toEqual([ENTRY0]);
    expect(getAt(one.card, "/data/rating")).toBeUndefined();
    expect(getAt(one.card, "/data/character_book/entries/1/content")).toBe("two, edited");
    const two = (await ws.card("id-2"))!;
    expect(two.upgrade?.decisions[RATING]).toEqual({ kind: "accept" });
    expect(two.upgrade?.decisions[ENTRY1]).toEqual({ kind: "edit", value: "two, edited" });
    expect((await ws.card("id-3"))!.upgrade?.decisions).toEqual({ [RATING]: { kind: "reject" } });
    expect((await ws.card("id-4"))!.upgrade).toBeUndefined();
    expect(await ws.undo("id-1")).toBe(true);
    expect((await ws.card("id-1"))!.upgrade?.pending).toEqual([RATING, ENTRY0, ENTRY1]);
    expect(ws.canUndo("id-1")).toBe(false);
    expect(await ws.undo("id-3")).toBe(true);
    expect(ws.canUndo("id-3")).toBe(false);
  });

  test("a card with nothing to apply gets no undo step; no ids at all is fine", async () => {
    const { ws, bytes } = await setup();
    await ws.applyDecisionsFile(["id-3"], bytes);
    expect(await ws.applyDecisionsFile(["id-3", "id-4"], bytes)).toEqual({ applied: 0, total: 3, cards: 0, unmatched: 3 });
    expect(await ws.undo("id-3")).toBe(true);
    expect(ws.canUndo("id-3")).toBe(false);
    expect(await ws.applyDecisionsFile([], bytes)).toEqual({ applied: 0, total: 3, cards: 0, unmatched: 3 });
  });

  test("a malformed file, or one of another version, is refused with the reason before anything changes", async () => {
    const { ws } = await setup();
    const refused = async (bytes: Uint8Array) => {
      const e = await ws.applyDecisionsFile(["id-1"], bytes).then(() => undefined, (x: unknown) => x);
      expect(e).toBeInstanceOf(DecisionsFileError);
      return (e as Error).message;
    };
    expect(await refused(encoder.encode("{ not json"))).toBe("the file is not JSON");
    expect(await refused(encoder.encode(JSON.stringify({ tool: "ccedit", version: 2, decisions: {} })))).toBe("decisions file version 2 is not 1");
    expect(await refused(encoder.encode(JSON.stringify({ tool: "ccedit", version: 1, decisions: { k: { kind: "maybe" } } })))).toMatch(/^the decision for k is not/);
    expect((await ws.card("id-1"))!.upgrade?.pending.length).toBe(3);
    expect(ws.canUndo("id-1")).toBe(false);
  });

  test("refused read-only", async () => {
    const flaky = new FlakyStore();
    const { ws, bytes } = await setup(flaky);
    flaky.readOnly = true;
    await expect(ws.applyDecisionsFile(["id-1"], bytes)).rejects.toBeInstanceOf(ReadOnlyWorkspaceError);
  });

  test("a card removed meanwhile fails only itself: the others still get theirs", async () => {
    const { ws, bytes } = await setup();
    await ws.remove(["id-2"]);
    const result = await ws.applyDecisionsFile(["id-1", "id-2", "id-3"], bytes);
    expect(result).toEqual({ applied: 2, total: 3, cards: 2, unmatched: 1 });
  });
});
```

Each block below is a unified diff against the file as the earlier tasks leave it. Apply it from the repo root with `git apply` (for example `git apply <<'PATCH'` … `PATCH`), or make the same edits by hand.

`packages/workspace/test/workspace-idb.test.ts`:

```diff
diff --git a/packages/workspace/test/workspace-idb.test.ts b/packages/workspace/test/workspace-idb.test.ts
index fa902fc..4cf53c3 100644
--- a/packages/workspace/test/workspace-idb.test.ts
+++ b/packages/workspace/test/workspace-idb.test.ts
@@ -57,10 +57,41 @@ test("reset with a slow replaceCard: an edit made meanwhile never brings the pre
   };
   const resetting = ws.reset(id);
   await new Promise((r) => setTimeout(r, 10));
-  const editing = ws.edit(id, [{ op: "replace", path: pointer("data", "name"), value: "During reset" }], "Rename");
-  await Promise.all([resetting, editing]);
+  // Phase 4: an edit while the card is being replaced is refused instead of landing on the old copy.
+  const editing = ws.edit(id, [{ op: "replace", path: pointer("data", "name"), value: "During reset" }], "Rename").then(() => "applied", () => "refused");
+  const [, edited] = await Promise.all([resetting, editing]);
   await ws.flush();
   const stored = ((await store.getRecord(id))!.card.data as JsonObject).name;
-  expect(["Kaylee", "During reset"]).toContain(stored);
-  expect(stored).not.toBe("Before reset");
+  expect(edited).toBe("refused");
+  expect(stored).toBe("Kaylee");
+});
+
+test("reset: an edit after replaceCard's transaction began is refused, so no autosave of the old copy lands over the reset card", async () => {
+  const store = await IdbStore.open({ name: "ccedit-ws-reset-race-2" });
+  const ws = await Workspace.open({ store, autosaveMs: 60_000 });
+  const png = makePng([cardChunk("ccv3", v3Card())]);
+  const id = (await ws.importFiles([{ name: "k.png", bytes: png }])).imported[0]!;
+  await ws.edit(id, [{ op: "replace", path: pointer("data", "description"), value: "Before reset" }], "Describe");
+  await ws.flush();
+  const real = store.replaceCard.bind(store);
+  let began!: () => void;
+  const begun = new Promise<void>((r) => (began = r));
+  store.replaceCard = (...args) => {
+    // IdbStore opens its transaction synchronously inside the call: once real() returns, it has begun.
+    const writing = real(...args);
+    began();
+    return writing;
+  };
+  const resetting = ws.reset(id);
+  await begun;
+  // Typed during the reset's write: the old working copy is changed and its autosave is written right away.
+  const edited = await ws.edit(id, [{ op: "replace", path: pointer("data", "name"), value: "During reset" }], "Rename").then(() => "applied", () => "refused");
+  const saving = ws.flush();
+  await Promise.all([resetting, saving]);
+  await ws.flush();
+  const stored = (await store.getRecord(id))!.card.data as JsonObject;
+  expect(edited).toBe("refused");
+  expect(stored.description).not.toBe("Before reset");
+  expect(stored.description).toBe(((await ws.card(id))!.card.data as JsonObject).description);
+  store.close();
 });
```

`packages/workspace/test/workspace-writes.test.ts`:

```diff
diff --git a/packages/workspace/test/workspace-writes.test.ts b/packages/workspace/test/workspace-writes.test.ts
index 5e9549f..0476637 100644
--- a/packages/workspace/test/workspace-writes.test.ts
+++ b/packages/workspace/test/workspace-writes.test.ts
@@ -82,14 +82,15 @@ describe("replacing a card cancels the old copy's autosave first", () => {
     }
   }
 
-  /** An edit lands while the flush before the replace is writing, so its autosave is armed when the flush ends. */
+  /** An edit tried while the flush before the replace is writing is refused (phase 4: no change lands on a card
+   * being replaced), so no autosave of the old copy is armed when the flush ends. */
   async function editDuringFlush(ws: Workspace, store: Gated, replace: () => Promise<unknown>) {
     await ws.edit("id-1", [{ op: "replace", path: NAME, value: "First" }], "Rename");
     let release!: () => void;
     store.gate = new Promise<void>((r) => (release = r));
     const done = replace();
     await tick(5);
-    await ws.edit("id-1", [{ op: "replace", path: NAME, value: "Second" }], "Rename");
+    await expect(ws.edit("id-1", [{ op: "replace", path: NAME, value: "Second" }], "Rename")).rejects.toThrow("This card is being reset or restored; your change wasn't applied. Try again.");
     store.gate = undefined;
     release();
     await done;
```

- [ ] **Step 2: Run them and watch them fail**

Run: `pnpm vitest run packages/workspace/test/hardening.test.ts packages/workspace/test/decisions-import.test.ts packages/workspace/test/workspace-idb.test.ts packages/workspace/test/workspace-writes.test.ts`
Expected: `Tests  20 failed | 8 passed (28)`. decisions-import: `ws.applyDecisionsFile is not a function` (5). hardening: the budget tests (`actual value must be number or bigint, received "undefined"`, `expected true to be false`, `expected undefined to be +0`), `since` (`expected undefined to be NaN`, `promise resolved "undefined" instead of rejecting`), fresh queue (`expected false to be true`), restore race (`expected 'applied' to be 'refused'`), undo (`expected 'Renamed' to be 'Card 1'`, `expected 'One' to be 'Card 1'`), previewExport (`expected 2 to be 1`). workspace-idb: both reset tests `expected 'applied' to be 'refused'` (the new one stores "Before reset" today). workspace-writes: reset and restore `promise resolved "undefined" instead of rejecting`.

- [ ] **Step 3: Implement**

Each block below is a unified diff against the file as the earlier tasks leave it. Apply it from the repo root with `git apply` (for example `git apply <<'PATCH'` … `PATCH`), or make the same edits by hand.

`packages/workspace/src/history.ts`:

```diff
diff --git a/packages/workspace/src/history.ts b/packages/workspace/src/history.ts
index a716cc2..b0dffaf 100644
--- a/packages/workspace/src/history.ts
+++ b/packages/workspace/src/history.ts
@@ -27,8 +27,10 @@ export interface HistoryEntry {
 export const HISTORY_CAP = 500;
 
 /**
- * The most undo + redo history one card keeps, by entryBytes() (64 MiB, text and pictures). Past it the oldest entries go, but the
- * newest one always stays, however large, so the last change can be undone.
+ * The most undo + redo history the workspace keeps, by entryBytes() (64 MiB, text and pictures), counting every
+ * card's history, including those of cards set aside to save memory (Workspace evictIdle). Past it the oldest steps
+ * of the least recently used card go first; the newest step always stays, however large, so the last change can be
+ * undone. One History alone is bounded by it too.
  */
 export const HISTORY_BYTES = 64 * 1024 * 1024;
 
@@ -99,17 +101,65 @@ export class History {
     const bytes = entryBytes(entry) - shared;
     this.#undo.push({ entry, bytes });
     this.#bytes += bytes;
-    while (this.#undo.length > this.#cap || (this.#bytes > this.#maxBytes && this.#undo.length > 1)) {
-      const gone = this.#undo.shift()!;
-      this.#bytes -= gone.bytes;
-      // The next step may share its `before` with the buffer that just left: it keeps it alive, so it counts it now.
-      const next = this.#undo[0];
-      const kept = gone.entry.image?.after;
-      if (next && kept !== undefined && next.entry.image?.before === kept) {
-        next.bytes += kept.byteLength;
-        this.#bytes += kept.byteLength;
-      }
+    while (this.#undo.length > this.#cap || (this.#bytes > this.#maxBytes && this.#undo.length > 1)) this.#shiftUndo();
+  }
+
+  /** Drop the oldest undo step; returns how many bytes that freed. */
+  #shiftUndo(): number {
+    const gone = this.#undo.shift()!;
+    let freed = gone.bytes;
+    // The next step may share its `before` with the buffer that just left: it keeps it alive, so it counts it now.
+    const next = this.#undo[0];
+    const kept = gone.entry.image?.after;
+    if (next && kept !== undefined && next.entry.image?.before === kept) {
+      next.bytes += kept.byteLength;
+      freed -= kept.byteLength;
+    }
+    this.#bytes -= freed;
+    return freed;
+  }
+
+  /**
+   * Drop this card's oldest step (the workspace budget's trimming): its oldest undo step, or with none left, the redo
+   * step farthest from the card. With `keepNewest`, the newest undo step is never dropped. Returns the bytes freed
+   * (0 when nothing could go).
+   */
+  dropOldest(keepNewest = false): number {
+    if (this.#undo.length > (keepNewest ? 1 : 0)) return this.#shiftUndo();
+    if (this.#redo.length === 0) return 0;
+    const gone = this.#redo.shift()!;
+    this.#bytes -= gone.bytes;
+    return gone.bytes;
+  }
+
+  /** The undo step `depth` steps below the newest one (0: the newest), or undefined. */
+  peek(depth: number): HistoryEntry | undefined {
+    return this.#undo[this.#undo.length - 1 - depth]?.entry;
+  }
+
+  /** The undo steps newer than `entry`, oldest first; undefined when `entry` is not an undo step (any more). */
+  above(entry: HistoryEntry): HistoryEntry[] | undefined {
+    const i = this.#undo.findIndex((s) => s.entry === entry);
+    return i < 0 ? undefined : this.#undo.slice(i + 1).map((s) => s.entry);
+  }
+
+  /**
+   * Undo `entry` beneath newer steps (undo pressed while an operation was adding one): `entry` and every step above it
+   * leave the undo stack, `rebased` (those newer steps as they apply without `entry`) go back on it, and `undone`
+   * (`entry` as it now redoes) goes on the redo stack.
+   */
+  undoBeneath(entry: HistoryEntry, rebased: HistoryEntry[], undone: HistoryEntry): void {
+    const i = this.#undo.findIndex((s) => s.entry === entry);
+    if (i < 0) throw new Error("That step is no longer in the undo history.");
+    for (const gone of this.#undo.splice(i)) this.#bytes -= gone.bytes;
+    for (const e of rebased) {
+      const bytes = entryBytes(e);
+      this.#undo.push({ entry: e, bytes });
+      this.#bytes += bytes;
     }
+    const bytes = entryBytes(undone);
+    this.#redo.push({ entry: undone, bytes });
+    this.#bytes += bytes;
   }
 
   /** The newest step that can be undone, without undoing it. */
```

`packages/workspace/src/workspace.ts`:

```diff
diff --git a/packages/workspace/src/workspace.ts b/packages/workspace/src/workspace.ts
index 7c5ac51..c746027 100644
--- a/packages/workspace/src/workspace.ts
+++ b/packages/workspace/src/workspace.ts
@@ -1,17 +1,17 @@
-import { applyPatch, blankCard, blankLorebook, diff, isObject, isPng, liftFile, pointer, ReadError, type Binaries, type Change, type DiffEntry, type Json, type JsonObject, type OutputFormat, type PatchOp, type Target } from "@ccedit/core";
+import { applyPatch, blankCard, blankLorebook, decisionKey, DecisionsFileError, diff, editOps, isObject, isPng, liftFile, parseDecisionsFile, pointer, ReadError, type Binaries, type Change, type DiffEntry, type Json, type JsonObject, type OutputFormat, type PatchOp, type Target } from "@ccedit/core";
 import { ASSET_FILE_LIMIT, assetKey, assetsOf, contentMismatch, referenced, releasedLosses, sameBytes, splitName, withAssetFiles, withoutReleased } from "./asset-files.ts";
 import { Autosave } from "./autosave.ts";
 import { backupZip, readBackup, withId } from "./backup.ts";
 import { decisionsFileOf, encodeDecisions } from "./decisions.ts";
 import { Emitter } from "./events.ts";
 import { exportCards, previewChanges, type ExportItem } from "./export.ts";
-import { History, applyWithInverse, withDecisionStates, type DecisionStep, type HistoryEntry } from "./history.ts";
+import { History, HISTORY_BYTES, HISTORY_CAP, applyWithInverse, withDecisionStates, type DecisionStep, type HistoryEntry } from "./history.ts";
 import { openStore } from "./open.ts";
 import { liftOriginal, originalOf, recordOf, takeOps } from "./original-ops.ts";
-import { decisionStep, editOps, judgementOf, pendingInStep, rejectOps, requirePending } from "./review.ts";
+import { decisionStep, judgementOf, pendingInStep, rejectOps, requirePending } from "./review.ts";
 import { IMAGE_KEY, type Store, type StoreFallback } from "./store.ts";
 import { summarize } from "./summary.ts";
-import { authoredForm, originOf, type CardId, type CardRecord, type CardSummary, type Decision, type OriginalRecord, type SaveState, type StorageMode, type StoredCard, type UpgradeSidecar } from "./types.ts";
+import { authoredForm, originOf, type CardId, type Origin, type CardRecord, type CardSummary, type Decision, type OriginalRecord, type SaveState, type StorageMode, type StoredCard, type UpgradeSidecar } from "./types.ts";
 
 export interface ImportResult {
   imported: CardId[];
@@ -35,6 +35,17 @@ export interface WorkspaceOptions {
   now?: () => string;
   uuid?: () => string;
   autosaveMs?: number;
+  /** The undo history budget of the whole workspace; default HISTORY_BYTES (tests pass a small one). */
+  historyBytes?: number;
+}
+
+/** What applyDecisionsFile did: `total` decisions in the file, `applied` of them landed on at least one card,
+ * `cards` cards changed, `unmatched` = total - applied. */
+export interface DecisionsApplied {
+  applied: number;
+  total: number;
+  cards: number;
+  unmatched: number;
 }
 
 /** A card open in this session: the working copy and its undo history. */
@@ -93,6 +104,15 @@ export class ExtractError extends WorkspaceError {
   }
 }
 
+/** A commit made before the workspace was reloaded from storage (edit's `since` is older than `reloads`): it was
+ * built from a copy that is gone, so it is refused instead of applied to the reloaded card. */
+export class CardReloadedError extends Error {
+  constructor() {
+    super("This card was reloaded; your last change wasn't applied.");
+    this.name = "CardReloadedError";
+  }
+}
+
 export class ReadOnlyWorkspaceError extends Error {
   constructor() {
     super("This workspace is read-only: it was saved by a newer version of the editor. Nothing can be changed here; back it up or use the newer version.");
@@ -133,11 +153,23 @@ export class Workspace {
   #resumed: (() => void)[] = [];
   /** The card list, read from the store once at open (and on reload), then kept current by every change here. */
   #summaries = new Map<CardId, CardSummary>();
+  /** The undo budget of all histories together (HISTORY_BYTES unless the options say otherwise). */
+  readonly #historyBytes: number;
+  /** When each history last changed (a tick of #tick), so the least recently used one is trimmed first. */
+  readonly #used = new WeakMap<History, number>();
+  #tick = 0;
+  /** How many times reload() ran: an edit passing an older `since` was made before the reload and is refused. */
+  #reloads = 0;
+  /** Undos called and not yet run, per card: each one undoes the step that was newest when it was called. */
+  readonly #pendingUndos = new Map<CardId, number>();
+  /** Cards whose stored copy reset or restore "replace" is writing: no change may land on the old working copy. */
+  readonly #replacing = new Set<CardId>();
 
   private constructor(store: Store, options: WorkspaceOptions) {
     this.#store = store;
     this.#now = options.now ?? (() => new Date().toISOString());
     this.#uuid = options.uuid ?? (() => globalThis.crypto.randomUUID());
+    this.#historyBytes = options.historyBytes ?? HISTORY_BYTES;
     this.#autosave = new Autosave((id) => this.#persist(id), (id, state) => this.#events.emit({ type: "saveState", id, state }), {
       delayMs: options.autosaveMs ?? 400,
     });
@@ -194,8 +226,14 @@ export class Workspace {
 
   /** Throws NoOriginalError when card `id` was made in the editor (its open record or list row says so). */
   #hasOriginal(id: CardId): void {
+    const origin = this.#originOfId(id);
+    if (origin !== undefined && origin !== "imported") throw new NoOriginalError();
+  }
+
+  /** The origin of card `id` from its open record or list row; undefined for an id the workspace doesn't list. */
+  #originOfId(id: CardId): Origin | undefined {
     const known = this.#open.get(id)?.record ?? this.#summaries.get(id);
-    if (known && originOf(known) !== "imported") throw new NoOriginalError();
+    return known && originOf(known);
   }
 
   async binaries(id: CardId): Promise<Binaries> {
@@ -226,12 +264,54 @@ export class Workspace {
     // Another call may have opened it while we waited.
     const raced = this.#open.get(id);
     if (raced) return raced;
-    const w: Working = { record, history: this.#parked.get(id) ?? new History(), reserved: new Set() };
+    const w: Working = { record, history: this.#parked.get(id) ?? this.#newHistory(), reserved: new Set() };
     this.#parked.delete(id);
     this.#open.set(id, w);
     return w;
   }
 
+  #newHistory(): History {
+    return new History(HISTORY_CAP, this.#historyBytes);
+  }
+
+  /** Every undo history held: open cards' and parked ones. */
+  #histories(): Set<History> {
+    return new Set([...[...this.#open.values()].map((w) => w.history), ...this.#parked.values()]);
+  }
+
+  /** The estimated size of every undo history together (entryBytes), parked ones included (tests and diagnostics). */
+  get historyBytes(): number {
+    let total = 0;
+    for (const h of this.#histories()) total += h.bytes;
+    return total;
+  }
+
+  /**
+   * `current` just changed: mark it most recently used, then, while the histories together are over the budget,
+   * drop the oldest steps of the least recently used ones first; `current`'s newest step always stays.
+   */
+  #trimHistories(current: History): void {
+    this.#used.set(current, ++this.#tick);
+    let total = this.historyBytes;
+    if (total <= this.#historyBytes) return;
+    const others = [...this.#histories()].filter((h) => h !== current).sort((a, b) => (this.#used.get(a) ?? 0) - (this.#used.get(b) ?? 0));
+    for (const h of others) {
+      while (total > this.#historyBytes && h.bytes > 0) total -= h.dropOldest();
+      if (total <= this.#historyBytes) return;
+    }
+    while (total > this.#historyBytes) {
+      const freed = current.dropOldest(true);
+      if (freed === 0) return;
+      total -= freed;
+    }
+  }
+
+  /** How many times reload() has run; pass it as edit's `since` when an edit is queued, so a reload before it runs
+   * refuses it (CardReloadedError). */
+  get reloads(): number {
+    return this.#reloads;
+  }
+
   async #require(id: CardId): Promise<Working> {
     const w = await this.#working(id);
     if (!w) throw new Error(`There is no card ${id} in the workspace.`);
@@ -261,6 +341,7 @@ export class Workspace {
 
   /** Make `card` / `sidecar` the working copy, record `entry` for undo, and schedule the autosave. */
   #change(id: CardId, w: Working, card: JsonObject, sidecar: UpgradeSidecar | undefined, entry?: HistoryEntry): void {
+    if (this.#replacing.has(id)) throw new WorkspaceError("This card is being reset or restored; your change wasn't applied. Try again.");
     const current = this.#open.get(id);
     if (current === undefined) {
       // Evicted while this change was being made: `w` is still what is stored (only saved copies are evicted),
@@ -274,7 +355,10 @@ export class Workspace {
     const record = withUpgrade({ ...w.record, card }, sidecar);
     w.record = { ...record, summary: { ...record.summary, updatedAt: this.#now() } };
     this.#summaries.set(id, w.record.summary);
-    if (entry) w.history.push(entry);
+    if (entry) {
+      w.history.push(entry);
+      this.#trimHistories(w.history);
+    }
     this.#events.emit({ type: "cardChanged", id });
     this.#autosave.schedule(id);
   }
@@ -355,23 +439,49 @@ export class Workspace {
     return record.id;
   }
 
-  /** Apply `ops` to the working copy as one undoable step. A bad op throws and changes nothing. */
-  async edit(id: CardId, ops: PatchOp[], label: string): Promise<void> {
+  /**
+   * Apply `ops` to the working copy as one undoable step. A bad op throws and changes nothing. `since`: the value of
+   * `reloads` when the edit was queued; if reload() ran since, the edit throws CardReloadedError and changes nothing.
+   */
+  async edit(id: CardId, ops: PatchOp[], label: string, options: { since?: number } = {}): Promise<void> {
     this.#writable();
+    const stale = (): boolean => options.since !== undefined && options.since !== this.#reloads;
+    if (stale()) throw new CardReloadedError();
     const mine = structuredClone(ops);
     const w = await this.#require(id);
+    if (stale()) throw new CardReloadedError();
     const { doc, inverse } = applyWithInverse(w.record.card, mine);
     this.#change(id, w, doc, w.record.upgrade, { ops: mine, inverse, label, decisions: [] });
   }
 
+  /**
+   * Undo the step that is newest now. It runs after the card's queued operations (an in-flight picture replace or
+   * asset add), and still undoes the step that was newest when it was called, beneath any step those operations add
+   * (§3.1.4). Two undos called together undo the two newest steps. When both that step and a newer one replace the
+   * picture, they can't be reordered and the newest step is undone instead.
+   */
   async undo(id: CardId): Promise<boolean> {
     this.#writable();
-    if (!this.#open.has(id) && !this.#parked.has(id)) return false;
-    // After the card's asset operations (an in-flight picture replace), so the steps are undone in order.
-    return this.#exclusive(id, (w) => this.#undoNow(id, w));
+    const history = this.#open.get(id)?.history ?? this.#parked.get(id);
+    if (!history) return false;
+    const depth = this.#pendingUndos.get(id) ?? 0;
+    const target = history.peek(depth);
+    this.#pendingUndos.set(id, depth + 1);
+    try {
+      return await this.#exclusive(id, (w) => this.#undoNow(id, w, target));
+    } finally {
+      const n = (this.#pendingUndos.get(id) ?? 1) - 1;
+      if (n > 0) this.#pendingUndos.set(id, n);
+      else this.#pendingUndos.delete(id);
+    }
   }
 
-  async #undoNow(id: CardId, w: Working): Promise<boolean> {
+  async #undoNow(id: CardId, w: Working, target: HistoryEntry | undefined): Promise<boolean> {
+    if (!target) return false;
+    const above = w.history.above(target);
+    // Gone meanwhile (dropped from the budget, or the history was cleared): nothing left to undo.
+    if (!above) return false;
+    if (above.length > 0 && !(target.image && above.some((e) => e.image))) return this.#undoBeneath(id, w, target, above);
     const entry = w.history.undo();
     if (!entry) return false;
     if (entry.image) {
@@ -386,10 +496,44 @@ export class Workspace {
     }
     const sidecar = w.record.upgrade && withDecisionStates(w.record.upgrade, entry.decisions, "before");
     this.#change(id, w, applyPatch(w.record.card, entry.inverse), sidecar);
+    this.#used.set(w.history, ++this.#tick);
     if (entry.image) this.#pictureChanged(id, w, entry.image.before !== undefined);
     return true;
   }
 
+  /** Undo `target` beneath the newer steps `above`: they are taken back, `target` is undone, and they are applied
+   * again (their inverses recomputed). If they no longer apply, nothing changes and it throws. */
+  async #undoBeneath(id: CardId, w: Working, target: HistoryEntry, above: HistoryEntry[]): Promise<boolean> {
+    let card: JsonObject;
+    let rebased: HistoryEntry[];
+    let undone: HistoryEntry;
+    try {
+      let doc = w.record.card;
+      for (const e of [...above].reverse()) doc = applyPatch(doc, e.inverse);
+      doc = applyPatch(doc, target.inverse);
+      rebased = above.map((e) => {
+        const r = applyWithInverse(doc, e.ops);
+        doc = r.doc;
+        return { ...e, inverse: r.inverse };
+      });
+      // Redo must still apply on top of them.
+      undone = { ...target, inverse: applyWithInverse(doc, target.ops).inverse };
+      card = doc;
+    } catch {
+      throw new WorkspaceError(`"${target.label}" can't be undone under the changes made after it; nothing was undone.`);
+    }
+    if (target.image) {
+      this.#writesOpen();
+      await this.#store.putBinary(id, IMAGE_KEY, target.image.before);
+    }
+    const sidecar = w.record.upgrade && withDecisionStates(w.record.upgrade, target.decisions, "before");
+    this.#change(id, w, card, sidecar);
+    w.history.undoBeneath(target, rebased, undone);
+    this.#used.set(w.history, ++this.#tick);
+    if (target.image) this.#pictureChanged(id, w, target.image.before !== undefined);
+    return true;
+  }
+
   async redo(id: CardId): Promise<boolean> {
     this.#writable();
     if (!this.#open.has(id) && !this.#parked.has(id)) return false;
@@ -410,6 +554,7 @@ export class Workspace {
     }
     const sidecar = w.record.upgrade && withDecisionStates(w.record.upgrade, entry.decisions, "after");
     this.#change(id, w, applyPatch(w.record.card, entry.ops), sidecar);
+    this.#used.set(w.history, ++this.#tick);
     if (entry.image) this.#pictureChanged(id, w, entry.image.after !== undefined);
     return true;
   }
@@ -662,7 +807,7 @@ export class Workspace {
     if (!sidecar) return;
     if (sidecar.pending.length) throw new Error(`${sidecar.pending.length} judgement(s) still need a decision.`);
     // The decisions can no longer be undone (there is no sidecar to restore), so the history goes too.
-    w.history = new History();
+    w.history = this.#newHistory();
     this.#change(id, w, w.record.card, undefined);
   }
 
@@ -672,6 +817,65 @@ export class Workspace {
     return encodeDecisions(decisionsFileOf(w.record.upgrade));
   }
 
+  /**
+   * Apply a decisions file (main §10.1, the CLI's --decisions format) to the cards `ids`. Only judgements still
+   * pending are touched, and only where the key matches (same step, same value, same place). Each changed card gets
+   * one undo step. Cards made in the editor, and cards no longer here, are skipped; a card that fails is left as it
+   * was and the others go on. A file that isn't JSON, isn't a decisions file or has another version throws
+   * DecisionsFileError before anything changes.
+   */
+  async applyDecisionsFile(ids: CardId[], bytes: Uint8Array): Promise<DecisionsApplied> {
+    this.#writable();
+    let json: unknown;
+    try {
+      json = JSON.parse(new TextDecoder().decode(bytes));
+    } catch {
+      throw new DecisionsFileError("the file is not JSON");
+    }
+    const { decisions } = parseDecisionsFile(json);
+    const total = Object.keys(decisions).length;
+    const landed = new Set<string>();
+    let cards = 0;
+    for (const id of ids) {
+      if (this.#originOfId(id) !== "imported") continue;
+      try {
+        const used = await this.#exclusive(id, async (w) => this.#applyDecisions(id, w, decisions));
+        if (used.length === 0) continue;
+        cards++;
+        for (const key of used) landed.add(key);
+      } catch {
+        // Removed or replaced meanwhile, or a decision that no longer applies: this card stays as it was.
+      }
+    }
+    return { applied: landed.size, total, cards, unmatched: total - landed.size };
+  }
+
+  /** Decide every pending judgement of the card whose key has a decision, as one undo step; the keys used. */
+  #applyDecisions(id: CardId, w: Working, decisions: Readonly<Record<string, Decision>>): string[] {
+    const sidecar = w.record.upgrade;
+    if (!sidecar) return [];
+    const pending = new Set(sidecar.pending);
+    const decided: { changeId: string; decision: Decision }[] = [];
+    const used: string[] = [];
+    const ops: PatchOp[] = [];
+    let doc = w.record.card;
+    for (const change of sidecar.report.changes) {
+      if (change.kind !== "judgement" || !pending.has(change.id)) continue;
+      const key = decisionKey(change);
+      if (!Object.hasOwn(decisions, key)) continue;
+      const decision = structuredClone(decisions[key]!);
+      // Built against the card as the earlier decisions leave it (core applyDecisions' rule).
+      const step = decision.kind === "reject" ? rejectOps(change) : decision.kind === "edit" ? editOps(doc, change, decision.value) : [];
+      doc = applyPatch(doc, step);
+      ops.push(...step);
+      decided.push({ changeId: change.id, decision });
+      used.push(key);
+    }
+    if (decided.length === 0) return [];
+    this.#decide(id, w, sidecar, decided, ops, "Apply decisions file");
+    return used;
+  }
+
   async #original(id: CardId): Promise<OriginalRecord> {
     this.#hasOriginal(id);
     const original = await this.#store.getOriginal(id);
@@ -702,19 +906,25 @@ export class Workspace {
     const record = { ...fresh.record, summary: { ...fresh.record.summary, imageRev: this.#nextImageRev(id) } };
     const lost = "The card was not reset.";
     await this.#mayWrite(lost);
-    await this.#autosave.flush(id);
-    // Removed while we waited: don't write or resurrect it.
-    if (removed()) return;
-    // The lifting and the flush take time: the lock may have moved on meanwhile.
-    await this.#mayWrite(lost);
-    if (removed()) return;
-    // No autosave of the old copy may land over the replacement while it is written.
-    this.#autosave.forget(id);
-    await this.#store.replaceCard(record, binaries);
+    // From here on no change may land on the old copy: its autosave could be written after the replacement.
+    this.#replacing.add(id);
+    try {
+      await this.#autosave.flush(id);
+      // Removed while we waited: don't write or resurrect it.
+      if (removed()) return;
+      // The lifting and the flush take time: the lock may have moved on meanwhile.
+      await this.#mayWrite(lost);
+      if (removed()) return;
+      // No autosave of the old copy may land over the replacement while it is written.
+      this.#autosave.forget(id);
+      await this.#store.replaceCard(record, binaries);
+    } finally {
+      this.#replacing.delete(id);
+    }
     if (removed()) return;
     this.#autosave.forget(id);
     this.#parked.delete(id);
-    this.#open.set(id, { record, history: new History(), reserved: new Set() });
+    this.#open.set(id, { record, history: this.#newHistory(), reserved: new Set() });
     this.#summaries.set(id, record.summary);
     this.#events.emit({ type: "cardChanged", id });
     this.#events.emit({ type: "listChanged" });
@@ -747,16 +957,18 @@ export class Workspace {
     this.#change(id, w, doc, w.record.upgrade, { ops, inverse, label: "Take from re-upgrade", decisions: [] });
   }
 
-  async #exportItem(id: CardId): Promise<ExportItem | undefined> {
+  /** The export item of card `id` (undefined when it or its original is gone); `stored`: its binaries, when the caller
+   * has read them already. */
+  async #exportItem(id: CardId, stored?: Binaries): Promise<ExportItem | undefined> {
     const w = await this.#working(id);
     if (!w) return undefined;
     const origin = originOf(w.record);
     if (origin !== "imported") {
-      return { id, name: w.record.summary.name || "Untitled", kind: w.record.kind, card: w.record.card, binaries: withoutReleased(w.record, await this.#store.getBinaries(id)), original: undefined, origin };
+      return { id, name: w.record.summary.name || "Untitled", kind: w.record.kind, card: w.record.card, binaries: withoutReleased(w.record, stored ?? (await this.#store.getBinaries(id))), original: undefined, origin };
     }
     const original = await this.#store.getOriginal(id);
     if (!original) return undefined;
-    return { id, name: w.record.summary.name || original.fileName, kind: w.record.kind, card: w.record.card, binaries: withoutReleased(w.record, await this.#store.getBinaries(id)), original };
+    return { id, name: w.record.summary.name || original.fileName, kind: w.record.kind, card: w.record.card, binaries: withoutReleased(w.record, stored ?? (await this.#store.getBinaries(id))), original };
   }
 
   /** V4 files for `ids`: exportCards with target "v4" (kept for its callers). */
@@ -789,9 +1001,11 @@ export class Workspace {
    */
   async previewExport(id: CardId, options: { format: OutputFormat; target: Target; provenance?: boolean; v4Only?: "keep" | "drop" }): Promise<Change[]> {
     const w = await this.#require(id);
-    const item = await this.#exportItem(id);
+    // Read once: the released losses and the item come from the same binaries.
+    const stored = await this.#store.getBinaries(id);
+    const item = await this.#exportItem(id, stored);
     if (!item) throw new Error(`no card ${id}`);
-    return [...releasedLosses(w.record, await this.#store.getBinaries(id)), ...previewChanges(item, { ...options, provenance: options.provenance ?? false })];
+    return [...releasedLosses(w.record, stored), ...previewChanges(item, { ...options, provenance: options.provenance ?? false })];
   }
 
   /** Every card (working copy, original, binaries) as one zip (spec §4.4). */
@@ -847,13 +1061,19 @@ export class Workspace {
             const replacement = card;
             await this.#queued(id, async () => {
               await this.#mayWrite(stopped());
-              // An autosave of the old working copy must land before the replacement, never after it.
-              await this.#autosave.flush(id);
-              await this.#mayWrite(stopped());
-              this.#autosave.forget(id);
-              // New binaries under the same id: the thumbnail must load them.
-              card = { ...replacement, record: { ...replacement.record, summary: { ...replacement.record.summary, imageRev: this.#nextImageRev(id) } } };
-              await this.#store.putCard(card);
+              // From here on no change may land on the old copy (its autosave could follow the replacement).
+              this.#replacing.add(id);
+              try {
+                // An autosave of the old working copy must land before the replacement, never after it.
+                await this.#autosave.flush(id);
+                await this.#mayWrite(stopped());
+                this.#autosave.forget(id);
+                // New binaries under the same id: the thumbnail must load them.
+                card = { ...replacement, record: { ...replacement.record, summary: { ...replacement.record.summary, imageRev: this.#nextImageRev(id) } } };
+                await this.#store.putCard(card);
+              } finally {
+                this.#replacing.delete(id);
+              }
               // The stored card is replaced: drop the working copy, its unsaved edits and its history.
               this.#autosave.forget(id);
               this.#open.delete(id);
@@ -861,8 +1081,12 @@ export class Workspace {
               this.#removals.set(id, (this.#removals.get(id) ?? 0) + 1);
             });
           } else {
+            // An operation still queued for a card that had this id (removed since) must not run on the new one.
+            this.#removals.set(card.record.id, (this.#removals.get(card.record.id) ?? 0) + 1);
             await this.#store.putCard(card);
           }
+          // A fresh queue: operations on the restored card never wait for ones queued for the old one (they stop).
+          this.#queues.delete(card.record.id);
         } catch (e) {
           if (e instanceof NotEditorError || e instanceof LockWaitError) throw e;
           result.failed.push({ fileName: card.original?.fileName ?? `cards/${id}`, reason: `The workspace couldn't store it: ${message(e)}` });
@@ -900,7 +1124,9 @@ export class Workspace {
    * Emits listChanged, and cardChanged for each card that was open.
    */
   async reload(): Promise<void> {
-    // Synchronous up to the first await: nothing stale can be written once reload() has been called.
+    // Synchronous up to the first await: nothing stale can be written once reload() has been called, and an edit
+    // queued before it (an older `since`) is refused.
+    this.#reloads++;
     const ids = [...this.#open.keys()];
     for (const id of ids) this.#autosave.forget(id);
     this.#open.clear();
```

`packages/workspace/src/index.ts`:

```diff
diff --git a/packages/workspace/src/index.ts b/packages/workspace/src/index.ts
index 653ced7..1e2e300 100644
--- a/packages/workspace/src/index.ts
+++ b/packages/workspace/src/index.ts
@@ -8,7 +8,7 @@ export { ASSET_FILE_LIMIT, DEFAULT_ICON, assetsOf, releasedFiles, sameBytes, con
 export { Emitter } from "./events.ts";
 export { History, HISTORY_CAP, HISTORY_BYTES, entryBytes, applyWithInverse, type HistoryEntry, type DecisionStep, type DecisionState } from "./history.ts";
 export { Autosave, type Timers } from "./autosave.ts";
-export { Workspace, LOCK_WAIT_MS, ExtractError, NoOriginalError, NotEditorError, ReadOnlyWorkspaceError, WorkspaceError, type ImportResult, type ExportResult, type WorkspaceEvent, type WorkspaceOptions } from "./workspace.ts";
+export { Workspace, LOCK_WAIT_MS, CardReloadedError, ExtractError, NoOriginalError, NotEditorError, ReadOnlyWorkspaceError, WorkspaceError, type DecisionsApplied, type ImportResult, type ExportResult, type WorkspaceEvent, type WorkspaceOptions } from "./workspace.ts";
 export { canonicalJson, decisionKey, decisionsFileOf, encodeDecisions, type DecisionsFile } from "./decisions.ts";
 export { editPath, pendingInStep } from "./review.ts";
 export { exportCards, itemOutput, previewChanges, uniqueName, EXPORT_ZIP, type ExportItem, type ExportOptions } from "./export.ts";
```

- [ ] **Step 4: Run the tests again**

Run: `pnpm vitest run packages/workspace/test/hardening.test.ts packages/workspace/test/decisions-import.test.ts packages/workspace/test/workspace-idb.test.ts packages/workspace/test/workspace-writes.test.ts`
Expected: `Test Files  4 passed (4)`, `Tests  28 passed (28)`.

Run: `pnpm vitest run --project workspace && pnpm typecheck && pnpm test`
Expected: workspace `Tests  291 passed (291)` (the existing assets test "undo during an in-flight picture replace …" still passes through the picture/picture fallback); typecheck exits 0; the full suite passes. Run the workspace project three times: no flaky result.

- [ ] **Step 5: Commit**

```bash
git add packages/workspace
git commit -m "Workspace: one history budget, edits refused after a reload or during a replace, fresh queues on restore, undo of the step newest when pressed, previewExport reads binaries once, applyDecisionsFile"
```

### Task 4: Web: New menu, Extract, original-only controls hidden, PNG gated on a main picture

**Goal:** The card list's **New** menu makes a blank card or lorebook and opens it; the Lorebook tab extracts a card's book as a standalone lorebook; records made in the editor show no Original tab, Download original, Reset, Re-upgrade or Review panel and carry a "new" / "extracted" badge; PNG export is offered only for cards with a main picture (§2.2-2.5).

**Depends on:** Task 2 (`createBlank`, `extractLorebook`, `ExtractError`, `originOf`, `summary.origin`, `record.extractedFrom`, authored export names and provenance).

**Files:**
- Create: `apps/web/src/editor/lorebook/ExtractLorebook.tsx` (the Extract button, its disabled reason, useRun, opens the new lorebook)
- Create: `apps/web/src/export/picture.ts` (`hasEmbeddedMainIcon`: the embedded `main` icon core's PNG writer takes as the picture)
- Modify: `apps/web/src/list/CardList.tsx` (New menu: radix `DropdownMenu`, "Blank card" / "Blank lorebook"; origin badge; create failure alert)
- Modify: `apps/web/src/editor/lorebook/book.ts` (`extractBlocker`), `apps/web/src/editor/lorebook/LorebookTab.tsx` (Extract on a card's tab, "Extracted from …" on an extracted lorebook)
- Modify: `apps/web/src/editor/EditorTabs.tsx` (no Original tab for an authored record), `apps/web/src/App.tsx` (side panel: no Review tab for an authored record), `apps/web/src/panels/ReviewPanel.tsx` (authored guard: never calls `original()`)
- Modify: `apps/web/src/export/ExportDialog.tsx` (PNG disabled with the reason when a chosen card has no main picture; JSON V4 then)
- Modify: `apps/web/src/styles/app.css` (`.badge-origin`, `.menu`, `.menu-item`)
- Modify: `apps/web/test/ExportDialog.test.tsx` (two tests that chose PNG on a card without a picture now give it an embedded main icon)
- Test: `apps/web/test/authoring.test.tsx`

**Acceptance Criteria:**
- [ ] The card list has a **New** button opening a menu with "Blank card" and "Blank lorebook". Choosing one stores a record through `workspace.createBlank` (summary `origin: "new"`, `form` `"v4"` / `"lorebook-v4"`), selects it and shows its Character tab (Lorebook tab for a lorebook). A failure shows as an alert in the list (useRun); nothing is stored. New is disabled read-only.
- [ ] A row of a record made in the editor shows a "new" or "extracted" badge where an imported card shows "‹form› → V4"; a lorebook row still says "· lorebook".
- [ ] A card's Lorebook tab shows **Extract as standalone lorebook**. Clicking it (after the flush) calls `extractLorebook`, then opens the new lorebook on its Lorebook tab (ruling 3), whose Book name is the book's name or "‹card name› lorebook" and which says "Extracted from ‹card name›."; the card is unchanged and gets no undo step. With no book it is disabled with "This card has no lorebook to extract." (via `aria-describedby`), with no entries "This card's lorebook has no entries to extract."; a lorebook file has no Extract. Disabled read-only; a failure shows as an alert.
- [ ] For `originOf(record) !== "imported"`: EditorTabs has no Original tab (so no Download original / Reset / Re-upgrade), the side panel has only Problems (no Review tab), and ReviewPanel, if rendered, says "This card was made in the editor, so there is no upgrade to review." without calling `workspace.original` (no "Export decisions" button). An imported card keeps its source form, Original tab and Review panel.
- [ ] Export dialog (ruling 1: an embedded `main` icon is the card's main picture, as core's PNG writer takes it): when a chosen card (not lorebook) has neither `summary.hasImage` nor an embedded `main` icon, PNG is disabled with "Add a main picture in Assets to export as PNG." (several cards: "… (none yet: ‹names›)."), JSON and V4 are chosen, CHARX stays available. A blank card exports as `untitled.v4.json` with provenance `{ origin: "new", form: "v4" }`; after `replaceAssetFile` on its main icon it exports as PNG named from the card (`Sir-Reginald-the-3rd.v4.png`) and reads back valid.

**Verify:** `pnpm vitest run apps/web/test/authoring.test.tsx apps/web/test/ExportDialog.test.tsx` → 2 files, 30 tests pass; `pnpm typecheck` exits 0; `pnpm test` → 1378 passed (6 skipped until the web builds exist); `pnpm build:web && pnpm build:offline && CI=1 npx playwright test` → 40 passed.

**Steps:**

- [ ] **Step 1: Write the failing tests**

Create `apps/web/test/authoring.test.tsx`:

```tsx
import { beforeEach, describe, expect, test, vi } from "vitest";
import { useEffect, type ReactNode } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { liftFile, validate, type JsonObject } from "@ccedit/core";
import type { CardId, Workspace } from "@ccedit/workspace";
import { App } from "../src/App.tsx";
import { download } from "../src/download.ts";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { LorebookTab } from "../src/editor/lorebook/LorebookTab.tsx";
import { ExportDialog } from "../src/export/ExportDialog.tsx";
import { CardList } from "../src/list/CardList.tsx";
import { ReviewPanel } from "../src/panels/ReviewPanel.tsx";
import { useSelection } from "../src/state/WorkspaceContext.tsx";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, testLock, v2Card, v4Card } from "./helpers.tsx";

vi.mock(import("../src/download.ts"), async (importOriginal) => ({ ...(await importOriginal()), download: vi.fn() }));

beforeEach(() => vi.mocked(download).mockClear());

/** A valid 1×1 PNG. */
const PIXEL = Uint8Array.from(atob("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="), (c) => c.charCodeAt(0));

async function app() {
  const workspace = await openWorkspace();
  const user = userEvent.setup();
  render(<App workspace={workspace} lock={testLock()} />);
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "New" }).disabled).toBe(false));
  return { workspace, user };
}

const cards = () => screen.getByRole("list", { name: "Cards" });
const editorTabs = () => screen.getByRole("tablist", { name: "Editor tabs" });
const tabNames = (list: HTMLElement) => within(list).getAllByRole("tab").map((t) => t.textContent);
const selectedTab = () => within(editorTabs()).getAllByRole("tab").find((t) => t.getAttribute("aria-selected") === "true")?.textContent;

describe("New menu", () => {
  test("Blank card: a new card, badged \"new\", opens on the Character tab without Original or Review", async () => {
    const { workspace, user } = await app();
    await user.click(screen.getByRole("button", { name: "New" }));
    await user.click(await screen.findByRole("menuitem", { name: "Blank card" }));
    await waitFor(() => expect(within(cards()).getByText("new")).toBeTruthy());
    const [summary] = await workspace.summaries();
    expect(summary).toMatchObject({ kind: "card", origin: "new", form: "v4", hasImage: false });
    expect(within(cards()).getByRole("button", { current: true })).toBeTruthy();
    await waitFor(() => expect(selectedTab()).toBe("Character"));
    expect(tabNames(editorTabs())).not.toContain("Original");
    expect(tabNames(screen.getByRole("tablist", { name: "Side panel" }))).toEqual(["Problems"]);
    expect(await workspace.original(summary!.id).catch((e: Error) => e.name)).toBe("NoOriginalError");
  });

  test("Blank lorebook: badged \"new\", opens on the Lorebook tab", async () => {
    const { workspace, user } = await app();
    await user.click(screen.getByRole("button", { name: "New" }));
    await user.click(await screen.findByRole("menuitem", { name: "Blank lorebook" }));
    await waitFor(() => expect(within(cards()).getByText("new")).toBeTruthy());
    expect(within(cards()).getByText(/· lorebook/)).toBeTruthy();
    expect((await workspace.summaries())[0]).toMatchObject({ kind: "lorebook", origin: "new", form: "lorebook-v4" });
    await waitFor(() => expect(selectedTab()).toBe("Lorebook"));
    expect(tabNames(editorTabs())).toEqual(["Lorebook", "Raw JSON"]);
  });

  test("a failure to create is shown in the list", async () => {
    const { workspace, user } = await app();
    vi.spyOn(workspace, "createBlank").mockRejectedValue(new Error("The disk is full."));
    await user.click(screen.getByRole("button", { name: "New" }));
    await user.click(await screen.findByRole("menuitem", { name: "Blank card" }));
    expect((await screen.findByRole("alert")).textContent).toContain("The disk is full.");
    expect(await workspace.summaries()).toEqual([]);
  });

  test("read-only: New is disabled", async () => {
    const workspace = await openWorkspace();
    await renderReadOnly(workspace, <CardList />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "New" }).disabled).toBe(true));
  });

  test("an imported card keeps its source form, Original tab and Review panel", async () => {
    const { workspace, user } = await app();
    await importCard(workspace, v2Card(), "aria.json");
    await user.click(await within(await screen.findByRole("list", { name: "Cards" })).findByText("Aria"));
    expect(within(cards()).getByText("v2 → V4")).toBeTruthy();
    await waitFor(() => expect(tabNames(editorTabs())).toContain("Original"));
    expect(tabNames(screen.getByRole("tablist", { name: "Side panel" }))).toEqual(["Review", "Problems"]);
  });
});

describe("Extract as standalone lorebook", () => {
  test("copies the card's book as a new lorebook, badged \"extracted\", opened on its Lorebook tab; the card is unchanged", async () => {
    const { workspace, user } = await app();
    const source = await importCard(workspace, v2Card(), "aria.json");
    const before = (await workspace.card(source))!.card;
    await user.click(await within(await screen.findByRole("list", { name: "Cards" })).findByText("Aria"));
    await user.click(await screen.findByRole("tab", { name: "Lorebook" }));
    await user.click(await screen.findByRole("button", { name: "Extract as standalone lorebook" }));
    await waitFor(() => expect(within(cards()).getByText("extracted")).toBeTruthy());
    const book = (await workspace.summaries()).find((s) => s.origin === "extracted")!;
    expect(book).toMatchObject({ kind: "lorebook", name: "Aria lorebook", form: "lorebook-v4" });
    await waitFor(() => expect(within(cards()).getByRole("button", { current: true }).textContent).toContain("Aria lorebook"));
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Book name" }).value).toBe("Aria lorebook");
    expect(screen.getByText("Extracted from Aria.")).toBeTruthy();
    const record = (await workspace.card(book.id))!;
    expect((record.card.data as JsonObject).entries).toEqual(((before.data as JsonObject).character_book as JsonObject).entries);
    expect((await workspace.card(source))!.card).toEqual(before);
    expect(workspace.canUndo(source)).toBe(false);
  });

  test("disabled with the reason when the card has no book, or a book without entries", async () => {
    const workspace = await openWorkspace();
    const none = await importCard(workspace, v4Card({ name: "Bookless" }), "none.json");
    const empty = await importCard(workspace, v4Card({ name: "Empty", character_book: { extensions: {}, entries: [] } }), "empty.json");
    const { unmount } = await renderWithWorkspace(workspace, <LorebookTab id={none} />);
    const button = await screen.findByRole<HTMLButtonElement>("button", { name: "Extract as standalone lorebook" });
    expect(button.disabled).toBe(true);
    expect(button.getAttribute("aria-describedby")).toBeTruthy();
    expect(document.getElementById(button.getAttribute("aria-describedby")!)!.textContent).toBe("This card has no lorebook to extract.");
    unmount();
    await renderWithWorkspace(workspace, <LorebookTab id={empty} />);
    const again = await screen.findByRole<HTMLButtonElement>("button", { name: "Extract as standalone lorebook" });
    expect(again.disabled).toBe(true);
    expect(screen.getByText("This card's lorebook has no entries to extract.")).toBeTruthy();
  });

  test("a lorebook file has no Extract", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, { spec: "lorebook_v3", data: { entries: [{ keys: ["a"], content: "A", enabled: true, insertion_order: 0, extensions: {} }], extensions: {} } }, "book.json");
    await renderWithWorkspace(workspace, <LorebookTab id={id} />);
    await screen.findByRole("textbox", { name: "Book name" });
    expect(screen.queryByRole("button", { name: "Extract as standalone lorebook" })).toBeNull();
  });

  test("read-only: Extract is disabled", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card(), "aria.json");
    await renderReadOnly(workspace, <LorebookTab id={id} />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Extract as standalone lorebook" }).disabled).toBe(true));
  });

  test("a failure is shown", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v2Card(), "aria.json");
    vi.spyOn(workspace, "extractLorebook").mockRejectedValue(new Error("The disk is full."));
    await renderWithWorkspace(workspace, <LorebookTab id={id} />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Extract as standalone lorebook" }));
    expect((await screen.findByRole("alert")).textContent).toBe("The disk is full.");
    expect(await workspace.summaries()).toHaveLength(1);
  });
});

describe("a record without an original", () => {
  test("EditorTabs has no Original tab; the Review panel never asks for the original", async () => {
    const workspace = await openWorkspace();
    const id = await workspace.createBlank("card");
    const original = vi.spyOn(workspace, "original");
    await renderWithWorkspace(workspace, <><EditorTabs id={id} /><ReviewSelected id={id} /></>);
    await waitFor(() => expect(tabNames(editorTabs())).toEqual(
      ["Character", "Greetings", "Lorebook", "Assets", "Scripts", "Variables", "Locales", "Meta & rating", "Raw JSON"]));
    expect(await screen.findByText("This card was made in the editor, so there is no upgrade to review.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Export decisions" })).toBeNull();
    expect(original).not.toHaveBeenCalled();
  });
});

/** ReviewPanel shows the selected card: select `id` first. */
function ReviewSelected({ id }: { id: CardId }) {
  return <Selected id={id}><ReviewPanel /></Selected>;
}

function Selected({ id, children }: { id: CardId; children: ReactNode }) {
  const selection = useSelection();
  useEffect(() => { if (selection.current !== id) selection.selectCard(id); }, [selection, id]);
  return <>{children}</>;
}

describe("PNG export needs a main picture", () => {
  async function dialog(workspace: Workspace, ids: CardId[]) {
    await renderWithWorkspace(workspace, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
    const found = await screen.findByRole("dialog", { name: "Export cards" });
    await waitFor(() => expect(within(found).getByRole<HTMLButtonElement>("button", { name: "Export" }).disabled).toBe(false));
    return found;
  }

  test("a blank card: PNG disabled with the reason, JSON V4 chosen; the export is named untitled.v4.json", async () => {
    const workspace = await openWorkspace();
    const id = await workspace.createBlank("card");
    const d = await dialog(workspace, [id]);
    const png = within(d).getByLabelText<HTMLInputElement>("PNG");
    expect(png.disabled).toBe(true);
    expect(within(d).getByText("Add a main picture in Assets to export as PNG.")).toBeTruthy();
    expect(within(d).getByLabelText<HTMLInputElement>("JSON").checked).toBe(true);
    expect(within(d).getByLabelText<HTMLInputElement>("V4").checked).toBe(true);
    expect(within(d).getByLabelText<HTMLInputElement>("CHARX").disabled).toBe(false);
    await userEvent.setup().click(within(d).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, bytes] = vi.mocked(download).mock.calls[0]!;
    expect(name).toBe("untitled.v4.json");
    const written = JSON.parse(new TextDecoder().decode(bytes)) as JsonObject;
    expect(((written.data as JsonObject).extensions as JsonObject).ccedit).toMatchObject({ source: { origin: "new", form: "v4" } });
  });

  test("an imported JSON card without a picture: PNG disabled too", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(), "vee.json");
    const d = await dialog(workspace, [id]);
    expect(within(d).getByLabelText<HTMLInputElement>("PNG").disabled).toBe(true);
    expect(within(d).getByText("Add a main picture in Assets to export as PNG.")).toBeTruthy();
  });

  test("an embedded main icon counts as the main picture (a CHARX card's)", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ assets: [{ type: "icon", uri: "embeded://assets/icon/images/main.png", name: "main", ext: "png" }] }), "vee.json");
    const d = await dialog(workspace, [id]);
    await waitFor(() => expect(within(d).getByLabelText<HTMLInputElement>("PNG").disabled).toBe(false));
    expect(within(d).queryByText(/Add a main picture/)).toBeNull();
  });

  test("after a picture is added to a blank card, PNG exports and reads back", async () => {
    const workspace = await openWorkspace();
    const id = await workspace.createBlank("card");
    await workspace.edit(id, [{ op: "replace", path: "/data/name", value: "Sir Reginald / the 3rd" }], "Name");
    await workspace.replaceAssetFile(id, 0, PIXEL);
    await workspace.flush(); // stored: the dialog may re-read the store while the lock settles
    const d = await dialog(workspace, [id]);
    const user = userEvent.setup();
    await user.click(within(d).getByLabelText("PNG"));
    await user.click(within(d).getByLabelText("V4"));
    await user.click(within(d).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(download).toHaveBeenCalledTimes(1));
    const [name, bytes] = vi.mocked(download).mock.calls[0]!;
    expect(name).toBe("Sir-Reginald-the-3rd.v4.png");
    const lifted = liftFile(bytes, name);
    expect((lifted.doc.data as JsonObject).name).toBe("Sir Reginald / the 3rd");
    expect(validate(lifted.doc, "card").filter((x) => x.severity === "error")).toEqual([]);
  });

  test("several cards: PNG is disabled while any card lacks a picture, naming it", async () => {
    const workspace = await openWorkspace();
    const a = await workspace.createBlank("card");
    await workspace.replaceAssetFile(a, 0, PIXEL);
    await workspace.flush();
    const b = await importCard(workspace, v4Card({ name: "Bare" }), "bare.json");
    const d = await dialog(workspace, [a, b]);
    expect(within(d).getByLabelText<HTMLInputElement>("PNG").disabled).toBe(true);
    expect(within(d).getByText("Add a main picture in Assets to export as PNG (none yet: Bare).")).toBeTruthy();
  });
});
```

Each `diff` block below is a unified diff against the file as the earlier tasks leave it. Apply it from the repo root with `git apply` (for example `git apply <<'PATCH'` … `PATCH`), or make the same edits by hand.

`apps/web/test/ExportDialog.test.tsx`:

```diff
diff --git a/apps/web/test/ExportDialog.test.tsx b/apps/web/test/ExportDialog.test.tsx
index bed91f4..f63365a 100644
--- a/apps/web/test/ExportDialog.test.tsx
+++ b/apps/web/test/ExportDialog.test.tsx
@@ -62,9 +62,13 @@ describe("ExportDialog", () => {
   test("a card that can't be written as PNG is listed as a failure", async () => {
     const user = userEvent.setup();
     const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
+    // An embedded main icon that isn't a PNG: PNG is offered (phase 4 §2.5), and the writer refuses the file.
+    await ws.addAsset(ids[0]!, { name: "main.jpg", bytes: new Uint8Array([1]), type: "icon" });
+    await ws.flush();
     await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
     const dialog = await screen.findByRole("dialog", { name: "Export cards" });
-    await within(dialog).findByText(/Minimal/);
+    await within(dialog).findByText(/^1 card: Minimal/);
+    await waitFor(() => expect(within(dialog).getByLabelText("PNG")).toHaveProperty("disabled", false));
     await user.click(within(dialog).getByLabelText("PNG"));
     await user.click(within(dialog).getByRole("button", { name: "Export" }));
     const failures = await within(dialog).findByRole("alert", { name: "Export failures" });
@@ -115,9 +119,12 @@ describe("ExportDialog", () => {
   test("the target defaults by format: V4 for JSON (V4 + V3.1 disabled), V4 + V3.1 for PNG and CHARX", async () => {
     const user = userEvent.setup();
     const { ws, ids } = await setup([["minimal.json", MINIMAL]]);
+    await ws.addAsset(ids[0]!, { name: "main.png", bytes: new Uint8Array([1]), type: "icon" }); // PNG needs a main picture
+    await ws.flush();
     await renderWithWorkspace(ws, <ExportDialog ids={ids} open onOpenChange={() => {}} />);
     const dialog = await screen.findByRole("dialog", { name: "Export cards" });
-    await within(dialog).findByText(/Minimal/);
+    await within(dialog).findByText(/^1 card: Minimal/);
+    await waitFor(() => expect(within(dialog).getByLabelText("PNG")).toHaveProperty("disabled", false));
     expect(within(dialog).getByLabelText("V4")).toHaveProperty("checked", true);
     expect(within(dialog).getByLabelText("V4 + V3.1")).toHaveProperty("disabled", true);
     await user.click(within(dialog).getByLabelText("PNG"));
```

- [ ] **Step 2: Run them and watch them fail**

Run: `pnpm vitest run apps/web/test/authoring.test.tsx apps/web/test/ExportDialog.test.tsx`
Expected: `Tests  13 failed | 17 passed (30)`. Every New-menu and App-level test times out waiting for a "New" button; the Extract tests find no "Extract as standalone lorebook" button; "EditorTabs has no Original tab…" lists "Original"; the three PNG-disabled tests find PNG enabled. (ExportDialog.test.tsx passes before and after: its two changed tests now give the card an embedded main icon.)

- [ ] **Step 3: Implement**

Create `apps/web/src/editor/lorebook/ExtractLorebook.tsx`:

```tsx
import { useId } from "react";
import type { JsonObject } from "@ccedit/core";
import { ExtractError, type CardId } from "@ccedit/workspace";
import { useRun } from "../../panels/useRun.ts";
import { useLock, useSelection, useWorkspace } from "../../state/WorkspaceContext.tsx";
import { extractBlocker } from "./book.ts";

/** Phase 4 §2.3: copy the card's lorebook into a new standalone lorebook (the card is not changed), then open it on
 * its Lorebook tab. Disabled, with the reason, when there is no book or the book has no entries. */
export function ExtractLorebook({ id, card }: { id: CardId; card: JsonObject }) {
  const workspace = useWorkspace();
  const selection = useSelection();
  const { readOnly } = useLock();
  const { error, run } = useRun();
  const reasonId = useId();
  const blocker = extractBlocker(card);
  const extract = () => run(async () => {
    const book = await workspace.extractLorebook(id);
    selection.selectCard(book);
    selection.setTab("lorebook");
  });
  return (
    <div className="extract-lorebook">
      <div className="field-row">
        <button type="button" disabled={readOnly || blocker !== undefined} aria-describedby={blocker ? reasonId : undefined}
          onClick={() => void extract()}>Extract as standalone lorebook</button>
        {blocker && <span id={reasonId} className="hint">{new ExtractError(blocker).message}</span>}
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
```

Create `apps/web/src/export/picture.ts`:

```ts
import type { JsonObject } from "@ccedit/core";
import { assetsOf } from "@ccedit/workspace";

/** The card's main icon is an embedded file: core's PNG writer takes it as the picture when the card has no stored
 * one (a CHARX card's main icon), so such a card has a main picture for PNG export. */
export function hasEmbeddedMainIcon(card: JsonObject): boolean {
  return assetsOf(card).some((a) => a.type === "icon" && a.name === "main" && typeof a.uri === "string" && a.uri.startsWith("embeded://"));
}
```

Each `diff` block below is a unified diff against the file as the earlier tasks leave it. Apply it from the repo root with `git apply` (for example `git apply <<'PATCH'` … `PATCH`), or make the same edits by hand.

`apps/web/src/list/CardList.tsx`:

```diff
diff --git a/apps/web/src/list/CardList.tsx b/apps/web/src/list/CardList.tsx
index 3394f30..678959a 100644
--- a/apps/web/src/list/CardList.tsx
+++ b/apps/web/src/list/CardList.tsx
@@ -1,7 +1,8 @@
 import { useEffect, useMemo, useState } from "react";
-import { Dialog } from "radix-ui";
+import { Dialog, DropdownMenu } from "radix-ui";
 import type { SourceForm } from "@ccedit/core";
-import type { CardSummary } from "@ccedit/workspace";
+import { originOf, type CardSummary } from "@ccedit/workspace";
+import { useRun } from "../panels/useRun.ts";
 import { useLock, useSelection, useSummaries, useWorkspace } from "../state/WorkspaceContext.tsx";
 import { VirtualList } from "../layout/VirtualList.tsx";
 import { Thumbnail } from "./Thumbnail.tsx";
@@ -34,6 +35,7 @@ export function CardList() {
   const [filter, setFilter] = useState<ListFilter>(NO_FILTER);
   const [confirming, setConfirming] = useState(false);
   const [removeError, setRemoveError] = useState<string | undefined>();
+  const { error: newError, run, clear: clearNewError } = useRun();
 
   // The remove dialog must not reopen by itself when this tab regains the lock.
   useEffect(() => { if (readOnly) setConfirming(false); }, [readOnly]);
@@ -61,6 +63,13 @@ export function CardList() {
     }
   };
 
+  /** New menu: a blank card or lorebook, opened at once on its first tab (phase 4 §2.2). */
+  const create = (kind: "card" | "lorebook") => void run(async () => {
+    const id = await workspace.createBlank(kind);
+    selection.selectCard(id);
+    selection.setTab(kind === "card" ? "character" : "lorebook");
+  });
+
   return (
     <div className="card-list">
       <div className="list-filters" role="group" aria-label="Filter cards">
@@ -78,6 +87,17 @@ export function CardList() {
       </div>
 
       <div className="list-actions">
+        <DropdownMenu.Root>
+          <DropdownMenu.Trigger asChild>
+            <button type="button" disabled={readOnly}>New</button>
+          </DropdownMenu.Trigger>
+          <DropdownMenu.Portal>
+            <DropdownMenu.Content className="menu" align="start">
+              <DropdownMenu.Item className="menu-item" disabled={readOnly} onSelect={() => create("card")}>Blank card</DropdownMenu.Item>
+              <DropdownMenu.Item className="menu-item" disabled={readOnly} onSelect={() => create("lorebook")}>Blank lorebook</DropdownMenu.Item>
+            </DropdownMenu.Content>
+          </DropdownMenu.Portal>
+        </DropdownMenu.Root>
         <label>
           <input type="checkbox" aria-label="Select all shown"
             checked={shown.length > 0 && shown.every((s) => checked.has(s.id))}
@@ -107,7 +127,10 @@ export function CardList() {
                   <Thumbnail summary={s} />
                   <span className="card-text">
                     <span className="card-name">{s.name || "(no name)"}</span>
-                    <span className="card-form">{formLabel(s.form)}{s.kind === "lorebook" ? " · lorebook" : ""}</span>
+                    <span className="card-form">
+                      {originOf(s) === "imported" ? formLabel(s.form) : <span className="badge badge-origin">{originOf(s)}</span>}
+                      {s.kind === "lorebook" ? " · lorebook" : ""}
+                    </span>
                   </span>
                   <Badges s={s} />
                 </button>
@@ -116,6 +139,13 @@ export function CardList() {
           }} />
       )}
 
+      {newError !== undefined && (
+        <p role="alert" className="notice notice-failed">
+          <span aria-hidden="true">✖</span> {newError}{" "}
+          <button type="button" className="link" onClick={clearNewError}>Dismiss</button>
+        </p>
+      )}
+
       {removeError !== undefined && (
         <p role="alert" className="notice notice-failed">
           <span aria-hidden="true">✖</span> {removeError}{" "}
```

`apps/web/src/editor/lorebook/book.ts`:

```diff
diff --git a/apps/web/src/editor/lorebook/book.ts b/apps/web/src/editor/lorebook/book.ts
index 4f67735..3a658e2 100644
--- a/apps/web/src/editor/lorebook/book.ts
+++ b/apps/web/src/editor/lorebook/book.ts
@@ -13,6 +13,13 @@ export function bookOf(card: JsonObject, kind: "card" | "lorebook"): JsonObject
   return isObject(data.character_book) ? data.character_book : undefined;
 }
 
+/** Why a card's lorebook can't be extracted (workspace extractLorebook's ExtractError reasons), or undefined. */
+export function extractBlocker(card: JsonObject): "no-book" | "no-entries" | undefined {
+  const book = bookOf(card, "card");
+  if (!book) return "no-book";
+  return Array.isArray(book.entries) && book.entries.length > 0 ? undefined : "no-entries";
+}
+
 export const entriesOf = (book: JsonObject | undefined): JsonObject[] => listed(book?.entries).map((e) => dictOf(e));
 
 /** A new id for `entry` as the `n`th (1-based) entry of the book, with the lift's scheme (core freshEntryId:
```

`apps/web/src/editor/lorebook/LorebookTab.tsx`:

```diff
diff --git a/apps/web/src/editor/lorebook/LorebookTab.tsx b/apps/web/src/editor/lorebook/LorebookTab.tsx
index cd5bddf..66ac765 100644
--- a/apps/web/src/editor/lorebook/LorebookTab.tsx
+++ b/apps/web/src/editor/lorebook/LorebookTab.tsx
@@ -6,6 +6,7 @@ import { entryIndexFromPath } from "../../state/selection.ts";
 import { NumberInput, TextInput } from "../fields.tsx";
 import { EntryList } from "./EntryList.tsx";
 import { EntryPane } from "./EntryPane.tsx";
+import { ExtractLorebook } from "./ExtractLorebook.tsx";
 import { bookOf, bookPointer, entriesOf, entryPointer, freshId, newEntry } from "./book.ts";
 
 const text = (v: Json | undefined): string => (typeof v === "string" ? v : "");
@@ -39,6 +40,7 @@ export function LorebookTab({ id }: { id: CardId }) {
           onClick={() => void edit([{ op: "add", path: bookPointer(kind), value: { extensions: {}, entries: [] } }], "Add lorebook")}>
           Add a lorebook
         </button>
+        {kind === "card" && <ExtractLorebook id={id} card={record.card} />}
       </div>
     );
   }
@@ -94,6 +96,8 @@ export function LorebookTab({ id }: { id: CardId }) {
 
   return (
     <div className="lorebook-tab">
+      {kind === "card" && <ExtractLorebook id={id} card={record.card} />}
+      {record.extractedFrom && <p className="hint">Extracted from {record.extractedFrom.name || "(no name)"}.</p>}
       <fieldset className="book-settings" data-path={bookPointer(kind)}>
         <legend>Book</legend>
         <TextInput label="Book name" path={bookPointer(kind, "name")} value={text(book.name)} readOnly={readOnly}
```

`apps/web/src/editor/EditorTabs.tsx`:

```diff
diff --git a/apps/web/src/editor/EditorTabs.tsx b/apps/web/src/editor/EditorTabs.tsx
index cd843d1..07cd20a 100644
--- a/apps/web/src/editor/EditorTabs.tsx
+++ b/apps/web/src/editor/EditorTabs.tsx
@@ -1,6 +1,6 @@
 import { useEffect, useRef, type ReactNode } from "react";
 import { Tabs } from "radix-ui";
-import type { CardId } from "@ccedit/workspace";
+import { originOf, type CardId } from "@ccedit/workspace";
 import { useCard, useSelection } from "../state/WorkspaceContext.tsx";
 import { focusField, type EditorTab } from "../state/selection.ts";
 import { ErrorBoundary } from "../ErrorBoundary.tsx";
@@ -49,7 +49,9 @@ export function EditorTabs({ id }: { id: CardId }) {
   const selection = useSelection();
   const content = useRef<HTMLDivElement>(null);
 
-  const tabs = record?.kind === "lorebook" ? LOREBOOK_TABS : CARD_TABS;
+  const all = record?.kind === "lorebook" ? LOREBOOK_TABS : CARD_TABS;
+  // A record made in the editor has no original file: no Original tab (phase 4 §2.4).
+  const tabs = record && originOf(record) !== "imported" ? all.filter((t) => t.tab !== "original") : all;
   const tab = tabs.some((t) => t.tab === selection.tab) ? selection.tab : tabs[0]!.tab;
 
   // Bring the selected field into view once its tab (and, in the lorebook, its entry) has rendered.
```

`apps/web/src/App.tsx`:

```diff
diff --git a/apps/web/src/App.tsx b/apps/web/src/App.tsx
index ba236f5..f38014e 100644
--- a/apps/web/src/App.tsx
+++ b/apps/web/src/App.tsx
@@ -1,7 +1,7 @@
 import { useEffect, useMemo, useRef, useState } from "react";
 import { Tabs } from "radix-ui";
-import { EditorLock, Workspace } from "@ccedit/workspace";
-import { WorkspaceProvider, broadcastLockChannel, pageLock, useSelection } from "./state/WorkspaceContext.tsx";
+import { EditorLock, Workspace, originOf } from "@ccedit/workspace";
+import { WorkspaceProvider, broadcastLockChannel, pageLock, useCard, useSelection } from "./state/WorkspaceContext.tsx";
 import { useUndoKeys } from "./state/useUndoKeys.ts";
 import { Columns } from "./layout/Columns.tsx";
 import { StatusBar } from "./layout/StatusBar.tsx";
@@ -65,13 +65,18 @@ function EditorArea() {
 }
 
 function SidePanel() {
+  const { current } = useSelection();
+  const record = useCard(current);
+  const [tab, setTab] = useState("review");
+  // A card made in the editor had no upgrade, so it has nothing to review (phase 4 §2.4): only Problems shows.
+  const authored = record !== undefined && originOf(record) !== "imported";
   return (
-    <Tabs.Root className="side-panel" defaultValue="review">
+    <Tabs.Root className="side-panel" value={authored ? "problems" : tab} onValueChange={setTab}>
       <Tabs.List aria-label="Side panel" className="tab-list">
-        <Tabs.Trigger value="review">Review</Tabs.Trigger>
+        {!authored && <Tabs.Trigger value="review">Review</Tabs.Trigger>}
         <Tabs.Trigger value="problems">Problems</Tabs.Trigger>
       </Tabs.List>
-      <Tabs.Content value="review"><ErrorBoundary name="review"><ReviewPanel /></ErrorBoundary></Tabs.Content>
+      {!authored && <Tabs.Content value="review"><ErrorBoundary name="review"><ReviewPanel /></ErrorBoundary></Tabs.Content>}
       <Tabs.Content value="problems"><ErrorBoundary name="problems"><ProblemsPanel /></ErrorBoundary></Tabs.Content>
     </Tabs.Root>
   );
```

`apps/web/src/panels/ReviewPanel.tsx`:

```diff
diff --git a/apps/web/src/panels/ReviewPanel.tsx b/apps/web/src/panels/ReviewPanel.tsx
index 602c22c..6c9703c 100644
--- a/apps/web/src/panels/ReviewPanel.tsx
+++ b/apps/web/src/panels/ReviewPanel.tsx
@@ -1,7 +1,7 @@
 import { useEffect, useState } from "react";
 import { Dialog } from "radix-ui";
 import { applyPatch, getAt, type Change, type Json } from "@ccedit/core";
-import { editPath, type CardId, type CardRecord, type Decision } from "@ccedit/workspace";
+import { editPath, originOf, type CardId, type CardRecord, type Decision } from "@ccedit/workspace";
 import { useCard, useLock, useSelection, useWorkspace } from "../state/WorkspaceContext.tsx";
 import { tabForPath } from "../state/selection.ts";
 import { download } from "../download.ts";
@@ -140,6 +140,8 @@ export function ReviewPanel() {
 
   if (cardId === undefined) return <p className="empty">Select a card to review its upgrade.</p>;
   if (!record) return <p role="status">Loading…</p>;
+  // No original and no upgrade: nothing to review, and no decisions file to name after an original.
+  if (originOf(record) !== "imported") return <p className="empty">This card was made in the editor, so there is no upgrade to review.</p>;
   const up = record.upgrade;
   if (!up) return <p className="empty">The review of this card is finished. Its changes are part of the card now.</p>;
 
```

`apps/web/src/export/ExportDialog.tsx`:

```diff
diff --git a/apps/web/src/export/ExportDialog.tsx b/apps/web/src/export/ExportDialog.tsx
index 2efeead..6596f98 100644
--- a/apps/web/src/export/ExportDialog.tsx
+++ b/apps/web/src/export/ExportDialog.tsx
@@ -1,8 +1,9 @@
-import { useEffect, useState } from "react";
+import { useEffect, useId, useState } from "react";
 import { Dialog } from "radix-ui";
 import { defaultTarget, type Change, type OutputFormat, type Target } from "@ccedit/core";
 import type { CardId, ExportResult } from "@ccedit/workspace";
 import { download } from "../download.ts";
+import { hasEmbeddedMainIcon } from "./picture.ts";
 import { mediaType } from "../media-type.ts";
 import { useFlushRegistry, useLock, useSummaries, useWorkspace } from "../state/WorkspaceContext.tsx";
 
@@ -36,6 +37,9 @@ export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open:
   const [result, setResult] = useState<ExportResult | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [previews, setPreviews] = useState<Preview[] | null>(null);
+  /** Cards (of those without a stored picture) whose main icon is an embedded file the PNG writer can take. */
+  const [embeddedIcon, setEmbeddedIcon] = useState<ReadonlySet<CardId>>(new Set());
+  const pngReasonId = useId();
 
   useEffect(() => {
     if (open) {
@@ -47,14 +51,38 @@ export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open:
   const chosen = summaries.filter((s) => ids.includes(s.id));
   const lorebookOnly = chosen.length > 0 && chosen.every((s) => s.kind === "lorebook");
   const someLorebooks = !lorebookOnly && chosen.some((s) => s.kind === "lorebook");
-  const effective: OutputFormat = lorebookOnly ? "json" : format;
+  // PNG needs a main picture (phase 4 §2.5): the stored picture, or an embedded main icon (a CHARX card's).
+  const withoutPicture = chosen.filter((s) => s.kind === "card" && !s.hasImage && !embeddedIcon.has(s.id));
+  const pngOff = withoutPicture.length > 0;
+  // Without a picture the dialog falls back to JSON with its default target (V4).
+  const pngForced = !lorebookOnly && format === "png" && pngOff;
+  const effective: OutputFormat = lorebookOnly || pngForced ? "json" : format;
+  const chosenTarget: Target = pngForced ? defaultTarget("json") : target;
   // V4 + V3.1 has no JSON form, and lorebooks are JSON only.
   const companionOff = effective === "json";
-  const effectiveTarget: Target = companionOff && target === "v4+v31" ? "v4" : target;
+  const effectiveTarget: Target = companionOff && chosenTarget === "v4+v31" ? "v4" : chosenTarget;
   const pending = chosen.filter((s) => s.pending > 0);
   const withErrors = chosen.filter((s) => s.errors > 0);
   const chosenKey = chosen.map((s) => `${s.id}:${s.updatedAt}`).join(",");
 
+  const pictureKey = chosen.filter((s) => s.kind === "card" && !s.hasImage).map((s) => s.id).join(",");
+  useEffect(() => {
+    if (!open || pictureKey === "") {
+      setEmbeddedIcon(new Set());
+      return;
+    }
+    let live = true;
+    void (async () => {
+      const found = new Set<CardId>();
+      for (const id of pictureKey.split(",")) {
+        const record = await workspace.card(id).catch(() => undefined);
+        if (record && hasEmbeddedMainIcon(record.card)) found.add(id);
+      }
+      if (live) setEmbeddedIcon(found);
+    })();
+    return () => { live = false; };
+  }, [open, pictureKey, workspace]);
+
   const pickFormat = (f: OutputFormat) => {
     setFormat(f);
     setTarget(defaultTarget(f));
@@ -133,12 +161,18 @@ export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open:
                   name="export-format"
                   value={f.value}
                   checked={effective === f.value}
-                  disabled={lorebookOnly && f.value !== "json"}
+                  disabled={(lorebookOnly && f.value !== "json") || (f.value === "png" && pngOff)}
+                  aria-describedby={f.value === "png" && pngOff && !lorebookOnly ? pngReasonId : undefined}
                   onChange={() => pickFormat(f.value)}
                 />
                 {f.label}
               </label>
             ))}
+            {pngOff && !lorebookOnly && (
+              <p id={pngReasonId} className="hint">
+                Add a main picture in Assets to export as PNG{chosen.length > 1 ? ` (none yet: ${withoutPicture.map((s) => s.name || "(no name)").join(", ")})` : ""}.
+              </p>
+            )}
             {lorebookOnly && <p>Lorebooks are written as JSON only.</p>}
             {someLorebooks && <p>Lorebooks in the selection are written as JSON{effectiveTarget === "v4+v31" ? ", as V4" : ""}.</p>}
           </fieldset>
```

`apps/web/src/styles/app.css`:

```diff
diff --git a/apps/web/src/styles/app.css b/apps/web/src/styles/app.css
index 9a2b1b5..2a7c25b 100644
--- a/apps/web/src/styles/app.css
+++ b/apps/web/src/styles/app.css
@@ -56,6 +56,13 @@ label { display: inline-flex; gap: 4px; align-items: center; }
 .badge { font-size: 11px; padding: 0 6px; border-radius: 999px; border: 1px solid currentColor; white-space: nowrap; }
 .badge-pending { color: var(--warning-text); background: var(--warning-bg); }
 .badge-error { color: var(--error-text); background: var(--error-bg); }
+.badge-origin { color: var(--text-muted); }
+
+/* New menu */
+.menu { background: var(--surface); color: var(--text); border: 1px solid var(--border); border-radius: var(--radius); padding: 4px; min-width: 160px; z-index: 10; }
+.menu-item { padding: 4px 8px; border-radius: var(--radius); cursor: default; outline: none; }
+.menu-item[data-highlighted] { outline: 2px solid var(--focus); }
+.menu-item[data-disabled] { opacity: 0.5; }
 
 .dialog-overlay { position: fixed; inset: 0; background: rgb(0 0 0 / 0.4); }
 .dialog { position: fixed; top: 50%; left: 50%; transform: translate(-50%, -50%); background: var(--surface); color: var(--text); border-radius: var(--radius); padding: 16px; width: min(480px, 92vw); max-height: 85vh; overflow: auto; border: 1px solid var(--border); }
```

- [ ] **Step 4: Run the tests again, then everything**

Run: `pnpm vitest run apps/web/test/authoring.test.tsx apps/web/test/ExportDialog.test.tsx`
Expected: `Test Files  2 passed (2)`, `Tests  30 passed (30)`.

Run: `pnpm typecheck && pnpm test && pnpm build:web && pnpm build:offline && CI=1 npx playwright test`
Expected: typecheck exits 0; `Tests  1378 passed | 6 skipped (1384)` (the 6 are the built-app scans, skipped until a build exists); both builds succeed; `40 passed` (all four projects).

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "Web: New menu (blank card, blank lorebook), Extract as standalone lorebook, original-only controls hidden for records made in the editor, PNG export needs a main picture"
```

### Task 5: Web: editor fix-ups (§3.2, §3.4.5 comments) and Apply decisions file (§3.5)

**Goal:** Script panes keep their state with their script; the pattern panel shows one truncation notice; a read-only export dialog no longer reloads on every option; a validation timeout rejects only its own request; commits refused after a reload (or during a reset / restore Replace) are shown; `pattern-protocol.ts`'s comments are fixed; the pattern-worker tests are deterministic; and the Review panel can apply a decisions file to this card or every imported card.

**Depends on:** Task 3 (`workspace.reloads`, `edit(…, { since })`, `CardReloadedError`, the "being reset or restored" refusal, `applyDecisionsFile`, `DecisionsApplied`; core `DecisionsFileError`), Task 4.

**Files:**
- Create: `apps/web/src/editor/scriptKeys.ts` (`carryKeys`), `apps/web/src/panels/ApplyDecisions.tsx` (`ApplyDecisions`, `appliedSentence`)
- Modify: `apps/web/src/editor/ScriptsTab.tsx` (panes keyed by `carryKeys` over canonical JSON; the Test panel is a disclosure button with `aria-expanded`, the tester stays mounted while hidden)
- Modify: `apps/web/src/scripts/PatternTester.tsx` (one notice), `apps/web/src/scripts/pattern-protocol.ts` (comments)
- Modify: `apps/web/src/export/ExportDialog.tsx` (read-only: one reload per open / lock change)
- Modify: `apps/web/src/validate/client.ts` (timeout of one request; newer ones re-sent to the new Worker)
- Modify: `apps/web/src/state/WorkspaceContext.tsx` (`useEdit` passes `{ since }`), `apps/web/src/editor/useFreshEdit.ts` (reads `workspace.reloads` when queuing)
- Modify: `apps/web/src/panels/ReviewPanel.tsx` (Apply decisions file… in the footer, also once the review is finished)
- Modify: `apps/web/test/PatternTester.test.tsx`, `apps/web/test/scripts.test.tsx` (the old double notice; the Test toggle stays enabled read-only), `apps/web/test/validate-worker.test.ts` (new timeout test), `apps/web/test/pattern-worker.test.ts` and `apps/web/test/pattern-node-worker.ts` (threads started before timing)
- Test: `apps/web/test/editor-fixups.test.tsx`, `apps/web/test/decisions-import.test.tsx`

**Acceptance Criteria:**
- [ ] `carryKeys(before, keys, after, fresh)`: an item equal to one before keeps its key (first unused match), a leftover keeps its position's key, the rest get fresh keys. Moving a script up takes its open Test panel (`aria-expanded="true"`, region "Test ‹name›") and its sample text with it; the other pane stays closed and empty.
- [ ] The Test panel opens with a disclosure button named "Test" (ruling 2: `<summary>` has no role for a role locator) (`aria-expanded`, `aria-controls`); it and Run test stay enabled read-only.
- [ ] A result with `truncated`, `matchesTruncated` or both shows exactly one notice: "‹n› matches (only the first are listed)"; "More matches not shown." is gone.
- [ ] Read-only export dialog: once previews have loaded, toggling provenance and the target calls `previewExport` again but never `workspace.reload`.
- [ ] Validation: when request A times out, only A rejects ("Validation timed out."); the hung Worker is terminated and a newer request B still waiting is sent to a new Worker and resolves with the inline result.
- [ ] `useFreshEdit` reads `workspace.reloads` when a commit is queued and passes `{ since }`; "Add script" whose card read is overtaken by `workspace.reload()` shows "This card was reloaded; your last change wasn't applied." and adds nothing. "Add script" while a reset writes the card shows "This card is being reset or restored; your change wasn't applied. Try again." (pinned; it shows through useRun already).
- [ ] `pattern-protocol.ts`: each limit's comment sits on its own constant (`SAMPLE_LIMIT` "The longest sample text a test accepts."), `PatternMatch.truncated` and the result flags say what each means.
- [ ] pattern-worker tests: every timed test uses threads that posted "ready" before the tester gets them; under 48 busy CPU loops the file passes 5 runs of 5 (it failed 3 of 3 before).
- [ ] Review panel: **Apply decisions file…** (disabled read-only; in the footer, and also under "The review of this card is finished." so "Every imported card" stays reachable — ruling 4) opens "Apply a decisions file" with "This card" (default) / "Every imported card" and a "Decisions file" input; Apply is disabled until a file is chosen. Applying calls `applyDecisionsFile` with `[cardId]` or every imported id and shows "Applied 1 of 2 decisions to 1 card; 1 didn't match." (singular/plural: "1 of 1 decision to 2 cards"). A bad file shows "This decisions file can't be used: ‹DecisionsFileError reason›. Nothing was changed." and changes nothing; the applied card gets one undo step.

**Verify:** `pnpm vitest run apps/web/test/editor-fixups.test.tsx apps/web/test/decisions-import.test.tsx apps/web/test/validate-worker.test.ts apps/web/test/PatternTester.test.tsx apps/web/test/scripts.test.tsx apps/web/test/pattern-worker.test.ts` → 6 files, 78 tests pass; `pnpm typecheck` exits 0; `pnpm test` → 1399 passed; builds and `CI=1 npx playwright test` → 40 passed.

**Steps:**

- [ ] **Step 1: Write the failing tests**

Create `apps/web/test/editor-fixups.test.tsx`:

```tsx
import { describe, expect, test, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { getAt, type Json } from "@ccedit/core";
import { MemoryStore, Workspace, type CardId, type CardRecord } from "@ccedit/workspace";
import { ScriptsTab } from "../src/editor/ScriptsTab.tsx";
import { carryKeys } from "../src/editor/scriptKeys.ts";
import { ExportDialog } from "../src/export/ExportDialog.tsx";
import { PatternTester, PatternTesterContext } from "../src/scripts/PatternTester.tsx";
import type { PatternTester as Tester } from "../src/scripts/testPattern.ts";
import { importCard, openWorkspace, renderReadOnly, renderWithWorkspace, v4Card } from "./helpers.tsx";

const at = async (ws: Workspace, id: CardId, path: string): Promise<Json | undefined> => getAt((await ws.card(id))!.card, path);
const script = (name: string) => ({ name, find: "/a/g", replace: "b", targets: ["ai_output"], mode: "display" });

describe("script panes keep their state with the script (§3.2.1)", () => {
  test("carryKeys: equal items keep their keys wherever they move; an item edited in place keeps its position's key", () => {
    let n = 0;
    const fresh = () => `k${++n}`;
    expect(carryKeys(["a", "b", "c"], ["1", "2", "3"], ["c", "a", "b"], fresh)).toEqual(["3", "1", "2"]);
    expect(carryKeys(["a", "b", "c"], ["1", "2", "3"], ["a", "c"], fresh)).toEqual(["1", "3"]);
    expect(carryKeys(["a", "b", "c"], ["1", "2", "3"], ["a", "B", "c"], fresh)).toEqual(["1", "2", "3"]);
    expect(carryKeys(["a", "a"], ["1", "2"], ["a", "a", "d"], fresh)).toEqual(["1", "2", "k1"]);
    expect(carryKeys([], [], ["x"], fresh)).toEqual(["k2"]);
  });

  test("Move up takes the open Test panel and its sample text along", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ scripts: [script("One"), script("Two")] }), "vee.json");
    await renderWithWorkspace(workspace, <ScriptsTab id={id} />);
    const user = userEvent.setup();
    const two = await screen.findByRole("group", { name: "Two" });
    await user.click(within(two).getByRole("button", { name: "Test" }));
    await user.type(within(two).getByLabelText("Sample text"), "aaa");
    await user.click(within(two).getByRole("button", { name: "Move up" }));
    await waitFor(async () => expect(await at(workspace, id, "/data/scripts/0/name")).toBe("Two"));
    await waitFor(() => expect(screen.getAllByRole("group").filter((g) => g.classList.contains("script-pane")).map((g) => g.getAttribute("aria-label"))).toEqual(["Two", "One"]));
    const moved = screen.getByRole("group", { name: "Two" });
    expect(within(moved).getByRole("button", { name: "Test" }).getAttribute("aria-expanded")).toBe("true");
    expect(within(moved).getByRole("region", { name: "Test Two" })).toBeTruthy();
    expect(within(moved).getByLabelText<HTMLTextAreaElement>("Sample text").value).toBe("aaa");
    const other = screen.getByRole("group", { name: "One" });
    expect(within(other).getByRole("button", { name: "Test" }).getAttribute("aria-expanded")).toBe("false");
    expect(within(other).queryByRole("region", { name: "Test One" })).toBeNull();
    expect(within(other).getByLabelText<HTMLTextAreaElement>("Sample text", { selector: "textarea" }).value).toBe("");
  });
});

describe("the pattern panel shows one truncation notice (§3.2.2)", () => {
  const answer = (truncated: boolean, matchesTruncated: boolean): Tester => ({
    test: async () => ({ ok: true, output: "b", truncated, outputTruncated: false, matchesTruncated, matches: [{ index: 0, text: "a", groups: [], truncated: false }] }),
    dispose: () => {},
  });
  test.each([[true, true], [true, false], [false, true]])("truncated %s, reply budget ran out %s", async (truncated, matchesTruncated) => {
    render(<PatternTesterContext value={answer(truncated, matchesTruncated)}><PatternTester pattern="a" flags="g" replacement="b" /></PatternTesterContext>);
    await userEvent.setup().click(screen.getByRole("button", { name: "Run test" }));
    const result = await screen.findByRole("status", { name: "Test result" });
    expect(within(result).getAllByText(/only the first are listed|not shown/)).toHaveLength(1);
    expect(within(result).getByText("1 match (only the first are listed)")).toBeTruthy();
  });
});

describe("export dialog in a read-only tab (§3.2.3)", () => {
  test("toggling an option doesn't reload the workspace again", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card({ name: "Vee" }), "vee.json");
    await renderReadOnly(workspace, <ExportDialog ids={[id]} open onOpenChange={() => {}} />);
    const dialog = await screen.findByRole("dialog", { name: "Export cards" });
    const exportButton = within(dialog).getByRole<HTMLButtonElement>("button", { name: "Export" });
    await waitFor(() => expect(exportButton.disabled).toBe(false));
    const reload = vi.spyOn(workspace, "reload");
    const previews = vi.spyOn(workspace, "previewExport");
    const user = userEvent.setup();
    await user.click(within(dialog).getByLabelText(/provenance/));
    await user.click(within(dialog).getByLabelText("V3.1"));
    await waitFor(() => expect(previews).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(exportButton.disabled).toBe(false));
    expect(reload).not.toHaveBeenCalled();
  });
});

describe("a commit queued before a reload is refused and shown (§3.1.2)", () => {
  test("Add script waiting on the card while the workspace reloads: the change isn't applied and the reason shows", async () => {
    const workspace = await openWorkspace();
    const id = await importCard(workspace, v4Card(), "vee.json");
    await workspace.flush();
    await renderWithWorkspace(workspace, <ScriptsTab id={id} />);
    await screen.findByText("No scripts.");
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const real = workspace.card.bind(workspace);
    const card = vi.spyOn(workspace, "card").mockImplementationOnce(async (cardId: CardId) => { await gate; return real(cardId); });
    await userEvent.setup().click(screen.getByRole("button", { name: "Add script" }));
    await waitFor(() => expect(card).toHaveBeenCalled());
    await workspace.reload();
    release();
    expect((await screen.findByRole("alert")).textContent).toBe("This card was reloaded; your last change wasn't applied.");
    expect(await at(workspace, id, "/data/scripts")).toBeUndefined();
  });

  test("a change while the card is being reset is refused and shown", async () => {
    /** putRecord can be held, as a slow IndexedDB write would be. */
    class Gated extends MemoryStore {
      gate: Promise<void> | undefined;
      override async putRecord(record: CardRecord): Promise<void> {
        if (this.gate) await this.gate;
        return super.putRecord(record);
      }
    }
    const store = new Gated();
    const workspace = await Workspace.open({ store });
    const id = await importCard(workspace, v4Card(), "vee.json");
    await renderWithWorkspace(workspace, <ScriptsTab id={id} />);
    await screen.findByText("No scripts.");
    await workspace.edit(id, [{ op: "replace", path: "/data/name", value: "Renamed" }], "Rename"); // an autosave for the reset to write first
    let release!: () => void;
    store.gate = new Promise<void>((r) => (release = r));
    const reset = workspace.reset(id);
    await new Promise((r) => setTimeout(r, 5));
    await userEvent.setup().click(screen.getByRole("button", { name: "Add script" }));
    expect((await screen.findByRole("alert")).textContent).toBe("This card is being reset or restored; your change wasn't applied. Try again.");
    store.gate = undefined;
    release();
    await reset;
    expect(await at(workspace, id, "/data/scripts")).toBeUndefined();
  });
});
```

Create `apps/web/test/decisions-import.test.tsx`:

```tsx
import { describe, expect, test } from "vitest";
import { useEffect } from "react";
import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { decisionKey, type CardId, type Workspace } from "@ccedit/workspace";
import { ReviewPanel } from "../src/panels/ReviewPanel.tsx";
import { useSelection } from "../src/state/WorkspaceContext.tsx";
import { encode, importCard, openWorkspace, renderReadOnly, renderWithWorkspace, v2Card } from "./helpers.tsx";

/** Selects card `id`, then shows the Review panel, as the app does. */
function Selected({ id }: { id: CardId }) {
  const selection = useSelection();
  useEffect(() => { if (selection.current !== id) selection.selectCard(id); }, [selection, id]);
  return selection.current === id ? <ReviewPanel /> : null;
}

/** A decisions file that rejects card `id`'s tags-rating judgement, plus `extra` decisions that match nothing. */
async function rejectFile(ws: Workspace, id: CardId, extra = 0): Promise<File> {
  const change = (await ws.card(id))!.upgrade!.report.changes.find((c) => c.kind === "judgement")!;
  const decisions: Record<string, unknown> = { [decisionKey(change)]: { kind: "reject" } };
  for (let i = 0; i < extra; i++) decisions[`no-such-step:/data/nothing-${i}:null`] = { kind: "accept" };
  return new File([encode({ tool: "ccedit", version: 1, decisions }) as Uint8Array<ArrayBuffer>], "aria.decisions.json", { type: "application/json" });
}

async function setup() {
  const workspace = await openWorkspace();
  const aria = await importCard(workspace, v2Card(), "aria.json");
  const bob = await importCard(workspace, v2Card({ name: "Bob" }), "bob.json");
  await workspace.createBlank("card"); // skipped by "every imported card"
  await renderWithWorkspace(workspace, <Selected id={aria} />);
  await screen.findByRole("region", { name: "Step tags-rating" });
  return { workspace, aria, bob, user: userEvent.setup() };
}

const pending = async (ws: Workspace, id: CardId) => (await ws.card(id))!.upgrade!.pending.length;

async function openDialog(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Apply decisions file…" }));
  return screen.findByRole("dialog", { name: "Apply a decisions file" });
}

describe("Apply decisions file (§3.5)", () => {
  test("this card: only its pending judgement is decided, as one undo step, and the summary says what matched", async () => {
    const { workspace, aria, bob, user } = await setup();
    const file = await rejectFile(workspace, aria, 1);
    const dialog = await openDialog(user);
    expect(within(dialog).getByLabelText<HTMLInputElement>("This card").checked).toBe(true);
    await user.upload(within(dialog).getByLabelText("Decisions file"), file);
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    expect((await within(dialog).findByRole("status")).textContent).toBe("Applied 1 of 2 decisions to 1 card; 1 didn't match.");
    expect(await pending(workspace, aria)).toBe(0);
    expect(await pending(workspace, bob)).toBe(1);
    expect(workspace.canUndo(aria)).toBe(true);
    await workspace.undo(aria);
    expect(await pending(workspace, aria)).toBe(1);
    expect(workspace.canUndo(aria)).toBe(false);
  });

  test("every imported card", async () => {
    const { workspace, aria, bob, user } = await setup();
    const file = await rejectFile(workspace, aria);
    const dialog = await openDialog(user);
    await user.click(within(dialog).getByLabelText("Every imported card"));
    await user.upload(within(dialog).getByLabelText("Decisions file"), file);
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    expect((await within(dialog).findByRole("status")).textContent).toBe("Applied 1 of 1 decision to 2 cards; 0 didn't match.");
    expect(await pending(workspace, aria)).toBe(0);
    expect(await pending(workspace, bob)).toBe(0);
  });

  test.each([
    ["not JSON", "{ nope", "the file is not JSON"],
    ["another version", JSON.stringify({ tool: "ccedit", version: 2, decisions: {} }), "decisions file version 2 is not 1"],
  ])("a file that is %s is refused with the reason; nothing changes", async (_, text, reason) => {
    const { workspace, aria, user } = await setup();
    const dialog = await openDialog(user);
    await user.upload(within(dialog).getByLabelText("Decisions file"), new File([text], "bad.json", { type: "application/json" }));
    await user.click(within(dialog).getByRole("button", { name: "Apply" }));
    expect((await within(dialog).findByRole("alert")).textContent).toBe(`This decisions file can't be used: ${reason}. Nothing was changed.`);
    expect(within(dialog).queryByRole("status")).toBeNull();
    expect(await pending(workspace, aria)).toBe(1);
    expect(workspace.canUndo(aria)).toBe(false);
  });

  test("Apply is disabled until a file is chosen", async () => {
    const { user } = await setup();
    const dialog = await openDialog(user);
    expect(within(dialog).getByRole<HTMLButtonElement>("button", { name: "Apply" }).disabled).toBe(true);
  });

  test("read-only: Apply decisions file… is disabled", async () => {
    const workspace = await openWorkspace();
    const aria = await importCard(workspace, v2Card(), "aria.json");
    await renderReadOnly(workspace, <Selected id={aria} />);
    await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Apply decisions file…" }).disabled).toBe(true));
  });
});
```

Each `diff` block below is a unified diff against the file as the earlier tasks leave it. Apply it from the repo root with `git apply` (for example `git apply <<'PATCH'` … `PATCH`), or make the same edits by hand.

`apps/web/test/validate-worker.test.ts`:

```diff
diff --git a/apps/web/test/validate-worker.test.ts b/apps/web/test/validate-worker.test.ts
index 9f97ad7..a538534 100644
--- a/apps/web/test/validate-worker.test.ts
+++ b/apps/web/test/validate-worker.test.ts
@@ -128,4 +128,28 @@ describe("the client", () => {
       vi.useRealTimers();
     }
   });
+  test("a timeout rejects only its own request: a newer one waiting on the hung Worker goes to the new Worker", async () => {
+    vi.useFakeTimers();
+    try {
+      const workers: ChannelWorker[] = [];
+      const validator = workerValidator(() => {
+        const w = new ChannelWorker();
+        if (workers.length === 0) w.postMessage = () => {}; // hung: swallows requests
+        workers.push(w);
+        return w;
+      });
+      const older = validator.validate(busy(), "card", []);
+      const failed = expect(older).rejects.toThrow("Validation timed out.");
+      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS / 2);
+      const newer = validator.validate(lifted("v3-minimal.json").doc, "card", []);
+      await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS / 2);
+      await failed;
+      expect(workers[0]!.terminated).toBe(true);
+      vi.useRealTimers();
+      await expect(newer).resolves.toEqual(validate(lifted("v3-minimal.json").doc, "card"));
+      expect(workers).toHaveLength(2);
+    } finally {
+      vi.useRealTimers();
+    }
+  });
 });
```

`apps/web/test/PatternTester.test.tsx`:

```diff
diff --git a/apps/web/test/PatternTester.test.tsx b/apps/web/test/PatternTester.test.tsx
index cea2fc9..2a41d1d 100644
--- a/apps/web/test/PatternTester.test.tsx
+++ b/apps/web/test/PatternTester.test.tsx
@@ -97,6 +97,6 @@ describe("PatternTester", () => {
     renderWith(tester);
     await userEvent.setup().click(screen.getByRole("button", { name: "Run test" }));
     expect(await screen.findByText("Output truncated at 100,000 characters.")).toBeTruthy();
-    expect(screen.getByText("More matches not shown.")).toBeTruthy();
+    expect(screen.getByText("0 matches (only the first are listed)")).toBeTruthy();
   });
 });
```

`apps/web/test/scripts.test.tsx`:

```diff
diff --git a/apps/web/test/scripts.test.tsx b/apps/web/test/scripts.test.tsx
index daaf888..bc49f4a 100644
--- a/apps/web/test/scripts.test.tsx
+++ b/apps/web/test/scripts.test.tsx
@@ -139,11 +139,12 @@ describe("Scripts tab", () => {
     await renderReadOnly(workspace, <ScriptsTab id={id} />);
     await screen.findByRole("group", { name: "Sold" });
     // The Test panels edit nothing, so they stay usable; every control that edits the card is disabled.
-    const editing = (el: HTMLElement) => el.closest(".pattern-tester") === null;
+    const editing = (el: HTMLElement) => el.closest(".script-test") === null;
     for (const b of screen.getAllByRole("button").filter(editing)) expect((b as HTMLButtonElement).disabled).toBe(true);
     for (const c of screen.getAllByRole("checkbox")) expect((c as HTMLInputElement).disabled).toBe(true);
     for (const s of screen.getAllByRole("combobox")) expect((s as HTMLSelectElement).disabled).toBe(true);
     for (const t of screen.getAllByRole("textbox").filter(editing)) expect((t as HTMLInputElement).readOnly).toBe(true);
-    for (const b of document.querySelectorAll<HTMLButtonElement>(".pattern-tester button")) expect(b.disabled).toBe(false);
+    // The Test toggle and Run test (hidden until opened) stay enabled.
+    for (const b of document.querySelectorAll<HTMLButtonElement>(".script-test button")) expect(b.disabled).toBe(false);
   });
 });
```

`apps/web/test/pattern-node-worker.ts`:

```diff
diff --git a/apps/web/test/pattern-node-worker.ts b/apps/web/test/pattern-node-worker.ts
index 5ab50fb..f7dc6e9 100644
--- a/apps/web/test/pattern-node-worker.ts
+++ b/apps/web/test/pattern-node-worker.ts
@@ -6,3 +6,6 @@ import { attach, type Port } from "../src/scripts/pattern.worker.ts";
 const port: Port = { onmessage: null, postMessage: (m) => parentPort!.postMessage(m) };
 attach(port);
 parentPort!.on("message", (data) => port.onmessage?.({ data } as MessageEvent));
+// The handler is loaded and listening (the first message, never a PatternResponse): the test times patterns only
+// after this (ThreadWorker.ready in pattern-worker.test.ts).
+parentPort!.postMessage("ready");
```

`apps/web/test/pattern-worker.test.ts`:

```diff
diff --git a/apps/web/test/pattern-worker.test.ts b/apps/web/test/pattern-worker.test.ts
index e9b74e8..9ecacfc 100644
--- a/apps/web/test/pattern-worker.test.ts
+++ b/apps/web/test/pattern-worker.test.ts
@@ -76,8 +76,15 @@ class ThreadWorker implements WorkerLike {
   onmessageerror: ((e: MessageEvent) => void) | null = null;
   readonly thread = new Worker(new URL("./pattern-node-worker.ts", import.meta.url));
   terminated = false;
+  /** Resolves once the thread has loaded the handler (its first message, "ready", which never reaches onmessage). */
+  readonly ready: Promise<void>;
   constructor() {
-    this.thread.on("message", (data: unknown) => this.onmessage?.({ data } as MessageEvent));
+    let started!: () => void;
+    this.ready = new Promise((resolve) => (started = resolve));
+    this.thread.on("message", (data: unknown) => {
+      if (data === "ready") started();
+      else this.onmessage?.({ data } as MessageEvent);
+    });
     this.thread.on("messageerror", () => this.onmessageerror?.({} as MessageEvent));
     this.thread.on("error", (e: Error) => this.onerror?.({ message: e.message, preventDefault() {} } as ErrorEvent));
   }
@@ -90,21 +97,43 @@ class ThreadWorker implements WorkerLike {
   }
 }
 
+/**
+ * Threads started and loaded before the tester asks for them, handed out in order. Starting a thread (and loading
+ * the TypeScript handler in it) is not part of what these tests time: on a loaded machine it alone can take longer
+ * than the 250 ms limit, which made a test that spawned on demand answer "pattern too slow" at random.
+ */
+async function startedThreads(n: number): Promise<{ spawn: () => ThreadWorker; threads: ThreadWorker[]; spawned: () => number }> {
+  const threads = Array.from({ length: n }, () => new ThreadWorker());
+  await Promise.all(threads.map((t) => t.ready));
+  let next = 0;
+  return {
+    threads,
+    spawn: () => {
+      const t = threads[next];
+      if (!t) throw new Error("the test started too few threads");
+      next++;
+      return t;
+    },
+    spawned: () => next,
+  };
+}
+
 // /^(a+)+$/ backtracks exponentially on "aaa…ab": it would run for far longer than any test.
 const CATASTROPHIC = ["^(a+)+$", "", "x", `${"a".repeat(40)}b`] as const;
 
 describe("testPattern's Worker client, on a real thread", () => {
   test("a pattern's result comes back from the Worker", async () => {
-    const tester = workerPatternTester(() => new ThreadWorker());
+    const { spawn } = await startedThreads(1);
+    const tester = workerPatternTester(spawn);
     expect(await tester.test("b", "g", "B", "abcb")).toMatchObject({ ok: true, output: "aBcB" });
     expect(await tester.test("(", "", "", "x")).toMatchObject({ ok: false, reason: "invalid" });
     tester.dispose();
   });
 
   test("a catastrophic pattern is stopped at the limit: the Worker is terminated and the next test gets a new one", async () => {
-    const workers: ThreadWorker[] = [];
-    const tester = workerPatternTester(() => { const w = new ThreadWorker(); workers.push(w); return w; }, 250);
-    expect(await tester.test("a", "", "b", "a")).toMatchObject({ ok: true, output: "b" }); // the thread is up
+    const { spawn, threads: workers, spawned } = await startedThreads(2);
+    const tester = workerPatternTester(spawn, 250);
+    expect(await tester.test("a", "", "b", "a")).toMatchObject({ ok: true, output: "b" });
     const started = performance.now();
     expect(await tester.test(...CATASTROPHIC)).toEqual({ ok: false, reason: "timeout", message: TOO_SLOW });
     const took = performance.now() - started;
@@ -112,19 +141,21 @@ describe("testPattern's Worker client, on a real thread", () => {
     expect(took).toBeLessThan(2000);
     expect(workers[0]!.terminated).toBe(true);
     expect(await tester.test("a", "g", "b", "aa")).toMatchObject({ ok: true, output: "bb" });
-    expect(workers).toHaveLength(2);
+    expect(spawned()).toBe(2);
     expect(workers[1]!.terminated).toBe(false);
     tester.dispose();
     expect(workers[1]!.terminated).toBe(true);
   });
 
   test("tests run one at a time, so a slow one doesn't use up the next one's time", async () => {
-    const tester = workerPatternTester(() => new ThreadWorker(), 250);
+    const { spawn, threads } = await startedThreads(2);
+    const tester = workerPatternTester(spawn, 250);
     await tester.test("a", "", "b", "a");
     const [slow, quick] = await Promise.all([tester.test(...CATASTROPHIC), tester.test("c", "", "d", "c")]);
     expect(slow).toMatchObject({ reason: "timeout" });
     expect(quick).toMatchObject({ ok: true, output: "d" });
     tester.dispose();
+    for (const t of threads) t.terminate();
   });
 
   test("a Worker that can't start, or fails, is reported", async () => {
```

- [ ] **Step 2: Run them and watch them fail**

Run: `pnpm vitest run apps/web/test/editor-fixups.test.tsx apps/web/test/decisions-import.test.tsx apps/web/test/validate-worker.test.ts apps/web/test/PatternTester.test.tsx apps/web/test/scripts.test.tsx apps/web/test/pattern-worker.test.ts`
Expected: `Test Files  4 failed | 2 passed (6)`, `Tests  8 failed | 62 passed (70)`: editor-fixups.test.tsx can't load (`Failed to resolve import "../src/editor/scriptKeys.ts"`); every decisions-import test (no "Apply decisions file…" button); the new validate-worker test (`promise rejected "Error: Validation timed out." instead of resolving`); PatternTester "a truncated output is said so" (no "0 matches (only the first are listed)"). With a stub `scriptKeys.ts` in place, editor-fixups fails 5 of 8: the move test (state stays at the position), the two notice cases with `matchesTruncated` (two notices), the export dialog (`"reload" … called 2 times`) and the reload test (no alert, the script was added). The reset test passes already (pinned). pattern-worker.test.ts passes on an idle machine; the change makes it pass under load too (see Acceptance Criteria).

- [ ] **Step 3: Implement**

Create `apps/web/src/editor/scriptKeys.ts`:

```ts
/**
 * Stable keys for a list that changes under the editor (phase 4 §3.2.1): `before` and `after` are the items as
 * text (canonical JSON), `keys` the keys `before` had. An item equal to one before keeps that one's key, the first
 * unused match in order (a move, a delete, an undo of either); an item left over keeps the key of the leftover at
 * its own position (an edit in place); the rest get fresh keys.
 */
export function carryKeys(before: readonly string[], keys: readonly string[], after: readonly string[], fresh: () => string): string[] {
  const out: (string | undefined)[] = after.map(() => undefined);
  const used = new Set<number>();
  after.forEach((text, i) => {
    const j = before.findIndex((b, k) => !used.has(k) && b === text);
    if (j < 0) return;
    used.add(j);
    out[i] = keys[j];
  });
  after.forEach((_, i) => {
    if (out[i] !== undefined || i >= before.length || used.has(i)) return;
    used.add(i);
    out[i] = keys[i];
  });
  return out.map((k) => k ?? fresh());
}
```

Create `apps/web/src/panels/ApplyDecisions.tsx`:

```tsx
import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { DecisionsFileError } from "@ccedit/core";
import { originOf, type CardId, type DecisionsApplied } from "@ccedit/workspace";
import { useLock, useSummaries, useWorkspace } from "../state/WorkspaceContext.tsx";
import { useRun } from "./useRun.ts";

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** The summary after applying: "Applied 12 of 40 decisions to 3 cards; 28 didn't match." (phase 4 §3.5). */
export const appliedSentence = (r: DecisionsApplied): string =>
  `Applied ${r.applied} of ${count(r.total, "decision", "decisions")} to ${count(r.cards, "card", "cards")}; ${r.unmatched} didn't match.`;

/**
 * Phase 4 §3.5: read a decisions file (main §10.1, what `ccedit upgrade --decisions` takes) and apply it to the open
 * card or to every imported card. Only pending judgements are decided; each changed card gets one undo step. A
 * malformed file, or one of another version, is refused with the reason and changes nothing.
 */
export function ApplyDecisions({ cardId }: { cardId: CardId }) {
  const workspace = useWorkspace();
  const summaries = useSummaries();
  const { readOnly } = useLock();
  const { error, run, clear } = useRun();
  const [open, setOpen] = useState(false);
  const [scope, setScope] = useState<"card" | "all">("card");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<DecisionsApplied | null>(null);

  // Another tab took over: nothing can be applied here now.
  useEffect(() => { if (readOnly) setOpen(false); }, [readOnly]);

  const start = () => {
    setScope("card");
    setFile(null);
    setResult(null);
    clear();
    setOpen(true);
  };

  const apply = async () => {
    if (!file || readOnly) return;
    const ids = scope === "card" ? [cardId] : (summaries ?? []).filter((s) => originOf(s) === "imported").map((s) => s.id);
    setBusy(true);
    setResult(null);
    await run(async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      try {
        setResult(await workspace.applyDecisionsFile(ids, bytes));
      } catch (e) {
        if (e instanceof DecisionsFileError) throw new Error(`This decisions file can't be used: ${e.message}. Nothing was changed.`);
        throw e;
      }
    });
    setBusy(false);
  };

  return (
    <>
      <button type="button" disabled={readOnly} onClick={start}>Apply decisions file…</button>
      <Dialog.Root open={open && !readOnly} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog">
            <Dialog.Title>Apply a decisions file</Dialog.Title>
            <Dialog.Description>
              Decide pending judgements from a decisions file (one exported here, or used with ccedit upgrade
              --decisions). A decision applies only where the same step met the same value at the same place;
              judgements already decided stay as they are. Each changed card gets one undo step.
            </Dialog.Description>
            <fieldset>
              <legend>Apply to</legend>
              <label>
                <input type="radio" name="decisions-scope" checked={scope === "card"} onChange={() => setScope("card")} /> This card
              </label>
              <label>
                <input type="radio" name="decisions-scope" checked={scope === "all"} onChange={() => setScope("all")} /> Every imported card
              </label>
            </fieldset>
            <label className="field">
              <span className="field-label">Decisions file</span>
              <input type="file" accept=".json,application/json"
                onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); clear(); }} />
            </label>
            {result && <p role="status">{appliedSentence(result)}</p>}
            {error && <p role="alert">{error}</p>}
            <div className="dialog-actions">
              <button type="button" className="primary" disabled={readOnly || busy || file === null} onClick={() => void apply()}>Apply</button>
              <Dialog.Close asChild><button type="button">Close</button></Dialog.Close>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
```

Replace `apps/web/src/scripts/pattern-protocol.ts` with:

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
  /** The matched text, cut to MATCH_TEXT_LIMIT characters. */
  text: string;
  /** The numbered groups, at most MAX_GROUPS, each cut to MATCH_TEXT_LIMIT characters; null for a group that didn't
   * take part in the match. */
  groups: (string | null)[];
  /** Something of this match was left out: its text or a group value was cut, or it has more than MAX_GROUPS groups. */
  truncated: boolean;
}

export type PatternResult =
  | {
    ok: true;
    /** The replaced text, cut to OUTPUT_LIMIT characters (then outputTruncated). */
    output: string;
    matches: PatternMatch[];
    /** There were more than MAX_MATCHES matches: only the first are listed. */
    truncated: boolean;
    outputTruncated: boolean;
    /** The reply budget (REPLY_LIMIT) ran out: the list stops before the last match found. */
    matchesTruncated: boolean;
  }
  | { ok: false; reason: "invalid" | "error" | "timeout"; message: string };

export type PatternResponse = { seq: number; result: PatternResult };

/** At most this many matches are listed. */
export const MAX_MATCHES = 100;

/** Nothing larger crosses from the Worker to the page: the output is cut to OUTPUT_LIMIT characters, and each listed
 * match text or group value to MATCH_TEXT_LIMIT. */
export const OUTPUT_LIMIT = 100_000;
export const MATCH_TEXT_LIMIT = 200;
/** At most this many groups are listed per match. */
export const MAX_GROUPS = 20;
/** One budget for the whole reply: the output plus every listed match text and group value. */
export const REPLY_LIMIT = 200_000;
/** The longest sample text a test accepts. */
export const SAMPLE_LIMIT = 100_000;
export const SAMPLE_TOO_LONG = `Sample text is longer than ${SAMPLE_LIMIT.toLocaleString("en-US")} characters.`;
```

Each `diff` block below is a unified diff against the file as the earlier tasks leave it. Apply it from the repo root with `git apply` (for example `git apply <<'PATCH'` … `PATCH`), or make the same edits by hand.

`apps/web/src/editor/ScriptsTab.tsx`:

```diff
diff --git a/apps/web/src/editor/ScriptsTab.tsx b/apps/web/src/editor/ScriptsTab.tsx
index 2336be1..77dceaa 100644
--- a/apps/web/src/editor/ScriptsTab.tsx
+++ b/apps/web/src/editor/ScriptsTab.tsx
@@ -1,10 +1,12 @@
-import { dictOf, getAt, isObject, languageTag, listed, patternProblem, pointer, splitPattern, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
+import { useId, useRef, useState } from "react";
+import { canonicalJson, dictOf, getAt, isObject, languageTag, listed, patternProblem, pointer, splitPattern, type Json, type JsonObject, type PatchOp } from "@ccedit/core";
 import type { CardId } from "@ccedit/workspace";
 import { PatternTester } from "../scripts/PatternTester.tsx";
 import { useRun } from "../panels/useRun.ts";
 import { useCard, useLock } from "../state/WorkspaceContext.tsx";
 import { ChipInput, NumberInput, SelectInput, TextInput } from "./fields.tsx";
 import { useFreshEdit } from "./useFreshEdit.ts";
+import { carryKeys } from "./scriptKeys.ts";
 
 const SCRIPTS = pointer("data", "scripts");
 /** V4 §11.2. */
@@ -52,6 +54,8 @@ const listOps = (list: Json[]): PatchOp[] => (list.length ? [{ op: "add", path:
 function ScriptPane({ id, index, count, script, readOnly }: { id: CardId; index: number; count: number; script: JsonObject; readOnly: boolean }) {
   const commit = useFreshEdit(id);
   const { error, run } = useRun();
+  const [testing, setTesting] = useState(false);
+  const testId = useId();
   const p = (...rest: (string | number)[]) => pointer("data", "scripts", index, ...rest);
   const find = splitFind(text(script.find));
   const problem = patternProblem(text(script.find));
@@ -144,11 +148,14 @@ function ScriptPane({ id, index, count, script, readOnly }: { id: CardId; index:
       <TextInput label="Language (BCP 47)" path={p("lang")} value={lang} readOnly={readOnly}
         onCommit={(v) => set("lang", "Set script language")(v === "" ? undefined : (languageTag(v) ?? v))} />
       {lang !== "" && languageTag(lang) === null && <p className="inline-error">"{lang}" isn't a language tag (such as en or zh-Hant).</p>}
-      <details className="script-test">
-        <summary>Test</summary>
-        {/* The tester changes nothing on the card, so it stays usable in a read-only tab. */}
-        <PatternTester label={`Test ${title}`} pattern={find.pattern} flags={find.flags} replacement={text(script.replace)} />
-      </details>
+      <div className="script-test">
+        {/* A disclosure button (a <summary> has no role to find it by). The tester stays mounted while hidden, so
+            its sample text is kept; it changes nothing on the card, so it stays usable in a read-only tab. */}
+        <button type="button" aria-expanded={testing} aria-controls={testId} onClick={() => setTesting((t) => !t)}>Test</button>
+        <div id={testId} hidden={!testing}>
+          <PatternTester label={`Test ${title}`} pattern={find.pattern} flags={find.flags} replacement={text(script.replace)} />
+        </div>
+      </div>
     </section>
   );
 }
@@ -160,8 +167,16 @@ export function ScriptsTab({ id }: { id: CardId }) {
   const { readOnly } = useLock();
   const { error, run } = useRun();
   const commit = useFreshEdit(id);
+  const keyed = useRef<{ texts: string[]; keys: string[]; next: number }>({ texts: [], keys: [], next: 0 });
   if (!record) return <p role="status">Loading…</p>;
   const scripts = scriptsOf(record.card);
+  // Each pane is keyed by its script, not its position, so its open Test panel and sample text move with it (§3.2.1).
+  const texts = scripts.map((s) => canonicalJson(s));
+  const k = keyed.current;
+  if (texts.length !== k.texts.length || texts.some((t, i) => t !== k.texts[i])) {
+    keyed.current = { texts, keys: carryKeys(k.texts, k.keys, texts, () => `script-${++k.next}`), next: k.next };
+  }
+  const keys = keyed.current.keys;
   const add = () => run(() => commit((card) => listOps([...scriptsOf(card), newScript()]), "Add script"));
   return (
     <div className="scripts-tab" data-path={SCRIPTS}>
@@ -169,8 +184,8 @@ export function ScriptsTab({ id }: { id: CardId }) {
       {error && <p role="alert">{error}</p>}
       {scripts.length === 0 && <p className="empty">No scripts.</p>}
       {scripts.map((s, i) => (isObject(s)
-        ? <ScriptPane key={i} id={id} index={i} count={scripts.length} script={s} readOnly={readOnly} />
-        : <p key={i} className="inline-error" data-path={pointer("data", "scripts", i)}>Script {i + 1} isn't an object; edit it in Raw JSON.</p>))}
+        ? <ScriptPane key={keys[i]} id={id} index={i} count={scripts.length} script={s} readOnly={readOnly} />
+        : <p key={keys[i]} className="inline-error" data-path={pointer("data", "scripts", i)}>Script {i + 1} isn't an object; edit it in Raw JSON.</p>))}
       <button type="button" disabled={readOnly} onClick={() => void add()}>Add script</button>
     </div>
   );
```

`apps/web/src/scripts/PatternTester.tsx`:

```diff
diff --git a/apps/web/src/scripts/PatternTester.tsx b/apps/web/src/scripts/PatternTester.tsx
index eab19e0..fa7c5f3 100644
--- a/apps/web/src/scripts/PatternTester.tsx
+++ b/apps/web/src/scripts/PatternTester.tsx
@@ -52,9 +52,9 @@ export function PatternTester({ pattern, flags, replacement, label = "Test" }: {
       {result && !result.ok && <p role="alert" className="inline-error">{result.message}</p>}
       {result?.ok && (
         <div role="status" aria-label="Test result">
-          <p className="hint">{count(result.matches.length)}{result.truncated ? " (only the first are listed)" : ""}</p>
+          {/* One notice whether the match cap or the reply budget cut the list (§3.2.2). */}
+          <p className="hint">{count(result.matches.length)}{result.truncated || result.matchesTruncated ? " (only the first are listed)" : ""}</p>
           {result.outputTruncated && <p className="hint">Output truncated at 100,000 characters.</p>}
-          {result.matchesTruncated && <p className="hint">More matches not shown.</p>}
           {result.matches.length > 0 && (
             <ol className="pattern-matches" aria-label="Matches">
               {result.matches.map((m, i) => (
```

`apps/web/src/export/ExportDialog.tsx`:

```diff
diff --git a/apps/web/src/export/ExportDialog.tsx b/apps/web/src/export/ExportDialog.tsx
index 6596f98..de3a689 100644
--- a/apps/web/src/export/ExportDialog.tsx
+++ b/apps/web/src/export/ExportDialog.tsx
@@ -1,4 +1,4 @@
-import { useEffect, useId, useState } from "react";
+import { useEffect, useId, useRef, useState } from "react";
 import { Dialog } from "radix-ui";
 import { defaultTarget, type Change, type OutputFormat, type Target } from "@ccedit/core";
 import type { CardId, ExportResult } from "@ccedit/workspace";
@@ -40,6 +40,10 @@ export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open:
   /** Cards (of those without a stored picture) whose main icon is an embedded file the PNG writer can take. */
   const [embeddedIcon, setEmbeddedIcon] = useState<ReadonlySet<CardId>>(new Set());
   const pngReasonId = useId();
+  /** A read-only tab re-reads the store once each time the dialog opens (or the tab turns read-only), not on every
+   * option toggled (§3.2.3). */
+  const reloaded = useRef<Promise<void> | null>(null);
+  useEffect(() => { reloaded.current = null; }, [open, lockState]);
 
   useEffect(() => {
     if (open) {
@@ -99,7 +103,7 @@ export function ExportDialog({ ids, open, onOpenChange }: { ids: CardId[]; open:
     setPreviews(null);
     void (async () => {
       try {
-        if (lockState === "read-only") await workspace.reload();
+        if (lockState === "read-only") await (reloaded.current ??= workspace.reload());
         else await flush();
       } catch {
         /* the export itself reports a failed commit */
```

`apps/web/src/validate/client.ts`:

```diff
diff --git a/apps/web/src/validate/client.ts b/apps/web/src/validate/client.ts
index d980f7e..5666cd5 100644
--- a/apps/web/src/validate/client.ts
+++ b/apps/web/src/validate/client.ts
@@ -1,6 +1,6 @@
 import type { Diagnostic, JsonObject } from "@ccedit/core";
 import { spawnValidationWorker } from "../workers/spawn.ts";
-import { handleValidate, type ValidateResponse } from "./protocol.ts";
+import { handleValidate, type ValidateRequest, type ValidateResponse } from "./protocol.ts";
 
 /** What the client needs of a Worker (a real one, or a fake in tests). */
 export interface WorkerLike {
@@ -20,11 +20,13 @@ export interface Validator {
 export const REQUEST_TIMEOUT_MS = 30_000;
 
 /** Validation in a Worker (main §8). Requests are answered in any order, each by its `seq`. When the Worker fails,
- * the requests waiting on it are rejected and the next request starts a new one. */
+ * the requests waiting on it are rejected and the next request starts a new one. A request that times out is
+ * rejected on its own: its Worker is presumed hung and replaced, and the newer requests still waiting are sent to
+ * the new Worker (phase 4 §3.2.4). */
 export function workerValidator(spawn: () => WorkerLike): Validator {
   let worker: WorkerLike | undefined;
   let seq = 0;
-  const waiting = new Map<number, { resolve: (d: Diagnostic[]) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
+  const waiting = new Map<number, { request: ValidateRequest; resolve: (d: Diagnostic[]) => void; reject: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>();
   const stop = (message: string) => {
     for (const w of waiting.values()) { clearTimeout(w.timer); w.reject(new Error(message)); }
     waiting.clear();
@@ -51,19 +53,38 @@ export function workerValidator(spawn: () => WorkerLike): Validator {
     worker = w;
     return w;
   };
+  /** Post request `n` (to a new Worker if needed); a failure to post rejects that request alone. */
+  const send = (n: number) => {
+    const w = waiting.get(n);
+    if (!w) return;
+    try {
+      ensure().postMessage(w.request);
+    } catch (e) {
+      clearTimeout(w.timer);
+      waiting.delete(n);
+      w.reject(e instanceof Error ? e : new Error(String(e)));
+    }
+  };
+  const timedOut = (n: number) => {
+    const w = waiting.get(n);
+    if (!w) return;
+    waiting.delete(n);
+    w.reject(new Error("Validation timed out."));
+    worker?.terminate();
+    worker = undefined;
+    for (const [m, other] of [...waiting]) {
+      clearTimeout(other.timer);
+      other.timer = setTimeout(() => timedOut(m), REQUEST_TIMEOUT_MS);
+      send(m);
+    }
+  };
   return {
     validate(doc, kind, pending) {
       return new Promise((resolve, reject) => {
         const n = ++seq;
-        const timer = setTimeout(() => stop("Validation timed out."), REQUEST_TIMEOUT_MS);
-        waiting.set(n, { resolve, reject, timer });
-        try {
-          ensure().postMessage({ seq: n, doc, kind, pending: [...pending] });
-        } catch (e) {
-          clearTimeout(timer);
-          waiting.delete(n);
-          reject(e instanceof Error ? e : new Error(String(e)));
-        }
+        const timer = setTimeout(() => timedOut(n), REQUEST_TIMEOUT_MS);
+        waiting.set(n, { request: { seq: n, doc, kind, pending: [...pending] }, resolve, reject, timer });
+        send(n);
       });
     },
     dispose: () => stop("The validation worker was closed."),
```

`apps/web/src/state/WorkspaceContext.tsx`:

```diff
diff --git a/apps/web/src/state/WorkspaceContext.tsx b/apps/web/src/state/WorkspaceContext.tsx
index bc3aabd..139eb4b 100644
--- a/apps/web/src/state/WorkspaceContext.tsx
+++ b/apps/web/src/state/WorkspaceContext.tsx
@@ -425,12 +425,13 @@ export function useFlushError(): { error: string | undefined; dismiss(): void }
 /**
  * workspace.edit for one card; does nothing for no ops, or when this tab may not change cards. A draft committed
  * while input is blocked for a lock check or a hand-over still applies (in memory; the check holds writes back).
+ * `options.since` (workspace.reloads when the commit was queued) refuses a commit that a reload overtook.
  */
-export function useEdit(id: CardId | undefined): (ops: PatchOp[], label: string) => Promise<void> {
+export function useEdit(id: CardId | undefined): (ops: PatchOp[], label: string, options?: { since?: number }) => Promise<void> {
   const { workspace, lockState, lockReady } = useCtx();
   const mayCommit = !workspace.readOnly && lockReady && lockState !== "read-only";
-  return useCallback(async (ops, label) => {
+  return useCallback(async (ops, label, options) => {
     if (id === undefined || !mayCommit || ops.length === 0) return;
-    await workspace.edit(id, ops, label);
+    await workspace.edit(id, ops, label, options);
   }, [workspace, id, mayCommit]);
 }
```

`apps/web/src/editor/useFreshEdit.ts`:

```diff
diff --git a/apps/web/src/editor/useFreshEdit.ts b/apps/web/src/editor/useFreshEdit.ts
index 1f7667a..b2bd32b 100644
--- a/apps/web/src/editor/useFreshEdit.ts
+++ b/apps/web/src/editor/useFreshEdit.ts
@@ -7,17 +7,21 @@ import { useEdit, useWorkspace } from "../state/WorkspaceContext.tsx";
  * Card edits built from the card as it is when they run (`await workspace.card(id)`), one after another, so two
  * commits of one flush (two fields of one object) never build from the same stale copy. For a buffered field's
  * commit, call it directly (it runs inside a flush, so it must not flush). For a click, wrap it in useRun's run(),
- * which commits pending typing first and shows a failure. Never call flush() inside `build`.
+ * which commits pending typing first and shows a failure. Never call flush() inside `build`. A commit queued before
+ * the workspace reloaded rejects with CardReloadedError ("This card was reloaded; your last change wasn't applied.").
  */
 export function useFreshEdit(id: CardId): (build: (card: JsonObject) => PatchOp[], label: string) => Promise<void> {
   const workspace = useWorkspace();
   const edit = useEdit(id);
   const tail = useRef<Promise<unknown>>(Promise.resolve());
   return useCallback((build, label) => {
+    // Read now, while the commit is queued: if the workspace reloads the card before the commit runs (another tab
+    // edited), the commit is refused with CardReloadedError instead of landing on the reloaded copy (§3.1.2).
+    const since = workspace.reloads;
     const next = tail.current.then(async () => {
       const fresh = await workspace.card(id);
       if (!fresh) return;
-      await edit(build(fresh.card), label);
+      await edit(build(fresh.card), label, { since });
     });
     tail.current = next.catch(() => undefined);
     return next;
```

`apps/web/src/panels/ReviewPanel.tsx`:

```diff
diff --git a/apps/web/src/panels/ReviewPanel.tsx b/apps/web/src/panels/ReviewPanel.tsx
index 6c9703c..20fec49 100644
--- a/apps/web/src/panels/ReviewPanel.tsx
+++ b/apps/web/src/panels/ReviewPanel.tsx
@@ -8,6 +8,7 @@ import { download } from "../download.ts";
 import { wordDiff } from "./textDiff.ts";
 import { readablePath, whereKept } from "./kept.ts";
 import { useRun } from "./useRun.ts";
+import { ApplyDecisions } from "./ApplyDecisions.tsx";
 
 const show = (v: Json | undefined): string => (v === undefined ? "(absent)" : JSON.stringify(v, null, 2));
 
@@ -143,7 +144,14 @@ export function ReviewPanel() {
   // No original and no upgrade: nothing to review, and no decisions file to name after an original.
   if (originOf(record) !== "imported") return <p className="empty">This card was made in the editor, so there is no upgrade to review.</p>;
   const up = record.upgrade;
-  if (!up) return <p className="empty">The review of this card is finished. Its changes are part of the card now.</p>;
+  if (!up) {
+    return (
+      <div className="review-panel">
+        <p className="empty">The review of this card is finished. Its changes are part of the card now.</p>
+        <div className="panel-footer"><ApplyDecisions cardId={cardId} /></div>
+      </div>
+    );
+  }
 
   const pending = new Set(up.pending);
   const changes = up.report.changes;
@@ -232,6 +240,7 @@ export function ReviewPanel() {
       {(error ?? exportError) && <p role="alert" className="inline-error">{error ?? exportError}</p>}
       <div className="panel-footer">
         <button type="button" onClick={() => void exportDecisions()}>Export decisions</button>
+        <ApplyDecisions cardId={cardId} />
         <button type="button" className="primary" disabled={readOnly || pending.size > 0} onClick={() => setFinishing(true)}>Finish review</button>
       </div>
 
```

- [ ] **Step 4: Run the tests again, then everything**

Run: `pnpm vitest run apps/web/test/editor-fixups.test.tsx apps/web/test/decisions-import.test.tsx apps/web/test/validate-worker.test.ts apps/web/test/PatternTester.test.tsx apps/web/test/scripts.test.tsx apps/web/test/pattern-worker.test.ts`
Expected: `Test Files  6 passed (6)`, `Tests  78 passed (78)`.

Load check for the pattern-worker change (optional, about a minute): start `2 × nproc` busy loops (`for i in $(seq 48); do timeout 300 node -e "for(;;){}" & done`), run `pnpm vitest run apps/web/test/pattern-worker.test.ts` five times → `Tests  20 passed (20)` each time; then stop the loops.

Run: `pnpm typecheck && pnpm test && pnpm build:web && pnpm build:offline && CI=1 npx playwright test`
Expected: typecheck exits 0; `Tests  1399 passed (1399)`; both builds succeed; `40 passed` (phase3.spec.ts's `getByText("Test")` still finds the button's text; Task 8 changes it to a role).

- [ ] **Step 5: Commit**

```bash
git add apps/web
git commit -m "Web: script panes keyed by script, one truncation notice, read-only export dialog reloads once, validation timeouts reject only their own request, commits refused after a reload, Apply decisions file; pattern-worker tests time patterns on started threads"
```


### Task 6: CLI: esbuild bundle, package, `--version`, pack smoke test, decisions-input hint

**Goal:** The CLI publishes as one dependency-free file, `dist/ccedit.js` (+ map), bundled by esbuild with the core (§5.1–5.2); `ccedit --version` prints the CLI package's version, pinned equal to `CORE_VERSION`; `pnpm pack-smoke` packs, installs offline and runs the package (§5.4) and is part of `release-check`; the "earlier ccedit outputs" hint is no longer shown because of the `--decisions` file (§3.4.1).

**Files:**
- Create: `packages/cli/bundle.mjs` (the esbuild build), `packages/cli/src/version.ts` (`CLI_VERSION`), `packages/cli/README.md`, `tools/pack-smoke.mjs`
- Modify (full new file): `packages/cli/package.json`
- Modify: `packages/cli/src/main.ts` (`--version` prints `CLI_VERSION`), `packages/cli/src/commands/convert.ts` (the hint counts card inputs only), `package.json` (`pack-smoke` script; `release-check` runs it), `pnpm-lock.yaml` (by `pnpm install`)
- Test: `packages/cli/test/main.test.ts`, `packages/cli/test/decisions.test.ts`; `tools/pack-smoke.mjs` is the smoke test

**Acceptance Criteria:**
- [ ] `node packages/cli/bundle.mjs` writes `packages/cli/dist/ccedit.js` (first line `#!/usr/bin/env node`, ESM, target node26, the core, fflate and @noble/hashes inlined, their MIT notices in a trailing `/*! … */` comment) and `dist/ccedit.js.map`. `tsc -b` is unchanged and still emits `dist/main.js` (the README's from-source instructions keep working; Task 8 updates them).
- [ ] `packages/cli/package.json`: `bin.ccedit` = `./dist/ccedit.js`; `files` = `["dist/ccedit.js", "dist/ccedit.js.map", "README.md", "LICENSE"]`; no `dependencies`; `devDependencies` `@ccedit/core` (`workspace:*`) and `esbuild` pinned `0.28.0`; `prepack` runs the bundle; `engines.node` `>=26`; licence kept.
- [ ] `ccedit --version` prints `CLI_VERSION`; a test asserts `CLI_VERSION` equals `packages/cli/package.json`'s `version` and `CORE_VERSION`.
- [ ] `pnpm pack-smoke` prints `pack-smoke: OK`: the tarball holds exactly `package/{LICENSE,README.md,dist/ccedit.js,dist/ccedit.js.map,package.json}`, has no runtime dependencies, installs with `npm install --offline` into a fresh temp project, and the installed bin runs `--version`, `inspect`, `upgrade`, `export` on a fixture PNG; the PNG's sha256 and mtime are unchanged and `ccedit validate` passes on the outputs. `release-check` runs it after `pnpm test`.
- [ ] A refused run whose only output-named input is the `--decisions` file does not print "Some inputs are earlier ccedit outputs"; a card input named like an output still does (existing test).

**Verify:** `pnpm install --frozen-lockfile && pnpm vitest run packages/cli/test/main.test.ts packages/cli/test/decisions.test.ts && pnpm typecheck && pnpm test && pnpm pack-smoke` → 2 files, 10 tests pass; typecheck exits 0; full suite 1286 passed, 6 skipped (master + Tasks 0 and 6 only); `pack-smoke: OK`

**Steps:**

- [ ] **Step 1: Write the failing tests**

In `packages/cli/test/main.test.ts` replace:
```ts
import { expect, test } from "vitest";
import { run } from "../src/main.ts";
```
with:
```ts
import { expect, test } from "vitest";
import { readFile } from "node:fs/promises";
import { CORE_VERSION } from "@ccedit/core";
import { run } from "../src/main.ts";
import { CLI_VERSION } from "../src/version.ts";
```
and replace:
```ts
test("--version prints the core version", async () => {
  const c = collect();
  expect(await run(["--version"], c.io)).toBe(0);
  expect(c.out.join("")).toBe("0.1.0\n");
});
```
with:
```ts
test("--version prints the CLI package version, which equals CORE_VERSION", async () => {
  const pkg = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
  expect(CLI_VERSION).toBe(pkg.version);
  // Provenance records CORE_VERSION as the converter; --version must name the same release.
  expect(CLI_VERSION).toBe(CORE_VERSION);
  const c = collect();
  expect(await run(["--version"], c.io)).toBe(0);
  expect(c.out.join("")).toBe(`${pkg.version}\n`);
});
```

In `packages/cli/test/decisions.test.ts` replace the end of the file:
```ts
    expect(await readdir(w.root)).toEqual(["decisions.json", "in"]);
  });
});
```
with:
```ts
    expect(await readdir(w.root)).toEqual(["decisions.json", "in"]);
  });

  test("a decisions file named like an output gets no 'earlier ccedit outputs' hint", async () => {
    const w = await workspace();
    const file = join(w.root, "old.v4.json");
    await writeFile(file, JSON.stringify({ tool: "ccedit", version: 1, decisions: {} }));
    const r = await cliKeeping([...all(w), file], "upgrade", w.files.plain, "-o", w.outDir, "--decisions", file, "--report", file);
    expect(r.code).toBe(1);
    expect(r.err).toMatch(/old\.v4\.json: is an input/);
    expect(r.err).not.toMatch(/earlier ccedit outputs/);
  });
});
```

`tools/pack-smoke.mjs` (the smoke test; it fails until the package is changed):
```js
// `pnpm pack-smoke` (phase 4 §5.4): pack the CLI as npm would publish it, install the tarball offline into a fresh
// project, and run the installed `ccedit` on a fixture PNG. Exits non-zero with a reason on the first failure and
// keeps the temp folder for a look; removes it on success. Uses no network: the package has no dependencies.
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { crc32, deflateSync } from "node:zlib";

const root = fileURLToPath(new URL("..", import.meta.url));
const cliDir = join(root, "packages/cli");
/** §5.2's `files`, plus the package.json npm always packs. */
const EXPECTED_FILES = ["package/LICENSE", "package/README.md", "package/dist/ccedit.js", "package/dist/ccedit.js.map", "package/package.json"];

const tmp = await mkdtemp(join(tmpdir(), "ccedit-pack-smoke-"));
function fail(message) {
  console.error(`pack-smoke: FAILED: ${message}\n(temp folder kept: ${tmp})`);
  process.exit(1);
}
/** Runs a command; fails the smoke test unless it exits with `code`. Returns stdout. */
function run(cmd, args, cwd, code = 0) {
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8" });
  if (r.error) fail(`${cmd} ${args.join(" ")}: ${r.error.message}`);
  if (r.status !== code) fail(`${cmd} ${args.join(" ")} exited ${r.status}, expected ${code}\n${r.stdout}${r.stderr}`);
  return r.stdout;
}
const step = (m) => console.log(`pack-smoke: ${m}`);

// A 1×1 PNG carrying the golden V2 card in a `chara` tEXt chunk, the way V2 cards are stored.
function chunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}
async function fixturePng() {
  const card = await readFile(join(root, "fixtures/golden/inputs/v2-card.json"));
  const ihdr = Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(Buffer.from([0, 255, 0, 0, 255]))),
    chunk("tEXt", Buffer.concat([Buffer.from("chara\0", "latin1"), Buffer.from(card.toString("base64"), "latin1")])),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
async function fingerprint(path) {
  return { sha256: createHash("sha256").update(await readFile(path)).digest("hex"), mtimeMs: (await stat(path)).mtimeMs };
}

// 1. Pack (prepack bundles dist/ccedit.js); the tarball holds exactly the published files.
const packDir = join(tmp, "pack");
await mkdir(packDir);
run("pnpm", ["pack", "--pack-destination", packDir], cliDir);
const tarballs = (await readdir(packDir)).filter((n) => n.endsWith(".tgz"));
if (tarballs.length !== 1) fail(`expected one tarball, found ${JSON.stringify(tarballs)}`);
const tarball = join(packDir, tarballs[0]);
const listed = run("tar", ["-tzf", tarball], packDir).split("\n").filter(Boolean).sort();
if (JSON.stringify(listed) !== JSON.stringify(EXPECTED_FILES)) fail(`tarball files ${JSON.stringify(listed)}, expected ${JSON.stringify(EXPECTED_FILES)}`);
const packed = JSON.parse(run("tar", ["-xOzf", tarball, "package/package.json"], packDir));
if (packed.dependencies && Object.keys(packed.dependencies).length) fail(`the package has runtime dependencies: ${JSON.stringify(packed.dependencies)}`);
if (packed.license !== "GPL-3.0-or-later") fail(`license is ${packed.license}`);
step(`packed ${tarballs[0]}: ${listed.join(", ")}`);

// 2. Install the tarball offline into a fresh project.
const project = join(tmp, "project");
await mkdir(project);
await writeFile(join(project, "package.json"), JSON.stringify({ name: "ccedit-pack-smoke", version: "0.0.0", private: true }));
run("npm", ["install", "--offline", "--no-audit", "--no-fund", "--loglevel=error", tarball], project);
const ccedit = join(project, "node_modules/.bin/ccedit");
step("installed offline");

// 3. Run the installed bin (its shebang, not `node <file>`).
const version = run(ccedit, ["--version"], project).trim();
if (version !== packed.version) fail(`--version printed ${version}, the package is ${packed.version}`);
const work = join(tmp, "work");
await mkdir(work);
const input = join(work, "two.png");
await writeFile(input, await fixturePng());
const before = await fingerprint(input);
const inspected = run(ccedit, ["inspect", input], work);
if (!/form\s+v2/.test(inspected)) fail(`inspect did not report a V2 card:\n${inspected}`);
const up = join(tmp, "up");
run(ccedit, ["upgrade", input, "-o", up, "--guesses", "accept"], work);
const upgraded = join(up, "two.v4+v31.png");
const ex = join(tmp, "ex");
run(ccedit, ["export", upgraded, "-o", ex, "--format", "json", "--target", "v4"], work);
const exported = join(ex, "two.v4+v31.v4.json");
step(`inspect, upgrade and export ran (version ${version})`);

// 4. The input is untouched; the outputs validate.
const after = await fingerprint(input);
if (JSON.stringify(after) !== JSON.stringify(before)) fail(`the input changed: ${JSON.stringify(before)} → ${JSON.stringify(after)}`);
run(ccedit, ["validate", upgraded, exported], work);
step("input unchanged (sha256 and mtime); outputs validate");

await rm(tmp, { recursive: true, force: true });
step("OK");
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run packages/cli/test/main.test.ts packages/cli/test/decisions.test.ts`
Expected: `main.test.ts` fails to load: `Cannot find module '../src/version.ts'`; in `decisions.test.ts` 1 failed: `expected 'upgrade: refusing to run, nothing was…' not to match /earlier ccedit outputs/` (7 passed).

Run: `pnpm build && node tools/pack-smoke.mjs`
Expected: exit 1, `pack-smoke: FAILED: tarball files ["package/LICENSE","package/dist/args.d.ts","package/dist/args.js",…,"package/package.json"], expected ["package/LICENSE","package/README.md","package/dist/ccedit.js","package/dist/ccedit.js.map","package/package.json"]` (the old `files: ["dist"]` packs tsc's output and no README). Remove the kept temp folder it names.

- [ ] **Step 3: `--version` from the CLI package**

`packages/cli/src/version.ts`:
```ts
/** The published package's version (package.json "version"). A test keeps it equal to package.json and to
 * CORE_VERSION, so `ccedit --version` and the converter recorded in provenance never drift apart. */
export const CLI_VERSION = "0.1.0";
```

In `packages/cli/src/main.ts` replace:
```ts
import { CORE_VERSION } from "@ccedit/core";
import type { Io } from "./io.ts";
```
with:
```ts
import type { Io } from "./io.ts";
```
replace:
```ts
import { validate } from "./commands/validate.ts";
```
with:
```ts
import { validate } from "./commands/validate.ts";
import { CLI_VERSION } from "./version.ts";
```
and replace:
```ts
    io.out(`${CORE_VERSION}\n`);
```
with:
```ts
    io.out(`${CLI_VERSION}\n`);
```

- [ ] **Step 4: The hint counts card inputs only (§3.4.1)**

In `packages/cli/src/commands/convert.ts` replace:
```ts
      const earlier = e.message.includes("is an input") && guard.inputs.some((i) => OUTPUT_NAME.test(basename(i.path)));
```
with:
```ts
      // Only card inputs count: the decisions file is guarded as an input too, but it is never a card to leave out.
      const earlier = e.message.includes("is an input") && files.some((f) => OUTPUT_NAME.test(basename(f)));
```
(`files` is the list of card inputs defined a few lines above, before `guardInputs` is called.)

- [ ] **Step 5: Package, bundle and README**

`packages/cli/package.json` (full new file; `@ccedit/core` moves to `devDependencies`, so the published package has no runtime dependencies):
```json
{
  "name": "@ccedit/cli",
  "version": "0.1.0",
  "license": "GPL-3.0-or-later",
  "description": "Convert, validate and inspect character cards (V2, V3, V3.1, V4) without ever touching the originals",
  "type": "module",
  "engines": { "node": ">=26" },
  "bin": { "ccedit": "./dist/ccedit.js" },
  "files": ["dist/ccedit.js", "dist/ccedit.js.map", "README.md", "LICENSE"],
  "scripts": { "prepack": "node bundle.mjs" },
  "devDependencies": {
    "@ccedit/core": "workspace:*",
    "esbuild": "0.28.0"
  }
}
```

Then update the lockfile and node_modules (esbuild 0.28.0 and its `@esbuild/linux-x64` binary come from the local pnpm store when the checkout shares its filesystem, otherwise from the registry):

```sh
pnpm install
pnpm install --frozen-lockfile   # must succeed: the lockfile is consistent
packages/cli/node_modules/.bin/esbuild --version   # 0.28.0
```

Expected lockfile change: `packages/cli` importer moves `@ccedit/core` to `devDependencies` and adds `esbuild 0.28.0`; `esbuild@0.28.0` and its 26 `@esbuild/*` optional platform packages are added; because `autoInstallPeers` is on, Vite's optional `esbuild` peer now resolves to it, so `vite@8.3.6(...)`, `vite@8.3.8(...)`, `@vitejs/plugin-react`, `vite-plugin-singlefile` and `@vitest/mocker` snapshot keys gain `(esbuild@0.28.0)`. Vite 8 builds with Rolldown; `pnpm build:web` / `build:offline` output is unchanged by this. pnpm prints "Ignored build scripts: esbuild@0.28.0" — that is fine: esbuild's postinstall only verifies the platform binary, which pnpm installs as the optional dependency. (Only 0.28.0 resolves offline here: the cached registry metadata lacks 0.28.2, and 0.28.1's cached entry resolves without its platform package.) If pnpm reports `ERR_PNPM_NO_OFFLINE_TARBALL`, the checkout is on another filesystem than the home store (pnpm then uses e.g. `/tmp/.pnpm-store`); add `--store-dir ~/.local/share/pnpm/store/v10` after removing node_modules, or drop `--offline`.

`packages/cli/bundle.mjs`:
```js
// Bundles the CLI and the core it uses into one dependency-free file, dist/ccedit.js (+ .map), the only code the npm
// package ships (phase 4 §5.1). `tsc -b` stays the type-check and still emits dist/main.js for running from the
// repository. The core is bundled from its source, so the bundle never depends on core's tsc output being current.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));

// The bundle carries fflate and @noble/hashes (both MIT): their notices go at the end of the file.
const notices = await Promise.all(
  [["fflate", "../core/node_modules/fflate/LICENSE"], ["@noble/hashes", "../core/node_modules/@noble/hashes/LICENSE"]].map(
    async ([name, path]) => `${name}:\n\n${(await readFile(here(path), "utf8")).trim()}`,
  ),
);

await build({
  entryPoints: [here("./src/main.ts")],
  outfile: here("./dist/ccedit.js"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node26",
  sourcemap: true,
  alias: { "@ccedit/core": here("../core/src/index.ts") },
  footer: { js: `/*! Bundled third-party code and its licences.\n\n${notices.join("\n\n").replaceAll("*/", "* /")}\n*/` },
  logLevel: "warning",
});
```

`packages/cli/README.md` (§5.2: install, the commands, the originals-never-overwritten guarantee, a pointer to the full README):
````md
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
ccedit upgrade  <file|dir>… -o <dir> [--format same|json|png|charx] [--target v4|v4+v31|v31]
                [--v4-only keep|drop] [--decisions file.json] [--guesses fail|accept|reject]
                [--report out.json|out.md] [--no-provenance] [-r] [--force]
ccedit export   <file|dir>… -o <dir> [--target v4|v4+v31|v31] [--format same|json|png|charx]
                [--v4-only keep|drop] [--report out.json|out.md] [--no-provenance] [-r] [--force]
ccedit --version
```

- **inspect** shows each file's container, the card payloads inside (and which one is read), its form, and how many
  changes an upgrade would make.
- **validate** checks V4 files against the Card V4 schema and the lint rules.
- **upgrade** lifts each card to V4 and writes it to `-o <dir>`. Where the upgrade has to guess (a judgement), the
  card is skipped unless `--guesses accept|reject` or a `--decisions` file settles it.
- **export** writes V4 cards as another target (`v4`, `v4+v31`, `v31`) or container without lifting anything.

`ccedit <command> --help` lists every option. The full documentation, including the web editor, is the
`README.md` at the root of the ccedit source repository.

## Licence

GPL-3.0-or-later; see `LICENSE`.
````

- [ ] **Step 6: The smoke test in release-check**

In `package.json` (root) replace:
```json
    "release-check": "pnpm build && pnpm typecheck && pnpm build:web && pnpm build:offline && pnpm test && playwright test",
```
with:
```json
    "release-check": "pnpm build && pnpm typecheck && pnpm build:web && pnpm build:offline && pnpm test && pnpm pack-smoke && playwright test",
    "pack-smoke": "node tools/pack-smoke.mjs",
```

- [ ] **Step 7: Run green, then the gates**

Run: `pnpm vitest run packages/cli/test/main.test.ts packages/cli/test/decisions.test.ts`
Expected: 2 files, 10 tests pass.

Run: `pnpm pack-smoke`
Expected:
```
pack-smoke: packed ccedit-cli-0.1.0.tgz: package/LICENSE, package/README.md, package/dist/ccedit.js, package/dist/ccedit.js.map, package/package.json
pack-smoke: installed offline
pack-smoke: inspect, upgrade and export ran (version 0.1.0)
pack-smoke: input unchanged (sha256 and mtime); outputs validate
pack-smoke: OK
```

Run: `pnpm build && pnpm typecheck && pnpm test && pnpm build:web && pnpm build:offline`
Expected: typecheck exits 0; full suite passes (1286 passed, 6 skipped with only Tasks 0 and 6 applied — the new hint test is the one more; add the counts of Tasks 1–5); both web builds succeed.

- [ ] **Step 8: Commit**

```sh
git add packages/cli/package.json packages/cli/bundle.mjs packages/cli/README.md packages/cli/src/version.ts packages/cli/src/main.ts packages/cli/src/commands/convert.ts packages/cli/test/main.test.ts packages/cli/test/decisions.test.ts tools/pack-smoke.mjs package.json pnpm-lock.yaml
git commit -m "CLI: esbuild bundle as the published file, package metadata, --version from the CLI package, pack smoke test; no output-name hint for the decisions file"
```

---

### Task 7: PWA: manifest, icons, service worker, precache plugin, registration, update banner, Install

**Goal:** The static build (only) becomes an installable, offline-capable app (§4): a relative manifest and icons generated from one committed SVG; a hand-written service worker whose precache list and version a Vite plugin writes from the build's own output; registration only in a production static build over a secure context; an update banner whose Reload saves everything first; an Install button when the browser offers its prompt. The offline file, `STATIC_CSP` and `OFFLINE_CSP` are unchanged.

**Files:**
- Create: `apps/web/precache.ts` (Vite plugin + `listFiles`, `precacheOf`, `writeServiceWorker`, `SW_FILE`)
- Create: `apps/web/src/sw/sw.ts` (the worker; compiled to `dist/sw.js`), `apps/web/tsconfig.sw.json` (its type-check, `webworker` lib)
- Create: `apps/web/src/sw/register.ts` (`registerServiceWorker`, `serviceWorkerWanted`), `apps/web/src/sw/updates.ts` (update / install-prompt store), `apps/web/src/banners/UpdateBanner.tsx`
- Create: `apps/web/public/manifest.webmanifest`, `apps/web/public/icons/icon.svg`, `tools/make-icons.mjs`; generated and committed: `apps/web/public/icons/{icon-192.png,icon-512.png,icon-512-maskable.png}`
- Modify: `apps/web/vite.config.ts` (plugin, `__CCEDIT_SW__` define), `apps/web/vite.offline.config.ts` (`publicDir: false`, define false), `apps/web/src/main.tsx`, `apps/web/src/App.tsx`, `apps/web/src/Toolbar.tsx`, `apps/web/tsconfig.json`, `apps/web/tsconfig.test.json`, `apps/web/e2e/net-guard.ts` (`block` option), `package.json` (typecheck the worker; `icons` script)
- Test: `apps/web/test/precache.test.ts`, `apps/web/test/manifest.test.ts`, `apps/web/test/pwa.test.tsx`, `apps/web/e2e/pwa.spec.ts`

**Acceptance Criteria:**
- [ ] `dist/` holds `manifest.webmanifest` (name "ccedit — Character Card Editor", short_name "ccedit", `display: "standalone"`, `start_url` and `scope` `"./"`, relative icon paths), `icons/icon.svg`, `icons/icon-192.png` (192×192), `icons/icon-512.png` and `icons/icon-512-maskable.png` (512×512, `purpose: "maskable"`), and `sw.js`; `index.html` links the manifest and icon after the CSP meta. `dist-offline/` is still exactly `ccedit.html`, which contains neither `manifest.webmanifest` nor `sw.js`.
- [ ] `dist/sw.js`'s precache list is exactly every other file in `dist/` (Worker chunks, manifest, icons included) and its version is `precacheOf` of those files; the version changes when any file is added, removed, renamed or changed (unit tests).
- [ ] The worker: `install` caches the list under `ccedit-<version>` with `cache: "reload"`; `activate` deletes every other `ccedit-*` cache only; `fetch` answers only same-origin GETs for listed files (the scope URL maps to `index.html`) from its cache and lets everything else pass untouched and uncached; a `{type: "skip-waiting"}` message calls `skipWaiting()` (unit tests run the compiled `sw.js` in a fake scope).
- [ ] `registerServiceWorker(onUpdate)` registers `./sw.js` only when `import.meta.env.PROD`, `__CCEDIT_SW__ === true` (static build define) and `isSecureContext`; a waiting worker on a controlled page calls `onUpdate(activate)`; `activate` posts skip-waiting and the page reloads on `controllerchange`; nothing reloads on its own; the first install offers nothing; a failed registration is `console.warn`ed once.
- [ ] Update banner "A new version of the editor is ready." with **Reload**: commits every draft (flush registry), waits for `useLock().settled()`, `workspace.flush()`, refuses with a message if `workspace.unsaved()` is not empty or a draft fails, then `activate()`; a read-only tab calls `activate()` directly.
- [ ] Toolbar **Install** appears only after `beforeinstallprompt` (default prevented), calls `prompt()` once and disappears; `appinstalled` hides it.
- [ ] `STATIC_CSP` / `OFFLINE_CSP` unchanged (existing `csp.test.ts` asserts the exact strings and still passes); Playwright on Chromium and Firefox static: the worker installs, the page reloads offline and imports, edits and exports; a rebuilt folder with one changed file shows the banner and Reload switches version keeping an edit typed just before. Offline projects skip both with the reason.

**Verify:** `pnpm typecheck && pnpm build:web && pnpm build:offline && pnpm vitest run apps/web/test/precache.test.ts apps/web/test/manifest.test.ts apps/web/test/pwa.test.tsx apps/web/test/csp.test.ts && pnpm test && CI=1 npx playwright test` → typecheck exits 0; the four files 34 tests pass; full suite passes with no skips (1316 with only Tasks 0, 6, 7 applied); Playwright 44 passed, 4 skipped (the two PWA tests on the two offline projects)

**Steps:**

- [ ] **Step 1: Write the failing unit tests**

`apps/web/test/precache.test.ts`:
```ts
// @vitest-environment node
import { describe, expect, test } from "vitest";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { listFiles, precacheOf, SW_FILE, writeServiceWorker, type Precache } from "../precache.ts";

const web = fileURLToPath(new URL("../", import.meta.url));
const MISSING = "run `pnpm build:web && pnpm build:offline` first (the root `release-check` script does)";
const bytes = (s: string) => new TextEncoder().encode(s);

/** A folder shaped like a static build. */
function fakeDist(files: Record<string, string> = { "index.html": "<!doctype html>", "assets/index-a1.js": "1", "assets/w.worker-b2.js": "2", "icons/icon-192.png": "png" }): string {
  const dir = mkdtempSync(join(tmpdir(), "ccedit-precache-"));
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(dir, path, ".."), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return dir;
}

/** The precache list compiled into a written sw.js. */
function listIn(swJs: string): Precache {
  const m = /const PRECACHE = (\{.*?\});/.exec(swJs);
  if (!m) throw new Error("no precache list in sw.js");
  return JSON.parse(m[1]!) as Precache;
}

describe("precacheOf", () => {
  const base = [{ path: "index.html", bytes: bytes("a") }, { path: "assets/x.js", bytes: bytes("b") }];
  test("lists every file, sorted, with a 16-hex version", () => {
    const p = precacheOf(base);
    expect(p.files).toEqual(["assets/x.js", "index.html"]);
    expect(p.version).toMatch(/^[0-9a-f]{16}$/);
  });
  test("the version is the same for the same files in any order", () => {
    expect(precacheOf([...base].reverse()).version).toBe(precacheOf(base).version);
  });
  test("the version changes when any file's content changes, or a file is added, removed or renamed", () => {
    const v = precacheOf(base).version;
    expect(precacheOf([base[0]!, { path: "assets/x.js", bytes: bytes("c") }]).version).not.toBe(v);
    expect(precacheOf([...base, { path: "icons/i.png", bytes: bytes("") }]).version).not.toBe(v);
    expect(precacheOf([base[0]!]).version).not.toBe(v);
    expect(precacheOf([base[0]!, { path: "assets/y.js", bytes: bytes("b") }]).version).not.toBe(v);
  });
});

describe("listFiles and writeServiceWorker", () => {
  test("every file under the folder, '/'-separated, sw.js left out", () => {
    const dir = fakeDist();
    writeFileSync(join(dir, SW_FILE), "old");
    expect(listFiles(dir)).toEqual(["assets/index-a1.js", "assets/w.worker-b2.js", "icons/icon-192.png", "index.html"]);
  });
  test("sw.js carries the folder's list and version, and a changed file changes the version", async () => {
    const dir = fakeDist();
    const first = await writeServiceWorker(dir);
    const sw = readFileSync(join(dir, SW_FILE), "utf8");
    expect(listIn(sw)).toEqual(first);
    expect(first.files).toEqual(listFiles(dir));
    expect(sw).not.toContain("__CCEDIT_PRECACHE__");
    writeFileSync(join(dir, "assets/index-a1.js"), "changed");
    const second = await writeServiceWorker(dir);
    expect(second.files).toEqual(first.files);
    expect(second.version).not.toBe(first.version);
    expect(listIn(readFileSync(join(dir, SW_FILE), "utf8")).version).toBe(second.version);
  });
});

/** Runs a written sw.js in a fake ServiceWorkerGlobalScope at https://ccedit.test/app/. */
async function loadWorker(dir: string) {
  const code = readFileSync(join(dir, SW_FILE), "utf8");
  const listeners = new Map<string, (e: unknown) => void>();
  const stores = new Map<string, Map<string, Response>>();
  const fetched: string[] = [];
  const caches = {
    open: async (name: string) => {
      const store = stores.get(name) ?? new Map<string, Response>();
      stores.set(name, store);
      return {
        addAll: async (requests: Request[]) => {
          for (const r of requests) {
            fetched.push(`${r.url} ${r.cache}`);
            store.set(r.url, new Response(`body of ${r.url}`));
          }
        },
        match: async (url: string) => store.get(url)?.clone(),
      };
    },
    keys: async () => [...stores.keys()],
    delete: async (name: string) => stores.delete(name),
  };
  const self = {
    location: new URL("https://ccedit.test/app/sw.js"),
    registration: { scope: "https://ccedit.test/app/" },
    addEventListener: (type: string, fn: (e: unknown) => void) => listeners.set(type, fn),
    skipWaiting: async () => { skipped += 1; },
  };
  let skipped = 0;
  new Function("self", "caches", "fetch", code)(self, caches, async (r: Request) => new Response(`network ${r.url}`));
  const lifecycle = async (type: "install" | "activate") => {
    let done: Promise<unknown> = Promise.resolve();
    listeners.get(type)!({ waitUntil: (p: Promise<unknown>) => { done = p; } });
    await done;
  };
  const fetchEvent = async (url: string, method = "GET") => {
    let response: Promise<Response> | undefined;
    listeners.get("fetch")!({ request: new Request(url, { method }), respondWith: (r: Promise<Response>) => { response = r; } });
    return response === undefined ? undefined : (await response).text();
  };
  return { lifecycle, fetchEvent, stores, fetched, message: (data: unknown) => listeners.get("message")!({ data }), skipped: () => skipped };
}

describe("the service worker", () => {
  test("install caches exactly the listed files (bypassing the HTTP cache) under ccedit-<version>", async () => {
    const dir = fakeDist();
    const { version, files } = await writeServiceWorker(dir);
    const sw = await loadWorker(dir);
    await sw.lifecycle("install");
    expect([...sw.stores.keys()]).toEqual([`ccedit-${version}`]);
    expect(sw.fetched).toEqual(files.map((f) => `https://ccedit.test/app/${f} reload`));
  });
  test("activate deletes every other ccedit-* cache and nothing else", async () => {
    const dir = fakeDist();
    const { version } = await writeServiceWorker(dir);
    const sw = await loadWorker(dir);
    sw.stores.set("ccedit-old", new Map());
    sw.stores.set("someone-else", new Map());
    await sw.lifecycle("install");
    await sw.lifecycle("activate");
    expect([...sw.stores.keys()].sort()).toEqual([`ccedit-${version}`, "someone-else"]);
  });
  test("fetch answers same-origin GETs for listed files from the cache; everything else passes through", async () => {
    const dir = fakeDist();
    await writeServiceWorker(dir);
    const sw = await loadWorker(dir);
    await sw.lifecycle("install");
    expect(await sw.fetchEvent("https://ccedit.test/app/assets/index-a1.js")).toBe("body of https://ccedit.test/app/assets/index-a1.js");
    // The folder itself is the page.
    expect(await sw.fetchEvent("https://ccedit.test/app/")).toBe("body of https://ccedit.test/app/index.html");
    expect(await sw.fetchEvent("https://ccedit.test/app/assets/unlisted.js")).toBeUndefined();
    expect(await sw.fetchEvent("https://ccedit.test/app/index.html?x=1")).toBeUndefined();
    expect(await sw.fetchEvent("https://elsewhere.test/app/index.html")).toBeUndefined();
    expect(await sw.fetchEvent("https://ccedit.test/app/index.html", "POST")).toBeUndefined();
    expect(sw.stores.size).toBe(1);
  });
  test("a skip-waiting message activates the waiting worker; other messages do nothing", async () => {
    const dir = fakeDist();
    await writeServiceWorker(dir);
    const sw = await loadWorker(dir);
    sw.message({ type: "other" });
    sw.message(null);
    expect(sw.skipped()).toBe(0);
    sw.message({ type: "skip-waiting" });
    expect(sw.skipped()).toBe(1);
  });
});

describe("the built folders", () => {
  test("dist/sw.js lists every file the static build emitted, Worker chunks, manifest and icons included", (ctx) => {
    const dist = join(web, "dist");
    if (!existsSync(join(dist, SW_FILE))) {
      ctx.skip(`apps/web/dist/sw.js is missing: ${MISSING}`);
      return;
    }
    const list = listIn(readFileSync(join(dist, SW_FILE), "utf8"));
    const files = listFiles(dist);
    expect(list.files).toEqual(files);
    expect(list.version).toBe(precacheOf(files.map((path) => ({ path, bytes: readFileSync(join(dist, path)) }))).version);
    for (const want of ["index.html", "manifest.webmanifest", "icons/icon.svg", "icons/icon-192.png", "icons/icon-512.png", "icons/icon-512-maskable.png"]) {
      expect(files).toContain(want);
    }
    expect(files.filter((f) => /^assets\/(validate|pattern)\.worker-.*\.js$/.test(f))).toHaveLength(2);
    expect(readFileSync(join(dist, "index.html"), "utf8")).toMatch(/<link rel="manifest" href="\.\/manifest\.webmanifest"/);
  });
  test("the offline file has no manifest and no service worker", (ctx) => {
    const html = join(web, "dist-offline", "ccedit.html");
    if (!existsSync(html)) {
      ctx.skip(`dist-offline/ccedit.html is missing: ${MISSING}`);
      return;
    }
    const text = readFileSync(html, "utf8");
    expect(text.includes("manifest.webmanifest"), "links no manifest").toBe(false);
    expect(text.includes("sw.js"), "registers no service worker").toBe(false);
  });
});
```

`apps/web/test/manifest.test.ts`:
```ts
// @vitest-environment node
import { expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const pub = fileURLToPath(new URL("../public/", import.meta.url));

interface Manifest {
  name: string; short_name: string; display: string; start_url: string; scope: string;
  icons: { src: string; sizes: string; type: string; purpose?: string }[];
}

/** Width and height from a PNG's IHDR chunk. */
function pngSize(bytes: Uint8Array): { width: number; height: number } {
  expect([...bytes.subarray(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

test("the manifest names the app, runs standalone and stays relative to its folder", () => {
  const m = JSON.parse(readFileSync(`${pub}manifest.webmanifest`, "utf8")) as Manifest;
  expect(m).toMatchObject({ name: "ccedit — Character Card Editor", short_name: "ccedit", display: "standalone", start_url: "./", scope: "./" });
  for (const icon of m.icons) expect(icon.src).not.toMatch(/^(\/|[a-z]+:)/);
});

test("192 and 512 px icons plus a 512 px maskable one, each the size it claims", () => {
  const m = JSON.parse(readFileSync(`${pub}manifest.webmanifest`, "utf8")) as Manifest;
  expect(m.icons.map((i) => `${i.sizes} ${i.purpose ?? "any"}`)).toEqual(["192x192 any", "512x512 any", "512x512 maskable"]);
  for (const icon of m.icons) {
    const [w, h] = icon.sizes.split("x").map(Number);
    expect(icon.type).toBe("image/png");
    expect(pngSize(readFileSync(`${pub}${icon.src}`))).toEqual({ width: w, height: h });
  }
  expect(readFileSync(`${pub}icons/icon.svg`, "utf8")).toMatch(/^<svg [^>]*viewBox="0 0 512 512"/);
});
```

`apps/web/test/pwa.test.tsx`:
```tsx
import { afterEach, describe, expect, test, vi } from "vitest";
import { useEffect } from "react";
import { act, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryStore, Workspace } from "@ccedit/workspace";
import { UPDATE_BANNER, UpdateBanner } from "../src/banners/UpdateBanner.tsx";
import { EditorTabs } from "../src/editor/EditorTabs.tsx";
import { page, useFlushRegistry } from "../src/state/WorkspaceContext.tsx";
import { registerServiceWorker, serviceWorkerWanted } from "../src/sw/register.ts";
import { listenForInstall, offerUpdate, resetPwaState } from "../src/sw/updates.ts";
import { Toolbar } from "../src/Toolbar.tsx";
import { importCard, renderReadOnly, renderWithWorkspace, v2Card } from "./helpers.tsx";

afterEach(() => {
  act(() => resetPwaState());
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
});

class FakeWorker extends EventTarget {
  state: ServiceWorkerState;
  constructor(state: ServiceWorkerState) {
    super();
    this.state = state;
  }
  postMessage = vi.fn();
  become(state: ServiceWorkerState): void {
    this.state = state;
    this.dispatchEvent(new Event("statechange"));
  }
}
class FakeRegistration extends EventTarget {
  waiting: FakeWorker | null = null;
  installing: FakeWorker | null = null;
}
class FakeContainer extends EventTarget {
  controller: object | null;
  registration = new FakeRegistration();
  constructor(controller: object | null) {
    super();
    this.controller = controller;
  }
  register = vi.fn(async (_url: string) => this.registration);
}

/** A production static build over a secure context, with `container` as navigator.serviceWorker. */
function productionStatic(container: FakeContainer): void {
  vi.stubEnv("PROD", true);
  vi.stubGlobal("__CCEDIT_SW__", true);
  vi.stubGlobal("isSecureContext", true);
  Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });
}
const settle = () => new Promise((r) => setTimeout(r, 0));

describe("registerServiceWorker", () => {
  test("registers ./sw.js only in a production static build over a secure context", async () => {
    const container = new FakeContainer(null);
    Object.defineProperty(navigator, "serviceWorker", { configurable: true, value: container });
    expect(serviceWorkerWanted()).toBe(false); // unit tests: not a production build
    vi.stubEnv("PROD", true);
    vi.stubGlobal("isSecureContext", true);
    expect(serviceWorkerWanted()).toBe(false); // no __CCEDIT_SW__: not the static build's define
    vi.stubGlobal("__CCEDIT_SW__", false);
    expect(serviceWorkerWanted()).toBe(false); // the offline file
    vi.stubGlobal("__CCEDIT_SW__", true);
    vi.stubGlobal("isSecureContext", false);
    registerServiceWorker(() => {});
    expect(container.register).not.toHaveBeenCalled(); // plain http on another host
    vi.stubGlobal("isSecureContext", true);
    registerServiceWorker(() => {});
    expect(container.register).toHaveBeenCalledExactlyOnceWith("./sw.js");
  });

  test("a waiting worker on a controlled page is offered; activate hands over, then the page reloads", async () => {
    const container = new FakeContainer({});
    const waiting = new FakeWorker("installed");
    container.registration.waiting = waiting;
    productionStatic(container);
    const reload = vi.spyOn(page, "reload").mockImplementation(() => {});
    const onUpdate = vi.fn<(activate: () => void) => void>();
    registerServiceWorker(onUpdate);
    await settle();
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(reload).not.toHaveBeenCalled(); // nothing reloads on its own
    onUpdate.mock.calls[0]![0]();
    expect(waiting.postMessage).toHaveBeenCalledExactlyOnceWith({ type: "skip-waiting" });
    expect(reload).not.toHaveBeenCalled();
    container.dispatchEvent(new Event("controllerchange"));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  test("an update found later is offered once installed; the first install is not an update", async () => {
    for (const controller of [{}, null]) {
      const container = new FakeContainer(controller);
      productionStatic(container);
      const onUpdate = vi.fn();
      registerServiceWorker(onUpdate);
      await settle();
      const installing = new FakeWorker("installing");
      container.registration.installing = installing;
      container.registration.dispatchEvent(new Event("updatefound"));
      expect(onUpdate).not.toHaveBeenCalled();
      installing.become("installed");
      expect(onUpdate).toHaveBeenCalledTimes(controller ? 1 : 0);
    }
  });

  test("another tab's switch offers a plain reload; a worker already switched just reloads", async () => {
    const container = new FakeContainer({});
    const waiting = new FakeWorker("installed");
    container.registration.waiting = waiting;
    productionStatic(container);
    const reload = vi.spyOn(page, "reload").mockImplementation(() => {});
    const onUpdate = vi.fn<(activate: () => void) => void>();
    registerServiceWorker(onUpdate);
    await settle();
    waiting.become("activated");
    container.dispatchEvent(new Event("controllerchange"));
    expect(reload).not.toHaveBeenCalled();
    expect(onUpdate).toHaveBeenCalledTimes(2);
    onUpdate.mock.calls[0]![0]();
    expect(waiting.postMessage).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
    onUpdate.mock.calls[1]![0]();
    expect(reload).toHaveBeenCalledTimes(2);
  });

  test("a failed registration is logged once and otherwise ignored", async () => {
    const container = new FakeContainer(null);
    container.register.mockRejectedValue(new Error("blocked"));
    productionStatic(container);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(() => registerServiceWorker(() => {})).not.toThrow();
    await settle();
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

/** Registers a flusher that fails, as a draft that can't be committed does. */
function FailingDraft() {
  const { register } = useFlushRegistry();
  useEffect(() => register(async () => { throw new Error("the draft is invalid"); }), [register]);
  return null;
}

describe("update banner", () => {
  test("hidden until a new version waits", async () => {
    const store = new MemoryStore();
    await renderWithWorkspace(await Workspace.open({ store }), <UpdateBanner />);
    expect(screen.queryByText(UPDATE_BANNER)).toBeNull();
    act(() => offerUpdate(() => {}));
    expect(screen.getByRole("status").textContent).toContain(UPDATE_BANNER);
  });

  test("Reload commits a draft typed just before and saves it, then hands over", async () => {
    const store = new MemoryStore();
    const workspace = await Workspace.open({ store });
    const id = await importCard(workspace, v2Card());
    await renderWithWorkspace(workspace, <><UpdateBanner /><EditorTabs id={id} /></>);
    const user = userEvent.setup();
    const name = await screen.findByRole("textbox", { name: "Name" });
    let unsavedAtActivate: number | undefined;
    const activate = vi.fn(() => { unsavedAtActivate = workspace.unsaved().length; });
    act(() => offerUpdate(activate));
    await user.clear(name);
    await user.type(name, "Bea");
    await user.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(activate).toHaveBeenCalledTimes(1));
    expect(unsavedAtActivate).toBe(0);
    // Saved, not only applied: a fresh workspace over the same storage reads the edit.
    const reopened = await Workspace.open({ store });
    expect(((await reopened.card(id))!.card.data as { name: string }).name).toBe("Bea");
  });

  test("a draft that can't be committed stops the reload and says why", async () => {
    const workspace = await Workspace.open({ store: new MemoryStore() });
    await renderWithWorkspace(workspace, <><UpdateBanner /><FailingDraft /></>);
    const activate = vi.fn();
    act(() => offerUpdate(activate));
    await userEvent.setup().click(screen.getByRole("button", { name: "Reload" }));
    expect((await screen.findByRole("alert")).textContent).toContain("the draft is invalid");
    expect(activate).not.toHaveBeenCalled();
    expect(screen.getByRole<HTMLButtonElement>("button", { name: "Reload" }).disabled).toBe(false);
  });

  test("a read-only tab has nothing to save and just reloads", async () => {
    const workspace = await Workspace.open({ store: new MemoryStore() });
    await renderReadOnly(workspace, <><UpdateBanner /><FailingDraft /></>);
    const activate = vi.fn();
    act(() => offerUpdate(activate));
    await userEvent.setup().click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(activate).toHaveBeenCalledTimes(1));
  });
});

describe("Install", () => {
  test("shown only after the browser offers its install prompt; it shows the prompt once", async () => {
    const target = new EventTarget();
    listenForInstall(target);
    await renderWithWorkspace(await Workspace.open({ store: new MemoryStore() }), <Toolbar />);
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
    const prompt = vi.fn(async () => ({ outcome: "accepted" }));
    const event = Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt });
    act(() => void target.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(true); // the browser's own mini-infobar is held back
    await userEvent.setup().click(screen.getByRole("button", { name: "Install" }));
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
  });

  test("appinstalled hides it", async () => {
    const target = new EventTarget();
    listenForInstall(target);
    await renderWithWorkspace(await Workspace.open({ store: new MemoryStore() }), <Toolbar />);
    act(() => void target.dispatchEvent(Object.assign(new Event("beforeinstallprompt", { cancelable: true }), { prompt: vi.fn() })));
    expect(screen.getByRole("button", { name: "Install" })).toBeTruthy();
    act(() => void target.dispatchEvent(new Event("appinstalled")));
    expect(screen.queryByRole("button", { name: "Install" })).toBeNull();
  });
});
```

- [ ] **Step 2: Run them and see them fail**

Run: `pnpm vitest run apps/web/test/precache.test.ts apps/web/test/manifest.test.ts apps/web/test/pwa.test.tsx`
Expected: `precache.test.ts` and `pwa.test.tsx` fail to load (`Cannot find module '../precache.ts'`, `'../src/banners/UpdateBanner.tsx'`); `manifest.test.ts` 2 failed with `ENOENT: … public/manifest.webmanifest`.

- [ ] **Step 3: The precache plugin and the service worker**

`apps/web/precache.ts`:
```ts
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { transformWithOxc, type Plugin } from "vite";

/** The service worker's file name in the static folder (phase 4 §4.2). Registered as ./sw.js; never precached. */
export const SW_FILE = "sw.js";
const SOURCE = fileURLToPath(new URL("./src/sw/sw.ts", import.meta.url));
/** The identifier sw.ts reads its list from; the build replaces it with the list itself. */
const PLACEHOLDER = "__CCEDIT_PRECACHE__";

export interface Precache {
  /** 16 hex digits of a sha256 over every listed file's path and content hash. */
  version: string;
  /** Paths relative to the folder, "/"-separated, sorted. */
  files: string[];
}

/** Every file under `dir`, relative and "/"-separated, sorted; sw.js itself is left out. */
export function listFiles(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((d) => d.isFile())
    .map((d) => relative(dir, join(d.parentPath, d.name)).split(sep).join("/"))
    .filter((p) => p !== SW_FILE)
    .sort();
}

const sha256 = (data: Uint8Array | string) => createHash("sha256").update(data).digest("hex");

/** The precache list for these files and a version that changes whenever any file is added, removed, renamed or changed. */
export function precacheOf(files: readonly { path: string; bytes: Uint8Array }[]): Precache {
  const sorted = [...files].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const version = sha256(sorted.map((f) => `${f.path}\n${sha256(f.bytes)}\n`).join("")).slice(0, 16);
  return { version, files: sorted.map((f) => f.path) };
}

/** Compiles src/sw/sw.ts with `dir`'s precache list and writes it as dir/sw.js. Returns the list. */
export async function writeServiceWorker(dir: string): Promise<Precache> {
  const files = listFiles(dir);
  const list = precacheOf(files.map((path) => ({ path, bytes: readFileSync(join(dir, path)) })));
  const { code } = await transformWithOxc(readFileSync(SOURCE, "utf8"), SOURCE, { lang: "ts", target: "es2024" });
  const parts = code.split(PLACEHOLDER);
  if (parts.length !== 2) throw new Error(`src/sw/sw.ts must read ${PLACEHOLDER} exactly once`);
  writeFileSync(join(dir, SW_FILE), parts.join(JSON.stringify(list)));
  return list;
}

/** Static build only: links the manifest and icon from index.html, and once the folder is written (public files
 * included) writes sw.js with the precache list of everything in it. */
export function precache(): Plugin {
  let outDir = "";
  return {
    name: "ccedit-precache",
    apply: "build",
    configResolved(config) {
      outDir = join(config.root, config.build.outDir);
    },
    transformIndexHtml: () => [
      { tag: "link", attrs: { rel: "manifest", href: "./manifest.webmanifest" }, injectTo: "head" },
      { tag: "link", attrs: { rel: "icon", href: "./icons/icon.svg", type: "image/svg+xml" }, injectTo: "head" },
      { tag: "meta", attrs: { name: "theme-color", content: "#2b4c7e" }, injectTo: "head" },
    ],
    async closeBundle() {
      await writeServiceWorker(outDir);
    },
  };
}
```

`apps/web/src/sw/sw.ts` (a classic script: no imports or exports; `precache.ts` strips its types with Vite's `transformWithOxc` and replaces `__CCEDIT_PRECACHE__` with the list):
```ts
// The service worker of the static build (phase 4 §4.2), compiled to dist/sw.js by precache.ts. A classic script:
// no imports. It touches only the app's own listed files and its own ccedit-* caches; card data never travels
// over the network, so it never sees any.

interface Precache {
  version: string;
  files: string[];
}
declare const __CCEDIT_PRECACHE__: Precache;

const PRECACHE = __CCEDIT_PRECACHE__;
const worker = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `ccedit-${PRECACHE.version}`;
const SCOPE = worker.registration.scope;
const urlOf = (file: string): string => new URL(file, SCOPE).href;
const LISTED = new Set(PRECACHE.files.map(urlOf));
const INDEX = urlOf("index.html");

worker.addEventListener("install", (event) => {
  // cache: "reload" skips the HTTP cache, so a new version never stores an old copy of a file.
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(PRECACHE.files.map((f) => new Request(urlOf(f), { cache: "reload" })))));
});

worker.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k.startsWith("ccedit-") && k !== CACHE).map((k) => caches.delete(k)))),
  );
});

// The page's update banner asks the waiting worker to take over (Reload).
worker.addEventListener("message", (event) => {
  const data: unknown = event.data;
  if (typeof data === "object" && data !== null && (data as { type?: unknown }).type === "skip-waiting") void worker.skipWaiting();
});

worker.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== worker.location.origin) return;
  url.hash = "";
  const key = url.href === SCOPE ? INDEX : url.href;
  if (!LISTED.has(key)) return;
  event.respondWith(caches.open(CACHE).then((cache) => cache.match(key)).then((hit) => hit ?? fetch(request)));
});
```

`apps/web/tsconfig.sw.json` (the worker needs the `webworker` lib, which conflicts with `dom`):
```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "lib": ["esnext", "webworker"],
    "types": [],
    "noEmit": true,
    "composite": false,
    "declaration": false
  },
  "include": ["src/sw/sw.ts"]
}
```

In `apps/web/tsconfig.json` replace:
```json
  "include": ["src"]
}
```
with:
```json
  "include": ["src"],
  "exclude": ["src/sw/sw.ts"]
}
```

In `apps/web/tsconfig.test.json` replace:
```json
  "include": ["src", "test", "e2e", "*.config.ts", "csp.ts"]
```
with:
```json
  "include": ["src", "test", "e2e", "*.config.ts", "csp.ts", "precache.ts"]
```

In `package.json` (root) replace:
```json
tsc -p apps/web/tsconfig.json && tsc -p apps/web/tsconfig.test.json",
```
with:
```json
tsc -p apps/web/tsconfig.json && tsc -p apps/web/tsconfig.test.json && tsc -p apps/web/tsconfig.sw.json",
```
and replace:
```json
    "vendor-schemas": "node tools/vendor-schemas.mjs"
```
with:
```json
    "vendor-schemas": "node tools/vendor-schemas.mjs",
    "icons": "node tools/make-icons.mjs"
```

- [ ] **Step 4: Manifest and icons**

`apps/web/public/manifest.webmanifest`:
```json
{
  "name": "ccedit — Character Card Editor",
  "short_name": "ccedit",
  "description": "Edit, upgrade and export character cards in your browser. Your files stay on your device.",
  "display": "standalone",
  "start_url": "./",
  "scope": "./",
  "background_color": "#2b4c7e",
  "theme_color": "#2b4c7e",
  "icons": [
    { "src": "icons/icon-192.png", "sizes": "192x192", "type": "image/png" },
    { "src": "icons/icon-512.png", "sizes": "512x512", "type": "image/png" },
    { "src": "icons/icon-512-maskable.png", "sizes": "512x512", "type": "image/png", "purpose": "maskable" }
  ]
}
```

`apps/web/public/icons/icon.svg` (the one source; the PNGs are generated from it):
```svg
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
  <rect width="512" height="512" rx="96" fill="#2b4c7e"/>
  <rect x="104" y="120" width="232" height="300" rx="24" fill="#9fb6d9" transform="rotate(-8 220 270)"/>
  <rect x="160" y="96" width="232" height="300" rx="24" fill="#f4f1ea"/>
  <circle cx="276" cy="180" r="44" fill="#2b4c7e"/>
  <rect x="196" y="250" width="160" height="18" rx="9" fill="#2b4c7e"/>
  <rect x="196" y="290" width="120" height="18" rx="9" fill="#6f8fbf"/>
  <rect x="196" y="330" width="140" height="18" rx="9" fill="#6f8fbf"/>
  <path d="M352 392 L420 324 L448 352 L380 420 L344 428 Z" fill="#e8a33d"/>
  <path d="M344 428 L352 392 L380 420 Z" fill="#f4f1ea"/>
</svg>
```

`tools/make-icons.mjs` (Playwright's Chromium, already installed for the e2e tests, renders the SVG; offline):
```js
// `pnpm icons`: renders apps/web/public/icons/icon.svg to the PNG icons the manifest lists (phase 4 §4.1), with
// Playwright's Chromium (already a dev dependency; runs offline). The PNGs are committed; re-run after changing the SVG.
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const dir = fileURLToPath(new URL("../apps/web/public/icons/", import.meta.url));
const svg = `data:image/svg+xml;base64,${(await readFile(`${dir}icon.svg`)).toString("base64")}`;
/** The maskable icon's background (the SVG's own) and how much of it the icon fills: within the 80% safe zone. */
const BACKGROUND = "#2b4c7e";
const MASKABLE_SCALE = 0.7;

const ICONS = [
  { file: "icon-192.png", size: 192, maskable: false },
  { file: "icon-512.png", size: 512, maskable: false },
  { file: "icon-512-maskable.png", size: 512, maskable: true },
];

const browser = await chromium.launch();
try {
  for (const { file, size, maskable } of ICONS) {
    const page = await browser.newPage({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
    const inner = maskable ? Math.round(size * MASKABLE_SCALE) : size;
    await page.setContent(
      `<html><body style="margin:0;width:${size}px;height:${size}px;display:grid;place-items:center;background:${maskable ? BACKGROUND : "transparent"}">` +
        `<img src="${svg}" width="${inner}" height="${inner}"></body></html>`,
    );
    await page.locator("img").evaluate((img) => img.decode());
    await writeFile(`${dir}${file}`, await page.screenshot({ omitBackground: !maskable, clip: { x: 0, y: 0, width: size, height: size } }));
    await page.close();
    console.log(`wrote apps/web/public/icons/${file} (${size}×${size}${maskable ? ", maskable" : ""})`);
  }
} finally {
  await browser.close();
}
```

Run: `pnpm icons`
Expected:
```
wrote apps/web/public/icons/icon-192.png (192×192)
wrote apps/web/public/icons/icon-512.png (512×512)
wrote apps/web/public/icons/icon-512-maskable.png (512×512, maskable)
```
Open `icon-512.png` and `icon-512-maskable.png` to check: a blue rounded square with a cream card, a pale card behind it and an orange pencil; the maskable one is the same drawing at 70 % on a full-bleed blue square. Commit the three PNGs.

- [ ] **Step 5: Wire the builds**

In `apps/web/vite.config.ts` replace:
```ts
import { csp, STATIC_CSP } from "./csp.ts";
```
with:
```ts
import { csp, STATIC_CSP } from "./csp.ts";
import { precache } from "./precache.ts";
```
and replace:
```ts
/** The static folder (dist/): relative paths, so it works from any static host or `vite preview`. */
export default defineConfig({
  base: "./",
  plugins: [react(), csp(STATIC_CSP)],
```
with:
```ts
/** The static folder (dist/): relative paths, so it works from any static host or `vite preview`. It is the
 * installable app: manifest and icons (public/), and a service worker with the build's precache list (phase 4 §4). */
export default defineConfig({
  base: "./",
  plugins: [react(), csp(STATIC_CSP), precache()],
  define: { __CCEDIT_SW__: "true" },
```

In `apps/web/vite.offline.config.ts` replace:
```ts
/** One self-contained file (dist-offline/ccedit.html) that opens from file:// with no server. */
export default defineConfig({
  base: "./",
  plugins: [inlineWorkers(), react(), csp(OFFLINE_CSP), viteSingleFile(), renameTo("ccedit.html")],
```
with:
```ts
/** One self-contained file (dist-offline/ccedit.html) that opens from file:// with no server. No manifest, icons or
 * service worker: service workers can't run from file:// (phase 4 §4), so public/ isn't copied. */
export default defineConfig({
  base: "./",
  publicDir: false,
  plugins: [inlineWorkers(), react(), csp(OFFLINE_CSP), viteSingleFile(), renameTo("ccedit.html")],
  define: { __CCEDIT_SW__: "false" },
```

- [ ] **Step 6: Registration, update banner, Install**

`apps/web/src/sw/updates.ts`:
```ts
import { useSyncExternalStore } from "react";

/** A tiny external store: set outside React (main.tsx, browser events), read with useSyncExternalStore. */
function store<T>(initial: T) {
  let value = initial;
  const listeners = new Set<() => void>();
  return {
    get: (): T => value,
    set: (next: T): void => {
      value = next;
      for (const l of listeners) l();
    },
    subscribe: (l: () => void): (() => void) => {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
  };
}

const update = store<(() => void) | undefined>(undefined);

/** registerServiceWorker's onUpdate: a new version is ready, and `activate` switches to it (and reloads). */
export function offerUpdate(activate: () => void): void {
  update.set(activate);
}

/** The pending update's activate, or undefined when there is none. */
export function useUpdate(): (() => void) | undefined {
  return useSyncExternalStore(update.subscribe, update.get);
}

/** Chromium's deferred install prompt (beforeinstallprompt); other browsers have their own install UI. */
export interface InstallPromptEvent extends Event {
  prompt(): Promise<unknown>;
}

const install = store<InstallPromptEvent | undefined>(undefined);

/** Keeps the browser's install prompt for the toolbar's Install button instead of letting the browser show it. */
export function listenForInstall(target: EventTarget = globalThis): void {
  target.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    install.set(e as InstallPromptEvent);
  });
  target.addEventListener("appinstalled", () => install.set(undefined));
}

/** Shows the browser's install prompt (each prompt can be used once), or undefined when the browser offered none. */
export function useInstall(): (() => Promise<void>) | undefined {
  const prompt = useSyncExternalStore(install.subscribe, install.get);
  if (prompt === undefined) return undefined;
  return async () => {
    install.set(undefined);
    await prompt.prompt();
  };
}

/** Tests: forget any offered update and install prompt. */
export function resetPwaState(): void {
  update.set(undefined);
  install.set(undefined);
}
```

`apps/web/src/sw/register.ts` (the `__CCEDIT_SW__` check sits at the top of `registerServiceWorker` itself, not only in `serviceWorkerWanted()`: with the define `false` the minifier then drops the whole body, which the "offline file has no … service worker" test checks; a call through a helper alone left the code in `ccedit.html`):
```ts
import { page } from "../state/WorkspaceContext.tsx";

/** true in the static build, false in the offline file (vite define); undefined in unit tests and Node. */
declare const __CCEDIT_SW__: boolean | undefined;

/** A service worker is used only by a production static build served from a secure context (https or localhost):
 * never in `vite dev`, the offline file (file:// can't run one) or unit tests (phase 4 §4.3). */
export function serviceWorkerWanted(): boolean {
  return import.meta.env.PROD && typeof __CCEDIT_SW__ !== "undefined" && __CCEDIT_SW__ === true
    && globalThis.isSecureContext === true && "serviceWorker" in navigator;
}

/**
 * Registers ./sw.js. When a new version has installed and waits, `onUpdate` gets `activate`, which tells the waiting
 * worker to take over and then reloads this page; nothing reloads on its own. A page whose worker another tab
 * switched gets `onUpdate` with a plain reload. A failed registration is logged once; the app works without it.
 */
export function registerServiceWorker(onUpdate: (activate: () => void) => void): void {
  // Checked here too, not only in serviceWorkerWanted(): with the define false, the minifier drops the rest, so the
  // offline file carries no service-worker code at all.
  if (typeof __CCEDIT_SW__ === "undefined" || __CCEDIT_SW__ !== true) return;
  if (!serviceWorkerWanted()) return;
  const container = navigator.serviceWorker;
  // The first worker installs with no page to replace: only a page already controlled has an update to offer.
  const controlled = container.controller !== null;
  let switching = false;
  container.addEventListener("controllerchange", () => {
    if (switching) page.reload();
    else if (controlled) onUpdate(() => page.reload());
  });
  const offer = (waiting: ServiceWorker): void => {
    if (container.controller === null) return;
    onUpdate(() => {
      // Another tab may have switched already: then this page only needs the reload.
      if (waiting.state !== "installed") {
        page.reload();
        return;
      }
      switching = true;
      waiting.postMessage({ type: "skip-waiting" });
    });
  };
  container.register("./sw.js").then(
    (registration) => {
      if (registration.waiting) offer(registration.waiting);
      registration.addEventListener("updatefound", () => {
        const installing = registration.installing;
        installing?.addEventListener("statechange", () => {
          if (installing.state === "installed") offer(installing);
        });
      });
    },
    (e: unknown) => console.warn("ccedit: the service worker couldn't be registered; the editor works without it.", e),
  );
}
```

`apps/web/src/banners/UpdateBanner.tsx`:
```tsx
import { useState } from "react";
import { useFlushRegistry, useLock, useWorkspace } from "../state/WorkspaceContext.tsx";
import { useUpdate } from "../sw/updates.ts";

export const UPDATE_BANNER = "A new version of the editor is ready.";
export const UNSAVED_UPDATE = "Some changes couldn't be saved, so the editor didn't reload. Back up the workspace, then try again.";

/**
 * Shown while a new version waits (static build only). Reload commits every typed draft (flush registry), waits for
 * the lock to settle, writes every pending autosave, and only then lets the new version take over; a read-only tab
 * has nothing to save and just reloads (phase 4 §4.3).
 */
export function UpdateBanner() {
  const activate = useUpdate();
  const workspace = useWorkspace();
  const { readOnly, settled } = useLock();
  const { flush } = useFlushRegistry();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | undefined>();
  if (!activate) return null;
  const reload = async () => {
    setBusy(true);
    setError(undefined);
    try {
      if (!readOnly) {
        await flush();
        if ((await settled()) === "editor") {
          await workspace.flush();
          if (workspace.unsaved().length > 0) throw new Error(UNSAVED_UPDATE);
        }
      }
      activate();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setBusy(false);
    }
  };
  return (
    <div className="banner banner-info" role="status">
      <span>{UPDATE_BANNER}</span>{" "}
      <button type="button" onClick={() => void reload()} disabled={busy}>{busy ? "Reloading…" : "Reload"}</button>
      {error && <span role="alert" className="inline-error">{error}</span>}
    </div>
  );
}
```

In `apps/web/src/main.tsx` replace:
```tsx
import { applyTheme, loadTheme } from "./layout/theme.ts";

applyTheme(loadTheme());
```
with:
```tsx
import { applyTheme, loadTheme } from "./layout/theme.ts";
import { registerServiceWorker } from "./sw/register.ts";
import { listenForInstall, offerUpdate } from "./sw/updates.ts";

applyTheme(loadTheme());
// Static build only (a no-op elsewhere): offline use, and the update banner when a new version is ready.
registerServiceWorker(offerUpdate);
listenForInstall();
```

In `apps/web/src/App.tsx` replace:
```tsx
import { FlushErrorBanner } from "./banners/FlushErrorBanner.tsx";
```
with:
```tsx
import { FlushErrorBanner } from "./banners/FlushErrorBanner.tsx";
import { UpdateBanner } from "./banners/UpdateBanner.tsx";
```
and replace:
```tsx
      <StorageBanner />
      <LockNotice />
```
with:
```tsx
      <UpdateBanner />
      <StorageBanner />
      <LockNotice />
```

In `apps/web/src/Toolbar.tsx` replace:
```tsx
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
```
with:
```tsx
import { useSelection } from "./state/WorkspaceContext.tsx";
import { useInstall } from "./sw/updates.ts";

/** Workspace actions in the header: export the ticked cards (or else the open card), back up, restore; Install
 * when the browser offered its install prompt (phase 4 §4.3). */
export function Toolbar() {
  const { selected, current } = useSelection();
  const ids = selected.length > 0 ? [...selected] : current !== undefined ? [current] : [];
  const [exporting, setExporting] = useState(false);
  const install = useInstall();
  return (
    <div className="toolbar" role="group" aria-label="Workspace actions">
      <button type="button" onClick={() => setExporting(true)} disabled={ids.length === 0}>Export…</button>
      <BackupMenu />
      {install && <button type="button" onClick={() => void install()}>Install</button>}
```
(If Task 4 or 5 changed these lines, keep their changes and add only the `useInstall` import, the `const install = useInstall();` line, the Install button after `<BackupMenu />`, and the doc comment.)

- [ ] **Step 7: Unit tests green, builds checked**

Run: `pnpm build:web && pnpm build:offline && pnpm vitest run apps/web/test/precache.test.ts apps/web/test/manifest.test.ts apps/web/test/pwa.test.tsx apps/web/test/csp.test.ts`
Expected: both builds succeed (`dist/` now also has `icons/`, `manifest.webmanifest`, `sw.js`; `dist-offline/` only `ccedit.html`); 4 files, 34 tests pass, none skipped.

- [ ] **Step 8: Playwright: offline and update**

In `apps/web/e2e/net-guard.ts` replace:
```ts
/** Collect every request that leaves the app. A request is "own" if it is data:/blob:/about:, a file: URL
 * under fileRoot, or has the allowed http(s) origin. Blocks the rest and records it. */
export async function guardNetwork(context: BrowserContext, opts: { origin?: string; fileRoot?: string }): Promise<string[]> {
```
with:
```ts
/** Collect every request that leaves the app. A request is "own" if it is data:/blob:/about:, a file: URL
 * under fileRoot, or has the allowed http(s) origin. Blocks the rest and records it; with `block: false` only records
 * it (Playwright's Firefox bypasses service workers while request interception is on: e2e/pwa.spec.ts). */
export async function guardNetwork(context: BrowserContext, opts: { origin?: string; fileRoot?: string; block?: boolean }): Promise<string[]> {
```
and replace:
```ts
  await context.route((url) => !isOwn(url.href), (route) => route.abort("blockedbyclient"));
```
with:
```ts
  if (opts.block !== false) await context.route((url) => !isOwn(url.href), (route) => route.abort("blockedbyclient"));
```

`apps/web/e2e/pwa.spec.ts`:
```ts
import type { Browser, BrowserContext, Page } from "@playwright/test";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, normalize, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { liftFile } from "../../../packages/core/src/index.ts";
import { writeServiceWorker } from "../precache.ts";
import { expect, STATIC_ORIGIN, test as base } from "./fixtures.ts";
import { actions, bytesOf, cardList, importFiles, json, watchErrors } from "./helpers.ts";
import { guardNetwork } from "./net-guard.ts";

// Phase 4 §4: the static build installs as an offline-capable app. Service workers can't run from file://, so the
// offline file has none and these tests run on the static projects only.
//
// Each test opens its own context. Playwright's Firefox bypasses the service worker for every request while request
// interception (context.route) is on, which the fixtures' blocking guard uses: there the guard only records requests
// (any request beyond the app's own files still fails the test); Chromium keeps the blocking guard.
const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
const CARD = { spec: "chara_card_v3", spec_version: "3.0", data: { name: "PWA Card", description: "Works offline.", first_mes: "Hi." } };
const UPDATE_BANNER = "A new version of the editor is ready.";

async function appContext(browser: Browser, browserName: string, origin: string): Promise<{ context: BrowserContext; page: Page; violations: string[] }> {
  const context = await browser.newContext();
  const violations = await guardNetwork(context, { origin, block: browserName !== "firefox" });
  return { context, page: await context.newPage(), violations };
}

/** The page is controlled by an activated service worker (a reload after the first visit makes it so). */
async function controlled(page: Page): Promise<void> {
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state ?? "none")).toBe("activated");
}

async function rename(page: Page, card: string, name: string): Promise<void> {
  await cardList(page).getByText(card, { exact: true }).click();
  await page.getByRole("tab", { name: "Character", exact: true }).click();
  await page.getByRole("textbox", { name: "Name", exact: true }).fill(name);
}

async function exportedName(page: Page, card: string): Promise<string> {
  await cardList(page).getByText(card, { exact: true }).click();
  await actions(page).getByRole("button", { name: "Export…" }).click();
  const dialog = page.getByRole("dialog", { name: "Export cards" });
  await dialog.getByLabel("JSON", { exact: true }).check();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const file = await bytesOf(await downloaded);
  await dialog.getByRole("button", { name: "Close" }).click();
  return (liftFile(file.bytes, file.name).doc.data as { name: string }).name;
}

/** A static server of its own, so a test can swap the folder it serves (a "rebuilt dist") without touching the
 * shared `vite preview`. */
const test = base.extend<{ served: { root: string; origin: string } }>({
  served: async ({}, use) => {
    const TYPES: Record<string, string> = {
      ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png", ".svg": "image/svg+xml",
      ".webmanifest": "application/manifest+json",
    };
    const state = { root: "", origin: "" };
    const server: Server = createServer((req, res) => {
      const path = normalize(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname)).replace(/^[/\\]+/, "") || "index.html";
      const file = join(state.root, path);
      if (!file.startsWith(state.root + sep)) return void res.writeHead(403).end();
      try {
        const body = readFileSync(file);
        res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream", "cache-control": "no-cache" }).end(body);
      } catch {
        res.writeHead(404).end();
      }
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    state.origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await use(state);
    await new Promise((resolve) => server.close(resolve));
  },
});

test.describe("installable app (static build)", () => {
  test.beforeEach(({ build }) => {
    test.skip(build === "offline", "the offline file is opened from file://, where service workers can't run");
  });

  test("installs its worker; offline it reloads, imports, edits and exports", async ({ browser, browserName }) => {
    const { context, page, violations } = await appContext(browser, browserName, STATIC_ORIGIN);
    const errors = watchErrors(page);
    await page.goto(`${STATIC_ORIGIN}/`);
    await controlled(page);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Character Card Editor");
    await importFiles(page, [{ name: "pwa.json", mimeType: "application/json", buffer: json(CARD) }], ["PWA Card"]);
    await rename(page, "PWA Card", "Offline Card");
    await expect(cardList(page).getByText("Offline Card", { exact: true })).toBeVisible();
    expect(await exportedName(page, "Offline Card")).toBe("Offline Card");
    expect(errors).toEqual([]);
    expect(violations).toEqual([]);
    await context.close();
  });

  test("a rebuilt folder shows the update banner; Reload switches version and keeps an edit made just before", async ({ browser, browserName, served }) => {
    const root = mkdtempSync(join(tmpdir(), "ccedit-pwa-"));
    try {
      const v1 = join(root, "v1");
      const v2 = join(root, "v2");
      cpSync(DIST, v1, { recursive: true });
      cpSync(DIST, v2, { recursive: true });
      // One changed file: the page itself, marked so the switch is visible; sw.js gets the new list and version.
      const index = join(v2, "index.html");
      writeFileSync(index, readFileSync(index, "utf8").replace("<head>", `<head>\n    <meta name="ccedit-build" content="v2" />`));
      await writeServiceWorker(v2);
      served.root = v1;

      const { context, page, violations } = await appContext(browser, browserName, served.origin);
      const errors = watchErrors(page);
      await page.goto(`${served.origin}/`);
      await controlled(page);
      await importFiles(page, [{ name: "pwa.json", mimeType: "application/json", buffer: json(CARD) }], ["PWA Card"]);
      await expect(page.getByText(UPDATE_BANNER)).toHaveCount(0);

      served.root = v2;
      await page.evaluate(async () => { await (await navigator.serviceWorker.getRegistration())?.update(); });
      await expect(page.getByText(UPDATE_BANNER)).toBeVisible();
      // Still the old version: nothing reloads on its own, and the old worker serves the old page.
      await page.reload();
      await expect(page.getByText(UPDATE_BANNER)).toBeVisible();
      await expect(page.locator('meta[name="ccedit-build"]')).toHaveCount(0);

      // Typed, and Reload pressed before the field's 500 ms burst ends.
      await rename(page, "PWA Card", "Kept Across Update");
      const reloaded = page.waitForEvent("load");
      await page.getByRole("button", { name: "Reload" }).click();
      await reloaded;
      await expect(page.locator('meta[name="ccedit-build"]')).toHaveCount(1);
      await expect(page.getByText(UPDATE_BANNER)).toHaveCount(0);
      await expect(cardList(page).getByText("Kept Across Update", { exact: true })).toBeVisible();
      expect(errors).toEqual([]);
      expect(violations).toEqual([]);
      await context.close();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
```

Run: `CI=1 npx playwright test apps/web/e2e/pwa.spec.ts`
Expected: 4 passed (both tests on chromium-static and firefox-static), 4 skipped (offline projects: "the offline file is opened from file://, where service workers can't run").

Why the spec opens its own contexts: with the fixtures' blocking guard (`context.route`) Playwright's Firefox sends every request past the service worker (probed: `fetch("./manifest.webmanifest")` offline → `NetworkError`, `page.reload()` → `NS_ERROR_OFFLINE`; the same without `route` → 200 and the page loads). There the guard records instead of blocking — any request beyond the app's origin still fails the test. Chromium keeps the blocking guard. The update test serves copies of `dist/` from a server of its own on a random port, so swapping in the "rebuilt" folder never touches the shared `vite preview`; the rebuilt folder is `dist/` with a marker `<meta name="ccedit-build">` added to `index.html` and `sw.js` rewritten by `writeServiceWorker`.

- [ ] **Step 9: The gates**

Run: `pnpm typecheck && pnpm build:web && pnpm build:offline && pnpm test && CI=1 npx playwright test`
Expected: typecheck exits 0; full suite passes with no skips (1316 with only Tasks 0, 6, 7 applied; add Tasks 1–5's tests); Playwright 44 passed, 4 skipped (Tasks 1–5 may add more), with the existing specs unchanged — every static-project test now runs with the worker installing in the background, and the network guard still passes.

- [ ] **Step 10: Commit**

```sh
git add apps/web/precache.ts apps/web/src/sw apps/web/tsconfig.sw.json apps/web/tsconfig.json apps/web/tsconfig.test.json apps/web/src/banners/UpdateBanner.tsx apps/web/src/main.tsx apps/web/src/App.tsx apps/web/src/Toolbar.tsx apps/web/public apps/web/vite.config.ts apps/web/vite.offline.config.ts apps/web/e2e/net-guard.ts apps/web/e2e/pwa.spec.ts apps/web/test/precache.test.ts apps/web/test/manifest.test.ts apps/web/test/pwa.test.tsx tools/make-icons.mjs package.json
git commit -m "PWA: manifest and icons, a hand-written service worker with a build-generated precache list, registration in the static build, update banner and Install"
```

### Task 8: Playwright additions, brittle locators (§3.4.4), README, main §13, final verification

**Goal:** End-to-end tests for creating, extracting and applying decisions on all four projects under the network guard; the phase 3 "Test" locator by role and name; the README and main §13 describe phase 4; `CI=1 pnpm release-check` passes.

**Depends on:** Tasks 0-7. The README diff below already carries the dist writer's text for Tasks 0, 6 and 7 (S/readme-dist.md): "## Build" becomes "## Install" (npm install of `@ccedit/cli`, the source build), "### Install as an app, and offline use" follows "Build and open", and "### Releasing" ends "## Maintenance".

**Files:**
- Create: `apps/web/e2e/phase4.spec.ts`
- Modify: `apps/web/e2e/phase3.spec.ts` (the Test panel opened by `getByRole("button", { name: "Test", exact: true })`)
- Modify: `README.md` (phase 4 line; "## Install" in place of "## Build"; New, Extract, records without an original, PNG needs a main picture, Apply decisions file; "### Install as an app, and offline use"; workspace-wide history budget; backups; "Not in the editor" removed; the blank-line and long-line nits; "### Releasing"; phase 4 spec link)
- Modify: `docs/superpowers/specs/2026-11-22-character-card-editor-design.md` (§13 item 4)

**Acceptance Criteria:**
- [ ] phase4.spec.ts, on chromium/firefox × static/offline with the network guard: (1) New → Blank card opens on Character with no Original and no Review tab; the name typed shows in the list with "new"; Export has PNG disabled with the reason and JSON checked; after Replace file… on the "main (icon)" asset, PNG with V4 + V3.1 downloads `E2E-Blank.v4+v31.png`, which core `liftFile` reads as a V4 card named "E2E Blank" with no validation errors. (2) Extract on an imported V2 card's Lorebook tab lists "E2E Booked lorebook" with "extracted", shows its Book name and "Extracted from E2E Booked."; export downloads `E2E-Booked-lorebook.v4.json`, a lorebook with both entries and no errors; the source card stays listed. (3) Reject on one card, Export decisions, then Apply decisions file… on a second card with the same judgement says "Applied 1 of 1 decision to 1 card; 0 didn't match." and the second card shows "↺ Rejected" and nothing pending. No page errors, no CSP violations.
- [ ] phase3.spec.ts opens each script's Test panel by role and name.
- [ ] README: no "Not in the editor" section; the Web editor bullets form one list (no blank line inside) and no line passes 120 characters; New / Extract / authored records / PNG gating / Apply decisions file described; the CLI install ("## Install"), "### Install as an app, and offline use" and "### Releasing" sections are in.
- [ ] Main §13 has item 4 for phase 4.
- [ ] `CI=1 pnpm release-check` exits 0.

**Verify:** `CI=1 pnpm release-check` → exit 0: `Tests  1399 passed (1399)` and `52 passed` (Playwright: 13 tests × 4 projects, on top of Tasks 0-7's own additions, which add their counts).

**Steps:**

- [ ] **Step 1: Write the e2e tests and fix the locator**

Create `apps/web/e2e/phase4.spec.ts`:

```ts
import { liftFile, validate, type JsonObject } from "../../../packages/core/src/index.ts";
import { expect, test } from "./fixtures.ts";
import { actions, bytesOf, cardList, importFiles, json, openCard, watchErrors } from "./helpers.ts";

// Phase 4 end to end (spec §7), in both browsers and both builds; the `netViolations` fixture guards each context.

/** A valid 1×1 PNG. */
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const file = (name: string, value: unknown) => ({ name, mimeType: "application/json", buffer: json(value) });

test("a blank card: fill the name, add a picture, export PNG and read it back", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await page.getByRole("button", { name: "New", exact: true }).click();
  await page.getByRole("menuitem", { name: "Blank card" }).click();
  await expect(page.getByRole("tab", { name: "Character", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("tab", { name: "Original", exact: true })).toHaveCount(0);
  await expect(page.getByRole("tab", { name: "Review", exact: true })).toHaveCount(0);
  await page.getByLabel("Name", { exact: true }).fill("E2E Blank");
  await expect(cardList(page).getByText("E2E Blank", { exact: true })).toBeVisible();
  await expect(cardList(page).getByText("new", { exact: true })).toBeVisible();

  // No picture yet: PNG is offered only with one.
  await actions(page).getByRole("button", { name: "Export…" }).click();
  let dialog = page.getByRole("dialog", { name: "Export cards" });
  await expect(dialog.getByLabel("PNG", { exact: true })).toBeDisabled();
  await expect(dialog.getByText("Add a main picture in Assets to export as PNG.")).toBeVisible();
  await expect(dialog.getByLabel("JSON", { exact: true })).toBeChecked();
  await dialog.getByRole("button", { name: "Close" }).click();

  await page.getByRole("tab", { name: "Assets", exact: true }).click();
  await page.getByRole("group", { name: "main (icon)" }).getByLabel("Replace the file of main").setInputFiles({ name: "face.png", mimeType: "image/png", buffer: PIXEL });
  await expect(page.getByRole("group", { name: "main (icon)" }).getByRole("img")).toBeVisible();

  await actions(page).getByRole("button", { name: "Export…" }).click();
  dialog = page.getByRole("dialog", { name: "Export cards" });
  await dialog.getByLabel("PNG", { exact: true }).check();
  await expect(dialog.getByLabel("V4 + V3.1", { exact: true })).toBeChecked();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const out = await bytesOf(await downloaded);
  expect(out.name).toBe("E2E-Blank.v4+v31.png");
  const lifted = liftFile(out.bytes, out.name);
  expect(lifted.report.form).toBe("v4");
  const data = lifted.doc.data as JsonObject;
  expect(data.name).toBe("E2E Blank");
  expect(validate(lifted.doc, "card").filter((d) => d.severity === "error")).toEqual([]);
  expect(errors).toEqual([]);
});

/** A V2 card with a two-entry lorebook (no book name, so the extracted book is "<card name> lorebook"). */
const BOOKED = {
  spec: "chara_card_v2", spec_version: "2.0",
  data: {
    name: "E2E Booked", description: "", personality: "", scenario: "", first_mes: "Hi.", mes_example: "", creator_notes: "", system_prompt: "",
    post_history_instructions: "", alternate_greetings: [], tags: [], creator: "e2e", character_version: "1", extensions: {},
    character_book: {
      extensions: {},
      entries: [
        { id: 1, keys: ["castle"], content: "The castle.", enabled: true, insertion_order: 1, extensions: {} },
        { id: 2, keys: ["tower"], content: "The tower.", enabled: true, insertion_order: 2, extensions: {} },
      ],
    },
  },
};

test("extract a card's lorebook and export it", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [file("e2e-booked.json", BOOKED)], ["E2E Booked"]);
  await openCard(page, "E2E Booked", "Lorebook");
  await page.getByRole("button", { name: "Extract as standalone lorebook" }).click();
  await expect(cardList(page).getByText("E2E Booked lorebook", { exact: true })).toBeVisible();
  await expect(cardList(page).getByText("extracted", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Book name", { exact: true })).toHaveValue("E2E Booked lorebook");
  await expect(page.getByText("Extracted from E2E Booked.")).toBeVisible();

  await actions(page).getByRole("button", { name: "Export…" }).click();
  const dialog = page.getByRole("dialog", { name: "Export cards" });
  await expect(dialog.getByText("Lorebooks are written as JSON only.")).toBeVisible();
  const downloaded = page.waitForEvent("download");
  await dialog.getByRole("button", { name: "Export", exact: true }).click();
  const out = await bytesOf(await downloaded);
  expect(out.name).toBe("E2E-Booked-lorebook.v4.json");
  const lifted = liftFile(out.bytes, out.name);
  expect(lifted.kind).toBe("lorebook");
  const entries = (lifted.doc.data as JsonObject).entries as JsonObject[];
  expect(entries.map((e) => e.content)).toEqual(["The castle.", "The tower."]);
  expect(validate(lifted.doc, "lorebook").filter((d) => d.severity === "error")).toEqual([]);
  // The source card is still there.
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(cardList(page).getByText("E2E Booked", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

/** Two V3 cards whose nsfw tag gives the same judgement (tags-rating:/data/rating). */
const tagged = (name: string) => ({ spec: "chara_card_v3", spec_version: "3.0", data: { name, description: "A test card.", first_mes: "Hello.", tags: ["nsfw"] } });

test("apply a decisions file exported from another card", async ({ page, appUrl }) => {
  const errors = watchErrors(page);
  await page.goto(appUrl);
  await importFiles(page, [file("e2e-first.json", tagged("E2E First")), file("e2e-second.json", tagged("E2E Second"))], ["E2E First", "E2E Second"]);
  await openCard(page, "E2E First", "Review");
  const review = page.getByRole("tabpanel", { name: "Review" });
  await review.getByRole("button", { name: "Reject", exact: true }).click();
  await expect(review.getByText("Nothing waits for a decision.")).toBeVisible();
  const downloaded = page.waitForEvent("download");
  await review.getByRole("button", { name: "Export decisions" }).click();
  const decisions = await bytesOf(await downloaded);
  expect(decisions.name).toBe("e2e-first.decisions.json");

  await cardList(page).getByText("E2E Second", { exact: true }).click();
  await expect(review.getByText("1 judgement waits for a decision.")).toBeVisible();
  await review.getByRole("button", { name: "Apply decisions file…" }).click();
  const dialog = page.getByRole("dialog", { name: "Apply a decisions file" });
  await expect(dialog.getByLabel("This card")).toBeChecked();
  await dialog.getByLabel("Decisions file").setInputFiles({ name: decisions.name, mimeType: "application/json", buffer: Buffer.from(decisions.bytes) });
  await dialog.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(dialog.getByRole("status")).toHaveText("Applied 1 of 1 decision to 1 card; 0 didn't match.");
  await dialog.getByRole("button", { name: "Close" }).click();
  await expect(review.getByText("Nothing waits for a decision.")).toBeVisible();
  await expect(review.getByText("↺ Rejected")).toBeVisible();
  expect(errors).toEqual([]);
});
```

Each `diff` block below is a unified diff against the file as the earlier tasks leave it. Apply it from the repo root with `git apply` (for example `git apply <<'PATCH'` … `PATCH`), or make the same edits by hand.

`apps/web/e2e/phase3.spec.ts`:

```diff
diff --git a/apps/web/e2e/phase3.spec.ts b/apps/web/e2e/phase3.spec.ts
index dc016ae..e90a5dc 100644
--- a/apps/web/e2e/phase3.spec.ts
+++ b/apps/web/e2e/phase3.spec.ts
@@ -79,7 +79,7 @@ test("the Scripts tab's Test panel runs a pattern in its Worker; a runaway patte
 
   const panel = async (script: string) => {
     const pane = page.getByRole("group", { name: script });
-    await pane.getByText("Test", { exact: true }).click(); // opens the <details>
+    await pane.getByRole("button", { name: "Test", exact: true }).click(); // opens the Test panel
     return pane.getByRole("region", { name: `Test ${script}` });
   };
 
```

- [ ] **Step 2: Run them**

Run: `pnpm build:web && pnpm build:offline && CI=1 npx playwright test apps/web/e2e/phase4.spec.ts apps/web/e2e/phase3.spec.ts`
Expected: `20 passed` (the 5 tests × 4 projects). These tests cover Tasks 4 and 5, which are already in, so they pass at once; before Task 4 they fail at the "New" button.

- [ ] **Step 3: README and main spec**

Each `diff` block below is a unified diff against the file as the earlier tasks leave it. Apply it from the repo root with `git apply` (for example `git apply <<'PATCH'` … `PATCH`), or make the same edits by hand.

`README.md`:

````diff
diff --git a/README.md b/README.md
index 35899cc..09cb2aa 100644
--- a/README.md
+++ b/README.md
@@ -9,11 +9,21 @@ companion, in JSON, PNG or CHARX.
 and refuses the whole run if one would be, replace, or write through a link to an input. No option turns this off.
 
 Phase 1 is the core library and the command line; phase 2 adds a browser editor over the same core (see Web editor);
-phase 3 adds V3.1 output, `ccedit export`, decisions replay, the remaining editor tabs and the full lint set.
+phase 3 adds V3.1 output, `ccedit export`, decisions replay, the remaining editor tabs and the full lint set; phase 4
+adds blank cards and lorebooks and lorebook extraction in the editor, decisions-file import there, an installable
+offline web app and an npm-ready CLI.
 
-## Build
+## Install
 
-Needs Node 26 and pnpm 10.
+Needs Node 26 or later. The CLI is the npm package `@ccedit/cli`, one file with no dependencies:
+
+```sh
+npm install --global @ccedit/cli
+ccedit --help
+npx @ccedit/cli --help      # or run it once without installing
+```
+
+From source (Node 26, pnpm 10):
 
 ```sh
 pnpm install
@@ -21,9 +31,10 @@ pnpm build
 node packages/cli/dist/main.js --help
 ```
 
-The build is plain `tsc`: the CLI and the core ship tsc-emitted JavaScript. The `ccedit` bin is
-`packages/cli/dist/main.js`. In this README, `ccedit` means `node packages/cli/dist/main.js`; to have a `ccedit`
-command, define a shell alias such as `alias ccedit="node $PWD/packages/cli/dist/main.js"` from the repository root.
+The source build is plain `tsc`. In this README, `ccedit` means the installed command, or
+`node packages/cli/dist/main.js` from a checkout; to have a `ccedit` command there, define a shell alias such as
+`alias ccedit="node $PWD/packages/cli/dist/main.js"` from the repository root. The published package is a different
+file, `packages/cli/dist/ccedit.js`: esbuild bundles the CLI and the core into it when the package is packed.
 
 ## Commands
 
@@ -139,8 +150,8 @@ converter version), unless you pass `--no-provenance`.
 ## Web editor
 
 `apps/web` is a browser editor over the same core. Import cards (drop them anywhere, use **Import**, or paste
-JSON), review each upgrade's judgements and losses, edit the card as V4, see validation problems as you type, and
-export it as V4, V4 + V3.1 or V3.1, in JSON, PNG or CHARX.
+JSON) or start one with **New**, review each upgrade's judgements and losses, edit the card as V4, see validation
+problems as you type, and export it as V4, V4 + V3.1 or V3.1, in JSON, PNG or CHARX.
 
 The editor's tabs: **Character**, **Greetings**, **Lorebook** (decorator controls, per-entry translations),
 **Assets** (previews, add, replace, remove, reorder, main icon), **Scripts** (each with a **Test** panel),
@@ -153,10 +164,27 @@ and the kept originals under `extensions.ccedit`), **Raw JSON** and **Original**
 - A translation is **stale** whenever a fingerprint that differs from its base text exists (V4 §6.5), even when the
   translation is empty. The book-level localizations (the lorebook's own name and description) get no stale markers
   and no lint.
-
+- **New** (above the card list) makes a **Blank card** or a **Blank lorebook** and opens it on its Character (or
+  Lorebook) tab. Empty required fields, the name first, show as ordinary warnings in Problems.
+- **Extract as standalone lorebook** (Lorebook tab) copies the card's lorebook into a new lorebook: entries, their
+  ids, decorators, the book's translations and every extension unchanged, named after the book or "‹card name›
+  lorebook". The card itself is not changed. It is disabled, with the reason, when the card has no lorebook or the
+  lorebook has no entries.
+- A card made with New or Extract is marked **new** or **extracted** in the list where an imported card shows its
+  source form. It has no original file, so it has no Original tab, Download original, Reset, Re-upgrade or Review
+  panel. Undo and redo, backup and restore, remove and export work as for any card; its export is named after the
+  card (`Sir-Reginald-the-3rd.v4.json`, or `untitled.v4.json` while it has no name), and its provenance records
+  that it was made in the editor instead of a source file name.
 - **Export** offers the target as well as the format. PNG and CHARX default to V4 + V3.1; JSON to V4. Before you
   confirm, the dialog lists each card's down-conversion changes (what V3.1 keeps under `extensions.ccedit.v4`, or
-  drops when you choose **Drop it**).
+  drops when you choose **Drop it**). PNG needs a main picture: a card without one (a new card, an imported JSON
+  card) has PNG disabled with "Add a main picture in Assets to export as PNG", and JSON (V4) is chosen; CHARX
+  stays available. To add one, use **Replace file…** on the main icon in Assets.
+- **Apply decisions file…** (Review panel) reads a decisions file, the one **Export decisions** writes and
+  `ccedit upgrade --decisions` takes, and applies it to this card or to every imported card. Only judgements still
+  pending are decided, and only where the same step met the same value at the same place; each changed card gets
+  one undo step. It then says, for example, "Applied 12 of 40 decisions to 3 cards; 28 didn't match." A file that
+  isn't a decisions file, or has another version, is refused with the reason and nothing changes.
 - **Problems** runs the full lint set (decorators, stale translations, legacy placeholders, duplicate extensions,
   icon count, asset ratings, missing alt text, invalid script patterns and regex keys, unresolved judgements) in a
   background Worker, a moment after you stop typing. Many problems offer a quick fix. The Worker lives for the page.
@@ -180,6 +208,21 @@ pnpm build:offline   # one self-contained file: apps/web/dist-offline/ccedit.htm
 - **Offline file:** open `apps/web/dist-offline/ccedit.html` straight from disk (double-click it, or a `file://`
   URL). Everything is inside that one file; copy it wherever you like. No server, no install.
 
+### Install as an app, and offline use
+
+The static folder is an installable app. Served over https (or from `localhost`), it installs a service worker
+that keeps a copy of the editor's own files, so the page also opens and works with no network. Chrome and Edge show
+**Install** in the toolbar when they offer to install it, and also have their own install button in the address
+bar; in other browsers use the browser's own install or "add to home screen" menu, where it has one. The installed
+app is the same page with the same IndexedDB data.
+
+- The worker only stores and serves the editor's own files. Cards never go over the network, so it never sees any.
+- When a new version of the static folder is on the server, a banner says "A new version of the editor is ready."
+  Nothing reloads on its own. **Reload** saves your pending typing and edits first, then switches to the new version.
+  If something couldn't be saved, it says so and doesn't reload; back up first. A read-only tab just reloads.
+- The offline file (`ccedit.html`) has no service worker and doesn't install: browsers don't run service workers
+  from `file://`. It still opens from disk as before, with no server and no network.
+
 ### Your data stays in the browser
 
 - Cards, their review state, their pictures and the exact bytes of every imported file are kept in the browser's
@@ -187,9 +230,10 @@ pnpm build:offline   # one self-contained file: apps/web/dist-offline/ccedit.htm
   own files (the offline file needs inline scripts, and starts its Workers from `blob:` URLs, but blocks every
   network request), so even a stray request would be refused by the browser.
 - Edits save automatically (a few hundred milliseconds after you stop). Undo and redo (Ctrl/Cmd+Z,
-  Ctrl/Cmd+Shift+Z) work per card for the session, up to 500 steps or 64 MiB of history per card (text and pictures, each picture counted once), whichever
-  comes first (the oldest steps go first). Cards you are not looking at are dropped from memory once saved and read
-  back when you open them again; their undo history stays.
+  Ctrl/Cmd+Shift+Z) work per card for the session, up to 500 steps per card and 64 MiB of history for the whole
+  workspace (text and pictures, each picture counted once). Over that, the oldest steps of the card you used
+  longest ago go first. Cards you are not looking at are dropped from memory once saved and read back when you open
+  them again; their undo history stays.
 - **Finish review** clears that card's undo history, and asks first. **Reset** discards the edits made since import
   and clears undo, and asks first. The imported original is kept and never changed.
 - Browsers keep one shared storage area for all pages opened from `file://`, so another local HTML file could read
@@ -204,7 +248,8 @@ pnpm build:offline   # one self-contained file: apps/web/dist-offline/ccedit.htm
 ### Back up and restore
 
 - **Back up workspace** downloads `ccedit-backup-<yyyy-mm-dd>.zip`: every card, its review state, its pictures and
-  files, and the original files byte for byte.
+  files, and the original files byte for byte (a card made in the editor has none). Backups made before phase 4
+  still restore.
 - **Restore…** adds the cards of such a zip to the workspace. A card whose id is already there asks: **Replace** it,
   or **Keep both** (the restored copy gets a new id). Dismissing that question skips the card, and the result
   reports it as cancelled. A backup from a newer version of the editor is refused with a message.
@@ -241,13 +286,7 @@ while typing or a save is still pending asks first.
 ### Browsers
 
 Current and previous Chrome/Edge and Firefox, desktop. The Playwright suite runs both browsers against both builds
-(`pnpm e2e`, after `pnpm exec playwright install chromium firefox` once). Safari is not
-tested, and not blocked.
-
-### Not in the editor
-
-Reading a decisions file back in: replay one with `ccedit upgrade --decisions` instead. (Writing one works:
-**Export decisions** in the Review panel.)
+(`pnpm e2e`, after `pnpm exec playwright install chromium firefox` once). Safari is not tested, and not blocked.
 
 ## Layout
 
@@ -296,9 +335,26 @@ variable, else `../chatbot`. Nothing in chatbot is ever written.
 Checks: `pnpm build`, `pnpm typecheck`, `pnpm test`; for the editor, `pnpm release-check` (both web builds and the
 Playwright suite too).
 
+### Releasing
+
+Nothing in the repository publishes on its own; publishing is a manual step.
+
+1. Bump the version in every place that names it: `packages/core/src/version.ts` (`CORE_VERSION`, recorded as the
+   converter in provenance), `packages/cli/src/version.ts` (`CLI_VERSION`, printed by `ccedit --version`) and the
+   `version` of every `package.json` under `packages/` and `apps/`. A test fails if `CLI_VERSION`, the CLI's
+   package.json and `CORE_VERSION` disagree.
+2. Run `pnpm release-check`: build, type-check, both web builds, the tests, `pnpm pack-smoke` (packs the CLI, installs
+   the tarball offline into a temporary project, runs `inspect`, `upgrade` and `export` on a test PNG, and checks the
+   input is unchanged) and the Playwright suite.
+3. From `packages/cli`: `npm publish --access public`. `prepack` builds `dist/ccedit.js` first.
+
+Before the first publish, add a `repository` (and `homepage`) URL to `packages/cli/package.json` and a link to this
+README in `packages/cli/README.md`. Neither exists yet, because the repository has no public URL yet.
+
 ## Specs
 
 - Design: `docs/superpowers/specs/2026-11-22-character-card-editor-design.md`
 - Web editor (phase 2): `docs/superpowers/specs/2026-11-22-ccedit-phase2-web-design.md`
 - V3.1 output and editor completeness (phase 3): `docs/superpowers/specs/2026-11-23-ccedit-phase3-design.md`
+- Authoring, hardening and distribution (phase 4): `docs/superpowers/specs/2026-11-23-ccedit-phase4-design.md`
 - Card V4: `../chatbot/docs/reference/character-card-spec-v3/SPEC_V4.md`
````

`docs/superpowers/specs/2026-11-22-character-card-editor-design.md`:

```diff
diff --git a/docs/superpowers/specs/2026-11-22-character-card-editor-design.md b/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
index 16ab844..8c51b53 100644
--- a/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
+++ b/docs/superpowers/specs/2026-11-22-character-card-editor-design.md
@@ -514,6 +514,12 @@ one, and `--decisions` replays it, before `--guesses` handles whatever is left.
 3. **Completeness.** V3.1 down-conversion and companion, `ccedit export`, Assets / Scripts / Variables / Locales / Meta
    tabs, the full lint set, the pattern tester, `--decisions` (decisions export and the batch export zip shipped in
    phase 2). PNG and CHARX outputs default to V4 + V3.1 companion. Detailed in `2026-11-23-ccedit-phase3-design.md`.
+4. **Authoring, hardening and distribution.** Blank cards and lorebooks and a card's lorebook extracted as its own,
+   made in the web editor as records without an original (backup format 2); PNG export only with a main picture;
+   decisions-file import in the editor; every minor deferred in phase 3; the static web build as an installable,
+   offline-capable PWA (hand-written service worker); the CLI bundled with esbuild as the publishable npm package
+   `@ccedit/cli` (GPL-3.0-or-later; publishing stays a manual step). Bulk editing and duplicating a card were left
+   out. Detailed in `2026-11-23-ccedit-phase4-design.md`.
 
 Each phase gets its own implementation plan.
 
```

- [ ] **Step 4: Final verification**

Run: `CI=1 pnpm release-check`
Expected: exit 0; `pnpm build`, `pnpm typecheck`, both web builds, `Tests  1399 passed (1399)` (plus Tasks 0/6/7's tests), and Playwright `52 passed` (plus Task 7's e2e). Then `grep -n "Not in the editor" README.md` prints nothing and `awk 'length > 120' README.md` prints nothing.

- [ ] **Step 5: Commit**

```bash
git add apps/web/e2e README.md docs/superpowers/specs/2026-11-22-character-card-editor-design.md
git commit -m "Playwright: a blank card exported as PNG, an extracted lorebook, a decisions file applied; the Test panel found by role; README and main spec for phase 4"
```

## Appendix: what the plan writers ran

**Full stack.** All eleven task commits cherry-picked in plan order onto master 4d7f047 with no conflict (S/plan4/try-full); `CI=1 pnpm release-check` exit 0: 109 files, 1426 tests; pack-smoke OK; Playwright 56 passed, 4 skipped (PWA tests on the offline projects). The README of that run predates the merged Task 8 README text (README only).

**Known limitations (deferred, not in phase 4).** Two V3.1 round-trip edges revert a user edit (nothing is lost): a deleted `variables` field on a RisuAI-lifted card comes back from the kept `defaultVariables`; removed decorators on a lifted SillyTavern entry are re-derived from its ST extensions. The V4 document cannot tell "deleted" from "never lifted"; a fix needs a lift-side record of derived fields.

### Writer: dist


Clone `S/try-dist`, base `4d7f047`; commits Task 0 `2e87494`, Task 6 `19ac114`, Task 7 `d07b75a`. `tasks-dist.md` is
generated from them (`gen-dist/gen.py` + `template.md`): new files quoted whole, modifications as exact before/after
pairs (each applied with a count-of-one check).

## What ran
- Task 0: licence test red (`license: undefined`, ENOENT LICENSE) → 2/2; typecheck 0; `pnpm test` 1285 passed, 6
  skipped (the skips are build-output checks without `apps/web/dist*`).
- Task 6: red — main.test can't load `../src/version.ts`; hint test 1 failed/7 passed; `node tools/pack-smoke.mjs`
  lists tsc's `dist/*.js` and no README. Green — 10/10; `pnpm pack-smoke` OK; build, typecheck, `pnpm test` 1286/6
  skipped; both web builds OK. Fresh-clone replay: new cli package.json + `pnpm install --offline` → identical lockfile.
- Task 7: red — missing modules / ENOENT. Green after both builds — 4 files 34/34; `pnpm test` 1316, 0 skipped;
  typecheck 0; `CI=1 npx playwright test` 44 passed, 4 skipped (PWA tests on offline projects). Mutations: dropping
  the banner's flushes fails the unit and e2e update tests; a `__CCEDIT_SW__` check only inside a helper left SW code
  in `ccedit.html` (the build test caught it; the check is now inline).

## Decisions
1. **No `workspace.settled()` exists** (plan head names it). Reload = flush registry → `useLock().settled()` →
   (editor) `workspace.flush()` → refuse with a message if `workspace.unsaved()` is non-empty → `activate()`.
   Read-only tab: `activate()` directly. No new API.
2. **`CLI_VERSION`** constant in `packages/cli/src/version.ts`, tested equal to package.json and `CORE_VERSION`. A
   release bumps core `version.ts`, `CLI_VERSION` and the package.json versions (Task 8's "Releasing" must say so).
3. **esbuild 0.28.0** is the only version that installs offline with its platform binary (cached metadata lacks
   0.28.2; 0.28.1 resolves without `@esbuild/linux-x64`). `autoInstallPeers` makes Vite's optional esbuild peer resolve
   to it (snapshot keys change); web build output unchanged. "Ignored build scripts: esbuild" is harmless.
4. **Bundle from core source** (esbuild `alias`). fflate and @noble/hashes (MIT) notices are appended as a `/*! */`
   footer, since the spec's `files` list leaves no room for a notices file. `tsc -b` still emits `dist/main.js`, so
   the README's from-source lines stay valid until Task 8. Only `prepack` (bundle.mjs isn't published).
5. **Pack-smoke PNG** is built by the script from `fixtures/golden/inputs/v2-card.json` (no binary committed); export
   runs on the upgrade output with `--format json --target v4`, so both outputs go through `ccedit validate`.
6. **packages/cli/README.md has no URL**: the repo has no remote. Consider `repository`/`homepage` before publishing.
7. **PWA plumbing:** `__CCEDIT_SW__` define (true static, false offline, undefined in Vitest). The plugin injects
   the manifest link, icon link and theme-color (index.html untouched). Offline config gets `publicDir: false` (else
   icons land in `dist-offline/`). sw.ts compiled by Vite's `transformWithOxc` (no imports, no bundling) and
   type-checked by `apps/web/tsconfig.sw.json` (webworker lib), excluded from `apps/web/tsconfig.json`.
8. **Worker:** keys are absolute URLs from `registration.scope` (any path); the scope URL maps to `index.html`;
   query strings pass through; install uses `cache: "reload"`; no `clients.claim()` (the first visit is controlled
   after a reload). Other tabs see `controllerchange` after one tab's Reload and get the banner with a plain reload.
9. **Icons:** `pnpm icons` (`tools/make-icons.mjs`) renders the SVG with Playwright's Chromium (no sharp/resvg in the
   store). The executor regenerates and commits the PNGs (binary). Maskable = SVG at 70 % on full-bleed `#2b4c7e`.
10. **Install** isn't disabled read-only (installing isn't editing).

## Risks / for others
- **Playwright Firefox bypasses service workers whenever `context.route` is on** (probed: offline fetch →
  NetworkError, reload → NS_ERROR_OFFLINE; without route both work). `pwa.spec.ts` opens its own contexts with
  `guardNetwork(…, { block: false })` on Firefox (records; violations still fail). Chromium keeps blocking. Existing
  specs are unchanged: in Firefox static the worker installs but never intercepts.
- Every static-project e2e test now installs the worker in the background; all 40 existing tests passed. A test that
  counts same-origin requests would see the precache fetches.
- A checkout on tmpfs uses `/tmp/.pnpm-store` (no esbuild) → `NO_OFFLINE_TARBALL`; Task 6 Step 5 says how to recover.
- Tabs left on an old version fetch a lazily spawned Worker chunk from the server (404 if the folder was replaced).
- Shared files: root `package.json` scripts (`release-check`, `pack-smoke`, `typecheck`, `icons`), `App.tsx` banner
  list, `Toolbar.tsx` (Install after `<BackupMenu />`; plan says what to keep if Tasks 4/5 moved the anchor),
  `main.tsx`, `e2e/net-guard.ts`. Task 8 README: `npm install -g @ccedit/cli`, Releasing, Install/offline (browser UI
  vs Install button; static build only), `pnpm icons`.
- Task 1's `Provenance` union untouched; only the hint line of `convert.ts` changed.

### Writer: core

## Writer "core" (Task 1)

**Clone:** `S/try-core` from master `4d7f047`; three commits `306a691` (Part A), `381aa17` (Part B), `3d0d07d` (Part C).
The plan text in `tasks-core.md` was generated from those commits (`S/gen-core.py`) and checked by applying every
Create/Modify block to a fresh `4d7f047` checkout: the result is identical to `3d0d07d`.

**What ran (each part: failing run, green run, `pnpm typecheck`, `pnpm test`):**
- Part A: core blank/names/write 64 tests, CLI safety/convert-guard 31; failures before: `blankCard` / `blankLorebook` /
  `baseNameFor` / `authoredProvenance is not a function`, and the CLI `isEarlierOutput(no source)` test
  (`expected true to be false`). Full suite 1315 passed, 6 skipped.
- Part B: lint-decorators, lint-content, kept-v4, pov: 7 failed / 67 passed before the fix, 74 passed after. Full suite
  1323 passed, 6 skipped.
- Part C (test-only): roundtrip-v31 10, lint-decorators 23. The golden property also ran once at 5000 runs, green.
  Full suite: 99 files, 1325 passed, 6 skipped. No web code changed, so no build or Playwright run. One full run hit a
  timing flake in `apps/web/test/pattern-worker.test.ts` ("a pattern's result comes back from the Worker"); two re-runs
  passed. That code is untouched here.

**Decisions (spec silent, or spec vs. Global Constraints):**
1. V4 requires an `id` only on lorebook entries; neither blank document has an entry, so `newId` is accepted and never
   called (the signature stays as the plan head has it). `blankLorebook` has no `name` and no dates (a V4 lorebook has
   no dates; `name` is optional; "smallest document"). Task 2 sets the name on an extracted book itself.
2. Dates: V4 §5.1 says unix time in whole seconds, UTC: `Math.floor(now.getTime() / 1000)`.
3. `baseNameFor` keeps `\p{L}\p{M}\p{N}` (combining marks too: Devanagari vowel signs, decomposed accents); the
   80 cut counts code points and re-trims a trailing `-`. Emoji count as "other characters".
4. CLI `isEarlierOutput` now also returns false for a card whose provenance has no string `fileName` when no `source`
   is given (a string target with `planOutputs`). Real CLI targets always pass a source, so behaviour only tightens.
   Controller ruling: accepted.
5. §3.3.3 vs. "nothing lost silently": when the text after a translation's run starts with `@@`, only the blank line
   keeps it text (V4 §8.6: a reader strips leading decorators from a translation). Dropping the line would lose that
   text, so no quick fix is offered in that case (warning stays; the Problems panel shows no Fix button, as for rules
   without one). Every fix that is offered leaves no leading blank line. Controller ruling: confirmed, nothing lost wins.
6. §3.3.2 "never creates an active duplicate": the fix already appends moved lines after the run's own, and V4 §9.1
   uses the first of a repeated name, so the existing decorator stays in effect. Pinned with a test (spec: "pinned
   with a test"); it passes before and after.
7. §3.3.4 namespace roots: card/standalone-lorebook data, the card's book, and an entry of either
   (`/data/character_book/entries/*/…`, `/data/entries/*/…`) — the holders `ownNamespace` writes into.
8. §3.3.5: an id without a path maps to `""` (the whole document); the web already reads `""` as "(the file)" on the
   Original tab (`selection.ts tabForPath`, `kept.ts readablePath`). A `#n` is a Recorder repeat only for n ≥ 2 and
   only while the document lacks the full path.
9. §3.3.6 has no behaviour; its fail-first test reads `pov.ts` source (no `const own`, comment names `ownLang`).

**Known limitations (deferred, needs a lift-side record):** both are an edit that a V3.1 round trip brings back; nothing
is lost. The golden-mutation property excludes them, and a comment in `roundtrip-v31.test.ts` names each one.
  a) Deleting the whole `variables` field of a card lifted from RisuAI: the V3.1 export carries
     `extensions.risuai.defaultVariables` unchanged, so a re-upgrade brings the variables back (an emptied `{}` is
     handled, `down.ts:217`).
  b) Removing the decorators from a lifted SillyTavern entry: the export still carries the entry's ST settings
     (`position`, `depth`, `role`, `probability`, …), so a re-upgrade derives the decorators again.
  Why deferred: the V4 document can't tell "the user deleted these" from "they were never lifted" (Appendix F off,
  or its judgement rejected). Dropping them on export would change the V3 output of cards nobody edited (it breaks
  `golden-down` `v3-st-risu-extensions`, which matches card_v4.py). A fix needs the lift to record which fields it
  derived (for example in `extensions.ccedit`), which is out of phase 4's scope (controller ruling C).

**Risks for the executor:**
- The comma fix rewrites `raw` by UTF-16 index; the test includes an astral character to keep it honest.

**Files later tasks touch:** `packages/core/src/index.ts` (new exports: `blankCard`, `blankLorebook`,
`authoredProvenance`, `baseNameFor` via `names.ts`), `packages/core/src/write/write.ts` (`Provenance` union — Task 2's
workspace export narrows on `"fileName" in p` if it needs the arm), `packages/cli/src/safety.ts` (Task 6 bundles it;
no interface change). No stubs were used.

### Writer: ws


## What ran (clone S/try-ws: 3d85d47 stub, 259c64b Task 2, d559899 Task 3)
- Baseline 4d7f047 + stub: `pnpm test` 1284 passed / 6 skipped; typecheck 0. Task 2 red: 4 verify files → 20 failed | 57 passed (77).
- Task 2 green: 77/77; `--project workspace` 274; `pnpm test` 1304 + 6 skipped; typecheck 0.
- Task 3 red: 4 verify files → 20 failed | 8 passed (28). Green: 28/28; workspace 291 (3 runs, no flake); `pnpm test` 1321 + 6 skipped; typecheck 0;
  `pnpm build:web && pnpm build:offline && CI=1 npx playwright test` → 40 passed (all four projects).
- Plan text generated from the commits (S/gen-ws/gen.py); applied to a fresh clone at the stub it gives d559899 exactly.
## Stub (not in the plan text; Task 1 provides the real thing)
Commit 3d85d47 in try-ws: `packages/core/src/blank.ts` (blankCard/blankLorebook), `packages/core/src/write/write.ts`
(Provenance union + authoredProvenance), `packages/core/src/names.ts` (baseNameFor), `packages/core/src/index.ts`
exports. Task 2's tests rely on: blankCard validates with 0 errors (`spec` "chara_card_v4"); blankLorebook has
`spec` "lorebook_v4" and validates; `baseNameFor("Sir Reginald / the 3rd") === "Sir-Reginald-the-3rd"`, `""` → "untitled";
authoredProvenance returns exactly `{ origin, form, converter: CORE_VERSION }`.

## API the web writer uses (Tasks 4-5) — all from `@ccedit/workspace` unless noted
- `createBlank("card" | "lorebook"): Promise<CardId>` (emits `listChanged`); `extractLorebook(id): Promise<CardId>`
  (emits `listChanged`; throws `ExtractError` with `.reason` "no-book" | "no-entries"). Both throw `ReadOnlyWorkspaceError`
  / `NotEditorError` (they call `#mayWrite`, like restore). The Extract button's disabled reason is computed by the web
  from the card (`data.character_book` object with a non-empty `entries` array); messages: ExtractError's.
- `originOf(summary | record)`, `summary.origin`, `record.extractedFrom` ({id, name}, display only), `summary.form`
  ("v4" / "lorebook-v4" for authored), `summary.hasImage` (PNG gating).
- `NoOriginalError` from `original`, `downloadOriginal`, `reset`, `reupgrade`, `takeReupgrade` on authored records.
  NB: OriginalTab calls `workspace.original(id)` and ReviewPanel's "Download decisions" calls `workspace.original(cardId)`
  — both must be hidden for authored records (Task 4), or they will show the error.
- `workspace.reloads` + `edit(id, ops, label, { since })` → `CardReloadedError` ("This card was reloaded; your last
  change wasn't applied."). The web must read `since = workspace.reloads` SYNCHRONOUSLY when a commit is queued
  (useFreshEdit's call, before `tail.then`) and pass it through useEdit; without `since` nothing changes.
- An edit / decision while reset or restore Replace writes that card rejects with WorkspaceError "This card is being
  reset or restored; your change wasn't applied. Try again." (shown through useRun / the flush error).
- `applyDecisionsFile(ids, bytes): Promise<DecisionsApplied>` ({applied,total,cards,unmatched}); a bad file throws core's
  `DecisionsFileError` (from `@ccedit/core`; message = bare reason, e.g. "the file is not JSON"). The summary sentence
  is the web's. For "every imported card" pass the listed ids; the workspace skips authored and unknown ids itself.
- No new event types; undo/redo keep their signatures.

## Decisions (spec silent; record in the appendix)
1. Imports keep NO `origin` field (absent = imported); summaries carry `origin` only when the record has one.
2. Extra API beyond the plan head (smallest additions): `WorkspaceOptions.historyBytes`, `Workspace.historyBytes`
   getter, `Workspace.reloads` + `edit`'s `{ since }` (CardReloadedError needs to know a commit predates a reload),
   `authoredForm(kind)` in types.ts, History `dropOldest/peek/above/undoBeneath`. NoOriginalError and ExtractError
   extend WorkspaceError; CardReloadedError extends Error as the head says.
3. A book with no name → "‹card name› lorebook"; a card with no name → "Lorebook". The book is otherwise copied verbatim.
4. History budget: LRU = last push/undo/redo of a history; every other card's steps (its newest included) may go; only
   the step just recorded may exceed the budget. Per-History cap stays as a second bound.
5. Undo §3.1.4: the step captured at call time is undone beneath newer ones by rebasing them; when both the target and
   a newer step replace the picture they can't be reordered and the newest step is undone (keeps the phase 3 assets
   test); a rebase that no longer applies throws WorkspaceError, nothing changed. A pending redo between undos is not
   tracked (rare).
6. §3.4.6's new IDB test FAILED before the fix (the old copy's autosave landed after replaceCard, storing the
   pre-reset card): edits are now refused while reset / restore Replace writes the card (`#replacing`). This changes
   two existing tests (workspace-writes "replacing a card…", workspace-idb "reset with a slow replaceCard") from
   "edit silently dropped" to "edit refused" — nothing lost silently.
7. Restore bumps the generation of every id it stores (not only on Replace) and drops its queue entry: a stale op for
   a removed card with that id could otherwise run on the restored card.
8. applyDecisionsFile checks only `#writable` (like edits). A card that throws stays unchanged; the others go on.
9. Same-base authored exports in one zip keep the existing uniqueName rule: `untitled.v4-2.json`.

## Risks / for the executor
- IdbStore contract "putCard without an original…" passes before Task 2 too (fake-indexeddb keeps the undefined value).
- Gated-store tests use 20 ms idles (phase 3 followups pattern). Task 3's diffs apply on Task 2's. README untouched.

### Writer: web


## What ran (clone S/try-web from S/try-stack 266da9b: 775b63c Task 4, a2f8dee Task 5, cddf2d9 Task 8)
- Task 4 red (final tests on 266da9b): authoring + ExportDialog → 13 failed | 17 passed (30). Green: 30/30;
  `pnpm typecheck` 0; `pnpm test` 1378 passed | 6 skipped (dist not built yet); builds ok; `CI=1 npx playwright test` 40 passed.
- Task 5 red (final tests on 775b63c): 6 files → 4 files failed, 8 failed | 62 passed (70) (editor-fixups can't load
  without scriptKeys.ts; with it, 5 of 8 fail). Green: 78/78; typecheck 0; `pnpm test` 1399 passed (run twice, the
  second after the Test-button change); builds ok; e2e 40 passed.
- Task 8: phase4+phase3 specs 20 passed (4 projects); `CI=1 pnpm release-check` exit 0: 1399 passed, Playwright 52 passed.
- Plan text generated from the commits (S/gen-web/gen.py); S/gen-web/check.py applies every block of tasks-web.md to a
  fresh 266da9b checkout: the result is identical to cddf2d9.
- Load: another session ran a heavy suite throughout (load average 8-11 on 24 cores). No count above came from a re-run;
  no timing failure was seen in any full run of mine.

## Decisions (spec silent or plan head adjusted; record in the appendix)
1. **PNG gating = "has a main picture"**, not only `summary.hasImage`: a card also qualifies when its `main` icon is an
   embedded file (`hasEmbeddedMainIcon`, apps/web/src/export/picture.ts), because core's PNG writer takes that icon as
   the picture. `hasImage` alone would have disabled PNG for every imported CHARX card (CHARX has no stored picture),
   which exported fine in phase 3. Smallest change to the head's `summary.hasImage === false → disable`. The dialog
   reads `workspace.card` for chosen cards without `hasImage` (no binaries read). Several cards: PNG is off if ANY card
   lacks one, the hint names them. A non-PNG embedded main icon still fails at export (listed failure, existing test).
2. "Add a picture" to a blank card = **Replace file…** on the default main icon (V4 §7.1 `ccdefault:`), which stores the
   picture and sets `hasImage`. No new Assets UI.
3. **Extract opens the new lorebook** on its Lorebook tab (as New does); the source card stays selected-able in the list.
   The Extract button shows on a card's Lorebook tab in both the no-book and the book view; reasons are
   `new ExtractError(reason).message`. An extracted lorebook shows "Extracted from ‹name›." (the only use of extractedFrom).
4. **Review panel hidden** = the side panel's Review tab is not rendered for an authored record (Problems only);
   ReviewPanel also guards itself (never calls `original()`). OriginalTab is unreachable for authored records.
5. **Apply decisions file…** sits in the Review panel footer, and also under "The review of this card is finished."
   (so "Every imported card" stays reachable). Bad file text: "This decisions file can't be used: ‹reason›. Nothing
   was changed." Plural rule: "1 of 1 decision to 2 cards".
6. **Script Test panel became a disclosure button** (`aria-expanded`, tester kept mounted while hidden): Playwright gives
   `<summary>` no role, so §3.4.4's "roles and names" needed a real button. Done in Task 5 (its pane test uses it);
   Task 8 switches phase3.spec.ts to `getByRole("button", { name: "Test", exact: true })`.
7. Script pane keys: `carryKeys` over canonical JSON (equal script keeps its key wherever it moves; an edited one keeps
   its position's key), so move, delete, undo of either and in-place edits all keep state with the script.
8. Read-only export dialog: one `workspace.reload()` per open and per lock-state change (a ref reset by an effect).
9. Validation timeout: only the timed-out request rejects; the Worker is replaced and every newer waiting request is
   re-posted with a fresh 30 s timer.
10. `since`: only `useFreshEdit` passes it (as the head says). Direct `useEdit` callers (LorebookTab, CharacterTab
    fields) don't; they build ops at commit time from render values, unchanged from phase 3.
11. "Being reset or restored" needed no web change: the test pins that useRun shows it.

## pattern-worker flake (root cause)
Spawn-on-demand: the 250 ms limit timer started while the node thread was still starting and loading the TS handler.
Under 48 busy loops the old file failed 3 of 3 runs ("expected { ok: false, reason: 'timeout' } to match { ok: true }",
also the catastrophic test). Fix: pattern-node-worker posts "ready" after attach; tests take threads that are already
ready. Same assertions and limits (250 ms, 240-2000 ms window). Under the same load: 5 of 5 runs pass.

## Risks / for the executor and the lead
- ExportDialog's preview effect still reloads while the lock is settling (initial lockState "read-only"), dropping
  unsaved working copies made before render; tests that edit through the workspace before rendering the dialog call
  `workspace.flush()` first. Pre-existing (phase 3), not changed; the real app can't open the dialog before the lock settles.
- Task 8's README now carries S/readme-dist.md (merged after the controller update; Task 8 commit amended to cddf2d9):
  "## Build" became "## Install", the PWA section follows "Build and open", "### Releasing" ends Maintenance. It
  describes `CLI_VERSION`, `pnpm pack-smoke` etc., which exist only once Tasks 0/6/7 land.
- Playwright count 52 is mine alone (40 + 3 tests × 4); Task 7's e2e adds to it. pnpm test 1399 excludes Tasks 0/6/7.
- Files later tasks touch: README.md (merge spots), apps/web/src/main.tsx is untouched by me (Task 7 registers the SW);
  ExportDialog.tsx, ReviewPanel.tsx, CardList.tsx, ScriptsTab.tsx changed in Tasks 4-5.

