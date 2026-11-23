# Character Card Editor, phase 4: authoring, hardening and distribution

Status: design, approved section by section on 2026-11-23.
Parent specs: `2026-11-22-character-card-editor-design.md` ("main §"), `2026-11-22-ccedit-phase2-web-design.md`
("phase 2 §") and `2026-11-23-ccedit-phase3-design.md` ("phase 3 §"). Everything there still holds unless this
document changes it. "V4 §" refers to `SPEC_V4.md` in chatbot.

## 1. Goal and scope

Main §13 ended at phase 3. Phase 4 adds, as one spec and one plan:

- **Authoring.** A blank card or blank lorebook made in the web editor, and a card's lorebook extracted as a new
  standalone lorebook (§2).
- **Hardening.** Every minor deferred during phase 3, and decisions-file import in the web editor (§3).
- **Distribution.** The static web build becomes an installable, offline-capable PWA (§4); the CLI becomes a
  publishable npm package (§5).

**Binding rules carried over unchanged:** originals are never overwritten; nothing is lost silently; no network use
with card data; one editing tab at a time; every phase 2 editing rule (buffered fields register flush and discard,
structural edits flush first and build from the fresh card, everything disabled read-only, failures shown).

**User decisions (2026-11-23):** scope is authoring + hardening + distribution (bulk editing across cards is out);
"new" means a blank card / blank lorebook and extracting a card's lorebook (duplicating a card is out); a card
without a main picture can't be exported as PNG (no generated placeholder); both a PWA and an npm-ready CLI; the
package name stays `@ccedit/cli`; the licence is GPL-3.0-or-later. `npm publish` stays the user's own step.

## 2. New and extracted documents

### 2.1 Record model (workspace)

- `CardRecord` gains `origin: "imported" | "new" | "extracted"`. A stored record without the field reads as
  `"imported"`.
- `StoredCard.original` becomes optional: present exactly when `origin` is `"imported"`.
- An extracted record also carries `extractedFrom: { id: CardId; name: string }`, for display only. Nothing follows
  the link; removing the source card is fine.
- `CardSummary.form` is `"v4"` for a new or extracted card, `"lorebook-v4"` for a lorebook; the summary also gains
  `origin`.
- The backup format number goes up by one. Backups of the previous format still restore (records read as
  `"imported"`); an older build refuses the new format with its existing "made by a newer version" message.

### 2.2 Creating

- Core gains `blankCard(): JsonObject` and `blankLorebook(): JsonObject`. Each is the smallest V4 document that passes
  schema validation: required strings empty, `creation_date` and `modification_date` set to now, a fresh `id`
  wherever V4 requires one. Empty required fields (the name, for one) show up as ordinary lint warnings in Problems.
- `Workspace.createBlank(kind: "card" | "lorebook"): Promise<CardId>` stores the record (origin `"new"`, no original,
  no binaries, no upgrade sidecar).
- The web card list gets a **New** menu: "Blank card", "Blank lorebook". The new item opens at once, on the Character
  tab (Lorebook for a lorebook).

### 2.3 Extracting a lorebook

- `Workspace.extractLorebook(id: CardId): Promise<CardId>` copies the card's `data.character_book` into a new V4
  lorebook (origin `"extracted"`). Entries, entry ids, decorators, book-level localizations and every extension carry
  over unchanged.
- The source card is not edited: no change to it, no undo step on it.
- Name: the book's `name` if it has one, otherwise "‹card name› lorebook".
- The Lorebook tab shows **Extract as standalone lorebook**, disabled with a reason when the card has no book or the
  book has no entries.

### 2.4 What a record without an original shows

- Hidden: the Original tab, Download original, Reset, Re-upgrade and the Review panel (no guesses were made).
- The card list shows a "new" or "extracted" badge where an imported card shows its source form.
- Undo / redo, backup / restore, remove and export work as for imported cards.

### 2.5 Export

- The output base name comes from the card's name, slugged by `names.ts`'s existing rules, falling back to
  `untitled`; the target suffix follows as usual (`<base>.v4.json`, …).
- Provenance records `origin` and no source fileName. The CLI's `--force` rule (phase 3, Task 2 ruling) requires a
  matching fileName, so such a file is never force-replaced as another input's earlier output.
- Without a main picture: the export dialog defaults to JSON (V4); PNG is disabled with "Add a main picture in Assets
  to export as PNG"; CHARX stays available (its main image is optional). The same applies to an imported JSON card
  that has no picture.

### 2.6 Errors

Creating and extracting go through the per-card `#exclusive` queue and the lock checks like any edit: refused
read-only, failures shown through `useRun`.

## 3. Hardening

None of these writes bad data today; each tightens an edge case. Each fix comes with a test that fails before it.

### 3.1 Workspace

1. **One history budget.** `HISTORY_BYTES` (64 MiB) becomes one budget for the whole workspace, counting every card's
   history, including the histories of cards set aside to save memory. Over budget, the oldest steps of the least
   recently used card are dropped first. A single picture step larger than the budget is kept only as the newest step
   (today the worst case holds 2 × 512 MiB).
2. **Commit after a reload.** A commit queued before its card was reloaded from storage is refused, not applied to the
   reloaded copy; the editor says "This card was reloaded; your last change wasn't applied."
3. **Restore's queues.** Restore starts a fresh per-card queue for an id it re-imports, so it never waits on
   operations queued for the old card.
4. **Undo during an asset operation.** Undo pressed while an asset operation runs waits for it, then undoes the step
   that was newest when undo was pressed.
5. **`previewExport`** reads the binaries once, not twice.

### 3.2 Editor

1. **Script panes** are keyed by a stable per-session key, not their position, so open state and the Test sample move
   with the script.
2. **Pattern panel** shows one truncation notice, not "only the first are listed" and "More matches not shown"
   together.
3. **Export dialog, read-only tab:** toggling an option no longer reloads the tab.
4. **Validation Worker:** a timeout rejects only its own request, not newer requests in flight.

### 3.3 Core

1. The unescaped-comma quick fix edits only the affected item; the rest of the line stays byte for byte.
2. The after-body quick fix never creates an active duplicate decorator (pinned with a test).
3. A fixed translation no longer keeps a leading blank line.
4. Kept-V4 restore refuses a pointer only when `extensions`,`ccedit` sit at the namespace root (`/data/extensions/
   ccedit/…`, or the entry or book equivalent), not wherever the pair appears in a third-party path.
5. The unresolved-judgement `changePath` keeps a real trailing `#number`, and an id without a path no longer maps to
   `"/"`.
6. `pov.ts`: the `own` local is renamed so it no longer shadows the helper; the stale comment is fixed.

### 3.4 CLI, tests and docs

1. The "earlier ccedit outputs" hint isn't shown when the file is the `--decisions` input.
2. The fast-check round-trip property draws from mutations of the golden corpus, not only arbitrary data.
3. Bad-value lint tests assert `specRef`.
4. Brittle e2e locators (the phase 3 "Test" summary) use roles and names.
5. Garbled comments in `pattern-protocol.ts` and the README formatting nits are fixed.
6. The IDB ordering test covers an autosave that starts after `replaceCard`'s transaction began.

### 3.5 Decisions import (web)

- The Review panel gains **Apply decisions file…**. It reads the same format `ccedit upgrade --decisions` takes (main
  §10.1) and applies it to the open card or to every imported card in the workspace (a choice in the dialog).
- Only judgements still pending are touched; decided ones stay. Keys are content-addressed, so a decision applies
  only where the same step met the same value at the same place.
- Afterwards: "Applied 12 of 40 decisions to 3 cards; 28 didn't match." Each changed card gets one undo step.
- A malformed file or one of another format version is refused with the reason; nothing changes.
- Read-only tabs can't apply. The README's "Not in the editor" entry goes.

## 4. Installable web app (PWA)

Static build only. The single-file offline build is unchanged: service workers can't run from `file://`.

### 4.1 Files

- `manifest.webmanifest`: name "ccedit — Character Card Editor", short name "ccedit", `display: "standalone"`,
  `start_url: "./"`, `scope: "./"`; relative, so the folder works from any path as `base: "./"` already does.
- Icons: 192 and 512 px PNG plus a 512 px maskable PNG, generated from one committed SVG source.
- `STATIC_CSP` is unchanged: `default-src 'self'` covers the manifest and icons, `worker-src 'self'` the worker.

### 4.2 The service worker

`sw.js` is hand-written (about 60 lines). A Vite build plugin writes its precache list from the build's own output:
every emitted file, including the Worker chunks, plus a version hash computed from the files' hashes.

- `install`: caches the whole list under `ccedit-<hash>`, fetching only those same-origin files.
- `activate`: deletes every other `ccedit-*` cache.
- `fetch`: handles only same-origin GET requests for listed files, cache first. Every other request passes through
  untouched and is never cached. Card data never travels over the network, so the worker never sees any.

### 4.3 Registration and updates

- `main.tsx` registers `./sw.js` only in a production static build served from a secure context (https or localhost):
  never in `vite dev`, the offline file or unit tests. A failed registration is logged once and otherwise ignored;
  the app works as before.
- A waiting new worker shows a banner, "A new version of the editor is ready", with **Reload**. Nothing reloads on its
  own. Reload flushes pending edits through the flush registry, waits for `settled()`, tells the waiting worker to
  take over, then reloads. A read-only tab just reloads.
- The toolbar shows **Install** only when the browser fires `beforeinstallprompt`; elsewhere the browser's own
  install UI applies. The README covers both.

### 4.4 Rules

The worker touches only the app's own files and its own cache; IndexedDB and card data are untouched. The network
guard of every e2e test still passes: the worker's fetches are same-origin.

## 5. npm-ready CLI

### 5.1 Bundle

- esbuild bundles `packages/cli/src/main.ts` with the core into `dist/ccedit.js` (ESM, platform node, target node26,
  shebang kept) plus `dist/ccedit.js.map`.
- `@ccedit/core` moves to `devDependencies`: the published package has no runtime dependencies. Core stays private.
- `tsc -b` remains the type-check; esbuild only produces the published file. The existing CLI tests keep running
  against the source.

### 5.2 Package

- Name `@ccedit/cli` (published with `--access public`), `bin: { "ccedit": "./dist/ccedit.js" }`,
  `engines.node: ">=26"`, `license: "GPL-3.0-or-later"`, `files: ["dist/ccedit.js", "dist/ccedit.js.map",
  "README.md", "LICENSE"]`, `prepack` runs the bundle.
- `packages/cli/README.md`: install, the commands, the originals-never-overwritten guarantee, a link to the full
  README.
- `ccedit --version` prints the package version; a test asserts it equals `CORE_VERSION`, so provenance and
  `--version` can't drift.

### 5.3 Licence

A `LICENSE` file (GPL-3.0-or-later, full text) at the repo root and in `packages/cli/`; `"license":
"GPL-3.0-or-later"` in every package.json.

### 5.4 Pack smoke test

`pnpm pack-smoke`, added to `release-check`:

1. `pnpm pack` the CLI into a temp directory; the tarball holds exactly the files of §5.2.
2. `npm install --offline` the tarball into a fresh temp project (no dependencies, so it needs no network).
3. Run the installed `ccedit`: `--version`, `inspect`, `upgrade` and `export` on a fixture PNG.
4. The input's sha256 and mtime are unchanged; the outputs validate.

### 5.5 Releasing

The README gains a short "Releasing" section (bump the version in core and CLI, `pnpm release-check`, `npm publish
--access public` from `packages/cli`). Nothing in the repo publishes on its own.

## 6. Error handling

| Situation | Behaviour |
|---|---|
| Create / extract on a read-only tab | controls disabled; the workspace refuses with the lock error |
| Extract with no book or no entries | the command is disabled, with the reason |
| PNG export without a main picture | PNG disabled in the dialog with the reason; CHARX and JSON available |
| Decisions file malformed or of another version | refused with the reason; nothing changes |
| A decision that matches nothing | counted as "didn't match" in the summary |
| Commit queued before a reload | refused, with "This card was reloaded; your last change wasn't applied." |
| Service worker registration fails | logged once; the app works without it |
| Precache install fails (a file missing) | the new worker never activates; the old one (or none) keeps serving |

## 7. Testing

- Core: `blankCard` / `blankLorebook` validate with no errors; every §3.3 fix has a test that fails before it.
- Workspace: create, extract (source unchanged, every book field carried), records without an original through
  backup / restore (old-format backups read as `"imported"`), the shared history budget, the §3.1 concurrency fixes,
  decisions import (pending only, one undo step, malformed file refused).
- Web: component tests for the New menu, Extract, hidden original-only controls, the PNG-disabled export, Apply
  decisions file, the update banner; every phase 2 editing rule, including read-only.
- Build: the precache-list generator lists every emitted file, and its hash changes when any file changes.
- CLI: the pack smoke test (§5.4); `--version` equals `CORE_VERSION`.
- Playwright (Chromium, Firefox; network guard on): create a blank card, fill the name, add a picture, export PNG and
  read it back; extract a lorebook and export it; apply a decisions file. Static build only: the app installs its
  worker, goes offline, reloads, imports, edits and exports; a rebuilt `dist` with one changed file shows the update
  banner, and Reload switches version without losing an edit made just before.

## 8. Order of work

1. Licence files and package metadata.
2. Core: `blankCard`, `blankLorebook`; §3.3 fixes.
3. Workspace: record `origin`, optional original, backup format; `createBlank`, `extractLorebook`.
4. Workspace hardening (§3.1).
5. Web: New menu, Extract, original-only controls hidden, export without a picture.
6. Web hardening (§3.2) and decisions import (§3.5).
7. CLI bundle, package and pack smoke test (§5); §3.4 items 1–3.
8. PWA: manifest, icons, service worker, precache plugin, registration, update banner, Install.
9. Playwright additions, §3.4 items 4–6, README, main §13 entry for phase 4, final verification.

## 9. Open questions

None blocking. Bulk editing across cards and duplicating a card were considered and left out of this phase.
